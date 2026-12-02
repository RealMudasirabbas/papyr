import { describe, it, expect } from 'vitest';
import { packBackup, unpackBackup, backupFileName } from '../src/lib/backup';

const img = (bytes: number[], type = 'image/jpeg') => new Blob([new Uint8Array(bytes)], { type });
const bytesOf = async (b: Blob) => [...new Uint8Array(await b.arrayBuffer())];

describe('backup files', () => {
  const data = {
    docs: [{ id: 'd1', name: 'Receipts – March', createdAt: 1, updatedAt: 2, pageIds: ['p1', 'p2'] }],
    pages: [
      {
        id: 'p1', docId: 'd1', original: img([1, 2, 3]), processed: img([4, 5]), thumb: img([6]),
        quad: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }], rotation: 90, filter: 'bw',
        ocr: { text: 'Total 1,250', words: [{ text: 'Total', x0: 1, y0: 2, x1: 3, y1: 4 }] },
        annotations: [{ id: 'a1', kind: 'image', image: img([9, 9, 9], 'image/png'), x: 0.5, y: 0.5, w: 0.2, h: 0.1 }],
      },
      { id: 'p2', docId: 'd1', original: img([]), processed: img([7]), thumb: img([8]), annotations: [] },
    ],
    signatures: [{ id: 's1', image: img([42], 'image/png'), createdAt: 5 }],
  };

  it('round-trips documents, pages, text, signatures and every image exactly', async () => {
    const file = packBackup(data, 1234);
    const back = await unpackBackup(file);
    expect(back.createdAt).toBe(1234);
    expect(back.docs).toEqual(data.docs);
    const [p1, p2] = back.pages as typeof data.pages;
    expect(p1.quad).toEqual(data.pages[0].quad);
    expect(p1.ocr).toEqual(data.pages[0].ocr);
    expect(await bytesOf(p1.original)).toEqual([1, 2, 3]);
    expect(await bytesOf(p1.processed)).toEqual([4, 5]);
    expect(p1.processed.type).toBe('image/jpeg');
    const sig = p1.annotations[0] as { image: Blob };
    expect(await bytesOf(sig.image)).toEqual([9, 9, 9]);
    expect(sig.image.type).toBe('image/png');
    expect(await bytesOf(p2.original)).toEqual([]); // empty images survive too
    expect(await bytesOf((back.signatures[0] as { image: Blob }).image)).toEqual([42]);
  });

  it('rejects files that are not backups, and damaged ones', async () => {
    await expect(unpackBackup(new Blob(['%PDF-1.7 not a backup']))).rejects.toThrow(/not a Scanly backup/);
    const good = new Uint8Array(await packBackup(data).arrayBuffer());
    await expect(unpackBackup(new Blob([good.slice(0, 40)]))).rejects.toThrow(/incomplete|damaged/);
    await expect(unpackBackup(new Blob([good.slice(0, good.length - 3)]))).rejects.toThrow(/incomplete|damaged/);
  });

  it('refuses backups from a newer app version', async () => {
    const f = packBackup(data);
    const raw = new Uint8Array(await f.arrayBuffer());
    const text = new TextDecoder().decode(raw);
    const newer = new TextEncoder().encode(text.replace('"version":1', '"version":9'));
    await expect(unpackBackup(new Blob([newer]))).rejects.toThrow(/newer version/);
  });

  it('names backup files by date', () => {
    expect(backupFileName(new Date(2026, 11, 2))).toBe('Scanly backup 2026-12-02.scanly');
  });
});
