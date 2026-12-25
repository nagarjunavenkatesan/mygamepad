'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { generateQrMatrix, generateQrSvg, formatInfoBits } = require('../server/qr');

test('generates valid QR matrix with finder patterns and timing pattern', () => {
  const qr = generateQrMatrix('http://192.168.1.42:37890/controller');
  assert.ok(qr.version >= 2 && qr.version <= 6);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.size, 17 + qr.version * 4);

  // Top-left finder outer border & center 3x3
  for (let i = 0; i < 7; i++) {
    assert.equal(qr.modules[0][i], 1);
    assert.equal(qr.modules[6][i], 1);
    assert.equal(qr.modules[i][0], 1);
    assert.equal(qr.modules[i][6], 1);
  }
  assert.equal(qr.modules[3][3], 1);
  assert.equal(qr.modules[1][1], 0);
  // Dark module
  assert.equal(qr.modules[qr.size - 8][8], 1);
  // Timing pattern alternation
  assert.equal(qr.modules[6][8], 1);
  assert.equal(qr.modules[6][9], 0);
});

test('formatInfoBits matches known ISO/IEC 18004 ECC-L mask-0 value', () => {
  // ECC L (01), mask 0 (000) -> 0x77C4 (111011111000100)
  assert.equal(formatInfoBits(0b01, 0), 0x77c4);
});

test('generates well-formed SVG string', () => {
  const svg = generateQrSvg('http://127.0.0.1:37890/controller', { sizePx: 180, margin: 2 });
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('width="180"'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});

test('format info bottom-left and top-left copies match ISO/IEC 18004', () => {
  const qr = generateQrMatrix('http://192.168.1.42:37890/controller?transport=wifi');
  const expected = formatInfoBits(0b01, qr.mask);
  const s = qr.size;
  // Reconstruct 15-bit format info from top-left horizontal+vertical
  const tl = [
    qr.modules[8][0], qr.modules[8][1], qr.modules[8][2], qr.modules[8][3],
    qr.modules[8][4], qr.modules[8][5], qr.modules[8][7], qr.modules[8][8],
    qr.modules[7][8], qr.modules[5][8], qr.modules[4][8], qr.modules[3][8],
    qr.modules[2][8], qr.modules[1][8], qr.modules[0][8],
  ];
  // Reconstruct 15-bit format info from bottom-left (bits 14..8) + top-right (bits 7..0)
  const split = [
    qr.modules[s - 1][8], qr.modules[s - 2][8], qr.modules[s - 3][8], qr.modules[s - 4][8],
    qr.modules[s - 5][8], qr.modules[s - 6][8], qr.modules[s - 7][8],
    qr.modules[8][s - 8], qr.modules[8][s - 7], qr.modules[8][s - 6], qr.modules[8][s - 5],
    qr.modules[8][s - 4], qr.modules[8][s - 3], qr.modules[8][s - 2], qr.modules[8][s - 1],
  ];
  const toInt = (bits) => bits.reduce((acc, b) => (acc << 1) | b, 0);
  assert.equal(toInt(tl), expected);
  assert.equal(toInt(split), expected);
});
