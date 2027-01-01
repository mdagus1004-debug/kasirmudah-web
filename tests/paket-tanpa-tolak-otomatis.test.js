// tests/paket-tanpa-tolak-otomatis.test.js
// Tes server-side & UI untuk Paket TANPA-TOLAK-OTOMATIS:
// 1. Nominal tidak cocok -> tetap Menunggu Verifikasi, wajib_manual=true, tidak aktif, Telegram PERLU VERIFIKASI MANUAL
// 2. Tanggal resi lama & AI gagal/timeout -> tetap Menunggu Verifikasi, wajib_manual=true dengan alasan spesifik
// 3. File bukti sama (SHA-256) pada warung sama & warung berbeda -> wajib_manual=true, alasan bukti duplikat + ID pembanding
// 4. Nomor referensi sama dengan file berbeda (termasuk pembanding Menunggu Verifikasi) -> wajib_manual=true + ID pembanding
// 5. Duplikat dari pesanan Dibatalkan atau Ditolak -> TIDAK dianggap duplikat, auto-approve tetap berjalan
// 6. Pesanan bersih lulus semua syarat -> auto-approve penuh (Aktif, verifikasi_akhir_status='belum', Telegram BELUM VERIFIKASI AKHIR ADMIN)
// 7. Admin approve manual pesanan bertanda -> Aktif, wajib_manual dibersihkan, audit log mencatat alasan & ID pembanding
// 8. Respons bos (/api/payment/status & /api/payment/submit-proof) tidak membocorkan tanda internal apapun
// 9. Upload ulang bukti bersih saat Menunggu Verifikasi -> bukti lama di bukti_riwayat, flag dibersihkan, bukti baru auto-approve
// 10. Upload ulang ke pesanan sudah diputuskan admin (Aktif/Ditolak/Dibatalkan) -> ditolak 409
// 11. Pengingat Telegram 6 jam: tidak kirim sebelum 6 jam, kirim sekali sesudah 6 jam, tidak dobel, tidak untuk auto-approve, reset saat upload ulang
// 12. Cek statis versi cache/UI: bayar-lisensi.js?v=4, kasirmudah-v32, admin_perpanjang.html tampilkan badge/alasan/duplikat/riwayat bukti

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import {
  PAYMENT_STATUS,
  getPaymentMeta,
  savePaymentMeta,
  computeProofHash,
  findDuplicateNomorRujukan,
  evaluasiResiOtomatis,
  checkAndSendWajibManualReminders,
  maybeCheckWajibManualReminders,
  WAJIB_MANUAL_REMINDER_MS,
  WAJIB_MANUAL_REMINDER_THROTTLE_MS,
} from '../worker/pembayaran.mjs';
import { formatYmdInTz, addDaysYmd } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Dua gambar PNG 1x1 valid berbeda byte
const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PNG_B = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_C = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        return { success: true, results: sqlite.prepare(sql).all(...params), meta: { changes: 0 } };
      },
      async first(colName) {
        const row = sqlite.prepare(sql).get(...params);
        if (!row) return null;
        return colName !== undefined ? row[colName] : row;
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
        return {
          success: true,
          results: [],
          meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
        };
      },
    };
  }
  return {
    prepare(sql) { return makeStmt(sql, []); },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          out.push(upper.startsWith('SELECT') || upper.startsWith('PRAGMA') ? await s.all() : await s.run());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) { sqlite.exec(sql); return { success: true }; },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') { try { return JSON.parse(val); } catch (_) { return null; } }
      return val;
    },
    async put(k, v) { map.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

function makeMockR2() {
  const map = new Map();
  return {
    _map: map,
    async put(key, body, opts = {}) {
      const bytes = body instanceof Uint8Array
        ? new Uint8Array(body)
        : (body instanceof ArrayBuffer ? new Uint8Array(body.slice(0)) : new Uint8Array(Buffer.from(body || '')));
      map.set(key, { bytes, httpMetadata: opts.httpMetadata || {}, customMetadata: opts.customMetadata || {} });
    },
    async get(key) {
      if (!map.has(key)) return null;
      const entry = map.get(key);
      return {
        body: entry.bytes,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
        size: entry.bytes.byteLength,
        async arrayBuffer() {
          return entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength);
        },
      };
    },
    async delete(key) { map.delete(key); },
  };
}

function createHarness() {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
  sqlite.exec(schemaSql);
  const mig0028Sql = fs.readFileSync(path.join(ROOT, 'migrations', '0028_payment_proof_index.sql'), 'utf8');
  sqlite.exec(mig0028Sql);
  const DB = makeSqliteD1(sqlite);
  const telegramSent = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url || '');
    if (u.includes('api.telegram.org')) {
      let body = {};
      try { body = JSON.parse(String(init.body || '{}')); } catch (_) {}
      telegramSent.push({ url: u, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: telegramSent.length } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return origFetch(url, init);
  };

  let aiHandler = async () => ({ response: JSON.stringify({}) });
  const env = {
    DB,
    ADMIN_KV: makeMockKv(),
    RESI_BUCKET: makeMockR2(),
    ADMIN_PASSWORD: 'test-admin-password',
    SESSION_SECRET: 'sess-secret-tanpa-tolak-123456',
    TELEGRAM_BOT_TOKEN: 'tg-token-test',
    TELEGRAM_CHAT_ID: '123456789',
    TELEGRAM_WEBHOOK_SECRET: 'tg-wh-secret',
    AI: { run: async (model, opts) => aiHandler(model, opts) },
  };

  const restore = () => { globalThis.fetch = origFetch; sqlite.close(); };
  return { sqlite, env, telegramSent, setAi: (fn) => { aiHandler = fn; }, restore };
}

