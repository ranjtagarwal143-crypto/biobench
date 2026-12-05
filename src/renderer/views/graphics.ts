/**
 * Graphic views: dot plot, chromatogram (trace), plasmid map and RNA structure.
 */
import type { DotPlotResult } from '../../core/analysis/dotplot.ts';
import type { TraceData } from '../../core/trace/trace.ts';
import { reverseComplementTrace, qualityTrim } from '../../core/trace/trace.ts';
import type { PlasmidLayout } from '../../core/plasmid/layout.ts';
import type { RnaFold } from '../../core/analysis/rna.ts';
import type { ViewHandle } from '../contracts.ts';
import { canvasToPng, escapeHtml, h, icon, svgToPng } from '../ui/dom.ts';

function bar(title: string, ...items: Array<HTMLElement | null>): HTMLElement {
  return h('div', { class: 'view-bar' }, h('div', { class: 'view-title' }, title), ...items);
}

/* ------------------------------------------------------------------ dot plot */

export function renderDotPlot(r: DotPlotResult, nameA: string, nameB: string, el: HTMLElement): ViewHandle {
  const canvas = h('canvas', { class: 'plot-canvas' });
  const box = h('div', { class: 'canvas-box' }, canvas);
  const info = h('div', { class: 'view-note' }, `窗口 ${r.window}，严格度 ${r.stringency}，点数 ${r.count}${r.truncated ? '（已截断）' : ''}`);
  const draw = () => {
    const m = { l: 70, t: 40, r: 20, b: 20 };
    const size = Math.max(240, Math.min(box.clientWidth - m.l - m.r, box.clientHeight - m.t - m.b) - 20);
    const dpr = window.devicePixelRatio || 1;
    const W = size + m.l + m.r, H = size + m.t + m.b;
    canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const sx = size / Math.max(1, r.lenB), sy = size / Math.max(1, r.lenA);
    g.fillStyle = '#1d4ed8';
    const d = Math.max(1, Math.min(sx, sy));
    for (let k = 0; k < r.dots.length; k += 2) g.fillRect(m.l + r.dots[k + 1]! * sx, m.t + r.dots[k]! * sy, d, d);
    g.strokeStyle = '#555'; g.strokeRect(m.l + 0.5, m.t + 0.5, size, size);
    g.fillStyle = '#333'; g.font = '12px Segoe UI, Microsoft YaHei, sans-serif';
    g.textAlign = 'center'; g.fillText(`${nameB} (${r.lenB})`, m.l + size / 2, 16);
    g.save(); g.translate(18, m.t + size / 2); g.rotate(-Math.PI / 2); g.fillText(`${nameA} (${r.lenA})`, 0, 0); g.restore();
    g.font = '10px Segoe UI, sans-serif';
    const ticks = 5;
    for (let i = 0; i <= ticks; i++) {
      const vb = Math.round((r.lenB * i) / ticks), va = Math.round((r.lenA * i) / ticks);
      g.textAlign = 'center'; g.fillText(String(vb), m.l + (size * i) / ticks, m.t - 6);
      g.textAlign = 'right'; g.fillText(String(va), m.l - 4, m.t + (size * i) / ticks + 3);
    }
  };
  el.append(h('div', { class: 'view' }, bar(`点图: ${nameA} × ${nameB}`), info, h('div', { class: 'view-body' }, box)));
  requestAnimationFrame(draw);
  return { onResize: draw, exportData: () => ({ defaultName: `dotplot_${nameA}_${nameB}`, png: () => canvasToPng(canvas) }) };
}

/* ------------------------------------------------------------------ chromatogram */

const TRACE_COLORS: Record<string, string> = { A: '#16a34a', C: '#2563eb', G: '#111827', T: '#dc2626' };

