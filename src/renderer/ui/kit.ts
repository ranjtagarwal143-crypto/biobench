/**
 * Modal dialogs, forms, toasts and progress overlay.
 */
import type { Report } from '../../core/types.ts';
import type { FieldDef, ProgressHandle, UiKit } from '../contracts.ts';
import { h, icon } from './dom.ts';

export class Kit implements UiKit {
  reportOpener: (r: Report, opts?: { docId?: string }) => string = () => '';
  sequenceOptions: () => Array<{ value: string; label: string }> = () => [];
  private toasts: HTMLElement;

  constructor() {
    this.toasts = h('div', { class: 'toasts' });
    document.body.append(this.toasts);
  }

  private modal(title: string, body: HTMLElement, buttons: Array<{ label: string; primary?: boolean; danger?: boolean; value: unknown }>, opts: { width?: number; onEnter?: () => unknown } = {}): Promise<unknown> {
    return new Promise(resolve => {
      const prevFocus = document.activeElement as HTMLElement | null;
      const close = (v: unknown) => { overlay.remove(); document.removeEventListener('keydown', onKey, true); prevFocus?.focus?.(); resolve(v); };
      const btns = buttons.map(b => h('button', { class: `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`, onclick: () => close(typeof b.value === 'function' ? (b.value as () => unknown)() : b.value) }, b.label));
      const dlg = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', style: { width: `${opts.width ?? 440}px` } },
        h('div', { class: 'dialog-head' }, h('div', { class: 'dialog-title' }, title), h('button', { class: 'icon-btn', title: '关闭', onclick: () => close(null) }, icon('close', 16))),
        h('div', { class: 'dialog-body' }, body),
        h('div', { class: 'dialog-foot' }, ...btns));
      const overlay = h('div', { class: 'overlay' }, dlg);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); }
        else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && opts.onEnter) { e.preventDefault(); e.stopPropagation(); close(opts.onEnter()); }
        else e.stopPropagation();
      };
      document.addEventListener('keydown', onKey, true);
      document.body.append(overlay);
      setTimeout(() => {
        const f = dlg.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=radio]), textarea, select') ?? btns[btns.length - 1];
        f?.focus();
        if (f instanceof HTMLInputElement) f.select();
      }, 20);
    });
  }

  async form(title: string, fields: FieldDef[], opts: { okLabel?: string; description?: string; width?: number } = {}): Promise<Record<string, any> | null> {
    const inputs = new Map<string, () => unknown>();
    const rows: HTMLElement[] = [];
    const rowOf = new Map<string, HTMLElement>();
    const values: Record<string, unknown> = {};
    const refresh = () => {
      for (const f of fields) {
        const r = rowOf.get(f.key);
        if (!r || !f.showIf) continue;
        const cur = inputs.get(f.showIf.key)?.();
        r.style.display = cur === f.showIf.equals ? '' : 'none';
      }
    };
    for (const f of fields) {
      let ctl: HTMLElement;
      const id = `f_${f.key}_${Math.random().toString(36).slice(2, 7)}`;
      switch (f.type) {
        case 'number': {
          const i = h('input', { id, type: 'number', value: String(f.value ?? ''), min: f.min, max: f.max, step: f.step ?? 'any', class: 'input' });
          inputs.set(f.key, () => (i.value === '' ? null : Number(i.value)));
          ctl = i; break;
        }
        case 'text': {
          const i = h('input', { id, type: 'text', value: String(f.value ?? ''), class: 'input', spellcheck: false });
          inputs.set(f.key, () => i.value);
          ctl = i; break;
        }
        case 'textarea': {
          const t = h('textarea', { id, rows: f.rows ?? 6, class: 'input mono', spellcheck: false });
          t.value = String(f.value ?? '');
          inputs.set(f.key, () => t.value);
          ctl = t; break;
        }
        case 'select': {
          const s = h('select', { id, class: 'input' }, ...(f.options ?? []).map(o => h('option', { value: String(o.value) }, o.label)));
          s.value = String(f.value ?? f.options?.[0]?.value ?? '');
          const numeric = typeof f.options?.[0]?.value === 'number';
          inputs.set(f.key, () => (numeric ? Number(s.value) : s.value));
          s.addEventListener('change', refresh);
          ctl = s; break;
        }
        case 'checkbox': {
          const c = h('input', { id, type: 'checkbox' });
          c.checked = !!f.value;
          inputs.set(f.key, () => c.checked);
          c.addEventListener('change', refresh);
          ctl = h('label', { class: 'check', for: id }, c, h('span', null, f.label));
          break;
        }
        case 'radio': {
          const name = id;
          const wrap = h('div', { class: 'radios' });
          for (const o of f.options ?? []) {
            const r = h('input', { type: 'radio', name, value: String(o.value) });
            r.checked = String(o.value) === String(f.value ?? f.options?.[0]?.value);
            r.addEventListener('change', refresh);
            wrap.append(h('label', { class: 'check' }, r, h('span', null, o.label)));
          }
          const numeric = typeof f.options?.[0]?.value === 'number';
          inputs.set(f.key, () => { const v = wrap.querySelector<HTMLInputElement>('input:checked')?.value ?? ''; return numeric ? Number(v) : v; });
          ctl = wrap; break;
        }
        case 'sequences': {
          const opts2 = f.options ?? this.sequenceOptions();
          const sel = new Set<string>((f.value as string[] | undefined) ?? []);
          const list = h('div', { class: 'seq-pick' });
          for (const o of opts2) {
            const c = h('input', { type: 'checkbox', value: String(o.value) });
            c.checked = sel.has(String(o.value));
            list.append(h('label', { class: 'check' }, c, h('span', null, o.label)));
          }
          inputs.set(f.key, () => [...list.querySelectorAll<HTMLInputElement>('input:checked')].map(x => x.value));
          ctl = list; break;
        }
      }
      const row = f.type === 'checkbox'
        ? h('div', { class: 'field' }, ctl, f.help ? h('div', { class: 'help' }, f.help) : null)
        : h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, f.label), ctl, f.help ? h('div', { class: 'help' }, f.help) : null);
      rowOf.set(f.key, row);
      rows.push(row);
    }
    const body = h('div', { class: 'form' }, opts.description ? h('p', { class: 'desc' }, opts.description) : null, ...rows);
    refresh();
    const collect = () => { for (const [k, g] of inputs) values[k] = g(); return values; };
    const r = await this.modal(title, body, [{ label: '取消', value: null }, { label: opts.okLabel ?? '确定', primary: true, value: collect }], { width: opts.width ?? 460, onEnter: collect });
    return (r as Record<string, unknown> | null) ?? null;
  }

  async confirm(title: string, message: string, opts: { okLabel?: string; cancelLabel?: string; danger?: boolean } = {}): Promise<boolean> {
    const r = await this.modal(title, h('p', { class: 'msg' }, message), [{ label: opts.cancelLabel ?? '取消', value: false }, { label: opts.okLabel ?? '确定', primary: !opts.danger, danger: opts.danger, value: true }], { onEnter: () => true });
    return r === true;
  }

  async choose(title: string, message: string, choices: string[]): Promise<number> {
    const r = await this.modal(title, h('p', { class: 'msg' }, message), choices.map((c, i) => ({ label: c, primary: i === 0, value: i })).reverse());
    return typeof r === 'number' ? r : -1;
  }

  async alert(title: string, message: string): Promise<void> {
    await this.modal(title, h('pre', { class: 'msg pre' }, message), [{ label: '确定', primary: true, value: true }], { onEnter: () => true, width: 520 });
  }

  async prompt(title: string, label: string, value = ''): Promise<string | null> {
    const r = await this.form(title, [{ key: 'v', label, type: 'text', value }]);
    return r ? String(r.v) : null;
  }

  toast(message: string, kind: 'info' | 'ok' | 'error' = 'info'): void {
    const t = h('div', { class: `toast ${kind}` }, message);
    this.toasts.append(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 6000 : 3000);
  }

  progress(title: string, opts: { cancellable?: boolean } = {}): ProgressHandle {
    const ctrl = new AbortController();
    const bar = h('div', { class: 'progress-fill' });
    const msg = h('div', { class: 'progress-msg' }, '准备中…');
    const cancel = opts.cancellable !== false ? h('button', { class: 'btn', onclick: () => { ctrl.abort(); close(); } }, '取消') : null;
    const box = h('div', { class: 'overlay dim' }, h('div', { class: 'dialog progress-dlg' },
      h('div', { class: 'dialog-title' }, title), h('div', { class: 'progress' }, bar), msg, cancel ? h('div', { class: 'dialog-foot' }, cancel) : null));
    let shown = false;
    const timer = setTimeout(() => { document.body.append(box); shown = true; }, 150);
    const close = () => { clearTimeout(timer); if (shown) box.remove(); shown = false; };
    return {
      update(f: number, m?: string) { bar.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`; if (m) msg.textContent = m; },
      close,
      signal: ctrl.signal,
    };
  }

  showReport(report: Report, opts?: { docId?: string }): string {
    return this.reportOpener(report, opts);
  }

  /** Lightweight context menu at a screen point. */
  contextMenu(x: number, y: number, items: Array<{ label: string; run: () => void; disabled?: boolean } | 'sep'>): void {
    document.querySelector('.ctx-menu')?.remove();
    const m = h('div', { class: 'ctx-menu menu-pop' });
    for (const it of items) {
      if (it === 'sep') { m.append(h('div', { class: 'menu-sep' })); continue; }
      m.append(h('div', { class: `menu-item${it.disabled ? ' disabled' : ''}`, onclick: () => { if (it.disabled) return; m.remove(); it.run(); } }, h('span', null, it.label)));
    }
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, window.innerWidth - r.width - 4)}px`;
    m.style.top = `${Math.min(y, window.innerHeight - r.height - 4)}px`;
    const off = (e: MouseEvent) => { if (!m.contains(e.target as Node)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }
}
