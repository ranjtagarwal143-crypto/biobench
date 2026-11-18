/**
 * Restriction site search, digestion fragments and restriction map reports.
 */
import type { TextReport } from '../types.ts';
import { iupacToRegex, reverseComplement, ungap } from '../seq/alphabet.ts';
import { ENZYME_DEFS } from './enzymes.ts';

export interface Enzyme {
  name: string;
  /** recognition site (IUPAC, upper case, no cut marks) */
  site: string;
  /** top-strand cut, relative to the site start (0 = before the first base) */
  cut5: number;
  /** bottom-strand cut in top-strand coordinates, relative to the site start */
  cut3: number;
  /** cut3 - cut5: > 0 5' overhang, < 0 3' overhang, 0 blunt */
  overhang: number;
  suppliers: string;
  isoschizomers?: string;
}

export function parseEnzymeSite(name: string, spec: string, suppliers = ''): Enzyme {
  const m = /^([A-Z^]+)(?:\((-?\d+)\/(-?\d+)\))?$/i.exec(spec.trim());
  if (!m) throw new Error(`无法解析酶切位点 ${spec}`);
  const raw = m[1]!.toUpperCase();
  const site = raw.replace('^', '');
  let cut5: number, cut3: number;
  if (m[2] !== undefined) {
    cut5 = site.length + parseInt(m[2], 10);
    cut3 = site.length + parseInt(m[3]!, 10);
  } else {
    const k = raw.indexOf('^');
    cut5 = k < 0 ? site.length : k;
    cut3 = site.length - cut5; // palindromic
  }
  return { name, site, cut5, cut3, overhang: cut3 - cut5, suppliers };
}

export const ENZYMES: Enzyme[] = (() => {
  const list = ENZYME_DEFS.map(d => parseEnzymeSite(d.name, d.site, d.suppliers));
  // isoschizomers: same site
  const bySite = new Map<string, string[]>();
  for (const e of list) { if (!bySite.has(e.site)) bySite.set(e.site, []); bySite.get(e.site)!.push(e.name); }
  for (const e of list) { const iso = bySite.get(e.site)!.filter(n => n !== e.name); if (iso.length) e.isoschizomers = iso.join(', '); }
  return list;
})();

export function isPalindromic(site: string): boolean {
  return site === reverseComplement(site);
}

export interface CutSite { enzyme: string; position: number; strand: 1 | -1; siteStart: number }
export interface RestrictionResult { length: number; circular: boolean; sites: CutSite[]; byEnzyme: Record<string, CutSite[]> }