export function renderTrace(t0: TraceData, el: HTMLElement, onUseSequence?: (bases: string, name: string) => void): ViewHandle {
  let t = t0;
  let xScale = 2, yScale = 1;
  const canvas = h('canvas', { class: 'trace-canvas' });
  const scroller = h('div', { class: 'trace-scroll' }, canvas);
  const trimInfo = h('span', { class: 'muted small' });
  const draw = () => {
    const n = t.sampleCount;
    const H = Math.max(200, scroller.clientHeight - 18);
    const W = Math.ceil(n * xScale) + 40;
    const dpr = window.devicePixelRatio || 1;
    const maxW = Math.floor(32000 / dpr);
    const w = Math.min(W, maxW);
    canvas.width = w * dpr; canvas.height = H * dpr; canvas.style.width = `${w}px`; canvas.style.height = `${H}px`;
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, H);
    let maxV = 1;
    for (const k of ['A', 'C', 'G', 'T'] as const) { const a = t.channels[k]; for (let i = 0; i < a.length; i++) if (a[i]! > maxV) maxV = a[i]!; }
    const top = 46, bottom = H - 10;
    const Y = (v: number) => bottom - Math.min(1, (v / maxV) * yScale) * (bottom - top);
    for (const k of ['A', 'C', 'G', 'T'] as const) {
      const a = t.channels[k];
      g.strokeStyle = TRACE_COLORS[k]!; g.lineWidth = 1.1; g.beginPath();
      for (let i = 0; i < a.length; i++) { const x = 20 + i * xScale; if (x > w) break; if (i) g.lineTo(x, Y(a[i]!)); else g.moveTo(x, Y(a[i]!)); }
      g.stroke();
    }
    g.font = 'bold 12px Consolas, monospace'; g.textAlign = 'center';
    const tr = qualityTrim(t);
    for (let i = 0; i < t.bases.length; i++) {
      const x = 20 + (t.peaks[i] ?? 0) * xScale;
      if (x > w) break;
      const b = t.bases[i]!.toUpperCase();
      const q = t.quality[i];
      if (q !== undefined) { g.fillStyle = q >= 30 ? '#bfdbfe' : q >= 20 ? '#fde68a' : '#fecaca'; const hq = Math.min(16, q / 3); g.fillRect(x - 4, 30 - hq, 8, hq); }
      g.fillStyle = i < tr.start || i >= tr.end ? '#9ca3af' : (TRACE_COLORS[b] ?? '#7c3aed');
      g.fillText(b, x, 42);
      if ((i + 1) % 10 === 0) { g.fillStyle = '#6b7280'; g.font = '10px Segoe UI, sans-serif'; g.fillText(String(i + 1), x, 12); g.font = 'bold 12px Consolas, monospace'; }
    }
    trimInfo.textContent = `碱基 ${t.bases.length} · 采样点 ${t.sampleCount} · 建议保留 ${tr.start + 1}–${tr.end}（Q≥20 窗口）${t.meta.reversed === '1' ? ' · 已反向互补' : ''}`;
  };
  el.append(h('div', { class: 'view' },
    bar(`色谱图: ${t.name}`,
      h('button', { class: 'btn small', title: '横向放大', onclick: () => { xScale = Math.min(10, xScale * 1.4); draw(); } }, icon('zoomIn', 14), '横向'),
      h('button', { class: 'btn small', title: '横向缩小', onclick: () => { xScale = Math.max(0.3, xScale / 1.4); draw(); } }, icon('zoomOut', 14)),
      h('button', { class: 'btn small', title: '纵向放大', onclick: () => { yScale = Math.min(8, yScale * 1.4); draw(); } }, icon('zoomIn', 14), '纵向'),
      h('button', { class: 'btn small', title: '纵向缩小', onclick: () => { yScale = Math.max(0.2, yScale / 1.4); draw(); } }, icon('zoomOut', 14)),
      h('button', { class: 'btn small', onclick: () => { t = reverseComplementTrace(t); draw(); } }, '反向互补'),
      onUseSequence ? h('button', { class: 'btn small', onclick: () => { const tr = qualityTrim(t); onUseSequence(t.bases.slice(tr.start, tr.end), `${t.name}_trimmed`); } }, '质量修剪后打开') : null,
      trimInfo),
    h('div', { class: 'view-body' }, scroller)));
  requestAnimationFrame(draw);
  return { onResize: draw, exportData: () => ({ defaultName: t.name, png: () => canvasToPng(canvas), text: `>${t.name}\n${t.bases}\n` }) };
}

