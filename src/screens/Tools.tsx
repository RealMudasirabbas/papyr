import { useState } from 'react';
import { mergePdfs, pageCount, parseRanges, protectPdf, splitPdf } from '../lib/pdf';
import { compressPdf, COMPRESSION, type CompressionLevel } from '../lib/pdfread';
import { downloadFile, fileSafe, pdfBlob, shareFiles } from '../lib/exporter';
import type { Nav } from '../router';
import { importFiles } from '../scan';
import { Icon, Sheet, TopBar, fmtSize, pickFiles, useUi } from '../ui';

type ToolId = 'merge' | 'split' | 'compress' | 'protect';
type Picked = { name: string; bytes: Uint8Array };

const TOOLS: { id: ToolId | 'sign'; icon: string; title: string; text: string }[] = [
  { id: 'sign', icon: 'sign', title: 'Sign or fill a PDF', text: 'Add your signature, text or highlights to any PDF.' },
  { id: 'merge', icon: 'merge', title: 'Merge PDFs', text: 'Join several PDFs into one, in the order you choose.' },
  { id: 'split', icon: 'split', title: 'Split PDF', text: 'Take out pages, or save every page as its own PDF.' },
  { id: 'compress', icon: 'shrink', title: 'Compress PDF', text: 'Make a scanned PDF smaller to email or upload.' },
  { id: 'protect', icon: 'lock', title: 'Password-protect', text: 'Lock a PDF so it needs a password to open.' },
];

const readPdfs = async (multiple: boolean): Promise<Picked[]> =>
  Promise.all((await pickFiles('application/pdf,.pdf', multiple)).map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));

const stem = (name: string) => fileSafe(name.replace(/\.pdf$/i, ''));

