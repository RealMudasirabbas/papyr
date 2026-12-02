// Signatures, text, highlights and pen strokes drawn on top of a page.
// Positions are fractions of the page (0..1) so they survive re-cropping to another resolution.
import { blobToCanvas, makeCanvas } from './image';

type Box = { id: string; x: number; y: number; w: number; h: number };
export type Annotation =
  | (Box & { kind: 'image'; image: Blob }) // a signature or stamp
  | (Box & { kind: 'text'; text: string; color: string })
  | (Box & { kind: 'highlight'; color: string })
  | (Box & { kind: 'ink'; points: [number, number][]; color: string; width: number }); // points relative to the box

export const COLORS = ['#111111', '#1f4fd8', '#d62d2d', '#1c8c4a'];
export const HIGHLIGHTS = ['#ffe14d', '#7df0a5', '#7cc7ff', '#ff9ec7'];

/** Draw one annotation onto a canvas context covering a page of size W x H. */
export async function drawAnnotation(ctx: CanvasRenderingContext2D, a: Annotation, W: number, H: number, images: Map<Blob, CanvasImageSource>) {
  const x = a.x * W;
  const y = a.y * H;
  const w = a.w * W;
  const h = a.h * H;
  ctx.save();
  if (a.kind === 'image') {
    let img = images.get(a.image);
    if (!img) {
      img = await blobToCanvas(a.image);
      images.set(a.image, img);
    }
    ctx.drawImage(img, x, y, w, h);
  } else if (a.kind === 'text') {
    const lines = a.text.split('\n');
    const size = h / Math.max(1, lines.length) / 1.2;
    ctx.font = `${size}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
    ctx.fillStyle = a.color;
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => ctx.fillText(line, x, y + i * size * 1.2, w));
  } else if (a.kind === 'highlight') {
    ctx.globalCompositeOperation = 'multiply'; // marker look: text stays readable
    ctx.fillStyle = a.color;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x, y, w, h);
  } else if (a.kind === 'ink') {
    ctx.strokeStyle = a.color;
    ctx.lineWidth = a.width * W;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    a.points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * w, y + py * h) : ctx.moveTo(x + px * w, y + py * h)));
    ctx.stroke();
  }
  ctx.restore();
}

/** The finished page with all annotations drawn on it (for display and export). */
export async function renderWithAnnotations(processed: Blob, annotations: Annotation[], maxSide = 4000): Promise<HTMLCanvasElement> {
  const base = await blobToCanvas(processed, maxSide);
  if (!annotations.length) return base;
  const out = makeCanvas(base.width, base.height);
  const ctx = out.getContext('2d')!;
  ctx.drawImage(base, 0, 0);
  const images = new Map<Blob, CanvasImageSource>();
  for (const a of annotations) await drawAnnotation(ctx, a, out.width, out.height, images);
  return out;
}

/**
 * Turn a signature drawn on a pad into a clean image: crop to the ink and make the paper
 * transparent, so it sits naturally on the page.
 */
export function trimSignature(pad: HTMLCanvasElement): HTMLCanvasElement | null {
  const ctx = pad.getContext('2d')!;
  const { width, height } = pad;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // nothing drawn
  const pad8 = 8;
  minX = Math.max(0, minX - pad8);
  minY = Math.max(0, minY - pad8);
  maxX = Math.min(width - 1, maxX + pad8);
  maxY = Math.min(height - 1, maxY + pad8);
  const out = makeCanvas(maxX - minX + 1, maxY - minY + 1);
  out.getContext('2d')!.drawImage(pad, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
