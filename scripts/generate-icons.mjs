#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, "../src/icons");
const SIZES = [16, 32, 48, 128];

// Signed distance to rounded box centered at (cx, cy) with half-size (hx, hy) and corner radius r.
function sdRoundedBox(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

// Distance to line segment AB.
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Signed distance to a capsule ring rotated -45 deg around (cx, cy).
function sdRotatedLinkLoop(px, py, cx, cy, halfLen, loopRadius, strokeHalf) {
  const dx = px - cx;
  const dy = py - cy;
  // Rotate by +45 degrees so the diagonal link aligns with the X axis.
  const c = Math.SQRT1_2;
  const rx = dx * c - dy * c;
  const ry = dx * c + dy * c;
  const seg = sdSegment(rx, ry, -halfLen, 0, halfLen, 0);
  return Math.abs(seg - loopRadius) - strokeHalf;
}

// Signed distance to a 4-point sparkle centered at (cx, cy).
function sdSparkle(px, py, cx, cy, size) {
  const dx = Math.abs(px - cx) / size;
  const dy = Math.abs(py - cy) / size;
  // Astroid-like star: x^0.55 + y^0.55 <= 1
  const v = Math.pow(dx, 0.55) + Math.pow(dy, 0.55) - 1;
  return v * size * 0.45;
}

function blendOver(dst, src) {
  const sa = src[3];
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
    (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
    (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
    outA,
  ];
}

function sampleColor(u, v) {
  // Coordinates in 0..128 design space
  const x = u * 128;
  const y = v * 128;

  let color = [0, 0, 0, 0];

  // Background rounded square (#0F1419)
  const bgDist = sdRoundedBox(x, y, 64, 64, 60, 60, 28);
  if (bgDist <= 0.75) {
    const a = Math.max(0, Math.min(1, 0.5 - bgDist / 1.5));
    color = blendOver(color, [15, 20, 25, a]);
  }

  // Two interlocking rounded link loops + connecting bar (#FFFFFF)
  const strokeHalf = 5.4;
  const upperLoop = sdRotatedLinkLoop(x, y, 79, 49, 10, 14.5, strokeHalf);
  const lowerLoop = sdRotatedLinkLoop(x, y, 49, 79, 10, 14.5, strokeHalf);
  const centerBar = sdSegment(x, y, 52, 76, 76, 52) - strokeHalf;

  // Mask out overlapping inner ends cleanly so the chain reads clearly even at 16x16.
  const upperMask = Math.max(upperLoop, -(sdSegment(x, y, 54, 74, 67, 61) - 10));
  const lowerMask = Math.max(lowerLoop, -(sdSegment(x, y, 61, 67, 74, 54) - 10));
  const linkDist = Math.min(upperMask, lowerMask, centerBar);

  if (linkDist <= 0.75) {
    const a = Math.max(0, Math.min(1, 0.5 - linkDist / 1.5));
    color = blendOver(color, [255, 255, 255, a]);
  }

  // Blue sparkle accent in top-left (#1D9BF0)
  const sparkleDist = sdSparkle(x, y, 33, 33, 17);
  if (sparkleDist <= 0.75) {
    const a = Math.max(0, Math.min(1, 0.5 - sparkleDist / 1.5));
    color = blendOver(color, [29, 155, 240, a]);
  }

  return color;
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 supersampling

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (px + (sx + 0.5) / samples) / size;
          const v = (py + (sy + 0.5) / samples) / size;
          const c = sampleColor(u, v);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }

      const n = samples * samples;
      const outA = a / n;
      const idx = (py * size + px) * 4;
      if (outA > 0) {
        rgba[idx] = Math.round(r / a);
        rgba[idx + 1] = Math.round(g / a);
        rgba[idx + 2] = Math.round(b / a);
        rgba[idx + 3] = Math.round(outA * 255);
      }
    }
  }
  return rgba;
}

// Minimal CRC32 + PNG encoder using Node's built-in zlib.
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const size of SIZES) {
  const rgba = renderIconRgba(size);
  const png = encodePng(size, size, rgba);
  const outPath = path.join(ICONS_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${path.relative(process.cwd(), outPath)} (${png.length} bytes)`);
}
