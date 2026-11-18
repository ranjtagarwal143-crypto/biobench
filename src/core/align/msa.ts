/**
 * Progressive multiple sequence alignment (ClustalW-style):
 *   1. pairwise distances (k-tuple or full Gotoh alignment),
 *   2. guide tree (NJ or UPGMA),
 *   3. sequence weights from the guide tree,
 *   4. profile-profile alignment up the tree with affine, position-specific gap penalties,
 *   5. optional iterative refinement (re-align each sequence against the rest).
 */
import type { ProgressFn, ScoringMatrix, SeqType, TreeNode } from '../types.ts';
import { isNucleotide } from '../seq/alphabet.ts';
import { encodeResidues, extendedScores, getMatrix } from './matrices.ts';
import { alignPair } from './pairwise.ts';
import { countLeaves, neighborJoining, upgma } from '../phylo/tree.ts';

export interface MsaOptions {
  matrix?: string;
  gapOpen?: number;
  gapExtend?: number;
  guideTree?: 'nj' | 'upgma';
  distance?: 'ktuple' | 'full';
  refineIterations?: number;
  onProgress?: ProgressFn;
}

export interface MsaResult { aligned: string[]; guideTree: TreeNode; order: number[] }

interface Profile {
  /** member input indices */
  members: number[];
  /** aligned rows of the members (same order as members) */
  rows: string[];
}

function kmerDistance(a: string, b: string, k: number): number {
  const count = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i + k <= s.length; i++) { const w = s.slice(i, i + k); m.set(w, (m.get(w) ?? 0) + 1); }
    return m;
  };
  const ma = count(a), mb = count(b);
  let shared = 0;
  for (const [w, c] of ma) shared += Math.min(c, mb.get(w) ?? 0);
  const denom = Math.min(a.length, b.length) - k + 1;
  if (denom <= 0) return 1;
  return Math.max(0, 1 - shared / denom);
}

/** Leaf weight per sequence (ClustalW: sum over the root path of branch length / leaves below). */
function treeWeights(t: TreeNode, n: number, index: Map<string, number>): number[] {
  const w = new Array<number>(n).fill(0);
  const rec = (node: TreeNode, acc: number): void => {
    const here = acc + (node.length ?? 0) / countLeaves(node);
    if (!node.children.length) {
      const i = index.get(node.name ?? '');
      if (i !== undefined) w[i] = here;
      return;
    }
    for (const c of node.children) rec(c, here);
  };
  rec(t, 0);
  const max = Math.max(...w);
  if (!(max > 0)) return new Array<number>(n).fill(1);
  return w.map(v => Math.max(0.05, v / max));
}

