// Pauldron desktop shell (Electron main process).
// The whole app is the same web build; this file only adds a native window,
// native Save/Open dialogs and "double-click a .pauldron project to open it".
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

const isMac = process.platform === 'darwin';
let win = null;
let pendingFile = null; // file passed by the OS before the window was ready

// ---- single instance: a second launch (e.g. double-clicking a project) goes to the open window
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const f = projectFromArgv(argv);
    if (f) openInWindow(f);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

// macOS delivers files through this event, possibly before 'ready'
app.on('open-file', (e, file) => {
  e.preventDefault();
  if (win) openInWindow(file); else pendingFile = file;
});

function projectFromArgv(argv) {
  return argv.slice(1).find(a => /\.(pauldron|json)$/i.test(a) && fsSync.existsSync(a)) ?? null;
}

// ---- window state --------------------------------------------------------------------------
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() {
  try { return JSON.parse(fsSync.readFileSync(stateFile(), 'utf8')); } catch { return { width: 1440, height: 900 }; }
}
function saveState() {
  if (!win) return;
  try {
    const b = win.getNormalBounds();
    fsSync.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch { /* not fatal */ }
}

function createWindow() {
  const s = loadState();
  win = new BrowserWindow({
    x: s.x, y: s.y, width: s.width, height: s.height,
    minWidth: 900, minHeight: 600,
    backgroundColor: '#17191c',
    title: 'Pauldron',
    icon: path.join(__dirname, 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (s.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.on('closed', () => { win = null; });

  // Links open in the user's browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); }
  });
  // Anything that still goes through a browser-style download gets a proper Save dialog.
  win.webContents.session.on('will-download', (_e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('documents'), item.getFilename()) });
  });

  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  win.webContents.once('did-finish-load', () => {
    const f = pendingFile ?? projectFromArgv(process.argv);
    pendingFile = null;
    if (f) openInWindow(f);
  });
}

async function openInWindow(file) {
  if (!win) { pendingFile = file; return; }
  try {
    const text = await fs.readFile(file, 'utf8');
    win.webContents.send('pauldron:open-file', { name: path.basename(file), text });
  } catch (err) {
    dialog.showErrorBox('Could not open file', `${file}\n\n${err.message}`);
  }
}

// ---- IPC: native dialogs -------------------------------------------------------------------
const FILTERS = {
  stl: { name: 'STL model', extensions: ['stl'] },
  zip: { name: 'ZIP archive', extensions: ['zip'] },
  json: { name: 'JSON file', extensions: ['json'] },
  pauldron: { name: 'Pauldron project', extensions: ['pauldron'] },
  csv: { name: 'CSV spreadsheet', extensions: ['csv'] },
  png: { name: 'PNG image', extensions: ['png'] },
};
let lastDir = null;

ipcMain.handle('pauldron:save-file', async (_e, { name, data }) => {
  const ext = path.extname(name).slice(1).toLowerCase();
  const res = await dialog.showSaveDialog(win, {
    title: 'Save',
    defaultPath: path.join(lastDir ?? app.getPath('documents'), name),
    filters: [FILTERS[ext] ?? { name: ext.toUpperCase(), extensions: [ext] }, { name: 'All files', extensions: ['*'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, declined: true };
  await fs.writeFile(res.filePath, Buffer.from(data));
  lastDir = path.dirname(res.filePath);
  return { ok: true, name: path.basename(res.filePath), path: res.filePath };
});

ipcMain.handle('pauldron:show-in-folder', (_e, p) => { if (typeof p === 'string') shell.showItemInFolder(p); });

ipcMain.handle('pauldron:info', () => ({ version: app.getVersion(), platform: process.platform }));

// ---- menus ---------------------------------------------------------------------------------
// Pauldron draws its own menu bar inside the window (like the web version), so Windows and
// Linux get no native menu. macOS always shows one, so it gets a minimal standard menu.
function setupMenu() {
  if (!isMac) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
    { role: 'windowMenu' },
  ]));
}

app.whenReady().then(() => {
  setupMenu();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (!isMac) app.quit(); });
