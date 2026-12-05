import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MATRICES, MATRIX_INFO, getMatrix, matrixNames, score, makeDnaMatrix, parseMatrixText, matrixToText,
  matrixLookup, encodeResidues, extendedScores,
} from '../../src/core/align/matrices.ts';
import {
  alignPair, pairwiseReport, scoreAlignment, alignmentStats, MAX_PAIRWISE_CELLS,
} from '../../src/core/align/pairwise.ts';
import type { PairwiseMode, PairwiseOptions } from '../../src/core/align/pairwise.ts';
import type { ScoringMatrix } from '../../src/core/types.ts';
import { IUPAC_EXPAND } from '../../src/core/seq/alphabet.ts';

/* ------------------------------------------------------------------ helpers */

function rng(seed: number): () => number {
  // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randSeq(r: () => number, alpha: string, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += alpha[Math.floor(r() * alpha.length)];
  return s;
}
const AA20 = 'ACDEFGHIKLMNPQRSTVWY';
const ungap = (s: string): string => s.replace(/-/g, '');

/** all alignments of lengths (n, m) as op strings: M = pair, X = A residue over gap, Y = gap over B residue */
const opCache = new Map<string, string[]>();
function allOps(n: number, m: number): string[] {
  const key = `${n},${m}`;
  const hit = opCache.get(key);
  if (hit) return hit;
  const out: string[] = [];
  if (n === 0 && m === 0) out.push('');
  else {
    if (n > 0 && m > 0) for (const s of allOps(n - 1, m - 1)) out.push(s + 'M');
    if (n > 0) for (const s of allOps(n - 1, m)) out.push(s + 'X');
    if (m > 0) for (const s of allOps(n, m - 1)) out.push(s + 'Y');
  }
  opCache.set(key, out);
  return out;
}

/** independent scorer of an op string (affine runs per row, optional free end gaps) */
function scoreOps(ops: string, a: string, b: string, mat: ScoringMatrix, go: number, ge: number, semi: boolean): number {
  const n = a.length, m = b.length;
  let i = 0, j = 0, s = 0, prev = '';
  for (const o of ops) {
    if (o === 'M') { s += score(mat, a[i]!, b[j]!); i++; j++; }
    else if (o === 'X') {
      if (!(semi && (j === 0 || j === m))) s -= prev === 'X' ? ge : go;
      i++;
    } else {
      if (!(semi && (i === 0 || i === n))) s -= prev === 'Y' ? ge : go;
      j++;
    }
    prev = o;
  }
  return s;
}

function bruteForce(a: string, b: string, mode: PairwiseMode, mat: ScoringMatrix, go: number, ge: number): number {
  if (mode !== 'local') {
    let best = -Infinity;
    for (const ops of allOps(a.length, b.length)) best = Math.max(best, scoreOps(ops, a, b, mat, go, ge, mode === 'semiglobal'));
    return best;
  }
  let best = 0; // empty local alignment
  for (let i0 = 0; i0 <= a.length; i0++) for (let i1 = i0; i1 <= a.length; i1++)
    for (let j0 = 0; j0 <= b.length; j0++) for (let j1 = j0; j1 <= b.length; j1++) {
      const sa = a.slice(i0, i1), sb = b.slice(j0, j1);
      for (const ops of allOps(sa.length, sb.length)) best = Math.max(best, scoreOps(ops, sa, sb, mat, go, ge, false));
    }
  return best;
}

/** independent full-table Gotoh (free end gaps written as zero-cost border transitions) */
function refGotoh(a: string, b: string, mode: PairwiseMode, mat: ScoringMatrix, go: number, ge: number): number {
  const n = a.length, m = b.length;
  const mk = (): number[][] => Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(-Infinity));
  const M = mk(), X = mk(), Y = mk();
  const semi = mode === 'semiglobal', local = mode === 'local';
  M[0]![0] = 0;
  let bestLocal = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (i === 0 && j === 0) continue;
    if (i > 0 && j > 0) {
      const d = Math.max(M[i - 1]![j - 1]!, X[i - 1]![j - 1]!, Y[i - 1]![j - 1]!, local ? 0 : -Infinity);
      M[i]![j] = d + score(mat, a[i - 1]!, b[j - 1]!);
      bestLocal = Math.max(bestLocal, M[i]![j]!);
    }
    if (i > 0) {
      const free = semi && (j === 0 || j === m);
      X[i]![j] = free
        ? Math.max(M[i - 1]![j]!, X[i - 1]![j]!, Y[i - 1]![j]!)
        : Math.max(M[i - 1]![j]! - go, X[i - 1]![j]! - ge, Y[i - 1]![j]! - go);
    }
    if (j > 0) {
      const free = semi && (i === 0 || i === n);
      Y[i]![j] = free
        ? Math.max(M[i]![j - 1]!, X[i]![j - 1]!, Y[i]![j - 1]!)
        : Math.max(M[i]![j - 1]! - go, X[i]![j - 1]! - go, Y[i]![j - 1]! - ge);
    }
  }
  if (local) return bestLocal;
  return Math.max(M[n]![m]!, X[n]![m]!, Y[n]![m]!);
}

