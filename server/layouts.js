'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, ensureDataDir } = require('./config');

const LAYOUTS_PATH = path.join(DATA_DIR, 'layouts.json');

/**
 * Coordinate space: percentages (x: 0..100, y: 0..100) relative to landscape viewport.
 * Control types: 'button', 'stick', 'dpad', 'trigger', 'wheel'
 */
const BUILTIN_LAYOUTS = [
  {
    id: 'xbox-standard',
    name: 'Standard Gamepad',
    description: 'Full Xbox-style layout with dual sticks, D-pad, triggers, bumpers, and ABXY.',
    builtin: true,
    theme: { accent: '#38bdf8', bgOpacity: 0.22 },
    controls: [
      { id: 'lt', type: 'trigger', input: 'LT', label: 'LT', x: 10, y: 11, w: 14, h: 11, shape: 'pill', color: '#0ea5e9', opacity: 0.9 },
      { id: 'lb', type: 'button', input: 'LB', label: 'LB', x: 10, y: 24, w: 14, h: 9.5, shape: 'pill', color: '#334155', opacity: 0.9 },
      { id: 'rt', type: 'trigger', input: 'RT', label: 'RT', x: 90, y: 11, w: 14, h: 11, shape: 'pill', color: '#0ea5e9', opacity: 0.9 },
      { id: 'rb', type: 'button', input: 'RB', label: 'RB', x: 90, y: 24, w: 14, h: 9.5, shape: 'pill', color: '#334155', opacity: 0.9 },

      { id: 'back', type: 'button', input: 'BACK', label: 'VIEW', x: 40, y: 16, w: 8.5, h: 7.5, shape: 'pill', color: '#475569', opacity: 0.85 },
      { id: 'guide', type: 'button', input: 'GUIDE', label: 'G', x: 50, y: 15, w: 6.5, h: 11, shape: 'circle', color: '#38bdf8', opacity: 0.95 },
      { id: 'start', type: 'button', input: 'START', label: 'MENU', x: 60, y: 16, w: 8.5, h: 7.5, shape: 'pill', color: '#475569', opacity: 0.85 },

      { id: 'ls', type: 'stick', input: 'LSTICK', label: 'LS', x: 16, y: 54, w: 18, h: 32, shape: 'circle', color: '#38bdf8', opacity: 0.9 },
      { id: 'dpad', type: 'dpad', input: 'DPAD', label: 'D-PAD', x: 33, y: 74, w: 15, h: 27, shape: 'rounded', color: '#64748b', opacity: 0.9 },

      { id: 'rs', type: 'stick', input: 'RSTICK', label: 'RS', x: 67, y: 74, w: 16, h: 28, shape: 'circle', color: '#818cf8', opacity: 0.9 },

      { id: 'y', type: 'button', input: 'Y', label: 'Y', x: 84, y: 39, w: 8, h: 14, shape: 'circle', color: '#facc15', opacity: 0.95 },
      { id: 'x', type: 'button', input: 'X', label: 'X', x: 76, y: 53, w: 8, h: 14, shape: 'circle', color: '#3b82f6', opacity: 0.95 },
      { id: 'b', type: 'button', input: 'B', label: 'B', x: 92, y: 53, w: 8, h: 14, shape: 'circle', color: '#ef4444', opacity: 0.95 },
      { id: 'a', type: 'button', input: 'A', label: 'A', x: 84, y: 67, w: 8, h: 14, shape: 'circle', color: '#22c55e', opacity: 0.95 },

      { id: 'l3', type: 'button', input: 'LS', label: 'L3', x: 30, y: 40, w: 6.5, h: 10.5, shape: 'circle', color: '#475569', opacity: 0.8 },
      { id: 'r3', type: 'button', input: 'RS', label: 'R3', x: 70, y: 40, w: 6.5, h: 10.5, shape: 'circle', color: '#475569', opacity: 0.8 },
    ],
  },
  {
    id: 'racing-wheel',
    name: 'Racing Wheel',
    description: 'Gyro steering wheel indicator with oversized gas/brake pedals and paddle shifters.',
    builtin: true,
    theme: { accent: '#f97316', bgOpacity: 0.25 },
    controls: [
      { id: 'wheel', type: 'wheel', input: 'WHEEL', label: 'STEER', x: 50, y: 48, w: 26, h: 46, shape: 'circle', color: '#f97316', opacity: 0.95 },
      { id: 'lt', type: 'trigger', input: 'LT', label: 'BRAKE', x: 14, y: 70, w: 18, h: 32, shape: 'rounded', color: '#ef4444', opacity: 0.92 },
      { id: 'rt', type: 'trigger', input: 'RT', label: 'GAS', x: 86, y: 70, w: 18, h: 32, shape: 'rounded', color: '#22c55e', opacity: 0.92 },
      { id: 'lb', type: 'button', input: 'LB', label: 'SHIFT -', x: 14, y: 26, w: 16, h: 14, shape: 'pill', color: '#334155', opacity: 0.9 },
      { id: 'rb', type: 'button', input: 'RB', label: 'SHIFT +', x: 86, y: 26, w: 16, h: 14, shape: 'pill', color: '#334155', opacity: 0.9 },
      { id: 'a', type: 'button', input: 'A', label: 'NITRO', x: 73, y: 38, w: 9, h: 16, shape: 'circle', color: '#38bdf8', opacity: 0.92 },
      { id: 'b', type: 'button', input: 'B', label: 'HAND', x: 27, y: 38, w: 9, h: 16, shape: 'circle', color: '#f59e0b', opacity: 0.92 },
      { id: 'back', type: 'button', input: 'BACK', label: 'CAM', x: 41, y: 12, w: 10, h: 9, shape: 'pill', color: '#475569', opacity: 0.85 },
      { id: 'start', type: 'button', input: 'START', label: 'PAUSE', x: 59, y: 12, w: 10, h: 9, shape: 'pill', color: '#475569', opacity: 0.85 },
    ],
  },
  {
    id: 'retro-2d',
    name: 'Retro 2D / Emulator',
    description: 'Clean D-pad + large face buttons + shoulder buttons for platformers and retro emulators.',
    builtin: true,
    theme: { accent: '#a855f7', bgOpacity: 0.2 },
    controls: [
      { id: 'dpad', type: 'dpad', input: 'DPAD', label: 'D-PAD', x: 19, y: 58, w: 22, h: 40, shape: 'rounded', color: '#a855f7', opacity: 0.95 },
      { id: 'lb', type: 'button', input: 'LB', label: 'L', x: 14, y: 16, w: 18, h: 13, shape: 'pill', color: '#475569', opacity: 0.9 },
      { id: 'rb', type: 'button', input: 'RB', label: 'R', x: 86, y: 16, w: 18, h: 13, shape: 'pill', color: '#475569', opacity: 0.9 },
      { id: 'back', type: 'button', input: 'BACK', label: 'SELECT', x: 42, y: 82, w: 11, h: 9, shape: 'pill', color: '#64748b', opacity: 0.9 },
      { id: 'start', type: 'button', input: 'START', label: 'START', x: 58, y: 82, w: 11, h: 9, shape: 'pill', color: '#64748b', opacity: 0.9 },
      { id: 'y', type: 'button', input: 'Y', label: 'Y', x: 80, y: 40, w: 10, h: 18, shape: 'circle', color: '#facc15', opacity: 0.95 },
      { id: 'x', type: 'button', input: 'X', label: 'X', x: 69, y: 57, w: 10, h: 18, shape: 'circle', color: '#3b82f6', opacity: 0.95 },
      { id: 'b', type: 'button', input: 'B', label: 'B', x: 91, y: 57, w: 10, h: 18, shape: 'circle', color: '#ef4444', opacity: 0.95 },
      { id: 'a', type: 'button', input: 'A', label: 'A', x: 80, y: 74, w: 10, h: 18, shape: 'circle', color: '#22c55e', opacity: 0.95 },
    ],
  },
  {
    id: 'action-minimal',
    name: 'Minimal Shooter',
    description: 'Two big sticks, triggers, jump/reload/crouch — uncluttered screen for FPS & action.',
    builtin: true,
    theme: { accent: '#10b981', bgOpacity: 0.18 },
    controls: [
      { id: 'lt', type: 'trigger', input: 'LT', label: 'AIM', x: 11, y: 18, w: 15, h: 14, shape: 'rounded', color: '#3b82f6', opacity: 0.9 },
      { id: 'rt', type: 'trigger', input: 'RT', label: 'FIRE', x: 89, y: 18, w: 15, h: 14, shape: 'rounded', color: '#ef4444', opacity: 0.92 },
      { id: 'ls', type: 'stick', input: 'LSTICK', label: 'MOVE', x: 18, y: 66, w: 22, h: 38, shape: 'circle', color: '#10b981', opacity: 0.9 },
      { id: 'rs', type: 'stick', input: 'RSTICK', label: 'LOOK', x: 74, y: 66, w: 22, h: 38, shape: 'circle', color: '#14b8a6', opacity: 0.9 },
      { id: 'a', type: 'button', input: 'A', label: 'JMP', x: 91, y: 46, w: 8.5, h: 14.5, shape: 'circle', color: '#22c55e', opacity: 0.9 },
      { id: 'x', type: 'button', input: 'X', label: 'RLD', x: 91, y: 64, w: 8.5, h: 14.5, shape: 'circle', color: '#3b82f6', opacity: 0.9 },
      { id: 'b', type: 'button', input: 'B', label: 'CRH', x: 91, y: 82, w: 8.5, h: 14.5, shape: 'circle', color: '#f59e0b', opacity: 0.9 },
      { id: 'start', type: 'button', input: 'START', label: 'MENU', x: 50, y: 11, w: 10, h: 8, shape: 'pill', color: '#475569', opacity: 0.8 },
    ],
  },
];

