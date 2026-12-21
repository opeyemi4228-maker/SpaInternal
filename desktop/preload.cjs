const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('esbSetup', { get: () => ipcRenderer.invoke('setup:get'), save: (c) => ipcRenderer.invoke('setup:save', c) });