/** structural checks every result must pass */
function checkResult(a: string, b: string, r: ReturnType<typeof alignPair>, opts: PairwiseOptions, msg: string): void {
  assert.equal(r.alignedA.length, r.alignedB.length, msg);
  assert.equal(r.length, r.alignedA.length, msg);
  assert.equal(ungap(r.alignedA), a.slice(r.startA, r.endA), `${msg} rowA`);
  assert.equal(ungap(r.alignedB), b.slice(r.startB, r.endB), `${msg} rowB`);
  for (let c = 0; c < r.length; c++) assert.ok(!(r.alignedA[c] === '-' && r.alignedB[c] === '-'), `${msg} gap-gap column`);
  if (opts.mode !== 'local') {
    assert.equal(r.startA, 0); assert.equal(r.endA, a.length); assert.equal(r.startB, 0); assert.equal(r.endB, b.length);
  }
  const mat = typeof opts.matrix === 'string' ? getMatrix(opts.matrix) : opts.matrix;
  // the reported score is the score of the returned alignment (independent op-string scorer)
  let ops = '';
  for (let c = 0; c < r.length; c++) ops += r.alignedA[c] === '-' ? 'Y' : r.alignedB[c] === '-' ? 'X' : 'M';
  const re = scoreOps(ops, ungap(r.alignedA), ungap(r.alignedB), mat, opts.gapOpen, opts.gapExtend, opts.mode === 'semiglobal');
  assert.ok(Math.abs(re - r.score) < 1e-6, `${msg} rescore ${re} vs ${r.score}`);
  assert.ok(Math.abs(scoreAlignment(r.alignedA, r.alignedB, opts) - r.score) < 1e-6, `${msg} scoreAlignment`);
  const st = alignmentStats(r.alignedA, r.alignedB, mat);
  assert.deepEqual(
    [st.identities, st.similarities, st.gaps, st.matchLine],
    [r.identities, r.similarities, r.gaps, r.matchLine], msg);
  assert.equal(r.identity, r.length ? r.identities / r.length : 0);
  assert.equal(r.similarity, r.length ? r.similarities / r.length : 0);
}

/* ------------------------------------------------------------------ matrices */

test('every matrix is well formed and symmetric', () => {
  const names = Object.keys(MATRICES);
  for (const want of ['BLOSUM30', 'BLOSUM45', 'BLOSUM50', 'BLOSUM62', 'BLOSUM80', 'BLOSUM90', 'PAM30', 'PAM70', 'PAM120', 'PAM250', 'GONNET250', 'IUB', 'CLUSTALW_DNA', 'IDENTITY_DNA']) {
    assert.ok(names.includes(want), want);
  }
  for (const name of names) {
    const m = MATRICES[name]!;
    const n = m.alphabet.length;
    assert.equal(m.name, name);
    assert.equal(m.alphabet, m.alphabet.toUpperCase(), name);
    assert.equal(new Set(m.alphabet).size, n, `${name} unique symbols`);
    assert.equal(m.scores.length, n * n, name);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      assert.equal(m.scores[i * n + j], m.scores[j * n + i], `${name} ${m.alphabet[i]}/${m.alphabet[j]} symmetric`);
    }
    const info = MATRIX_INFO[name]!;
    assert.equal(info.kind, m.kind, name);
    assert.ok(info.source.length > 10 && info.title.length > 3, name);
    assert.ok(Number.isInteger(m.defaultScore), name);
  }
  for (const n of matrixNames('protein')) assert.equal(MATRICES[n]!.kind, 'protein', n);
  for (const n of matrixNames('dna')) assert.equal(MATRICES[n]!.kind, 'dna', n);
  assert.equal(matrixNames('protein').length + matrixNames('dna').length, names.length);
  assert.equal(matrixNames('protein')[0], 'BLOSUM62');
});

