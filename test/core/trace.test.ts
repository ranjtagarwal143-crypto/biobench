import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrace, reverseComplementTrace, qualityTrim } from '../../src/core/trace/trace.ts';
import { parseBinary } from '../../src/core/io/formats.ts';

/** Build a minimal ABIF file with 4 data channels, base calls, peak locations and qualities. */
function makeAbi(bases: string, samples: number): Uint8Array {
  const entries: Array<{ name: string; num: number; type: number; elemSize: number; data: Uint8Array; count: number }> = [];
  const shorts = (arr: number[]) => { const b = new Uint8Array(arr.length * 2); const v = new DataView(b.buffer); arr.forEach((x, i) => v.setInt16(i * 2, x)); return b; };
  const chars = (s: string) => new Uint8Array([...s].map(c => c.charCodeAt(0)));
  const peaks = [...bases].map((_, i) => 5 + i * 10);
  const chan = (base: string) => { const a = new Array(samples).fill(10); [...bases].forEach((b, i) => { if (b === base) a[peaks[i]!] = 1000; }); return a; };
  'GATC'.split('').forEach((b, k) => entries.push({ name: 'DATA', num: 9 + k, type: 4, elemSize: 2, data: shorts(chan(b)), count: samples }));
  entries.push({ name: 'FWO_', num: 1, type: 2, elemSize: 1, data: chars('GATC'), count: 4 });
  entries.push({ name: 'PBAS', num: 2, type: 2, elemSize: 1, data: chars(bases), count: bases.length });
  entries.push({ name: 'PLOC', num: 2, type: 4, elemSize: 2, data: shorts(peaks), count: peaks.length });
  entries.push({ name: 'PCON', num: 2, type: 2, elemSize: 1, data: new Uint8Array([...bases].map((_, i) => (i < 2 ? 5 : 40))), count: bases.length });
  entries.push({ name: 'SMPL', num: 1, type: 18, elemSize: 1, data: new Uint8Array([4, ...chars('test')]), count: 5 });
  const dataStart = 128;
  let off = dataStart;
  const offsets = entries.map(e => { const o = off; off += e.data.length; return o; });
  const dirOff = off;
  const buf = new Uint8Array(dirOff + entries.length * 28);
  const v = new DataView(buf.buffer);
  buf.set(chars('ABIF'), 0);
  v.setInt16(4, 101);
  buf.set(chars('tdir'), 6); v.setInt32(10, 1); v.setInt16(14, 1023); v.setInt16(16, 28);
  v.setInt32(18, entries.length); v.setInt32(22, entries.length * 28); v.setInt32(26, dirOff);
  entries.forEach((e, i) => {
    buf.set(e.data, offsets[i]!);
    const o = dirOff + i * 28;
    buf.set(chars(e.name), o); v.setInt32(o + 4, e.num); v.setInt16(o + 8, e.type); v.setInt16(o + 10, e.elemSize);
    v.setInt32(o + 12, e.count); v.setInt32(o + 16, e.data.length);
    if (e.data.length <= 4) buf.set(e.data, o + 20); else v.setInt32(o + 20, offsets[i]!);
  });
  return buf;
}

/** Minimal SCF v3 file. */
function makeScf(bases: string, samples: number): Uint8Array {
  const n = bases.length;
  const peaks = [...bases].map((_, i) => 3 + i * 8);
  const samplesOffset = 128, sampleSize = 2;
  const basesOffset = samplesOffset + samples * 4 * sampleSize;
  const buf = new Uint8Array(basesOffset + n * 12);
  const v = new DataView(buf.buffer);
  buf.set([0x2e, 0x73, 0x63, 0x66], 0);
  v.setUint32(4, samples); v.setUint32(8, samplesOffset); v.setUint32(12, n); v.setUint32(24, basesOffset);
  v.setUint32(28, 0); v.setUint32(32, buf.length);
  buf.set([0x33, 0x2e, 0x30, 0x30], 36);
  v.setUint32(40, sampleSize);
  // channel values, then delta-delta encode
  'ACGT'.split('').forEach((b, k) => {
    const raw = new Array(samples).fill(0);
    [...bases].forEach((x, i) => { if (x === b) raw[peaks[i]!] = 500; });
    // encode: two passes of differences (inverse of two cumulative sums)
    let d = raw.slice();
    for (let pass = 0; pass < 2; pass++) { const e = d.slice(); for (let i = d.length - 1; i > 0; i--) e[i] = d[i]! - d[i - 1]!; d = e; }
    d.forEach((x, i) => v.setInt16(samplesOffset + (k * samples + i) * 2, x));
  });
  peaks.forEach((p, i) => v.setUint32(basesOffset + i * 4, p));
  [...bases].forEach((b, i) => {
    const k = 'ACGT'.indexOf(b);
    buf[basesOffset + n * 4 + k * n + i] = 30;
    buf[basesOffset + n * 8 + i] = b.charCodeAt(0);
  });
  return buf;
}

test('ABI parse', () => {
  const t = parseTrace(makeAbi('ACGTTGCA', 100), 'x.ab1');
  assert.equal(t.format, 'abi');
  assert.equal(t.name, 'test');
  assert.equal(t.bases, 'ACGTTGCA');
  assert.deepEqual(t.peaks.slice(0, 3), [5, 15, 25]);
  assert.equal(t.channels.A[5], 1000);
  assert.equal(t.channels.C[15], 1000);
  assert.equal(t.quality[3], 40);
  const rc = reverseComplementTrace(t);
  assert.equal(rc.bases, 'TGCAACGT');
  assert.equal(rc.channels.T[99 - 5], 1000);
  assert.deepEqual(qualityTrim(t, { window: 2, minMeanQ: 20 }), { start: 1, end: 8 });
  const pr = parseBinary(makeAbi('ACGT', 50), 'y.ab1');
  assert.equal(pr.sequences[0]!.residues, 'ACGT');
  assert.equal(pr.sequences[0]!.meta?.trace, '1');
});

test('SCF v3 parse', () => {
  const t = parseTrace(makeScf('GATTACA', 64), 'z.scf');
  assert.equal(t.format, 'scf');
  assert.equal(t.bases, 'GATTACA');
  assert.equal(t.channels.G[3], 500);
  assert.equal(t.channels.A[11], 500);
  assert.equal(t.channels.T[19], 500);
  assert.equal(t.quality[0], 30);
});
