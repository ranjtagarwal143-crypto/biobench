/**
 * File and Edit menu commands.
 */
import type { FormatId, Sequence } from '../../core/types.ts';
import { FORMATS, defaultExtension, fileFilters, formatInfo, parseBinary, parseText, writeSequences } from '../../core/io/formats.ts';
import { parseTrace } from '../../core/trace/trace.ts';
import { makeSequence, newId, reverseComplement } from '../../core/seq/alphabet.ts';
import { deleteRange, findInRow, gapRange, padRows } from '../../core/align/ops.ts';
import type { CommandDef, OpenedFile } from '../contracts.ts';
import { renderTrace } from '../views/graphics.ts';
import { type BioApp, UserError, hasDoc, hasSeqs, needDoc, paddedRows, selection, setRows, targetRows } from './util.ts';

/* ------------------------------------------------------------------ opening */

export function openParsed(app: BioApp, file: OpenedFile, into?: string): void {
  if (file.bytes) {
    const r = parseBinary(file.bytes, file.name);
    const trace = parseTrace(file.bytes, file.name);
    const seq = r.sequences[0]!;
    app.traces.set(seq.id, trace);
    if (into) appendSeqs(app, into, r.sequences);
    else app.openDocument({ title: file.name, sequences: r.sequences, filePath: undefined, format: 'fasta' });
    app.openView(`色谱图 ${trace.name}`, 'trace', el => renderTrace(trace, el, (bases, name) => app.openDocument({ title: `${name}.fasta`, sequences: [makeSequence({ name, residues: bases, type: 'DNA' })] })));
    if (file.path) void app.host.addRecent(file.path);
    return;
  }
  const r = parseText(file.text ?? '', { fileName: file.name });
  if (r.warnings.length) app.ui.toast(r.warnings.slice(0, 3).join('；') + (r.warnings.length > 3 ? ` …共 ${r.warnings.length} 条提示` : ''), 'info');
  if (into) appendSeqs(app, into, r.sequences);
  else {
    const canSave = formatInfo(r.format).canWrite;
    app.openDocument({ title: file.name, sequences: r.sequences, filePath: canSave ? file.path : undefined, format: r.format });
  }
  if (file.path) void app.host.addRecent(file.path);
  app.ui.toast(`已读取 ${r.sequences.length} 条序列（${formatInfo(r.format).label}）`, 'ok');
}

function appendSeqs(app: BioApp, docId: string, seqs: Sequence[]): void {
  const d = app.store.getDoc(docId)!;
  app.store.applyEdit(docId, '导入序列', [...d.sequences, ...seqs]);
}

export async function openFiles(app: BioApp, files: OpenedFile[], into?: string): Promise<void> {
  for (const f of files) {
    try { openParsed(app, f, into); } catch (e) { await app.ui.alert('无法打开文件', `${f.name}\n\n${(e as Error).message}`); }
  }
}

/* ------------------------------------------------------------------ saving */

async function chooseFormat(app: BioApp, current?: FormatId): Promise<FormatId | null> {
  const writable = FORMATS.filter(f => f.canWrite);
  const r = await app.ui.form('另存为', [{ key: 'fmt', label: '文件格式', type: 'select', value: current && writable.some(f => f.id === current) ? current : 'fasta', options: writable.map(f => ({ value: f.id, label: f.label })) }], { okLabel: '选择位置…' });
  return r ? (r.fmt as FormatId) : null;
}

