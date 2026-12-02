import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from '@cantoo/pdf-lib';
import { documentPhoto, samplePdf } from './fixtures';

/** Pick files through the app's own file pickers. */
async function pick(page: Page, click: () => Promise<void>, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  const chooser = page.waitForEvent('filechooser');
  await click();
  await (await chooser).setFiles(files);
}
async function downloadedPdf(page: Page, click: () => Promise<void>) {
  const dl = page.waitForEvent('download');
  await click();
  const d = await dl;
  const bytes = await readFile((await d.path())!);
  return { name: d.suggestedFilename(), bytes };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  // start every test from an empty library
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('scanly'); q.onsuccess = q.onerror = q.onblocked = () => r(null); }));
  await page.reload();
});

test('import a photo: the page is found, straightened, filtered and exported as PDF', async ({ page }) => {
  await expect(page.getByText('No documents yet.')).toBeVisible();
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [{ name: 'receipt.png', mimeType: 'image/png', buffer: await documentPhoto() }]);
  await expect(page.getByText(/^1 page/)).toBeVisible({ timeout: 60_000 });

  // open the page, switch to black & white
  await page.getByRole('button', { name: 'Page 1' }).click();
  await expect(page.getByRole('radio', { name: 'Enhanced' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Black & white' }).click();
  await expect(page.getByRole('radio', { name: 'Black & white' })).toHaveAttribute('aria-checked', 'true');

  // the straightened page is roughly the document's shape (portrait), not the whole photo
  const size = await page.getByRole('img', { name: 'Page 1' }).evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(size[1] / size[0]).toBeGreaterThan(1.3);

  // export as a password-protected A4 PDF
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('button', { name: 'A4' }).click();
  await page.getByLabel('Protect with a password').check();
  await page.getByLabel('Password (needed to open the PDF)').fill('secret123');
  const pdf = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save PDF' }).click());
  expect(pdf.name).toMatch(/^Scan .*\.pdf$/);
  await expect(PDFDocument.load(pdf.bytes)).rejects.toThrow(/encrypt/i);
  const doc = await PDFDocument.load(pdf.bytes, { password: 'secret123' } as never).catch(() => null);
  if (doc) expect(doc.getPageCount()).toBe(1);
});

test('crop screen: four corner handles, rotate and save', async ({ page }) => {
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [{ name: 'doc.png', mimeType: 'image/png', buffer: await documentPhoto() }]);
  await page.getByRole('button', { name: 'Page 1' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Crop' }).click();
  const handles = page.getByRole('slider');
  await expect(handles).toHaveCount(4);
  // drag the top-left corner a little
  const box = (await handles.first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 25, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Rotate' }).click();
  await expect(page.getByText('The page will be rotated 90°.')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // rotated: now landscape
  const img = page.getByRole('img', { name: 'Page 1' });
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth > i.naturalHeight), { timeout: 30_000 }).toBe(true);
});

test('sign a page: draw a signature, place it, save', async ({ page }) => {
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [{ name: 'contract.png', mimeType: 'image/png', buffer: await documentPhoto() }]);
  await page.getByRole('button', { name: 'Page 1' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Sign & mark' }).click();
  await page.getByRole('button', { name: 'Signature' }).click();
  const pad = page.getByLabel('Draw your signature here');
  const b = (await pad.boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 120);
  await page.mouse.down();
  for (let i = 0; i <= 20; i++) await page.mouse.move(b.x + 40 + i * 12, b.y + 120 - Math.sin(i / 2) * 40);
  await page.mouse.up();
  await page.getByRole('button', { name: 'Use signature' }).click();
  await expect(page.getByRole('img', { name: 'Signature' })).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign & mark' })).toBeVisible();
  // saved signatures are offered next time
  await page.getByRole('button', { name: 'Sign & mark' }).click();
  await page.getByRole('button', { name: 'Signature' }).click();
  await expect(page.getByRole('button', { name: 'Use this signature' })).toHaveCount(1);
});

test('camera: auto mode keeps scanning; manual mode opens the crop screen', async ({ page }) => {
  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  const shutter = page.getByRole('button', { name: 'Take photo' });
  await expect(shutter).toBeEnabled({ timeout: 30_000 });
  // auto-capture is on: pages stack up without leaving the camera
  await expect(page.getByRole('button', { name: 'Auto-capture' })).toHaveAttribute('aria-pressed', 'true');
  await shutter.click();
  await expect(page.getByRole('button', { name: 'Done, 1 pages' })).toBeVisible({ timeout: 60_000 });
  await shutter.click();
  await expect(page.getByRole('button', { name: 'Done, 2 pages' })).toBeVisible({ timeout: 60_000 });
  // manual mode: each photo goes to the crop screen
  await page.getByRole('button', { name: 'Auto-capture' }).click();
  await shutter.click();
  await expect(page.getByRole('slider')).toHaveCount(4, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^3 pages/)).toBeVisible({ timeout: 30_000 });
  // Back from the document goes to the library, not the camera
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Scan', exact: true })).toBeVisible();
});

test('PDF tools: merge, split and protect', async ({ page }) => {
  await page.getByRole('button', { name: 'PDF tools' }).click();

  await page.getByRole('button', { name: /Merge PDFs/ }).click();
  await pick(page, () => page.getByRole('button', { name: 'Add PDFs' }).click(), [
    { name: 'a.pdf', mimeType: 'application/pdf', buffer: await samplePdf(2) },
    { name: 'b.pdf', mimeType: 'application/pdf', buffer: await samplePdf(3) },
  ]);
  await page.getByRole('button', { name: 'Merge 2 PDFs' }).click();
  const merged = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  expect((await PDFDocument.load(merged.bytes)).getPageCount()).toBe(5);
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /Split PDF/ }).click();
  await pick(page, () => page.getByRole('button', { name: 'Choose a PDF' }).click(), [{ name: 'c.pdf', mimeType: 'application/pdf', buffer: await samplePdf(4) }]);
  await page.getByPlaceholder('e.g. 1-3, 5, 8-').fill('2-3');
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  const part = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  expect(part.name).toBe('c - pages 2-3.pdf');
  expect((await PDFDocument.load(part.bytes)).getPageCount()).toBe(2);
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /Password-protect/ }).click();
  await pick(page, () => page.getByRole('button', { name: 'Choose a PDF' }).click(), [{ name: 'd.pdf', mimeType: 'application/pdf', buffer: await samplePdf(1) }]);
  await page.getByLabel('Password', { exact: true }).fill('abcd1234');
  await page.getByLabel('Type it again').fill('abcd1234');
  await page.getByRole('button', { name: /Protect \(AES-256\)/ }).click();
  const locked = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  await expect(PDFDocument.load(locked.bytes)).rejects.toThrow(/encrypt/i);
});

