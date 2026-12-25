'use strict';

/**
 * Pure JavaScript QR Code generator (ISO/IEC 18004) for Versions 1-6, Byte Mode, ECC Level L.
 * Zero dependencies — produces crisp, scannable SVG QR codes for LAN phone pairing.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, eccLen) {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[eccLen - 1] = 0;
    for (let j = 0; j < eccLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

// Version specs for ECC Level L (single-block for V1..V5, 2 blocks for V6)
const VERSION_SPECS = [
  null,
  { version: 1, size: 21, totalCodewords: 26, eccPerBlock: 7, blocks: [19], align: [] },
  { version: 2, size: 25, totalCodewords: 44, eccPerBlock: 10, blocks: [34], align: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, eccPerBlock: 15, blocks: [55], align: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, eccPerBlock: 20, blocks: [80], align: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, eccPerBlock: 26, blocks: [108], align: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, eccPerBlock: 18, blocks: [68, 68], align: [6, 34] },
];

function selectVersion(byteLen) {
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    const spec = VERSION_SPECS[v];
    const dataBytes = spec.blocks.reduce((a, b) => a + b, 0);
    // Byte mode header: 4 bits mode + 8 bits len (for V1-9) + 4 bits terminator max
    if (byteLen + 2 <= dataBytes) return spec;
  }
  throw new Error(`QR payload too long (${byteLen} bytes; max 134 bytes)`);
}

function buildCodewords(bytes, spec) {
  const dataCapacity = spec.blocks.reduce((a, b) => a + b, 0);
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  // Mode indicator: Byte = 0100
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1-9)
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  // Terminator up to 4 bits
  const maxBits = dataCapacity * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(dataCapacity);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i * 8 + j];
    data[i] = v;
  }

  let padToggle = 0;
  for (let i = bits.length / 8; i < dataCapacity; i++) {
    data[i] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  // Split into RS blocks
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  for (const len of spec.blocks) {
    const block = data.subarray(offset, offset + len);
    dataBlocks.push(block);
    eccBlocks.push(rsComputeEcc(block, spec.eccPerBlock));
    offset += len;
  }

  // Interleave
  const out = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const blk of eccBlocks) {
      out.push(blk[i]);
    }
  }
  return new Uint8Array(out);
}

function createMatrix(size) {
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));
  return { size, modules, reserved };
}

function setModule(mat, r, c, val, reserve = true) {
  if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) return;
  mat.modules[r][c] = val ? 1 : 0;
  if (reserve) mat.reserved[r][c] = 1;
}

function placeFinder(mat, top, left) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || c < 0 || r >= mat.size || c >= mat.size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const isBorder = inOuter && (dr === 0 || dr === 6 || dc === 0 || dc === 6);
      const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setModule(mat, r, c, isBorder || isCenter, true);
    }
  }
}

function placeAlignment(mat, cr, cc) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = cr + dr;
      const c = cc + dc;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setModule(mat, r, c, dist !== 1, true);
    }
  }
}

function placeFunctionPatterns(mat, spec) {
  const s = mat.size;
  placeFinder(mat, 0, 0);
  placeFinder(mat, 0, s - 7);
  placeFinder(mat, s - 7, 0);

  // Timing patterns
  for (let i = 8; i < s - 8; i++) {
    const dark = (i % 2) === 0;
    setModule(mat, 6, i, dark, true);
    setModule(mat, i, 6, dark, true);
  }

  // Alignment patterns
  const pts = spec.align;
  for (const r of pts) {
    for (const c of pts) {
      if ((r === 6 && c === 6) || (r === 6 && c === s - 7) || (r === s - 7 && c === 6)) {
        continue;
      }
      placeAlignment(mat, r, c);
    }
  }

  // Dark module
  setModule(mat, s - 8, 8, true, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      mat.reserved[8][i] = 1;
      mat.reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    mat.reserved[8][s - 1 - i] = 1;
    if (i < 7) mat.reserved[s - 1 - i][8] = 1;
  }
}

function placeDataBits(mat, codewords) {
  const bits = [];
  for (const b of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((b >> i) & 1);
  }

  const s = mat.size;
  let bitIdx = 0;
  let up = true;

  for (let right = s - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < s; i++) {
      const r = up ? s - 1 - i : i;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (mat.reserved[r][c]) continue;
        const bit = bitIdx < bits.length ? bits[bitIdx++] : 0;
        mat.modules[r][c] = bit;
      }
    }
    up = !up;
  }
}

function maskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function formatInfoBits(eccLevelBits, maskId) {
  const data = (eccLevelBits << 3) | maskId;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function applyFormatInfo(mat, maskId) {
  // ECC Level L = 01
  const bits = formatInfoBits(0b01, maskId);
  const s = mat.size;
  const getBit = (i) => (bits >> i) & 1;

  for (let i = 0; i <= 5; i++) setModule(mat, 8, i, getBit(14 - i), true);
  setModule(mat, 8, 7, getBit(8), true);
  setModule(mat, 8, 8, getBit(7), true);
  setModule(mat, 7, 8, getBit(6), true);
  for (let i = 0; i <= 5; i++) setModule(mat, 5 - i, 8, getBit(5 - i), true);

  for (let i = 0; i < 8; i++) setModule(mat, 8, s - 1 - i, getBit(i), true);
  for (let i = 0; i < 7; i++) setModule(mat, s - 7 + i, 8, getBit(14 - i), true);
}

function penaltyScore(modules) {
  const s = modules.length;
  let score = 0;

  // Rule 1: horizontal & vertical runs >= 5
  for (let r = 0; r < s; r++) {
    let run = 1;
    for (let c = 1; c < s; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < s; c++) {
    let run = 1;
    for (let r = 1; r < s; r++) {
      if (modules[r][c] === modules[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < s - 1; r++) {
    for (let c = 0; c < s - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < s; r++) {
    for (let c = 0; c < s; c++) dark += modules[r][c];
  }
  const pct = (dark * 100) / (s * s);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

function generateQrMatrix(text) {
  const bytes = Buffer.from(String(text), 'utf8');
  const spec = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);

  const base = createMatrix(spec.size);
  placeFunctionPatterns(base, spec);
  placeDataBits(base, codewords);

  let bestScore = Infinity;
  let bestModules = null;
  let bestMask = 0;

  for (let m = 0; m < 8; m++) {
    const candidate = {
      size: base.size,
      modules: base.modules.map((row) => Uint8Array.from(row)),
      reserved: base.reserved,
    };
    for (let r = 0; r < base.size; r++) {
      for (let c = 0; c < base.size; c++) {
        if (!base.reserved[r][c] && maskBit(m, r, c)) {
          candidate.modules[r][c] ^= 1;
        }
      }
    }
    applyFormatInfo(candidate, m);
    const sc = penaltyScore(candidate.modules);
    if (sc < bestScore) {
      bestScore = sc;
      bestModules = candidate.modules;
      bestMask = m;
    }
  }

  return {
    version: spec.version,
    size: spec.size,
    mask: bestMask,
    modules: bestModules,
  };
}

function generateQrSvg(text, options = {}) {
  const margin = Number.isFinite(options.margin) ? options.margin : 3;
  const fg = options.fg || '#0f172a';
  const bg = options.bg || '#ffffff';
  const sizePx = Number.isFinite(options.sizePx) ? options.sizePx : 220;
  const qr = generateQrMatrix(text);
  const total = qr.size + margin * 2;

  const rects = [];
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        rects.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="Pairing QR code"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${rects.join('')}" fill="${fg}"/></svg>`;
}

module.exports = {
  generateQrMatrix,
  generateQrSvg,
  rsComputeEcc,
  formatInfoBits,
};
