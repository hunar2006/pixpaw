const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('home', {
  init: () => ipcRenderer.invoke('home-init'),
  do: (what, arg) => ipcRenderer.send('home-do', what, arg),
  close: () => ipcRenderer.send('home-close'),
  on: (channel, fn) => {
    if (['home-state', 'home-pets'].includes(channel)) ipcRenderer.on(channel, (_e, v) => fn(v));
  },
});
