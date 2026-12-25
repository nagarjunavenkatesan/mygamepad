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
