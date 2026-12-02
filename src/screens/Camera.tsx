import { useEffect, useRef, useState } from 'react';
import { detectDocument, type Cv } from '../lib/cv';
import type { Quad } from '../lib/geometry';
import { blobUrl, makeCanvas } from '../lib/image';
import { loadCv } from '../lib/loadCv';
import { addPage, createDoc, getDoc, getPage } from '../lib/db';
import { getSettings, setSettings } from '../lib/settings';
import { SteadyTracker, type Phase } from '../lib/stability';
import type { Nav } from '../router';
import { importFiles, pageFromPhoto } from '../scan';
import { afterScan } from '../ocrQueue';
import { Icon, pickFiles, useUi } from '../ui';

/** Where the video is drawn inside its box (object-fit: contain). */
function fitRect(boxW: number, boxH: number, vw: number, vh: number) {
  const s = Math.min(boxW / vw, boxH / vh);
  return { s, ox: (boxW - vw * s) / 2, oy: (boxH - vh * s) / 2 };
}

const HINTS: Record<Phase['state'], string> = {
  searching: 'Point at a document on a contrasting surface',
  holding: 'Hold steady…',
  capture: 'Capturing…',
  waiting: 'Got it! Put the next page down',
};

export function Camera({ nav, docId: startDocId }: { nav: Nav; docId?: string }) {
  const ui = useUi();
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const cvRef = useRef<Cv | null>(null);
  const lastQuad = useRef<Quad | null>(null);
  const docRef = useRef<string | undefined>(startDocId);
  const busy = useRef(false);
  const tracker = useRef(new SteadyTracker());
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<boolean | null>(null); // null = not supported
  const [count, setCount] = useState(0);
  const [thumb, setThumb] = useState<string | null>(null);
  const [auto, setAuto] = useState(getSettings().autoCapture);
  const [phase, setPhase] = useState<Phase>({ state: 'searching' });
  const [flash, setFlash] = useState(0);
  const autoRef = useRef(auto);
  autoRef.current = auto;

  // pages already in this document (when adding to an existing one)
  useEffect(() => {
    (async () => {
      if (!startDocId) return;
      const d = await getDoc(startDocId);
      if (!d) return;
      setCount(d.pageIds.length);
      const last = d.pageIds.at(-1);
      const p = last && (await getPage(last));
      if (p) setThumb(blobUrl(p.thumb));
    })();
  }, [startDocId]);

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

  const ensureDoc = async () => {
    if (!docRef.current) {
      docRef.current = (await createDoc()).id;
      // the address now points at this document (Back from it returns here, not a fresh scan)
      nav.go({ name: 'camera', docId: docRef.current }, { replace: true });
    }
    return docRef.current;
  };

  /** Take the photo. `stay`: keep scanning (auto mode) instead of opening the crop screen. */
  const capture = async (stay: boolean) => {
    const v = video.current;
    if (!v?.videoWidth || busy.current) return;
    busy.current = true;
    const frame = makeCanvas(v.videoWidth, v.videoHeight);
    frame.getContext('2d')!.drawImage(v, 0, 0);
    const quad = lastQuad.current;
    tracker.current.reset(quad);
    setFlash((f) => f + 1);
    navigator.vibrate?.(40);
    try {
      const make = async () => {
        const cv = await loadCv();
        const id = await ensureDoc();
        // the live outline is a good starting point; the crop screen lets you adjust it
        const page = await pageFromPhoto(cv, id, frame, undefined, quad ?? undefined);
        await addPage(id, page);
        afterScan([page.id]);
        return { id, page };
      };
      if (stay) {
        const { id, page } = await make(); // no overlay: keep the camera live
        setCount((await getDoc(id))?.pageIds.length ?? 0); // the real count, not a guess
        setThumb(blobUrl(page.thumb));
      } else {
        const r = await ui.run('Scanning…', make);
        if (r) nav.go({ name: 'crop', docId: r.id, pageId: r.page.id, fromCamera: true });
      }
    } catch (e) {
      ui.toast((e as Error).message || 'Could not save the photo', 'error');
    } finally {
      busy.current = false;
    }
  };
  const captureRef = useRef(capture);
  captureRef.current = capture;

  // live page outline + auto-capture, a few times per second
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
        const ph = tracker.current.update(q, small.width, small.height, performance.now());
        setPhase(ph);
        if (autoRef.current && ph.state === 'capture' && !busy.current) captureRef.current(true);
        // draw the outline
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
          const steady = ph.state === 'holding' && ph.progress > 0.3;
          ctx.fillStyle = steady ? 'rgba(110, 231, 200, 0.28)' : 'rgba(110, 231, 200, 0.14)';
          ctx.fill();
          ctx.lineWidth = 3 * devicePixelRatio;
          ctx.strokeStyle = '#6ee7c8';
          ctx.stroke();
        }
      }
      timer = window.setTimeout(tick, 220);
    };
    tick();
    return () => clearTimeout(timer);
  }, [ready]);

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
  const toggleAuto = () => {
    setAuto(!auto);
    setSettings({ autoCapture: !auto });
    tracker.current.reset();
    ui.toast(!auto ? 'Auto-capture on: hold the page steady' : 'Auto-capture off: tap the button to take each photo');
  };

  const fromFiles = async (capture?: 'environment') => {
    const files = await pickFiles('image/*', !capture, capture);
    if (!files.length) return;
    const doc = await ui.run('Scanning…', (step) => importFiles(files, docRef.current, step));
    if (doc) nav.go({ name: 'doc', docId: doc.id }, { replace: true });
  };

  const finish = () => (docRef.current ? nav.go({ name: 'doc', docId: docRef.current }, { replace: true }) : nav.back());
  const progress = auto && phase.state === 'holding' ? phase.progress : 0;

  return (
    <div className="camera">
      <div className="camera-stage">
        <video ref={video} playsInline muted />
        <canvas ref={overlay} />
        {flash > 0 && <div key={flash} className="flash" />}
        <div className="camera-top">
          <button className="icon-btn" onClick={nav.back} aria-label="Close camera">
            <Icon name="close" />
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className={`auto-btn ${auto ? 'on' : ''}`} onClick={toggleAuto} aria-pressed={auto} aria-label="Auto-capture">
              AUTO
            </button>
            {torch !== null && (
              <button className={`icon-btn ${torch ? 'on' : ''}`} onClick={toggleTorch} aria-label="Flash">
                <Icon name="flash" />
              </button>
            )}
          </div>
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
          ready && (
            <div className="camera-hint" role="status">
              {auto ? HINTS[phase.state] : phase.state === 'searching' ? HINTS.searching : 'Page found: tap the button'}
            </div>
          )
        )}
      </div>
      <div className="camera-bar">
        <div className="camera-side">
          <button onClick={() => fromFiles()} aria-label="Import photos">
            <Icon name="image" size={26} />
            Import
          </button>
        </div>
        <button
          className="shutter"
          style={{ '--p': progress } as React.CSSProperties}
          onClick={() => capture(auto)}
          disabled={!ready}
          aria-label="Take photo"
        />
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