async function seedShop(env, { kode, nama, negara = 'MY', tier = 'RM 29', sampai, pin = '1234', email }) {
  const todayMy = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
  const now = new Date().toISOString();
  const exp = sampai || addDaysYmd(todayMy, 10);
  const pinHash = await hashPin(pin);
  const id = 'lic_' + kode.toLowerCase();
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, status, induk_kode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 1, 2, 1, 1, 15, 150, 0, ?, ?, ?, ?)'
  ).bind(id, kode, nama || ('Warung ' + kode), email || (kode.toLowerCase() + '@test.local'), pinHash, exp, tier, 'bulanan', tier + ' Bulanan', 'aktif', '', now, now).run();
  await env.DB.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('set_neg_' + kode.toLowerCase(), 'negara_' + kode, JSON.stringify({ negara, mata_uang: negara === 'ID' ? 'IDR' : 'MYR', terkunci: true }), now, now).run();
  await env.DB.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('set_cur_' + kode.toLowerCase(), 'mata_uang_' + kode, JSON.stringify({ simbol: negara === 'ID' ? 'Rp' : 'RM', kode: negara === 'ID' ? 'IDR' : 'MYR', sen: negara === 'ID' ? '0' : '2', terkunci: true }), now, now).run();
  await env.DB.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind('set_tz_' + kode.toLowerCase(), 'tz_' + kode, JSON.stringify({ tz: negara === 'ID' ? 'Asia/Jakarta' : 'Asia/Kuala_Lumpur' }), now, now).run();
  return id;
}

async function loginAdmin(env) {
  const r = await reqJson(env, '/api/admin/login', 'POST', { password: env.ADMIN_PASSWORD });
  assert.equal(r.status, 200, 'Login admin gagal: ' + JSON.stringify(r.body));
  return r.body.token;
}

async function reqJson(env, pathUrl, method = 'POST', body = null, headers = {}) {
  const waitPromises = [];
  const ctx = { waitUntil(p) { waitPromises.push(Promise.resolve(p).catch(() => {})); } };
  const req = new Request('https://kasirmudah.app' + pathUrl, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(waitPromises);
  let json = {};
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json };
}

async function loginBos(env, kode, pin = '1234') {
  const r = await reqJson(env, '/api/auth/login-pin', 'POST', { kode_warung: kode, pin, peran: 'bos' });
  assert.equal(r.status, 200, 'Login bos gagal: ' + JSON.stringify(r.body));
  return r.body.token;
}

const FORBIDDEN_BOSS_FIELDS = [
  'wajib_manual', 'wajib_manual_alasan', 'wajib_manual_sejak',
  'wajib_manual_duplikat_id', 'wajib_manual_duplikat_nomor', 'wajib_manual_duplikat_kode',
  'wajib_manual_diloloskan', 'wajib_manual_alasan_sebelumnya', 'wajib_manual_duplikat_sebelumnya',
  'perlu_admin', 'ai_status', 'ai_alasan', 'ai_resi', 'ai_dibaca_pada',
  'bukti_bayar', 'bukti_hash', 'bukti_versi', 'bukti_riwayat',
  'nomor_rujukan', 'pengingat_manual_dikirim_pada', 'pengingat_manual_sent',
];

function assertNoBossLeak(orderObj, label = '') {
  for (const field of FORBIDDEN_BOSS_FIELDS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(orderObj, field),
      false,
      `${label}: respons bos tidak boleh membocorkan ${field}`
    );
  }
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  PASS:', name);
  } catch (err) {
    failed++;
    console.error('  FAIL:', name, '\n   ', err.stack || err.message);
  }
}

console.log('=== Paket TANPA-TOLAK-OTOMATIS ===');

await test('1. Nominal tidak cocok -> Menunggu Verifikasi, wajib_manual=true, Telegram PERLU VERIFIKASI MANUAL, tidak aktif', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-TT1', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-TT1');
    const cr = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-TT1', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    assert.equal(cr.status, 200, JSON.stringify(cr.body));
    const reqId = cr.body.row.id;

    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 15, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-NOM-001', status_transaksi: 'berjaya', yakin: true,
      }),
    }));

    const sub = await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-TT1',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });
    assert.equal(sub.status, 200);
    assertNoBossLeak(sub.body.row, 'submit-proof nominal tidak cocok');

    const row = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqId).first();
    assert.equal(row.status, PAYMENT_STATUS.WAITING_VERIFICATION, 'Tidak boleh ditolak otomatis');

    const meta = await getPaymentMeta(h.env, 'perpanjang', reqId);
    assert.equal(meta.wajib_manual, true);
    assert.ok(String(meta.wajib_manual_alasan || '').includes('nominal tidak cocok'), 'Alasan harus memuat nominal tidak cocok: ' + meta.wajib_manual_alasan);
    assert.ok(String(meta.bukti_hash || '').length === 64, 'bukti_hash SHA-256 wajib disimpan');
    assert.equal(meta.nomor_rujukan, 'REFNOM001');

    assert.ok(h.telegramSent.length >= 1, 'Notifikasi Telegram wajib terkirim');
    const tgText = h.telegramSent[h.telegramSent.length - 1].body.text || '';
    assert.ok(tgText.includes('PERLU VERIFIKASI MANUAL'), 'Telegram wajib bertanda PERLU VERIFIKASI MANUAL');
    assert.ok(tgText.includes(reqId), 'Telegram wajib memuat ID pesanan');
    assert.ok(tgText.includes('nominal tidak cocok'), 'Telegram wajib memuat alasan');
  } finally { h.restore(); }
});

