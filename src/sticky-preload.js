const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sticky', {
  close: (id) => ipcRenderer.send('sticky-close', id),
});
