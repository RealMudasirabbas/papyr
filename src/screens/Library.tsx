import { useEffect, useMemo, useState } from 'react';
import { deleteDoc, getPage, listDocs, type Doc } from '../lib/db';
import { blobUrl } from '../lib/image';
import type { Nav } from '../router';
import { importFiles } from '../scan';
import { Icon, TopBar, fmtDate, pickFiles, useUi, Sheet } from '../ui';

export function Library({ nav }: { nav: Nav }) {
  const ui = useUi();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<Doc | null>(null);

  const load = async () => {
    const list = await listDocs();
    setDocs(list);
    const t: Record<string, string> = {};
    for (const d of list) {
      const first = d.pageIds[0] && (await getPage(d.pageIds[0]));
      if (first) t[d.id] = blobUrl(first.thumb);
    }
    setThumbs(t);
  };
  useEffect(() => {
    load();
  }, []);

  const shown = useMemo(() => (docs ?? []).filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase())), [docs, query]);

  const doImport = async () => {
    const files = await pickFiles('image/*,application/pdf,.pdf');
    if (!files.length) return;
    const doc = await ui.run('Importing…', (step) => importFiles(files, undefined, step));
    if (doc) nav.go({ name: 'doc', docId: doc.id });
  };

  return (
    <>
      <TopBar title="Scanly" />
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

        {docs && docs.length > 3 && (
          <label className="search">
            <Icon name="search" size={18} />
            <input placeholder="Search documents" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}

        {docs && !docs.length && (
          <div className="empty">
            <div className="big">📄</div>
            <div>No documents yet.</div>
            <div className="muted">Tap Scan to photograph a document, or Import photos and PDFs.</div>
          </div>
        )}

        <div className="doclist">
          {shown.map((d) => (
            <div key={d.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button className="doccard" onClick={() => nav.go({ name: 'doc', docId: d.id })}>
                {thumbs[d.id] ? <img className="thumb" src={thumbs[d.id]} alt="" /> : <div className="thumb" />}
                <div className="meta">
                  <div className="name">{d.name}</div>
                  <div className="muted">
                    {d.pageIds.length} page{d.pageIds.length === 1 ? '' : 's'} · {fmtDate(d.updatedAt)}
                  </div>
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
