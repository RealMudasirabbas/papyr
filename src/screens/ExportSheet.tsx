import { useState } from 'react';
import type { Doc } from '../lib/db';
import { canShareFiles, downloadFile, exportImages, exportPdf, fileSafe, pdfBlob, shareFiles, QUALITY, type Quality } from '../lib/exporter';
import { LANGUAGES } from '../lib/ocr';
import type { PageSize } from '../lib/pdf';
import { Icon, Sheet, fmtSize, useUi } from '../ui';

export function ExportSheet({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const ui = useUi();
  const [pageSize, setPageSize] = useState<PageSize>('fit');
  const [quality, setQuality] = useState<Quality>('medium');
  const [searchable, setSearchable] = useState(false);
  const [lang, setLang] = useState('eng');
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [name, setName] = useState(doc.name);
  const share = canShareFiles();

  const makePdf = () =>
    ui.run('Making the PDF…', (step) =>
      exportPdf(doc, { pageSize, quality, searchable, lang, password: usePassword ? password : undefined }, step),
    );

  const go = async (how: 'save' | 'share') => {
    if (usePassword && password.length < 4) return ui.toast('Use a password of at least 4 characters', 'error');
    const bytes = await makePdf();
    if (!bytes) return;
    const file = `${fileSafe(name)}.pdf`;
    if (how === 'share') await shareFiles([{ name: file, blob: pdfBlob(bytes) }], name);
    else downloadFile(bytes, file);
    ui.toast(`PDF ready (${fmtSize(bytes.length)})`);
    onClose();
  };

  const images = async () => {
    const files = await ui.run('Preparing images…', () => exportImages({ ...doc, name }));
    if (!files) return;
    await shareFiles(files, name);
    onClose();
  };

  return (
    <Sheet title="Export" onClose={onClose}>
      <label className="field">
        <span>File name</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="field">
        <span>Page size</span>
        <div className="seg">
          {(['fit', 'a4', 'letter'] as const).map((p) => (
            <button key={p} className={pageSize === p ? 'on' : ''} onClick={() => setPageSize(p)}>
              {p === 'fit' ? 'Fit to scan' : p === 'a4' ? 'A4' : 'Letter'}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Quality</span>
        <div className="seg">
          {(Object.keys(QUALITY) as Quality[]).map((q) => (
            <button key={q} className={quality === q ? 'on' : ''} onClick={() => setQuality(q)}>
              {QUALITY[q].label}
            </button>
          ))}
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={searchable} onChange={(e) => setSearchable(e.target.checked)} />
        <span>
          Searchable text (OCR)
          <div className="muted">Text in the PDF can be searched and copied. The first time, this downloads the text engine.</div>
        </span>
      </label>
      {searchable && (
        <label className="field">
          <span>Language of the text</span>
          <select value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={usePassword} onChange={(e) => setUsePassword(e.target.checked)} />
        <span>Protect with a password</span>
      </label>
      {usePassword && (
        <label className="field">
          <span>Password (needed to open the PDF)</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
      )}
      <div className="btn-row">
        <button className="btn primary" onClick={() => go('save')}>
          <Icon name="download" /> Save PDF
        </button>
        {share && (
          <button className="btn" onClick={() => go('share')}>
            <Icon name="share" /> Share PDF
          </button>
        )}
      </div>
      <button className="btn block" onClick={images}>
        <Icon name="image" /> {share ? 'Share' : 'Save'} pages as images
      </button>
    </Sheet>
  );
}
