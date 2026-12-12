const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('talk', {
  init: () => ipcRenderer.invoke('talk-init'),
  savePinned: (list) => ipcRenderer.send('talk-pinned', list),
  saveConfig: (c) => ipcRenderer.invoke('talk-save-config', c),
  ask: (text) => ipcRenderer.send('talk-ask', text),
  look: (text) => ipcRenderer.send('talk-look', text),
  stop: () => ipcRenderer.send('talk-stop'),
  reset: () => ipcRenderer.send('talk-reset'),
  close: () => ipcRenderer.send('talk-close'),
  inspect: (on) => ipcRenderer.send('talk-inspect', on),
  drop: (items) => ipcRenderer.invoke('talk-drop', items),
  clip: () => ipcRenderer.invoke('talk-clip'),
  test: (c) => ipcRenderer.invoke('talk-test', c),
  openUrl: (url) => ipcRenderer.send('talk-open-url', url),
  pet: (a) => ipcRenderer.send('talk-pet', a),
  sticky: (text, color) => ipcRenderer.send('talk-sticky', text, color),
  remind: (minutes, text) => ipcRenderer.invoke('talk-remind', minutes, text),
  cancelReminder: (id) => ipcRenderer.send('talk-cancel-reminder', id),
  guard: (apps, minutes, warning) => ipcRenderer.invoke('talk-guard', apps, minutes, warning),
  stopGuard: (id) => ipcRenderer.send('talk-guard-stop', id),
  on: (channel, fn) => {
    if (['guard-ended', 'talk-update', 'talk-tail', 'talk-asked', 'talk-shown', 'talk-pet-name'].includes(channel))
      ipcRenderer.on(channel, (_e, v) => fn(v));
  },
});
