import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import worker from '../worker.mjs';
import { getShopCurrency } from '../worker/toko.mjs';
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

function seedLicense(sqlite, { kode, tier = 'RM 59', sampai, negara = 'MY', mata_uang = 'MYR', pinHash = '' }) {
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (
      id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal,
      tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur,
      max_meja, max_menu, max_kiosk, katalog, status, induk_kode, negara, mata_uang,
      addon_expires_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'bulanan', '', 1, 3, 3, 3, 30, 300, 0, 0, 'aktif', '', ?, ?, '', ?, ?)
  `).run('lic_' + kode, kode, 'Warung ' + kode, kode.toLowerCase() + '@test.local', pinHash, sampai, tier, negara, mata_uang, now, now);
}

function setSetting(sqlite, key, obj) {
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO settings (id, "key", value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('st_' + key, key, JSON.stringify(obj), now, now);
}

async function callApi(env, pathname, body, token) {
  const req = new Request('https://test.local' + pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Shop-Token': token } : {}),
    },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil: () => {} });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function getQrForCurrency(mataUang) {
  const bayarJs = fs.readFileSync(path.join(ROOT, 'bayar-lisensi.js'), 'utf8');
  const els = {
    qrPayImg: { src: '', alt: '' },
    qrScanHint: { textContent: '' },
    qrRecipientName: { textContent: '' },
    qrStepRecipientName: { textContent: '' },
  };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    document: {
      getElementById: (id) => els[id] || null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    navigator: { onLine: true },
    location: { href: 'http://localhost/tambahan.html' },
    addEventListener: () => {},
    TT: (_k, fb) => fb,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bayarJs, ctx);
  ctx.terapkanQrPembayaran(mataUang);
  return {
    src: els.qrPayImg.src,
    recipient: els.qrRecipientName.textContent,
  };
}

test('Test 1: Warung ID dengan licenses.negara=ID tetap IDR dan harga Rp walau settings.mata_uang diubah jadi MYR', async () => {
  const { sqlite, env } = createEnv();
  try {
    const future = addDaysYmd(formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE), 20);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'CU-ID-1', tier: 'RM 59', sampai: future, negara: 'ID', mata_uang: 'IDR', pinHash });
    setSetting(sqlite, 'mata_uang_CU-ID-1', { simbol: 'RM', sen: '2' });

    assert.equal(await getShopCurrency(env, 'CU-ID-1'), 'IDR');

    const tok = await createShopSession(env, { kode_warung: 'CU-ID-1', peran: 'bos', nama: 'Bos' });
    const res = await callApi(env, '/api/perpanjang/request', {
      kode_warung: 'CU-ID-1',
      paket: 'RM 59 (Bulanan)',
      tier: 'RM 59',
      periode: 'bulanan',
    }, tok);
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(res.data.mata_uang, 'IDR');
    assert.equal(res.data.harga_paket_tampilan, 177000);
  } finally {
    sqlite.close();
  }
});

test('Test 2: Warung MY dengan licenses.negara=MY tetap MYR dan harga RM walau settings.mata_uang diubah jadi IDR', async () => {
  const { sqlite, env } = createEnv();
  try {
    const future = addDaysYmd(formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE), 20);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'CU-MY-1', tier: 'RM 59', sampai: future, negara: 'MY', mata_uang: 'MYR', pinHash });
    setSetting(sqlite, 'mata_uang_CU-MY-1', { simbol: 'Rp', sen: '0' });

    assert.equal(await getShopCurrency(env, 'CU-MY-1'), 'MYR');

    const tok = await createShopSession(env, { kode_warung: 'CU-MY-1', peran: 'bos', nama: 'Bos' });
    const res = await callApi(env, '/api/perpanjang/request', {
      kode_warung: 'CU-MY-1',
      paket: 'RM 59 (Bulanan)',
      tier: 'RM 59',
      periode: 'bulanan',
    }, tok);
    assert.equal(res.status, 200, JSON.stringify(res));
    assert.equal(res.data.mata_uang, 'MYR');
    assert.equal(res.data.harga_paket_tampilan, 59);
  } finally {
    sqlite.close();
  }
});

test('Test 3: Bos ditolak 409 saat mencoba ubah mata_uang lewat POST /api/setting/set walau tanpa data keuangan', async () => {
  const { sqlite, env } = createEnv();
  try {
    const future = addDaysYmd(formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE), 20);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'CU-LOCK-1', tier: 'RM 29', sampai: future, negara: 'ID', mata_uang: 'IDR', pinHash });
    setSetting(sqlite, 'mata_uang_CU-LOCK-1', { simbol: 'Rp', sen: '0' });
    const tok = await createShopSession(env, { kode_warung: 'CU-LOCK-1', peran: 'bos', nama: 'Bos' });

    const res = await callApi(env, '/api/setting/set', {
      kode_warung: 'CU-LOCK-1',
      keyPrefix: 'mata_uang',
      data: { simbol: 'RM', sen: '2' },
    }, tok);
    assert.equal(res.status, 409);
    assert.equal(res.data.ok, false);
    assert.equal(res.data.code, 'MATA_UANG_LOCKED');

    const stored = JSON.parse(sqlite.prepare('SELECT value FROM settings WHERE "key" = ?').get('mata_uang_CU-LOCK-1').value);
    assert.deepEqual(stored, { simbol: 'Rp', sen: '0' });
  } finally {
    sqlite.close();
  }
});

test('Test 4: Warung ID beli Layar Rp 45.000 dengan QR DANA, Warung MY beli Layar RM 15 dengan QR TnG', async () => {
  const { sqlite, env } = createEnv();
  try {
    const future = addDaysYmd(formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE), 20);
    const pinHash = await hashPin('1234');
    seedLicense(sqlite, { kode: 'CU-LYR-ID', tier: 'RM 99', sampai: future, negara: 'ID', mata_uang: 'IDR', pinHash });
    seedLicense(sqlite, { kode: 'CU-LYR-MY', tier: 'RM 99', sampai: future, negara: 'MY', mata_uang: 'MYR', pinHash });

    const tokId = await createShopSession(env, { kode_warung: 'CU-LYR-ID', peran: 'bos', nama: 'Bos ID' });
    const tokMy = await createShopSession(env, { kode_warung: 'CU-LYR-MY', peran: 'bos', nama: 'Bos MY' });

    const rId = await callApi(env, '/api/addon/request', { kode_warung: 'CU-LYR-ID', jenis_addon: 'layar_status' }, tokId);
    assert.equal(rId.status, 200, JSON.stringify(rId));
    assert.equal(rId.data.mata_uang, 'IDR');
    assert.equal(rId.data.harga_paket_tampilan, 45000);
    const qrId = getQrForCurrency(rId.data.mata_uang);
    assert.equal(qrId.src, 'dana.png');

    const rMy = await callApi(env, '/api/addon/request', { kode_warung: 'CU-LYR-MY', jenis_addon: 'layar_status' }, tokMy);
    assert.equal(rMy.status, 200, JSON.stringify(rMy));
    assert.equal(rMy.data.mata_uang, 'MYR');
    assert.equal(rMy.data.harga_paket_tampilan, 15);
    const qrMy = getQrForCurrency(rMy.data.mata_uang);
    assert.equal(qrMy.src, 'tng.png');
  } finally {
    sqlite.close();
  }
});

test('Test 5: Warung lama tanpa licenses.negara fallback ke settings.negara dan settings.mata_uang tanpa error', async () => {
  const { sqlite, env } = createEnv();
  try {
    const future = addDaysYmd(formatYmdInTz(new Date(), DEFAULT_SHOP_TIMEZONE), 20);
    seedLicense(sqlite, { kode: 'CU-OLD-ID', tier: 'RM 29', sampai: future, negara: '', mata_uang: '' });
    setSetting(sqlite, 'negara_CU-OLD-ID', { negara: 'ID' });
    assert.equal(await getShopCurrency(env, 'CU-OLD-ID'), 'IDR');

    seedLicense(sqlite, { kode: 'CU-OLD-MY', tier: 'RM 29', sampai: future, negara: '', mata_uang: '' });
    setSetting(sqlite, 'negara_CU-OLD-MY', { negara: 'MY' });
    assert.equal(await getShopCurrency(env, 'CU-OLD-MY'), 'MYR');

    seedLicense(sqlite, { kode: 'CU-OLD-MU', tier: 'RM 29', sampai: future, negara: '', mata_uang: '' });
    setSetting(sqlite, 'mata_uang_CU-OLD-MU', { simbol: 'Rp', sen: '0' });
    assert.equal(await getShopCurrency(env, 'CU-OLD-MU'), 'IDR');
  } finally {
    sqlite.close();
  }
});
