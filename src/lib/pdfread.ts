// Reading existing PDFs with pdf.js: page images (to sign a PDF) and compression.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { buildPdf, type PdfPageInput } from './pdf';
import { canvasToBlob, makeCanvas } from './image';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function openPdf(bytes: Uint8Array, password?: string) {
  return pdfjs.getDocument({ data: bytes.slice(), password }).promise;
}

/** Render every page to a canvas at `dpi` (72 = the page's own size in points). */
export async function renderPages(
  bytes: Uint8Array,
  dpi: number,
  onPage?: (done: number, total: number) => void,
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }[]> {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: dpi / 72 });
    const canvas = makeCanvas(vp.width, vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    out.push({ canvas, widthPt: base.width, heightPt: base.height });
    page.cleanup();
    onPage?.(i, doc.numPages);
  }
  await task.destroy();
  return out;
}

export const COMPRESSION = {
  light: { label: 'Light (best quality)', dpi: 150, quality: 0.8 },
  medium: { label: 'Medium (recommended)', dpi: 120, quality: 0.65 },
  strong: { label: 'Strong (smallest file)', dpi: 90, quality: 0.5 },
} as const;
export type CompressionLevel = keyof typeof COMPRESSION;

/**
 * Make a PDF smaller by re-saving every page as a compressed image at a lower resolution.
 * Best for scanned/photo PDFs. Text in the result is no longer selectable.
 */
export async function compressPdf(bytes: Uint8Array, level: CompressionLevel, onPage?: (done: number, total: number) => void): Promise<Uint8Array> {
  const { dpi, quality } = COMPRESSION[level];
  const pages = await renderPages(bytes, dpi, onPage);
  const inputs: PdfPageInput[] = [];
  for (const p of pages) {
    const blob = await canvasToBlob(p.canvas, 'image/jpeg', quality);
    inputs.push({
      bytes: new Uint8Array(await blob.arrayBuffer()),
      type: 'jpeg',
      width: p.canvas.width,
      height: p.canvas.height,
      pageSizePt: [p.widthPt, p.heightPt],
    });
  }
  return buildPdf(inputs);
}
