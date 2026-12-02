// Reads text from pages in the background, one at a time, so documents become searchable
// without making you wait. Used after scanning when "Read text automatically" is on.
import { getPage, savePage, type Page } from './lib/db';
import { recognize } from './lib/ocr';
import { getSettings } from './lib/settings';

const queue: string[] = [];
let running = false;
const listeners = new Set<() => void>();

/** Same image as when reading started? (the page may be re-cropped or re-filtered meanwhile) */
const fingerprint = (p: Page) => `${p.pw}x${p.ph}:${p.processed.size}:${p.filter}:${p.rotation}`;

export function queueOcr(pageIds: string[]): void {
  for (const id of pageIds) if (!queue.includes(id)) queue.push(id);
  void run();
}

/** Queue pages for reading if the user turned automatic reading on. */
export function afterScan(pageIds: string[]): void {
  if (getSettings().autoOcr) queueOcr(pageIds);
}

export const ocrPending = () => queue.length + (running ? 1 : 0);

export function onOcrChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const id = queue.shift()!;
      try {
        const page = await getPage(id);
        if (!page || page.ocr) continue;
        const before = fingerprint(page);
        const ocr = await recognize(page.processed, getSettings().ocrLang);
        const fresh = await getPage(id);
        if (fresh && !fresh.ocr && fingerprint(fresh) === before) await savePage({ ...fresh, ocr });
        else if (fresh && !fresh.ocr) queue.push(id); // it changed while reading: read the new version
      } catch (e) {
        console.warn('Background text reading failed for a page', e);
      }
      listeners.forEach((l) => l());
    }
  } finally {
    running = false;
    listeners.forEach((l) => l());
  }
}
