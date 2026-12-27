// tests/customer-display.test.mjs - Pengujian Langkah 1 Customer Display / Layar Pelanggan
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker, { KedaiRoom } from '../worker.mjs';
import {
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  PAID_ONLY_FEATURE_ADDONS,
  checkAddonEligibility,
  checkCustomerDisplayAccess,
  computeActiveAddons,
  computeAddonExpiryReminders,
} from '../worker/lisensi.mjs';
import {
  CD_ROLE,
  CD_PAIR_TTL_SEC,
  CD_WS_TICKET_TTL_SEC,
  CD_DEVICE_TTL_SEC,
  CD_STATE_PREFIX,
  CD_WS_TICKET_PREFIX,
  isSafeCustomerQrUrl,
  sanitizeCustomerDisplayPayload,
  startCustomerDisplayPair,
  redeemCustomerDisplayPair,
  issueCustomerDisplayWsTicketFromDevice,
  getCustomerDisplaySnapshot,
  pushCustomerDisplayState,
  unpairCustomerDisplay,
} from '../worker/customer-display.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMockKv() {
  const store = new Map();
  let puts = 0;
  let deletes = 0;
  return {
    _store: store,
    get puts() { return puts; },
    get deletes() { return deletes; },
    resetCounters() { puts = 0; deletes = 0; },
    async get(k, type) {
      const rec = store.get(k);
      if (!rec) return null;
      if (rec.exp && Date.now() >= rec.exp) {
        store.delete(k);
        return null;
      }
      if (type === 'json') {
        try { return JSON.parse(rec.val); } catch (_) { return null; }
      }
      return rec.val;
    },
    async put(k, v, opts = {}) {
      puts++;
      const ttl = Number(opts && opts.expirationTtl);
      store.set(k, {
        val: String(v),
        exp: Number.isFinite(ttl) && ttl > 0 ? Date.now() + ttl * 1000 : null,
      });
    },
    async delete(k) {
      deletes++;
      store.delete(k);
    },
  };
}

function createMockDb(licensesMap, addonsMap, pengaturanMap = {}) {
  return {
    prepare(sql) {
      const runQuery = (args) => ({
        async first() {
          if (/FROM\s+licenses\s+WHERE\s+kode_warung/i.test(sql)) {
            return licensesMap[String(args[0] || '').toUpperCase()] || null;
          }
          if (/FROM\s+settings\s+WHERE\s+"key"\s*=\s*\?/i.test(sql)) {
            const key = String(args[0] || '');
            if (key.startsWith('addons_')) {
              const kode = key.slice(7).toUpperCase();
              const obj = addonsMap[kode];
              return obj ? { key, value: JSON.stringify(obj) } : null;
            }
            if (key.startsWith('tz_')) return null;
            if (key.startsWith('currency_')) return null;
            if (key.startsWith('negara_')) return null;
          }
          if (/FROM\s+pengaturan\s+WHERE\s+kedai/i.test(sql)) {
            return pengaturanMap[String(args[0] || '').toUpperCase()] || null;
          }
          return null;
        },
        async all() { return { results: [], success: true }; },
        async run() { return { success: true, meta: { changes: 0 } }; },
      });
      return {
        bind: (...args) => runQuery(args),
        first: () => runQuery([]).first(),
        all: () => runQuery([]).all(),
        run: () => runQuery([]).run(),
      };
    },
  };
}

