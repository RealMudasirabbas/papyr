import { defineConfig } from '@playwright/test';

// Uses the browser already installed on the machine: Edge on Windows, Chrome on CI.
const channel = process.env.CI ? 'chrome' : 'msedge';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel,
    viewport: { width: 412, height: 860 }, // a phone-sized window
    acceptDownloads: true,
    permissions: ['camera', 'clipboard-read', 'clipboard-write'],
    launchOptions: {
      // a fake camera, so the scanning screen can be tested without hardware
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
