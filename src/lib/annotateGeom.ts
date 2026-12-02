// Geometry of annotations when their page is rotated. Kept free of browser APIs so it's testable.
import type { Annotation } from './annotate';

/**
 * Move annotations along with a page rotated clockwise by `steps` × 90°.
 * W, H: the page size in pixels *before* rotating.
 * - Highlights and pen strokes turn with the paper (they're marks on it).
 * - Signatures and text stay upright and keep their size, but move to the same spot on the paper.
 */
export function rotateAnnotations(list: Annotation[], steps: number, W: number, H: number): Annotation[] {
  let out = list;
  let w = W;
  let h = H;
  for (let s = 0; s < ((steps % 4) + 4) % 4; s++) {
    out = out.map((a) => rotate90(a, w, h));
    [w, h] = [h, w];
  }
  return out;
}

/** One 90° clockwise turn of a page that is W x H pixels (it becomes H x W). */
function rotate90(a: Annotation, W: number, H: number): Annotation {
  if (a.kind === 'highlight' || a.kind === 'ink') {
    // the box turns with the paper: a point (x, y) moves to (1 - y, x)
    const turned = { ...a, x: 1 - (a.y + a.h), y: a.x, w: a.h, h: a.w };
    if (a.kind === 'ink') return { ...turned, points: a.points.map(([px, py]) => [1 - py, px] as [number, number]) } as Annotation;
    return turned as Annotation;
  }
  // upright items: same physical size, centre moves with the paper
  const cx = a.x + a.w / 2;
  const cy = a.y + a.h / 2;
  const w = (a.w * W) / H; // new page is H wide
  const h = (a.h * H) / W; // and W tall
  return { ...a, x: 1 - cy - w / 2, y: cx - h / 2, w, h } as Annotation;
}
