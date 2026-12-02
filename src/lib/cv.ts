// Document image processing with OpenCV: find the page, straighten it, clean it up.
// Every function takes `cv` as a parameter so the same code runs in the browser and in tests.
import { defaultQuad, isConvex, orderCorners, quadArea, warpSize, type Pt, type Quad } from './geometry';

// OpenCV's JS typings are huge and incomplete; a light alias keeps this file readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Cv = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Mat = any;

export type FilterName = 'original' | 'magic' | 'gray' | 'bw';
export const FILTERS: { id: FilterName; label: string }[] = [
  { id: 'magic', label: 'Enhanced' },
  { id: 'original', label: 'Original' },
  { id: 'gray', label: 'Grayscale' },
  { id: 'bw', label: 'Black & white' },
];

/** Run `fn`, then free every OpenCV object created inside it (they live outside JS memory). */
function scoped<T>(fn: (track: <M>(m: M) => M) => T): T {
  const made: { delete(): void }[] = [];
  const track = <M,>(m: M) => (made.push(m as unknown as { delete(): void }), m);
  try {
    return fn(track);
  } finally {
    for (const m of made) m.delete();
  }
}

const toGray = (cv: Cv, src: Mat, dst: Mat) => {
  const ch = src.channels();
  if (ch === 4) cv.cvtColor(src, dst, cv.COLOR_RGBA2GRAY);
  else if (ch === 3) cv.cvtColor(src, dst, cv.COLOR_RGB2GRAY);
  else src.copyTo(dst);
};

/** Points of a 4-point contour, as JS numbers. */
function quadFromMat(m: Mat, scale: number): Quad {
  const d = m.data32S;
  const pts: Pt[] = [];
  for (let i = 0; i < 4; i++) pts.push({ x: d[i * 2] / scale, y: d[i * 2 + 1] / scale });
  return orderCorners(pts);
}

/**
 * Find the page in a photo. Returns its four corners in the photo's own pixel coordinates,
 * or null if no page-like shape was found (the caller then uses the whole photo).
 *
 * How: shrink the photo (fast and less noisy), blur, find edges, then look for the largest
 * convex 4-cornered outline. Two edge strategies are tried, because a white page on a light
 * desk and a page on a dark desk behave differently.
 */
export function detectDocument(cv: Cv, src: Mat): Quad | null {
  return scoped((t) => {
    const maxDim = 500;
    const scale = Math.min(1, maxDim / Math.max(src.cols, src.rows));
    const small = t(new cv.Mat());
    cv.resize(src, small, new cv.Size(Math.round(src.cols * scale), Math.round(src.rows * scale)), 0, 0, cv.INTER_AREA);
    const gray = t(new cv.Mat());
    toGray(cv, small, gray);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    const imgArea = small.cols * small.rows;
    const kernel = t(cv.Mat.ones(3, 3, cv.CV_8U));

    const strategies: ((out: Mat) => void)[] = [
      (out) => {
        cv.Canny(gray, out, 50, 150);
        cv.dilate(out, out, kernel, new cv.Point(-1, -1), 2);
      },
      (out) => {
        cv.threshold(gray, out, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
        cv.morphologyEx(out, out, cv.MORPH_CLOSE, kernel, new cv.Point(-1, -1), 3);
      },
    ];

    let fallback: Quad | null = null;
    for (const strategy of strategies) {
      const edges = t(new cv.Mat());
      strategy(edges);
      const contours = t(new cv.MatVector());
      const hierarchy = t(new cv.Mat());
      cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

      const list: { i: number; area: number }[] = [];
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i);
        list.push({ i, area: cv.contourArea(c) });
        c.delete();
      }
      list.sort((a, b) => b.area - a.area);

      for (const { i, area } of list.slice(0, 10)) {
        if (area < imgArea * 0.15) break;
        if (area > imgArea * 0.97) continue; // that's just the photo's own border, not a page
        const c = t(contours.get(i));
        const approx = t(new cv.Mat());
        cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true);
        if (approx.rows === 4 && cv.isContourConvex(approx)) {
          const q = quadFromMat(approx, scale);
          if (isConvex(q) && quadArea(q) > 0) return q;
        }
        // Rounded or slightly bent page: use the tightest rotated rectangle around it.
        if (!fallback && area >= imgArea * 0.2) {
          const rect = cv.minAreaRect(c);
          const pts = cv.RotatedRect.points(rect) as Pt[];
          fallback = orderCorners(pts.map((p) => ({ x: p.x / scale, y: p.y / scale })));
        }
      }
    }
    return fallback;
  });
}

