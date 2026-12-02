// Icon designs for Papyr. Each is shade(u, v, bleed) -> [r, g, b, a] | null on the unit square.
// `bleed` = maskable icon: fill the whole square and keep the drawing inside the safe zone.

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * Math.min(1, Math.max(0, t)));
const inRound = (u, v, x0, y0, x1, y1, r) => {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
};
const tileShape = (u, v, bleed) => bleed || inRound(u, v, 0.03, 0.03, 0.97, 0.97, 0.22);
/** Map tile coords into the drawing (shrunk for maskable icons). */
const inner = (u, v, bleed) => {
  const k = bleed ? 0.8 : 1;
  return [0.5 + (u - 0.5) / k, 0.5 + (v - 0.5) / k];
};
const brackets = (U, V, a0 = 0.16, len = 0.15, t = 0.035) => {
  for (const [cx, cy, sx, sy] of [[a0, a0, 1, 1], [1 - a0, a0, -1, 1], [a0, 1 - a0, 1, -1], [1 - a0, 1 - a0, -1, -1]]) {
    const dx = (U - cx) * sx;
    const dy = (V - cy) * sy;
    if ((dx >= 0 && dx <= len && dy >= 0 && dy <= t) || (dy >= 0 && dy <= len && dx >= 0 && dx <= t)) return true;
  }
  return false;
};

/** A: a papyrus scroll (rolled at top and bottom) inside scanner brackets, on deep green. */
function scroll(u, v, bleed) {
  if (!tileShape(u, v, bleed)) return null;
  const bg = mix(hex('#17635b'), hex('#0a2f2c'), (u + v) / 2);
  const [U, V] = inner(u, v, bleed);
  const roll = (y0) => inRound(U, V, 0.25, y0, 0.75, y0 + 0.1, 0.05);
  if (roll(0.2) || roll(0.7)) {
    const local = ((V - 0.2) % 0.5) / 0.1; // shade the roll like a cylinder
    return [...mix(hex('#f3e2bd'), hex('#c9a66b'), Math.abs(local - 0.45) * 1.6), 1];
  }
  if (U > 0.3 && U < 0.7 && V > 0.27 && V < 0.73) {
    for (const [ly, end] of [[0.37, 0.64], [0.45, 0.64], [0.53, 0.64], [0.61, 0.54]]) {
      if (V > ly && V < ly + 0.03 && U > 0.36 && U < end) return [...hex('#9a7440'), 1];
    }
    return [...hex('#f8ecd2'), 1];
  }
  if (brackets(U, V)) return [...hex('#6ee7c8'), 1];
  return [...bg, 1];
}

/** B: a page with a folded corner and a bold "P", on violet-blue. */
function pPage(u, v, bleed) {
  if (!tileShape(u, v, bleed)) return null;
  const bg = mix(hex('#7c3aed'), hex('#2453d8'), (u + v) / 2);
  const [U, V] = inner(u, v, bleed);
  const fold = U > 0.6 && V < 0.31 && U - 0.6 > V - 0.18; // the corner folded over
  if (inRound(U, V, 0.26, 0.18, 0.74, 0.82, 0.05) && !(U - 0.6 > 0.31 - V + 0.0 && U > 0.6 && V < 0.31 && U + (0.31 - V) > 0.74)) {
    if (fold) return [...hex('#c7d2fe'), 1];
    const ink = hex('#5b30d6');
    if (U > 0.37 && U < 0.46 && V > 0.32 && V < 0.7) return [...ink, 1]; // the stem
    const r = Math.hypot(U - 0.49, V - 0.43);
    if (U > 0.44 && r < 0.115 && r > 0.055) return [...ink, 1]; // the bowl
    if (U > 0.44 && U < 0.5 && ((V > 0.315 && V < 0.375) || (V > 0.485 && V < 0.545))) return [...ink, 1]; // join bowl to stem
    return [1, 1, 1, 1];
  }
  return [...bg, 1];
}

/** C: a warm page with a glowing scan line passing over it, on amber. */
function scanLine(u, v, bleed) {
  if (!tileShape(u, v, bleed)) return null;
  const bg = mix(hex('#fbbf24'), hex('#ea6a12'), u * 0.4 + v * 0.6);
  const [U, V] = inner(u, v, bleed);
  const beam = Math.abs(V - 0.52);
  if (U > 0.16 && U < 0.84 && beam < 0.018) return [1, 1, 1, 1];
  let base = bg;
  if (inRound(U, V, 0.28, 0.2, 0.72, 0.8, 0.035)) {
    base = hex('#fff8ea');
    for (const [ly, end] of [[0.3, 0.64], [0.38, 0.64], [0.6, 0.64], [0.68, 0.52]]) {
      if (V > ly && V < ly + 0.03 && U > 0.35 && U < end) base = hex('#b4530a');
    }
  }
  // soft glow around the beam
  const glow = U > 0.12 && U < 0.88 ? Math.max(0, 1 - beam / 0.08) ** 2 * 0.55 : 0;
  return [...mix(base, [1, 1, 1], glow), 1];
}

export const designs = { scroll, pPage, scanLine };
