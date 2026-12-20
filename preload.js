const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlay', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  seed: () => ipcRenderer.invoke('app:seed'),
  info: () => ipcRenderer.invoke('app:info'),
  copy: (text) => ipcRenderer.send('clipboard:write', String(text)),
  importFile: () => ipcRenderer.invoke('file:import'),
  exportFile: (data) => ipcRenderer.invoke('file:export', data),
  setOpacity: (v) => ipcRenderer.send('win:opacity', v),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  flushed: () => ipcRenderer.send('win:flushed'),
  onClickThrough: (cb) => ipcRenderer.on('clickthrough', (_e, v) => cb(v)),
  onShortcut: (cb) => ipcRenderer.on('shortcut', (_e, name) => cb(name)),
  onBeforeClose: (cb) => ipcRenderer.on('before-close', () => cb())
});
