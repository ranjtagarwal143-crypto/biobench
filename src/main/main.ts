/**
 * Electron main process: window, custom app:// protocol, file dialogs, settings, recent files,
 * HTTP proxy for NCBI services, external processes (local BLAST+), printing.
 */
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell, Menu, type IpcMainInvokeEvent } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false } },
]);

const RENDERER_DIR = join(__dirname, 'renderer');
const settingsPath = () => join(app.getPath('userData'), 'settings.json');
const recentPath = () => join(app.getPath('userData'), 'recent.json');

let win: BrowserWindow | null = null;
let dirty = false;
let pendingFiles: string[] = [];
let rendererReady = false;

function readJson<T>(p: string, fallback: T): T {
  try { return JSON.parse(readFileSync(p, 'utf8')) as T; } catch { return fallback; }
}
function writeJson(p: string, v: unknown): void {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v, null, 2), 'utf8');
}

interface OpenedFile { name: string; path?: string; size: number; text?: string; bytes?: Uint8Array }

const BINARY_EXT = new Set(['.ab1', '.abi', '.ab', '.scf']);

function loadFile(p: string): OpenedFile {
  const buf = readFileSync(p);
  const name = basename(p);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let binary = BINARY_EXT.has(extname(p).toLowerCase());
  if (!binary) for (let i = 0; i < Math.min(bytes.length, 1000); i++) if (bytes[i] === 0) { binary = true; break; }
  if (binary) return { name, path: p, size: buf.length, bytes: new Uint8Array(bytes) };
  let text = buf.toString('utf8');
  if (text.includes('�')) text = buf.toString('latin1');
  return { name, path: p, size: buf.length, text };
}

function filesFromArgv(argv: string[]): string[] {
  return argv.slice(app.isPackaged ? 1 : 2).filter(a => !a.startsWith('-') && a !== '.' && existsSync(a) && statSync(a).isFile()).map(a => resolve(a));
}

function sendOpenFiles(paths: string[]): void {
  if (!paths.length) return;
  if (!win || !rendererReady) { pendingFiles.push(...paths); return; }
  const files: OpenedFile[] = [];
  for (const p of paths) { try { files.push(loadFile(p)); } catch { /* ignore unreadable */ } }
  win.webContents.send('open-files', files);
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 500, show: false,
    title: 'BioBench', backgroundColor: '#f6f7f9',
    icon: existsSync(join(__dirname, 'assets', 'icon.png')) ? join(__dirname, 'assets', 'icon.png') : undefined,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => win?.show());
  win.loadURL('app://biobench/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.on('close', e => {
    if (!dirty || !win) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['退出且不保存', '取消'], defaultId: 1, cancelId: 1,
      title: 'BioBench', message: '有未保存的更改。', detail: '确定要退出吗？未保存的更改将丢失。',
    });
    if (choice === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; rendererReady = false; });
  if (process.env.BIOBENCH_SMOKE) runSmoke(win, process.env.BIOBENCH_SMOKE);
}

/** Developer self-test: open the demo, align it, capture the window to a PNG and quit. */
function runSmoke(w: BrowserWindow, outPng: string): void {
  w.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        const state = await w.webContents.executeJavaScript(`(async () => {
          const app = window.biobench;
          await app.commands.run('file.demo');
          const doc = app.store.activeDoc();
          const res = await app.worker.call('alignMultiple', [doc.sequences.map(s => ({ name: s.name, residues: s.residues })), 'DNA', {}]);
          app.store.applyEdit(doc.id, 'smoke', doc.sequences.map((s, i) => ({ ...s, residues: res.aligned[i] })));
          return { seqs: doc.sequences.length, cols: res.aligned[0].length, kind: app.host.kind };
        })()`);
        await new Promise(r => setTimeout(r, 800));
        const img = await w.webContents.capturePage();
        writeFileSync(outPng, img.toPNG());
        console.log('SMOKE OK ' + JSON.stringify(state));
      } catch (e) {
        console.log('SMOKE FAIL ' + String(e));
      }
      dirty = false;
      app.quit();
    }, 1500);
  });
}

function handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: any[]) => unknown): void {
  ipcMain.handle(channel, async (e, ...args) => fn(e, ...args));
}

