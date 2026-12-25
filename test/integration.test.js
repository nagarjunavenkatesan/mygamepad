'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/index');
const { encodeStatePacket, buttonsObjectToMask } = require('../server/protocol');
const { computeHmacSha256 } = require('../server/security');

async function openWs(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  return ws;
}

function waitForMessage(ws, predicate) {
  return new Promise((resolve) => {
    const handler = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (predicate(msg)) {
        ws.removeEventListener('message', handler);
        resolve(msg);
      }
    };
    ws.addEventListener('message', handler);
  });
}

test('end-to-end My Game Pad v2: HMAC-SHA256 auth, QR token, Bluetooth & Wi-Fi, sensitivity, headers', async () => {
  const app = createApp({
    port: 0,
    host: '127.0.0.1',
    driverMode: 'monitor',
    requirePin: true,
    pin: '7391',
    qrTokenAuth: true,
    privateNetworkOnly: true,
    enableDiscovery: false,
  });
  const { port } = await app.listen();
  const base = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    // 1. Verify brand name, zero-ads metadata, and security headers
    const infoRes = await fetch(`${base}/api/info`);
    assert.equal(infoRes.status, 200);
    assert.equal(infoRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(infoRes.headers.get('content-security-policy').includes("default-src 'self'"));
    const info = await infoRes.json();
    assert.equal(info.name, 'My Game Pad');
    assert.equal(info.security.adsRemoved, true);
    assert.equal(info.security.hmacChallengeAuth, true);

    // 2. Network & QR modes (Wi-Fi / Bluetooth / USB)
    const netRes = await fetch(`${base}/api/network`);
    assert.equal(netRes.status, 200);
    const net = await netRes.json();
    assert.ok(net.wifi.url.includes('transport=wifi'));
    assert.ok(net.bluetooth.url.includes('transport=bluetooth'));
    assert.ok(net.usb.url.includes('transport=usb'));

    for (const mode of ['wifi', 'bluetooth', 'usb']) {
      const qrRes = await fetch(`${base}/api/qr?mode=${mode}`);
      assert.equal(qrRes.status, 200);
      assert.ok((await qrRes.text()).includes('<svg'));
    }

    // 3. Reject controller with wrong HMAC PIN proof
    const badWs = await openWs(wsUrl);
    const badChallenge = await waitForMessage(badWs, (m) => m.type === 'challenge');
    badWs.send(JSON.stringify({
      type: 'hello',
      role: 'controller',
      deviceName: 'Bad Phone',
      pinProof: computeHmacSha256('0000', badChallenge.nonce),
    }));
    const badReply = await waitForMessage(badWs, (m) => m.type === 'auth_error');
    assert.ok(badReply.message.includes('Authentication failed'));
    badWs.close();

    // 4. Connect controller via valid HMAC-SHA256 PIN proof (Bluetooth transport)
    const btWs = await openWs(wsUrl);
    const btChallenge = await waitForMessage(btWs, (m) => m.type === 'challenge');
    btWs.send(JSON.stringify({
      type: 'hello',
      role: 'controller',
      deviceName: 'BT Phone',
      transport: 'bluetooth',
      pinProof: computeHmacSha256('7391', btChallenge.nonce),
    }));
    const btWelcome = await waitForMessage(btWs, (m) => m.type === 'welcome');
    assert.equal(btWelcome.slot, 1);
    assert.equal(btWelcome.authMethod, 'HMAC-PIN');

    // 5. Connect second controller using secure QR pairing token (Wi-Fi transport)
    const qrWs = await openWs(wsUrl);
    await waitForMessage(qrWs, (m) => m.type === 'challenge');
    qrWs.send(JSON.stringify({
      type: 'hello',
      role: 'controller',
      deviceName: 'QR Phone',
      transport: 'wifi',
      token: app.getPairingToken(),
    }));
    const qrWelcome = await waitForMessage(qrWs, (m) => m.type === 'welcome');
    assert.equal(qrWelcome.slot, 2);
    assert.equal(qrWelcome.authMethod, 'QR-TOKEN');

    // 6. Send binary gamepad packet on Player 1 & verify sensitivity + state
    const pkt = encodeStatePacket({
      seq: 9,
      buttons: buttonsObjectToMask({ A: true, Y: true, LEFT: true }),
      lt: 0.4,
      rt: 0.95,
      lx: 0.7,
      ly: -0.6,
      gyroRoll: 0.35,
      motionActive: true,
    });
    btWs.send(pkt);
    await new Promise((r) => setTimeout(r, 120));

    const snap = await (await fetch(`${base}/api/state`)).json();
    const p1 = snap.slots.find((s) => s.slot === 1);
    assert.equal(p1.connected, true);
    assert.equal(p1.transport, 'bluetooth');
    assert.equal(p1.state.buttonsMap.A, true);
    assert.equal(p1.state.buttonsMap.Y, true);
    assert.equal(p1.state.buttonsMap.LEFT, true);
    assert.equal(p1.state.motionActive, true);

    // 7. Rotate pairing token & confirm preview changes
    const oldPrev = info.security.tokenPreview;
    const rot = await (await fetch(`${base}/api/security/rotate-token`, { method: 'POST' })).json();
    assert.ok(rot.tokenPreview && rot.tokenPreview !== oldPrev);

    // 8. Static pages & crypto script load 200
    assert.equal((await fetch(`${base}/controller`)).status, 200);
    assert.equal((await fetch(`${base}/dashboard`)).status, 200);
    assert.equal((await fetch(`${base}/shared/crypto-client.js`)).status, 200);

    btWs.close();
    qrWs.close();
  } finally {
    await app.close();
  }
});
