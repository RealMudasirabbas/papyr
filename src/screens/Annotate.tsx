import { useEffect, useRef, useState } from 'react';
import { COLORS, HIGHLIGHTS, type Annotation } from '../lib/annotate';
import { getPage, newId, savePage, type Page } from '../lib/db';
import { blobToCanvas, blobUrl } from '../lib/image';
import type { Nav } from '../router';
import { thumbWithAnnotations } from '../scan';
import { Icon, TopBar, useUi } from '../ui';
import { SignatureSheet } from './SignatureSheet';

type Tool = 'select' | 'highlight' | 'pen';
type Drag =
  | { mode: 'move'; id: string; dx: number; dy: number }
  | { mode: 'resize'; id: string; x0: number; y0: number; w0: number; h0: number; keepAspect: boolean }
  | { mode: 'highlight'; x0: number; y0: number; id: string }
  | { mode: 'pen'; points: [number, number][] };

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function Annotate({ nav, docId, pageId }: { nav: Nav; docId: string; pageId: string }) {
  const ui = useUi();
  const [page, setPage] = useState<Page | null>(null);
  const [items, setItems] = useState<Annotation[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(COLORS[0]);
  const [hl, setHl] = useState(HIGHLIGHTS[0]);
  const [sigOpen, setSigOpen] = useState(false);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [dirty, setDirty] = useState(false);
  const [livePen, setLivePen] = useState<[number, number][] | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  void docId;

  useEffect(() => {
    getPage(pageId).then((p) => {
      if (!p) return nav.back();
      setPage(p);
      setItems(p.annotations);
    });
  }, [pageId]);

  useEffect(() => {
    if (!page) return;
    const fit = () => {
      const s = Math.min((Math.min(window.innerWidth, 1000) - 32) / page.pw, (window.innerHeight - 240) / page.ph);
      setView({ w: page.pw * s, h: page.ph * s });
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [page]);

  if (!page) return <TopBar title="Sign & mark" onBack={nav.back} />;
  const aspect = view.w / view.h; // page width / height

  const update = (id: string, patch: Partial<Annotation>) => {
    setItems((list) => list.map((a) => (a.id === id ? ({ ...a, ...patch } as Annotation) : a)));
    setDirty(true);
  };
  const add = (a: Annotation) => {
    setItems((list) => [...list, a]);
    setSel(a.id);
    setTool('select');
    setDirty(true);
  };
  const at = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };

  // ---- pointer handling on the page ----
  const onStageDown = (e: React.PointerEvent) => {
    const p = at(e);
    if (tool === 'select') return setSel(null);
    stage.current!.setPointerCapture(e.pointerId);
    if (tool === 'highlight') {
      const id = newId();
      drag.current = { mode: 'highlight', x0: p.x, y0: p.y, id };
      add({ id, kind: 'highlight', x: p.x, y: p.y, w: 0.001, h: 0.001, color: hl });
      setTool('highlight');
    } else {
      drag.current = { mode: 'pen', points: [[p.x, p.y]] };
      setLivePen([[p.x, p.y]]);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = at(e);
    if (d.mode === 'move') update(d.id, { x: clamp(p.x - d.dx, -0.5, 1), y: clamp(p.y - d.dy, -0.5, 1) });
    else if (d.mode === 'resize') {
      let w = Math.max(0.03, d.w0 + (p.x - d.x0));
      let h = Math.max(0.015, d.h0 + (p.y - d.y0));
      if (d.keepAspect) h = (w * d.h0) / d.w0;
      else if (!w) w = 0.03;
      update(d.id, { w, h });
    } else if (d.mode === 'highlight') {
      update(d.id, { x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) });
    } else if (d.mode === 'pen') {
      d.points.push([p.x, p.y]);
      setLivePen([...d.points]);
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === 'highlight') {
      const a = items.find((x) => x.id === d.id);
      if (a && (a.w < 0.01 || a.h < 0.005)) setItems((l) => l.filter((x) => x.id !== d.id)); // a tap, not a drag
    }
    if (d?.mode === 'pen' && d.points.length > 1) {
      const xs = d.points.map((q) => q[0]);
      const ys = d.points.map((q) => q[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      const w = Math.max(0.002, Math.max(...xs) - x), h = Math.max(0.002, Math.max(...ys) - y);
      add({ id: newId(), kind: 'ink', x, y, w, h, color, width: 0.004, points: d.points.map(([px, py]) => [(px - x) / w, (py - y) / h]) });
      setTool('pen'); // keep drawing
    }
    setLivePen(null);
  };

  const startMove = (e: React.PointerEvent, a: Annotation) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    stage.current!.setPointerCapture(e.pointerId);
    setSel(a.id);
    const p = at(e);
    drag.current = { mode: 'move', id: a.id, dx: p.x - a.x, dy: p.y - a.y };
  };
  const startResize = (e: React.PointerEvent, a: Annotation) => {
    e.stopPropagation();
    stage.current!.setPointerCapture(e.pointerId);
    const p = at(e);
    drag.current = { mode: 'resize', id: a.id, x0: p.x, y0: p.y, w0: a.w, h0: a.h, keepAspect: a.kind === 'image' || a.kind === 'text' };
  };

  // ---- adding things ----
  const addSignature = async (image: Blob) => {
    setSigOpen(false);
    const c = await blobToCanvas(image);
    const w = 0.35;
    const h = (w * aspect * c.height) / c.width;
    add({ id: newId(), kind: 'image', image, x: 0.55, y: clamp(0.8 - h, 0, 1), w, h });
    ui.toast('Drag the signature into place');
  };
  const addText = () => {
    const text = prompt('Text to add (use Enter for a new line)')?.replace(/\\n/g, '\n');
    if (!text?.trim()) return;
    const lines = text.split('\n');
    const lineH = 0.03;
    const longest = Math.max(...lines.map((l) => l.length));
    add({ id: newId(), kind: 'text', text, color, x: 0.1, y: 0.1, w: Math.min(0.8, (longest * lineH * 0.55) / aspect), h: lines.length * lineH * 1.2 });
  };

  const save = async () => {
    const ok = await ui.run('Saving…', async () => {
      const next = { ...page, annotations: items, thumb: await thumbWithAnnotations(page.processed, items) };
      await savePage(next);
      return true;
    });
    if (ok) nav.back();
  };
  const leave = () => (!dirty || confirm('Leave without saving your changes?')) && nav.back();

  const selected = items.find((a) => a.id === sel);

  return (
    <>
      <TopBar title="Sign & mark" onBack={leave}>
        <button className="btn primary" onClick={save} style={{ minHeight: 38, padding: '6px 14px' }}>
          <Icon name="check" /> Save
        </button>
      </TopBar>
      <main className="content">
        <div className="toolbar2">
          <div className="seg" style={{ maxWidth: 330, flex: 1 }}>
            <button className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')}>
              Move
            </button>
            <button className={tool === 'highlight' ? 'on' : ''} onClick={() => (setTool('highlight'), setSel(null))}>
              Highlight
            </button>
            <button className={tool === 'pen' ? 'on' : ''} onClick={() => (setTool('pen'), setSel(null))}>
              Pen
            </button>
          </div>
        </div>
        {(tool === 'pen' || tool === 'highlight' || selected?.kind === 'text') && (
          <div className="swatches" style={{ marginBottom: 10 }}>
            {(tool === 'highlight' ? HIGHLIGHTS : COLORS).map((c) => (
              <button
                key={c}
                className={`swatch ${(tool === 'highlight' ? hl : color) === c ? 'on' : ''}`}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                onClick={() => {
                  if (tool === 'highlight') setHl(c);
                  else {
                    setColor(c);
                    if (selected?.kind === 'text') update(selected.id, { color: c });
                  }
                }}
              />
            ))}
          </div>
        )}
        <div
          ref={stage}
          className="annot-stage"
          style={{ width: view.w, height: view.h, cursor: tool === 'select' ? 'default' : 'crosshair' }}
          onPointerDown={onStageDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <img src={blobUrl(page.processed)} alt="Page" />
          {items.map((a) => (
            <div
              key={a.id}
              className={`annot ${sel === a.id ? 'sel' : ''}`}
              style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` }}
              onPointerDown={(e) => startMove(e, a)}
            >
              {a.kind === 'image' && <img src={blobUrl(a.image)} alt="Signature" />}
              {a.kind === 'text' && (
                <div className="annot-text" style={{ color: a.color, fontSize: (a.h * view.h) / a.text.split('\n').length / 1.2 }}>
                  {a.text}
                </div>
              )}
              {a.kind === 'highlight' && <div style={{ width: '100%', height: '100%', background: a.color, opacity: 0.55, mixBlendMode: 'multiply' }} />}
              {a.kind === 'ink' && (
                <svg viewBox="0 0 1 1" preserveAspectRatio="none" style={{ width: '100%', height: '100%', overflow: 'visible' }}>
                  <polyline
                    points={a.points.map((p) => p.join(',')).join(' ')}
                    fill="none"
                    stroke={a.color}
                    strokeWidth={a.width * view.w}
                    vectorEffect="non-scaling-stroke"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              {sel === a.id && tool === 'select' && (
                <>
                  <button
                    className="remove"
                    aria-label="Remove"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      setItems((l) => l.filter((x) => x.id !== a.id));
                      setSel(null);
                      setDirty(true);
                    }}
                  >
                    <Icon name="close" size={14} />
                  </button>
                  <div className="resize" onPointerDown={(e) => startResize(e, a)} aria-label="Resize" />
                </>
              )}
            </div>
          ))}
          {livePen && (
            <svg viewBox="0 0 1 1" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
              <polyline points={livePen.map((p) => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={0.004 * view.w} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
      </main>
      <nav className="actionbar">
        <button className="tool primary" onClick={() => setSigOpen(true)}>
          <Icon name="sign" />
          Signature
        </button>
        <button className="tool" onClick={addText}>
          <Icon name="text" />
          Text
        </button>
        <button className="tool" onClick={() => (setTool('highlight'), setSel(null))}>
          <Icon name="highlight" />
          Highlight
        </button>
        <button className="tool" onClick={() => (setTool('pen'), setSel(null))}>
          <Icon name="pen" />
          Pen
        </button>
      </nav>
      {sigOpen && <SignatureSheet onPick={addSignature} onClose={() => setSigOpen(false)} />}
    </>
  );
}
