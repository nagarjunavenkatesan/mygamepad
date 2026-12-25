'use strict';

/**
 * Low-latency binary gamepad packet format (20 bytes) shared with browser client.
 *
 * Byte layout (Little Endian):
 *   0:      version & type  (0x11 = STATE_REPORT v1)
 *   1:      seq             (0..255 wrapping sequence counter)
 *   2..3:   buttons         (uint16 bitmask, see BUTTON_BITS)
 *   4:      lt              (uint8 0..255 -> 0..1)
 *   5:      rt              (uint8 0..255 -> 0..1)
 *   6..7:   lx              (int16 -32767..32767)
 *   8..9:   ly              (int16 -32767..32767)
 *   10..11: rx              (int16 -32767..32767)
 *   12..13: ry              (int16 -32767..32767)
 *   14..15: gyroRoll        (int16 -32767..32767 -> -1..1 steering / roll)
 *   16..17: gyroPitch       (int16 -32767..32767 -> -1..1 pitch)
 *   18..19: flags/reserved  (bit0 = motionActive, bit1 = physicalForwarded)
 */

const PACKET_TYPE_STATE = 0x11;
const PACKET_SIZE = 20;

const BUTTON_BITS = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  BACK: 6,
  START: 7,
  LS: 8,
  RS: 9,
  GUIDE: 10,
  UP: 11,
  DOWN: 12,
  LEFT: 13,
  RIGHT: 14,
  TOUCH: 15,
};

const BUTTON_NAMES = Object.keys(BUTTON_BITS);

function clamp(v, min, max) {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function createNeutralState() {
  return {
    seq: 0,
    buttons: 0,
    lt: 0,
    rt: 0,
    lx: 0,
    ly: 0,
    rx: 0,
    ry: 0,
    gyroRoll: 0,
    gyroPitch: 0,
    motionActive: false,
    physicalForwarded: false,
  };
}

function buttonsMaskToObject(mask) {
  const obj = {};
  for (const name of BUTTON_NAMES) {
    obj[name] = (mask & (1 << BUTTON_BITS[name])) !== 0;
  }
  return obj;
}

function buttonsObjectToMask(obj) {
  if (typeof obj === 'number') return obj & 0xffff;
  let mask = 0;
  if (!obj || typeof obj !== 'object') return 0;
  for (const name of BUTTON_NAMES) {
    if (obj[name]) mask |= 1 << BUTTON_BITS[name];
  }
  return mask;
}

function applyDeadzone(val, deadzone = 0.08) {
  const dz = clamp(deadzone, 0, 0.45);
  const abs = Math.abs(val);
  if (abs <= dz) return 0;
  return Math.sign(val) * ((abs - dz) / (1 - dz));
}

function applyResponseCurve(val, curve = 'linear') {
  const v = clamp(val, -1, 1);
  const sign = Math.sign(v);
  const mag = Math.abs(v);
  if (curve === 'smooth') return sign * Math.pow(mag, 1.65);
  if (curve === 'aggressive') return sign * Math.pow(mag, 0.65);
  return v;
}

function applyStickTuning(val, options = {}) {
  const dz = applyDeadzone(val, options.deadzone ?? 0.08);
  if (dz === 0) return 0;
  const curved = applyResponseCurve(dz, options.curve || 'linear');
  const sens = clamp(Number(options.sensitivity ?? 1.0), 0.3, 2.5);
  return clamp(curved * sens, -1, 1);
}

function encodeStatePacket(state) {
  const buf = Buffer.allocUnsafe(PACKET_SIZE);
  const buttons = typeof state.buttons === 'number'
    ? (state.buttons & 0xffff)
    : buttonsObjectToMask(state.buttons);

  const flags =
    (state.motionActive ? 1 : 0) |
    (state.physicalForwarded ? 2 : 0);

  buf.writeUInt8(PACKET_TYPE_STATE, 0);
  buf.writeUInt8((state.seq || 0) & 0xff, 1);
  buf.writeUInt16LE(buttons, 2);
  buf.writeUInt8(Math.round(clamp(state.lt || 0, 0, 1) * 255), 4);
  buf.writeUInt8(Math.round(clamp(state.rt || 0, 0, 1) * 255), 5);
  buf.writeInt16LE(Math.round(clamp(state.lx || 0, -1, 1) * 32767), 6);
  buf.writeInt16LE(Math.round(clamp(state.ly || 0, -1, 1) * 32767), 8);
  buf.writeInt16LE(Math.round(clamp(state.rx || 0, -1, 1) * 32767), 10);
  buf.writeInt16LE(Math.round(clamp(state.ry || 0, -1, 1) * 32767), 12);
  buf.writeInt16LE(Math.round(clamp(state.gyroRoll || 0, -1, 1) * 32767), 14);
  buf.writeInt16LE(Math.round(clamp(state.gyroPitch || 0, -1, 1) * 32767), 16);
  buf.writeUInt16LE(flags, 18);
  return buf;
}

function decodeStatePacket(buf) {
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) return null;
  if (buf.length < PACKET_SIZE) return null;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.readUInt8(0) !== PACKET_TYPE_STATE) return null;

  const buttons = b.readUInt16LE(2);
  const flags = b.readUInt16LE(18);
  return {
    seq: b.readUInt8(1),
    buttons,
    buttonsMap: buttonsMaskToObject(buttons),
    lt: b.readUInt8(4) / 255,
    rt: b.readUInt8(5) / 255,
    lx: b.readInt16LE(6) / 32767,
    ly: b.readInt16LE(8) / 32767,
    rx: b.readInt16LE(10) / 32767,
    ry: b.readInt16LE(12) / 32767,
    gyroRoll: b.readInt16LE(14) / 32767,
    gyroPitch: b.readInt16LE(16) / 32767,
    motionActive: (flags & 1) !== 0,
    physicalForwarded: (flags & 2) !== 0,
  };
}

function normalizeJsonState(raw) {
  if (!raw || typeof raw !== 'object') return createNeutralState();
  const buttons = typeof raw.buttons === 'number'
    ? (raw.buttons & 0xffff)
    : buttonsObjectToMask(raw.buttons);
  return {
    seq: (Number(raw.seq) || 0) & 0xff,
    buttons,
    buttonsMap: buttonsMaskToObject(buttons),
    lt: clamp(Number(raw.lt) || 0, 0, 1),
    rt: clamp(Number(raw.rt) || 0, 0, 1),
    lx: clamp(Number(raw.lx) || 0, -1, 1),
    ly: clamp(Number(raw.ly) || 0, -1, 1),
    rx: clamp(Number(raw.rx) || 0, -1, 1),
    ry: clamp(Number(raw.ry) || 0, -1, 1),
    gyroRoll: clamp(Number(raw.gyroRoll) || 0, -1, 1),
    gyroPitch: clamp(Number(raw.gyroPitch) || 0, -1, 1),
    motionActive: Boolean(raw.motionActive),
    physicalForwarded: Boolean(raw.physicalForwarded),
  };
}

module.exports = {
  PACKET_TYPE_STATE,
  PACKET_SIZE,
  BUTTON_BITS,
  BUTTON_NAMES,
  clamp,
  createNeutralState,
  buttonsMaskToObject,
  buttonsObjectToMask,
  applyDeadzone,
  applyResponseCurve,
  applyStickTuning,
  encodeStatePacket,
  decodeStatePacket,
  normalizeJsonState,
};
