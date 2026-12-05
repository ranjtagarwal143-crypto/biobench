/**
 * View, Options and Help commands, and the menu bar layout.
 */
import type { CommandDef, ColorSchemeId, MenuSpec, ShadeMode } from '../contracts.ts';
import { SCHEMES } from '../editor/colors.ts';
import { type BioApp, geneticCodeOptions, hasDoc, needDoc, oneSequence } from './util.ts';

export function viewCommands(app: BioApp): CommandDef[] {
  const kit = app.ui;
  const st = () => needDoc(app).settings;
  const upd = (patch: Parameters<BioApp['store']['updateSettings']>[1]) => app.store.updateSettings(needDoc(app).id, patch);
  const schemeCmds: CommandDef[] = (Object.keys(SCHEMES) as ColorSchemeId[]).map(k => ({
    id: `view.scheme.${k}`, label: SCHEMES[k].label, enabled: hasDoc, checked: c => c.store.activeDoc()?.settings.colorScheme === k, run: () => upd({ colorScheme: k }),
  }));
  const shades: Array<[ShadeMode, string]> = [['none', '不着色阴影'], ['identity', '一致性阴影'], ['similarity', '相似性阴影'], ['consensus-diff', '突出与一致序列不同的残基']];
  const shadeCmds: CommandDef[] = shades.map(([k, l]) => ({ id: `view.shade.${k}`, label: l, enabled: hasDoc, checked: c => c.store.activeDoc()?.settings.shade === k, run: () => upd({ shade: k }) }));
  return [
    ...schemeCmds, ...shadeCmds,
    { id: 'view.zoomIn', label: '放大', accel: 'Ctrl+=', enabled: hasDoc, run: () => upd({ fontSize: Math.min(28, st().fontSize + 1) }) },
    { id: 'view.zoomOut', label: '缩小', accel: 'Ctrl+-', enabled: hasDoc, run: () => upd({ fontSize: Math.max(3, st().fontSize - 1) }) },
    { id: 'view.zoomReset', label: '默认大小', accel: 'Ctrl+0', enabled: hasDoc, run: () => upd({ fontSize: 14 }) },
    { id: 'view.overview', label: '全局概览（极小字体）', enabled: hasDoc, run: () => upd({ fontSize: 4 }) },
    { id: 'view.background', label: '残基背景着色', enabled: hasDoc, checked: c => !!c.store.activeDoc()?.settings.colorBackground, run: () => upd({ colorBackground: !st().colorBackground }) },
    { id: 'view.consensus', label: '显示一致序列行', enabled: hasDoc, checked: c => !!c.store.activeDoc()?.settings.showConsensus, run: () => upd({ showConsensus: !st().showConsensus }) },
    { id: 'view.ruler', label: '显示标尺', enabled: hasDoc, checked: c => !!c.store.activeDoc()?.settings.showRuler, run: () => upd({ showRuler: !st().showRuler }) },
    { id: 'view.dots', label: '与参考序列相同的残基显示为 “.”', enabled: hasDoc, checked: c => !!c.store.activeDoc()?.settings.dotIdentical, run: () => upd({ dotIdentical: !st().dotIdentical }) },
    {
      id: 'view.threshold', label: '阴影阈值…', enabled: hasDoc, run: async () => {
        const r = await kit.form('阴影阈值', [{ key: 't', label: '列中至少相同/相似的序列比例（%）', type: 'number', value: Math.round(st().shadeThreshold * 100), min: 1, max: 100 }]);
        if (r) upd({ shadeThreshold: Math.max(0.01, Math.min(1, Number(r.t) / 100)) });
      },
    },
    { id: 'view.setReference', label: '设为参考序列', enabled: hasDoc, run: () => { const { seq } = oneSequence(app); upd({ referenceSeqId: st().referenceSeqId === seq.id ? null : seq.id }); kit.toast(st().referenceSeqId ? `参考序列: ${seq.name}` : '已取消参考序列（使用第一条/一致序列）', 'info'); } },
    { id: 'view.setNumbering', label: '按所选序列编号标尺', enabled: hasDoc, run: () => { const { seq } = oneSequence(app); upd({ numberingSeqId: st().numberingSeqId === seq.id ? null : seq.id }); } },
    { id: 'view.saveDefault', label: '保存当前视图为默认', enabled: hasDoc, run: () => { app.store.setPrefs({ defaultEditor: { ...st() } }); app.savePrefs(); kit.toast('已保存为默认视图设置', 'ok'); } },
    { id: 'view.theme', label: '切换深色 / 浅色主题', accel: 'Ctrl+Shift+L', run: () => { const cur = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; app.store.setPrefs({ theme: cur }); app.applyTheme(); app.savePrefs(); } },
    { id: 'view.nextTab', label: '下一个窗口', accel: 'Ctrl+Tab', run: () => app.tabs.nextTab(1) },
    { id: 'view.prevTab', label: '上一个窗口', accel: 'Ctrl+Shift+Tab', run: () => app.tabs.nextTab(-1) },
    {
      id: 'opt.prefs', label: '首选项…', run: async () => {
        const p = app.store.prefs;
        const r = await kit.form('首选项', [
          { key: 'theme', label: '主题', type: 'select', value: p.theme, options: [{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }] },
          { key: 'code', label: '默认遗传密码', type: 'select', value: Number(p.geneticCode), options: geneticCodeOptions() },
          { key: 'undo', label: '撤销步数', type: 'number', value: Number(p.undoLevels ?? 50), min: 5, max: 500 },
          { key: 'cons', label: '一致序列阈值（%）', type: 'number', value: Math.round(Number(p.consensusThreshold ?? 0.6) * 100), min: 1, max: 100 },
          { key: 'font', label: '默认字体大小', type: 'number', value: p.defaultEditor.fontSize, min: 6, max: 28 },
          { key: 'blast', label: 'BLAST+ bin 目录', type: 'text', value: String(p.blastPath || '') },
        ], { width: 500 });
        if (!r) return;
        app.store.setPrefs({ theme: r.theme as 'system', geneticCode: Number(r.code), undoLevels: Number(r.undo), consensusThreshold: Number(r.cons) / 100, blastPath: String(r.blast), defaultEditor: { ...p.defaultEditor, fontSize: Number(r.font) } });
        app.applyTheme();
        app.savePrefs();
      },
    },
    { id: 'opt.devtools', label: '开发者工具', accel: 'Ctrl+Shift+I', run: () => app.host.toggleDevTools() },
    {
      id: 'help.shortcuts', label: '键盘快捷键', accel: 'F1', run: () => {
        const rows = app.commands.all().filter(c => c.accel).map(c => [c.accel!, c.label]);
        rows.push(['F5 / F6 / F7', '选择 / 编辑 / 滑动 模式'], ['空格 (选择模式)', '在选区前插入空位'], ['Backspace (选择模式)', '删除选区左侧的空位'], ['Delete', '删除选区 / 所选序列'], ['Insert (编辑模式)', '插入/改写切换'], ['Ctrl + 滚轮', '缩放'], ['Shift + 滚轮', '横向滚动'], ['拖动名称列右边缘', '调整名称列宽度'], ['双击名称', '重命名序列']);
        app.openReport({ kind: 'table', title: '键盘快捷键', columns: ['按键', '功能'], rows });
      },
    },
    {
      id: 'help.about', label: '关于 BioBench', run: async () => {
        const info = await app.host.appInfo();
        await kit.alert('关于 BioBench', `BioBench ${info.version}\n生物序列比对编辑与分析工作台\n\n平台: ${info.platform}${info.electron ? `  ·  Electron ${info.electron}` : ''}\n\n这是一个独立从零编写的程序，功能设计参考了经典的 BioEdit 序列比对编辑器，但不包含其任何代码、图标或文档。\n\n打分矩阵来自 NCBI；限制酶数据来自 REBASE；遗传密码来自 NCBI。`);
      },
    },
  ];
}

