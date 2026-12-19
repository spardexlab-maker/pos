const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

// CRITICAL: keep this exact data folder so existing customer installations never lose data on upgrade
process.env.SUPER_POS_DATA_DIR = path.join(app.getPath('appData'), 'super-pos', 'super_pos_data');

const terminalConfig = require('./config');
const discovery = require('./discovery');
const printing = require('./printing');

// Only one copy of the program per computer (a second copy would fight over the server port)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

let mainWindow = null;
let config = terminalConfig.load();
let serverMod = null;
let serverInstance = null;
let serverPort = 0;
let discoveryResponder = null;
let activeOrigin = null; // e.g. http://192.168.1.10:4590

const UI_DIR = path.join(__dirname, 'ui');

function windowTitle() {
  if (!config) return 'Spardex Cashier Pro — إعداد الجهاز';
  const role = config.mode === 'server' ? 'الجهاز الرئيسي' : 'جهاز فرعي';
  return `Spardex Cashier Pro — ${config.terminalName} (${role})`;
}

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: windowTitle(),
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#090c12',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.on('page-title-updated', (e) => {
    e.preventDefault();
    mainWindow.setTitle(windowTitle());
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (activeOrigin && url.startsWith(activeOrigin)) return { action: 'allow' };
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // Never navigate the main window away to an external site
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || (activeOrigin && url.startsWith(activeOrigin))) return;
    e.preventDefault();
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
  });

  // In client mode, if the main computer cannot be reached while (re)loading the app,
  // show the "connecting" screen which retries automatically.
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = aborted (normal during navigation)
    if (config && config.mode === 'client' && activeOrigin && String(url).startsWith(activeOrigin)) {
      showOffline(desc);
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function showSetup() {
  activeOrigin = null;
  mainWindow.setTitle(windowTitle());
  mainWindow.loadFile(path.join(UI_DIR, 'setup.html'));
}

function showOffline(reason) {
  mainWindow.loadFile(path.join(UI_DIR, 'offline.html'), {
    query: {
      host: config ? config.serverHost : '',
      port: String(config ? config.port : ''),
      reason: reason || ''
    }
  });
}

async function startEmbeddedServer() {
  if (serverInstance) return serverPort;
  serverMod = require(path.join(__dirname, '..', 'server'));
  // 0.0.0.0 = accept connections from the other cashier computers on the shop network
  const { server, port } = await serverMod.startServer(config.port, '0.0.0.0');
  serverInstance = server;
  serverPort = port;
  try {
    discoveryResponder = discovery.startResponder(() => ({
      name: config.terminalName,
      host_name: os.hostname(),
      port: serverPort,
      version: app.getVersion()
    }));
  } catch (err) {
    console.error('Discovery responder failed:', err.message);
  }
  return port;
}

async function bootServerMode() {
  try {
    const port = await startEmbeddedServer();
    activeOrigin = `http://127.0.0.1:${port}`;
    mainWindow.loadURL(activeOrigin);
  } catch (err) {
    const inUse = err && err.code === 'EADDRINUSE';
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'error',
      title: 'تعذّر تشغيل الجهاز الرئيسي',
      message: inUse
        ? `المنفذ ${config.port} مستخدم من برنامج آخر على هذا الكمبيوتر.`
        : `تعذّر تشغيل السيرفر الداخلي: ${err.message}`,
      detail: inUse ? 'أغلق البرامج الأخرى أو غيّر رقم المنفذ من إعدادات الربط.' : '',
      buttons: ['إعدادات الربط', 'إعادة المحاولة', 'خروج'],
      defaultId: 1,
      cancelId: 2
    });
    if (choice === 0) showSetup();
    else if (choice === 1) bootServerMode();
    else app.quit();
  }
}

async function bootClientMode() {
  let check = await discovery.checkServer(config.serverHost, config.port, 3000);
  if (!check.ok) {
    // The main computer may have a new IP address: try to find it automatically
    const found = await discovery.discover(2500);
    if (found.length > 0) {
      const same = found.find((s) => s.host_name && config.serverHostName && s.host_name === config.serverHostName);
      const pick = same || (found.length === 1 ? found[0] : null);
      if (pick) {
        config = terminalConfig.save({ ...config, serverHost: pick.address, serverHostName: pick.host_name || config.serverHostName, port: pick.port || config.port });
        check = await discovery.checkServer(config.serverHost, config.port, 3000);
      }
    }
  }
  activeOrigin = `http://${config.serverHost}:${config.port}`;
  if (check.ok && check.data && check.data.host_name && check.data.host_name !== config.serverHostName) {
    config = terminalConfig.save({ ...config, serverHostName: check.data.host_name });
  }
  if (check.ok) mainWindow.loadURL(activeOrigin);
  else showOffline(check.error);
}

let booting = false;
async function boot() {
  if (booting || !mainWindow) return;
  booting = true;
  try {
    mainWindow.setTitle(windowTitle());
    if (!config) return showSetup();
    if (config.mode === 'server') return await bootServerMode();
    return await bootClientMode();
  } finally {
    booting = false;
  }
}

let exitBackupDone = false;
function runExitBackup() {
  if (exitBackupDone) return;
  exitBackupDone = true;
  if (serverMod && typeof serverMod.runExitBackupIfEnabled === 'function') {
    try { serverMod.runExitBackupIfEnabled(); } catch { /* ignore */ }
  }
}

