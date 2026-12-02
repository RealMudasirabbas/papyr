import { useEffect, useMemo, useState } from 'react';
import { deleteDoc, getDocTexts, getPage, listDocs, savePage, type Doc } from '../lib/db';
import { blobUrl } from '../lib/image';
import { recognize } from '../lib/ocr';
import { searchDoc } from '../lib/search';
import { getSettings } from '../lib/settings';
import type { Nav } from '../router';
import { importFiles } from '../scan';
import { onOcrChange, ocrPending } from '../ocrQueue';
import { Icon, TopBar, fmtDate, pickFiles, useUi, Sheet } from '../ui';
import { SettingsSheet } from './SettingsSheet';

const BACKUP_NUDGE_DAYS = 14;

export function Library({ nav }: { nav: Nav }) {
  const ui = useUi();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Map<string, { text: string; unread: string[] }>>(new Map());
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<Doc | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reading, setReading] = useState(ocrPending());

  const load = async () => {
    const list = await listDocs();
    setDocs(list);
    const t: Record<string, string> = {};
    for (const d of list) {
      const first = d.pageIds[0] && (await getPage(d.pageIds[0]));
      if (first) t[d.id] = blobUrl(first.thumb);
    }
    setThumbs(t);
    setTexts(await getDocTexts());
  };
  useEffect(() => {
    load();
    // background text reading finished a page: refresh what search can see
    return onOcrChange(async () => {
      setReading(ocrPending());
      setTexts(await getDocTexts());
    });
  }, []);

  const results = useMemo(
    () =>
      (docs ?? [])
        .map((d) => ({ d, hit: searchDoc(d.name, texts.get(d.id)?.text ?? '', query) }))
        .filter((r) => r.hit.matches),
    [docs, texts, query],
  );
  const unread = [...texts.values()].flatMap((t) => t.unread);

  const readAll = async () => {
    const lang = getSettings().ocrLang;
    await ui.run('Reading text…', async (step) => {
      for (const [i, id] of unread.entries()) {
        step(`Reading page ${i + 1} of ${unread.length}… (you can keep this open)`);
        const p = await getPage(id);
        if (!p || p.ocr) continue;
        await savePage({ ...p, ocr: await recognize(p.processed, lang) });
      }
    });
    setTexts(await getDocTexts());
  };

  const doImport = async () => {
    const files = await pickFiles('image/*,application/pdf,.pdf');
    if (!files.length) return;
    const doc = await ui.run('Importing…', (step) => importFiles(files, undefined, step));
    if (doc) nav.go({ name: 'doc', docId: doc.id });
  };

  const last = getSettings().lastBackup;
  const nudge = !!docs && docs.length >= 3 && (!last || Date.now() - last > BACKUP_NUDGE_DAYS * 86_400_000);

  return (
    <>
      <TopBar title="Scanly">
        <button className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Backup & settings">
          <Icon name="more" />
        </button>
      </TopBar>
      <main className="content">
        <div className="hero">
          <button className="main" onClick={() => nav.go({ name: 'camera' })}>
            <Icon name="camera" size={28} />
            Scan
          </button>
          <button onClick={doImport}>
            <Icon name="image" size={28} />
            Import
          </button>
          <button onClick={() => nav.go({ name: 'tools' })}>
            <Icon name="tools" size={28} />
            PDF tools
          </button>
        </div>

        {nudge && (
          <button className="nudge" onClick={() => setSettingsOpen(true)}>
            <Icon name="download" size={18} />
            <span>
              <b>Back up your scans.</b> They're only on this device{last ? ` (last backup ${fmtDate(last)})` : ''}.
            </span>
          </button>
        )}

        {!!docs?.length && (
          <label className="search">
            <Icon name="search" size={18} />
            <input placeholder="Search names and text in documents" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search documents" />
            {query && (
              <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => setQuery('')} aria-label="Clear search">
                <Icon name="close" size={16} />
              </button>
            )}
          </label>
        )}
        {query && unread.length > 0 && (
          <p className="muted" style={{ marginTop: -4 }}>
            {unread.length} page{unread.length === 1 ? " hasn't" : "s haven't"} been read yet, so {unread.length === 1 ? 'its' : 'their'} text isn't searched.{' '}
            {reading ? (
              `Reading in the background… (${reading} left)`
            ) : (
              <button className="linkbtn" onClick={readAll}>
                Read {unread.length === 1 ? 'it' : 'them'} now
              </button>
            )}
          </p>
        )}

        {docs && !docs.length && (
          <div className="empty">
            <div className="big">📄</div>
            <div>No documents yet.</div>
            <div className="muted">Tap Scan to photograph a document, or Import photos and PDFs.</div>
          </div>
        )}
        {docs && !!docs.length && !results.length && <div className="empty">Nothing matches "{query}".</div>}

        <div className="doclist">
          {results.map(({ d, hit }) => (
            <div key={d.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button className="doccard" onClick={() => nav.go({ name: 'doc', docId: d.id })}>
                {thumbs[d.id] ? <img className="thumb" src={thumbs[d.id]} alt="" /> : <div className="thumb" />}
                <div className="meta">
                  <div className="name">{d.name}</div>
                  <div className="muted">
                    {d.pageIds.length} page{d.pageIds.length === 1 ? '' : 's'} · {fmtDate(d.updatedAt)}
                  </div>
                  {hit.snippet && <div className="snippet">{hit.snippet}</div>}
                </div>
              </button>
              <button className="icon-btn" aria-label={`More for ${d.name}`} onClick={() => setMenu(d)}>
                <Icon name="more" />
              </button>
            </div>
          ))}
        </div>

        <p className="privacy">🔒 Your scans stay on this device. Nothing is uploaded.</p>
      </main>

      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} onRestored={load} />}
      {menu && (
        <Sheet title={menu.name} onClose={() => setMenu(null)}>
          <button className="btn block" onClick={() => (setMenu(null), nav.go({ name: 'doc', docId: menu.id }))}>
            <Icon name="file" /> Open
          </button>
          <button
            className="btn block danger"
            onClick={async () => {
              if (!confirm(`Delete "${menu.name}" and all its pages?`)) return;
              await deleteDoc(menu.id);
              setMenu(null);
              ui.toast('Deleted');
              load();
            }}
          >
            <Icon name="trash" /> Delete
          </button>
        </Sheet>
      )}
    </>
  );
}
