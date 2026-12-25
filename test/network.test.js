'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyInterfaceName, buildConnectionUrls } = require('../server/network');

test('classifies Wi-Fi, Bluetooth PAN, USB, and Ethernet interface names', () => {
  assert.equal(classifyInterfaceName('Wi-Fi', '192.168.1.10'), 'wifi');
  assert.equal(classifyInterfaceName('wlan0', '192.168.1.10'), 'wifi');
  assert.equal(classifyInterfaceName('Bluetooth Network Connection', '192.168.44.1'), 'bluetooth');
  assert.equal(classifyInterfaceName('bnep0', '172.20.10.1'), 'bluetooth');
  assert.equal(classifyInterfaceName('Remote NDIS Compatible Device', '192.168.42.5'), 'usb');
  assert.equal(classifyInterfaceName('Ethernet', '10.0.0.5'), 'ethernet');
});

test('buildConnectionUrls returns Wi-Fi, Bluetooth, and USB URLs with secure token', () => {
  const info = buildConnectionUrls({
    port: 37890,
    protocol: 'http',
    pairingToken: 'tok123',
    includeToken: true,
  });
  assert.ok(info.wifi.url.includes('/controller?transport=wifi&token=tok123'));
  assert.ok(info.bluetooth.url.includes('/controller?transport=bluetooth&token=tok123'));
  assert.ok(info.usb.url.includes('127.0.0.1:37890/controller?transport=usb&token=tok123'));
});
