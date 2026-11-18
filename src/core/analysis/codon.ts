/**
 * Codon usage: counts, RSCU, relative fractions, GC3 and the effective number of codons (Wright 1990).
 */
import type { TextReport } from '../types.ts';
import { ungap } from '../seq/alphabet.ts';
import { AA3, codonAt, codonIndex, getCode, translate, type FrameId, translateFrame } from '../seq/genetic-code.ts';

export interface CodonUsage {
  counts: Uint32Array; total: number; ambiguous: number; stops: number; gc3: number;
  enc: number | null; rscu: Float64Array; fraction: Float64Array;
}

export function codonUsage(residues: string, opts: { code?: number; frame?: number; start?: number; end?: number } = {}): CodonUsage {
  const gc = getCode(opts.code ?? 1);
  const s = ungap(residues).toUpperCase().slice(opts.start ?? 0, opts.end);
  const counts = new Uint32Array(64);
  let ambiguous = 0, stops = 0, total = 0, gc3 = 0, n3 = 0;
  for (let i = opts.frame ?? 0; i + 3 <= s.length; i += 3) {
    const k = codonIndex(s, i);
    if (k < 0) { ambiguous++; continue; }
    counts[k]!++; total++;
    if (gc.aa[k] === '*') stops++;
    const third = s[i + 2]!;
    if (third === 'G' || third === 'C') gc3++;
    n3++;
  }
  // synonymous families
  const fam = new Map<string, number[]>();
  for (let k = 0; k < 64; k++) { const aa = gc.aa[k]!; if (!fam.has(aa)) fam.set(aa, []); fam.get(aa)!.push(k); }
  const rscu = new Float64Array(64), fraction = new Float64Array(64);
  for (const [, ks] of fam) {
    const sum = ks.reduce((a, k) => a + counts[k]!, 0);
    for (const k of ks) {
      fraction[k] = sum ? counts[k]! / sum : 0;
      rscu[k] = sum ? (counts[k]! * ks.length) / sum : 0;
    }
  }
  // ENC (Wright 1990), only meaningful for the standard code layout
  let enc: number | null = null;
  const byDeg = new Map<number, number[]>();
  for (const [aa, ks] of fam) {
    if (aa === '*' || ks.length === 1) continue;
    const nAa = ks.reduce((a, k) => a + counts[k]!, 0);
    if (nAa < 2) continue;
    const sumP2 = ks.reduce((a, k) => a + (counts[k]! / nAa) ** 2, 0);
    const F = (nAa * sumP2 - 1) / (nAa - 1);
    if (!byDeg.has(ks.length)) byDeg.set(ks.length, []);
    byDeg.get(ks.length)!.push(F);
  }
  const avg = (d: number) => { const a = byDeg.get(d); return a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
  const F2 = avg(2), F3 = avg(3), F4 = avg(4), F6 = avg(6);
  if (F2 && F4) {
    const f3 = F3 ?? (F2 + F4) / 2;
    const nf2 = [...fam.values()].filter(k => k.length === 2 && gc.aa[k[0]!] !== '*').length;
    const nf3 = [...fam.values()].filter(k => k.length === 3 && gc.aa[k[0]!] !== '*').length;
    const nf4 = [...fam.values()].filter(k => k.length === 4 && gc.aa[k[0]!] !== '*').length;
    const nf6 = [...fam.values()].filter(k => k.length === 6 && gc.aa[k[0]!] !== '*').length;
    const nf1 = [...fam.values()].filter(k => k.length === 1 && gc.aa[k[0]!] !== '*').length;
    enc = nf1 + nf2 / F2 + (nf3 ? nf3 / f3 : 0) + nf4 / F4 + (nf6 ? nf6 / (F6 ?? F4) : 0);
    enc = Math.min(61, enc);
  }
  return { counts, total, ambiguous, stops, gc3: n3 ? gc3 / n3 : 0, enc, rscu, fraction };
}

export function codonUsageReport(u: CodonUsage, name: string, code = 1): TextReport {
  const gc = getCode(code);
  const lines = [`序列: ${name}`, `遗传密码: ${gc.id}. ${gc.name}`, `密码子总数: ${u.total}   含模糊碱基: ${u.ambiguous}   终止密码子: ${u.stops}`,
    `GC3: ${(u.gc3 * 100).toFixed(2)} %   ENC: ${u.enc === null ? 'N/A' : u.enc.toFixed(2)}`, '',
    '氨基酸  密码子   数量    /1000    比例    RSCU'];
  const order = [...Array(64).keys()].sort((a, b) => {
    const A = gc.aa[a]!, B = gc.aa[b]!;
    return A === B ? a - b : (A === '*' ? 1 : B === '*' ? -1 : (AA3[A] ?? A).localeCompare(AA3[B] ?? B));
  });
  let prev = '';
  for (const k of order) {
    const aa = gc.aa[k]!;
    if (aa !== prev && prev) lines.push('');
    prev = aa;
    lines.push(`${(AA3[aa] ?? aa).padEnd(6)}  ${codonAt(k)}   ${String(u.counts[k]).padStart(6)}  ${(u.total ? (1000 * u.counts[k]!) / u.total : 0).toFixed(2).padStart(7)}  ${u.fraction[k]!.toFixed(2).padStart(6)}  ${u.rscu[k]!.toFixed(2).padStart(6)}`);
  }
  return { kind: 'text', title: `密码子使用 — ${name}`, text: lines.join('\n') };
}

/** Formatted translation: numbered codon / amino-acid blocks for the requested frames. */
export function translationReport(residues: string, name: string, opts: { code?: number; frames?: FrameId[]; threeLetter?: boolean; width?: number } = {}): TextReport {
  const s = ungap(residues);
  const code = opts.code ?? 1;
  const frames = opts.frames ?? ['+1', '+2', '+3'];
  const width = opts.width ?? 60;
  const out: string[] = [`序列: ${name}  (${s.length} bp)`, `遗传密码: ${getCode(code).name}`, ''];
  for (const f of frames) {
    out.push(`===== 阅读框 ${f} =====`);
    const prot = translateFrame(s, f, code);
    if (f.startsWith('+')) {
      const off = parseInt(f.slice(1), 10) - 1;
      for (let i = off; i < s.length; i += width) {
        const nt = s.slice(i, i + width);
        const pr = translate(nt.slice(0, nt.length - (nt.length % 3)), { code });
        const aaLine = opts.threeLetter ? pr.split('').map(a => AA3[a] ?? 'Xaa').join('') : pr.split('').map(a => ` ${a} `).join('');
        out.push(`${String(i + 1).padStart(7)} ${nt}`, `        ${aaLine}`, '');
      }
    } else {
      for (let i = 0; i < prot.length; i += width) out.push(`${String(i + 1).padStart(7)} ${prot.slice(i, i + width)}`);
      out.push('');
    }
  }
  return { kind: 'text', title: `翻译 — ${name}`, text: out.join('\n') };
}
