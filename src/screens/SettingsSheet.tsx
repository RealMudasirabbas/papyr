import { useEffect, useState } from 'react';
import { exportAll, importAll, type Doc, type Page, type Signature } from '../lib/db';
import { backupFileName, packBackup, unpackBackup } from '../lib/backup';
import { shareFiles } from '../lib/exporter';
import { LANGUAGES } from '../lib/ocr';
import { getSettings, setSettings } from '../lib/settings';
import { Icon, Sheet, fmtDate, fmtSize, pickFiles, useUi } from '../ui';

export function SettingsSheet({ onClose, onRestored }: { onClose: () => void; onRestored: () => void }) {
  const ui = useUi();
  const [s, setS] = useState(getSettings());
  const [used, setUsed] = useState<number | null>(null);
  const update = (patch: Parameters<typeof setSettings>[0]) => setS(setSettings(patch));

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsed(e.usage ?? null)).catch(() => {});
  }, []);

  const backup = async () => {
    const file = await ui.run('Preparing the backup…', async () => packBackup(await exportAll()));
    if (!file) return;
    await shareFiles([{ name: backupFileName(), blob: file }], 'Scanly backup');
    update({ lastBackup: Date.now() });
    ui.toast(`Backup saved (${fmtSize(file.size)}). Keep it somewhere safe, like Google Drive or D:`);
  };

  const restore = async () => {
    const [file] = await pickFiles('', false); // any file: phones hide unknown types otherwise
    if (!file) return;
    const r = await ui.run('Restoring…', async () => {
      const data = await unpackBackup(file);
      return importAll(data as unknown as { docs: Doc[]; pages: Page[]; signatures: Signature[] });
    });
    if (!r) return;
    const parts = [
      r.added && `${r.added} document${r.added === 1 ? '' : 's'} added`,
      r.updated && `${r.updated} updated`,
      r.skipped && `${r.skipped} already up to date`,
      r.signatures && `${r.signatures} signature${r.signatures === 1 ? '' : 's'}`,
    ].filter(Boolean);
    ui.toast(parts.length ? `Restored: ${parts.join(', ')}` : 'Nothing new in that backup');
    onRestored();
    onClose();
  };

  return (
    <Sheet title="Backup & settings" onClose={onClose}>
      <div className="field">
        <span>Backup</span>
        <p className="muted" style={{ margin: 0 }}>
          Your scans live only in this browser on this device. A backup file keeps them safe and moves them to another phone or PC.
          {' '}
          {s.lastBackup ? `Last backup: ${fmtDate(s.lastBackup)}.` : 'No backup yet.'}
          {used != null && ` Scanly uses ${fmtSize(used)} here.`}
        </p>
        <div className="btn-row">
          <button className="btn primary" onClick={backup}>
            <Icon name="download" /> Back up everything
          </button>
          <button className="btn" onClick={restore}>
            <Icon name="file" /> Restore a backup
          </button>
        </div>
      </div>

      <label className="check">
        <input type="checkbox" checked={s.autoOcr} onChange={(e) => update({ autoOcr: e.target.checked })} />
        <span>
          Read text automatically after scanning
          <div className="muted">Makes every document searchable by its words. Uses some battery; the first time it downloads the text engine.</div>
        </span>
      </label>
      <label className="field">
        <span>Language of your documents</span>
        <select value={s.ocrLang} onChange={(e) => update({ ocrLang: e.target.value })}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={s.autoCapture} onChange={(e) => update({ autoCapture: e.target.checked })} />
        <span>
          Auto-capture
          <div className="muted">The camera takes the photo by itself when the page is steady. You can also switch it in the camera.</div>
        </span>
      </label>
    </Sheet>
  );
}
