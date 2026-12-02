// Not a test: captures phone-sized screenshots of the main screens (for the README and review).
// Run with: npx playwright test e2e/screenshots.spec.ts  (SHOTS=1)
import { test } from '@playwright/test';
import { documentPhoto } from './fixtures';

test.skip(!process.env.SHOTS, 'only when taking screenshots');

test('screenshots', async ({ page }) => {
  const out = process.env.SHOTS_DIR ?? 'docs/screens';
  await page.goto('/');
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('scanly'); q.onsuccess = q.onerror = q.onblocked = () => r(null); }));
  await page.reload();
  const photo = await documentPhoto();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import' }).click();
  await (await chooser).setFiles([{ name: 'a.png', mimeType: 'image/png', buffer: photo }, { name: 'b.png', mimeType: 'image/png', buffer: photo }]);
  await page.getByText(/^2 pages/).waitFor({ timeout: 60_000 });
  await page.screenshot({ path: `${out}/2-document.png` });
  await page.getByRole('button', { name: 'Page 1' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/3-page.png` });
  await page.getByRole('button', { name: 'Crop' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/4-crop.png` });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/5-export.png` });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/1-library.png` });
  await page.getByRole('button', { name: 'PDF tools' }).click();
  await page.screenshot({ path: `${out}/6-tools.png` });
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Backup & settings' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/7-settings.png` });
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /^Scan \d/ }).first().click();
  await page.getByRole('button', { name: 'Select' }).click();
  await page.getByRole('button', { name: 'Page 2' }).click();
  await page.screenshot({ path: `${out}/8-select.png` });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('button', { name: 'Scan', exact: true }).click();
  await page.getByRole('button', { name: 'Take photo' }).waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/9-camera.png` });
});