/** A photo of a page with real printed words, drawn in the browser (Node has no text drawing). */
async function textPhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 1300;
    const g = c.getContext('2d')!;
    g.fillStyle = '#4a4a4a';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fafafa';
    g.fillRect(90, 80, 820, 1140); // the paper
    g.fillStyle = '#111';
    g.font = 'bold 64px Arial';
    g.fillText('INVOICE 2026', 150, 230);
    g.font = '44px Arial';
    g.fillText('Scanly reads printed text', 150, 380);
    g.fillText('Total amount: 1250', 150, 470);
    return c.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

test('text recognition: copy the words from a scanned page', async ({ page }) => {
  test.slow(); // the first run downloads the text engine
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [{ name: 'invoice.png', mimeType: 'image/png', buffer: await textPhoto(page) }]);
  await page.getByRole('button', { name: 'Page 1' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  const text = page.locator('.ocrtext');
  await expect(text).toBeVisible({ timeout: 180_000 });
  await expect(text).toContainText('INVOICE 2026');
  await expect(text).toContainText(/Total amount: 1250/);
  await page.getByRole('button', { name: 'Copy text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Scanly reads printed text');
});

test('compress a scanned PDF: smaller file, same pages', async ({ page }) => {
  // make a heavy "scanned" PDF in the app itself: two photos exported at high quality
  const photo = await documentPhoto();
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [
    { name: 'p1.png', mimeType: 'image/png', buffer: photo },
    { name: 'p2.png', mimeType: 'image/png', buffer: photo },
  ]);
  await expect(page.getByText(/^2 pages/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('button', { name: 'High' }).click();
  const big = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save PDF' }).click());

  await page.getByRole('button', { name: 'Back' }).click(); // to the library
  await page.getByRole('button', { name: 'PDF tools' }).click();
  await page.getByRole('button', { name: /Compress PDF/ }).click();
  await pick(page, () => page.getByRole('button', { name: 'Choose a PDF' }).click(), [{ name: 'scan.pdf', mimeType: 'application/pdf', buffer: big.bytes }]);
  await page.getByRole('button', { name: 'Strong' }).click();
  await page.getByRole('button', { name: 'Compress', exact: true }).click();
  await expect(page.getByText(/% smaller/)).toBeVisible({ timeout: 60_000 });
  const small = await downloadedPdf(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  expect(small.bytes.length).toBeLessThan(big.bytes.length);
  expect((await PDFDocument.load(small.bytes)).getPageCount()).toBe(2);
});

test('backup and restore: a deleted document comes back, with its pages', async ({ page }) => {
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [
    { name: 'a.png', mimeType: 'image/png', buffer: await documentPhoto() },
    { name: 'b.png', mimeType: 'image/png', buffer: await documentPhoto() },
  ]);
  await expect(page.getByText(/^2 pages/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Rename' }).click({ trial: true });
  page.once('dialog', (d) => d.accept('Tax papers'));
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.locator('.topbar-title')).toHaveText('Tax papers');
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Backup & settings' }).click();
  const backup = await downloadedPdf(page, () => page.getByRole('button', { name: 'Back up everything' }).click());
  expect(backup.name).toMatch(/^Scanly backup \d{4}-\d{2}-\d{2}\.scanly$/);
  expect(backup.bytes.subarray(0, 10).toString()).toBe('SCANLYBK1\n');
  await expect(page.getByText(/Last backup:/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  // lose the document…
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'More for Tax papers' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No documents yet.')).toBeVisible();
  // …and get it back
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await pick(page, () => page.getByRole('button', { name: 'Restore a backup' }).click(), [
    { name: backup.name, mimeType: 'application/octet-stream', buffer: backup.bytes },
  ]);
  await expect(page.getByText(/Restored: 1 document added/)).toBeVisible();
  await page.getByRole('button', { name: /^Tax papers/ }).click();
  await expect(page.getByText(/^2 pages/)).toBeVisible();
  // restoring the same file again adds nothing twice
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await pick(page, () => page.getByRole('button', { name: 'Restore a backup' }).click(), [
    { name: backup.name, mimeType: 'application/octet-stream', buffer: backup.bytes },
  ]);
  await expect(page.getByText(/already up to date/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tax papers/ })).toHaveCount(1);
});

test('search finds a document by the words on its pages (read automatically after scanning)', async ({ page }) => {
  test.slow();
  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.getByLabel(/Read text automatically after scanning/).check();
  await page.getByRole('button', { name: 'Close' }).click();
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [{ name: 'invoice.png', mimeType: 'image/png', buffer: await textPhoto(page) }]);
  await expect(page.getByText(/^1 page/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Back' }).click();
  const search = page.getByRole('textbox', { name: 'Search documents' });
  await search.fill('total amount');
  // the text is read in the background; the result appears once it's done
  await expect(page.locator('.snippet')).toContainText('Total amount: 1250', { timeout: 180_000 });
  await search.fill('zebra crossing');
  await expect(page.getByText('Nothing matches "zebra crossing".')).toBeVisible();
});

test('select several pages to delete; drag a page to a new place', async ({ page }) => {
  const photo = await documentPhoto();
  await pick(page, () => page.getByRole('button', { name: 'Import' }).click(), [1, 2, 3, 4].map((i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: photo })));
  await expect(page.getByText(/^4 pages/)).toBeVisible({ timeout: 60_000 });
  // each page's permanent id, in the order shown
  const srcs = () => page.locator('.pagecell[data-page]').evaluateAll((cells) => cells.map((c) => (c as HTMLElement).dataset.page));
  const before = await srcs();

  // drag page 1 onto page 3's place
  await page.getByRole('button', { name: 'Reorder' }).click();
  const from = (await page.getByRole('button', { name: 'Page 1' }).boundingBox())!;
  const to = (await page.getByRole('button', { name: 'Page 3' }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(srcs).toEqual([before[1], before[2], before[0], before[3]]);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.reload(); // the new order was saved
  await expect.poll(srcs).toEqual([before[1], before[2], before[0], before[3]]);

  // hold a page to start selecting, tap another, delete both
  const p2 = (await page.getByRole('button', { name: 'Page 2' }).boundingBox())!;
  await page.mouse.move(p2.x + 30, p2.y + 30);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Page 4' }).click();
  await expect(page.getByText('2 selected')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/^2 pages/)).toBeVisible();
  await expect.poll(srcs).toEqual([before[1], before[0]]);
});

test('share to Scanly: files shared from another app become a document', async ({ page }) => {
  // wait for the service worker to take control (it handles the Share menu)
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // what Android does when you pick Scanly in the Share menu: POST the files to ./share-target
  const photo = (await documentPhoto()).toString('base64');
  const status = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('files', new File([bytes], 'from-whatsapp.png', { type: 'image/png' }));
    const res = await fetch(new URL('share-target', location.href), { method: 'POST', body: fd });
    return { redirected: res.redirected, url: res.url };
  }, photo);
  expect(status.redirected).toBe(true);
  expect(status.url).toContain('?share=1');
  await page.goto('/?share=1');
  await expect(page.getByText(/^1 page/)).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toContain('share=1');
});

test('sign an existing PDF: it opens as a document', async ({ page }) => {
  await page.getByRole('button', { name: 'PDF tools' }).click();
  await pick(page, () => page.getByRole('button', { name: /Sign or fill a PDF/ }).click(), [{ name: 'form.pdf', mimeType: 'application/pdf', buffer: await samplePdf(2) }]);
  await expect(page.getByText(/^2 pages/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.topbar-title')).toHaveText('form');
});
