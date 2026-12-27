import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession } from '../worker/auth.mjs';
import { addDaysYmd, formatYmdInTz } from '../worker/helpers.mjs';
import {
  ADDON_PRICES_RM,
  INCLUDED_ALL_TIER_ADDONS,
  parseAddonExpiresMap,
} from '../worker/lisensi.mjs';
import {
  approveAddonOrder,
  approvePerpanjangOrder,
  expireOverdueAddons,
  savePaymentMeta,
} from '../worker/pembayaran.mjs';
import { escapeXml, buildCoretaxXmlDocument } from '../worker/einvoice.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeSqliteD1(sqlite) {
  const norm = (v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const plain = (r) => (r && typeof r === 'object' ? { ...r } : null);
  return {
    prepare(sql) {
      const bound = (args) => {
        const params = args.map(norm);
        return {
          _execSync() {
            const stmt = sqlite.prepare(sql);
            if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
              return { results: stmt.all(...params).map(plain), success: true, meta: { changes: 0 } };
            }
            const info = stmt.run(...params);
            return { results: [], success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
          async all() {
            return { results: sqlite.prepare(sql).all(...params).map(plain), success: true, meta: { changes: 0 } };
          },
          async first() {
            return plain(sqlite.prepare(sql).get(...params));
          },
          async run() {
            const info = sqlite.prepare(sql).run(...params);
            return { success: true, meta: { changes: Number(info?.changes) || 0, last_row_id: Number(info?.lastInsertRowid) || 0 } };
          },
        };
      };
      return {
        bind(...args) { return bound(args); },
        all() { return bound([]).all(); },
        first() { return bound([]).first(); },
        run() { return bound([]).run(); },
      };
    },
    async batch(stmts) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const out = [];
        for (const s of stmts) out.push(s._execSync());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        try { sqlite.exec('ROLLBACK'); } catch (_) {}
        throw e;
      }
    },
  };
}

function makeMockKv() {
  const map = new Map();
  return {
    async get(k, type) {
      const v = map.get(k);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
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

function createTestEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  return {
    sqlite,
    env: {
      DB: makeSqliteD1(sqlite),
      ADMIN_KV: makeMockKv(),
      ADMIN_PASSWORD: 'test-admin-password',
    },
  };
}

function seedLicense(sqlite, {
  id, kode, nama = 'Warung Tes', email = 'bos@test.com', tier = 'RM 29',
  aktif = 1, sampai_tanggal, addon_expires_json = '{}', negara = 'MY', tz = 'Asia/Kuala_Lumpur', mata_uang = 'MYR',
}) {
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, tier, periode, aktif, sampai_tanggal, addon_expires_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'bulanan', ?, ?, ?, 'aktif', ?, ?)
  `).run(id, kode, nama, email, tier, aktif, sampai_tanggal, addon_expires_json, now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
  `).run(`sn_${id}`, `negara_${kode}`, JSON.stringify({ negara }), now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
  `).run(`st_${id}`, `tz_${kode}`, JSON.stringify({ tz }), now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
  `).run(`sm_${id}`, `mata_uang_${kode}`, JSON.stringify({ code: mata_uang, locked: true }), now, now);
}

async function callApi(env, route, body = {}, headers = {}) {
  const req = new Request('http://localhost' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    data = null;
  }
  return { status: res.status, data };
}