const VALID_TYPES = new Set(['button', 'stick', 'dpad', 'trigger', 'wheel']);
const VALID_SHAPES = new Set(['circle', 'rounded', 'pill', 'square']);

function sanitizeControl(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const type = VALID_TYPES.has(raw.type) ? raw.type : 'button';
  const shape = VALID_SHAPES.has(raw.shape) ? raw.shape : 'circle';
  const clampNum = (v, lo, hi, fallback) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return n < lo ? lo : n > hi ? hi : n;
  };
  return {
    id: String(raw.id || `ctrl-${index}-${crypto.randomBytes(2).toString('hex')}`).slice(0, 48),
    type,
    input: String(raw.input || 'A').toUpperCase().slice(0, 16),
    label: String(raw.label ?? raw.input ?? 'BTN').slice(0, 14),
    x: Number(clampNum(raw.x, 3, 97, 50).toFixed(2)),
    y: Number(clampNum(raw.y, 4, 96, 50).toFixed(2)),
    w: Number(clampNum(raw.w, 4, 42, 9).toFixed(2)),
    h: Number(clampNum(raw.h, 4, 65, 14).toFixed(2)),
    shape,
    color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? raw.color : '#38bdf8',
    opacity: Number(clampNum(raw.opacity, 0.25, 1, 0.9).toFixed(2)),
  };
}

