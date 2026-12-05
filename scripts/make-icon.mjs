// Generates the application icon (assets/icon.png 512px, build/icon.ico with 256/48/32/16 PNG frames)
// procedurally: a rounded blue square with a white double helix. No external tools needed.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function render(size) {
  const S = 4; // supersampling
  const N = size * S;
  const acc = new Float64Array(size * size * 4);
  const r = 0.22 * N; // corner radius
  const strand = (t, phase) => 0.5 * N + 0.26 * N * Math.sin(t * 2 * Math.PI * 1.25 + phase);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      // rounded square
      const m = 0.04 * N;
      const dx = Math.max(m + r - x, 0, x - (N - m - r)), dy = Math.max(m + r - y, 0, y - (N - m - r));
      if (dx * dx + dy * dy > r * r) continue;
      // background gradient
      const g = y / N;
      let R = 37 + (29 - 37) * g, G = 99 + (78 - 99) * g, B = 235 + (216 - 235) * g, A = 255;
      // helix: two strands along the vertical axis + rungs
      const t = (y - 0.12 * N) / (0.76 * N);
      if (t >= 0 && t <= 1) {
        const x1 = strand(t, 0), x2 = strand(t, Math.PI);
        const w = 0.045 * N;
        const front1 = Math.cos(t * 2 * Math.PI * 1.25) > 0;
        const d1 = Math.abs(x - x1), d2 = Math.abs(x - x2);
        const rungStep = 0.76 * N / 10;
        const onRung = ((y - 0.12 * N) % rungStep) < 0.028 * N && x > Math.min(x1, x2) && x < Math.max(x1, x2);
        if (onRung) { R = 191; G = 219; B = 254; }
        if (d2 < w) { const k = front1 ? 0.78 : 1; R = 255 * k + R * (1 - k) * 0; G = 255 * k; B = 255 * k; if (front1) { R = 200; G = 220; B = 255; } }
        if (d1 < w) { R = 255; G = 255; B = 255; if (!front1 && d2 < w) { R = 200; G = 220; B = 255; } }
      }
      const i = ((y / S | 0) * size + (x / S | 0)) * 4;
      acc[i] += R; acc[i + 1] += G; acc[i + 2] += B; acc[i + 3] += A;
    }
  }
  const out = Buffer.alloc(size * size * 4);
  for (let p = 0; p < size * size; p++) {
    const a = acc[p * 4 + 3] / (S * S);
    if (a > 0) {
      const cov = acc[p * 4 + 3] / 255;
      out[p * 4] = Math.round(acc[p * 4] / cov);
      out[p * 4 + 1] = Math.round(acc[p * 4 + 1] / cov);
      out[p * 4 + 2] = Math.round(acc[p * 4 + 2] / cov);
    }
    out[p * 4 + 3] = Math.round(a);
  }
  return png(size, out);
}

function ico(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4);
  const dir = Buffer.alloc(16 * frames.length);
  let offset = 6 + dir.length;
  frames.forEach(([size, data], i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size; dir[o + 1] = size >= 256 ? 0 : size; dir[o + 2] = 0; dir[o + 3] = 0;
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...frames.map(f => f[1])]);
}

mkdirSync('assets', { recursive: true });
mkdirSync('build', { recursive: true });
writeFileSync('assets/icon.png', render(512));
writeFileSync('build/icon.ico', ico([256, 48, 32, 16].map(s => [s, render(s)])));
console.log('icon written: assets/icon.png, build/icon.ico');
