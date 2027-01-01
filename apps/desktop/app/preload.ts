import { contextBridge, ipcRenderer } from 'electron';

// The main process checks who is asking, so a page from the network can only use `lock`.
contextBridge.exposeInMainWorld('acadmatePc', {
  lock: (on: boolean) => ipcRenderer.send('lock', on),
  config: () => ipcRenderer.invoke('config'),
  search: () => ipcRenderer.invoke('search'),
  beMain: () => ipcRenderer.invoke('be-main'),
  beStudent: (server: string) => ipcRenderer.invoke('be-student', server),
  forget: () => ipcRenderer.invoke('forget'),
});