function restartApp() {
  runExitBackup();
  if (!process.env.SPARDEX_NO_RELAUNCH) app.relaunch(); // (automated tests start the app themselves)
  app.exit(0);
}

// Opens Windows Firewall for this program (asks for administrator permission once)
function addFirewallRule() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ ok: false, error: 'متاح على ويندوز فقط' });
    const port = (config && config.port) || terminalConfig.DEFAULT_PORT;
    const name = 'Spardex Cashier Pro';
    const exe = process.execPath;
    const script = [
      '@echo off',
      `netsh advfirewall firewall delete rule name="${name}" >nul 2>&1`,
      `netsh advfirewall firewall add rule name="${name}" dir=in action=allow program="${exe}" enable=yes profile=any`,
      `netsh advfirewall firewall add rule name="${name}" dir=in action=allow protocol=TCP localport=${port} profile=any`,
      `netsh advfirewall firewall add rule name="${name}" dir=in action=allow protocol=UDP localport=${terminalConfig.DISCOVERY_PORT} profile=any`
    ].join('\r\n');
    const file = path.join(os.tmpdir(), 'spardex-firewall.cmd');
    try {
      fs.writeFileSync(file, script, 'utf8');
    } catch (err) {
      return resolve({ ok: false, error: err.message });
    }
    const ps = `Start-Process -FilePath '${file.replace(/'/g, "''")}' -Verb RunAs -WindowStyle Hidden -Wait`;
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true }, (err) => {
      if (err) resolve({ ok: false, error: 'تم رفض صلاحية المدير أو حدث خطأ' });
      else resolve({ ok: true });
    });
  });
}

// ==================== IPC (used by preload.js) ====================
ipcMain.on('app:info', (e) => {
  e.returnValue = {
    desktop: true,
    version: app.getVersion(),
    platform: process.platform,
    mode: config ? config.mode : null,
    terminalName: config ? config.terminalName : '',
    serverHost: config ? (config.mode === 'server' ? '127.0.0.1' : config.serverHost) : '',
    port: config ? config.port : terminalConfig.DEFAULT_PORT,
    hostName: os.hostname(),
    printer: config ? config.printer : terminalConfig.normalizePrinter({})
  };
});

// ==================== PRINTING ====================
ipcMain.handle('print:listPrinters', async () => {
  if (!mainWindow) return [];
  try {
    const list = await mainWindow.webContents.getPrintersAsync();
    return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: Boolean(p.isDefault) }));
  } catch {
    return [];
  }
});

ipcMain.handle('print:saveSettings', (_e, printer) => {
  if (!config) return { ok: false, error: 'اضبط دور الجهاز أولاً' };
  config = terminalConfig.save({ ...config, printer });
  return { ok: true, printer: config.printer };
});

ipcMain.handle('print:html', async (_e, html, overrides = {}) => {
  const p = { ...(config ? config.printer : {}), ...overrides };
  return printing.printHtml(String(html || ''), { printerName: p.name, paperWidth: p.paperWidth, copies: p.copies });
});

ipcMain.handle('print:openDrawer', async () => {
  const p = config ? config.printer : {};
  return printing.openCashDrawer(p.name);
});

ipcMain.handle('dialog:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'اختر مجلد حفظ النسخ الاحتياطية',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('net:getConfig', () => ({
  config,
  defaults: { port: terminalConfig.DEFAULT_PORT, discoveryPort: terminalConfig.DISCOVERY_PORT },
  hostName: os.hostname(),
  addresses: discovery.lanAddresses().map((a) => ({ name: a.name, address: a.address })),
  platform: process.platform,
  version: app.getVersion(),
  serverRunning: Boolean(serverInstance)
}));

ipcMain.handle('net:discover', async () => discovery.discover(2500));

ipcMain.handle('net:testServer', async (_e, host, port) =>
  discovery.checkServer(String(host || '').trim(), Number(port) || terminalConfig.DEFAULT_PORT, 3500));

ipcMain.handle('net:saveConfig', async (_e, newCfg, opts = {}) => {
  try {
    const saved = terminalConfig.save({ ...newCfg, printer: config ? config.printer : undefined });
    if (opts.firewall && saved.mode === 'server' && process.platform === 'win32') {
      config = saved;
      await addFirewallRule();
    }
    setTimeout(restartApp, 300);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('net:openSetup', () => { showSetup(); return true; });
ipcMain.handle('net:cancelSetup', () => { if (config) boot(); return true; });
ipcMain.handle('net:retryConnect', () => { boot(); return true; });
ipcMain.handle('net:addFirewallRule', () => addFirewallRule());

// ==================== LIFECYCLE ====================
app.whenReady().then(() => {
  createWindow();
  return boot();
}).catch((err) => {
  console.error('Failed to start Spardex Cashier Pro:', err);
  dialog.showErrorBox('Spardex Cashier Pro', `تعذّر تشغيل البرنامج: ${err.message}`);
  app.quit();
});

// app.quit() / Windows shutdown do not emit window-all-closed: make sure the exit backup still runs
app.on('will-quit', () => runExitBackup());

app.on('window-all-closed', () => {
  runExitBackup();
  if (discoveryResponder) {
    try { discoveryResponder.close(); } catch { /* ignore */ }
  }
  if (serverInstance) {
    try { serverInstance.close(); } catch { /* ignore */ }
  }
  app.quit();
});