test('NCBI protein matrices: alphabet, diagonals and selected entries', () => {
  const NCBI_ALPHA = 'ARNDCQEGHILKMFPSTWYVBZX*';
  // diagonals in ARNDCQEGHILKMFPSTWYV order, transcribed from https://ftp.ncbi.nlm.nih.gov/blast/matrices/
  const diag: Record<string, number[]> = {
    BLOSUM30: [4, 8, 8, 9, 17, 8, 6, 8, 14, 6, 4, 4, 6, 10, 11, 4, 5, 20, 9, 5],
    BLOSUM45: [5, 7, 6, 7, 12, 6, 6, 7, 10, 5, 5, 5, 6, 8, 9, 4, 5, 15, 8, 5],
    BLOSUM50: [5, 7, 7, 8, 13, 7, 6, 8, 10, 5, 5, 6, 7, 8, 10, 5, 5, 15, 8, 5],
    BLOSUM62: [4, 5, 6, 6, 9, 5, 5, 6, 8, 4, 4, 5, 5, 6, 7, 4, 5, 11, 7, 4],
    BLOSUM80: [7, 9, 9, 10, 13, 9, 8, 9, 12, 7, 6, 8, 9, 10, 12, 7, 8, 16, 11, 7],
    BLOSUM90: [5, 6, 7, 7, 9, 7, 6, 6, 8, 5, 5, 6, 7, 7, 8, 5, 6, 11, 8, 5],
    PAM30: [6, 8, 8, 8, 10, 8, 8, 6, 9, 8, 7, 7, 11, 9, 8, 6, 7, 13, 10, 7],
    PAM70: [5, 8, 6, 6, 9, 7, 6, 6, 8, 7, 6, 6, 10, 8, 7, 5, 6, 13, 9, 6],
    PAM120: [3, 6, 4, 5, 9, 6, 5, 5, 7, 6, 5, 5, 8, 8, 6, 3, 4, 12, 8, 5],
    PAM250: [2, 6, 2, 4, 12, 4, 4, 5, 6, 5, 6, 5, 6, 9, 6, 2, 3, 17, 10, 4],
  };
  // [W/C, F/Y, D/E, I/V, B/D, Z/E, X/X, A/*]
  const spots: Record<string, number[]> = {
    BLOSUM30: [-2, 3, 1, 4, 5, 5, -1, -7],
    BLOSUM45: [-5, 3, 2, 3, 5, 4, -1, -5],
    BLOSUM50: [-5, 4, 2, 4, 5, 5, -1, -5],
    BLOSUM62: [-2, 3, 2, 3, 4, 4, -1, -4],
    BLOSUM80: [-5, 4, 2, 4, 6, 6, -2, -8],
    BLOSUM90: [-4, 3, 1, 3, 4, 4, -2, -6],
    PAM30: [-15, 2, 2, 2, 6, 6, -5, -17],
    PAM70: [-11, 4, 3, 3, 5, 5, -3, -11],
    PAM120: [-8, 4, 3, 3, 4, 4, -2, -8],
    PAM250: [-8, 7, 3, 4, 3, 3, -1, -8],
  };
  for (const name of Object.keys(diag)) {
    const m = getMatrix(name);
    assert.equal(m.alphabet, NCBI_ALPHA, name);
    assert.deepEqual([...'ARNDCQEGHILKMFPSTWYV'].map(c => score(m, c, c)), diag[name], `${name} diagonal`);
    const pairs = ['WC', 'FY', 'DE', 'IV', 'BD', 'ZE', 'XX', 'A*'];
    assert.deepEqual(pairs.map(p => score(m, p[0]!, p[1]!)), spots[name], `${name} spots`);
    // NCBI convention: '*' against any residue = the matrix minimum, '*'/'*' = 1
    let min = Infinity;
    for (const v of m.scores) min = Math.min(min, v);
    for (const c of NCBI_ALPHA.slice(0, -1)) assert.equal(score(m, '*', c), min, `${name} */${c}`);
    assert.equal(score(m, '*', '*'), 1, name);
    assert.equal(m.defaultScore, score(m, 'X', 'X'), `${name} default = X/X`);
  }
  // full BLOSUM62 rows (NCBI): W row and C row
  const b62 = getMatrix('BLOSUM62');
  const row = (m: ScoringMatrix, r: string): number[] => [...m.alphabet].map(c => score(m, r, c));
  assert.deepEqual(row(b62, 'W'), [-3, -3, -4, -4, -2, -2, -3, -2, -2, -3, -2, -3, -1, 1, -4, -3, -2, 11, 2, -3, -4, -3, -2, -4]);
  assert.deepEqual(row(b62, 'C'), [0, -3, -3, -3, 9, -3, -4, -3, -3, -1, -1, -3, -1, -2, -3, -1, -1, -2, -2, -1, -3, -3, -2, -4]);
  // classic Dayhoff PAM250 C row
  assert.deepEqual(row(getMatrix('PAM250'), 'C').slice(0, 20), [-2, -4, -4, -5, 12, -5, -5, -3, -3, -2, -6, -5, -5, -4, -3, 0, -2, -8, 0, -2]);
});

test('GONNET250 equals ClustalW gon250mt = 10 x Gonnet et al. (1992)', () => {
  const g = getMatrix('GONNET250');
  assert.equal(g.alphabet, 'ABCDEFGHIKLMNPQRSTVWXYZ');
  assert.equal(MATRIX_INFO.GONNET250!.scale, 10);
  // Gonnet, Cohen & Benner 1992 Fig. 2 values (x10)
  const known: Array<[string, number]> = [
    ['AA', 24], ['CC', 115], ['WW', 142], ['YY', 78], ['FF', 70], ['PP', 76], ['GG', 66], ['HH', 60],
    ['FY', 51], ['WY', 41], ['DE', 27], ['IV', 31], ['LM', 28], ['KR', 27], ['IL', 28], ['ST', 15],
    ['CW', -10], ['DW', -52], ['GW', -40], ['AS', 11], ['DN', 22],
  ];
  for (const [p, v] of known) {
    assert.equal(score(g, p[0]!, p[1]!), v, p);
    assert.equal(score(g, p[1]!, p[0]!), v, p);
  }
  for (const c of 'BXZ') for (const d of g.alphabet) assert.equal(score(g, c, d), 0, `${c}/${d}`);
  assert.equal(score(g, '*', 'A'), 0);
});

