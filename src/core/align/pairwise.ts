/**
 * Pairwise sequence alignment with affine gap penalties (Gotoh 1982, three-state formulation).
 *
 *  - 'global'     Needleman-Wunsch: every gap is penalised, including end gaps.
 *  - 'semiglobal' "ends slide": gaps before the first or after the last residue of either sequence are
 *                 free (overlap / containment alignment). The alignment still lists every residue.
 *  - 'local'      Smith-Waterman: best-scoring pair of substrings (score >= 0; an empty alignment when
 *                 nothing scores above 0).
 *
 * Gap cost convention (same as EMBOSS needle/water): a run of k consecutive gap characters in one row
 * costs gapOpen + (k - 1) * gapExtend. Both values are penalties (>= 0) that are subtracted.
 * A gap in one sequence may sit directly next to a gap in the other ("A-" over "-B"); each run is then
 * charged separately. The three-state recursion (M, Ix, Iy) is exact for any gapOpen / gapExtend >= 0,
 * including gapExtend > gapOpen.
 *
 * Residues are scored case-insensitively with the matrix (unknown symbols via the matrix default, see
 * matrices.ts). Gap characters ('-', '.', '~') and whitespace in the inputs are removed before aligning,
 * so all coordinates refer to the ungapped sequences (0-based, half-open). Output strings keep the
 * input letter case.
 *
 * Statistics (EMBOSS-like): identity = identical columns / alignment length; similarity = (identical
 * columns + other residue pairs with a positive matrix score) / length; gaps = columns with a gap.
 * Match line: '|' identical (case-insensitive), ':' positive score, '.' score exactly 0 ("weakly
 * similar"), ' ' negative score or gap.
 *
 * Tie-breaking: diagonal before vertical before horizontal moves; local alignments end at the first
 * maximal cell in row-major order; semiglobal prefers ending at (lenA, lenB).
 *
 * Memory: score rows are O(m); the traceback keeps one byte per DP cell (2 bits per state), so inputs
 * above MAX_PAIRWISE_CELLS = 2e8 cells are refused with an Error.
 */
import type { ProgressFn, ScoringMatrix } from '../types.ts';
import { encodeResidues, extendedScores, getMatrix } from './matrices.ts';

export type PairwiseMode = 'global' | 'local' | 'semiglobal';

export interface PairwiseOptions {
  mode: PairwiseMode;
  matrix: ScoringMatrix | string;
  /** penalty for the first position of a gap (>= 0) */
  gapOpen: number;
  /** penalty for each further position of the same gap (>= 0) */
  gapExtend: number;
  onProgress?: ProgressFn;
}

export interface PairwiseResult {
  alignedA: string;
  alignedB: string;
  score: number;
  /** aligned region of A / B, 0-based half-open, in the ungapped input (semiglobal/global: whole sequence) */
  startA: number;
  endA: number;
  startB: number;
  endB: number;
  /** number of alignment columns */
  length: number;
  /** columns with the same residue in both rows (case-insensitive) */
  identities: number;
  /** identities + other residue pairs with a positive matrix score */
  similarities: number;
  /** columns containing a gap in either row */
  gaps: number;
  /** identities / length (0 for an empty alignment) */
  identity: number;
  /** similarities / length (0 for an empty alignment) */
  similarity: number;
  /** '|' identical, ':' positive score, '.' zero score, ' ' negative score or gap */
  matchLine: string;
  /** ungapped lengths of the two inputs (for reports) */
  lengthA?: number;
  lengthB?: number;
}

/** Largest DP matrix ((lenA + 1) * (lenB + 1) cells) alignPair accepts. */
export const MAX_PAIRWISE_CELLS = 2e8;

const NEG = -Infinity;
const GAP_RE = /[-.~\s]/g;

function resolveMatrix(m: ScoringMatrix | string): ScoringMatrix {
  return typeof m === 'string' ? getMatrix(m) : m;
}

function checkPenalties(gapOpen: number, gapExtend: number): void {
  if (!Number.isFinite(gapOpen) || !Number.isFinite(gapExtend) || gapOpen < 0 || gapExtend < 0) {
    throw new Error(`Gap penalties must be finite numbers >= 0 (they are subtracted); got open ${gapOpen}, extend ${gapExtend}`);
  }
}