export function findSites(residues: string, enzymes: Enzyme[], opts: { circular?: boolean } = {}): RestrictionResult {
  const seq = ungap(residues).toUpperCase().replace(/U/g, 'T');
  const L = seq.length;
  const circ = !!opts.circular;
  const sites: CutSite[] = [];
  const byEnzyme: Record<string, CutSite[]> = {};
  for (const e of enzymes) {
    const S = e.site.length;
    const subject = circ ? seq + seq.slice(0, S - 1) : seq;
    const list: CutSite[] = [];
    const seen = new Set<string>();
    const scan = (pattern: string, strand: 1 | -1) => {
      const re = new RegExp(iupacToRegex(pattern), 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(subject))) {
        const s = m.index;
        re.lastIndex = s + 1;
        if (s >= L) break;
        let cut = strand === 1 ? s + e.cut5 : s + (S - e.cut3);
        if (circ) cut = ((cut % L) + L) % L;
        else if (cut <= 0 || cut >= L) continue; // cut outside the molecule
        const key = `${cut}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ enzyme: e.name, position: cut, strand, siteStart: s });
      }
    };
    scan(e.site, 1);
    if (!isPalindromic(e.site)) scan(reverseComplement(e.site), -1);
    list.sort((a, b) => a.position - b.position);
    byEnzyme[e.name] = list;
    sites.push(...list);
  }
  sites.sort((a, b) => a.position - b.position || a.enzyme.localeCompare(b.enzyme));
  return { length: L, circular: circ, sites, byEnzyme };
}

/** Fragments produced by cutting with the given enzymes (linear or circular). */
export function digest(r: RestrictionResult, enzymeNames: string[], residues?: string): Array<{ start: number; end: number; length: number; left: string; right: string; seq?: string }> {
  const cuts = [...new Map(enzymeNames.flatMap(n => r.byEnzyme[n] ?? []).map(c => [c.position, c])).values()].sort((a, b) => a.position - b.position);
  const L = r.length;
  const seq = residues ? ungap(residues) : undefined;
  const frags: Array<{ start: number; end: number; length: number; left: string; right: string; seq?: string }> = [];
  if (!cuts.length) return [{ start: 0, end: L, length: L, left: r.circular ? '(环状)' : '5′ 端', right: r.circular ? '(环状)' : '3′ 端', seq }];
  if (r.circular) {
    for (let i = 0; i < cuts.length; i++) {
      const a = cuts[i]!, b = cuts[(i + 1) % cuts.length]!;
      const len = i + 1 < cuts.length ? b.position - a.position : L - a.position + b.position;
      const s = seq ? (i + 1 < cuts.length ? seq.slice(a.position, b.position) : seq.slice(a.position) + seq.slice(0, b.position)) : undefined;
      frags.push({ start: a.position, end: b.position, length: len, left: a.enzyme, right: b.enzyme, seq: s });
    }
  } else {
    let prev = 0, prevName = '5′ 端';
    for (const c of cuts) {
      frags.push({ start: prev, end: c.position, length: c.position - prev, left: prevName, right: c.enzyme, seq: seq?.slice(prev, c.position) });
      prev = c.position; prevName = c.enzyme;
    }
    frags.push({ start: prev, end: L, length: L - prev, left: prevName, right: '3′ 端', seq: seq?.slice(prev) });
  }
  return frags.sort((x, y) => y.length - x.length);
}

export function restrictionReport(r: RestrictionResult, residues: string, name: string, opts: { minCuts?: number; maxCuts?: number; showSequence?: boolean; enzymes?: Enzyme[] } = {}): TextReport {
  const minC = opts.minCuts ?? 1, maxC = opts.maxCuts ?? 1e9;
  const enzList = opts.enzymes ?? ENZYMES;
  const lines: string[] = [`序列: ${name}`, `长度: ${r.length} bp (${r.circular ? '环状' : '线性'})`, ''];
  const names = Object.keys(r.byEnzyme).sort((a, b) => a.localeCompare(b));
  const cutters = names.filter(n => { const k = r.byEnzyme[n]!.length; return k >= minC && k <= maxC; });
  lines.push(`满足条件 (${minC}–${maxC === 1e9 ? '∞' : maxC} 个切点) 的酶: ${cutters.length}`, '');
  lines.push('酶            识别位点              切点数  位置 (切点之后的碱基, 1-based)');
  for (const n of cutters) {
    const e = enzList.find(x => x.name === n);
    const pos = r.byEnzyme[n]!.map(c => c.position + 1);
    lines.push(`${n.padEnd(13)} ${(e ? siteWithCut(e) : '').padEnd(21)} ${String(pos.length).padStart(5)}   ${pos.join(', ')}`);
  }
  const none = names.filter(n => r.byEnzyme[n]!.length === 0);
  lines.push('', `不切割的酶 (${none.length}):`, wrapNames(none));
  if (opts.showSequence) {
    lines.push('', '--- 序列图 ---', ...sequenceMap(ungap(residues), r.sites.filter(s => cutters.includes(s.enzyme))));
  }
  return { kind: 'text', title: `限制性酶切图谱 — ${name}`, text: lines.join('\n') };
}

export function siteWithCut(e: Enzyme): string {
  const S = e.site.length;
  if (e.cut5 >= 0 && e.cut5 <= S && e.cut3 === S - e.cut5) return e.site.slice(0, e.cut5) + '^' + e.site.slice(e.cut5);
  return `${e.site}(${e.cut5 - S}/${e.cut3 - S})`;
}

function wrapNames(names: string[]): string {
  const out: string[] = [];
  let cur = '';
  for (const n of names) { if ((cur + ' ' + n).length > 90) { out.push(cur); cur = n; } else cur = cur ? cur + ' ' + n : n; }
  if (cur) out.push(cur);
  return out.join('\n') || '(无)';
}

/** Text map: 60 bases per line with enzyme names above their cut positions. */
function sequenceMap(seq: string, sites: CutSite[]): string[] {
  const out: string[] = [];
  const W = 60;
  for (let i = 0; i < seq.length; i += W) {
    const here = sites.filter(s => s.position >= i && s.position < i + W);
    const labelRows: string[] = [];
    for (const s of here) {
      const col = 10 + (s.position - i);
      let placed = false;
      for (let r = 0; r < labelRows.length && !placed; r++) {
        if (labelRows[r]!.length < col) { labelRows[r] = labelRows[r]!.padEnd(col) + '\\' + s.enzyme; placed = true; }
      }
      if (!placed) labelRows.push(' '.repeat(col) + '\\' + s.enzyme);
    }
    out.push(...labelRows.reverse());
    out.push(`${String(i + 1).padStart(8)}  ${seq.slice(i, i + W)}`);
    out.push(`          ${reverseComplement(seq.slice(i, i + W)).split('').reverse().join('')}`);
    out.push('');
  }
  return out;
}
