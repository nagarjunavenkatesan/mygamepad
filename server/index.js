'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { URL } = require('url');

const { loadConfig, saveConfig } = require('./config');
const { handleWsUpgrade, WsClient } = require('./ws');
const { decodeStatePacket, normalizeJsonState, applyStickTuning } = require('./protocol');
const {
  listLayouts,
  getLayout,
  saveLayout,
  deleteLayout,
  encodeShareCode,
  decodeShareCode,
} = require('./layouts');
const { listMappings, getMapping, saveMapping } = require('./mappings');
const { generateQrSvg } = require('./qr');
const { InputEngine } = require('./win-input');
const { buildConnectionUrls } = require('./network');
const { DiscoveryServer, DISCOVERY_PORT } = require('./discovery');
const {
  generateNonce,
  generatePairingToken,
  verifyPinProof,
  verifyPairingToken,
  isPrivateIp,
  AuthRateLimiter,
  loadTlsOptions,
  applySecurityHeaders,
} = require('./security');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function sendJson(res, status, data) {
  applySecurityHeaders(res);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function safeStaticPath(urlPath) {
  let clean = decodeURIComponent(urlPath.split('?')[0]);
  if (clean === '/' || clean === '/dashboard' || clean === '/dashboard/') clean = '/dashboard/index.html';
  else if (clean === '/controller' || clean === '/controller/') clean = '/controller/index.html';

  const resolved = path.normalize(path.join(PUBLIC_DIR, clean));
  if (!resolved.startsWith(PUBLIC_DIR)) return null;
  return resolved;
}

function createApp(options = {}) {
  let config = loadConfig();
  if (typeof options.port === 'number') config.port = options.port;
  if (typeof options.host === 'string') config.host = options.host;
  if (options.driverMode) config.driverMode = options.driverMode;
  if (typeof options.requirePin === 'boolean') config.requirePin = options.requirePin;
  if (typeof options.pin === 'string') config.pin = options.pin;
  if (typeof options.qrTokenAuth === 'boolean') config.qrTokenAuth = options.qrTokenAuth;
  if (typeof options.privateNetworkOnly === 'boolean') config.privateNetworkOnly = options.privateNetworkOnly;

  const tlsInfo = loadTlsOptions();
  const usingTls = Boolean((options.useTls ?? config.useTls) && tlsInfo.available);
  const protocol = usingTls ? 'https' : 'http';

  let pairingToken = options.pairingToken || generatePairingToken();
  const rateLimiter = new AuthRateLimiter(5, 60_000, 30_000);

  const engine = new InputEngine();
  engine.setMode(config.driverMode);

  const discovery = new DiscoveryServer(() => getServerInfo());

  const clients = new Set();
  const dashboards = new Set();
  const controllers = new Set();
  const eventLog = [];

  function logEvent(kind, message) {
    const entry = { ts: new Date().toISOString(), kind, message };
    eventLog.unshift(entry);
    if (eventLog.length > 60) eventLog.length = 60;
    broadcastDashboards({ type: 'event', entry });
  }

  function broadcastDashboards(obj) {
    const raw = JSON.stringify(obj);
    for (const d of dashboards) d._rawSend(raw, 0x1);
  }

  function broadcastControllers(obj) {
    const raw = JSON.stringify(obj);
    for (const c of controllers) c._rawSend(raw, 0x1);
  }

  function getNetworkInfo(actualPort) {
    const port = actualPort || (server.address() && server.address().port) || config.port;
    return buildConnectionUrls({
      port,
      protocol,
      pairingToken,
      includeToken: config.qrTokenAuth,
    });
  }

  function getServerInfo(actualPort) {
    const port = actualPort || (server.address() && server.address().port) || config.port;
    const net = getNetworkInfo(port);
    return {
      name: 'My Game Pad',
      version: '2.0.0',
      host: os.hostname(),
      port,
      protocol,
      theme: config.theme,
      network: net,
      controllerUrl: net.wifi.url,
      bluetoothUrl: net.bluetooth.url,
      usbUrl: net.usb.url,
      dashboardUrl: `${protocol}://127.0.0.1:${port}/dashboard`,
      requirePin: config.requirePin,
      pin: config.pin,
      security: {
        adsRemoved: true,
        trackersRemoved: true,
        hmacChallengeAuth: true,
        qrTokenAuth: config.qrTokenAuth,
        privateNetworkOnly: config.privateNetworkOnly,
        tlsActive: usingTls,
        tlsCertAvailable: tlsInfo.available,
        rateLimitLockedIps: rateLimiter.getLockedCount(),
        tokenPreview: pairingToken.slice(0, 6) + '…',
        discoveryPort: DISCOVERY_PORT,
        discoveryActive: discovery.running,
      },
      driver: engine.getStatus(),
      activeMappingId: config.activeMappingId,
      deadzone: config.deadzone,
      leftStickSensitivity: config.leftStickSensitivity,
      rightStickSensitivity: config.rightStickSensitivity,
      triggerThreshold: config.triggerThreshold,
      responseCurve: config.responseCurve,
      gyroSensitivity: config.gyroSensitivity,
      gyroDeadzone: config.gyroDeadzone,
      invertGyro: config.invertGyro,
      pollingHz: config.pollingHz,
      stickToMouse: config.stickToMouse,
      triggersToMouse: config.triggersToMouse,
      mouseSensitivity: config.mouseSensitivity,
      connectedControllers: controllers.size,
      maxPlayers: config.maxPlayers,
    };
  }

  function buildFullSnapshot() {
    return {
      type: 'snapshot',
      info: getServerInfo(),
      slots: engine.getSnapshot(),
      events: eventLog.slice(0, 25),
    };
  }

  function applyTuningToState(state) {
    const dz = config.deadzone;
    const curve = config.responseCurve;
    state.lx = applyStickTuning(state.lx, { deadzone: dz, sensitivity: config.leftStickSensitivity, curve });
    state.ly = applyStickTuning(state.ly, { deadzone: dz, sensitivity: config.leftStickSensitivity, curve });
    state.rx = applyStickTuning(state.rx, { deadzone: dz, sensitivity: config.rightStickSensitivity, curve });
    state.ry = applyStickTuning(state.ry, { deadzone: dz, sensitivity: config.rightStickSensitivity, curve });
    if (config.invertGyro) state.gyroRoll = -state.gyroRoll;
    return state;
  }

  function broadcastConfigToControllers() {
    broadcastControllers({
      type: 'config_update',
      theme: config.theme,
      pollingHz: config.pollingHz,
      deadzone: config.deadzone,
      leftStickSensitivity: config.leftStickSensitivity,
      rightStickSensitivity: config.rightStickSensitivity,
      triggerThreshold: config.triggerThreshold,
      responseCurve: config.responseCurve,
      gyroSensitivity: config.gyroSensitivity,
      gyroDeadzone: config.gyroDeadzone,
      invertGyro: config.invertGyro,
    });
  }

  function onWsMessage(client, payload, isBinary) {
    if (isBinary) {
      if (client.role !== 'controller' || !client.playerSlot) return;
      const decoded = decodeStatePacket(payload);
      if (!decoded) return;
      applyTuningToState(decoded);
      const mapping = getMapping(config.activeMappingId);
      engine.applyState(client.playerSlot, decoded, mapping, config);
      return;
    }

    let msg;
    try {
      msg = JSON.parse(payload.toString('utf8'));
    } catch {
      client.sendJson({ type: 'error', message: 'Invalid JSON frame' });
      return;
    }

    switch (msg.type) {
      case 'hello': {
        const role = msg.role === 'dashboard' ? 'dashboard' : 'controller';
        if (role === 'dashboard') {
          if (config.privateNetworkOnly && !isPrivateIp(client.remoteAddress)) {
            client.sendJson({ type: 'auth_error', message: 'Dashboard restricted to private local network.' });
            client.close(4003, 'non_private_ip');
            return;
          }
          client.role = 'dashboard';
          dashboards.add(client);
          client.sendJson(buildFullSnapshot());
          return;
        }

        // Private LAN / Bluetooth / USB IP guard
        if (config.privateNetworkOnly && !isPrivateIp(client.remoteAddress)) {
          client.sendJson({ type: 'auth_error', message: 'Rejected: only local Wi-Fi, Bluetooth PAN, or USB connections allowed.' });
          logEvent('warn', `Blocked non-private IP ${client.remoteAddress}`);
          return;
        }

        // Brute-force rate limiter
        const limit = rateLimiter.check(client.remoteAddress);
        if (!limit.allowed) {
          const secs = Math.ceil(limit.retryAfterMs / 1000);
          client.sendJson({ type: 'auth_error', message: `Too many failed attempts. Try again in ${secs}s.` });
          return;
        }

        // Verify secure QR token OR HMAC-SHA256 PIN challenge-response
        const hasValidToken = config.qrTokenAuth && verifyPairingToken(pairingToken, msg.token);
        const hasValidPinProof = config.requirePin && verifyPinProof(config.pin, client.authNonce, msg.pinProof);
        const requiresAuth = config.requirePin || false;

        if (requiresAuth && !hasValidToken && !hasValidPinProof) {
          const entry = rateLimiter.recordFailure(client.remoteAddress);
          const left = Math.max(0, 5 - entry.count);
          const hint = left > 0 ? `${left} attempts left.` : 'Locked for 30s.';
          client.sendJson({ type: 'auth_error', message: `Authentication failed (invalid PIN/token). ${hint}` });
          logEvent('warn', `Rejected controller from ${client.remoteAddress}: invalid PIN proof (${hint})`);
          return;
        }

        if (config.qrTokenAuth && msg.token && !hasValidToken && !hasValidPinProof) {
          rateLimiter.recordFailure(client.remoteAddress);
          client.sendJson({ type: 'auth_error', message: 'Expired or invalid QR pairing token. Re-scan from PC.' });
          logEvent('warn', `Rejected expired token from ${client.remoteAddress}`);
          return;
        }

        rateLimiter.reset(client.remoteAddress);

        if (controllers.size >= config.maxPlayers) {
          client.sendJson({ type: 'auth_error', message: `All ${config.maxPlayers} player slots are occupied.` });
          return;
        }

        client.deviceName = String(msg.deviceName || 'Mobile Gamepad').slice(0, 40);
        client.transport = ['wifi', 'usb', 'bluetooth'].includes(msg.transport) ? msg.transport : 'wifi';
        client.authMethod = hasValidToken ? 'QR-TOKEN' : (hasValidPinProof ? 'HMAC-PIN' : 'OPEN-LAN');
        const slot = engine.allocateSlot(client);
        if (!slot) {
          client.sendJson({ type: 'auth_error', message: 'No free player slots.' });
          return;
        }

        client.role = 'controller';
        client.playerSlot = slot;
        controllers.add(client);
        client.sendJson({
          type: 'welcome',
          slot,
          deviceName: client.deviceName,
          serverName: os.hostname(),
          authMethod: client.authMethod,
          tlsActive: usingTls,
          theme: config.theme,
          pollingHz: config.pollingHz,
          deadzone: config.deadzone,
          leftStickSensitivity: config.leftStickSensitivity,
          rightStickSensitivity: config.rightStickSensitivity,
          triggerThreshold: config.triggerThreshold,
          responseCurve: config.responseCurve,
          gyroSensitivity: config.gyroSensitivity,
          gyroDeadzone: config.gyroDeadzone,
          invertGyro: config.invertGyro,
        });
        logEvent('connect', `Player ${slot} (${client.deviceName}) via ${client.transport.toUpperCase()} [${client.authMethod}] from ${client.remoteAddress}`);
        broadcastDashboards(buildFullSnapshot());
        break;
      }

      case 'state': {
        if (client.role !== 'controller' || !client.playerSlot) return;
        const normalized = applyTuningToState(normalizeJsonState(msg.state || msg));
        const mapping = getMapping(config.activeMappingId);
        engine.applyState(client.playerSlot, normalized, mapping, config);
        break;
      }

      case 'ping': {
        client.sendJson({ type: 'pong', t: msg.t, serverTime: Date.now() });
        break;
      }

      case 'rtt_report': {
        if (client.playerSlot && Number.isFinite(Number(msg.rttMs))) {
          engine.updateLatency(client.playerSlot, Number(msg.rttMs));
        }
        break;
      }

      case 'rumble_test': {
        const targetSlot = Number(msg.slot) || 0;
        for (const c of controllers) {
          if (!targetSlot || c.playerSlot === targetSlot) {
            c.sendJson({ type: 'rumble', durationMs: 180, strength: 0.9 });
          }
        }
        logEvent('info', targetSlot ? `Sent rumble test to Player ${targetSlot}` : 'Sent rumble test to all controllers');
        break;
      }

      case 'kick': {
        const targetSlot = Number(msg.slot);
        for (const c of controllers) {
          if (c.playerSlot === targetSlot) {
            c.sendJson({ type: 'kicked', message: 'Disconnected by My Game Pad PC Dashboard' });
            c.close(4001, 'kicked');
          }
        }
        break;
      }

      default:
        break;
    }
  }

  function onWsClose(client) {
    clients.delete(client);
    dashboards.delete(client);
    if (controllers.delete(client) && client.playerSlot) {
      const slot = client.playerSlot;
      engine.releaseSlot(slot);
      logEvent('disconnect', `Player ${slot} (${client.deviceName}) disconnected`);
      broadcastDashboards(buildFullSnapshot());
    }
  }

  async function requestHandler(req, res) {
    const reqUrl = new URL(req.url || '/', `${protocol}://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    // Enforce private LAN on REST API as well when enabled
    const clientIp = (req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
    if (config.privateNetworkOnly && !isPrivateIp(clientIp)) {
      return sendJson(res, 403, { error: 'Access restricted to local private network.' });
    }

    if (pathname.startsWith('/api/')) {
      try {
        if (pathname === '/api/info' && req.method === 'GET') {
          return sendJson(res, 200, getServerInfo());
        }

        if (pathname === '/api/network' && req.method === 'GET') {
          return sendJson(res, 200, getNetworkInfo());
        }

        if (pathname === '/api/security/rotate-token' && req.method === 'POST') {
          pairingToken = generatePairingToken();
          logEvent('config', 'Rotated secure QR pairing token');
          broadcastDashboards(buildFullSnapshot());
          return sendJson(res, 200, { tokenPreview: pairingToken.slice(0, 6) + '…', info: getServerInfo() });
        }

        if (pathname === '/api/qr' && req.method === 'GET') {
          const mode = reqUrl.searchParams.get('mode') || 'wifi';
          const net = getNetworkInfo();
          let target = reqUrl.searchParams.get('url');
          if (!target) {
            if (mode === 'bluetooth') target = net.bluetooth.url;
            else if (mode === 'usb') target = net.usb.url;
            else target = net.wifi.url;
          }
          const svg = generateQrSvg(target, { sizePx: 220, margin: 3 });
          applySecurityHeaders(res);
          res.writeHead(200, {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          return res.end(svg);
        }

        if (pathname === '/api/config' && req.method === 'GET') {
          return sendJson(res, 200, config);
        }

        if (pathname === '/api/config' && req.method === 'PATCH') {
          const body = await readJsonBody(req);
          config = saveConfig(body);
          engine.setMode(config.driverMode);
          logEvent('config', `Updated settings (theme: ${config.theme}, mode: ${config.driverMode}, curve: ${config.responseCurve}, PIN: ${config.requirePin ? 'ON' : 'OFF'})`);
          broadcastDashboards(buildFullSnapshot());
          broadcastConfigToControllers();
          return sendJson(res, 200, { config, driver: engine.getStatus() });
        }

        if (pathname === '/api/layouts' && req.method === 'GET') {
          return sendJson(res, 200, { layouts: listLayouts() });
        }

        if (pathname === '/api/layouts' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const saved = saveLayout(body);
          logEvent('layout', `Saved layout "${saved.name}"`);
          broadcastDashboards({ type: 'layouts_changed' });
          return sendJson(res, 201, { layout: saved, shareCode: encodeShareCode(saved) });
        }

        if (pathname.startsWith('/api/layouts/') && req.method === 'GET') {
          const id = decodeURIComponent(pathname.slice('/api/layouts/'.length));
          if (id.endsWith('/share')) {
            const actualId = id.slice(0, -'/share'.length);
            const layout = getLayout(actualId);
            if (!layout) return sendJson(res, 404, { error: 'Layout not found' });
            const code = encodeShareCode(layout);
            const net = getNetworkInfo();
            return sendJson(res, 200, {
              code,
              shareUrl: `${net.wifi.url}&layoutCode=${encodeURIComponent(code)}`,
            });
          }
          const layout = getLayout(id);
          if (!layout) return sendJson(res, 404, { error: 'Layout not found' });
          return sendJson(res, 200, { layout });
        }

        if (pathname.startsWith('/api/layouts/') && req.method === 'DELETE') {
          const id = decodeURIComponent(pathname.slice('/api/layouts/'.length));
          const ok = deleteLayout(id);
          if (!ok) return sendJson(res, 404, { error: 'Layout not found' });
          logEvent('layout', `Deleted custom layout "${id}"`);
          return sendJson(res, 200, { deleted: true });
        }

        if (pathname === '/api/layouts/import' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const decoded = decodeShareCode(body.code);
          const saved = saveLayout(decoded);
          logEvent('layout', `Imported shared layout "${saved.name}"`);
          return sendJson(res, 201, { layout: saved });
        }

        if (pathname === '/api/mappings' && req.method === 'GET') {
          return sendJson(res, 200, { mappings: listMappings(), activeId: config.activeMappingId });
        }

        if (pathname === '/api/mappings' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const saved = saveMapping(body);
          logEvent('config', `Saved keymap profile "${saved.name}"`);
          return sendJson(res, 201, { mapping: saved });
        }

        if (pathname === '/api/state' && req.method === 'GET') {
          return sendJson(res, 200, buildFullSnapshot());
        }

        return sendJson(res, 404, { error: 'API route not found' });
      } catch (err) {
        return sendJson(res, 400, { error: err.message || 'Bad request' });
      }
    }

    // Static assets with security headers
    const filePath = safeStaticPath(pathname);
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      applySecurityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    applySecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  }

  const server = usingTls
    ? https.createServer({ cert: tlsInfo.cert, key: tlsInfo.key }, requestHandler)
    : http.createServer(requestHandler);

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `${protocol}://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    handleWsUpgrade(req, socket, head, (r, s) => {
      const client = new WsClient(s, r, onWsMessage, onWsClose);
      client.authNonce = generateNonce();
      clients.add(client);
      // Issue immediate HMAC challenge nonce for secure PIN pairing
      client.sendJson({
        type: 'challenge',
        nonce: client.authNonce,
        requirePin: config.requirePin,
        qrTokenAuth: config.qrTokenAuth,
        tlsActive: usingTls,
        serverName: os.hostname(),
        theme: config.theme,
      });
      return client;
    });
  });

  const telemetryTimer = setInterval(() => {
    if (dashboards.size === 0) return;
    broadcastDashboards({
      type: 'telemetry',
      slots: engine.getSnapshot(),
      totalPackets: engine.totalPackets,
    });
  }, 50);

  const rateTimer = setInterval(() => {
    engine.rollMetricsWindow();
  }, 1000);

  telemetryTimer.unref();
  rateTimer.unref();

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, config.host, () => {
        const addr = server.address();
        if (options.enableDiscovery !== false) discovery.start();
        resolve({ port: addr.port, info: getServerInfo(addr.port) });
      });
    });
  }

  function close() {
    discovery.stop();
    clearInterval(telemetryTimer);
    clearInterval(rateTimer);
    for (const c of clients) c.close(1001, 'server_shutdown');
    engine.shutdown();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, listen, close, engine, getServerInfo, getPairingToken: () => pairingToken };
}

