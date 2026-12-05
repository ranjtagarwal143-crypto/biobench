/**
 * NCBI genetic codes and translation.
 * Codon order follows NCBI gc.prt: first base TCAG (slowest), second TCAG, third TCAG (fastest).
 */
import { IUPAC_EXPAND, reverseComplement } from './alphabet.ts';

export interface GeneticCode {
  id: number;
  name: string;
  /** 64 amino acids in TCAG order ('*' = stop) */
  aa: string;
  /** 64 chars, 'M' marks an initiation codon */
  starts: string;
}

export const GENETIC_CODES: readonly GeneticCode[] = [
  { id: 1, name: 'Standard', aa: 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '---M------**--*----M---------------M----------------------------' },
  { id: 2, name: 'Vertebrate Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSS**VVVVAAAADDEEGGGG', starts: '----------**--------------------MMMM----------**---M------------' },
  { id: 3, name: 'Yeast Mitochondrial', aa: 'FFLLSSSSYY**CCWWTTTTPPPPHHQQRRRRIIMMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '----------**----------------------MM---------------M------------' },
  { id: 4, name: 'Mold, Protozoan, Coelenterate Mitochondrial; Mycoplasma/Spiroplasma', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--MM------**-------M------------MMMM---------------M------------' },
  { id: 5, name: 'Invertebrate Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSSSVVVVAAAADDEEGGGG', starts: '---M------**--------------------MMMM---------------M------------' },
  { id: 6, name: 'Ciliate, Dasycladacean and Hexamita Nuclear', aa: 'FFLLSSSSYYQQCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--------------*--------------------M----------------------------' },
  { id: 9, name: 'Echinoderm and Flatworm Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG', starts: '-----------------------------------M---------------M------------' },
  { id: 10, name: 'Euplotid Nuclear', aa: 'FFLLSSSSYY**CCCWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '-----------------------------------M----------------------------' },
  { id: 11, name: 'Bacterial, Archaeal and Plant Plastid', aa: 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '---M------**--*----M------------MMMM---------------M------------' },
  { id: 12, name: 'Alternative Yeast Nuclear', aa: 'FFLLSSSSYY**CC*WLLLSPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '-------------------M---------------M----------------------------' },
  { id: 13, name: 'Ascidian Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNKKSSGGVVVVAAAADDEEGGGG', starts: '---M------------------------------MM---------------M------------' },
  { id: 14, name: 'Alternative Flatworm Mitochondrial', aa: 'FFLLSSSSYYY*CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNNKSSSSVVVVAAAADDEEGGGG', starts: '-----------------------------------M----------------------------' },
  { id: 16, name: 'Chlorophycean Mitochondrial', aa: 'FFLLSSSSYY*LCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '-----------------------------------M----------------------------' },
  { id: 21, name: 'Trematode Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIMMTTTTNNNKSSSSVVVVAAAADDEEGGGG', starts: '-----------------------------------M---------------M------------' },
  { id: 22, name: 'Scenedesmus obliquus Mitochondrial', aa: 'FFLLSS*SYY*LCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '-----------------------------------M----------------------------' },
  { id: 23, name: 'Thraustochytrium Mitochondrial', aa: 'FF*LSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--------------------------------M--M---------------M------------' },
  { id: 24, name: 'Rhabdopleuridae Mitochondrial', aa: 'FFLLSSSSYY**CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSSKVVVVAAAADDEEGGGG', starts: '---M---------------M---------------M---------------M------------' },
  { id: 25, name: 'Candidate Division SR1 and Gracilibacteria', aa: 'FFLLSSSSYY**CCGWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '---M-------------------------------M---------------M------------' },
  { id: 26, name: 'Pachysolen tannophilus Nuclear', aa: 'FFLLSSSSYY**CC*WLLLAPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '-------------------M---------------M----------------------------' },
  { id: 27, name: 'Karyorelict Nuclear', aa: 'FFLLSSSSYYQQCCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--------------*--------------------M----------------------------' },
  { id: 28, name: 'Condylostoma Nuclear', aa: 'FFLLSSSSYYQQCCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '----------**--*--------------------M----------------------------' },
  { id: 29, name: 'Mesodinium Nuclear', aa: 'FFLLSSSSYYYYCC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--------------*--------------------M----------------------------' },
  { id: 30, name: 'Peritrich Nuclear', aa: 'FFLLSSSSYYEECC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '--------------*--------------------M----------------------------' },
  { id: 31, name: 'Blastocrithidia Nuclear', aa: 'FFLLSSSSYYEECCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG', starts: '----------**-----------------------M----------------------------' },
  { id: 33, name: 'Cephalodiscidae Mitochondrial', aa: 'FFLLSSSSYYY*CCWWLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSSKVVVVAAAADDEEGGGG', starts: '---M-------*-------M---------------M---------------M------------' },
];

export const AA3: Readonly<Record<string, string>> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', Q: 'Gln', E: 'Glu', G: 'Gly', H: 'His', I: 'Ile',
  L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser', T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val',
  B: 'Asx', Z: 'Glx', J: 'Xle', U: 'Sec', O: 'Pyl', X: 'Xaa', '*': 'Ter', '-': '---',
};

export const BASE_ORDER = 'TCAG';
const BI: Readonly<Record<string, number>> = { T: 0, U: 0, C: 1, A: 2, G: 3, t: 0, u: 0, c: 1, a: 2, g: 3 };

export function getCode(id: number | GeneticCode = 1): GeneticCode {
  if (typeof id !== 'number') return id;
  const c = GENETIC_CODES.find(g => g.id === id);
  if (!c) throw new Error(`Unknown genetic code ${id}`);
  return c;
}

/** Index 0..63 of an unambiguous codon starting at s[i]; -1 if ambiguous/short. */
export function codonIndex(s: string, i = 0): number {
  const a = BI[s[i] ?? ''], b = BI[s[i + 1] ?? ''], c = BI[s[i + 2] ?? ''];
  return a === undefined || b === undefined || c === undefined ? -1 : a * 16 + b * 4 + c;
}

export function codonAt(index: number): string {
  return BASE_ORDER[index >> 4]! + BASE_ORDER[(index >> 2) & 3]! + BASE_ORDER[index & 3]!;
}

const memo = new Map<number, Map<string, string>>();

/**
 * Translate one codon. Handles lower case, U, IUPAC ambiguity (returns the amino acid when every
 * expansion agrees, else 'X'), gaps ('---' -> '-', partial gaps -> 'X').
 */
export function translateCodon(codon: string, code: number | GeneticCode = 1): string {
  const gc = getCode(code);
  let m = memo.get(gc.id);
  if (!m) { m = new Map(); memo.set(gc.id, m); }
  const key = codon.toUpperCase();
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  let r: string;
  if (key.length < 3) r = '';
  else if (/[-.~]/.test(key)) r = key === '---' ? '-' : 'X';
  else {
    const x = IUPAC_EXPAND[key[0]!], y = IUPAC_EXPAND[key[1]!], z = IUPAC_EXPAND[key[2]!];
    if (!x || !y || !z) r = 'X';
    else {
      let res: string | null = null;
      outer: for (const p of x) for (const q of y) for (const w of z) {
        const aa = gc.aa[BI[p]! * 16 + BI[q]! * 4 + BI[w]!]!;
        if (res === null) res = aa;
        else if (res !== aa) { res = 'X'; break outer; }
      }
      r = res ?? 'X';
    }
  }
  m.set(key, r);
  return r;
}

export function isStartCodon(codon: string, code: number | GeneticCode = 1, atgOnly = false): boolean {
  const up = codon.toUpperCase().replace(/U/g, 'T');
  if (atgOnly) return up === 'ATG';
  const i = codonIndex(up);
  return i >= 0 && getCode(code).starts[i] === 'M';
}

export function isStopCodon(codon: string, code: number | GeneticCode = 1): boolean {
  return translateCodon(codon, code) === '*';
}

export interface TranslateOptions {
  code?: number | GeneticCode;
  /** 0, 1 or 2: offset of the first codon */
  frame?: number;
  /** stop at (and exclude) the first stop codon */
  toStop?: boolean;
  /** translate the first codon as M when it is any start codon of the code */
  initiatorM?: boolean;
}

/** Translate a nucleotide string (gaps inside codons give 'X', '---' gives '-'). */
export function translate(seq: string, opts: TranslateOptions = {}): string {
  const code = getCode(opts.code ?? 1);
  const frame = opts.frame ?? 0;
  let out = '';
  for (let r = frame; r + 3 <= seq.length; r += 3) {
    const cod = seq.slice(r, r + 3);
    let aa = translateCodon(cod, code);
    if (r === frame && opts.initiatorM && isStartCodon(cod, code)) aa = 'M';
    if (aa === '*' && opts.toStop) break;
    out += aa;
  }
  return out;
}

export type FrameId = '+1' | '+2' | '+3' | '-1' | '-2' | '-3';
export const FRAMES: readonly FrameId[] = ['+1', '+2', '+3', '-1', '-2', '-3'];

/** Translate in one of the six reading frames ('-1' starts at the last base of the sequence). */
export function translateFrame(seq: string, frame: FrameId, code: number | GeneticCode = 1): string {
  const k = Number(frame[1]) - 1;
  const src = frame[0] === '-' ? reverseComplement(seq) : seq;
  return translate(src, { code, frame: k });
}

export function toThreeLetter(protein: string, sep = ''): string {
  return Array.from(protein, c => AA3[c.toUpperCase()] ?? 'Xaa').join(sep);
}

/** All codons (TCAG order) coding for an amino acid in a code ('*' for stops). */
export function codonsFor(aa: string, code: number | GeneticCode = 1): string[] {
  const gc = getCode(code);
  const out: string[] = [];
  for (let i = 0; i < 64; i++) if (gc.aa[i] === aa.toUpperCase()) out.push(codonAt(i));
  return out;
}

/**
 * Degenerate back-translation of one amino acid to an IUPAC codon (e.g. L -> YTN is not exact;
 * this returns the per-position union, which may over-represent).
 */
export function backTranslateAA(aa: string, code: number | GeneticCode = 1): string {
  const cods = codonsFor(aa, code);
  if (!cods.length) return 'NNN';
  let out = '';
  for (let p = 0; p < 3; p++) {
    const set = Array.from(new Set(cods.map(c => c[p]!))).sort().join('');
    const iupac = Object.entries(IUPAC_EXPAND).find(([k, v]) => k !== 'U' && v === set);
    out += iupac ? iupac[0] : 'N';
  }
  return out;
}
