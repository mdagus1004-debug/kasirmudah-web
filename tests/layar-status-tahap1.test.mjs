// tests/layar-status-tahap1.test.mjs
// Pengujian fondasi server Tahap 1 untuk Layar Status Pesanan (layar_status)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import worker, { KedaiRoom } from '../worker.mjs';
import {
  ADDON_PRICES_RM,
  ADDON_PRICES_IDR,
  FEATURE_ADDONS,
  SETTINGS_FEATURE_ADDONS,
  PAID_ONLY_FEATURE_ADDONS,
  checkLayarStatusAccess,
  parseAddonExpiresMap,
} from '../worker/lisensi.mjs';
import {
  aggregateLayarAntrianRows,
  publishLayarQueueUpdatesNow,
} from '../worker/layar.mjs';
import { savePaymentMeta, approvePerpanjangOrder, approveAddonOrder } from '../worker/pembayaran.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import { formatYmdInTz, addDaysYmd, DEFAULT_SHOP_TIMEZONE } from '../worker/helpers.mjs';

const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createMockD1(sqlite) {
  function makeStmt(sql, boundArgs = []) {
    return {
      bind(...args) { return makeStmt(sql, args); },
      async first(col) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...boundArgs);
        if (!row) return null;
        return col ? row[col] : { ...row };
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...boundArgs);
        return { success: true, results: rows.map((r) => ({ ...r })) };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...boundArgs);
        return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql); },
    async batch(stmts) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of stmts) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
    async exec(sql) { sqlite.exec(sql); },
  };
}

function createMockKv() {
  const store = new Map();
  return {
    store,
    async get(k, opts) {
      const v = store.has(k) ? store.get(k) : null;
      if (v === null) return null;
      return opts === 'json' || opts?.type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { store.set(k, String(v)); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const name of store.keys()) {
        if (!prefix || name.startsWith(prefix)) keys.push({ name });
      }
      return { keys, list_complete: true };
    },
  };
}

function createMockKedaiRoomNamespace() {
  const sentMessages = [];
  const socketsByKode = new Map();
  const makeNs = () => ({
    idFromName(name) { return String(name); },
    get(id) {
      const kode = String(id);
      return {
        async fetch(url, init) {
          const parsed = new URL(url);
          if (parsed.pathname === '/__internal/broadcast') {
            const body = JSON.parse(init.body || '{}');
            sentMessages.push({
              kode: body.kode,
              type: body.type,
              roles: body.roles,
              data: body.data,
            });
            return new Response(JSON.stringify({ ok: true, seq: sentMessages.length, sent: 1 }), { status: 200 });
          }
          if (parsed.pathname === '/__internal/subscribe') {
            socketsByKode.set(kode, {
              role: init.headers.get('x-shop-role'),
              kode: init.headers.get('x-shop-kode'),
              nama: init.headers.get('x-shop-nama'),
            });
            return new Response(JSON.stringify({ ok: true, mockedWsUpgrade: true, role: init.headers.get('x-shop-role'), kode: init.headers.get('x-shop-kode') }), { status: 200 });
          }
          return new Response('Not found', { status: 404 });
        },
      };
    },
  });
  return { KEDAI_ROOM: makeNs(), sentMessages, socketsByKode };
}

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.resolve('schema.sql'), 'utf8');
  sqlite.exec(schemaSql);
  const DB = createMockD1(sqlite);
  const ADMIN_KV = createMockKv();
  const room = createMockKedaiRoomNamespace();
  const env = {
    DB,
    ADMIN_KV,
    KEDAI_ROOM: room.KEDAI_ROOM,
    ADMIN_PIN: '9999',
    JWT_SECRET: 'test-layar-secret',
  };
  return { sqlite, env, sentMessages: room.sentMessages, socketsByKode: room.socketsByKode };
}

