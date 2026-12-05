/**
 * Sequence file formats: detection, parsing and writing.
 * FASTA, GenBank, EMBL, NBRF/PIR, PHYLIP (interleaved / sequential, relaxed names), Clustal ALN,
 * GCG MSF, MEGA, NEXUS, Stockholm, GCG single sequence, raw; ABI/SCF via ../trace.
 */
import type { Feature, FormatId, ParseResult, Qualifier, Sequence } from '../types.ts';
import { cleanResidues, detectType, isNucleotide, makeSequence, ungap } from '../seq/alphabet.ts';
import { formatLocation, parseLocation } from './features.ts';
import { parseTrace } from '../trace/trace.ts';

export interface FormatInfo { id: FormatId; label: string; extensions: string[]; alignment: boolean; canWrite: boolean; binary: boolean }

export const FORMATS: FormatInfo[] = [
  { id: 'fasta', label: 'FASTA', extensions: ['fasta', 'fas', 'fa', 'fna', 'faa', 'ffn', 'seq', 'fst', 'txt'], alignment: false, canWrite: true, binary: false },
  { id: 'genbank', label: 'GenBank', extensions: ['gb', 'gbk', 'genbank', 'gbff', 'ape'], alignment: false, canWrite: true, binary: false },
  { id: 'embl', label: 'EMBL', extensions: ['embl', 'emb'], alignment: false, canWrite: true, binary: false },
  { id: 'pir', label: 'NBRF/PIR', extensions: ['pir', 'nbrf'], alignment: false, canWrite: true, binary: false },
  { id: 'clustal', label: 'Clustal ALN', extensions: ['aln', 'clustal', 'clw'], alignment: true, canWrite: true, binary: false },
  { id: 'phylip', label: 'PHYLIP (interleaved)', extensions: ['phy', 'phylip', 'ph'], alignment: true, canWrite: true, binary: false },
  { id: 'phylip-seq', label: 'PHYLIP (sequential)', extensions: ['phy', 'phylip'], alignment: true, canWrite: true, binary: false },
  { id: 'msf', label: 'GCG MSF', extensions: ['msf'], alignment: true, canWrite: true, binary: false },
  { id: 'mega', label: 'MEGA', extensions: ['meg', 'mega'], alignment: true, canWrite: true, binary: false },
  { id: 'nexus', label: 'NEXUS', extensions: ['nex', 'nexus', 'nxs'], alignment: true, canWrite: true, binary: false },
  { id: 'stockholm', label: 'Stockholm', extensions: ['sto', 'stk', 'stockholm'], alignment: true, canWrite: true, binary: false },
  { id: 'gcg', label: 'GCG', extensions: ['gcg'], alignment: false, canWrite: true, binary: false },
  { id: 'raw', label: '纯文本 (Raw)', extensions: ['raw'], alignment: false, canWrite: true, binary: false },
  { id: 'abi', label: 'ABI 色谱图', extensions: ['ab1', 'abi', 'ab'], alignment: false, canWrite: false, binary: true },
  { id: 'scf', label: 'SCF 色谱图', extensions: ['scf'], alignment: false, canWrite: false, binary: true },
];

export function formatInfo(id: FormatId): FormatInfo {
  return FORMATS.find(f => f.id === id) ?? FORMATS[0]!;
}

function ext(fileName?: string): string {
  if (!fileName) return '';
  const i = fileName.lastIndexOf('.');
  return i < 0 ? '' : fileName.slice(i + 1).toLowerCase();
}