/* ------------------------------------------------------------------ plasmid */

export function plasmidSvg(L: PlasmidLayout, size: number): string {
  const cx = size / 2, cy = size / 2, R = size * 0.3;
  const ang = (pos: number) => (pos / L.length) * 2 * Math.PI - Math.PI / 2;
  const pt = (pos: number, r: number) => [cx + r * Math.cos(ang(pos)), cy + r * Math.sin(ang(pos))] as const;
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" font-family="Segoe UI, Microsoft YaHei, sans-serif"><rect width="100%" height="100%" fill="#fff"/>`];
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#374151" stroke-width="2"/>`);
  parts.push(`<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="16" font-weight="600">${escapeHtml(L.name)}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="12" fill="#555">${L.length} bp</text>`);
  for (const tk of L.ticks) {
    const [x1, y1] = pt(tk, R), [x2, y2] = pt(tk, R - 6), [x3, y3] = pt(tk, R - 18);
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#6b7280"/><text x="${x3}" y="${y3}" font-size="9" fill="#6b7280" text-anchor="middle" dominant-baseline="middle">${tk}</text>`);
  }
  for (const a of L.arcs) {
    const r = R + 12 + a.track * 14;
    let e = a.end; if (e <= a.start) e += L.length;
    const large = (e - a.start) / L.length > 0.5 ? 1 : 0;
    const [x1, y1] = pt(a.start, r), [x2, y2] = pt(e, r);
    parts.push(`<path d="M${x1},${y1}A${r},${r} 0 ${large} 1 ${x2},${y2}" fill="none" stroke="${a.color}" stroke-width="9" stroke-opacity="0.85"><title>${escapeHtml(`${a.kind} ${a.label} ${a.start + 1}..${a.end}`)}</title></path>`);
    if (a.strand !== 0) {
      const tip = a.strand === 1 ? e : a.start;
      const back = a.strand === 1 ? Math.max(a.start, e - L.length * 0.012) : Math.min(e, a.start + L.length * 0.012);
      const [tx, ty] = pt(tip, r), [b1x, b1y] = pt(back, r + 7), [b2x, b2y] = pt(back, r - 7);
      parts.push(`<path d="M${b1x},${b1y}L${tx},${ty}L${b2x},${b2y}Z" fill="${a.color}"/>`);
    }
    const mid = (a.start + e) / 2;
    const [lx, ly] = pt(mid, r + 12);
    const deg = (ang(mid) * 180) / Math.PI;
    const anchor = Math.cos(ang(mid)) >= 0 ? 'start' : 'end';
    parts.push(`<text x="${lx}" y="${ly}" font-size="10" fill="#111" text-anchor="${anchor}" dominant-baseline="middle">${escapeHtml(a.label)}</text>`);
    void deg;
  }
  const outer = R + 20 + Math.max(0, ...L.arcs.map(a => a.track + 1)) * 14;
  for (const lb of L.labels) {
    const pos = (lb.angle / 360) * L.length;
    const [x1, y1] = pt(pos, R), [x2, y2] = pt(pos, outer + lb.track * 11);
    const anchor = Math.cos(ang(pos)) >= 0 ? 'start' : 'end';
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9ca3af" stroke-width="0.7"/><text x="${x2 + (anchor === 'start' ? 3 : -3)}" y="${y2}" font-size="9.5" fill="#b91c1c" text-anchor="${anchor}" dominant-baseline="middle">${escapeHtml(lb.text)}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

export function renderPlasmid(L: PlasmidLayout, el: HTMLElement): ViewHandle {
  const box = h('div', { class: 'svg-box center' });
  let svg = '';
  const draw = () => { svg = plasmidSvg(L, Math.max(420, Math.min(box.clientWidth, box.clientHeight) - 10)); box.innerHTML = svg; };
  el.append(h('div', { class: 'view' }, bar(`质粒图谱: ${L.name}`, h('span', { class: 'muted small' }, `${L.arcs.length} 个特征 · ${L.labels.length} 个酶切位点`)), h('div', { class: 'view-body' }, box)));
  requestAnimationFrame(draw);
  return { onResize: draw, exportData: () => ({ defaultName: `${L.name}_map`, svg, png: () => svgToPng(svg) }) };
}

/* ------------------------------------------------------------------ RNA */

export function rnaSvg(seq: string, f: RnaFold, size: number): string {
  const n = seq.length;
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${size * 2}" height="${size}" viewBox="0 0 ${size * 2} ${size}" font-family="Consolas, monospace"><rect width="100%" height="100%" fill="#fff"/>`];
  // circle plot (left)
  const cx = size / 2, cy = size / 2, R = size * 0.4;
  const P = (i: number) => [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)] as const;
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#d1d5db"/>`);
  for (const [i, j] of f.pairs) {
    const [x1, y1] = P(i), [x2, y2] = P(j);
    const gc = (seq[i] === 'G' && seq[j] === 'C') || (seq[i] === 'C' && seq[j] === 'G');
    parts.push(`<path d="M${x1},${y1}Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${gc ? '#2563eb' : '#16a34a'}" stroke-width="1"/>`);
  }
  if (n <= 400) for (let i = 0; i < n; i++) {
    const [x, y] = [cx + (R + 9) * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + (R + 9) * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)];
    parts.push(`<text x="${x}" y="${y}" font-size="${n > 200 ? 6 : 9}" text-anchor="middle" dominant-baseline="middle" fill="#374151">${seq[i]}</text>`);
  }
  // arc diagram (right)
  const x0 = size + 20, w = size - 40, base = size * 0.75;
  const X = (i: number) => x0 + (i / Math.max(1, n - 1)) * w;
  parts.push(`<line x1="${x0}" x2="${x0 + w}" y1="${base}" y2="${base}" stroke="#9ca3af"/>`);
  for (const [i, j] of f.pairs) {
    const r = (X(j) - X(i)) / 2;
    parts.push(`<path d="M${X(i)},${base}A${r},${r} 0 0 1 ${X(j)},${base}" fill="none" stroke="#7c3aed" stroke-width="0.9"/>`);
  }
  parts.push(`<text x="${x0}" y="${base + 20}" font-size="11" fill="#333">1</text><text x="${x0 + w}" y="${base + 20}" font-size="11" text-anchor="end" fill="#333">${n}</text>`);
  parts.push(`<text x="${x0}" y="20" font-size="12" fill="#111" font-family="Segoe UI, Microsoft YaHei, sans-serif">${escapeHtml(f.method)}${f.energy !== null ? `  ΔG ≈ ${f.energy} kcal/mol` : ''} · ${f.pairs.length} 个碱基对</text>`);
  parts.push('</svg>');
  return parts.join('');
}

export function renderRna(name: string, seq: string, f: RnaFold, el: HTMLElement): ViewHandle {
  const box = h('div', { class: 'svg-box' });
  let svg = '';
  const draw = () => { svg = rnaSvg(seq, f, Math.max(360, Math.min(box.clientWidth / 2, box.clientHeight) - 10)); box.innerHTML = svg; };
  const text = `>${name}\n${seq}\n${f.dotBracket}${f.energy !== null ? ` (${f.energy})` : ''}\n`;
  el.append(h('div', { class: 'view' }, bar(`RNA 二级结构: ${name}`, h('button', { class: 'btn small', onclick: () => { void navigator.clipboard.writeText(text); } }, icon('copy', 14), '复制点括号')),
    h('div', { class: 'view-body' }, box), h('pre', { class: 'report-text dotbracket' }, text)));
  requestAnimationFrame(draw);
  return { onResize: draw, exportData: () => ({ defaultName: `${name}_rna`, svg, text, png: () => svgToPng(svg) }) };
}
