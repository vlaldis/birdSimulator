// Draws the bird in many poses into one picture: npx electron tools/preview-bird.mjs
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'test-results', 'preview', 'nanday.png');

async function preview() {
  const server = await createServer({ root, configFile: false, logLevel: 'warn', server: { host: 'localhost' } });
  try {
    await server.listen();
    await app.whenReady();
    const window = new BrowserWindow({ show: false });
    window.webContents.on('console-message', ({ level, message }) => {
      if (level === 'error') console.error(message);
    });
    await window.loadURL(new URL('tests/preview/bird.html', server.resolvedUrls.local[0]).href);
    const picture = await window.webContents.executeJavaScript('window.birdPreview ?? null');
    if (!picture) throw new Error('The preview page failed.');
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, Buffer.from(picture.split(',')[1], 'base64'));
    console.log(output);
  } finally {
    await server.close();
  }
}

preview().then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