await test('2. Tanggal resi lama & AI gagal/timeout -> tetap Menunggu Verifikasi, wajib_manual=true dengan alasan spesifik', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const oldDate = addDaysYmd(today, -15);
    await seedShop(h.env, { kode: 'KM-TT2', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-TT2');

    // A: tanggal resi lama
    const crA = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-TT2', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqIdA = crA.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: oldDate,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-OLD-001', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: reqIdA, kode_warung: 'KM-TT2',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });
    const rowA = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqIdA).first();
    const metaA = await getPaymentMeta(h.env, 'perpanjang', reqIdA);
    assert.equal(rowA.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assert.equal(metaA.wajib_manual, true);
    assert.ok(String(metaA.wajib_manual_alasan || '').includes('tanggal resi lama'));

    // B: AI error / tidak terbaca
    const crB = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-TT2', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqIdB = crB.body.row.id;
    h.setAi(async () => { throw new Error('timeout reading image'); });
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: reqIdB, kode_warung: 'KM-TT2',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
    }, { 'X-Shop-Token': tok });
    const rowB = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqIdB).first();
    const metaB = await getPaymentMeta(h.env, 'perpanjang', reqIdB);
    assert.equal(rowB.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assert.equal(metaB.wajib_manual, true);
    assert.ok(String(metaB.wajib_manual_alasan || '').includes('resi tidak terbaca'));
    assert.ok(String(metaB.bukti_hash || '').length === 64, 'Hash tetap tersimpan meski AI gagal');
  } finally { h.restore(); }
});

await test('3. File bukti sama (SHA-256) pada warung sama & beda -> wajib_manual=true + bukti duplikat + ID pembanding', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-DUPA', negara: 'MY', tier: 'RM 29' });
    await seedShop(h.env, { kode: 'KM-DUPB', negara: 'MY', tier: 'RM 29' });
    const tokA = await loginBos(h.env, 'KM-DUPA');
    const tokB = await loginBos(h.env, 'KM-DUPB');

    // Pesanan 1 bersih -> Aktif
    const c1 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-DUPA', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokA });
    const id1 = c1.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-UNIK-1', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id1, kode_warung: 'KM-DUPA',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tokA });
    const m1 = await getPaymentMeta(h.env, 'perpanjang', id1);
    assert.equal(m1.status, PAYMENT_STATUS.ACTIVE);

    // Pesanan 2 di warung SAMA dengan file PNG_A sama tapi rujukan berbeda
    const c2 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-DUPA', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokA });
    const id2 = c2.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-UNIK-2', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id2, kode_warung: 'KM-DUPA',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tokA });
    const r2 = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(id2).first();
    const m2 = await getPaymentMeta(h.env, 'perpanjang', id2);
    assert.equal(r2.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assert.equal(m2.wajib_manual, true);
    assert.ok(String(m2.wajib_manual_alasan || '').includes('bukti duplikat'));
    assert.equal(m2.wajib_manual_duplikat_id, id1);

    // Pesanan 3 di warung BERBEDA dengan file PNG_A sama
    const c3 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-DUPB', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokB });
    const id3 = c3.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-UNIK-3', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id3, kode_warung: 'KM-DUPB',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tokB });
    const r3 = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(id3).first();
    const m3 = await getPaymentMeta(h.env, 'perpanjang', id3);
    assert.equal(r3.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assert.equal(m3.wajib_manual, true);
    assert.ok(String(m3.wajib_manual_alasan || '').includes('bukti duplikat'));
    assert.ok(m3.wajib_manual_duplikat_id === id1 || m3.wajib_manual_duplikat_id === id2);
    const lastTg = h.telegramSent[h.telegramSent.length - 1].body.text || '';
    assert.ok(lastTg.includes('PERLU VERIFIKASI MANUAL'));
    assert.ok(lastTg.includes('Pembanding duplikat:'));
  } finally { h.restore(); }
});

await test('4. Nomor referensi sama dengan file berbeda (termasuk pembanding Menunggu Verifikasi) -> wajib_manual=true + ID pembanding', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-RF1', negara: 'MY', tier: 'RM 29' });
    await seedShop(h.env, { kode: 'KM-RF2', negara: 'MY', tier: 'RM 29' });
    const tok1 = await loginBos(h.env, 'KM-RF1');
    const tok2 = await loginBos(h.env, 'KM-RF2');

    // Pesanan 1: Menunggu Verifikasi (nominal kurang), menyimpan rujukan REF-KEMBAR-99
    const c1 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-RF1', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok1 });
    const id1 = c1.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 20, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-KEMBAR-99', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id1, kode_warung: 'KM-RF1',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok1 });

    // Pesanan 2: file PNG_B berbeda, tapi rujukan sama REF-KEMBAR-99
    const c2 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-RF2', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok2 });
    const id2 = c2.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-KEMBAR-99', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id2, kode_warung: 'KM-RF2',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
    }, { 'X-Shop-Token': tok2 });

    const r2 = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(id2).first();
    const m2 = await getPaymentMeta(h.env, 'perpanjang', id2);
    assert.equal(r2.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assert.equal(m2.wajib_manual, true);
    assert.ok(String(m2.wajib_manual_alasan || '').includes('bukti duplikat'));
    assert.equal(m2.wajib_manual_duplikat_id, id1);
  } finally { h.restore(); }
});

