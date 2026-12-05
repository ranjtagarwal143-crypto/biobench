/**
 * Application chrome: menu bar, toolbar, status bar and the welcome page.
 */
import type { CommandDef, MenuItemSpec, MenuSpec } from '../contracts.ts';
import type { BioApp } from '../actions/util.ts';
import { SCHEMES } from '../editor/colors.ts';
import { h, icon } from './dom.ts';

export class MenuBar {
  el: HTMLElement;
  private open: { idx: number; pop: HTMLElement } | null = null;
  private app: BioApp;
  private menus: MenuSpec[];
  recent: string[] = [];
  onOpenRecent: (path: string) => void = () => {};

  constructor(app: BioApp, menus: MenuSpec[]) {
    this.app = app;
    this.menus = menus;
    this.el = h('nav', { class: 'menubar', role: 'menubar' });
    menus.forEach((m, i) => {
      const b = h('button', { class: 'menu-top', onmousedown: (e: MouseEvent) => { e.preventDefault(); this.toggle(i); }, onmouseenter: () => { if (this.open && this.open.idx !== i) this.show(i); } }, m.label);
      this.el.append(b);
    });
    document.addEventListener('mousedown', e => { if (this.open && !this.el.contains(e.target as Node) && !this.open.pop.contains(e.target as Node)) this.close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.open) this.close(); });
    window.addEventListener('blur', () => this.close());
  }

  private toggle(i: number): void { if (this.open?.idx === i) this.close(); else this.show(i); }

  close(): void {
    if (!this.open) return;
    this.open.pop.remove();
    (this.el.children[this.open.idx] as HTMLElement)?.classList.remove('open');
    this.open = null;
  }

  private show(i: number): void {
    this.close();
    const btn = this.el.children[i] as HTMLElement;
    btn.classList.add('open');
    const pop = this.buildPop(this.menus[i]!.items, i === 0);
    const r = btn.getBoundingClientRect();
    pop.style.left = `${r.left}px`; pop.style.top = `${r.bottom}px`;
    document.body.append(pop);
    this.open = { idx: i, pop };
  }

  private buildPop(items: MenuItemSpec[], isFile = false): HTMLElement {
    const pop = h('div', { class: 'menu-pop' });
    for (const it of items) {
      if (it.separator) { pop.append(h('div', { class: 'menu-sep' })); continue; }
      if (it.submenu) {
        let sub = it.submenu;
        if (isFile && it.label === '最近打开') sub = [];
        const row = h('div', { class: 'menu-item has-sub' }, h('span', { class: 'menu-check' }), h('span', { class: 'menu-label' }, it.label ?? ''), h('span', { class: 'menu-accel' }, '›'));
        let child: HTMLElement | null = null;
        row.addEventListener('mouseenter', () => {
          pop.querySelectorAll('.menu-pop.sub').forEach(x => x.remove());
          if (isFile && it.label === '最近打开') {
            child = h('div', { class: 'menu-pop sub' }, ...(this.recent.length ? this.recent.map(p => h('div', { class: 'menu-item', title: p, onclick: () => { this.close(); this.onOpenRecent(p); } }, h('span', { class: 'menu-check' }), h('span', { class: 'menu-label' }, p.replace(/^.*[\\/]/, '')), h('span', { class: 'menu-accel small' }, shorten(p)))) : [h('div', { class: 'menu-item disabled' }, h('span', { class: 'menu-check' }), h('span', { class: 'menu-label' }, '（无）'))]));
          } else {
            child = this.buildPop(sub);
            child.classList.add('sub');
          }
          const r = row.getBoundingClientRect();
          child.style.left = `${r.right - 2}px`; child.style.top = `${r.top - 4}px`;
          pop.append(child);
          requestAnimationFrame(() => {
            const cr = child!.getBoundingClientRect();
            if (cr.right > window.innerWidth) child!.style.left = `${r.left - cr.width + 2}px`;
            if (cr.bottom > window.innerHeight) child!.style.top = `${Math.max(4, window.innerHeight - cr.height - 4)}px`;
          });
        });
        pop.append(row);
        continue;
      }
      const def = this.app.commands.get(it.command!);
      if (!def) continue;
      pop.append(this.itemRow(def));
    }
    pop.addEventListener('mouseover', e => {
      const t = (e.target as HTMLElement).closest('.menu-item');
      if (t && !t.classList.contains('has-sub') && t.parentElement === pop) pop.querySelectorAll(':scope > .menu-pop.sub').forEach(x => x.remove());
    });
    return pop;
  }

  private itemRow(def: CommandDef): HTMLElement {
    let enabled = true, checked = false;
    try { enabled = def.enabled ? def.enabled(this.app) : true; } catch { enabled = false; }
    try { checked = def.checked ? def.checked(this.app) : false; } catch { checked = false; }
    return h('div', { class: `menu-item${enabled ? '' : ' disabled'}`, onclick: () => { if (!enabled) return; this.close(); void this.app.commands.run(def.id); } },
      h('span', { class: 'menu-check' }, checked ? '✓' : ''), h('span', { class: 'menu-label' }, def.label), h('span', { class: 'menu-accel' }, def.accel ?? ''));
  }
}

function shorten(p: string): string { return p.length > 40 ? '…' + p.slice(-38) : p; }

