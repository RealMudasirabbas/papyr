// On-device storage (IndexedDB): documents, their pages and saved signatures never leave the device.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { FilterName } from './cv';
import type { Quad } from './geometry';
import type { Rotation } from './image';
import type { OcrWord } from './pdf';
import type { Annotation } from './annotate';

export type Doc = { id: string; name: string; createdAt: number; updatedAt: number; pageIds: string[] };

export type Page = {
  id: string;
  docId: string;
  original: Blob; // the photo as taken (kept so the crop can be changed later)
  ow: number;
  oh: number;
  quad: Quad; // page corners in the original photo
  rotation: Rotation;
  filter: FilterName;
  processed: Blob; // the finished scan
  pw: number;
  ph: number;
  thumb: Blob;
  ocr?: { text: string; words: OcrWord[] }; // words in processed-image pixels
  annotations: Annotation[];
};

export type Signature = { id: string; image: Blob; createdAt: number };

interface Schema extends DBSchema {
  docs: { key: string; value: Doc; indexes: { updatedAt: number } };
  pages: { key: string; value: Page; indexes: { docId: string } };
  signatures: { key: string; value: Signature };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
const db = () =>
  // 'scanly' is the app's original name: kept so scans saved before the rename to Papyr stay
  (dbp ??= openDB<Schema>('scanly', 1, {
    upgrade(d) {
      d.createObjectStore('docs', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      d.createObjectStore('pages', { keyPath: 'id' }).createIndex('docId', 'docId');
      d.createObjectStore('signatures', { keyPath: 'id' });
    },
  }));

export const newId = () => crypto.randomUUID();

export async function listDocs(): Promise<Doc[]> {
  return (await (await db()).getAllFromIndex('docs', 'updatedAt')).reverse();
}

export const getDoc = async (id: string) => (await db()).get('docs', id);
export const getPage = async (id: string) => (await db()).get('pages', id);

export async function getPages(doc: Doc): Promise<Page[]> {
  const d = await db();
  const pages = await Promise.all(doc.pageIds.map((id) => d.get('pages', id)));
  return pages.filter((p): p is Page => !!p);
}

export function defaultName(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Scan ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
}

export async function createDoc(name = defaultName()): Promise<Doc> {
  const doc: Doc = { id: newId(), name, createdAt: Date.now(), updatedAt: Date.now(), pageIds: [] };
  await (await db()).put('docs', doc);
  return doc;
}

export async function saveDoc(doc: Doc): Promise<Doc> {
  const next = { ...doc, updatedAt: Date.now() };
  await (await db()).put('docs', next);
  return next;
}

export async function savePage(page: Page): Promise<void> {
  await (await db()).put('pages', page);
}

/** Add a page to a document (at the end, or at `index`). */
export async function addPage(docId: string, page: Page, index?: number): Promise<Doc> {
  const d = await db();
  const tx = d.transaction(['docs', 'pages'], 'readwrite');
  const doc = await tx.objectStore('docs').get(docId);
  if (!doc) throw new Error('Document not found');
  await tx.objectStore('pages').put(page);
  const ids = [...doc.pageIds];
  ids.splice(index ?? ids.length, 0, page.id);
  const next = { ...doc, pageIds: ids, updatedAt: Date.now() };
  await tx.objectStore('docs').put(next);
  await tx.done;
  return next;
}

export async function deletePage(docId: string, pageId: string): Promise<Doc> {
  const d = await db();
  const tx = d.transaction(['docs', 'pages'], 'readwrite');
  const doc = (await tx.objectStore('docs').get(docId))!;
  await tx.objectStore('pages').delete(pageId);
  const next = { ...doc, pageIds: doc.pageIds.filter((p) => p !== pageId), updatedAt: Date.now() };
  await tx.objectStore('docs').put(next);
  await tx.done;
  return next;
}

export async function deletePages(docId: string, pageIds: string[]): Promise<Doc> {
  const d = await db();
  const tx = d.transaction(['docs', 'pages'], 'readwrite');
  const doc = (await tx.objectStore('docs').get(docId))!;
  for (const id of pageIds) await tx.objectStore('pages').delete(id);
  const next = { ...doc, pageIds: doc.pageIds.filter((p) => !pageIds.includes(p)), updatedAt: Date.now() };
  await tx.objectStore('docs').put(next);
  await tx.done;
  return next;
}

export async function deleteDoc(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['docs', 'pages'], 'readwrite');
  const doc = await tx.objectStore('docs').get(id);
  for (const p of doc?.pageIds ?? []) await tx.objectStore('pages').delete(p);
  await tx.objectStore('docs').delete(id);
  await tx.done;
}

export const listSignatures = async () => (await (await db()).getAll('signatures')).sort((a, b) => b.createdAt - a.createdAt);
export const saveSignature = async (s: Signature) => (await db()).put('signatures', s);
export const deleteSignature = async (id: string) => (await db()).delete('signatures', id);

// ---- text search ----

/** For each document: all the text read from its pages, and how many pages haven't been read yet. */
export async function getDocTexts(): Promise<Map<string, { text: string; unread: string[] }>> {
  const d = await db();
  const out = new Map<string, { text: string; unread: string[] }>();
  let cursor = await d.transaction('pages').store.openCursor();
  while (cursor) {
    const p = cursor.value;
    const e = out.get(p.docId) ?? { text: '', unread: [] };
    if (p.ocr) e.text += p.ocr.text + '\n';
    else e.unread.push(p.id);
    out.set(p.docId, e);
    cursor = await cursor.continue();
  }
  return out;
}

// ---- backup / restore ----

/** Everything, for a backup file. */
export async function exportAll(): Promise<{ docs: Doc[]; pages: Page[]; signatures: Signature[] }> {
  const d = await db();
  return { docs: await d.getAll('docs'), pages: await d.getAll('pages'), signatures: await d.getAll('signatures') };
}

export type RestoreResult = { added: number; updated: number; skipped: number; signatures: number };

/**
 * Merge a backup into this device: new documents are added, documents that exist here are
 * replaced only if the backup's copy is newer, nothing is duplicated.
 */
export async function importAll(data: { docs: Doc[]; pages: Page[]; signatures: Signature[] }): Promise<RestoreResult> {
  const d = await db();
  const result: RestoreResult = { added: 0, updated: 0, skipped: 0, signatures: 0 };
  const pagesById = new Map(data.pages.map((p) => [p.id, p]));
  for (const doc of data.docs) {
    const tx = d.transaction(['docs', 'pages'], 'readwrite');
    const existing = await tx.objectStore('docs').get(doc.id);
    if (existing && existing.updatedAt >= doc.updatedAt) {
      result.skipped++;
      await tx.done;
      continue;
    }
    if (existing) for (const id of existing.pageIds) if (!doc.pageIds.includes(id)) await tx.objectStore('pages').delete(id);
    const pageIds: string[] = [];
    for (const id of doc.pageIds) {
      const p = pagesById.get(id);
      if (!p) continue; // a page missing from the backup is left out, not fatal
      await tx.objectStore('pages').put({ ...p, annotations: p.annotations ?? [] });
      pageIds.push(id);
    }
    await tx.objectStore('docs').put({ ...doc, pageIds });
    await tx.done;
    if (existing) result.updated++;
    else result.added++;
  }
  for (const s of data.signatures) {
    if (await d.get('signatures', s.id)) continue;
    await d.put('signatures', s);
    result.signatures++;
  }
  return result;
}

/** Ask the browser not to clear our storage when space runs low (needed on phones). */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported: fine */
  }
}
