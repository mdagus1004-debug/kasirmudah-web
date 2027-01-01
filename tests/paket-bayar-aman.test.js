// tests/paket-bayar-aman.test.js
// Tes server-side & UI untuk Paket BAYAR-AMAN:
// 1. Server menghitung sendiri tambah_hari, tier, periode & delta addon (klien tidak dipercaya, termasuk jalur AI)
// 2. Auto-approve AI tetap aktif otomatis, ditandai verifikasi_akhir_status='belum', masuk daftar admin & notif Telegram jelas
// 3. Admin menandai verifikasi akhir (web & Telegram) -> 'sudah', keluar dari daftar, tercatat di audit log
// 4. Admin mematikan & membalikkan pesanan lulus otomatis (renewal, kuota, dapur, katalog, grow, cabang setup, naik tier)
// 5. Klaim atomik: dua approve paralel hanya menambah sekali
// 6. Batal pesanan Menunggu Bayaran oleh pemilik & admin; ditolak untuk warung lain & pesanan berbukti
// 7. Nominal terkunci saat pesanan dibuat (harga_paket_tampilan) + fallback pesanan lama IDR
// 8. Alur normal ID & MY (perpanjang, addon kuota/fitur, cabang setup, KURS_RM_RP = 3000) + UI bayar-lisensi/admin

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { isLicenseActiveServer, getQuotaForTier } from '../worker/lisensi.mjs';
import {
  PAYMENT_STATUS,
  getPaymentMeta,
  savePaymentMeta,
  getOrderExpectedAmount,
  approvePerpanjangOrder,
  approveAddonOrder,
  cancelPendingPaymentOrder,
  markPaymentFinalVerified,
  revokeAutoApprovedOrder,
  evaluasiResiOtomatis,
} from '../worker/pembayaran.mjs';
import { formatYmdInTz, addDaysYmd, KURS_RM_RP } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const VALID_TINY_PNG_BYTES = Buffer.from(VALID_TINY_PNG.split(',')[1], 'base64');
let _proofSeq = 0;
function makeProofPng(tag = '') {
  _proofSeq += 1;
  const suffix = Buffer.from(String(tag || ('seq-' + _proofSeq)));
  return 'data:image/png;base64,' + Buffer.concat([VALID_TINY_PNG_BYTES, suffix]).toString('base64');
}

function makeSqliteD1(sqlite, hooks = {}) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) {
        return makeStmt(sql, args);
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...params);
        return { success: true, results: rows, meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (hooks && typeof hooks.afterFirst === 'function') {
          await hooks.afterFirst(sql, params);
        }
        if (!row) return null;
        if (colName !== undefined) return row[colName];
        return row;
      },
      async run() {
        if (hooks && typeof hooks.beforeRun === 'function') {
          await hooks.beforeRun(sql, params);
        }
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const upper = String(s._sql || '').trim().toUpperCase();
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) {
            out.push(await s.all());
          } else {
            out.push(await s.run());
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { success: true };
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const val = map.get(k);
      if (type === 'json') {
        try { return JSON.parse(val); } catch (_) { return null; }
      }
      return val;
    },
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) {
        if (!prefix || k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

async function reqJson(env, method, pathname, body = null, headersExtra = {}) {
  const headers = { 'Content-Type': 'application/json', ...headersExtra };
  const req = new Request('http://localhost' + pathname, {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body),
  });
  const waitPromises = [];
  const ctx = {
    waitUntil(p) {
      waitPromises.push(Promise.resolve(p).catch(() => {}));
    },
  };
  const res = await worker.fetch(req, env, ctx);
  await Promise.all(waitPromises);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, data: json, raw: text };
}

