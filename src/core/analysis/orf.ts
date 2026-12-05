/**
 * Open reading frame search on both strands.
 */
import type { TableReport } from '../types.ts';
import { reverseComplement, ungap } from '../seq/alphabet.ts';
import { type FrameId, isStartCodon, translateCodon } from '../seq/genetic-code.ts';

export interface Orf {
  frame: FrameId; strand: 1 | -1;
  /** 0-based half-open on the forward strand */
  start: number; end: number;
  aaLength: number; hasStop: boolean; protein: string;
}

export interface OrfOptions {
  minAA?: number;
  start?: 'atg' | 'alternative' | 'any';
  strands?: 'both' | 'forward' | 'reverse';
  code?: number;
  /** report ORFs that run off the end without a stop codon */
  partial?: boolean;
  /** report only the longest ORF per stop codon (nested starts skipped) — default true */
  outermost?: boolean;
}

export function findOrfs(residues: string, opts: OrfOptions = {}): Orf[] {
  const s = ungap(residues).toUpperCase().replace(/U/g, 'T');
  const L = s.length;
  const minAA = opts.minAA ?? 100;
  const code = opts.code ?? 1;
  const mode = opts.start ?? 'atg';
  const out: Orf[] = [];
  const strands: Array<1 | -1> = opts.strands === 'forward' ? [1] : opts.strands === 'reverse' ? [-1] : [1, -1];
  for (const strand of strands) {
    const t = strand === 1 ? s : reverseComplement(s);
    for (let f = 0; f < 3; f++) {
      let curStart = -1, prot = '';
      const emit = (endNt: number, hasStop: boolean) => {
        if (curStart < 0) return;
        if (prot.length >= minAA) {
          const a = curStart, b = endNt;
          const start = strand === 1 ? a : L - b, end = strand === 1 ? b : L - a;
          out.push({ frame: `${strand === 1 ? '+' : '-'}${f + 1}` as FrameId, strand, start, end, aaLength: prot.length, hasStop, protein: prot });
        }
      };
      for (let i = f; i + 3 <= L; i += 3) {
        const cod = t.slice(i, i + 3);
        const aa = translateCodon(cod, code);
        if (curStart < 0) {
          const isStart = mode === 'any' ? aa !== '*' : isStartCodon(cod, code, mode === 'atg');
          if (isStart) { curStart = i; prot = mode === 'any' ? aa : 'M'; }
          continue;
        }
        if (aa === '*') { emit(i + 3, true); curStart = -1; prot = ''; continue; }
        prot += aa;
      }
      if (curStart >= 0 && (opts.partial ?? false)) emit(f + Math.floor((L - f) / 3) * 3, false);
    }
  }
  out.sort((a, b) => b.aaLength - a.aaLength || a.start - b.start);
  return out;
}

export function orfTable(orfs: Orf[], name: string): TableReport {
  return {
    kind: 'table', title: `ORF — ${name}`,
    columns: ['#', '阅读框', '起始', '终止', '长度 (nt)', '长度 (aa)', '终止密码子', '蛋白 (前 40 aa)'],
    rows: orfs.map((o, i) => [i + 1, o.frame, o.strand === 1 ? o.start + 1 : o.end, o.strand === 1 ? o.end : o.start + 1, o.end - o.start, o.aaLength, o.hasStop ? '有' : '无', o.protein.slice(0, 40) + (o.protein.length > 40 ? '…' : '')]),
    note: '坐标为正链 1-based；负链 ORF 的起始位置大于终止位置',
  };
}