export async function saveDoc(app: BioApp, docId: string, saveAs: boolean): Promise<boolean> {
  const d = app.store.getDoc(docId);
  if (!d) return false;
  let fmt = d.format && formatInfo(d.format).canWrite ? d.format : undefined;
  let path = d.filePath;
  if (saveAs || !path || !fmt) {
    const f = await chooseFormat(app, fmt);
    if (!f) return false;
    fmt = f;
    path = undefined;
  }
  const text = writeSequences(d.sequences, fmt, { title: d.title });
  const base = d.title.replace(/\.[^.]*$/, '') || 'untitled';
  const name = `${base}.${defaultExtension(fmt)}`;
  const info = formatInfo(fmt);
  const saved = await app.host.saveFile({ defaultName: name, filters: [{ name: info.label, extensions: info.extensions }, { name: '所有文件', extensions: ['*'] }], data: text, path, dialog: !path });
  if (!saved) return false;
  app.store.markSaved(docId, app.host.kind === 'desktop' ? saved : undefined, fmt);
  if (app.host.kind === 'desktop') void app.host.addRecent(saved);
  app.ui.toast(`已保存 ${saved.replace(/^.*[\\/]/, '')}`, 'ok');
  return true;
}

export const DEMO_FASTA = `>Demo_A example sequence (synthetic)
ATGGCTAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTTTCTGTCAGTGGAGAGGGTGAAGGTGATGCAACATACGGAAAACTTACCCTTAAATTTATTTGCACTACTGGAAAACTACCTGTTCCATGGCCAACACTTGTCACTACTTTCGGTTATGGTGTTCAATGCTTTGCGAGATACCCAGATCATATGAAACAGCATGACTTTTTCAAGAGTGCCATGCCCGAAGGTTATGTACAGGAAAGAACTATATTTTTCAAAGATGACGGGAACTACAAGACACGTGCTGAAGTCAAGTTTGAAGGTGATACCCTTGTTAATAGAATCGAGTTAAAAGGTATTGATTTTAAAGAAGATGGAAACATTCTTGGACACAAATTGGAATACAACTATAACTCACACAATGTATACATCATGGCAGACAAACAAAAGAATGGAATCAAAGTTAACTTCAAAATTAGACACAACATTGAAGATGGAAGCGTTCAACTAGCAGACCATTATCAACAAAATACTCCAATTGGCGATGGCCCTGTCCTTTTACCAGACAACCATTACCTGTCCACACAATCTGCCCTTTCGAAAGATCCCAACGAAAAGAGAGACCACATGGTCCTTCTTGAGTTTGTAACAGCTGCTGGGATTACACATGGCATGGATGAACTATACAAATAA
>Demo_B variant with substitutions (synthetic)
ATGGCTAGCAAAGGAGAAGAACTCTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTCTCTGTCAGTGGAGAGGGTGAAGGTGATGCTACATACGGAAAGCTTACCCTTAAATTTATTTGCACTACTGGAAAACTACCTGTTCCATGGCCAACACTTGTCACTACTCTGACCTATGGTGTTCAATGCTTTTCCCGTTATCCGGATCACATGAAACGGCATGACTTTTTCAAGAGTGCCATGCCCGAAGGTTATGTACAGGAACGCACTATATCTTTCAAAGATGACGGGAACTACAAGACGCGTGCTGAAGTCAAGTTTGAAGGTGATACCCTTGTTAATCGTATCGAGTTAAAAGGTATTGATTTTAAAGAAGATGGAAACATTCTCGGACACAAACTCGAGTACAACTATAACTCACACAATGTATACATCACGGCAGACAAACAAAAGAATGGAATCAAAGCTAACTTCAAAATTCGCCACAACATTGAAGATGGATCCGTTCAACTAGCAGACCATTATCAACAAAATACTCCAATTGGCGATGGCCCTGTCCTTTTACCAGACAACCATTACCTGTCGACACAATCTGTCCTTTCGAAAGATCCCAACGAAAAGCGTGACCACATGGTCCTTCTTGAGTTTGTAACTGCTGCTGGGATTACACATGGCATGGATGAGCTCTACAAATAA
>Demo_C shorter variant (synthetic)
ATGAGCAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTTTCTGTCCGTGGAGAGGGTGAAGGTGATGCAACATACGGAAAACTTACCCTTAAATTTATTTGCACTACTGGAAAACTACCTGTTCCATGGCCAACACTTGTCACTACTTTCGGTTATGGTGTTCAATGCTTTGCGAGATACCCAGATCATATGAAACAGCATGACTTTTTCAAGAGTGCCATGCCCGAAGGTTATGTACAGGAAAGAACTATATTTTTCAAAGATGACGGGAACTACAAGACACGTGCTGAAGTCAAGTTTGAAGGTGATACCCTTGTTAATAGAATCGAGTTAAAAGGTATTGATTTTAAAGAAGATGGAAACATTCTTGGACACAAATTGGAATACAACTATAACTCACACAATGTATACATCATGGCAGACAAACAAAAGAATGGAATCAAAGTTAACTTCAAAATTAGACACAACATTGAAGATGGAAGCGTTCAACTAGCAGACCATTATCAACAAAATACTCCAATTGGCGATGGCCCTGTCCTTTTACCAGACAACCATTACCTGTCCACACAATCTGCCCTTTCGAAAGATCCCAACGAAAAGAGAGACCACATGGTCCTTCTTGAGTTTGTAACAGCTGCTGGGATTACACATGGCATGGATGAACTATACAAATAA
>Demo_D divergent variant (synthetic)
ATGGTGAGCAAGGGCGAGGAGCTGTTCACCGGGGTGGTGCCCATCCTGGTCGAGCTGGACGGCGACGTAAACGGCCACAAGTTCAGCGTGTCCGGCGAGGGCGAGGGCGATGCCACCTACGGCAAGCTGACCCTGAAGTTCATCTGCACCACCGGCAAGCTGCCCGTGCCCTGGCCCACCCTCGTGACCACCCTGACCTACGGCGTGCAGTGCTTCAGCCGCTACCCCGACCACATGAAGCAGCACGACTTCTTCAAGTCCGCCATGCCCGAAGGCTACGTCCAGGAGCGCACCATCTTCTTCAAGGACGACGGCAACTACAAGACCCGCGCCGAGGTGAAGTTCGAGGGCGACACCCTGGTGAACCGCATCGAGCTGAAGGGCATCGACTTCAAGGAGGACGGCAACATCCTGGGGCACAAGCTGGAGTACAACTACAACAGCCACAACGTCTATATCATGGCCGACAAGCAGAAGAACGGCATCAAGGTGAACTTCAAGATCCGCCACAACATCGAGGACGGCAGCGTGCAGCTCGCCGACCACTACCAGCAGAACACCCCCATCGGCGACGGCCCCGTGCTGCTGCCCGACAACCACTACCTGAGCACCCAGTCCGCCCTGAGCAAAGACCCCAACGAGAAGCGCGATCACATGGTCCTGCTGGAGTTCGTGACCGCCGCCGGGATCACTCTCGGCATGGACGAGCTGTACAAGTAA
`;