/** Guess the format from content (preferred) and file extension. */
export function detectFormat(text: string, fileName?: string): FormatId {
  const t = text.replace(/^﻿/, '').replace(/^\s+/, '');
  const head = t.slice(0, 4000);
  const firstLine = head.split(/\r?\n/, 1)[0] ?? '';
  if (/^LOCUS\s/.test(t)) return 'genbank';
  if (/^ID\s{3}/.test(t) && /\nSQ\s{3}/.test(t)) return 'embl';
  if (/^#\s*STOCKHOLM/i.test(t)) return 'stockholm';
  if (/^#NEXUS/i.test(t)) return 'nexus';
  if (/^#mega/i.test(t)) return 'mega';
  if (/^(CLUSTAL|MUSCLE|PROBCONS|T-COFFEE|MAFFT)/i.test(firstLine)) return 'clustal';
  if (/^>[PFDRNCX][1-3L];/.test(t)) return 'pir';
  if (t.startsWith('>')) return 'fasta';
  if (/^!!(NA|AA)_MULTIPLE_ALIGNMENT/.test(t) || (/MSF:\s*\d+/.test(head) && /\n\s*\/\/\s*\n/.test(head + '\n'))) return 'msf';
  if (/^\s*\d+\s+\d+(\s+[A-Za-z]+)?\s*$/.test(firstLine)) {
    return looksSequentialPhylip(t) ? 'phylip-seq' : 'phylip';
  }
  if (/^!!(NA|AA)_SEQUENCE/.test(t) || (/\.\.\s*$/m.test(head) && /Check:\s*\d+/.test(head))) return 'gcg';
  if (t.startsWith(';')) return 'fasta';
  const e = ext(fileName);
  const byExt = FORMATS.find(f => f.extensions.includes(e) && !f.binary && f.id !== 'fasta');
  if (byExt && e !== 'txt') return byExt.id;
  return 'raw';
}

function looksSequentialPhylip(t: string): boolean {
  const lines = t.split(/\r?\n/).filter(l => l.trim());
  const m = /^\s*(\d+)\s+(\d+)/.exec(lines[0]!);
  if (!m) return false;
  // use whichever layout parses (interleaved first: both agree when every sequence fits on one line)
  try { parsePhylip(t, false); return false; } catch { /* fall through */ }
  try { parsePhylip(t, true); return true; } catch { /* ignore */ }
  return false;
}

/* =============================== parsers =============================== */

function finish(format: FormatId, sequences: Sequence[], warnings: string[], alignmentFormat: boolean): ParseResult {
  if (!sequences.length) throw new Error('文件中没有找到序列 (no sequences found)');
  // unique names are not required but warn about empty sequences
  for (const s of sequences) if (!s.residues.length) warnings.push(`序列 ${s.name} 为空`);
  const lens = new Set(sequences.map(s => s.residues.length));
  const hasGaps = sequences.some(s => s.residues.includes('-'));
  return { format, sequences, warnings, isAlignment: alignmentFormat || (sequences.length > 1 && lens.size === 1 && hasGaps) };
}

function lines(text: string): string[] {
  return text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
}

export function parseFasta(text: string): ParseResult {
  const seqs: Sequence[] = [];
  const warnings: string[] = [];
  let name: string | null = null, desc = '', buf: string[] = [];
  const flush = () => {
    if (name === null) return;
    seqs.push(makeSequence({ name: name || `seq${seqs.length + 1}`, description: desc, residues: cleanResidues(buf.join('')) }));
  };
  for (const raw of lines(text)) {
    const l = raw.trimEnd();
    if (l.startsWith('>')) {
      flush();
      const h = l.slice(1).trim();
      const sp = h.search(/\s/);
      name = sp < 0 ? h : h.slice(0, sp);
      desc = sp < 0 ? '' : h.slice(sp + 1).trim();
      buf = [];
    } else if (l.startsWith(';')) {
      continue;
    } else if (l) {
      if (name === null) { name = 'untitled'; desc = ''; buf = []; warnings.push('第一条序列缺少 > 标题行'); }
      buf.push(l);
    }
  }
  flush();
  return finish('fasta', seqs, warnings, false);
}

function parseQualifiers(lines: string[]): Qualifier[] {
  const quals: Qualifier[] = [];
  let cur: Qualifier | null = null;
  for (const l of lines) {
    const m = /^\/([^=\s]+)(?:=(.*))?$/.exec(l);
    if (m && !(cur && cur.value.startsWith('"') && !isClosed(cur.value))) {
      cur = { key: m[1]!, value: m[2] ?? '' };
      quals.push(cur);
    } else if (cur) {
      const joiner = cur.key === 'translation' ? '' : ' ';
      cur.value += joiner + l;
    }
  }
  for (const q of quals) {
    if (q.value.startsWith('"') && q.value.endsWith('"') && q.value.length >= 2) q.value = q.value.slice(1, -1).replace(/""/g, '"');
  }
  return quals;
}

function isClosed(v: string): boolean {
  // a quoted value is closed when it ends in an odd run of quotes
  if (v.length < 2 || !v.endsWith('"')) return false;
  let n = 0;
  for (let i = v.length - 1; i >= 1 && v[i] === '"'; i--) n++;
  return n % 2 === 1;
}

function parseFeatureTable(ftLines: string[], keyCol: number, qualCol: number, warnings: string[]): Feature[] {
  const feats: Feature[] = [];
  let key = '', locText = '', qualLines: string[] = [], inLoc = false;
  const flush = () => {
    if (!key) return;
    try {
      feats.push({ key, location: parseLocation(locText), qualifiers: parseQualifiers(qualLines) });
    } catch (e) {
      warnings.push(`无法解析特征 ${key} 的位置: ${locText}`);
    }
  };
  for (const l of ftLines) {
    const keyPart = l.slice(keyCol, qualCol).trim();
    const rest = l.slice(qualCol).trim();
    if (keyPart) {
      flush();
      key = keyPart; locText = rest; qualLines = []; inLoc = true;
    } else if (inLoc && !rest.startsWith('/')) {
      locText += rest;
    } else {
      inLoc = false;
      qualLines.push(rest);
    }
  }
  flush();
  return feats;
}

export function parseGenBank(text: string): ParseResult {
  const seqs: Sequence[] = [];
  const warnings: string[] = [];
  const records = text.replace(/^﻿/, '').split(/^\/\/\s*$/m).filter(r => /LOCUS\s/.test(r));
  for (const rec of records) {
    const ls = lines(rec);
    const meta: Record<string, string> = {};
    let name = '', definition = '', section = '', sub = '';
    const ftLines: string[] = [];
    const seqParts: string[] = [];
    let circular = false;
    for (const l of ls) {
      if (!l.trim()) continue;
      const head = l.slice(0, 12).trim();
      const body = l.slice(12).trim();
      if (/^[A-Z]/.test(l)) {
        section = head.split(/\s+/)[0]!;
        sub = '';
        if (section === 'LOCUS') {
          const tok = l.slice(5).trim().split(/\s+/);
          name = tok[0] ?? 'untitled';
          circular = /\bcircular\b/i.test(l);
          const mol = /\b(ss-|ds-|ms-)?(DNA|RNA|mRNA|rRNA|tRNA|AA|cRNA)\b/.exec(l);
          if (mol) meta.molType = mol[0];
          const date = /\d{2}-[A-Z]{3}-\d{4}/.exec(l);
          if (date) meta.date = date[0];
          const div = /\s([A-Z]{3})\s+\d{2}-[A-Z]{3}-\d{4}/.exec(l);
          if (div) meta.division = div[1]!;
        } else if (section === 'DEFINITION') definition = body;
        else if (section === 'ACCESSION') meta.accession = body.split(/\s+/)[0] ?? '';
        else if (section === 'VERSION') meta.version = body.split(/\s+/)[0] ?? '';
        else if (section === 'KEYWORDS') meta.keywords = body === '.' ? '' : body.replace(/\.$/, '');
        else if (section === 'SOURCE') meta.source = body;
        else if (section === 'ORIGIN') { /* sequence follows */ }
        continue;
      }
      if (section === 'FEATURES') { ftLines.push(l); continue; }
      if (section === 'ORIGIN') { seqParts.push(l.replace(/[\d\s]/g, '')); continue; }
      if (head === 'ORGANISM') { sub = 'ORGANISM'; meta.organism = body; continue; }
      if (head) { sub = head; continue; }
      // continuation lines
      if (section === 'DEFINITION') definition += ' ' + body;
      else if (section === 'KEYWORDS') meta.keywords = ((meta.keywords ?? '') + ' ' + body).trim().replace(/\.$/, '');
      else if (section === 'SOURCE' && sub === 'ORGANISM') meta.taxonomy = ((meta.taxonomy ?? '') + ' ' + body).trim();
    }
    if (circular) meta.topology = 'circular';
    const features = parseFeatureTable(ftLines, 5, 21, warnings);
    const residues = cleanResidues(seqParts.join(''), false);
    const s = makeSequence({ name, description: definition.replace(/\.$/, ''), residues, features, meta });
    if (meta.molType && /AA/.test(meta.molType)) s.type = 'PROTEIN';
    seqs.push(s);
  }
  return finish('genbank', seqs, warnings, false);
}

export function parseEmbl(text: string): ParseResult {
  const seqs: Sequence[] = [];
  const warnings: string[] = [];
  const records = text.replace(/^﻿/, '').split(/^\/\/\s*$/m).filter(r => /^ID\s/m.test(r));
  for (const rec of records) {
    const meta: Record<string, string> = {};
    let name = '', de = '', inSeq = false;
    const ft: string[] = [], seq: string[] = [];
    for (const l of lines(rec)) {
      const code = l.slice(0, 2);
      const body = l.slice(5).trim();
      if (inSeq && (code === '  ' || /^\s/.test(l))) { seq.push(l.replace(/[\d\s]/g, '')); continue; }
      switch (code) {
        case 'ID': {
          name = body.split(/[;\s]/)[0] ?? 'untitled';
          if (/circular/i.test(body)) meta.topology = 'circular';
          const mol = /;\s*(genomic DNA|mRNA|DNA|RNA|protein|[a-z ]*RNA)\s*;/i.exec(body);
          if (mol) meta.molType = mol[1]!;
          break;
        }
        case 'AC': if (!meta.accession) meta.accession = body.split(';')[0]!.trim(); break;
        case 'SV': meta.version = body; break;
        case 'DE': de = de ? de + ' ' + body : body; break;
        case 'KW': meta.keywords = ((meta.keywords ?? '') + ' ' + body).trim().replace(/\.$/, ''); break;
        case 'OS': meta.organism = body; break;
        case 'OC': meta.taxonomy = ((meta.taxonomy ?? '') + ' ' + body).trim(); break;
        case 'FT': ft.push('     ' + l.slice(5)); break;
        case 'SQ': inSeq = true; break;
        default: break;
      }
    }
    const features = parseFeatureTable(ft, 5, 21, warnings);
    seqs.push(makeSequence({ name, description: de.replace(/\.$/, ''), residues: cleanResidues(seq.join(''), false), features, meta }));
  }
  return finish('embl', seqs, warnings, false);
}

export function parsePir(text: string): ParseResult {
  const seqs: Sequence[] = [];
  const ls = lines(text);
  for (let i = 0; i < ls.length; i++) {
    const m = /^>([A-Z0-9]{2});(\S*)/.exec(ls[i]!);
    if (!m) continue;
    const desc = (ls[i + 1] ?? '').trim();
    const buf: string[] = [];
    let j = i + 2;
    for (; j < ls.length && !ls[j]!.startsWith('>'); j++) {
      buf.push(ls[j]!);
      if (ls[j]!.includes('*')) { j++; break; }
    }
    const residues = cleanResidues(buf.join('').replace(/\*\s*$/, '').replace(/\*/g, ''));
    const s = makeSequence({ name: m[2] || `seq${seqs.length + 1}`, description: desc, residues });
    const t = m[1]!;
    if (t === 'P1' || t === 'F1') s.type = 'PROTEIN';
    else if (t === 'RL' || t === 'RC' || t === 'N3') s.type = 'RNA';
    else if (t === 'DL' || t === 'DC') s.type = 'DNA';
    if (t === 'DC' || t === 'RC') s.meta = { topology: 'circular' };
    seqs.push(s);
    i = j - 1;
  }
  return finish('pir', seqs, [], false);
}

/** PHYLIP: header "ntax nchar"; relaxed (whitespace separated) or strict (10-char) names. */
export function parsePhylip(text: string, sequential?: boolean): ParseResult {
  const ls = lines(text).map(l => l.replace(/\s+$/, ''));
  let k = 0;
  while (k < ls.length && !ls[k]!.trim()) k++;
  const hm = /^\s*(\d+)\s+(\d+)/.exec(ls[k] ?? '');
  if (!hm) throw new Error('PHYLIP 文件缺少 "序列数 长度" 标题行');
  const n = parseInt(hm[1]!, 10), len = parseInt(hm[2]!, 10);
  const body = ls.slice(k + 1);
  const attempt = (strict: boolean, seqMode: boolean): Sequence[] => {
    const names: string[] = [], res: string[] = [];
    const splitName = (l: string): [string, string] => {
      if (strict) return [l.slice(0, 10).trim(), l.slice(10)];
      const m = /^\s*(\S+)\s*(.*)$/.exec(l)!;
      return [m[1]!, m[2]!];
    };
    if (seqMode) {
      let i = 0;
      for (let s = 0; s < n; s++) {
        while (i < body.length && !body[i]!.trim()) i++;
        if (i >= body.length) throw new Error('序列数不足');
        const [nm, first] = splitName(body[i++]!);
        let r = cleanResidues(first);
        while (r.length < len && i < body.length) {
          if (!body[i]!.trim()) { i++; continue; }
          r += cleanResidues(body[i++]!);
        }
        if (r.length !== len) throw new Error(`序列 ${nm} 长度 ${r.length} ≠ ${len}`);
        names.push(nm); res.push(r);
      }
    } else {
      let i = 0, s = 0;
      const blockLines = body.filter(l => l.trim());
      for (; i < blockLines.length && s < n; i++, s++) {
        const [nm, first] = splitName(blockLines[i]!);
        names.push(nm); res.push(cleanResidues(first));
      }
      if (names.length < n) throw new Error('序列数不足');
      let r = 0;
      for (; i < blockLines.length; i++) {
        res[r] += cleanResidues(blockLines[i]!);
        r = (r + 1) % n;
      }
      for (let q = 0; q < n; q++) if (res[q]!.length !== len) throw new Error(`序列 ${names[q]} 长度 ${res[q]!.length} ≠ ${len}`);
    }
    return names.map((nm, q) => makeSequence({ name: nm, residues: res[q]! }));
  };
  const modes: boolean[] = sequential === undefined ? [false, true] : [sequential];
  let lastErr: unknown = null;
  for (const seqMode of modes) {
    for (const strict of [false, true]) {
      try {
        return finish(seqMode ? 'phylip-seq' : 'phylip', attempt(strict, seqMode), [], true);
      } catch (e) { lastErr = e; }
    }
  }
  throw new Error(`无法解析 PHYLIP 文件: ${(lastErr as Error)?.message ?? ''}`);
}

export function parseClustal(text: string): ParseResult {
  const order: string[] = [];
  const map = new Map<string, string[]>();
  const ls = lines(text);
  for (let i = 1; i < ls.length; i++) {
    const l = ls[i]!;
    if (!l.trim() || /^\s/.test(l)) continue; // blank or conservation line
    const m = /^(\S+)\s+(\S+)(?:\s+\d+)?\s*$/.exec(l);
    if (!m) continue;
    if (!map.has(m[1]!)) { map.set(m[1]!, []); order.push(m[1]!); }
    map.get(m[1]!)!.push(m[2]!);
  }
  const seqs = order.map(nm => makeSequence({ name: nm, residues: cleanResidues(map.get(nm)!.join('')) }));
  return finish('clustal', seqs, [], true);
}

export function parseMsf(text: string): ParseResult {
  const ls = lines(text);
  const order: string[] = [];
  let i = 0;
  for (; i < ls.length; i++) {
    const l = ls[i]!;
    const m = /^\s*Name:\s*(\S+)/.exec(l);
    if (m) order.push(m[1]!);
    if (/^\s*\/\/\s*$/.test(l)) { i++; break; }
  }
  const map = new Map<string, string>();
  for (; i < ls.length; i++) {
    const l = ls[i]!.trim();
    if (!l) continue;
    const sp = l.search(/\s/);
    if (sp < 0) continue;
    const nm = l.slice(0, sp);
    if (/^\d+$/.test(nm) && !order.includes(nm)) continue; // position ruler
    if (!map.has(nm)) { map.set(nm, ''); if (!order.includes(nm)) order.push(nm); }
    map.set(nm, map.get(nm)! + cleanResidues(l.slice(sp)));
  }
  const seqs = order.filter(nm => map.has(nm)).map(nm => makeSequence({ name: nm, residues: map.get(nm)! }));
  return finish('msf', seqs, [], true);
}

export function parseMega(text: string): ParseResult {
  const ls = lines(text);
  const order: string[] = [];
  const map = new Map<string, string>();
  let identical = '.', missing = '?', gap = '-';
  let inComment = false;
  for (const raw of ls) {
    let l = raw;
    if (/^#mega/i.test(l.trim())) continue;
    // strip [comments]
    if (inComment) { const e = l.indexOf(']'); if (e < 0) continue; l = l.slice(e + 1); inComment = false; }
    l = l.replace(/\[[^\]]*\]/g, '');
    const o = l.indexOf('[');
    if (o >= 0) { inComment = true; l = l.slice(0, o); }
    const t = l.trim();
    if (!t) continue;
    if (t.startsWith('!')) {
      const id = /identical\s*=\s*(\S)/i.exec(t); if (id) identical = id[1]!;
      const mi = /missing\s*=\s*(\S)/i.exec(t); if (mi) missing = mi[1]!;
      const ga = /indel\s*=\s*(\S)/i.exec(t); if (ga) gap = ga[1]!;
      continue;
    }
    const m = /^#(\S+)\s*(.*)$/.exec(t);
    if (m) {
      const nm = m[1]!;
      if (!map.has(nm)) { map.set(nm, ''); order.push(nm); }
      map.set(nm, map.get(nm)! + m[2]!.replace(/\s+/g, ''));
    }
  }
  const first = map.get(order[0] ?? '') ?? '';
  const seqs = order.map((nm, idx) => {
    let r = map.get(nm)!;
    if (idx > 0 && identical) {
      let out = '';
      for (let c = 0; c < r.length; c++) out += r[c] === identical ? (first[c] ?? 'N') : r[c];
      r = out;
    }
    if (gap !== '-') r = r.split(gap).join('-');
    if (missing !== '?') r = r.split(missing).join('?');
    return makeSequence({ name: nm, residues: r.replace(/[^A-Za-z\-*?]/g, '') });
  });
  return finish('mega', seqs, [], true);
}

function nexusTokens(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'") {
      let j = i + 1, v = '';
      while (j < s.length) {
        if (s[j] === "'" && s[j + 1] === "'") { v += "'"; j += 2; continue; }
        if (s[j] === "'") break;
        v += s[j++];
      }
      out.push(v); i = j + 1; continue;
    }
    if (c === ';') { out.push(';'); i++; continue; }
    let j = i;
    while (j < s.length && !/[\s;]/.test(s[j]!)) j++;
    out.push(s.slice(i, j)); i = j;
  }
  return out;
}

export function parseNexus(text: string): ParseResult {
  const clean = text.replace(/\[[^\]]*\]/g, '');
  const blockRe = /begin\s+(data|characters)\s*;([\s\S]*?)end(block)?\s*;/i;
  const bm = blockRe.exec(clean);
  if (!bm) throw new Error('NEXUS 文件中没有 DATA/CHARACTERS 块');
  const block = bm[2]!;
  let matchchar = '', gapChar = '-', missing = '?';
  const fm = /format([^;]*);/i.exec(block);
  if (fm) {
    const f = fm[1]!;
    const mc = /matchchar\s*=\s*(\S)/i.exec(f); if (mc) matchchar = mc[1]!;
    const gc = /gap\s*=\s*(\S)/i.exec(f); if (gc) gapChar = gc[1]!;
    const ms = /missing\s*=\s*(\S)/i.exec(f); if (ms) missing = ms[1]!;
  }
  const mm = /matrix([\s\S]*?);/i.exec(block);
  if (!mm) throw new Error('NEXUS 文件缺少 MATRIX');
  const order: string[] = [];
  const map = new Map<string, string>();
  for (const raw of mm[1]!.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const toks = nexusTokens(raw);
    if (!toks.length) continue;
    const nm = toks[0]!;
    const r = toks.slice(1).join('');
    if (!map.has(nm)) { map.set(nm, ''); order.push(nm); }
    map.set(nm, map.get(nm)! + r);
  }
  const first = map.get(order[0] ?? '') ?? '';
  const seqs = order.map((nm, idx) => {
    let r = map.get(nm)!;
    if (matchchar && idx > 0) {
      let out = '';
      for (let c = 0; c < r.length; c++) out += r[c] === matchchar ? (first[c] ?? 'N') : r[c];
      r = out;
    }
    if (gapChar !== '-') r = r.split(gapChar).join('-');
    if (missing !== '?') r = r.split(missing).join('?');
    return makeSequence({ name: nm, residues: r.replace(/[^A-Za-z\-*?]/g, '') });
  });
  return finish('nexus', seqs, [], true);
}