function createMockRoomHarness() {
  const broadcasts = [];
  const room = {
    idFromName(name) { return name; },
    get() {
      return {
        async fetch(url, init) {
          const parsed = new URL(url);
          if (parsed.pathname === '/__internal/broadcast') {
            broadcasts.push(JSON.parse(init.body));
            return new Response(JSON.stringify({ ok: true, seq: broadcasts.length, sent: 1 }), { status: 200 });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      };
    },
  };
  return { room, broadcasts };
}

function makeFakeWs(role, kode, nama) {
  const sent = [];
  let closed = null;
  return {
    sent,
    get closed() { return closed; },
    _att: { role, kode, nama },
    deserializeAttachment() { return this._att; },
    send(msg) { sent.push(JSON.parse(msg)); },
    close(code, reason) { closed = { code, reason }; },
  };
}

function isoDateOffset(days) {
  return new Date(Date.now() + days * 86400 * 1000).toISOString().slice(0, 10);
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS:', name);
  } catch (err) {
    failed++;
    console.error('FAIL:', name, '-', err && err.message ? err.message : err);
  }
}

console.log('=== TEST CUSTOMER DISPLAY LANGKAH 1 ===');

await check('1. Harga RM 10 / Rp 30.000, paid-only di semua paket termasuk Pro (RM 99), gratis saat TRIAL', async () => {
  assert.equal(ADDON_PRICES_RM.customer_display, 10);
  assert.equal(ADDON_PRICES_IDR.customer_display, 30000);
  assert.equal(PAID_ONLY_FEATURE_ADDONS.has('customer_display'), true);

  const future = isoDateOffset(30);
  const past = isoDateOffset(-2);
  const soon = isoDateOffset(2);

  const trialLis = { kode_warung: 'K-TRIAL', aktif: true, tier: 'TRIAL', sampai_tanggal: future, addon_expires_json: '{}' };
  const startLis = { kode_warung: 'K-START', aktif: true, tier: 'RM 29', sampai_tanggal: future, addon_expires_json: '{}' };
  const bizLis = { kode_warung: 'K-BIZ', aktif: true, tier: 'RM 59', sampai_tanggal: future, addon_expires_json: '{}' };
  const proNoAddon = { kode_warung: 'K-PRO0', aktif: true, tier: 'RM 99', sampai_tanggal: future, addon_expires_json: '{}' };
  const proExpired = { kode_warung: 'K-PROEXP', aktif: true, tier: 'RM 99', sampai_tanggal: future, addon_expires_json: JSON.stringify({ customer_display: past }) };
  const proActive = { kode_warung: 'K-PROOK', aktif: true, tier: 'RM 99', sampai_tanggal: future, addon_expires_json: JSON.stringify({ customer_display: future }) };
  const proSoon = { kode_warung: 'K-PROSOON', aktif: true, tier: 'RM 99', sampai_tanggal: future, addon_expires_json: JSON.stringify({ customer_display: soon }) };

  assert.equal(checkAddonEligibility(trialLis, 'customer_display', {}).ok, false);
  assert.equal(checkAddonEligibility(startLis, 'customer_display', {}).ok, true);
  assert.equal(checkAddonEligibility(bizLis, 'customer_display', {}).ok, true);
  assert.equal(checkAddonEligibility(proNoAddon, 'customer_display', {}).ok, true);
  assert.equal(checkAddonEligibility(proActive, 'customer_display', { customer_display: true }).status, 409);

  const db = createMockDb(
    { 'K-TRIAL': trialLis, 'K-START': startLis, 'K-PRO0': proNoAddon, 'K-PROEXP': proExpired, 'K-PROOK': proActive },
    { 'K-PROEXP': { customer_display: true }, 'K-PROOK': { customer_display: true } }
  );
  const env = { DB: db };
  assert.equal((await checkCustomerDisplayAccess(env, 'K-TRIAL')).ok, true);
  assert.equal((await checkCustomerDisplayAccess(env, 'K-START')).code, 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF');
  assert.equal((await checkCustomerDisplayAccess(env, 'K-PRO0')).code, 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF');
  assert.equal((await checkCustomerDisplayAccess(env, 'K-PROEXP')).code, 'CUSTOMER_DISPLAY_ADDON_TIDAK_AKTIF');
  assert.equal((await checkCustomerDisplayAccess(env, 'K-PROOK')).ok, true);

  assert.equal(computeActiveAddons(proNoAddon, {}).fitur.customer_display, false);
  assert.equal(computeActiveAddons(proActive, { customer_display: true }).fitur.customer_display, true);
  assert.equal(computeActiveAddons(trialLis, {}).fitur.customer_display, true);

  const reminders = computeAddonExpiryReminders(proSoon);
  assert.ok(reminders.some((r) => r.addon === 'customer_display'), 'Pro tetap diingatkan saat customer_display mau habis');
});

await check('2. Routing /customer-display dan /customer-display.html + wrangler run_worker_first', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'customer-display.html'), 'utf8');
  const wrangler = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  assert.ok(wrangler.includes('"/customer-display"'));
  assert.ok(wrangler.includes('"/customer-display.html"'));

  const env = {
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname;
        if (p === '/customer-display.html') return new Response(html, { status: 200 });
        return new Response('nope', { status: 404 });
      },
    },
  };
  const r1 = await worker.fetch(new Request('https://app.kasirmudah.app/customer-display'), env, {});
  assert.equal(r1.status, 200);
  assert.equal(await r1.text(), html);

  const r2 = await worker.fetch(new Request('https://app.kasirmudah.app/customer-display.html'), env, {});
  assert.equal(r2.status, 200);
  assert.equal(await r2.text(), html);
});

