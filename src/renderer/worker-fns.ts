/**
 * Functions that may run in the Web Worker (long-running analyses). Shared by worker.ts and the
 * inline fallback in worker-client.ts. Arguments and results must be structured-cloneable.
 */
import type { ProgressFn } from '../core/types.ts';
import { alignMultiple, profileAlign } from '../core/align/msa.ts';
import { alignPair, pairwiseReport } from '../core/align/pairwise.ts';
import { bootstrapTrees, distanceMatrix } from '../core/phylo/distance.ts';
import { neighborJoining, upgma } from '../core/phylo/tree.ts';
import { foldRna } from '../core/analysis/rna.ts';
import { dotPlot } from '../core/analysis/dotplot.ts';
import { mutualInformation, entropyPlot, identityMatrix } from '../core/align/columns.ts';
import { findOrfs } from '../core/analysis/orf.ts';

type Fn = (args: any[], progress: ProgressFn) => unknown;

export const WORKER_FNS: Record<string, Fn> = {
  alignMultiple: ([seqs, type, opts], p) => alignMultiple(seqs, type, { ...(opts ?? {}), onProgress: p }),
  profileAlign: ([a, b, type, opts]) => profileAlign(a, b, type, opts),
  alignPair: ([a, b, opts, names]) => {
    const r = alignPair(a, b, opts);
    return { result: r, report: pairwiseReport(names?.[0] ?? 'A', names?.[1] ?? 'B', r, opts) };
  },
  buildTree: ([rows, names, type, model, method, gamma, pairwiseDeletion]) => {
    const d = distanceMatrix(rows, type, model, { gamma, pairwiseDeletion });
    return { tree: method === 'upgma' ? upgma(d, names) : neighborJoining(d, names), matrix: d };
  },
  bootstrap: ([rows, names, type, opts], p) => bootstrapTrees(rows, names, type, { ...opts, onProgress: p }),
  distanceMatrix: ([rows, type, model, opts]) => distanceMatrix(rows, type, model, opts),
  foldRna: ([seq, opts]) => foldRna(seq, opts),
  dotPlot: ([a, b, opts]) => dotPlot(a, b, opts),
  mutualInformation: ([rows, type, opts]) => mutualInformation(rows, type, opts),
  entropyPlot: ([rows, type, opts]) => entropyPlot(rows, type, opts),
  identityMatrix: ([rows, names, type]) => identityMatrix(rows, names, type),
  findOrfs: ([res, opts]) => findOrfs(res, opts),
};
