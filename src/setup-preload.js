const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('setup', {
  current: () => ipcRenderer.invoke('cf-current'),
  save: (accountId, token) => ipcRenderer.invoke('cf-save', accountId, token),
});
