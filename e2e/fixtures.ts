// Test files made on the fly: a "photo" of a document (PNG) and small PDFs.
import { deflateSync } from 'node:zlib';
import { fakePhoto, loadCvForTests } from '../test/helpers';
import { buildPdf } from '../src/lib/pdf';
import type { Quad } from '../src/lib/geometry';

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
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A phone-style photo of a tilted document on a desk. */
export async function documentPhoto(): Promise<Buffer> {
  const cv = await loadCvForTests();
  const quad: Quad = [{ x: 200, y: 120 }, { x: 760, y: 170 }, { x: 720, y: 1000 }, { x: 140, y: 950 }];
  const img = fakePhoto(cv, 900, 1100, quad, { shadow: true });
  const png = encodePng(img.cols, img.rows, new Uint8Array(img.data));
  img.delete();
  return png;
}

/** A small PDF with `n` pages. */
export async function samplePdf(n: number): Promise<Buffer> {
  const page = { bytes: new Uint8Array(encodePng(4, 6, new Uint8Array(4 * 6 * 4).fill(200))), type: 'png' as const, width: 400, height: 600 };
  return Buffer.from(await buildPdf(Array.from({ length: n }, () => page)));
}
