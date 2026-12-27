import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { createShopSession } from '../worker/auth.mjs';
import { buildNewShopSettingsEntries } from '../worker/toko.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

function createMockD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const norm = (v) => (v === undefined ? null : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const plain = (r) => (r && typeof r === 'object' ? { ...r } : null);
  const wrapStmt = (sql, bound = []) => ({
    sql,
    bound: bound.map(norm),
    bind(...args) { return wrapStmt(sql, args); },
    async first(col) {
      const row = plain(sqlite.prepare(sql).get(...bound.map(norm)));
      if (!row) return null;
      return col ? row[col] : row;
    },
    async all() {
      const results = sqlite.prepare(sql).all(...bound.map(norm)).map(plain);
      return { results, success: true };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...bound.map(norm));
      return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
    },
  });
  return {
    sqlite,
    DB: {
      prepare(sql) { return wrapStmt(sql); },
      async batch(stmts) {
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          const out = stmts.map((s) => {
            const info = sqlite.prepare(s.sql).run(...s.bound);
            return { success: true, meta: { changes: Number(info.changes) || 0, last_row_id: Number(info.lastInsertRowid) || 0 } };
          });
          sqlite.exec('COMMIT');
          return out;
        } catch (err) {
          sqlite.exec('ROLLBACK');
          throw err;
        }
      },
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

function seedShop(sqlite, kode, negara = 'ID', modeRestoran = null) {
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, tier, aktif, negara, mata_uang, katalog, max_kiosk, addon_expires_json, sampai_tanggal, created_at, updated_at)
    VALUES (?, ?, ?, 'PRO', 1, ?, ?, 1, 2, '{"kiosk":"2099-12-31"}', '2099-12-31', ?, ?)
  `).run('lic_' + kode, kode, 'Warung ' + kode, negara, negara === 'MY' ? 'MYR' : 'IDR', now, now);
  sqlite.prepare(`
    INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at)
    VALUES (?, ?, ?, 'Buka', 1, ?, ?)
  `).run('peng_' + kode, kode, 'Warung ' + kode, now, now);

  const settings = buildNewShopSettingsEntries(kode, negara, {}, now);
  for (const s of settings) {
    const valStr = typeof s.value === 'string' ? s.value : JSON.stringify(s.value);
    sqlite.prepare(`INSERT OR REPLACE INTO settings ("key", value, updated_at) VALUES (?, ?, ?)`)
      .run(s.key, valStr, now);
  }
  sqlite.prepare(`INSERT INTO dapurs (id, kedai, nama, created_at, updated_at) VALUES (?, ?, 'Utama', ?, ?)`)
    .run('dpr_' + kode, kode, now, now);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, 'Meja 1', ?, ?)`)
    .run('m1_' + kode, kode, now, now);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, 'Meja 2', ?, ?)`)
    .run('m2_' + kode, kode, now, now);
  sqlite.prepare(`INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, 'Meja 3', ?, ?)`)
    .run('m3_' + kode, kode, now, now);
  sqlite.prepare(`INSERT INTO menus (id, kedai, nama, harga, modal, dapur, stok, cara_stok, created_at, updated_at) VALUES (?, ?, 'Nasi Goreng', 20000, 10000, 'Utama', 50, 'porsi', ?, ?)`)
    .run('mn_' + kode, kode, now, now);
  if (modeRestoran) {
    sqlite.prepare(`INSERT OR REPLACE INTO settings ("key", value, updated_at) VALUES (?, ?, ?)`)
      .run('mode_restoran_' + kode, JSON.stringify(modeRestoran), now);
  }
}

async function callApi(env, urlPath, body, headers = {}) {
  const req = new Request('https://test.local' + urlPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body || {}),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('P2.7 & P2.9 & P2.10: Menu QR punya Panggil Pelayan; Kios tidak, default Ada Pelayan, dan bayar terpisah ID vs MY', () => {
  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');

  // P2.7: Panggil Pelayan hanya di Menu Kode QR, bukan di Kios
  assert.match(menuHtml, /id="btnPanggilPelayan"/);
  assert.match(menuHtml, /\/api\/panggil-pelayan/);
  assert.doesNotMatch(kioskHtml, /Panggil Pelayan|panggil-pelayan|btnPanggilPelayan/i);

  // P2.9: default Kios langsung 'pelayan' (Ada Pelayan), bukan 'self_service'
  assert.match(kioskHtml, /var\s+kioskMode\s*=\s*'pelayan'\s*;/);
  assert.doesNotMatch(kioskHtml, /var\s+kioskMode\s*=\s*'self_service'/);

  // P2.10: label bayar Kios dipisah per negara, tidak ada gabungan "QRIS / DuitNow"
  assert.doesNotMatch(kioskHtml, /QRIS\s*\/\s*DuitNow/i);
  assert.match(kioskHtml, /negara\s*===\s*'MY'\s*\?\s*'DuitNow'\s*:\s*\(negara\s*===\s*'ID'\s*\?\s*'QRIS'/);
  assert.match(kioskHtml, /Scan DuitNow di layar ini/);
  assert.match(kioskHtml, /Scan QRIS di layar ini/);
  assert.match(kioskHtml, /negaraPay\s*===\s*'MY'\s*\?\s*'Halaman Pembayaran FPX'\s*:\s*'Halaman Pembayaran Online'/);
});

test('P2.11 & P2.12: Sembunyikan Pelayan menyembunyikan 4 tempat & 2 label lama bos.html rapi', () => {
  const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
  const bosJs = fs.readFileSync(path.join(ROOT, 'bos.js'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');
  const menuHtml = fs.readFileSync(path.join(ROOT, 'menu.html'), 'utf8');

  // P2.11: 4 tempat tersembunyi saat tampilkan_pelayan = false
  assert.match(bosHtml, /id="optStafPeranPelayan"/);
  assert.match(bosHtml, /id="btnTambahKuotaPelayan"/);
  assert.match(bosJs, /function terapkanVisibilitasPelayanStafBos/);
  assert.match(bosJs, /if\(!sembunyiPelayanBos\)\{/);
  assert.match(dapurJs, /TAMPILKAN_PELAYAN_DAPUR/);
  assert.match(dapurJs, /let pelayanMetaHtml = sembunyiPelayanTiket \? ''/);
  assert.match(menuHtml, /let _tampilkanPelayan = true;/);
  assert.match(menuHtml, /function terapkanVisibilitasPelayanMenu/);
  assert.match(menuHtml, /keyPrefix:\s*'tampilkan_pelayan'/);

  // P2.12: 2 label lama di bos.html sudah tidak pakai kata Pelayan / data-i18n lama
  assert.doesNotMatch(bosHtml, /data-i18n="self_order_label"/);
  assert.doesNotMatch(bosHtml, /data-i18n="self_order_on"/);
  assert.doesNotMatch(bosHtml, /data-i18n="gw_aktifkan_lbl"/);
  assert.match(bosHtml, /QR Pesan Mandiri \(Ikut Mode Restoran\)/);
  assert.match(bosHtml, /Aktifkan Pembayaran Online \(Nonaktif = Konfirmasi manual sesuai Mode Restoran\)/);
});

test('P2.8: Pelayan bisa Pindah Meja, Gabung/Pisah Meja, dan Pisah Bayar (tanpa diskon/selesai penuh)', async () => {
  const { sqlite, DB } = createMockD1();
  const env = { DB, ADMIN_KV: makeMockKv() };
  const kode = 'P2PEL1';
  seedShop(sqlite, kode, 'ID');
  const pelayanTok = await createShopSession(env, { kode_warung: kode, peran: 'pelayan', nama: 'Ani' });
  const hdr = { 'X-Shop-Token': pelayanTok };
  const now = new Date().toISOString();

  // Seed 2 meja aktif
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES ('ord_p1', ?, 'Meja 1', 'Nasi Goreng', ?, 3, 'baru', '20000', '60000', 20000, 0, 'Ani', '', '', '', ?, ?)
  `).run(kode, 'mn_' + kode, now, now);
  sqlite.prepare(`
    INSERT INTO orders (id, kedai, meja, menu, menu_id, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items, created_at, updated_at)
    VALUES ('ord_p2', ?, 'Meja 2', 'Nasi Goreng', ?, 1, 'baru', '20000', '20000', 20000, 0, 'Ani', '', '', '', ?, ?)
  `).run(kode, 'mn_' + kode, now, now);

  // 1. Pindah Meja oleh Pelayan diizinkan
  const moveRes = await callApi(env, '/api/order/update', {
    kode_warung: kode,
    id: 'ord_p2',
    data: { meja: 'Meja 3' },
  }, hdr);
  assert.equal(moveRes.status, 200);
  assert.equal(moveRes.data.ok, true);
  assert.equal(moveRes.data.row.meja, 'Meja 3');

  // Tetap dilarang ubah harga atau selesai
  const denyPrice = await callApi(env, '/api/order/update', {
    kode_warung: kode,
    id: 'ord_p2',
    data: { harga: '1000' },
  }, hdr);
  assert.equal(denyPrice.status, 403);
  const denyDone = await callApi(env, '/api/order/update', {
    kode_warung: kode,
    id: 'ord_p2',
    data: { status: 'selesai' },
  }, hdr);
  assert.equal(denyDone.status, 403);

  // 2. Gabung & Pisah Meja oleh Pelayan diizinkan
  const grpRes = await callApi(env, '/api/table-group/create', {
    kode_warung: kode,
    meja_list: ['Meja 1', 'Meja 3'],
    nama_grup: 'Grup Test Pelayan',
  }, hdr);
  assert.equal(grpRes.status, 200);
  assert.equal(grpRes.data.ok, true);
  const grpId = grpRes.data.row.id;

  const disRes = await callApi(env, '/api/table-group/dissolve', {
    kode_warung: kode,
    id: grpId,
  }, hdr);
  assert.equal(disRes.status, 200);
  assert.equal(disRes.data.ok, true);

  // 3. Pisah Bayar oleh Pelayan: diskon manual ditolak, tanpa diskon berhasil
  const denySplitDisc = await callApi(env, '/api/order/split', {
    kode_warung: kode,
    id: 'ord_p1',
    qtyBayar: 1,
    rowId: 'spl_deny_1',
    bayar: 'Tunai',
    diskon_manual: 5000,
  }, hdr);
  assert.equal(denySplitDisc.status, 403);

  const okSplit = await callApi(env, '/api/order/split', {
    kode_warung: kode,
    id: 'ord_p1',
    qtyBayar: 1,
    rowId: 'spl_ok_1',
    kasir: 'Ani',
    bayar: 'Tunai',
    total: '20000',
  }, hdr);
  assert.equal(okSplit.status, 200);
  assert.equal(okSplit.data.ok, true);
  assert.equal(okSplit.data.originalRow.qty, 2);
  assert.equal(okSplit.data.row.qty, 1);

  // Pastikan fitur di Kasir tetap utuh
  const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
  assert.match(kasirJs, /function bukaGabungMeja/);
  assert.match(kasirJs, /function bukaSplitBill/);
  assert.match(kasirJs, /function konfirmasiPindahMeja/);
  assert.match(kasirJs, /Kirim ke Dapur/);
  assert.match(kasirJs, /Sudah Bayar/);
});

