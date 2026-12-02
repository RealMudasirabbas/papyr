// Text recognition on the device (Tesseract). The engine and the language data (~10-20 MB)
// download the first time it's used, then they're cached for offline use.
import { createWorker, type Worker } from 'tesseract.js';
import type { OcrWord } from './pdf';

export const LANGUAGES = [
  { id: 'eng', label: 'English' },
  { id: 'urd', label: 'Urdu' },
  { id: 'ara', label: 'Arabic' },
  { id: 'hin', label: 'Hindi' },
  { id: 'fra', label: 'French' },
  { id: 'deu', label: 'German' },
  { id: 'spa', label: 'Spanish' },
];

let current: { lang: string; worker: Promise<Worker> } | null = null;

function worker(lang: string, onProgress?: (p: number, status: string) => void): Promise<Worker> {
  if (current?.lang === lang) return current.worker;
  current?.worker.then((w) => w.terminate()).catch(() => {});
  const w = createWorker(lang, 1, {
    logger: (m: { status: string; progress: number }) => onProgress?.(m.progress, m.status),
  });
  current = { lang, worker: w };
  w.catch(() => (current = null));
  return w;
}

export type OcrResult = { text: string; words: OcrWord[] };

/** Recognise the text on an image. `words` carry their position in the image's pixels. */
export async function recognize(image: HTMLCanvasElement | Blob, lang = 'eng', onProgress?: (p: number, status: string) => void): Promise<OcrResult> {
  const w = await worker(lang, onProgress);
  const { data } = await w.recognize(image, {}, { text: true, blocks: true });
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const word of line.words) {
          if (word.confidence < 30 || !word.text.trim()) continue;
          const { x0, y0, x1, y1 } = word.bbox;
          words.push({ text: word.text, x0, y0, x1, y1 });
        }
      }
    }
  }
  return { text: (data.text ?? '').trim(), words };
}
