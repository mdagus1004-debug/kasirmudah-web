import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import { hashPin } from '../worker/auth.mjs';
import { getQuotaForTier } from '../worker/lisensi.mjs';
import { addDaysYmd, DEFAULT_SHOP_TIMEZONE, formatYmdInTz } from '../worker/helpers.mjs';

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

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8'));
  const env = {
    DB: makeSqliteD1(sqlite),
    ADMIN_KV: makeMockKv(),
    ADMIN_PASSWORD: 'test-admin-password',
    ASSETS: {
      async fetch() {
        return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      },
    },
  };
  return { env, sqlite };
}

async function seedShop(env, kode, { maxKiosk = 2, tier = 'RM 99' } = {}) {
  const q = getQuotaForTier(tier, kode);
  const now = new Date().toISOString();
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const activeUntil = addDaysYmd(today, 30);
  const pinHash = await hashPin('1234');
  await env.DB.prepare(
    'INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, max_kiosk, katalog, status, induk_kode, addon_expires_json, negara, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(
    'lic_' + kode, kode, 'Warung ' + kode, kode.toLowerCase() + '@test.local', pinHash,
    1, activeUntil, tier, 'bulanan', tier + ' (Bulanan)',
    q.max_kasir, q.max_pelayan, q.max_dapur, q.max_staf_dapur, q.max_meja, q.max_menu, maxKiosk,
    1, 'aktif', '', maxKiosk > 0 ? JSON.stringify({ kiosk: activeUntil }) : '', 'MY', 'MYR', now, now
  ).run();
  await env.DB.prepare(
    'INSERT INTO pengaturan (id, kedai, nama_warung, status_buka, katalog_aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind('peng_' + kode, kode, 'Warung ' + kode, 'Buka', 1, now, now).run();
}

async function seedMenu(env, kode, id, nama, harga) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO menus (id, kedai, nama, harga, kategori, stok, cara_stok, ditandai_habis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, harga, 'Makanan', 50, 'tidak', 0, now, now).run();
}

async function seedMeja(env, kode, id, nama) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO mejas (id, kedai, nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(id, kode, nama, now, now).run();
}

async function apiPost(env, urlPath, body, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = 'Bearer ' + token;
    headers['X-Shop-Token'] = token;
  }
  const req = new Request('http://localhost' + urlPath, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function loginBos(env, kode, pin = '1234') {
  const res = await apiPost(env, '/api/auth/login-pin', { kode_warung: kode, pin, peran: 'bos' });
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  return res.data.token;
}

test('kiosk_config: bos saves mode, kiosk reads publicly, invalid normalizes to pelayan', async () => {
  const { env } = createEnv();
  await seedShop(env, 'TOKOKS');
  const bosTok = await loginBos(env, 'TOKOKS');

  // Default unset -> null (client treats as pelayan)
  const rGet0 = await apiPost(env, '/api/setting/get', {
    kode_warung: 'TOKOKS', source: 'kiosk', meja: 'Kiosk1', keyPrefix: 'kiosk_config',
  });
  assert.equal(rGet0.status, 200);
  assert.equal(rGet0.data.ok, true);
  assert.equal(rGet0.data.data, null);

  // Kiosk cannot write settings (no bos token)
  const rUnauth = await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKOKS', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'pelayan' },
  });
  assert.ok(rUnauth.status === 401 || rUnauth.status === 403);

  // Bos saves pelayan
  const rSet1 = await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKOKS', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'pelayan' },
  }, bosTok);
  assert.equal(rSet1.status, 200);
  assert.equal(JSON.parse(rSet1.data.row.value).kiosk_mode, 'pelayan');

  // Kiosk reads pelayan publicly
  const rGet1 = await apiPost(env, '/api/setting/get', {
    kode_warung: 'TOKOKS', source: 'kiosk', meja: 'Kiosk1', keyPrefix: 'kiosk_config',
  });
  assert.equal(rGet1.status, 200);
  assert.equal(rGet1.data.data.kiosk_mode, 'pelayan');

  // Invalid mode normalizes to pelayan (default aturan Tahap 2)
  const rSetBad = await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKOKS', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'ngasal' },
  }, bosTok);
  assert.equal(rSetBad.status, 200);
  assert.equal(JSON.parse(rSetBad.data.row.value).kiosk_mode, 'pelayan');
});

