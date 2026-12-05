/**
 * Windowed dot plot (Maizel & Lenk): a dot at (i, j) when the window starting at A[i] and B[j]
 * scores >= stringency (identities for nucleotides, matrix score for proteins when a matrix is given).
 */
import type { SeqType } from '../types.ts';
import { isNucleotide, ungap } from '../seq/alphabet.ts';
import { encodeResidues, extendedScores, getMatrix } from '../align/matrices.ts';

export interface DotPlotResult { lenA: number; lenB: number; window: number; stringency: number; dots: Uint32Array; count: number; truncated: boolean }

export function dotPlot(a0: string, b0: string, opts: { window: number; stringency: number; type: SeqType; matrix?: string; maxDots?: number }): DotPlotResult {
  const a = ungap(a0).toUpperCase(), b = ungap(b0).toUpperCase();
  const n = a.length, m = b.length;
  const w = Math.max(1, Math.min(opts.window, n, m));
  const maxDots = opts.maxDots ?? 2_000_000;
  const buf: number[] = [];
  let truncated = false;
  const useMatrix = !isNucleotide(opts.type) && !!opts.matrix;
  const mat = useMatrix ? getMatrix(opts.matrix!) : null;
  const K = mat ? mat.alphabet.length + 1 : 0;
  const table = mat ? extendedScores(mat) : null;
  const ea = mat ? encodeResidues(mat, a) : null, eb = mat ? encodeResidues(mat, b) : null;
  const cell = (i: number, j: number): number => {
    if (table) return table[ea![i]! * K + eb![j]!]!;
    const x = a[i]!, y = b[j]!;
    return x === y || (x === 'U' && y === 'T') || (x === 'T' && y === 'U') ? 1 : 0;
  };
  // sliding window along each diagonal d = j - i
  for (let d = -(n - w); d <= m - w && !truncated; d++) {
    const i0 = Math.max(0, -d), j0 = i0 + d;
    const len = Math.min(n - i0, m - j0);
    if (len < w) continue;
    let s = 0;
    for (let k = 0; k < w; k++) s += cell(i0 + k, j0 + k);
    for (let k = 0; k + w <= len; k++) {
      if (k > 0) s += cell(i0 + k + w - 1, j0 + k + w - 1) - cell(i0 + k - 1, j0 + k - 1);
      if (s >= opts.stringency) {
        // dot at the window centre
        buf.push(i0 + k + (w >> 1), j0 + k + (w >> 1));
        if (buf.length / 2 >= maxDots) { truncated = true; break; }
      }
    }
  }
  return { lenA: n, lenB: m, window: w, stringency: opts.stringency, dots: Uint32Array.from(buf), count: buf.length / 2, truncated };
}
