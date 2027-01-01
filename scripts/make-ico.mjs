import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function renderFocusStarryPng(size) {
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  const half = (size - 1) / 2;
  const corner = size * 0.23;

  for (let y = 0; y < size; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0;
    const ny = y / (size - 1);

    for (let x = 0; x < size; x++) {
      const nx = x / (size - 1);
      // Rounded squircle mask
      const qx = Math.abs(x - half) - (half - corner);
      const qy = Math.abs(y - half) - (half - corner);
      const distOut = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;
      const alpha = clamp(0.5 - distOut * 0.9, 0, 1);
      if (alpha <= 0) continue;

      // Twilight Aurora Sky + Rose Horizon gradient
      let r = 28 + ny * 68;
      let g = 66 + ny * 62;
      let b = 158 + ny * 68;

      // Soft cyan aurora curtain top-left
      const aur1 = Math.exp(-Math.pow((nx - 0.34) / 0.22, 2) - Math.pow((ny - 0.38) / 0.35, 2));
      r += (72 - r) * aur1 * 0.42;
      g += (212 - g) * aur1 * 0.42;
      b += (255 - b) * aur1 * 0.42;

      // Warm blush-pink horizon band
      const rose = Math.exp(-Math.pow((ny - 0.78) / 0.17, 2));
      r += (248 - r) * rose * 0.48;
      g += (182 - g) * rose * 0.42;
      b += (220 - b) * rose * 0.44;

      // Crisp specular glass inner rim
      const rim = clamp(1 - Math.abs(distOut + size * 0.015) / (size * 0.022), 0, 1);
      const topBias = clamp(1.2 - ny * 1.1, 0.25, 1);
      r += (255 - r) * rim * 0.48 * topBias;
      g += (255 - g) * rim * 0.48 * topBias;
      b += (255 - b) * rim * 0.55 * topBias;

      // Central 4-point optical diamond star (✦)
      const dx = (x - half) / (size * 0.34);
      const dy = (y - half * 0.96) / (size * 0.34);
      const d = Math.hypot(dx, dy);
      const halo = Math.exp(-(d * d) / 0.35) * 0.65;
      r += (188 - r) * halo;
      g += (230 - g) * halo;
      b += (255 - b) * halo;

      const astroid = Math.pow(Math.abs(dx), 0.55) + Math.pow(Math.abs(dy), 0.55);
      const starCore = clamp((1.0 - astroid) * 2.8, 0, 1);
      const hotCenter = Math.exp(-(d * d) / 0.03);
      const sw = clamp(starCore * 0.96 + hotCenter * 0.65, 0, 1);
      r += (255 - r) * sw;
      g += (255 - g) * sw;
      b += (255 - b) * sw;

      // Tiny companion sparkles
      const sp1 = Math.hypot(nx - 0.76, ny - 0.24);
      const sp2 = Math.hypot(nx - 0.22, ny - 0.72);
      const sGlow = clamp(1 - sp1 / 0.055, 0, 1) ** 2 + clamp(1 - sp2 / 0.045, 0, 1) ** 2;
      if (sGlow > 0) {
        const w = clamp(sGlow, 0, 1);
        r += (255 - r) * w;
        g += (250 - g) * w;
        b += (235 - b) * w;
      }

      const px = rowOff + 1 + x * 4;
      raw[px] = Math.round(clamp(r, 0, 255));
      raw[px + 1] = Math.round(clamp(g, 0, 255));
      raw[px + 2] = Math.round(clamp(b, 0, 255));
      raw[px + 3] = Math.round(alpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIco(sizes) {
  const pngs = sizes.map((s) => ({ size: s, buf: renderFocusStarryPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(pngs.length, 4);

  const dirEntries = [];
  let offset = 6 + pngs.length * 16;
  for (const p of pngs) {
    const entry = Buffer.alloc(16);
    entry[0] = p.size >= 256 ? 0 : p.size;
    entry[1] = p.size >= 256 ? 0 : p.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(p.buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += p.buf.length;
  }
  return Buffer.concat([header, ...dirEntries, ...pngs.map((p) => p.buf)]);
}

const outPath = path.resolve('assets/focus-starry.ico');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, buildIco([32, 64, 128, 256]));
console.log('[make-ico] Generated', outPath);
