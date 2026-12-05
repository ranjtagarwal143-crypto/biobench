/**
 * INSDC feature locations (GenBank / EMBL "FT" lines).
 * Supports: 123, 10..20, <1..>200, 5^6, complement(), join(), order(), nested combinations,
 * remote references (ACC:1..2 are kept as plain ranges with a warning-free best effort).
 * Internal coordinates are 0-based half-open; text is 1-based inclusive.
 */
import type { Feature, FeatureLocation, Sequence } from '../types.ts';
import { reverseComplement, ungap } from '../seq/alphabet.ts';

interface Span { start: number; end: number; strand: 1 | -1; partialStart: boolean; partialEnd: boolean }

function parseSpans(text: string, strand: 1 | -1): Span[] {
  const t = text.trim();
  const fn = /^(complement|join|order)\s*\((.*)\)$/s.exec(t);
  if (fn) {
    const inner = fn[2]!;
    if (fn[1] === 'complement') return parseSpans(inner, strand === 1 ? -1 : 1).reverse();
    const parts = splitTop(inner);
    const spans: Span[] = [];
    for (const p of parts) spans.push(...parseSpans(p, strand));
    return spans;
  }
  // remote reference "AB000001.1:10..20" -> keep the range
  const local = t.includes(':') ? t.slice(t.lastIndexOf(':') + 1) : t;
  let m = /^(<?)(\d+)\s*\.\.\s*(>?)(\d+)$/.exec(local);
  if (m) {
    const a = parseInt(m[2]!, 10), b = parseInt(m[4]!, 10);
    return [{ start: Math.min(a, b) - 1, end: Math.max(a, b), strand, partialStart: m[1] === '<', partialEnd: m[3] === '>' }];
  }
  m = /^(\d+)\s*\^\s*(\d+)$/.exec(local);
  if (m) {
    const a = parseInt(m[1]!, 10);
    return [{ start: a, end: a, strand, partialStart: false, partialEnd: false }];
  }
  m = /^([<>]?)(\d+)$/.exec(local);
  if (m) {
    const a = parseInt(m[2]!, 10);
    return [{ start: a - 1, end: a, strand, partialStart: m[1] === '<', partialEnd: m[1] === '>' }];
  }
  m = /^(\d+)\.(\d+)$/.exec(local); // "one of" single base between (obsolete)
  if (m) {
    const a = parseInt(m[1]!, 10), b = parseInt(m[2]!, 10);
    return [{ start: a - 1, end: b, strand, partialStart: false, partialEnd: false }];
  }
  throw new Error(`Cannot parse feature location "${text}"`);
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function parseLocation(text: string): FeatureLocation {
  const clean = text.replace(/\s+/g, '');
  const spans = parseSpans(clean, 1);
  if (!spans.length) throw new Error(`Empty feature location "${text}"`);
  const strands = new Set(spans.map(s => s.strand));
  const strand: 1 | -1 | 0 = strands.size === 1 ? spans[0]!.strand : 0;
  const start = Math.min(...spans.map(s => s.start));
  const end = Math.max(...spans.map(s => s.end));
  const loc: FeatureLocation = { start, end, strand };
  if (spans.length > 1) loc.parts = spans.map(s => ({ start: s.start, end: s.end }));
  // partial flags refer to the biological 5' / 3' ends
  const first = spans[0]!, last = spans[spans.length - 1]!;
  // (on the reverse strand spans[0] is the right-most span, whose '>' marks the biological 5' end)
  const p5 = strand === -1 ? first.partialEnd : first.partialStart;
  const p3 = strand === -1 ? last.partialStart : last.partialEnd;
  if (p5) loc.partialStart = true;
  if (p3) loc.partialEnd = true;
  return loc;
}

function rangeText(start: number, end: number, pStart: boolean, pEnd: boolean): string {
  if (end === start) return `${start}^${start + 1}`;
  if (end - start === 1 && !pStart && !pEnd) return String(start + 1);
  return `${pStart ? '<' : ''}${start + 1}..${pEnd ? '>' : ''}${end}`;
}

export function formatLocation(loc: FeatureLocation): string {
  const rev = loc.strand === -1;
  const parts = loc.parts && loc.parts.length > 1 ? loc.parts : [{ start: loc.start, end: loc.end }];
  // parts are in biological order; text lists them in ascending order inside complement(join())
  const asc = rev ? parts.slice().reverse() : parts;
  const n = asc.length;
  const items = asc.map((p, i) => {
    // for reverse strand, the biological 5' end is the right-most coordinate
    const pS = rev ? (i === 0 && !!loc.partialEnd) : (i === 0 && !!loc.partialStart);
    const pE = rev ? (i === n - 1 && !!loc.partialStart) : (i === n - 1 && !!loc.partialEnd);
    return rangeText(p.start, p.end, pS, pE);
  });
  let s = items.length > 1 ? `join(${items.join(',')})` : items[0]!;
  if (rev) s = `complement(${s})`;
  return s;
}

/** Residues covered by a feature (ungapped sequence), spliced and reverse-complemented as needed. */
export function extractFeature(seq: Sequence, f: Feature): string {
  const res = ungap(seq.residues);
  const loc = f.location;
  const parts = loc.parts && loc.parts.length ? loc.parts : [{ start: loc.start, end: loc.end }];
  if (loc.strand === -1) {
    // biological order: each part reverse-complemented, in listed order
    return parts.map(p => reverseComplement(res.slice(p.start, p.end))).join('');
  }
  return parts.map(p => res.slice(p.start, p.end)).join('');
}

/** Feature label for display: /gene, /label, /product, /locus_tag or the key. */
export function featureLabel(f: Feature): string {
  for (const k of ['label', 'gene', 'product', 'locus_tag', 'note']) {
    const q = f.qualifiers.find(x => x.key === k);
    if (q && q.value) return q.value.length > 40 ? q.value.slice(0, 37) + '...' : q.value;
  }
  return f.key;
}
