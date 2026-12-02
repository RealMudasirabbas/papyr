// Small per-device preferences (localStorage). Safe if storage is blocked: defaults are used.
type Settings = {
  autoOcr: boolean; // read text in the background after scanning, so documents are searchable
  ocrLang: string;
  autoCapture: boolean; // camera takes the photo by itself when the page is steady
  lastBackup: number | null;
};
const DEFAULTS: Settings = { autoOcr: false, ocrLang: 'eng', autoCapture: true, lastBackup: null };
const KEY = 'scanly:settings'; // original app name, kept so settings survive the rename to Papyr

export function getSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: keep for this session only */
  }
  return next;
}