export function buildToolbar(app: BioApp): { el: HTMLElement; refresh: () => void } {
  const btns: Array<{ el: HTMLButtonElement; id: string }> = [];
  const b = (id: string, ico: string, title: string, label?: string) => {
    const el = h('button', { class: 'tool', title: `${title}${app.commands.get(id)?.accel ? `（${app.commands.get(id)!.accel}）` : ''}`, onclick: () => void app.commands.run(id) }, icon(ico, 18), label ? h('span', null, label) : null);
    btns.push({ el, id });
    return el;
  };
  const sep = () => h('div', { class: 'tool-sep' });
  const modeSeg = h('div', { class: 'seg' }, b('mode.select', 'select', '选择模式', '选择'), b('mode.edit', 'edit', '编辑模式', '编辑'), b('mode.slide', 'slide', '滑动模式', '滑动'));
  const scheme = h('select', { class: 'input small', title: '配色方案', onchange: (e: Event) => { void app.commands.run(`view.scheme.${(e.target as HTMLSelectElement).value}`); } },
    ...Object.entries(SCHEMES).map(([k, v]) => h('option', { value: k }, v.label)));
  const shade = h('select', { class: 'input small', title: '阴影', onchange: (e: Event) => { void app.commands.run(`view.shade.${(e.target as HTMLSelectElement).value}`); } },
    h('option', { value: 'none' }, '无阴影'), h('option', { value: 'identity' }, '一致性阴影'), h('option', { value: 'similarity' }, '相似性阴影'), h('option', { value: 'consensus-diff' }, '差异突出'));
  const themeBtn = h('button', { class: 'tool', title: '切换深色/浅色主题', onclick: () => void app.commands.run('view.theme') }, icon('moon', 18));
  const el = h('div', { class: 'toolbar' },
    b('file.new', 'new', '新建比对'), b('file.open', 'open', '打开'), b('file.save', 'save', '保存'), sep(),
    b('edit.undo', 'undo', '撤销'), b('edit.redo', 'redo', '重做'), sep(),
    b('edit.cut', 'cut', '剪切'), b('edit.copy', 'copy', '复制'), b('edit.paste', 'paste', '粘贴'), b('edit.find', 'search', '查找'), sep(),
    modeSeg, sep(),
    b('view.zoomOut', 'zoomOut', '缩小'), b('view.zoomIn', 'zoomIn', '放大'), scheme, shade, sep(),
    b('aln.msa', 'align', '多序列比对', '比对'), b('phylo.tree', 'tree', '构建系统发育树', '建树'), b('seq.restriction', 'scissors', '限制性酶切图谱'), b('web.blast', 'blast', 'NCBI BLAST', 'BLAST'),
    h('div', { class: 'spacer' }), themeBtn);
  const refresh = () => {
    for (const { el: e, id } of btns) {
      const d = app.commands.get(id);
      let en = true, ch = false;
      try { en = d?.enabled ? d.enabled(app) : true; } catch { en = false; }
      try { ch = d?.checked ? d.checked(app) : false; } catch { ch = false; }
      e.disabled = !en;
      e.classList.toggle('on', ch);
    }
    const doc = app.store.activeDoc();
    scheme.disabled = shade.disabled = !doc;
    if (doc) { scheme.value = doc.settings.colorScheme; shade.value = doc.settings.shade; }
    themeBtn.replaceChildren(icon(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', 18));
  };
  return { el, refresh };
}

export function welcomePage(app: BioApp, recent: string[], onOpenRecent: (p: string) => void): HTMLElement {
  const card = (ico: string, title: string, desc: string, cmd: string) => h('button', { class: 'welcome-card', onclick: () => void app.commands.run(cmd) }, icon(ico, 26), h('div', null, h('div', { class: 'wc-title' }, title), h('div', { class: 'wc-desc' }, desc)));
  return h('div', { class: 'welcome' },
    h('div', { class: 'welcome-inner' },
      h('div', { class: 'brand' }, h('div', { class: 'logo' }, icon('dna', 34)), h('div', null, h('h1', null, 'BioBench'), h('p', null, '生物序列比对编辑与分析工作台'))),
      h('div', { class: 'welcome-grid' },
        card('open', '打开文件', 'FASTA · GenBank · EMBL · Clustal · PHYLIP · NEXUS · MEGA · MSF · ABI/SCF 色谱图', 'file.open'),
        card('new', '新建比对', '从空白比对开始，手动输入或粘贴序列', 'file.new'),
        card('paste', '粘贴文本', '把任意格式的序列文本直接粘贴进来', 'file.importText'),
        card('blast', '从 NCBI 下载', '按登录号或检索词获取 GenBank / FASTA 记录', 'web.entrez'),
        card('dna', '示例数据', '打开一组 GFP 样示例序列，试试比对、建树、酶切', 'file.demo'),
        card('info', '快捷键', '查看全部键盘快捷键', 'help.shortcuts')),
      recent.length ? h('div', { class: 'recent' }, h('h3', null, '最近打开'), ...recent.slice(0, 8).map(p => h('a', { class: 'recent-item', href: '#', title: p, onclick: (e: Event) => { e.preventDefault(); onOpenRecent(p); } }, h('span', null, p.replace(/^.*[\\/]/, '')), h('span', { class: 'muted' }, shorten(p))))) : null,
      h('p', { class: 'drop-hint' }, '也可以把文件直接拖放到窗口中打开')));
}
