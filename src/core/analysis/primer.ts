/**
 * Oligonucleotide properties: Tm (basic, salt-adjusted, nearest-neighbor SantaLucia 1998),
 * molecular weight, extinction coefficient, ΔG, hairpins and primer dimers.
 */
import { reverseComplement } from '../seq/alphabet.ts';

export interface OligoProps {
  length: number; gc: number; tmBasic: number; tmSalt: number; tmNN: number;
  mw: number; extinction260: number; nmolPerOD: number; ugPerOD: number; deltaG: number;
  deltaH: number; deltaS: number;
}

/** SantaLucia (1998) unified nearest-neighbor parameters: ΔH kcal/mol, ΔS cal/(K·mol). */
const NN: Record<string, [number, number]> = {
  AA: [-7.9, -22.2], TT: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3],
  CA: [-8.5, -22.7], TG: [-8.5, -22.7], GT: [-8.4, -22.4], AC: [-8.4, -22.4],
  CT: [-7.8, -21.0], AG: [-7.8, -21.0], GA: [-8.2, -22.2], TC: [-8.2, -22.2],
  CG: [-10.6, -27.2], GC: [-9.8, -24.4], GG: [-8.0, -19.9], CC: [-8.0, -19.9],
};

/** Nearest-neighbor extinction coefficients at 260 nm (single strand DNA), M^-1 cm^-1. */
const EXT_NN: Record<string, number> = {
  AA: 27400, AC: 21200, AG: 25000, AT: 22800, CA: 21200, CC: 14600, CG: 18000, CT: 15200,
  GA: 25200, GC: 17600, GG: 21600, GT: 20000, TA: 23400, TC: 16200, TG: 19000, TT: 16800,
};
const EXT_1: Record<string, number> = { A: 15400, C: 7400, G: 11500, T: 8700 };

export const DEFAULT_CONDITIONS = { naMM: 50, mgMM: 0, dntpMM: 0, oligoNM: 250 };

function clean(oligo: string): string {
  return oligo.toUpperCase().replace(/U/g, 'T').replace(/[^ACGTRYSWKMBDHVN]/g, '');
}

function isSelfComplementary(s: string): boolean {
  return s === reverseComplement(s);
}

export function oligoProperties(oligo: string, cond: { naMM?: number; mgMM?: number; dntpMM?: number; oligoNM?: number } = {}): OligoProps {
  const s = clean(oligo);
  const N = s.length;
  const c = { ...DEFAULT_CONDITIONS, ...cond };
  const count = (ch: string) => s.split(ch).length - 1;
  const A = count('A'), C = count('C'), G = count('G'), T = count('T');
  const gcN = G + C + count('S');
  const gc = N ? (100 * gcN) / N : 0;
  // basic (Wallace for short oligos, Marmur-Doty style otherwise)
  const tmBasic = N < 14 ? 2 * (A + T) + 4 * (G + C) : 64.9 + (41 * (gcN - 16.4)) / N;
  // salt-adjusted
  const na = c.naMM / 1000;
  const tmSalt = N ? 81.5 + 16.6 * Math.log10(na) + 0.41 * gc - 600 / N : 0;
  // nearest neighbor
  let dH = 0, dS = 0;
  for (let i = 0; i + 1 < N; i++) {
    const p = NN[s.slice(i, i + 2)];
    if (p) { dH += p[0]; dS += p[1]; }
  }
  for (const end of [s[0], s[N - 1]]) {
    if (end === 'G' || end === 'C') { dH += 0.1; dS += -2.8; } else if (end) { dH += 2.3; dS += 4.1; }
  }
  const self = N > 0 && isSelfComplementary(s);
  if (self) dS += -1.4;
  // monovalent-equivalent salt (von Ahsen 2001)
  const naEq = na + 0.12 * Math.sqrt(Math.max(0, c.mgMM - c.dntpMM) / 1000);
  const dSsalt = dS + 0.368 * Math.max(0, N - 1) * Math.log(naEq);
  const ct = c.oligoNM * 1e-9;
  const R = 1.987;
  const tmNN = N >= 2 ? (dH * 1000) / (dSsalt + R * Math.log(self ? ct : ct / 4)) - 273.15 : 0;
  const deltaG = dH - (310.15 * dSsalt) / 1000;
  // molecular weight (anhydrous, OligoCalc)
  const others = N - A - C - G - T;
  const mw = N ? A * 313.21 + T * 304.2 + C * 289.18 + G * 329.21 + others * 308.95 - 61.96 : 0;
  // extinction coefficient (nearest neighbor)
  let ext = 0;
  if (N === 1) ext = EXT_1[s] ?? 10000;
  else {
    for (let i = 0; i + 1 < N; i++) ext += EXT_NN[s.slice(i, i + 2)] ?? 18000;
    for (let i = 1; i + 1 < N; i++) ext -= EXT_1[s[i]!] ?? 10000;
  }
  const nmolPerOD = ext ? 1e6 / ext : 0;
  const ugPerOD = (nmolPerOD * mw) / 1000;
  return { length: N, gc, tmBasic, tmSalt, tmNN, mw, extinction260: ext, nmolPerOD, ugPerOD, deltaG, deltaH: dH, deltaS: dSsalt };
}

const PAIR: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' };

function pairs(a: string, b: string): boolean { return PAIR[a] === b; }

