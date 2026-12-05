/**
 * Column statistics and whole-alignment analyses: consensus, identity/similarity shading,
 * identity matrix, Shannon entropy, mutual information, positional summary, translation,
 * back-translation and conserved regions.
 */
import type { ChartReport, MatrixReport, SeqType, TableReport } from '../types.ts';
import { IUPAC_FROM_SET, isGap, isNucleotide, ungap } from '../seq/alphabet.ts';
import { translate, translateCodon } from '../seq/genetic-code.ts';
import { padRows } from './ops.ts';

/** Default protein similarity groups (residues in one group count as "similar"). */
export const SIMILARITY_GROUPS: string[] = ['GAVLIM', 'FYW', 'C', 'ST', 'KRH', 'DENQ', 'P'];

const groupOf = new Map<string, number>();
SIMILARITY_GROUPS.forEach((g, i) => { for (const c of g) groupOf.set(c, i); });

export interface ConsensusOptions { threshold: number; ignoreGaps: boolean; iupac: boolean }

function norm(ch: string, nuc: boolean): string {
  const u = ch.toUpperCase();
  return nuc && u === 'U' ? 'T' : u;
}

interface ColumnCount { counts: Map<string, number>; total: number; gaps: number }

function countColumn(rows: string[], c: number, nuc: boolean): ColumnCount {
  const counts = new Map<string, number>();
  let gaps = 0;
  for (const r of rows) {
    const ch = r[c] ?? '-';
    if (isGap(ch)) { gaps++; continue; }
    const k = norm(ch, nuc);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return { counts, total: rows.length, gaps };
}

/** Majority-rule consensus. Non-consensus columns get 'N' (nucleotide) or 'X' (protein). */
export function consensus(rows: string[], type: SeqType, opts: ConsensusOptions): string {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  let out = '';
  for (let c = 0; c < L; c++) {
    const { counts, total, gaps } = countColumn(p, c, nuc);
    const denom = opts.ignoreGaps ? total - gaps : total;
    if (denom <= 0 || counts.size === 0) { out += '-'; continue; }
    if (!opts.ignoreGaps && gaps / total >= opts.threshold && gaps >= Math.max(...counts.values())) { out += '-'; continue; }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const [best, n] = sorted[0]!;
    if (n / denom >= opts.threshold) { out += best; continue; }
    if (opts.iupac && nuc) {
      let cum = 0;
      const set = new Set<string>();
      for (const [k, v] of sorted) {
        if (!'ACGT'.includes(k)) continue;
        set.add(k); cum += v;
        if (cum / denom >= opts.threshold) break;
      }
      const key = [...set].sort((a, b) => 'ACGT'.indexOf(a) - 'ACGT'.indexOf(b)).join('');
      out += IUPAC_FROM_SET[key] ?? 'N';
      continue;
    }
    out += nuc ? 'N' : 'X';
  }
  return out;
}

/**
 * Per-cell shading class (rows x columns, row-major): 0 none, 1 similar, 2 identical.
 * A cell is "identical" when its residue equals the column's most common residue and that residue's
 * share of all rows is >= threshold. For proteins in 'similarity' mode, residues in the same
 * similarity group as the dominant residue are "similar" when the group's share is >= threshold.
 * With `ref` (a row), the comparison residue is the reference row's residue instead.
 */
export function shadeClasses(rows: string[], type: SeqType, mode: 'identity' | 'similarity', threshold: number, ref?: string): Uint8Array {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const R = p.length, L = p[0]?.length ?? 0;
  const out = new Uint8Array(R * L);
  for (let c = 0; c < L; c++) {
    const { counts, total } = countColumn(p, c, nuc);
    if (!counts.size) continue;
    let target: string;
    if (ref !== undefined) {
      const rc = ref[c] ?? '-';
      if (isGap(rc)) continue;
      target = norm(rc, nuc);
    } else {
      target = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    }
    const idShare = (counts.get(target) ?? 0) / total;
    const g = groupOf.get(target);
    let simShare = 0;
    if (mode === 'similarity' && !nuc && g !== undefined) {
      for (const [k, v] of counts) if (groupOf.get(k) === g) simShare += v;
      simShare /= total;
    }
    for (let r = 0; r < R; r++) {
      const ch = p[r]![c]!;
      if (isGap(ch)) continue;
      const k = norm(ch, nuc);
      if (k === target && idShare >= threshold) out[r * L + c] = 2;
      else if (mode === 'similarity' && !nuc && g !== undefined && groupOf.get(k) === g && simShare >= threshold) out[r * L + c] = 1;
      else if (k === target && mode === 'similarity' && simShare >= threshold) out[r * L + c] = 1;
    }
  }
  return out;
}

/** Pairwise identity over columns where both rows have a residue. */
export function pairIdentity(a: string, b: string, nuc = true): { identity: number; compared: number; identical: number } {
  const L = Math.min(a.length, b.length);
  let compared = 0, identical = 0;
  for (let c = 0; c < L; c++) {
    const x = a[c]!, y = b[c]!;
    if (isGap(x) || isGap(y)) continue;
    compared++;
    if (norm(x, nuc) === norm(y, nuc)) identical++;
  }
  return { identity: compared ? identical / compared : 0, compared, identical };
}

export function identityMatrix(rows: string[], names: string[], type: SeqType): MatrixReport {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const n = p.length;
  const values: number[][] = [];
  for (let i = 0; i < n; i++) {
    values.push([]);
    for (let j = 0; j < n; j++) values[i]!.push(i === j ? 1 : pairIdentity(p[i]!, p[j]!, nuc).identity);
  }
  return { kind: 'matrix', title: '序列一致性矩阵 (Identity matrix)', labels: names, values, format: 'percent', note: '一致性 = 相同位点数 / 两条序列均非空位的位点数' };
}

function log2(x: number): number { return Math.log(x) / Math.LN2; }

export function columnEntropy(rows: string[], c: number, nuc: boolean, gapsAsState = false): number {
  const { counts, total, gaps } = countColumn(rows, c, nuc);
  const n = gapsAsState ? total : total - gaps;
  if (n <= 0) return 0;
  let h = 0;
  for (const v of counts.values()) { const q = v / n; h -= q * log2(q); }
  if (gapsAsState && gaps) { const q = gaps / n; h -= q * log2(q); }
  return h;
}

export function entropyPlot(rows: string[], type: SeqType, opts: { gapsAsState?: boolean; window?: number } = {}): ChartReport {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  const raw: number[] = [];
  for (let c = 0; c < L; c++) raw.push(columnEntropy(p, c, nuc, opts.gapsAsState));
  const w = Math.max(1, opts.window ?? 1);
  const pts: Array<[number, number]> = [];
  for (let c = 0; c < L; c++) {
    if (w === 1) { pts.push([c + 1, raw[c]!]); continue; }
    const a = Math.max(0, c - (w >> 1)), b = Math.min(L, a + w);
    let s = 0; for (let k = a; k < b; k++) s += raw[k]!;
    pts.push([c + 1, s / (b - a)]);
  }
  const mean = raw.length ? raw.reduce((x, y) => x + y, 0) / raw.length : 0;
  return {
    kind: 'chart', chart: 'area', title: '香农熵 (Entropy) H(x)', xLabel: '比对位置', yLabel: 'H (bits)',
    series: [{ name: 'H(x)', points: pts }], refLines: [{ y: mean, label: `平均 ${mean.toFixed(3)}` }],
    note: `最大熵：${nuc ? '2 (DNA)' : '4.32 (蛋白)'}；共 ${L} 列，平均 ${mean.toFixed(4)} bits`,
  };
}

export function mutualInformation(rows: string[], type: SeqType, opts: { minEntropy?: number; top?: number } = {}): { report: TableReport; matrix: Float32Array; length: number } {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const L = p[0]?.length ?? 0, n = p.length;
  const minH = opts.minEntropy ?? 0.1;
  const H = new Float64Array(L);
  for (let c = 0; c < L; c++) H[c] = columnEntropy(p, c, nuc, true);
  const cols = [...Array(L).keys()].filter(c => H[c]! >= minH);
  const matrix = new Float32Array(L * L);
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      const a = cols[i]!, b = cols[j]!;
      const joint = new Map<string, number>();
      for (let r = 0; r < n; r++) { const k = norm(p[r]![a]!, nuc) + norm(p[r]![b]!, nuc); joint.set(k, (joint.get(k) ?? 0) + 1); }
      let hj = 0;
      for (const v of joint.values()) { const q = v / n; hj -= q * log2(q); }
      const mi = H[a]! + H[b]! - hj;
      matrix[a * L + b] = matrix[b * L + a] = mi;
      pairs.push([a, b, mi]);
    }
  }
  pairs.sort((x, y) => y[2] - x[2]);
  const top = pairs.slice(0, opts.top ?? 50);
  return {
    report: { kind: 'table', title: '互信息 (Mutual information)', columns: ['位置 i', '位置 j', 'M(i,j) bits', 'H(i)', 'H(j)'], rows: top.map(([a, b, m]) => [a + 1, b + 1, +m.toFixed(4), +H[a]!.toFixed(3), +H[b]!.toFixed(3)]), note: `仅计算熵 ≥ ${minH} 的列（${cols.length} 列），空位视为一种状态` },
    matrix, length: L,
  };
}

