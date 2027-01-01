import { defineConfig } from '@playwright/test';

/** Below a sub-path, as a web host may serve it. */
const ADDRESS = 'http://127.0.0.1:4735/birdSimulator/';

/** Tests the built game in installed browsers. Apart from the desktop tests, because CI does not run these. */
export default defineConfig({
  testDir: 'tests/web',
  timeout: 60_000,
  workers: 1,
  expect: { timeout: 15_000 },
  use: {
    baseURL: ADDRESS,
    viewport: { width: 640, height: 360 },
    // Like hardware acceleration turned off in the settings. Every computer then draws the same, in software.
    launchOptions: { args: ['--disable-gpu', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'edge', use: { channel: 'msedge' } },
  ],
  webServer: {
    command: 'npx vite preview --base /birdSimulator/ --host 127.0.0.1 --port 4735 --strictPort',
    url: ADDRESS,
    reuseExistingServer: false,
  },
});