test('kiosk create-batch + meja/list occupied respects self_service vs pelayan mode without creating fake tables', async () => {
  const { env, sqlite } = createEnv();
  await seedShop(env, 'TOKOMD');
  await seedMenu(env, 'TOKOMD', 'm1', 'Nasi Ayam', 15);
  await seedMeja(env, 'TOKOMD', 'mj1', 'Meja 1');
  await seedMeja(env, 'TOKOMD', 'mj5', 'Meja 5');
  const bosTok = await loginBos(env, 'TOKOMD');

  // Mode default baru (pelayan): dine-in order without meja_antar must be rejected 400
  const rDefaultNoMeja = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', tip: 'dine', rowId: 'kmdefno001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rDefaultNoMeja.status, 400);

  // Switch bos setting to self_service explicitly to verify self_service dine-in stores meja = Kiosk1
  const rModeSelf = await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKOMD', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'self_service' },
  }, bosTok);
  assert.equal(rModeSelf.status, 200);

  const rSelf = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', tip: 'dine', rowId: 'kmself0001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rSelf.status, 200);
  assert.equal(rSelf.data.meja, 'Kiosk1');
  assert.equal(rSelf.data.slot, 'Kiosk1');
  const selfRow = sqlite.prepare('SELECT meja, items FROM orders WHERE id = ?').get(rSelf.data.orderIds[0]);
  assert.equal(selfRow.meja, 'Kiosk1');
  const selfMeta = JSON.parse(selfRow.items);
  assert.equal(selfMeta.src, 'kiosk');
  assert.equal(selfMeta.slot, 'Kiosk1');

  // Switch bos setting back to pelayan
  const rMode = await apiPost(env, '/api/setting/set', {
    kode_warung: 'TOKOMD', keyPrefix: 'kiosk_config', data: { kiosk_mode: 'pelayan' },
  }, bosTok);
  assert.equal(rMode.status, 200);

  // Pelayan + dine without meja_antar -> 400
  const rNoMeja = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', tip: 'dine', rowId: 'kmpelno001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rNoMeja.status, 400);

  // Pelayan + dine with fake non-existent table -> 400 (must not create fake table)
  const rFakeMeja = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', meja_antar: 'Meja 999', tip: 'dine', rowId: 'kmpelfk001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rFakeMeja.status, 400);
  const mejaCount = sqlite.prepare('SELECT COUNT(*) AS c FROM mejas WHERE kedai = ?').get('TOKOMD').c;
  assert.equal(mejaCount, 2);

  // Pelayan + dine with valid table Meja 5 -> stores meja = Meja 5, meta.slot = Kiosk1
  const rPelDine = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', meja_antar: 'Meja 5', tip: 'dine', rowId: 'kmpelok001',
    items: [{ menu_id: 'm1', qty: 2 }],
  });
  assert.equal(rPelDine.status, 200);
  assert.equal(rPelDine.data.meja, 'Meja 5');
  assert.equal(rPelDine.data.slot, 'Kiosk1');
  const pelRow = sqlite.prepare('SELECT meja, items FROM orders WHERE id = ?').get(rPelDine.data.orderIds[0]);
  assert.equal(pelRow.meja, 'Meja 5');
  const pelMeta = JSON.parse(pelRow.items);
  assert.equal(pelMeta.src, 'kiosk');
  assert.equal(pelMeta.slot, 'Kiosk1');

  // Retry with same rowId still returns duplicateIgnored with Meja 5
  const rRetry = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', meja_antar: 'Meja 5', tip: 'dine', rowId: 'kmpelok001',
    items: [{ menu_id: 'm1', qty: 2 }],
  });
  assert.equal(rRetry.status, 200);
  assert.equal(rRetry.data.duplicateIgnored, true);
  assert.equal(rRetry.data.meja, 'Meja 5');

  // /api/meja/list with include_occupied returns Meja 5 occupied without leaking order details
  const rList = await apiPost(env, '/api/meja/list', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', include_occupied: true,
  });
  assert.equal(rList.status, 200);
  assert.equal(rList.data.rows.length, 2);
  assert.ok(rList.data.occupied.includes('Meja 5'));
  assert.ok(!rList.data.occupied.includes('Meja 1'));
  assert.equal(rList.data.orders, undefined);

  // Pelayan + takeaway does NOT need meja_antar and keeps meja = Kiosk1
  const rPelTake = await apiPost(env, '/api/order/create-batch', {
    kode_warung: 'TOKOMD', source: 'kiosk', meja: 'Kiosk1', tip: 'takeaway', rowId: 'kmpeltk001',
    items: [{ menu_id: 'm1', qty: 1 }],
  });
  assert.equal(rPelTake.status, 200);
  assert.equal(rPelTake.data.meja, 'Kiosk1');
  assert.equal(rPelTake.data.slot, 'Kiosk1');
});