await check('3. Pairing 1x (QR & kode 6 digit), tiket sekali pakai, sambungan panjang, unpair', async () => {
  const future = isoDateOffset(30);
  const kv = createMockKv();
  const { room, broadcasts } = createMockRoomHarness();
  const db = createMockDb(
    { 'KM-OK': { kode_warung: 'KM-OK', nama_warung: 'Kedai Mantap', aktif: true, tier: 'RM 29', sampai_tanggal: future, addon_expires_json: JSON.stringify({ customer_display: future }) } },
    { 'KM-OK': { customer_display: true } },
    { 'KM-OK': { nama_warung: 'Kedai Mantap', qr_bayar_url: 'https://cdn.example.com/qr.png', nama_bank: 'Maybank', no_rekening: '123456' } }
  );
  const env = { DB: db, ADMIN_KV: kv, KEDAI_ROOM: room };

  assert.equal(CD_PAIR_TTL_SEC, 60);
  assert.equal(CD_WS_TICKET_TTL_SEC, 60);
  assert.ok(CD_DEVICE_TTL_SEC >= 12 * 3600);

  // Pair pakai kode 6 digit
  const p1 = await startCustomerDisplayPair(env, 'KM-OK', '1');
  assert.equal(p1.ok, true);
  assert.match(p1.pair_code, /^\d{6}$/);
  const r1 = await redeemCustomerDisplayPair(env, { pair_code: p1.pair_code }, '1.1.1.1');
  assert.equal(r1.ok, true);
  assert.equal(r1.role, CD_ROLE);
  assert.equal(r1.nama_warung, 'Kedai Mantap');

  // Replay kode yang sama wajib ditolak (tiket sekali pakai)
  const r1Replay = await redeemCustomerDisplayPair(env, { pair_code: p1.pair_code }, '1.1.1.1');
  assert.equal(r1Replay.ok, false);
  assert.equal(r1Replay.status, 401);

  // Device token tetap bisa minta WS ticket baru tanpa scan ulang
  const tNew = await issueCustomerDisplayWsTicketFromDevice(env, r1.device_token);
  assert.equal(tNew.ok, true);
  assert.ok(tNew.ws_ticket);

  // Pair ulang pakai QR pair_token -> device lama langsung dicabut
  const p2 = await startCustomerDisplayPair(env, 'KM-OK', '1');
  const r2 = await redeemCustomerDisplayPair(env, { pair_token: p2.pair_token }, '1.1.1.2');
  assert.equal(r2.ok, true);
  assert.equal((await issueCustomerDisplayWsTicketFromDevice(env, r1.device_token)).ok, false);

  // Replay QR token wajib gagal
  assert.equal((await redeemCustomerDisplayPair(env, { pair_token: p2.pair_token }, '1.1.1.2')).ok, false);

  // Unpair mencabut device baru dan kirim customer_display_cleared
  const u = await unpairCustomerDisplay(env, null, 'KM-OK', '1');
  assert.equal(u.ok, true);
  assert.equal((await issueCustomerDisplayWsTicketFromDevice(env, r2.device_token)).ok, false);
  assert.ok(broadcasts.some((b) => b.type === 'customer_display_cleared' && b.data && b.data.unpaired === true));
});

