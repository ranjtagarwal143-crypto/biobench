/**
 * RNA secondary structure: Nussinov base-pair maximisation and a simplified nearest-neighbor
 * energy minimisation (Zuker-style, Turner stacking energies, length-dependent loop penalties,
 * linear multiloop; no dangles / special loops), plus dot-bracket utilities and covariation.
 */
import type { TableReport } from '../types.ts';
import { isGap, ungap } from '../seq/alphabet.ts';

export interface RnaFold { dotBracket: string; pairs: Array<[number, number]>; energy: number | null; method: string }

const CAN: Record<string, boolean> = { AU: true, UA: true, GC: true, CG: true, GU: true, UG: true };

function prep(seq: string): string {
  return ungap(seq).toUpperCase().replace(/T/g, 'U');
}

function canPair(a: string, b: string): boolean { return !!CAN[a + b]; }

export function foldRna(seq: string, opts: { minLoop?: number; method?: 'nussinov' | 'energy' } = {}): RnaFold {
  const s = prep(seq);
  return (opts.method ?? 'energy') === 'nussinov' ? nussinov(s, opts.minLoop ?? 3) : zuker(s, opts.minLoop ?? 3);
}

function nussinov(s: string, minLoop: number): RnaFold {
  const n = s.length;
  const N = new Int32Array(n * n);
  const at = (i: number, j: number) => (i >= j || i < 0 || j >= n ? 0 : N[i * n + j]!);
  for (let len = minLoop + 1; len < n; len++) {
    for (let i = 0; i + len < n; i++) {
      const j = i + len;
      let best = Math.max(at(i + 1, j), at(i, j - 1));
      if (canPair(s[i]!, s[j]!)) best = Math.max(best, at(i + 1, j - 1) + 1);
      for (let k = i + 1; k < j; k++) best = Math.max(best, at(i, k) + at(k + 1, j));
      N[i * n + j] = best;
    }
  }
  const pairs: Array<[number, number]> = [];
  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    if (i >= j) continue;
    const v = at(i, j);
    if (v === at(i + 1, j)) { stack.push([i + 1, j]); continue; }
    if (v === at(i, j - 1)) { stack.push([i, j - 1]); continue; }
    if (canPair(s[i]!, s[j]!) && j - i > minLoop && v === at(i + 1, j - 1) + 1) { pairs.push([i, j]); stack.push([i + 1, j - 1]); continue; }
    for (let k = i + 1; k < j; k++) if (v === at(i, k) + at(k + 1, j)) { stack.push([i, k], [k + 1, j]); break; }
  }
  return { dotBracket: toDotBracket(n, pairs), pairs: pairs.sort((a, b) => a[0] - b[0]), energy: null, method: 'Nussinov (最大配对数)' };
}

/* ---------------- simplified energy model (kcal/mol, 37 °C) ---------------- */

// stacking of pair (i,j) on (i+1, j-1): key = s[i]+s[j]+s[i+1]+s[j-1] (Turner 1999 WC stacks; GU approx.)
const WC_STACK: Record<string, number> = {
  'AUAU': -0.93, 'AUUA': -1.10, 'UAAU': -1.33, 'CGUA': -2.08, 'CGAU': -2.11, 'GCUA': -2.24, 'GCAU': -2.35, 'CGGC': -2.36, 'GCGC': -3.26, 'GCCG': -3.42,
};
function stackE(a: string, b: string, c: string, d: string): number {
  const k = a + b + c + d;
  if (WC_STACK[k] !== undefined) return WC_STACK[k]!;
  const rev = d + c + b + a; // same stack read from the other strand
  if (WC_STACK[rev] !== undefined) return WC_STACK[rev]!;
  const hasGU = (x: string, y: string) => (x === 'G' && y === 'U') || (x === 'U' && y === 'G');
  if (hasGU(a, b) && hasGU(c, d)) return -0.5;
  return -1.3; // stack involving one GU pair (approximate)
}
const RT = 0.6163;
function hairpinE(n: number): number {
  const t = [Infinity, Infinity, Infinity, 5.4, 5.6, 5.7, 5.4, 6.0, 6.1, 6.2];
  return n < t.length ? t[n]! : 6.2 + 1.75 * RT * Math.log(n / 9);
}
function bulgeE(n: number): number {
  const t = [0, 3.8, 2.8, 3.2, 3.6, 4.0, 4.4];
  return n < t.length ? t[n]! : 4.4 + 1.75 * RT * Math.log(n / 6);
}
function interiorE(n1: number, n2: number): number {
  const n = n1 + n2;
  const base = n <= 4 ? 1.1 : 2.0 + 1.08 * Math.log(n / 6);
  return base + Math.min(3.0, 0.6 * Math.abs(n1 - n2));
}
function terminalAU(a: string, b: string): number { return a === 'G' && b === 'C' || a === 'C' && b === 'G' ? 0 : 0.45; }
const ML_A = 3.4, ML_B = 0.0, ML_C = 0.4;
const MAX_LOOP = 30;