/** Round away floating-point noise from fractional penalties (e.g. 0.1). */
function tidy(x: number): number {
  const r = Math.round(x * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

function codesToString(buf: Uint16Array, from: number, to: number): string {
  let s = '';
  for (let p = from; p < to; p += 8192) {
    s += String.fromCharCode.apply(null, Array.from(buf.subarray(p, Math.min(to, p + 8192))));
  }
  return s;
}

/**
 * Align two sequences. Throws an Error for invalid options or when (lenA+1)*(lenB+1) > MAX_PAIRWISE_CELLS.
 */
export function alignPair(a: string, b: string, opts: PairwiseOptions): PairwiseResult {
  const mode = opts.mode;
  if (mode !== 'global' && mode !== 'local' && mode !== 'semiglobal') throw new Error(`Unknown alignment mode "${String(mode)}"`);
  checkPenalties(opts.gapOpen, opts.gapExtend);
  const matrix = resolveMatrix(opts.matrix);
  const sa = a.replace(GAP_RE, '');
  const sb = b.replace(GAP_RE, '');
  const n = sa.length, m = sb.length;
  const cells = (n + 1) * (m + 1);
  if (cells > MAX_PAIRWISE_CELLS) {
    throw new Error(
      `Sequences too long for pairwise alignment: ${n} x ${m} residues need ${cells.toExponential(2)} cells ` +
        `(limit ${MAX_PAIRWISE_CELLS.toExponential(0)}). Align a shorter region.`,
    );
  }
  const go = opts.gapOpen, ge = opts.gapExtend;
  const local = mode === 'local', semi = mode === 'semiglobal';

  // ---------- trivial cases ----------
  if (n === 0 || m === 0) {
    if (local) return finish(sa, sb, '', '', 0, 0, 0, 0, 0, matrix);
    const k = n + m;
    const sc = k === 0 || semi ? 0 : -(go + (k - 1) * ge);
    return finish(sa, sb, n ? sa : '-'.repeat(m), m ? sb : '-'.repeat(n), tidy(sc), 0, n, 0, m, matrix);
  }

  const ea = encodeResidues(matrix, sa);
  const eb = encodeResidues(matrix, sb);
  const table = extendedScores(matrix);
  const k1 = matrix.alphabet.length + 1;
  const W = m + 1;
  // trace byte per cell: bits 0-1 = predecessor state of M, bits 2-3 = of Ix, bits 4-5 = of Iy
  // (0 = M, 1 = Ix, 2 = Iy, 3 = start of a local alignment / alignment border)
  const trace = new Uint8Array(cells);
  const M = new Float64Array(W), X = new Float64Array(W), Y = new Float64Array(W);
  // Ix = residue of A against a gap (vertical move), Iy = residue of B against a gap (horizontal move)

  // row 0
  M[0] = 0; X[0] = NEG; Y[0] = NEG;
  for (let j = 1; j <= m; j++) {
    M[j] = NEG; X[j] = NEG;
    if (semi) { Y[j] = 0; trace[j] = 3 << 4; }
    else if (local) Y[j] = NEG;
    else { Y[j] = j === 1 ? -go : Y[j - 1]! - ge; trace[j] = (j === 1 ? 0 : 2) << 4; }
  }

  let bestLocal = 0, bi = 0, bj = 0;
  // semiglobal: best end in the last column (i < n); the last row is scanned after the loop
  let colBest = NEG, colI = 0, colState = 0;
  const progressEvery = Math.max(1, Math.floor(4e6 / W));
  const onProgress = opts.onProgress;

  for (let i = 1; i <= n; i++) {
    const rowOff = ea[i - 1]! * k1;
    const base = i * W;
    let dM = M[0]!, dX = X[0]!, dY = Y[0]!; // cell (i-1, j-1) for j = 1
    // column 0
    M[0] = NEG; Y[0] = NEG;
    if (semi) { X[0] = 0; trace[base] = 3 << 2; }
    else if (local) X[0] = NEG;
    else { X[0] = i === 1 ? -go : X[0]! - ge; trace[base] = (i === 1 ? 0 : 1) << 2; }

    for (let j = 1; j <= m; j++) {
      const uM = M[j]!, uX = X[j]!, uY = Y[j]!; // cell (i-1, j)
      // M(i,j): A[i-1] aligned with B[j-1]
      let best = dM, p = 0;
      if (dX > best) { best = dX; p = 1; }
      if (dY > best) { best = dY; p = 2; }
      if (local && !(best > 0)) { best = 0; p = 3; }
      const mv = best + table[rowOff + eb[j - 1]!]!;
      // Ix(i,j): A[i-1] against a gap, from (i-1, j)
      let xv = uM - go, xp = 0;
      let t = uX - ge;
      if (t > xv) { xv = t; xp = 1; }
      t = uY - go;
      if (t > xv) { xv = t; xp = 2; }
      // Iy(i,j): B[j-1] against a gap, from (i, j-1) (already updated to row i)
      let yv = M[j - 1]! - go, yp = 0;
      t = X[j - 1]! - go;
      if (t > yv) { yv = t; yp = 1; }
      t = Y[j - 1]! - ge;
      if (t > yv) { yv = t; yp = 2; }

      dM = uM; dX = uX; dY = uY;
      M[j] = mv; X[j] = xv; Y[j] = yv;
      trace[base + j] = p | (xp << 2) | (yp << 4);
      if (local && mv > bestLocal) { bestLocal = mv; bi = i; bj = j; }
    }
    if (semi && i < n) {
      const v = Math.max(M[m]!, X[m]!, Y[m]!);
      if (v > colBest) { colBest = v; colI = i; colState = M[m] === v ? 0 : X[m] === v ? 1 : 2; }
    }
    if (onProgress && i % progressEvery === 0) onProgress(i / n, 'pairwise alignment');
  }

  // ---------- choose the end cell ----------
  let endI: number, endJ: number, state: number, sc: number;
  const argState = (j: number): [number, number] => {
    let v = M[j]!, s = 0;
    if (X[j]! > v) { v = X[j]!; s = 1; }
    if (Y[j]! > v) { v = Y[j]!; s = 2; }
    return [v, s];
  };
  if (local) {
    if (!(bestLocal > 0)) return finish(sa, sb, '', '', 0, 0, 0, 0, 0, matrix);
    endI = bi; endJ = bj; state = 0; sc = bestLocal;
  } else if (!semi) {
    endI = n; endJ = m;
    [sc, state] = argState(m);
  } else {
    endI = n; endJ = m;
    [sc, state] = argState(m);
    for (let j = 0; j < m; j++) {
      const [v, s] = argState(j);
      if (v > sc) { sc = v; state = s; endJ = j; }
    }
    if (colBest > sc) { sc = colBest; state = colState; endI = colI; endJ = m; }
  }

  // ---------- traceback (filled from the end of the buffers) ----------
  const cap = n + m;
  const outA = new Uint16Array(cap), outB = new Uint16Array(cap);
  let pos = cap;
  const DASH = 45;
  if (semi) {
    // free trailing overhang after the chosen end cell (global always ends at (n, m))
    for (let k = n - 1; k >= endI; k--) { pos--; outA[pos] = sa.charCodeAt(k); outB[pos] = DASH; }
    for (let k = m - 1; k >= endJ; k--) { pos--; outA[pos] = DASH; outB[pos] = sb.charCodeAt(k); }
  }
  let i = endI, j = endJ;
  while (i > 0 && j > 0) {
    const tb = trace[i * W + j]!;
    pos--;
    if (state === 0) {
      outA[pos] = sa.charCodeAt(i - 1); outB[pos] = sb.charCodeAt(j - 1);
      const p = tb & 3;
      i--; j--;
      if (p === 3) break; // local start
      state = p;
    } else if (state === 1) {
      outA[pos] = sa.charCodeAt(i - 1); outB[pos] = DASH;
      state = (tb >> 2) & 3;
      i--;
    } else {
      outA[pos] = DASH; outB[pos] = sb.charCodeAt(j - 1);
      state = (tb >> 4) & 3;
      j--;
    }
  }
  let startA = i, startB = j;
  if (!local) {
    // leading overhang / border gap run (global: its cost is in the border cells; semiglobal: free)
    for (let k = i - 1; k >= 0; k--) { pos--; outA[pos] = sa.charCodeAt(k); outB[pos] = DASH; }
    for (let k = j - 1; k >= 0; k--) { pos--; outA[pos] = DASH; outB[pos] = sb.charCodeAt(k); }
    startA = 0; startB = 0;
    endI = n; endJ = m;
  }
  if (onProgress) onProgress(1, 'pairwise alignment');
  return finish(sa, sb, codesToString(outA, pos, cap), codesToString(outB, pos, cap), tidy(sc), startA, endI, startB, endJ, matrix);
}

function finish(
  sa: string, sb: string, alignedA: string, alignedB: string, sc: number,
  startA: number, endA: number, startB: number, endB: number, matrix: ScoringMatrix,
): PairwiseResult {
  const st = alignmentStats(alignedA, alignedB, matrix);
  return {
    alignedA, alignedB, score: sc, startA, endA, startB, endB,
    ...st,
    lengthA: sa.length, lengthB: sb.length,
  };
}

/**
 * Column statistics of an existing pairwise alignment (rows of equal length, '-' = gap):
 * identities (same letter, case-insensitive), similarities (identities + positive scores),
 * gap columns, fractions of the alignment length and the match line.
 */
export function alignmentStats(
  alignedA: string, alignedB: string, matrixOrName: ScoringMatrix | string,
): Pick<PairwiseResult, 'length' | 'identities' | 'similarities' | 'gaps' | 'identity' | 'similarity' | 'matchLine'> {
  if (alignedA.length !== alignedB.length) throw new Error('alignmentStats: rows differ in length');
  const matrix = resolveMatrix(matrixOrName);
  const L = alignedA.length;
  const ea = encodeResidues(matrix, alignedA), eb = encodeResidues(matrix, alignedB);
  const table = extendedScores(matrix);
  const k1 = matrix.alphabet.length + 1;
  let identities = 0, similarities = 0, gaps = 0;
  const line = new Uint16Array(L);
  for (let c = 0; c < L; c++) {
    const x = alignedA.charCodeAt(c), y = alignedB.charCodeAt(c);
    if (x === 45 || y === 45 || x === 46 || y === 46 || x === 126 || y === 126) { gaps++; line[c] = 32; continue; }
    const ux = x >= 97 && x <= 122 ? x - 32 : x, uy = y >= 97 && y <= 122 ? y - 32 : y;
    if (ux === uy) { identities++; similarities++; line[c] = 124; continue; } // '|'
    const s = table[ea[c]! * k1 + eb[c]!]!;
    if (s > 0) { similarities++; line[c] = 58; } // ':'
    else line[c] = s === 0 ? 46 : 32; // '.' or ' '
  }
  return {
    length: L, identities, similarities, gaps,
    identity: L ? identities / L : 0,
    similarity: L ? similarities / L : 0,
    matchLine: codesToString(line, 0, L),
  };
}

/**
 * Score an existing pairwise alignment (equal-length rows, '-' gaps) under the same rules as alignPair:
 * each maximal gap run in a row costs open + (k-1)*extend; in 'semiglobal' mode runs before the first or
 * after the last residue of a row are free. 'local' scores the given columns like 'global'.
 * Columns where both rows are gaps are ignored.
 */
export function scoreAlignment(
  alignedA: string, alignedB: string,
  opts: { mode: PairwiseMode; matrix: ScoringMatrix | string; gapOpen: number; gapExtend: number },
): number {
  if (alignedA.length !== alignedB.length) throw new Error('scoreAlignment: rows differ in length');
  checkPenalties(opts.gapOpen, opts.gapExtend);
  const matrix = resolveMatrix(opts.matrix);
  const ea = encodeResidues(matrix, alignedA), eb = encodeResidues(matrix, alignedB);
  const table = extendedScores(matrix);
  const k1 = matrix.alphabet.length + 1;
  const semi = opts.mode === 'semiglobal';
  const isRes = (c: number): boolean => c !== 45 && c !== 46 && c !== 126;
  let totalA = 0, totalB = 0;
  for (let c = 0; c < alignedA.length; c++) {
    if (isRes(alignedA.charCodeAt(c))) totalA++;
    if (isRes(alignedB.charCodeAt(c))) totalB++;
  }
  let sc = 0, seenA = 0, seenB = 0, runA = false, runB = false;
  for (let c = 0; c < alignedA.length; c++) {
    const ra = isRes(alignedA.charCodeAt(c)), rb = isRes(alignedB.charCodeAt(c));
    if (!ra && !rb) continue;
    if (ra && rb) {
      sc += table[ea[c]! * k1 + eb[c]!]!;
      seenA++; seenB++; runA = false; runB = false;
    } else if (rb) {
      // gap in row A
      const free = semi && (seenA === 0 || seenA === totalA);
      if (!free) sc -= runA ? opts.gapExtend : opts.gapOpen;
      runA = true; runB = false; seenB++;
    } else {
      const free = semi && (seenB === 0 || seenB === totalB);
      if (!free) sc -= runB ? opts.gapExtend : opts.gapOpen;
      runB = true; runA = false; seenA++;
    }
  }
  return tidy(sc);
}

/* ------------------------------------------------------------------------------------------------ */
/* report                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

const MODE_LABEL: Record<PairwiseMode, string> = {
  global: 'global (Needleman-Wunsch, end gaps penalised)',
  semiglobal: 'semi-global (end gaps free, ends slide)',
  local: 'local (Smith-Waterman)',
};

function fmtNum(x: number): string {
  if (Number.isInteger(x)) return x.toFixed(1);
  return String(Math.round(x * 1e6) / 1e6);
}

function pct(k: number, n: number): string {
  return (n ? (100 * k) / n : 0).toFixed(1).padStart(5) + '%';
}

/**
 * Plain-text report in the spirit of the EMBOSS "pair" format: parameters, sequence lengths,
 * identity / similarity / gap percentages, score, then the alignment in 50-column blocks with 1-based
 * residue coordinates at both ends of every line.
 */
export function pairwiseReport(nameA: string, nameB: string, r: PairwiseResult, opts: PairwiseOptions): string {
  const matrix = resolveMatrix(opts.matrix);
  const L = r.length;
  const lenA = r.lengthA ?? r.endA, lenB = r.lengthB ?? r.endB;
  const rule = '#' + '='.repeat(71);
  const lines: string[] = [];
  const na = nameA || 'seq1', nb = nameB || 'seq2';
  lines.push(rule);
  lines.push('# Pairwise alignment');
  lines.push(`# Mode:        ${MODE_LABEL[opts.mode]}`);
  lines.push(`# Matrix:      ${matrix.name}`);
  lines.push(`# Gap open:    ${fmtNum(opts.gapOpen)}`);
  lines.push(`# Gap extend:  ${fmtNum(opts.gapExtend)}   (a gap of length k costs open + (k-1) x extend)`);
  lines.push('#');
  const region = (s: number, e: number): string => (e > s ? `${s + 1}-${e}` : 'none');
  lines.push(`# 1: ${na}   length ${lenA}, aligned ${region(r.startA, r.endA)}`);
  lines.push(`# 2: ${nb}   length ${lenB}, aligned ${region(r.startB, r.endB)}`);
  lines.push('#');
  const w = String(L).length;
  lines.push(`# Length:      ${L}`);
  lines.push(`# Identity:    ${String(r.identities).padStart(w)}/${L} (${pct(r.identities, L)})`);
  lines.push(`# Similarity:  ${String(r.similarities).padStart(w)}/${L} (${pct(r.similarities, L)})`);
  lines.push(`# Gaps:        ${String(r.gaps).padStart(w)}/${L} (${pct(r.gaps, L)})`);
  lines.push(`# Score:       ${fmtNum(r.score)}`);
  lines.push(rule);
  lines.push('');
  if (L === 0) {
    lines.push('(empty alignment: no region scores above zero)');
    lines.push('');
    return lines.join('\n');
  }
  const BLOCK = 50;
  const nameW = Math.min(20, Math.max(na.length, nb.length, 4));
  const numW = Math.max(String(r.endA).length, String(r.endB).length, String(r.startA + 1).length, 4);
  const label = (s: string): string => (s.length > nameW ? s.slice(0, nameW) : s.padEnd(nameW));
  let doneA = 0, doneB = 0; // residues consumed before the current block
  const count = (s: string): number => {
    let k = 0;
    for (let c = 0; c < s.length; c++) if (s[c] !== '-') k++;
    return k;
  };
  for (let c0 = 0; c0 < L; c0 += BLOCK) {
    const c1 = Math.min(L, c0 + BLOCK);
    const segA = r.alignedA.slice(c0, c1), segB = r.alignedB.slice(c0, c1);
    const kA = count(segA), kB = count(segB);
    const row = (nm: string, seg: string, before: number, k: number, offset: number): string => {
      const first = k > 0 ? offset + before + 1 : offset + before;
      const last = offset + before + k;
      return `${label(nm)} ${String(first).padStart(numW)} ${seg} ${String(last).padStart(numW)}`;
    };
    lines.push(row(na, segA, doneA, kA, r.startA));
    lines.push(`${' '.repeat(nameW)} ${' '.repeat(numW)} ${r.matchLine.slice(c0, c1)}`.trimEnd());
    lines.push(row(nb, segB, doneB, kB, r.startB));
    lines.push('');
    doneA += kA; doneB += kB;
  }
  return lines.join('\n');
}
