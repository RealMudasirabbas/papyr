import { describe, it, expect } from 'vitest';
import { rotateAnnotations } from '../src/lib/annotateGeom';
import type { Annotation } from '../src/lib/annotate';

// a portrait page 1000 x 2000 px
const W = 1000;
const H = 2000;
const sig: Annotation = { id: 's', kind: 'image', image: new Blob(), x: 0.6, y: 0.8, w: 0.3, h: 0.05 };
const hl: Annotation = { id: 'h', kind: 'highlight', color: '#ff0', x: 0.1, y: 0.2, w: 0.5, h: 0.02 };
const ink: Annotation = { id: 'i', kind: 'ink', color: '#000', width: 0.004, x: 0.2, y: 0.4, w: 0.2, h: 0.1, points: [[0, 0], [1, 1]] };

const px = (a: Annotation, w: number, h: number) => ({ x: a.x * w, y: a.y * h, w: a.w * w, h: a.h * h });
const centre = (a: Annotation, w: number, h: number) => ({ x: (a.x + a.w / 2) * w, y: (a.y + a.h / 2) * h });

describe('rotating a page moves its annotations with it', () => {
  it('a signature stays upright, keeps its size, and stays on the same spot of the paper', () => {
    const [r] = rotateAnnotations([sig], 1, W, H); // page becomes 2000 x 1000
    const before = px(sig, W, H);
    const after = px(r, H, W);
    expect(after.w).toBeCloseTo(before.w, 6); // 300 px wide before and after
    expect(after.h).toBeCloseTo(before.h, 6);
    // the paper point under the signature's centre: (x, y) -> (H - y, x) in pixels
    const c0 = centre(sig, W, H);
    const c1 = centre(r, H, W);
    expect(c1.x).toBeCloseTo(H - c0.y, 6);
    expect(c1.y).toBeCloseTo(c0.x, 6);
  });

  it('a highlight turns with the paper', () => {
    const [r] = rotateAnnotations([hl], 1, W, H);
    const b = px(hl, W, H);
    const a = px(r, H, W);
    expect(a.w).toBeCloseTo(b.h, 6); // a wide, flat highlight becomes tall and thin
    expect(a.h).toBeCloseTo(b.w, 6);
  });

  it('pen strokes turn with the paper', () => {
    const [r] = rotateAnnotations([ink], 1, W, H);
    expect(r.kind === 'ink' && r.points).toEqual([[1, 0], [0, 1]]);
  });

  it('four quarter turns bring everything back', () => {
    const back = rotateAnnotations([sig, hl, ink], 4, W, H);
    for (const [i, a] of back.entries()) {
      const o = [sig, hl, ink][i];
      for (const k of ['x', 'y', 'w', 'h'] as const) expect(a[k]).toBeCloseTo(o[k], 9);
    }
    const twice = rotateAnnotations(rotateAnnotations([sig], 1, W, H), 1, H, W);
    const once = rotateAnnotations([sig], 2, W, H);
    expect(twice[0].x).toBeCloseTo(once[0].x, 9);
  });
});
