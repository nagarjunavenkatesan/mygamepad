'use strict';

window.GamepadProtocol = (() => {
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

  function setButtonBit(mask, name, pressed) {
    const bit = BUTTON_BITS[name];
    if (bit === undefined) return mask;
    return pressed ? (mask | (1 << bit)) : (mask & ~(1 << bit));
  }

  function encodeStatePacket(state) {
    const buf = new ArrayBuffer(PACKET_SIZE);
    const dv = new DataView(buf);
    const flags = (state.motionActive ? 1 : 0) | (state.physicalForwarded ? 2 : 0);

    dv.setUint8(0, PACKET_TYPE_STATE);
    dv.setUint8(1, (state.seq || 0) & 0xff);
    dv.setUint16(2, (state.buttons || 0) & 0xffff, true);
    dv.setUint8(4, Math.round(clamp(state.lt || 0, 0, 1) * 255));
    dv.setUint8(5, Math.round(clamp(state.rt || 0, 0, 1) * 255));
    dv.setInt16(6, Math.round(clamp(state.lx || 0, -1, 1) * 32767), true);
    dv.setInt16(8, Math.round(clamp(state.ly || 0, -1, 1) * 32767), true);
    dv.setInt16(10, Math.round(clamp(state.rx || 0, -1, 1) * 32767), true);
    dv.setInt16(12, Math.round(clamp(state.ry || 0, -1, 1) * 32767), true);
    dv.setInt16(14, Math.round(clamp(state.gyroRoll || 0, -1, 1) * 32767), true);
    dv.setInt16(16, Math.round(clamp(state.gyroPitch || 0, -1, 1) * 32767), true);
    dv.setUint16(18, flags, true);
    return buf;
  }

  return {
    PACKET_TYPE_STATE,
    PACKET_SIZE,
    BUTTON_BITS,
    clamp,
    createNeutralState,
    setButtonBit,
    encodeStatePacket,
  };
})();
