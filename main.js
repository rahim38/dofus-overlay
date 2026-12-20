const { app, BrowserWindow, globalShortcut, ipcMain, dialog, clipboard, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;

// Raccourcis globaux (modifiables ici). Ils fonctionnent même quand Dofus a le focus.
const SHORTCUTS = {
  'CommandOrControl+Shift+O': () => setClickThrough(!clickThrough),
  'CommandOrControl+Shift+H': () => { if (win.isVisible()) win.hide(); else win.showInactive(); },
  'CommandOrControl+Shift+PageDown': () => send('shortcut', 'next'),
  'CommandOrControl+Shift+PageUp': () => send('shortcut', 'prev'),
  'CommandOrControl+Shift+G': () => send('shortcut', 'copy')
};
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;

let win;
let clickThrough = false;
let closing = false;

const userFile = (name) => path.join(app.getPath('userData'), name);
const dataFile = () => userFile('data.json');
const send = (channel, ...args) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); };

// Une seule instance : deux overlays écriraient dans le même data.json
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.showInactive(); } });

// ---------- Position / taille de la fenêtre ----------
function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(userFile('window.json'), 'utf8'));
    const ok = ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k]));
    if (!ok) return {};
    // ignore une position hors de tout écran (écran débranché, etc.)
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x + 60 < a.x + a.width && b.x + b.width - 60 > a.x && b.y + 20 < a.y + a.height && b.y + 40 > a.y;
    });
    return visible ? b : { width: b.width, height: b.height };
  } catch { return {}; }
}
let boundsTimer;
function saveBoundsSoon() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    fsp.writeFile(userFile('window.json'), JSON.stringify(win.getBounds())).catch(() => {});
  }, 400);
}

function createWindow() {
  win = new BrowserWindow({
    width: 380,
    height: 600,
    minWidth: 300,
    minHeight: 260,
    ...loadBounds(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.loadFile('index.html');
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('move', saveBoundsSoon);
  win.on('resize', saveBoundsSoon);

  // Fermeture (croix, Alt+F4, barre des tâches…) : on laisse d'abord l'interface sauvegarder
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    closing = true;
    send('before-close');
    setTimeout(() => { if (win && !win.isDestroyed()) win.destroy(); }, 2000);
  });
}

function setClickThrough(value) {
  clickThrough = value;
  win.setIgnoreMouseEvents(clickThrough, { forward: true });
  send('clickthrough', clickThrough);
}

app.whenReady().then(() => {
  if (!gotLock) return;
  createWindow();
  for (const [accel, fn] of Object.entries(SHORTCUTS)) {
    if (!globalShortcut.register(accel, fn)) console.warn('Raccourci indisponible (déjà pris ?) :', accel);
  }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

// ---------- Données ----------
// Écriture atomique (fichier temporaire puis renommage) et en série : pas de fichier à moitié écrit.
let writeChain = Promise.resolve();
function writeAtomic(file, text) {
  const job = writeChain.then(async () => {
    const tmp = file + '.tmp';
    await fsp.writeFile(tmp, text, 'utf8');
    await fsp.rename(tmp, file);
  });
  writeChain = job.catch(() => {});
  return job;
}

let backedUp = false;
ipcMain.handle('data:load', async () => {
  const file = dataFile();
  const tryRead = async (f) => JSON.parse(await fsp.readFile(f, 'utf8'));
  try {
    const data = await tryRead(file);
    if (!backedUp) { backedUp = true; fsp.copyFile(file, file + '.bak').catch(() => {}); } // copie de sécurité à chaque lancement
    return data;
  } catch (err) {
    if (err.code === 'ENOENT') { // pas de data.json : on tente la copie de sécurité
      try { return await tryRead(file + '.bak'); } catch { return null; }
    }
    // data.json illisible : on le met de côté au lieu de l'écraser, puis on tente la copie de sécurité
    await fsp.rename(file, userFile('data.corrompu-' + Date.now() + '.json')).catch(() => {});
    try { return await tryRead(file + '.bak'); } catch { return null; }
  }
});

ipcMain.handle('data:save', async (_e, data) => {
  await writeAtomic(dataFile(), JSON.stringify(data)); // compact : le guide complet fait plusieurs Mo
  return true;
});

ipcMain.handle('file:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Importer des quêtes (JSON)',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try {
    const st = await fsp.stat(r.filePaths[0]);
    if (st.size > MAX_IMPORT_BYTES) return { error: 'Fichier trop gros (max 100 Mo).' };
    return { data: JSON.parse(await fsp.readFile(r.filePaths[0], 'utf8')) };
  } catch (err) {
    return { error: 'Fichier JSON invalide : ' + err.message };
  }
});

ipcMain.handle('file:export', async (_e, data) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Exporter mes quêtes',
    defaultPath: 'mes-quetes-dofus.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return { canceled: true };
  try {
    await fsp.writeFile(r.filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { error: 'Export impossible : ' + err.message };
  }
});

ipcMain.handle('app:seed', async () => JSON.parse(await fsp.readFile(path.join(__dirname, 'quests.json'), 'utf8')));
ipcMain.handle('app:info', () => ({ version: app.getVersion() }));

ipcMain.on('clipboard:write', (_e, text) => clipboard.writeText(String(text).slice(0, 200)));
ipcMain.on('win:opacity', (_e, v) => win.setOpacity(Math.min(1, Math.max(0.3, Number(v) || 1))));
ipcMain.on('win:minimize', () => win.minimize());
ipcMain.on('win:close', () => win.close());
ipcMain.on('win:flushed', () => { if (win && !win.isDestroyed()) win.destroy(); });