await test('5. Duplikat dari pesanan Dibatalkan atau Ditolak -> TIDAK dihitung duplikat, auto-approve berjalan', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-IGN', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-IGN');
    const hashA = await computeProofHash(PNG_A);

    // Seed pesanan Ditolak & Dibatalkan yang punya hash PNG_A & rujukan REF-BEKAS
    const now = new Date().toISOString();
    for (const [id, st] of [['old_rej', 'Ditolak'], ['old_can', 'Dibatalkan']]) {
      await h.env.DB.prepare(
        'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)'
      ).bind(id, 'KM-IGN', 'ign@test.local', 'RM 29 Bulanan', st, today, now, now).run();
      await savePaymentMeta(h.env, 'perpanjang', id, {
        reqId: id, type: 'perpanjang', nomor_pesanan: 'KM-' + id, kode_warung: 'KM-IGN',
        status: st, bukti_hash: hashA, nomor_rujukan: 'REF-BEKAS',
      });
    }

    const cNew = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-IGN', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const newId = cNew.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-BEKAS', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: newId, kode_warung: 'KM-IGN',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });

    const rNew = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(newId).first();
    const mNew = await getPaymentMeta(h.env, 'perpanjang', newId);
    assert.equal(rNew.status, PAYMENT_STATUS.ACTIVE, 'Pembanding Ditolak/Dibatalkan tidak boleh memblokir auto-approve');
    assert.equal(mNew.wajib_manual, false);
    assert.equal(mNew.verifikasi_akhir_status, 'belum');
    const lastTg = h.telegramSent[h.telegramSent.length - 1].body.text || '';
    assert.ok(lastTg.includes('BELUM VERIFIKASI AKHIR ADMIN'), 'Telegram auto-approve wajib tidak berubah');
  } finally { h.restore(); }
});

await test('6. Admin approve manual pesanan bertanda wajib_manual -> Aktif, flag bersih, audit log catat alasan & pembanding', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-ADM', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-ADM');

    // Pesanan 1 aktif
    const c1 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-ADM', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const id1 = c1.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-ADM-1', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id1, kode_warung: 'KM-ADM',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });

    // Pesanan 2 duplikat -> wajib_manual
    const c2 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-ADM', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const id2 = c2.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-ADM-1', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: id2, kode_warung: 'KM-ADM',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
    }, { 'X-Shop-Token': tok });

    // Admin approve manual
    const admTok = await loginAdmin(h.env);
    const app = await reqJson(h.env, '/api/admin/perpanjang/approve', 'POST', { reqId: id2, kode: 'KM-ADM' }, { 'X-Admin-Token': admTok });
    assert.equal(app.status, 200, JSON.stringify(app.body));
    const m2 = await getPaymentMeta(h.env, 'perpanjang', id2);
    assert.equal(m2.status, PAYMENT_STATUS.ACTIVE);
    assert.equal(m2.wajib_manual, false);
    assert.equal(m2.wajib_manual_diloloskan, true);
    assert.ok(String(m2.wajib_manual_alasan_sebelumnya || '').includes('bukti duplikat'));

    const logs = await h.env.DB.prepare("SELECT * FROM logs WHERE kedai = 'KM-ADM' AND aksi = 'BAYAR_SETUJU' ORDER BY created_at DESC").all();
    const matchedLog = logs.results.find((l) => {
      try {
        const d = JSON.parse(String(l.detail || '{}'));
        return d.alasan && d.alasan.includes('wajib manual') && d.alasan.includes('bukti duplikat');
      } catch (_) { return false; }
    });
    assert.ok(matchedLog, 'Audit log BAYAR_SETUJU wajib mencatat alasan wajib manual yang diloloskan admin');
  } finally { h.restore(); }
});

await test('7. Respons bos (/api/payment/status) tidak membocorkan flag internal apa pun untuk pesanan wajib_manual', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-LEAK', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-LEAK');
    const cr = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-LEAK', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqId = cr.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 10, mata_uang: 'RM', tanggal: today,
        penerima: 'ORANG LAIN', nomor_rujukan: 'REF-SECRET', status_transaksi: 'gagal', yakin: false,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-LEAK',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });

    const st = await reqJson(h.env, '/api/payment/status', 'POST', { kode_warung: 'KM-LEAK' }, { 'X-Shop-Token': tok });
    assert.equal(st.status, 200);
    assert.equal(st.body.orders.length, 1);
    const ord = st.body.orders[0];
    assert.equal(ord.status, PAYMENT_STATUS.WAITING_VERIFICATION);
    assertNoBossLeak(ord, '/api/payment/status');
  } finally { h.restore(); }
});

