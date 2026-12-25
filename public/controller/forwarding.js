'use strict';

/**
 * Physical Bluetooth/USB Gamepad API forwarder.
 * Reads hardware controllers attached to the phone and streams their state to the PC receiver.
 */
window.PhysicalGamepadForwarder = (() => {
  let enabled = false;
  let rafId = null;
  let onState = null;
  let onStatus = null;
  let lastGamepadName = null;

  function findGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (const gp of pads) {
      if (gp && gp.connected) return gp;
    }
    return null;
  }

  function mapStandardGamepad(gp) {
    const P = window.GamepadProtocol;
    const st = P.createNeutralState();
    const b = gp.buttons || [];
    const ax = gp.axes || [];

    const map = [
      [0, 'A'], [1, 'B'], [2, 'X'], [3, 'Y'],
      [4, 'LB'], [5, 'RB'], [8, 'BACK'], [9, 'START'],
      [10, 'LS'], [11, 'RS'], [12, 'UP'], [13, 'DOWN'],
      [14, 'LEFT'], [15, 'RIGHT'], [16, 'GUIDE'],
    ];

    for (const [idx, name] of map) {
      if (b[idx] && b[idx].pressed) {
        st.buttons = P.setButtonBit(st.buttons, name, true);
      }
    }

    st.lt = b[6] ? P.clamp(b[6].value, 0, 1) : 0;
    st.rt = b[7] ? P.clamp(b[7].value, 0, 1) : 0;
    st.lx = P.clamp(ax[0] || 0, -1, 1);
    st.ly = P.clamp(ax[1] || 0, -1, 1);
    st.rx = P.clamp(ax[2] || 0, -1, 1);
    st.ry = P.clamp(ax[3] || 0, -1, 1);
    st.physicalForwarded = true;
    return st;
  }

  function tick() {
    if (!enabled) return;
    const gp = findGamepad();
    if (gp) {
      if (gp.id !== lastGamepadName) {
        lastGamepadName = gp.id;
        if (onStatus) onStatus(true, gp.id);
      }
      if (onState) onState(mapStandardGamepad(gp));
    } else if (lastGamepadName !== null) {
      lastGamepadName = null;
      if (onStatus) onStatus(false, null);
    }
    rafId = requestAnimationFrame(tick);
  }

  function start(stateCb, statusCb) {
    onState = stateCb;
    onStatus = statusCb;
    if (enabled) return;
    enabled = true;
    lastGamepadName = null;
    const gp = findGamepad();
    if (statusCb) statusCb(Boolean(gp), gp ? gp.id : null);
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    enabled = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastGamepadName = null;
  }

  window.addEventListener('gamepadconnected', (e) => {
    if (onStatus) onStatus(true, e.gamepad.id);
  });
  window.addEventListener('gamepaddisconnected', () => {
    if (onStatus) onStatus(false, null);
  });

  return { start, stop, findGamepad };
})();
