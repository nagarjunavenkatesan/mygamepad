'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeAcceptKey, encodeFrame, decodeFrames, OPCODE } = require('../server/ws');

test('computeAcceptKey matches RFC 6455 test vector', () => {
  assert.equal(
    computeAcceptKey('dGhlIHNhbXBsZSBub25jZQ=='),
    's3pPLMBiTxaQ9kYGzzhZRbK+xOo='
  );
});

test('decodes masked client frames and unmasked server frames', () => {
  const plain = Buffer.from('{"type":"hello"}', 'utf8');
  const encoded = encodeFrame(plain, OPCODE.TEXT);
  const { frames, remainder } = decodeFrames(encoded);
  assert.equal(frames.length, 1);
  assert.equal(remainder.length, 0);
  assert.equal(frames[0].opcode, OPCODE.TEXT);
  assert.equal(frames[0].payload.toString('utf8'), '{"type":"hello"}');

  // Build masked frame manually
  const payload = Buffer.from([1, 2, 3, 4, 5]);
  const mask = Buffer.from([0xaa, 0xbb, 0xcc, 0xdd]);
  const maskedPayload = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]));
  const frame = Buffer.concat([Buffer.from([0x82, 0x80 | payload.length]), mask, maskedPayload]);
  const res = decodeFrames(frame);
  assert.equal(res.frames.length, 1);
  assert.equal(res.frames[0].opcode, OPCODE.BINARY);
  assert.deepEqual(res.frames[0].payload, payload);
});

test('handles partial fragmented TCP chunks cleanly', () => {
  const encoded = encodeFrame(Buffer.alloc(300, 0x41), OPCODE.BINARY);
  const firstHalf = encoded.subarray(0, 50);
  const secondHalf = encoded.subarray(50);

  const part1 = decodeFrames(firstHalf);
  assert.equal(part1.frames.length, 0);
  assert.equal(part1.remainder.length, 50);

  const part2 = decodeFrames(Buffer.concat([part1.remainder, secondHalf]));
  assert.equal(part2.frames.length, 1);
  assert.equal(part2.frames[0].payload.length, 300);
});
