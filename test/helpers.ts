import { createRequire } from 'node:module';
import type { Cv, Mat } from '../src/lib/cv';
import type { Quad } from '../src/lib/geometry';

let cvPromise: Promise<Cv> | null = null;
/** OpenCV for tests (the same build the app uses). */
export function loadCvForTests(): Promise<Cv> {
  if (!cvPromise) {
    const require = createRequire(import.meta.url);
    const mod = require('@techstark/opencv-js');
    cvPromise = Promise.resolve(mod).then(
      (cv: Cv) =>
        new Promise<Cv>((resolve) => {
          if (cv.Mat) resolve(cv);
          else cv.onRuntimeInitialized = () => resolve(cv);
        }),
    );
  }
  return cvPromise;
}

/**
 * A fake phone photo of a document: a page at `quad` on a darker, slightly noisy desk,
 * with lines of "text" on it and an optional shadow across one side.
 */
export function fakePhoto(cv: Cv, w: number, h: number, quad: Quad, opts: { desk?: number; shadow?: boolean } = {}): Mat {
  const desk = opts.desk ?? 70;
  const img = new cv.Mat(h, w, cv.CV_8UC4, new cv.Scalar(desk, desk - 5, desk - 10, 255));
  // desk noise
  const noise = new cv.Mat(h, w, cv.CV_8UC4, new cv.Scalar(0, 0, 0, 0));
  const nd = noise.data as Uint8Array;
  let seed = 12345; // deterministic noise so test results are stable
  for (let i = 0; i < nd.length; i++) {
    if (i % 4 === 3) continue; // leave alpha alone
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    nd[i] = seed % 26;
  }
  cv.add(img, noise, img);
  noise.delete();
  // the page
  const pts = cv.matFromArray(4, 1, cv.CV_32SC2, quad.flatMap((p) => [Math.round(p.x), Math.round(p.y)]));
  const vec = new cv.MatVector();
  vec.push_back(pts);
  cv.fillPoly(img, vec, new cv.Scalar(235, 235, 230, 255));
  vec.delete();
  pts.delete();
  // text lines inside the page (in the page's own direction)
  const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  for (let i = 1; i <= 12; i++) {
    const t = i / 14;
    const left = lerp(quad[0], quad[3], t);
    const right = lerp(quad[1], quad[2], t);
    const a = lerp(left, right, 0.12);
    const b = lerp(left, right, i % 3 === 0 ? 0.6 : 0.88);
    cv.line(img, new cv.Point(Math.round(a.x), Math.round(a.y)), new cv.Point(Math.round(b.x), Math.round(b.y)), new cv.Scalar(30, 30, 30, 255), 3);
  }
  if (opts.shadow) {
    // darken the right part of the picture, like a hand's shadow
    const roi = img.roi(new cv.Rect(Math.round(w * 0.55), 0, Math.round(w * 0.45), h));
    roi.convertTo(roi, -1, 0.55, 0);
    roi.delete();
  }
  return img;
}

export const meanCornerError = (a: Quad, b: Quad) => a.reduce((s, p, i) => s + Math.hypot(p.x - b[i].x, p.y - b[i].y), 0) / 4;
