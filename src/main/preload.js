const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nekoDesktop', {
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('neko:set-ignore-mouse', !!ignore),
  updateSettings: (partial) => ipcRenderer.send('neko:update-settings', partial),
  requestInitialState: () => ipcRenderer.invoke('neko:get-initial-state'),
  quitApp: () => ipcRenderer.send('neko:quit'),

  onCursorMove: (cb) => ipcRenderer.on('neko:cursor', (_e, data) => cb(data)),
  onGlobalMouseDown: (cb) => ipcRenderer.on('neko:global-mousedown', (_e, data) => cb(data)),
  onGlobalMouseUp: (cb) => ipcRenderer.on('neko:global-mouseup', (_e, data) => cb(data)),
  onGlobalWheel: (cb) => ipcRenderer.on('neko:global-wheel', (_e, data) => cb(data)),
  onSettingsChanged: (cb) => ipcRenderer.on('neko:settings', (_e, data) => cb(data)),
  onAction: (cb) => ipcRenderer.on('neko:action', (_e, action) => cb(action)),
  onDisplayMetrics: (cb) => ipcRenderer.on('neko:display-metrics', (_e, metrics) => cb(metrics)),
  onPowerPaused: (cb) => ipcRenderer.on('neko:power-paused', (_e, paused) => cb(paused)),
});
