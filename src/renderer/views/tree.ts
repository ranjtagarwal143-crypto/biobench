/**
 * Phylogenetic tree viewer (SVG): rectangular, slanted, circular and radial layouts.
 */
import type { TreeNode } from '../../core/types.ts';
import { layoutTree, ladderize, midpointRoot, rootWithOutgroup, toNewick, leafNames } from '../../core/phylo/tree.ts';
import type { ViewHandle } from '../contracts.ts';
import { escapeHtml, h, icon, svgToPng } from '../ui/dom.ts';

type Style = 'rectangular' | 'slanted' | 'circular' | 'radial';

export function treeSvg(tree: TreeNode, style: Style, opts: { useLengths: boolean; showSupport: boolean; showLengths: boolean; width: number; height: number; fontSize: number; title?: string }): string {
  const lay = layoutTree(tree, style, { useLengths: opts.useLengths });
  const nLeaves = lay.nodes.filter(n => n.leaf).length;
  const fs = opts.fontSize;
  const longest = Math.max(10, ...lay.nodes.filter(n => n.leaf).map(n => (n.name ?? '').length)) * fs * 0.6;
  const parts: string[] = [];
  let W = opts.width, H: number;
  const top = opts.title ? 30 : 12;
  if (style === 'rectangular' || style === 'slanted') {
    H = Math.max(opts.height, top + 20 + nLeaves * (fs + 6));
    const plotW = Math.max(100, W - longest - 40);
    const sx = (x: number) => 20 + (x / lay.width) * plotW;
    const sy = (y: number) => top + 10 + (y / Math.max(1, lay.height)) * (H - top - 40);
    for (const n of lay.nodes) {
      if (n.parent < 0) continue;
      const p = lay.nodes[n.parent]!;
      if (style === 'rectangular') parts.push(`<path d="M${sx(p.x)},${sy(p.y)}V${sy(n.y)}H${sx(n.x)}" fill="none" stroke="#333" stroke-width="1.2"/>`);
      else parts.push(`<line x1="${sx(p.x)}" y1="${sy(p.y)}" x2="${sx(n.x)}" y2="${sy(n.y)}" stroke="#333" stroke-width="1.2"/>`);
      if (opts.showLengths && n.length !== undefined) parts.push(`<text x="${(sx(p.x) + sx(n.x)) / 2}" y="${sy(n.y) - 3}" font-size="${fs - 3}" text-anchor="middle" fill="#888">${+n.length.toFixed(4)}</text>`);
    }
    for (const n of lay.nodes) {
      if (n.leaf) parts.push(`<text x="${sx(n.x) + 5}" y="${sy(n.y) + fs * 0.35}" font-size="${fs}" fill="#111">${escapeHtml(n.name ?? '')}</text>`);
      else if (opts.showSupport && n.support !== undefined && n.parent >= 0) parts.push(`<text x="${sx(n.x) - 3}" y="${sy(n.y) - 3}" font-size="${fs - 2}" text-anchor="end" fill="#c2410c">${Math.round(n.support)}</text>`);
    }
    if (opts.useLengths) {
      const target = lay.width / 5;
      const p10 = Math.pow(10, Math.floor(Math.log10(target)));
      const bar = [1, 2, 5].map(m => m * p10).filter(v => v <= target).pop() ?? p10;
      const px = (bar / lay.width) * plotW;
      parts.push(`<line x1="20" x2="${20 + px}" y1="${H - 14}" y2="${H - 14}" stroke="#333" stroke-width="1.5"/><text x="${20 + px + 6}" y="${H - 10}" font-size="${fs - 2}" fill="#333">${bar}</text>`);
    }
  } else {
    H = Math.max(opts.height, 300);
    const R = Math.min(W, H) / 2 - longest - 20;
    const cx = W / 2, cy = H / 2 + top / 2;
    const xs = lay.nodes.map(n => n.x), ys = lay.nodes.map(n => n.y);
    const ext = style === 'circular' ? Math.max(1e-9, ...lay.nodes.map(n => n.r ?? 0)) : Math.max(1e-9, ...xs.map(Math.abs), ...ys.map(Math.abs));
    const S = R / ext;
    const P = (x: number, y: number) => [cx + x * S, cy + y * S] as const;
    for (const n of lay.nodes) {
      if (n.parent < 0) continue;
      const p = lay.nodes[n.parent]!;
      if (style === 'circular') {
        const a = n.angle!, pr = p.r! * S, nr = n.r! * S, pa = p.angle!;
        const [x1, y1] = [cx + pr * Math.cos(a), cy + pr * Math.sin(a)];
        const [x2, y2] = [cx + nr * Math.cos(a), cy + nr * Math.sin(a)];
        const [x0, y0] = [cx + pr * Math.cos(pa), cy + pr * Math.sin(pa)];
        const sweep = a > pa ? 1 : 0;
        const large = Math.abs(a - pa) > Math.PI ? 1 : 0;
        parts.push(`<path d="M${x0},${y0}A${pr},${pr} 0 ${large} ${sweep} ${x1},${y1}L${x2},${y2}" fill="none" stroke="#333" stroke-width="1.1"/>`);
      } else {
        const [x1, y1] = P(p.x, p.y), [x2, y2] = P(n.x, n.y);
        parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#333" stroke-width="1.1"/>`);
      }
    }
    for (const n of lay.nodes) {
      if (!n.leaf) continue;
      const a = n.angle ?? Math.atan2(n.y, n.x);
      const [x, y] = style === 'circular' ? [cx + (n.r! * S + 4) * Math.cos(a), cy + (n.r! * S + 4) * Math.sin(a)] : P(n.x + Math.cos(a) * 4 / S, n.y + Math.sin(a) * 4 / S);
      const deg = (a * 180) / Math.PI;
      const flip = deg > 90 && deg < 270;
      parts.push(`<text x="${x}" y="${y}" font-size="${fs}" fill="#111" dominant-baseline="middle" text-anchor="${flip ? 'end' : 'start'}" transform="rotate(${flip ? deg - 180 : deg} ${x} ${y})">${escapeHtml(n.name ?? '')}</text>`);
    }
  }
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, Microsoft YaHei, sans-serif"><rect width="100%" height="100%" fill="#fff"/>` +
    (opts.title ? `<text x="12" y="20" font-size="13" font-weight="600" fill="#111">${escapeHtml(opts.title)}</text>` : '');
  return head + parts.join('') + '</svg>';
}