export const MENUS: MenuSpec[] = [
  {
    label: '文件', items: [
      { command: 'file.new' }, { command: 'file.open' }, { label: '最近打开', submenu: [] }, { separator: true },
      { command: 'file.import' }, { command: 'file.newFromClipboard' }, { command: 'file.importText' }, { command: 'web.entrez' }, { command: 'file.demo' }, { separator: true },
      { command: 'file.save' }, { command: 'file.saveAs' }, { command: 'file.exportSelected' }, { command: 'file.exportView' }, { separator: true },
      { command: 'file.print' }, { command: 'file.pdf' }, { separator: true }, { command: 'file.close' }, { command: 'file.exit' },
    ],
  },
  {
    label: '编辑', items: [
      { command: 'edit.undo' }, { command: 'edit.redo' }, { separator: true },
      { command: 'edit.cut' }, { command: 'edit.copy' }, { command: 'edit.copyRevComp' }, { command: 'edit.paste' }, { separator: true },
      { command: 'edit.selectAll' }, { command: 'edit.invertSelection' }, { command: 'edit.selectNone' }, { separator: true },
      { command: 'edit.find' }, { command: 'edit.findNext' }, { command: 'edit.goto' }, { separator: true },
      { command: 'edit.insertGap' }, { command: 'edit.insertGaps' }, { command: 'edit.deleteGapBefore' }, { command: 'edit.deleteBlock' }, { command: 'edit.gapBlock' }, { command: 'edit.deleteSeqs' }, { separator: true },
      { command: 'mode.select' }, { command: 'mode.edit' }, { command: 'mode.slide' }, { command: 'mode.insert' },
    ],
  },
  {
    label: '序列', items: [
      { command: 'seq.new' }, { command: 'seq.rename' }, { command: 'seq.info' }, { command: 'seq.trace' }, { separator: true },
      { label: '变换', submenu: [{ command: 'seq.revcomp' }, { command: 'seq.reverse' }, { command: 'seq.complement' }, { separator: true }, { command: 'seq.revcompInPlace' }, { separator: true }, { command: 'seq.toRNA' }, { command: 'seq.toDNA' }, { separator: true }, { command: 'seq.upper' }, { command: 'seq.lower' }, { command: 'seq.degap' }] },
      { label: '排列', submenu: [{ command: 'seq.moveUp' }, { command: 'seq.moveDown' }, { command: 'seq.sortName' }, { command: 'seq.toggleLock' }] },
      { separator: true },
      { label: '翻译', submenu: [{ command: 'seq.translate' }, { command: 'seq.translationReport' }, { command: 'seq.backTranslate' }, { command: 'aln.toggleTranslation' }] },
      { command: 'seq.composition' }, { command: 'seq.codonUsage' }, { command: 'seq.orf' }, { command: 'seq.motif' }, { separator: true },
      { label: '限制性酶切', submenu: [{ command: 'seq.restriction' }, { command: 'seq.digest' }, { command: 'seq.enzymes' }] },
      { command: 'seq.oligo' }, { command: 'seq.hydropathy' }, { command: 'seq.dotplot' }, { command: 'seq.pairwise' },
    ],
  },
  {
    label: '比对', items: [
      { command: 'aln.msa' }, { command: 'aln.profile' }, { separator: true },
      { command: 'aln.consensus' }, { command: 'aln.identity' }, { command: 'aln.entropy' }, { command: 'aln.mi' }, { command: 'aln.positional' }, { command: 'aln.conserved' }, { separator: true },
      { command: 'aln.minimize' }, { command: 'aln.stripGapped' }, { command: 'aln.trimEnds' }, { command: 'aln.flush' }, { command: 'aln.extractBlock' }, { separator: true },
      { command: 'aln.toggleTranslation' },
    ],
  },
  {
    label: '系统发育', items: [{ command: 'phylo.tree' }, { command: 'phylo.distance' }, { separator: true }, { command: 'phylo.openNewick' }, { command: 'phylo.consensusTrees' }],
  },
  { label: 'RNA', items: [{ command: 'rna.fold' }, { command: 'rna.covariation' }] },
  { label: '网络', items: [{ command: 'web.blast' }, { command: 'web.entrez' }, { command: 'web.localBlast' }, { command: 'web.ncbiPage' }] },
  {
    label: '视图', items: [
      { command: 'view.zoomIn' }, { command: 'view.zoomOut' }, { command: 'view.zoomReset' }, { command: 'view.overview' }, { separator: true },
      { label: '配色方案', submenu: (Object.keys(SCHEMES) as ColorSchemeId[]).map(k => ({ command: `view.scheme.${k}` })) },
      { command: 'view.background' },
      { label: '阴影', submenu: [{ command: 'view.shade.none' }, { command: 'view.shade.identity' }, { command: 'view.shade.similarity' }, { command: 'view.shade.consensus-diff' }, { separator: true }, { command: 'view.threshold' }] },
      { command: 'view.dots' }, { command: 'view.setReference' }, { command: 'view.setNumbering' }, { separator: true },
      { command: 'view.consensus' }, { command: 'view.ruler' }, { separator: true }, { command: 'view.saveDefault' }, { command: 'view.theme' },
    ],
  },
  { label: '选项', items: [{ command: 'opt.prefs' }, { command: 'opt.devtools' }] },
  { label: '帮助', items: [{ command: 'help.shortcuts' }, { command: 'help.about' }] },
];
