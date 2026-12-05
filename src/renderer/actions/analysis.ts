/**
 * Sequence, Alignment, Phylogeny, RNA and Web menu commands.
 */
import type { Sequence, TreeNode } from '../../core/types.ts';
import { complement, isNucleotide, makeSequence, reverse, reverseComplement, toDNA, toRNA, ungap } from '../../core/seq/alphabet.ts';
import { backTranslateAA, FRAMES, type FrameId, translate } from '../../core/seq/genetic-code.ts';
import { MATRIX_INFO, matrixNames } from '../../core/align/matrices.ts';
import type { MsaResult } from '../../core/align/msa.ts';
import type { PairwiseResult } from '../../core/align/pairwise.ts';
import { backTranslateAlignment, conservedRegions, consensus, positionalSummary, translateAlignment } from '../../core/align/columns.ts';
import { removeGapOnlyColumns, removeGappedColumns, trimEnds, padRows } from '../../core/align/ops.ts';
import { nucleotideStats, proteinStats } from '../../core/analysis/composition.ts';
import { codonUsage, codonUsageReport, translationReport } from '../../core/analysis/codon.ts';
import { type Orf, orfTable } from '../../core/analysis/orf.ts';
import { searchMotif } from '../../core/analysis/motif.ts';
import type { DotPlotResult } from '../../core/analysis/dotplot.ts';
import { digest, ENZYMES, findSites, restrictionReport, siteWithCut } from '../../core/analysis/restriction.ts';
import { oligoReport } from '../../core/analysis/primer.ts';
import { HYDROPATHY_SCALES, hydropathyProfile } from '../../core/analysis/protein.ts';
import { covariation, type RnaFold } from '../../core/analysis/rna.ts';
import { DNA_MODELS, PROTEIN_MODELS } from '../../core/phylo/distance.ts';
import { majorityConsensus, parseNewick } from '../../core/phylo/tree.ts';
import { layoutPlasmid } from '../../core/plasmid/layout.ts';
import { BLAST_DATABASES, blastReport, entrezFetch, entrezSearch, entrezSummary, localBlastArgs, parseBlastXml, pollBlast, submitBlast, type BlastProgram } from '../../core/web/ncbi.ts';
import { parseText } from '../../core/io/formats.ts';
import { renderTrace, renderDotPlot, renderPlasmid, renderRna } from '../views/graphics.ts';
import { renderTreeView } from '../views/tree.ts';
import type { CommandDef } from '../contracts.ts';
import { docType } from '../editor/editor.ts';
import { type BioApp, UserError, analysisRows, geneticCodeOptions, hasDoc, hasSeqs, needDoc, oneSequence, paddedRows, selection, setRows, targetRows, transformRows, typeOf, work } from './util.ts';

const isNuc = (app: BioApp) => isNucleotide(typeOf(app));

