import { contextBridge, ipcRenderer } from 'electron';

// The main process checks who is asking, so a page from the network can only use `lock`, the main PC's own page `pickFolder`, and a student's own PC `openLink` and `startOver`.
contextBridge.exposeInMainWorld('acadmatePc', {
  lock: (on: boolean) => ipcRenderer.send('lock', on),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  openLink: () => ipcRenderer.send('open-link'),
  startOver: () => ipcRenderer.send('start-over'),
  beOwn: () => ipcRenderer.invoke('be-own'),
  config: () => ipcRenderer.invoke('config'),
  search: () => ipcRenderer.invoke('search'),
  beMain: () => ipcRenderer.invoke('be-main'),
  beStudent: (server: string) => ipcRenderer.invoke('be-student', server),
  forget: () => ipcRenderer.invoke('forget'),
});
