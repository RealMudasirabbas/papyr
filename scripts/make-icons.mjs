// Draws the app icon as PNGs (no image tools needed).
// Usage: node scripts/make-icons.mjs [design]  -> public/icon-*.png, apple-touch-icon.png, favicon.png
// Designs live in scripts/icon-designs.mjs; compare them with scripts/preview-icons.mjs.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { designs } from './icon-designs.mjs';

export const DEFAULT_DESIGN = 'scroll';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

export function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Render a design to RGBA, 4x4 supersampled for smooth edges. */
export function renderRgba(shade, size, bleed = false) {
  const SS = 4;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const c = shade((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, bleed);
          if (c) (r += c[0]), (g += c[1]), (b += c[2]), (a += 1);
        }
      if (a) buf.set([Math.round((r / a) * 255), Math.round((g / a) * 255), Math.round((b / a) * 255), Math.round((a / SS / SS) * 255)], (y * size + x) * 4);
    }
  return buf;
}

export function makeIcons(design = DEFAULT_DESIGN) {
  const shade = designs[design];
  if (!shade) throw new Error(`Unknown design "${design}". Options: ${Object.keys(designs).join(', ')}`);
  const png = (s, bleed = false) => encodePng(s, s, renderRgba(shade, s, bleed));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'icon-192.png'), png(192));
  writeFileSync(path.join(OUT, 'icon-512.png'), png(512));
  writeFileSync(path.join(OUT, 'icon-maskable-512.png'), png(512, true));
  writeFileSync(path.join(OUT, 'apple-touch-icon.png'), png(180, true));
  writeFileSync(path.join(OUT, 'favicon.png'), png(64));
  console.log(`Icons (${design}) written to ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) makeIcons(process.argv[2]);
