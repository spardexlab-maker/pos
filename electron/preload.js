const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spardexDesktop', {
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder')
});