export function positionalSummary(rows: string[], type: SeqType, c0 = 0, c1?: number): TableReport {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  const end = Math.min(L, c1 ?? L);
  const alphabet = nuc ? ['A', 'C', 'G', 'T', 'N'] : 'ACDEFGHIKLMNPQRSTVWY'.split('');
  const out: TableReport = { kind: 'table', title: '位点汇总 (Positional summary)', columns: ['位置', ...alphabet, '其他', '空位', '最多', 'H(bits)'], rows: [] };
  for (let c = Math.max(0, c0); c < end; c++) {
    const { counts, gaps } = countColumn(p, c, nuc);
    let other = 0;
    for (const [k, v] of counts) if (!alphabet.includes(k)) other += v;
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    out.rows.push([c + 1, ...alphabet.map(a => counts.get(a) ?? 0), other, gaps, best ? best[0] : '-', +columnEntropy(p, c, nuc).toFixed(3)]);
  }
  return out;
}

/** Translate every row codon by codon (column triplets starting at `frame`). '---' -> '-'. */
export function translateAlignment(rows: string[], code: number, frame = 0): string[] {
  return rows.map(r => {
    let s = '';
    for (let c = frame; c + 3 <= r.length; c += 3) s += translateCodon(r.slice(c, c + 3), code);
    return s;
  });
}