await check('4. Prinsip hemat: add-on mati = 0 write KV & 0 broadcast; idle hapus state', async () => {
  const future = isoDateOffset(30);
  const kv = createMockKv();
  const { room, broadcasts } = createMockRoomHarness();
  const db = createMockDb(
    {
      'KM-OFF': { kode_warung: 'KM-OFF', aktif: true, tier: 'RM 99', sampai_tanggal: future, addon_expires_json: '{}' },
      'KM-ON': { kode_warung: 'KM-ON', nama_warung: 'Kopi OK', aktif: true, tier: 'RM 29', sampai_tanggal: future, addon_expires_json: JSON.stringify({ customer_display: future }) },
    },
    { 'KM-ON': { customer_display: true } }
  );
  const env = { DB: db, ADMIN_KV: kv, KEDAI_ROOM: room };

  kv.resetCounters();
  const denied = await pushCustomerDisplayState(env, null, 'KM-OFF', { status: 'bayar', total: 25 });
  assert.equal(denied.ok, false);
  assert.equal(kv.puts, 0, 'add-on mati tidak boleh menulis ke KV');
  assert.equal(broadcasts.length, 0, 'add-on mati tidak boleh broadcast');

  const pushed = await pushCustomerDisplayState(env, null, 'KM-ON', {
    status: 'bayar',
    channel: '1',
    items: [{ nama: 'Nasi Lemak', qty: 2, harga: 10 }],
    total: 20,
    bayar: 50,
    kembali: 30,
  });
  assert.equal(pushed.ok, true);
  assert.ok(await kv.get(CD_STATE_PREFIX + 'KM-ON:1', 'json'));
  assert.equal(broadcasts[broadcasts.length - 1].type, 'customer_display_updated');

  const cleared = await pushCustomerDisplayState(env, null, 'KM-ON', { status: 'idle', channel: '1' });
  assert.equal(cleared.ok, true);
  assert.equal(await kv.get(CD_STATE_PREFIX + 'KM-ON:1', 'json'), null);
  assert.equal(broadcasts[broadcasts.length - 1].type, 'customer_display_cleared');
});

await check('5. Allowlist payload & validasi QR (buang modal/HPP/alasan/staf/order_id/javascript:)', async () => {
  const clean = sanitizeCustomerDisplayPayload({
    status: 'bayar',
    channel: '1',
    nama_warung: 'Warung Aman',
    items: [{
      nama: 'Teh Tarik',
      qty: 2,
      harga: 4.5,
      modal: 1.2,
      hpp: 1.2,
      order_id: 'ORD-SECRET',
      alasan_diskon: 'teman bos',
    }],
    diskon: 1,
    pajak: 0.5,
    total: 8.5,
    bayar: 10,
    kembali: 1.5,
    modal: 99,
    hpp: 99,
    margin: 50,
    laporan: { omzet: 9999 },
    alasan_void: 'salah input',
    alasan_diskon: 'VIP',
    nama_staf: 'Ali',
    order_id: 'ORD-123',
    pin: '1234',
    token: 'secret-tok',
    email: 'bos@example.com',
    qr_url: 'javascript:alert(1)',
  }, { currency: 'MYR' });

  assert.equal(clean.items.length, 1);
  assert.deepEqual(Object.keys(clean.items[0]).sort(), ['harga', 'nama', 'qty', 'subtotal']);
  for (const forbidden of ['modal', 'hpp', 'margin', 'laporan', 'alasan_void', 'alasan_diskon', 'nama_staf', 'order_id', 'pin', 'token', 'email']) {
    assert.equal(Object.prototype.hasOwnProperty.call(clean, forbidden), false, `field terlarang '${forbidden}' bocor`);
  }
  assert.equal(clean.qr_url, '');
  assert.equal(isSafeCustomerQrUrl('http://insecure.example.com/qr.png'), false);
  assert.equal(isSafeCustomerQrUrl('https://cdn.example.com/qr.png'), true);
  assert.equal(isSafeCustomerQrUrl('data:image/png;base64,iVBORw0KGgo='), true);
});

