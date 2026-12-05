// Exposes a tiny, explicit API to the page. No Node access leaks into the renderer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pauldronDesktop', {
  /** Native "Save as…" dialog. data: Uint8Array | ArrayBuffer | string */
  saveFile: (name, data) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data)
      : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    return ipcRenderer.invoke('pauldron:save-file', { name, data: bytes });
  },
  showInFolder: (p) => ipcRenderer.invoke('pauldron:show-in-folder', p),
  info: () => ipcRenderer.invoke('pauldron:info'),
  /** Called when the OS asks Pauldron to open a file (double-click, "Open with", drag onto the icon). */
  onOpenFile: (cb) => ipcRenderer.on('pauldron:open-file', (_e, file) => cb(file)),
});
