/**
 * Pure alignment editing operations on rows of residues ('-' = gap).
 * Column indices are 0-based; ranges are half-open [c0, c1).
 */
import { isGap } from '../seq/alphabet.ts';

/** Pad every row with trailing gaps to the longest row ("flush"). */
export function padRows(rows: string[]): string[] {
  const L = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map(r => (r.length < L ? r + '-'.repeat(L - r.length) : r));
}

export function insertGaps(row: string, col: number, count: number): string {
  const c = Math.max(0, col);
  const base = c > row.length ? row + '-'.repeat(c - row.length) : row;
  return base.slice(0, c) + '-'.repeat(count) + base.slice(c);
}

export function deleteRange(row: string, c0: number, c1: number): string {
  return row.slice(0, Math.max(0, c0)) + row.slice(Math.max(c0, c1));
}

/** Replace [c0, c1) with gaps (keeps the row length). */
export function gapRange(row: string, c0: number, c1: number): string {
  const a = Math.max(0, c0), b = Math.min(row.length, c1);
  if (b <= a) return row;
  return row.slice(0, a) + '-'.repeat(b - a) + row.slice(b);
}

/** Delete the gap characters inside [c0, c1) only (residues shift left, row shortens). */
export function deleteGapsInRange(row: string, c0: number, c1: number): string {
  const mid = row.slice(c0, c1).replace(/[-.~]/g, '');
  return row.slice(0, c0) + mid + row.slice(c1);
}

export function removeGapOnlyColumns(rows: string[]): { rows: string[]; removed: number } {
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  const keep: number[] = [];
  for (let c = 0; c < L; c++) if (p.some(r => !isGap(r[c]!))) keep.push(c);
  const out = p.map(r => { let s = ''; for (const c of keep) s += r[c]; return s; });
  return { rows: out, removed: L - keep.length };
}

/** Remove every column that contains a gap in any row. */
export function removeGappedColumns(rows: string[]): { rows: string[]; removed: number } {
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  const keep: number[] = [];
  for (let c = 0; c < L; c++) if (p.every(r => !isGap(r[c]!))) keep.push(c);
  return { rows: p.map(r => keep.map(c => r[c]).join('')), removed: L - keep.length };
}

/**
 * Slide the block [c0, c1) of a row by delta columns, absorbing gaps on the leading side and leaving
 * gaps behind. Returns null when there are not enough gaps to move into.
 */
export function slide(row: string, c0: number, c1: number, delta: number): string | null {
  if (delta === 0 || c1 <= c0) return row;
  let r = row;
  if (c1 + Math.max(0, delta) > r.length) r = r + '-'.repeat(c1 + delta - r.length);
  if (delta > 0) {
    const ahead = r.slice(c1, c1 + delta);
    if (ahead.length < delta || !/^[-.~]*$/.test(ahead)) return null;
    return r.slice(0, c0) + '-'.repeat(delta) + r.slice(c0, c1) + r.slice(c1 + delta);
  }
  const d = -delta;
  if (c0 - d < 0) return null;
  const behind = r.slice(c0 - d, c0);
  if (!/^[-.~]*$/.test(behind)) return null;
  return r.slice(0, c0 - d) + r.slice(c0, c1) + '-'.repeat(d) + r.slice(c1);
}

export function degapRows(rows: string[]): string[] {
  return rows.map(r => r.replace(/[-.~]/g, ''));
}

/** Remove leading/trailing columns where every row is a gap. */
export function trimEnds(rows: string[]): string[] {
  const p = padRows(rows);
  const L = p[0]?.length ?? 0;
  let a = 0, b = L;
  while (a < b && p.every(r => isGap(r[a]!))) a++;
  while (b > a && p.every(r => isGap(r[b - 1]!))) b--;
  return p.map(r => r.slice(a, b));
}

/** Extract columns [c0, c1) of every row. */
export function sliceColumns(rows: string[], c0: number, c1: number): string[] {
  return rows.map(r => r.slice(c0, c1));
}

/** Count of non-gap residues before column `col`. */
export function residuesBefore(row: string, col: number): number {
  let n = 0;
  for (let i = 0; i < Math.min(col, row.length); i++) if (!isGap(row[i]!)) n++;
  return n;
}

/** Find the next occurrence (case-insensitive, gaps ignored in the subject) of a literal pattern. */
export function findInRow(row: string, pattern: string, fromCol: number): { c0: number; c1: number } | null {
  const pat = pattern.toUpperCase().replace(/[-\s]/g, '');
  if (!pat) return null;
  // build ungapped string with column map
  const cols: number[] = [];
  let s = '';
  for (let i = 0; i < row.length; i++) if (!isGap(row[i]!)) { cols.push(i); s += row[i]!.toUpperCase(); }
  let startRes = 0;
  while (startRes < cols.length && cols[startRes]! < fromCol) startRes++;
  const k = s.indexOf(pat, startRes);
  if (k < 0) return null;
  return { c0: cols[k]!, c1: cols[k + pat.length - 1]! + 1 };
}
