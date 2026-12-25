'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const VALID_THEMES = new Set(['emerald', 'crimson', 'gold']);
const VALID_CURVES = new Set(['linear', 'smooth', 'aggressive']);
const VALID_DRIVERS = new Set(['monitor', 'keyboard', 'vigem']);

const DEFAULT_CONFIG = {
  appName: 'My Game Pad',
  port: 37890,
  host: '0.0.0.0',
  theme: 'emerald', // 'emerald' | 'crimson' | 'gold'
  requirePin: false,
  pin: '4821',
  qrTokenAuth: true,
  privateNetworkOnly: true,
  useTls: false,
  driverMode: process.platform === 'win32' && (fs.existsSync('C:\\Windows\\System32\\drivers\\ViGEmBus.sys') || fs.existsSync('C:\\Program Files\\Nefarius Software Solutions\\ViGEm Bus Driver\\ViGEmBus.sys'))
    ? 'vigem'
    : (process.platform === 'win32' ? 'keyboard' : 'monitor'), // 'monitor' | 'keyboard' | 'vigem'
  activeMappingId: 'wasd-gaming',
  deadzone: 0.08,
  leftStickSensitivity: 1.0,
  rightStickSensitivity: 1.0,
  triggerThreshold: 0.35,
  responseCurve: 'linear', // 'linear' | 'smooth' | 'aggressive'
  gyroSensitivity: 1.6,
  gyroDeadzone: 2,
  invertGyro: false,
  pollingHz: 125,
  stickToMouse: true,
  triggersToMouse: true,
  mouseSensitivity: 14,
  maxPlayers: 4,
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < lo ? lo : n > hi ? hi : n;
}

function sanitizeConfig(next) {
  next.appName = 'My Game Pad';
  if (!VALID_DRIVERS.has(next.driverMode)) next.driverMode = 'monitor';
  if (!VALID_THEMES.has(next.theme)) next.theme = 'emerald';
  if (!VALID_CURVES.has(next.responseCurve)) next.responseCurve = 'linear';

  next.port = Math.round(clampNum(next.port, 1024, 65535, DEFAULT_CONFIG.port));
  next.deadzone = Number(clampNum(next.deadzone, 0, 0.45, DEFAULT_CONFIG.deadzone).toFixed(2));
  next.leftStickSensitivity = Number(clampNum(next.leftStickSensitivity, 0.3, 2.5, 1.0).toFixed(2));
  next.rightStickSensitivity = Number(clampNum(next.rightStickSensitivity, 0.3, 2.5, 1.0).toFixed(2));
  next.triggerThreshold = Number(clampNum(next.triggerThreshold, 0.05, 0.95, 0.35).toFixed(2));
  next.gyroSensitivity = Number(clampNum(next.gyroSensitivity, 0.5, 4.0, 1.6).toFixed(1));
  next.gyroDeadzone = Number(clampNum(next.gyroDeadzone, 0, 15, 2).toFixed(0));
  next.pollingHz = Math.round(clampNum(next.pollingHz, 20, 250, DEFAULT_CONFIG.pollingHz));
  next.mouseSensitivity = Math.round(clampNum(next.mouseSensitivity, 1, 60, DEFAULT_CONFIG.mouseSensitivity));
  next.maxPlayers = Math.round(clampNum(next.maxPlayers, 1, 4, 4));
  next.pin = String(next.pin || '').replace(/\D/g, '').slice(0, 6) || '4821';
  next.requirePin = Boolean(next.requirePin);
  next.qrTokenAuth = Boolean(next.qrTokenAuth);
  next.privateNetworkOnly = Boolean(next.privateNetworkOnly);
  next.useTls = Boolean(next.useTls);
  next.stickToMouse = Boolean(next.stickToMouse);
  next.triggersToMouse = Boolean(next.triggersToMouse);
  next.invertGyro = Boolean(next.invertGyro);
  return next;
}

function loadConfig() {
  ensureDataDir();
  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
      return { ...DEFAULT_CONFIG };
    }
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return sanitizeConfig({ ...DEFAULT_CONFIG, ...parsed });
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(partial) {
  ensureDataDir();
  const current = loadConfig();
  const next = sanitizeConfig({ ...current, ...partial });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

module.exports = {
  DATA_DIR,
  DEFAULT_CONFIG,
  ensureDataDir,
  loadConfig,
  saveConfig,
  sanitizeConfig,
};