export function parseStockholm(text: string): ParseResult {
  const order: string[] = [];
  const map = new Map<string, string>();
  for (const l of lines(text)) {
    const t = l.trim();
    if (!t || t.startsWith('#') || t === '//') continue;
    const m = /^(\S+)\s+(\S+)$/.exec(t);
    if (!m) continue;
    if (!map.has(m[1]!)) { map.set(m[1]!, ''); order.push(m[1]!); }
    map.set(m[1]!, map.get(m[1]!)! + m[2]!);
  }
  const seqs = order.map(nm => {
    const slash = /^(.+)\/(\d+)-(\d+)$/.exec(nm);
    const s = makeSequence({ name: nm, residues: cleanResidues(map.get(nm)!) });
    if (slash) s.meta = { range: `${slash[2]}-${slash[3]}` };
    return s;
  });
  return finish('stockholm', seqs, [], true);
}

export function parseGcg(text: string): ParseResult {
  const ls = lines(text);
  const di = ls.findIndex(l => /\.\.\s*$/.test(l));
  if (di < 0) throw new Error('GCG 文件缺少 ".." 分隔行');
  const hdr = ls[di]!;
  const nm = /^\s*(\S+)/.exec(hdr.replace(/Length:.*$/, ''))?.[1] ?? 'untitled';
  const desc = ls.slice(0, di).filter(l => !/^!!/.test(l)).join(' ').trim();
  const residues = cleanResidues(ls.slice(di + 1).join('').replace(/\d/g, ''));
  const s = makeSequence({ name: nm, description: desc, residues });
  if (/Type:\s*P/i.test(hdr)) s.type = 'PROTEIN';
  return finish('gcg', [s], [], false);
}

