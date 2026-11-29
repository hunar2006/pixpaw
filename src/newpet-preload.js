const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('newpet', {
  estimates: () => ipcRenderer.invoke('np-estimates'),
  pickPhoto: () => ipcRenderer.invoke('np-pick-photo'),
  start: (opts) => ipcRenderer.send('np-start', opts),
  picked: (index) => ipcRenderer.send('np-picked', index),
  on: (channel, fn) => ipcRenderer.on(`np-${channel}`, (_e, v) => fn(v)),
});
