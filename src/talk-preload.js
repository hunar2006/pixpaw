const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('talk', {
  init: () => ipcRenderer.invoke('talk-init'),
  saveConfig: (c) => ipcRenderer.invoke('talk-save-config', c),
  ask: (text) => ipcRenderer.send('talk-ask', text),
  stop: () => ipcRenderer.send('talk-stop'),
  reset: () => ipcRenderer.send('talk-reset'),
  close: () => ipcRenderer.send('talk-close'),
  openUrl: (url) => ipcRenderer.send('talk-open-url', url),
  pet: (a) => ipcRenderer.send('talk-pet', a),
  on: (channel, fn) => ipcRenderer.on(channel, (_e, v) => fn(v)),
});
