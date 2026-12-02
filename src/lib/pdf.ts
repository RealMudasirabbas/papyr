// PDF building and tools (pure: works in the browser and in tests).
import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  moveText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextRenderingMode,
  showText,
  type PDFFont,
  type PDFPage,
} from '@cantoo/pdf-lib';

export type PageSize = 'fit' | 'a4' | 'letter';
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** A recognised word, with its box in image pixels (top-left origin). */
export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number };

export type PdfPageInput = {
  bytes: Uint8Array;
  type: 'jpeg' | 'png';
  width: number; // image pixels
  height: number;
  words?: OcrWord[]; // adds an invisible, searchable text layer
  pageSizePt?: [number, number]; // exact page size in points (e.g. when re-saving an existing PDF)
};

export type BuildOptions = { pageSize?: PageSize; title?: string; margin?: number };

/** WinAnsi-safe text for the built-in font (other characters can't be encoded by it). */
const safe = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '');

/**
 * Invisible text over the image, word by word, positioned where the word appears, so the PDF
 * can be searched and text selected/copied (this is how scanner apps make "searchable PDFs").
 */
function addTextLayer(page: PDFPage, font: PDFFont, words: OcrWord[], toPdf: { sx: number; sy: number; ox: number; oy: number }) {
  const key = page.node.newFontDictionary(font.name, font.ref);
  const pageH = page.getHeight();
  for (const w of words) {
    const text = safe(w.text).trim();
    if (!text) continue;
    const boxW = (w.x1 - w.x0) * toPdf.sx;
    const boxH = (w.y1 - w.y0) * toPdf.sy;
    if (boxW <= 0 || boxH <= 0) continue;
    const size = boxH * 0.85;
    const natural = font.widthOfTextAtSize(text, size);
    const squeeze = natural > 0 ? Math.max(10, Math.min(500, (boxW / natural) * 100)) : 100;
    const x = toPdf.ox + w.x0 * toPdf.sx;
    const y = pageH - (toPdf.oy + w.y1 * toPdf.sy) + boxH * 0.15; // PDF y grows upwards
    page.pushOperators(
      pushGraphicsState(),
      beginText(),
      setFontAndSize(key, size),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setCharacterSqueeze(squeeze),
      moveText(x, y),
      showText(font.encodeText(text)),
      endText(),
      popGraphicsState(),
    );
  }
}

/** Build a PDF with one page per image. */
export async function buildPdf(pages: PdfPageInput[], opts: BuildOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer('Scanly');
  doc.setCreator('Scanly');
  if (opts.title) doc.setTitle(opts.title);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const margin = opts.margin ?? 0;

  for (const p of pages) {
    const img = p.type === 'jpeg' ? await doc.embedJpg(p.bytes) : await doc.embedPng(p.bytes);
    let pageW: number;
    let pageH: number;
    if (p.pageSizePt) {
      [pageW, pageH] = p.pageSizePt;
    } else if (!opts.pageSize || opts.pageSize === 'fit') {
      // page as wide as A4, height following the image's shape
      pageW = SIZES.a4[0];
      pageH = (pageW * p.height) / p.width;
    } else {
      [pageW, pageH] = SIZES[opts.pageSize];
      if (p.width > p.height) [pageW, pageH] = [pageH, pageW]; // landscape scan: landscape page
    }
    const page = doc.addPage([pageW, pageH]);
    const scale = Math.min((pageW - 2 * margin) / p.width, (pageH - 2 * margin) / p.height);
    const w = p.width * scale;
    const h = p.height * scale;
    const ox = (pageW - w) / 2;
    const oy = (pageH - h) / 2; // from the top (centred)
    page.drawImage(img, { x: ox, y: pageH - oy - h, width: w, height: h });
    if (p.words?.length) addTextLayer(page, font, p.words, { sx: scale, sy: scale, ox, oy });
  }
  return doc.save();
}

/** Join several PDFs into one, in order. */
export async function mergePdfs(files: Uint8Array[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (const f of files) {
    const src = await PDFDocument.load(f);
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const p of copied) out.addPage(p);
  }
  return out.save();
}

/**
 * Read page ranges like "1-3, 5, 8-" (1-based) into groups of 0-based page indexes.
 * Each comma-separated part becomes one output file.
 */
export function parseRanges(input: string, pageCount: number): number[][] {
  const groups: number[][] = [];
  for (const raw of input.split(/[,;]/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    let from: number;
    let to: number;
    if (m) {
      from = m[1] ? Number(m[1]) : 1;
      to = m[2] ? Number(m[2]) : pageCount;
    } else if (/^\d+$/.test(part)) {
      from = to = Number(part);
    } else {
      throw new Error(`"${part}" is not a page or range (use e.g. 1-3, 5, 8-)`);
    }
    if (from < 1 || to > pageCount || from > to) throw new Error(`Pages ${part} are outside 1-${pageCount}`);
    groups.push(Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i));
  }
  if (!groups.length) throw new Error('Enter at least one page or range');
  return groups;
}

/** Make one PDF per group of pages. `groups` from parseRanges, or every page alone. */
export async function splitPdf(file: Uint8Array, groups: number[][] | 'each'): Promise<Uint8Array[]> {
  const src = await PDFDocument.load(file);
  const list = groups === 'each' ? src.getPageIndices().map((i) => [i]) : groups;
  const out: Uint8Array[] = [];
  for (const g of list) {
    const doc = await PDFDocument.create();
    for (const p of await doc.copyPages(src, g)) doc.addPage(p);
    out.push(await doc.save());
  }
  return out;
}

/** Password-protect a PDF (AES-256): it can't be opened without the password. */
export async function protectPdf(file: Uint8Array, password: string): Promise<Uint8Array> {
  if (!password) throw new Error('Enter a password');
  const doc = await PDFDocument.load(file);
  doc.encrypt({ userPassword: password, ownerPassword: password });
  return doc.save();
}

export async function pageCount(file: Uint8Array): Promise<number> {
  return (await PDFDocument.load(file, { ignoreEncryption: true })).getPageCount();
}