/* ------------------------------------------------------------------ commands */

export function fileEditCommands(app: BioApp): CommandDef[] {
  const kit = app.ui;
  return [
    { id: 'file.new', label: '新建比对', accel: 'Ctrl+N', run: () => { app.openDocument({ title: `未命名-${++untitled}`, sequences: [] }); } },
    { id: 'file.open', label: '打开…', accel: 'Ctrl+O', run: async () => { const fs = await app.host.openFiles({ multiple: true, filters: fileFilters('open'), title: '打开序列文件' }); await openFiles(app, fs); } },
    { id: 'file.import', label: '导入到当前比对…', enabled: hasDoc, run: async () => { const d = needDoc(app); const fs = await app.host.openFiles({ multiple: true, filters: fileFilters('open'), title: '导入序列' }); await openFiles(app, fs, d.id); } },
    {
      id: 'file.newFromClipboard', label: '从剪贴板新建', run: async () => {
        const t = await navigator.clipboard.readText().catch(() => '');
        if (!t.trim()) throw new UserError('剪贴板中没有文本');
        await openFiles(app, [{ name: '剪贴板', size: t.length, text: t }]);
      },
    },
    {
      id: 'file.importText', label: '粘贴文本导入…', run: async () => {
        const r = await kit.form('粘贴序列文本', [{ key: 't', label: '任意支持的格式（FASTA、GenBank、Clustal、PHYLIP、纯序列…）', type: 'textarea', rows: 14 }], { width: 720 });
        if (!r || !String(r.t).trim()) return;
        await openFiles(app, [{ name: '粘贴的序列', size: String(r.t).length, text: String(r.t) }], app.store.activeDoc()?.id);
      },
    },
    { id: 'file.demo', label: '打开示例数据', run: () => openParsed(app, { name: '示例 GFP 变体.fasta', size: DEMO_FASTA.length, text: DEMO_FASTA }) },
    { id: 'file.save', label: '保存', accel: 'Ctrl+S', enabled: hasDoc, run: async () => { await saveDoc(app, needDoc(app).id, false); } },
    { id: 'file.saveAs', label: '另存为…', accel: 'Ctrl+Shift+S', enabled: hasDoc, run: async () => { await saveDoc(app, needDoc(app).id, true); } },
    {
      id: 'file.exportSelected', label: '导出所选序列…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const rows = targetRows(app, true);
        const seqs = rows.map(i => d.sequences[i]!);
        const r = await kit.form('导出所选序列', [
          { key: 'fmt', label: '格式', type: 'select', value: 'fasta', options: FORMATS.filter(f => f.canWrite).map(f => ({ value: f.id, label: f.label })) },
          { key: 'degap', label: '去除空位', type: 'checkbox', value: false },
        ]);
        if (!r) return;
        const out = r.degap ? seqs.map(s => ({ ...s, residues: s.residues.replace(/-/g, '') })) : seqs;
        const fmt = r.fmt as FormatId;
        await app.host.saveFile({ defaultName: `selection.${defaultExtension(fmt)}`, data: writeSequences(out, fmt), filters: [{ name: formatInfo(fmt).label, extensions: formatInfo(fmt).extensions }], dialog: true });
      },
    },
    {
      id: 'file.exportView', label: '导出当前视图（图片/文本）…', run: async () => {
        const v = app.workspace.activeView();
        const p = v?.exportData?.();
        if (!p) throw new UserError('当前窗口没有可导出的内容');
        const opts = [p.svg ? { value: 'svg', label: 'SVG 矢量图' } : null, p.png ? { value: 'png', label: 'PNG 图片' } : null, p.text ? { value: 'txt', label: '文本' } : null, p.csv ? { value: 'csv', label: 'CSV 表格' } : null].filter(Boolean) as Array<{ value: string; label: string }>;
        const r = await kit.form('导出', [{ key: 'k', label: '导出类型', type: 'radio', options: opts, value: opts[0]!.value }]);
        if (!r) return;
        const k = String(r.k);
        const data = k === 'svg' ? p.svg! : k === 'png' ? await p.png!() : k === 'csv' ? '﻿' + p.csv! : p.text!;
        const ext = k === 'txt' && p.text?.startsWith('(') ? 'nwk' : k;
        await app.host.saveFile({ defaultName: `${p.defaultName}.${ext}`, data, filters: [{ name: k.toUpperCase(), extensions: [ext] }], dialog: true });
      },
    },
    { id: 'file.print', label: '打印…', accel: 'Ctrl+P', run: () => app.host.print() },
    { id: 'file.pdf', label: '导出为 PDF…', run: async () => { const p = await app.host.printToPDF('BioBench'); if (p) kit.toast(`已保存 ${p}`, 'ok'); } },
    { id: 'file.close', label: '关闭窗口', accel: 'Ctrl+W', run: async () => { const id = app.workspace.activePaneId(); if (id) await app.tabs.requestClose(id); } },
    { id: 'file.exit', label: '退出', run: () => window.close() },

    { id: 'edit.undo', label: '撤销', accel: 'Ctrl+Z', enabled: c => !!c.store.activeDoc() && !!c.store.canUndo(c.store.activeDoc()!.id), run: () => { app.store.undo(needDoc(app).id); } },
    { id: 'edit.redo', label: '重做', accel: 'Ctrl+Y', enabled: c => !!c.store.activeDoc() && !!c.store.canRedo(c.store.activeDoc()!.id), run: () => { app.store.redo(needDoc(app).id); } },
    {
      id: 'edit.copy', label: '复制', accel: 'Ctrl+C', enabled: hasSeqs, run: async () => {
        const d = needDoc(app), s = selection(app);
        if (s.block && !s.rows.length) {
          const rows = paddedRows(d).slice(s.block.r0, s.block.r1 + 1).map(r => r.slice(s.block!.c0, s.block!.c1));
          await navigator.clipboard.writeText(rows.join('\n'));
          kit.toast(`已复制 ${rows.length}×${s.block.c1 - s.block.c0} 区块`, 'ok');
          return;
        }
        const seqs = targetRows(app).map(i => d.sequences[i]!);
        app.clipboard = { seqs };
        await navigator.clipboard.writeText(writeSequences(seqs, 'fasta'));
        kit.toast(`已复制 ${seqs.length} 条序列 (FASTA)`, 'ok');
      },
    },
    {
      id: 'edit.copyRevComp', label: '复制反向互补', enabled: hasSeqs, run: async () => {
        const d = needDoc(app), s = selection(app);
        const rows = s.block && !s.rows.length ? paddedRows(d).slice(s.block.r0, s.block.r1 + 1).map(r => r.slice(s.block!.c0, s.block!.c1)) : targetRows(app).map(i => d.sequences[i]!.residues);
        await navigator.clipboard.writeText(rows.map(r => reverseComplement(r)).join('\n'));
        kit.toast('已复制反向互补序列', 'ok');
      },
    },
    {
      id: 'edit.cut', label: '剪切', accel: 'Ctrl+X', enabled: hasSeqs, run: async () => {
        const s = selection(app);
        await app.commands.run('edit.copy');
        if (s.block && !s.rows.length) await app.commands.run('edit.deleteBlock');
        else await app.commands.run('edit.deleteSeqs');
      },
    },
    {
      id: 'edit.paste', label: '粘贴', accel: 'Ctrl+V', run: async () => {
        const t = await navigator.clipboard.readText().catch(() => '');
        const d = app.store.activeDoc();
        if (!d) { if (t.trim()) await openFiles(app, [{ name: '剪贴板', size: t.length, text: t }]); return; }
        const ed = app.editorOf(d.id);
        const s = selection(app);
        if (ed?.mode === 'edit' && t && !/^\s*[>#;]|^LOCUS|^CLUSTAL/i.test(t)) {
          const ins = t.replace(/[^A-Za-z\-*?]/g, '');
          const { row, col } = s.cursor;
          const q = d.sequences[row];
          if (!q || q.locked) return;
          const r = q.residues.slice(0, col) + ins + q.residues.slice(col);
          setRows(app, '粘贴', d.sequences.map((x, i) => (i === row ? r : x.residues)), { rows: [], block: null, cursor: { row, col: col + ins.length } });
          return;
        }
        let seqs: Sequence[];
        if (app.clipboard && t === writeSequences(app.clipboard.seqs, 'fasta')) seqs = app.clipboard.seqs.map(x => ({ ...x, id: newId() }));
        else if (t.trim()) seqs = parseText(t).sequences;
        else throw new UserError('剪贴板为空');
        const at = (s.rows.length ? Math.max(...s.rows) : s.cursor.row) + 1;
        const list = d.sequences.slice();
        list.splice(Math.min(at, list.length), 0, ...seqs);
        app.store.applyEdit(d.id, '粘贴序列', list, { rows: seqs.map((_, i) => Math.min(at, d.sequences.length) + i), block: null, cursor: { row: at, col: 0 } });
      },
    },
    { id: 'edit.selectAll', label: '全选序列', accel: 'Ctrl+A', enabled: hasSeqs, run: () => { const d = needDoc(app); app.store.setSelection(d.id, { ...selection(app), rows: d.sequences.map((_, i) => i), block: null }); } },
    { id: 'edit.selectNone', label: '取消选择', run: () => { const d = needDoc(app); app.store.setSelection(d.id, { ...selection(app), rows: [], block: null }); } },
    {
      id: 'edit.invertSelection', label: '反选序列', enabled: hasSeqs, run: () => {
        const d = needDoc(app), s = selection(app);
        app.store.setSelection(d.id, { ...s, rows: d.sequences.map((_, i) => i).filter(i => !s.rows.includes(i)), block: null });
      },
    },
    {
      id: 'edit.deleteSeqs', label: '删除所选序列', enabled: c => selection(c).rows.length > 0, run: async () => {
        const d = needDoc(app), s = selection(app);
        if (!s.rows.length) throw new UserError('请先点击序列名称选择要删除的序列');
        const del = new Set(s.rows);
        app.store.applyEdit(d.id, '删除序列', d.sequences.filter((_, i) => !del.has(i)), { rows: [], block: null, cursor: { row: Math.max(0, Math.min(...s.rows) - 1), col: 0 } });
      },
    },
    {
      id: 'edit.deleteBlock', label: '删除选区（右侧左移）', enabled: c => !!selection(c).block, run: () => {
        const d = needDoc(app), s = selection(app);
        const b = s.block!;
        setRows(app, '删除选区', d.sequences.map((q, i) => (i >= b.r0 && i <= b.r1 && !q.locked ? deleteRange(q.residues, b.c0, b.c1) : q.residues)), { rows: [], block: null, cursor: { row: b.r0, col: b.c0 } });
      },
    },
    {
      id: 'edit.gapBlock', label: '选区替换为空位', enabled: c => !!selection(c).block, run: () => {
        const d = needDoc(app), s = selection(app);
        const b = s.block!;
        setRows(app, '选区置为空位', d.sequences.map((q, i) => (i >= b.r0 && i <= b.r1 && !q.locked ? gapRange(q.residues, b.c0, b.c1) : q.residues)));
      },
    },
    { id: 'edit.insertGap', label: '插入空位', enabled: hasSeqs, run: () => { app.editorOf(needDoc(app).id)?.insertGapAtSelection(1); } },
    {
      id: 'edit.insertGaps', label: '插入多个空位…', enabled: hasSeqs, run: async () => {
        const r = await kit.form('插入空位', [{ key: 'n', label: '空位数', type: 'number', value: 10, min: 1 }]);
        if (r) app.editorOf(needDoc(app).id)?.insertGapAtSelection(Math.max(1, Number(r.n)));
      },
    },
    {
      id: 'edit.deleteGapBefore', label: '删除左侧空位', enabled: hasSeqs, run: () => {
        const d = needDoc(app), s = selection(app);
        const b = s.block;
        const r0 = b ? b.r0 : s.cursor.row, r1 = b ? b.r1 : s.cursor.row, c = (b ? b.c0 : s.cursor.col) - 1;
        if (c < 0) return;
        const rows = d.sequences.map(q => q.residues);
        for (let r = r0; r <= r1; r++) if (!d.sequences[r]!.locked && rows[r]![c] !== '-') { kit.toast('左侧不是空位', 'error'); return; }
        for (let r = r0; r <= r1; r++) if (!d.sequences[r]!.locked) rows[r] = deleteRange(rows[r]!, c, c + 1);
        setRows(app, '删除空位', rows, { rows: s.rows, block: b ? { ...b, c0: b.c0 - 1, c1: b.c1 - 1 } : null, cursor: { row: s.cursor.row, col: Math.max(0, s.cursor.col - 1) } });
      },
    },
    {
      id: 'edit.find', label: '查找…', accel: 'Ctrl+F', enabled: hasSeqs, run: async () => {
        const r = await kit.form('查找序列片段', [
          { key: 'p', label: '片段（忽略空位，不区分大小写）', type: 'text', value: lastFind },
          { key: 'all', label: '在所有序列中查找（否则仅所选序列）', type: 'checkbox', value: true },
        ]);
        if (!r) return;
        lastFind = String(r.p).trim();
        findAll = !!r.all;
        findNext(app, true);
      },
    },
    { id: 'edit.findNext', label: '查找下一个', accel: 'F3', enabled: hasSeqs, run: () => findNext(app, false) },
    {
      id: 'edit.goto', label: '转到位置…', accel: 'Ctrl+G', enabled: hasSeqs, run: async () => {
        const d = needDoc(app), s = selection(app);
        const r = await kit.form('转到', [{ key: 'row', label: '序列（行号）', type: 'number', value: s.cursor.row + 1, min: 1, max: d.sequences.length }, { key: 'col', label: '比对列', type: 'number', value: s.cursor.col + 1, min: 1 }]);
        if (!r) return;
        const row = Math.max(0, Math.min(d.sequences.length - 1, Number(r.row) - 1)), col = Math.max(0, Number(r.col) - 1);
        app.store.setSelection(d.id, { rows: [], block: { r0: row, r1: row, c0: col, c1: col + 1 }, cursor: { row, col } });
        app.editorOf(d.id)?.scrollTo(row, col);
      },
    },
    { id: 'mode.select', label: '选择模式', accel: 'F5', enabled: hasDoc, checked: c => (c.activeEditor()?.mode ?? '') === 'select', run: () => app.editorOf(needDoc(app).id)?.setMode('select') },
    { id: 'mode.edit', label: '编辑模式', accel: 'F6', enabled: hasDoc, checked: c => (c.activeEditor()?.mode ?? '') === 'edit', run: () => app.editorOf(needDoc(app).id)?.setMode('edit') },
    { id: 'mode.slide', label: '滑动模式', accel: 'F7', enabled: hasDoc, checked: c => (c.activeEditor()?.mode ?? '') === 'slide', run: () => app.editorOf(needDoc(app).id)?.setMode('slide') },
    { id: 'mode.insert', label: '插入/改写切换', enabled: hasDoc, checked: c => !!c.activeEditor()?.insert, run: () => { const e = app.editorOf(needDoc(app).id); e?.setInsert(!e.insert); } },
  ];
}

let untitled = 0;
let lastFind = '';
let findAll = true;

function findNext(app: BioApp, fromStart: boolean): void {
  if (!lastFind) { void app.commands.run('edit.find'); return; }
  const d = needDoc(app), s = selection(app);
  const rows = findAll || !s.rows.length ? d.sequences.map((_, i) => i) : s.rows;
  const startRow = fromStart ? rows[0]! : s.cursor.row;
  const startCol = fromStart ? 0 : (s.block ? s.block.c0 + 1 : s.cursor.col + 1);
  const order = [...rows.filter(r => r >= startRow), ...rows.filter(r => r < startRow)];
  for (let k = 0; k < order.length; k++) {
    const r = order[k]!;
    const hit = findInRow(d.sequences[r]!.residues, lastFind, k === 0 ? startCol : 0);
    if (hit) {
      app.store.setSelection(d.id, { rows: [], block: { r0: r, r1: r, c0: hit.c0, c1: hit.c1 }, cursor: { row: r, col: hit.c0 } });
      app.editorOf(d.id)?.scrollTo(r, hit.c0);
      return;
    }
  }
  app.ui.toast(`未找到 “${lastFind}”`, 'info');
}

export { padRows };
