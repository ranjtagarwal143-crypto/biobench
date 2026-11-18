/**
 * Chromatogram (sequencing trace) files: ABI (ABIF, .ab1) and SCF (versions 2 and 3).
 * Pure parsing of the byte layout; no DOM / Node APIs.
 */
import { complementBase } from '../seq/alphabet.ts';

export interface TraceData {
  format: 'abi' | 'scf';
  name: string;
  /** base calls */
  bases: string;
  /** sample index of each base call */
  peaks: number[];
  /** phred quality per base (may be empty) */
  quality: number[];
  channels: { A: Uint16Array; C: Uint16Array; G: Uint16Array; T: Uint16Array };
  sampleCount: number;
  meta: Record<string, string>;
}

class Reader {
  readonly v: DataView;
  readonly b: Uint8Array;
  constructor(b: Uint8Array) { this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8(o: number): number { return this.v.getUint8(o); }
  u16(o: number): number { return this.v.getUint16(o, false); }
  i16(o: number): number { return this.v.getInt16(o, false); }
  u32(o: number): number { return this.v.getUint32(o, false); }
  i32(o: number): number { return this.v.getInt32(o, false); }
  ascii(o: number, n: number): string {
    let s = '';
    for (let i = 0; i < n && o + i < this.b.length; i++) s += String.fromCharCode(this.b[o + i]!);
    return s;
  }
}

interface AbiEntry { name: string; num: number; type: number; elemSize: number; count: number; size: number; offset: number }

export function parseAbi(bytes: Uint8Array, fileName = 'trace'): TraceData {
  const r = new Reader(bytes);
  if (r.ascii(0, 4) !== 'ABIF') throw new Error('不是 ABI (ABIF) 文件');
  // root directory entry at offset 6
  const dirCount = r.i32(18);
  const dirOffset = r.i32(26);
  const entries: AbiEntry[] = [];
  for (let i = 0; i < dirCount; i++) {
    const o = dirOffset + i * 28;
    if (o + 28 > bytes.length) break;
    const size = r.i32(o + 16);
    entries.push({
      name: r.ascii(o, 4), num: r.i32(o + 4), type: r.i16(o + 8), elemSize: r.i16(o + 10), count: r.i32(o + 12),
      size, offset: size <= 4 ? o + 20 : r.i32(o + 20),
    });
  }
  const find = (name: string, num: number) => entries.find(e => e.name === name && e.num === num);
  const shorts = (e: AbiEntry | undefined): Uint16Array => {
    const out = new Uint16Array(e ? e.count : 0);
    if (e) for (let i = 0; i < e.count; i++) out[i] = Math.max(0, r.i16(e.offset + i * 2));
    return out;
  };
  const text = (e: AbiEntry | undefined): string => {
    if (!e) return '';
    if (e.type === 18) { const n = r.u8(e.offset); return r.ascii(e.offset + 1, Math.min(n, e.size - 1)); } // pString
    return r.ascii(e.offset, e.count).replace(/\0+$/, '');
  };
  const order = text(find('FWO_', 1)) || 'GATC';
  const data: Record<string, Uint16Array> = {};
  for (let k = 0; k < 4; k++) data[order[k]!] = shorts(find('DATA', 9 + k));
  const basesE = find('PBAS', 2) ?? find('PBAS', 1);
  const bases = text(basesE);
  const plocE = find('PLOC', 2) ?? find('PLOC', 1);
  const peaks = Array.from(shorts(plocE));
  const qE = find('PCON', 2) ?? find('PCON', 1);
  const quality: number[] = [];
  if (qE) for (let i = 0; i < qE.count; i++) quality.push(r.u8(qE.offset + i));
  const name = text(find('SMPL', 1)) || fileName.replace(/\.[^.]*$/, '');
  const meta: Record<string, string> = {};
  const add = (k: string, tag: string, n = 1) => { const v = text(find(tag, n)); if (v) meta[k] = v; };
  add('machine', 'MCHN'); add('model', 'MODL'); add('dye', 'DySN'); add('basecaller', 'SPAC', 2); add('run', 'RunN');
  const empty = new Uint16Array(0);
  const A = data.A ?? empty, C = data.C ?? empty, G = data.G ?? empty, T = data.T ?? empty;
  return { format: 'abi', name: name.trim().replace(/\s+/g, '_') || 'trace', bases, peaks, quality, channels: { A, C, G, T }, sampleCount: Math.max(A.length, C.length, G.length, T.length), meta };
}

export function parseScf(bytes: Uint8Array, fileName = 'trace'): TraceData {
  const r = new Reader(bytes);
  if (r.ascii(0, 4) !== '.scf') throw new Error('不是 SCF 文件');
  const samples = r.u32(4), samplesOffset = r.u32(8), nBases = r.u32(12);
  const basesOffset = r.u32(24), commentsSize = r.u32(28), commentsOffset = r.u32(32);
  const version = parseFloat(r.ascii(36, 4)) || 2;
  const sampleSize = r.u32(40) === 1 ? 1 : 2;
  const ch = { A: new Uint16Array(samples), C: new Uint16Array(samples), G: new Uint16Array(samples), T: new Uint16Array(samples) };
  const keys = ['A', 'C', 'G', 'T'] as const;
  const rd = (o: number) => (sampleSize === 1 ? r.u8(o) : r.u16(o));
  if (version >= 3) {
    for (let k = 0; k < 4; k++) {
      const base = samplesOffset + k * samples * sampleSize;
      const arr = new Int32Array(samples);
      for (let i = 0; i < samples; i++) {
        const raw = rd(base + i * sampleSize);
        arr[i] = sampleSize === 1 ? (raw << 24) >> 24 : (raw << 16) >> 16;
      }
      // undo second-order delta encoding
      let p = 0;
      for (let pass = 0; pass < 2; pass++) {
        p = 0;
        for (let i = 0; i < samples; i++) { p += arr[i]!; arr[i] = sampleSize === 1 ? (p << 24) >> 24 : (p << 16) >> 16; }
      }
      const out = ch[keys[k]!];
      const mask = sampleSize === 1 ? 0xff : 0xffff;
      for (let i = 0; i < samples; i++) out[i] = arr[i]! & mask;
    }
  } else {
    for (let i = 0; i < samples; i++) {
      for (let k = 0; k < 4; k++) ch[keys[k]!][i] = rd(samplesOffset + (i * 4 + k) * sampleSize);
    }
  }
  const peaks: number[] = [], quality: number[] = [];
  let bases = '';
  if (version >= 3) {
    for (let i = 0; i < nBases; i++) peaks.push(r.u32(basesOffset + i * 4));
    const probBase = basesOffset + nBases * 4;
    const probs = [0, 1, 2, 3].map(k => (i: number) => r.u8(probBase + k * nBases + i));
    const baseOff = basesOffset + nBases * 8;
    for (let i = 0; i < nBases; i++) {
      const b = String.fromCharCode(r.u8(baseOff + i));
      bases += b;
      const k = 'ACGT'.indexOf(b.toUpperCase());
      quality.push(k >= 0 ? probs[k]!(i) : Math.max(probs[0]!(i), probs[1]!(i), probs[2]!(i), probs[3]!(i)));
    }
  } else {
    for (let i = 0; i < nBases; i++) {
      const o = basesOffset + i * 12;
      peaks.push(r.u32(o));
      const b = String.fromCharCode(r.u8(o + 8));
      bases += b;
      const k = 'ACGT'.indexOf(b.toUpperCase());
      quality.push(k >= 0 ? r.u8(o + 4 + k) : 0);
    }
  }
  const meta: Record<string, string> = { version: String(version) };
  const comments = commentsSize ? r.ascii(commentsOffset, commentsSize).replace(/\0+$/, '') : '';
  for (const line of comments.split(/\r?\n/)) {
    const m = /^(\w+)\s*=\s*(.*)$/.exec(line);
    if (m) meta[m[1]!] = m[2]!.trim();
  }
  const name = (meta.NAME || fileName.replace(/\.[^.]*$/, '')).replace(/\s+/g, '_');
  return { format: 'scf', name, bases, peaks, quality, channels: ch, sampleCount: samples, meta };
}

export function parseTrace(bytes: Uint8Array, fileName = 'trace'): TraceData {
  const magic = String.fromCharCode(...Array.from(bytes.subarray(0, 4)));
  const base = fileName.replace(/^.*[\\/]/, '');
  if (magic === 'ABIF') return parseAbi(bytes, base);
  if (magic === '.scf') return parseScf(bytes, base);
  // some ABI files carry a 128-byte MacBinary header
  if (bytes.length > 132) {
    const m2 = String.fromCharCode(...Array.from(bytes.subarray(128, 132)));
    if (m2 === 'ABIF') return parseAbi(bytes.subarray(128), base);
  }
  throw new Error('无法识别的色谱图文件 (需要 ABI 或 SCF)');
}

/** Reverse-complement a trace: bases, peaks, quality and channels (A<->T, C<->G, mirrored). */
export function reverseComplementTrace(t: TraceData): TraceData {
  const n = t.sampleCount;
  const flip = (a: Uint16Array) => { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[a.length - 1 - i]!; return o; };
  let bases = '';
  for (let i = t.bases.length - 1; i >= 0; i--) bases += complementBase(t.bases[i]!);
  return {
    ...t,
    bases,
    peaks: t.peaks.map(p => n - 1 - p).reverse(),
    quality: t.quality.slice().reverse(),
    channels: { A: flip(t.channels.T), C: flip(t.channels.G), G: flip(t.channels.C), T: flip(t.channels.A) },
    meta: { ...t.meta, reversed: t.meta.reversed === '1' ? '0' : '1' },
  };
}

/**
 * Quality trimming: the longest stretch whose sliding-window mean quality is >= minMeanQ.
 * Returns the base range [start, end) to keep (whole read when no quality values).
 */
export function qualityTrim(t: TraceData, opts: { window?: number; minMeanQ?: number } = {}): { start: number; end: number } {
  const q = t.quality;
  const n = t.bases.length;
  if (!q.length) return { start: 0, end: n };
  const w = Math.max(1, Math.min(opts.window ?? 10, n));
  const minQ = opts.minMeanQ ?? 20;
  const good = new Uint8Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += q[i] ?? 0;
    if (i >= w) sum -= q[i - w] ?? 0;
    if (i >= w - 1 && sum / w >= minQ) for (let k = i - w + 1; k <= i; k++) good[k] = 1;
  }
  let best = { start: 0, end: 0 }, s = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && good[i]) { if (s < 0) s = i; } else if (s >= 0) {
      if (i - s > best.end - best.start) best = { start: s, end: i };
      s = -1;
    }
  }
  return best;
}
