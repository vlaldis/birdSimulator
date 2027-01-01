const { app, BrowserWindow, net, protocol, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const dist = path.join(__dirname, '..', 'dist');

// Of two graphics cards, draw on the stronger one. Changes nothing on a computer with one, or when drawing in software.
app.commandLine.appendSwitch('force_high_performance_gpu');

// A real origin (unlike file://) allows ES modules and persistent storage.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// Two running games cannot share the stored players: the second one would show none and lose its own.
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => {
  const [window] = BrowserWindow.getAllWindows();
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const file = path.join(dist, decodeURIComponent(new URL(request.url).pathname));
    if (!file.startsWith(dist + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // The game is offline: nothing may leave the computer.
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }),
  );

  const window = new BrowserWindow({ width: 1280, height: 720, autoHideMenuBar: true, backgroundColor: '#8fcaf0' });
  window.loadURL('app://game/index.html');
});

app.on('window-all-closed', () => app.quit());
