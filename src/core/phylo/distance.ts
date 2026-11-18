/**
 * Evolutionary distances between aligned sequences and bootstrap support.
 * Nucleotide: p, JC69, K2P, F81, Tamura (1992), TN93, LogDet. Protein: p, Poisson, Kimura (1983).
 * Gamma correction (shape a) for JC69, K2P and Poisson.
 */
import type { ProgressFn, SeqType, TreeNode } from '../types.ts';
import { isNucleotide } from '../seq/alphabet.ts';
import { cloneTree, majorityConsensus, neighborJoining, treeSplits, upgma } from './tree.ts';

export type DnaModel = 'p' | 'jc69' | 'k2p' | 'f81' | 'tamura' | 'tn93' | 'logdet';
export type ProteinModel = 'p' | 'poisson' | 'kimura';

export const DNA_MODELS: Array<{ id: DnaModel; label: string }> = [
  { id: 'p', label: 'p 距离' }, { id: 'jc69', label: 'Jukes-Cantor (JC69)' }, { id: 'k2p', label: 'Kimura 2-参数 (K2P)' },
  { id: 'f81', label: 'Felsenstein 81 (F81)' }, { id: 'tamura', label: 'Tamura 3-参数 (T92)' }, { id: 'tn93', label: 'Tamura-Nei (TN93)' }, { id: 'logdet', label: 'LogDet' },
];
export const PROTEIN_MODELS: Array<{ id: ProteinModel; label: string }> = [
  { id: 'p', label: 'p 距离' }, { id: 'poisson', label: 'Poisson 校正' }, { id: 'kimura', label: 'Kimura (1983)' },
];

/** Value used when a distance saturates (log of a non-positive number). */
export const SATURATED = 5;

const NT: Record<string, number> = { A: 0, C: 1, G: 2, T: 3, U: 3 };

function code(ch: string, nuc: boolean): number {
  const u = ch.toUpperCase();
  if (nuc) return NT[u] ?? -1;
  if (u === '-' || u === '.' || u === '~' || u === '?' || u === 'X' || u === '*' || u === 'B' || u === 'Z' || u === 'J') return -1;
  return u.charCodeAt(0);
}

function safeLog(x: number): number { return x > 0 ? Math.log(x) : NaN; }

function det4(m: number[][]): number {
  const [a, b, c, d] = m as [number[], number[], number[], number[]];
  const sub = (r0: number[], r1: number[], r2: number[], c0: number, c1: number, c2: number) =>
    r0[c0]! * (r1[c1]! * r2[c2]! - r1[c2]! * r2[c1]!) - r0[c1]! * (r1[c0]! * r2[c2]! - r1[c2]! * r2[c0]!) + r0[c2]! * (r1[c0]! * r2[c1]! - r1[c1]! * r2[c0]!);
  return a[0]! * sub(b, c, d, 1, 2, 3) - a[1]! * sub(b, c, d, 0, 2, 3) + a[2]! * sub(b, c, d, 0, 1, 3) - a[3]! * sub(b, c, d, 0, 1, 2);
}