export function parseRaw(text: string, fileName?: string): ParseResult {
  const base = fileName ? fileName.replace(/\.[^.]*$/, '') : 'untitled';
  const residues = cleanResidues(text);
  return finish('raw', [makeSequence({ name: base, residues })], [], false);
}

/** Parse text in any supported text format. Throws a readable Error. */
export function parseText(text: string, opts: { format?: FormatId; fileName?: string } = {}): ParseResult {
  const fmt = opts.format ?? detectFormat(text, opts.fileName);
  switch (fmt) {
    case 'fasta': return parseFasta(text);
    case 'genbank': return parseGenBank(text);
    case 'embl': return parseEmbl(text);
    case 'pir': return parsePir(text);
    case 'phylip': return parsePhylip(text, false);
    case 'phylip-seq': return parsePhylip(text, true);
    case 'clustal': return parseClustal(text);
    case 'msf': return parseMsf(text);
    case 'mega': return parseMega(text);
    case 'nexus': return parseNexus(text);
    case 'stockholm': return parseStockholm(text);
    case 'gcg': return parseGcg(text);
    case 'raw': return parseRaw(text, opts.fileName);
    default: throw new Error(`不支持以文本方式读取格式 ${fmt}`);
  }
}

/** Binary files: ABI / SCF chromatograms -> base-called sequence (meta.trace = '1'). */
export function parseBinary(bytes: Uint8Array, fileName?: string): ParseResult {
  const t = parseTrace(bytes, fileName);
  const s = makeSequence({ name: t.name, residues: t.bases.replace(/[^A-Za-z-]/g, 'N'), description: `${t.format.toUpperCase()} trace`, type: 'DNA' });
  s.meta = { ...t.meta, trace: '1' };
  return { format: t.format, sequences: [s], warnings: [], isAlignment: false };
}