await test('8. Upload ulang bukti bersih saat Menunggu Verifikasi -> arsip bukti lama, flag bersih, auto-approve', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-REUP', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-REUP');
    const cr = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-REUP', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqId = cr.body.row.id;

    // Upload 1: gagal (nominal salah)
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 12, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-BAD-1', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-REUP',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });
    const meta1 = await getPaymentMeta(h.env, 'perpanjang', reqId);
    assert.equal(meta1.wajib_manual, true);
    assert.equal(meta1.upload_ke, 1);

    // Upload 2: bukti baru PNG_C bersih -> harus auto-approve & arsip PNG_A
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-CLEAN-2', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    const sub2 = await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-REUP',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_C,
    }, { 'X-Shop-Token': tok });
    assert.equal(sub2.status, 200);
    assertNoBossLeak(sub2.body.row, 'submit-proof re-upload');

    const rowFinal = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqId).first();
    const meta2 = await getPaymentMeta(h.env, 'perpanjang', reqId);
    assert.equal(rowFinal.status, PAYMENT_STATUS.ACTIVE, 'Bukti baru bersih wajib lulus otomatis');
    assert.equal(meta2.wajib_manual, false);
    assert.equal(meta2.upload_ke, 2);
    assert.equal(meta2.bukti_riwayat.length, 1, 'Bukti lama wajib tersimpan di bukti_riwayat');
    assert.ok(String(meta2.bukti_riwayat[0].key || '').startsWith('resi/'), 'Bukti lama wajib tersimpan di R2 prefix resi/');
    assert.equal(meta2.bukti_riwayat[0].bukti_bayar, undefined, 'Base64 tidak disimpan di D1 bukti_riwayat');
    const r2Obj = await h.env.RESI_BUCKET.get(meta2.bukti_riwayat[0].key);
    assert.ok(r2Obj, 'Objek bukti lama wajib ada di RESI_BUCKET');
    const r2DataUrl = 'data:' + r2Obj.httpMetadata.contentType + ';base64,' + Buffer.from(await r2Obj.arrayBuffer()).toString('base64');
    assert.equal(r2DataUrl, PNG_A);
    assert.equal(meta2.bukti_riwayat[0].wajib_manual, true);
    assert.equal(meta2.verifikasi_akhir_status, 'belum');
  } finally { h.restore(); }
});

await test('9. Upload ulang ke pesanan sudah Aktif / Ditolak / Dibatalkan -> ditolak 409', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-409', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-409');
    const now = new Date().toISOString();

    for (const [id, st] of [['st_aktif', 'Aktif'], ['st_tolak', 'Ditolak'], ['st_batal', 'Dibatalkan']]) {
      await h.env.DB.prepare(
        'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)'
      ).bind(id, 'KM-409', 's@test.local', 'RM 29 Bulanan', st, today, now, now).run();
      await savePaymentMeta(h.env, 'perpanjang', id, { reqId: id, type: 'perpanjang', kode_warung: 'KM-409', status: st, harga_paket: 29, mata_uang: 'MYR' });

      const res = await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
        type: 'perpanjang', reqId: id, kode_warung: 'KM-409',
        jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
      }, { 'X-Shop-Token': tok });
      assert.equal(res.status, 409, 'Status ' + st + ' wajib menolak upload ulang dengan 409');
    }
  } finally { h.restore(); }
});

await test('10. Pengingat Telegram 6 jam: tidak sebelum 6j, sekali sesudah 6j, tidak dobel, tidak untuk auto-approve, reset saat upload ulang', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-REM', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-REM');

    // Pesanan wajib manual
    const c1 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-REM', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqId = c1.body.row.id;
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 5, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REM-1', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-REM',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
    }, { 'X-Shop-Token': tok });

    // Pesanan auto-approve (tidak boleh dapat pengingat)
    const cAuto = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-REM', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-AUTO-OK', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId: cAuto.body.row.id, kode_warung: 'KM-REM',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
    }, { 'X-Shop-Token': tok });

    const meta1 = await getPaymentMeta(h.env, 'perpanjang', reqId);
    const flaggedAt = Date.parse(meta1.wajib_manual_sejak);
    assert.ok(Number.isFinite(flaggedAt), 'wajib_manual_sejak wajib timestamp valid');

    const sentBefore = h.telegramSent.length;
    // Sebelum 6 jam (5j 59m)
    const rEarly = await checkAndSendWajibManualReminders(h.env, { nowMs: flaggedAt + WAJIB_MANUAL_REMINDER_MS - 60000 });
    assert.equal(rEarly.sent, 0, 'Tidak boleh kirim pengingat sebelum 6 jam');
    assert.equal(h.telegramSent.length, sentBefore);

    // Sesudah 6 jam -> kirim sekali
    const rDue = await checkAndSendWajibManualReminders(h.env, { nowMs: flaggedAt + WAJIB_MANUAL_REMINDER_MS + 1000 });
    assert.equal(rDue.sent, 1, 'Wajib kirim tepat 1 pengingat sesudah 6 jam');
    assert.equal(h.telegramSent.length, sentBefore + 1);
    const remTxt = h.telegramSent[h.telegramSent.length - 1].body.text || '';
    assert.ok(remTxt.includes('PENGINGAT - PERLU VERIFIKASI MANUAL'), 'Header pengingat wajib jelas');
    assert.ok(remTxt.includes(reqId), 'Pengingat wajib memuat ID pesanan');
    assert.ok(remTxt.includes('nominal tidak cocok'), 'Pengingat wajib memuat alasan');

    // Dipanggil lagi -> tidak dobel
    const rDup = await checkAndSendWajibManualReminders(h.env, { nowMs: flaggedAt + WAJIB_MANUAL_REMINDER_MS + 120000 });
    assert.equal(rDup.sent, 0, 'Tidak boleh kirim pengingat dua kali');
    assert.equal(h.telegramSent.length, sentBefore + 1);

    // Upload ulang bukti yang masih wajib_manual -> reset penanda pengingat
    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 6, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REM-2', status_transaksi: 'berjaya', yakin: true,
      }),
    }));
    await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-REM',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_C,
    }, { 'X-Shop-Token': tok });
    const metaReset = await getPaymentMeta(h.env, 'perpanjang', reqId);
    assert.equal(metaReset.pengingat_manual_dikirim_pada, '', 'Penanda pengingat wajib di-reset setelah upload ulang');
    const flaggedAt2 = Date.parse(metaReset.wajib_manual_sejak);
    const rReArmed = await checkAndSendWajibManualReminders(h.env, { nowMs: flaggedAt2 + WAJIB_MANUAL_REMINDER_MS + 1000 });
    assert.equal(rReArmed.sent, 1, 'Pengingat wajib aktif kembali 6 jam setelah upload ulang');
  } finally { h.restore(); }
});

