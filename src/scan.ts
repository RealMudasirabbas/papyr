// Turning photos and PDFs into document pages.
import { detectOrDefault, type Cv, type FilterName } from './lib/cv';
import { defaultQuad, type Quad } from './lib/geometry';
import { blobToCanvas, canvasToBlob, downscale, processPage, type Rotation } from './lib/image';
import { loadCv } from './lib/loadCv';
import { renderPages } from './lib/pdfread';
import { renderWithAnnotations, type Annotation } from './lib/annotate';
import { rotateAnnotations } from './lib/annotateGeom';
import { afterScan } from './ocrQueue';
import { addPage, createDoc, getDoc, newId, savePage, type Doc, type Page } from './lib/db';

const ORIGINAL_MAX = 3500; // photos are kept at most this big (plenty for A4 at 300 dpi)
export const DEFAULT_FILTER: FilterName = 'magic';

/** A new page from a photo: find the page, straighten it, clean it up. */
export async function pageFromPhoto(cv: Cv, docId: string, photo: Blob | HTMLCanvasElement, filter = DEFAULT_FILTER, quad?: Quad): Promise<Page> {
  const canvas = photo instanceof Blob ? await blobToCanvas(photo, ORIGINAL_MAX) : downscaleTo(photo, ORIGINAL_MAX);
  if (!quad) {
    const src = cv.imread(canvas);
    quad = detectOrDefault(cv, src).quad;
    src.delete();
  }
  const r = await processPage(cv, canvas, quad, 0, filter);
  return {
    id: newId(),
    docId,
    original: await canvasToBlob(canvas, 'image/jpeg', 0.9),
    ow: canvas.width,
    oh: canvas.height,
    quad,
    rotation: 0,
    filter,
    processed: r.processed,
    pw: r.width,
    ph: r.height,
    thumb: r.thumb,
    annotations: [],
  };
}

function downscaleTo(c: HTMLCanvasElement, max: number) {
  return Math.max(c.width, c.height) > max ? downscale(c, max) : c;
}

/** Re-make a page's scan after changing its crop, rotation or filter. */
export async function reprocess(page: Page, changes: Partial<Pick<Page, 'quad' | 'rotation' | 'filter'>>): Promise<Page> {
  const cv = await loadCv();
  const next = { ...page, ...changes };
  // signatures, notes and highlights move with the paper when it's turned
  if (changes.rotation !== undefined && changes.rotation !== page.rotation && page.annotations.length) {
    const steps = ((changes.rotation - page.rotation) / 90 + 4) % 4;
    next.annotations = rotateAnnotations(page.annotations, steps, page.pw, page.ph);
  }
  const original = await blobToCanvas(page.original, ORIGINAL_MAX);
  const r = await processPage(cv, original, next.quad, next.rotation as Rotation, next.filter);
  const imageChanged = 'quad' in changes || 'rotation' in changes;
  const done: Page = {
    ...next,
    processed: r.processed,
    pw: r.width,
    ph: r.height,
    thumb: r.thumb,
    // text positions only stay valid if the page geometry didn't change
    ocr: imageChanged ? undefined : page.ocr,
  };
  if (done.annotations.length) done.thumb = await thumbWithAnnotations(done.processed, done.annotations);
  await savePage(done);
  if (!done.ocr) afterScan([done.id]); // keep it searchable
  return done;
}

export async function thumbWithAnnotations(processed: Blob, annotations: Annotation[]): Promise<Blob> {
  const c = await renderWithAnnotations(processed, annotations, 1200);
  return canvasToBlob(downscale(c, 360), 'image/jpeg', 0.8);
}

/** A page from a rendered PDF page (already flat and clean: no detection or filter). */
async function pageFromRendered(docId: string, canvas: HTMLCanvasElement): Promise<Page> {
  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.9);
  return {
    id: newId(),
    docId,
    original: blob,
    ow: canvas.width,
    oh: canvas.height,
    quad: defaultQuad(canvas.width, canvas.height, 0),
    rotation: 0,
    filter: 'original',
    processed: blob,
    pw: canvas.width,
    ph: canvas.height,
    thumb: await canvasToBlob(downscale(canvas, 360), 'image/jpeg', 0.8),
    annotations: [],
  };
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * Add picked files to a document (a new one if `docId` is not given): photos are scanned
 * (page found, straightened, cleaned); PDF pages are added as they are, ready to sign.
 */
export async function importFiles(files: File[], docId: string | undefined, step: (m: string) => void): Promise<Doc> {
  const images = files.filter((f) => f.type.startsWith('image/'));
  const pdfs = files.filter(isPdf);
  if (!images.length && !pdfs.length) throw new Error('Pick photos (JPG, PNG…) or PDF files');
  let doc = docId ? await getDoc(docId) : undefined;
  if (!doc) {
    const firstPdf = pdfs[0]?.name.replace(/\.pdf$/i, '');
    doc = await createDoc(!images.length && pdfs.length === 1 ? firstPdf : undefined);
  }
  const added: string[] = [];
  if (images.length) {
    step('Starting the scanner…');
    const cv = await loadCv();
    for (const [i, f] of images.entries()) {
      step(`Scanning photo ${i + 1} of ${images.length}…`);
      const page = await pageFromPhoto(cv, doc.id, f);
      doc = await addPage(doc.id, page);
      added.push(page.id);
    }
  }
  for (const f of pdfs) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const pages = await renderPages(bytes, 150, (d, t) => step(`Opening ${f.name}: page ${d} of ${t}…`));
    for (const p of pages) {
      const page = await pageFromRendered(doc.id, p.canvas);
      doc = await addPage(doc.id, page);
      added.push(page.id);
    }
  }
  afterScan(added);
  return doc;
}
