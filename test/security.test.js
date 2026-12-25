'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  computeHmacSha256,
  verifyPinProof,
  verifyPairingToken,
  isPrivateIp,
  AuthRateLimiter,
  generateNonce,
  generatePairingToken,
} = require('../server/security');

test('browser pure-JS HMAC-SHA256 matches Node crypto bit-for-bit', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'crypto-client.js'), 'utf8');
  const sandbox = { window: {}, TextEncoder };
  vm.runInNewContext(src, sandbox);
  const clientCrypto = sandbox.window.MyGamePadCrypto;

  const nonce = generateNonce();
  assert.equal(clientCrypto.hmacSha256Hex('4821', nonce), computeHmacSha256('4821', nonce));
  assert.equal(clientCrypto.hmacSha256Hex('991100', 'challenge-abc'), computeHmacSha256('991100', 'challenge-abc'));
  assert.equal(clientCrypto.hmacSha256Hex('a'.repeat(80), 'long-key-test'), computeHmacSha256('a'.repeat(80), 'long-key-test'));
});

test('verifyPinProof and verifyPairingToken enforce exact constant-time match', () => {
  const nonce = generateNonce();
  const proof = computeHmacSha256('4821', nonce);
  assert.equal(verifyPinProof('4821', nonce, proof), true);
  assert.equal(verifyPinProof('4822', nonce, proof), false);
  assert.equal(verifyPinProof('4821', 'other', proof), false);

  const tok = generatePairingToken();
  assert.equal(verifyPairingToken(tok, tok), true);
  assert.equal(verifyPairingToken(tok, tok + 'x'), false);
  assert.equal(verifyPairingToken(tok, ''), false);
});

test('isPrivateIp allows LAN, Bluetooth PAN, USB link-local, loopback and blocks public IPs', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:192.168.1.50'), true);
  assert.equal(isPrivateIp('192.168.44.10'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('172.20.10.2'), true);
  assert.equal(isPrivateIp('169.254.12.34'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('1.1.1.1'), false);
});

test('AuthRateLimiter locks out after 5 failures and resets on success', () => {
  const limiter = new AuthRateLimiter(5, 60_000, 30_000);
  const ip = '192.168.1.99';
  for (let i = 0; i < 4; i++) {
    limiter.recordFailure(ip);
    assert.equal(limiter.check(ip).allowed, true);
  }
  limiter.recordFailure(ip);
  assert.equal(limiter.check(ip).allowed, false);
  assert.equal(limiter.getLockedCount(), 1);
  limiter.reset(ip);
  assert.equal(limiter.check(ip).allowed, true);
});
