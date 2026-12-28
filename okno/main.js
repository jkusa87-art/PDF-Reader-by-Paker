/* Okno programów Paker (C#) na starszych Windows: Electron 22. Polecenia przychodzą wierszami JSON przez 127.0.0.1 – patrz Okno.cs. */
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron'), net = require('net'), path = require('path'), fs = require('fs');
require('./menu-pol.js');
const [port, key] = String(process.env.PAKER_OKNO_ADRES || '').split(':'); let win = null, origin = '', left = false;
if (!port || !key) app.exit(1); delete process.env.PAKER_OKNO_ADRES;
Menu.setApplicationMenu(null);
const sock = net.connect(+port, '127.0.0.1', () => sock.write(key + '\n')); sock.setNoDelay(true); sock.setEncoding('utf8');
const tell = (m) => { if (!sock.destroyed) sock.write(JSON.stringify(m) + '\n'); }, quit = () => { left = true; app.exit(0); };
let rest = '', chain = Promise.resolve(); sock.on('error', quit); sock.on('close', quit);
sock.on('data', (d) => { rest += d; const l = rest.split('\n'); rest = l.pop(); for (const x of l) if (x) chain = chain.then(() => run(JSON.parse(x))).catch((e) => console.error(e)); });
const ours = (u) => { try { return new URL(u).origin === origin; } catch { return false; } };
const out = (u) => { if (/^(https?|mailto):/i.test(u)) shell.openExternal(u).catch(() => {}); };
async function start(c) {
  if (c.data) { const d = path.join(c.data, 'okno'); fs.mkdirSync(d, { recursive: true }); app.setPath('userData', d); } await app.whenReady(); origin = new URL(c.url).origin;
  win = new BrowserWindow({ width: c.w, height: c.h, minWidth: c.minW, minHeight: c.minH, title: c.title, icon: c.icon, show: false, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, nodeIntegration: false, sandbox: true, devTools: !!c.dev } });
  const wc = win.webContents, state = () => { const [w, h] = win.getNormalBounds ? [win.getNormalBounds().width, win.getNormalBounds().height] : win.getSize(); tell({ t: 'state', w, h, max: win.isMaximized() }); };
  win.on('page-title-updated', (e) => e.preventDefault()); win.on('resized', state); win.on('maximize', state); win.on('unmaximize', state);
  win.on('close', (e) => { if (!left) { e.preventDefault(); tell({ t: 'closing' }); } });
  wc.on('will-navigate', (e, u) => { if (!ours(u)) { e.preventDefault(); out(u); } });
  wc.setWindowOpenHandler(({ url }) => { if (ours(url) || /^(blob:|about:blank)/.test(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: undefined, sandbox: true, contextIsolation: true, nodeIntegration: false } } }; out(url); return { action: 'deny' }; });
  wc.session.setPermissionRequestHandler((w, p, cb) => cb(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen'].includes(p)));
  ipcMain.on('msg', (e, v) => { if (e.sender === wc && e.senderFrame === wc.mainFrame && ours(e.senderFrame.url)) tell({ t: 'msg', v }); });
  win.once('ready-to-show', () => { if (c.max) win.maximize(); win.show(); state(); }); wc.on('render-process-gone', () => wc.reload());
  win.loadURL(c.url).catch((e) => console.error(e)); if (c.dev) wc.openDevTools();
}
async function pick(m) {
  const path_ = m.path || undefined, filters = m.filters && m.filters.length ? m.filters : undefined; let files = [];
  if (m.kind === 'save') { const r = await dialog.showSaveDialog(win, { title: m.title, defaultPath: path_, filters }); if (!r.canceled && r.filePath) files = [r.filePath]; }
  else { const r = await dialog.showOpenDialog(win, { title: m.title, defaultPath: path_, filters, properties: [m.kind === 'folder' ? 'openDirectory' : 'openFile'].concat(m.multi ? ['multiSelections'] : []) }); if (!r.canceled) files = r.filePaths; }
  tell({ t: 'dialog', id: m.id, files });
}
function run(m) {
  if (m.t === 'start') return start(m.v); if (m.t === 'close') return quit(); if (!win || win.isDestroyed()) return;
  if (m.t === 'msg') win.webContents.send('msg', m.v); else if (m.t === 'title') win.setTitle(m.v); else if (m.t === 'full') win.setFullScreen(m.v);
  else if (m.t === 'min') { if (m.v) win.minimize(); else { if (win.isMinimized()) win.restore(); win.show(); } } else if (m.t === 'top') { win.setAlwaysOnTop(m.v); if (!m.v) win.focus(); }
  else if (m.t === 'dialog') { pick(m).catch(() => tell({ t: 'dialog', id: m.id, files: [] })); }
}
app.on('window-all-closed', () => {});
