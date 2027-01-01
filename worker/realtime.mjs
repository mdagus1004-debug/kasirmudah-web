// worker/realtime.mjs - Durable Object KedaiRoom and broadcast helper extracted from worker.mjs
import { ALL_SHOP_ROLES, json } from './helpers.mjs';

function broadcastToKedai(env, ctx, kode, type, data = {}, roles = ALL_SHOP_ROLES, opts = {}) {
  try {
    const cleanKode = String(kode || '').trim().toUpperCase();
    if (!cleanKode || !env || !env.KEDAI_ROOM) return;
    const targetRoles = (Array.isArray(roles) && roles.length ? roles : ALL_SHOP_ROLES)
      .map((r) => String(r || '').trim().toLowerCase())
      .filter(Boolean);
    const channel = opts && opts.channel ? String(opts.channel).trim() : '';
    const task = (async () => {
      try {
        const roomId = env.KEDAI_ROOM.idFromName(cleanKode);
        const stub = env.KEDAI_ROOM.get(roomId);
        await stub.fetch('https://kedai-room.internal/__internal/broadcast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Kedai-Internal': '1',
          },
          body: JSON.stringify({
            kode: cleanKode,
            type: String(type || ''),
            data: data === undefined ? null : data,
            roles: targetRoles,
            channel,
          }),
        });
      } catch (_) {}
    })();
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task);
    }
  } catch (_) {}
}

