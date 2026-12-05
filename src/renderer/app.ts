/**
 * Renderer entry: builds the application context, chrome and command set.
 */
import './styles.css';
import type { Report, Sequence, FormatId } from '../core/types.ts';
import type { TraceData } from '../core/trace/trace.ts';
import type { AlignmentEditorApi, AppPrefs, ViewHandle } from './contracts.ts';
import { createHost, filesFromDataTransfer } from './host.ts';
import { DocStore } from './store.ts';
import { Commands } from './commands.ts';
import { Kit } from './ui/kit.ts';
import { Tabs } from './ui/workspace.ts';
import { MenuBar, buildToolbar, welcomePage } from './ui/shell.ts';
import { h } from './ui/dom.ts';
import { WorkerRpc } from './worker-client.ts';
import { AlignmentEditor } from './editor/editor.ts';
import { renderReport } from './views/report.ts';
import { type BioApp, UserError } from './actions/util.ts';
import { fileEditCommands, openFiles, saveDoc } from './actions/file-edit.ts';
import { analysisCommands } from './actions/analysis.ts';
import { MENUS, viewCommands } from './actions/view-menus.ts';

async function main(): Promise<void> {
  const host = createHost();
  const settings = await host.getSettings().catch(() => ({} as Record<string, unknown>));
  const store = new DocStore((settings.prefs as Partial<AppPrefs> | undefined) ?? {});
  const kit = new Kit();
  const commands = new Commands();
  const worker = new WorkerRpc('worker.js');
  const editors = new Map<string, AlignmentEditor>();

  // chrome
  const tabBar = h('div', { class: 'tabbar' });
  const panes = h('main', { class: 'panes' });
  const status = h('div', { class: 'status-left' }, '就绪');
  const statusRight = h('div', { class: 'status-right' });
  const tabs = new Tabs(tabBar, panes);

  const app: BioApp = {
    host, store, workspace: tabs, commands, ui: kit, worker, kit, tabs, bioHost: host,
    traces: new Map<string, TraceData>(),
    clipboard: null,
    activeEditor(): AlignmentEditorApi | null { const d = store.activeDoc(); return d ? editors.get(d.id) ?? null : null; },
    editorOf(docId: string) { return editors.get(docId) ?? null; },
    openDocument(init: { title: string; sequences: Sequence[]; filePath?: string; format?: FormatId; dirty?: boolean }): string {
      const doc = store.newDoc(init);
      return tabs.openPane({
        title: doc.title, kind: 'alignment', docId: doc.id,
        render: el => { const ed = new AlignmentEditor(app, doc.id, el); editors.set(doc.id, ed); ed.on('mode', refreshChrome); setTimeout(() => ed.focus(), 30); return ed; },
      });
    },
    openView(title: string, kind: string, render: (el: HTMLElement) => ViewHandle, docId?: string): string {
      return tabs.openPane({ title, kind, docId, render });
    },
    openReport(r: Report, docId?: string): string {
      const title = r.title.length > 36 ? r.title.slice(0, 34) + '…' : r.title;
      return tabs.openPane({ title, kind: 'report', docId, render: el => renderReport(r, el) });
    },
    savePrefs() { void host.setSettings({ prefs: store.prefs }); },
    applyTheme() {
      const t = store.prefs.theme;
      const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      refreshChrome();
    },
  };
  kit.reportOpener = (r, o) => app.openReport(r, o?.docId);
  kit.sequenceOptions = () => (store.activeDoc()?.sequences ?? []).map(s => ({ value: s.id, label: s.name }));
  commands.ctx = app;
  commands.onError = async (e, def) => {
    if (e instanceof UserError) { kit.toast(e.message, 'error'); return; }
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === '已取消') { kit.toast('已取消', 'info'); return; }
    console.error(e);
    await kit.alert(`${def.label} 出错`, msg);
  };
  commands.register([...fileEditCommands(app), ...analysisCommands(app), ...viewCommands(app)]);

  const menubar = new MenuBar(app, MENUS);
  const toolbar = buildToolbar(app);
  const openRecent = async (p: string) => {
    try { await openFiles(app, [await host.readFile(p)]); } catch (e) { kit.toast(`无法打开 ${p}: ${(e as Error).message}`, 'error'); }
  };
  menubar.onOpenRecent = p => void openRecent(p);
  const loadRecent = async () => { menubar.recent = await host.recentFiles().catch(() => []); };
  await loadRecent();
  tabs.emptyView = () => welcomePage(app, menubar.recent, p => void openRecent(p));

  const root = h('div', { class: 'app' },
    h('header', { class: 'titlebar' }, h('div', { class: 'app-name' }, 'BioBench'), menubar.el),
    toolbar.el, tabBar, panes, h('footer', { class: 'statusbar' }, status, statusRight));
  document.body.append(root);

  // state -> chrome
  function refreshChrome(): void {
    toolbar.refresh();
    const doc = store.activeDoc();
    const dirty = store.anyDirty();
    host.setDirty(dirty);
    for (const p of tabs.list()) if (p.spec.kind === 'alignment' && p.spec.docId) {
      const d = store.getDoc(p.spec.docId);
      if (d) { tabs.setPaneDirty(p.id, d.dirty); if (p.spec.title !== d.title) tabs.setPaneTitle(p.id, d.title); }
    }
    const spec = tabs.activeSpec();
    host.setTitle(`${spec ? spec.title + (doc?.dirty ? ' •' : '') + ' — ' : ''}BioBench`);
    if (doc) {
      const types = new Set(doc.sequences.map(s => s.type));
      const L = doc.sequences.reduce((m, s) => Math.max(m, s.residues.length), 0);
      status.textContent = `${doc.title}${doc.dirty ? '（未保存）' : ''} · ${doc.sequences.length} 条序列 · ${L} 列 · ${[...types].join('/') || '—'}${doc.filePath ? ' · ' + doc.filePath : ''}`;
    } else status.textContent = spec ? spec.title : '就绪';
    const undo = doc ? store.canUndo(doc.id) : null;
    statusRight.textContent = undo ? `可撤销: ${undo}` : '';
  }
  tabs.onChange(() => {
    const spec = tabs.activeSpec();
    store.setActive(spec?.kind === 'alignment' ? spec.docId ?? null : null);
    refreshChrome();
  });
  for (const ev of ['doc', 'docs', 'active', 'settings', 'selection'] as const) store.on(ev, () => refreshChrome());
  tabs.beforeClose = async spec => {
    if (spec.kind !== 'alignment' || !spec.docId) return true;
    const d = store.getDoc(spec.docId);
    if (d?.dirty) {
      const c = await kit.choose('关闭比对', `“${d.title}” 有未保存的更改。`, ['保存', '不保存', '取消']);
      if (c === 2 || c < 0) return false;
      if (c === 0 && !(await saveDoc(app, d.id, false))) return false;
    }
    editors.delete(spec.docId);
    store.removeDoc(spec.docId);
    return true;
  };

  // keyboard accelerators
  document.addEventListener('keydown', e => {
    if (document.querySelector('.overlay')) return;
    const t = e.target as HTMLElement;
    const inField = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable;
    const accel = Commands.accelOf(e);
    if (!accel) return;
    if (inField && !/^(Ctrl|F\d)/.test(accel)) return;
    if (inField && /^Ctrl\+[ACVXZY]$/.test(accel)) return;
    const alias: Record<string, string> = { 'Ctrl++': 'Ctrl+=', 'Ctrl+Shift++': 'Ctrl+=', 'Ctrl+Shift+=': 'Ctrl+=' };
    const def = commands.findByAccel(alias[accel] ?? accel);
    if (!def) return;
    // Ctrl+C/V/X inside an editor canvas go to commands; elsewhere (text views) let the browser copy
    if (/^Ctrl\+[CVX]$/.test(accel) && !(t instanceof HTMLCanvasElement) && tabs.activeSpec()?.kind !== 'alignment') return;
    e.preventDefault();
    void commands.run(def.id);
  });

  // drag and drop
  document.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
  document.addEventListener('drop', async e => {
    e.preventDefault();
    document.body.classList.remove('dragging');
    if (e.dataTransfer?.files.length) await openFiles(app, await filesFromDataTransfer(e.dataTransfer.files));
  });

  host.onOpenFiles(files => { void openFiles(app, files).then(loadRecent); });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => app.applyTheme());
  app.applyTheme();
  tabs.showEmpty();
  refreshChrome();
  host.ready();
  (window as unknown as { biobench: BioApp }).biobench = app;
}

void main().catch(e => {
  document.body.innerHTML = `<pre style="padding:20px;color:#b91c1c">BioBench 启动失败:\n${String((e as Error)?.stack ?? e)}</pre>`;
});
