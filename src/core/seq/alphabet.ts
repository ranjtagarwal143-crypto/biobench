/**
 * Alphabets, residue classification and basic nucleotide transforms.
 * Pure functions, case-preserving unless stated otherwise.
 */
import type { Feature, SeqType, Sequence } from '../types.ts';

export const GAP = '-';
/** characters treated as alignment gaps on input */
export const GAP_INPUT = '-.~';
/** IUPAC nucleotide codes (upper case), including U */
export const NT_IUPAC = 'ACGTURYSWKMBDHVN';
/** amino-acid one-letter codes incl. ambiguity (B Z J X), Sec (U), Pyl (O) and stop */
export const AA_CODES = 'ACDEFGHIKLMNPQRSTVWYBZJXUO*';
export const AA_STANDARD = 'ACDEFGHIKLMNPQRSTVWY';

/** IUPAC nucleotide code -> set of DNA bases it stands for */
export const IUPAC_EXPAND: Readonly<Record<string, string>> = {
  A: 'A', C: 'C', G: 'G', T: 'T', U: 'T',
  R: 'AG', Y: 'CT', S: 'CG', W: 'AT', K: 'GT', M: 'AC',
  B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG', N: 'ACGT',
};

/** set of bases (sorted "ACGT" subset) -> IUPAC code */
export const IUPAC_FROM_SET: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(IUPAC_EXPAND).filter(([k]) => k !== 'U').map(([k, v]) => [v, k]),
);

const COMP: Readonly<Record<string, string>> = {
  A: 'T', T: 'A', U: 'A', G: 'C', C: 'G', R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N', X: 'X', '-': '-', '*': '*', '.': '.', '~': '~', '?': '?',
};

let idCounter = 0;
/** Unique id for sequences/documents within the running app. */
export function newId(prefix = 's'): string {
  idCounter++;
  return `${prefix}${idCounter.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function isGap(ch: string): boolean {
  return ch === '-' || ch === '.' || ch === '~';
}

/** Remove whitespace, digits and other junk; normalise gap characters to '-'. */
export function cleanResidues(raw: string, keepGaps = true): string {
  let s = raw.replace(/[^A-Za-z\-.~*?]/g, '');
  s = s.replace(/[.~]/g, '-');
  if (!keepGaps) s = s.replace(/-/g, '');
  return s;
}

export function ungap(s: string): string {
  return s.replace(/[-.~]/g, '');
}

/**
 * Guess the molecule type from residues (gaps ignored).
 * >= 90% of non-gap characters in ACGTUN -> nucleotide; U > T -> RNA.
 */
export function detectType(residues: string): SeqType {
  let n = 0, nuc = 0, t = 0, u = 0;
  const lim = Math.min(residues.length, 100000);
  for (let i = 0; i < lim; i++) {
    const c = residues.charCodeAt(i) | 32; // lower-case letters
    if (c === 45 || c === 46 || c === 126 || c === 42 || c === 63) continue; // - . ~ * ?
    n++;
    if (c === 97 || c === 99 || c === 103 || c === 110) nuc++;
    else if (c === 116) { nuc++; t++; }
    else if (c === 117) { nuc++; u++; }
  }
  if (n === 0) return 'UNKNOWN';
  if (nuc / n >= 0.9) return u > t ? 'RNA' : 'DNA';
  return 'PROTEIN';
}

export function isNucleotide(type: SeqType): boolean {
  return type === 'DNA' || type === 'RNA';
}

/** Complement of one character, case preserved; RNA-aware when rna=true (A -> U). */
export function complementBase(ch: string, rna = false): string {
  const up = ch.toUpperCase();
  let c = COMP[up] ?? up;
  if (rna && c === 'T') c = 'U';
  return ch === up ? c : c.toLowerCase();
}

function looksRna(s: string): boolean {
  return /[Uu]/.test(s) && !/[Tt]/.test(s);
}

/** Complement (no reversal). */
export function complement(s: string): string {
  const rna = looksRna(s);
  let out = '';
  for (let i = 0; i < s.length; i++) out += complementBase(s[i]!, rna);
  return out;
}

export function reverse(s: string): string {
  let out = '';
  for (let i = s.length - 1; i >= 0; i--) out += s[i];
  return out;
}

export function reverseComplement(s: string): string {
  const rna = looksRna(s);
  const out = new Array<string>(s.length);
  for (let i = 0, j = s.length - 1; j >= 0; i++, j--) out[i] = complementBase(s[j]!, rna);
  return out.join('');
}

/** T -> U, case preserved */
export function toRNA(s: string): string {
  return s.replace(/T/g, 'U').replace(/t/g, 'u');
}

/** U -> T, case preserved */
export function toDNA(s: string): string {
  return s.replace(/U/g, 'T').replace(/u/g, 't');
}

/** Regex source matching an IUPAC nucleotide pattern (case-insensitive use expected). */
export function iupacToRegex(pattern: string): string {
  let out = '';
  for (const ch of pattern.toUpperCase()) {
    const set = IUPAC_EXPAND[ch];
    if (!set) throw new Error(`Not an IUPAC nucleotide code: ${ch}`);
    // the subject may contain ambiguity codes too; only exact bases matched here (plus U for T)
    const withU = set.includes('T') ? set + 'U' : set;
    out += withU.length === 1 ? withU : `[${withU}]`;
  }
  return out;
}

/** Build a Sequence with defaults (id, type detection, empty features). */
export function makeSequence(p: {
  name: string;
  residues: string;
  description?: string;
  type?: SeqType;
  features?: Feature[];
  meta?: Record<string, string>;
  id?: string;
  locked?: boolean;
}): Sequence {
  const residues = p.residues;
  return {
    id: p.id ?? newId(),
    name: (p.name || 'untitled').trim().replace(/\s+/g, '_'),
    description: p.description ?? '',
    residues,
    type: p.type ?? detectType(residues),
    features: p.features ?? [],
    meta: p.meta,
    locked: p.locked,
  };
}

/** Map a gapped (alignment) column index to an ungapped residue index; -1 if the column is a gap. */
export function columnToResidue(gapped: string, col: number): number {
  if (col < 0 || col >= gapped.length || isGap(gapped[col]!)) return -1;
  let n = 0;
  for (let i = 0; i < col; i++) if (!isGap(gapped[i]!)) n++;
  return n;
}

/** Map an ungapped residue index to its column in a gapped string; -1 if out of range. */
export function residueToColumn(gapped: string, residue: number): number {
  let n = -1;
  for (let i = 0; i < gapped.length; i++) {
    if (!isGap(gapped[i]!)) {
      n++;
      if (n === residue) return i;
    }
  }
  return -1;
}
