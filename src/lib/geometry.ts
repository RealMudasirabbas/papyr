// Page-corner geometry, kept free of OpenCV so it's easy to test.

export type Pt = { x: number; y: number };
/** A page outline: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Put four corners in the order top-left, top-right, bottom-right, bottom-left. */
export function orderCorners(pts: Pt[]): Quad {
  if (pts.length !== 4) throw new Error('Need exactly 4 corners');
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...pts].sort((a, b) => a.y - a.x - (b.y - b.x));
  const tl = bySum[0];
  const br = bySum[3];
  const tr = byDiff[0];
  const bl = byDiff[3];
  // Degenerate shapes (e.g. a diamond) can pick the same point twice: fall back to angle order.
  if (new Set([tl, tr, br, bl]).size < 4) {
    const cx = pts.reduce((a, p) => a + p.x, 0) / 4;
    const cy = pts.reduce((a, p) => a + p.y, 0) / 4;
    const s = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    // atan2 order starts near the left; rotate so the first is the top-left-most
    const start = s.reduce((best, p, i) => (p.x + p.y < s[best].x + s[best].y ? i : best), 0);
    return [0, 1, 2, 3].map((i) => s[(start + i) % 4]) as Quad;
  }
  return [tl, tr, br, bl];
}

/** Area of a quadrilateral (shoelace formula). */
export function quadArea(q: Quad): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** True if the four corners make a convex shape (a page can't be bent inwards). */
export function isConvex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross !== 0) {
      if (sign === 0) sign = Math.sign(cross);
      else if (Math.sign(cross) !== sign) return false;
    }
  }
  return true;
}

/** The whole image (slightly inset) as a page outline: used when no page is found. */
export function defaultQuad(w: number, h: number, inset = 0.02): Quad {
  const dx = w * inset;
  const dy = h * inset;
  return [
    { x: dx, y: dy },
    { x: w - dx, y: dy },
    { x: w - dx, y: h - dy },
    { x: dx, y: h - dy },
  ];
}

/** Output size of the straightened page: the longer of each pair of opposite sides. */
export function warpSize(q: Quad, maxSide = 3000): { width: number; height: number } {
  const w = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  const h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Corners after rotating an image of size w x h by 90° clockwise. */
export function rotateQuad90(q: Quad, h: number): Quad {
  return orderCorners(q.map((p) => ({ x: h - p.y, y: p.x })));
}

export const scaleQuad = (q: Quad, s: number): Quad => q.map((p) => ({ x: p.x * s, y: p.y * s })) as Quad;
