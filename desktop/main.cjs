/**
 * ESB Brand for Windows and Mac. The app carries its own server, so every screen opens without
 * internet. The person setting it up chooses where the data lives:
 *   - this computer: a database file in the app's data folder, or
 *   - the ESB server: shared with every branch. Work done offline is sent when it is back.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, utilityProcess, session } = require('electron');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const DEV_PORT = Number(process.env.ESB_PORT) || 0;
const PORT = DEV_PORT || 47831; // always the same: the saved offline copy belongs to this address
const ORIGIN = `http://127.0.0.1:${PORT}`;
if (process.env.ESB_DATA_DIR) app.setPath('userData', process.env.ESB_DATA_DIR);
app.setName('ESB Brand');

const userDir = () => app.getPath('userData');
const configFile = () => path.join(userDir(), 'config.json');
const dbFile = () => path.join(userDir(), 'esb.db');
const backupDir = () => path.join(app.getPath('documents'), 'ESB Brand backups');
const readConfig = () => { try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch { return null; } };
const writeConfig = (c) => { fs.mkdirSync(userDir(), { recursive: true }); fs.writeFileSync(configFile(), JSON.stringify(c, null, 2)); };

let server = null;
let win = null;
let setup = null;
let quitting = false;

const portFree = () => new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)));
  s.listen(PORT, '127.0.0.1');
});

async function startServer(config) {
  await stopServer();
  // Just reopened? The last server may still be closing.
  for (let i = 0; i < 25 && !(await portFree()); i++) await new Promise((r) => setTimeout(r, 200));
  if (!(await portFree())) throw new Error(`Another program is using port ${PORT} on this computer. Close it, or restart the computer, then open ESB Brand again.`);
  const root = app.isPackaged ? path.join(process.resourcesPath, 'server') : path.join(__dirname, '..', '.next-desktop', 'standalone');
  const log = fs.createWriteStream(path.join(userDir(), 'server.log'), { flags: 'w' });
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(PORT), HOSTNAME: '127.0.0.1', DB_FILE: dbFile(), DEMO: '1' };
  for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'ESB_SERVER_URL', 'VERCEL']) delete env[k];
  if (config.mode === 'server') env.ESB_SERVER_URL = config.url;
  const child = utilityProcess.fork(path.join(root, 'server.js'), [], { cwd: root, env, stdio: 'pipe', serviceName: 'ESB Brand server' });
  server = child;
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on('exit', () => {
    if (server !== child) return;
    server = null;
    if (!quitting && win) dialog.showMessageBox({ type: 'error', message: 'ESB Brand stopped unexpectedly', detail: 'Your saved work is safe. Open it again to carry on.', buttons: ['Open again', 'Quit'] }).then((r) => (r.response === 0 ? launch() : app.quit()));
  });
  for (let i = 0; i < 150; i++) {
    if (server !== child) throw new Error('The program could not start on this computer.');
    try { if ((await fetch(`${ORIGIN}/favicon.svg`)).ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('The program took too long to start.');
}

function stopServer() {
  const child = server;
  server = null;
  if (!child) return Promise.resolve();
  return new Promise((resolve) => { child.once('exit', resolve); child.kill(); setTimeout(resolve, 3000); });
}

/** A clean copy of this computer's database, safe to take while the app is running. */
function backupTo(file) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(dbFile(), { readOnly: true });
  try { fs.rmSync(file, { force: true }); db.prepare('VACUUM INTO ?').run(file); } finally { db.close(); }
}
function dailyBackup(refresh = false) {
  if (readConfig()?.mode !== 'local' || !fs.existsSync(dbFile())) return;
  try {
    const dir = path.join(userDir(), 'backups');
    const file = path.join(dir, `esb-${new Date().toISOString().slice(0, 10)}.db`);
    if (refresh || !fs.existsSync(file)) { backupTo(`${file}.new`); fs.renameSync(`${file}.new`, file); }
    fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort().slice(0, -14).forEach((f) => fs.rmSync(path.join(dir, f)));
  } catch (e) { console.error('Backup failed', e); }
}
async function backupNow() {
  if (readConfig()?.mode !== 'local') return dialog.showMessageBox({ message: 'The ESB server keeps this data', detail: 'This computer only has a working copy, so there is nothing to back up here.' });
  const r = await dialog.showSaveDialog({ title: 'Save a backup', defaultPath: path.join(backupDir(), `ESB Brand ${new Date().toISOString().slice(0, 10)}.db`) });
  if (r.canceled) return null;
  try { backupTo(r.filePath); return dialog.showMessageBox({ message: 'Backup saved', detail: `${r.filePath}\n\nIt contains client records. Keep it somewhere safe.` }); }
  catch (e) { return dialog.showMessageBox({ type: 'error', message: 'The backup wasn’t saved', detail: e.message }); }
}

