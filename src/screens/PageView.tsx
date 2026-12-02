import { useEffect, useState } from 'react';
import { FILTERS } from '../lib/cv';
import { deletePage, getDoc, getPage, savePage, type Doc, type Page } from '../lib/db';
import { blobUrl, canvasToBlob, type Rotation } from '../lib/image';
import { renderWithAnnotations } from '../lib/annotate';
import { LANGUAGES, recognize } from '../lib/ocr';
import type { Nav } from '../router';
import { reprocess } from '../scan';
import { Icon, Sheet, TopBar, useUi } from '../ui';

export function PageView({ nav, docId, pageId }: { nav: Nav; docId: string; pageId: string }) {
  const ui = useUi();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [lang, setLang] = useState('eng');

  useEffect(() => {
    (async () => {
      const [d, p] = await Promise.all([getDoc(docId), getPage(pageId)]);
      if (!d || !p) return nav.back();
      setDoc(d);
      setPage(p);
    })();
  }, [docId, pageId]);

  // what you see includes signatures and notes
  useEffect(() => {
    if (!page) return;
    let cancelled = false;
    (async () => {
      if (!page.annotations.length) return setPreview(blobUrl(page.processed));
      const c = await renderWithAnnotations(page.processed, page.annotations, 2000);
      const b = await canvasToBlob(c, 'image/jpeg', 0.9);
      if (!cancelled) setPreview(blobUrl(b));
    })();
    return () => {
      cancelled = true;
    };
  }, [page]);

  if (!doc || !page) return <TopBar title="" onBack={nav.back} />;
  const index = doc.pageIds.indexOf(page.id);
  const goTo = (i: number) => nav.go({ name: 'page', docId, pageId: doc.pageIds[i] }, { replace: true });

  const change = async (changes: Parameters<typeof reprocess>[1], msg: string) => {
    const next = await ui.run(msg, () => reprocess(page, changes));
    if (next) setPage(next);
  };

  const readText = async (force = false) => {
    if (page.ocr && !force) return setOcrOpen(true);
    const next = await ui.run('Reading text…', async (step) => {
      const ocr = await recognize(page.processed, lang, (p, s) =>
        step(s.includes('recogniz') ? `Reading text… ${Math.round(p * 100)}%` : 'Getting the text engine ready… (first time only)'),
      );
      const updated = { ...page, ocr };
      await savePage(updated);
      return updated;
    });
    if (next) {
      setPage(next);
      setOcrOpen(true);
    }
  };

  const remove = async () => {
    if (!confirm('Delete this page?')) return;
    await deletePage(docId, page.id);
    ui.toast('Page deleted');
    nav.back();
  };

  return (
    <>
      <TopBar title={`Page ${index + 1} of ${doc.pageIds.length}`} onBack={nav.back}>
        <button className="icon-btn" onClick={remove} aria-label="Delete page">
          <Icon name="trash" />
        </button>
      </TopBar>
      <main className="content">
        <div className="viewer">{preview && <img src={preview} alt={`Page ${index + 1}`} />}</div>
        <div className="chips" role="radiogroup" aria-label="Filter">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="radio"
              aria-checked={page.filter === f.id}
              className={`chip ${page.filter === f.id ? 'on' : ''}`}
              onClick={() => page.filter !== f.id && change({ filter: f.id }, 'Applying filter…')}
            >
              {f.label}
            </button>
          ))}
        </div>
        {doc.pageIds.length > 1 && (
          <div className="pager">
            <button className="icon-btn" disabled={index === 0} onClick={() => goTo(index - 1)} aria-label="Previous page">
              <Icon name="left" />
            </button>
            {index + 1} / {doc.pageIds.length}
            <button className="icon-btn" disabled={index === doc.pageIds.length - 1} onClick={() => goTo(index + 1)} aria-label="Next page">
              <Icon name="right" />
            </button>
          </div>
        )}
      </main>
      <nav className="actionbar">
        <button className="tool" onClick={() => nav.go({ name: 'crop', docId, pageId: page.id })}>
          <Icon name="crop" />
          Crop
        </button>
        <button className="tool" onClick={() => change({ rotation: ((page.rotation + 90) % 360) as Rotation }, 'Rotating…')}>
          <Icon name="rotate" />
          Rotate
        </button>
        <button className="tool" onClick={() => readText()}>
          <Icon name="text" />
          Text
        </button>
        <button className="tool primary" onClick={() => nav.go({ name: 'annotate', docId, pageId: page.id })}>
          <Icon name="sign" />
          Sign & mark
        </button>
      </nav>

      {ocrOpen && page.ocr && (
        <Sheet title="Text on this page" onClose={() => setOcrOpen(false)}>
          {page.ocr.text ? <div className="ocrtext">{page.ocr.text}</div> : <p className="muted">No text was found on this page.</p>}
          <div className="btn-row">
            <button
              className="btn primary"
              disabled={!page.ocr.text}
              onClick={async () => {
                await navigator.clipboard.writeText(page.ocr!.text);
                ui.toast('Text copied');
              }}
            >
              <Icon name="copy" /> Copy text
            </button>
          </div>
          <label className="field">
            <span>Wrong language? Read it again as:</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <select value={lang} onChange={(e) => setLang(e.target.value)} style={{ flex: 1 }}>
                {LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button className="btn" onClick={() => (setOcrOpen(false), readText(true))}>
                Read again
              </button>
            </div>
          </label>
        </Sheet>
      )}
    </>
  );
}
