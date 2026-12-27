import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import {
  HARGA_PAKET_IDR,
  CABANG_PRICES_IDR,
  ADDON_PRICES_IDR,
  ADDON_PRICES_RM,
  INCLUDED_ALL_TIER_ADDONS,
  CABANG_PRICES_RM,
  getPerpanjangPriceRm,
  getAddonPriceIdr,
  getPerpanjangPriceIdr,
  getCabangPriceIdr,
  formatHargaAddonLabel,
} from '../worker/lisensi.mjs';
import { createShopSession } from '../worker/auth.mjs';

function createMockD1(sqlite) {
  return {
    prepare(sql) {
      return {
        _args: [],
        bind(...args) { this._args = args; return this; },
        async all() {
          const stmt = sqlite.prepare(sql);
          return { results: stmt.all(...this._args) };
        },
        async first() {
          const stmt = sqlite.prepare(sql);
          return stmt.get(...this._args) || null;
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...this._args);
          return { meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
        },
      };
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1 };
    },
  };
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log('PASS:', name);
}

await check('1. Tabel HARGA_PAKET_IDR, CABANG_PRICES_IDR, dan ADDON_PRICES_IDR langsung tanpa MyInvois/backup/offline', () => {
  assert.deepEqual(HARGA_PAKET_IDR, {
    'RM 29|bulanan': 87000,
    'RM 59|bulanan': 177000,
    'RM 99|bulanan': 297000,
    'RM 29|tahunan': 870000,
    'RM 59|tahunan': 1770000,
    'RM 99|tahunan': 2970000,
  });
  assert.deepEqual(CABANG_PRICES_IDR, HARGA_PAKET_IDR);
  assert.deepEqual(ADDON_PRICES_IDR, {
    pelayan: 30000,
    kasir: 45000,
    dapur: 45000,
    meja: 30000,
    menu: 15000,
    katalog: 75000,
    laporan: 15000,
    grow: 45000,
    efaktur: 15000,
    kiosk: 75000,
    layar_status: 45000,
    customer_display: 30000,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_IDR, 'myinvois'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_IDR, 'backup'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_IDR, 'offline'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, 'backup'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ADDON_PRICES_RM, 'offline'), false);
  assert.equal(INCLUDED_ALL_TIER_ADDONS.has('backup'), true);
  assert.equal(INCLUDED_ALL_TIER_ADDONS.has('offline'), true);
  assert.equal(getAddonPriceIdr('myinvois'), 0);
  assert.equal(getAddonPriceIdr('efaktur'), 15000);
  assert.equal(getPerpanjangPriceIdr('RM 59', 'bulanan'), 177000);
  assert.equal(getCabangPriceIdr('RM 99', 'tahunan'), 2970000);
  assert.equal(ADDON_PRICES_RM.myinvois, 5);
  assert.equal(getPerpanjangPriceRm('RM 29', 'bulanan'), 29);
  assert.equal(CABANG_PRICES_RM['RM 29|bulanan'], 29);
  assert.equal(formatHargaAddonLabel(15000, 'IDR'), 'Rp15.000');
  assert.equal(formatHargaAddonLabel(5, 'MYR'), 'RM 5');
});

