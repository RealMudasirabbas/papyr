import { useEffect, useRef, useState } from 'react';
import { deleteDoc, deletePages, getDoc, getPages, saveDoc, type Doc, type Page } from '../lib/db';
import { blobUrl, type Rotation } from '../lib/image';
import { moveItem } from '../lib/order';
import type { Nav } from '../router';
import { importFiles, reprocess } from '../scan';
import { Icon, Sheet, TopBar, pickFiles, useUi } from '../ui';
import { ExportSheet } from './ExportSheet';

type Mode = 'normal' | 'select' | 'reorder';
const LONG_PRESS_MS = 500;

export function DocumentView({ nav, docId }: { nav: Nav; docId: string }) {
  const ui = useUi();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [pages, setPages] = useState<Map<string, Page>>(new Map());
  const [order, setOrder] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>('normal');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'add' | 'export' | 'more' | null>(null);
  const press = useRef<{ timer: number; fired: boolean } | null>(null);

  const load = async () => {
    const d = await getDoc(docId);
    if (!d) return nav.back();
    setDoc(d);
    setOrder(d.pageIds);
    setPages(new Map((await getPages(d)).map((p) => [p.id, p])));
  };
  useEffect(() => {
    load();
  }, [docId]);

  if (!doc) return <TopBar title="" onBack={nav.back} />;
  const count = order.length;

  const rename = async () => {
    const name = prompt('Document name', doc.name)?.trim();
    if (name && name !== doc.name) setDoc(await saveDoc({ ...doc, name }));
  };
  const saveOrder = async (ids: string[]) => setDoc(await saveDoc({ ...doc, pageIds: ids }));
  const move = (i: number, dir: -1 | 1) => {
    const next = moveItem(order, i, i + dir);
    setOrder(next);
    saveOrder(next);
  };
  const leaveMode = () => {
    setMode('normal');
    setSelected(new Set());
  };
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // ---- tapping, long-pressing and dragging pages ----
  const onDown = (e: React.PointerEvent, id: string) => {
    if (mode === 'reorder') {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setDragging(id);
      return;
    }
    press.current = null; // every tap starts fresh (a past long press must not swallow it)
    if (mode === 'normal') {
      press.current = {
        fired: false,
        timer: window.setTimeout(() => {
          press.current!.fired = true;
          navigator.vibrate?.(30);
          setMode('select');
          setSelected(new Set([id]));
        }, LONG_PRESS_MS),
      };
    }
  };
  const cancelPress = () => press.current && clearTimeout(press.current.timer);
  const onMove = (e: React.PointerEvent) => {
    if (mode !== 'reorder' || !dragging) return cancelPress();
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-index]') as HTMLElement | null;
    if (!el) return;
    const to = Number(el.dataset.index);
    const from = order.indexOf(dragging);
    if (to !== from) setOrder(moveItem(order, from, to));
  };
  const onUp = (id: string) => {
    if (mode === 'reorder') {
      if (dragging) saveOrder(order);
      setDragging(null);
      return;
    }
    cancelPress();
    const wasLongPress = press.current?.fired;
    press.current = null;
    if (wasLongPress) return; // it already started selecting
    if (mode === 'select') toggle(id);
    else nav.go({ name: 'page', docId, pageId: id });
  };

  // ---- actions on selected pages ----
  const rotateSelected = async () => {
    const ids = order.filter((id) => selected.has(id));
    const updated = await ui.run('Rotating…', async (step) => {
      const out = new Map(pages);
      for (const [i, id] of ids.entries()) {
        step(`Rotating page ${i + 1} of ${ids.length}…`);
        const p = out.get(id)!;
        out.set(id, await reprocess(p, { rotation: ((p.rotation + 90) % 360) as Rotation }));
      }
      return out;
    });
    if (updated) setPages(updated);
  };
  const deleteSelected = async () => {
    if (!confirm(`Delete ${selected.size} page${selected.size === 1 ? '' : 's'}?`)) return;
    const next = await deletePages(docId, [...selected]);
    setDoc(next);
    setOrder(next.pageIds);
    leaveMode();
    ui.toast('Deleted');
  };

  const addFrom = async (how: 'camera' | 'files') => {
    setSheet(null);
    if (how === 'camera') return nav.go({ name: 'camera', docId });
    const files = await pickFiles('image/*,application/pdf,.pdf');
    if (!files.length) return;
    if (await ui.run('Adding pages…', (step) => importFiles(files, docId, step))) load();
  };

  const hint =
    mode === 'select'
      ? `${selected.size} selected`
      : mode === 'reorder'
        ? 'Drag pages into place'
        : `${count} page${count === 1 ? '' : 's'} · tap to edit, hold to select`;

  return (
    <>
      <TopBar title={<span onClick={rename} title="Rename">{doc.name}</span>} onBack={mode === 'normal' ? nav.back : leaveMode}>
        {mode === 'normal' && (
          <>
            <button className="icon-btn" onClick={rename} aria-label="Rename">
              <Icon name="pen" />
            </button>
            <button className="icon-btn" onClick={() => setSheet('more')} aria-label="More">
              <Icon name="more" />
            </button>
          </>
        )}
      </TopBar>
      <main className="content">
        <p className="muted" style={{ marginTop: 0 }}>
          {hint}
        </p>
        <div className={`pagegrid ${mode}`}>
          {order.map((id, i) => {
            const p = pages.get(id);
            if (!p) return null;
            return (
              <div key={id} className={`pagecell ${dragging === id ? 'dragging' : ''} ${selected.has(id) ? 'picked' : ''}`} data-index={i} data-page={id}>
                <button
                  className="pagebtn"
                  onPointerDown={(e) => onDown(e, id)}
                  onPointerMove={onMove}
                  onPointerUp={() => onUp(id)}
                  onPointerCancel={() => (cancelPress(), setDragging(null))}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label={`Page ${i + 1}`}
                  aria-pressed={mode === 'select' ? selected.has(id) : undefined}
                >
                  <img src={blobUrl(p.thumb)} alt="" draggable={false} />
                  {mode === 'select' && <span className="tick">{selected.has(id) && <Icon name="check" size={16} />}</span>}
                </button>
                {mode === 'reorder' && (
                  <div className="order">
                    <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move earlier">
                      <Icon name="left" size={18} />
                    </button>
                    <button onClick={() => move(i, 1)} disabled={i === count - 1} aria-label="Move later">
                      <Icon name="right" size={18} />
                    </button>
                  </div>
                )}
                <div className="num">{i + 1}</div>
              </div>
            );
          })}
          {mode === 'normal' && (
            <button className="addcell" onClick={() => setSheet('add')} aria-label="Add pages">
              <Icon name="plus" size={30} />
            </button>
          )}
        </div>
      </main>

      <nav className="actionbar">
        {mode === 'select' ? (
          <>
            <button className="tool" onClick={() => setSelected(selected.size === count ? new Set() : new Set(order))}>
              <Icon name="check" />
              {selected.size === count ? 'Select none' : 'Select all'}
            </button>
            <button className="tool" onClick={rotateSelected} disabled={!selected.size}>
              <Icon name="rotate" />
              Rotate
            </button>
            <button className="tool" onClick={deleteSelected} disabled={!selected.size}>
              <Icon name="trash" />
              Delete
            </button>
            <button className="tool primary" onClick={leaveMode}>
              <Icon name="close" />
              Done
            </button>
          </>
        ) : mode === 'reorder' ? (
          <button className="tool primary" onClick={leaveMode}>
            <Icon name="check" />
            Done
          </button>
        ) : (
          <>
            <button className="tool" onClick={() => setSheet('add')}>
              <Icon name="plus" />
              Add
            </button>
            <button className="tool" onClick={() => setMode('select')} disabled={!count}>
              <Icon name="check" />
              Select
            </button>
            <button className="tool" onClick={() => setMode('reorder')} disabled={count < 2}>
              <Icon name="move" />
              Reorder
            </button>
            <button className="tool primary" onClick={() => setSheet('export')} disabled={!count}>
              <Icon name="share" />
              Export
            </button>
          </>
        )}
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