export class KedaiRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.seq = null;
    this._seqQueue = Promise.resolve();
    if (state && typeof state.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair !== 'undefined') {
      state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }
    if (state && typeof state.blockConcurrencyWhile === 'function') {
      state.blockConcurrencyWhile(async () => {
        const stored = await this.state.storage.get('seq');
        this.seq = Number(stored) || 0;
      });
    }
  }

  async _nextSeqAndSend(sendWithSeq) {
    const run = this._seqQueue.then(async () => {
      if (this.seq === null) {
        const stored = await this.state.storage.get('seq');
        this.seq = Number(stored) || 0;
      }
      const nextSeq = this.seq + 1;
      await this.state.storage.put('seq', nextSeq);
      this.seq = nextSeq;
      return await sendWithSeq(nextSeq);
    });
    this._seqQueue = run.catch(() => {});
    return run;
  }

  _readWsIdentity(ws) {
    let att = {};
    try {
      if (ws && typeof ws.deserializeAttachment === 'function') {
        att = ws.deserializeAttachment() || {};
      }
    } catch (_) { att = {}; }
    let tags = [];
    try {
      if (this.state && typeof this.state.getTags === 'function') {
        tags = this.state.getTags(ws) || [];
      }
    } catch (_) { tags = []; }
    return {
      kode: String(att.kode || tags[0] || '').trim().toUpperCase(),
      role: String(att.role || tags[1] || '').trim().toLowerCase(),
      nama: String(att.nama || tags[2] || '').trim(),
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get('x-kedai-internal') !== '1') {
      return new Response('Forbidden', { status: 403 });
    }

    if (url.pathname === '/__internal/subscribe' && request.method === 'GET') {
      if (String(request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
        return new Response(JSON.stringify({ ok: false, error: 'Upgrade: websocket required' }), {
          status: 426,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const kode = String(request.headers.get('x-shop-kode') || '').trim().toUpperCase().slice(0, 80);
      const role = String(request.headers.get('x-shop-role') || '').trim().toLowerCase().slice(0, 40);
      const nama = String(request.headers.get('x-shop-nama') || '').trim().slice(0, 80);
      if (!kode || !role) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server, [kode, role, nama]);
      if (typeof server.serializeAttachment === 'function') {
        server.serializeAttachment({ kode, role, nama, connectedAt: Date.now() });
      }
      console.log('[KedaiRoom] connect', { kode, role, nama, code: 101, reason: 'upgrade' });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/__internal/broadcast' && request.method === 'POST') {
      let body = {};
      try { body = await request.json(); } catch (_) {}
      const targetKode = String(body?.kode || '').trim().toUpperCase();
      const type = String(body?.type || '').trim();
      const data = body?.data === undefined ? null : body.data;
      const rolesArr = Array.isArray(body?.roles) && body.roles.length
        ? body.roles.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean)
        : ALL_SHOP_ROLES;
      const allowedSet = new Set(rolesArr);

      const result = await this._nextSeqAndSend(async (seq) => {
        const payloadStr = JSON.stringify({
          type,
          seq,
          ts: Date.now(),
          data,
        });
        const sockets = (this.state && typeof this.state.getWebSockets === 'function')
          ? this.state.getWebSockets()
          : [];
        const targetChannel = String(body?.channel || '').trim();
        const layarSafeEvents = new Set(['status_antrian_updated', 'status_antrian_removed']);
        const cdSafeEvents = new Set(['customer_display_updated', 'customer_display_cleared']);
        const kioskSafeEvents = new Set(['menu_created', 'menu_updated', 'menu_batch_updated', 'menu_deleted', 'versi_menu_updated', 'kiosk_config_changed']);
        const kioskOnlyEvents = new Set(['versi_menu_updated', 'kiosk_config_changed']);
        const isLayarSafeEvent = layarSafeEvents.has(type);
        const isCdSafeEvent = cdSafeEvents.has(type);
        const isKioskSafeEvent = kioskSafeEvents.has(type);
        const isKioskOnlyEvent = kioskOnlyEvents.has(type);
        let sent = 0;
        for (const ws of sockets) {
          const ident = this._readWsIdentity(ws);
          if (targetKode && ident.kode && ident.kode !== targetKode) continue;
          if (!allowedSet.has(ident.role)) continue;
          if (ident.role === 'layar' && !isLayarSafeEvent) continue;
          if (ident.role !== 'layar' && isLayarSafeEvent) continue;
          if (ident.role === 'customer_display' && !isCdSafeEvent) continue;
          if (ident.role !== 'customer_display' && isCdSafeEvent) continue;
          if (ident.role === 'kiosk' && !isKioskSafeEvent) continue;
          if (ident.role !== 'kiosk' && isKioskOnlyEvent) continue;
          if (ident.role === 'customer_display' && targetChannel && ident.nama && ident.nama !== targetChannel) continue;
          try {
            ws.send(payloadStr);
            sent++;
          } catch (_) {}
        }
        return { seq, sent };
      });
      return new Response(JSON.stringify({ ok: true, seq: result.seq, sent: result.sent }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/__internal/revoke' && request.method === 'POST') {
      let body = {};
      try { body = await request.json(); } catch (_) {}
      const targetKode = String(body?.kode || '').trim().toUpperCase();
      const targetRole = String(body?.peran || body?.role || '').trim().toLowerCase();
      const targetNama = String(body?.nama || '').trim().toLowerCase();
      if (!targetKode || !targetRole) {
        return new Response(JSON.stringify({ ok: true, closed: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const sockets = (this.state && typeof this.state.getWebSockets === 'function')
        ? this.state.getWebSockets()
        : [];
      let closed = 0;
      for (const ws of sockets) {
        const ident = this._readWsIdentity(ws);
        if (ident.kode !== targetKode) continue;
        if (ident.role !== targetRole) continue;
        if (ident.nama.toLowerCase() !== targetNama) continue;
        try {
          ws.close(4001, 'session-revoked');
          closed++;
        } catch (_) {}
      }
      return new Response(JSON.stringify({ ok: true, closed }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/__internal/has-layar' && request.method === 'GET') {
      const targetKode = String(url.searchParams.get('kode') || '').trim().toUpperCase();
      const layarRoles = new Set(['layar', 'tv', 'status']);
      const sockets = (this.state && typeof this.state.getWebSockets === 'function')
        ? this.state.getWebSockets()
        : [];
      let count = 0;
      for (const ws of sockets) {
        if (typeof ws.readyState === 'number' && ws.readyState !== 1) continue;
        const ident = this._readWsIdentity(ws);
        if (targetKode && ident.kode && ident.kode !== targetKode) continue;
        if (!layarRoles.has(ident.role)) continue;
        count++;
      }
      return new Response(JSON.stringify({ ok: true, active: count > 0, count }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    if (typeof message === 'string' && message === 'ping') {
      try { ws.send('pong'); } catch (_) {}
      return;
    }
    try { ws.close(1008, 'listen-only'); } catch (_) {}
  }

  async webSocketClose(ws, code, reason) {
    const ident = this._readWsIdentity(ws);
    console.log('[KedaiRoom] close', {
      kode: ident.kode,
      role: ident.role,
      nama: ident.nama,
      code,
      reason: String(reason || ''),
    });
  }

  async webSocketError(ws, error) {
    const ident = this._readWsIdentity(ws);
    console.log('[KedaiRoom] error', {
      kode: ident.kode,
      role: ident.role,
      nama: ident.nama,
      code: 1011,
      reason: String((error && error.message) || error || 'ws_error'),
    });
  }
}

export { broadcastToKedai };
