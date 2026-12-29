const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('api', (name, ...args) => ipcRenderer.invoke(name, ...args));
contextBridge.exposeInMainWorld('filePath', (file) => webUtils.getPathForFile(file));