await check('2. Migrasi 0023_licenses_negara_mata_uang.sql menambah kolom & mengisi dari settings', () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kode_warung TEXT UNIQUE NOT NULL,
      email TEXT DEFAULT '',
      status TEXT DEFAULT 'aktif'
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO licenses (kode_warung, email, status) VALUES
      ('KM-ID-1', 'id@test.com', 'aktif'),
      ('KM-MY-1', 'my@test.com', 'aktif'),
      ('KM-TZ-ID', 'tz@test.com', 'aktif'),
      ('KM-DEF', 'def@test.com', 'aktif');
    INSERT INTO settings (key, value) VALUES
      ('negara_KM-ID-1', 'ID'),
      ('mata_uang_KM-ID-1', 'IDR'),
      ('negara_KM-MY-1', 'MY'),
      ('mata_uang_KM-MY-1', 'MYR'),
      ('tz_KM-TZ-ID', 'Asia/Jakarta');
  `);
  const migSql = fs.readFileSync(path.resolve('migrations/0023_licenses_negara_mata_uang.sql'), 'utf8');
  sqlite.exec(migSql);
  const rows = sqlite.prepare('SELECT kode_warung, negara, mata_uang FROM licenses ORDER BY kode_warung').all();
  const byKode = Object.fromEntries(rows.map((r) => [r.kode_warung, { ...r }]));
  assert.deepEqual(byKode['KM-ID-1'], { kode_warung: 'KM-ID-1', negara: 'ID', mata_uang: 'IDR' });
  assert.deepEqual(byKode['KM-MY-1'], { kode_warung: 'KM-MY-1', negara: 'MY', mata_uang: 'MYR' });
  assert.deepEqual(byKode['KM-TZ-ID'], { kode_warung: 'KM-TZ-ID', negara: 'ID', mata_uang: 'IDR' });
  assert.deepEqual(byKode['KM-DEF'], { kode_warung: 'KM-DEF', negara: 'MY', mata_uang: 'MYR' });
});

await check('3. File klien memakai harga IDR langsung & menghapus regex RM 25/45/75/250/450/750 di bahasa-core.js', () => {
  const bahasa = fs.readFileSync(path.resolve('bahasa-core.js'), 'utf8');
  assert.ok(bahasa.includes('HARGA_PAKET_IDR'));
  assert.ok(bahasa.includes('CABANG_PRICES_IDR'));
  assert.ok(bahasa.includes('ADDON_PRICES_IDR'));
  assert.equal(/\\bRM\\s\*(?:25|45|75|250|450|750)\\b/.test(bahasa), false);

  const perpanjang = fs.readFileSync(path.resolve('perpanjang.html'), 'utf8');
  for (const val of ['87000', '177000', '297000', '870000', '1770000', '2970000']) {
    assert.ok(perpanjang.includes(`data-idr="${val}"`), `perpanjang missing data-idr=${val}`);
  }

  const tambahan = fs.readFileSync(path.resolve('tambahan.html'), 'utf8');
  for (const val of ['30000', '45000', '15000', '75000']) {
    assert.ok(tambahan.includes(`data-idr="${val}"`), `tambahan missing data-idr=${val}`);
  }
  const myinvoisLine = tambahan.split('\n').find((l) => l.includes('btnAddonMyInvois')) || '';
  const myinvoisBlock = tambahan.slice(tambahan.indexOf('btnAddonMyInvois'), tambahan.indexOf('btnAddonEfaktur'));
  assert.equal(myinvoisLine.includes('data-idr='), false);
  assert.equal(myinvoisBlock.includes('data-idr='), false);
  assert.equal(/id="btnAddon(?:Backup|Offline)"/i.test(tambahan), false);
  assert.equal(/ajukan\([^)]*'(?:backup|offline)'/i.test(tambahan), false);

  const bayar = fs.readFileSync(path.resolve('bayar-lisensi.js'), 'utf8');
  assert.equal(bayar.includes('IDR_MULTIPLIER'), false);
  assert.equal(bayar.includes('KURS_RM_RP'), false);
  assert.equal(bayar.includes('hitungHargaIdrDariRm'), false);
  assert.ok(bayar.includes("getAttribute('data-idr')"));

  const grow = fs.readFileSync(path.resolve('bos-grow.js'), 'utf8');
  assert.equal(grow.includes('KURS_RM_RP'), false);
  assert.equal(grow.includes('hitungHargaIdrDariRm'), false);
  assert.ok(grow.includes('HARGA_IDR_BY_RM'));
});

await check('4. POST /api/perpanjang/request dan POST /api/addon/request memakai tabel RM (MY) dan IDR (ID) serta label paketFinal sesuai negara', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.resolve('schema.sql'), 'utf8');
  sqlite.exec(schemaSql);
  const exp = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, aktif, status, tier, periode, negara, mata_uang, sampai_tanggal, max_pelayan, max_kasir, max_dapur, max_meja, max_menu, pin_bos, created_at, updated_at)
    VALUES
      ('l_my_t', 'KM-MY-T', 'Kedai MY', 'my@test.com', 1, 'aktif', 'RM 59', 'bulanan', 'MY', 'MYR', ?, 3, 2, 3, 30, 300, '1234', ?, ?),
      ('l_id_t', 'KM-ID-T', 'Warung ID', 'id@test.com', 1, 'aktif', 'RM 59', 'bulanan', 'ID', 'IDR', ?, 3, 2, 3, 30, 300, '1234', ?, ?)
  `).run(exp, now, now, exp, now, now);
  sqlite.prepare(`INSERT INTO settings ("key", value) VALUES
    ('negara_KM-MY-T', '{"negara":"MY"}'), ('mata_uang_KM-MY-T', '{"code":"MYR","simbol":"RM","sen":2}'),
    ('negara_KM-ID-T', '{"negara":"ID"}'), ('mata_uang_KM-ID-T', '{"code":"IDR","simbol":"Rp","sen":0}')
  `).run();
  const db = createMockD1(sqlite);
  const kvStore = new Map();
  const ADMIN_KV = {
    async get(k, opts) {
      const v = kvStore.has(k) ? kvStore.get(k) : null;
      if (v === null) return null;
      return opts === 'json' || opts?.type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { kvStore.set(k, String(v)); },
    async delete(k) { kvStore.delete(k); },
    async list() { return { keys: [...kvStore.keys()].map((name) => ({ name })), list_complete: true }; },
  };
  const env = { DB: db, ADMIN_KV, ADMIN_PIN: '9999', JWT_SECRET: 'test-secret-nomor2' };
  const tokMy = await createShopSession(env, { kode_warung: 'KM-MY-T', peran: 'bos', nama: 'Bos MY' });
  const tokId = await createShopSession(env, { kode_warung: 'KM-ID-T', peran: 'bos', nama: 'Bos ID' });

  const reqJson = async (url, body, token) => {
    const req = new Request('https://example.test' + url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shop-Token': token,
      },
      body: JSON.stringify(body),
    });
    const res = await worker.fetch(req, env, { waitUntil() {} });
    const data = await res.json();
    return { status: res.status, data };
  };

  // MY perpanjang: RM 99
  const myRen = await reqJson('/api/perpanjang/request', {
    kode_warung: 'KM-MY-T', email_pembeli: 'my@test.com', paket: 'Pro Bulanan (RM 99)', tier: 'RM 99', periode: 'bulanan',
  }, tokMy);
  assert.equal(myRen.status, 200, JSON.stringify(myRen));
  assert.equal(myRen.data.mata_uang, 'MYR');
  assert.equal(myRen.data.harga_paket_tampilan, 99);

  // ID perpanjang: 297000
  const idRen = await reqJson('/api/perpanjang/request', {
    kode_warung: 'KM-ID-T', email_pembeli: 'id@test.com', paket: 'Pro Bulanan (RM 99)', tier: 'RM 99', periode: 'bulanan',
  }, tokId);
  assert.equal(idRen.status, 200, JSON.stringify(idRen));
  assert.equal(idRen.data.mata_uang, 'IDR');
  assert.equal(idRen.data.harga_paket_tampilan, 297000);

  // RM 59 (Business) sudah termasuk MyInvois & e-Faktur -> 403
  const myAdd59 = await reqJson('/api/addon/request', {
    kode_warung: 'KM-MY-T', email_pembeli: 'my@test.com', jenis_addon: 'myinvois',
  }, tokMy);
  assert.equal(myAdd59.status, 403, JSON.stringify(myAdd59));
  const idAdd59 = await reqJson('/api/addon/request', {
    kode_warung: 'KM-ID-T', email_pembeli: 'id@test.com', jenis_addon: 'efaktur',
  }, tokId);
  assert.equal(idAdd59.status, 403, JSON.stringify(idAdd59));

  // Turunkan ke RM 29 (Starter) untuk menguji pembelian add-on berbayar myinvois & efaktur
  sqlite.prepare("UPDATE licenses SET tier = 'RM 29' WHERE kode_warung IN ('KM-MY-T', 'KM-ID-T')").run();

  // MY addon: myinvois -> RM 5/bln
  const myAdd = await reqJson('/api/addon/request', {
    kode_warung: 'KM-MY-T', email_pembeli: 'my@test.com', jenis_addon: 'myinvois',
  }, tokMy);
  assert.equal(myAdd.status, 200, JSON.stringify(myAdd));
  assert.equal(myAdd.data.mata_uang, 'MYR');
  assert.equal(myAdd.data.harga_paket_tampilan, 5);
  assert.ok(myAdd.data.row.paket.includes('RM 5/bln'), `expected RM 5/bln in ${myAdd.data.row.paket}`);

  // ID addon: efaktur -> Rp15.000/bln
  const idAdd = await reqJson('/api/addon/request', {
    kode_warung: 'KM-ID-T', email_pembeli: 'id@test.com', jenis_addon: 'efaktur',
  }, tokId);
  assert.equal(idAdd.status, 200, JSON.stringify(idAdd));
  assert.equal(idAdd.data.mata_uang, 'IDR');
  assert.equal(idAdd.data.harga_paket_tampilan, 15000);
  assert.ok(idAdd.data.row.paket.includes('Rp15.000/bln'), `expected Rp15.000/bln in ${idAdd.data.row.paket}`);

  // Backup & Offline: termasuk semua paket (403, bukan 400 / bukan dijual)
  const bkpAdd = await reqJson('/api/addon/request', {
    kode_warung: 'KM-ID-T', email_pembeli: 'id@test.com', jenis_addon: 'backup',
  }, tokId);
  assert.equal(bkpAdd.status, 403, JSON.stringify(bkpAdd));
  const offAdd = await reqJson('/api/addon/request', {
    kode_warung: 'KM-MY-T', email_pembeli: 'my@test.com', jenis_addon: 'offline',
  }, tokMy);
  assert.equal(offAdd.status, 403, JSON.stringify(offAdd));
});

console.log(`ALL ${passed} NOMOR 2 CHECKS PASSED`);