export function Tools({ nav }: { nav: Nav }) {
  const ui = useUi();
  const [open, setOpen] = useState<ToolId | null>(null);

  const sign = async () => {
    const files = await pickFiles('application/pdf,.pdf', false);
    if (!files.length) return;
    const doc = await ui.run('Opening the PDF…', (step) => importFiles(files, undefined, step));
    if (doc) {
      ui.toast('Tap a page, then "Sign & mark"');
      nav.go({ name: 'doc', docId: doc.id });
    }
  };

  return (
    <>
      <TopBar title="PDF tools" onBack={nav.back} />
      <main className="content">
        <div className="toolgrid">
          {TOOLS.map((t) => (
            <button key={t.id} className="toolcard" onClick={() => (t.id === 'sign' ? sign() : setOpen(t.id))}>
              <span className="ic">
                <Icon name={t.icon} />
              </span>
              <span>
                <b>{t.title}</b>
                <span className="muted">{t.text}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="privacy">🔒 PDFs are processed on this device and never uploaded.</p>
      </main>
      {open === 'merge' && <MergeTool onClose={() => setOpen(null)} />}
      {open === 'split' && <SplitTool onClose={() => setOpen(null)} />}
      {open === 'compress' && <CompressTool onClose={() => setOpen(null)} />}
      {open === 'protect' && <ProtectTool onClose={() => setOpen(null)} />}
    </>
  );
}

/** Save or share the result. */
async function deliver(files: { name: string; bytes: Uint8Array }[], title: string, share: boolean) {
  const list = files.map((f) => ({ name: f.name, blob: pdfBlob(f.bytes) }));
  if (share) await shareFiles(list, title);
  else for (const f of files) downloadFile(f.bytes, f.name);
}

function Done({ files, title }: { files: { name: string; bytes: Uint8Array }[]; title: string }) {
  return (
    <div className="result">
      <b>Ready:</b> {files.length === 1 ? `${files[0].name} (${fmtSize(files[0].bytes.length)})` : `${files.length} files`}
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn primary" onClick={() => deliver(files, title, false)}>
          <Icon name="download" /> Save
        </button>
        {'share' in navigator && (
          <button className="btn" onClick={() => deliver(files, title, true)}>
            <Icon name="share" /> Share
          </button>
        )}
      </div>
    </div>
  );
}

function MergeTool({ onClose }: { onClose: () => void }) {
  const ui = useUi();
  const [files, setFiles] = useState<Picked[]>([]);
  const [out, setOut] = useState<Picked | null>(null);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= files.length) return;
    const next = [...files];
    [next[i], next[j]] = [next[j], next[i]];
    setFiles(next);
    setOut(null);
  };
  return (
    <Sheet title="Merge PDFs" onClose={onClose}>
      <div className="filelist">
        {files.map((f, i) => (
          <div className="filerow" key={i}>
            <b>{i + 1}.</b>
            <span>{f.name}</span>
            <button className="icon-btn" onClick={() => move(i, -1)} aria-label="Move up" disabled={i === 0}>
              <Icon name="left" />
            </button>
            <button className="icon-btn" onClick={() => move(i, 1)} aria-label="Move down" disabled={i === files.length - 1}>
              <Icon name="right" />
            </button>
            <button className="icon-btn" onClick={() => (setFiles(files.filter((_, k) => k !== i)), setOut(null))} aria-label="Remove">
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
      <button className="btn block" onClick={async () => (setFiles([...files, ...(await readPdfs(true))]), setOut(null))}>
        <Icon name="plus" /> Add PDFs
      </button>
      <button
        className="btn block primary"
        disabled={files.length < 2}
        onClick={async () => {
          const bytes = await ui.run('Merging…', () => mergePdfs(files.map((f) => f.bytes)));
          if (bytes) setOut({ name: `${stem(files[0].name)} (merged).pdf`, bytes });
        }}
      >
        <Icon name="merge" /> Merge {files.length} PDFs
      </button>
      {out && <Done files={[out]} title="Merged PDF" />}
    </Sheet>
  );
}

function SplitTool({ onClose }: { onClose: () => void }) {
  const ui = useUi();
  const [file, setFile] = useState<(Picked & { pages: number }) | null>(null);
  const [mode, setMode] = useState<'ranges' | 'each'>('ranges');
  const [ranges, setRanges] = useState('');
  const [out, setOut] = useState<Picked[] | null>(null);
  const pick = async () => {
    const [f] = await readPdfs(false);
    if (!f) return;
    const pages = await ui.run('Opening…', () => pageCount(f.bytes));
    if (pages) {
      setFile({ ...f, pages });
      setRanges(`1-${pages}`);
      setOut(null);
    }
  };
  const split = async () => {
    const res = await ui.run('Splitting…', async () => {
      const groups = mode === 'each' ? 'each' : parseRanges(ranges, file!.pages);
      const parts = await splitPdf(file!.bytes, groups);
      const labels = groups === 'each' ? parts.map((_, i) => `page ${i + 1}`) : groups.map((g) => (g.length === 1 ? `page ${g[0] + 1}` : `pages ${g[0] + 1}-${g.at(-1)! + 1}`));
      return parts.map((bytes, i) => ({ name: `${stem(file!.name)} - ${labels[i]}.pdf`, bytes }));
    });
    if (res) setOut(res);
  };
  return (
    <Sheet title="Split PDF" onClose={onClose}>
      {!file ? (
        <button className="btn block primary" onClick={pick}>
          <Icon name="file" /> Choose a PDF
        </button>
      ) : (
        <>
          <div className="filerow">
            <span>{file.name}</span>
            <span className="muted" style={{ flex: 'none' }}>
              {file.pages} pages
            </span>
          </div>
          <div className="seg">
            <button className={mode === 'ranges' ? 'on' : ''} onClick={() => setMode('ranges')}>
              Choose pages
            </button>
            <button className={mode === 'each' ? 'on' : ''} onClick={() => setMode('each')}>
              Every page separately
            </button>
          </div>
          {mode === 'ranges' && (
            <label className="field">
              <span>Pages (each part separated by a comma becomes its own PDF)</span>
              <input type="text" value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="e.g. 1-3, 5, 8-" />
            </label>
          )}
          <button className="btn block primary" onClick={split}>
            <Icon name="split" /> Split
          </button>
        </>
      )}
      {out && <Done files={out} title="Split PDF" />}
    </Sheet>
  );
}

function CompressTool({ onClose }: { onClose: () => void }) {
  const ui = useUi();
  const [file, setFile] = useState<Picked | null>(null);
  const [level, setLevel] = useState<CompressionLevel>('medium');
  const [out, setOut] = useState<Picked | null>(null);
  return (
    <Sheet title="Compress PDF" onClose={onClose}>
      <button
        className="btn block"
        onClick={async () => {
          const [f] = await readPdfs(false);
          if (f) (setFile(f), setOut(null));
        }}
      >
        <Icon name="file" /> {file ? `${file.name} (${fmtSize(file.bytes.length)})` : 'Choose a PDF'}
      </button>
      <div className="field">
        <span>How much</span>
        <div className="seg">
          {(Object.keys(COMPRESSION) as CompressionLevel[]).map((l) => (
            <button key={l} className={level === l ? 'on' : ''} onClick={() => (setLevel(l), setOut(null))}>
              {COMPRESSION[l].label.split(' ')[0]}
            </button>
          ))}
        </div>
        <span className="muted" style={{ fontWeight: 400 }}>
          {COMPRESSION[level].label}. Pages become images, so text in the result can't be selected.
        </span>
      </div>
      <button
        className="btn block primary"
        disabled={!file}
        onClick={async () => {
          const bytes = await ui.run('Compressing…', (step) => compressPdf(file!.bytes, level, (d, t) => step(`Compressing page ${d} of ${t}…`)));
          if (!bytes) return;
          if (bytes.length >= file!.bytes.length) ui.toast('This PDF is already as small as it gets at this level', 'error');
          setOut({ name: `${stem(file!.name)} (compressed).pdf`, bytes });
        }}
      >
        <Icon name="shrink" /> Compress
      </button>
      {out && file && (
        <>
          <p className="muted" style={{ margin: 0 }}>
            {fmtSize(file.bytes.length)} → <b>{fmtSize(out.bytes.length)}</b> ({Math.round((1 - out.bytes.length / file.bytes.length) * 100)}% smaller)
          </p>
          <Done files={[out]} title="Compressed PDF" />
        </>
      )}
    </Sheet>
  );
}

function ProtectTool({ onClose }: { onClose: () => void }) {
  const ui = useUi();
  const [file, setFile] = useState<Picked | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [out, setOut] = useState<Picked | null>(null);
  return (
    <Sheet title="Password-protect PDF" onClose={onClose}>
      <button
        className="btn block"
        onClick={async () => {
          const [f] = await readPdfs(false);
          if (f) (setFile(f), setOut(null));
        }}
      >
        <Icon name="file" /> {file ? file.name : 'Choose a PDF'}
      </button>
      <label className="field">
        <span>Password</span>
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
      </label>
      <label className="field">
        <span>Type it again</span>
        <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
      </label>
      <button
        className="btn block primary"
        disabled={!file || pw.length < 4 || pw !== pw2}
        onClick={async () => {
          const bytes = await ui.run('Locking…', () => protectPdf(file!.bytes, pw));
          if (bytes) setOut({ name: `${stem(file!.name)} (protected).pdf`, bytes });
        }}
      >
        <Icon name="lock" /> Protect (AES-256)
      </button>
      {pw && pw2 && pw !== pw2 && <p className="muted" style={{ margin: 0, color: 'var(--danger)' }}>The passwords don't match.</p>}
      <p className="muted" style={{ margin: 0 }}>Keep the password safe: without it, the PDF can't be opened.</p>
      {out && <Done files={[out]} title="Protected PDF" />}
    </Sheet>
  );
}
