import { describe, it, expect } from 'vitest';
import { deflateSync } from 'node:zlib';
import { PDFDocument } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf, mergePdfs, splitPdf, protectPdf, parseRanges, pageCount, type PdfPageInput } from '../src/lib/pdf';

// tiny PNG encoder for test images (no canvas in Node)
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(w: number, h: number, shade = 200): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h, shade);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]),
  );
}
const page = (w: number, h: number, words?: PdfPageInput['words']): PdfPageInput => ({ bytes: png(w, h), type: 'png', width: w, height: h, words });

async function textOf(bytes: Uint8Array, password?: string): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), password }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim());
  }
  return out;
}

describe('building PDFs', () => {
  it('one page per scan; "fit" follows the image shape, A4 is A4 (landscape scans turn the page)', async () => {
    const fit = await PDFDocument.load(await buildPdf([page(400, 600), page(600, 300)], { pageSize: 'fit' }));
    expect(fit.getPageCount()).toBe(2);
    const [a, b] = fit.getPages();
    expect(a.getWidth()).toBeCloseTo(595.28, 1);
    expect(a.getHeight()).toBeCloseTo(595.28 * 1.5, 1);
    expect(b.getHeight()).toBeCloseTo(595.28 / 2, 1);

    const a4 = await PDFDocument.load(await buildPdf([page(400, 600), page(600, 300)], { pageSize: 'a4', title: 'Receipts' }));
    expect(a4.getPages()[0].getSize()).toEqual({ width: 595.28, height: 841.89 });
    expect(a4.getPages()[1].getSize()).toEqual({ width: 841.89, height: 595.28 });
    expect(a4.getTitle()).toBe('Receipts');
  });

  it('recognised text becomes an invisible, searchable text layer', async () => {
    const words = [
      { text: 'Invoice', x0: 40, y0: 40, x1: 200, y1: 80 },
      { text: 'Total:', x0: 40, y0: 400, x1: 140, y1: 430 },
      { text: '1,250.00', x0: 160, y0: 400, x1: 330, y1: 430 },
      { text: 'café', x0: 40, y0: 500, x1: 120, y1: 530 }, // accents are simplified for the built-in font
    ];
    const bytes = await buildPdf([page(600, 800, words)]);
    const [text] = await textOf(bytes);
    expect(text).toContain('Invoice');
    expect(text).toContain('Total: 1,250.00');
    expect(text).toContain('cafe');
  });
});

describe('PDF tools', () => {
  const three = () => buildPdf([page(100, 100), page(100, 200), page(100, 300)]);

  it('merges in order', async () => {
    const merged = await mergePdfs([await three(), await buildPdf([page(300, 100)])]);
    const doc = await PDFDocument.load(merged);
    expect(doc.getPageCount()).toBe(4);
    expect(doc.getPages()[3].getWidth()).toBeGreaterThan(doc.getPages()[3].getHeight());
  });

  it('reads page ranges', () => {
    expect(parseRanges('1-2, 3', 5)).toEqual([[0, 1], [2]]);
    expect(parseRanges('4-', 5)).toEqual([[3, 4]]);
    expect(parseRanges('-2', 5)).toEqual([[0, 1]]);
    expect(() => parseRanges('2-9', 5)).toThrow(/outside/);
    expect(() => parseRanges('abc', 5)).toThrow(/not a page/);
    expect(() => parseRanges(' ', 5)).toThrow();
  });

  it('splits by ranges or into single pages', async () => {
    const parts = await splitPdf(await three(), parseRanges('1-2, 3', 3));
    expect(await Promise.all(parts.map(pageCount))).toEqual([2, 1]);
    const each = await splitPdf(await three(), 'each');
    expect(each.length).toBe(3);
    // page 3 (the tallest) is the third file
    const third = await PDFDocument.load(each[2]);
    expect(third.getPages()[0].getHeight()).toBeGreaterThan(third.getPages()[0].getWidth());
  });

  it('password protection: opens with the password, not without', async () => {
    const words = [{ text: 'Secret', x0: 10, y0: 10, x1: 90, y1: 40 }];
    const locked = await protectPdf(await buildPdf([page(100, 100, words)]), 'hunter2');
    await expect(pdfjs.getDocument({ data: locked.slice() }).promise).rejects.toThrow(/password/i);
    await expect(pdfjs.getDocument({ data: locked.slice(), password: 'wrong' }).promise).rejects.toThrow(/password/i);
    expect(await textOf(locked, 'hunter2')).toEqual(['Secret']);
    await expect(protectPdf(locked.slice(), '')).rejects.toThrow(/password/);
  });
});
