const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');

function loadSql(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeSqliteD1(sqlite) {
  function makeStmt(sql, params = []) {
    return {
      _sql: sql,
      _params: params,
      bind(...args) { return makeStmt(sql, args); },
      async all() {
        const stmt = sqlite.prepare(sql);
        return { success: true, results: stmt.all(...params), meta: { changes: 0 } };
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        if (!row) return null;
        return colName !== undefined ? row[colName] : row;
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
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
          if (upper.startsWith('SELECT') || upper.startsWith('PRAGMA')) out.push(await s.all());
          else out.push(await s.run());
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
    async put(k, v) { map.set(k, String(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const k of map.keys()) { if (!prefix || k.startsWith(prefix)) keys.push({ name: k }); }
      return { keys };
    },
  };
}

async function seedShopSession(env, { token, kode, peran, nama }) {
  await env.ADMIN_KV.put(
    'shop_sess:' + token,
    JSON.stringify({ kode_warung: kode, peran, nama, expiresAt: Date.now() + 3600000 })
  );
}

async function createDb(hashPin, { legacyWithoutJadwal = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  if (legacyWithoutJadwal) {
    sqlite.exec('DROP TABLE IF EXISTS jadwal_staf');
  }
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_jd1', 'JD1', 'Warung Jadwal', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_jd2', 'JD2', 'Warung Lain', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES ('set_tz_jd1', 'tz_JD1', ?, ?, ?)
  `).run(JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);

  const pinAni = await hashPin('1234');
  const pinBudi = await hashPin('5678');
  const pinCici = await hashPin('2468');
  const pinSiti = await hashPin('9999');

  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_ani', 'JD1', 'Ani', 'Kasir', ?, '', ?, ?)
  `).run(pinAni, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_budi', 'JD1', 'Budi', 'Pelayan', ?, '', ?, ?)
  `).run(pinBudi, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_cici', 'JD1', 'Cici', 'Dapur', ?, '', ?, ?)
  `).run(pinCici, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_siti', 'JD2', 'Siti', 'Kasir', ?, '', ?, ?)
  `).run(pinSiti, now, now);

  return sqlite;
}

async function callWorker(worker, env, pathname, { body = {}, headers = {} } = {}) {
  const req = new Request('https://kasirmudah.test' + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.9', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  let json = {};
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

async function withMockedTime(isoString, fn) {
  const RealDate = globalThis.Date;
  const fixedMs = RealDate.parse(isoString);
  assert.ok(Number.isFinite(fixedMs), 'ISO string mock tidak valid');
  class MockDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixedMs);
      else super(...args);
    }
    static now() { return fixedMs; }
    static parse(s) { return RealDate.parse(s); }
    static UTC(...args) { return RealDate.UTC(...args); }
  }
  globalThis.Date = MockDate;
  try {
    return await fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const absensiMod = await import(pathToFileURL(path.join(ROOT, 'worker', 'absensi.mjs')).href);
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker', 'auth.mjs')).href);
  const { hitungTelatMenit } = absensiMod;
  const worker = workerMod.default;
  const results = [];

  async function test(name, fn) {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log('PASS:', name);
    } catch (err) {
      results.push({ name, ok: false, err });
      console.error('FAIL:', name, err && err.stack ? err.stack : err);
    }
  }

  await test('1. BOS dapat menyimpan jadwal mingguan beda jam tiap hari dan hari libur', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });

    const saveRes = await callWorker(worker, env, '/api/jadwal/save', {
      body: {
        kode_warung: 'JD1',
        staf_id: 'st_ani',
        jadwal: [
          { hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' },
          { hari: 2, aktif: 1, jam_masuk: '09:00', jam_pulang: '17:00' },
          { hari: 3, aktif: 0, jam_masuk: '', jam_pulang: '' },
          { hari: 4, aktif: 1, jam_masuk: '10:30', jam_pulang: '18:30' },
          { hari: 5, aktif: 1, jam_masuk: '08:00', jam_pulang: '15:00' },
          { hari: 6, aktif: 1, jam_masuk: '09:00', jam_pulang: '14:00' },
          { hari: 0, aktif: 0, jam_masuk: '', jam_pulang: '' },
        ],
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(saveRes.status, 200);
    assert.strictEqual(saveRes.json.ok, true);
    assert.strictEqual(saveRes.json.stafs.length, 1);
    const aniJadwal = saveRes.json.stafs[0].jadwal;
    assert.strictEqual(aniJadwal.length, 7);
    assert.strictEqual(aniJadwal[1].aktif, true);
    assert.strictEqual(aniJadwal[1].jam_masuk, '08:00');
    assert.strictEqual(aniJadwal[1].jam_pulang, '16:00');
    assert.strictEqual(aniJadwal[3].aktif, false);
    assert.strictEqual(aniJadwal[3].jam_masuk, '');
    assert.strictEqual(aniJadwal[0].aktif, false);

    const listRes = await callWorker(worker, env, '/api/jadwal/list', {
      body: { kode_warung: 'JD1' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.json.stafs.length, 3);
    assert.ok(!JSON.stringify(listRes.json).includes('1234'), 'PIN tidak boleh muncul di daftar jadwal');
  });

  await test('2. Validasi jadwal dan otorisasi BOS-only serta isolasi antar toko', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tkas', kode: 'JD1', peran: 'kasir', nama: 'Ani' });

    const nonBosList = await callWorker(worker, env, '/api/jadwal/list', {
      body: { kode_warung: 'JD1' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(nonBosList.status, 403);

    const nonBosSave = await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' }] },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(nonBosSave.status, 403);

    const badTime = await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '17:00', jam_pulang: '09:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(badTime.status, 400);

    const dupDay = await callWorker(worker, env, '/api/jadwal/save', {
      body: {
        kode_warung: 'JD1',
        staf_id: 'st_ani',
        jadwal: [
          { hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' },
          { hari: 1, aktif: 1, jam_masuk: '09:00', jam_pulang: '17:00' },
        ],
      },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(dupDay.status, 400);

    const crossShop = await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_siti', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(crossShop.status, 404);
  });

  await test('3. Jadwal hari ini tampil untuk kasir, terurut jam masuk, tidak bocor toko lain/PIN', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tbos2', kode: 'JD2', peran: 'bos', nama: 'Owner2' });
    await seedShopSession(env, { token: 'tkas', kode: 'JD1', peran: 'kasir', nama: 'Ani' });

    // Senin 2026-12-21 (hari = 1)
    await withMockedTime('2026-12-21T02:00:00.000Z', async () => {
      const s1 = await callWorker(worker, env, '/api/jadwal/save', {
        body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '10:00', jam_pulang: '18:00' }] },
        headers: { 'X-Shop-Token': 'tbos' },
      });
      assert.strictEqual(s1.status, 200);
      const s2 = await callWorker(worker, env, '/api/jadwal/save', {
        body: { kode_warung: 'JD1', staf_id: 'st_budi', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' }] },
        headers: { 'X-Shop-Token': 'tbos' },
      });
      assert.strictEqual(s2.status, 200);
      const s3 = await callWorker(worker, env, '/api/jadwal/save', {
        body: { kode_warung: 'JD1', staf_id: 'st_cici', jadwal: [{ hari: 1, aktif: 0, jam_masuk: '', jam_pulang: '' }] },
        headers: { 'X-Shop-Token': 'tbos' },
      });
      assert.strictEqual(s3.status, 200);
      const s4 = await callWorker(worker, env, '/api/jadwal/save', {
        body: { kode_warung: 'JD2', staf_id: 'st_siti', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '07:00', jam_pulang: '15:00' }] },
        headers: { 'X-Shop-Token': 'tbos2' },
      });
      assert.strictEqual(s4.status, 200);

      const res = await callWorker(worker, env, '/api/jadwal/hari-ini', {
        body: { kode_warung: 'JD1' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.ok, true);
      assert.strictEqual(res.json.tanggal, '2026-12-21');
      assert.strictEqual(res.json.hari, 1);
      assert.strictEqual(res.json.nama_hari, 'Senin');
      assert.strictEqual(res.json.rows.length, 2);
      assert.strictEqual(res.json.rows[0].nama_staf, 'Budi');
      assert.strictEqual(res.json.rows[0].jam_masuk, '08:00');
      assert.strictEqual(res.json.rows[1].nama_staf, 'Ani');
      assert.strictEqual(res.json.rows[1].jam_masuk, '10:00');
      assert.ok(!JSON.stringify(res.json).includes('1234'));
      assert.ok(!JSON.stringify(res.json).includes('5678'));
      assert.ok(!JSON.stringify(res.json).includes('Siti'));
    });
  });

  await test('4. Hitung telat: tepat 15 menit tidak telat, 16 menit ke atas ditandai telat', async () => {
    // Asia/Jakarta UTC+7: jadwal 09:00 WIB = 02:00 UTC
    assert.strictEqual(hitungTelatMenit('2026-12-21T01:55:00.000Z', '2026-12-21', '09:00', 'Asia/Jakarta'), 0);
    assert.strictEqual(hitungTelatMenit('2026-12-21T02:00:00.000Z', '2026-12-21', '09:00', 'Asia/Jakarta'), 0);
    assert.strictEqual(hitungTelatMenit('2026-12-21T02:15:00.000Z', '2026-12-21', '09:00', 'Asia/Jakarta'), 0);
    assert.strictEqual(hitungTelatMenit('2026-12-21T02:16:00.000Z', '2026-12-21', '09:00', 'Asia/Jakarta'), 16);
    assert.strictEqual(hitungTelatMenit('2026-12-21T02:42:00.000Z', '2026-12-21', '09:00', 'Asia/Jakarta'), 42);
    assert.strictEqual(hitungTelatMenit('2026-12-21T02:42:00.000Z', '2026-12-21', '', 'Asia/Jakarta'), 0);
  });

  await test('5. Absen masuk dibanding jadwal: telat tercatat di rekap BOS, staf tanpa jadwal tidak telat', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tkas', kode: 'JD1', peran: 'kasir', nama: 'Ani' });

    // Ani dijadwalkan Senin 09:00-17:00, Budi tepat batas 15 mnt (09:00-17:00), Cici tanpa jadwal
    await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '09:00', jam_pulang: '17:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_budi', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '09:00', jam_pulang: '17:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    // Ani masuk pukul 09:25 WIB (telat 25 menit)
    await withMockedTime('2026-12-21T02:25:00.000Z', async () => {
      const m = await callWorker(worker, env, '/api/absen/masuk', {
        body: { kode_warung: 'JD1', staf_id: 'st_ani', pin: '1234' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
      assert.strictEqual(m.status, 200);
      assert.strictEqual(m.json.row.jadwal_masuk, '09:00');
      assert.strictEqual(m.json.row.jadwal_pulang, '17:00');
      assert.strictEqual(m.json.row.telat_menit, 25);
      assert.strictEqual(m.json.row.telat, true);
    });

    // Budi masuk pukul 09:15 WIB (tepat batas 15 menit -> tidak telat)
    await withMockedTime('2026-12-21T02:15:00.000Z', async () => {
      const m = await callWorker(worker, env, '/api/absen/masuk', {
        body: { kode_warung: 'JD1', staf_id: 'st_budi', pin: '5678' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
      assert.strictEqual(m.status, 200);
      assert.strictEqual(m.json.row.telat_menit, 0);
      assert.strictEqual(m.json.row.telat, false);
    });

    // Cici tidak punya jadwal, masuk pukul 11:00 WIB -> tetap berhasil & tidak telat
    await withMockedTime('2026-12-21T04:00:00.000Z', async () => {
      const m = await callWorker(worker, env, '/api/absen/masuk', {
        body: { kode_warung: 'JD1', staf_id: 'st_cici', pin: '2468' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
      assert.strictEqual(m.status, 200);
      assert.strictEqual(m.json.row.jadwal_masuk, '');
      assert.strictEqual(m.json.row.telat_menit, 0);
      assert.strictEqual(m.json.row.telat, false);
    });

    const recap = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'JD1', dari: '2026-12-21', sampai: '2026-12-21' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(recap.status, 200);
    const byName = Object.fromEntries(recap.json.rekap.map((x) => [x.nama_staf, x]));
    assert.strictEqual(byName.Ani.telat_count, 1);
    assert.strictEqual(byName.Ani.total_telat_menit, 25);
    assert.strictEqual(byName.Budi.telat_count, 0);
    assert.strictEqual(byName.Budi.total_telat_menit, 0);
    assert.strictEqual(byName.Cici.telat_count, 0);
    assert.strictEqual(byName.Cici.total_telat_menit, 0);
  });

  await test('6. Ubah jadwal tidak mengubah catatan absensi yang sudah lewat', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });
    await seedShopSession(env, { token: 'tkas', kode: 'JD1', peran: 'kasir', nama: 'Ani' });

    await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '08:00', jam_pulang: '16:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });

    // Ani masuk Senin 08:30 WIB (telat 30 menit)
    await withMockedTime('2026-12-21T01:30:00.000Z', async () => {
      const m = await callWorker(worker, env, '/api/absen/masuk', {
        body: { kode_warung: 'JD1', staf_id: 'st_ani', pin: '1234' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
      assert.strictEqual(m.status, 200);
      assert.strictEqual(m.json.row.telat_menit, 30);
      assert.strictEqual(m.json.row.jadwal_masuk, '08:00');
    });

    // BOS mengubah jadwal Senin menjadi 10:00-18:00
    const upd = await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 1, aktif: 1, jam_masuk: '10:00', jam_pulang: '18:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(upd.status, 200);

    // Rekap tanggal yang sudah lewat tetap menampilkan jadwal lama 08:00 & telat 30 menit
    const listRes = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'JD1', dari: '2026-12-21', sampai: '2026-12-21' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.json.rows.length, 1);
    assert.strictEqual(listRes.json.rows[0].jadwal_masuk, '08:00');
    assert.strictEqual(listRes.json.rows[0].jadwal_pulang, '16:00');
    assert.strictEqual(listRes.json.rows[0].telat_menit, 30);
    assert.strictEqual(listRes.json.rows[0].telat, true);
    assert.strictEqual(listRes.json.rekap[0].telat_count, 1);
    assert.strictEqual(listRes.json.rekap[0].total_telat_menit, 30);
  });

  await test('7. DB lama tanpa tabel jadwal_staf otomatis siap & migrasi 0007 valid', async () => {
    const sqlite = await createDb(hashPin, { legacyWithoutJadwal: true });
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'JD1', peran: 'bos', nama: 'Owner' });

    const res = await callWorker(worker, env, '/api/jadwal/save', {
      body: { kode_warung: 'JD1', staf_id: 'st_ani', jadwal: [{ hari: 2, aktif: 1, jam_masuk: '09:00', jam_pulang: '17:00' }] },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.ok, true);

    // Uji migrasi SQL 0007 pada tabel absensi_staf versi lama (tanpa 3 kolom baru)
    const legacy = new DatabaseSync(':memory:');
    legacy.exec(loadSql('migrations/0006_absensi_staf.sql'));
    legacy.exec(loadSql('migrations/0007_jadwal_staf.sql'));
    const cols = legacy.prepare('PRAGMA table_info(absensi_staf)').all().map((c) => c.name);
    assert.ok(cols.includes('jadwal_masuk'));
    assert.ok(cols.includes('jadwal_pulang'));
    assert.ok(cols.includes('telat_menit'));
    const jCols = legacy.prepare('PRAGMA table_info(jadwal_staf)').all().map((c) => c.name);
    assert.ok(jCols.includes('hari'));
    assert.ok(jCols.includes('aktif'));
    assert.ok(jCols.includes('jam_masuk'));
    assert.ok(jCols.includes('jam_pulang'));
  });

  await test('8. Elemen UI jadwal staf tersedia di kasir.html, kasir.js, bos.html, bos-absensi.js', async () => {
    const kasirHtml = loadSql('kasir.html');
    const kasirJs = loadSql('kasir.js');
    const bosHtml = loadSql('bos.html');
    const bosAbsensiJs = loadSql('bos-absensi.js');

    assert.ok(kasirHtml.includes('id="jadwalHariIniCard"'));
    assert.ok(kasirHtml.includes('id="jadwalHariIniList"'));
    assert.ok(kasirJs.includes('/api/jadwal/hari-ini'));
    assert.ok(kasirJs.includes('muatJadwalHariIniKasir'));

    assert.ok(bosHtml.includes('bukaModalJadwal()'));
    assert.ok(bosHtml.includes('id="modalJadwalStaf"'));
    assert.ok(bosHtml.includes('id="jadwalStafSelect"'));
    assert.ok(bosHtml.includes('id="jadwalHariRows"'));
    assert.ok(bosAbsensiJs.includes('/api/jadwal/list'));
    assert.ok(bosAbsensiJs.includes('/api/jadwal/save'));
    assert.ok(bosAbsensiJs.includes('Telat '));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
