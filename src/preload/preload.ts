/**
 * Preload (sandboxed): exposes a narrow, promise-based API as window.biobenchHost.
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';

const inv = (ch: string, ...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('biobenchHost', {
  ready: () => inv('ready'),
  openFiles: (opts?: unknown) => inv('open-files', opts),
  readFile: (p: string) => inv('read-file', p),
  saveFile: (opts: unknown) => inv('save-file', opts),
  openExternal: (url: string) => inv('open-external', url),
  http: (req: unknown) => inv('http', req),
  setTitle: (t: string) => inv('set-title', t),
  setDirty: (d: boolean) => inv('set-dirty', d),
  print: () => inv('print'),
  printToPDF: (name: string) => inv('print-to-pdf', name),
  toggleDevTools: () => inv('toggle-devtools'),
  getSettings: () => inv('get-settings'),
  setSettings: (s: unknown) => inv('set-settings', s),
  recentFiles: () => inv('recent-files'),
  addRecent: (p: string) => inv('add-recent', p),
  runProcess: (cmd: string, args: string[], opts?: unknown) => inv('run-process', cmd, args, opts),
  writeTemp: (name: string, data: string) => inv('write-temp', name, data),
  appInfo: () => inv('app-info'),
  pathForFile: (f: File) => { try { return webUtils.getPathForFile(f); } catch { return ''; } },
  onOpenFiles: (cb: (files: unknown) => void) => { ipcRenderer.on('open-files', (_e, files) => cb(files)); },
});