/* ---------------- Windows ---------------- */
const outside = (url) => { if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); };
const ours = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };

function openWindow() {
  const saved = readConfig()?.window;
  win = new BrowserWindow({
    width: saved?.width ?? 1440, height: saved?.height ?? 920, x: saved?.x, y: saved?.y, minWidth: 380, minHeight: 600,
    title: 'ESB Brand', backgroundColor: '#f2f3ee', show: false, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  if (saved?.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (ours(url)) win.loadURL(url); else outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!ours(url)) { e.preventDefault(); outside(url); } });
  win.on('close', () => writeConfig({ ...readConfig(), window: { ...win.getNormalBounds(), max: win.isMaximized() } }));
  win.on('closed', () => { win = null; });
  win.loadURL(ORIGIN);
}

function openSetup() {
  if (setup) return setup.focus();
  setup = new BrowserWindow({ width: 620, height: 640, resizable: false, minimizable: false, title: 'Set up ESB Brand', backgroundColor: '#f2f3ee', webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') } });
  setup.setMenuBarVisibility(false);
  setup.on('closed', () => { setup = null; });
  return setup.loadFile(path.join(__dirname, 'setup.html'));
}
const fromSetup = (e) => setup && e.sender === setup.webContents;
ipcMain.handle('setup:get', (e) => (fromSetup(e) ? readConfig() : null));
ipcMain.handle('setup:save', async (e, choice) => {
  if (!fromSetup(e)) return { error: 'Not allowed.' };
  const next = { mode: 'local' };
  if (choice?.mode === 'server') {
    let url;
    try { url = new URL(String(choice.url).trim().replace(/^(?!https?:\/\/)/, 'https://')); } catch { return { error: 'That address doesn’t look right. It should look like https://spa-internal.vercel.app' }; }
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return { error: 'The address must start with https:// so client details stay private.' };
    try {
      const r = await fetch(new URL('/api/config', url), { signal: AbortSignal.timeout(15000) });
      const d = await r.json();
      if (!r.ok || typeof d.demo !== 'boolean') throw new Error('no');
      if (d.offline !== 1) return { error: 'That server is running an older version of ESB Brand that can’t save offline work yet. Update it first, then connect.' };
    } catch { return { error: 'No ESB Brand server answered at that address. Check it, and that this computer is online.' }; }
    Object.assign(next, { mode: 'server', url: url.origin });
  }
  writeConfig({ ...readConfig(), url: undefined, ...next });
  setTimeout(() => launch(), 50);
  return { ok: true };
});

function menu() {
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => win?.webContents.print() },
      { label: 'Save a backup…', click: backupNow }, { type: 'separator' },
      { label: 'Where the data is kept…', click: openSetup }, { type: 'separator' },
      { role: mac ? 'close' : 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
}

async function launch() {
  const config = readConfig();
  if (!config?.mode) return openSetup();
  try {
    await startServer(config);
    if (win) win.loadURL(ORIGIN); else openWindow();
    if (setup) setup.close();
    setTimeout(dailyBackup, 60000); // on the first run the database is created at sign-in
  } catch (e) {
    dialog.showErrorBox('ESB Brand couldn’t start', e.message);
    if (!win && !setup) app.quit();
  }
  return null;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const w = win ?? setup; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(['clipboard-sanitized-write', 'persistent-storage', 'notifications'].includes(permission)));
    menu();
    launch();
    setInterval(dailyBackup, 3 * 3600000);
  });
  app.on('activate', () => { if (!win && !setup && app.isReady()) { if (server) openWindow(); else launch(); } });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { quitting = true; dailyBackup(true); });
  app.on('will-quit', () => { const c = server; server = null; c?.kill(); });
}