/**
 * Thread nucleotide sequences onto an aligned protein alignment: each residue takes the next codon of
 * the matching (ungapped) nucleotide sequence, each gap becomes '---'.
 */
export function backTranslateAlignment(protRows: string[], ntSeqs: string[], code: number): { rows: string[]; warnings: string[] } {
  const warnings: string[] = [];
  const rows = protRows.map((pr, i) => {
    const nt = ungap(ntSeqs[i] ?? '');
    let k = 0, out = '', mism = 0;
    for (const aa of pr) {
      if (isGap(aa)) { out += '---'; continue; }
      const cod = nt.slice(k, k + 3);
      k += 3;
      if (cod.length < 3) { out += cod.padEnd(3, '-'); mism++; continue; }
      if (translateCodon(cod, code).toUpperCase() !== aa.toUpperCase() && aa.toUpperCase() !== 'X') mism++;
      out += cod;
    }
    if (mism) warnings.push(`第 ${i + 1} 条序列有 ${mism} 个密码子与蛋白残基不对应`);
    if (k < nt.length) warnings.push(`第 ${i + 1} 条序列末尾多出 ${nt.length - k} 个核苷酸`);
    return out;
  });
  return { rows, warnings };
}

export function conservedRegions(rows: string[], type: SeqType, opts: { minLength: number; minIdentity: number }): TableReport {
  const nuc = isNucleotide(type);
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  const ok: boolean[] = [];
  for (let c = 0; c < L; c++) {
    const { counts, total, gaps } = countColumn(p, c, nuc);
    const best = counts.size ? Math.max(...counts.values()) : 0;
    ok.push(gaps === 0 && best / total >= opts.minIdentity);
  }
  const out: TableReport = { kind: 'table', title: '保守区 (Conserved regions)', columns: ['起始', '终止', '长度', '一致序列'], rows: [] };
  const cons = consensus(p, type, { threshold: 0, ignoreGaps: true, iupac: false });
  let s = -1;
  for (let c = 0; c <= L; c++) {
    if (c < L && ok[c]) { if (s < 0) s = c; continue; }
    if (s >= 0 && c - s >= opts.minLength) out.rows.push([s + 1, c, c - s, cons.slice(s, c)]);
    s = -1;
  }
  out.note = `条件：无空位、最常见残基比例 ≥ ${(opts.minIdentity * 100).toFixed(0)}%、长度 ≥ ${opts.minLength}`;
  return out;
}

/** Translate full (ungapped) sequence in the frame, for helpers. */
export function translateRow(r: string, code: number, frame = 0): string {
  return translate(ungap(r), { code, frame });
}