test('IUB equals the IUPAC set-overlap rule; CLUSTALW_DNA is identity on ACGTU', () => {
  const iub = getMatrix('IUB');
  const cw = getMatrix('CLUSTALW_DNA');
  assert.equal(iub.alphabet, 'ABCDGHKMNRSTUVWXY');
  const set = (c: string): string => (c === 'X' ? 'ACGT' : IUPAC_EXPAND[c]!);
  for (const x of iub.alphabet) for (const y of iub.alphabet) {
    const overlap = [...set(x)].some(b => set(y).includes(b));
    assert.equal(score(iub, x, y), overlap ? 10 : -9, `IUB ${x}/${y}`);
    const base = (c: string): boolean => 'ACGTU'.includes(c);
    assert.equal(score(cw, x, y), base(x) && x === y ? 10 : 0, `CLUSTALW ${x}/${y}`);
  }
  assert.equal(score(iub, 't', 'U'), 10);
  assert.equal(score(iub, 'a', '?'), 0); // unknown: neutral default
});

test('makeDnaMatrix reproduces NCBI NUC.4.4 for bases vs every IUPAC code', () => {
  const nuc = getMatrix('NUC44');
  const mine = makeDnaMatrix(5, -4);
  assert.equal(nuc.alphabet, 'ATGCSWRYKMBVHDN');
  // independent spot values from NUC.4.4
  assert.equal(score(nuc, 'A', 'R'), 1);
  assert.equal(score(nuc, 'A', 'N'), -2);
  assert.equal(score(nuc, 'C', 'D'), -4);
  assert.equal(score(nuc, 'N', 'N'), -1);
  for (const b of 'ACGT') for (const c of nuc.alphabet) assert.equal(score(mine, b, c), score(nuc, b, c), `${b}/${c}`);
  // U/T and X/N aliases on a matrix without U and X
  assert.equal(score(nuc, 'U', 't'), 5);
  assert.equal(score(nuc, 'x', 'A'), -2);
  // strict mode and identity
  const s = makeDnaMatrix(2, -3, 'strict');
  assert.equal(score(s, 'R', 'R'), 2);
  assert.equal(score(s, 'R', 'A'), -3);
  assert.equal(score(s, 'U', 'T'), 2);
  const id = getMatrix('identity_dna');
  for (const x of id.alphabet) for (const y of id.alphabet) {
    const canon = (c: string): string => (c === 'U' ? 'T' : c === 'X' ? 'N' : c);
    assert.equal(score(id, x, y), canon(x) === canon(y) ? 1 : 0);
  }
  assert.throws(() => makeDnaMatrix(1.5, 0), /integers/);
  // average rounding: (1 + 0)/2 = 0.5 -> 1 (half up), N/A with (1,0) = 0.25 -> 0
  const avg = makeDnaMatrix(1, 0);
  assert.equal(score(avg, 'R', 'A'), 1);
  assert.equal(score(avg, 'N', 'A'), 0);
  assert.equal(score(makeDnaMatrix(1, -2), 'R', 'A'), 0); // -0.5 rounds half up to 0
  assert.equal(score(makeDnaMatrix(5, -4), 'N', 'N'), -2); // (4*5 + 12*-4)/16 = -1.75
  assert.equal(score(makeDnaMatrix(5, -4), 'J', 'A'), -4); // unknown symbol = mismatch
});

test('getMatrix / score are case-insensitive; unknown symbols use the default', () => {
  assert.equal(getMatrix('blosum62'), MATRICES.BLOSUM62);
  assert.equal(getMatrix('Blosum-62'), MATRICES.BLOSUM62);
  assert.equal(getMatrix('pam250'), MATRICES.PAM250);
  assert.equal(getMatrix('gonnet'), MATRICES.GONNET250);
  assert.equal(getMatrix('clustalw'), MATRICES.CLUSTALW_DNA);
  assert.equal(getMatrix('EDNAFULL'), MATRICES.NUC44);
  assert.equal(getMatrix('NUC.4.4'), MATRICES.NUC44);
  assert.throws(() => getMatrix('BLOSUM99'), /Unknown scoring matrix "BLOSUM99"/);
  const b = MATRICES.BLOSUM62!;
  assert.equal(score(b, 'w', 'W'), 11);
  assert.equal(score(b, 'a', 'a'), 4);
  assert.equal(score(b, 'J', 'A'), b.defaultScore);
  assert.equal(score(b, '', 'A'), b.defaultScore);
  assert.equal(score(b, 'é', 'A'), b.defaultScore);
  const lk = matrixLookup(b);
  assert.equal(lk['w'.charCodeAt(0)], b.alphabet.indexOf('W'));
  const enc = encodeResidues(b, 'aW?');
  assert.deepEqual([...enc], [0, 17, 24]);
  const ext = extendedScores(b);
  assert.equal(ext[17 * 25 + 17], 11);
  assert.equal(ext[24 * 25 + 3], b.defaultScore);
});