/** Dimer alignments of a (5'->3') against b (5'->3', drawn 3'->5'); score = 2 per GC + 1 per AT pair (consecutive-weighted). */
export function primerDimer(a0: string, b0: string, minScore = 6): Array<{ score: number; text: string }> {
  const a = clean(a0), b = clean(b0);
  const br = b.split('').reverse().join(''); // 3'->5'
  const out: Array<{ score: number; text: string }> = [];
  for (let off = -(br.length - 3); off <= a.length - 3; off++) {
    let score = 0, run = 0, best = 0, line = '';
    const start = Math.min(0, off), end = Math.max(a.length, off + br.length);
    for (let i = start; i < end; i++) {
      const x = a[i] ?? '', y = br[i - off] ?? '';
      if (x && y && pairs(x, y)) { run += x === 'G' || x === 'C' ? 2 : 1; line += '|'; } else { best = Math.max(best, run); run = 0; line += ' '; }
      if (x && y && pairs(x, y)) score += x === 'G' || x === 'C' ? 2 : 1;
    }
    best = Math.max(best, run);
    if (best >= minScore) {
      const pad = (n: number) => ' '.repeat(Math.max(0, n));
      const top = pad(off < 0 ? -off : 0) + "5'-" + a + "-3'";
      const mid = pad(3) + line.replace(/\s+$/, '');
      const bot = pad(off > 0 ? off : 0) + "3'-" + br + "-5'";
      out.push({ score: best, text: [top, mid, bot].join('\n') });
    }
  }
  out.sort((x, y) => y.score - x.score);
  return out.slice(0, 10);
}

export function selfComplementarity(oligo: string): { hairpins: Array<{ stem: number; loop: number; dg: number; text: string }>; dimers: Array<{ score: number; text: string }> } {
  const s = clean(oligo);
  const hairpins: Array<{ stem: number; loop: number; dg: number; text: string }> = [];
  const N = s.length;
  for (let i = 0; i < N; i++) {
    for (let loop = 3; loop <= 12; loop++) {
      // stem: s[i-k..i] pairs with s[i+loop+1 .. i+loop+1+k]
      let k = 0;
      while (i - k >= 0 && i + loop + 1 + k < N && pairs(s[i - k]!, s[i + loop + 1 + k]!)) k++;
      if (k >= 4) {
        const a = i - k + 1, b = i + loop + 1 + k;
        let dg = 0;
        for (let q = a; q < i; q++) { const p = NN[s.slice(q, q + 2)]; if (p) dg += p[0] - (310.15 * p[1]) / 1000; }
        dg += loop <= 3 ? 3.5 : 3.5 + 1.75 * 0.0019872 * 310.15 * Math.log(loop / 3);
        const stemL = s.slice(a, i + 1), loopS = s.slice(i + 1, i + 1 + loop), stemR = s.slice(i + 1 + loop, b);
        hairpins.push({ stem: k, loop, dg, text: `${s.slice(0, a)}[${stemL}]${loopS.toLowerCase()}[${stemR}]${s.slice(b)}` });
      }
    }
  }
  hairpins.sort((x, y) => x.dg - y.dg);
  return { hairpins: hairpins.slice(0, 10), dimers: primerDimer(s, s, 6) };
}

export function oligoReport(name: string, oligo: string, cond: { naMM?: number; mgMM?: number; dntpMM?: number; oligoNM?: number } = {}): string {
  const p = oligoProperties(oligo, cond);
  const c = { ...DEFAULT_CONDITIONS, ...cond };
  const sc = selfComplementarity(oligo);
  const lines = [
    `寡核苷酸: ${name}`, `序列 (5'->3'): ${clean(oligo)}`, '',
    `长度              ${p.length} nt`,
    `GC 含量           ${p.gc.toFixed(1)} %`,
    `Tm (基本公式)     ${p.tmBasic.toFixed(1)} °C`,
    `Tm (盐校正)       ${p.tmSalt.toFixed(1)} °C   [Na+ ${c.naMM} mM]`,
    `Tm (最近邻)       ${p.tmNN.toFixed(1)} °C   [SantaLucia 1998; Na+ ${c.naMM} mM, Mg2+ ${c.mgMM} mM, dNTP ${c.dntpMM} mM, 寡核苷酸 ${c.oligoNM} nM]`,
    `ΔH / ΔS           ${p.deltaH.toFixed(1)} kcal/mol / ${p.deltaS.toFixed(1)} cal/(K·mol)`,
    `ΔG (37 °C)        ${p.deltaG.toFixed(2)} kcal/mol`,
    `分子量            ${p.mw.toFixed(1)} g/mol`,
    `消光系数 (260nm)  ${p.extinction260} M^-1 cm^-1`,
    `1 OD260 =         ${p.nmolPerOD.toFixed(2)} nmol = ${p.ugPerOD.toFixed(2)} µg`,
    '', '--- 发夹结构 (茎 ≥ 4 bp) ---',
  ];
  if (!sc.hairpins.length) lines.push('无');
  for (const h of sc.hairpins.slice(0, 5)) lines.push(`茎 ${h.stem} bp, 环 ${h.loop} nt, ΔG≈${h.dg.toFixed(1)}: ${h.text}`);
  lines.push('', '--- 自身二聚体 ---');
  if (!sc.dimers.length) lines.push('无');
  for (const d of sc.dimers.slice(0, 3)) lines.push(`得分 ${d.score}`, d.text, '');
  return lines.join('\n');
}
