'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./config');

const TLS_DIR = path.join(DATA_DIR, 'tls');
const CERT_PATH = path.join(TLS_DIR, 'cert.pem');
const KEY_PATH = path.join(TLS_DIR, 'key.pem');

function generateNonce() {
  return crypto.randomBytes(16).toString('hex');
}

function generatePairingToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function computeHmacSha256(secret, message) {
  return crypto
    .createHmac('sha256', String(secret))
    .update(String(message), 'utf8')
    .digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function verifyPinProof(pin, nonce, proof) {
  if (!pin || !nonce || !proof) return false;
  const expected = computeHmacSha256(pin, nonce);
  return timingSafeHexEqual(expected, String(proof).toLowerCase());
}

function verifyPairingToken(expectedToken, providedToken) {
  if (!expectedToken || !providedToken) return false;
  return timingSafeHexEqual(String(expectedToken), String(providedToken).trim());
}

function normalizeIp(rawIp) {
  return String(rawIp || '').replace(/^::ffff:/i, '').trim();
}

function isPrivateIp(rawIp) {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;
  // IPv6 link-local (fe80::/10) or unique local (fc00::/7)
  if (/^(fe[89ab]|fc|fd)/i.test(ip) && ip.includes(':')) return true;

  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;                          // 10.0.0.0/8 (LAN / Hotspot)
  if (a === 127) return true;                         // 127.0.0.0/8 (Loopback / ADB USB)
  if (a === 169 && b === 254) return true;            // 169.254.0.0/16 (Link-local / BT / USB)
  if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12 (LAN / BT PAN)
  if (a === 192 && b === 168) return true;            // 192.168.0.0/16 (Wi-Fi LAN / BT PAN)
  return false;
}

class AuthRateLimiter {
  constructor(maxAttempts = 5, windowMs = 60_000, lockoutMs = 30_000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.lockoutMs = lockoutMs;
    this.entries = new Map();
  }

  check(ip) {
    const key = normalizeIp(ip) || 'unknown';
    const entry = this.entries.get(key);
    if (!entry) return { allowed: true, retryAfterMs: 0, remaining: this.maxAttempts };
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return { allowed: false, retryAfterMs: entry.lockedUntil - now, remaining: 0 };
    }
    if (now - entry.firstAt > this.windowMs) {
      this.entries.delete(key);
      return { allowed: true, retryAfterMs: 0, remaining: this.maxAttempts };
    }
    return { allowed: true, retryAfterMs: 0, remaining: Math.max(0, this.maxAttempts - entry.count) };
  }

  recordFailure(ip) {
    const key = normalizeIp(ip) || 'unknown';
    const now = Date.now();
    const entry = this.entries.get(key);
    if (!entry || now - entry.firstAt > this.windowMs) {
      const next = { count: 1, firstAt: now, lockedUntil: 0 };
      if (next.count >= this.maxAttempts) next.lockedUntil = now + this.lockoutMs;
      this.entries.set(key, next);
      return next;
    }
    entry.count += 1;
    if (entry.count >= this.maxAttempts) {
      entry.lockedUntil = now + this.lockoutMs;
    }
    return entry;
  }

  reset(ip) {
    this.entries.delete(normalizeIp(ip) || 'unknown');
  }

  getLockedCount() {
    const now = Date.now();
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.lockedUntil > now) count++;
    }
    return count;
  }
}

function loadTlsOptions() {
  try {
    if (fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
      return {
        available: true,
        certPath: CERT_PATH,
        keyPath: KEY_PATH,
        cert: fs.readFileSync(CERT_PATH),
        key: fs.readFileSync(KEY_PATH),
      };
    }
  } catch {
    // ignore read error
  }
  return {
    available: false,
    certPath: CERT_PATH,
    keyPath: KEY_PATH,
    cert: null,
    key: null,
  };
}

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'self';"
  );
}

module.exports = {
  TLS_DIR,
  CERT_PATH,
  KEY_PATH,
  generateNonce,
  generatePairingToken,
  computeHmacSha256,
  timingSafeHexEqual,
  verifyPinProof,
  verifyPairingToken,
  normalizeIp,
  isPrivateIp,
  AuthRateLimiter,
  loadTlsOptions,
  applySecurityHeaders,
};