function seedLicense(sqlite, {
  kode,
  nama = 'Warung Test',
  tier = 'RM 59',
  aktif = 1,
  status = 'aktif',
  sampai,
  negara = 'MY',
  mata_uang = 'MYR',
  addon_expires_json = '',
  pinHash = 'hash1234',
}) {
  const now = new Date().toISOString();
  const tz = negara === 'ID' ? 'Asia/Jakarta' : 'Asia/Kuala_Lumpur';
  const simbol = negara === 'ID' ? 'Rp' : 'RM';
  const sen = negara === 'ID' ? '0' : '2';
  sqlite.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, negara, mata_uang, addon_expires_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('lic_' + kode, kode, nama, `bos@${kode.toLowerCase()}.test`, pinHash, aktif, sampai, tier, 'bulanan', '', 1, 3, 3, 3, 30, 300, 0, 0, status, '', negara, mata_uang, addon_expires_json, now, now);
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'neg_' + kode, 'negara_' + kode, JSON.stringify({ negara }), now, now
  );
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'mu_' + kode, 'mata_uang_' + kode, JSON.stringify({ simbol, sen }), now, now
  );
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'tz_' + kode, 'tz_' + kode, JSON.stringify({ tz }), now, now
  );
}

function seedLayarAddonActive(sqlite, kode, expiresYmd) {
  const now = new Date().toISOString();
  sqlite.prepare('UPDATE licenses SET addon_expires_json = ? WHERE kode_warung = ?').run(
    JSON.stringify({ layar_status: expiresYmd }), kode
  );
  const existing = sqlite.prepare('SELECT id, value FROM settings WHERE "key" = ?').get('addons_' + kode);
  if (existing) {
    const obj = JSON.parse(existing.value || '{}');
    obj.layar_status = true;
    sqlite.prepare('UPDATE settings SET value = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(obj), now, existing.id);
  } else {
    sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      'add_' + kode, 'addons_' + kode, JSON.stringify({ layar_status: true }), now, now
    );
  }
}

async function callApi(env, method, urlPath, body = null, headers = {}) {
  const req = new Request('https://example.test' + urlPath, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const waits = [];
  const res = await worker.fetch(req, env, { waitUntil(p) { waits.push(Promise.resolve(p)); } });
  await Promise.all(waits);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  PASS:', name);
  } catch (err) {
    failed++;
    console.error('  FAIL:', name, '-', err && err.message ? err.message : err);
  }
}

console.log('=== TEST LAYAR STATUS TAHAP 1 ===');

await check('1. Harga & registrasi add-on layar_status: MY RM 15, ID Rp 45.000', async () => {
  assert.equal(ADDON_PRICES_RM.layar_status, 15);
  assert.equal(ADDON_PRICES_IDR.layar_status, 45000);
  assert.equal(FEATURE_ADDONS.has('layar_status'), true);
  assert.equal(SETTINGS_FEATURE_ADDONS.has('layar_status'), true);
  assert.equal(PAID_ONLY_FEATURE_ADDONS.has('layar_status'), true);

  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  const pinHash = await hashPin('1234');
  seedLicense(sqlite, { kode: 'LS-MY', nama: 'Kedai Malaysia', tier: 'RM 99', sampai: future, negara: 'MY', mata_uang: 'MYR', pinHash });
  seedLicense(sqlite, { kode: 'LS-ID', nama: 'Warung Indonesia', tier: 'RM 59', sampai: future, negara: 'ID', mata_uang: 'IDR', pinHash });

  const tokMy = await createShopSession(env, { kode_warung: 'LS-MY', peran: 'bos', nama: 'Bos MY' });
  const tokId = await createShopSession(env, { kode_warung: 'LS-ID', peran: 'bos', nama: 'Bos ID' });

  const reqMy = await callApi(env, 'POST', '/api/addon/request', { kode_warung: 'LS-MY', jenis_addon: 'layar_status' }, { 'X-Shop-Token': tokMy });
  assert.equal(reqMy.status, 200, JSON.stringify(reqMy));
  assert.equal(reqMy.data.mata_uang, 'MYR');
  assert.equal(reqMy.data.harga_paket, 15);
  assert.equal(reqMy.data.harga_paket_tampilan, 15);
  assert.ok(reqMy.data.row.paket.includes('RM 15/bln'));

  const reqId = await callApi(env, 'POST', '/api/addon/request', { kode_warung: 'LS-ID', jenis_addon: 'layar_status' }, { 'X-Shop-Token': tokId });
  assert.equal(reqId.status, 200, JSON.stringify(reqId));
  assert.equal(reqId.data.mata_uang, 'IDR');
  assert.equal(reqId.data.harga_paket, 15);
  assert.equal(reqId.data.harga_paket_tampilan, 45000);
  assert.ok(reqId.data.row.paket.includes('Rp45.000/bln'));

  // Setujui add-on MY agar layar_status aktif
  await callApi(env, 'POST', '/api/payment/submit-proof', {
    type: 'addon', reqId: reqMy.data.row.id, kode_warung: 'LS-MY',
    jumlah_dibayar: 15, tanggal_bayar: today, bukti_bayar: VALID_TINY_PNG,
  }, { 'X-Shop-Token': tokMy });
  const apMy = await approveAddonOrder(env, { rowId: reqMy.data.row.id, oleh: 'Admin' });
  assert.equal(apMy.ok, true, JSON.stringify(apMy));
  const checkMy = await checkLayarStatusAccess(env, 'LS-MY');
  assert.equal(checkMy.ok, true);

  sqlite.close();
});