function registerIpc(): void {
  handle('ready', () => {
    rendererReady = true;
    const p = pendingFiles; pendingFiles = [];
    setTimeout(() => sendOpenFiles(p), 50);
    return true;
  });
  handle('open-files', async (_e, opts: { multiple?: boolean; filters?: Array<{ name: string; extensions: string[] }>; title?: string } = {}) => {
    const s = readJson<Record<string, unknown>>(settingsPath(), {});
    const r = await dialog.showOpenDialog(win!, {
      title: opts.title ?? '打开', defaultPath: typeof s.lastDir === 'string' ? s.lastDir : undefined,
      properties: opts.multiple === false ? ['openFile'] : ['openFile', 'multiSelections'], filters: opts.filters,
    });
    if (r.canceled) return [];
    if (r.filePaths[0]) writeJson(settingsPath(), { ...readJson(settingsPath(), {}), lastDir: dirname(r.filePaths[0]) });
    return r.filePaths.map(loadFile);
  });
  handle('read-file', (_e, p: string) => loadFile(p));
  handle('save-file', async (_e, opts: { defaultName: string; filters?: Array<{ name: string; extensions: string[] }>; data: string | Uint8Array; path?: string; dialog?: boolean }) => {
    let target = opts.path;
    if (!target || opts.dialog) {
      const s = readJson<Record<string, unknown>>(settingsPath(), {});
      const base = typeof s.lastDir === 'string' ? join(s.lastDir, opts.defaultName) : opts.defaultName;
      const r = await dialog.showSaveDialog(win!, { title: '保存', defaultPath: opts.path ?? base, filters: opts.filters });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
      writeJson(settingsPath(), { ...readJson(settingsPath(), {}), lastDir: dirname(target) });
    }
    writeFileSync(target, typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data));
    return target;
  });
  handle('open-external', (_e, url: string) => { if (/^https?:\/\//i.test(url)) return shell.openExternal(url); return undefined; });
  handle('http', async (_e, req: { url: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }) => {
    if (!/^https:\/\/([a-z0-9-]+\.)*(ncbi\.nlm\.nih\.gov|ebi\.ac\.uk|rcsb\.org|uniprot\.org)\//i.test(req.url)) throw new Error('只允许访问 NCBI/EBI/UniProt/RCSB 服务');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 60000);
    try {
      const res = await net.fetch(req.url, { method: req.method ?? 'GET', headers: { 'User-Agent': 'BioBench/0.1', ...(req.headers ?? {}) }, body: req.body, signal: ctrl.signal });
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => { headers[k] = v; });
      return { status: res.status, headers, body: await res.text() };
    } finally { clearTimeout(t); }
  });
  handle('set-title', (_e, t: string) => { win?.setTitle(t); });
  handle('set-dirty', (_e, d: boolean) => { dirty = d; win?.setDocumentEdited?.(d); });
  handle('print', () => { win?.webContents.print({ printBackground: true }); });
  handle('print-to-pdf', async (_e, name: string) => {
    if (!win) return null;
    const r = await dialog.showSaveDialog(win, { defaultPath: name.endsWith('.pdf') ? name : name + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    const data = await win.webContents.printToPDF({ printBackground: true, landscape: true });
    writeFileSync(r.filePath, data);
    return r.filePath;
  });
  handle('toggle-devtools', () => { win?.webContents.toggleDevTools(); });
  handle('get-settings', () => readJson(settingsPath(), {}));
  handle('set-settings', (_e, s: Record<string, unknown>) => { writeJson(settingsPath(), { ...readJson(settingsPath(), {}), ...s }); });
  handle('recent-files', () => readJson<string[]>(recentPath(), []).filter(p => existsSync(p)));
  handle('add-recent', (_e, p: string) => {
    const list = [p, ...readJson<string[]>(recentPath(), []).filter(x => x !== p)].slice(0, 12);
    writeJson(recentPath(), list);
    app.addRecentDocument(p);
  });
  handle('run-process', (_e, cmd: string, args: string[], opts: { input?: string; cwd?: string; timeoutMs?: number } = {}) => new Promise(res => {
    const child = execFile(cmd, args, { cwd: opts.cwd, timeout: opts.timeoutMs ?? 10 * 60 * 1000, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? (err as unknown as { code: number }).code : 1) : 0;
      res({ code, stdout: String(stdout), stderr: String(stderr) || (err ? err.message : '') });
    });
    if (opts.input !== undefined) { child.stdin?.write(opts.input); child.stdin?.end(); }
  }));
  handle('temp-path', (_e, name: string) => join(app.getPath('temp'), 'biobench', name));
  handle('ensure-dir', (_e, p: string) => { mkdirSync(p, { recursive: true }); return p; });
  handle('write-temp', (_e, name: string, data: string) => {
    const dir = join(app.getPath('temp'), 'biobench');
    mkdirSync(dir, { recursive: true });
    const p = join(dir, basename(name));
    writeFileSync(p, data, 'utf8');
    return p;
  });
  handle('app-info', () => ({ version: app.getVersion(), platform: process.platform, electron: process.versions.electron }));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    sendOpenFiles(filesFromArgv(argv));
  });
  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const u = new URL(req.url);
      let p = decodeURIComponent(u.pathname);
      if (p === '/' || !p) p = '/index.html';
      const isAsset = p.startsWith('/assets/');
      const root = isAsset ? resolve(__dirname, 'assets') : RENDERER_DIR;
      const target = resolve(root, '.' + (isAsset ? p.slice('/assets'.length) : p));
      if (!target.startsWith(root)) return new Response('forbidden', { status: 403 });
      return net.fetch(pathToFileURL(target).toString());
    });
    registerIpc();
    pendingFiles.push(...filesFromArgv(process.argv));
    createWindow();
  });
  app.on('open-file', (e, p) => { e.preventDefault(); sendOpenFiles([p]); });
  app.on('window-all-closed', () => app.quit());
}
