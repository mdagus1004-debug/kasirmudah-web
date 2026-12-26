import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import worker from '../worker.mjs';
import {
  checkAddonEligibility,
  checkKioskAccess,
  checkLayarStatusAccess,
} from '../worker/lisensi.mjs';
import { createShopSession, hashPin } from '../worker/auth.mjs';
import { formatYmdInTz, addDaysYmd, DEFAULT_SHOP_TIMEZONE } from '../worker/helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMockD1(sqlite) {
  function makeStmt(sql, boundArgs = []) {
    return {
      bind(...args) { return makeStmt(sql, args); },
      async first(col) {
        const row = sqlite.prepare(sql).get(...boundArgs);
        if (!row) return null;
        return col ? row[col] : { ...row };
      },
      async all() {
        const rows = sqlite.prepare(sql).all(...boundArgs);
        return { success: true, results: rows.map((r) => ({ ...r })) };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...boundArgs);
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

function createEnv() {
  const sqlite = new DatabaseSync(':memory:');
  const migDir = path.join(ROOT, 'migrations');
  for (const f of fs.readdirSync(migDir).filter((n) => n.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
  const kvStore = new Map();
  const mockKv = {
    async get(k, opts) {
      const v = kvStore.has(k) ? kvStore.get(k) : null;
      if (v === null) return null;
      return opts === 'json' || opts?.type === 'json' ? JSON.parse(v) : v;
    },
    async put(k, v) { kvStore.set(k, String(v)); },
    async delete(k) { kvStore.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const name of kvStore.keys()) {
        if (!prefix || name.startsWith(prefix)) keys.push({ name });
      }
      return { keys, list_complete: true };
    },
  };
  const env = {
    DB: createMockD1(sqlite),
    ADMIN_KV: mockKv,
    ASSETS: { fetch: async () => new Response('OK', { status: 200 }) },
  };
  return { sqlite, env };
}

function seedLicense(sqlite, {
  kode,
  tier = 'TRIAL',
  sampai,
  negara = 'MY',
  mata_uang = 'MYR',
  pinHash = '',
  max_kiosk = 0,
}) {
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal,
      tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, max_kiosk, katalog, status, induk_kode, negara, mata_uang,
      addon_expires_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'bulanan', '', 1, 7, 4, 4, 60, 999999, ?, 1, 'aktif', '', ?, ?, '', ?, ?)
  `).run(
    'lic_' + kode,
    kode,
    'Warung ' + kode,
    kode.toLowerCase() + '@test.local',
    pinHash,
    sampai,
    tier,
    max_kiosk,
    negara,
    mata_uang,
    now,
    now
  );
  sqlite.prepare(
    'INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run('mu_' + kode, 'mata_uang_' + kode, JSON.stringify({ simbol: mata_uang === 'IDR' ? 'Rp' : 'RM', sen: mata_uang === 'IDR' ? '0' : '2' }), now, now);
}

async function callAddonRequest(env, kode, token, jenis_addon, extra = {}) {
  const req = new Request('https://test.local/api/addon/request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shop-Token': token,
    },
    body: JSON.stringify({ kode_warung: kode, jenis_addon, ...extra }),
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Test 1: TRIAL aktif ditolak beli layar_status lewat checkAddonEligibility dan POST /api/addon/request', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 10);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'TR-LYR', tier: 'TRIAL', sampai: future, pinHash });

    const lis = { kode_warung: 'TR-LYR', tier: 'TRIAL', aktif: 1, status: 'aktif', sampai_tanggal: future, addon_expires_json: '' };
    const elig = checkAddonEligibility(lis, 'layar_status', {}, 'MY', DEFAULT_SHOP_TIMEZONE);
    assert.equal(elig.ok, false);
    assert.equal(elig.status, 403);
    assert.equal(elig.reason, 'TRIAL_TIDAK_PERLU_BELI');
    assert.equal(elig.error, 'Paket TRIAL sudah termasuk semua fitur. Tidak perlu tambah Add-on.');

    const tok = await createShopSession(env, { kode_warung: 'TR-LYR', peran: 'bos', nama: 'Bos' });
    const apiRes = await callAddonRequest(env, 'TR-LYR', tok, 'layar_status');
    assert.equal(apiRes.status, 403);
    assert.equal(apiRes.data.ok, false);
    assert.equal(apiRes.data.error, 'Paket TRIAL sudah termasuk semua fitur. Tidak perlu tambah Add-on.');
  } finally {
    sqlite.close();
  }
});

test('Test 2: TRIAL aktif ditolak beli kiosk lewat checkAddonEligibility dan POST /api/addon/request', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 10);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'TR-KIO', tier: 'TRIAL', sampai: future, pinHash });

    const lis = { kode_warung: 'TR-KIO', tier: 'TRIAL', aktif: 1, status: 'aktif', sampai_tanggal: future, max_kiosk: 0, addon_expires_json: '' };
    const elig = checkAddonEligibility(lis, 'kiosk', {}, 'MY', DEFAULT_SHOP_TIMEZONE);
    assert.equal(elig.ok, false);
    assert.equal(elig.status, 403);
    assert.equal(elig.reason, 'TRIAL_TIDAK_PERLU_BELI');

    const tok = await createShopSession(env, { kode_warung: 'TR-KIO', peran: 'bos', nama: 'Bos' });
    const apiRes = await callAddonRequest(env, 'TR-KIO', tok, 'kiosk', { qty: 1 });
    assert.equal(apiRes.status, 403);
    assert.equal(apiRes.data.ok, false);
    assert.equal(apiRes.data.error, 'Paket TRIAL sudah termasuk semua fitur. Tidak perlu tambah Add-on.');
  } finally {
    sqlite.close();
  }
});

test('Test 3: TRIAL aktif ditolak beli grow, katalog, dan add-on kuota lewat API langsung', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 10);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'TR-ALL', tier: 'TRIAL', sampai: future, pinHash });
    const tok = await createShopSession(env, { kode_warung: 'TR-ALL', peran: 'bos', nama: 'Bos' });

    for (const jenis of ['grow', 'katalog', 'laporan', 'myinvois', 'pelayan', 'kasir', 'dapur', 'meja', 'menu']) {
      const apiRes = await callAddonRequest(env, 'TR-ALL', tok, jenis);
      assert.equal(apiRes.status, 403, `TRIAL harus ditolak untuk ${jenis}`);
      assert.equal(apiRes.data.ok, false);
      assert.equal(apiRes.data.error, 'Paket TRIAL sudah termasuk semua fitur. Tidak perlu tambah Add-on.');
    }
  } finally {
    sqlite.close();
  }
});

test('Test 4: TRIAL aktif tetap boleh memakai Kiosk dan Layar Status tanpa add-on', async () => {
  const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
  const future = addDaysYmd(today, 10);
  const lis = {
    kode_warung: 'TR-USE',
    tier: 'TRIAL',
    aktif: true,
    status: 'aktif',
    sampai_tanggal: future,
    max_kiosk: 0,
    addon_expires_json: '',
  };

  const kioskRes = await checkKioskAccess(null, 'TR-USE', 'Kiosk1', { lisensi: lis, tz: DEFAULT_SHOP_TIMEZONE });
  assert.equal(kioskRes.ok, true);
  assert.equal(kioskRes.status, 200);

  const layarRes = await checkLayarStatusAccess(null, 'TR-USE', { lisensi: lis, addonSettingsObj: {}, tz: DEFAULT_SHOP_TIMEZONE });
  assert.equal(layarRes.ok, true);
  assert.equal(layarRes.status, 200);
});

test('Test 5: Warung Pro (RM 99) sudah bayar tetap boleh beli Layar Status dan Kiosk', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 25);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'PRO-BUY', tier: 'RM 99', sampai: future, negara: 'MY', mata_uang: 'MYR', pinHash });
    const tok = await createShopSession(env, { kode_warung: 'PRO-BUY', peran: 'bos', nama: 'Bos' });

    const rLayar = await callAddonRequest(env, 'PRO-BUY', tok, 'layar_status');
    assert.equal(rLayar.status, 200, JSON.stringify(rLayar));
    assert.equal(rLayar.data.ok, true);
    assert.equal(rLayar.data.harga_paket, 15);

    const rKiosk = await callAddonRequest(env, 'PRO-BUY', tok, 'kiosk', { qty: 2 });
    assert.equal(rKiosk.status, 200, JSON.stringify(rKiosk));
    assert.equal(rKiosk.data.ok, true);
    assert.equal(rKiosk.data.harga_paket, 50);
  } finally {
    sqlite.close();
  }
});

test('Test 6: Warung Business (RM 59) sudah bayar tetap boleh beli Layar Status', async () => {
  const { sqlite, env } = createEnv();
  try {
    const today = formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE);
    const future = addDaysYmd(today, 25);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'BIZ-BUY', tier: 'RM 59', sampai: future, negara: 'ID', mata_uang: 'IDR', pinHash });
    const tok = await createShopSession(env, { kode_warung: 'BIZ-BUY', peran: 'bos', nama: 'Bos' });

    const rLayar = await callAddonRequest(env, 'BIZ-BUY', tok, 'layar_status');
    assert.equal(rLayar.status, 200, JSON.stringify(rLayar));
    assert.equal(rLayar.data.ok, true);
    assert.equal(rLayar.data.mata_uang, 'IDR');
    assert.equal(rLayar.data.harga_paket_tampilan, 45000);
  } finally {
    sqlite.close();
  }
});