/** Align two profiles with affine gaps (open/extend), returns merged rows. */
export function alignProfiles(
  A: string[], B: string[], wa: number[], wb: number[], matrix: ScoringMatrix, gapOpen: number, gapExtend: number,
): { a: string[]; b: string[] } {
  const la = A[0]?.length ?? 0, lb = B[0]?.length ?? 0;
  if (la === 0) return { a: A.map(() => '-'.repeat(lb)), b: B.slice() };
  if (lb === 0) return { a: A.slice(), b: B.map(() => '-'.repeat(la)) };
  const K = matrix.alphabet.length + 1;
  const table = extendedScores(matrix);
  // frequency profiles
  const freq = (rows: string[], w: number[], L: number) => {
    const f = new Float64Array(L * K);
    const gap = new Float64Array(L);
    const tot = w.reduce((s, v) => s + v, 0) || 1;
    const enc = rows.map(r => encodeResidues(matrix, r));
    for (let c = 0; c < L; c++) {
      for (let r = 0; r < rows.length; r++) {
        const ch = rows[r]!.charCodeAt(c);
        if (ch === 45 || ch === 46 || ch === 126) { gap[c]! += w[r]! / tot; continue; }
        f[c * K + enc[r]![c]!]! += w[r]! / tot;
      }
    }
    return { f, gap };
  };
  const PA = freq(A, wa, la), PB = freq(B, wb, lb);
  // score vectors for B: vB[j][x] = sum_y fB[j][y] * S[x][y]
  const vB = new Float64Array(lb * K);
  for (let j = 0; j < lb; j++) for (let y = 0; y < K; y++) {
    const fy = PB.f[j * K + y]!;
    if (!fy) continue;
    for (let x = 0; x < K; x++) vB[j * K + x]! += fy * table[x * K + y]!;
  }
  // sparse A columns
  const nzA: Array<Array<[number, number]>> = [];
  for (let i = 0; i < la; i++) {
    const list: Array<[number, number]> = [];
    for (let x = 0; x < K; x++) { const v = PA.f[i * K + x]!; if (v) list.push([x, v]); }
    nzA.push(list);
  }
  // position-specific gap opening: cheaper where the other profile already has gaps
  const goA = new Float64Array(la + 1), goB = new Float64Array(lb + 1);
  for (let i = 0; i <= la; i++) goA[i] = gapOpen * (1 - 0.7 * Math.max(PA.gap[i - 1] ?? 0, PA.gap[i] ?? 0));
  for (let j = 0; j <= lb; j++) goB[j] = gapOpen * (1 - 0.7 * Math.max(PB.gap[j - 1] ?? 0, PB.gap[j] ?? 0));
  const NEG = -1e300;
  const W = lb + 1;
  // M: match, X: gap in B (consume A), Y: gap in A (consume B)
  let Mp = new Float64Array(W).fill(NEG), Xp = new Float64Array(W).fill(NEG), Yp = new Float64Array(W).fill(NEG);
  let Mc = new Float64Array(W), Xc = new Float64Array(W), Yc = new Float64Array(W);
  const tb = new Uint8Array((la + 1) * W); // bits: M src (0..2) | X src<<2 | Y src<<4
  Mp[0] = 0;
  // end gaps cost only the extension penalty
  for (let j = 1; j <= lb; j++) { Yp[j] = -gapExtend * j; tb[j] = (2 << 4) | 0; }
  for (let i = 1; i <= la; i++) {
    Mc.fill(NEG); Xc.fill(NEG); Yc.fill(NEG);
    Xc[0] = -gapExtend * i; tb[i * W] = 1 << 2;
    const colA = nzA[i - 1]!;
    const endRowA = i === la;
    for (let j = 1; j <= lb; j++) {
      // match
      let s = 0;
      const base = (j - 1) * K;
      for (const [x, v] of colA) s += v * vB[base + x]!;
      const m0 = Mp[j - 1]!, x0 = Xp[j - 1]!, y0 = Yp[j - 1]!;
      let best = m0, src = 0;
      if (x0 > best) { best = x0; src = 1; }
      if (y0 > best) { best = y0; src = 2; }
      Mc[j] = best + s;
      let bits = src;
      // X: gap in B (A residue i against gap), moving from (i-1, j)
      const endB = j === lb;
      const openX = endB ? gapExtend : goB[j]! ;
      const xm = Mp[j]! - openX, xx = Xp[j]! - gapExtend, xy = Yp[j]! - openX;
      let bx = xm, sx = 0;
      if (xx > bx) { bx = xx; sx = 1; }
      if (xy > bx) { bx = xy; sx = 2; }
      Xc[j] = bx; bits |= sx << 2;
      // Y: gap in A, moving from (i, j-1)
      const openY = endRowA ? gapExtend : goA[i]!;
      const ym = Mc[j - 1]! - openY, yy = Yc[j - 1]! - gapExtend, yx = Xc[j - 1]! - openY;
      let by = ym, sy = 0;
      if (yy > by) { by = yy; sy = 2; }
      if (yx > by) { by = yx; sy = 1; }
      Yc[j] = by; bits |= sy << 4;
      tb[i * W + j] = bits;
    }
    [Mp, Mc] = [Mc, Mp]; [Xp, Xc] = [Xc, Xp]; [Yp, Yc] = [Yc, Yp];
  }
  // traceback
  let i = la, j = lb;
  let state = 0;
  { const m = Mp[lb]!, x = Xp[lb]!, y = Yp[lb]!; state = m >= x && m >= y ? 0 : x >= y ? 1 : 2; }
  const opsRev: number[] = [];
  while (i > 0 || j > 0) {
    if (i === 0) { opsRev.push(2); j--; state = 2; continue; }
    if (j === 0) { opsRev.push(1); i--; state = 1; continue; }
    const bits = tb[i * W + j]!;
    if (state === 0) { opsRev.push(0); state = bits & 3; i--; j--; }
    else if (state === 1) { opsRev.push(1); state = (bits >> 2) & 3; i--; }
    else { opsRev.push(2); state = (bits >> 4) & 3; j--; }
  }
  const ops = opsRev.reverse();
  const outA = A.map(() => [] as string[]), outB = B.map(() => [] as string[]);
  let ia = 0, ib = 0;
  for (const op of ops) {
    if (op === 0) { A.forEach((r, k) => outA[k]!.push(r[ia]!)); B.forEach((r, k) => outB[k]!.push(r[ib]!)); ia++; ib++; }
    else if (op === 1) { A.forEach((r, k) => outA[k]!.push(r[ia]!)); B.forEach((_, k) => outB[k]!.push('-')); ia++; }
    else { A.forEach((_, k) => outA[k]!.push('-')); B.forEach((r, k) => outB[k]!.push(r[ib]!)); ib++; }
  }
  return { a: outA.map(x => x.join('')), b: outB.map(x => x.join('')) };
}

