import { useEffect, useRef, useState } from 'react';
import { deleteSignature, listSignatures, newId, saveSignature, type Signature } from '../lib/db';
import { trimSignature } from '../lib/annotate';
import { blobUrl, canvasToBlob } from '../lib/image';
import { Icon, Sheet, useUi } from '../ui';

const INKS = ['#111111', '#1f3fbf'];

/** Pick a saved signature, or draw a new one (saved for next time). */
export function SignatureSheet({ onPick, onClose }: { onPick: (image: Blob) => void; onClose: () => void }) {
  const ui = useUi();
  const [saved, setSaved] = useState<Signature[] | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [ink, setInk] = useState(INKS[0]);
  const pad = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    listSignatures().then((s) => {
      setSaved(s);
      if (!s.length) setDrawing(true);
    });
  }, []);

  // size the pad's pixels to its on-screen size (sharp lines on high-DPI phones)
  useEffect(() => {
    const c = pad.current;
    if (!drawing || !c) return;
    const r = c.getBoundingClientRect();
    c.width = r.width * devicePixelRatio;
    c.height = r.height * devicePixelRatio;
  }, [drawing]);

  const pos = (e: React.PointerEvent) => {
    const r = pad.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * devicePixelRatio, y: (e.clientY - r.top) * devicePixelRatio };
  };
  const stroke = (e: React.PointerEvent) => {
    if (!last.current) return;
    const ctx = pad.current!.getContext('2d')!;
    const p = pos(e);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.6 * devicePixelRatio * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };

  const useDrawn = async () => {
    const trimmed = trimSignature(pad.current!);
    if (!trimmed) return ui.toast('Draw your signature first', 'error');
    const image = await canvasToBlob(trimmed, 'image/png');
    await saveSignature({ id: newId(), image, createdAt: Date.now() });
    onPick(image);
  };

  return (
    <Sheet title="Signature" onClose={onClose}>
      {drawing ? (
        <>
          <canvas
            ref={pad}
            className="sigpad"
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture(e.pointerId);
              last.current = pos(e);
            }}
            onPointerMove={stroke}
            onPointerUp={() => (last.current = null)}
            aria-label="Draw your signature here"
          />
          <div className="swatches">
            {INKS.map((c) => (
              <button key={c} className={`swatch ${ink === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setInk(c)} aria-label={c === INKS[0] ? 'Black ink' : 'Blue ink'} />
            ))}
          </div>
          <div className="btn-row">
            <button className="btn" onClick={() => pad.current!.getContext('2d')!.clearRect(0, 0, pad.current!.width, pad.current!.height)}>
              Clear
            </button>
            <button className="btn primary" onClick={useDrawn}>
              <Icon name="check" /> Use signature
            </button>
          </div>
          {!!saved?.length && (
            <button className="btn block" onClick={() => setDrawing(false)}>
              Back to saved signatures
            </button>
          )}
        </>
      ) : (
        <>
          <div className="siglist">
            {saved?.map((s) => (
              <div key={s.id} className="sigitem">
                <button style={{ border: 'none', background: 'none', padding: 0 }} onClick={() => onPick(s.image)} aria-label="Use this signature">
                  <img src={blobUrl(s.image)} alt="Saved signature" />
                </button>
                <button
                  className="remove"
                  aria-label="Delete signature"
                  onClick={async () => {
                    await deleteSignature(s.id);
                    setSaved(await listSignatures());
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
          </div>
          <button className="btn block primary" onClick={() => setDrawing(true)}>
            <Icon name="pen" /> Draw a new signature
          </button>
        </>
      )}
    </Sheet>
  );
}
