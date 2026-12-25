'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PACKET_SIZE,
  BUTTON_BITS,
  encodeStatePacket,
  decodeStatePacket,
  applyDeadzone,
  applyResponseCurve,
  applyStickTuning,
  buttonsObjectToMask,
  buttonsMaskToObject,
} = require('../server/protocol');

test('encodes and decodes 20-byte binary state packet accurately', () => {
  const mask = buttonsObjectToMask({ A: true, RB: true, UP: true, START: true });
  const encoded = encodeStatePacket({
    seq: 42,
    buttons: mask,
    lt: 0.5,
    rt: 1,
    lx: -0.75,
    ly: 0.25,
    rx: 1,
    ry: -1,
    gyroRoll: 0.5,
    gyroPitch: -0.25,
    motionActive: true,
    physicalForwarded: false,
  });

  assert.equal(encoded.length, PACKET_SIZE);
  const decoded = decodeStatePacket(encoded);
  assert.ok(decoded);
  assert.equal(decoded.seq, 42);
  assert.equal(decoded.buttonsMap.A, true);
  assert.equal(decoded.buttonsMap.RB, true);
  assert.equal(decoded.buttonsMap.UP, true);
  assert.equal(decoded.buttonsMap.START, true);
  assert.equal(decoded.buttonsMap.B, false);
  assert.ok(Math.abs(decoded.lt - 0.5) < 0.01);
  assert.equal(decoded.rt, 1);
  assert.ok(Math.abs(decoded.lx - (-0.75)) < 0.001);
  assert.ok(Math.abs(decoded.ly - 0.25) < 0.001);
  assert.equal(decoded.rx, 1);
  assert.equal(decoded.ry, -1);
  assert.ok(Math.abs(decoded.gyroRoll - 0.5) < 0.001);
  assert.ok(Math.abs(decoded.gyroPitch - (-0.25)) < 0.001);
  assert.equal(decoded.motionActive, true);
  assert.equal(decoded.physicalForwarded, false);
});

test('clamps out-of-range values and rejects invalid packets', () => {
  const encoded = encodeStatePacket({ lx: 5, ly: -5, lt: -2, rt: 3, seq: 300 });
  const decoded = decodeStatePacket(encoded);
  assert.equal(decoded.lx, 1);
  assert.equal(decoded.ly, -1);
  assert.equal(decoded.lt, 0);
  assert.equal(decoded.rt, 1);
  assert.equal(decoded.seq, 44);

  assert.equal(decodeStatePacket(Buffer.alloc(5)), null);
  assert.equal(decodeStatePacket(Buffer.alloc(PACKET_SIZE, 0x99)), null);
});

test('deadzone, response curves, and stick sensitivity tuning behave accurately', () => {
  assert.equal(applyDeadzone(0.05, 0.1), 0);
  assert.equal(applyDeadzone(-0.09, 0.1), 0);
  assert.equal(applyDeadzone(1, 0.1), 1);
  assert.ok(Math.abs(applyDeadzone(0.55, 0.1) - 0.5) < 0.001);

  assert.ok(applyResponseCurve(0.5, 'smooth') < 0.5);
  assert.ok(applyResponseCurve(0.5, 'aggressive') > 0.5);
  assert.equal(applyResponseCurve(0.5, 'linear'), 0.5);

  const boosted = applyStickTuning(0.5, { deadzone: 0, sensitivity: 1.5, curve: 'linear' });
  assert.ok(Math.abs(boosted - 0.75) < 0.001);
  assert.equal(applyStickTuning(0.9, { deadzone: 0, sensitivity: 2.0, curve: 'linear' }), 1);
});

test('button mask round-trips all 16 bits', () => {
  const obj = {};
  for (const name of Object.keys(BUTTON_BITS)) obj[name] = true;
  const mask = buttonsObjectToMask(obj);
  assert.equal(mask, 0xffff);
  const back = buttonsMaskToObject(mask);
  for (const name of Object.keys(BUTTON_BITS)) assert.equal(back[name], true);
});

test('stateToXusbReport maps buttons, triggers, and inverted Y axis for Xbox 360 XInput', () => {
  const { stateToXusbReport, XUSB_BITS } = require('../server/win-input');
  const rep = stateToXusbReport({
    buttonsMap: { A: true, RB: true, UP: true, START: true },
    lt: 0.5,
    rt: 1.0,
    lx: 0.5,
    ly: -1.0, // Web UP (-1) -> XInput UP (+32767)
    rx: -0.5,
    ry: 1.0,  // Web DOWN (+1) -> XInput DOWN (-32767)
    motionActive: false,
  });
  assert.equal(rep.wButtons, XUSB_BITS.A | XUSB_BITS.RB | XUSB_BITS.UP | XUSB_BITS.START);
  assert.equal(rep.rt, 255);
  assert.ok(rep.lt >= 127 && rep.lt <= 128);
  assert.equal(rep.ly, 32767);
  assert.equal(rep.ry, -32767);

  // When gyro steering is active, gyroRoll drives analog Left Stick X
  const gyroRep = stateToXusbReport({
    buttonsMap: {},
    lx: 0,
    ly: 0,
    gyroRoll: -0.5,
    motionActive: true,
  });
  assert.ok(gyroRep.lx < -16000);
});
