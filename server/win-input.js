'use strict';

const fs = require('fs');
const { spawn } = require('child_process');
const { createNeutralState, buttonsMaskToObject, BUTTON_NAMES } = require('./protocol');

const VK_MAP = {
  A: 0x41, B: 0x42, C: 0x43, D: 0x44, E: 0x45, F: 0x46, G: 0x47,
  H: 0x48, I: 0x49, J: 0x4A, K: 0x4B, L: 0x4C, M: 0x4D, N: 0x4E,
  O: 0x4F, P: 0x50, Q: 0x51, R: 0x52, S: 0x53, T: 0x54, U: 0x55,
  V: 0x56, W: 0x57, X: 0x58, Y: 0x59, Z: 0x5A,
  '0': 0x30, '1': 0x31, '2': 0x32, '3': 0x33, '4': 0x34,
  '5': 0x35, '6': 0x36, '7': 0x37, '8': 0x38, '9': 0x39,
  SPACE: 0x20, ENTER: 0x0D, ESC: 0x1B, TAB: 0x09, BACKSPACE: 0x08,
  SHIFT: 0x10, CTRL: 0x11, ALT: 0x12,
  LEFT: 0x25, UP: 0x26, RIGHT: 0x27, DOWN: 0x28,
};

const EXTENDED_VKS = new Set([0x25, 0x26, 0x27, 0x28]);

function detectViGEmBus() {
  if (process.platform !== 'win32') {
    return { available: false, reason: 'ViGEmBus is Windows-only (Linux uses uinput).' };
  }
  const driverPaths = [
    'C:\\Windows\\System32\\drivers\\ViGEmBus.sys',
    'C:\\Program Files\\Nefarius Software Solutions\\ViGEm Bus Driver\\ViGEmBus.sys',
  ];
  const installed = driverPaths.some((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  });
  return {
    available: installed,
    reason: installed
      ? 'ViGEmBus driver detected. Built-in Hardware Scan-Code Keyboard & Mouse mode works immediately in GTA V and all DirectX games.'
      : 'ViGEmBus driver not detected. Built-in Hardware Scan-Code Keyboard & Mouse mode works with zero drivers in GTA V and all DirectX games.',
  };
}

/**
 * Hardware Scan-Code Win32 SendInput bridge for DirectX / RawInput games (GTA V, RDR2, etc.).
 * Uses MapVirtualKey(vk, 0) + KEYEVENTF_SCANCODE (0x0008) + KEYEVENTF_EXTENDEDKEY (0x0001)
 * plus mouse relative move and left/right button clicks (for shooter aim/fire).
 */
