import { useEffect, useRef, useState } from 'react';
import { detectOrDefault } from '../lib/cv';
import { defaultQuad, orderCorners, type Pt, type Quad } from '../lib/geometry';
import { blobToCanvas, blobUrl, type Rotation } from '../lib/image';
import { loadCv } from '../lib/loadCv';
import { getPage, type Page } from '../lib/db';
import type { Nav } from '../router';
import { reprocess } from '../scan';
import { Icon, TopBar, useUi } from '../ui';

const LOUPE = 110;
const ZOOM = 2.5;

export function Crop({ nav, docId, pageId, fromCamera }: { nav: Nav; docId: string; pageId: string; fromCamera?: boolean }) {
  const ui = useUi();
  const [page, setPage] = useState<Page | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [rotation, setRotation] = useState<Rotation>(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getPage(pageId).then((p) => {
      if (!p) return nav.back();
      setPage(p);
      setQuad(p.quad);
      setRotation(p.rotation);
    });
  }, [pageId]);

  // fit the photo into the screen
  useEffect(() => {
    if (!page) return;
    const fit = () => {
      const maxW = Math.min(window.innerWidth - 32, 1000);
      const maxH = window.innerHeight - 200;
      const s = Math.min(maxW / page.ow, maxH / page.oh);
      setView({ w: page.ow * s, h: page.oh * s });
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [page]);

  if (!page || !quad) return <TopBar title="Adjust corners" onBack={nav.back} />;
  const s = view.w / page.ow; // photo pixels -> screen pixels

  const toPhoto = (e: React.PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.min(page.ow, Math.max(0, (e.clientX - r.left) / s)),
      y: Math.min(page.oh, Math.max(0, (e.clientY - r.top) / s)),
    };
  };
  const onMove = (e: React.PointerEvent) => {
    if (drag === null) return;
    const p = toPhoto(e);
    setQuad((q) => q!.map((c, i) => (i === drag ? p : c)) as Quad);
  };
  const endDrag = () => {
    if (drag === null) return;
    setDrag(null);
    setQuad((q) => orderCorners(q!)); // keep the corner order sane if they were crossed over
  };

  const auto = () =>
    ui.run('Finding the page…', async () => {
      const cv = await loadCv();
      const c = await blobToCanvas(page.original);
      const m = cv.imread(c);
      const r = detectOrDefault(cv, m);
      m.delete();
      setQuad(r.quad);
      if (!r.found) ui.toast("Couldn't find the page edges: drag the corners into place");
    });

  const save = async (then: 'back' | 'more' | 'done') => {
    const ok = await ui.run('Straightening…', () => reprocess(page, { quad, rotation }));
    if (!ok) return;
    if (then === 'done') nav.backTo({ name: 'doc', docId }); // camera → document
    else nav.back(); // back to the camera (keep scanning) or the page
  };

  const loupePt = drag !== null ? quad[drag] : null;

  return (
    <>
      <TopBar title="Adjust corners" onBack={nav.back}>
        <button className="icon-btn" onClick={() => setRotation(((rotation + 90) % 360) as Rotation)} aria-label="Rotate">
          <Icon name="rotate" />
        </button>
      </TopBar>
      <main className="content">
        <div
          ref={box}
          className="cropper"
          style={{ width: view.w, height: view.h }}
          onPointerMove={onMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <img src={blobUrl(page.original)} alt="Photo" />
          <svg viewBox={`0 0 ${view.w} ${view.h}`}>
            {/* dim everything outside the page */}
            <path
              fillRule="evenodd"
              fill="rgba(0,0,0,0.45)"
              d={`M0 0H${view.w}V${view.h}H0Z M${quad.map((p) => `${p.x * s} ${p.y * s}`).join(' L')} Z`}
            />
            <polygon points={quad.map((p) => `${p.x * s},${p.y * s}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
          </svg>
          {quad.map((p, i) => (
            <div
              key={i}
              className="handle"
              style={{ left: p.x * s, top: p.y * s }}
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture(e.pointerId);
                setDrag(i);
              }}
              onPointerMove={onMove}
              onPointerUp={endDrag}
              role="slider"
              aria-label={['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'][i] + ' corner'}
            />
          ))}
          {loupePt && (
            <div
              className="loupe"
              style={{
                left: Math.min(view.w - LOUPE, Math.max(0, loupePt.x * s - LOUPE / 2)),
                top: Math.max(-LOUPE - 10, loupePt.y * s - LOUPE - 40),
                backgroundImage: `url(${blobUrl(page.original)})`,
                backgroundSize: `${view.w * ZOOM}px ${view.h * ZOOM}px`,
                backgroundPosition: `${-(loupePt.x * s * ZOOM - LOUPE / 2)}px ${-(loupePt.y * s * ZOOM - LOUPE / 2)}px`,
              }}
            />
          )}
        </div>
        {rotation !== 0 && <p className="muted" style={{ textAlign: 'center' }}>The page will be rotated {rotation}°.</p>}
      </main>
      <nav className="actionbar">
        <button className="tool" onClick={auto}>
          <Icon name="wand" />
          Auto
        </button>
        <button className="tool" onClick={() => setQuad(defaultQuad(page.ow, page.oh, 0))}>
          <Icon name="full" />
          Whole photo
        </button>
        {fromCamera ? (
          <>
            <button className="tool" onClick={() => save('more')}>
              <Icon name="camera" />
              Next page
            </button>
            <button className="tool primary" onClick={() => save('done')}>
              <Icon name="check" />
              Done
            </button>
          </>
        ) : (
          <button className="tool primary" onClick={() => save('back')}>
            <Icon name="check" />
            Save
          </button>
        )}
      </nav>
    </>
  );
}