/* =============================== writers =============================== */

export interface WriteOptions { lineWidth?: number; interleaved?: boolean; title?: string }

function wrap(s: string, w: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += w) out.push(s.slice(i, i + w));
  if (!out.length) out.push('');
  return out;
}

function padTo(rows: string[]): string[] {
  const L = Math.max(0, ...rows.map(r => r.length));
  return rows.map(r => r.length < L ? r + '-'.repeat(L - r.length) : r);
}

function safeName(n: string, max = 0): string {
  let s = n.replace(/[\s:;,()[\]']/g, '_');
  if (max && s.length > max) s = s.slice(0, max);
  return s || 'seq';
}

/** GCG checksum of a sequence. */
export function gcgChecksum(s: string): number {
  let c = 0;
  for (let i = 0; i < s.length; i++) c += ((i % 57) + 1) * s.toUpperCase().charCodeAt(i);
  return c % 10000;
}

function writeFasta(seqs: Sequence[], w: number): string {
  return seqs.map(s => `>${s.name}${s.description ? ' ' + s.description : ''}\n${wrap(s.residues, w).join('\n')}\n`).join('');
}

function writeGenBank(seqs: Sequence[]): string {
  const out: string[] = [];
  for (const s of seqs) {
    const r = ungap(s.residues);
    const prot = s.type === 'PROTEIN';
    const unit = prot ? 'aa' : 'bp';
    const mol = prot ? '' : (s.meta?.molType ?? (s.type === 'RNA' ? 'RNA' : 'DNA'));
    const topo = s.meta?.topology === 'circular' ? 'circular' : 'linear';
    const date = s.meta?.date ?? gbDate();
    out.push(`LOCUS       ${s.name.padEnd(16)} ${String(r.length).padStart(11)} ${unit}    ${mol.padEnd(6)}  ${topo.padEnd(8)} ${(s.meta?.division ?? 'UNA')} ${date}`);
    out.push(...wrapField('DEFINITION', (s.description || s.name) + '.'));
    out.push(`ACCESSION   ${s.meta?.accession ?? s.name}`);
    if (s.meta?.version) out.push(`VERSION     ${s.meta.version}`);
    out.push(`KEYWORDS    ${s.meta?.keywords ? s.meta.keywords + '.' : '.'}`);
    if (s.meta?.source || s.meta?.organism) {
      out.push(`SOURCE      ${s.meta?.source ?? s.meta?.organism}`);
      if (s.meta?.organism) out.push(`  ORGANISM  ${s.meta.organism}`);
      if (s.meta?.taxonomy) out.push(...wrapText(s.meta.taxonomy, 68).map(l => '            ' + l));
    }
    out.push('FEATURES             Location/Qualifiers');
    for (const f of s.features) out.push(...featureLines(f, '     ', 21));
    out.push('ORIGIN');
    for (let i = 0; i < r.length; i += 60) {
      const chunk = r.slice(i, i + 60).toLowerCase().match(/.{1,10}/g)!.join(' ');
      out.push(`${String(i + 1).padStart(9)} ${chunk}`);
    }
    out.push('//');
  }
  return out.join('\n') + '\n';
}

function gbDate(): string {
  const d = new Date();
  const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getMonth()];
  return `${String(d.getDate()).padStart(2, '0')}-${mon}-${d.getFullYear()}`;
}

function wrapText(s: string, w: number): string[] {
  const words = s.split(/\s+/);
  const out: string[] = [];
  let cur = '';
  for (const wd of words) {
    if (cur && cur.length + 1 + wd.length > w) { out.push(cur); cur = wd; } else cur = cur ? cur + ' ' + wd : wd;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

function wrapField(key: string, text: string): string[] {
  return wrapText(text, 67).map((l, i) => (i === 0 ? key.padEnd(12) : ' '.repeat(12)) + l);
}

function featureLines(f: Feature, prefix: string, col: number): string[] {
  const out: string[] = [];
  const loc = formatLocation(f.location);
  const pad = ' '.repeat(col - prefix.length);
  const locLines = loc.match(/.{1,58}(,|$)/g) ?? [loc];
  out.push(prefix + f.key.padEnd(col - prefix.length) + locLines[0]);
  for (const l of locLines.slice(1)) if (l) out.push(prefix + pad + l);
  for (const q of f.qualifiers) {
    const numeric = /^\d+$/.test(q.value) && ['codon_start', 'transl_table', 'number'].includes(q.key);
    const v = q.value === '' ? `/${q.key}` : numeric ? `/${q.key}=${q.value}` : `/${q.key}="${q.value.replace(/"/g, '""')}"`;
    const chunks = q.key === 'translation' ? (v.match(/.{1,58}/g) ?? [v]) : wrapText(v, 58);
    for (const c of chunks) out.push(prefix + pad + c);
  }
  return out;
}

function writeEmbl(seqs: Sequence[]): string {
  const out: string[] = [];
  for (const s of seqs) {
    const r = ungap(s.residues);
    const prot = s.type === 'PROTEIN';
    out.push(`ID   ${s.name}; SV 1; ${s.meta?.topology === 'circular' ? 'circular' : 'linear'}; ${prot ? 'protein' : 'genomic DNA'}; STD; UNC; ${r.length} ${prot ? 'AA' : 'BP'}.`);
    out.push('XX');
    out.push(`AC   ${s.meta?.accession ?? s.name};`);
    out.push('XX');
    for (const l of wrapText(s.description || s.name, 75)) out.push(`DE   ${l}`);
    out.push('XX');
    if (s.meta?.organism) { out.push(`OS   ${s.meta.organism}`); out.push('XX'); }
    if (s.features.length) {
      out.push('FH   Key             Location/Qualifiers');
      out.push('FH');
      for (const f of s.features) out.push(...featureLines(f, 'FT   ', 21));
      out.push('XX');
    }
    const lc = r.toLowerCase();
    const cnt = (c: string) => (lc.match(new RegExp(c, 'g')) ?? []).length;
    out.push(prot ? `SQ   Sequence ${r.length} AA;` : `SQ   Sequence ${r.length} BP; ${cnt('a')} A; ${cnt('c')} C; ${cnt('g')} G; ${cnt('t')} T; ${r.length - cnt('a') - cnt('c') - cnt('g') - cnt('t')} other;`);
    for (let i = 0; i < r.length; i += 60) {
      const chunk = lc.slice(i, i + 60).match(/.{1,10}/g)!.join(' ');
      out.push(`     ${chunk.padEnd(66)}${String(Math.min(i + 60, r.length)).padStart(9)}`);
    }
    out.push('//');
  }
  return out.join('\n') + '\n';
}

function writePir(seqs: Sequence[], w: number): string {
  return seqs.map(s => {
    const code = s.type === 'PROTEIN' ? 'P1' : s.type === 'RNA' ? 'RL' : 'DL';
    return `>${code};${s.name}\n${s.description || s.name}\n${wrap(ungap(s.residues) + '*', w).join('\n')}\n`;
  }).join('\n');
}

function writePhylip(seqs: Sequence[], interleaved: boolean): string {
  const rows = padTo(seqs.map(s => s.residues));
  const L = rows[0]?.length ?? 0;
  const nameW = Math.max(10, ...seqs.map(s => safeName(s.name).length + 1));
  const names = seqs.map(s => safeName(s.name).padEnd(nameW));
  const out: string[] = [` ${seqs.length} ${L}`];
  const block = 60;
  const fmt = (r: string) => (r.match(/.{1,10}/g) ?? ['']).join(' ');
  if (interleaved) {
    for (let c = 0; c < L || c === 0; c += block) {
      rows.forEach((r, i) => out.push((c === 0 ? names[i] : ' '.repeat(nameW)) + fmt(r.slice(c, c + block))));
      out.push('');
      if (L === 0) break;
    }
  } else {
    rows.forEach((r, i) => {
      out.push(names[i] + fmt(r.slice(0, block)));
      for (let c = block; c < L; c += block) out.push(' '.repeat(nameW) + fmt(r.slice(c, c + block)));
    });
  }
  return out.join('\n').replace(/\n+$/, '') + '\n';
}

function clustalConservation(rows: string[], col0: number, col1: number, protein: boolean): string {
  const strong = ['STA', 'NEQK', 'NHQK', 'NDEQ', 'QHRK', 'MILV', 'MILF', 'HY', 'FYW'];
  const weak = ['CSA', 'ATV', 'SAG', 'STNK', 'STPA', 'SGND', 'SNDEQK', 'NDEQHK', 'NEQHRK', 'FVLIM', 'HFY'];
  let out = '';
  for (let c = col0; c < col1; c++) {
    const col = rows.map(r => (r[c] ?? '-').toUpperCase());
    if (col.some(x => x === '-')) { out += ' '; continue; }
    if (col.every(x => x === col[0])) { out += '*'; continue; }
    if (!protein) { out += ' '; continue; }
    if (strong.some(g => col.every(x => g.includes(x)))) out += ':';
    else if (weak.some(g => col.every(x => g.includes(x)))) out += '.';
    else out += ' ';
  }
  return out;
}

function writeClustal(seqs: Sequence[], w: number): string {
  const rows = padTo(seqs.map(s => s.residues));
  const L = rows[0]?.length ?? 0;
  const names = seqs.map(s => safeName(s.name, 30));
  const nw = Math.max(...names.map(n => n.length)) + 6;
  const protein = seqs.some(s => s.type === 'PROTEIN');
  const out: string[] = ['CLUSTAL W (1.83) multiple sequence alignment (BioBench)', '', ''];
  const counts = rows.map(() => 0);
  for (let c = 0; c < L; c += w) {
    rows.forEach((r, i) => {
      const chunk = r.slice(c, c + w);
      counts[i]! += ungap(chunk).length;
      out.push(names[i]!.padEnd(nw) + chunk + ' ' + counts[i]);
    });
    out.push(' '.repeat(nw) + clustalConservation(rows, c, Math.min(L, c + w), protein));
    out.push('');
  }
  return out.join('\n');
}

function writeMsf(seqs: Sequence[], w: number): string {
  const rows = padTo(seqs.map(s => s.residues.replace(/-/g, '.')));
  const L = rows[0]?.length ?? 0;
  const prot = seqs.some(s => s.type === 'PROTEIN');
  const names = seqs.map(s => safeName(s.name, 30));
  const nw = Math.max(...names.map(n => n.length)) + 2;
  const checks = rows.map(r => gcgChecksum(r));
  const total = checks.reduce((a, b) => a + b, 0) % 10000;
  const out: string[] = [prot ? '!!AA_MULTIPLE_ALIGNMENT 1.0' : '!!NA_MULTIPLE_ALIGNMENT 1.0', '',
    ` BioBench.msf  MSF: ${L}  Type: ${prot ? 'P' : 'N'}  ${new Date().toDateString()}  Check: ${total}  ..`, ''];
  names.forEach((n, i) => out.push(` Name: ${n.padEnd(nw)} Len: ${String(L).padStart(6)}  Check: ${String(checks[i]).padStart(5)}  Weight: 1.00`));
  out.push('', '//', '');
  for (let c = 0; c < L; c += w) {
    rows.forEach((r, i) => out.push(names[i]!.padEnd(nw) + (r.slice(c, c + w).match(/.{1,10}/g) ?? ['']).join(' ')));
    out.push('');
  }
  return out.join('\n');
}

function writeMega(seqs: Sequence[], w: number, title: string): string {
  const rows = padTo(seqs.map(s => s.residues));
  const prot = seqs.some(s => s.type === 'PROTEIN');
  const out: string[] = ['#mega', `!Title ${title};`, `!Format DataType=${prot ? 'Protein' : 'Nucleotide'} indel=-;`, ''];
  const L = rows[0]?.length ?? 0;
  for (let c = 0; c < L; c += w) {
    seqs.forEach((s, i) => out.push(`#${safeName(s.name)}`.padEnd(32) + rows[i]!.slice(c, c + w)));
    out.push('');
  }
  return out.join('\n');
}

function nexusName(n: string): string {
  return /^[A-Za-z0-9_.|-]+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`;
}

function writeNexus(seqs: Sequence[], w: number, interleaved: boolean): string {
  const rows = padTo(seqs.map(s => s.residues));
  const L = rows[0]?.length ?? 0;
  const prot = seqs.some(s => s.type === 'PROTEIN');
  const rna = !prot && seqs.every(s => s.type === 'RNA');
  const names = seqs.map(s => nexusName(s.name));
  const nw = Math.max(...names.map(n => n.length)) + 2;
  const out: string[] = ['#NEXUS', '', 'BEGIN DATA;', `  DIMENSIONS NTAX=${seqs.length} NCHAR=${L};`,
    `  FORMAT DATATYPE=${prot ? 'PROTEIN' : rna ? 'RNA' : 'DNA'} MISSING=? GAP=-${interleaved ? ' INTERLEAVE' : ''};`, '  MATRIX'];
  if (interleaved) {
    for (let c = 0; c < L; c += w) {
      rows.forEach((r, i) => out.push('    ' + names[i]!.padEnd(nw) + r.slice(c, c + w)));
      out.push('');
    }
  } else rows.forEach((r, i) => out.push('    ' + names[i]!.padEnd(nw) + r));
  out.push('  ;', 'END;', '');
  return out.join('\n');
}

function writeStockholm(seqs: Sequence[]): string {
  const rows = padTo(seqs.map(s => s.residues.replace(/-/g, '.')));
  const names = seqs.map(s => safeName(s.name));
  const nw = Math.max(...names.map(n => n.length)) + 2;
  return ['# STOCKHOLM 1.0', '', ...rows.map((r, i) => names[i]!.padEnd(nw) + r), '//', ''].join('\n');
}

function writeGcg(seqs: Sequence[]): string {
  return seqs.map(s => {
    const r = ungap(s.residues);
    const prot = s.type === 'PROTEIN';
    const out: string[] = [prot ? '!!AA_SEQUENCE 1.0' : '!!NA_SEQUENCE 1.0', s.description || s.name, '',
      `${s.name}  Length: ${r.length}  ${new Date().toDateString()}  Type: ${prot ? 'P' : 'N'}  Check: ${gcgChecksum(r)}  ..`, ''];
    for (let i = 0; i < r.length; i += 50) {
      out.push(`${String(i + 1).padStart(8)}  ${(r.slice(i, i + 50).match(/.{1,10}/g) ?? ['']).join(' ')}`);
    }
    return out.join('\n') + '\n';
  }).join('\n');
}

export function writeSequences(seqs: Sequence[], format: FormatId, opts: WriteOptions = {}): string {
  const w = opts.lineWidth ?? 60;
  switch (format) {
    case 'fasta': return writeFasta(seqs, w);
    case 'genbank': return writeGenBank(seqs);
    case 'embl': return writeEmbl(seqs);
    case 'pir': return writePir(seqs, w);
    case 'phylip': return writePhylip(seqs, true);
    case 'phylip-seq': return writePhylip(seqs, false);
    case 'clustal': return writeClustal(seqs, w);
    case 'msf': return writeMsf(seqs, 50);
    case 'mega': return writeMega(seqs, w, opts.title ?? 'BioBench alignment');
    case 'nexus': return writeNexus(seqs, w, opts.interleaved ?? false);
    case 'stockholm': return writeStockholm(seqs);
    case 'gcg': return writeGcg(seqs);
    case 'raw': return seqs.map(s => wrap(s.residues, w).join('\n')).join('\n\n') + '\n';
    default: throw new Error(`无法写入格式 ${format}`);
  }
}

export function fileFilters(kind: 'open' | 'save' = 'open'): Array<{ name: string; extensions: string[] }> {
  const list = FORMATS.filter(f => kind === 'open' || f.canWrite);
  const out = list.map(f => ({ name: f.label, extensions: [...new Set(f.extensions)] }));
  if (kind === 'open') {
    out.unshift({ name: '所有序列文件', extensions: [...new Set(FORMATS.flatMap(f => f.extensions))] });
    out.push({ name: '所有文件', extensions: ['*'] });
  }
  return out;
}

/** Suggested default extension for saving a format. */
export function defaultExtension(format: FormatId): string {
  return formatInfo(format).extensions[0] ?? 'txt';
}

/** Is the content binary (contains NUL bytes in the first 1000 bytes)? */
export function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 1000);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

export { isNucleotide, detectType };