function createFetchMock({ aiReceiptProvider, telegramCalls }) {
  return async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : (input?.url || String(input));
    if (urlStr.includes('api.telegram.org')) {
      let body = {};
      try { body = JSON.parse(init.body || '{}'); } catch (_) {}
      telegramCalls.push({ url: urlStr, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (urlStr.includes('generativelanguage.googleapis.com')) {
      const receipt = typeof aiReceiptProvider === 'function' ? aiReceiptProvider() : aiReceiptProvider;
      const resp = {
        candidates: [{
          content: {
            parts: [{ text: JSON.stringify(receipt) }],
          },
        }],
      };
      return new Response(JSON.stringify(resp), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error('Unexpected fetch in test: ' + urlStr);
  };
}

async function setupEnv(getAiReceipt, hooks = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'migrations', '0028_payment_proof_index.sql'), 'utf8'));
  const r2Map = new Map();
  const env = {
    DB: makeSqliteD1(sqlite, hooks),
    ADMIN_KV: makeMockKv(),
    RESI_BUCKET: {
      async put(key, body, opts = {}) {
        const bytes = body instanceof Uint8Array
          ? new Uint8Array(body)
          : (body instanceof ArrayBuffer ? new Uint8Array(body.slice(0)) : new Uint8Array(Buffer.from(body || '')));
        r2Map.set(key, { bytes, httpMetadata: opts.httpMetadata || {}, customMetadata: opts.customMetadata || {} });
      },
      async get(key) {
        if (!r2Map.has(key)) return null;
        const entry = r2Map.get(key);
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
      async delete(key) { r2Map.delete(key); },
    },
    ADMIN_PASSWORD: 'test-admin-password',
    AI: {
      async run() {
        const receipt = typeof getAiReceipt === 'function' ? getAiReceipt() : null;
        if (receipt && receipt.__throwError) throw new Error(receipt.__throwError);
        return { response: JSON.stringify(receipt) };
      },
    },
    TELEGRAM_BOT_TOKEN: 'test-tg-token',
    TELEGRAM_CHAT_ID: '123456',
    TELEGRAM_WEBHOOK_SECRET: 'test-tg-secret',
  };
  return { sqlite, env };
}

async function seedLicense(sqlite, {
  kode,
  nama = 'Warung Test',
  email = 'bos@test.com',
  tier = 'RM 29',
  periode = 'bulanan',
  sampai = '',
  status = 'aktif',
  aktif = 1,
  indukKode = '',
  negara = 'MY',
  mataUang = 'MYR',
  pinBosHash,
}) {
  const now = new Date().toISOString();
  const q = getQuotaForTier(tier, kode);
  const exp = status === 'setup' ? '' : (sampai || addDaysYmd(formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur'), 10));
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, tier, paket, periode,
      sampai_tanggal, status, aktif, induk_kode, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, katalog, pin_bos, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'lic_' + kode, kode, nama, email, tier, tier + ' ' + periode, periode,
    exp, status, aktif, indukKode, q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur,
    q.max_meja, q.max_menu, q.katalog ? 1 : 0, pinBosHash, now, now
  );
  const sym = mataUang === 'IDR' ? 'Rp' : 'RM';
  const tz = negara === 'ID' ? 'Asia/Jakarta' : 'Asia/Kuala_Lumpur';
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('set_cur_' + kode, 'mata_uang_' + kode, JSON.stringify({ simbol: sym, kode: mataUang, sen: mataUang === 'IDR' ? '0' : '2', terkunci: true }), now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('set_tz_' + kode, 'tz_' + kode, JSON.stringify({ tz }), now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run('set_neg_' + kode, 'negara_' + kode, JSON.stringify({ negara, mata_uang: mataUang, terkunci: true }), now, now);
}

async function loginBos(env, kode, pin = '1234') {
  const res = await reqJson(env, 'POST', '/api/auth/login-pin', { kode_warung: kode, peran: 'bos', pin });
  assert.equal(res.status, 200, 'Login bos gagal: ' + res.raw);
  return res.data.token;
}

async function loginAdmin(env) {
  const res = await reqJson(env, 'POST', '/api/admin/login', { password: env.ADMIN_PASSWORD });
  assert.equal(res.status, 200, 'Login admin gagal: ' + res.raw);
  return res.data.token;
}

async function getLicenseRow(sqlite, kode) {
  return sqlite.prepare('SELECT * FROM licenses WHERE kode_warung = ?').get(kode);
}

async function getPaymentLogs(env, kode, adminHdr) {
  const res = await reqJson(env, 'GET', '/api/admin/payment/logs' + (kode ? '?kode=' + encodeURIComponent(kode) : ''), null, adminHdr);
  assert.equal(res.status, 200, 'Gagal ambil payment logs: ' + res.raw);
  return Array.isArray(res.data.rows) ? res.data.rows : [];
}

function loadDict(lang) {
  const src = fs.readFileSync(path.join(ROOT, `lang-${lang}.js`), 'utf8');
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.window.KAMUS_KASIRMUDAH[lang];
}

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('  PASS: ' + name);
  }

  console.log('=== PAKET BAYAR-AMAN ===');
  const origFetch = globalThis.fetch;
  let aiReceipt = null;
  const telegramCalls = [];
  globalThis.fetch = createFetchMock({ aiReceiptProvider: () => aiReceipt, telegramCalls });

  try {
    const dbHooks = {};
    const { sqlite, env } = await setupEnv(() => aiReceipt, dbHooks);
    const pinHash = await hashPin('1234');
    const todayMy = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');

    assert.equal(KURS_RM_RP, 3000, 'KURS_RM_RP wajib tetap 3000');

    await seedLicense(sqlite, { kode: 'MY01', nama: 'Kedai Kopi MY', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 5), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'MY02', nama: 'Kedai Dua MY', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 5), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'MY59', nama: 'Kedai Tengah MY', tier: 'RM 59', periode: 'bulanan', sampai: addDaysYmd(todayMy, 5), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'MY99', nama: 'Resto Pro MY', tier: 'RM 99', periode: 'bulanan', sampai: addDaysYmd(todayMy, 5), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'MYSET', nama: 'Cabang Setup MY', tier: 'RM 29', periode: 'bulanan', status: 'setup', aktif: 0, indukKode: 'MY01', negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'MYEXP', nama: 'Warung Expired MY', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, -5), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
    await seedLicense(sqlite, { kode: 'ID01', nama: 'Warung Maju ID', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 5), negara: 'ID', mataUang: 'IDR', pinBosHash: pinHash });

    const tokMY01 = await loginBos(env, 'MY01');
    const tokMY02 = await loginBos(env, 'MY02');
    const tokMY59 = await loginBos(env, 'MY59');
    const tokMY99 = await loginBos(env, 'MY99');
    const tokMYSET = await loginBos(env, 'MYSET');
    const tokMYEXP = await loginBos(env, 'MYEXP');
    const tokID01 = await loginBos(env, 'ID01');
    const adminTok = await loginAdmin(env);
    const adminHdr = { 'x-admin-token': adminTok };

    // 1. Server menghitung sendiri tambah_hari & delta addon (klien tidak dipercaya, termasuk jalur AI)
    await test('1. Klien tidak dipercaya: tambah_hari & delta addon dihitung server saat buat, approve manual, dan AI', async () => {
      // A. Perpanjang dengan tambah_hari palsu 3650
      const reqPerp = await reqJson(env, 'POST', '/api/perpanjang/request', {
        kode_warung: 'MY01',
        paket: 'RM 29 (Bulanan)',
        tier: 'RM 29',
        periode: 'bulanan',
        tambah_hari: 3650,
      }, { 'X-Shop-Token': tokMY01 });
      assert.equal(reqPerp.status, 200);
      assert.equal(reqPerp.data.row.tambah_hari, 30, 'Server wajib memaksa tambah_hari = 30 untuk bulanan');
      const perpId = reqPerp.data.row.id;

      // Manipulasi langsung D1 row tambah_hari=3650 untuk memastikan approve juga tidak percaya kolom lama
      sqlite.prepare('UPDATE perpanjang_requests SET tambah_hari = 3650 WHERE id = ?').run(perpId);
      const beforeExp = (await getLicenseRow(sqlite, 'MY01')).sampai_tanggal;

      // Kirim bukti & approve via endpoint admin dengan hari palsu 3650
      const proofPerp = await reqJson(env, 'POST', '/api/payment/submit-proof', {
        type: 'perpanjang',
        reqId: perpId,
        kode_warung: 'MY01',
        jumlah_dibayar: 29,
        tanggal_bayar: todayMy,
        bukti_bayar: VALID_TINY_PNG,
      }, { 'X-Shop-Token': tokMY01 });
      assert.equal(proofPerp.status, 200);

      const appPerp = await reqJson(env, 'POST', '/api/admin/perpanjang/approve', {
        reqId: perpId,
        kode: 'MY01',
        hari: 3650,
        tier: 'RM 99',
        periode: 'tahunan',
      }, adminHdr);
      assert.equal(appPerp.status, 200);
      const afterLic = await getLicenseRow(sqlite, 'MY01');
      assert.equal(afterLic.sampai_tanggal, addDaysYmd(beforeExp, 30), 'Approve wajib hanya menambah 30 hari');
      assert.equal(afterLic.tier, 'RM 29', 'Approve wajib tidak menaikkan tier dari body klien');

      // B. Addon meja dengan jumlah_lama=0, jumlah_baru=9999 -> wajib +15 di jalur AI otomatis
      const beforeMeja = (await getLicenseRow(sqlite, 'MY01')).max_meja;
      const reqAddon = await reqJson(env, 'POST', '/api/addon/request', {
        kode_warung: 'MY01',
        jenis_addon: 'meja',
        jumlah_lama: 0,
        jumlah_baru: 9999,
      }, { 'X-Shop-Token': tokMY01 });
      assert.equal(reqAddon.status, 200);
      const addonId = reqAddon.data.row.id;
      assert.equal(reqAddon.data.row.jumlah_lama, beforeMeja);
      assert.equal(reqAddon.data.row.jumlah_baru, beforeMeja + 15);

      // Manipulasi D1 jumlah_baru=9999 lalu jalankan AI auto-approve
      const addonProof = makeProofPng('addon-meja-1');
      sqlite.prepare('UPDATE addon_requests SET jumlah_baru = 9999 WHERE id = ?').run(addonId);
      await reqJson(env, 'POST', '/api/payment/submit-proof', {
        type: 'addon',
        reqId: addonId,
        kode_warung: 'MY01',
        jumlah_dibayar: 10,
        tanggal_bayar: todayMy,
        bukti_bayar: addonProof,
      }, { 'X-Shop-Token': tokMY01 });

      telegramCalls.length = 0;
      aiReceipt = {
        nominal: 10,
        mata_uang: 'RM',
        tanggal: todayMy,
        penerima: 'HAFIS MUHAMMAD',
        nomor_rujukan: 'REF-MEJA-001',
        pengirim: 'ALI',
        status_transaksi: 'berjaya',
        yakin: true,
      };
      const evalRes = await evaluasiResiOtomatis(env, { type: 'addon', reqId: addonId, dataUrlGambar: addonProof });
      assert.equal(evalRes.ok, true);
      assert.equal(evalRes.keputusan, 'lulus_otomatis');
      const afterMeja = (await getLicenseRow(sqlite, 'MY01')).max_meja;
      assert.equal(afterMeja, beforeMeja + 15, 'Jalur AI wajib hanya menambah 15 meja, bukan 9999');

      // C. Cek ukuran paket resmi untuk menu (100), pelayan (1), kasir (1), dapur (1)
      const qCheck = [
        ['menu', 100, 5, 'max_menu'],
        ['pelayan', 1, 10, 'max_pelayan'],
        ['kasir', 1, 15, 'max_kasir'],
        ['dapur', 1, 15, 'max_dapur'],
      ];
      for (const [jenis, expectedDelta, expectedPrice, col] of qCheck) {
        const beforeVal = (await getLicenseRow(sqlite, 'MY01'))[col];
        const r = await reqJson(env, 'POST', '/api/addon/request', {
          kode_warung: 'MY01',
          jenis_addon: jenis,
          jumlah_lama: 0,
          jumlah_baru: 5000,
        }, { 'X-Shop-Token': tokMY01 });
        assert.equal(r.status, 200, `Request addon ${jenis} gagal: ${r.raw}`);
        assert.equal(r.data.row.jumlah_baru - r.data.row.jumlah_lama, expectedDelta, `Delta ${jenis} wajib ${expectedDelta}`);
        assert.equal(r.data.row.harga_paket, expectedPrice, `Harga ${jenis} wajib ${expectedPrice}`);
        // Batalkan agar tidak menghalangi request berikutnya
        const c = await reqJson(env, 'POST', '/api/payment/cancel', { type: 'addon', reqId: r.data.row.id, kode_warung: 'MY01' }, { 'X-Shop-Token': tokMY01 });
        assert.equal(c.status, 200);
        assert.equal((await getLicenseRow(sqlite, 'MY01'))[col], beforeVal);
      }
    });

    // 2. Auto-approve aktif tanpa klik manusia + penanda verifikasi_akhir_status='belum' + notif Telegram jelas
    await test('2. Auto-approve tetap aktif otomatis, masuk daftar Belum Verifikasi Akhir & notif Telegram lengkap', async () => {
      const lastTg = telegramCalls[telegramCalls.length - 1];
      assert.ok(lastTg, 'Notifikasi Telegram wajib terkirim saat auto-approve');
      assert.ok(lastTg.body.text.includes('BELUM VERIFIKASI AKHIR ADMIN'), 'Teks Telegram wajib menandai belum verifikasi akhir');
      assert.ok(lastTg.body.text.includes('MY01'), 'Teks Telegram wajib menyebut kode warung');
      assert.ok(lastTg.body.text.includes('RM 10'), 'Teks Telegram wajib menyebut nominal');
      assert.ok(lastTg.body.text.includes('REFMEJA001'), 'Teks Telegram wajib menyebut rujukan');
      const btns = JSON.stringify(lastTg.body.reply_markup || {});
      assert.ok(btns.includes('bayar:verif:tambahan:'), 'Telegram wajib punya tombol verif');
      assert.ok(btns.includes('bayar:balik:tambahan:'), 'Telegram wajib punya tombol balik');

      const dashList = await reqJson(env, 'GET', '/api/admin/requests/list?type=addon&status=belum_verifikasi_akhir', null, adminHdr);
      assert.equal(dashList.status, 200);
      assert.ok(dashList.data.rows.some((x) => x.nomor_rujukan === 'REFMEJA001' && x.verifikasi_akhir_status === 'belum' && x.status === 'Aktif'));
    });

    // 3. Admin menandai verifikasi akhir -> 'sudah', keluar dari daftar, tercatat audit log
    await test('3. Admin menandai verifikasi akhir (web & Telegram) -> keluar dari daftar & audit log', async () => {
      const dashBefore = await reqJson(env, 'GET', '/api/admin/requests/list?type=addon&status=belum_verifikasi_akhir', null, adminHdr);
      const item = dashBefore.data.rows.find((x) => x.nomor_rujukan === 'REFMEJA001');
      assert.ok(item);

      const verifRes = await reqJson(env, 'POST', '/api/admin/payment/verify-final', {
        type: 'addon',
        reqId: item.id,
        catatan: 'Mutasi TNG cocok',
      }, adminHdr);
      assert.equal(verifRes.status, 200);
      assert.equal(verifRes.data.verifikasi_akhir_status, 'sudah');

      // Idempoten
      const verifAgain = await reqJson(env, 'POST', '/api/admin/payment/verify-final', { type: 'addon', reqId: item.id }, adminHdr);
      assert.equal(verifAgain.status, 200);
      assert.equal(verifAgain.data.alreadyVerified, true);

      const dashAfter = await reqJson(env, 'GET', '/api/admin/requests/list?type=addon&status=belum_verifikasi_akhir', null, adminHdr);
      assert.ok(!dashAfter.data.rows.some((x) => x.id === item.id), 'Pesanan sudah terverifikasi akhir wajib keluar dari daftar belum');

      const logs = await getPaymentLogs(env, 'MY01', adminHdr);
      assert.ok(logs.some((l) => l.aksi === 'BAYAR_VERIFIKASI_AKHIR' && l.detail && l.detail.includes(item.nomor_pesanan)));

      // Uji juga via Telegram callback bayar:verif:
      const reqP = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY02', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMY02 });
      const pid = reqP.data.row.id;
      const pProofVerif = makeProofPng('tg-verif');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: pid, kode_warung: 'MY02', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pProofVerif }, { 'X-Shop-Token': tokMY02 });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TG-VERIF', pengirim: 'BUDI', status_transaksi: 'berjaya', yakin: true };
      const ev = await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: pid, dataUrlGambar: pProofVerif });
      assert.equal(ev.keputusan, 'lulus_otomatis');

      const tgVerif = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb1', data: 'bayar:verif:perpanjang:' + pid, message: { chat: { id: 123456 }, message_id: 101 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(tgVerif.status, 200);
      assert.equal(tgVerif.data.action, 'verif');
      const metaAfter = await getPaymentMeta(env, 'perpanjang', pid);
      assert.equal(metaAfter.verifikasi_akhir_status, 'sudah');
    });

    // 4. Revoke/balikkan pesanan lulus otomatis (renewal expired, kuota dapur, katalog, grow, cabang setup, naik tier)
    await test('4. Matikan & balikkan pesanan lulus otomatis membalikkan efek persis + audit + pesan bos', async () => {
      // A. Renewal pada warung expired -> saat dibalikkan kembali expired & isLicenseActiveServer false
      const expBefore = (await getLicenseRow(sqlite, 'MYEXP')).sampai_tanggal;
      const rExp = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MYEXP', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMYEXP });
      const expId = rExp.data.row.id;
      const pProofExp = makeProofPng('rev-exp');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: expId, kode_warung: 'MYEXP', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pProofExp }, { 'X-Shop-Token': tokMYEXP });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-EXP', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: expId, dataUrlGambar: pProofExp });
      const expActiveLic = await getLicenseRow(sqlite, 'MYEXP');
      assert.equal(expActiveLic.sampai_tanggal, addDaysYmd(todayMy, 30));
      assert.equal(isLicenseActiveServer({ ...expActiveLic, aktif: Boolean(expActiveLic.aktif) }, 'Asia/Kuala_Lumpur'), true);

      // Alasan wajib
      const revNoReason = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: expId, alasan: '' }, adminHdr);
      assert.equal(revNoReason.status, 400);

      const revExp = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: expId, alasan: 'Resi palsu tidak masuk mutasi' }, adminHdr);
      assert.equal(revExp.status, 200);
      assert.equal(revExp.data.status, PAYMENT_STATUS.REJECTED);
      assert.equal(revExp.data.dibatalkan_dari_otomatis, true);
      const expAfterLic = await getLicenseRow(sqlite, 'MYEXP');
      assert.equal(expAfterLic.sampai_tanggal, expBefore, 'Warung expired kembali tepat ke tanggal expired semula');
      assert.equal(isLicenseActiveServer({ ...expAfterLic, aktif: Boolean(expAfterLic.aktif) }, 'Asia/Kuala_Lumpur'), false);

      // Cek pesan bos lewat /api/payment/status
      const stBos = await reqJson(env, 'POST', '/api/payment/status', { kode_warung: 'MYEXP' }, { 'X-Shop-Token': tokMYEXP });
      assert.equal(stBos.status, 200);
      const revokedOrder = stBos.data.orders.find((o) => o.id === expId);
      assert.ok(revokedOrder);
      assert.equal(revokedOrder.status, 'Ditolak');
      assert.equal(revokedOrder.dibatalkan_dari_otomatis, true);
      assert.ok(revokedOrder.alasan_tolak.includes('Resi palsu'));

      // Log audit
      const logsExp = await getPaymentLogs(env, 'MYEXP', adminHdr);
      assert.ok(logsExp.some((l) => l.aksi === 'BAYAR_BALIK_OTOMATIS'));

      // Revoke kedua kali ditolak 409
      const revAgain = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: expId, alasan: 'Dobel' }, adminHdr);
      assert.equal(revAgain.status, 409);

      // B. Addon dapur -> menambah & membalikkan max_dapur + max_staf_dapur via Telegram bayar:balik:
      const dapBefore = await getLicenseRow(sqlite, 'MY02');
      const rDap = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'MY02', jenis_addon: 'dapur' }, { 'X-Shop-Token': tokMY02 });
      const dapId = rDap.data.row.id;
      const pProofDap = makeProofPng('rev-dap');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: dapId, kode_warung: 'MY02', jumlah_dibayar: 15, tanggal_bayar: todayMy, bukti_bayar: pProofDap }, { 'X-Shop-Token': tokMY02 });
      aiReceipt = { nominal: 15, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-DAP', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'addon', reqId: dapId, dataUrlGambar: pProofDap });
      const dapMid = await getLicenseRow(sqlite, 'MY02');
      assert.equal(dapMid.max_dapur, dapBefore.max_dapur + 1);
      assert.equal(dapMid.max_staf_dapur, dapBefore.max_staf_dapur + 1);

      const tgBalik = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb2', data: 'bayar:balik:tambahan:' + dapId, message: { chat: { id: 123456 }, message_id: 102 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(tgBalik.status, 200);
      assert.equal(tgBalik.data.action, 'balik');
      const dapAfter = await getLicenseRow(sqlite, 'MY02');
      assert.equal(dapAfter.max_dapur, dapBefore.max_dapur);
      assert.equal(dapAfter.max_staf_dapur, dapBefore.max_staf_dapur);

      // C. Addon katalog pada RM 59 -> aktif lalu dimatikan saat revoke; RM 99 menolak beli katalog (bawaan tier)
      const rKat = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'MY59', jenis_addon: 'katalog' }, { 'X-Shop-Token': tokMY59 });
      assert.equal(rKat.status, 200, 'RM 59 wajib boleh beli add-on katalog: ' + rKat.raw);
      const katId = rKat.data.row.id;
      const pProofKat = makeProofPng('rev-kat');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: katId, kode_warung: 'MY59', jumlah_dibayar: 25, tanggal_bayar: todayMy, bukti_bayar: pProofKat }, { 'X-Shop-Token': tokMY59 });
      aiReceipt = { nominal: 25, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-KAT', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'addon', reqId: katId, dataUrlGambar: pProofKat });
      assert.equal((await getLicenseRow(sqlite, 'MY59')).katalog, 1);
      await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'addon', reqId: katId, alasan: 'Tidak ada mutasi' }, adminHdr);
      assert.equal((await getLicenseRow(sqlite, 'MY59')).katalog, 0);

      const rKat99 = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'MY99', jenis_addon: 'katalog' }, { 'X-Shop-Token': tokMY99 });
      assert.equal(rKat99.status, 403, 'RM 99 sudah termasuk katalog');
      // Pastikan bila ada data lama katalog lulus otomatis pada RM 99, revoke tidak mematikan katalog bawaan
      const nowIso = new Date().toISOString();
      sqlite.prepare('INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, paket, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('add_kat_99', 'MY99', 'katalog', 0, 1, 'Katalog', PAYMENT_STATUS.ACTIVE, nowIso, nowIso);
      await savePaymentMeta(env, 'addon', 'add_kat_99', { reqId: 'add_kat_99', type: 'addon', kode_warung: 'MY99', status: PAYMENT_STATUS.ACTIVE, ai_status: 'lulus_otomatis', mata_uang: 'MYR', harga_paket: 25, jumlah_dibayar: 25 });
      const revKat99 = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'addon', reqId: 'add_kat_99', alasan: 'Tes bawaan' }, adminHdr);
      assert.equal(revKat99.status, 200);
      assert.equal((await getLicenseRow(sqlite, 'MY99')).katalog, 1, 'Katalog bawaan RM 99 tidak boleh dimatikan');

      // D. Addon grow (hanya tersedia di RM 59 Business) -> settings addons_MY59.grow menjadi false; RM 29 ditolak 403
      const rGrow29 = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'MY02', jenis_addon: 'grow' }, { 'X-Shop-Token': tokMY02 });
      assert.equal(rGrow29.status, 403, 'RM 29 tidak boleh beli add-on grow');
      const rGrow = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'MY59', jenis_addon: 'grow' }, { 'X-Shop-Token': tokMY59 });
      assert.equal(rGrow.status, 200, 'RM 59 wajib boleh beli add-on grow: ' + rGrow.raw);
      const growId = rGrow.data.row.id;
      const pProofGrow = makeProofPng('rev-grow');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: growId, kode_warung: 'MY59', jumlah_dibayar: 15, tanggal_bayar: todayMy, bukti_bayar: pProofGrow }, { 'X-Shop-Token': tokMY59 });
      aiReceipt = { nominal: 15, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-GROW', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'addon', reqId: growId, dataUrlGambar: pProofGrow });
      const setGrowOn = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_MY59');
      assert.equal(JSON.parse(setGrowOn.value).grow, true);
      await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'addon', reqId: growId, alasan: 'Bukti tidak valid' }, adminHdr);
      const setGrowOff = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_MY59');
      assert.equal(JSON.parse(setGrowOff.value).grow, false);

      // E. Cabang setup -> kembali status='setup', aktif=0, sampai_tanggal=''
      const rSet = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MYSET', paket: 'Cabang RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMYSET });
      assert.equal(rSet.status, 200);
      assert.equal(rSet.data.harga_paket, 29, 'Harga cabang RM 29 bulanan wajib RM 29');
      const setId = rSet.data.row.id;
      const pProofSet = makeProofPng('rev-set');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: setId, kode_warung: 'MYSET', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pProofSet }, { 'X-Shop-Token': tokMYSET });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-SETUP', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      const evSet = await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: setId, dataUrlGambar: pProofSet });
      assert.equal(evSet.keputusan, 'lulus_otomatis', 'Cabang setup auto-approve gagal: ' + JSON.stringify(evSet));
      const setActive = await getLicenseRow(sqlite, 'MYSET');
      assert.equal(setActive.status, 'aktif');
      assert.equal(setActive.aktif, 1);

      const revSet = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: setId, alasan: 'Bukti palsu cabang' }, adminHdr);
      assert.equal(revSet.status, 200);
      const setReverted = await getLicenseRow(sqlite, 'MYSET');
      assert.equal(setReverted.status, 'setup');
      assert.equal(setReverted.aktif, 0);
      assert.equal(setReverted.sampai_tanggal, '');

      // F. Naik tier (RM 29 -> RM 99) -> revert tier, kuota, katalog & hari
      const upBefore = await getLicenseRow(sqlite, 'MY02');
      const rUp = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY02', paket: 'RM 99 (Bulanan)', tier: 'RM 99', periode: 'bulanan' }, { 'X-Shop-Token': tokMY02 });
      const upId = rUp.data.row.id;
      const pProofUp = makeProofPng('rev-tier');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: upId, kode_warung: 'MY02', jumlah_dibayar: 99, tanggal_bayar: todayMy, bukti_bayar: pProofUp }, { 'X-Shop-Token': tokMY02 });
      aiReceipt = { nominal: 99, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-REV-TIER', pengirim: 'X', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: upId, dataUrlGambar: pProofUp });
      const upMid = await getLicenseRow(sqlite, 'MY02');
      assert.equal(upMid.tier, 'RM 99');
      assert.equal(upMid.katalog, 1);
      assert.equal(upMid.sampai_tanggal, addDaysYmd(upBefore.sampai_tanggal, 30));

      const revUp = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: upId, alasan: 'Naik tier palsu' }, adminHdr);
      assert.equal(revUp.status, 200);
      const upAfter = await getLicenseRow(sqlite, 'MY02');
      assert.equal(upAfter.tier, 'RM 29');
      assert.equal(upAfter.max_kasir, upBefore.max_kasir);
      assert.equal(upAfter.katalog, upBefore.katalog);
      assert.equal(upAfter.sampai_tanggal, upBefore.sampai_tanggal);
    });

    // 5. Klaim atomik: dua approve paralel hanya menambah sekali
    await test('5. Approve atomik: dua approve bersamaan hanya meluluskan sekali (tidak dobel hari/kuota)', async () => {
      const licBefore = await getLicenseRow(sqlite, 'MY01');
      const rPar = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY01', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMY01 });
      const parId = rPar.data.row.id;
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: parId, kode_warung: 'MY01', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokMY01 });

      const [resA, resB] = await Promise.all([
        approvePerpanjangOrder(env, { reqId: parId, kode: 'MY01', oleh: 'Admin' }),
        approvePerpanjangOrder(env, { reqId: parId, kode: 'MY01', oleh: 'AI_OTOMATIS' }),
      ]);
      const successes = [resA, resB].filter((x) => x.ok);
      const conflicts = [resA, resB].filter((x) => !x.ok && x.status === 409 && x.alreadyDecided);
      assert.equal(successes.length, 1, 'Tepat 1 approve harus sukses');
      assert.equal(conflicts.length, 1, 'Approve kedua wajib 409 alreadyDecided');
      const licAfter = await getLicenseRow(sqlite, 'MY01');
      assert.equal(licAfter.sampai_tanggal, addDaysYmd(licBefore.sampai_tanggal, 30), 'Hari hanya boleh bertambah 30 sekali');
    });

    // 6. Batal Menunggu Bayaran oleh pemilik & admin; diblok untuk warung lain & pesanan berbukti
    await test('6. Batal Menunggu Bayaran oleh pemilik/admin; warung lain 403 & pesanan berbukti 409', async () => {
      // A. Bos pemilik membatalkan -> Dibatalkan, BAYAR_BATAL, boleh buat pesanan baru
      const r1 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY01', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMY01 });
      const id1 = r1.data.row.id;
      // Warung lain tidak boleh membatalkan
      const crossCancel = await reqJson(env, 'POST', '/api/payment/cancel', { type: 'perpanjang', reqId: id1, kode_warung: 'MY02' }, { 'X-Shop-Token': tokMY02 });
      assert.equal(crossCancel.status, 403);

      const ownerCancel = await reqJson(env, 'POST', '/api/payment/cancel', { type: 'perpanjang', reqId: id1, kode_warung: 'MY01' }, { 'X-Shop-Token': tokMY01 });
      assert.equal(ownerCancel.status, 200);
      assert.equal(ownerCancel.data.status, 'Dibatalkan');
      const logs1 = await getPaymentLogs(env, 'MY01', adminHdr);
      assert.ok(logs1.some((l) => l.aksi === 'BAYAR_BATAL' && String(l.detail || '').includes(r1.data.nomor_pesanan)));

      // Boleh buat pesanan baru & admin membatalkan via /api/admin/payment/cancel -> Ditolak, BAYAR_TOLAK
      const r2 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY01', paket: 'RM 29 (Tahunan)', tier: 'RM 29', periode: 'tahunan' }, { 'X-Shop-Token': tokMY01 });
      const id2 = r2.data.row.id;
      const adminCancel = await reqJson(env, 'POST', '/api/admin/payment/cancel', { type: 'perpanjang', reqId: id2, alasan: 'Salah paket' }, adminHdr);
      assert.equal(adminCancel.status, 200);
      assert.equal(adminCancel.data.status, 'Ditolak');
      const logs2 = await getPaymentLogs(env, 'MY01', adminHdr);
      assert.ok(logs2.some((l) => l.aksi === 'BAYAR_TOLAK' && String(l.detail || '').includes(r2.data.nomor_pesanan)));

      // Pesanan dengan bukti tidak boleh dibatalkan lewat jalur cancel
      const r3 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'MY01', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokMY01 });
      const id3 = r3.data.row.id;
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: id3, kode_warung: 'MY01', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokMY01 });
      const cancelProofed = await reqJson(env, 'POST', '/api/payment/cancel', { type: 'perpanjang', reqId: id3, kode_warung: 'MY01' }, { 'X-Shop-Token': tokMY01 });
      assert.equal(cancelProofed.status, 409);
      const adminCancelProofed = await reqJson(env, 'POST', '/api/admin/payment/cancel', { type: 'perpanjang', reqId: id3 }, adminHdr);
      assert.equal(adminCancelProofed.status, 409);
      // Cleanup: tolak normal agar MY01 bersih
      await reqJson(env, 'POST', '/api/admin/perpanjang/tolak', { reqId: id3, alasan: 'Bersih tes' }, adminHdr);
    });

    // 7. Nominal terkunci saat pesanan dibuat (harga_paket_tampilan) + fallback pesanan lama IDR
    await test('7. Nominal IDR terkunci di harga_paket_tampilan + fallback pesanan lama tanpa nominal tersimpan', async () => {
      // Buat pesanan IDR normal -> terkunci Rp87.000 (29 * 3000)
      const rId = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'ID01', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokID01 });
      assert.equal(rId.status, 200);
      const idOrd = rId.data.row.id;
      const metaInit = await getPaymentMeta(env, 'perpanjang', idOrd);
      assert.equal(metaInit.harga_paket_tampilan, 87000);

      // Simulasikan pesanan dibuat saat kurs lama (misal Rp90.000)
      await savePaymentMeta(env, 'perpanjang', idOrd, { ...metaInit, harga_paket_tampilan: 90000 });
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: idOrd, kode_warung: 'ID01', jumlah_dibayar: 87000, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokID01 });

      // Resi bernominal kurs baru (87000) wajib ditolak AI karena nominal terkunci adalah 90000
      aiReceipt = { nominal: 87000, mata_uang: 'Rp', tanggal: todayMy, penerima: 'RAJA GABUS NUSANTARA', nomor_rujukan: 'REF-IDR-OLD', pengirim: 'SITI', status_transaksi: 'berjaya', yakin: true };
      const evMismatch = await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: idOrd, dataUrlGambar: VALID_TINY_PNG });
      assert.equal(evMismatch.keputusan, 'perlu_keputusan_admin');
      assert.ok(evMismatch.alasan.includes('90.000') || evMismatch.alasan.includes('90000'));

      // Approve manual dengan jumlah_dibayar 87000 terhadap harga terkunci 90000 juga wajib gagal
      const appMismatch = await approvePerpanjangOrder(env, { reqId: idOrd, kode: 'ID01', oleh: 'Admin' });
      assert.equal(appMismatch.ok, false);
      assert.equal(appMismatch.status, 400);

      // Update bukti ke 90000 -> lulus sesuai nominal terkunci
      const metaCur = await getPaymentMeta(env, 'perpanjang', idOrd);
      await savePaymentMeta(env, 'perpanjang', idOrd, { ...metaCur, jumlah_dibayar: 90000 });
      const appMatch = await approvePerpanjangOrder(env, { reqId: idOrd, kode: 'ID01', oleh: 'Admin' });
      assert.equal(appMatch.ok, true);

      // Fallback pesanan lama tanpa harga_paket_tampilan -> dihitung dari convertPriceToIdr(harga_paket)
      const legacyInfo = getOrderExpectedAmount({ mata_uang: 'IDR', harga_paket: 29 }, 'perpanjang', '');
      assert.equal(legacyInfo.expectedCurrency, 'Rp');
      assert.equal(legacyInfo.hargaValidasi, 29 * KURS_RM_RP);
    });

    // 8. UI & Kamus + alur normal MY/ID
    await test('8. Kamus netral di ms/id/en, UI admin Belum Verifikasi Akhir & bayar-lisensi batal/revoked tanpa alert/confirm', () => {
      const keys = [
        'byr_status_dibatalkan', 'byr_batal_btn', 'byr_batal_ya_btn', 'byr_batal_tidak_btn',
        'byr_batal_konf', 'byr_batal_ok', 'byr_batal_gagal', 'byr_revoked_note_a', 'byr_revoked_note_b',
      ];
      for (const lang of ['ms', 'id', 'en']) {
        const d = loadDict(lang);
        for (const k of keys) {
          assert.equal(typeof d[k], 'string', `${lang}.${k} wajib ada`);
          assert.ok(!/\b(Rp|RM|QRIS|DuitNow|DANA|Touch\s*'?\s*n\s*Go|Malaysia|Indonesia)\b/i.test(d[k]), `${lang}.${k} wajib netral: ${d[k]}`);
        }
      }

      const bayarSrc = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');
      assert.ok(bayarSrc.includes('/api/payment/cancel'));
      assert.ok(bayarSrc.includes('mintaKonfirmasiBatal'));
      assert.ok(bayarSrc.includes('konfirmasiBatalkanPesanan'));
      assert.ok(bayarSrc.includes('dibatalkan_dari_otomatis'));
      assert.ok(!/\bwindow\.confirm\s*\(/.test(bayarSrc) && !/\bwindow\.alert\s*\(/.test(bayarSrc), 'bayar-lisensi.js tidak boleh pakai alert/confirm');

      const adminHtml = fs.readFileSync(path.join(ROOT, 'admin_perpanjang.html'), 'utf8');
      assert.ok(adminHtml.includes('id="panelBelumVerifikasiAkhir"'));
      assert.ok(adminHtml.includes('id="listBelumVerifikasiAkhir"'));
      assert.ok(adminHtml.includes('/api/admin/payment/verify-final'));
      assert.ok(adminHtml.includes('/api/admin/payment/revoke'));
      assert.ok(adminHtml.includes('/api/admin/payment/cancel'));
      assert.ok(adminHtml.includes('BAYAR_BATAL') && adminHtml.includes('BAYAR_VERIFIKASI_AKHIR') && adminHtml.includes('BAYAR_BALIK_OTOMATIS'));
    });

    // 9. Beli addon kuota lalu perpanjang tier sama tanpa add-on -> kuota addon kembali ke bawaan paket
    await test('9. Perpanjang tier sama tanpa tagihan ulang add-on mereset kuota addon ke bawaan', async () => {
      await seedLicense(sqlite, { kode: 'BA01', nama: 'Warung BA01', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA01 = await loginBos(env, 'BA01');
      const baseKasir = (await getLicenseRow(sqlite, 'BA01')).max_kasir;

      const rAdd = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'BA01', jenis_addon: 'kasir' }, { 'X-Shop-Token': tokBA01 });
      assert.equal(rAdd.status, 200);
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: rAdd.data.row.id, kode_warung: 'BA01', jumlah_dibayar: 15, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA01 });
      const appAdd = await reqJson(env, 'POST', '/api/admin/addon/approve', { rowId: rAdd.data.row.id }, adminHdr);
      assert.equal(appAdd.status, 200);
      assert.equal((await getLicenseRow(sqlite, 'BA01')).max_kasir, baseKasir + 1);

      const rRen = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA01', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokBA01 });
      assert.equal(rRen.status, 200);
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: rRen.data.row.id, kode_warung: 'BA01', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA01 });
      const appRen = await reqJson(env, 'POST', '/api/admin/perpanjang/approve', { reqId: rRen.data.row.id, kode: 'BA01' }, adminHdr);
      assert.equal(appRen.status, 200);
      const afterBA01 = await getLicenseRow(sqlite, 'BA01');
      assert.equal(afterBA01.max_kasir, baseKasir + 1, 'Kuota addon kasir yang masih aktif wajib dipertahankan sesudah perpanjang paket');
      const expBA01 = JSON.parse(afterBA01.addon_expires_json || '{}');
      assert.ok(expBA01.kasir && expBA01.kasir >= todayMy, 'addon_expires_json.kasir wajib tetap ada sesudah perpanjang paket');
    });

    // 10. Naik tier -> beli addon -> matikan naik tier: addon tetap, tier dan kuota bawaan kembali
    await test('10. Matikan naik tier mengurangi selisih sehingga addon sesudah naik tier tetap utuh', async () => {
      await seedLicense(sqlite, { kode: 'BA02', nama: 'Warung BA02', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA02 = await loginBos(env, 'BA02');
      const before = await getLicenseRow(sqlite, 'BA02');

      const rUp = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA02', paket: 'RM 59 (Bulanan)', tier: 'RM 59', periode: 'bulanan' }, { 'X-Shop-Token': tokBA02 });
      const upId = rUp.data.row.id;
      const pProofBa02 = makeProofPng('ba02-up');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: upId, kode_warung: 'BA02', jumlah_dibayar: 59, tanggal_bayar: todayMy, bukti_bayar: pProofBa02 }, { 'X-Shop-Token': tokBA02 });
      aiReceipt = { nominal: 59, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-BA02-UP', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      const evUp = await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: upId, dataUrlGambar: pProofBa02 });
      assert.equal(evUp.keputusan, 'lulus_otomatis');
      assert.equal((await getLicenseRow(sqlite, 'BA02')).max_kasir, 1);

      // Beli addon kasir (+1 -> 2) & katalog sesudah naik tier ke RM 59
      const rKas = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'BA02', jenis_addon: 'kasir' }, { 'X-Shop-Token': tokBA02 });
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: rKas.data.row.id, kode_warung: 'BA02', jumlah_dibayar: 15, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA02 });
      assert.equal((await reqJson(env, 'POST', '/api/admin/addon/approve', { rowId: rKas.data.row.id }, adminHdr)).status, 200);
      const rKat = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'BA02', jenis_addon: 'katalog' }, { 'X-Shop-Token': tokBA02 });
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: rKat.data.row.id, kode_warung: 'BA02', jumlah_dibayar: 25, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA02 });
      assert.equal((await reqJson(env, 'POST', '/api/admin/addon/approve', { rowId: rKat.data.row.id }, adminHdr)).status, 200);
      assert.equal((await getLicenseRow(sqlite, 'BA02')).max_kasir, 2);
      assert.equal((await getLicenseRow(sqlite, 'BA02')).katalog, 1);

      // Matikan naik tier -> tier kembali RM 29, max_kasir = 2 (1 bawaan + 1 addon), max_meja = 15, katalog terpisah tetap 1
      const revUp = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'perpanjang', reqId: upId, alasan: 'Bukti palsu' }, adminHdr);
      assert.equal(revUp.status, 200);
      const after = await getLicenseRow(sqlite, 'BA02');
      assert.equal(after.tier, 'RM 29');
      assert.equal(after.max_kasir, 2, 'Addon kasir sesudah naik tier wajib tetap utuh');
      assert.equal(after.max_meja, 15, 'Kuota bawaan meja kembali ke RM 29');
      assert.equal(after.katalog, 1, 'Katalog yang dibeli terpisah tidak boleh ikut dimatikan');
      assert.equal(after.sampai_tanggal, before.sampai_tanggal);
    });

    // 11. Batal lalu submit-proof -> 409, AI tidak jalan; submit-proof lalu batal -> tetap 409
    await test('11. Balapan batal vs submit-proof aman di kedua arah (409, pesanan batal tidak hidup lagi)', async () => {
      await seedLicense(sqlite, { kode: 'BA03', nama: 'Warung BA03', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA03 = await loginBos(env, 'BA03');

      // A. Batal selesai tepat sebelum UPDATE submit-proof
      const r1 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA03', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokBA03 });
      const id1 = r1.data.row.id;
      let fired = false;
      telegramCalls.length = 0;
      dbHooks.beforeRun = async (sql) => {
        if (!fired && sql.includes('UPDATE perpanjang_requests SET status = ?, tanggal_bayar = ?')) {
          fired = true;
          await cancelPendingPaymentOrder(env, { type: 'perpanjang', reqId: id1, kode: 'BA03', oleh: 'bos', isAdmin: false });
        }
      };
      const spRes = await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: id1, kode_warung: 'BA03', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA03 });
      dbHooks.beforeRun = null;
      assert.equal(spRes.status, 409, 'Submit-proof sesudah batal wajib 409');
      const row1 = sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(id1);
      const meta1 = await getPaymentMeta(env, 'perpanjang', id1);
      assert.equal(row1.status, 'Dibatalkan');
      assert.equal(meta1.status, 'Dibatalkan');
      assert.equal(Boolean(meta1.bukti_bayar), false);
      assert.equal(telegramCalls.length, 0, 'Evaluasi AI tidak boleh jalan untuk pesanan batal');

      // B. Submit-proof lalu batal -> tetap 409
      const r2 = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA03', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokBA03 });
      const id2 = r2.data.row.id;
      const sp2 = await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: id2, kode_warung: 'BA03', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }, { 'X-Shop-Token': tokBA03 });
      assert.equal(sp2.status, 200);
      const c2 = await reqJson(env, 'POST', '/api/payment/cancel', { type: 'perpanjang', reqId: id2, kode_warung: 'BA03' }, { 'X-Shop-Token': tokBA03 });
      assert.equal(c2.status, 409);
      await reqJson(env, 'POST', '/api/admin/perpanjang/tolak', { reqId: id2, alasan: 'Bersih tes' }, adminHdr);
    });

    // 12. Verifikasi akhir bersamaan matikan -> status akhir satu, panel dan SQL sama
    await test('12. Verifikasi akhir bersamaan matikan menjaga SQL dan metadata tetap sama', async () => {
      await seedLicense(sqlite, { kode: 'BA04', nama: 'Warung BA04', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA04 = await loginBos(env, 'BA04');
      const r = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA04', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokBA04 });
      const pid = r.data.row.id;
      const pProofBa04 = makeProofPng('ba04-race');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: pid, kode_warung: 'BA04', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pProofBa04 }, { 'X-Shop-Token': tokBA04 });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-BA04-RACE', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: pid, dataUrlGambar: pProofBa04 });

      let injected = false;
      dbHooks.afterFirst = async (sql, params) => {
        if (!injected && sql.includes('FROM settings') && params && params[0] === 'pay_meta_perpanjang_' + pid) {
          injected = true;
          dbHooks.afterFirst = null;
          await revokeAutoApprovedOrder(env, { type: 'perpanjang', reqId: pid, alasan: 'Palsu saat balapan', oleh: 'Admin (Telegram)' });
        }
      };
      const vfRes = await markPaymentFinalVerified(env, { type: 'perpanjang', reqId: pid, oleh: 'Admin' });
      dbHooks.afterFirst = null;
      assert.equal(vfRes.ok, false);
      assert.equal(vfRes.status, 409);

      const dbRow = sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(pid);
      const metaAfter = await getPaymentMeta(env, 'perpanjang', pid);
      assert.equal(dbRow.status, 'Ditolak');
      assert.equal(metaAfter.status, 'Ditolak');
      assert.equal(metaAfter.verifikasi_akhir_status, 'dibatalkan');
      assert.equal(metaAfter.dibatalkan_dari_otomatis, true);
    });

    // 13. AI gagal sesudah admin approve manual -> pesanan tetap Aktif & tidak ditimpa
    await test('13. AI gagal sesudah admin approve manual tidak menimpa meta atau status Aktif', async () => {
      await seedLicense(sqlite, { kode: 'BA05', nama: 'Warung BA05', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA05 = await loginBos(env, 'BA05');
      const r = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'BA05', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokBA05 });
      const pid = r.data.row.id;
      const origAiRun = env.AI.run;
      const waitTasks = [];
      let adminApproved = false;
      telegramCalls.length = 0;
      env.AI.run = async () => {
        await approvePerpanjangOrder(env, { reqId: pid, kode: 'BA05', oleh: 'Admin' });
        adminApproved = true;
        throw new Error('timeout');
      };
      const spRes = await worker.fetch(
        new Request('http://local/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shop-Token': tokBA05 },
          body: JSON.stringify({ type: 'perpanjang', reqId: pid, kode_warung: 'BA05', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: VALID_TINY_PNG }),
        }),
        env,
        { waitUntil: (p) => waitTasks.push(p) }
      );
      assert.equal(spRes.status, 200);
      await Promise.all(waitTasks);
      env.AI.run = origAiRun;

      assert.equal(adminApproved, true);
      const dbRow = sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(pid);
      const metaAfter = await getPaymentMeta(env, 'perpanjang', pid);
      assert.equal(dbRow.status, 'Aktif');
      assert.equal(metaAfter.status, 'Aktif');
      assert.equal(metaAfter.verifikasi_akhir_status, 'sudah');
      assert.notEqual(metaAfter.ai_status, 'perlu_keputusan_admin');
      assert.equal(telegramCalls.length, 0, 'Tidak boleh kirim notif perlu keputusan manual untuk pesanan sudah Aktif');
    });

    // 14. body.paket dan body.email_pembeli karangan tidak masuk DB, audit log, atau Telegram
    await test('14. body.paket dan body.email_pembeli karangan diabaikan dari DB, log, dan Telegram', async () => {
      await seedLicense(sqlite, { kode: 'BA06', nama: 'Warung BA06', email: 'asli@warung.test', tier: 'RM 59', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokBA06 = await loginBos(env, 'BA06');
      const fakePaket = 'RM 99 Tahunan LUNAS PALSU';
      const fakeEmail = 'hacker@evil.test';

      const rPerp = await reqJson(env, 'POST', '/api/perpanjang/request', {
        kode_warung: 'BA06',
        paket: fakePaket,
        tier: 'RM 29',
        periode: 'bulanan',
        email_pembeli: fakeEmail,
      }, { 'X-Shop-Token': tokBA06 });
      assert.equal(rPerp.status, 200);
      assert.equal(rPerp.data.row.email_pembeli, 'asli@warung.test');
      assert.ok(!String(rPerp.data.row.paket).includes('PALSU'));

      const rAdd = await reqJson(env, 'POST', '/api/addon/request', {
        kode_warung: 'BA06',
        jenis_addon: 'meja',
        paket: fakePaket,
        email_pembeli: fakeEmail,
      }, { 'X-Shop-Token': tokBA06 });
      assert.equal(rAdd.status, 200);
      assert.equal(rAdd.data.row.email_pembeli, 'asli@warung.test');
      assert.equal(rAdd.data.row.paket, 'Tambah +15 Meja (RM 10/bln)');

      telegramCalls.length = 0;
      aiReceipt = { nominal: 10, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-BA06-LBL', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      const waitTasks14 = [];
      const spAdd = await worker.fetch(
        new Request('http://local/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shop-Token': tokBA06 },
          body: JSON.stringify({ type: 'addon', reqId: rAdd.data.row.id, kode_warung: 'BA06', jumlah_dibayar: 10, tanggal_bayar: todayMy, bukti_bayar: makeProofPng('ba06-lbl') }),
        }),
        env,
        { waitUntil: (p) => waitTasks14.push(p) }
      );
      assert.equal(spAdd.status, 200);
      await Promise.all(waitTasks14);

      const tgTxt = telegramCalls.map((c) => c.body.text || '').join('\n');
      assert.ok(tgTxt.includes('Tambah +15 Meja (RM 10/bln)'));
      assert.ok(!tgTxt.includes('PALSU') && !tgTxt.includes(fakeEmail));
      const logs = await getPaymentLogs(env, 'BA06', adminHdr);
      const allLogsTxt = JSON.stringify(logs);
      assert.ok(!allLogsTxt.includes('PALSU') && !allLogsTxt.includes(fakeEmail));
    });

    // 15. Revoke addon saat kolom di bawah bawaan tier -> hasil tidak di bawah bawaan tier
    await test('15. Revoke addon kuota membatasi bawah pada kuota bawaan tier (bukan 0)', async () => {
      await seedLicense(sqlite, { kode: 'BA07', nama: 'Warung BA07', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const nowIso = new Date().toISOString();
      // Simulasikan data awal korup max_meja = 10 (< bawaan RM 29 yaitu 15)
      sqlite.prepare('UPDATE licenses SET max_meja = 10 WHERE kode_warung = ?').run('BA07');
      sqlite.prepare('INSERT INTO addon_requests (id, kode_warung, jenis_addon, jumlah_lama, jumlah_baru, paket, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('add_floor_ba07', 'BA07', 'meja', 10, 25, 'Tambah +15 Meja (RM 10/bln)', PAYMENT_STATUS.ACTIVE, nowIso, nowIso);
      await savePaymentMeta(env, 'addon', 'add_floor_ba07', {
        reqId: 'add_floor_ba07',
        type: 'addon',
        kode_warung: 'BA07',
        status: PAYMENT_STATUS.ACTIVE,
        ai_status: 'lulus_otomatis',
        mata_uang: 'MYR',
        harga_paket: 10,
        jumlah_dibayar: 10,
        efek_diberikan: { type: 'addon', jenis_addon: 'meja', delta: 15 },
      });
      const revRes = await reqJson(env, 'POST', '/api/admin/payment/revoke', { type: 'addon', reqId: 'add_floor_ba07', alasan: 'Uji batas bawah' }, adminHdr);
      assert.equal(revRes.status, 200);
      assert.equal((await getLicenseRow(sqlite, 'BA07')).max_meja, 15, 'Revoke tidak boleh menulis di bawah bawaan tier RM 29 (15)');
    });

    // 16. Approve paralel khusus pesanan addon: hanya 1 sukses, kuota bertambah sekali
    await test('16. Approve paralel addon: dua approve bersamaan hanya meluluskan sekali (kuota +15 sekali)', async () => {
      await seedLicense(sqlite, { kode: 'TA01', nama: 'Warung TA01', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA01 = await loginBos(env, 'TA01');
      const mejaBefore = (await getLicenseRow(sqlite, 'TA01')).max_meja;

      const rAdd = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'TA01', jenis_addon: 'meja' }, { 'X-Shop-Token': tokTA01 });
      assert.equal(rAdd.status, 200, rAdd.raw);
      const addId = rAdd.data.row.id;
      const pProof = makeProofPng('ta01-par-addon');
      const sub = await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: addId, kode_warung: 'TA01', jumlah_dibayar: 10, tanggal_bayar: todayMy, bukti_bayar: pProof }, { 'X-Shop-Token': tokTA01 });
      assert.equal(sub.status, 200, sub.raw);

      const [resA, resB] = await Promise.all([
        approveAddonOrder(env, { rowId: addId, oleh: 'Admin' }),
        approveAddonOrder(env, { rowId: addId, oleh: 'AI_OTOMATIS' }),
      ]);
      const successes = [resA, resB].filter((x) => x.ok);
      const dupes = [resA, resB].filter((x) => !x.ok && x.alreadyDecided);
      assert.equal(successes.length, 1, 'Tepat 1 approve addon harus sukses: ' + JSON.stringify([resA, resB]));
      assert.equal(dupes.length, 1, 'Approve kedua harus ditolak alreadyDecided');
      assert.equal((await getLicenseRow(sqlite, 'TA01')).max_meja, mejaBefore + 15, 'Kuota meja hanya boleh bertambah sekali (+15)');
    });

    // 17. Callback Telegram dari chat bukan admin: diabaikan, pesanan tidak berubah
    await test('17. Callback Telegram dari chat bukan admin diabaikan tanpa mengubah pesanan', async () => {
      await seedLicense(sqlite, { kode: 'TA02', nama: 'Warung TA02', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA02 = await loginBos(env, 'TA02');

      // A. Pesanan Menunggu Verifikasi -> bayar:lulus: dari chat bukan admin
      const rWait = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'TA02', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokTA02 });
      const waitId = rWait.data.row.id;
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: waitId, kode_warung: 'TA02', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: makeProofPng('ta02-wait') }, { 'X-Shop-Token': tokTA02 });

      // B. Pesanan lulus otomatis -> bayar:verif: & bayar:balik: dari chat bukan admin
      const rAuto = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'TA02', jenis_addon: 'meja' }, { 'X-Shop-Token': tokTA02 });
      const autoId = rAuto.data.row.id;
      const pAuto = makeProofPng('ta02-auto');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: autoId, kode_warung: 'TA02', jumlah_dibayar: 10, tanggal_bayar: todayMy, bukti_bayar: pAuto }, { 'X-Shop-Token': tokTA02 });
      aiReceipt = { nominal: 10, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TA02-AUTO', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      const evAuto = await evaluasiResiOtomatis(env, { type: 'addon', reqId: autoId, dataUrlGambar: pAuto });
      assert.equal(evAuto.keputusan, 'lulus_otomatis');
      const licMid = await getLicenseRow(sqlite, 'TA02');

      telegramCalls.length = 0;
      const nonAdminCallbacks = [
        { id: 'cb_na_1', data: 'bayar:lulus:perpanjang:' + waitId, message: { chat: { id: 999999 }, message_id: 201 } },
        { id: 'cb_na_2', data: 'bayar:verif:tambahan:' + autoId, message: { chat: { id: 999999 }, message_id: 202 } },
        { id: 'cb_na_3', data: 'bayar:balik:tambahan:' + autoId, message: { chat: { id: 999999 }, message_id: 203 } },
      ];
      for (const cb of nonAdminCallbacks) {
        const resp = await reqJson(env, 'POST', '/api/telegram/webhook', { callback_query: cb }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
        assert.equal(resp.status, 200);
        assert.equal(resp.data.ignored, true, 'Callback bukan admin wajib diabaikan: ' + cb.data);
      }

      assert.equal(telegramCalls.filter((c) => c.url.includes('answerCallbackQuery') || c.url.includes('editMessageText')).length, 0, 'Tidak boleh merespons callback chat bukan admin');
      assert.equal(sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(waitId).status, PAYMENT_STATUS.WAITING_VERIFICATION);
      assert.equal(sqlite.prepare('SELECT status FROM addon_requests WHERE id = ?').get(autoId).status, PAYMENT_STATUS.ACTIVE);
      assert.equal((await getPaymentMeta(env, 'addon', autoId)).verifikasi_akhir_status, 'belum');
      assert.equal((await getLicenseRow(sqlite, 'TA02')).max_meja, licMid.max_meja);
      assert.equal((await getLicenseRow(sqlite, 'TA02')).sampai_tanggal, licMid.sampai_tanggal);
    });

    // 18. Secret Telegram salah: ditolak 403, pesanan tidak berubah
    await test('18. Secret Telegram salah ditolak 403 dan pesanan tidak berubah', async () => {
      await seedLicense(sqlite, { kode: 'TA03', nama: 'Warung TA03', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA03 = await loginBos(env, 'TA03');
      const rP = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'TA03', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokTA03 });
      const pid = rP.data.row.id;
      const waits18 = [];
      const sub18 = await worker.fetch(
        new Request('http://localhost/api/payment/submit-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shop-Token': tokTA03 },
          body: JSON.stringify({ type: 'perpanjang', reqId: pid, kode_warung: 'TA03', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: makeProofPng('ta03-sec') }),
        }),
        env,
        { waitUntil: (p) => waits18.push(Promise.resolve(p).catch(() => {})) }
      );
      assert.equal(sub18.status, 200);
      await Promise.all(waits18);
      // Pastikan pesanan tetap Menunggu Verifikasi (AI sebelumnya gagal nominal -> wajib_manual)
      assert.equal(sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(pid).status, PAYMENT_STATUS.WAITING_VERIFICATION);
      const expBefore = (await getLicenseRow(sqlite, 'TA03')).sampai_tanggal;

      telegramCalls.length = 0;
      const badSecret = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_sec_1', data: 'bayar:lulus:perpanjang:' + pid, message: { chat: { id: 123456 }, message_id: 301 } },
      }, { 'x-telegram-bot-api-secret-token': 'secret-palsu-salah' });
      assert.equal(badSecret.status, 403);
      assert.equal(badSecret.data.ok, false);

      const noSecret = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_sec_2', data: 'bayar:lulus:perpanjang:' + pid, message: { chat: { id: 123456 }, message_id: 302 } },
      });
      assert.equal(noSecret.status, 403);
      assert.equal(noSecret.data.ok, false);

      assert.equal(telegramCalls.length, 0);
      assert.equal(sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(pid).status, PAYMENT_STATUS.WAITING_VERIFICATION);
      assert.equal((await getLicenseRow(sqlite, 'TA03')).sampai_tanggal, expBefore);
    });

    // 19. ID pesanan karangan di callback bayar:verif: dan bayar:balik:
    await test('19. ID pesanan karangan di callback bayar:verif dan bayar:balik tidak error dan tidak mengubah pesanan', async () => {
      await seedLicense(sqlite, { kode: 'TA04', nama: 'Warung TA04', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA04 = await loginBos(env, 'TA04');
      const rP = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'TA04', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokTA04 });
      const realId = rP.data.row.id;
      const pReal = makeProofPng('ta04-real');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: realId, kode_warung: 'TA04', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pReal }, { 'X-Shop-Token': tokTA04 });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TA04-REAL', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: realId, dataUrlGambar: pReal });
      const expAfterAuto = (await getLicenseRow(sqlite, 'TA04')).sampai_tanggal;

      telegramCalls.length = 0;
      const fakeCallbacks = [
        'bayar:verif:perpanjang:id_karangan_999',
        'bayar:verif:tambahan:id_karangan_999',
        'bayar:balik:perpanjang:id_karangan_999',
        'bayar:balik:tambahan:id_karangan_999',
      ];
      for (let i = 0; i < fakeCallbacks.length; i++) {
        const res = await reqJson(env, 'POST', '/api/telegram/webhook', {
          callback_query: { id: 'cb_fake_' + i, data: fakeCallbacks[i], message: { chat: { id: 123456 }, message_id: 400 + i } },
        }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
        assert.equal(res.status, 200, fakeCallbacks[i]);
        assert.equal(res.data.ok, true, fakeCallbacks[i]);
        assert.equal(res.data.found, false, fakeCallbacks[i]);
      }

      const answers = telegramCalls.filter((c) => c.url.includes('answerCallbackQuery')).map((c) => c.body.text || '');
      assert.equal(answers.length, 4);
      for (const a of answers) {
        assert.ok(a.includes('tidak ditemukan'), 'Pesan jawaban harus menyebut tidak ditemukan: ' + a);
      }
      assert.equal(sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(realId).status, PAYMENT_STATUS.ACTIVE);
      assert.equal((await getPaymentMeta(env, 'perpanjang', realId)).verifikasi_akhir_status, 'belum');
      assert.equal((await getLicenseRow(sqlite, 'TA04')).sampai_tanggal, expAfterAuto);
    });

    // 20. Replay bayar:balik: dua kali (addon & perpanjang) -> kedua ditolak alreadyDecided, efek hanya dibalik sekali
    await test('20. Replay bayar:balik dua kali: kedua ditolak alreadyDecided, kuota & masa aktif tidak berkurang dua kali', async () => {
      await seedLicense(sqlite, { kode: 'TA05', nama: 'Warung TA05', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA05 = await loginBos(env, 'TA05');
      const licInit = await getLicenseRow(sqlite, 'TA05');

      // A. Addon meja auto-approve -> bayar:balik: dua kali via Telegram
      const rAdd = await reqJson(env, 'POST', '/api/addon/request', { kode_warung: 'TA05', jenis_addon: 'meja' }, { 'X-Shop-Token': tokTA05 });
      const addId = rAdd.data.row.id;
      const pAdd = makeProofPng('ta05-balik-add');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'addon', reqId: addId, kode_warung: 'TA05', jumlah_dibayar: 10, tanggal_bayar: todayMy, bukti_bayar: pAdd }, { 'X-Shop-Token': tokTA05 });
      aiReceipt = { nominal: 10, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TA05-ADD', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'addon', reqId: addId, dataUrlGambar: pAdd });
      assert.equal((await getLicenseRow(sqlite, 'TA05')).max_meja, licInit.max_meja + 15);

      const balikAdd1 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_ba_1', data: 'bayar:balik:tambahan:' + addId, message: { chat: { id: 123456 }, message_id: 501 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(balikAdd1.status, 200);
      assert.equal(balikAdd1.data.ok, true);
      assert.equal(balikAdd1.data.action, 'balik');
      assert.equal((await getLicenseRow(sqlite, 'TA05')).max_meja, licInit.max_meja);

      telegramCalls.length = 0;
      const balikAdd2 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_ba_2', data: 'bayar:balik:tambahan:' + addId, message: { chat: { id: 123456 }, message_id: 501 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(balikAdd2.status, 200);
      assert.equal(balikAdd2.data.ok, false);
      const ansAdd2 = telegramCalls.find((c) => c.url.includes('answerCallbackQuery'));
      assert.ok(ansAdd2 && ansAdd2.body.text === 'Pesanan sudah dibalikkan', 'Replay Telegram wajib jawab sudah dibalikkan');
      const directAdd2 = await revokeAutoApprovedOrder(env, { type: 'addon', reqId: addId, alasan: 'Replay langsung', oleh: 'Admin' });
      assert.equal(directAdd2.ok, false);
      assert.equal(directAdd2.alreadyDecided, true);
      assert.equal((await getLicenseRow(sqlite, 'TA05')).max_meja, licInit.max_meja, 'Kuota meja tidak boleh berkurang dua kali');

      // B. Perpanjang auto-approve -> bayar:balik: dua kali via Telegram
      const rPerp = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'TA05', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokTA05 });
      const perpId = rPerp.data.row.id;
      const pPerp = makeProofPng('ta05-balik-perp');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: perpId, kode_warung: 'TA05', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pPerp }, { 'X-Shop-Token': tokTA05 });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TA05-PERP', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: perpId, dataUrlGambar: pPerp });
      assert.equal((await getLicenseRow(sqlite, 'TA05')).sampai_tanggal, addDaysYmd(licInit.sampai_tanggal, 30));

      const balikPerp1 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_bp_1', data: 'bayar:balik:perpanjang:' + perpId, message: { chat: { id: 123456 }, message_id: 502 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(balikPerp1.status, 200);
      assert.equal(balikPerp1.data.ok, true);
      assert.equal((await getLicenseRow(sqlite, 'TA05')).sampai_tanggal, licInit.sampai_tanggal);

      telegramCalls.length = 0;
      const balikPerp2 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_bp_2', data: 'bayar:balik:perpanjang:' + perpId, message: { chat: { id: 123456 }, message_id: 502 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(balikPerp2.status, 200);
      assert.equal(balikPerp2.data.ok, false);
      const ansPerp2 = telegramCalls.find((c) => c.url.includes('answerCallbackQuery'));
      assert.ok(ansPerp2 && ansPerp2.body.text === 'Pesanan sudah dibalikkan');
      const directPerp2 = await revokeAutoApprovedOrder(env, { type: 'perpanjang', reqId: perpId, alasan: 'Replay langsung', oleh: 'Admin' });
      assert.equal(directPerp2.ok, false);
      assert.equal(directPerp2.alreadyDecided, true);
      assert.equal((await getLicenseRow(sqlite, 'TA05')).sampai_tanggal, licInit.sampai_tanggal, 'Masa aktif tidak boleh berkurang dua kali');
      assert.equal((await getLicenseRow(sqlite, 'TA05')).max_meja, licInit.max_meja);
    });

    // 21. Replay bayar:verif: dua kali -> idempoten, tidak mengubah apa pun
    await test('21. Replay bayar:verif dua kali bersifat idempoten dan tidak mengubah metadata maupun audit log', async () => {
      await seedLicense(sqlite, { kode: 'TA06', nama: 'Warung TA06', tier: 'RM 29', periode: 'bulanan', sampai: addDaysYmd(todayMy, 10), negara: 'MY', mataUang: 'MYR', pinBosHash: pinHash });
      const tokTA06 = await loginBos(env, 'TA06');
      const rP = await reqJson(env, 'POST', '/api/perpanjang/request', { kode_warung: 'TA06', paket: 'RM 29 (Bulanan)', tier: 'RM 29', periode: 'bulanan' }, { 'X-Shop-Token': tokTA06 });
      const pid = rP.data.row.id;
      const pVerif = makeProofPng('ta06-verif-replay');
      await reqJson(env, 'POST', '/api/payment/submit-proof', { type: 'perpanjang', reqId: pid, kode_warung: 'TA06', jumlah_dibayar: 29, tanggal_bayar: todayMy, bukti_bayar: pVerif }, { 'X-Shop-Token': tokTA06 });
      aiReceipt = { nominal: 29, mata_uang: 'RM', tanggal: todayMy, penerima: 'HAFIS MUHAMMAD', nomor_rujukan: 'REF-TA06-VR', pengirim: 'A', status_transaksi: 'berjaya', yakin: true };
      await evaluasiResiOtomatis(env, { type: 'perpanjang', reqId: pid, dataUrlGambar: pVerif });
      const licBefore = await getLicenseRow(sqlite, 'TA06');

      const v1 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_vr_1', data: 'bayar:verif:perpanjang:' + pid, message: { chat: { id: 123456 }, message_id: 601 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(v1.status, 200);
      assert.equal(v1.data.ok, true);
      assert.equal(v1.data.action, 'verif');

      const meta1 = await getPaymentMeta(env, 'perpanjang', pid);
      assert.equal(meta1.verifikasi_akhir_status, 'sudah');
      const logs1 = (await getPaymentLogs(env, 'TA06', adminHdr)).filter((l) => l.aksi === 'BAYAR_VERIFIKASI_AKHIR');
      assert.equal(logs1.length, 1);

      const v2 = await reqJson(env, 'POST', '/api/telegram/webhook', {
        callback_query: { id: 'cb_vr_2', data: 'bayar:verif:perpanjang:' + pid, message: { chat: { id: 123456 }, message_id: 601 } },
      }, { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET });
      assert.equal(v2.status, 200);
      assert.equal(v2.data.ok, true);
      assert.equal(v2.data.action, 'verif');

      const meta2 = await getPaymentMeta(env, 'perpanjang', pid);
      assert.equal(meta2.verifikasi_akhir_status, 'sudah');
      assert.equal(meta2.verifikasi_akhir_pada, meta1.verifikasi_akhir_pada, 'Timestamp verifikasi akhir tidak boleh berubah');
      assert.equal(meta2.verifikasi_akhir_oleh, meta1.verifikasi_akhir_oleh);
      const logs2 = (await getPaymentLogs(env, 'TA06', adminHdr)).filter((l) => l.aksi === 'BAYAR_VERIFIKASI_AKHIR');
      assert.equal(logs2.length, 1, 'Replay verif tidak boleh menambah baris audit log baru');
      assert.equal(sqlite.prepare('SELECT status FROM perpanjang_requests WHERE id = ?').get(pid).status, PAYMENT_STATUS.ACTIVE);
      assert.equal((await getLicenseRow(sqlite, 'TA06')).sampai_tanggal, licBefore.sampai_tanggal);
      assert.equal((await getLicenseRow(sqlite, 'TA06')).max_meja, licBefore.max_meja);

      const directV2 = await markPaymentFinalVerified(env, { type: 'perpanjang', reqId: pid, oleh: 'Admin Lain' });
      assert.equal(directV2.ok, true);
      assert.equal(directV2.alreadyVerified, true);
    });

    console.log(`HASIL paket-bayar-aman: ${passed}/21 lulus`);
  } finally {
    globalThis.fetch = origFetch;
  }
}

run().catch((err) => {
  console.error('FAIL paket-bayar-aman:', err);
  process.exit(1);
});
