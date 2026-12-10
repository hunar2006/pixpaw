const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('toy', {
  get: (id) => ipcRenderer.invoke('toy-get', id),
  size: (id, w, h) => ipcRenderer.send('toy-size', id, w, h),
  grab: (id, sx, sy, mouse) => ipcRenderer.send('toy-grab', id, sx, sy, mouse),
  drag: (id, sx, sy) => ipcRenderer.send('toy-drag', id, sx, sy),
  release: (id, cancelled) => ipcRenderer.send('toy-release', id, cancelled),
  close: (id) => ipcRenderer.send('toy-close', id),
  state: (id, states) => ipcRenderer.send('toy-state', id, states),
  ask: (text) => ipcRenderer.send('toy-ask', text),
  openUrl: (url) => ipcRenderer.send('talk-open-url', url),
  pet: (a) => ipcRenderer.send('talk-pet', a),
});
