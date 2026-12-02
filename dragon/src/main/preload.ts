import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('dragon', {
  call: (method: string, ...args: unknown[]) => ipcRenderer.invoke('api', method, ...args),
  on: (channel: 'runs:update' | 'update:status' | 'app:alert', fn: (payload: any) => void) => {
    const allowed = ['runs:update', 'update:status', 'app:alert'];
    if (!allowed.includes(channel)) return () => {};
    const l = (_: unknown, p: any) => fn(p);
    ipcRenderer.on(channel, l);
    return () => ipcRenderer.removeListener(channel, l);
  },
  platform: process.platform,
});
