'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BUILTIN_LAYOUTS,
  sanitizeLayout,
  encodeShareCode,
  decodeShareCode,
} = require('../server/layouts');

test('all built-in layouts pass sanitization with valid control coordinates', () => {
  assert.ok(BUILTIN_LAYOUTS.length >= 4);
  for (const layout of BUILTIN_LAYOUTS) {
    const clean = sanitizeLayout(layout);
    assert.ok(clean.controls.length >= 5);
    for (const c of clean.controls) {
      assert.ok(c.x >= 3 && c.x <= 97);
      assert.ok(c.y >= 4 && c.y <= 96);
    }
  }
});

test('share code encodes and decodes a layout faithfully', () => {
  const src = BUILTIN_LAYOUTS[1];
  const code = encodeShareCode(src);
  assert.equal(typeof code, 'string');
  assert.ok(!code.includes('+') && !code.includes('/')); // base64url safe

  const decoded = decodeShareCode(code);
  assert.equal(decoded.name, src.name);
  assert.equal(decoded.controls.length, src.controls.length);
  assert.equal(decoded.builtin, false);
  assert.equal(decoded.controls[0].input, src.controls[0].input);
});

test('sanitizeLayout rejects empty control lists', () => {
  assert.throws(() => sanitizeLayout({ name: 'Bad', controls: [] }));
});
