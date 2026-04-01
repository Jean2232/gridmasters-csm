const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gridmastersDesktop', {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  refresh: () => ipcRenderer.invoke('carsets:refresh'),
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  detectGameDirectory: () => ipcRenderer.invoke('game:detect'),
  pickGameDirectory: () => ipcRenderer.invoke('game:pick-directory'),
  installCarset: (packageKey) => ipcRenderer.invoke('carsets:install', { packageKey }),
  removeCarset: (packageKey) => ipcRenderer.invoke('carsets:remove', { packageKey }),
  openPath: (targetPath) => ipcRenderer.invoke('shell:open-path', { targetPath }),
  onProgress: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('carsets:progress', listener);
    return () => ipcRenderer.removeListener('carsets:progress', listener);
  },
});
