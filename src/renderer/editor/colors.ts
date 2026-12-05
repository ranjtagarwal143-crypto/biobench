/**
 * Residue colour schemes. Each scheme maps an upper-case residue to a background colour.
 */
import type { ColorSchemeId } from '../contracts.ts';

const NT: Record<string, string> = { A: '#5fd068', C: '#ffb347', G: '#f06a5f', T: '#5aa0f0', U: '#5aa0f0', N: '#c9ced6', R: '#b9d98a', Y: '#a0c4f0', S: '#f5c99a', W: '#a8dcc8', K: '#d6b3ea', M: '#f0d78a', B: '#d0d0d0', D: '#d0d0d0', H: '#d0d0d0', V: '#d0d0d0' };

const CLUSTAL: Record<string, string> = {};
for (const c of 'AILMFWV') CLUSTAL[c] = '#80a0f0';
for (const c of 'KR') CLUSTAL[c] = '#f05050';
for (const c of 'DE') CLUSTAL[c] = '#c048c0';
for (const c of 'NQST') CLUSTAL[c] = '#4cc04c';
CLUSTAL.C = '#f08080'; CLUSTAL.G = '#f09048'; CLUSTAL.P = '#d8d800';
for (const c of 'HY') CLUSTAL[c] = '#20b0b0';

const ZAPPO: Record<string, string> = {};
for (const c of 'ILVAM') ZAPPO[c] = '#ffafaf';
for (const c of 'FWY') ZAPPO[c] = '#ffc800';
for (const c of 'KRH') ZAPPO[c] = '#7a7aff';
for (const c of 'DE') ZAPPO[c] = '#ff4b4b';
for (const c of 'STNQ') ZAPPO[c] = '#5ce65c';
for (const c of 'PG') ZAPPO[c] = '#ff5cff';
ZAPPO.C = '#ffff40';

const TAYLOR: Record<string, string> = {
  A: '#ccff00', R: '#0000ff', N: '#cc00ff', D: '#ff0000', C: '#ffff00', Q: '#ff00cc', E: '#ff0066', G: '#ff9900', H: '#0066ff', I: '#66ff00',
  L: '#33ff00', K: '#6600ff', M: '#00ff00', F: '#00ff66', P: '#ffcc00', S: '#ff3300', T: '#ff6600', W: '#00ccff', Y: '#00ffcc', V: '#99ff00',
};

const KD: Record<string, number> = { A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2 };
const HYDRO: Record<string, string> = {};
for (const [k, v] of Object.entries(KD)) {
  const t = (v + 4.5) / 9; // 0 hydrophilic .. 1 hydrophobic
  const r = Math.round(80 + 175 * t), b = Math.round(255 - 175 * t), g = Math.round(110 + 40 * (1 - Math.abs(t - 0.5) * 2));
  HYDRO[k] = `rgb(${r},${g},${b})`;
}

export const SCHEMES: Record<ColorSchemeId, { label: string; colors: Record<string, string> }> = {
  nucleotide: { label: '核苷酸', colors: NT },
  clustal: { label: 'ClustalX', colors: CLUSTAL },
  zappo: { label: 'Zappo (理化性质)', colors: ZAPPO },
  taylor: { label: 'Taylor', colors: TAYLOR },
  hydrophobicity: { label: '疏水性', colors: HYDRO },
  mono: { label: '单色', colors: {} },
};

export function residueColor(scheme: ColorSchemeId, ch: string): string | null {
  const u = ch.toUpperCase();
  return SCHEMES[scheme].colors[u] ?? null;
}

/** Darker variant of a colour for letters drawn on the plain background. */
export function letterColor(bg: string, dark: boolean): string {
  const m = /^#([0-9a-f]{6})$/i.exec(bg);
  let r: number, g: number, b: number;
  if (m) { const n = parseInt(m[1]!, 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
  else { const k = /rgb\((\d+),(\d+),(\d+)\)/.exec(bg); if (!k) return bg; r = +k[1]!; g = +k[2]!; b = +k[3]!; }
  const f = dark ? 1.0 : 0.62;
  return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
}
