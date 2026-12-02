// Small shared UI pieces: icons, top bar, busy overlay, toasts, bottom sheets.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

// ---- icons (inline SVG, no icon font needed) ----
const P: Record<string, string> = {
  back: 'M15 18l-6-6 6-6',
  camera: 'M3 7h3l2-3h8l2 3h3v13H3zM12 17a4 4 0 100-8 4 4 0 000 8z',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M8.5 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3',
  tools: 'M14 4l6 6-9 9H5v-6zM12 6l6 6',
  file: 'M6 2h9l5 5v15H6zM14 2v6h6',
  plus: 'M12 5v14M5 12h14',
  share: 'M4 12v8h16v-8M12 3v13M7 8l5-5 5 5',
  download: 'M12 3v13M7 11l5 5 5-5M4 21h16',
  rotate: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7',
  crop: 'M6 2v16h16M2 6h16v16',
  text: 'M4 6V4h16v2M12 4v16M9 20h6',
  pen: 'M3 21l4-1 12-12-3-3L4 17zM14 6l3 3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M14 6l-6 6 6 6',
  right: 'M10 6l6 6-6 6',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  flash: 'M13 2L4 14h7l-1 8 9-12h-7z',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  wand: 'M5 19L19 5M15 4l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM6 6l1-2 1 2 2 1-2 1-1 2-1-2-2-1z',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4',
  merge: 'M6 3v6l6 6v6M18 3v6l-6 6',
  split: 'M12 3v6M6 21v-6l6-6 6 6v6',
  shrink: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
  highlight: 'M4 20h16M7 16l3-9 7 7-9 3zM14 4l6 6',
  move: 'M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4',
  sign: 'M3 17c3 0 4-8 7-8s1 8 4 8 3-4 7-4M3 21h18',
};
export function Icon({ name, size = 22 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ''} />
    </svg>
  );
}

export function TopBar({ title, onBack, children }: { title: ReactNode; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack && (
        <button className="icon-btn" onClick={onBack} aria-label="Back">
          <Icon name="back" />
        </button>
      )}
      <div className="topbar-title">{title}</div>
      <div className="topbar-actions">{children}</div>
    </header>
  );
}

// ---- busy overlay + toasts, available everywhere ----
type Ui = {
  busy: (msg: string | null) => void;
  toast: (msg: string, kind?: 'ok' | 'error') => void;
  run: <T>(msg: string, fn: (step: (m: string) => void) => Promise<T>) => Promise<T | undefined>;
};
const UiContext = createContext<Ui>(null!);
export const useUi = () => useContext(UiContext);

export function UiProvider({ children }: { children: ReactNode }) {
  const [busyMsg, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const toast = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 2600);
  }, []);
  /** Show a busy overlay while `fn` runs; errors become a toast. */
  const run = useCallback(
    async <T,>(msg: string, fn: (step: (m: string) => void) => Promise<T>) => {
      setBusy(msg);
      try {
        return await fn(setBusy);
      } catch (e) {
        console.error(e);
        toast((e as Error).message || 'Something went wrong', 'error');
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );
  return (
    <UiContext.Provider value={{ busy: setBusy, toast, run }}>
      {children}
      {busyMsg && (
        <div className="busy" role="status">
          <div className="spinner" />
          <div>{busyMsg}</div>
        </div>
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </UiContext.Provider>
  );
}

/** A panel that slides up from the bottom (phones) / a centred dialog (PC). */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/** Hidden file picker opened by a button. */
export function pickFiles(accept: string, multiple = true, capture?: 'environment'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    if (capture) input.setAttribute('capture', capture);
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

export const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