test('parseMatrixText / matrixToText round-trip and validation', () => {
  for (const name of Object.keys(MATRICES)) {
    const m = MATRICES[name]!;
    const back = parseMatrixText(matrixToText(m), { name, kind: m.kind, defaultScore: m.defaultScore });
    assert.equal(back.alphabet, m.alphabet, name);
    assert.deepEqual([...back.scores], [...m.scores], name);
  }
  const frac = '   A   C\nA 1.5 -0.5\nC -0.5 2.0\n';
  assert.throws(() => parseMatrixText(frac), /fractional/);
  const s = parseMatrixText(frac, { scale: 10 });
  assert.deepEqual([...s.scores], [15, -5, -5, 20]);
  assert.equal(s.kind, 'dna');
  assert.throws(() => parseMatrixText('  A C\nA 1 0\n'), /row C missing/);
  assert.throws(() => parseMatrixText('  A C\nA 1 0\nC 0\n'), /expected 2/);
  // rows in a different order are placed by label
  const r = parseMatrixText('# comment\n  A L\nL 0 5\nA 1 0\n');
  assert.equal(score(r, 'L', 'L'), 5);
  assert.equal(score(r, 'a', 'l'), 0);
  assert.equal(r.kind, 'protein'); // L is not a nucleotide symbol
  assert.equal(r.defaultScore, 0); // no X: the smallest entry
});

/* ------------------------------------------------------------------ pairwise: exhaustive checks */

test('exhaustive brute force: optimal scores for all modes (DNA, affine)', () => {
  const r = rng(12345);
  const mats: Array<[ScoringMatrix, Array<[number, number]>]> = [
    [makeDnaMatrix(2, -3), [[0, 0], [1, 1], [3, 1], [2, 3], [5, 0.5], [0.5, 2], [4, 0]]],
    [getMatrix('IUB'), [[15, 5], [5, 12], [30, 1]]],
    [getMatrix('IDENTITY_DNA'), [[0.5, 0.25], [1, 0.5]]],
  ];
  let checks = 0;
  for (const [mat, gaps] of mats) {
    for (let t = 0; t < 40; t++) {
      const a = randSeq(r, mat.name === 'IUB' ? 'ACGTRN' : 'ACGT', Math.floor(r() * 6));
      const b = randSeq(r, 'ACGT', Math.floor(r() * 6));
      for (const [go, ge] of gaps) for (const mode of ['global', 'semiglobal', 'local'] as const) {
        const opts = { mode, matrix: mat, gapOpen: go, gapExtend: ge };
        const res = alignPair(a, b, opts);
        const want = bruteForce(a, b, mode, mat, go, ge);
        assert.equal(res.score, want, `${mode} ${mat.name} ${a}/${b} go=${go} ge=${ge}`);
        checkResult(a, b, res, opts, `${mode} ${a}/${b}`);
        checks++;
      }
    }
  }
  assert.ok(checks > 1000);
});

test('exhaustive brute force: optimal scores for all modes (protein, BLOSUM62 / PAM30)', () => {
  const r = rng(777);
  const gaps: Array<[number, number]> = [[10, 0.5], [4, 1], [1, 3], [11, 1], [0, 0], [2, 2]];
  for (let t = 0; t < 60; t++) {
    const mat = t % 2 ? getMatrix('PAM30') : getMatrix('BLOSUM62');
    const a = randSeq(r, AA20, 1 + Math.floor(r() * 5));
    // b shares residues with a half of the time so that gapped alignments compete
    const b = t % 3 === 0 ? a.slice(0, 2) + randSeq(r, AA20, 1) + a.slice(2) : randSeq(r, AA20, Math.floor(r() * 6));
    if (b.length > 5) continue;
    for (const [go, ge] of gaps) for (const mode of ['global', 'semiglobal', 'local'] as const) {
      const opts = { mode, matrix: mat, gapOpen: go, gapExtend: ge };
      const res = alignPair(a, b, opts);
      assert.equal(res.score, bruteForce(a, b, mode, mat, go, ge), `${mode} ${mat.name} ${a}/${b} ${go}/${ge}`);
      checkResult(a, b, res, opts, `${mode} ${a}/${b}`);
    }
  }
});

test('medium random pairs agree with an independent full-table Gotoh', () => {
  const r = rng(4242);
  for (let t = 0; t < 60; t++) {
    const protein = t % 2 === 0;
    const mat = protein ? getMatrix(['BLOSUM62', 'BLOSUM45', 'PAM250', 'GONNET250'][t % 4]!) : getMatrix(['IUB', 'NUC44'][t % 2]!);
    const alpha = protein ? AA20 : 'ACGT';
    const a = randSeq(r, alpha, Math.floor(r() * 45));
    let b = randSeq(r, alpha, Math.floor(r() * 45));
    if (t % 3 === 0 && a.length > 6) b = a.slice(3) + b.slice(0, 5); // related pair
    const scale = mat.name === 'GONNET250' ? 10 : mat.name === 'IUB' ? 2 : 1;
    for (const [go0, ge0] of [[10, 0.5], [5, 2], [1, 4]] as Array<[number, number]>) {
      const go = go0 * scale, ge = ge0 * scale;
      for (const mode of ['global', 'semiglobal', 'local'] as const) {
        const opts = { mode, matrix: mat, gapOpen: go, gapExtend: ge };
        const res = alignPair(a, b, opts);
        assert.equal(res.score, refGotoh(a, b, mode, mat, go, ge), `${mode} ${mat.name} len ${a.length}/${b.length}`);
        checkResult(a, b, res, opts, `${mode} ${mat.name}`);
      }
    }
  }
});

