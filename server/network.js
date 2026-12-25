'use strict';

const os = require('os');

function classifyInterfaceName(name, address) {
  const n = String(name || '').toLowerCase();
  if (/bluetooth|bnep|bt\b|pan\b/.test(n)) return 'bluetooth';
  if (/wi-?fi|wlan|wireless|airport|ath|ra\d/.test(n)) return 'wifi';
  if (/r?ndis|remote ndis|usb|adb|tether|apple mobile|ncm/.test(n)) return 'usb';
  if (/ethernet|eth\d|en\d|lan/.test(n)) return 'ethernet';
  if (address === '127.0.0.1') return 'loopback';
  return 'wifi';
}

function discoverNetworkInterfaces() {
  const raw = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(raw)) {
    for (const addr of addrs || []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      // Skip virtual Hyper-V / WSL / Docker internal ranges unless nothing else exists
      const isVirtual = /vethernet|wsl|docker|virtualbox|vmware|loopback/i.test(name);
      const kind = classifyInterfaceName(name, addr.address);
      list.push({ name, address: addr.address, kind, isVirtual });
    }
  }
  return list;
}

function buildConnectionUrls({ port, protocol, pairingToken, includeToken }) {
  const interfaces = discoverNetworkInterfaces();
  const physical = interfaces.filter((i) => !i.isVirtual);
  const pool = physical.length > 0 ? physical : interfaces;

  const wifiIf = pool.find((i) => i.kind === 'wifi') || pool.find((i) => i.kind === 'ethernet') || pool[0];
  const btIf = interfaces.find((i) => i.kind === 'bluetooth') || null;
  const usbIf = interfaces.find((i) => i.kind === 'usb') || null;

  const suffix = includeToken && pairingToken
    ? `&token=${encodeURIComponent(pairingToken)}`
    : '';

  const wifiIp = wifiIf ? wifiIf.address : '127.0.0.1';
  const wifiUrl = `${protocol}://${wifiIp}:${port}/controller?transport=wifi${suffix}`;

  const bluetoothIp = btIf ? btIf.address : wifiIp;
  const bluetoothUrl = `${protocol}://${bluetoothIp}:${port}/controller?transport=bluetooth${suffix}`;

  const usbUrl = `${protocol}://127.0.0.1:${port}/controller?transport=usb${suffix}`;

  return {
    interfaces,
    wifi: {
      detected: Boolean(wifiIf),
      interfaceName: wifiIf ? wifiIf.name : 'Loopback',
      address: wifiIp,
      url: wifiUrl,
    },
    bluetooth: {
      detected: Boolean(btIf),
      interfaceName: btIf ? btIf.name : null,
      address: bluetoothIp,
      url: bluetoothUrl,
      hint: btIf
        ? `Bluetooth PAN active on ${btIf.name} (${btIf.address}). Scan QR or open URL on phone.`
        : 'Pair phone & PC via Bluetooth, enable Bluetooth Tethering / Join PAN, then refresh.',
    },
    usb: {
      detected: Boolean(usbIf),
      interfaceName: usbIf ? usbIf.name : null,
      address: '127.0.0.1',
      url: usbUrl,
      hint: 'Enable USB Debugging on Android and run "npm run usb" for wired tunnel.',
    },
  };
}

module.exports = {
  classifyInterfaceName,
  discoverNetworkInterfaces,
  buildConnectionUrls,
};
