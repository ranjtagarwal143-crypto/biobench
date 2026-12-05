/**
 * Shared helpers for menu commands.
 */
import type { Report, Sequence, SeqType } from '../../core/types.ts';
import type { TraceData } from '../../core/trace/trace.ts';
import { padRows } from '../../core/align/ops.ts';
import type { AlignmentDoc, AppContext, EditorSelection, ViewHandle } from '../contracts.ts';
import type { Kit } from '../ui/kit.ts';
import type { Tabs } from '../ui/workspace.ts';
import type { BioHost } from '../host.ts';
import type { AlignmentEditor } from '../editor/editor.ts';
import { docType } from '../editor/editor.ts';

export interface BioApp extends AppContext {
  kit: Kit;
  tabs: Tabs;
  bioHost: BioHost;
  traces: Map<string, TraceData>;
  editorOf(docId: string): AlignmentEditor | null;
  openView(title: string, kind: string, render: (el: HTMLElement) => ViewHandle, docId?: string): string;
  openReport(r: Report, docId?: string): string;
  savePrefs(): void;
  applyTheme(): void;
  clipboard: { seqs: Sequence[] } | null;
}

export class UserError extends Error {}

export function needDoc(ctx: AppContext): AlignmentDoc {
  const d = ctx.store.activeDoc();
  if (!d) throw new UserError('请先打开或切换到一个序列比对窗口');
  return d;
}

export function hasDoc(ctx: AppContext): boolean { return !!ctx.store.activeDoc(); }
export function hasSeqs(ctx: AppContext): boolean { return (ctx.store.activeDoc()?.sequences.length ?? 0) > 0; }

export function selection(ctx: AppContext): EditorSelection {
  const d = ctx.store.activeDoc();
  return d ? ctx.store.getSelection(d.id) : { rows: [], block: null, cursor: { row: 0, col: 0 } };
}

/** Rows to act on: title-selected rows, else block rows, else the caret row (or all when `allIfNone`). */
export function targetRows(ctx: AppContext, allIfNone = false): number[] {
  const d = needDoc(ctx);
  const s = selection(ctx);
  if (s.rows.length) return s.rows.slice();
  if (s.block) { const out: number[] = []; for (let r = s.block.r0; r <= s.block.r1; r++) out.push(r); return out; }
  if (allIfNone) return d.sequences.map((_, i) => i);
  return d.sequences.length ? [Math.min(s.cursor.row, d.sequences.length - 1)] : [];
}

/** Rows for whole-alignment analyses: selected rows when >= 2 are selected, else all. */
export function analysisRows(ctx: AppContext): number[] {
  const d = needDoc(ctx);
  const s = selection(ctx);
  if (s.rows.length >= 2) return s.rows.slice();
  return d.sequences.map((_, i) => i);
}

/** One sequence for single-sequence analyses, with the residues of the block if the block covers it. */
export function oneSequence(ctx: AppContext): { seq: Sequence; residues: string; region: string; row: number } {
  const d = needDoc(ctx);
  if (!d.sequences.length) throw new UserError('当前比对中没有序列');
  const s = selection(ctx);
  const row = s.rows[0] ?? s.block?.r0 ?? Math.min(s.cursor.row, d.sequences.length - 1);
  const seq = d.sequences[row]!;
  if (s.block && !s.rows.length && row >= s.block.r0 && row <= s.block.r1 && s.block.c1 - s.block.c0 < seq.residues.length) {
    return { seq, residues: seq.residues.slice(s.block.c0, s.block.c1), region: `（列 ${s.block.c0 + 1}–${s.block.c1}）`, row };
  }
  return { seq, residues: seq.residues, region: '', row };
}

export function typeOf(ctx: AppContext): SeqType { return docType(needDoc(ctx)); }

/** Apply a residue transform to target rows (or only the block columns when a block is selected). */
export function transformRows(ctx: AppContext, label: string, fn: (residues: string, seq: Sequence) => string, opts: { wholeRows?: boolean; retype?: (s: Sequence) => Partial<Sequence> } = {}): void {
  const d = needDoc(ctx);
  const s = selection(ctx);
  const rows = targetRows(ctx, true);
  const useBlock = !!s.block && !s.rows.length && !opts.wholeRows;
  let skipped = 0;
  const seqs = d.sequences.map((q, i) => {
    if (!rows.includes(i)) return q;
    if (q.locked) { skipped++; return q; }
    if (useBlock) {
      const b = s.block!;
      const mid = fn(q.residues.slice(b.c0, b.c1), q);
      return { ...q, residues: q.residues.slice(0, b.c0) + mid + q.residues.slice(b.c1) };
    }
    return { ...q, residues: fn(q.residues, q), ...(opts.retype ? opts.retype(q) : {}) };
  });
  ctx.store.applyEdit(d.id, label, seqs);
  if (skipped) ctx.ui.toast(`${skipped} 条已锁定的序列未修改`, 'info');
}

/** Replace all rows (same order) as one edit; keeps sequence metadata. */
export function setRows(ctx: AppContext, label: string, rows: string[], sel?: EditorSelection): void {
  const d = needDoc(ctx);
  const seqs = d.sequences.map((s, i) => (rows[i] === undefined || rows[i] === s.residues ? s : { ...s, residues: rows[i]! }));
  ctx.store.applyEdit(d.id, label, seqs, sel);
}

export function paddedRows(doc: AlignmentDoc): string[] { return padRows(doc.sequences.map(s => s.residues)); }

/** Run a worker function with a progress dialog. */
export async function work<T>(ctx: AppContext, title: string, fn: string, args: unknown[]): Promise<T> {
  const p = ctx.ui.progress(title, { cancellable: true });
  try {
    return await ctx.worker.call<T>(fn, args, { onProgress: (f, m) => p.update(f, m), signal: p.signal });
  } finally { p.close(); }
}

export function geneticCodeOptions(): Array<{ value: number; label: string }> {
  return CODE_LIST.map(([id, name]) => ({ value: id, label: `${id}. ${name}` }));
}

const CODE_LIST: Array<[number, string]> = [
  [1, '标准密码子'], [2, '脊椎动物线粒体'], [3, '酵母线粒体'], [4, '霉菌/原生动物线粒体, 支原体'], [5, '无脊椎动物线粒体'], [6, '纤毛虫核'],
  [9, '棘皮动物/扁形虫线粒体'], [10, 'Euplotid 核'], [11, '细菌、古菌和植物质体'], [12, '替代酵母核'], [13, '海鞘线粒体'], [14, '替代扁形虫线粒体'],
  [16, '绿藻线粒体'], [21, '吸虫线粒体'], [22, 'Scenedesmus 线粒体'], [23, 'Thraustochytrium 线粒体'], [24, 'Rhabdopleuridae 线粒体'],
  [25, 'SR1/Gracilibacteria'], [26, 'Pachysolen 核'], [27, 'Karyorelict 核'], [28, 'Condylostoma 核'], [29, 'Mesodinium 核'], [30, 'Peritrich 核'],
  [31, 'Blastocrithidia 核'], [33, 'Cephalodiscidae 线粒体'],
];
