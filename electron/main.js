const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');

let mainWindow = null;
let serverInstance = null;
let backupHelper = null;

async function createWindow() {
  // Keep existing userData folder name so all products & user data are preserved across all updates
  process.env.SUPER_POS_DATA_DIR = path.join(app.getPath('appData'), 'super-pos', 'super_pos_data');

  const serverMod = require(path.join(__dirname, '..', 'server'));
  const { server, port } = await serverMod.startServer(0);
  serverInstance = server;
  backupHelper = serverMod.runExitBackupIfEnabled;

  ipcMain.handle('dialog:selectFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'اختر مجلد حفظ النسخ الاحتياطية',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Spardex Cashier Pro — Spardex Lab LLC',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#090c12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.maximize();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('Failed to start Spardex Cashier Pro:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (typeof backupHelper === 'function') {
    try { backupHelper(); } catch { /* ignore */ }
  }
  if (serverInstance) {
    try { serverInstance.close(); } catch { /* ignore */ }
  }
  app.quit();
});