function zuker(s: string, minLoop: number): RnaFold {
  const n = s.length;
  if (n === 0) return { dotBracket: '', pairs: [], energy: 0, method: '能量最小化' };
  const INF = 1e9;
  const V = new Float64Array(n * n).fill(INF); // closed by (i,j)
  const WM = new Float64Array(n * n).fill(INF); // multiloop segment
  const idx = (i: number, j: number) => i * n + j;
  for (let len = minLoop + 1; len < n; len++) {
    for (let i = 0; i + len < n; i++) {
      const j = i + len;
      if (canPair(s[i]!, s[j]!)) {
        let best = hairpinE(j - i - 1) + terminalAU(s[i]!, s[j]!);
        // stack / bulge / interior
        for (let p = i + 1; p < j - minLoop - 1 && p - i - 1 <= MAX_LOOP; p++) {
          for (let q = j - 1; q > p + minLoop && (p - i - 1) + (j - q - 1) <= MAX_LOOP; q--) {
            const vin = V[idx(p, q)]!;
            if (vin >= INF) continue;
            const l1 = p - i - 1, l2 = j - q - 1;
            let e: number;
            if (l1 === 0 && l2 === 0) e = stackE(s[i]!, s[j]!, s[p]!, s[q]!);
            else if (l1 === 0 || l2 === 0) e = bulgeE(l1 + l2) + (l1 + l2 === 1 ? stackE(s[i]!, s[j]!, s[p]!, s[q]!) : terminalAU(s[i]!, s[j]!) + terminalAU(s[p]!, s[q]!));
            else e = interiorE(l1, l2) + terminalAU(s[i]!, s[j]!) + terminalAU(s[p]!, s[q]!);
            if (e + vin < best) best = e + vin;
          }
        }
        // multiloop
        for (let k = i + 2; k < j - 1; k++) {
          const e = WM[idx(i + 1, k)]! + WM[idx(k + 1, j - 1)]! + ML_A + ML_C + terminalAU(s[i]!, s[j]!);
          if (e < best) best = e;
        }
        V[idx(i, j)] = best;
      }
      // WM
      let w = Math.min(
        V[idx(i, j)]! + ML_C + terminalAU(s[i]!, s[j]!),
        (i + 1 <= j ? WM[idx(i + 1, j)]! : INF) + ML_B,
        (j - 1 >= i ? WM[idx(i, j - 1)]! : INF) + ML_B,
      );
      for (let k = i + 1; k < j; k++) { const e = WM[idx(i, k)]! + WM[idx(k + 1, j)]!; if (e < w) w = e; }
      WM[idx(i, j)] = w;
    }
  }
  // exterior loop
  const W = new Float64Array(n + 1);
  const choice = new Int32Array(n + 1).fill(-1);
  for (let j = 1; j <= n; j++) {
    W[j] = W[j - 1]!; choice[j] = -1;
    for (let i = 0; i < j - minLoop - 1; i++) {
      const v = V[idx(i, j - 1)]!;
      if (v >= INF) continue;
      const e = W[i]! + v + terminalAU(s[i]!, s[j - 1]!);
      if (e < W[j]!) { W[j] = e; choice[j] = i; }
    }
  }
  const pairs: Array<[number, number]> = [];
  const traceV = (i: number, j: number): void => {
    pairs.push([i, j]);
    const target = V[idx(i, j)]!;
    const eq = (a: number) => Math.abs(a - target) < 1e-6;
    if (eq(hairpinE(j - i - 1) + terminalAU(s[i]!, s[j]!))) return;
    for (let p = i + 1; p < j - minLoop - 1 && p - i - 1 <= MAX_LOOP; p++) {
      for (let q = j - 1; q > p + minLoop && (p - i - 1) + (j - q - 1) <= MAX_LOOP; q--) {
        const vin = V[idx(p, q)]!;
        if (vin >= INF) continue;
        const l1 = p - i - 1, l2 = j - q - 1;
        let e: number;
        if (l1 === 0 && l2 === 0) e = stackE(s[i]!, s[j]!, s[p]!, s[q]!);
        else if (l1 === 0 || l2 === 0) e = bulgeE(l1 + l2) + (l1 + l2 === 1 ? stackE(s[i]!, s[j]!, s[p]!, s[q]!) : terminalAU(s[i]!, s[j]!) + terminalAU(s[p]!, s[q]!));
        else e = interiorE(l1, l2) + terminalAU(s[i]!, s[j]!) + terminalAU(s[p]!, s[q]!);
        if (eq(e + vin)) { traceV(p, q); return; }
      }
    }
    for (let k = i + 2; k < j - 1; k++) {
      if (eq(WM[idx(i + 1, k)]! + WM[idx(k + 1, j - 1)]! + ML_A + ML_C + terminalAU(s[i]!, s[j]!))) { traceWM(i + 1, k); traceWM(k + 1, j - 1); return; }
    }
  };
  const traceWM = (i: number, j: number): void => {
    const target = WM[idx(i, j)]!;
    const eq = (a: number) => Math.abs(a - target) < 1e-6;
    if (V[idx(i, j)]! < INF && eq(V[idx(i, j)]! + ML_C + terminalAU(s[i]!, s[j]!))) { traceV(i, j); return; }
    if (i + 1 <= j && eq(WM[idx(i + 1, j)]! + ML_B)) { traceWM(i + 1, j); return; }
    if (j - 1 >= i && eq(WM[idx(i, j - 1)]! + ML_B)) { traceWM(i, j - 1); return; }
    for (let k = i + 1; k < j; k++) if (eq(WM[idx(i, k)]! + WM[idx(k + 1, j)]!)) { traceWM(i, k); traceWM(k + 1, j); return; }
  };
  let j = n;
  while (j > 0) {
    const i = choice[j]!;
    if (i < 0) { j--; continue; }
    traceV(i, j - 1);
    j = i;
  }
  pairs.sort((a, b) => a[0] - b[0]);
  return { dotBracket: toDotBracket(n, pairs), pairs, energy: Math.round(W[n]! * 100) / 100, method: '能量最小化 (简化最近邻模型)' };
}

