/**
 * Canvas alignment editor: frozen names column, ruler and consensus row; virtual scrolling;
 * block / row / column selection; select, edit (insert/overwrite) and slide modes.
 */
import type { Sequence, SeqType } from '../../core/types.ts';
import { isGap, isNucleotide } from '../../core/seq/alphabet.ts';
import { consensus, shadeClasses } from '../../core/align/columns.ts';
import { insertGaps, padRows, slide } from '../../core/align/ops.ts';
import type { AlignmentDoc, AlignmentEditorApi, AppContext, EditMode, EditorSelection, ExportPayload } from '../contracts.ts';
import { h } from '../ui/dom.ts';
import { letterColor, residueColor } from './colors.ts';

const FONT = '"Cascadia Mono", "JetBrains Mono", Consolas, "Courier New", monospace';
const UI_FONT = '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif';

export function docType(doc: AlignmentDoc): SeqType {
  const types = doc.sequences.map(s => s.type);
  const prot = types.filter(t => t === 'PROTEIN').length;
  if (prot > types.length / 2) return 'PROTEIN';
  return types.includes('RNA') && !types.includes('DNA') ? 'RNA' : 'DNA';
}

interface Theme { bg: string; grid: string; text: string; muted: string; names: string; namesSel: string; rowSel: string; sel: string; selBorder: string; ruler: string; caret: string; shadeId: string; shadeIdText: string; shadeSim: string; dark: boolean; border: string }

function readTheme(): Theme {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string, f: string) => s.getPropertyValue(n).trim() || f;
  return {
    bg: v('--grid-bg', '#ffffff'), grid: v('--grid-line', '#eef0f3'), text: v('--text', '#1f2328'), muted: v('--muted', '#6b7280'),
    names: v('--panel', '#f6f7f9'), namesSel: v('--accent-weak', '#dbe7ff'), rowSel: v('--row-sel', 'rgba(59,130,246,0.08)'),
    sel: v('--sel', 'rgba(59,130,246,0.25)'), selBorder: v('--accent', '#2563eb'), ruler: v('--panel', '#f6f7f9'), caret: v('--accent', '#2563eb'),
    shadeId: v('--shade-id', '#1f2937'), shadeIdText: v('--shade-id-text', '#ffffff'), shadeSim: v('--shade-sim', '#9ca3af'),
    dark: document.documentElement.dataset.theme === 'dark', border: v('--border', '#d8dce2'),
  };
}

export class AlignmentEditor implements AlignmentEditorApi {
  readonly docId: string;
  mode: EditMode = 'select';
  insert = true;
  private ctx: AppContext;
  private root: HTMLElement;
  private wrap: HTMLElement;
  private scroller: HTMLElement;
  private spacer: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private info: HTMLElement;
  private listeners = { cursor: new Set<() => void>(), mode: new Set<() => void>() };
  private unsub: Array<() => void> = [];
  private theme: Theme = readTheme();
  private cw = 11; private ch = 20; private rulerH = 26; private consH = 0;
  private raf = 0;
  private cache: { seqs: Sequence[] | null; key: string; shade: Uint8Array | null; cons: string; rows: string[]; L: number } = { seqs: null, key: '', shade: null, cons: '', rows: [], L: 0 };
  private drag: null | { kind: 'block' | 'names' | 'ruler' | 'slide' | 'nameWidth'; r0: number; c0: number; startX: number; origRows?: string[]; delta?: number; preview?: string[] } = null;
  private anchor: { row: number; col: number } | null = null;
  hover: { row: number; col: number } | null = null;
  private autoScroll = 0;

