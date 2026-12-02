// Browser image helpers: files <-> canvases <-> OpenCV, and the page processing pipeline.
import { applyFilter, rotateMat, warpQuad, type Cv, type FilterName } from './cv';
import type { Quad } from './geometry';

export type Rotation = 0 | 90 | 180 | 270;

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Decode a photo (respecting the phone's orientation) into a canvas no larger than maxSide. */
export async function blobToCanvas(blob: Blob, maxSide = 4000): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = makeCanvas(bmp.width * scale, bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/jpeg', quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality));
}

/** A smaller copy, e.g. for thumbnails. */
export function downscale(c: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(c.width, c.height));
  if (s === 1) return c;
  const out = makeCanvas(c.width * s, c.height * s);
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

export function matToCanvas(cv: Cv, mat: unknown): HTMLCanvasElement {
  const c = document.createElement('canvas');
  cv.imshow(c, mat);
  return c;
}

/**
 * The scanning pipeline for one page: straighten the area inside `quad`, rotate, apply the
 * filter. Returns the finished page image plus a thumbnail.
 */
export async function processPage(
  cv: Cv,
  original: HTMLCanvasElement,
  quad: Quad,
  rotation: Rotation,
  filter: FilterName,
): Promise<{ processed: Blob; thumb: Blob; width: number; height: number }> {
  const src = cv.imread(original);
  const flat = warpQuad(cv, src, quad);
  src.delete();
  const turned = rotateMat(cv, flat, rotation);
  flat.delete();
  const filtered = applyFilter(cv, turned, filter);
  turned.delete();
  const canvas = matToCanvas(cv, filtered);
  filtered.delete();
  const [processed, thumb] = await Promise.all([
    canvasToBlob(canvas, 'image/jpeg', 0.92),
    canvasToBlob(downscale(canvas, 360), 'image/jpeg', 0.8),
  ]);
  return { processed, thumb, width: canvas.width, height: canvas.height };
}

export const blobUrl = (() => {
  // one object URL per blob, released when no longer used
  const cache = new WeakMap<Blob, string>();
  return (b: Blob) => {
    let u = cache.get(b);
    if (!u) {
      u = URL.createObjectURL(b);
      cache.set(b, u);
    }
    return u;
  };
})();
