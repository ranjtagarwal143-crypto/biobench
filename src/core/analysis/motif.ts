/**
 * Motif / pattern search: IUPAC nucleotide patterns (with mismatches, both strands),
 * PROSITE patterns, regular expressions and BioEdit-style wildcards.
 */
import type { SeqType } from '../types.ts';
import { IUPAC_EXPAND, isNucleotide, reverseComplement } from '../seq/alphabet.ts';

export interface MotifHit { start: number; end: number; strand: 1 | -1; matched: string; mismatches: number }

export type MotifMode = 'iupac' | 'prosite' | 'regex' | 'wildcard';

/** PROSITE pattern -> RegExp source. e.g. C-x(2,4)-C-x(3)-[LIVMFYWC]-x(8)-H-x(3,5)-H. */
export function prositeToRegex(p: string): string {
  let s = p.trim().replace(/\.$/, '');
  let anchorStart = false, anchorEnd = false;
  const parts = s.split('-');
  const out = parts.map(tok => {
    let t = tok.trim();
    if (t.startsWith('<')) { anchorStart = true; t = t.slice(1); }
    if (t.endsWith('>')) { anchorEnd = true; t = t.slice(0, -1); }
    const rep = /^(.*?)\((\d+)(?:,(\d+))?\)$/.exec(t);
    let core = rep ? rep[1]! : t;
    const quant = rep ? (rep[3] ? `{${rep[2]},${rep[3]}}` : `{${rep[2]}}`) : '';
    if (core.toLowerCase() === 'x') core = '.';
    else if (core.startsWith('{')) core = `[^${core.slice(1, -1)}]`;
    else if (core.startsWith('[')) {
      const inner = core.slice(1, -1);
      if (inner.includes('>')) { anchorEnd = true; core = `(?:[${inner.replace('>', '')}]|$)`; } else core = `[${inner}]`;
    }
    return core + quant;
  });
  s = out.join('');
  return (anchorStart ? '^' : '') + s + (anchorEnd ? '$' : '');
}

/** Wildcard syntax: '*' any one residue, [ABC] any listed, {ABC} none of listed. */
export function wildcardToRegex(p: string): string {
  return p.replace(/\*/g, '.').replace(/\{([^}]*)\}/g, '[^$1]').replace(/\s+/g, '');
}

function iupacMatch(subj: string, pat: string): boolean {
  const set = IUPAC_EXPAND[pat];
  if (!set) return subj === pat;
  const sset = IUPAC_EXPAND[subj];
  if (!sset) return false;
  // subject base must be contained in the pattern's set
  for (const c of sset) if (!set.includes(c)) return false;
  return true;
}

export function searchMotif(residues: string, pattern: string, opts: { type: SeqType; bothStrands?: boolean; mismatches?: number; mode?: MotifMode }): MotifHit[] {
  const subj = residues.toUpperCase().replace(/U/g, 'T');
  const mode = opts.mode ?? (isNucleotide(opts.type) ? 'iupac' : 'prosite');
  const hits: MotifHit[] = [];
  if (!pattern.trim()) return hits;
  if (mode === 'iupac' && isNucleotide(opts.type)) {
    const pat = pattern.toUpperCase().replace(/U/g, 'T').replace(/[^A-Z]/g, '');
    const mm = Math.max(0, opts.mismatches ?? 0);
    const scan = (s: string, strand: 1 | -1) => {
      const P = pat.length;
      for (let i = 0; i + P <= s.length; i++) {
        let bad = 0;
        for (let k = 0; k < P && bad <= mm; k++) if (!iupacMatch(s[i + k]!, pat[k]!)) bad++;
        if (bad <= mm) {
          const start = strand === 1 ? i : s.length - i - P;
          hits.push({ start, end: start + P, strand, matched: residues.slice(start, start + P), mismatches: bad });
        }
      }
    };
    scan(subj, 1);
    if (opts.bothStrands) {
      const rc = reverseComplement(pat);
      if (rc !== pat) scan(reverseComplement(subj), -1);
    }
    hits.sort((a, b) => a.start - b.start);
    return hits;
  }
  const src = mode === 'prosite' ? prositeToRegex(pattern.toUpperCase()) : mode === 'wildcard' ? wildcardToRegex(pattern.toUpperCase()) : pattern;
  let re: RegExp;
  try { re = new RegExp(src, mode === 'regex' ? 'gi' : 'g'); } catch (e) { throw new Error(`无效的模式: ${(e as Error).message}`); }
  const scanRe = (s: string, strand: 1 | -1) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const start = strand === 1 ? m.index : s.length - m.index - m[0].length;
      hits.push({ start, end: start + m[0].length, strand, matched: residues.slice(start, start + m[0].length), mismatches: 0 });
      re.lastIndex = m.index + 1; // allow overlapping matches
    }
  };
  scanRe(subj, 1);
  if (opts.bothStrands && isNucleotide(opts.type)) scanRe(reverseComplement(subj), -1);
  hits.sort((a, b) => a.start - b.start);
  return hits;
}