test('P2.13: 4 kombinasi Kios terkunci di /api/order/create-batch dan pesan antrian jelas', async () => {
  const { sqlite, DB } = createMockD1();
  const env = { DB, ADMIN_KV: makeMockKv() };
  const kode = 'P2KIO4';
  seedShop(sqlite, kode, 'ID', { mode_restoran: 'layan_diri', kiosk_mode: 'self_service', menu_qr_mode: 'self_service' });

  const makeKioskBatch = async (body) => callApi(env, '/api/order/create-batch', {
    kode_warung: kode,
    source: 'kiosk',
    meja: 'Kiosk1',
    kiosk_slot: 1,
    items: [{ menu_id: 'mn_' + kode, qty: 1 }],
    ...body,
  });

  // 1. Layanan Mandiri + bayar tunai -> Bayar di Kasir
  const ssCash = await makeKioskBatch({ rowId: 'kb_ss_cash', tip: 'takeaway', pay_mode: 'kasir', bayar_label: 'Bayar di Kasir' });
  assert.equal(ssCash.status, 200);
  assert.equal(ssCash.data.kiosk_mode, 'self_service');
  assert.equal(ssCash.data.qr_pay, 'kasir');
  assert.equal(ssCash.data.rows[0].bayar, 'Bayar di Kasir');

  // 2. Layanan Mandiri + sudah/akan bayar online -> Bayar Online
  const ssOnline = await makeKioskBatch({ rowId: 'kb_ss_onl', tip: 'dine', pay_mode: 'online', bayar_label: 'Bayar Online' });
  assert.equal(ssOnline.status, 200);
  assert.equal(ssOnline.data.kiosk_mode, 'self_service');
  assert.equal(ssOnline.data.qr_pay, 'online');
  assert.equal(ssOnline.data.rows[0].bayar, 'Bayar Online');

  // Switch ke Ada Pelayan (1 klik mode_restoran)
  sqlite.prepare(`UPDATE settings SET value = ? WHERE "key" = ?`)
    .run(JSON.stringify({ mode_restoran: 'tidak_layan_diri', kiosk_mode: 'pelayan', menu_qr_mode: 'pelayan' }), 'mode_restoran_' + kode);

  // 3. Ada Pelayan + bayar tunai nanti -> Bayar Nanti
  const plCash = await makeKioskBatch({ rowId: 'kb_pl_cash', tip: 'dine', meja_antar: 'Meja 1', pay_mode: 'nanti', bayar_label: 'Bayar Nanti' });
  assert.equal(plCash.status, 200);
  assert.equal(plCash.data.kiosk_mode, 'pelayan');
  assert.equal(plCash.data.qr_pay, 'nanti');
  assert.equal(plCash.data.rows[0].bayar, 'Bayar Nanti');

  // 4. Ada Pelayan + online -> Bayar Online
  const plOnline = await makeKioskBatch({ rowId: 'kb_pl_onl', tip: 'dine', meja_antar: 'Meja 2', pay_mode: 'online', bayar_label: 'Bayar Online' });
  assert.equal(plOnline.status, 200);
  assert.equal(plOnline.data.kiosk_mode, 'pelayan');
  assert.equal(plOnline.data.qr_pay, 'online');
  assert.equal(plOnline.data.rows[0].bayar, 'Bayar Online');

  // Cek pesan Kios & tombol Kasir
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');
  assert.match(kioskHtml, /Kasir akan memverifikasi lalu tekan Kirim ke Dapur/);
  assert.match(kioskHtml, /Bayar dulu di Kasir/);
  assert.match(kioskHtml, /Pembayaran terverifikasi, langsung masuk dapur\. Pesanan akan diantar ke /);
  assert.match(kioskHtml, /Pembayaran terverifikasi, langsung masuk dapur\. Tunggu dipanggil untuk ambil pesanan\./);
});