await check('2. 403 LAYAR_ADDON_TIDAK_AKTIF saat add-on tidak aktif, expired, lisensi mati, atau RM 99 tanpa beli; TRIAL aktif diberi akses', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  const past = addDaysYmd(today, -1);

  seedLicense(sqlite, { kode: 'LS-NO', tier: 'RM 99', sampai: future });
  seedLicense(sqlite, { kode: 'LS-TR', tier: 'TRIAL', sampai: future });
  seedLicense(sqlite, { kode: 'LS-EXP', tier: 'RM 59', sampai: future });
  seedLayarAddonActive(sqlite, 'LS-EXP', past);
  seedLicense(sqlite, { kode: 'LS-OFF', tier: 'RM 59', aktif: 0, sampai: future });
  seedLayarAddonActive(sqlite, 'LS-OFF', future);

  const accTr = await checkLayarStatusAccess(env, 'LS-TR');
  assert.equal(accTr.ok, true, 'LS-TR aktif harus diberi akses');
  assert.equal(accTr.status, 200);

  for (const kode of ['LS-NO', 'LS-EXP', 'LS-OFF']) {
    const acc = await checkLayarStatusAccess(env, kode);
    assert.equal(acc.ok, false, kode + ' harus ditolak');
    assert.equal(acc.code, 'LAYAR_ADDON_TIDAK_AKTIF');

    const tRes = await callApi(env, 'POST', '/api/layar-subscribe-ticket', { kode_warung: kode });
    assert.equal(tRes.status, 403, kode + ' ticket harus 403');
    assert.equal(tRes.data.code, 'LAYAR_ADDON_TIDAK_AKTIF');

    const sRes = await callApi(env, 'GET', '/api/layar-snapshot?kode=' + kode);
    assert.equal(sRes.status, 403, kode + ' snapshot harus 403');
    assert.equal(sRes.data.code, 'LAYAR_ADDON_TIDAK_AKTIF');
  }
  sqlite.close();
});

await check('3. Peran layar terisolasi: tidak bisa akses endpoint staf & tiket layar/staf tidak bisa saling tukar', async () => {
  const { sqlite, env, socketsByKode } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  seedLicense(sqlite, { kode: 'LS-SEC', tier: 'RM 59', sampai: future });
  seedLayarAddonActive(sqlite, 'LS-SEC', future);

  // Sesi palsu berperan 'layar' tidak boleh diterima endpoint staf
  const layarFakeTok = await createShopSession(env, { kode_warung: 'LS-SEC', peran: 'layar', nama: 'TV' });
  for (const [ep, body] of [
    ['/api/order/create', { kode_warung: 'LS-SEC', meja: 'Meja 1', menu: 'Nasi', qty: 1 }],
    ['/api/order/update', { kode_warung: 'LS-SEC', id: 'ord_1', status: 'siap' }],
    ['/api/pengaturan/get', { kode_warung: 'LS-SEC' }],
    ['/api/subscribe-ticket', { kode_warung: 'LS-SEC' }],
    ['/api/bahan/list', { kode_warung: 'LS-SEC' }],
  ]) {
    const r = await callApi(env, 'POST', ep, body, { 'X-Shop-Token': layarFakeTok });
    assert.equal(r.status === 401 || r.status === 403, true, `${ep} harus tolak peran layar, dapat ${r.status}`);
  }

  // Tiket layar berhasil diterbitkan tanpa token staf
  const layarTicketRes = await callApi(env, 'POST', '/api/layar-subscribe-ticket', { kode_warung: 'LS-SEC' });
  assert.equal(layarTicketRes.status, 200);
  assert.equal(layarTicketRes.data.role, 'layar');
  const layarTicket = layarTicketRes.data.ticket;

  // Tiket layar DITOLAK bila dipakai untuk peran staf (dapur/kasir/bos)
  const crossStaff = await callApi(env, 'GET', `/api/subscribe?kode=LS-SEC&ticket=${layarTicket}&role=dapur`, null, { Upgrade: 'websocket' });
  assert.equal(crossStaff.status, 403, 'Tiket layar wajib ditolak untuk peran staf');

  // Tiket layar SAH diterima untuk peran layar
  const okLayar = await callApi(env, 'GET', `/api/subscribe?kode=LS-SEC&ticket=${layarTicket}&role=layar`, null, { Upgrade: 'websocket' });
  assert.equal(okLayar.status, 200);
  assert.equal(socketsByKode.get('LS-SEC').role, 'layar');

  // Tiket dapur DITOLAK bila dipakai untuk peran layar
  const dapurTok = await createShopSession(env, { kode_warung: 'LS-SEC', peran: 'dapur', nama: 'Chef' });
  const dapurTicketRes = await callApi(env, 'POST', '/api/subscribe-ticket', { kode_warung: 'LS-SEC' }, { 'X-Shop-Token': dapurTok });
  assert.equal(dapurTicketRes.status, 200);
  const crossLayar = await callApi(env, 'GET', `/api/subscribe?kode=LS-SEC&ticket=${dapurTicketRes.data.ticket}&role=layar`, null, { Upgrade: 'websocket' });
  assert.equal(crossLayar.status, 403, 'Tiket dapur wajib ditolak untuk peran layar');

  sqlite.close();
});

