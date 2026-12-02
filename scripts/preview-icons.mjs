// Renders all icon designs side by side (256 px and phone-home-screen size 48 px) -> icon-options.png
import { writeFileSync } from 'node:fs';
import { designs } from './icon-designs.mjs';
import { renderRgba, encodePng } from './make-icons.mjs';

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(designs);
const BIG = 256, SMALL = 48, PAD = 24;
const W = names.length * (BIG + PAD) + PAD;
const H = BIG + SMALL + PAD * 3;
const canvas = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i++) canvas.set([236, 239, 244, 255], i * 4);
const blit = (src, size, ox, oy) => {
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4, d = ((oy + y) * W + ox + x) * 4, a = src[s + 3] / 255;
      for (let c = 0; c < 3; c++) canvas[d + c] = Math.round(src[s + c] * a + canvas[d + c] * (1 - a));
    }
};
names.forEach((n, i) => {
  const ox = PAD + i * (BIG + PAD);
  blit(renderRgba(designs[n], BIG), BIG, ox, PAD);
  blit(renderRgba(designs[n], SMALL), SMALL, ox + (BIG - SMALL) / 2, BIG + PAD * 2);
});
const out = process.env.OUT ?? 'icon-options.png';
writeFileSync(out, encodePng(W, H, canvas));
console.log('Options:', names.join(', '), '->', out);