export function renderTreeView(tree0: TreeNode, title: string, el: HTMLElement, extra?: { matrixText?: string }): ViewHandle {
  let tree = tree0;
  let style: Style = 'rectangular';
  let useLengths = true, showSupport = true, showLengths = false, fontSize = 13;
  const box = h('div', { class: 'svg-box' });
  let svg = '';
  const draw = () => {
    svg = treeSvg(tree, style, { useLengths, showSupport, showLengths, width: Math.max(500, box.clientWidth - 16), height: Math.max(360, box.clientHeight - 16), fontSize, title });
    box.innerHTML = svg;
  };
  const sel = h('select', { class: 'input small', onchange: (e: Event) => { style = (e.target as HTMLSelectElement).value as Style; draw(); } },
    h('option', { value: 'rectangular' }, '矩形'), h('option', { value: 'slanted' }, '斜线'), h('option', { value: 'circular' }, '环形'), h('option', { value: 'radial' }, '无根辐射'));
  const chk = (label: string, val: boolean, set: (v: boolean) => void) => {
    const c = h('input', { type: 'checkbox' }); c.checked = val;
    c.addEventListener('change', () => { set(c.checked); draw(); });
    return h('label', { class: 'check small' }, c, label);
  };
  const outgroup = h('select', { class: 'input small', onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) { tree = rootWithOutgroup(tree, v); draw(); } } },
    h('option', { value: '' }, '外群定根…'), ...leafNames(tree0).map(n => h('option', { value: n }, n)));
  el.append(h('div', { class: 'view' },
    h('div', { class: 'view-bar' }, h('div', { class: 'view-title' }, title), sel,
      chk('按枝长', useLengths, v => { useLengths = v; }), chk('支持率', showSupport, v => { showSupport = v; }), chk('枝长数值', showLengths, v => { showLengths = v; }),
      h('button', { class: 'btn small', onclick: () => { tree = midpointRoot(tree); draw(); } }, '中点定根'), outgroup,
      h('button', { class: 'btn small', onclick: () => { tree = ladderize(tree); draw(); } }, '阶梯排序'),
      h('button', { class: 'btn small', title: '字体变大', onclick: () => { fontSize = Math.min(24, fontSize + 1); draw(); } }, icon('zoomIn', 14)),
      h('button', { class: 'btn small', title: '字体变小', onclick: () => { fontSize = Math.max(7, fontSize - 1); draw(); } }, icon('zoomOut', 14)),
      h('button', { class: 'btn small', onclick: () => { void navigator.clipboard.writeText(toNewick(tree)); } }, icon('copy', 14), 'Newick')),
    h('div', { class: 'view-body scroll' }, box),
    extra?.matrixText ? h('details', { class: 'view-details' }, h('summary', null, '距离矩阵'), h('pre', { class: 'report-text' }, extra.matrixText)) : null));
  requestAnimationFrame(draw);
  return {
    onResize: draw,
    exportData: () => ({ defaultName: title.replace(/[\\/:*?"<>|\s—（）()]+/g, '_'), svg, text: toNewick(tree), png: () => svgToPng(svg) }),
  };
}
