/**
 * Tabbed workspace: each pane renders into its own container; one pane is visible at a time.
 */
import type { PaneSpec, ViewHandle, Workspace } from '../contracts.ts';
import { h, icon } from './dom.ts';

interface Pane { id: string; spec: PaneSpec; tab: HTMLElement; label: HTMLElement; box: HTMLElement; view: ViewHandle | null }

const KIND_ICON: Record<string, string> = {
  alignment: 'dna', report: 'info', chart: 'chart', tree: 'tree', dotplot: 'shade', trace: 'wave', plasmid: 'circle', rna: 'wave', blast: 'blast', welcome: 'info',
};

export class Tabs implements Workspace {
  private panes: Pane[] = [];
  private active: string | null = null;
  private listeners = new Set<() => void>();
  private counter = 0;
  /** asked before closing; return false to keep the pane */
  beforeClose: (spec: PaneSpec) => Promise<boolean> = async () => true;
  emptyView: (() => HTMLElement) | null = null;
  private emptyBox: HTMLElement;
  private tabBar: HTMLElement;
  private host: HTMLElement;

  constructor(tabBar: HTMLElement, host: HTMLElement) {
    this.tabBar = tabBar;
    this.host = host;
    this.emptyBox = h('div', { class: 'pane empty-pane' });
    host.append(this.emptyBox);
    tabBar.addEventListener('wheel', e => { tabBar.scrollLeft += e.deltaY; }, { passive: true });
    new ResizeObserver(() => this.activeView()?.onResize?.()).observe(host);
  }

  private emit(): void { this.listeners.forEach(cb => cb()); }
  onChange(cb: () => void): () => void { this.listeners.add(cb); return () => this.listeners.delete(cb); }

  showEmpty(): void {
    const visible = this.panes.length === 0;
    this.emptyBox.style.display = visible ? '' : 'none';
    if (visible && this.emptyView) this.emptyBox.replaceChildren(this.emptyView());
  }

  openPane(spec: PaneSpec): string {
    const id = `p${++this.counter}`;
    const label = h('span', { class: 'tab-label' }, spec.title);
    const closeBtn = spec.closable === false ? null : h('button', { class: 'tab-close', title: '关闭', onclick: (e: Event) => { e.stopPropagation(); void this.requestClose(id); } }, icon('close', 13));
    const tab = h('div', { class: 'tab', title: spec.title, onclick: () => this.activatePane(id), onauxclick: (e: MouseEvent) => { if (e.button === 1) void this.requestClose(id); } },
      icon(KIND_ICON[spec.kind] ?? 'info', 14), label, closeBtn);
    const box = h('div', { class: `pane pane-${spec.kind}` });
    box.style.display = 'none';
    this.host.append(box);
    this.tabBar.append(tab);
    const p: Pane = { id, spec, tab, label, box, view: null };
    this.panes.push(p);
    this.activatePane(id);
    try { p.view = spec.render(box); } catch (e) { box.append(h('pre', { class: 'error-box' }, String((e as Error)?.stack ?? e))); }
    p.view?.onActivate?.();
    this.showEmpty();
    this.emit();
    return id;
  }

  async requestClose(id: string): Promise<boolean> {
    const p = this.panes.find(x => x.id === id);
    if (!p) return true;
    if (!(await this.beforeClose(p.spec))) return false;
    this.closePane(id);
    return true;
  }

  closePane(id: string): void {
    const i = this.panes.findIndex(x => x.id === id);
    if (i < 0) return;
    const p = this.panes[i]!;
    try { p.view?.dispose?.(); } catch (e) { console.error(e); }
    p.tab.remove(); p.box.remove();
    this.panes.splice(i, 1);
    if (this.active === id) {
      this.active = null;
      const next = this.panes[Math.min(i, this.panes.length - 1)];
      if (next) this.activatePane(next.id);
    }
    this.showEmpty();
    this.emit();
  }

  activatePane(id: string): void {
    const p = this.panes.find(x => x.id === id);
    if (!p) return;
    for (const q of this.panes) {
      const on = q.id === id;
      q.box.style.display = on ? '' : 'none';
      q.tab.classList.toggle('active', on);
    }
    const changed = this.active !== id;
    this.active = id;
    p.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (changed) {
      requestAnimationFrame(() => { p.view?.onResize?.(); p.view?.onActivate?.(); p.view?.focus?.(); });
      this.emit();
    }
  }

  activePaneId(): string | null { return this.active; }
  activeSpec(): PaneSpec | null { return this.panes.find(x => x.id === this.active)?.spec ?? null; }
  paneOfDoc(docId: string): string | null { return this.panes.find(p => p.spec.kind === 'alignment' && p.spec.docId === docId)?.id ?? null; }
  setPaneTitle(id: string, title: string): void {
    const p = this.panes.find(x => x.id === id);
    if (!p) return;
    p.spec.title = title; p.label.textContent = title; p.tab.title = title;
  }
  setPaneDirty(id: string, dirty: boolean): void { this.panes.find(x => x.id === id)?.tab.classList.toggle('dirty', dirty); }
  activeView(): ViewHandle | null { return this.panes.find(x => x.id === this.active)?.view ?? null; }
  viewOf(id: string): ViewHandle | null { return this.panes.find(x => x.id === id)?.view ?? null; }
  list(): Array<{ id: string; spec: PaneSpec }> { return this.panes.map(p => ({ id: p.id, spec: p.spec })); }
  nextTab(dir: 1 | -1): void {
    if (!this.panes.length) return;
    const i = this.panes.findIndex(p => p.id === this.active);
    const n = this.panes[(i + dir + this.panes.length) % this.panes.length]!;
    this.activatePane(n.id);
  }
}