async function runTests() {
  let passed = 0;
  async function check(name, fn) {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  }

  console.log('=== Tes Perbaikan Nomor 3 (MyInvois, e-Faktur Coretax XML, Laporan Lanjutan) ===');

  await check('Harga add-on & penghapusan kunci warisan laporan', async () => {
    assert.equal(ADDON_PRICES_RM.myinvois, 5);
    assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, 'efaktur'), false);
    assert.equal(ADDON_PRICES_RM.laporan, 5);
    assert.equal(INCLUDED_ALL_TIER_ADDONS.has('laporan'), false);
    assert.equal(INCLUDED_ALL_TIER_ADDONS.has('backup'), true);
    assert.equal(INCLUDED_ALL_TIER_ADDONS.has('offline'), true);

    const tambahan = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
    assert.ok(tambahan.includes('id="btnAddonLaporan"'));
    assert.ok(tambahan.includes('id="btnAddonMyInvois"'));
    assert.ok(tambahan.includes('id="btnAddonEfaktur"'));
    assert.ok(tambahan.includes("ajukan(event, 'laporan', 1, 'tmb_btn_laporan', 'RM 5 / bulan', 5, 15000)"));
    assert.ok(tambahan.includes("ajukan(event, 'myinvois', 1, 'tmb_btn_myinvois', 'MyInvois', 5)"));
    assert.ok(tambahan.includes('Starter') && tambahan.includes('Business') && tambahan.includes('Pro'));
    assert.ok(tambahan.includes("ajukan(event, 'efaktur', 1, 'tmb_btn_efaktur', 'Rp 15.000 / bulan', 0, 15000)"));
  });

  await check('Kunci terkunci untuk paket tanpa add-on dan terbuka untuk RM 99/TRIAL', async () => {
    const { sqlite, env } = createTestEnv();
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const exp = addDaysYmd(today, 30);

    seedLicense(sqlite, { id: 'l_my29', kode: 'KM-MY-29', tier: 'RM 29', sampai_tanggal: exp, negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR' });
    seedLicense(sqlite, { id: 'l_id59', kode: 'KM-ID-59', tier: 'RM 59', sampai_tanggal: exp, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });
    seedLicense(sqlite, { id: 'l_my99', kode: 'KM-MY-99', tier: 'RM 99', sampai_tanggal: exp, negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR' });
    seedLicense(sqlite, { id: 'l_idtr', kode: 'KM-ID-TR', tier: 'TRIAL', sampai_tanggal: exp, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });

    const hMy29 = { 'X-Shop-Token': await createShopSession(env, { kode_warung: 'KM-MY-29', peran: 'bos', nama: 'Bos MY29' }) };
    const hId59 = { 'X-Shop-Token': await createShopSession(env, { kode_warung: 'KM-ID-59', peran: 'bos', nama: 'Bos ID59' }) };
    const hMy99 = { 'X-Shop-Token': await createShopSession(env, { kode_warung: 'KM-MY-99', peran: 'bos', nama: 'Bos MY99' }) };
    const hIdTr = { 'X-Shop-Token': await createShopSession(env, { kode_warung: 'KM-ID-TR', peran: 'bos', nama: 'Bos IDTR' }) };

    const chk29 = await callApi(env, '/api/license/check', { kode_warung: 'KM-MY-29' });
    assert.equal(chk29.data.lisensi.laporan_aktif, false);
    assert.equal(chk29.data.lisensi.myinvois_aktif, false);
    assert.equal(chk29.data.lisensi.efaktur_aktif, false);

    const chk99 = await callApi(env, '/api/license/check', { kode_warung: 'KM-MY-99' });
    assert.equal(chk99.data.lisensi.laporan_aktif, true);
    assert.equal(chk99.data.lisensi.myinvois_aktif, true);
    assert.equal(chk99.data.lisensi.efaktur_aktif, false, 'MY Pro tidak boleh mengaktifkan e-Faktur ID');

    const oldMonth = addDaysYmd(today, -90).slice(0, 7);
    const curMonth = today.slice(0, 7);
    for (const [route, payload] of [
      ['/api/laporan/laba-rugi', { kode_warung: 'KM-MY-29', dari: today, sampai: today }],
      ['/api/laporan/arus-kas', { kode_warung: 'KM-MY-29', dari: today, sampai: today }],
      ['/api/einvoice/rekap', { kode_warung: 'KM-MY-29', bulan: oldMonth }],
      ['/api/einvoice/rekap-csv', { kode_warung: 'KM-MY-29', bulan: curMonth }],
      ['/api/einvoice/export-template-csv', { kode_warung: 'KM-MY-29', tanggal_awal: today, tanggal_akhir: today }],
      ['/api/einvoice/myinvois-config-get', { kode_warung: 'KM-MY-29' }],
      ['/api/einvoice/myinvois-config-save', { kode_warung: 'KM-MY-29', mode: 'sandbox', tin: 'C12345678900' }],
      ['/api/einvoice/myinvois-send', { kode_warung: 'KM-MY-29', no_struk: 'STR-000001' }],
      ['/api/einvoice/myinvois-submissions', { kode_warung: 'KM-MY-29' }],
    ]) {
      const r = await callApi(env, route, payload, hMy29);
      assert.equal(r.status, 403, `MY RM 29 harus 403 di ${route}, dapat ${r.status}`);
      assert.equal(r.data.code, 'addon_diperlukan', `code harus addon_diperlukan di ${route}`);
    }

    const rCurRekap = await callApi(env, '/api/einvoice/rekap', { kode_warung: 'KM-MY-29', bulan: curMonth }, hMy29);
    assert.equal(rCurRekap.status, 200);

    for (const [route, payload] of [
      ['/api/laporan/laba-rugi', { kode_warung: 'KM-ID-59', dari: today, sampai: today }],
      ['/api/laporan/arus-kas', { kode_warung: 'KM-ID-59', dari: today, sampai: today }],
      ['/api/einvoice/rekap-csv', { kode_warung: 'KM-ID-59', bulan: curMonth }],
      ['/api/einvoice/export-template-csv', { kode_warung: 'KM-ID-59', tanggal_awal: today, tanggal_akhir: today }],
      ['/api/einvoice/export-coretax-xml', { kode_warung: 'KM-ID-59', tanggal_awal: today, tanggal_akhir: today }],
    ]) {
      const r = await callApi(env, route, payload, hId59);
      assert.equal(r.status, 200, `ID RM 59 (Business) gratis fitur di ${route}, dapat ${r.status}`);
    }
    assert.equal((await callApi(env, '/api/einvoice/myinvois-config-get', { kode_warung: 'KM-ID-59' }, hId59)).status, 403, 'ID RM 59 tidak boleh akses MyInvois MY');

    assert.equal((await callApi(env, '/api/laporan/laba-rugi', { kode_warung: 'KM-MY-99', dari: today, sampai: today }, hMy99)).status, 200);
    assert.equal((await callApi(env, '/api/einvoice/myinvois-config-get', { kode_warung: 'KM-MY-99' }, hMy99)).status, 200);
    assert.equal((await callApi(env, '/api/einvoice/export-coretax-xml', { kode_warung: 'KM-ID-TR', tanggal_awal: today, tanggal_akhir: today }, hIdTr)).status, 200);
  });

  await check('Beli MyInvois (RM 5/bln, khusus MY, 30 hari, v1.0 tanpa X.509)', async () => {
    const { sqlite, env } = createTestEnv();
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const exp = addDaysYmd(today, 30);

    seedLicense(sqlite, { id: 'l_my', kode: 'KM-MY-BUY', tier: 'RM 29', sampai_tanggal: exp, negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR' });
    seedLicense(sqlite, { id: 'l_id', kode: 'KM-ID-NO', tier: 'RM 29', sampai_tanggal: exp, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });

    const tokMy = await createShopSession(env, { kode_warung: 'KM-MY-BUY', peran: 'bos', nama: 'Bos' });
    const tokId = await createShopSession(env, { kode_warung: 'KM-ID-NO', peran: 'bos', nama: 'Bos' });

    const badNeg = await callApi(env, '/api/addon/request', { kode_warung: 'KM-ID-NO', jenis_addon: 'myinvois' }, { 'X-Shop-Token': tokId });
    assert.equal(badNeg.status, 403);

    const rReq = await callApi(env, '/api/addon/request', { kode_warung: 'KM-MY-BUY', jenis_addon: 'myinvois' }, { 'X-Shop-Token': tokMy });
    assert.equal(rReq.status, 200);
    assert.equal(rReq.data.harga_paket, 5);
    assert.equal(rReq.data.mata_uang, 'MYR');
    assert.equal(rReq.data.harga_paket_tampilan, 5);

    const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const rid = rReq.data.row.id;
    sqlite.prepare(`UPDATE addon_requests SET status = 'Menunggu Verifikasi' WHERE id = ?`).run(rid);
    await savePaymentMeta(env, 'addon', rid, {
      reqId: rid, type: 'addon', nomor_pesanan: rReq.data.nomor_pesanan,
      kode_warung: 'KM-MY-BUY', jenis_addon: 'myinvois', harga_paket: 5,
      mata_uang: 'MYR', harga_paket_tampilan: 5, jumlah_dibayar: 5,
      bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
    });
    const rApp = await approveAddonOrder(env, { rowId: rid, oleh: 'admin@test.com' });
    assert.equal(rApp.ok, true, JSON.stringify(rApp));
    const appSampai = rApp.sampai_tanggal || (rApp.data && rApp.data.sampai_tanggal);
    assert.equal(appSampai, exp);

    const ar = sqlite.prepare('SELECT sampai_tanggal FROM addon_requests WHERE id = ?').get(rid);
    assert.equal(ar.sampai_tanggal, exp);
    const lic = sqlite.prepare('SELECT addon_expires_json FROM licenses WHERE kode_warung = ?').get('KM-MY-BUY');
    assert.equal(parseAddonExpiresMap(lic.addon_expires_json).myinvois, exp);

    const cfgRes = await callApi(env, '/api/einvoice/myinvois-config-get', { kode_warung: 'KM-MY-BUY' }, { 'X-Shop-Token': tokMy });
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.data.config.signature_required_for_v1_1, true);
    assert.ok(String(cfgRes.data.config.signature_note || '').includes('v1.0'));

    const dup = await callApi(env, '/api/addon/request', { kode_warung: 'KM-MY-BUY', jenis_addon: 'myinvois' }, { 'X-Shop-Token': tokMy });
    assert.equal(dup.status, 409);
  });

  await check('Beli e-Faktur (Rp 15.000/bln, khusus ID, 30 hari, Coretax XML Tahap 1)', async () => {
    const { sqlite, env } = createTestEnv();
    const todayId = formatYmdInTz(new Date(), 'Asia/Jakarta');
    const exp = addDaysYmd(todayId, 30);
    const nowIso = new Date().toISOString();

    seedLicense(sqlite, { id: 'l_id', kode: 'KM-ID-BUY', tier: 'RM 29', sampai_tanggal: exp, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });
    seedLicense(sqlite, { id: 'l_my', kode: 'KM-MY-NO', tier: 'RM 29', sampai_tanggal: exp, negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR' });
    sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
      'sp_id', 'einvoice_pajak_KM-ID-BUY',
      JSON.stringify({ id: { npwp: '01.234.567.8-012.000', pkp: true }, my: {} }), nowIso, nowIso
    );
    sqlite.prepare(`
      INSERT INTO orders (id, kedai, meja, menu, qty, total, bayar, status, lunas_at, created_at, updated_at, no_struk, pajak_sen, pajak_label, pajak_persen, einvoice_minta, einvoice_wajib, einvoice_pembeli_json, mata_uang)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'selesai', ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, 'IDR')
    `).run(
      'ord_1', 'KM-ID-BUY', 'Meja 1', 'Ayam <Spesial> & "Sambal"', 2, 55000, 'Tunai',
      nowIso, nowIso, nowIso, 'STR-000001', 500000, 'PPN', 10,
      JSON.stringify({ nama: 'PT Maju & Jaya <Tbk>', tax_id: '0123456789012345', alamat: 'Jl. "Sudirman" No. 1' })
    );

    const tokId = await createShopSession(env, { kode_warung: 'KM-ID-BUY', peran: 'bos', nama: 'Bos' });
    const tokMy = await createShopSession(env, { kode_warung: 'KM-MY-NO', peran: 'bos', nama: 'Bos' });

    const badNeg = await callApi(env, '/api/addon/request', { kode_warung: 'KM-MY-NO', jenis_addon: 'efaktur' }, { 'X-Shop-Token': tokMy });
    assert.equal(badNeg.status, 403);

    const rReq = await callApi(env, '/api/addon/request', { kode_warung: 'KM-ID-BUY', jenis_addon: 'efaktur' }, { 'X-Shop-Token': tokId });
    assert.equal(rReq.status, 200);
    assert.equal(rReq.data.harga_paket, 0);
    assert.equal(rReq.data.mata_uang, 'IDR');
    assert.equal(rReq.data.harga_paket_tampilan, 15000);

    const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const rid = rReq.data.row.id;
    sqlite.prepare(`UPDATE addon_requests SET status = 'Menunggu Verifikasi' WHERE id = ?`).run(rid);
    await savePaymentMeta(env, 'addon', rid, {
      reqId: rid, type: 'addon', nomor_pesanan: rReq.data.nomor_pesanan,
      kode_warung: 'KM-ID-BUY', jenis_addon: 'efaktur', harga_paket: 0,
      mata_uang: 'IDR', harga_paket_tampilan: 15000, jumlah_dibayar: 15000,
      bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
    });
    const rApp = await approveAddonOrder(env, { rowId: rid, oleh: 'admin@test.com' });
    assert.equal(rApp.ok, true, JSON.stringify(rApp));
    const appSampai = rApp.sampai_tanggal || (rApp.data && rApp.data.sampai_tanggal);
    assert.equal(appSampai, exp);

    const rXml = await callApi(env, '/api/einvoice/export-coretax-xml', {
      kode_warung: 'KM-ID-BUY', tanggal_awal: todayId, tanggal_akhir: todayId,
    }, { 'X-Shop-Token': tokId });
    assert.equal(rXml.status, 200);
    assert.equal(rXml.data.tahap, 1);
    assert.equal(rXml.data.mode, 'xml_upload_portal');
    assert.equal(rXml.data.pjap_h2h_status, 'tahap_2_belum_tersedia');
    assert.equal(rXml.data.jumlah_faktur, 1);
    assert.ok(rXml.data.xml.includes('<TaxInvoiceBulk'));
    assert.ok(rXml.data.xml.includes('<TIN>012345678012000</TIN>'));
    assert.ok(rXml.data.xml.includes('<RefDesc>STR-000001</RefDesc>'));
    assert.ok(rXml.data.xml.includes('Ayam &lt;Spesial&gt; &amp; &quot;Sambal&quot;'));
    assert.ok(rXml.data.xml.includes('PT Maju &amp; Jaya &lt;Tbk&gt;'));
    assert.ok(!rXml.data.xml.includes('<Spesial>'));
    assert.equal(escapeXml(`<a b="c" d='e'>&`), '&lt;a b=&quot;c&quot; d=&apos;e&apos;&gt;&amp;');
    assert.ok(buildCoretaxXmlDocument({ sellerTin: '123', invoices: [] }).includes('<ListOfTaxInvoice>'));
  });

  await check('Beli Laporan Lanjutan (MY RM 5 / ID Rp 15.000) dan buka semua laporan', async () => {
    const { sqlite, env } = createTestEnv();
    const todayMy = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const expMy = addDaysYmd(todayMy, 30);
    const oldMonth = addDaysYmd(todayMy, -90).slice(0, 7);

    seedLicense(sqlite, { id: 'l_my', kode: 'KM-MY-LAP', tier: 'RM 29', sampai_tanggal: expMy, negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR' });
    seedLicense(sqlite, { id: 'l_id', kode: 'KM-ID-LAP', tier: 'RM 29', sampai_tanggal: expMy, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });
    seedLicense(sqlite, { id: 'l_id59', kode: 'KM-ID-LAP59', tier: 'RM 59', sampai_tanggal: expMy, negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR' });

    const tokMy = await createShopSession(env, { kode_warung: 'KM-MY-LAP', peran: 'bos', nama: 'Bos' });
    const tokId = await createShopSession(env, { kode_warung: 'KM-ID-LAP', peran: 'bos', nama: 'Bos' });
    const tokId59 = await createShopSession(env, { kode_warung: 'KM-ID-LAP59', peran: 'bos', nama: 'Bos' });

    const rMy = await callApi(env, '/api/addon/request', { kode_warung: 'KM-MY-LAP', jenis_addon: 'laporan' }, { 'X-Shop-Token': tokMy });
    assert.equal(rMy.status, 200);
    assert.equal(rMy.data.harga_paket, 5);
    assert.equal(rMy.data.harga_paket_tampilan, 5);

    const rId = await callApi(env, '/api/addon/request', { kode_warung: 'KM-ID-LAP', jenis_addon: 'laporan' }, { 'X-Shop-Token': tokId });
    assert.equal(rId.status, 200);
    assert.equal(rId.data.harga_paket, 5);
    assert.equal(rId.data.mata_uang, 'IDR');
    assert.equal(rId.data.harga_paket_tampilan, 15000);

    const rId59Blocked = await callApi(env, '/api/addon/request', { kode_warung: 'KM-ID-LAP59', jenis_addon: 'laporan' }, { 'X-Shop-Token': tokId59 });
    assert.equal(rId59Blocked.status, 403, 'Business RM 59 tidak boleh beli add-on laporan karena gratis');

    const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const ridMy = rMy.data.row.id;
    sqlite.prepare(`UPDATE addon_requests SET status = 'Menunggu Verifikasi' WHERE id = ?`).run(ridMy);
    await savePaymentMeta(env, 'addon', ridMy, {
      reqId: ridMy, type: 'addon', nomor_pesanan: rMy.data.nomor_pesanan,
      kode_warung: 'KM-MY-LAP', jenis_addon: 'laporan', harga_paket: 5,
      mata_uang: 'MYR', harga_paket_tampilan: 5, jumlah_dibayar: 5,
      bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
    });
    const appMy = await approveAddonOrder(env, { rowId: ridMy, oleh: 'admin@test.com' });
    assert.equal(appMy.ok, true, JSON.stringify(appMy));

    assert.equal((await callApi(env, '/api/laporan/laba-rugi', { kode_warung: 'KM-MY-LAP', dari: todayMy, sampai: todayMy }, { 'X-Shop-Token': tokMy })).status, 200);
    assert.equal((await callApi(env, '/api/laporan/arus-kas', { kode_warung: 'KM-MY-LAP', dari: todayMy, sampai: todayMy }, { 'X-Shop-Token': tokMy })).status, 200);
    assert.equal((await callApi(env, '/api/einvoice/rekap', { kode_warung: 'KM-MY-LAP', bulan: oldMonth }, { 'X-Shop-Token': tokMy })).status, 200);
    assert.equal((await callApi(env, '/api/einvoice/rekap-csv', { kode_warung: 'KM-MY-LAP', bulan: todayMy.slice(0, 7) }, { 'X-Shop-Token': tokMy })).status, 200);
  });

  await check('Masa berlaku 30 hari, perpanjangan paket mereset, dan cron kedaluwarsa mengunci kembali', async () => {
    const { sqlite, env } = createTestEnv();
    const today = formatYmdInTz(new Date(), 'Asia/Kuala_Lumpur');
    const expFuture = addDaysYmd(today, 30);
    const yesterday = addDaysYmd(today, -1);
    const nowIso = new Date().toISOString();

    seedLicense(sqlite, {
      id: 'l_exp', kode: 'KM-MY-EXP', tier: 'RM 29', sampai_tanggal: expFuture,
      addon_expires_json: JSON.stringify({ laporan: yesterday, myinvois: yesterday }),
      negara: 'MY', tz: 'Asia/Kuala_Lumpur', mata_uang: 'MYR',
    });
    sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
      'sa_exp', 'addons_KM-MY-EXP', JSON.stringify({ laporan: true, myinvois: true }), nowIso, nowIso
    );

    seedLicense(sqlite, {
      id: 'l_ren', kode: 'KM-ID-REN', tier: 'RM 59', sampai_tanggal: expFuture,
      addon_expires_json: JSON.stringify({ laporan: expFuture, efaktur: expFuture }),
      negara: 'ID', tz: 'Asia/Jakarta', mata_uang: 'IDR',
    });
    sqlite.prepare(`INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
      'sa_ren', 'addons_KM-ID-REN', JSON.stringify({ laporan: true, efaktur: true }), nowIso, nowIso
    );

    const tokExp = await createShopSession(env, { kode_warung: 'KM-MY-EXP', peran: 'bos', nama: 'Bos' });
    const tokRen = await createShopSession(env, { kode_warung: 'KM-ID-REN', peran: 'bos', nama: 'Bos' });

    const expRes = await expireOverdueAddons(env, { now: new Date() });
    assert.equal(expRes.ok, true, JSON.stringify(expRes));
    assert.equal(expRes.expired, 1);
    assert.deepEqual(expRes.shops[0].expired.sort(), ['laporan', 'myinvois']);

    const aRowAfter = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-MY-EXP');
    assert.equal(aRowAfter, undefined, 'settings addons_KM-MY-EXP harus dihapus saat semua flag kedaluwarsa');
    assert.equal((await callApi(env, '/api/laporan/laba-rugi', { kode_warung: 'KM-MY-EXP', dari: today, sampai: today }, { 'X-Shop-Token': tokExp })).status, 403);
    assert.equal((await callApi(env, '/api/einvoice/myinvois-config-get', { kode_warung: 'KM-MY-EXP' }, { 'X-Shop-Token': tokExp })).status, 403);

    const VALID_TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    sqlite.prepare(`
      INSERT INTO perpanjang_requests (id, kode_warung, email_pembeli, paket, status, created_at, updated_at)
      VALUES ('pr_1', 'KM-ID-REN', 'r@test.com', 'Business Bulanan (RM 59)', 'Menunggu Verifikasi', ?, ?)
    `).run(nowIso, nowIso);
    await savePaymentMeta(env, 'perpanjang', 'pr_1', {
      reqId: 'pr_1', type: 'perpanjang', nomor_pesanan: 'KM-REN-1',
      kode_warung: 'KM-ID-REN', paket: 'Business Bulanan (RM 59)', tier: 'RM 59', periode: 'bulanan',
      harga_paket: 59, mata_uang: 'IDR', harga_paket_tampilan: 177000, jumlah_dibayar: 177000,
      bukti_bayar: VALID_TINY_PNG, status: 'Menunggu Verifikasi',
    });
    const renRes = await approvePerpanjangOrder(env, { reqId: 'pr_1', kode: 'KM-ID-REN', oleh: 'admin@test.com' });
    assert.equal(renRes.ok, true, JSON.stringify(renRes));

    const aRowRen = sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('addons_KM-ID-REN');
    assert.ok(aRowRen && JSON.parse(aRowRen.value).laporan === true && JSON.parse(aRowRen.value).efaktur === true, 'settings addons_KM-ID-REN yang masih berjalan harus dipertahankan saat perpanjangan paket');
    const licRen = sqlite.prepare('SELECT addon_expires_json FROM licenses WHERE kode_warung = ?').get('KM-ID-REN');
    assert.deepEqual(parseAddonExpiresMap(licRen.addon_expires_json), { laporan: expFuture, efaktur: expFuture });
    assert.equal((await callApi(env, '/api/laporan/laba-rugi', { kode_warung: 'KM-ID-REN', dari: today, sampai: today }, { 'X-Shop-Token': tokRen })).status, 200, 'Business RM 59 tetap dapat laporan gratis setelah perpanjangan');
    assert.equal((await callApi(env, '/api/einvoice/export-coretax-xml', { kode_warung: 'KM-ID-REN', tanggal_awal: today, tanggal_akhir: today }, { 'X-Shop-Token': tokRen })).status, 200, 'Business RM 59 ID tetap dapat e-Faktur gratis setelah perpanjangan');
  });

  console.log(`=== SELESAI: ${passed}/6 tes lulus ===`);
}

runTests().catch((err) => {
  console.error('GAGAL:', err);
  process.exit(1);
});
