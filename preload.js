const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', (name, ...args) => ipcRenderer.invoke(name, ...args));
