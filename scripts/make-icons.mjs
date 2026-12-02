// Draws the app icon (a page with scanner corner brackets on a green tile) as PNGs + SVG.
// Usage: node scripts/make-icons.mjs  -> public/icon-*.png, apple-touch-icon.png, favicon.svg
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const inRound = (u, v, x0, y0, x1, y1, r) => {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
};

/** The design, on the unit square. `bleed`: full-square background (maskable icons). */
function shade(u, v, bleed) {
  const tile = bleed || inRound(u, v, 0.03, 0.03, 0.97, 0.97, 0.22);
  if (!tile) return null;
  const bg = mix(hex('#18c08a'), hex('#0b7d57'), (u + v) / 2);
  const white = [1, 1, 1];
  const k = bleed ? 0.78 : 1; // keep the drawing inside the maskable safe zone
  const U = 0.5 + (u - 0.5) / k;
  const V = 0.5 + (v - 0.5) / k;
  // page with a folded corner
  const inPage = U > 0.33 && U < 0.67 && V > 0.28 && V < 0.72 && !(U - 0.57 > 0.72 - 0.28 - (V - 0.28) && U > 0.57 && V < 0.38);
  if (inPage) {
    // text lines on the page
    for (const ly of [0.44, 0.52, 0.6]) if (V > ly && V < ly + 0.03 && U > 0.39 && U < (ly === 0.6 ? 0.52 : 0.61)) return [...bg, 1];
    return [...white, 1];
  }
  // scanner corner brackets
  const t = 0.035;
  const brackets = [
    [0.2, 0.2, 1, 1],
    [0.8, 0.2, -1, 1],
    [0.2, 0.8, 1, -1],
    [0.8, 0.8, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of brackets) {
    const dx = (U - cx) * sx;
    const dy = (V - cy) * sy;
    if ((dx >= 0 && dx <= 0.16 && dy >= 0 && dy <= t) || (dy >= 0 && dy <= 0.16 && dx >= 0 && dx <= t)) return [...white, 1];
  }
  return [...bg, 1];
}

function render(size, bleed = false) {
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
      const i = (y * size + x) * 4;
      if (a) buf.set([Math.round((r / a) * 255), Math.round((g / a) * 255), Math.round((b / a) * 255), Math.round((a / SS / SS) * 255)], i);
    }
  return png(size, buf);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, 'icon-192.png'), render(192));
writeFileSync(path.join(OUT, 'icon-512.png'), render(512));
writeFileSync(path.join(OUT, 'icon-maskable-512.png'), render(512, true));
writeFileSync(path.join(OUT, 'apple-touch-icon.png'), render(180, true));
writeFileSync(
  path.join(OUT, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#18c08a"/><stop offset="1" stop-color="#0b7d57"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g)"/><path d="M21 18h16l6 6v22H21z" fill="#fff"/><path d="M25 28h14M25 33h14M25 38h8" stroke="#13a374" stroke-width="2.4"/><path d="M13 22v-9h9M51 22v-9h-9M13 42v9h9M51 42v9h-9" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`,
);
console.log('Icons written to', OUT);