/** Find the page, or use the whole photo if none is found. */
export function detectOrDefault(cv: Cv, src: Mat): { quad: Quad; found: boolean } {
  const q = detectDocument(cv, src);
  return q ? { quad: clampQuad(q, src.cols, src.rows), found: true } : { quad: defaultQuad(src.cols, src.rows), found: false };
}

export const clampQuad = (q: Quad, w: number, h: number): Quad =>
  q.map((p) => ({ x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) })) as Quad;

/** Straighten the page inside `q` into a flat rectangle (perspective correction). */
export function warpQuad(cv: Cv, src: Mat, q: Quad, maxSide = 3000): Mat {
  const { width, height } = warpSize(q, maxSide);
  return scoped((t) => {
    const from = t(cv.matFromArray(4, 1, cv.CV_32FC2, q.flatMap((p) => [p.x, p.y])));
    const to = t(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, width - 1, 0, width - 1, height - 1, 0, height - 1]));
    const m = t(cv.getPerspectiveTransform(from, to));
    const out = new cv.Mat();
    cv.warpPerspective(src, out, m, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar());
    return out;
  });
}

/**
 * Remove shadows and uneven lighting from one channel: estimate the paper background and
 * divide it out. The background is found with a morphological "closing", which erases thin
 * dark things (the ink) but keeps large edges sharp, so a sharp shadow edge doesn't turn into
 * a gray band, as it would with a blur. Done on a half-size copy for speed.
 */
function flattenChannel(cv: Cv, ch: Mat, out: Mat) {
  scoped((t) => {
    const f = 2;
    const small = t(new cv.Mat());
    cv.resize(ch, small, new cv.Size(Math.max(1, Math.round(ch.cols / f)), Math.max(1, Math.round(ch.rows / f))), 0, 0, cv.INTER_AREA);
    // wider than any pen stroke or letter line, relative to the page size
    const k = Math.min(31, Math.max(9, Math.round(Math.max(small.cols, small.rows) / 90) | 1));
    const kernel = t(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k)));
    cv.morphologyEx(small, small, cv.MORPH_CLOSE, kernel);
    cv.GaussianBlur(small, small, new cv.Size(3, 3), 0);
    const bg = t(new cv.Mat());
    cv.resize(small, bg, new cv.Size(ch.cols, ch.rows), 0, 0, cv.INTER_LINEAR);
    // result = ch / bg * 255  (paper becomes white, ink keeps its darkness relative to the paper)
    const chF = t(new cv.Mat());
    const bgF = t(new cv.Mat());
    ch.convertTo(chF, cv.CV_32F);
    bg.convertTo(bgF, cv.CV_32F, 1, 1);
    const q = t(new cv.Mat());
    cv.divide(chF, bgF, q, 255);
    q.convertTo(out, cv.CV_8U);
  });
}

/** Apply a scan filter. Input and output are RGBA images. */
export function applyFilter(cv: Cv, src: Mat, name: FilterName): Mat {
  return scoped((t) => {
    const out = new cv.Mat();
    if (name === 'original') {
      src.copyTo(out);
      return out;
    }
    if (name === 'gray') {
      const g = t(new cv.Mat());
      toGray(cv, src, g);
      cv.cvtColor(g, out, cv.COLOR_GRAY2RGBA);
      return out;
    }
    if (name === 'bw') {
      const g = t(new cv.Mat());
      toGray(cv, src, g);
      flattenChannel(cv, g, g);
      const block = Math.max(15, Math.round(Math.min(g.cols, g.rows) / 40) | 1);
      cv.adaptiveThreshold(g, g, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 12);
      cv.cvtColor(g, out, cv.COLOR_GRAY2RGBA);
      return out;
    }
    // 'magic': shadow-free, white paper, colours kept (like "Magic color")
    const rgb = t(new cv.Mat());
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    const planes = t(new cv.MatVector());
    cv.split(rgb, planes);
    const flat = t(new cv.MatVector());
    for (let i = 0; i < 3; i++) {
      const p = t(planes.get(i));
      const f = t(new cv.Mat());
      flattenChannel(cv, p, f);
      flat.push_back(f);
    }
    const merged = t(new cv.Mat());
    cv.merge(flat, merged);
    // a touch more contrast so text looks crisp
    merged.convertTo(merged, -1, 1.15, -20);
    cv.cvtColor(merged, out, cv.COLOR_RGB2RGBA);
    return out;
  });
}

export function rotateMat(cv: Cv, src: Mat, degrees: 0 | 90 | 180 | 270): Mat {
  const out = new cv.Mat();
  if (degrees === 0) src.copyTo(out);
  else cv.rotate(src, out, degrees === 90 ? cv.ROTATE_90_CLOCKWISE : degrees === 180 ? cv.ROTATE_180 : cv.ROTATE_90_COUNTERCLOCKWISE);
  return out;
}
