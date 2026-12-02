import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set when publishing to GitHub Pages (the app lives under /<repo>/ there).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // our own service worker (src/sw.ts): offline caching + receiving shared files
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Scanly – document scanner',
        short_name: 'Scanly',
        description: 'Scan documents to PDF, read text, sign and edit PDFs. Everything stays on your device.',
        theme_color: '#0f9f6e',
        background_color: '#f3f5f8',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // shows Scanly in other apps' Share menu (Android) for photos and PDFs
        share_target: {
          action: 'share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'files', accept: ['image/*', 'application/pdf', '.pdf'] }] },
        },
      },
      injectManifest: {
        // the app plus the ~13 MB image engine, so scanning works offline
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,wasm}'],
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
      },
    }),
  ],
});