/* ------------------------------------------------------------------ pairwise: textbook examples */

test('Durbin et al. (1998) HEAGAWGHEE / PAWHEAE, BLOSUM50, linear gap 8', () => {
  // Biological Sequence Analysis, ch. 2: global score 1 (Fig. 2.5), local score 28 (Fig. 2.6),
  // overlap (free end gaps) score 25. A linear gap d = 8 is open 8 + extend 8.
  const opts = (mode: PairwiseMode): PairwiseOptions => ({ mode, matrix: 'BLOSUM50', gapOpen: 8, gapExtend: 8 });
  const g = alignPair('HEAGAWGHEE', 'PAWHEAE', opts('global'));
  assert.equal(g.score, 1);
  checkResult('HEAGAWGHEE', 'PAWHEAE', g, opts('global'), 'durbin global');
  assert.equal(scoreAlignment('HEAGAWGHE-E', '--P-AW-HEAE', opts('global')), 1); // the book's alignment
  const l = alignPair('HEAGAWGHEE', 'PAWHEAE', opts('local'));
  assert.equal(l.score, 28);
  assert.equal(l.alignedA, 'AWGHE');
  assert.equal(l.alignedB, 'AW-HE');
  assert.deepEqual([l.startA, l.endA, l.startB, l.endB], [4, 9, 1, 5]);
  assert.equal(l.matchLine, '|| ||');
  const o = alignPair('HEAGAWGHEE', 'PAWHEAE', opts('semiglobal'));
  assert.equal(o.score, 25);
  assert.equal(o.alignedA, 'HEAGAWGHEE-');
  assert.equal(o.alignedB, '---PAW-HEAE');
});

test('hand-computed affine examples', () => {
  const m = makeDnaMatrix(1, -1);
  const o = (mode: PairwiseMode, go: number, ge: number): PairwiseOptions => ({ mode, matrix: m, gapOpen: go, gapExtend: ge });
  // AAAA vs AA: one gap of 2 = 2 + 1
  assert.equal(alignPair('AAAA', 'AA', o('global', 2, 1)).score, 2 - 3);
  assert.equal(alignPair('AAAA', 'AA', o('semiglobal', 2, 1)).score, 2);
  assert.equal(alignPair('AAAA', 'AA', o('local', 2, 1)).score, 2);
  // affine favours one long gap: ACCCCA vs AA (match 5, mismatch -4, open 10, extend 1) = 10 - (10 + 3)
  const r = alignPair('ACCCCA', 'AA', { mode: 'global', matrix: makeDnaMatrix(5, -4), gapOpen: 10, gapExtend: 1 });
  assert.equal(r.score, -3);
  assert.equal(r.alignedA, 'ACCCCA');
  assert.equal(r.alignedB, 'A----A');
  assert.equal(r.gaps, 4);
  // EMBOSS convention check: a single gap of length k costs open + (k-1)*extend
  for (let k = 1; k <= 6; k++) {
    assert.equal(scoreAlignment('A'.repeat(k + 2), 'A' + '-'.repeat(k) + 'A', o('global', 10, 0.5)), 2 - (10 + (k - 1) * 0.5));
  }
  // end gaps: penalised in global, free in semiglobal
  assert.equal(scoreAlignment('ACGT', '--GT', o('global', 3, 1)), 2 - 4);
  assert.equal(scoreAlignment('ACGT', '--GT', o('semiglobal', 3, 1)), 2);
  // empty inputs
  assert.equal(alignPair('', 'ACG', o('global', 3, 1)).score, -5);
  assert.equal(alignPair('', 'ACG', o('global', 3, 1)).alignedA, '---');
  assert.equal(alignPair('ACG', '', o('semiglobal', 3, 1)).score, 0);
  const e = alignPair('', '', o('global', 3, 1));
  assert.equal(e.length, 0);
  assert.equal(e.identity, 0);
  const none = alignPair('AAAA', 'CCCC', o('local', 1, 1));
  assert.equal(none.score, 0);
  assert.equal(none.length, 0);
});