  constructor(ctx: AppContext, docId: string, container: HTMLElement) {
    this.ctx = ctx;
    this.docId = docId;
    this.root = container;
    this.info = h('div', { class: 'editor-info' });
    this.spacer = h('div', { class: 'editor-spacer' });
    this.scroller = h('div', { class: 'editor-scroller' }, this.spacer);
    this.canvas = h('canvas', { class: 'editor-canvas', tabindex: 0 });
    this.wrap = h('div', { class: 'editor-wrap' }, this.scroller, this.canvas);
    this.root.append(h('div', { class: 'editor' }, this.wrap, this.info));
    this.g = this.canvas.getContext('2d', { alpha: false })!;
    this.scroller.addEventListener('scroll', () => this.schedule());
    this.canvas.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    this.canvas.addEventListener('mousedown', e => this.onDown(e));
    this.canvas.addEventListener('dblclick', e => this.onDbl(e));
    this.canvas.addEventListener('contextmenu', e => this.onContext(e));
    this.canvas.addEventListener('mousemove', e => this.onHover(e));
    this.canvas.addEventListener('mouseleave', () => { this.hover = null; this.updateInfo(); });
    this.canvas.addEventListener('keydown', e => this.onKey(e));
    const s = ctx.store;
    this.unsub.push(s.on('doc', id => { if (id === docId) { this.fitSpacer(); this.schedule(); this.emit('cursor'); } }));
    this.unsub.push(s.on('settings', id => { if (id === docId) { this.metrics(); this.fitSpacer(); this.schedule(); } }));
    this.unsub.push(s.on('selection', id => { if (id === docId) { this.schedule(); this.emit('cursor'); } }));
    this.unsub.push(s.on('prefs', () => { this.theme = readTheme(); this.schedule(); }));
    const mo = new MutationObserver(() => { this.theme = readTheme(); this.schedule(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.unsub.push(() => mo.disconnect());
    this.metrics();
    this.fitSpacer();
    this.onResize();
    this.updateInfo();
  }

  /* ------------------------------------------------------------ basics */

  get doc(): AlignmentDoc { return this.ctx.store.getDoc(this.docId)!; }
  private get sel(): EditorSelection { return this.ctx.store.getSelection(this.docId); }
  private setSel(s: EditorSelection): void { this.ctx.store.setSelection(this.docId, s); }

  on(event: 'cursor' | 'mode', cb: () => void): () => void {
    this.listeners[event].add(cb);
    return () => this.listeners[event].delete(cb);
  }
  private emit(ev: 'cursor' | 'mode'): void { this.listeners[ev].forEach(cb => cb()); this.updateInfo(); }

  setMode(mode: EditMode): void { this.mode = mode; this.canvas.dataset.mode = mode; this.emit('mode'); this.schedule(); }
  setInsert(insert: boolean): void { this.insert = insert; this.emit('mode'); }
  refresh(): void { this.theme = readTheme(); this.metrics(); this.fitSpacer(); this.schedule(); }
  focus(): void { this.canvas.focus({ preventScroll: true }); }
  onActivate(): void { this.onResize(); }
  dispose(): void { this.unsub.forEach(u => u()); cancelAnimationFrame(this.raf); }

  private metrics(): void {
    const fs = this.doc.settings.fontSize;
    this.cw = Math.max(2, Math.round(fs * 0.72));
    this.ch = Math.max(3, Math.round(fs * 1.42));
    this.rulerH = this.doc.settings.showRuler ? 26 : 4;
    this.consH = this.doc.settings.showConsensus ? Math.max(this.ch, 18) + 6 : 0;
  }

  private get nameW(): number { return this.doc.settings.nameWidth; }
  private get nRows(): number { return this.doc.sequences.length; }
  private get nCols(): number { let m = 0; for (const s of this.doc.sequences) if (s.residues.length > m) m = s.residues.length; return m; }

  private fitSpacer(): void {
    this.spacer.style.width = `${this.nameW + (this.nCols + 8) * this.cw}px`;
    this.spacer.style.height = `${this.rulerH + this.consH + (this.nRows + 2) * this.ch}px`;
  }

  onResize(): void {
    const w = this.scroller.clientWidth, hh = this.scroller.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.style.width = `${w}px`; this.canvas.style.height = `${hh}px`;
    this.canvas.width = Math.max(1, Math.floor(w * dpr)); this.canvas.height = Math.max(1, Math.floor(hh * dpr));
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  visibleRange(): { c0: number; c1: number; r0: number; r1: number } {
    const w = this.scroller.clientWidth, hh = this.scroller.clientHeight;
    const c0 = Math.floor(this.scroller.scrollLeft / this.cw);
    const r0 = Math.floor(this.scroller.scrollTop / this.ch);
    const c1 = Math.min(this.nCols, c0 + Math.ceil((w - this.nameW) / this.cw) + 1);
    const r1 = Math.min(this.nRows, r0 + Math.ceil((hh - this.rulerH - this.consH) / this.ch) + 1);
    return { c0, c1, r0, r1 };
  }

  scrollTo(row: number, col: number): void {
    const vw = this.scroller.clientWidth - this.nameW, vh = this.scroller.clientHeight - this.rulerH - this.consH;
    const x = col * this.cw, y = row * this.ch;
    if (x < this.scroller.scrollLeft) this.scroller.scrollLeft = Math.max(0, x - 2 * this.cw);
    else if (x + this.cw > this.scroller.scrollLeft + vw) this.scroller.scrollLeft = x + this.cw - vw + 2 * this.cw;
    if (y < this.scroller.scrollTop) this.scroller.scrollTop = y;
    else if (y + this.ch > this.scroller.scrollTop + vh) this.scroller.scrollTop = y + this.ch - vh;
  }

  /* ------------------------------------------------------------ caches */

  private rowsFor(): string[] {
    const seqs = this.doc.sequences;
    if (this.cache.seqs !== seqs) {
      this.cache.seqs = seqs;
      this.cache.rows = padRows(seqs.map(s => s.residues));
      this.cache.L = this.cache.rows[0]?.length ?? 0;
      this.cache.key = '';
    }
    return this.cache.rows;
  }

  private shading(): { shade: Uint8Array | null; cons: string } {
    const st = this.doc.settings;
    const rows = this.rowsFor();
    const key = `${st.shade}|${st.shadeThreshold}|${st.referenceSeqId}|${st.showConsensus}|${this.ctx.store.prefs.consensusThreshold}`;
    if (this.cache.key !== key) {
      const type = docType(this.doc);
      const ref = st.referenceSeqId ? this.doc.sequences.find(s => s.id === st.referenceSeqId)?.residues : undefined;
      this.cache.shade = st.shade === 'identity' || st.shade === 'similarity' ? shadeClasses(rows, type, st.shade, st.shadeThreshold, ref) : null;
      this.cache.cons = rows.length && (st.showConsensus || st.shade === 'consensus-diff') ? consensus(rows, type, { threshold: Number(this.ctx.store.prefs.consensusThreshold ?? 0.6), ignoreGaps: false, iupac: isNucleotide(type) }) : '';
      this.cache.key = key;
    }
    return { shade: this.cache.shade, cons: this.cache.cons };
  }

  /* ------------------------------------------------------------ drawing */

  private draw(): void {
    const g = this.g, t = this.theme, st = this.doc.settings;
    const W = this.scroller.clientWidth, H = this.scroller.clientHeight;
    const rows = this.drag?.preview ?? this.rowsFor();
    const { shade, cons } = this.drag?.preview ? { shade: null, cons: this.shading().cons } : this.shading();
    const seqs = this.doc.sequences;
    const nameW = this.nameW, cw = this.cw, ch = this.ch, rulerH = this.rulerH, consH = this.consH;
    const sx = this.scroller.scrollLeft, sy = this.scroller.scrollTop;
    const { c0, c1, r0, r1 } = this.visibleRange();
    const sel = this.sel;
    const selRows = new Set(sel.rows);
    const letters = cw >= 6;
    const fs = st.fontSize;
    g.fillStyle = t.bg; g.fillRect(0, 0, W, H);
    // grid
    g.save();
    g.beginPath(); g.rect(nameW, rulerH, W - nameW, H - rulerH - consH); g.clip();
    g.font = `${fs}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const refRow = st.dotIdentical ? (st.referenceSeqId ? seqs.findIndex(s => s.id === st.referenceSeqId) : 0) : -1;
    const L = rows[0]?.length ?? 0;
    for (let r = r0; r < r1; r++) {
      const y = rulerH + r * ch - sy;
      const row = rows[r] ?? '';
      if (selRows.has(r)) { g.fillStyle = t.rowSel; g.fillRect(nameW, y, W - nameW, ch); }
      for (let c = c0; c < c1; c++) {
        const chr = row[c] ?? '-';
        const x = nameW + c * cw - sx;
        const gap = isGap(chr);
        let bg: string | null = null, fg = t.text;
        if (!gap) {
          const col = st.colorScheme === 'mono' ? null : residueColor(st.colorScheme, chr);
          if (shade) {
            const k = shade[r * L + c]!;
            if (k === 2) { bg = t.shadeId; fg = t.shadeIdText; } else if (k === 1) { bg = t.shadeSim; fg = '#111'; } else fg = t.text;
          } else if (st.shade === 'consensus-diff') {
            const cc = (refRow >= 0 && st.referenceSeqId ? rows[refRow]![c] : cons[c]) ?? '';
            if (cc.toUpperCase() !== chr.toUpperCase()) { bg = col ?? '#f5b7b1'; fg = '#111'; }
          } else if (col) {
            if (st.colorBackground) { bg = col; fg = '#111'; } else fg = letterColor(col, t.dark);
          }
        }
        if (bg) { g.fillStyle = bg; g.fillRect(x, y, cw, ch); }
        if (letters) {
          let shown = chr;
          if (refRow >= 0 && r !== refRow && !gap) {
            const rc = rows[refRow]![c] ?? '';
            if (rc.toUpperCase() === chr.toUpperCase()) shown = '.';
          }
          g.fillStyle = gap ? t.muted : fg;
          g.fillText(shown, x + cw / 2, y + ch / 2 + 1);
        }
      }
    }
    // block selection
    if (sel.block) {
      const b = sel.block;
      const x = nameW + b.c0 * cw - sx, y = rulerH + b.r0 * ch - sy;
      g.fillStyle = t.sel; g.fillRect(x, y, (b.c1 - b.c0) * cw, (b.r1 - b.r0 + 1) * ch);
      g.strokeStyle = t.selBorder; g.lineWidth = 1.5; g.strokeRect(x + 0.5, y + 0.5, (b.c1 - b.c0) * cw - 1, (b.r1 - b.r0 + 1) * ch - 1);
    }
    // caret
    if (this.mode === 'edit') {
      const { row, col } = sel.cursor;
      const x = nameW + col * cw - sx, y = rulerH + row * ch - sy;
      g.fillStyle = t.caret;
      if (this.insert) g.fillRect(x - 1, y + 1, 2, ch - 2); else { g.globalAlpha = 0.35; g.fillRect(x, y, cw, ch); g.globalAlpha = 1; }
    }
    g.restore();
    // names column
    g.fillStyle = t.names; g.fillRect(0, 0, nameW, H);
    g.save();
    g.beginPath(); g.rect(0, rulerH, nameW, H - rulerH - consH); g.clip();
    g.font = `${Math.min(13, Math.max(10, fs - 1))}px ${UI_FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    for (let r = r0; r < r1; r++) {
      const y = rulerH + r * ch - sy;
      const s = seqs[r];
      if (!s) continue;
      if (selRows.has(r)) { g.fillStyle = t.namesSel; g.fillRect(0, y, nameW, ch); }
      if (sel.cursor.row === r && this.mode === 'edit') { g.fillStyle = t.caret; g.fillRect(0, y, 3, ch); }
      g.fillStyle = s.locked ? t.muted : t.text;
      const label = (s.locked ? '🔒 ' : '') + s.name;
      if (ch >= 9) g.fillText(this.fit(label, nameW - 14), 8, y + ch / 2 + 1);
    }
    g.restore();
    g.fillStyle = t.border; g.fillRect(nameW - 1, 0, 1, H);
    // ruler
    g.fillStyle = t.ruler; g.fillRect(0, 0, W, rulerH);
    g.fillStyle = t.border; g.fillRect(0, rulerH - 1, W, 1);
    if (st.showRuler) {
      g.save();
      g.beginPath(); g.rect(nameW, 0, W - nameW, rulerH); g.clip();
      g.font = `11px ${UI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.fillStyle = t.muted;
      const numRow = st.numberingSeqId ? seqs.findIndex(s => s.id === st.numberingSeqId) : -1;
      const step = cw >= 8 ? 10 : cw >= 4 ? 50 : 100;
      let resCount = 0;
      if (numRow >= 0) { const rr = rows[numRow] ?? ''; for (let c = 0; c < c0 && c < rr.length; c++) if (!isGap(rr[c]!)) resCount++; }
      for (let c = c0; c < c1; c++) {
        const x = nameW + c * cw - sx + cw / 2;
        let label: number | null = null;
        if (numRow >= 0) {
          const chr = rows[numRow]?.[c] ?? '-';
          if (!isGap(chr)) { resCount++; if (resCount % step === 0 || resCount === 1) label = resCount; }
        } else if ((c + 1) % step === 0 || c === 0) label = c + 1;
        if ((c + 1) % (step / 2) === 0 || label !== null) g.fillRect(Math.round(x), rulerH - (label !== null ? 7 : 4), 1, label !== null ? 6 : 3);
        if (label !== null) g.fillText(String(label), x, rulerH - 10);
        if (sel.block && c >= sel.block.c0 && c < sel.block.c1) { g.save(); g.fillStyle = t.sel; g.fillRect(x - cw / 2, 0, cw, rulerH - 1); g.restore(); }
      }
      g.restore();
    }
    g.fillStyle = t.muted; g.font = `11px ${UI_FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(`${seqs.length} 条序列 · ${this.nCols} 列`, 8, rulerH / 2);
    // consensus
    if (consH) {
      const y0 = H - consH;
      g.fillStyle = t.ruler; g.fillRect(0, y0, W, consH);
      g.fillStyle = t.border; g.fillRect(0, y0, W, 1);
      g.fillStyle = t.muted; g.font = `12px ${UI_FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText('一致序列', 8, y0 + consH / 2);
      g.save(); g.beginPath(); g.rect(nameW, y0, W - nameW, consH); g.clip();
      g.font = `bold ${fs}px ${FONT}`; g.textAlign = 'center';
      for (let c = c0; c < c1; c++) {
        const chr = cons[c] ?? '';
        if (!chr) continue;
        const x = nameW + c * cw - sx;
        const col = residueColor(st.colorScheme, chr);
        if (col && !isGap(chr) && st.colorScheme !== 'mono') { g.fillStyle = col; g.globalAlpha = 0.55; g.fillRect(x, y0 + 3, cw, consH - 6); g.globalAlpha = 1; }
        if (letters) { g.fillStyle = t.text; g.fillText(chr, x + cw / 2, y0 + consH / 2 + 1); }
      }
      g.restore();
    }
    if (!seqs.length) {
      g.fillStyle = t.muted; g.font = `14px ${UI_FONT}`; g.textAlign = 'center';
      g.fillText('空比对 — 使用 “序列 › 新建序列” 或 “文件 › 导入” 添加序列', W / 2, H / 2);
    }
  }

  private fit(s: string, w: number): string {
    if (this.g.measureText(s).width <= w) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.g.measureText(s.slice(0, m) + '…').width <= w) lo = m; else hi = m - 1; }
    return s.slice(0, lo) + '…';
  }

  /* ------------------------------------------------------------ hit testing */

  private hit(e: MouseEvent): { area: 'names' | 'ruler' | 'grid' | 'cons' | 'divider'; row: number; col: number; x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const H = this.scroller.clientHeight;
    const col = Math.floor((x - this.nameW + this.scroller.scrollLeft) / this.cw);
    const row = Math.floor((y - this.rulerH + this.scroller.scrollTop) / this.ch);
    if (Math.abs(x - this.nameW) <= 3) return { area: 'divider', row, col, x, y };
    if (y < this.rulerH) return { area: x < this.nameW ? 'names' : 'ruler', row: -1, col, x, y };
    if (this.consH && y > H - this.consH) return { area: 'cons', row, col, x, y };
    if (x < this.nameW) return { area: 'names', row, col, x, y };
    return { area: 'grid', row, col, x, y };
  }

  private clampRow(r: number): number { return Math.max(0, Math.min(this.nRows - 1, r)); }
  private clampCol(c: number, extra = 0): number { return Math.max(0, Math.min(this.nCols - 1 + extra, c)); }

  /* ------------------------------------------------------------ mouse */

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (e.ctrlKey) {
      const fs = Math.max(4, Math.min(28, this.doc.settings.fontSize + (e.deltaY < 0 ? 1 : -1)));
      this.ctx.store.updateSettings(this.docId, { fontSize: fs });
      return;
    }
    const dx = e.shiftKey ? e.deltaY : e.deltaX;
    const dy = e.shiftKey ? 0 : e.deltaY;
    this.scroller.scrollLeft += dx;
    this.scroller.scrollTop += dy;
  }

  private onHover(e: MouseEvent): void {
    const hh = this.hit(e);
    this.canvas.style.cursor = hh.area === 'divider' ? 'col-resize' : hh.area === 'grid' ? (this.mode === 'edit' ? 'text' : this.mode === 'slide' ? 'ew-resize' : 'cell') : 'default';
    if (this.drag) return;
    const ok = hh.row >= 0 && hh.row < this.nRows && hh.col >= 0 && hh.col < this.nCols;
    this.hover = ok && hh.area === 'grid' ? { row: hh.row, col: hh.col } : null;
    this.updateInfo();
  }

  private onDown(e: MouseEvent): void {
    this.canvas.focus({ preventScroll: true });
    if (e.button !== 0) return;
    const hh = this.hit(e);
    const sel = this.sel;
    if (hh.area === 'divider') {
      this.drag = { kind: 'nameWidth', r0: 0, c0: 0, startX: e.clientX };
    } else if (hh.area === 'names' && hh.row >= 0) {
      const row = this.clampRow(hh.row);
      if (row < 0 || hh.row >= this.nRows) { this.setSel({ ...sel, rows: [], block: null }); return; }
      let rows: number[];
      if (e.shiftKey && sel.rows.length) {
        const a = sel.rows[0]!;
        rows = []; for (let r = Math.min(a, row); r <= Math.max(a, row); r++) rows.push(r);
      } else if (e.ctrlKey || e.metaKey) {
        rows = sel.rows.includes(row) ? sel.rows.filter(r => r !== row) : [...sel.rows, row].sort((a, b) => a - b);
      } else rows = [row];
      this.setSel({ ...sel, rows, block: null, cursor: { row, col: sel.cursor.col } });
      this.drag = { kind: 'names', r0: row, c0: 0, startX: e.clientX };
    } else if (hh.area === 'ruler') {
      const c = this.clampCol(hh.col);
      if (!this.nRows) return;
      this.setSel({ ...sel, rows: [], block: { r0: 0, r1: this.nRows - 1, c0: c, c1: c + 1 } });
      this.drag = { kind: 'ruler', r0: 0, c0: c, startX: e.clientX };
    } else if (hh.area === 'grid') {
      if (!this.nRows) return;
      const row = this.clampRow(hh.row), col = this.clampCol(hh.col, 1);
      const b = sel.block;
      if (this.mode === 'slide' && b && row >= b.r0 && row <= b.r1 && col >= b.c0 && col < b.c1) {
        this.drag = { kind: 'slide', r0: row, c0: col, startX: e.clientX, origRows: this.rowsFor().slice(), delta: 0 };
      } else if (this.mode === 'edit') {
        this.setSel({ rows: [], block: null, cursor: { row, col: Math.min(col, this.rowLen(row)) } });
      } else {
        if (e.shiftKey && (this.anchor || b)) {
          const a = this.anchor ?? { row: b!.r0, col: b!.c0 };
          this.setSel({ rows: [], block: this.blockFrom(a, { row, col }), cursor: { row, col } });
        } else {
          this.anchor = { row, col: this.clampCol(hh.col) };
          this.setSel({ rows: [], block: this.blockFrom(this.anchor, this.anchor), cursor: { row, col } });
        }
        this.drag = { kind: 'block', r0: row, c0: col, startX: e.clientX };
      }
    }
    if (this.drag) {
      const move = (ev: MouseEvent) => this.onDragMove(ev);
      const up = (ev: MouseEvent) => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.onDragEnd(ev); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    }
  }

  private blockFrom(a: { row: number; col: number }, b: { row: number; col: number }): EditorSelection['block'] {
    const c0 = Math.min(a.col, b.col), c1 = Math.max(a.col, b.col) + 1;
    return { r0: Math.min(a.row, b.row), r1: Math.max(a.row, b.row), c0: Math.max(0, c0), c1: Math.min(this.nCols, Math.max(c1, c0 + 1)) };
  }

  private rowLen(r: number): number { return this.doc.sequences[r]?.residues.length ?? 0; }

  private onDragMove(e: MouseEvent): void {
    const d = this.drag;
    if (!d) return;
    const hh = this.hit(e);
    // auto-scroll near edges
    const r = this.canvas.getBoundingClientRect();
    const edge = 24;
    const ax = e.clientX < r.left + this.nameW + edge ? -1 : e.clientX > r.right - edge ? 1 : 0;
    const ay = e.clientY < r.top + this.rulerH + edge ? -1 : e.clientY > r.bottom - this.consH - edge ? 1 : 0;
    if ((ax || ay) && d.kind !== 'nameWidth') {
      cancelAnimationFrame(this.autoScroll);
      const step = () => { this.scroller.scrollLeft += ax * this.cw; this.scroller.scrollTop += ay * this.ch; this.autoScroll = 0; };
      this.autoScroll = requestAnimationFrame(step);
    }
    const sel = this.sel;
    switch (d.kind) {
      case 'nameWidth': {
        const w = Math.max(60, Math.min(600, this.doc.settings.nameWidth + (e.clientX - d.startX)));
        d.startX = e.clientX;
        this.ctx.store.updateSettings(this.docId, { nameWidth: w });
        break;
      }
      case 'names': {
        const row = this.clampRow(hh.row);
        const rows: number[] = [];
        for (let x = Math.min(d.r0, row); x <= Math.max(d.r0, row); x++) rows.push(x);
        this.setSel({ ...sel, rows, block: null });
        break;
      }
      case 'ruler': {
        const c = this.clampCol(hh.col);
        this.setSel({ ...sel, rows: [], block: { r0: 0, r1: this.nRows - 1, c0: Math.min(d.c0, c), c1: Math.max(d.c0, c) + 1 } });
        break;
      }
      case 'block': {
        const row = this.clampRow(hh.row), col = this.clampCol(hh.col);
        this.setSel({ rows: [], block: this.blockFrom(this.anchor ?? { row: d.r0, col: d.c0 }, { row, col }), cursor: { row, col } });
        break;
      }
      case 'slide': {
        const b = sel.block!;
        const delta = Math.round((e.clientX - d.startX) / this.cw);
        if (delta === d.delta) break;
        const out = this.slideRows(d.origRows!, b, delta);
        if (out) { d.delta = delta; d.preview = out; this.schedule(); }
        break;
      }
    }
  }

  private slideRows(orig: string[], b: NonNullable<EditorSelection['block']>, delta: number): string[] | null {
    const out = orig.slice();
    for (let r = b.r0; r <= b.r1; r++) {
      if (this.doc.sequences[r]?.locked) continue;
      const s = slide(orig[r]!, b.c0, b.c1, delta);
      if (s === null) return null;
      out[r] = s;
    }
    return padRows(out);
  }

  private onDragEnd(_e: MouseEvent): void {
    const d = this.drag;
    this.drag = null;
    cancelAnimationFrame(this.autoScroll);
    if (d?.kind === 'slide' && d.preview && d.delta) {
      const b = this.sel.block!;
      const nb = { ...b, c0: b.c0 + d.delta, c1: b.c1 + d.delta };
      this.commitRows('滑动', d.preview, { rows: [], block: nb, cursor: { row: b.r0, col: nb.c0 } });
    } else this.schedule();
  }

  private onDbl(e: MouseEvent): void {
    const hh = this.hit(e);
    if (hh.area === 'names' && hh.row >= 0 && hh.row < this.nRows) void this.ctx.commands.run('seq.rename');
    else if (hh.area === 'grid' && this.mode === 'select') this.setMode('edit');
  }

  private onContext(e: MouseEvent): void {
    e.preventDefault();
    const hh = this.hit(e);
    const sel = this.sel;
    if (hh.area === 'names' && hh.row >= 0 && hh.row < this.nRows && !sel.rows.includes(hh.row)) this.setSel({ ...sel, rows: [hh.row], block: null });
    const kit = this.ctx.ui as unknown as { contextMenu?: (x: number, y: number, items: Array<{ label: string; run: () => void; disabled?: boolean } | 'sep'>) => void };
    const run = (id: string) => () => void this.ctx.commands.run(id);
    const en = (id: string) => { const d = this.ctx.commands.get(id); return !d?.enabled || d.enabled(this.ctx); };
    const item = (label: string, id: string) => ({ label, run: run(id), disabled: !en(id) });
    kit.contextMenu?.(e.clientX, e.clientY, hh.area === 'names' ? [
      item('重命名…', 'seq.rename'), item('序列信息', 'seq.info'), 'sep',
      item('剪切序列', 'edit.cut'), item('复制序列', 'edit.copy'), item('粘贴', 'edit.paste'), item('删除序列', 'edit.deleteSeqs'), 'sep',
      item('上移', 'seq.moveUp'), item('下移', 'seq.moveDown'), item('锁定/解锁', 'seq.toggleLock'), item('设为参考序列', 'view.setReference'), item('设为标尺编号序列', 'view.setNumbering'),
    ] : [
      item('复制', 'edit.copy'), item('复制反向互补', 'edit.copyRevComp'), item('剪切', 'edit.cut'), item('粘贴', 'edit.paste'), 'sep',
      item('插入空位', 'edit.insertGap'), item('删除选区', 'edit.deleteBlock'), item('选区替换为空位', 'edit.gapBlock'), 'sep',
      item('提取选区为新比对', 'aln.extractBlock'), item('反向互补选区', 'seq.revcompBlock'),
    ]);
  }

  /* ------------------------------------------------------------ keyboard */

  private onKey(e: KeyboardEvent): void {
    const sel = this.sel;
    const n = this.nRows;
    if (!n) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const moveCursor = (dr: number, dc: number, extend: boolean) => {
      const cur = sel.cursor;
      const row = this.clampRow(cur.row + dr);
      const col = Math.max(0, Math.min(this.mode === 'edit' ? this.rowLen(row) : this.nCols - 1, cur.col + dc));
      if (extend && this.mode !== 'edit') {
        const a = this.anchor ?? { row: cur.row, col: cur.col };
        this.anchor = a;
        this.setSel({ rows: [], block: this.blockFrom(a, { row, col }), cursor: { row, col } });
      } else {
        if (this.mode !== 'edit') this.anchor = { row, col };
        this.setSel({ rows: sel.rows, block: this.mode === 'edit' ? null : { r0: row, r1: row, c0: col, c1: col + 1 }, cursor: { row, col } });
      }
      this.scrollTo(row, col);
    };
    const page = Math.max(1, Math.floor((this.scroller.clientHeight - this.rulerH - this.consH) / this.ch) - 1);
    const pageC = Math.max(1, Math.floor((this.scroller.clientWidth - this.nameW) / this.cw) - 1);
    switch (e.key) {
      case 'ArrowLeft': e.preventDefault(); moveCursor(0, ctrl ? -pageC : -1, e.shiftKey); return;
      case 'ArrowRight': e.preventDefault(); moveCursor(0, ctrl ? pageC : 1, e.shiftKey); return;
      case 'ArrowUp': e.preventDefault(); moveCursor(-1, 0, e.shiftKey); return;
      case 'ArrowDown': e.preventDefault(); moveCursor(1, 0, e.shiftKey); return;
      case 'PageUp': e.preventDefault(); moveCursor(-page, 0, e.shiftKey); return;
      case 'PageDown': e.preventDefault(); moveCursor(page, 0, e.shiftKey); return;
      case 'Home': e.preventDefault(); moveCursor(ctrl ? -n : 0, -this.nCols, e.shiftKey); return;
      case 'End': e.preventDefault(); moveCursor(ctrl ? n : 0, this.nCols, e.shiftKey); return;
      case 'Insert': e.preventDefault(); this.setInsert(!this.insert); return;
      case 'Escape': this.setSel({ rows: [], block: null, cursor: sel.cursor }); if (this.mode !== 'select') this.setMode('select'); return;
    }
    if (ctrl || e.altKey) return; // handled by global accelerators
    if (this.mode === 'edit') {
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); this.editDelete(e.key === 'Backspace'); return; }
      if (e.key.length === 1 && /[A-Za-z\-.*~? ]/.test(e.key)) { e.preventDefault(); this.editType(e.key === ' ' || e.key === '.' || e.key === '~' ? '-' : e.key); return; }
      return;
    }
    // select / slide mode
    if (e.key === ' ') { e.preventDefault(); void this.ctx.commands.run('edit.insertGap'); return; }
    if (e.key === 'Backspace') { e.preventDefault(); void this.ctx.commands.run('edit.deleteGapBefore'); return; }
    if (e.key === 'Delete') { e.preventDefault(); void this.ctx.commands.run(sel.rows.length && !sel.block ? 'edit.deleteSeqs' : 'edit.deleteBlock'); return; }
  }

  private commitRows(label: string, rows: string[], selection?: EditorSelection): void {
    const seqs = this.doc.sequences.map((s, i) => (rows[i] === s.residues ? s : { ...s, residues: rows[i]! }));
    this.ctx.store.applyEdit(this.docId, label, seqs, selection);
  }

  private editType(ch: string): void {
    const { row, col } = this.sel.cursor;
    const s = this.doc.sequences[row];
    if (!s) return;
    if (s.locked) { this.ctx.ui.toast('该序列已锁定', 'error'); return; }
    let r = s.residues;
    if (col > r.length) r = r + '-'.repeat(col - r.length);
    r = this.insert ? r.slice(0, col) + ch + r.slice(col) : r.slice(0, col) + ch + r.slice(col + 1);
    const rows = this.doc.sequences.map(x => x.residues);
    rows[row] = r;
    this.commitRows('输入', rows, { rows: [], block: null, cursor: { row, col: col + 1 } });
    this.scrollTo(row, col + 1);
  }

  private editDelete(back: boolean): void {
    const { row, col } = this.sel.cursor;
    const s = this.doc.sequences[row];
    if (!s || s.locked) return;
    const at = back ? col - 1 : col;
    if (at < 0 || at >= s.residues.length) return;
    const rows = this.doc.sequences.map(x => x.residues);
    rows[row] = s.residues.slice(0, at) + s.residues.slice(at + 1);
    this.commitRows('删除', rows, { rows: [], block: null, cursor: { row, col: back ? col - 1 : col } });
  }

  /** Insert gaps before the block (or caret) in the selected rows. Used by the edit.insertGap command. */
  insertGapAtSelection(count = 1): void {
    const sel = this.sel;
    const b = sel.block;
    const r0 = b ? b.r0 : sel.cursor.row, r1 = b ? b.r1 : sel.cursor.row, c = b ? b.c0 : sel.cursor.col;
    const rows = this.doc.sequences.map((s, i) => (i >= r0 && i <= r1 && !s.locked ? insertGaps(s.residues, c, count) : s.residues));
    this.commitRows('插入空位', rows, { rows: sel.rows, block: b ? { ...b, c0: b.c0 + count, c1: b.c1 + count } : null, cursor: { row: sel.cursor.row, col: sel.cursor.col + count } });
  }

  /* ------------------------------------------------------------ info / export */

  private updateInfo(): void {
    const doc = this.ctx.store.getDoc(this.docId);
    if (!doc) return;
    const sel = this.sel;
    const p = this.hover ?? sel.cursor;
    const s = doc.sequences[p.row];
    const parts: string[] = [];
    parts.push(`模式: ${this.mode === 'select' ? '选择' : this.mode === 'edit' ? (this.insert ? '编辑 · 插入' : '编辑 · 改写') : '滑动'}`);
    if (s) {
      const chr = s.residues[p.col] ?? '';
      let pos = 0;
      for (let i = 0; i <= p.col && i < s.residues.length; i++) if (!isGap(s.residues[i]!)) pos++;
      parts.push(`${this.hover ? '指针' : '光标'}: 第 ${p.row + 1} 行 ${s.name} · 列 ${p.col + 1}${chr && !isGap(chr) ? ` · 残基 ${chr}${pos}` : ''}`);
    }
    if (sel.block) parts.push(`选区: 行 ${sel.block.r0 + 1}–${sel.block.r1 + 1}, 列 ${sel.block.c0 + 1}–${sel.block.c1} (${sel.block.c1 - sel.block.c0} 列)`);
    else if (sel.rows.length) parts.push(`已选 ${sel.rows.length} 条序列`);
    this.info.textContent = parts.join('    ');
  }

  exportData(): ExportPayload {
    const doc = this.doc;
    return {
      defaultName: doc.title.replace(/\.[^.]*$/, ''),
      text: doc.sequences.map(s => `>${s.name}\n${s.residues}`).join('\n') + '\n',
      png: async () => {
        const blob: Blob = await new Promise((res, rej) => this.canvas.toBlob(b => (b ? res(b) : rej(new Error('PNG 导出失败'))), 'image/png'));
        return new Uint8Array(await blob.arrayBuffer());
      },
    };
  }
}
