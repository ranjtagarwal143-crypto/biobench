/**
 * Protein properties: molecular weight, isoelectric point, hydropathy profiles.
 */
import type { ChartReport } from '../types.ts';

/** Average residue masses (ExPASy), Da. */
export const AA_AVG: Record<string, number> = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388, E: 129.1155, Q: 128.1307, G: 57.0519,
  H: 137.1411, I: 113.1594, L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167, S: 87.0782,
  T: 101.1051, W: 186.2132, Y: 163.176, V: 99.1326, U: 150.0388, O: 237.3018,
};
/** Monoisotopic residue masses, Da. */
export const AA_MONO: Record<string, number> = {
  A: 71.03711, R: 156.10111, N: 114.04293, D: 115.02694, C: 103.00919, E: 129.04259, Q: 128.05858, G: 57.02146,
  H: 137.05891, I: 113.08406, L: 113.08406, K: 128.09496, M: 131.04049, F: 147.06841, P: 97.05276, S: 87.03203,
  T: 101.04768, W: 186.07931, Y: 163.06333, V: 99.06841, U: 150.95364, O: 237.14773,
};
const WATER_AVG = 18.01524, WATER_MONO = 18.01056;

function residueMass(c: string, table: Record<string, number>): number {
  const v = table[c];
  if (v !== undefined) return v;
  if (c === 'B') return (table.D! + table.N!) / 2;
  if (c === 'Z') return (table.E! + table.Q!) / 2;
  if (c === 'J') return table.L!;
  return 110 - WATER_AVG; // X / unknown: average residue
}

export function proteinMW(protein: string, mono = false): number {
  const t = mono ? AA_MONO : AA_AVG;
  let m = 0, n = 0;
  for (const ch of protein.toUpperCase()) {
    if (ch === '-' || ch === '*' || ch === '.' || ch === '~' || /\s/.test(ch)) continue;
    m += residueMass(ch, t); n++;
  }
  return n ? m + (mono ? WATER_MONO : WATER_AVG) : 0;
}

interface PkSet { nterm: number; cterm: number; K: number; R: number; H: number; D: number; E: number; C: number; Y: number }
export const PK_SETS: Record<'emboss' | 'expasy' | 'solomon', PkSet> = {
  emboss: { nterm: 8.6, cterm: 3.6, K: 10.8, R: 12.5, H: 6.5, D: 3.9, E: 4.1, C: 8.5, Y: 10.1 },
  expasy: { nterm: 7.5, cterm: 3.55, K: 10.0, R: 12.0, H: 5.98, D: 4.05, E: 4.45, C: 9.0, Y: 10.0 },
  solomon: { nterm: 9.6, cterm: 2.4, K: 10.5, R: 12.5, H: 6.0, D: 3.9, E: 4.3, C: 8.3, Y: 10.1 },
};

export function netCharge(protein: string, pH: number, pkSet: 'emboss' | 'expasy' | 'solomon' = 'emboss'): number {
  const pk = PK_SETS[pkSet];
  const cnt: Record<string, number> = {};
  for (const ch of protein.toUpperCase()) cnt[ch] = (cnt[ch] ?? 0) + 1;
  const pos = (pK: number) => 1 / (1 + Math.pow(10, pH - pK));
  const neg = (pK: number) => -1 / (1 + Math.pow(10, pK - pH));
  let q = pos(pk.nterm) + neg(pk.cterm);
  q += (cnt.K ?? 0) * pos(pk.K) + (cnt.R ?? 0) * pos(pk.R) + (cnt.H ?? 0) * pos(pk.H);
  q += (cnt.D ?? 0) * neg(pk.D) + (cnt.E ?? 0) * neg(pk.E) + (cnt.C ?? 0) * neg(pk.C) + (cnt.Y ?? 0) * neg(pk.Y);
  return q;
}

export function isoelectricPoint(protein: string, pkSet: 'emboss' | 'expasy' | 'solomon' = 'emboss'): number {
  let lo = 0, hi = 14;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (netCharge(protein, mid, pkSet) > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export const HYDROPATHY_SCALES: Record<string, { name: string; values: Record<string, number> }> = {
  kd: { name: 'Kyte & Doolittle', values: { A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2 } },
  hw: { name: 'Hopp & Woods', values: { A: -0.5, R: 3.0, N: 0.2, D: 3.0, C: -1.0, Q: 0.2, E: 3.0, G: 0.0, H: -0.5, I: -1.8, L: -1.8, K: 3.0, M: -1.3, F: -2.5, P: 0.0, S: 0.3, T: -0.4, W: -3.4, Y: -2.3, V: -1.5 } },
  eisenberg: { name: 'Eisenberg consensus', values: { A: 0.62, R: -2.53, N: -0.78, D: -0.9, C: 0.29, Q: -0.85, E: -0.74, G: 0.48, H: -0.4, I: 1.38, L: 1.06, K: -1.5, M: 0.64, F: 1.19, P: 0.12, S: -0.18, T: -0.05, W: 0.81, Y: 0.26, V: 1.08 } },
  ges: { name: 'Engelman (GES)', values: { F: 3.7, M: 3.4, I: 3.1, L: 2.8, V: 2.6, C: 2.0, W: 1.9, A: 1.6, T: 1.2, G: 1.0, S: 0.6, P: -0.2, Y: -0.7, H: -3.0, Q: -4.1, N: -4.8, E: -8.2, K: -8.8, D: -9.2, R: -12.3 } },
};

export function hydropathyProfile(protein: string, scale: string, window: number): ChartReport {
  const sc = HYDROPATHY_SCALES[scale] ?? HYDROPATHY_SCALES.kd!;
  const res = protein.toUpperCase().replace(/[^A-Z]/g, '');
  const w = Math.max(1, Math.min(window, res.length || 1));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i + w <= res.length; i++) {
    let s = 0, n = 0;
    for (let k = i; k < i + w; k++) { const v = sc.values[res[k]!]; if (v !== undefined) { s += v; n++; } }
    pts.push([i + (w + 1) / 2, n ? s / n : 0]);
  }
  return {
    kind: 'chart', chart: 'line', title: `疏水性分布 — ${sc.name}（窗口 ${w}）`, xLabel: '残基位置', yLabel: '疏水性',
    series: [{ name: sc.name, points: pts }], refLines: [{ y: 0, label: '0' }],
  };
}

/** Grand average of hydropathy (Kyte-Doolittle). */
export function gravy(protein: string): number {
  const v = HYDROPATHY_SCALES.kd!.values;
  let s = 0, n = 0;
  for (const ch of protein.toUpperCase()) { const x = v[ch]; if (x !== undefined) { s += x; n++; } }
  return n ? s / n : 0;
}