test('UI & dapur display contract for Setting Kiosk, table picker, and dapur labels', () => {
  const tambahanHtml = fs.readFileSync(path.join(ROOT, 'tambahan.html'), 'utf8');
  const kioskHtml = fs.readFileSync(path.join(ROOT, 'kiosk.html'), 'utf8');
  const dapurJs = fs.readFileSync(path.join(ROOT, 'dapur.js'), 'utf8');

  // tambahan.html Setting Kiosk
  assert.ok(tambahanHtml.includes('kioskSettingCard'));
  assert.ok(tambahanHtml.includes('Setting Kiosk'));
  assert.ok(tambahanHtml.includes('Pelanggan pesan, bayar, cari meja sendiri, tunggu dipanggil nomor'));
  assert.ok(tambahanHtml.includes('Pelanggan pilih meja dulu, makanan diantar pelayan ke meja'));
  assert.ok(tambahanHtml.includes("keyPrefix: 'kiosk_config'"));

  // kiosk.html table picker + selection banner + messages + rowId preserved
  assert.ok(kioskHtml.includes('id="screenMeja"'));
  assert.ok(kioskHtml.includes('/api/meja/status'));
  assert.ok(kioskHtml.includes('Kamu pilih: Makan di Tempat - '));
  assert.ok(kioskHtml.includes('Ganti Meja'));
  assert.ok(kioskHtml.includes('reqBody.meja_antar = mejaTerpilih;'));
  assert.ok(kioskHtml.includes('rowId: currentBatchRowId'));
  assert.ok(kioskHtml.includes('Silakan Tunggu, Akan Dipanggil'));
  assert.ok(kioskHtml.includes('Pesanan Akan Diantar ke '));
  assert.ok(kioskHtml.includes('Tunggu Dipanggil Untuk Ambil'));
  assert.ok(!kioskHtml.includes("localStorage.setItem('kiosk_mode"));

  // dapur.js formats pelayan & self-service kiosk labels cleanly
  assert.ok(dapurJs.includes("src: String(meta.src || '').trim()"));
  assert.ok(dapurJs.includes("slot: String(meta.slot || '').trim()"));
  assert.ok(dapurJs.includes("o.meja + ' - ' + o.slot"));
  assert.ok(dapurJs.includes("o.meja + ' - ' + (o.tipe === 'takeaway' ? 'Take Away' : 'Dine In')"));

  // Verify kiosk.html script syntax compiles cleanly
  const scriptMatches = [...kioskHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    if (m[1].trim()) {
      new vm.Script(m[1], { filename: 'kiosk.html' });
    }
  }
});
