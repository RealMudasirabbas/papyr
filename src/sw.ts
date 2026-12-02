/// <reference lib="webworker" />
// Service worker: offline caching, plus receiving files shared from other apps
// (Android Share menu → Scanly), which arrive as a POST to ./share-target.
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

export const INBOX = 'share-inbox';

// the app plus the image engine, so scanning works offline
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// the text-recognition engine and language files, cached after first use
registerRoute(
  ({ url }) => url.origin === 'https://cdn.jsdelivr.net',
  new CacheFirst({
    cacheName: 'ocr-engine',
    plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 }), new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);

// Files shared into the app: keep them in a cache "inbox", then open the app to pick them up.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return;
  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const files = form.getAll('files').filter((f): f is File => f instanceof File);
      const inbox = await caches.open(INBOX);
      const stamp = Date.now();
      await Promise.all(
        files.map((f, i) =>
          inbox.put(
            new Request(`./__inbox/${stamp}-${i}`),
            new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(f.name) } }),
          ),
        ),
      );
      return Response.redirect(new URL('./?share=1', self.registration.scope).href, 303);
    })(),
  );
});

self.skipWaiting();
clientsClaim();