await test('11. Statis & UI: versi cache/JS, admin_perpanjang.html, bayar-lisensi.js, tanpa auto-reject di server', async () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  assert.ok(sw.includes("const CACHE = 'kasirmudah-v93';"), 'sw.js wajib kasirmudah-v93');

  for (const f of ['perpanjang.html', 'tambahan.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(html.includes('src="bayar-lisensi.js?v=4"'), f + ' wajib memuat bayar-lisensi.js?v=4');
  }

  const bayarJs = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');
  new vm.Script(bayarJs, { filename: 'bayar-lisensi.js' });
  assert.ok(!bayarJs.includes('perlu_admin'), 'bayar-lisensi.js tidak boleh membaca perlu_admin');
  assert.ok(!bayarJs.includes('Semakan manual admin sedang berjalan.'), 'bayar-lisensi.js tidak boleh menampilkan semakan manual ke bos');
  assert.ok(bayarJs.includes('Ganti / Upload Ulang Bukti'), 'bayar-lisensi.js wajib punya tombol upload ulang bukti');

  const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
  assert.ok(adminHtml.includes('WAJIB VERIFIKASI MANUAL'), 'admin_perpanjang.html wajib menyorot pesanan wajib manual');
  assert.ok(adminHtml.includes('wajib_manual_duplikat_id'), 'admin_perpanjang.html wajib menampilkan ID pembanding duplikat');
  assert.ok(adminHtml.includes('bukti_riwayat'), 'admin_perpanjang.html wajib menampilkan riwayat bukti lama');
  const scriptMatches = [...adminHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 1, 'admin_perpanjang.html wajib punya inline script');
  for (const m of scriptMatches) {
    new vm.Script(m[1], { filename: 'admin_perpanjang.html' });
  }

  const pembayaranSrc = fs.readFileSync(path.join(ROOT, 'worker/pembayaran.mjs'), 'utf8');
  const evalStart = pembayaranSrc.indexOf('async function evaluasiResiOtomatis');
  assert.ok(evalStart > 0);
  const evalSlice = pembayaranSrc.slice(evalStart, pembayaranSrc.indexOf('export {', evalStart));
  assert.ok(!evalSlice.includes('rejectPerpanjangOrder'), 'evaluasiResiOtomatis tidak boleh memanggil rejectPerpanjangOrder');
  assert.ok(!evalSlice.includes('rejectAddonOrder'), 'evaluasiResiOtomatis tidak boleh memanggil rejectAddonOrder');
  assert.ok(!evalSlice.includes('PAYMENT_STATUS.REJECTED'), 'evaluasiResiOtomatis tidak boleh mengubah status ke Ditolak');
});

await test('12. Dua pesanan file berbeda nomor_rujukan sama upload paralel -> paling banyak 1 lulus otomatis, 0 ditolak', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-PAR1', negara: 'MY', tier: 'RM 29' });
    await seedShop(h.env, { kode: 'KM-PAR2', negara: 'MY', tier: 'RM 29' });
    const tok1 = await loginBos(h.env, 'KM-PAR1');
    const tok2 = await loginBos(h.env, 'KM-PAR2');

    const c1 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-PAR1', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok1 });
    const c2 = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-PAR2', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok2 });
    const id1 = c1.body.row.id;
    const id2 = c2.body.row.id;

    // Barrier AI: pastikan kedua pesanan benar-benar sedang dievaluasi bersamaan
    let entered = 0;
    let releaseBarrier;
    const barrier = new Promise((resolve) => { releaseBarrier = resolve; });
    h.setAi(async () => {
      entered += 1;
      if (entered >= 2) releaseBarrier();
      await barrier;
      return {
        response: JSON.stringify({
          nominal: 29, mata_uang: 'RM', tanggal: today,
          penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-PARALEL-777', status_transaksi: 'berjaya', yakin: true,
        }),
      };
    });

    const [s1, s2] = await Promise.all([
      reqJson(h.env, '/api/payment/submit-proof', 'POST', {
        type: 'perpanjang', reqId: id1, kode_warung: 'KM-PAR1',
        jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_A,
      }, { 'X-Shop-Token': tok1 }),
      reqJson(h.env, '/api/payment/submit-proof', 'POST', {
        type: 'perpanjang', reqId: id2, kode_warung: 'KM-PAR2',
        jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_B,
      }, { 'X-Shop-Token': tok2 }),
    ]);
    assert.equal(s1.status, 200);
    assert.equal(s2.status, 200);

    const r1 = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(id1).first();
    const r2 = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(id2).first();
    const m1 = await getPaymentMeta(h.env, 'perpanjang', id1);
    const m2 = await getPaymentMeta(h.env, 'perpanjang', id2);

    const pairs = [{ id: id1, status: r1.status, meta: m1 }, { id: id2, status: r2.status, meta: m2 }];
    const aktifCount = pairs.filter((p) => p.status === PAYMENT_STATUS.ACTIVE).length;
    const ditolakCount = pairs.filter((p) => p.status === PAYMENT_STATUS.REJECTED).length;
    const manualList = pairs.filter((p) => p.status === PAYMENT_STATUS.WAITING_VERIFICATION && p.meta.wajib_manual === true);

    assert.equal(ditolakCount, 0, 'Tidak boleh ada pesanan ditolak oleh mesin');
    assert.ok(aktifCount <= 1, 'Paling banyak satu pesanan boleh lulus otomatis, dapat: ' + aktifCount);
    assert.ok(manualList.length >= 1, 'Minimal satu pesanan harus menjadi wajib_manual');
    for (const mp of manualList) {
      assert.ok(String(mp.meta.wajib_manual_alasan || '').includes('bukti duplikat'), 'Alasan harus bukti duplikat: ' + mp.meta.wajib_manual_alasan);
      assert.ok(mp.meta.wajib_manual_duplikat_id === id1 || mp.meta.wajib_manual_duplikat_id === id2, 'ID pembanding wajib terisi');
      assert.notEqual(mp.meta.wajib_manual_duplikat_id, mp.id, 'ID pembanding tidak boleh dirinya sendiri');
    }
  } finally { h.restore(); }
});

