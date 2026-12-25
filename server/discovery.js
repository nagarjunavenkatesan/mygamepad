'use strict';

const dgram = require('dgram');
const os = require('os');

const DISCOVERY_PORT = 37891;
const DISCOVERY_MAGIC = 'MYGAMEPAD_DISCOVER';

class DiscoveryServer {
  constructor(getBeaconPayload, port = DISCOVERY_PORT) {
    this.getBeaconPayload = getBeaconPayload;
    this.port = port;
    this.socket = null;
    this.timer = null;
    this.running = false;
  }

  start() {
    if (this.running) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.socket = sock;

      sock.on('error', () => {
        // Non-fatal: e.g., UDP port already bound by another instance
        this.stop();
      });

      sock.on('message', (msg, rinfo) => {
        const text = msg.toString('utf8').trim();
        if (text.startsWith(DISCOVERY_MAGIC)) {
          this._sendBeacon(rinfo.address, rinfo.port);
        }
      });

      sock.bind(this.port, '0.0.0.0', () => {
        try { sock.setBroadcast(true); } catch { /* ignore */ }
        this.running = true;
        this._broadcast();
        this.timer = setInterval(() => this._broadcast(), 1500);
        if (this.timer.unref) this.timer.unref();
      });
    } catch {
      this.stop();
    }
  }

  _buildPayloadBuffer() {
    const info = this.getBeaconPayload();
    const payload = {
      app: 'My Game Pad',
      name: info.host || os.hostname(),
      ip: info.network?.wifi?.address || '127.0.0.1',
      port: info.port,
      url: info.controllerUrl,
      btUrl: info.bluetoothUrl,
      usbUrl: info.usbUrl,
      requirePin: Boolean(info.requirePin),
      version: info.version || '2.0.0',
    };
    return Buffer.from(JSON.stringify(payload), 'utf8');
  }

  _sendBeacon(address, port) {
    if (!this.socket) return;
    try {
      const buf = this._buildPayloadBuffer();
      this.socket.send(buf, port, address);
    } catch { /* ignore */ }
  }

  _broadcast() {
    if (!this.socket) return;
    try {
      const buf = this._buildPayloadBuffer();
      this.socket.send(buf, this.port, '255.255.255.255');
      // Also send to subnet broadcast addresses for stricter Wi-Fi routers
      const ifaces = os.networkInterfaces();
      for (const addrs of Object.values(ifaces)) {
        for (const a of addrs || []) {
          if (a.family === 'IPv4' && !a.internal && a.address) {
            const parts = a.address.split('.');
            if (parts.length === 4) {
              const subnetBcast = `${parts[0]}.${parts[1]}.${parts[2]}.255`;
              this.socket.send(buf, this.port, subnetBcast);
            }
          }
        }
      }
    } catch { /* ignore */ }
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.socket) {
      try { this.socket.close(); } catch { /* ignore */ }
      this.socket = null;
    }
  }
}

module.exports = {
  DiscoveryServer,
  DISCOVERY_PORT,
  DISCOVERY_MAGIC,
};
