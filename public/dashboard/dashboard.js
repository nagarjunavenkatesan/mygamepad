'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  let ws = null;
  let selectedSlot = 1;
  let activeMode = 'wifi';
  let lastInfo = null;
  let lastSlots = [];

  const hzHistory = new Array(60).fill(0);
  const rttHistory = new Array(60).fill(0);

  const BUTTON_IDS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'BACK', 'START', 'GUIDE', 'UP', 'DOWN', 'LEFT', 'RIGHT'];

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function applyTheme(theme) {
    const t = ['emerald', 'crimson', 'gold'].includes(theme) ? theme : 'emerald';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('mgp_theme', t);
    document.querySelectorAll('.theme-dot').forEach((d) => {
      d.classList.toggle('active', d.dataset.theme === t);
    });
  }

  function renderConnectionMode() {
    if (!lastInfo || !lastInfo.network) return;
    const net = lastInfo.network;
    const modeInfo = net[activeMode] || net.wifi;

    document.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === activeMode);
    });

    $('net-badge').textContent = activeMode === 'bluetooth' ? 'Bluetooth' : (activeMode === 'usb' ? 'USB' : 'Wi-Fi');
    $('topo-label').textContent = activeMode === 'bluetooth' ? 'BT-SEC' : (activeMode === 'usb' ? 'USB-SEC' : 'WIFI-SEC');
    $('connect-url').textContent = modeInfo.url;
    $('qr-img').src = `/api/qr?mode=${encodeURIComponent(activeMode)}&v=${encodeURIComponent(lastInfo.security?.tokenPreview || '')}`;

    if (activeMode === 'bluetooth') {
      $('mode-hint').textContent = net.bluetooth.hint;
    } else if (activeMode === 'usb') {
      $('mode-hint').innerHTML = 'Enable USB Debugging on your phone, run <code>npm run usb</code>, then open the URL above.';
    } else {
      $('mode-hint').textContent = `Interface: ${net.wifi.interfaceName} (${net.wifi.address}). Keep phone & laptop on the same Wi-Fi and scan the QR code.`;
    }
  }

  function renderInfo(info) {
    if (!info) return;
    lastInfo = info;
    applyTheme(info.theme);

    $('host-sub').textContent = `${info.host} • Port ${info.port} • ${info.connectedControllers}/${info.maxPlayers} connected • ${info.protocol.toUpperCase()}`;
    $('driver-pill').textContent = String(info.driver.mode).toUpperCase();

    // Security badges
    const sec = info.security || {};
    $('sec-pin-mode').textContent = info.requirePin ? 'HMAC ON' : 'Open LAN';
    $('sec-token-prev').textContent = sec.qrTokenAuth ? (sec.tokenPreview || '—') : 'Disabled';
    $('sec-tls').textContent = sec.tlsActive ? 'HTTPS/WSS' : 'LAN HMAC';
    $('sec-locked').textContent = String(sec.rateLimitLockedIps || 0);

    $('chk-pin').checked = Boolean(info.requirePin);
    if (document.activeElement !== $('inp-pin')) $('inp-pin').value = info.pin || '4821';
    $('chk-private').checked = Boolean(sec.privateNetworkOnly);
    $('chk-qr-token').checked = Boolean(sec.qrTokenAuth);

    // Sensitivity & driver settings
    $('sel-driver').value = info.driver.mode;
    $('rng-ls-sens').value = info.leftStickSensitivity ?? 1;
    $('ls-sens-val').textContent = Number(info.leftStickSensitivity ?? 1).toFixed(2);
    $('rng-rs-sens').value = info.rightStickSensitivity ?? 1;
    $('rs-sens-val').textContent = Number(info.rightStickSensitivity ?? 1).toFixed(2);
    $('rng-dz').value = info.deadzone ?? 0.08;
    $('dz-val').textContent = Number(info.deadzone ?? 0.08).toFixed(2);
    $('rng-tr').value = info.triggerThreshold ?? 0.35;
    $('tr-val').textContent = Number(info.triggerThreshold ?? 0.35).toFixed(2);
    $('rng-gyro-sens').value = info.gyroSensitivity ?? 1.6;
    $('gyro-sens-val').textContent = Number(info.gyroSensitivity ?? 1.6).toFixed(1);
    $('rng-gyro-dz').value = info.gyroDeadzone ?? 2;
    $('gyro-dz-val').textContent = String(info.gyroDeadzone ?? 2);
    $('sel-curve').value = info.responseCurve || 'linear';
    $('sel-hz').value = String(info.pollingHz || 125);
    $('chk-inv-gyro').checked = Boolean(info.invertGyro);
    $('chk-mouse').checked = Boolean(info.stickToMouse);
    $('chk-tr-mouse').checked = Boolean(info.triggersToMouse);
    $('rng-mouse-sens').value = info.mouseSensitivity ?? 14;
    $('mouse-sens-val').textContent = String(info.mouseSensitivity ?? 14);

    const drv = info.driver;
    if (drv.mode === 'vigem') {
      $('driver-note').innerHTML = drv.vigemReady
        ? '<strong>Real Xbox 360 Controller (XInput) ACTIVE!</strong> GTA V, Forza, RDR2, Steam &amp; Epic detect your phone as a genuine wired Xbox 360 gamepad.'
        : `Xbox 360 ViGEmBus status: ${escapeHtml(drv.vigemError || drv.vigem.reason)}`;
    } else if (drv.mode === 'keyboard') {
      $('driver-note').innerHTML = drv.keyboardReady
        ? '<strong>Hardware Scan-Code SendInput active.</strong> Works directly in GTA V, RDR2, and DirectX games (LS=WASD, RS=Mouse Look, LT/RT=Aim/Shoot).'
        : `Initializing Hardware Scan-Code bridge… ${drv.keyboardError ? escapeHtml(drv.keyboardError) : ''}`;
    } else {
      $('driver-note').textContent = 'Monitor mode displays live inputs safely. Switch to Xbox 360 Controller (ViGEmBus) to play GTA V.';
    }

    renderConnectionMode();
  }

  function renderSlots(slots) {
    lastSlots = slots || [];
    const grid = $('slots-grid');
    grid.innerHTML = '';

    for (const s of lastSlots) {
      const card = document.createElement('div');
      card.className = `slot-card ${s.connected ? 'connected' : ''} ${s.slot === selectedSlot ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="slot-top">
          <strong>Player ${s.slot}${s.connected ? ` • ${escapeHtml(s.deviceName)}` : ''}</strong>
          <span class="pill ${s.connected ? 'ok' : ''}">${s.connected ? escapeHtml((s.transport || 'wifi').toUpperCase()) : 'Empty'}</span>
        </div>
        <div class="slot-metrics">
          <span>RTT: ${s.latencyMs !== null ? `${s.latencyMs} ms` : '—'}</span>
          <span>Rate: ${s.packetsPerSec || 0} Hz</span>
          <span>${s.connected ? escapeHtml(s.remoteAddress || '') : 'Waiting…'}</span>
        </div>
        ${s.connected ? `
        <div class="slot-actions">
          <button class="btn btn-sm btn-rumble">Rumble</button>
          <button class="btn btn-danger btn-sm btn-kick">Disconnect</button>
        </div>` : ''}
      `;
      card.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selectedSlot = s.slot;
        renderSlots(lastSlots);
        renderVisualizer(lastSlots);
      });
      const rBtn = card.querySelector('.btn-rumble');
      if (rBtn) rBtn.addEventListener('click', () => sendWs({ type: 'rumble_test', slot: s.slot }));
      const kBtn = card.querySelector('.btn-kick');
      if (kBtn) kBtn.addEventListener('click', () => sendWs({ type: 'kick', slot: s.slot }));
      grid.appendChild(card);
    }
  }

  function drawChart(hz, rtt) {
    hzHistory.shift();
    hzHistory.push(Number(hz) || 0);
    rttHistory.shift();
    rttHistory.push(Number(rtt) || 0);

    $('graph-readout').textContent = `${hz || 0} Hz • ${rtt !== null ? `${rtt} ms` : '— ms'}`;

    const canvas = $('telemetry-chart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue('--accent-bright').trim() || '#34d399';
    const accent2 = style.getPropertyValue('--accent-2').trim() || '#f59e0b';

    // Grid lines
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    for (let y = 18; y < h; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const drawSeries = (arr, maxVal, color, fillAlpha) => {
      ctx.beginPath();
      arr.forEach((v, i) => {
        const x = (i / (arr.length - 1)) * w;
        const y = h - 4 - Math.min(1, v / maxVal) * (h - 10);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = fillAlpha;
      ctx.fill();
    };

    drawSeries(hzHistory, 200, accent, 'rgba(52,211,153,0.14)');
    drawSeries(rttHistory, 80, accent2, 'rgba(245,158,11,0.12)');
  }

  function renderVisualizer(slots) {
    const slot = (slots || []).find((s) => s.slot === selectedSlot) || slots?.[0];
    $('viz-slot-label').textContent = `Player ${selectedSlot}`;
    if (!slot || !slot.state) return;

    const st = slot.state;
    const bm = st.buttonsMap || {};
    for (const name of BUTTON_IDS) {
      const el = $(`v-${name}`);
      if (el) el.classList.toggle('on', Boolean(bm[name]));
    }

    $('v-lt-box').classList.toggle('on', st.lt > 0.15);
    $('v-rt-box').classList.toggle('on', st.rt > 0.15);

    const lsDot = $('v-ls-dot');
    lsDot.setAttribute('cx', (145 + (st.lx || 0) * 20).toFixed(1));
    lsDot.setAttribute('cy', (138 + (st.ly || 0) * 20).toFixed(1));
    lsDot.classList.toggle('on', Boolean(bm.LS) || Math.hypot(st.lx || 0, st.ly || 0) > 0.15);

    const rsDot = $('v-rs-dot');
    rsDot.setAttribute('cx', (348 + (st.rx || 0) * 19).toFixed(1));
    rsDot.setAttribute('cy', (204 + (st.ry || 0) * 19).toFixed(1));
    rsDot.classList.toggle('on', Boolean(bm.RS) || Math.hypot(st.rx || 0, st.ry || 0) > 0.15);

    $('lt-val').textContent = `${Math.round((st.lt || 0) * 100)}%`;
    $('rt-val').textContent = `${Math.round((st.rt || 0) * 100)}%`;
    $('lt-bar').style.width = `${Math.round((st.lt || 0) * 100)}%`;
    $('rt-bar').style.width = `${Math.round((st.rt || 0) * 100)}%`;

    $('ls-val').textContent = `${(st.lx || 0).toFixed(2)}, ${(st.ly || 0).toFixed(2)}`;
    $('rs-val').textContent = `${(st.rx || 0).toFixed(2)}, ${(st.ry || 0).toFixed(2)}`;

    const rollDeg = Math.round((st.gyroRoll || 0) * 90);
    $('gyro-val').textContent = `${rollDeg}°`;
    $('gyro-bar').style.width = `${Math.round(((st.gyroRoll || 0) + 1) * 50)}%`;

    const badge = $('viz-badges');
    if (st.physicalForwarded) {
      badge.className = 'pill ok';
      badge.textContent = 'Physical Forwarded';
    } else if (st.motionActive) {
      badge.className = 'pill warn';
      badge.textContent = 'Gyro Active';
    } else if (slot.connected) {
      badge.className = 'pill accent';
      badge.textContent = 'Live';
    } else {
      badge.className = 'pill';
      badge.textContent = 'Idle';
    }

    const keysEl = $('active-keys');
    const keys = slot.activeKeys || [];
    keysEl.innerHTML = keys.length
      ? keys.map((k) => `<span class="key-chip">${escapeHtml(k)}</span>`).join('')
      : '<span style="font-size:12px;color:var(--text-muted);">None</span>';

    drawChart(slot.packetsPerSec || 0, slot.latencyMs);
  }

  function appendEvent(entry, prepend = true) {
    const log = $('event-log');
    const div = document.createElement('div');
    div.className = `event-item ${entry.kind || 'info'}`;
    const time = entry.ts ? new Date(entry.ts).toLocaleTimeString() : '';
    div.textContent = `[${time}] ${entry.message}`;
    if (prepend) log.prepend(div);
    else log.appendChild(div);
    while (log.children.length > 45) log.lastChild.remove();
  }

  function sendWs(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }

  function connectWs() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.onopen = () => {
      $('status-pill').className = 'pill ok';
      $('status-text').textContent = 'Secure';
      sendWs({ type: 'hello', role: 'dashboard' });
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'snapshot') {
        renderInfo(msg.info);
        renderSlots(msg.slots);
        renderVisualizer(msg.slots);
        $('event-log').innerHTML = '';
        (msg.events || []).forEach((e) => appendEvent(e, false));
      } else if (msg.type === 'telemetry') {
        $('pkt-pill').textContent = `${msg.totalPackets || 0} pkts`;
        renderSlots(msg.slots);
        renderVisualizer(msg.slots);
      } else if (msg.type === 'event') {
        appendEvent(msg.entry, true);
      }
    };
    ws.onclose = () => {
      $('status-pill').className = 'pill danger';
      $('status-text').textContent = 'Reconnecting…';
      setTimeout(connectWs, 1500);
    };
  }

  async function loadMappings() {
    const res = await fetch('/api/mappings');
    const data = await res.json();
    const sel = $('sel-mapping');
    sel.innerHTML = '';
    for (const m of data.mappings || []) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      if (m.id === data.activeId) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  async function patchConfig(partial) {
    const res = await fetch('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    const data = await res.json();
    if (!res.ok) return showToast(data.error || 'Failed to save settings');
    showToast('Settings saved & synced');
  }

  async function init() {
    applyTheme(localStorage.getItem('mgp_theme') || 'emerald');
    await loadMappings();
    connectWs();

    document.querySelectorAll('.theme-dot').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.theme);
        patchConfig({ theme: btn.dataset.theme });
      });
    });

    document.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMode = btn.dataset.mode;
        renderConnectionMode();
      });
    });

    $('btn-copy-url').addEventListener('click', async () => {
      const url = $('connect-url').textContent;
      if (!url || url === '—') return;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(url);
        } else {
          const ta = document.createElement('textarea');
          ta.value = url;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        showToast(`${activeMode.toUpperCase()} pairing URL copied!`);
      } catch {
        prompt('Copy pairing URL:', url);
      }
    });

    $('chk-pin').addEventListener('change', (e) => patchConfig({ requirePin: e.target.checked }));
    $('btn-save-pin').addEventListener('click', () => patchConfig({ pin: $('inp-pin').value.trim(), requirePin: true }));
    $('chk-private').addEventListener('change', (e) => patchConfig({ privateNetworkOnly: e.target.checked }));
    $('chk-qr-token').addEventListener('change', (e) => patchConfig({ qrTokenAuth: e.target.checked }));

    $('btn-rotate-token').addEventListener('click', async () => {
      const res = await fetch('/api/security/rotate-token', { method: 'POST' });
      if (res.ok) showToast('Pairing token rotated! Re-scan QR code.');
    });

    const bindSlider = (id, labelId, decimals = 2) => {
      $(id).addEventListener('input', (e) => {
        $(labelId).textContent = decimals === 0 ? String(e.target.value) : Number(e.target.value).toFixed(decimals);
      });
    };
    bindSlider('rng-ls-sens', 'ls-sens-val', 2);
    bindSlider('rng-rs-sens', 'rs-sens-val', 2);
    bindSlider('rng-dz', 'dz-val', 2);
    bindSlider('rng-tr', 'tr-val', 2);
    bindSlider('rng-gyro-sens', 'gyro-sens-val', 1);
    bindSlider('rng-gyro-dz', 'gyro-dz-val', 0);
    bindSlider('rng-mouse-sens', 'mouse-sens-val', 0);

    $('btn-save-config').addEventListener('click', () => {
      patchConfig({
        driverMode: $('sel-driver').value,
        activeMappingId: $('sel-mapping').value,
        leftStickSensitivity: Number($('rng-ls-sens').value),
        rightStickSensitivity: Number($('rng-rs-sens').value),
        deadzone: Number($('rng-dz').value),
        triggerThreshold: Number($('rng-tr').value),
        gyroSensitivity: Number($('rng-gyro-sens').value),
        gyroDeadzone: Number($('rng-gyro-dz').value),
        responseCurve: $('sel-curve').value,
        pollingHz: Number($('sel-hz').value),
        invertGyro: $('chk-inv-gyro').checked,
        stickToMouse: $('chk-mouse').checked,
        triggersToMouse: $('chk-tr-mouse').checked,
        mouseSensitivity: Number($('rng-mouse-sens').value),
      });
    });

    $('btn-preset-gtav').addEventListener('click', () => patchConfig({
      driverMode: lastInfo?.driver?.vigem?.available ? 'vigem' : 'keyboard',
      activeMappingId: 'wasd-gaming',
      stickToMouse: true,
      triggersToMouse: true,
      mouseSensitivity: 14,
      deadzone: 0.08,
    }));
    $('btn-preset-race').addEventListener('click', () => patchConfig({
      driverMode: 'keyboard',
      activeMappingId: 'racing-arrows',
      stickToMouse: false,
      triggersToMouse: false,
      deadzone: 0.08,
    }));
    $('btn-preset-retro').addEventListener('click', () => patchConfig({
      driverMode: 'keyboard',
      activeMappingId: 'retro-emu',
      stickToMouse: false,
      triggersToMouse: false,
      deadzone: 0.1,
    }));

    $('btn-rumble-all').addEventListener('click', () => sendWs({ type: 'rumble_test', slot: 0 }));
  }

  init();
})();
