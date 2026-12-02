// Picks up files shared into Scanly from other apps (put in the inbox by the service worker).
const INBOX = 'share-inbox';

/** Files waiting in the inbox (and empties it). */
export async function takeSharedFiles(): Promise<File[]> {
  if (!('caches' in window)) return [];
  const inbox = await caches.open(INBOX);
  const keys = await inbox.keys();
  const files: File[] = [];
  for (const req of keys) {
    const res = await inbox.match(req);
    if (res) {
      const name = decodeURIComponent(res.headers.get('X-File-Name') ?? 'shared');
      files.push(new File([await res.blob()], name, { type: res.headers.get('Content-Type') ?? '' }));
    }
    await inbox.delete(req);
  }
  return files;
}

/** True when the app was opened by the Share menu. Removes the marker from the address. */
export function openedByShare(): boolean {
  const url = new URL(location.href);
  if (!url.searchParams.has('share')) return false;
  url.searchParams.delete('share');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  return true;
}