if (require.main === module) {
  const app = createApp();
  app.listen().then(({ info }) => {
    console.log('');
    console.log('  ╔════════════════════════════════════════════════════════╗');
    console.log('  ║              My Game Pad  PC Receiver  v2.0            ║');
    console.log('  ╠════════════════════════════════════════════════════════╣');
    console.log(`  ║  PC Dashboard  : ${info.dashboardUrl.padEnd(37)} ║`);
    console.log(`  ║  Wi-Fi Connect : ${info.controllerUrl.slice(0, 37).padEnd(37)} ║`);
    console.log(`  ║  Bluetooth PAN : ${(info.network.bluetooth.detected ? info.network.bluetooth.address : 'Pair & enable BT tether').slice(0, 37).padEnd(37)} ║`);
    console.log(`  ║  Security      : ${('Zero Ads • HMAC-SHA256 • ' + (info.security.tlsActive ? 'TLS' : 'LAN')).padEnd(37)} ║`);
    console.log(`  ║  Input Driver  : ${info.driver.mode.toUpperCase().padEnd(37)} ║`);
    console.log(`  ║  Theme         : ${info.theme.toUpperCase().padEnd(37)} ║`);
    console.log('  ╚════════════════════════════════════════════════════════╝');
    console.log('');
  }).catch((err) => {
    console.error('Failed to start My Game Pad receiver:', err.message);
    process.exit(1);
  });

  process.on('SIGINT', async () => {
    await app.close();
    process.exit(0);
  });
}

module.exports = { createApp };
