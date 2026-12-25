'use strict';

(() => {
  const P = window.GamepadProtocol;
  const C = window.MyGamePadCrypto;
  const $ = (id) => document.getElementById(id);

  let ws = null;
  let connected = false;
  let pollingHz = 125;
  let sendTimer = null;
  let pingTimer = null;
  let seq = 0;
  let hapticsEnabled = true;
  let invertRightY = false;
  let localStickSens = 1.0;
  let pairingToken = '';

  // Motion / steering wheel state
  let gyroEnabled = false;
  let gyroSensitivity = 1.6;
  let gyroDeadzoneDeg = 2;
  let invertGyro = false;
  let gyroZero = 0;
  let rawTilt = 0;
  let rawPitch = 0;

  // Layouts & controls
  let layouts = [];
  let activeLayout = null;
  const state = P.createNeutralState();
  const activeTouches = new Map();
  const stickPointers = new Map();
  const dpadPointers = new Map();
  let forwardingActive = false;

  function showToast(msg, ms = 2400) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), ms);
  }

  function applyTheme(theme) {
    const t = ['emerald', 'crimson', 'gold'].includes(theme) ? theme : 'emerald';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('mgp_theme', t);
    document.querySelectorAll('.theme-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === t);
    });
  }

  function buzz(ms = 12) {
    if (hapticsEnabled && navigator.vibrate) {
      try { navigator.vibrate(ms); } catch { /* ignore */ }
    }
  }

  async function requestWakeLock() {
    if ('wakeLock' in navigator) {
      try { await navigator.wakeLock.request('screen'); } catch { /* ignore */ }
    }
  }

  function guessDeviceName() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android Pad';
    if (/iPhone/i.test(ua)) return 'iPhone Pad';
    if (/iPad/i.test(ua)) return 'iPad Pad';
    return 'Web Game Pad';
  }

  function updateConnUi(status, text) {
    const pill = $('conn-pill');
    pill.className = `pill ${status}`;
    $('conn-text').textContent = text;
  }

  function connectWs() {
    if (ws) {
      try { ws.close(); } catch { /* ignore */ }
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws`;
    updateConnUi('warn', 'Handshaking…');
    $('pair-error').classList.add('hidden');

    const deviceName = $('pair-name').value.trim() || guessDeviceName();
    const transport = $('pair-transport').value || 'wifi';
    const pin = $('pair-pin').value.trim();

    localStorage.setItem('mgp_deviceName', deviceName);
    localStorage.setItem('mgp_transport', transport);
    if (pin) localStorage.setItem('mgp_pin', pin);

    ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }

      if (msg.type === 'challenge') {
        if (msg.theme && !localStorage.getItem('mgp_theme_override')) applyTheme(msg.theme);
        const pinProof = pin ? C.hmacSha256Hex(pin, msg.nonce) : '';
        ws.send(JSON.stringify({
          type: 'hello',
          role: 'controller',
          deviceName,
          transport,
          token: pairingToken,
          pinProof,
        }));
      } else if (msg.type === 'welcome') {
        connected = true;
        pollingHz = msg.pollingHz || 125;
        if (msg.gyroSensitivity) {
          gyroSensitivity = msg.gyroSensitivity;
          $('rng-gyro-sens').value = gyroSensitivity;
          $('gyro-sens-val').textContent = Number(gyroSensitivity).toFixed(1);
        }
        if (Number.isFinite(msg.gyroDeadzone)) {
          gyroDeadzoneDeg = msg.gyroDeadzone;
          $('rng-gyro-dz').value = gyroDeadzoneDeg;
          $('gyro-dz-val').textContent = String(gyroDeadzoneDeg);
        }
        if (typeof msg.invertGyro === 'boolean') {
          invertGyro = msg.invertGyro;
          $('chk-inv-gyro').checked = invertGyro;
        }
        if (msg.theme) applyTheme(msg.theme);

        $('pair-modal').classList.add('hidden');
        $('slot-pill').textContent = `P${msg.slot}`;
        $('slot-pill').classList.remove('hidden');
        $('auth-pill').textContent = msg.authMethod || 'SEC';
        $('auth-pill').classList.remove('hidden');
        updateConnUi('ok', 'Secure');
        startLoops();
        requestWakeLock();
        showToast(`Connected securely as Player ${msg.slot} (${msg.authMethod})`);
      } else if (msg.type === 'auth_error') {
        $('pair-error').textContent = msg.message || 'Authentication failed';
        $('pair-error').classList.remove('hidden');
        updateConnUi('danger', 'Denied');
      } else if (msg.type === 'pong') {
        const rtt = Math.max(0.1, performance.now() - Number(msg.t || 0));
        $('rtt-stat').textContent = `${rtt.toFixed(1)} ms`;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'rtt_report', rttMs: rtt }));
        }
      } else if (msg.type === 'rumble') {
        buzz(msg.durationMs || 150);
      } else if (msg.type === 'kicked') {
        showToast(msg.message || 'Disconnected by laptop');
        $('pair-modal').classList.remove('hidden');
      } else if (msg.type === 'config_update') {
        if (msg.theme) applyTheme(msg.theme);
        if (msg.pollingHz) {
          pollingHz = msg.pollingHz;
          restartSendLoop();
        }
        if (Number.isFinite(msg.gyroSensitivity)) {
          gyroSensitivity = msg.gyroSensitivity;
          $('rng-gyro-sens').value = gyroSensitivity;
          $('gyro-sens-val').textContent = Number(gyroSensitivity).toFixed(1);
        }
        if (Number.isFinite(msg.gyroDeadzone)) {
          gyroDeadzoneDeg = msg.gyroDeadzone;
          $('rng-gyro-dz').value = gyroDeadzoneDeg;
          $('gyro-dz-val').textContent = String(gyroDeadzoneDeg);
        }
        if (typeof msg.invertGyro === 'boolean') {
          invertGyro = msg.invertGyro;
          $('chk-inv-gyro').checked = invertGyro;
        }
      }
    };

    ws.onclose = () => {
      connected = false;
      stopLoops();
      $('slot-pill').classList.add('hidden');
      $('auth-pill').classList.add('hidden');
      updateConnUi('warn', 'Offline');
    };

    ws.onerror = () => {
      updateConnUi('danger', 'Error');
    };
  }

  function sendPacket(overrideState) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !connected) return;
    const s = overrideState || state;
    s.seq = (seq = (seq + 1) & 0xff);
    s.motionActive = gyroEnabled;
    if (gyroEnabled && !s.physicalForwarded) {
      let delta = rawTilt - gyroZero;
      if (Math.abs(delta) < gyroDeadzoneDeg) delta = 0;
      else delta = Math.sign(delta) * (Math.abs(delta) - gyroDeadzoneDeg);
      let steer = P.clamp((delta / 45) * gyroSensitivity, -1, 1);
      if (invertGyro) steer = -steer;
      const pitch = P.clamp(rawPitch / 45, -1, 1);
      s.gyroRoll = steer;
      s.gyroPitch = pitch;
      updateWheelVisual(steer);
    }
    ws.send(P.encodeStatePacket(s));
  }

  function restartSendLoop() {
    clearInterval(sendTimer);
    const intervalMs = Math.max(5, Math.round(1000 / Math.max(20, pollingHz)));
    sendTimer = setInterval(() => {
      if (!forwardingActive) sendPacket();
    }, intervalMs);
  }

  function startLoops() {
    restartSendLoop();
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
      }
    }, 1500);
  }

  function stopLoops() {
    clearInterval(sendTimer);
    clearInterval(pingTimer);
  }

  function updateWheelVisual(steer) {
    const deg = steer * 90;
    document.querySelectorAll('.wheel-svg').forEach((svg) => {
      svg.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    });
    document.querySelectorAll('.wheel-deg').forEach((el) => {
      el.textContent = `${Math.round(deg)}°`;
    });
  }

  function setPressedInput(input, pressed, pointerId) {
    if (input === 'LT' || input === 'RT') {
      if (!activeTouches.has(input)) activeTouches.set(input, new Set());
      const set = activeTouches.get(input);
      if (pressed) set.add(pointerId);
      else set.delete(pointerId);
      const val = set.size > 0 ? 1 : 0;
      if (input === 'LT') state.lt = val;
      else state.rt = val;
      document.querySelectorAll(`.ctrl[data-input="${input}"]`).forEach((el) => {
        el.classList.toggle('pressed', val > 0);
        const fill = el.querySelector('.trigger-fill');
        if (fill) fill.style.height = `${val * 100}%`;
      });
      if (pressed) buzz(10);
      return;
    }

    if (!activeTouches.has(input)) activeTouches.set(input, new Set());
    const set = activeTouches.get(input);
    const wasDown = set.size > 0;
    if (pressed) set.add(pointerId);
    else set.delete(pointerId);
    const isDown = set.size > 0;

    state.buttons = P.setButtonBit(state.buttons, input, isDown);
    document.querySelectorAll(`.ctrl[data-input="${input}"]`).forEach((el) => {
      el.classList.toggle('pressed', isDown);
    });
    if (isDown && !wasDown) buzz(12);
  }

  function updateStick(info, clientX, clientY) {
    const cx = info.rect.left + info.rect.width / 2;
    const cy = info.rect.top + info.rect.height / 2;
    const maxR = Math.min(info.rect.width, info.rect.height) * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    const nx = P.clamp((dx / maxR) * localStickSens, -1, 1);
    const ny = P.clamp((dy / maxR) * localStickSens, -1, 1);

    if (info.input === 'LSTICK') {
      state.lx = nx;
      state.ly = ny;
    } else {
      state.rx = nx;
      state.ry = invertRightY ? -ny : ny;
    }
    const thumb = info.el.querySelector('.stick-thumb');
    if (thumb) thumb.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  function resetStick(info) {
    if (info.input === 'LSTICK') { state.lx = 0; state.ly = 0; }
    else { state.rx = 0; state.ry = 0; }
    const thumb = info.el.querySelector('.stick-thumb');
    if (thumb) thumb.style.transform = 'translate(0px, 0px)';
    info.el.classList.remove('pressed');
  }

  function updateDpad(info, clientX, clientY) {
    const cx = info.rect.left + info.rect.width / 2;
    const cy = info.rect.top + info.rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const r = Math.min(info.rect.width, info.rect.height) * 0.14;
    const up = dy < -r, down = dy > r, left = dx < -r, right = dx > r;

    state.buttons = P.setButtonBit(state.buttons, 'UP', up);
    state.buttons = P.setButtonBit(state.buttons, 'DOWN', down);
    state.buttons = P.setButtonBit(state.buttons, 'LEFT', left);
    state.buttons = P.setButtonBit(state.buttons, 'RIGHT', right);

    info.el.querySelectorAll('.dpad-arm').forEach((a) => {
      const dir = a.dataset.dir;
      a.classList.toggle('active',
        (dir === 'UP' && up) || (dir === 'DOWN' && down) ||
        (dir === 'LEFT' && left) || (dir === 'RIGHT' && right)
      );
    });
  }

  function resetDpad(info) {
    ['UP', 'DOWN', 'LEFT', 'RIGHT'].forEach((d) => {
      state.buttons = P.setButtonBit(state.buttons, d, false);
    });
    info.el.querySelectorAll('.dpad-arm').forEach((a) => a.classList.remove('active'));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function buildControlElement(ctrl, selectedId) {
    const el = document.createElement('div');
    el.className = 'ctrl';
    if (ctrl.id === selectedId) el.classList.add('selected');
    el.dataset.id = ctrl.id;
    el.dataset.input = ctrl.input;
    el.style.left = `${ctrl.x}%`;
    el.style.top = `${ctrl.y}%`;
    el.style.width = `${ctrl.w}%`;
    el.style.height = `${ctrl.h}%`;
    el.style.opacity = String(ctrl.opacity ?? 0.9);
    el.style.setProperty('--c-color', ctrl.color || 'var(--accent)');

    const shapeCls = `shape-${ctrl.shape || 'circle'}`;
    if (ctrl.type === 'button') {
      const inner = document.createElement('div');
      inner.className = `ctrl-button ${shapeCls}`;
      inner.textContent = ctrl.label || ctrl.input;
      el.appendChild(inner);
    } else if (ctrl.type === 'trigger') {
      const inner = document.createElement('div');
      inner.className = `ctrl-trigger ${shapeCls}`;
      inner.innerHTML = `<div class="trigger-fill"></div><span class="trigger-label">${escapeHtml(ctrl.label || ctrl.input)}</span>`;
      el.appendChild(inner);
    } else if (ctrl.type === 'stick') {
      const inner = document.createElement('div');
      inner.className = 'stick-base';
      inner.innerHTML = `<div class="stick-ring"></div><div class="stick-thumb">${escapeHtml(ctrl.label || '')}</div>`;
      el.appendChild(inner);
    } else if (ctrl.type === 'dpad') {
      const inner = document.createElement('div');
      inner.className = 'dpad';
      inner.innerHTML = `
        <div></div><div class="dpad-cell dpad-arm" data-dir="UP">▲</div><div></div>
        <div class="dpad-cell dpad-arm" data-dir="LEFT">◀</div><div class="dpad-cell dpad-center"></div><div class="dpad-cell dpad-arm" data-dir="RIGHT">▶</div>
        <div></div><div class="dpad-cell dpad-arm" data-dir="DOWN">▼</div><div></div>
      `;
      el.appendChild(inner);
    } else if (ctrl.type === 'wheel') {
      const inner = document.createElement('div');
      inner.className = 'wheel-wrap';
      inner.innerHTML = `
        <svg class="wheel-svg" viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="50" fill="none" stroke="${ctrl.color || '#f59e0b'}" stroke-width="11" opacity="0.9"/>
          <rect x="55" y="6" width="10" height="16" rx="3" fill="#fff"/>
          <path d="M14 60h30M76 60h30M60 76v30" stroke="${ctrl.color || '#f59e0b'}" stroke-width="8" stroke-linecap="round"/>
          <circle cx="60" cy="60" r="17" fill="#06120f" stroke="#ecfdf5" stroke-width="3"/>
        </svg>
        <div class="wheel-deg">0°</div>
      `;
      el.appendChild(inner);
    }

    el.addEventListener('pointerdown', (e) => {
      if (window.LayoutEditor.isActive()) {
        window.LayoutEditor.handleControlPointerDown(e, ctrl.id, $('pad-canvas'));
        return;
      }
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      if (ctrl.type === 'stick') {
        const info = { input: ctrl.input, el, rect: el.getBoundingClientRect() };
        stickPointers.set(e.pointerId, info);
        el.classList.add('pressed');
        updateStick(info, e.clientX, e.clientY);
        buzz(8);
      } else if (ctrl.type === 'dpad') {
        const info = { el, rect: el.getBoundingClientRect() };
        dpadPointers.set(e.pointerId, info);
        updateDpad(info, e.clientX, e.clientY);
        buzz(8);
      } else if (ctrl.type === 'button' || ctrl.type === 'trigger') {
        el.dataset[`p_${e.pointerId}`] = '1';
        setPressedInput(ctrl.input, true, e.pointerId);
      } else if (ctrl.type === 'wheel') {
        toggleGyro(!gyroEnabled);
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (stickPointers.has(e.pointerId)) updateStick(stickPointers.get(e.pointerId), e.clientX, e.clientY);
      else if (dpadPointers.has(e.pointerId)) updateDpad(dpadPointers.get(e.pointerId), e.clientX, e.clientY);
    });

    const endTouch = (e) => {
      if (stickPointers.has(e.pointerId)) {
        resetStick(stickPointers.get(e.pointerId));
        stickPointers.delete(e.pointerId);
      } else if (dpadPointers.has(e.pointerId)) {
        resetDpad(dpadPointers.get(e.pointerId));
        dpadPointers.delete(e.pointerId);
      } else if (el.dataset[`p_${e.pointerId}`]) {
        delete el.dataset[`p_${e.pointerId}`];
        setPressedInput(ctrl.input, false, e.pointerId);
      }
    };
    el.addEventListener('pointerup', endTouch);
    el.addEventListener('pointercancel', endTouch);
    return el;
  }

  function renderLayout(layout, selectedId = null) {
    const canvas = $('pad-canvas');
    canvas.innerHTML = '';
    if (!layout || !Array.isArray(layout.controls)) return;
    for (const ctrl of layout.controls) canvas.appendChild(buildControlElement(ctrl, selectedId));
  }

  function renderLayoutList() {
    const container = $('layout-list');
    container.innerHTML = '';
    for (const l of layouts) {
      const row = document.createElement('div');
      row.className = `layout-chip ${activeLayout && activeLayout.id === l.id ? 'active' : ''}`;
      row.innerHTML = `
        <div style="min-width:0;">
          <div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(l.name)}</div>
          <div style="font-size:11px;color:var(--text-muted);">${l.builtin ? 'Built-in' : 'Custom'} • ${l.controls.length} controls</div>
        </div>
        <div style="display:flex;gap:5px;">
          <button class="btn btn-sm use-btn">Use</button>
          ${!l.builtin ? '<button class="btn btn-danger btn-sm del-btn">×</button>' : ''}
        </div>
      `;
      row.querySelector('.use-btn').addEventListener('click', () => {
        selectLayout(l);
        $('drawer').classList.add('hidden');
      });
      const delBtn = row.querySelector('.del-btn');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          await fetch(`/api/layouts/${encodeURIComponent(l.id)}`, { method: 'DELETE' });
          await fetchLayouts();
          showToast('Deleted custom layout');
        });
      }
      container.appendChild(row);
    }
  }

  function selectLayout(layout) {
    activeLayout = layout;
    localStorage.setItem('mgp_layoutId', layout.id);
    renderLayout(layout);
    renderLayoutList();
  }

  async function fetchLayouts() {
    const res = await fetch('/api/layouts');
    const data = await res.json();
    layouts = data.layouts || [];
    const savedId = localStorage.getItem('mgp_layoutId');
    if (!activeLayout) activeLayout = layouts.find((l) => l.id === savedId) || layouts[0] || null;
    else activeLayout = layouts.find((l) => l.id === activeLayout.id) || layouts[0] || null;
    if (activeLayout) renderLayout(activeLayout);
    renderLayoutList();
  }

  function onDeviceOrientation(e) {
    const isLandscape = window.innerWidth >= window.innerHeight;
    rawTilt = isLandscape ? (e.beta || 0) : (e.gamma || 0);
    rawPitch = isLandscape ? (e.gamma || 0) : (e.beta || 0);
  }

  async function toggleGyro(enable) {
    if (enable) {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
          const perm = await DeviceOrientationEvent.requestPermission();
          if (perm !== 'granted') return showToast('Motion sensor permission denied');
        } catch {
          return showToast('Unable to request motion sensor permission');
        }
      }
      gyroEnabled = true;
      window.addEventListener('deviceorientation', onDeviceOrientation, true);
      gyroZero = rawTilt;
      showToast('Gyro steering ON');
    } else {
      gyroEnabled = false;
      state.gyroRoll = 0;
      state.gyroPitch = 0;
      window.removeEventListener('deviceorientation', onDeviceOrientation, true);
      updateWheelVisual(0);
    }
    $('chk-gyro').checked = gyroEnabled;
    $('btn-motion').classList.toggle('active', gyroEnabled);
  }

  async function importFromCode(code) {
    const res = await fetch('/api/layouts/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Import failed');
    await fetchLayouts();
    selectLayout(data.layout);
    showToast(`Imported "${data.layout.name}"`);
  }

  async function init() {
    applyTheme(localStorage.getItem('mgp_theme') || 'emerald');
    const params = new URLSearchParams(location.search);
    $('pair-name').value = localStorage.getItem('mgp_deviceName') || guessDeviceName();
    $('pair-transport').value = params.get('transport') || localStorage.getItem('mgp_transport') || 'wifi';
    $('pair-pin').value = params.get('pin') || localStorage.getItem('mgp_pin') || '';
    pairingToken = params.get('token') || '';
    if (pairingToken) $('pair-token-note').classList.remove('hidden');

    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

    window.LayoutEditor.init({
      onRender: (draft, selectedId) => renderLayout(draft, selectedId),
      onSave: async (draft) => {
        const res = await fetch('/api/layouts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft),
        });
        const data = await res.json();
        if (!res.ok) return showToast(data.error || 'Save failed');
        await fetchLayouts();
        selectLayout(data.layout);
        showToast(`Saved "${data.layout.name}"`);
        window.LayoutEditor.exit();
      },
      onExit: () => { if (activeLayout) renderLayout(activeLayout); },
    });

    await fetchLayouts();

    const sharedCode = params.get('layoutCode');
    if (sharedCode) {
      try { await importFromCode(sharedCode); } catch (err) { showToast(err.message); }
    }

    document.querySelectorAll('.theme-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        localStorage.setItem('mgp_theme_override', '1');
        applyTheme(btn.dataset.theme);
      });
    });

    $('rng-stick-sens').addEventListener('input', (e) => {
      localStickSens = Number(e.target.value) || 1.0;
      $('stick-sens-val').textContent = localStickSens.toFixed(1);
    });
    $('rng-scale').addEventListener('input', (e) => {
      const sc = Number(e.target.value) || 1.0;
      document.documentElement.style.setProperty('--pad-scale', String(sc));
      $('scale-val').textContent = sc.toFixed(2);
    });

    $('btn-connect').addEventListener('click', connectWs);
    $('btn-menu').addEventListener('click', () => $('drawer').classList.remove('hidden'));
    $('btn-close-drawer').addEventListener('click', () => $('drawer').classList.add('hidden'));
    $('btn-reconnect').addEventListener('click', () => {
      $('drawer').classList.add('hidden');
      $('pair-modal').classList.remove('hidden');
    });

    $('btn-fullscreen').addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          if (screen.orientation && screen.orientation.lock) {
            await screen.orientation.lock('landscape').catch(() => {});
          }
        } else {
          await document.exitFullscreen();
        }
      } catch {
        showToast('Fullscreen unavailable on this browser');
      }
    });

    $('btn-edit').addEventListener('click', () => {
      if (!activeLayout) return;
      if (window.LayoutEditor.isActive()) window.LayoutEditor.exit();
      else window.LayoutEditor.enter(activeLayout);
    });

    $('btn-motion').addEventListener('click', () => toggleGyro(!gyroEnabled));
    $('chk-gyro').addEventListener('change', (e) => toggleGyro(e.target.checked));
    $('rng-gyro-sens').addEventListener('input', (e) => {
      gyroSensitivity = Number(e.target.value) || 1.6;
      $('gyro-sens-val').textContent = gyroSensitivity.toFixed(1);
    });
    $('rng-gyro-dz').addEventListener('input', (e) => {
      gyroDeadzoneDeg = Number(e.target.value) || 0;
      $('gyro-dz-val').textContent = String(gyroDeadzoneDeg);
    });
    $('chk-inv-gyro').addEventListener('change', (e) => { invertGyro = e.target.checked; });
    $('btn-gyro-zero').addEventListener('click', () => {
      gyroZero = rawTilt;
      showToast('Steering wheel recentered');
    });

    $('chk-haptics').addEventListener('change', (e) => { hapticsEnabled = e.target.checked; });
    $('chk-invert-ry').addEventListener('change', (e) => { invertRightY = e.target.checked; });

    $('chk-forward').addEventListener('change', (e) => {
      forwardingActive = e.target.checked;
      if (forwardingActive) {
        window.PhysicalGamepadForwarder.start(
          (st) => sendPacket(st),
          (found, name) => {
            const el = $('forward-status');
            el.className = `pill ${found ? 'ok' : ''}`;
            el.textContent = found ? `Forwarding: ${String(name).slice(0, 26)}` : 'No physical gamepad detected';
          }
        );
      } else {
        window.PhysicalGamepadForwarder.stop();
        $('forward-status').className = 'pill';
        $('forward-status').textContent = 'Forwarding disabled';
      }
    });

    $('btn-share-layout').addEventListener('click', async () => {
      if (!activeLayout) return;
      const res = await fetch(`/api/layouts/${encodeURIComponent(activeLayout.id)}/share`);
      const data = await res.json();
      if (!res.ok) return showToast(data.error || 'Could not generate link');
      try {
        await navigator.clipboard.writeText(data.shareUrl);
        showToast('Share link copied!');
      } catch {
        prompt('Copy layout share link:', data.shareUrl);
      }
    });

    $('btn-import-open').addEventListener('click', () => $('import-box').classList.toggle('hidden'));
    $('btn-import-do').addEventListener('click', async () => {
      const raw = $('import-code').value.trim();
      if (!raw) return;
      let code = raw;
      try {
        if (raw.includes('layoutCode=')) code = new URL(raw).searchParams.get('layoutCode') || raw;
      } catch { /* keep raw */ }
      try {
        await importFromCode(code);
        $('import-code').value = '';
        $('import-box').classList.add('hidden');
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  init();
})();
