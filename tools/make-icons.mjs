// Draws the AI Solver icons (teal rounded square + white spark) as PNG files.
//   node tools/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'extension', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Signed-distance helpers in a 0..1 square.
const roundedBox = (x, y, half, radius) => {
  const qx = Math.abs(x - 0.5) - half + radius;
  const qy = Math.abs(y - 0.5) - half + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
};
// Four-point star: |x|^p + |y|^p <= r^p with p < 1 gives concave sides.
const star = (x, y, cx, cy, r) => {
  const dx = Math.abs(x - cx) / r;
  const dy = Math.abs(y - cy) / r;
  return Math.pow(dx, 0.55) + Math.pow(dy, 0.55) - 1;
};

for (const size of [16, 32, 48, 128]) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 4;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let bg = 0; let fg = 0; let gy = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          if (roundedBox(x, y, 0.47, 0.2) <= 0) {
            bg += 1;
            gy += y;
            if (star(x, y, 0.47, 0.53, 0.3) <= 0 || star(x, y, 0.73, 0.27, 0.11) <= 0) fg += 1;
          }
        }
      }
      const total = samples * samples;
      const i = (py * size + px) * 4;
      if (!bg) continue;
      const t = gy / bg;
      const base = [Math.round(20 - 8 * t), Math.round(140 - 34 * t), Math.round(128 - 26 * t)];
      const mix = fg / bg;
      pixels[i] = Math.round(base[0] * (1 - mix) + 255 * mix);
      pixels[i + 1] = Math.round(base[1] * (1 - mix) + 255 * mix);
      pixels[i + 2] = Math.round(base[2] * (1 - mix) + 255 * mix);
      pixels[i + 3] = Math.round((bg / total) * 255);
    }
  }
  fs.writeFileSync(path.join(OUT, `${size}.png`), png(size, pixels));
}
console.log('icons written to extension/icons');