await check('6. Isolasi WebSocket KedaiRoom & tiket /api/subscribe (role customer_display & channel)', async () => {
  const wsCd1 = makeFakeWs('customer_display', 'KM-OK', '1');
  const wsCd2 = makeFakeWs('customer_display', 'KM-OK', '2');
  const wsLayar = makeFakeWs('layar', 'KM-OK', 'Layar Status');
  const wsKasir = makeFakeWs('kasir', 'KM-OK', 'Kasir 1');
  const sockets = [wsCd1, wsCd2, wsLayar, wsKasir];
  const fakeState = {
    storage: {
      async get() { return 0; },
      async put() {},
    },
    getWebSockets() { return sockets; },
  };
  const room = new KedaiRoom(fakeState, {});

  // Event customer_display untuk channel 1 -> hanya wsCd1 yang menerima
  await room.fetch(new Request('https://kedai-room.internal/__internal/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Kedai-Internal': '1' },
    body: JSON.stringify({
      kode: 'KM-OK',
      type: 'customer_display_updated',
      data: { total: 25 },
      roles: ['customer_display', 'kasir', 'layar'],
      channel: '1',
    }),
  }));
  assert.equal(wsCd1.sent.length, 1);
  assert.equal(wsCd2.sent.length, 0);
  assert.equal(wsLayar.sent.length, 0);
  assert.equal(wsKasir.sent.length, 0);

  // Event staf -> customer_display tidak boleh menerima
  await room.fetch(new Request('https://kedai-room.internal/__internal/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Kedai-Internal': '1' },
    body: JSON.stringify({
      kode: 'KM-OK',
      type: 'order_updated',
      data: { id: 'secret' },
      roles: ['customer_display', 'kasir', 'layar'],
    }),
  }));
  assert.equal(wsCd1.sent.length, 1);
  assert.equal(wsLayar.sent.length, 0);
  assert.equal(wsKasir.sent.length, 1);

  // Client customer_display coba kirim pesan -> langsung diputus 1008 listen-only
  await room.webSocketMessage(wsCd1, JSON.stringify({ aksi: 'void' }));
  assert.equal(wsCd1.closed.code, 1008);

  // Cross-role ticket check di /api/subscribe
  const kv = createMockKv();
  await kv.put(CD_WS_TICKET_PREFIX + 'cd-t1', JSON.stringify({
    kind: 'customer_display',
    kode: 'KM-OK',
    peran: 'customer_display',
    channel: '1',
    deviceToken: 'a'.repeat(64),
    expiresAt: Date.now() + 60000,
  }));
  const env = { ADMIN_KV: kv };
  const badRoleRes = await worker.fetch(new Request('https://app.kasirmudah.app/api/subscribe?role=kasir&kode=KM-OK&ticket=cd-t1'), env, {});
  assert.equal(badRoleRes.status, 403);
});

await check('7. Audit statis customer-display.html, sw.js tetap kasirmudah-v71, tanpa polling', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'customer-display.html'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  assert.ok(sw.includes("const CACHE = 'kasirmudah-v71';"), 'CACHE sw.js wajib tetap kasirmudah-v71');
  assert.equal(html.includes('subscribe.js'), false, 'tidak boleh memuat subscribe.js staf');
  assert.equal(html.includes('license.js'), false, 'tidak boleh memuat license.js staf');
  assert.equal(html.includes('km_sesi_'), false, 'tidak boleh menyentuh sesi staf');
  assert.ok(html.includes('pointer-events: none'), 'tampilan pelanggan wajib baca-saja');
  assert.ok(html.includes('PAID_RESET_MS = 5000'), 'terima kasih wajib reset otomatis 5 detik');

  // Tidak boleh ada setInterval yang memanggil fetch
  const intervalMatches = html.match(/setInterval\s*\([^)]*\)/g) || [];
  assert.equal(intervalMatches.length, 1, 'hanya boleh 1 setInterval untuk jam lokal');
  assert.ok(intervalMatches[0].includes('updateClock'), 'satu-satunya setInterval hanya updateClock');

  // Pastikan endpoint pairing/snapshot hanya dipanggil dengan benar
  const envKv = createMockKv();
  const future = isoDateOffset(30);
  const env = {
    DB: createMockDb(
      { 'KM-SNAP': { kode_warung: 'KM-SNAP', nama_warung: 'Kedai Uji', aktif: true, tier: 'TRIAL', sampai_tanggal: future, addon_expires_json: '{}' } },
      {}
    ),
    ADMIN_KV: envKv,
  };
  const p = await startCustomerDisplayPair(env, 'KM-SNAP', '1');
  const r = await redeemCustomerDisplayPair(env, { pair_code: p.pair_code }, '2.2.2.2');
  const snap = await getCustomerDisplaySnapshot(env, r.device_token);
  assert.equal(snap.ok, true);
  assert.equal(snap.state.status, 'idle');
});

console.log(`=== RINGKASAN customer-display: ${passed}/${passed + failed} lulus ===`);
if (failed > 0) process.exit(1);
