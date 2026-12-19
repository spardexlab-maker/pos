const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spardexDesktop', {
  // Synchronous so the web app knows its terminal name before the first API request
  getInfo: () => ipcRenderer.sendSync('app:info'),
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  // Network / multi-terminal setup
  getConfig: () => ipcRenderer.invoke('net:getConfig'),
  saveConfig: (cfg, opts) => ipcRenderer.invoke('net:saveConfig', cfg, opts),
  discover: () => ipcRenderer.invoke('net:discover'),
  testServer: (host, port) => ipcRenderer.invoke('net:testServer', host, port),
  openSetup: () => ipcRenderer.invoke('net:openSetup'),
  cancelSetup: () => ipcRenderer.invoke('net:cancelSetup'),
  retryConnect: () => ipcRenderer.invoke('net:retryConnect'),
  addFirewallRule: () => ipcRenderer.invoke('net:addFirewallRule'),
  // Silent receipt printing (per-computer printer settings)
  listPrinters: () => ipcRenderer.invoke('print:listPrinters'),
  savePrinterSettings: (printer) => ipcRenderer.invoke('print:saveSettings', printer),
  printHtml: (html, overrides) => ipcRenderer.invoke('print:html', html, overrides),
  openCashDrawer: () => ipcRenderer.invoke('print:openDrawer')
});
