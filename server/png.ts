// Minimal PNG encode/decode (8-bit RGB/RGBA, non-interlaced) for validation, tests and the test provider.
import { deflateSync, inflateSync } from 'node:zlib';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(buf: Uint8Array) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export interface PngInfo {
  width: number;
  height: number;
  colorType: number;
  bitDepth: number;
  hasAlpha: boolean;
}

export function pngInfo(buf: Uint8Array): PngInfo | null {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.length < 33 || !b.subarray(0, 8).equals(SIG) || b.toString('ascii', 12, 16) !== 'IHDR') return null;
  const colorType = b[25];
  let hasAlpha = colorType === 4 || colorType === 6;
  // tRNS chunk also gives alpha.
  for (let o = 8; o + 8 <= b.length; ) {
    const len = b.readUInt32BE(o);
    const type = b.toString('ascii', o + 4, o + 8);
    if (type === 'tRNS') hasAlpha = true;
    if (type === 'IDAT' || type === 'IEND') break;
    o += 12 + len;
  }
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), bitDepth: b[24], colorType, hasAlpha };
}

/** Decode 8-bit, non-interlaced RGB/RGBA/grey PNGs to RGBA. Returns null for unsupported variants. */
export function decodePng(buf: Uint8Array): { width: number; height: number; data: Uint8Array } | null {
  const info = pngInfo(buf);
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (!info || info.bitDepth !== 8 || b[28] !== 0) return null;
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[info.colorType as 0 | 2 | 4 | 6];
  if (!ch) return null;
  const idat: Buffer[] = [];
  for (let o = 8; o + 8 <= b.length; ) {
    const len = b.readUInt32BE(o);
    const type = b.toString('ascii', o + 4, o + 8);
    if (type === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    if (type === 'IEND') break;
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const { width: w, height: h } = info;
  const stride = w * ch;
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? line[x - ch] : 0;
      const up = prev[x];
      const c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      line[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const j = x * ch;
      if (ch === 1) out.set([line[j], line[j], line[j], 255], i);
      else if (ch === 2) out.set([line[j], line[j], line[j], line[j + 1]], i);
      else if (ch === 3) out.set([line[j], line[j + 1], line[j + 2], 255], i);
      else out.set([line[j], line[j + 1], line[j + 2], line[j + 3]], i);
    }
    prev = line;
  }
  return { width: w, height: h, data: out };
}

export function dataUrlToBuffer(u: string): { mime: string; bytes: Buffer } | null {
  const m = /^data:([a-z/+.-]+);base64,(.*)$/s.exec(u);
  if (!m) return null;
  return { mime: m[1], bytes: Buffer.from(m[2], 'base64') };
}