await test('13. nomor_rujukan disimpan ke metadata sebelum keputusan dan terbaca oleh cek duplikat pesanan lain', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-PRE1', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-PRE1');

    const cr = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-PRE1', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqId = cr.body.row.id;

    // Submit awal (belum ada nomor_rujukan)
    const now = new Date().toISOString();
    await h.env.DB.prepare('UPDATE perpanjang_requests SET status = ?, updated_at = ? WHERE id = ?').bind(PAYMENT_STATUS.WAITING_VERIFICATION, now, reqId).run();
    const initMeta = await getPaymentMeta(h.env, 'perpanjang', reqId);
    const hashA = await computeProofHash(PNG_A);
    await savePaymentMeta(h.env, 'perpanjang', reqId, {
      ...initMeta,
      status: PAYMENT_STATUS.WAITING_VERIFICATION,
      jumlah_dibayar: 29,
      tanggal_bayar: today,
      bukti_bayar: PNG_A,
      bukti_hash: hashA,
      bukti_versi: 'v_pre_1',
      nomor_rujukan: '',
    });

    // Bungkus prepare untuk mengamati saat cek duplikat/auto-approve berjalan (sebelum status berubah ke Aktif)
    let seenBeforeDecision = null;
    const origPrepare = h.env.DB.prepare.bind(h.env.DB);
    h.env.DB.prepare = (sql) => {
      const stmt = origPrepare(sql);
      if (String(sql).includes('FROM payment_proof_index') && String(sql).includes('nomor_rujukan_normalisasi') && !seenBeforeDecision) {
        const origBind = stmt.bind.bind(stmt);
        stmt.bind = (...args) => {
          const bound = origBind(...args);
          const origAll = bound.all.bind(bound);
          bound.all = async () => {
            const curRow = await origPrepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqId).first();
            const curMetaRow = await origPrepare('SELECT value FROM settings WHERE "key" = ? LIMIT 1').bind('pay_meta_perpanjang_' + reqId).first();
            if (curMetaRow && curMetaRow.value) {
              const parsed = JSON.parse(String(curMetaRow.value));
              if (parsed.nomor_rujukan === 'REFPREDEC99') {
                seenBeforeDecision = {
                  statusSql: curRow ? curRow.status : '',
                  aiStatus: parsed.ai_status || '',
                  nomorRujukan: parsed.nomor_rujukan,
                };
              }
            }
            return origAll();
          };
          return bound;
        };
      }
      return stmt;
    };

    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-PREDEC-99', status_transaksi: 'berjaya', yakin: true,
      }),
    }));

    const evalRes = await evaluasiResiOtomatis(h.env, { type: 'perpanjang', reqId, dataUrlGambar: PNG_A, buktiHash: hashA, buktiVersi: 'v_pre_1' });
    assert.equal(evalRes.keputusan, 'lulus_otomatis', JSON.stringify(evalRes));
    assert.ok(seenBeforeDecision, 'nomor_rujukan wajib sudah tersimpan ke metadata saat cek duplikat sebelum keputusan');
    assert.equal(seenBeforeDecision.statusSql, PAYMENT_STATUS.WAITING_VERIFICATION, 'Status SQL masih Menunggu Verifikasi saat nomor_rujukan sudah terbaca');
    assert.notEqual(seenBeforeDecision.aiStatus, 'lulus_otomatis', 'ai_status belum lulus_otomatis ketika nomor_rujukan sudah tersimpan');

    // Pesanan lain juga dapat menemukannya via findDuplicateNomorRujukan
    const dupCheck = await findDuplicateNomorRujukan(h.env, 'REF-PREDEC-99', 'other_order_id');
    assert.equal(dupCheck.duplicate, true);
    assert.equal(dupCheck.matchReqId, reqId);
  } finally { h.restore(); }
});