export function toDotBracket(n: number, pairs: Array<[number, number]>): string {
  const a = new Array<string>(n).fill('.');
  for (const [i, j] of pairs) { a[i] = '('; a[j] = ')'; }
  return a.join('');
}

export function parseDotBracket(s: string): Array<[number, number]> {
  const st: number[] = [];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '<' || c === '[' || c === '{') st.push(i);
    else if (c === ')' || c === '>' || c === ']' || c === '}') {
      const k = st.pop();
      if (k === undefined) throw new Error(`括号不匹配（位置 ${i + 1}）`);
      out.push([k, i]);
    }
  }
  if (st.length) throw new Error('括号不匹配：存在未闭合的 "("');
  return out.sort((a, b) => a[0] - b[0]);
}

/** Covariation between alignment columns: pairs of columns whose residues can pair in most rows. */
export function covariation(rows: string[], opts: { minMI?: number; minPairing?: number; top?: number } = {}): TableReport {
  const R = rows.length, L = Math.max(0, ...rows.map(r => r.length));
  const up = rows.map(r => r.toUpperCase().replace(/T/g, 'U'));
  const out: Array<[number, number, number, number]> = [];
  const minP = opts.minPairing ?? 0.8;
  for (let i = 0; i < L; i++) for (let j = i + 4; j < L; j++) {
    let paired = 0, valid = 0;
    const comb = new Map<string, number>();
    for (let r = 0; r < R; r++) {
      const a = up[r]![i] ?? '-', b = up[r]![j] ?? '-';
      if (isGap(a) || isGap(b)) continue;
      valid++;
      if (canPair(a, b)) paired++;
      comb.set(a + b, (comb.get(a + b) ?? 0) + 1);
    }
    if (valid < Math.max(2, R / 2) || paired / valid < minP) continue;
    // compensatory changes: number of distinct pairing combinations
    const types = [...comb.keys()].filter(k => canPair(k[0]!, k[1]!)).length;
    if (types < 2 && (opts.minMI ?? 0) > 0) continue;
    out.push([i, j, paired / valid, types]);
  }
  out.sort((a, b) => b[3] - a[3] || b[2] - a[2]);
  return {
    kind: 'table', title: 'RNA 共变分析 (潜在配对)', columns: ['位置 i', '位置 j', '可配对比例', '配对类型数'],
    rows: out.slice(0, opts.top ?? 200).map(([i, j, p, t]) => [i + 1, j + 1, (100 * p).toFixed(1) + '%', t]),
    note: `列出在 ≥ ${(minP * 100).toFixed(0)}% 序列中可形成 Watson-Crick/GU 配对的列对；配对类型数 ≥ 2 提示补偿性突变`,
  };
}