function sanitizeLayout(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Layout payload must be an object');
  }
  const controls = Array.isArray(raw.controls)
    ? raw.controls.slice(0, 40).map((c, i) => sanitizeControl(c, i)).filter(Boolean)
    : [];
  if (controls.length === 0) {
    throw new Error('Layout must contain at least one control');
  }
  const id = String(raw.id || `custom-${crypto.randomBytes(4).toString('hex')}`)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .slice(0, 64);

  return {
    id,
    name: String(raw.name || 'Custom Layout').trim().slice(0, 48) || 'Custom Layout',
    description: String(raw.description || '').trim().slice(0, 160),
    builtin: false,
    theme: {
      accent: /^#[0-9a-fA-F]{6}$/.test(String(raw.theme?.accent || '')) ? raw.theme.accent : '#38bdf8',
      bgOpacity: Number.isFinite(Number(raw.theme?.bgOpacity))
        ? Math.max(0.05, Math.min(0.6, Number(raw.theme.bgOpacity)))
        : 0.22,
    },
    controls,
    updatedAt: new Date().toISOString(),
  };
}

function readCustomLayouts() {
  ensureDataDir();
  try {
    if (!fs.existsSync(LAYOUTS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(LAYOUTS_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCustomLayouts(list) {
  ensureDataDir();
  fs.writeFileSync(LAYOUTS_PATH, JSON.stringify(list, null, 2), 'utf8');
}

function listLayouts() {
  const custom = readCustomLayouts();
  return [...BUILTIN_LAYOUTS, ...custom];
}

function getLayout(id) {
  return listLayouts().find((l) => l.id === id) || null;
}

function saveLayout(raw) {
  const clean = sanitizeLayout(raw);
  if (BUILTIN_LAYOUTS.some((b) => b.id === clean.id)) {
    clean.id = `custom-${crypto.randomBytes(4).toString('hex')}`;
  }
  const list = readCustomLayouts();
  const idx = list.findIndex((l) => l.id === clean.id);
  if (idx >= 0) {
    list[idx] = clean;
  } else {
    list.push(clean);
  }
  writeCustomLayouts(list);
  return clean;
}

function deleteLayout(id) {
  if (BUILTIN_LAYOUTS.some((b) => b.id === id)) {
    throw new Error('Cannot delete a built-in layout');
  }
  const list = readCustomLayouts();
  const next = list.filter((l) => l.id !== id);
  if (next.length === list.length) return false;
  writeCustomLayouts(next);
  return true;
}

function encodeShareCode(layout) {
  const payload = {
    v: 1,
    name: layout.name,
    description: layout.description || '',
    theme: layout.theme || { accent: '#38bdf8', bgOpacity: 0.22 },
    controls: layout.controls,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeShareCode(code) {
  if (!code || typeof code !== 'string') {
    throw new Error('Share code is required');
  }
  const cleaned = code.trim();
  const json = Buffer.from(cleaned, 'base64url').toString('utf8');
  const parsed = JSON.parse(json);
  return sanitizeLayout({
    ...parsed,
    id: `shared-${crypto.randomBytes(4).toString('hex')}`,
  });
}

module.exports = {
  BUILTIN_LAYOUTS,
  listLayouts,
  getLayout,
  saveLayout,
  deleteLayout,
  sanitizeLayout,
  encodeShareCode,
  decodeShareCode,
};