export function analysisCommands(app: BioApp): CommandDef[] {
  const kit = app.ui;
  const code = () => Number(app.store.prefs.geneticCode ?? 1);
  const needNuc = () => { if (!isNuc(app)) throw new UserError('此功能需要核酸序列'); };
  const needProt = () => { if (isNuc(app)) throw new UserError('此功能需要蛋白质序列'); };
  /**
   * Open the transformed copies of the target sequences in a new, unsaved window (the source is unchanged).
   * With a residue block selected (and no whole rows), only the block's columns are used.
   */
  const deriveWindow = (label: string, suffix: string, fn: (residues: string) => string) => {
    const d = needDoc(app), s = selection(app);
    const rows = targetRows(app, true);
    const b = s.block && !s.rows.length ? s.block : null;
    const region = b ? ` 列 ${b.c0 + 1}-${b.c1}` : '';
    const seqs = rows.map(i => {
      const q = d.sequences[i]!;
      const src = b ? q.residues.slice(b.c0, b.c1) : q.residues;
      const meta = { ...(q.meta ?? {}) };
      delete meta.trace; delete meta.__nt; delete meta.__type;
      return makeSequence({ name: `${q.name}_${suffix}`, description: `${q.description} [${label}${region}]`.trim(), residues: fn(src), type: q.type, meta });
    });
    app.openDocument({ title: `${d.title.replace(/\.[^.]*$/, '')}_${suffix}`, sequences: seqs, dirty: true });
    kit.toast(`已在新窗口打开 ${seqs.length} 条${label}序列，可用 “文件 › 保存 / 另存为” 导出`, 'ok');
  };

  const seqCmds: CommandDef[] = [
    {
      id: 'seq.new', label: '新建序列…', enabled: hasDoc, run: async () => {
        const d = needDoc(app);
        const r = await kit.form('新建序列', [
          { key: 'name', label: '名称', type: 'text', value: `seq${d.sequences.length + 1}` },
          { key: 'desc', label: '描述（可选）', type: 'text', value: '' },
          { key: 'res', label: '序列', type: 'textarea', rows: 8, value: '' },
        ], { width: 620 });
        if (!r) return;
        const s = makeSequence({ name: String(r.name), description: String(r.desc), residues: String(r.res).replace(/[^A-Za-z\-*?.~]/g, '').replace(/[.~]/g, '-') });
        app.store.applyEdit(d.id, '新建序列', [...d.sequences, s], { rows: [d.sequences.length], block: null, cursor: { row: d.sequences.length, col: 0 } });
      },
    },
    {
      id: 'seq.rename', label: '重命名…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const row = targetRows(app)[0]!;
        const s = d.sequences[row]!;
        const r = await kit.form('序列名称与描述', [{ key: 'name', label: '名称', type: 'text', value: s.name }, { key: 'desc', label: '描述', type: 'text', value: s.description }]);
        if (!r) return;
        app.store.applyEdit(d.id, '重命名', d.sequences.map((q, i) => (i === row ? { ...q, name: String(r.name).trim().replace(/\s+/g, '_') || q.name, description: String(r.desc) } : q)));
      },
    },
    {
      id: 'seq.info', label: '序列信息', enabled: hasSeqs, run: () => {
        const { seq } = oneSequence(app);
        const res = ungap(seq.residues);
        const lines = [`名称: ${seq.name}`, `描述: ${seq.description || '—'}`, `类型: ${seq.type}`, `长度: ${res.length}（含空位 ${seq.residues.length}）`, `特征数: ${seq.features.length}`, ...Object.entries(seq.meta ?? {}).map(([k, v]) => `${k}: ${v}`), ''];
        for (const f of seq.features) lines.push(`${f.key.padEnd(14)} ${f.location.start + 1}..${f.location.end}${f.location.strand === -1 ? ' (互补链)' : ''}  ${f.qualifiers.map(q => `/${q.key}=${q.value}`).join(' ').slice(0, 160)}`);
        app.openReport({ kind: 'text', title: `序列信息 — ${seq.name}`, text: lines.join('\n') }, needDoc(app).id);
      },
    },
    { id: 'seq.revcomp', label: '反向互补 → 新窗口', enabled: hasSeqs, run: () => { needNuc(); deriveWindow('反向互补', 'revcomp', reverseComplement); } },
    { id: 'seq.reverse', label: '反向（不互补）→ 新窗口', enabled: hasSeqs, run: () => deriveWindow('反向', 'rev', reverse) },
    { id: 'seq.complement', label: '互补（不反向）→ 新窗口', enabled: hasSeqs, run: () => { needNuc(); deriveWindow('互补', 'comp', complement); } },
    { id: 'seq.revcompInPlace', label: '反向互补（原位替换）', enabled: hasSeqs, run: () => { needNuc(); transformRows(app, '反向互补', reverseComplement); } },
    { id: 'seq.revcompBlock', label: '反向互补选区（原位）', enabled: c => !!selection(c).block, run: () => { needNuc(); transformRows(app, '反向互补', reverseComplement); } },
    { id: 'seq.toRNA', label: 'DNA → RNA', enabled: hasSeqs, run: () => transformRows(app, 'DNA→RNA', toRNA, { retype: () => ({ type: 'RNA' }) }) },
    { id: 'seq.toDNA', label: 'RNA → DNA', enabled: hasSeqs, run: () => transformRows(app, 'RNA→DNA', toDNA, { retype: () => ({ type: 'DNA' }) }) },
    { id: 'seq.upper', label: '转为大写', enabled: hasSeqs, run: () => transformRows(app, '大写', s => s.toUpperCase()) },
    { id: 'seq.lower', label: '转为小写', enabled: hasSeqs, run: () => transformRows(app, '小写', s => s.toLowerCase()) },
    { id: 'seq.degap', label: '去除空位', accel: 'Ctrl+Space', enabled: hasSeqs, run: () => transformRows(app, '去除空位', s => s.replace(/-/g, ''), { wholeRows: true }) },
    {
      id: 'seq.toggleLock', label: '锁定 / 解锁', enabled: hasSeqs, run: () => {
        const d = needDoc(app), rows = targetRows(app);
        app.store.applyEdit(d.id, '锁定', d.sequences.map((q, i) => (rows.includes(i) ? { ...q, locked: !q.locked } : q)));
      },
    },
    { id: 'seq.moveUp', label: '上移', accel: 'Alt+ArrowUp', enabled: hasSeqs, run: () => moveRows(app, -1) },
    { id: 'seq.moveDown', label: '下移', accel: 'Alt+ArrowDown', enabled: hasSeqs, run: () => moveRows(app, 1) },
    {
      id: 'seq.sortName', label: '按名称排序', enabled: hasSeqs, run: () => {
        const d = needDoc(app);
        app.store.applyEdit(d.id, '排序', d.sequences.slice().sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true })));
      },
    },
    {
      id: 'seq.translate', label: '翻译为蛋白（新窗口）…', enabled: hasSeqs, run: async () => {
        needNuc();
        const d = needDoc(app);
        const r = await kit.form('翻译', [
          { key: 'frame', label: '阅读框', type: 'select', value: '+1', options: FRAMES.map(f => ({ value: f, label: f })) },
          { key: 'code', label: '遗传密码', type: 'select', value: code(), options: geneticCodeOptions() },
          { key: 'toStop', label: '翻译到第一个终止密码子为止', type: 'checkbox', value: false },
        ]);
        if (!r) return;
        const rows = targetRows(app, true);
        const seqs = rows.map(i => d.sequences[i]!).map(s => {
          const fr = r.frame as FrameId;
          const nt = fr.startsWith('-') ? reverseComplement(ungap(s.residues)) : ungap(s.residues);
          const prot = translate(nt, { code: Number(r.code), frame: Math.abs(parseInt(fr, 10)) - 1, toStop: !!r.toStop });
          return makeSequence({ name: s.name, description: `${s.description} [翻译 ${fr}]`.trim(), residues: prot, type: 'PROTEIN' });
        });
        app.openDocument({ title: `${d.title.replace(/\.[^.]*$/, '')}_翻译`, sequences: seqs, dirty: true });
      },
    },
    {
      id: 'seq.backTranslate', label: '反向翻译为 DNA（新窗口）', enabled: hasSeqs, run: () => {
        needProt();
        const d = needDoc(app);
        const seqs = targetRows(app, true).map(i => d.sequences[i]!).map(s => makeSequence({ name: s.name, description: '反向翻译（每个氨基酸取第一个密码子）', residues: ungap(s.residues).split('').map(a => backTranslateAA(a, code())).join(''), type: 'DNA' }));
        app.openDocument({ title: `${d.title.replace(/\.[^.]*$/, '')}_反向翻译`, sequences: seqs, dirty: true });
      },
    },
    {
      id: 'seq.composition', label: '组成与分子量', enabled: hasSeqs, run: () => {
        const { seq, residues, region } = oneSequence(app);
        const nuc = seq.type !== 'PROTEIN';
        const rep = nuc ? nucleotideStats(residues, seq.name + region) : proteinStats(residues, seq.name + region);
        app.openReport(rep, needDoc(app).id);
      },
    },
    {
      id: 'seq.translationReport', label: '格式化翻译报告…', enabled: hasSeqs, run: async () => {
        needNuc();
        const { seq, residues, region } = oneSequence(app);
        const r = await kit.form('格式化翻译', [
          { key: 'frames', label: '阅读框', type: 'select', value: 'f3', options: [{ value: 'f1', label: '+1' }, { value: 'f3', label: '+1 +2 +3' }, { value: 'f6', label: '全部六个阅读框' }] },
          { key: 'code', label: '遗传密码', type: 'select', value: code(), options: geneticCodeOptions() },
          { key: 'three', label: '三字母氨基酸代码', type: 'checkbox', value: false },
        ]);
        if (!r) return;
        const frames: FrameId[] = r.frames === 'f1' ? ['+1'] : r.frames === 'f3' ? ['+1', '+2', '+3'] : [...FRAMES];
        app.openReport(translationReport(residues, seq.name + region, { code: Number(r.code), frames, threeLetter: !!r.three }), needDoc(app).id);
      },
    },
    {
      id: 'seq.codonUsage', label: '密码子使用…', enabled: hasSeqs, run: async () => {
        needNuc();
        const d = needDoc(app);
        const r = await kit.form('密码子使用', [
          { key: 'scope', label: '范围', type: 'radio', value: 'one', options: [{ value: 'one', label: '当前序列/选区' }, { value: 'all', label: '所选/全部序列合并' }] },
          { key: 'frame', label: '起始阅读框', type: 'select', value: 0, options: [{ value: 0, label: '+1' }, { value: 1, label: '+2' }, { value: 2, label: '+3' }] },
          { key: 'code', label: '遗传密码', type: 'select', value: code(), options: geneticCodeOptions() },
        ]);
        if (!r) return;
        if (r.scope === 'one') {
          const { seq, residues, region } = oneSequence(app);
          app.openReport(codonUsageReport(codonUsage(residues, { code: Number(r.code), frame: Number(r.frame) }), seq.name + region, Number(r.code)), d.id);
        } else {
          const rows = targetRows(app, true);
          // concatenate in-frame coding sequences, then count
          const all = rows.map(i => ungap(d.sequences[i]!.residues).slice(Number(r.frame))).map(x => x.slice(0, x.length - (x.length % 3))).join('');
          app.openReport(codonUsageReport(codonUsage(all, { code: Number(r.code) }), `${rows.length} 条序列合并`, Number(r.code)), d.id);
        }
      },
    },
    {
      id: 'seq.orf', label: '查找 ORF…', enabled: hasSeqs, run: async () => {
        needNuc();
        const { seq, residues } = oneSequence(app);
        const r = await kit.form('查找开放阅读框', [
          { key: 'min', label: '最小长度（氨基酸）', type: 'number', value: Number(app.store.prefs.orfMinAA ?? 100), min: 1 },
          { key: 'start', label: '起始密码子', type: 'select', value: String(app.store.prefs.orfStart ?? 'atg'), options: [{ value: 'atg', label: '仅 ATG' }, { value: 'alternative', label: 'ATG 及替代起始密码子' }, { value: 'any', label: '任意（终止到终止）' }] },
          { key: 'strands', label: '链', type: 'select', value: 'both', options: [{ value: 'both', label: '双链' }, { value: 'forward', label: '正链' }, { value: 'reverse', label: '负链' }] },
          { key: 'partial', label: '包括没有终止密码子的 ORF', type: 'checkbox', value: false },
          { key: 'code', label: '遗传密码', type: 'select', value: code(), options: geneticCodeOptions() },
        ]);
        if (!r) return;
        app.store.setPrefs({ orfMinAA: Number(r.min), orfStart: String(r.start) });
        app.savePrefs();
        const orfs = await work<Orf[]>(app, '查找 ORF', 'findOrfs', [ungap(residues), { minAA: Number(r.min), start: r.start, strands: r.strands, partial: !!r.partial, code: Number(r.code) }]);
        if (!orfs.length) { kit.toast('没有找到符合条件的 ORF', 'info'); return; }
        app.openReport(orfTable(orfs, seq.name), needDoc(app).id);
        const go = await kit.confirm('ORF', `找到 ${orfs.length} 个 ORF。是否将最长的 ${Math.min(orfs.length, 20)} 个翻译结果打开为新的蛋白窗口？`, { okLabel: '打开', cancelLabel: '不用' });
        if (go) app.openDocument({ title: `${seq.name}_ORF`, sequences: orfs.slice(0, 20).map((o, i) => makeSequence({ name: `${seq.name}_orf${i + 1}`, description: `${o.frame} ${o.strand === 1 ? o.start + 1 : o.end}..${o.strand === 1 ? o.end : o.start + 1} ${o.aaLength} aa`, residues: o.protein, type: 'PROTEIN' })), dirty: true });
      },
    },
    {
      id: 'seq.restriction', label: '限制性酶切图谱…', enabled: hasSeqs, run: async () => {
        needNuc();
        const { seq, residues } = oneSequence(app);
        const docId = needDoc(app).id;
        const r = await kit.form('限制性酶切分析', [
          { key: 'set', label: '酶', type: 'select', value: 'all', options: [{ value: 'all', label: `全部商品化酶（${ENZYMES.length}）` }, { value: 'six', label: '≥6 bp 识别位点' }, { value: 'common', label: '常用克隆酶' }, { value: 'custom', label: '自定义列表' }] },
          { key: 'custom', label: '酶名（逗号分隔）', type: 'text', value: 'EcoRI, BamHI, HindIII, XhoI, NotI', showIf: { key: 'set', equals: 'custom' } },
          { key: 'min', label: '最少切点数', type: 'number', value: 1, min: 0 },
          { key: 'max', label: '最多切点数', type: 'number', value: 3, min: 0 },
          { key: 'circular', label: '环状分子', type: 'checkbox', value: seq.meta?.topology === 'circular' },
          { key: 'map', label: '包含序列图', type: 'checkbox', value: true },
          { key: 'plasmid', label: '同时绘制质粒/线性图谱', type: 'checkbox', value: true },
        ]);
        if (!r) return;
        const common = ['EcoRI', 'BamHI', 'HindIII', 'XhoI', 'NotI', 'XbaI', 'SalI', 'PstI', 'KpnI', 'SacI', 'NcoI', 'NdeI', 'SpeI', 'BglII', 'EcoRV', 'SmaI', 'NheI', 'ApaI', 'ClaI', 'MluI'];
        const names = String(r.custom).split(/[\s,;]+/).filter(Boolean).map(x => x.toLowerCase());
        const enz = r.set === 'six' ? ENZYMES.filter(e => e.site.replace(/N/g, '').length >= 6) : r.set === 'common' ? ENZYMES.filter(e => common.includes(e.name)) : r.set === 'custom' ? ENZYMES.filter(e => names.includes(e.name.toLowerCase())) : ENZYMES;
        if (!enz.length) throw new UserError('没有匹配的酶');
        const res = findSites(residues, enz, { circular: !!r.circular });
        app.openReport(restrictionReport(res, residues, seq.name, { minCuts: Number(r.min), maxCuts: Number(r.max) || 1e9, showSequence: !!r.map, enzymes: enz }), docId);
        if (r.plasmid) {
          const sites = res.sites.filter(s => { const n = res.byEnzyme[s.enzyme]!.length; return n >= Number(r.min) && n <= (Number(r.max) || 1e9); });
          const lay = layoutPlasmid({ name: seq.name, length: res.length, features: seq.features, sites, circular: !!r.circular });
          app.openView(`图谱 ${seq.name}`, 'plasmid', el => renderPlasmid(lay, el), docId);
        }
      },
    },
    {
      id: 'seq.digest', label: '虚拟酶切（片段）…', enabled: hasSeqs, run: async () => {
        needNuc();
        const { seq, residues } = oneSequence(app);
        const r = await kit.form('虚拟酶切', [{ key: 'enz', label: '酶（逗号分隔）', type: 'text', value: 'EcoRI, BamHI' }, { key: 'circular', label: '环状分子', type: 'checkbox', value: seq.meta?.topology === 'circular' }]);
        if (!r) return;
        const names = String(r.enz).split(/[\s,;]+/).filter(Boolean);
        const enz = ENZYMES.filter(e => names.some(n => n.toLowerCase() === e.name.toLowerCase()));
        if (!enz.length) throw new UserError('没有识别的酶名');
        const res = findSites(residues, enz, { circular: !!r.circular });
        const frags = digest(res, enz.map(e => e.name), residues);
        app.openReport({ kind: 'table', title: `酶切片段 — ${seq.name} (${enz.map(e => e.name).join(' + ')})`, columns: ['#', '长度 (bp)', '起始', '终止', '左端', '右端'], rows: frags.map((f, i) => [i + 1, f.length, f.start + 1, f.end, f.left, f.right]), note: enz.map(e => `${e.name}: ${siteWithCut(e)}`).join('   ') }, needDoc(app).id);
      },
    },
    {
      id: 'seq.enzymes', label: '限制酶列表', run: () => {
        app.openReport({ kind: 'table', title: '限制性内切酶数据库', columns: ['酶', '识别位点', '长度', '末端', '同裂酶', '供应商'], rows: ENZYMES.map(e => [e.name, siteWithCut(e), e.site.length, e.overhang === 0 ? '平端' : e.overhang > 0 ? `5′ 突出 ${e.overhang}` : `3′ 突出 ${-e.overhang}`, e.isoschizomers ?? '', e.suppliers]), note: '数据来自 REBASE（商品化 II 型酶，节选）' });
      },
    },
    {
      id: 'seq.oligo', label: '引物 / 寡核苷酸计算器…', run: async () => {
        let initial = '';
        try { const s = selection(app); if (hasSeqs(app) && s.block && s.block.c1 - s.block.c0 <= 120) initial = oneSequence(app).residues.replace(/-/g, ''); } catch { /* no doc */ }
        const r = await kit.form('寡核苷酸性质', [
          { key: 'seq', label: "序列 (5'→3')", type: 'textarea', rows: 3, value: initial || 'AGCGGATAACAATTTCACACAGGA' },
          { key: 'na', label: 'Na⁺ (mM)', type: 'number', value: 50 },
          { key: 'mg', label: 'Mg²⁺ (mM)', type: 'number', value: 0 },
          { key: 'dntp', label: 'dNTP (mM)', type: 'number', value: 0 },
          { key: 'conc', label: '寡核苷酸浓度 (nM)', type: 'number', value: 250 },
        ]);
        if (!r) return;
        const s = String(r.seq).replace(/[^A-Za-z]/g, '');
        if (!s) throw new UserError('请输入序列');
        app.openReport({ kind: 'text', title: `寡核苷酸 — ${s.slice(0, 20)}${s.length > 20 ? '…' : ''}`, text: oligoReport('oligo', s, { naMM: Number(r.na), mgMM: Number(r.mg), dntpMM: Number(r.dntp), oligoNM: Number(r.conc) }) });
      },
    },
    {
      id: 'seq.hydropathy', label: '疏水性分布图…', enabled: hasSeqs, run: async () => {
        needProt();
        const { seq, residues } = oneSequence(app);
        const r = await kit.form('疏水性分布', [
          { key: 'scale', label: '标度', type: 'select', value: 'kd', options: Object.entries(HYDROPATHY_SCALES).map(([k, v]) => ({ value: k, label: v.name })) },
          { key: 'win', label: '窗口大小', type: 'number', value: 9, min: 1, max: 51 },
        ]);
        if (!r) return;
        app.openReport(hydropathyProfile(ungap(residues), String(r.scale), Number(r.win)), needDoc(app).id);
      },
    },
    {
      id: 'seq.motif', label: '基序 / 模式搜索…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const nuc = isNuc(app);
        const r = await kit.form('基序搜索', [
          { key: 'pat', label: nuc ? '模式（IUPAC，如 GAATTC、TATAWAW）' : '模式（PROSITE 如 C-x(2,4)-C，或通配符/正则）', type: 'text', value: nuc ? 'TATAWAW' : 'N-{P}-[ST]-{P}' },
          { key: 'mode', label: '语法', type: 'select', value: nuc ? 'iupac' : 'prosite', options: [{ value: 'iupac', label: 'IUPAC 核酸' }, { value: 'prosite', label: 'PROSITE' }, { value: 'wildcard', label: '通配符（* [ABC] {ABC}）' }, { value: 'regex', label: '正则表达式' }] },
          { key: 'mm', label: '允许错配（仅 IUPAC）', type: 'number', value: 0, min: 0, max: 10 },
          { key: 'both', label: '搜索双链', type: 'checkbox', value: nuc },
        ]);
        if (!r) return;
        const rowsIdx = targetRows(app, true);
        const out: Array<Array<string | number>> = [];
        for (const i of rowsIdx) {
          const s = d.sequences[i]!;
          const res = ungap(s.residues);
          for (const hh of searchMotif(res, String(r.pat), { type: s.type, mode: r.mode as 'iupac', mismatches: Number(r.mm), bothStrands: !!r.both })) out.push([s.name, hh.start + 1, hh.end, hh.strand === 1 ? '+' : '-', hh.matched, hh.mismatches]);
        }
        app.openReport({ kind: 'table', title: `基序搜索: ${r.pat}`, columns: ['序列', '起始', '终止', '链', '匹配', '错配'], rows: out, note: `${out.length} 个匹配；坐标为去空位序列中的 1-based 位置` }, d.id);
      },
    },
    {
      id: 'seq.dotplot', label: '点图…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const rows = targetRows(app, true);
        const opts = d.sequences.map((s, i) => ({ value: i, label: `${i + 1}. ${s.name}` }));
        const nuc = isNuc(app);
        const r = await kit.form('点图', [
          { key: 'a', label: '序列 1（纵轴）', type: 'select', value: rows[0] ?? 0, options: opts },
          { key: 'b', label: '序列 2（横轴）', type: 'select', value: rows[1] ?? rows[0] ?? 0, options: opts },
          { key: 'win', label: '窗口', type: 'number', value: nuc ? 11 : 3, min: 1 },
          { key: 'str', label: nuc ? '严格度（窗口内相同碱基数）' : '严格度（窗口内矩阵得分）', type: 'number', value: nuc ? 9 : 15 },
          ...(nuc ? [] : [{ key: 'mat', label: '打分矩阵', type: 'select' as const, value: 'BLOSUM62', options: matrixNames('protein').map(m => ({ value: m, label: m })) }]),
        ]);
        if (!r) return;
        const A = d.sequences[Number(r.a)]!, B = d.sequences[Number(r.b)]!;
        const res = await work<DotPlotResult>(app, '计算点图', 'dotPlot', [A.residues, B.residues, { window: Number(r.win), stringency: Number(r.str), type: A.type, matrix: nuc ? undefined : String(r.mat) }]);
        app.openView(`点图 ${A.name}×${B.name}`, 'dotplot', el => renderDotPlot(res, A.name, B.name, el), d.id);
      },
    },
    {
      id: 'seq.pairwise', label: '双序列比对…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const rows = targetRows(app, true);
        const opts = d.sequences.map((s, i) => ({ value: i, label: `${i + 1}. ${s.name}` }));
        const nuc = isNuc(app);
        const mats = matrixNames(nuc ? 'dna' : 'protein');
        const def = nuc ? 'NUC44' : 'BLOSUM62';
        const r = await kit.form('双序列比对', [
          { key: 'a', label: '序列 A', type: 'select', value: rows[0] ?? 0, options: opts },
          { key: 'b', label: '序列 B', type: 'select', value: rows[1] ?? (rows[0] === 0 ? 1 : 0), options: opts },
          { key: 'mode', label: '算法', type: 'select', value: 'global', options: [{ value: 'global', label: '全局 (Needleman-Wunsch)' }, { value: 'local', label: '局部 (Smith-Waterman)' }, { value: 'semiglobal', label: '末端空位免罚 (重叠)' }] },
          { key: 'mat', label: '打分矩阵', type: 'select', value: mats.includes(def) ? def : mats[0], options: mats.map(m => ({ value: m, label: m })) },
          { key: 'go', label: '空位开启罚分', type: 'number', value: MATRIX_INFO[mats.includes(def) ? def : mats[0]!]?.gapOpen ?? 10, step: 0.5, min: 0 },
          { key: 'ge', label: '空位延伸罚分', type: 'number', value: MATRIX_INFO[mats.includes(def) ? def : mats[0]!]?.gapExtend ?? 0.5, step: 0.1, min: 0 },
          { key: 'open', label: '将比对结果打开为新比对窗口', type: 'checkbox', value: true },
        ]);
        if (!r) return;
        const A = d.sequences[Number(r.a)]!, B = d.sequences[Number(r.b)]!;
        const popts = { mode: r.mode, matrix: String(r.mat), gapOpen: Number(r.go), gapExtend: Number(r.ge) };
        const res = await work<{ result: PairwiseResult; report: string }>(app, '双序列比对', 'alignPair', [ungap(A.residues), ungap(B.residues), popts, [A.name, B.name]]);
        app.openReport({ kind: 'text', title: `双序列比对 ${A.name} vs ${B.name}`, text: res.report }, d.id);
        if (r.open) app.openDocument({ title: `${A.name}_vs_${B.name}`, sequences: [{ ...A, id: `${A.id}a${Date.now()}`, residues: res.result.alignedA }, { ...B, id: `${B.id}b${Date.now()}`, residues: res.result.alignedB }], dirty: true });
      },
    },
    {
      id: 'seq.trace', label: '查看色谱图', enabled: c => { try { const { seq } = oneSequence(c as BioApp); return app.traces.has(seq.id); } catch { return false; } }, run: () => {
        const { seq } = oneSequence(app);
        const t = app.traces.get(seq.id);
        if (!t) throw new UserError('该序列没有关联的色谱图（请打开 .ab1 / .scf 文件）');
        app.openView(`色谱图 ${t.name}`, 'trace', el => renderTrace(t, el));
      },
    },
  ];

  const alnCmds: CommandDef[] = [
    {
      id: 'aln.msa', label: '多序列比对（ClustalW 风格）…', accel: 'Ctrl+Shift+A', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 2, run: async () => {
        const d = needDoc(app);
        const nuc = isNuc(app);
        const mats = matrixNames(nuc ? 'dna' : 'protein');
        const rowsSel = selection(app).rows;
        const r = await kit.form('多序列比对', [
          { key: 'scope', label: '序列', type: 'radio', value: rowsSel.length >= 2 ? 'sel' : 'all', options: [{ value: 'all', label: `全部（${d.sequences.length}）` }, { value: 'sel', label: `所选（${rowsSel.length}）` }] },
          { key: 'mat', label: '打分矩阵', type: 'select', value: mats[0], options: mats.map(m => ({ value: m, label: m })) },
          { key: 'go', label: '空位开启罚分（留空 = 按矩阵自动）', type: 'number', value: '' as unknown as number },
          { key: 'ge', label: '空位延伸罚分（留空 = 按矩阵自动）', type: 'number', value: '' as unknown as number },
          { key: 'tree', label: '引导树', type: 'select', value: 'nj', options: [{ value: 'nj', label: '邻接法 (NJ)' }, { value: 'upgma', label: 'UPGMA' }] },
          { key: 'dist', label: '距离计算', type: 'select', value: d.sequences.length > 60 ? 'ktuple' : 'full', options: [{ value: 'full', label: '完整双序列比对（较慢、较准）' }, { value: 'ktuple', label: 'k-tuple（快速）' }] },
          { key: 'refine', label: '迭代优化轮数', type: 'number', value: 0, min: 0, max: 5 },
          { key: 'showTree', label: '显示引导树', type: 'checkbox', value: false },
          { key: 'newWin', label: '在新窗口打开结果', type: 'checkbox', value: false },
        ], { description: '渐进式比对：距离 → 引导树 → 按树合并谱（profile）。比对前会移除已有空位。' });
        if (!r) return;
        const rows = r.scope === 'sel' && rowsSel.length >= 2 ? rowsSel : d.sequences.map((_, i) => i);
        const input = rows.map(i => ({ name: d.sequences[i]!.name, residues: ungap(d.sequences[i]!.residues) }));
        const opts = { matrix: String(r.mat), gapOpen: r.go === null ? undefined : Number(r.go), gapExtend: r.ge === null ? undefined : Number(r.ge), guideTree: r.tree, distance: r.dist, refineIterations: Number(r.refine) };
        const t0 = performance.now();
        const res = await work<MsaResult>(app, '多序列比对', 'alignMultiple', [input, docType(d), opts]);
        const aligned = padRows(res.aligned);
        if (r.newWin || rows.length !== d.sequences.length) {
          const seqs = rows.map((i, k) => ({ ...d.sequences[i]!, id: `${d.sequences[i]!.id}m${k}${Date.now()}`, residues: aligned[k]! }));
          app.openDocument({ title: `${d.title.replace(/\.[^.]*$/, '')}_比对`, sequences: seqs, dirty: true });
        } else {
          setRows(app, '多序列比对', aligned);
        }
        kit.toast(`比对完成：${rows.length} 条序列，${aligned[0]?.length ?? 0} 列，用时 ${((performance.now() - t0) / 1000).toFixed(1)} 秒`, 'ok');
        if (r.showTree) app.openView('引导树', 'tree', el => renderTreeView(res.guideTree, '引导树', el), d.id);
      },
    },
    {
      id: 'aln.profile', label: '将所选序列比对到其余比对（谱比对）', enabled: c => selection(c).rows.length > 0, run: async () => {
        const d = needDoc(app);
        const sel = selection(app).rows;
        const rest = d.sequences.map((_, i) => i).filter(i => !sel.includes(i));
        if (!rest.length) throw new UserError('需要至少一条未选择的序列作为参考比对');
        const A = padRows(rest.map(i => d.sequences[i]!.residues));
        const B = sel.map(i => ungap(d.sequences[i]!.residues));
        const res = await work<{ a: string[]; b: string[] }>(app, '谱比对', 'profileAlign', [A, B.length === 1 ? B : padRows(B), docType(d), {}]);
        const rows = d.sequences.map(s => s.residues);
        rest.forEach((i, k) => { rows[i] = res.a[k]!; });
        sel.forEach((i, k) => { rows[i] = res.b[k]!; });
        setRows(app, '谱比对', padRows(rows));
      },
    },
    {
      id: 'aln.consensus', label: '添加一致序列…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const r = await kit.form('一致序列', [
          { key: 't', label: '阈值（%）', type: 'number', value: Math.round(Number(app.store.prefs.consensusThreshold ?? 0.6) * 100), min: 1, max: 100 },
          { key: 'gaps', label: '忽略空位（空位不计入分母）', type: 'checkbox', value: false },
          { key: 'iupac', label: '核酸使用 IUPAC 简并码', type: 'checkbox', value: true },
        ]);
        if (!r) return;
        const rows = analysisRows(app).map(i => d.sequences[i]!.residues);
        const c = consensus(rows, docType(d), { threshold: Number(r.t) / 100, ignoreGaps: !!r.gaps, iupac: !!r.iupac });
        app.store.setPrefs({ consensusThreshold: Number(r.t) / 100 }); app.savePrefs();
        app.store.applyEdit(d.id, '一致序列', [...d.sequences, makeSequence({ name: `Consensus_${r.t}`, residues: c, description: `${r.t}% 多数规则一致序列`, type: docType(d) })]);
      },
    },
    { id: 'aln.identity', label: '一致性矩阵', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 2, run: async () => { const d = needDoc(app); const rows = analysisRows(app); app.openReport(await work(app, '一致性矩阵', 'identityMatrix', [rows.map(i => d.sequences[i]!.residues), rows.map(i => d.sequences[i]!.name), docType(d)]), d.id); } },
    {
      id: 'aln.entropy', label: '熵分布图 H(x)…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const r = await kit.form('香农熵', [{ key: 'gaps', label: '空位视为一种状态', type: 'checkbox', value: false }, { key: 'win', label: '平滑窗口', type: 'number', value: 1, min: 1 }]);
        if (!r) return;
        app.openReport(await work(app, '计算熵', 'entropyPlot', [analysisRows(app).map(i => d.sequences[i]!.residues), docType(d), { gapsAsState: !!r.gaps, window: Number(r.win) }]), d.id);
      },
    },
    { id: 'aln.mi', label: '互信息分析', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 3, run: async () => { const d = needDoc(app); const res = await work<{ report: import('../../core/types.ts').TableReport }>(app, '互信息', 'mutualInformation', [analysisRows(app).map(i => d.sequences[i]!.residues), docType(d), { top: 100 }]); app.openReport(res.report, d.id); } },
    {
      id: 'aln.positional', label: '位点汇总', enabled: hasSeqs, run: () => {
        const d = needDoc(app), b = selection(app).block;
        app.openReport(positionalSummary(analysisRows(app).map(i => d.sequences[i]!.residues), docType(d), b?.c0 ?? 0, b?.c1), d.id);
      },
    },
    {
      id: 'aln.conserved', label: '保守区…', enabled: hasSeqs, run: async () => {
        const d = needDoc(app);
        const r = await kit.form('保守区', [{ key: 'len', label: '最小长度', type: 'number', value: 10, min: 1 }, { key: 'id', label: '最小一致比例（%）', type: 'number', value: 100, min: 1, max: 100 }]);
        if (!r) return;
        app.openReport(conservedRegions(analysisRows(app).map(i => d.sequences[i]!.residues), docType(d), { minLength: Number(r.len), minIdentity: Number(r.id) / 100 }), d.id);
      },
    },
    { id: 'aln.minimize', label: '删除全空位列', enabled: hasSeqs, run: () => { const d = needDoc(app); const r = removeGapOnlyColumns(d.sequences.map(s => s.residues)); setRows(app, '删除全空位列', r.rows); kit.toast(`删除了 ${r.removed} 列`, 'ok'); } },
    { id: 'aln.stripGapped', label: '删除含空位的列', enabled: hasSeqs, run: async () => { const d = needDoc(app); const r = removeGappedColumns(d.sequences.map(s => s.residues)); if (!(await kit.confirm('删除含空位的列', `将删除 ${r.removed} 列，确定吗？`))) return; setRows(app, '删除含空位列', r.rows); } },
    { id: 'aln.flush', label: '补齐末端（等长）', enabled: hasSeqs, run: () => { const d = needDoc(app); setRows(app, '补齐末端', padRows(d.sequences.map(s => s.residues))); } },
    { id: 'aln.trimEnds', label: '修剪两端全空位列', enabled: hasSeqs, run: () => { const d = needDoc(app); setRows(app, '修剪', trimEnds(d.sequences.map(s => s.residues))); } },
    {
      id: 'aln.extractBlock', label: '提取选区为新比对', enabled: c => !!selection(c).block, run: () => {
        const d = needDoc(app), b = selection(app).block!;
        const rows = paddedRows(d);
        const seqs = d.sequences.slice(b.r0, b.r1 + 1).map((s, k) => ({ ...s, id: `${s.id}x${k}${Date.now()}`, features: [], residues: rows[b.r0 + k]!.slice(b.c0, b.c1) }));
        app.openDocument({ title: `${d.title.replace(/\.[^.]*$/, '')}_${b.c0 + 1}-${b.c1}`, sequences: seqs, dirty: true });
      },
    },
    {
      id: 'aln.toggleTranslation', label: '切换翻译视图（密码子比对）', accel: 'Ctrl+T', enabled: hasSeqs, run: () => {
        const d = needDoc(app);
        const toggled = d.sequences.some(s => s.meta?.__nt !== undefined);
        if (!toggled) {
          if (!isNuc(app)) throw new UserError('当前是蛋白序列；只有从核酸翻译而来的视图才能切换回去');
          const rows = translateAlignment(d.sequences.map(s => s.residues), code());
          app.store.applyEdit(d.id, '翻译视图', d.sequences.map((s, i) => ({ ...s, residues: rows[i]!, type: 'PROTEIN', meta: { ...(s.meta ?? {}), __nt: ungap(s.residues), __type: s.type } })));
          app.store.updateSettings(d.id, { colorScheme: 'clustal' });
          kit.toast('已切换为蛋白视图。可在此视图下比对，然后再次按 Ctrl+T 得到按密码子对齐的核酸比对。', 'info');
        } else {
          const back = backTranslateAlignment(d.sequences.map(s => s.residues), d.sequences.map(s => s.meta?.__nt ?? ''), code());
          app.store.applyEdit(d.id, '核酸视图', d.sequences.map((s, i) => {
            const meta = { ...(s.meta ?? {}) };
            const t = (meta.__type as 'DNA' | 'RNA' | undefined) ?? 'DNA';
            delete meta.__nt; delete meta.__type;
            return { ...s, residues: back.rows[i]!, type: t, meta };
          }));
          app.store.updateSettings(d.id, { colorScheme: 'nucleotide' });
          if (back.warnings.length) kit.toast(back.warnings.slice(0, 2).join('；'), 'info');
        }
      },
    },
  ];

  const phyloCmds: CommandDef[] = [
    {
      id: 'phylo.tree', label: '构建距离树（NJ / UPGMA）…', accel: 'Ctrl+Shift+T', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 3, run: async () => {
        const d = needDoc(app);
        const nuc = isNuc(app);
        const r = await kit.form('构建系统发育树', [
          { key: 'method', label: '方法', type: 'select', value: 'nj', options: [{ value: 'nj', label: '邻接法 (Neighbor-Joining)' }, { value: 'upgma', label: 'UPGMA' }] },
          { key: 'model', label: '距离模型', type: 'select', value: nuc ? 'k2p' : 'poisson', options: (nuc ? DNA_MODELS : PROTEIN_MODELS).map(m => ({ value: m.id, label: m.label })) },
          { key: 'gamma', label: 'Gamma 形状参数（0 = 不使用，仅 JC/K2P/Poisson）', type: 'number', value: 0, min: 0, step: 0.1 },
          { key: 'del', label: '空位处理', type: 'select', value: 'pair', options: [{ value: 'pair', label: '成对删除' }, { value: 'complete', label: '完全删除' }] },
          { key: 'boot', label: 'Bootstrap 重复次数（0 = 不做）', type: 'number', value: 100, min: 0, max: 10000 },
          { key: 'seed', label: '随机种子', type: 'number', value: 12345 },
        ], { description: '提示：请先完成多序列比对。' });
        if (!r) return;
        const rows = analysisRows(app);
        const seqRows = padRows(rows.map(i => d.sequences[i]!.residues));
        const names = uniqueNames(rows.map(i => d.sequences[i]!.name));
        const type = docType(d);
        const gamma = Number(r.gamma) || undefined;
        let tree: TreeNode;
        let matrixText = '';
        const base = await work<{ tree: TreeNode; matrix: number[][] }>(app, '计算距离与建树', 'buildTree', [seqRows, names, type, r.model, r.method, gamma, r.del === 'pair']);
        matrixText = names.map((n, i) => n.padEnd(Math.max(...names.map(x => x.length)) + 2) + base.matrix[i]!.map(v => v.toFixed(4).padStart(9)).join('')).join('\n');
        tree = base.tree;
        if (Number(r.boot) > 0) {
          const bs = await work<{ tree: TreeNode; support: TreeNode }>(app, `Bootstrap (${r.boot})`, 'bootstrap', [seqRows, names, type, { replicates: Number(r.boot), model: r.model, method: r.method, seed: Number(r.seed), gamma }]);
          tree = bs.tree;
          app.openView(`多数规则一致树 (${r.boot} 次)`, 'tree', el => renderTreeView(bs.support, `Bootstrap 多数规则一致树（${r.boot} 次重复）`, el), d.id);
        }
        const label = `${r.method === 'nj' ? 'NJ' : 'UPGMA'} 树 · ${String(r.model).toUpperCase()}${Number(r.boot) > 0 ? ` · bootstrap ${r.boot}` : ''}`;
        app.openView(label, 'tree', el => renderTreeView(tree, label, el, { matrixText }), d.id);
      },
    },
    {
      id: 'phylo.distance', label: '距离矩阵…', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 2, run: async () => {
        const d = needDoc(app);
        const nuc = isNuc(app);
        const r = await kit.form('距离矩阵', [{ key: 'model', label: '距离模型', type: 'select', value: nuc ? 'k2p' : 'poisson', options: (nuc ? DNA_MODELS : PROTEIN_MODELS).map(m => ({ value: m.id, label: m.label })) }]);
        if (!r) return;
        const rows = analysisRows(app);
        const m = await work<number[][]>(app, '距离矩阵', 'distanceMatrix', [padRows(rows.map(i => d.sequences[i]!.residues)), docType(d), r.model, {}]);
        app.openReport({ kind: 'matrix', title: `距离矩阵 (${String(r.model).toUpperCase()})`, labels: rows.map(i => d.sequences[i]!.name), values: m, format: 'fixed3', note: '成对删除空位；饱和距离记为 5' }, d.id);
      },
    },
    {
      id: 'phylo.openNewick', label: '打开 Newick 树…', run: async () => {
        const fs = await app.host.openFiles({ multiple: false, filters: [{ name: 'Newick 树', extensions: ['nwk', 'newick', 'tre', 'tree', 'txt', 'nex'] }, { name: '所有文件', extensions: ['*'] }] });
        for (const f of fs) {
          const text = f.text ?? '';
          const m = /tree\s+[^=]+=\s*(?:\[[^\]]*\]\s*)?([^;]+;)/i.exec(text);
          const t = parseNewick(m ? m[1]! : text.trim().split(/;\s*/)[0]! + ';');
          app.openView(f.name, 'tree', el => renderTreeView(t, f.name, el));
        }
      },
    },
    {
      id: 'phylo.consensusTrees', label: '一致树（多个 Newick）…', run: async () => {
        const r = await kit.form('多数规则一致树', [{ key: 't', label: '每行一个 Newick 树', type: 'textarea', rows: 10 }, { key: 'thr', label: '阈值（%）', type: 'number', value: 50, min: 50, max: 100 }], { width: 640 });
        if (!r) return;
        const trees = String(r.t).split(';').map(x => x.trim()).filter(Boolean).map(x => parseNewick(x + ';'));
        if (trees.length < 2) throw new UserError('至少需要两棵树');
        const c = majorityConsensus(trees, Number(r.thr) / 100 - 1e-9);
        app.openView('一致树', 'tree', el => renderTreeView(c, `多数规则一致树（${trees.length} 棵）`, el));
      },
    },
  ];

  const rnaCmds: CommandDef[] = [
    {
      id: 'rna.fold', label: 'RNA 二级结构预测…', enabled: hasSeqs, run: async () => {
        needNuc();
        const { seq, residues } = oneSequence(app);
        const s = ungap(residues).toUpperCase().replace(/T/g, 'U');
        const r = await kit.form('RNA 折叠', [
          { key: 'method', label: '方法', type: 'select', value: 'energy', options: [{ value: 'energy', label: '最小自由能（简化最近邻模型）' }, { value: 'nussinov', label: 'Nussinov 最大配对' }] },
          { key: 'loop', label: '最小发夹环长度', type: 'number', value: 3, min: 1, max: 10 },
        ], { description: s.length > 1500 ? `序列较长（${s.length} nt），计算可能需要较长时间。` : undefined });
        if (!r) return;
        const f = await work<RnaFold>(app, 'RNA 折叠', 'foldRna', [s, { method: r.method, minLoop: Number(r.loop) }]);
        app.openView(`RNA ${seq.name}`, 'rna', el => renderRna(seq.name, s, f, el), needDoc(app).id);
      },
    },
    {
      id: 'rna.covariation', label: '共变 / 潜在配对分析', enabled: c => (c.store.activeDoc()?.sequences.length ?? 0) >= 3, run: () => {
        needNuc();
        const d = needDoc(app);
        app.openReport(covariation(analysisRows(app).map(i => d.sequences[i]!.residues), { minPairing: 0.8 }), d.id);
      },
    },
  ];

  const webCmds: CommandDef[] = [
    {
      id: 'web.blast', label: 'NCBI BLAST 在线搜索…', enabled: hasSeqs, run: async () => {
        const { seq, residues } = oneSequence(app);
        const nuc = seq.type !== 'PROTEIN';
        const progs: BlastProgram[] = nuc ? ['blastn', 'blastx', 'tblastx'] : ['blastp', 'tblastn'];
        const r = await kit.form('NCBI BLAST', [
          { key: 'prog', label: '程序', type: 'select', value: progs[0], options: progs.map(p => ({ value: p, label: p })) },
          { key: 'db', label: '数据库', type: 'select', value: nuc ? 'core_nt' : 'nr', options: [...BLAST_DATABASES.nucleotide, ...BLAST_DATABASES.protein].map(x => ({ value: x.id, label: x.label })) },
          { key: 'mega', label: 'megablast（高相似度，blastn）', type: 'checkbox', value: true },
          { key: 'e', label: 'E 值阈值', type: 'number', value: 0.001 },
          { key: 'hits', label: '最多命中数', type: 'number', value: 50, min: 1, max: 500 },
        ], { description: `查询: ${seq.name}（${ungap(residues).length} ${nuc ? 'nt' : 'aa'}）。序列会发送到 NCBI 服务器。` });
        if (!r) return;
        const p = kit.progress('NCBI BLAST', { cancellable: true });
        try {
          p.update(0.05, '提交查询…');
          const sub = await submitBlast(app.host.http.bind(app.host), { program: r.prog as BlastProgram, database: String(r.db), sequence: ungap(residues), expect: Number(r.e), hitlist: Number(r.hits), megablast: !!r.mega });
          let tick = 0.1;
          p.update(tick, `RID ${sub.rid}，预计 ${sub.rtoe} 秒`);
          const res = await pollBlast(app.host.http.bind(app.host), sub.rid, { intervalMs: 10000, signal: p.signal, onStatus: s => { tick = Math.min(0.95, tick + 0.06); p.update(tick, `RID ${sub.rid}：${s === 'WAITING' ? '等待结果…' : s}`); } });
          res.query = res.query || seq.name;
          app.openReport({ kind: 'text', title: `BLAST ${seq.name}`, text: blastReport(res) });
          if (res.hits.length) app.openReport({ kind: 'table', title: `BLAST 命中 — ${seq.name}`, columns: ['#', '登录号', '描述', '长度', 'Bits', 'E 值', '一致性 %', '覆盖'], rows: res.hits.map((h, i) => { const hs = h.hsps[0]!; return [i + 1, h.accession, h.title, h.length, +hs.bits.toFixed(1), hs.evalue.toExponential(1), +((100 * hs.identity) / Math.max(1, hs.alignLength)).toFixed(1), `${hs.qStart}-${hs.qEnd}`]; }) });
        } finally { p.close(); }
      },
    },
    {
      id: 'web.entrez', label: '从 NCBI 下载序列…', run: async () => {
        const r = await kit.form('NCBI Entrez 下载', [
          { key: 'ids', label: '登录号（逗号或空格分隔），或检索词', type: 'text', value: '' },
          { key: 'db', label: '数据库', type: 'select', value: 'nuccore', options: [{ value: 'nuccore', label: '核酸 (nuccore)' }, { value: 'protein', label: '蛋白 (protein)' }] },
          { key: 'fmt', label: '格式', type: 'select', value: 'gb', options: [{ value: 'gb', label: 'GenBank（含特征）' }, { value: 'fasta', label: 'FASTA' }] },
          { key: 'search', label: '作为检索词搜索（最多 20 条）', type: 'checkbox', value: false },
        ]);
        if (!r || !String(r.ids).trim()) return;
        const http = app.host.http.bind(app.host);
        const p = kit.progress('NCBI Entrez', { cancellable: false });
        try {
          let ids = String(r.ids).split(/[\s,;]+/).filter(Boolean);
          if (r.search) {
            p.update(0.2, '检索…');
            ids = await entrezSearch(http, r.db as 'nuccore', String(r.ids), 20);
            if (!ids.length) throw new UserError('没有检索到记录');
            const sum = await entrezSummary(http, r.db as 'nuccore', ids);
            p.close();
            const pick = await kit.form('选择记录', [{ key: 'ids', label: `检索到 ${ids.length} 条`, type: 'sequences', options: sum.map(s => ({ value: s.id, label: `${s.accession} — ${s.title} (${s.length})` })), value: ids.slice(0, 5) }], { width: 720 });
            if (!pick || !(pick.ids as string[]).length) return;
            ids = pick.ids as string[];
          }
          p.update(0.6, '下载…');
          const text = await entrezFetch(http, ids, r.db as 'nuccore', r.fmt as 'gb');
          const res = parseText(text);
          app.openDocument({ title: `NCBI_${ids.slice(0, 3).join('_')}${ids.length > 3 ? '…' : ''}`, sequences: res.sequences, format: res.format });
        } finally { p.close(); }
      },
    },
    {
      id: 'web.localBlast', label: '本地 BLAST+（对 FASTA 库）…', enabled: c => hasSeqs(c) && !!(c.host as { runProcess?: unknown }).runProcess, run: async () => {
        const { seq, residues } = oneSequence(app);
        const nuc = seq.type !== 'PROTEIN';
        const r = await kit.form('本地 BLAST+', [
          { key: 'bin', label: 'BLAST+ bin 目录', type: 'text', value: String(app.store.prefs.blastPath || 'D:\\blast-2.17.0+\\bin') },
          { key: 'db', label: '数据库 FASTA 文件（完整路径）', type: 'text', value: String(app.store.prefs.blastDb ?? '') },
          { key: 'prog', label: '程序', type: 'select', value: nuc ? 'blastn' : 'blastp', options: ['blastn', 'blastp', 'blastx', 'tblastn', 'tblastx'].map(x => ({ value: x, label: x })) },
          { key: 'type', label: '数据库类型', type: 'select', value: nuc ? 'nucl' : 'prot', options: [{ value: 'nucl', label: '核酸' }, { value: 'prot', label: '蛋白' }] },
          { key: 'mk', label: '先运行 makeblastdb 建库', type: 'checkbox', value: true },
          { key: 'e', label: 'E 值', type: 'number', value: 10 },
        ]);
        if (!r) return;
        app.store.setPrefs({ blastPath: String(r.bin), blastDb: String(r.db) }); app.savePrefs();
        const bin = String(r.bin).replace(/[\\/]+$/, '');
        const exe = (n: string) => `${bin}\\${n}${/win/i.test(navigator.platform) ? '.exe' : ''}`;
        const run = app.host.runProcess!.bind(app.host);
        const p = kit.progress('本地 BLAST+', { cancellable: false });
        try {
          if (r.mk) {
            p.update(0.2, 'makeblastdb…');
            const mk = await run(exe('makeblastdb'), localBlastArgs({ program: 'makeblastdb', db: String(r.db), dbtype: r.type as 'nucl' }));
            if (mk.code !== 0) throw new UserError(`makeblastdb 失败:\n${mk.stderr || mk.stdout}`);
          }
          p.update(0.5, `${r.prog}…`);
          const qPath = await app.bioHost.writeTemp!('query.fasta', `>${seq.name}\n${ungap(residues)}\n`);
          const out = await run(exe(String(r.prog)), localBlastArgs({ program: r.prog as BlastProgram, query: qPath, db: String(r.db), evalue: Number(r.e) }));
          if (out.code !== 0) throw new UserError(`${r.prog} 失败:\n${out.stderr || out.stdout}`);
          const res = parseBlastXml(out.stdout);
          app.openReport({ kind: 'text', title: `本地 BLAST ${seq.name}`, text: blastReport(res) });
        } finally { p.close(); }
      },
    },
    {
      id: 'web.ncbiPage', label: '在 NCBI 网站查看所选序列', enabled: hasSeqs, run: () => {
        const { seq } = oneSequence(app);
        const acc = seq.meta?.version || seq.meta?.accession || seq.name;
        void app.host.openExternal(`https://www.ncbi.nlm.nih.gov/${seq.type === 'PROTEIN' ? 'protein' : 'nuccore'}/${encodeURIComponent(acc)}`);
      },
    },
  ];

  return [...seqCmds, ...alnCmds, ...phyloCmds, ...rnaCmds, ...webCmds];
}

function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map(n => { const k = seen.get(n) ?? 0; seen.set(n, k + 1); return k ? `${n}_${k + 1}` : n; });
}

function moveRows(app: BioApp, dir: -1 | 1): void {
  const d = needDoc(app);
  const rows = targetRows(app).sort((a, b) => a - b);
  if (!rows.length) return;
  if ((dir < 0 && rows[0] === 0) || (dir > 0 && rows[rows.length - 1] === d.sequences.length - 1)) return;
  const list = d.sequences.slice();
  const order = dir < 0 ? rows : rows.slice().reverse();
  for (const r of order) { const t = list[r]!; list[r] = list[r + dir]!; list[r + dir] = t; }
  const s = selection(app);
  app.store.applyEdit(d.id, '移动序列', list, { rows: rows.map(r => r + dir), block: null, cursor: { row: s.cursor.row + dir, col: s.cursor.col } });
}

export type { Sequence };
