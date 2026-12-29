const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance to triangle (for crisp anti-aliased cat ears)
function pointInTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const hasPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(hasNeg && hasPos);
}

// Sample cute stylized black cat face in normalized [-1..1] coordinates
function sampleCatPixel(nx, ny) {
  // Background soft dark circular badge for Windows taskbar/desktop legibility
  const bgDist = Math.hypot(nx, ny);
  if (bgDist > 0.96) return [0, 0, 0, 0];

  // Outer golden-amber accent ring
  if (bgDist > 0.89) {
    return [242, 173, 40, 255];
  }

  // Deep midnight studio background inside badge
  let r = 30, g = 34, b = 48, a = 255;

  // Cat head ellipse
  const hx = nx / 0.62;
  const hy = (ny - 0.14) / 0.52;
  const hDist = Math.hypot(hx, hy);

  // Ears (left & right triangles)
  const inEarL = pointInTri(nx, ny, -0.58, 0.04, -0.45, -0.68, -0.08, -0.25);
  const inEarR = pointInTri(nx, ny, 0.58, 0.04, 0.45, -0.68, 0.08, -0.25);
  const inInnerL = pointInTri(nx, ny, -0.48, -0.04, -0.40, -0.52, -0.17, -0.24);
  const inInnerR = pointInTri(nx, ny, 0.48, -0.04, 0.40, -0.52, 0.17, -0.24);

  if (hDist <= 1.0 || inEarL || inEarR) {
    // Charcoal-black plush fur with soft rim highlight
    const rim = hDist > 0.86 && hDist <= 1.0 ? 1 : 0;
    if (rim && !inEarL && !inEarR) {
      r = 78; g = 86; b = 112;
    } else {
      r = 22; g = 24; b = 32;
    }
    if (inInnerL || inInnerR) {
      r = 122; g = 76; b = 90;
    }
  }

  // Big glossy amber eyes
  for (const side of [-1, 1]) {
    const ex = (nx - side * 0.24) / 0.165;
    const ey = (ny - 0.11) / 0.16;
    const eDist = Math.hypot(ex, ey);
    if (eDist <= 1.0) {
      // Golden radial gradient
      const t = Math.min(1, eDist);
      r = Math.round(255 * (1 - t * 0.12));
      g = Math.round(218 * (1 - t * 0.34));
      b = Math.round(92 * (1 - t * 0.65));

      // Vertical oval pupil
      const px = ex / 0.42;
      const py = ey / 0.62;
      if (px * px + py * py <= 1.0) {
        r = 12; g = 11; b = 16;
      }

      // Bright corneal specular glint
      const gx = ex - (side * 0.25 + 0.1);
      const gy = ey + 0.28;
      if (gx * gx + gy * gy <= 0.085) {
        r = 255; g = 255; b = 255;
      }
    }
  }

  // Cute tiny pink nose
  const nxNose = nx / 0.068;
  const nyNose = (ny - 0.28) / 0.044;
  if (nxNose * nxNose + nyNose * nyNose <= 1.0) {
    r = 232; g = 128; b = 148;
  }

  return [r, g, b, a];
}

function renderCatRGBA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 2; // 2x2 supersampling for crisp edges
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const nx = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const ny = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const [r, g, b, a] = sampleCatPixel(nx, ny);
          sr += r * a;
          sg += g * a;
          sb += b * a;
          sa += a;
        }
      }
      const idx = (y * size + x) * 4;
      const avgA = Math.round(sa / (ss * ss));
      if (sa > 0) {
        buf[idx] = Math.round(sr / sa);
        buf[idx + 1] = Math.round(sg / sa);
        buf[idx + 2] = Math.round(sb / sa);
        buf[idx + 3] = avgA;
      }
    }
  }
  return buf;
}

// Build valid multi-resolution Windows .ICO containing PNG frames (Vista+ standard)
function encodeICO(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const outDir = path.resolve(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const entries = sizes.map((size) => ({
  size,
  png: encodePNG(size, size, renderCatRGBA(size)),
}));

// Save 256x256 PNG (for Tray / Linux / Electron) and multi-size .ICO (for Windows EXE & Installer)
fs.writeFileSync(path.join(outDir, 'icon.png'), entries[entries.length - 1].png);
fs.writeFileSync(path.join(outDir, 'tray.png'), entries[1].png); // crisp 32x32 tray icon
fs.writeFileSync(path.join(outDir, 'icon.ico'), encodeICO(entries));

console.log('Generated assets/icon.png, assets/tray.png, and assets/icon.ico successfully!');
