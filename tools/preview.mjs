// Draws models or scenes in many shots into one picture: npx electron tools/preview.mjs <bird|city|people>
// The page tests/preview/<name>.html sets window.preview; the picture lands in test-results/preview/<name>.png.
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const TIME_LIMIT = 60_000;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function preview(name) {
  if (!/^[a-z-]+$/.test(name ?? '')) throw new Error('Usage: npx electron tools/preview.mjs <bird|city|people>');
  const server = await createServer({ root, configFile: false, logLevel: 'warn', server: { host: 'localhost' } });
  try {
    await server.listen();
    await app.whenReady();
    const window = new BrowserWindow({ show: false });
    window.webContents.on('console-message', ({ level, message }) => {
      // The page is local and needs Vite's inline scripts.
      if (message.includes('Electron Security Warning')) return;
      if (level === 'error' || level === 'warning') console.error(message);
    });
    await window.loadURL(new URL(`tests/preview/${name}.html`, server.resolvedUrls.local[0]).href);
    const result = await window.webContents.executeJavaScript('window.preview ?? null');
    if (!result) throw new Error('The preview page failed.');
    const output = join(root, 'test-results', 'preview', `${name}.png`);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, Buffer.from(result.picture.split(',')[1], 'base64'));
    console.log([...result.report, output].join('\n'));
    if (result.problems.length) throw new Error(result.problems.join('\n'));
  } finally {
    await server.close();
  }
}

setTimeout(() => {
  console.error('The preview took too long.');
  app.exit(1);
}, TIME_LIMIT);

preview(process.argv[2]).then(
  () => app.exit(0),
  (error) => {
    console.error(error);
    app.exit(1);
  },
);
