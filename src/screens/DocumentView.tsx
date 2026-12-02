import { useEffect, useState } from 'react';
import { deleteDoc, getDoc, getPages, saveDoc, type Doc, type Page } from '../lib/db';
import { blobUrl } from '../lib/image';
import type { Nav } from '../router';
import { importFiles } from '../scan';
import { Icon, Sheet, TopBar, pickFiles, useUi } from '../ui';
import { ExportSheet } from './ExportSheet';

export function DocumentView({ nav, docId }: { nav: Nav; docId: string }) {
  const ui = useUi();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [reorder, setReorder] = useState(false);
  const [sheet, setSheet] = useState<'add' | 'export' | 'more' | null>(null);

  const load = async () => {
    const d = await getDoc(docId);
    if (!d) return nav.back();
    setDoc(d);
    setPages(await getPages(d));
  };
  useEffect(() => {
    load();
  }, [docId]);

  if (!doc) return <TopBar title="" onBack={nav.back} />;

  const rename = async () => {
    const name = prompt('Document name', doc.name)?.trim();
    if (name && name !== doc.name) setDoc(await saveDoc({ ...doc, name }));
  };

  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= pages.length) return;
    const ids = [...doc.pageIds];
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const next = await saveDoc({ ...doc, pageIds: ids });
    setDoc(next);
    setPages(await getPages(next));
  };

  const addFrom = async (how: 'camera' | 'files') => {
    setSheet(null);
    if (how === 'camera') return nav.go({ name: 'camera', docId });
    const files = await pickFiles('image/*,application/pdf,.pdf');
    if (!files.length) return;
    if (await ui.run('Adding pages…', (step) => importFiles(files, docId, step))) load();
  };

  return (
    <>
      <TopBar title={<span onClick={rename} title="Rename">{doc.name}</span>} onBack={nav.back}>
        <button className="icon-btn" onClick={rename} aria-label="Rename">
          <Icon name="pen" />
        </button>
        <button className="icon-btn" onClick={() => setSheet('more')} aria-label="More">
          <Icon name="more" />
        </button>
      </TopBar>
      <main className="content">
        <p className="muted" style={{ marginTop: 0 }}>
          {pages.length} page{pages.length === 1 ? '' : 's'}
          {reorder ? ' · use the arrows to change the order' : ' · tap a page to edit, sign or read its text'}
        </p>
        <div className="pagegrid">
          {pages.map((p, i) => (
            <div key={p.id} className="pagecell">
              <button
                style={{ border: 'none', padding: 0, background: 'none', width: '100%' }}
                onClick={() => !reorder && nav.go({ name: 'page', docId, pageId: p.id })}
                aria-label={`Page ${i + 1}`}
              >
                <img src={blobUrl(p.thumb)} alt="" />
              </button>
              {reorder && (
                <div className="order">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier">
                    <Icon name="left" size={18} />
                  </button>
                  <button onClick={() => move(i, 1)} disabled={i === pages.length - 1} aria-label="Move later">
                    <Icon name="right" size={18} />
                  </button>
                </div>
              )}
              <div className="num">{i + 1}</div>
            </div>
          ))}
          {!reorder && (
            <button className="addcell" onClick={() => setSheet('add')} aria-label="Add pages">
              <Icon name="plus" size={30} />
            </button>
          )}
        </div>
      </main>
      <nav className="actionbar">
        <button className="tool" onClick={() => setSheet('add')}>
          <Icon name="plus" />
          Add
        </button>
        <button className="tool" onClick={() => setReorder(!reorder)} disabled={pages.length < 2}>
          <Icon name={reorder ? 'check' : 'move'} />
          {reorder ? 'Done' : 'Reorder'}
        </button>
        <button className="tool primary" onClick={() => setSheet('export')} disabled={!pages.length}>
          <Icon name="share" />
          Export
        </button>
      </nav>

      {sheet === 'add' && (
        <Sheet title="Add pages" onClose={() => setSheet(null)}>
          <button className="btn block primary" onClick={() => addFrom('camera')}>
            <Icon name="camera" /> Scan with camera
          </button>
          <button className="btn block" onClick={() => addFrom('files')}>
            <Icon name="image" /> Import photos or a PDF
          </button>
        </Sheet>
      )}
      {sheet === 'export' && <ExportSheet doc={doc} onClose={() => setSheet(null)} />}
      {sheet === 'more' && (
        <Sheet title={doc.name} onClose={() => setSheet(null)}>
          <button className="btn block" onClick={() => (setSheet(null), rename())}>
            <Icon name="pen" /> Rename
          </button>
          <button
            className="btn block danger"
            onClick={async () => {
              if (!confirm(`Delete "${doc.name}" and all its pages?`)) return;
              await deleteDoc(doc.id);
              ui.toast('Deleted');
              nav.back();
            }}
          >
            <Icon name="trash" /> Delete document
          </button>
        </Sheet>
      )}
    </>
  );
}