const PS_SENDINPUT_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinInput {
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }
  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk;
    public ushort wScan;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint dwFlags;
    public uint time;
    public IntPtr dwExtraInfo;
  }
  [DllImport("user32.dll", SetLastError = true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  [DllImport("user32.dll")]
  public static extern uint MapVirtualKey(uint uCode, uint uMapType);

  public static void SendKey(ushort vk, bool down, bool extended) {
    uint scan = MapVirtualKey(vk, 0);
    uint flags = 0x0008u; // KEYEVENTF_SCANCODE (required by GTA V / DirectX)
    if (extended) flags |= 0x0001u; // KEYEVENTF_EXTENDEDKEY
    if (!down) flags |= 0x0002u;    // KEYEVENTF_KEYUP
    INPUT[] inp = new INPUT[1];
    inp[0].type = 1; // INPUT_KEYBOARD
    inp[0].U.ki.wVk = 0;
    inp[0].U.ki.wScan = (ushort)scan;
    inp[0].U.ki.dwFlags = flags;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void MoveMouse(int dx, int dy) {
    INPUT[] inp = new INPUT[1];
    inp[0].type = 0; // INPUT_MOUSE
    inp[0].U.mi.dx = dx;
    inp[0].U.mi.dy = dy;
    inp[0].U.mi.dwFlags = 0x0001u; // MOUSEEVENTF_MOVE
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }

  public static void MouseButton(int btn, bool down) {
    uint flags = btn == 0
      ? (down ? 0x0002u : 0x0004u)  // LEFTDOWN / LEFTUP
      : (down ? 0x0008u : 0x0010u); // RIGHTDOWN / RIGHTUP
    INPUT[] inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].U.mi.dwFlags = flags;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }
}
"@
[Console]::Out.WriteLine("READY")
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Split(' ')
  if ($parts[0] -eq 'K' -and $parts.Length -eq 4) {
    [WinInput]::SendKey([uint16]$parts[1], $parts[2] -eq '1', $parts[3] -eq '1')
  } elseif ($parts[0] -eq 'M' -and $parts.Length -eq 3) {
    [WinInput]::MoveMouse([int]$parts[1], [int]$parts[2])
  } elseif ($parts[0] -eq 'B' -and $parts.Length -eq 3) {
    [WinInput]::MouseButton([int]$parts[1], $parts[2] -eq '1')
  } elseif ($parts[0] -eq 'Q') {
    break
  }
}
`;

class InputEngine {
  constructor() {
    this.mode = 'monitor';
    this.vigem = detectViGEmBus();
    this.slots = [1, 2, 3, 4].map((slot) => ({
      slot,
      connected: false,
      clientId: null,
      deviceName: null,
      transport: null,
      remoteAddress: null,
      latencyMs: null,
      packetsPerSec: 0,
      packetsThisWindow: 0,
      state: { ...createNeutralState(), buttonsMap: buttonsMaskToObject(0) },
      activeKeys: new Set(),
      mouseLeftDown: false,
      mouseRightDown: false,
      mouseRemX: 0,
      mouseRemY: 0,
      lastUpdated: 0,
    }));
    this.psProc = null;
    this.psReady = false;
    this.psError = null;
    this.totalPackets = 0;
  }

  setMode(mode) {
    if (!['monitor', 'keyboard', 'vigem'].includes(mode)) mode = 'monitor';
    this.releaseAllKeys();
    this.mode = mode;

    if (mode === 'keyboard' && process.platform === 'win32') {
      this._ensureKeyboardHelper();
    } else {
      this._stopKeyboardHelper();
    }
    return this.getStatus();
  }

  _ensureKeyboardHelper() {
    if (this.psProc) return;
    this.psError = null;
    try {
      const encoded = Buffer.from(PS_SENDINPUT_SCRIPT, 'utf16le').toString('base64');
      this.psProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.psProc.stdout.on('data', (d) => {
        if (String(d).includes('READY')) this.psReady = true;
      });
      this.psProc.stderr.on('data', (d) => {
        const text = String(d).trim();
        if (!text || text.startsWith('#< CLIXML') || text.includes('<Objs Version=')) return;
        this.psError = text.slice(0, 200);
      });
      this.psProc.on('exit', () => {
        this.psProc = null;
        this.psReady = false;
      });
    } catch (err) {
      this.psError = err.message;
      this.psProc = null;
      this.psReady = false;
    }
  }

  _stopKeyboardHelper() {
    if (!this.psProc) return;
    try {
      this.psProc.stdin.write('Q\n');
      this.psProc.kill();
    } catch { /* ignore */ }
    this.psProc = null;
    this.psReady = false;
  }

  allocateSlot(client) {
    const free = this.slots.find((s) => !s.connected);
    if (!free) return null;
    free.connected = true;
    free.clientId = client.id;
    free.deviceName = client.deviceName || `Controller P${free.slot}`;
    free.transport = client.transport || 'wifi';
    free.remoteAddress = client.remoteAddress || '';
    free.latencyMs = null;
    free.packetsPerSec = 0;
    free.packetsThisWindow = 0;
    free.mouseLeftDown = false;
    free.mouseRightDown = false;
    free.mouseRemX = 0;
    free.mouseRemY = 0;
    free.state = { ...createNeutralState(), buttonsMap: buttonsMaskToObject(0) };
    free.lastUpdated = Date.now();
    return free.slot;
  }

  releaseSlot(slotNum) {
    const slot = this.slots.find((s) => s.slot === slotNum);
    if (!slot) return;
    this._releaseSlotKeys(slot);
    slot.connected = false;
    slot.clientId = null;
    slot.deviceName = null;
    slot.transport = null;
    slot.remoteAddress = null;
    slot.latencyMs = null;
    slot.packetsPerSec = 0;
    slot.packetsThisWindow = 0;
    slot.state = { ...createNeutralState(), buttonsMap: buttonsMaskToObject(0) };
  }

  updateLatency(slotNum, rttMs) {
    const slot = this.slots.find((s) => s.slot === slotNum);
    if (slot) slot.latencyMs = Math.round(rttMs * 10) / 10;
  }

  applyState(slotNum, state, mapping, config) {
    const slot = this.slots.find((s) => s.slot === slotNum);
    if (!slot) return null;

    slot.state = state;
    slot.lastUpdated = Date.now();
    slot.packetsThisWindow++;
    this.totalPackets++;

    if (this.mode === 'keyboard' && this.psReady && this.psProc && mapping && mapping.keys) {
      this._emitKeyboardDiff(slot, state, mapping.keys, config);
    }
    return slot;
  }

  _emitKeyboardDiff(slot, state, keys, config) {
    const desiredKeys = new Set();
    const bm = state.buttonsMap || buttonsMaskToObject(state.buttons);
    const dead = 0.15;
    const trThreshold = Number(config?.triggerThreshold) || 0.35;

    for (const name of BUTTON_NAMES) {
      if (bm[name] && keys[name]) desiredKeys.add(keys[name]);
    }

    if (config?.triggersToMouse) {
      const wantLeft = state.rt > trThreshold;
      const wantRight = state.lt > trThreshold;
      if (wantLeft !== slot.mouseLeftDown) {
        this._sendRaw(`B 0 ${wantLeft ? 1 : 0}\n`);
        slot.mouseLeftDown = wantLeft;
      }
      if (wantRight !== slot.mouseRightDown) {
        this._sendRaw(`B 1 ${wantRight ? 1 : 0}\n`);
        slot.mouseRightDown = wantRight;
      }
    } else {
      if (state.lt > trThreshold && keys.LT) desiredKeys.add(keys.LT);
      if (state.rt > trThreshold && keys.RT) desiredKeys.add(keys.RT);
    }

    // Left stick (or gyro steering wheel when motion active)
    const steerX = state.motionActive ? state.gyroRoll : state.lx;
    if (steerX < -dead && keys.LSTICK_LEFT) desiredKeys.add(keys.LSTICK_LEFT);
    if (steerX > dead && keys.LSTICK_RIGHT) desiredKeys.add(keys.LSTICK_RIGHT);
    if (state.ly < -dead && keys.LSTICK_UP) desiredKeys.add(keys.LSTICK_UP);
    if (state.ly > dead && keys.LSTICK_DOWN) desiredKeys.add(keys.LSTICK_DOWN);

    // Right stick: smooth mouse look with fractional sub-pixel accumulator OR digital keys
    if (config?.stickToMouse) {
      const sens = Number(config.mouseSensitivity) || 12;
      slot.mouseRemX += Math.abs(state.rx) > 0.05 ? state.rx * sens : 0;
      slot.mouseRemY += Math.abs(state.ry) > 0.05 ? state.ry * sens : 0;
      const dx = Math.trunc(slot.mouseRemX);
      const dy = Math.trunc(slot.mouseRemY);
      slot.mouseRemX -= dx;
      slot.mouseRemY -= dy;
      if (dx !== 0 || dy !== 0) this._sendRaw(`M ${dx} ${dy}\n`);
    } else {
      if (state.rx < -dead && keys.RSTICK_LEFT) desiredKeys.add(keys.RSTICK_LEFT);
      if (state.rx > dead && keys.RSTICK_RIGHT) desiredKeys.add(keys.RSTICK_RIGHT);
      if (state.ry < -dead && keys.RSTICK_UP) desiredKeys.add(keys.RSTICK_UP);
      if (state.ry > dead && keys.RSTICK_DOWN) desiredKeys.add(keys.RSTICK_DOWN);
    }

    // Release keys no longer held
    for (const key of slot.activeKeys) {
      if (!desiredKeys.has(key)) {
        const vk = VK_MAP[key];
        if (vk) this._sendRaw(`K ${vk} 0 ${EXTENDED_VKS.has(vk) ? 1 : 0}\n`);
        slot.activeKeys.delete(key);
      }
    }
    // Press newly held keys with hardware scan codes
    for (const key of desiredKeys) {
      if (!slot.activeKeys.has(key)) {
        const vk = VK_MAP[key];
        if (vk) this._sendRaw(`K ${vk} 1 ${EXTENDED_VKS.has(vk) ? 1 : 0}\n`);
        slot.activeKeys.add(key);
      }
    }
  }

  _sendRaw(line) {
    if (!this.psProc || !this.psProc.stdin || this.psProc.stdin.destroyed) return;
    try {
      this.psProc.stdin.write(line);
    } catch { /* ignore pipe error */ }
  }

  _releaseSlotKeys(slot) {
    for (const key of slot.activeKeys) {
      const vk = VK_MAP[key];
      if (vk) this._sendRaw(`K ${vk} 0 ${EXTENDED_VKS.has(vk) ? 1 : 0}\n`);
    }
    slot.activeKeys.clear();
    if (slot.mouseLeftDown) {
      this._sendRaw('B 0 0\n');
      slot.mouseLeftDown = false;
    }
    if (slot.mouseRightDown) {
      this._sendRaw('B 1 0\n');
      slot.mouseRightDown = false;
    }
  }

  releaseAllKeys() {
    for (const slot of this.slots) this._releaseSlotKeys(slot);
  }

  rollMetricsWindow() {
    for (const slot of this.slots) {
      slot.packetsPerSec = slot.packetsThisWindow;
      slot.packetsThisWindow = 0;
    }
  }

  getStatus() {
    return {
      mode: this.mode,
      platform: process.platform,
      keyboardReady: this.psReady,
      keyboardError: this.psError,
      scanCodeMode: true,
      vigem: this.vigem,
      totalPackets: this.totalPackets,
    };
  }

  getSnapshot() {
    return this.slots.map((s) => ({
      slot: s.slot,
      connected: s.connected,
      deviceName: s.deviceName,
      transport: s.transport,
      remoteAddress: s.remoteAddress,
      latencyMs: s.latencyMs,
      packetsPerSec: s.packetsPerSec,
      state: s.state,
      activeKeys: Array.from(s.activeKeys),
      lastUpdated: s.lastUpdated,
    }));
  }

  shutdown() {
    this.releaseAllKeys();
    this._stopKeyboardHelper();
  }
}

module.exports = {
  InputEngine,
  detectViGEmBus,
  VK_MAP,
  EXTENDED_VKS,
};
