'use strict';

const crypto = require('crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const OPCODE = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xA,
};

function computeAcceptKey(secWebSocketKey) {
  return crypto
    .createHash('sha1')
    .update(String(secWebSocketKey).trim() + WS_GUID)
    .digest('base64');
}

function encodeFrame(payload, opcode = OPCODE.TEXT) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const len = data.length;
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, data]);
}

function decodeFrames(buffer, maxPayloadBytes = 2 * 1024 * 1024) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const fin = (first & 0x80) !== 0;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let payloadLen = second & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(maxPayloadBytes)) {
        throw new Error(`WebSocket payload exceeds limit (${bigLen})`);
      }
      payloadLen = Number(bigLen);
      headerLen = 10;
    }

    if (payloadLen > maxPayloadBytes) {
      throw new Error(`WebSocket payload exceeds limit (${payloadLen})`);
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    let payload = buffer.subarray(offset + headerLen + maskLen, offset + totalLen);
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        unmasked[i] = payload[i] ^ mask[i & 3];
      }
      payload = unmasked;
    } else {
      payload = Buffer.from(payload);
    }

    frames.push({ fin, opcode, masked, payload });
    offset += totalLen;
  }

  return {
    frames,
    remainder: buffer.subarray(offset),
  };
}

class WsClient {
  constructor(socket, request, onMessage, onClose) {
    this.id = crypto.randomUUID();
    this.socket = socket;
    this.request = request;
    this.remoteAddress = (request.socket.remoteAddress || '').replace(/^::ffff:/, '');
    this.userAgent = request.headers['user-agent'] || '';
    this.role = 'unknown';
    this.playerSlot = null;
    this.deviceName = 'Gamepad';
    this.transport = 'wifi';
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragChunks = [];
    this.fragOpcode = null;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.lastSeen = Date.now();
    this.latencyMs = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._handleData(chunk));
    socket.on('close', () => this._handleClose('close'));
    socket.on('error', (err) => this._handleClose(err.message || 'error'));
  }

  _handleData(chunk) {
    this.lastSeen = Date.now();
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    let decoded;
    try {
      decoded = decodeFrames(this.buffer);
    } catch (err) {
      this.close(1009, err.message);
      return;
    }

    this.buffer = decoded.remainder;

    for (const frame of decoded.frames) {
      if (frame.opcode === OPCODE.CLOSE) {
        this.close(1000, 'bye');
        return;
      }
      if (frame.opcode === OPCODE.PING) {
        this._rawSend(frame.payload, OPCODE.PONG);
        continue;
      }
      if (frame.opcode === OPCODE.PONG) {
        continue;
      }

      if (frame.opcode === OPCODE.CONTINUATION) {
        if (this.fragOpcode === null) continue;
        this.fragChunks.push(frame.payload);
        if (frame.fin) {
          const full = Buffer.concat(this.fragChunks);
          const op = this.fragOpcode;
          this.fragChunks = [];
          this.fragOpcode = null;
          this.onMessage(this, full, op === OPCODE.BINARY);
        }
        continue;
      }

      if (!frame.fin) {
        this.fragOpcode = frame.opcode;
        this.fragChunks = [frame.payload];
      } else {
        this.onMessage(this, frame.payload, frame.opcode === OPCODE.BINARY);
      }
    }
  }

  _rawSend(payload, opcode) {
    if (this.closed || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeFrame(payload, opcode));
      return true;
    } catch {
      return false;
    }
  }

  sendJson(obj) {
    return this._rawSend(JSON.stringify(obj), OPCODE.TEXT);
  }

  sendBinary(buf) {
    return this._rawSend(buf, OPCODE.BINARY);
  }

  ping(data = Buffer.alloc(0)) {
    return this._rawSend(data, OPCODE.PING);
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    this.closed = true;
    try {
      const reasonBuf = Buffer.from(String(reason).slice(0, 120), 'utf8');
      const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this.socket.write(encodeFrame(payload, OPCODE.CLOSE));
    } catch {
      // ignore close frame write failure
    }
    try {
      this.socket.end();
      this.socket.destroy();
    } catch {
      // ignore destroy error
    }
    if (this.onClose) this.onClose(this);
  }

  _handleClose(reason) {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) this.onClose(this, reason);
  }
}

function handleWsUpgrade(req, socket, head, onConnection) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (!key || upgrade !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return null;
  }

  const accept = computeAcceptKey(key);
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n',
  ];
  socket.write(headers.join('\r\n'));

  const client = onConnection(req, socket);
  if (head && head.length > 0 && client) {
    client._handleData(head);
  }
  return client;
}

module.exports = {
  OPCODE,
  computeAcceptKey,
  encodeFrame,
  decodeFrames,
  WsClient,
  handleWsUpgrade,
};
