const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  idle: () => ipcRenderer.invoke('idle'),
  workArea: (x, y) => ipcRenderer.invoke('work-area', x, y),
  move: (x, y) => ipcRenderer.send('move', x, y),
  resize: (w, h) => ipcRenderer.send('resize', w, h),
  ignore: (v) => ipcRenderer.send('ignore', v),
  menu: () => ipcRenderer.send('menu'),
  talk: () => ipcRenderer.send('talk-toggle'),
  arrived: (trip) => ipcRenderer.send('pet-arrived', trip),
  head: (y) => ipcRenderer.send('pet-head', y),
  on: (channel, fn) => ipcRenderer.on(channel, (_e, v) => fn(v)),
});
