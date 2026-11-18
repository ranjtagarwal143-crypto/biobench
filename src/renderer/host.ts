/**
 * Host implementation: the Electron bridge (window.biobenchHost) or a plain-browser fallback.
 */
import type { FileFilter, Host, HttpRequest, HttpResponse, OpenedFile } from './contracts.ts';

interface Bridge {
  ready(): Promise<boolean>;
  openFiles(opts?: unknown): Promise<OpenedFile[]>;
  readFile(p: string): Promise<OpenedFile>;
  saveFile(opts: unknown): Promise<string | null>;
  openExternal(url: string): Promise<void>;
  http(req: HttpRequest): Promise<HttpResponse>;
  setTitle(t: string): Promise<void>;
  setDirty(d: boolean): Promise<void>;
  print(): Promise<void>;
  printToPDF(name: string): Promise<string | null>;
  toggleDevTools(): Promise<void>;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(s: Record<string, unknown>): Promise<void>;
  recentFiles(): Promise<string[]>;
  addRecent(p: string): Promise<void>;
  runProcess(cmd: string, args: string[], opts?: unknown): Promise<{ code: number; stdout: string; stderr: string }>;
  writeTemp(name: string, data: string): Promise<string>;
  appInfo(): Promise<{ version: string; platform: string; electron?: string }>;
  onOpenFiles(cb: (files: OpenedFile[]) => void): void;
  pathForFile?(f: File): string;
}

export interface BioHost extends Host {
  ready(): void;
  writeTemp?(name: string, data: string): Promise<string>;
}

function isBinaryName(n: string): boolean {
  return /\.(ab1|abi|ab|scf)$/i.test(n);
}

async function readBrowserFile(f: File): Promise<OpenedFile> {
  const buf = new Uint8Array(await f.arrayBuffer());
  let binary = isBinaryName(f.name);
  if (!binary) for (let i = 0; i < Math.min(buf.length, 1000); i++) if (buf[i] === 0) { binary = true; break; }
  if (binary) return { name: f.name, size: f.size, bytes: buf };
  return { name: f.name, size: f.size, text: new TextDecoder().decode(buf) };
}

export async function filesFromDataTransfer(list: FileList): Promise<OpenedFile[]> {
  const out: OpenedFile[] = [];
  for (const f of Array.from(list)) {
    const o = await readBrowserFile(f);
    const b = (window as unknown as { biobenchHost?: Bridge }).biobenchHost;
    const p = b?.pathForFile?.(f);
    if (p) o.path = p;
    out.push(o);
  }
  return out;
}

function webHost(): BioHost {
  const LS = 'biobench.settings';
  const listeners: Array<(f: OpenedFile[]) => void> = [];
  return {
    kind: 'web',
    ready() { /* nothing */ },
    openFiles(opts) {
      return new Promise(res => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.multiple = opts?.multiple !== false;
        inp.onchange = async () => res(inp.files ? await filesFromDataTransfer(inp.files) : []);
        inp.addEventListener('cancel', () => res([]));
        inp.click();
      });
    },
    async readFile() { throw new Error('浏览器模式不能按路径读取文件'); },
    async saveFile(opts) {
      const blob = new Blob([opts.data as BlobPart], { type: typeof opts.data === 'string' ? 'text/plain' : 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = opts.defaultName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return opts.defaultName;
    },
    async openExternal(url) { window.open(url, '_blank', 'noopener'); },
    async http(req) {
      const r = await fetch(req.url, { method: req.method ?? 'GET', headers: req.headers, body: req.body });
      const headers: Record<string, string> = {};
      r.headers.forEach((v, k) => { headers[k] = v; });
      return { status: r.status, headers, body: await r.text() };
    },
    setTitle(t) { document.title = t; },
    setDirty() { /* browser: nothing */ },
    print() { window.print(); },
    async printToPDF() { window.print(); return null; },
    toggleDevTools() { /* n/a */ },
    async getSettings() { try { return JSON.parse(localStorage.getItem(LS) ?? '{}'); } catch { return {}; } },
    async setSettings(s) { try { const cur = JSON.parse(localStorage.getItem(LS) ?? '{}'); localStorage.setItem(LS, JSON.stringify({ ...cur, ...s })); } catch { /* ignore */ } },
    async recentFiles() { return []; },
    async addRecent() { /* n/a */ },
    onOpenFiles(cb) { listeners.push(cb); },
    async appInfo() { return { version: '0.1.0', platform: 'web' }; },
  };
}

function desktopHost(b: Bridge): BioHost {
  return {
    kind: 'desktop',
    ready() { void b.ready(); },
    openFiles: opts => b.openFiles(opts),
    readFile: p => b.readFile(p),
    saveFile: opts => b.saveFile(opts),
    openExternal: url => b.openExternal(url),
    http: req => b.http(req),
    setTitle: t => { void b.setTitle(t); },
    setDirty: d => { void b.setDirty(d); },
    print: () => { void b.print(); },
    printToPDF: n => b.printToPDF(n),
    toggleDevTools: () => { void b.toggleDevTools(); },
    getSettings: () => b.getSettings(),
    setSettings: s => b.setSettings(s),
    recentFiles: () => b.recentFiles(),
    addRecent: p => b.addRecent(p),
    onOpenFiles: cb => b.onOpenFiles(cb),
    runProcess: (cmd, args, opts) => b.runProcess(cmd, args, opts),
    writeTemp: (n, d) => b.writeTemp(n, d),
    appInfo: () => b.appInfo(),
  };
}

export function createHost(): BioHost {
  const b = (window as unknown as { biobenchHost?: Bridge }).biobenchHost;
  return b ? desktopHost(b) : webHost();
}

export type { FileFilter };
