/**
 * Generic report views: text, table, chart (SVG) and matrix (heat table).
 */
import type { ChartReport, MatrixReport, Report, TableReport, TextReport } from '../../core/types.ts';
import type { ExportPayload, ViewHandle } from '../contracts.ts';
import { escapeHtml, h, icon, svgToPng } from '../ui/dom.ts';

const SERIES_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4b5563'];

function toolbar(...items: HTMLElement[]): HTMLElement { return h('div', { class: 'view-bar' }, ...items); }
function btn(label: string, ico: string, onclick: () => void): HTMLElement { return h('button', { class: 'btn small', onclick }, icon(ico, 14), label); }

function csvOf(columns: string[], rows: Array<Array<string | number>>): string {
  const q = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [columns.map(q).join(','), ...rows.map(r => r.map(q).join(','))].join('\n') + '\n';
}

export function renderTextReport(r: TextReport, el: HTMLElement): ViewHandle {
  const pre = h('pre', { class: 'report-text', contenteditable: 'false', spellcheck: false }, r.text);
  let wrap = false;
  el.append(h('div', { class: 'view' },
    toolbar(h('div', { class: 'view-title' }, r.title),
      btn('复制', 'copy', () => { void navigator.clipboard.writeText(pre.textContent ?? ''); }),
      btn('自动换行', 'wave', () => { wrap = !wrap; pre.style.whiteSpace = wrap ? 'pre-wrap' : 'pre'; })),
    h('div', { class: 'view-body scroll' }, pre)));
  return { exportData: (): ExportPayload => ({ defaultName: r.title.replace(/[\\/:*?"<>|\s—]+/g, '_'), text: pre.textContent ?? r.text }) };
}

export function renderTableReport(r: TableReport, el: HTMLElement): ViewHandle {
  let rows = r.rows.slice();
  let sortCol = -1, asc = true;
  const tbody = h('tbody');
  const fill = () => {
    tbody.replaceChildren(...rows.map(row => h('tr', null, ...row.map(c => h('td', { class: typeof c === 'number' ? 'num' : '' }, typeof c === 'number' && !Number.isInteger(c) ? String(+c.toFixed(4)) : String(c))))));
  };
  const head = h('tr', null, ...r.columns.map((c, i) => h('th', {
    onclick: () => {
      asc = sortCol === i ? !asc : true; sortCol = i;
      rows = r.rows.slice().sort((a, b) => {
        const x = a[i]!, y = b[i]!;
        const v = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'zh', { numeric: true });
        return asc ? v : -v;
      });
      fill();
    },
  }, c)));
  fill();
  el.append(h('div', { class: 'view' },
    toolbar(h('div', { class: 'view-title' }, `${r.title}（${r.rows.length} 行）`),
      btn('复制', 'copy', () => { void navigator.clipboard.writeText([r.columns.join('\t'), ...rows.map(x => x.join('\t'))].join('\n')); })),
    r.note ? h('div', { class: 'view-note' }, r.note) : null,
    h('div', { class: 'view-body scroll' }, h('table', { class: 'grid-table' }, h('thead', null, head), tbody))));
  return { exportData: () => ({ defaultName: r.title.replace(/[\\/:*?"<>|\s—]+/g, '_'), csv: csvOf(r.columns, rows), text: [r.columns.join('\t'), ...rows.map(x => x.join('\t'))].join('\n') }) };
}

function niceTicks(min: number, max: number, n = 6): number[] {
  if (!(max > min)) { max = min + 1; }
  const span = max - min;
  const step0 = span / n;
  const p = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= step0) ?? 10 * p;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

export function chartSvg(r: ChartReport, width: number, height: number): string {
  const m = { l: 60, r: 20, t: 36, b: 44 };
  const pts = r.series.flatMap(s => s.points);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]).concat((r.refLines ?? []).map(l => l.y));
  const xmin = Math.min(...xs, 0), xmax = Math.max(...xs, 1);
  let ymin = Math.min(...ys, 0), ymax = Math.max(...ys, 0);
  if (ymin === ymax) { ymax = ymin + 1; }
  const pad = (ymax - ymin) * 0.05; ymax += pad; if (ymin < 0) ymin -= pad;
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const X = (x: number) => m.l + ((x - xmin) / (xmax - xmin || 1)) * W;
  const Y = (y: number) => m.t + H - ((y - ymin) / (ymax - ymin)) * H;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="11">`);
  parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  parts.push(`<text x="${m.l}" y="20" font-size="13" font-weight="600" fill="#111">${escapeHtml(r.title)}</text>`);
  for (const t of niceTicks(ymin, ymax)) {
    parts.push(`<line x1="${m.l}" x2="${m.l + W}" y1="${Y(t)}" y2="${Y(t)}" stroke="#e5e7eb"/>`);
    parts.push(`<text x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end" fill="#555">${+t.toFixed(4)}</text>`);
  }
  for (const t of niceTicks(xmin, xmax, 10)) {
    parts.push(`<line x1="${X(t)}" x2="${X(t)}" y1="${m.t + H}" y2="${m.t + H + 4}" stroke="#555"/>`);
    parts.push(`<text x="${X(t)}" y="${m.t + H + 16}" text-anchor="middle" fill="#555">${+t.toFixed(4)}</text>`);
  }
  parts.push(`<rect x="${m.l}" y="${m.t}" width="${W}" height="${H}" fill="none" stroke="#9ca3af"/>`);
  for (const l of r.refLines ?? []) {
    parts.push(`<line x1="${m.l}" x2="${m.l + W}" y1="${Y(l.y)}" y2="${Y(l.y)}" stroke="#9ca3af" stroke-dasharray="4 3"/>`);
    parts.push(`<text x="${m.l + W - 4}" y="${Y(l.y) - 4}" text-anchor="end" fill="#6b7280">${escapeHtml(l.label)}</text>`);
  }
  r.series.forEach((s, i) => {
    const col = SERIES_COLORS[i % SERIES_COLORS.length]!;
    if (!s.points.length) return;
    if (r.chart === 'bar') {
      const bw = Math.max(1, W / Math.max(1, s.points.length) * 0.8);
      for (const [x, y] of s.points) parts.push(`<rect x="${X(x) - bw / 2}" y="${Math.min(Y(y), Y(0))}" width="${bw}" height="${Math.abs(Y(y) - Y(0))}" fill="${col}"/>`);
    } else {
      const d = s.points.map(([x, y], k) => `${k ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('');
      if (r.chart === 'area') parts.push(`<path d="${d}L${X(s.points[s.points.length - 1]![0]).toFixed(1)},${Y(Math.max(0, ymin))}L${X(s.points[0]![0]).toFixed(1)},${Y(Math.max(0, ymin))}Z" fill="${col}" fill-opacity="0.18"/>`);
      parts.push(`<path d="${d}" fill="none" stroke="${col}" stroke-width="1.4"/>`);
    }
  });
  if (r.series.length > 1) r.series.forEach((s, i) => {
    const col = SERIES_COLORS[i % SERIES_COLORS.length]!;
    parts.push(`<rect x="${m.l + 8}" y="${m.t + 8 + i * 16}" width="12" height="3" fill="${col}"/><text x="${m.l + 24}" y="${m.t + 12 + i * 16}" fill="#333">${escapeHtml(s.name)}</text>`);
  });
  parts.push(`<text x="${m.l + W / 2}" y="${height - 8}" text-anchor="middle" fill="#333">${escapeHtml(r.xLabel)}</text>`);
  parts.push(`<text transform="translate(16 ${m.t + H / 2}) rotate(-90)" text-anchor="middle" fill="#333">${escapeHtml(r.yLabel)}</text>`);
  parts.push('</svg>');
  return parts.join('');
}

export function renderChartReport(r: ChartReport, el: HTMLElement): ViewHandle {
  const box = h('div', { class: 'chart-box' });
  const hoverTip = h('div', { class: 'chart-tip' });
  let svg = '';
  const draw = () => {
    const w = Math.max(400, box.clientWidth - 8), hh = Math.max(260, box.clientHeight - 8);
    svg = chartSvg(r, w, hh);
    box.innerHTML = svg;
    box.append(hoverTip);
  };
  box.addEventListener('mousemove', e => {
    const s = r.series[0];
    if (!s || !s.points.length) return;
    const rect = box.getBoundingClientRect();
    const W = Math.max(400, box.clientWidth - 8) - 80;
    const xs = s.points.map(p => p[0]);
    const xmin = Math.min(...xs, 0), xmax = Math.max(...xs, 1);
    const x = xmin + ((e.clientX - rect.left - 60) / W) * (xmax - xmin);
    let best = s.points[0]!;
    for (const p of s.points) if (Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p;
    hoverTip.textContent = `${r.xLabel} ${+best[0].toFixed(2)} : ${+best[1].toFixed(4)}`;
    hoverTip.style.left = `${e.clientX - rect.left + 12}px`; hoverTip.style.top = `${e.clientY - rect.top + 12}px`;
    hoverTip.style.display = 'block';
  });
  box.addEventListener('mouseleave', () => { hoverTip.style.display = 'none'; });
  el.append(h('div', { class: 'view' }, toolbar(h('div', { class: 'view-title' }, r.title)), r.note ? h('div', { class: 'view-note' }, r.note) : null, h('div', { class: 'view-body' }, box)));
  requestAnimationFrame(draw);
  return {
    onResize: draw,
    exportData: () => ({
      defaultName: r.title.replace(/[\\/:*?"<>|\s—（）()]+/g, '_'), svg,
      csv: csvOf(['series', r.xLabel, r.yLabel], r.series.flatMap(s => s.points.map(p => [s.name, p[0], p[1]]))),
      png: () => svgToPng(svg),
    }),
  };
}

function heat(v: number, min: number, max: number): string {
  const t = max > min ? (v - min) / (max - min) : 0;
  const r = Math.round(255 - 180 * t), g = Math.round(255 - 120 * t), b = 255;
  return `rgb(${r},${g},${b})`;
}

export function renderMatrixReport(r: MatrixReport, el: HTMLElement): ViewHandle {
  const vals = r.values.flat();
  const min = Math.min(...vals), max = Math.max(...vals);
  const fmt = (v: number) => r.format === 'percent' ? (100 * v).toFixed(1) : r.format === 'integer' ? String(Math.round(v)) : v.toFixed(4);
  const table = h('table', { class: 'grid-table matrix' },
    h('thead', null, h('tr', null, h('th', null, ''), ...r.labels.map((l, i) => h('th', { title: l }, String(i + 1))))),
    h('tbody', null, ...r.values.map((row, i) => h('tr', null, h('th', { class: 'row-head', title: r.labels[i] }, `${i + 1}. ${r.labels[i]}`),
      ...row.map((v, j) => h('td', { class: 'num', style: { background: i === j ? 'var(--panel)' : heat(v, min, max), color: '#111' } }, fmt(v)))))));
  const text = () => {
    const w = Math.max(...r.labels.map(l => l.length)) + 2;
    return [''.padEnd(w) + r.labels.map((_, i) => String(i + 1).padStart(8)).join(''), ...r.values.map((row, i) => r.labels[i]!.padEnd(w) + row.map(v => fmt(v).padStart(8)).join(''))].join('\n');
  };
  el.append(h('div', { class: 'view' }, toolbar(h('div', { class: 'view-title' }, r.title), btn('复制', 'copy', () => { void navigator.clipboard.writeText(text()); })),
    r.note ? h('div', { class: 'view-note' }, r.note) : null, h('div', { class: 'view-body scroll' }, table)));
  return { exportData: () => ({ defaultName: r.title.replace(/[\\/:*?"<>|\s—（）()]+/g, '_'), text: text(), csv: csvOf(['', ...r.labels], r.values.map((row, i) => [r.labels[i]!, ...row.map(fmt)])) }) };
}

export function renderReport(r: Report, el: HTMLElement): ViewHandle {
  switch (r.kind) {
    case 'text': return renderTextReport(r, el);
    case 'table': return renderTableReport(r, el);
    case 'chart': return renderChartReport(r, el);
    case 'matrix': return renderMatrixReport(r, el);
  }
}
