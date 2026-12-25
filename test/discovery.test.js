'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('dgram');
const { DiscoveryServer, DISCOVERY_PORT, DISCOVERY_MAGIC } = require('../server/discovery');

test('DiscoveryServer replies to UDP discovery probe with PC beacon JSON', async () => {
  const testPort = 39891;
  const srv = new DiscoveryServer(() => ({
    host: 'TEST-LAPTOP',
    port: 37890,
    version: '2.0.0',
    requirePin: false,
    network: { wifi: { address: '192.168.1.42' } },
    controllerUrl: 'http://192.168.1.42:37890/controller?transport=wifi&token=abc',
    bluetoothUrl: 'http://192.168.1.42:37890/controller?transport=bluetooth&token=abc',
    usbUrl: 'http://127.0.0.1:37890/controller?transport=usb&token=abc',
  }), testPort);
  srv.start();
  await new Promise((r) => setTimeout(r, 100));

  try {
    const reply = await new Promise((resolve, reject) => {
      const cli = dgram.createSocket('udp4');
      const timeout = setTimeout(() => {
        cli.close();
        reject(new Error('Discovery reply timed out'));
      }, 2500);

      cli.on('message', (msg) => {
        clearTimeout(timeout);
        cli.close();
        resolve(JSON.parse(msg.toString('utf8')));
      });

      cli.bind(0, '127.0.0.1', () => {
        const probe = Buffer.from(DISCOVERY_MAGIC, 'utf8');
        cli.send(probe, testPort, '127.0.0.1');
      });
    });

    assert.equal(reply.app, 'My Game Pad');
    assert.equal(reply.name, 'TEST-LAPTOP');
    assert.equal(reply.ip, '192.168.1.42');
    assert.equal(reply.port, 37890);
    assert.ok(reply.url.includes('token=abc'));
  } finally {
    srv.stop();
  }
});