await test('14. Membuka daftar pesanan admin memicu pengingat wajib_manual (>6j) dengan throttle 15 menit', async () => {
  const h = createHarness();
  try {
    await seedShop(h.env, { kode: 'KM-THRT', negara: 'MY', tier: 'RM 29' });
    const admTok = await loginAdmin(h.env);
    const oldIso = new Date(Date.now() - WAJIB_MANUAL_REMINDER_MS - 120000).toISOString();

    async function seedOverdueManual(reqId) {
      await h.env.DB.prepare(
        'INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, tambah_hari, status, tanggal_bayar, created_at, updated_at) VALUES (?, ?, ?, ?, 30, ?, ?, ?, ?)'
      ).bind(reqId, 'KM-THRT', 'thrt@test.local', 'RM 29 Bulanan', PAYMENT_STATUS.WAITING_VERIFICATION, formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur'), oldIso, oldIso).run();
      await savePaymentMeta(h.env, 'perpanjang', reqId, {
        reqId,
        type: 'perpanjang',
        nomor_pesanan: 'KM-' + reqId,
        kode_warung: 'KM-THRT',
        paket: 'RM 29 Bulanan',
        harga_paket: 29,
        mata_uang: 'MYR',
        status: PAYMENT_STATUS.WAITING_VERIFICATION,
        wajib_manual: true,
        wajib_manual_alasan: 'nominal tidak cocok',
        wajib_manual_sejak: oldIso,
        pengingat_manual_dikirim_pada: '',
        pengingat_manual_sent: false,
      });
    }

    await seedOverdueManual('ovd_1');
    const sent0 = h.telegramSent.length;

    // Panggilan admin pertama -> memicu pengingat untuk ovd_1
    const list1 = await reqJson(h.env, '/api/admin/requests/list?type=perpanjang&status=menunggu', 'GET', null, { 'X-Admin-Token': admTok });
    assert.equal(list1.status, 200);
    assert.equal(h.telegramSent.length, sent0 + 1, 'Membuka daftar pesanan admin wajib memicu pengingat untuk ovd_1');
    assert.ok((h.telegramSent[h.telegramSent.length - 1].body.text || '').includes('PENGINGAT - PERLU VERIFIKASI MANUAL'));
    assert.ok((h.telegramSent[h.telegramSent.length - 1].body.text || '').includes('ovd_1'));

    // Tambah pesanan overdue KEDUA tepat setelah panggilan pertama untuk membuktikan throttle 15 menit (bukan sekadar dedup per pesanan)
    await seedOverdueManual('ovd_2');

    // Panggilan admin kedua (masih dalam 15 menit) -> wajib tertahan throttle
    const list2 = await reqJson(h.env, '/api/admin/requests/list?type=perpanjang&status=menunggu', 'GET', null, { 'X-Admin-Token': admTok });
    assert.equal(list2.status, 200);
    assert.equal(h.telegramSent.length, sent0 + 1, 'Throttle 15 menit wajib menahan pemindaian/pengiriman ulang untuk ovd_2');

    // Verifikasi throttle eksplisit: +14m masih throttled, +16m jalan dan kirim ovd_2 saja
    const nowBase = Date.now();
    const rSoon = await maybeCheckWajibManualReminders(h.env, { nowMs: nowBase + WAJIB_MANUAL_REMINDER_THROTTLE_MS - 60000 });
    assert.equal(rSoon.throttled, true);
    assert.equal(rSoon.sent, 0);

    const rAfter = await maybeCheckWajibManualReminders(h.env, { nowMs: nowBase + WAJIB_MANUAL_REMINDER_THROTTLE_MS + 60000 });
    assert.equal(rAfter.throttled, false);
    assert.equal(rAfter.sent, 1, 'Sesudah 15 menit hanya ovd_2 yang dikirim (ovd_1 tidak dobel)');
    assert.ok((h.telegramSent[h.telegramSent.length - 1].body.text || '').includes('ovd_2'));
  } finally { h.restore(); }
});

await test('15. Satu pesanan bersih tetap auto-approve seperti sebelumnya', async () => {
  const h = createHarness();
  try {
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    await seedShop(h.env, { kode: 'KM-CLN2', negara: 'MY', tier: 'RM 29' });
    const tok = await loginBos(h.env, 'KM-CLN2');
    const cr = await reqJson(h.env, '/api/perpanjang/request', 'POST', { kode_warung: 'KM-CLN2', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tok });
    const reqId = cr.body.row.id;

    h.setAi(async () => ({
      response: JSON.stringify({
        nominal: 29, mata_uang: 'RM', tanggal: today,
        penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-CLEAN-ONLY-2', status_transaksi: 'berjaya', yakin: true,
      }),
    }));

    const sub = await reqJson(h.env, '/api/payment/submit-proof', 'POST', {
      type: 'perpanjang', reqId, kode_warung: 'KM-CLN2',
      jumlah_dibayar: 29, tanggal_bayar: today, bukti_bayar: PNG_C,
    }, { 'X-Shop-Token': tok });
    assert.equal(sub.status, 200);
    assertNoBossLeak(sub.body.row, 'clean order TANPA-TOLAK-OTOMATIS-2');

    const row = await h.env.DB.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').bind(reqId).first();
    const meta = await getPaymentMeta(h.env, 'perpanjang', reqId);
    assert.equal(row.status, PAYMENT_STATUS.ACTIVE);
    assert.equal(meta.wajib_manual, false);
    assert.equal(meta.verifikasi_akhir_status, 'belum');
    assert.equal(meta.nomor_rujukan, 'REFCLEANONLY2');
    const lastTg = h.telegramSent[h.telegramSent.length - 1].body.text || '';
    assert.ok(lastTg.includes('BELUM VERIFIKASI AKHIR ADMIN'));
  } finally { h.restore(); }
});

console.log(`Hasil Paket TANPA-TOLAK-OTOMATIS: ${passed} lulus, ${failed} gagal`);
if (failed > 0) process.exit(1);
