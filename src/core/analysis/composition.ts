/**
 * Sequence composition reports (nucleotide and protein).
 */
import type { TextReport } from '../types.ts';
import { ungap } from '../seq/alphabet.ts';
import { AA3 } from '../seq/genetic-code.ts';
import { oligoProperties } from './primer.ts';
import { gravy, isoelectricPoint, netCharge, proteinMW } from './protein.ts';

function pct(n: number, d: number): string { return d ? ((100 * n) / d).toFixed(2) : '0.00'; }

export function nucleotideCounts(residues: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ch of ungap(residues).toUpperCase()) out[ch] = (out[ch] ?? 0) + 1;
  return out;
}

export function nucleotideStats(residues: string, name: string): TextReport {
  const s = ungap(residues).toUpperCase();
  const L = s.length;
  const cnt = nucleotideCounts(s);
  const rna = (cnt.U ?? 0) > (cnt.T ?? 0);
  const bases = rna ? ['A', 'C', 'G', 'U'] : ['A', 'C', 'G', 'T'];
  const lines = [`序列: ${name}`, `长度: ${L} ${rna ? 'nt (RNA)' : 'bp'}`, '', '碱基    数量      摩尔%'];
  for (const b of bases) lines.push(`${b.padEnd(6)}${String(cnt[b] ?? 0).padStart(8)}   ${pct(cnt[b] ?? 0, L).padStart(7)}`);
  const amb = Object.keys(cnt).filter(k => !bases.includes(k)).sort();
  for (const b of amb) lines.push(`${b.padEnd(6)}${String(cnt[b]).padStart(8)}   ${pct(cnt[b]!, L).padStart(7)}`);
  const gc = (cnt.G ?? 0) + (cnt.C ?? 0) + (cnt.S ?? 0);
  const at = (cnt.A ?? 0) + (cnt.T ?? 0) + (cnt.U ?? 0) + (cnt.W ?? 0);
  lines.push('', `G+C: ${gc}  (${pct(gc, L)} %)`, `A+${rna ? 'U' : 'T'}: ${at}  (${pct(at, L)} %)`);
  // molecular weights
  const A = cnt.A ?? 0, C = cnt.C ?? 0, G = cnt.G ?? 0, T = (cnt.T ?? 0) + (cnt.U ?? 0);
  const other = L - A - C - G - T;
  const ss = rna
    ? A * 329.2 + (cnt.U ?? 0) * 306.2 + C * 305.2 + G * 345.2 + other * 321.5 + 159
    : A * 313.21 + T * 304.2 + C * 289.18 + G * 329.21 + other * 308.95 - 61.96;
  const comp = T * 313.21 + A * 304.2 + G * 289.18 + C * 329.21 + other * 308.95 - 61.96;
  lines.push('', `分子量 (单链): ${ss.toFixed(2)} g/mol`);
  if (!rna) lines.push(`分子量 (双链): ${(ss + comp).toFixed(2)} g/mol`);
  if (L <= 120 && L > 0) {
    const p = oligoProperties(s);
    lines.push('', `Tm (最近邻, 50 mM Na+, 250 nM): ${p.tmNN.toFixed(1)} °C`, `消光系数 (260 nm): ${p.extinction260} M^-1 cm^-1`);
  } else if (L > 0) {
    lines.push('', `Tm 估算 (50 mM Na+): ${(81.5 + 16.6 * Math.log10(0.05) + 0.41 * (100 * gc / L) - 600 / L).toFixed(1)} °C`);
  }
  // dinucleotides
  if (L > 1) {
    const di: Record<string, number> = {};
    for (let i = 0; i + 1 < L; i++) { const k = s.slice(i, i + 2); if (/^[ACGTU]{2}$/.test(k)) di[k] = (di[k] ?? 0) + 1; }
    lines.push('', '二核苷酸频率:');
    let row = '';
    bases.forEach((x, i) => {
      row = '';
      for (const y of bases) row += `${x}${y} ${String(di[x + y] ?? 0).padStart(6)}   `;
      lines.push(row);
      void i;
    });
  }
  return { kind: 'text', title: `核苷酸组成 — ${name}`, text: lines.join('\n') };
}

export function proteinStats(residues: string, name: string): TextReport {
  const s = ungap(residues).toUpperCase().replace(/\*/g, '');
  const L = s.length;
  const cnt: Record<string, number> = {};
  for (const ch of s) cnt[ch] = (cnt[ch] ?? 0) + 1;
  const lines = [`序列: ${name}`, `长度: ${L} aa`, '', '氨基酸         数量     摩尔%'];
  const order = 'ARNDCQEGHILKMFPSTWYV'.split('');
  for (const a of order) lines.push(`${a} ${(AA3[a] ?? '').padEnd(4)}${String(cnt[a] ?? 0).padStart(12)}   ${pct(cnt[a] ?? 0, L).padStart(7)}`);
  for (const a of Object.keys(cnt).filter(k => !order.includes(k)).sort()) lines.push(`${a} ${(AA3[a] ?? '???').padEnd(4)}${String(cnt[a]).padStart(12)}   ${pct(cnt[a]!, L).padStart(7)}`);
  const W = cnt.W ?? 0, Y = cnt.Y ?? 0, Cc = cnt.C ?? 0;
  const ext = W * 5500 + Y * 1490;
  const extCys = ext + Math.floor(Cc / 2) * 125;
  const mw = proteinMW(s);
  const neg = (cnt.D ?? 0) + (cnt.E ?? 0), pos = (cnt.K ?? 0) + (cnt.R ?? 0);
  const ali = L ? (100 * ((cnt.A ?? 0) + 2.9 * (cnt.V ?? 0) + 3.9 * ((cnt.I ?? 0) + (cnt.L ?? 0)))) / L : 0;
  lines.push('',
    `分子量 (平均):     ${mw.toFixed(2)} Da`,
    `分子量 (单同位素): ${proteinMW(s, true).toFixed(4)} Da`,
    `等电点 pI:         ${isoelectricPoint(s).toFixed(2)}  (EMBOSS pK)`,
    `pH 7.0 净电荷:     ${netCharge(s, 7).toFixed(2)}`,
    `带负电残基 (D+E):  ${neg}`,
    `带正电残基 (K+R):  ${pos}`,
    `消光系数 (280 nm): ${extCys} M^-1 cm^-1 (Cys 全部成对)；${ext} (Cys 全部还原)`,
    `Abs 0.1% (=1 g/L): ${mw ? (extCys / mw).toFixed(3) : '0'}`,
    `脂肪族指数:        ${ali.toFixed(2)}`,
    `GRAVY:             ${gravy(s).toFixed(3)}`,
  );
  return { kind: 'text', title: `蛋白质组成 — ${name}`, text: lines.join('\n') };
}