test('identical sequences give identity 1 in every mode', () => {
  const r = rng(99);
  for (const [alpha, mat] of [[AA20, 'BLOSUM62'], ['ACGT', 'IUB'], [AA20, 'GONNET250'], ['ACGT', 'NUC44']] as const) {
    const s = randSeq(r, alpha, 137);
    const selfScore = [...s].reduce((acc, c) => acc + score(getMatrix(mat), c, c), 0);
    for (const mode of ['global', 'semiglobal', 'local'] as const) {
      const res = alignPair(s, s.toLowerCase(), { mode, matrix: mat, gapOpen: 10, gapExtend: 0.5 });
      assert.equal(res.identity, 1, `${mat} ${mode}`);
      assert.equal(res.similarity, 1);
      assert.equal(res.gaps, 0);
      assert.equal(res.length, 137);
      assert.equal(res.matchLine, '|'.repeat(137));
      assert.equal(res.score, selfScore);
      assert.equal(res.alignedA, s);
      assert.equal(res.alignedB, s.toLowerCase()); // case preserved
    }
  }
});

test('match line, similarity counting and input cleaning', () => {
  // BLOSUM62: I/V = 3 (':'), A/S = 1 (':'), A/T = 0 ('.'), W/A = -3 (' ')
  const res = alignPair('IAAWK', 'VSTAK', { mode: 'global', matrix: 'BLOSUM62', gapOpen: 50, gapExtend: 50 });
  assert.equal(res.matchLine, '::. |');
  assert.equal(res.identities, 1);
  assert.equal(res.similarities, 3);
  assert.equal(res.score, 3 + 1 + 0 - 3 + 5);
  // gap characters and whitespace in the inputs are ignored
  const g = alignPair('AC-GT\n', 'A.CG~T', { mode: 'global', matrix: 'IDENTITY_DNA', gapOpen: 1, gapExtend: 1 });
  assert.equal(g.alignedA, 'ACGT');
  assert.equal(g.alignedB, 'ACGT');
  assert.equal(g.score, 4);
  // identical symbols count as identical and similar even when their score is negative (BLOSUM62 X/X = -1)
  const x = alignPair('XX', 'XX', { mode: 'global', matrix: 'BLOSUM62', gapOpen: 10, gapExtend: 1 });
  assert.equal(x.identities, 2);
  assert.equal(x.similarities, 2);
  assert.equal(x.matchLine, '||');
});

test('semiglobal and local find an embedded fragment exactly', () => {
  const r = rng(2024);
  const b62 = getMatrix('BLOSUM62');
  // for the 20 standard residues the BLOSUM62 diagonal is the row maximum, so the exact placement is optimal
  for (const c of AA20) for (const d of AA20) assert.ok(score(b62, c, d) <= score(b62, c, c));
  const long = randSeq(r, AA20, 400);
  const frag = long.slice(150, 190);
  const selfScore = [...frag].reduce((acc, c) => acc + score(b62, c, c), 0);
  const semi = alignPair(long, frag, { mode: 'semiglobal', matrix: b62, gapOpen: 10, gapExtend: 0.5 });
  assert.equal(semi.score, selfScore);
  assert.equal(semi.alignedB, '-'.repeat(150) + frag + '-'.repeat(210));
  assert.equal(semi.identities, 40);
  const loc = alignPair(long, frag, { mode: 'local', matrix: b62, gapOpen: 10, gapExtend: 0.5 });
  assert.equal(loc.score, selfScore);
  assert.deepEqual([loc.startA, loc.endA, loc.startB, loc.endB], [150, 190, 0, 40]);
  const glob = alignPair(long, frag, { mode: 'global', matrix: b62, gapOpen: 10, gapExtend: 0.5 });
  assert.ok(glob.score < selfScore);
  assert.equal(glob.score, refGotohFast(long, frag, b62, 10, 0.5));
});

/** O(nm) global score with rolling rows (used only to cross-check one larger case) */
function refGotohFast(a: string, b: string, mat: ScoringMatrix, go: number, ge: number): number {
  const m = b.length;
  let M = new Array<number>(m + 1).fill(-Infinity), X = M.slice(), Y = M.slice();
  M[0] = 0;
  for (let j = 1; j <= m; j++) Y[j] = -(go + (j - 1) * ge);
  for (let i = 1; i <= a.length; i++) {
    const M2 = new Array<number>(m + 1).fill(-Infinity), X2 = M2.slice(), Y2 = M2.slice();
    X2[0] = -(go + (i - 1) * ge);
    for (let j = 1; j <= m; j++) {
      M2[j] = Math.max(M[j - 1]!, X[j - 1]!, Y[j - 1]!) + score(mat, a[i - 1]!, b[j - 1]!);
      X2[j] = Math.max(M[j]! - go, X[j]! - ge, Y[j]! - go);
      Y2[j] = Math.max(M2[j - 1]! - go, X2[j - 1]! - go, Y2[j - 1]! - ge);
    }
    M = M2; X = X2; Y = Y2;
  }
  return Math.max(M[m]!, X[m]!, Y[m]!);
}

