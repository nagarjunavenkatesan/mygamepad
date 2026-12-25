'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, ensureDataDir } = require('./config');

const MAPPINGS_PATH = path.join(DATA_DIR, 'mappings.json');

const BUILTIN_MAPPINGS = [
  {
    id: 'wasd-gaming',
    name: 'GTA V / Action (WASD + Mouse)',
    description: 'Left stick = WASD, Right stick = Mouse look, RT = Shoot, LT = Aim, A = Jump/Handbrake, Y = Enter Car, R/X = Reload.',
    builtin: true,
    keys: {
      A: 'SPACE',
      B: 'C',
      X: 'R',
      Y: 'F',
      LB: 'Q',
      RB: 'E',
      LT: 'SHIFT',
      RT: 'CTRL',
      BACK: 'V',
      START: 'ESC',
      LS: 'SHIFT',
      RS: 'C',
      GUIDE: 'TAB',
      UP: 'UP',
      DOWN: 'DOWN',
      LEFT: 'LEFT',
      RIGHT: 'RIGHT',
      LSTICK_UP: 'W',
      LSTICK_DOWN: 'S',
      LSTICK_LEFT: 'A',
      LSTICK_RIGHT: 'D',
      RSTICK_UP: 'UP',
      RSTICK_DOWN: 'DOWN',
      RSTICK_LEFT: 'LEFT',
      RSTICK_RIGHT: 'RIGHT',
    },
  },
  {
    id: 'racing-arrows',
    name: 'Racing (Arrows + Shift)',
    description: 'Left stick & gyro steering mapped to Left/Right, RT=Up gas, LT=Down brake.',
    builtin: true,
    keys: {
      A: 'SPACE',
      B: 'X',
      X: 'R',
      Y: 'C',
      LB: 'Z',
      RB: 'E',
      LT: 'DOWN',
      RT: 'UP',
      BACK: 'V',
      START: 'ESC',
      LS: 'H',
      RS: 'B',
      GUIDE: 'ENTER',
      UP: 'UP',
      DOWN: 'DOWN',
      LEFT: 'LEFT',
      RIGHT: 'RIGHT',
      LSTICK_UP: 'UP',
      LSTICK_DOWN: 'DOWN',
      LSTICK_LEFT: 'LEFT',
      LSTICK_RIGHT: 'RIGHT',
      RSTICK_UP: 'W',
      RSTICK_DOWN: 'S',
      RSTICK_LEFT: 'A',
      RSTICK_RIGHT: 'D',
    },
  },
  {
    id: 'retro-emu',
    name: 'Retro Emulator (Arrows + Z/X)',
    description: 'Classic emulator layout: D-pad & stick to arrows, A/B/X/Y to Z/X/A/S.',
    builtin: true,
    keys: {
      A: 'Z',
      B: 'X',
      X: 'A',
      Y: 'S',
      LB: 'Q',
      RB: 'W',
      LT: '1',
      RT: '2',
      BACK: 'BACKSPACE',
      START: 'ENTER',
      LS: 'SHIFT',
      RS: 'CTRL',
      GUIDE: 'ESC',
      UP: 'UP',
      DOWN: 'DOWN',
      LEFT: 'LEFT',
      RIGHT: 'RIGHT',
      LSTICK_UP: 'UP',
      LSTICK_DOWN: 'DOWN',
      LSTICK_LEFT: 'LEFT',
      LSTICK_RIGHT: 'RIGHT',
      RSTICK_UP: 'I',
      RSTICK_DOWN: 'K',
      RSTICK_LEFT: 'J',
      RSTICK_RIGHT: 'L',
    },
  },
];

function readCustomMappings() {
  ensureDataDir();
  try {
    if (!fs.existsSync(MAPPINGS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(MAPPINGS_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function listMappings() {
  return [...BUILTIN_MAPPINGS, ...readCustomMappings()];
}

function getMapping(id) {
  return listMappings().find((m) => m.id === id) || BUILTIN_MAPPINGS[0];
}

function saveMapping(raw) {
  ensureDataDir();
  if (!raw || typeof raw !== 'object') throw new Error('Invalid mapping payload');
  const keys = {};
  const srcKeys = raw.keys && typeof raw.keys === 'object' ? raw.keys : {};
  for (const [k, v] of Object.entries(srcKeys)) {
    const cleanKey = String(k).toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 20);
    const cleanVal = String(v || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
    if (cleanKey && cleanVal) keys[cleanKey] = cleanVal;
  }

  let id = String(raw.id || `map-${crypto.randomBytes(4).toString('hex')}`)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .slice(0, 48);
  if (BUILTIN_MAPPINGS.some((b) => b.id === id)) {
    id = `map-${crypto.randomBytes(4).toString('hex')}`;
  }

  const profile = {
    id,
    name: String(raw.name || 'Custom Profile').trim().slice(0, 48),
    description: String(raw.description || '').trim().slice(0, 140),
    builtin: false,
    keys: { ...BUILTIN_MAPPINGS[0].keys, ...keys },
    updatedAt: new Date().toISOString(),
  };

  const list = readCustomMappings();
  const idx = list.findIndex((m) => m.id === id);
  if (idx >= 0) list[idx] = profile;
  else list.push(profile);
  fs.writeFileSync(MAPPINGS_PATH, JSON.stringify(list, null, 2), 'utf8');
  return profile;
}

module.exports = {
  BUILTIN_MAPPINGS,
  listMappings,
  getMapping,
  saveMapping,
};