await check('4. Agregasi D-25: tidak SIAP kalau 1 item masih baru/masak; SIAP kalau semua item non-batal siap', async () => {
  const now = new Date().toISOString();
  // D-25: Nasi Goreng sudah siap, Es Teh masih baru -> SEDANG_DISIAPKAN
  const list1 = aggregateLayarAntrianRows([
    { no_antrian: 'D-25', status: 'siap', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-25', status: 'baru', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-26', status: 'tunggu', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: '', status: 'siap', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
  ]);
  assert.equal(list1.length, 1);
  assert.equal(list1[0].no_antrian, 'D-25');
  assert.equal(list1[0].status_layar, 'SEDANG_DISIAPKAN');

  // D-25: Nasi Goreng siap, Es Teh masih masak -> tetap SEDANG_DISIAPKAN
  const list2 = aggregateLayarAntrianRows([
    { no_antrian: 'D-25', status: 'siap', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-25', status: 'masak', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
  ]);
  assert.equal(list2.length, 1);
  assert.equal(list2[0].status_layar, 'SEDANG_DISIAPKAN');

  // D-25: Nasi Goreng siap, Es Teh siap (1 item batal diabaikan) -> SUDAH_SIAP
  const list3 = aggregateLayarAntrianRows([
    { no_antrian: 'D-25', status: 'siap', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-25', status: 'siap', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-25', status: 'batal', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
  ]);
  assert.equal(list3.length, 1);
  assert.equal(list3[0].no_antrian, 'D-25');
  assert.equal(list3[0].status_layar, 'SUDAH_SIAP');
  assert.equal(list3[0].tipe, 'dine');

  // D-25: semua selesai atau batal -> hilang dari daftar
  const list4 = aggregateLayarAntrianRows([
    { no_antrian: 'D-25', status: 'selesai', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
    { no_antrian: 'D-25', status: 'batal', items: JSON.stringify({ tip: 'dine' }), created_at: now, updated_at: now },
  ]);
  assert.equal(list4.length, 0);
});

await check('5. Payload broadcast layar & KedaiRoom memblokir data sensitif (menu/harga/total/meja/pelayan/catatan/bayar)', async () => {
  const { sqlite, env, sentMessages } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  const now = new Date().toISOString();
  seedLicense(sqlite, { kode: 'LS-PRIV', nama: 'Restoran Aman', tier: 'RM 59', sampai: future });
  seedLayarAddonActive(sqlite, 'LS-PRIV', future);

  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, pelayan, kasir, bayar, items, no_antrian, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('o_priv_1', 'LS-PRIV', 'Meja 8', 'Nasi Lemak Rahasia', 2, 'siap', '15', '30', 'QR: Ahmad Rahasia', 'Kasir Ani', 'DuitNow', JSON.stringify({ tip: 'takeaway', c: 'tanpa sambal' }), 'T-07', now, now);

  await publishLayarQueueUpdatesNow(env, null, 'LS-PRIV', ['T-07']);
  assert.equal(sentMessages.length, 1);
  const msg = sentMessages[0];
  assert.equal(msg.type, 'status_antrian_updated');
  assert.deepEqual(msg.roles, ['layar']);
  assert.deepEqual(Object.keys(msg.data).sort(), ['no_antrian', 'status_layar', 'tipe', 'ts']);
  assert.equal(msg.data.no_antrian, 'T-07');
  assert.equal(msg.data.tipe, 'takeaway');
  assert.equal(msg.data.status_layar, 'SUDAH_SIAP');
  const rawJson = JSON.stringify(msg.data);
  for (const forbidden of ['menu', 'harga', 'total', 'meja', 'pelayan', 'catatan', 'bayar', 'kasir', 'Ahmad', 'Nasi Lemak', 'sambal', 'DuitNow']) {
    assert.equal(rawJson.includes(forbidden), false, 'Payload layar tidak boleh berisi ' + forbidden);
  }

  // KedaiRoom defense-in-depth: event order_created/order_updated tidak pernah dikirim ke socket 'layar'
  const deliveredLayar = [];
  const deliveredDapur = [];
  const makeWs = (role, bucket) => ({
    deserializeAttachment: () => ({ kode: 'LS-PRIV', role, nama: role }),
    send(payload) { bucket.push(JSON.parse(payload)); },
  });
  const room = new KedaiRoom({
    storage: { get: async () => 0, put: async () => {} },
    getWebSockets: () => [makeWs('layar', deliveredLayar), makeWs('dapur', deliveredDapur)],
    getTags: () => [],
  }, env);

  await room.fetch(new Request('https://kedai-room.internal/__internal/broadcast', {
    method: 'POST',
    headers: { 'x-kedai-internal': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kode: 'LS-PRIV',
      type: 'order_created',
      roles: ['bos', 'kasir', 'pelayan', 'dapur', 'layar'],
      data: { menu: 'Rahasia', harga: '99', total: '99', meja: 'Meja 1', pelayan: 'QR: Budi' },
    }),
  }));
  assert.equal(deliveredLayar.length, 0, 'Socket layar tidak boleh terima order_created');
  assert.equal(deliveredDapur.length, 1, 'Socket dapur tetap terima order_created');

  await room.fetch(new Request('https://kedai-room.internal/__internal/broadcast', {
    method: 'POST',
    headers: { 'x-kedai-internal': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kode: 'LS-PRIV',
      type: 'status_antrian_updated',
      roles: ['layar', 'dapur'],
      data: { no_antrian: 'T-07', tipe: 'takeaway', status_layar: 'SUDAH_SIAP', ts: now },
    }),
  }));
  assert.equal(deliveredLayar.length, 1, 'Socket layar terima status_antrian_updated');
  assert.equal(deliveredDapur.length, 1, 'Socket dapur tidak terima status_antrian_updated');

  sqlite.close();
});

await check('6. GET /api/layar-snapshot ringkas, tidak kirim menus/orders/rekening, dan ikuti fallback nama_warung', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 20);
  const now = new Date().toISOString();
  seedLicense(sqlite, { kode: 'LS-SNAP', nama: 'Nama Dari License', tier: 'RM 59', sampai: future });
  seedLayarAddonActive(sqlite, 'LS-SNAP', future);

  sqlite.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, no_wa, qr_bayar_url, katalog_aktif, jam_buka, banner_promo, no_rekening, nama_bank, nama_pemilik, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pg_snap', 'LS-SNAP', 'Restoran Pengaturan', 'Buka', '0123456789', 'https://qr.test', 1, '08-22', '', '1234567890', 'Maybank', 'Pemilik Rahasia', now, now);

  sqlite.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('mn_snap', 'LS-SNAP', 'Menu Rahasia', 25, 10, 'Dapur', 'Makanan', 10, 0, '', now, now);

  sqlite.prepare(
    'INSERT INTO orders (id, kedai, meja, menu, qty, status, harga, total, pelayan, kasir, bayar, items, no_antrian, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('o_snap_1', 'LS-SNAP', 'Meja 3', 'Menu Rahasia', 1, 'siap', '25', '25', 'QR: Pelanggan Rahasia', 'Kasir', 'Tunai', JSON.stringify({ tip: 'dine' }), 'D-12', now, now);

  const res1 = await callApi(env, 'GET', '/api/layar-snapshot?kode=LS-SNAP');
  assert.equal(res1.status, 200);
  assert.deepEqual(Object.keys(res1.data).sort(), ['daftar_antrian', 'nama_warung', 'ok']);
  assert.equal(res1.data.nama_warung, 'Restoran Pengaturan');
  assert.equal(res1.data.daftar_antrian.length, 1);
  assert.deepEqual(Object.keys(res1.data.daftar_antrian[0]).sort(), ['no_antrian', 'status_layar', 'ts']);
  const rawSnap = JSON.stringify(res1.data);
  for (const forbidden of ['menus', 'orders', 'no_rekening', 'Maybank', '0123456789', 'Pemilik Rahasia', 'Menu Rahasia', 'Pelanggan Rahasia', 'Meja 3', 'Tunai', '25']) {
    assert.equal(rawSnap.includes(forbidden), false, 'Snapshot tidak boleh berisi ' + forbidden);
  }

  // Fallback ke licenses.nama_warung bila pengaturan.nama_warung kosong
  sqlite.prepare('UPDATE pengaturan SET nama_warung = ? WHERE kedai = ?').run('', 'LS-SNAP');
  const res2 = await callApi(env, 'GET', '/api/layar-snapshot?kode=LS-SNAP');
  assert.equal(res2.data.nama_warung, 'Nama Dari License');

  // Fallback ke kode_warung bila keduanya kosong
  sqlite.prepare('UPDATE licenses SET nama_warung = ? WHERE kode_warung = ?').run('', 'LS-SNAP');
  const res3 = await callApi(env, 'GET', '/api/layar-snapshot?kode=LS-SNAP');
  assert.equal(res3.data.nama_warung, 'LS-SNAP');

  sqlite.close();
});

await check('7. Perpanjang paket TIDAK menghapus addon_expires_json layar_status yang masih aktif (dan tetap hapus add-on kedaluwarsa)', async () => {
  const { sqlite, env } = createEnv();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const expFuture = addDaysYmd(today, 25);
  const expPast = addDaysYmd(today, -2);
  const now = new Date().toISOString();

  seedLicense(sqlite, { kode: 'LS-REN', tier: 'RM 59', sampai: addDaysYmd(today, 5), negara: 'MY', mata_uang: 'MYR' });
  sqlite.prepare('UPDATE licenses SET addon_expires_json = ? WHERE kode_warung = ?').run(
    JSON.stringify({ layar_status: expFuture, grow: expPast }), 'LS-REN'
  );
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'add_ren', 'addons_LS-REN', JSON.stringify({ layar_status: true, grow: true }), now, now
  );

  sqlite.prepare(
    'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run('pp_ls_ren', 'LS-REN', 'bos@ls-ren.test', 'RM 59 (Bulanan)', 30, 'Menunggu Verifikasi', today, now, now);
  await savePaymentMeta(env, 'perpanjang', 'pp_ls_ren', {
    reqId: 'pp_ls_ren', type: 'perpanjang', kode_warung: 'LS-REN',
    paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan',
    mata_uang: 'MYR', harga_paket: 59, jumlah_dibayar: 59,
    bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
  });

  const ap = await approvePerpanjangOrder(env, { reqId: 'pp_ls_ren', kode: 'LS-REN', oleh: 'Admin' });
  assert.equal(ap.ok, true, JSON.stringify(ap));

  const licAfter = sqlite.prepare('SELECT addon_expires_json FROM licenses WHERE kode_warung = ?').get('LS-REN');
  const expAfter = parseAddonExpiresMap(licAfter.addon_expires_json);
  assert.equal(expAfter.layar_status, expFuture, 'addon_expires_json.layar_status yang masih jalan wajib tetap utuh');
  assert.equal(expAfter.grow, undefined, 'addon_expires_json.grow yang sudah kedaluwarsa harus dibersihkan');

  const setAfter = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_LS-REN').value);
  assert.equal(setAfter.layar_status, true);
  assert.equal(setAfter.grow, undefined);

  const accAfter = await checkLayarStatusAccess(env, 'LS-REN');
  assert.equal(accAfter.ok, true, 'Layar status harus tetap bisa diakses setelah perpanjang paket');

  sqlite.close();
});

console.log(`=== HASIL LAYAR STATUS TAHAP 1: ${passed} lulus, ${failed} gagal ===`);
if (failed > 0) process.exit(1);