/** Distance between two aligned rows. Returns NaN when undefined (no comparable sites / saturation). */
export function pairDistance(x: string, y: string, nuc: boolean, model: string, gamma?: number, cols?: number[]): number {
  const L = Math.min(x.length, y.length);
  let n = 0, diff = 0, P1 = 0, P2 = 0, Q = 0;
  const F = nuc ? [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] : null;
  const base = [0, 0, 0, 0];
  const iter = cols ?? null;
  const len = iter ? iter.length : L;
  for (let k = 0; k < len; k++) {
    const c = iter ? iter[k]! : k;
    const a = code(x[c] ?? '-', nuc), b = code(y[c] ?? '-', nuc);
    if (a < 0 || b < 0) continue;
    n++;
    if (nuc) {
      F![a]![b]!++; base[a]!++; base[b]!++;
      if (a !== b) {
        diff++;
        const ts = (a === 0 && b === 2) || (a === 2 && b === 0) ? 1 : (a === 1 && b === 3) || (a === 3 && b === 1) ? 2 : 0;
        if (ts === 1) P1++; else if (ts === 2) P2++; else Q++;
      }
    } else if (a !== b) diff++;
  }
  if (n === 0) return NaN;
  const p = diff / n;
  const a = gamma && gamma > 0 ? gamma : 0;
  switch (model) {
    case 'p': return p;
    case 'poisson': return a ? a * (Math.pow(1 - p, -1 / a) - 1) : -safeLog(1 - p);
    case 'kimura': return -safeLog(1 - p - 0.2 * p * p);
    case 'jc69': {
      const w = 1 - (4 / 3) * p;
      return a ? 0.75 * a * (Math.pow(w, -1 / a) - 1) : -0.75 * safeLog(w);
    }
    case 'k2p': {
      const P = (P1 + P2) / n, q = Q / n;
      const w1 = 1 - 2 * P - q, w2 = 1 - 2 * q;
      if (w1 <= 0 || w2 <= 0) return NaN;
      return a ? (a / 2) * (Math.pow(w1, -1 / a) + 0.5 * Math.pow(w2, -1 / a) - 1.5) : -0.5 * Math.log(w1) - 0.25 * Math.log(w2);
    }
    case 'f81': {
      const tot = base.reduce((s, v) => s + v, 0);
      const B = 1 - base.reduce((s, v) => s + (v / tot) ** 2, 0);
      return -B * safeLog(1 - p / B);
    }
    case 'tamura': {
      const tot = base.reduce((s, v) => s + v, 0);
      const theta = (base[1]! + base[2]!) / tot;
      const C = 2 * theta * (1 - theta);
      const P = (P1 + P2) / n, q = Q / n;
      if (C <= 0) return NaN;
      return -C * safeLog(1 - P / C - q) - 0.5 * (1 - C) * safeLog(1 - 2 * q);
    }
    case 'tn93': {
      const tot = base.reduce((s, v) => s + v, 0);
      const [pA, pC, pG, pT] = base.map(v => v / tot) as [number, number, number, number];
      const pR = pA + pG, pY = pC + pT;
      const p1 = P1 / n, p2 = P2 / n, q = Q / n;
      if (pA * pG === 0 || pC * pT === 0) return NaN;
      const k1 = (2 * pA * pG) / pR, k2 = (2 * pC * pT) / pY;
      const k3 = 2 * (pR * pY - (pA * pG * pY) / pR - (pC * pT * pR) / pY);
      return -k1 * safeLog(1 - p1 / k1 - q / (2 * pR)) - k2 * safeLog(1 - p2 / k2 - q / (2 * pY)) - k3 * safeLog(1 - q / (2 * pR * pY));
    }
    case 'logdet': {
      const J = F!.map(r => r.map(v => v / n));
      const fx = J.map(r => r.reduce((s, v) => s + v, 0));
      const fy = [0, 1, 2, 3].map(j => J.reduce((s, r) => s + r[j]!, 0));
      const dF = det4(J);
      const px = fx.reduce((s, v) => s * v, 1), py = fy.reduce((s, v) => s * v, 1);
      if (dF <= 0 || px <= 0 || py <= 0) return NaN;
      return -0.25 * (Math.log(dF) - 0.5 * (Math.log(px) + Math.log(py)));
    }
    default: throw new Error(`未知距离模型 ${model}`);
  }
}

/** Columns without any gap/ambiguity in any row (complete deletion). */
export function completeColumns(rows: string[], nuc: boolean): number[] {
  const L = Math.max(0, ...rows.map(r => r.length));
  const out: number[] = [];
  for (let c = 0; c < L; c++) if (rows.every(r => code(r[c] ?? '-', nuc) >= 0)) out.push(c);
  return out;
}

export function distanceMatrix(rows: string[], type: SeqType, model: string, opts: { gamma?: number; pairwiseDeletion?: boolean; cols?: number[] } = {}): number[][] {
  const nuc = isNucleotide(type);
  if (!nuc && !['p', 'poisson', 'kimura'].includes(model)) model = 'poisson';
  if (nuc && ['poisson', 'kimura'].includes(model)) model = 'jc69';
  let cols = opts.cols;
  if (!cols && opts.pairwiseDeletion === false) cols = completeColumns(rows, nuc);
  const n = rows.length;
  const d: number[][] = rows.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let v = pairDistance(rows[i]!, rows[j]!, nuc, model, opts.gamma, cols);
    if (!Number.isFinite(v)) v = SATURATED;
    d[i]![j] = d[j]![i] = Math.max(0, v);
  }
  return d;
}

/** Simple deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap: `tree` is the tree from the original data with support (%) on internal nodes;
 * `support` is the majority-rule consensus of the replicate trees.
 */
export function bootstrapTrees(rows: string[], names: string[], type: SeqType, opts: { replicates: number; model: string; method: 'nj' | 'upgma'; seed?: number; gamma?: number; onProgress?: ProgressFn }): { tree: TreeNode; support: TreeNode } {
  const build = opts.method === 'upgma' ? upgma : neighborJoining;
  const L = Math.max(0, ...rows.map(r => r.length));
  const base = build(distanceMatrix(rows, type, opts.model, { gamma: opts.gamma }), names);
  const index = new Map(names.map((nm, i) => [nm, i]));
  const baseSplits = treeSplits(base, index);
  const counts = new Map<string, number>();
  const reps: TreeNode[] = [];
  const rand = rng(opts.seed ?? 12345);
  const R = Math.max(1, opts.replicates);
  for (let b = 0; b < R; b++) {
    const cols: number[] = [];
    for (let k = 0; k < L; k++) cols.push(Math.floor(rand() * L));
    const t = build(distanceMatrix(rows, type, opts.model, { gamma: opts.gamma, cols }), names);
    reps.push(t);
    for (const k of treeSplits(t, index).keys()) if (baseSplits.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
    if (opts.onProgress && (b % 5 === 0 || b === R - 1)) opts.onProgress((b + 1) / R, `bootstrap ${b + 1}/${R}`);
  }
  for (const [k, node] of baseSplits) node.support = Math.round((100 * (counts.get(k) ?? 0)) / R);
  return { tree: cloneTree(base), support: majorityConsensus(reps, 0.5) };
}