test('larger alignments: consistency, progress and the cell limit', () => {
  const r = rng(31337);
  const a = randSeq(r, 'ACGT', 1500);
  // b = mutated copy with indels
  let b = '';
  for (const c of a) {
    const x = r();
    if (x < 0.03) continue;
    if (x < 0.06) b += randSeq(r, 'ACGT', 1 + Math.floor(r() * 4));
    b += x < 0.15 ? randSeq(r, 'ACGT', 1) : c;
  }
  for (const mode of ['global', 'semiglobal', 'local'] as const) {
    const fr: number[] = [];
    const opts: PairwiseOptions = { mode, matrix: 'NUC44', gapOpen: 10, gapExtend: 0.5, onProgress: f => fr.push(f) };
    const res = alignPair(a, b, opts);
    checkResult(a, b, res, opts, `large ${mode}`);
    assert.ok(res.identity > 0.7, `${mode} identity ${res.identity}`);
    assert.equal(fr[fr.length - 1], 1);
    for (let k = 1; k < fr.length; k++) assert.ok(fr[k]! >= fr[k - 1]!);
  }
  assert.equal(alignPair(a, b, { mode: 'global', matrix: 'NUC44', gapOpen: 10, gapExtend: 0.5 }).score,
    refGotohFast(a, b, getMatrix('NUC44'), 10, 0.5));
  // refuse > 2e8 cells before allocating anything
  assert.equal(MAX_PAIRWISE_CELLS, 2e8);
  assert.throws(() => alignPair('A'.repeat(20000), 'C'.repeat(10000), { mode: 'global', matrix: 'IUB', gapOpen: 10, gapExtend: 1 }), /too long/);
  assert.throws(() => alignPair('A', 'A', { mode: 'global', matrix: 'IUB', gapOpen: -1, gapExtend: 1 }), /Gap penalties/);
  assert.throws(() => alignPair('A', 'A', { mode: 'fast' as PairwiseMode, matrix: 'IUB', gapOpen: 1, gapExtend: 1 }), /mode/);
  assert.throws(() => alignPair('A', 'A', { mode: 'global', matrix: 'NOPE', gapOpen: 1, gapExtend: 1 }), /Unknown scoring matrix/);
});

/* ------------------------------------------------------------------ report */

test('pairwiseReport: header numbers and 50-column blocks with coordinates', () => {
  const r = rng(5);
  const a = randSeq(r, AA20, 123);
  const b = a.slice(0, 60) + 'WWW' + a.slice(60, 110);
  const opts: PairwiseOptions = { mode: 'global', matrix: 'BLOSUM62', gapOpen: 10, gapExtend: 0.5 };
  const res = alignPair(a, b, opts);
  const rep = pairwiseReport('query', 'subject', res, opts);
  const L = res.length;
  assert.match(rep, /# Mode: +global \(Needleman-Wunsch, end gaps penalised\)/);
  assert.match(rep, /# Matrix: +BLOSUM62/);
  assert.match(rep, /# Gap open: +10\.0/);
  assert.match(rep, /# Gap extend: +0\.5/);
  assert.ok(rep.includes(`# 1: query   length 123, aligned 1-123`));
  assert.ok(rep.includes(`# 2: subject   length 113, aligned 1-113`));
  assert.ok(rep.includes(`# Length:      ${L}`));
  assert.ok(rep.includes(`# Identity:    ${res.identities}/${L} (${(100 * res.identities / L).toFixed(1).padStart(5)}%)`));
  assert.ok(rep.includes(`# Gaps:        ${String(res.gaps).padStart(String(L).length)}/${L}`));
  assert.ok(rep.includes(`# Score:       ${Number.isInteger(res.score) ? res.score.toFixed(1) : String(res.score)}`));
  // parse the blocks back
  const seqLines = rep.split('\n').filter(l => /^(query|subject) /.test(l));
  assert.equal(seqLines.length, 2 * Math.ceil(L / 50));
  let rowA = '', rowB = '', nextA = 1, nextB = 1;
  for (let k = 0; k < seqLines.length; k += 2) {
    for (const [line, which] of [[seqLines[k]!, 'A'], [seqLines[k + 1]!, 'B']] as const) {
      const m = /^\S+\s+(\d+) (\S+) +(\d+)$/.exec(line);
      assert.ok(m, line);
      const [, s, seg, e] = m!;
      assert.ok(seg!.length <= 50);
      const residues = ungap(seg!).length;
      const next = which === 'A' ? nextA : nextB;
      if (residues > 0) {
        assert.equal(Number(s), next, line);
        assert.equal(Number(e), next + residues - 1, line);
      }
      if (which === 'A') { rowA += seg; nextA += residues; } else { rowB += seg; nextB += residues; }
    }
  }
  assert.equal(rowA, res.alignedA);
  assert.equal(rowB, res.alignedB);
  // local report: coordinates are offsets into the full sequences
  const lo: PairwiseOptions = { mode: 'local', matrix: 'BLOSUM62', gapOpen: 10, gapExtend: 0.5 };
  const lr = alignPair('PPPPPPPP' + a.slice(10, 40), a.slice(10, 40) + 'GGGG', lo);
  const lrep = pairwiseReport('x', 'y', lr, lo);
  assert.ok(lrep.includes('aligned 9-38'));
  assert.match(lrep, /\nx +9 \S+ +38\n/);
  assert.match(lrep, /\ny +1 \S+ +30\n/);
  // empty local alignment
  const er = alignPair('WWW', 'PPP', lo);
  assert.match(pairwiseReport('x', 'y', er, lo), /empty alignment/);
});
