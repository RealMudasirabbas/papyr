import { useEffect, useRef, useState } from 'react';
import { detectDocument, type Cv } from '../lib/cv';
import type { Quad } from '../lib/geometry';
import { blobUrl, makeCanvas } from '../lib/image';
import { loadCv } from '../lib/loadCv';
import { addPage, createDoc, getDoc, getPage } from '../lib/db';
import type { Nav } from '../router';
import { importFiles, pageFromPhoto } from '../scan';
import { Icon, pickFiles, useUi } from '../ui';

/** Where the video is drawn inside its box (object-fit: contain). */
function fitRect(boxW: number, boxH: number, vw: number, vh: number) {
  const s = Math.min(boxW / vw, boxH / vh);
  return { s, ox: (boxW - vw * s) / 2, oy: (boxH - vh * s) / 2 };
}

export function Camera({ nav, docId }: { nav: Nav; docId?: string }) {
  const ui = useUi();
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const cvRef = useRef<Cv | null>(null);
  const lastQuad = useRef<Quad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // null = not supported
  const [count, setCount] = useState(0);
  const [thumb, setThumb] = useState<string | null>(null);
  const [found, setFound] = useState(false);

  // pages already in this document (when adding to an existing one)
  useEffect(() => {
    (async () => {
      if (!docId) return;
      const d = await getDoc(docId);
      if (!d) return;
      setCount(d.pageIds.length);
      const last = d.pageIds.at(-1);
      const p = last && (await getPage(last));
      if (p) setThumb(blobUrl(p.thumb));
    })();
  }, [docId]);

  // camera on/off
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(window.isSecureContext ? 'This browser has no camera access.' : 'Camera access needs a secure (https) address.');
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        const track = s.getVideoTracks()[0];
        const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
        if (caps?.torch) setTorch(false);
        setReady(true);
      } catch (e) {
        const name = (e as Error).name;
        setError(
          name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow the camera for this site in your browser settings, or use the options below.'
            : name === 'NotFoundError'
              ? 'No camera was found on this device.'
              : `The camera could not start (${(e as Error).message}).`,
        );
      }
    })();
    loadCv().then((cv) => (cvRef.current = cv)).catch(() => {});
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // live page outline, a few times per second
  useEffect(() => {
    if (!ready) return;
    let timer = 0;
    const small = makeCanvas(1, 1);
    const tick = () => {
      const v = video.current;
      const cv = cvRef.current;
      const ov = overlay.current;
      if (v && cv && ov && v.videoWidth) {
        const s = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
        small.width = Math.round(v.videoWidth * s);
        small.height = Math.round(v.videoHeight * s);
        small.getContext('2d', { willReadFrequently: true })!.drawImage(v, 0, 0, small.width, small.height);
        const mat = cv.imread(small);
        const q = detectDocument(cv, mat);
        mat.delete();
        lastQuad.current = q ? (q.map((p) => ({ x: p.x / s, y: p.y / s })) as Quad) : null;
        setFound(!!q);
        // draw
        const box = ov.getBoundingClientRect();
        ov.width = box.width * devicePixelRatio;
        ov.height = box.height * devicePixelRatio;
        const ctx = ov.getContext('2d')!;
        ctx.clearRect(0, 0, ov.width, ov.height);
        if (q) {
          const f = fitRect(ov.width, ov.height, small.width, small.height);
          ctx.beginPath();
          q.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, f.ox + p.x * f.s, f.oy + p.y * f.s));
          ctx.closePath();
          ctx.fillStyle = 'rgba(47, 207, 149, 0.18)';
          ctx.fill();
          ctx.lineWidth = 3 * devicePixelRatio;
          ctx.strokeStyle = '#2fcf95';
          ctx.stroke();
        }
      }
      timer = window.setTimeout(tick, 300);
    };
    tick();
    return () => clearTimeout(timer);
  }, [ready]);

  const ensureDoc = async () => docId ?? (await createDoc()).id;

  const capture = async () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const frame = makeCanvas(v.videoWidth, v.videoHeight);
    frame.getContext('2d')!.drawImage(v, 0, 0);
    const result = await ui.run('Scanning…', async () => {
      const cv = await loadCv();
      const id = await ensureDoc();
      // the live outline is a good starting point; the crop screen lets you adjust it
      const page = await pageFromPhoto(cv, id, frame, undefined, lastQuad.current ?? undefined);
      await addPage(id, page);
      return { id, page };
    });
    if (!result) return;
    // keep later camera visits in the same document
    if (!docId) nav.go({ name: 'camera', docId: result.id }, { replace: true });
    nav.go({ name: 'crop', docId: result.id, pageId: result.page.id, fromCamera: true });
  };

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  const fromFiles = async (capture?: 'environment') => {
    const files = await pickFiles('image/*', !capture, capture);
    if (!files.length) return;
    const doc = await ui.run('Scanning…', (step) => importFiles(files, docId, step));
    if (doc) nav.go({ name: 'doc', docId: doc.id }, { replace: true });
  };

  const finish = () => (docId ? nav.go({ name: 'doc', docId }, { replace: true }) : nav.back());

  return (
    <div className="camera">
      <div className="camera-stage">
        <video ref={video} playsInline muted />
        <canvas ref={overlay} />
        <div className="camera-top">
          <button className="icon-btn" onClick={nav.back} aria-label="Close camera">
            <Icon name="close" />
          </button>
          {torch !== null && (
            <button className={`icon-btn ${torch ? 'on' : ''}`} onClick={toggleTorch} aria-label="Flash">
              <Icon name="flash" />
            </button>
          )}
        </div>
        {error ? (
          <div className="camera-error">
            <div>{error}</div>
            <button className="btn primary" onClick={() => fromFiles('environment')}>
              <Icon name="camera" /> Use the phone's camera app
            </button>
            <button className="btn" onClick={() => fromFiles()}>
              <Icon name="image" /> Pick photos instead
            </button>
          </div>
        ) : (
          ready && <div className="camera-hint">{found ? 'Page found: hold steady and tap the button' : 'Point at a document on a contrasting surface'}</div>
        )}
      </div>
      <div className="camera-bar">
        <div className="camera-side">
          <button onClick={() => fromFiles()} aria-label="Import photos">
            <Icon name="image" size={26} />
            Import
          </button>
        </div>
        <button className="shutter" onClick={capture} disabled={!ready} aria-label="Take photo" />
        <div className="camera-side">
          {count > 0 ? (
            <button onClick={finish} aria-label={`Done, ${count} pages`}>
              <div className="stack">
                {thumb && <img src={thumb} alt="" />}
                <span>{count}</span>
              </div>
              Done
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