/**
 * Gap penalties for progressive alignment, scaled to the matrix: average identity score d of the
 * standard residues; DNA open 3d / extend 0.3d, protein open 2d / extend 0.2d (BLOSUM62 -> ~11/1.1,
 * IUB -> 30/3). Pairwise suggestions (EMBOSS 10/0.5 style) are too permissive for MSA.
 */
export function msaGapDefaults(m: ScoringMatrix): { gapOpen: number; gapExtend: number } {
  const std = m.kind === 'dna' ? 'ACGT' : 'ACDEFGHIKLMNPQRSTVWY';
  const K = m.alphabet.length;
  let sum = 0, n = 0;
  for (const c of std) { const i = m.alphabet.indexOf(c); if (i >= 0) { sum += m.scores[i * K + i]!; n++; } }
  const d = n ? Math.max(1, sum / n) : 5;
  const f = m.kind === 'dna' ? 3 : 2;
  return { gapOpen: Math.round(f * d * 10) / 10, gapExtend: Math.round(f * 0.1 * d * 100) / 100 };
}

function defaultMatrix(type: SeqType): string {
  return isNucleotide(type) ? 'IUB' : 'BLOSUM62';
}

export function alignMultiple(seqs: Array<{ name: string; residues: string }>, type: SeqType, opts: MsaOptions = {}): MsaResult {
  const n = seqs.length;
  const raw = seqs.map(s => s.residues.replace(/[-.~\s]/g, ''));
  const matrixName = opts.matrix ?? defaultMatrix(type);
  const matrix = getMatrix(matrixName);
  const def = msaGapDefaults(matrix);
  const go = opts.gapOpen ?? def.gapOpen;
  const ge = opts.gapExtend ?? def.gapExtend;
  const prog = opts.onProgress ?? (() => {});
  const keys = seqs.map((_, i) => `#${i}`);
  if (n === 0) return { aligned: [], guideTree: { children: [] }, order: [] };
  if (n === 1) return { aligned: [raw[0]!], guideTree: { children: [{ name: keys[0], children: [] }] }, order: [0] };
  // 1. distances
  const useFull = (opts.distance ?? (n <= 60 ? 'full' : 'ktuple')) === 'full';
  const d: number[][] = raw.map(() => new Array(n).fill(0));
  const k = isNucleotide(type) ? 4 : 2;
  const pairs = (n * (n - 1)) / 2;
  let done = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let v: number;
    if (useFull && raw[i]!.length * raw[j]!.length < 4e7) {
      const r = alignPair(raw[i]!, raw[j]!, { mode: 'global', matrix, gapOpen: go, gapExtend: ge });
      let compared = 0, ident = 0;
      for (let c = 0; c < r.alignedA.length; c++) {
        const x = r.alignedA[c]!, y = r.alignedB[c]!;
        if (x === '-' || y === '-') continue;
        compared++;
        if (x.toUpperCase() === y.toUpperCase()) ident++;
      }
      v = compared ? 1 - ident / compared : 1;
    } else v = kmerDistance(raw[i]!.toUpperCase(), raw[j]!.toUpperCase(), k);
    d[i]![j] = d[j]![i] = v;
    done++;
    if (done % 20 === 0) prog(0.4 * done / pairs, `距离 ${done}/${pairs}`);
  }
  // 2. guide tree
  const tree = (opts.guideTree ?? 'nj') === 'upgma' ? upgma(d, keys) : neighborJoining(d, keys);
  const index = new Map(keys.map((kk, i) => [kk, i]));
  const weights = treeWeights(tree, n, index);
  // 3. progressive alignment (post-order); unrooted NJ root with 3 children is merged pairwise
  let merged = 0;
  const rec = (node: TreeNode): Profile => {
    if (!node.children.length) {
      const i = index.get(node.name ?? '')!;
      return { members: [i], rows: [raw[i]!] };
    }
    let acc = rec(node.children[0]!);
    for (let c = 1; c < node.children.length; c++) {
      const nxt = rec(node.children[c]!);
      const r = alignProfiles(acc.rows, nxt.rows, acc.members.map(m => weights[m]!), nxt.members.map(m => weights[m]!), matrix, go, ge);
      acc = { members: [...acc.members, ...nxt.members], rows: [...r.a, ...r.b] };
      merged++;
      prog(0.4 + 0.5 * merged / (n - 1), `渐进比对 ${merged}/${n - 1}`);
    }
    return acc;
  };
  let prof = rec(tree);
  // 4. refinement: remove each sequence and re-align it to the rest
  const iters = opts.refineIterations ?? 0;
  for (let it = 0; it < iters; it++) {
    for (let q = 0; q < prof.members.length; q++) {
      const restRows = prof.rows.filter((_, k2) => k2 !== q);
      const restMembers = prof.members.filter((_, k2) => k2 !== q);
      const cleaned = stripGapCols(restRows);
      const single = prof.rows[q]!.replace(/-/g, '');
      const r = alignProfiles(cleaned, [single], restMembers.map(m => weights[m]!), [weights[prof.members[q]!]!], matrix, go, ge);
      const rows = [...r.a];
      rows.splice(q, 0, r.b[0]!);
      const members = [...restMembers];
      members.splice(q, 0, prof.members[q]!);
      prof = { members, rows };
    }
    prog(0.9 + 0.1 * (it + 1) / iters, `迭代优化 ${it + 1}/${iters}`);
  }
  prof = { members: prof.members, rows: stripGapCols(prof.rows) };
  // restore input case and order
  const aligned = new Array<string>(n);
  prof.members.forEach((m, q) => { aligned[m] = prof.rows[q]!; });
  const renamed = renameLeaves(tree, keys, seqs.map(s => s.name));
  prog(1, '完成');
  return { aligned, guideTree: renamed, order: prof.members };
}

function stripGapCols(rows: string[]): string[] {
  const L = rows[0]?.length ?? 0;
  const keep: number[] = [];
  for (let c = 0; c < L; c++) if (rows.some(r => r[c] !== '-')) keep.push(c);
  if (keep.length === L) return rows;
  return rows.map(r => keep.map(c => r[c]).join(''));
}

function renameLeaves(t: TreeNode, keys: string[], names: string[]): TreeNode {
  const map = new Map(keys.map((k, i) => [k, names[i]!]));
  const rec = (n: TreeNode): TreeNode => ({ ...n, name: n.name !== undefined ? (map.get(n.name) ?? n.name) : undefined, children: n.children.map(rec) });
  return rec(t);
}

/** Align profile b onto profile a (both already aligned internally). */
export function profileAlign(a: string[], b: string[], type: SeqType, opts: MsaOptions = {}): { a: string[]; b: string[] } {
  const matrix = getMatrix(opts.matrix ?? defaultMatrix(type));
  const def = msaGapDefaults(matrix);
  return alignProfiles(a, b, a.map(() => 1), b.map(() => 1), matrix, opts.gapOpen ?? def.gapOpen, opts.gapExtend ?? def.gapExtend);
}
