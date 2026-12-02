// Turning a document into a PDF or images, and saving/sharing files.
import { buildPdf, protectPdf, type PageSize, type PdfPageInput } from './pdf';
import { renderWithAnnotations } from './annotate';
import { canvasToBlob, downscale } from './image';
import { recognize } from './ocr';
import { getPages, savePage, type Doc, type Page } from './db';

export const QUALITY = {
  high: { label: 'High', maxSide: 3000, quality: 0.9 },
  medium: { label: 'Medium', maxSide: 2000, quality: 0.78 },
  small: { label: 'Small file', maxSide: 1400, quality: 0.6 },
} as const;
export type Quality = keyof typeof QUALITY;

export type ExportOptions = {
  pageSize: PageSize;
  quality: Quality;
  searchable: boolean; // add a text layer (runs text recognition on pages that don't have it yet)
  password?: string;
  lang?: string;
};

/** Recognise text on a page if it hasn't been done yet (result is saved with the page). */
export async function ensureOcr(page: Page, lang: string, onProgress?: (p: number, s: string) => void): Promise<Page> {
  if (page.ocr) return page;
  const ocr = await recognize(page.processed, lang, onProgress);
  const next = { ...page, ocr };
  await savePage(next);
  return next;
}

export async function exportPdf(doc: Doc, opts: ExportOptions, onStep?: (msg: string) => void): Promise<Uint8Array> {
  let pages = await getPages(doc);
  if (!pages.length) throw new Error('This document has no pages');
  if (opts.searchable) {
    const done: Page[] = [];
    for (const [i, p] of pages.entries()) {
      done.push(await ensureOcr(p, opts.lang ?? 'eng', (pr, s) => onStep?.(`Reading text on page ${i + 1} of ${pages.length}… ${s.includes('recogniz') ? Math.round(pr * 100) + '%' : ''}`)));
    }
    pages = done;
  }
  const q = QUALITY[opts.quality];
  const inputs: PdfPageInput[] = [];
  for (const [i, p] of pages.entries()) {
    onStep?.(`Preparing page ${i + 1} of ${pages.length}…`);
    const full = await renderWithAnnotations(p.processed, p.annotations);
    const img = downscale(full, q.maxSide);
    const blob = await canvasToBlob(img, 'image/jpeg', q.quality);
    const s = img.width / p.pw; // OCR boxes are in processed-image pixels
    inputs.push({
      bytes: new Uint8Array(await blob.arrayBuffer()),
      type: 'jpeg',
      width: img.width,
      height: img.height,
      words: opts.searchable ? p.ocr?.words.map((w) => ({ ...w, x0: w.x0 * s, y0: w.y0 * s, x1: w.x1 * s, y1: w.y1 * s })) : undefined,
    });
  }
  onStep?.('Building PDF…');
  let bytes = await buildPdf(inputs, { pageSize: opts.pageSize, title: doc.name });
  if (opts.password) bytes = await protectPdf(bytes, opts.password);
  return bytes;
}

/** Every page as a JPEG (annotations included). */
export async function exportImages(doc: Doc): Promise<{ name: string; blob: Blob }[]> {
  const pages = await getPages(doc);
  const out = [];
  for (const [i, p] of pages.entries()) {
    const c = await renderWithAnnotations(p.processed, p.annotations);
    out.push({ name: `${fileSafe(doc.name)} - page ${i + 1}.jpg`, blob: await canvasToBlob(c, 'image/jpeg', 0.92) });
  }
  return out;
}

export const fileSafe = (s: string) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'scan';

/** Download a file (PC) */
export function downloadFile(data: Blob | Uint8Array, name: string, type = 'application/pdf') {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

/** True if this device can hand files to other apps (WhatsApp, Gmail, …). */
export function canShareFiles(): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([new Blob(['x'])], 'x.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}

/** Share files to another app (phones), falling back to downloading. */
export async function shareFiles(files: { name: string; blob: Blob }[], title: string): Promise<void> {
  const fs = files.map((f) => new File([f.blob], f.name, { type: f.blob.type || 'application/octet-stream' }));
  if (canShareFiles() && navigator.canShare({ files: fs })) {
    try {
      await navigator.share({ files: fs, title });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // user closed the share sheet
    }
  }
  for (const f of files) downloadFile(f.blob, f.name);
}

export const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: 'application/pdf' });
