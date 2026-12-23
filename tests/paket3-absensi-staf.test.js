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

async function createDb(hashPin, { withAbsensiTable = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(loadSql('schema.sql'));
  if (!withAbsensiTable) {
    sqlite.exec('DROP TABLE IF EXISTS absensi_staf');
  }
  const now = new Date().toISOString();
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_abs1', 'ABS1', 'Warung Absen', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO licenses (id, kode_warung, nama_warung, aktif, status, sampai_tanggal, created_at, updated_at)
    VALUES ('lic_abs2', 'ABS2', 'Warung Lain', 1, 'aktif', '2099-12-31', ?, ?)
  `).run(now, now);
  sqlite.prepare(`
    INSERT INTO settings (id, "key", value, created_at, updated_at)
    VALUES ('set_tz1', 'tz_ABS1', ?, ?, ?)
  `).run(JSON.stringify({ tz: 'Asia/Jakarta' }), now, now);

  const pinAni = await hashPin('1234');
  const pinBudi = await hashPin('5678');
  const pinSiti = await hashPin('9999');
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_ani', 'ABS1', 'Ani', 'Kasir', ?, '', ?, ?)
  `).run(pinAni, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_budi', 'ABS1', 'Budi', 'Pelayan', ?, '', ?, ?)
  `).run(pinBudi, now, now);
  sqlite.prepare(`
    INSERT INTO stafs (id, kedai, nama, peran, pin, dapur, created_at, updated_at)
    VALUES ('st_siti', 'ABS2', 'Siti', 'Kasir', ?, '', ?, ?)
  `).run(pinSiti, now, now);

  return sqlite;
}

async function callWorker(worker, env, pathname, { body = {}, headers = {} } = {}) {
  const req = new Request('https://kasirmudah.test' + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.5', ...headers },
    body: JSON.stringify(body),
  });
  const res = await worker.fetch(req, env, { waitUntil() {} });
  let json = {};
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

async function runTests() {
  const workerMod = await import(pathToFileURL(path.join(ROOT, 'worker.mjs')).href);
  const { hashPin } = await import(pathToFileURL(path.join(ROOT, 'worker', 'auth.mjs')).href);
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

  await test('1. Absen masuk berhasil, catat jam masuk & tanggal, tidak membocorkan PIN', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const r = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.ok, true);
    assert.strictEqual(r.json.row.nama_staf, 'Ani');
    assert.strictEqual(r.json.row.belum_pulang, true);
    assert.ok(r.json.row.jam_masuk);
    assert.strictEqual(r.json.row.jam_pulang, '');
    assert.ok(!JSON.stringify(r.json).includes('1234'), 'PIN tidak boleh muncul di respons');
    assert.ok(!('pin' in r.json.row));

    const logRow = sqlite.prepare("SELECT detail FROM logs WHERE aksi = 'ABSEN_MASUK'").get();
    assert.ok(logRow && !logRow.detail.includes('1234'), 'PIN tidak boleh muncul di log');
  });

  await test('2. Absen pulang berhasil, catat jam pulang dan hitung durasi menit', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const m = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(m.status, 200);
    const twoHoursAgo = new Date(Date.now() - 120 * 60000).toISOString();
    sqlite.prepare('UPDATE absensi_staf SET jam_masuk = ? WHERE id = ?').run(twoHoursAgo, m.json.row.id);

    const p = await callWorker(worker, env, '/api/absen/pulang', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(p.status, 200);
    assert.strictEqual(p.json.ok, true);
    assert.strictEqual(p.json.row.belum_pulang, false);
    assert.ok(p.json.row.jam_pulang);
    assert.ok(p.json.row.durasi_menit >= 119 && p.json.row.durasi_menit <= 121, 'Durasi ~120 menit');
  });

  await test('3. Dobel masuk tanpa pulang dulu ditolak (409 SUDAH_MASUK)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const r1 = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r1.status, 200);

    const r2 = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r2.status, 409);
    assert.strictEqual(r2.json.code, 'SUDAH_MASUK');
    const cnt = sqlite.prepare("SELECT COUNT(*) AS c FROM absensi_staf WHERE kedai = 'ABS1' AND staf_id = 'st_ani'").get().c;
    assert.strictEqual(cnt, 1);
  });

  await test('4. Pulang tanpa masuk dulu ditolak (409 BELUM_MASUK)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const r = await callWorker(worker, env, '/api/absen/pulang', {
      body: { kode_warung: 'ABS1', staf_id: 'st_budi', pin: '5678' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.json.code, 'BELUM_MASUK');
  });

  await test('5. PIN salah ditolak & PIN staf lain tidak bisa dipakai (tanpa bocor PIN)', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const rWrong = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '0000' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rWrong.status, 401);
    assert.strictEqual(rWrong.json.code, 'PIN_SALAH');
    assert.strictEqual(rWrong.json.error, 'PIN salah.');

    // Pakai PIN Budi (5678) untuk absen Ani
    const rOtherPin = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '5678' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rOtherPin.status, 401);
    assert.strictEqual(rOtherPin.json.code, 'PIN_SALAH');
    assert.ok(!JSON.stringify(rOtherPin.json).includes('Budi'));
    assert.ok(!JSON.stringify(rOtherPin.json).includes('5678'));

    // Rate limit setelah 5 kali gagal berturut-turut
    for (let i = 0; i < 4; i++) {
      await callWorker(worker, env, '/api/absen/masuk', {
        body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '0000' },
        headers: { 'X-Shop-Token': 'tkas' },
      });
    }
    const rLock = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rLock.status, 429);
    assert.strictEqual(rLock.json.code, 'PIN_THROTTLED');
  });

  await test('6. Lupa pulang terlihat di BOS & BOS bisa betulkan jam pulang; non-BOS ditolak', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });
    await seedShopSession(env, { token: 'tbos', kode: 'ABS1', peran: 'bos', nama: 'Owner' });

    // Seed 1 lupa pulang dari kemarin
    sqlite.prepare(`
      INSERT INTO absensi_staf (id, kedai, staf_id, nama_staf, peran, tanggal, jam_masuk, jam_pulang, durasi_menit, dikoreksi_bos, catatan, created_at, updated_at)
      VALUES ('ab_lupa', 'ABS1', 'st_budi', 'Budi', 'Pelayan', '2026-12-20', '2026-12-20T01:00:00.000Z', '', NULL, 0, '', '2026-12-20T01:00:00.000Z', '2026-12-20T01:00:00.000Z')
    `).run();

    // Non-BOS ditolak
    const rKasList = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'ABS1', dari: '2026-12-20', sampai: '2026-12-21' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rKasList.status, 403);
    const rKasKor = await callWorker(worker, env, '/api/absen/koreksi', {
      body: { kode_warung: 'ABS1', id: 'ab_lupa', jam_pulang: '17:00' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(rKasKor.status, 403);

    // BOS melihat belum pulang
    const rList = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'ABS1', dari: '2026-12-21', sampai: '2026-12-21' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rList.status, 200);
    assert.strictEqual(rList.json.belum_pulang.length, 1);
    assert.strictEqual(rList.json.belum_pulang[0].id, 'ab_lupa');

    // Jam pulang sebelum jam masuk (08:00 WIB -> 07:00 WIB) ditolak 400
    const rBadTime = await callWorker(worker, env, '/api/absen/koreksi', {
      body: { kode_warung: 'ABS1', id: 'ab_lupa', tanggal_pulang: '2026-12-20', jam_pulang: '07:00' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rBadTime.status, 400);

    // BOS koreksi ke 16:00 WIB (8 jam = 480 menit sejak 08:00 WIB / 01:00 UTC)
    const rOk = await callWorker(worker, env, '/api/absen/koreksi', {
      body: { kode_warung: 'ABS1', id: 'ab_lupa', tanggal_pulang: '2026-12-20', jam_pulang: '16:00', catatan: 'Lupa pulang' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rOk.status, 200);
    assert.strictEqual(rOk.json.row.belum_pulang, false);
    assert.strictEqual(rOk.json.row.dikoreksi_bos, true);
    assert.strictEqual(rOk.json.row.durasi_menit, 480);

    // Sekarang belum_pulang sudah kosong
    const rAfter = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'ABS1', dari: '2026-12-20', sampai: '2026-12-21' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(rAfter.json.belum_pulang.length, 0);
  });

  await test('7. Rekap absensi ikut rentang tanggal: hari hadir & total jam akurat + isolasi antar kedai', async () => {
    const sqlite = await createDb(hashPin);
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tbos', kode: 'ABS1', peran: 'bos', nama: 'Owner' });

    const ins = sqlite.prepare(`
      INSERT INTO absensi_staf (id, kedai, staf_id, nama_staf, peran, tanggal, jam_masuk, jam_pulang, durasi_menit, dikoreksi_bos, catatan, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
    `);
    // Ani: 2 shift di 2026-12-10 (180 + 120 = 300 mnt), 1 shift di 2026-12-11 (240 mnt), 1 di luar rentang (2026-12-01)
    ins.run('a1', 'ABS1', 'st_ani', 'Ani', 'Kasir', '2026-12-10', '2026-12-10T01:00:00Z', '2026-12-10T04:00:00Z', 180, '2026-12-10T01:00:00Z', '2026-12-10T04:00:00Z');
    ins.run('a2', 'ABS1', 'st_ani', 'Ani', 'Kasir', '2026-12-10', '2026-12-10T06:00:00Z', '2026-12-10T08:00:00Z', 120, '2026-12-10T06:00:00Z', '2026-12-10T08:00:00Z');
    ins.run('a3', 'ABS1', 'st_ani', 'Ani', 'Kasir', '2026-12-11', '2026-12-11T01:00:00Z', '2026-12-11T05:00:00Z', 240, '2026-12-11T01:00:00Z', '2026-12-11T05:00:00Z');
    ins.run('a_old', 'ABS1', 'st_ani', 'Ani', 'Kasir', '2026-12-01', '2026-12-01T01:00:00Z', '2026-12-01T09:00:00Z', 480, '2026-12-01T01:00:00Z', '2026-12-01T09:00:00Z');
    // Budi: 1 shift di 2026-12-11 (90 mnt = 1.5 jam)
    ins.run('b1', 'ABS1', 'st_budi', 'Budi', 'Pelayan', '2026-12-11', '2026-12-11T02:00:00Z', '2026-12-11T03:30:00Z', 90, '2026-12-11T02:00:00Z', '2026-12-11T03:30:00Z');
    // Siti dari kedai ABS2 (tidak boleh muncul di ABS1)
    ins.run('s1', 'ABS2', 'st_siti', 'Siti', 'Kasir', '2026-12-11', '2026-12-11T02:00:00Z', '2026-12-11T10:00:00Z', 480, '2026-12-11T02:00:00Z', '2026-12-11T10:00:00Z');

    const r = await callWorker(worker, env, '/api/absen/list', {
      body: { kode_warung: 'ABS1', dari: '2026-12-10', sampai: '2026-12-12' },
      headers: { 'X-Shop-Token': 'tbos' },
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.rows.length, 4);
    assert.strictEqual(r.json.rekap.length, 2);

    const rAni = r.json.rekap.find((x) => x.staf_id === 'st_ani');
    assert.strictEqual(rAni.hari_hadir, 2);
    assert.strictEqual(rAni.total_sesi, 3);
    assert.strictEqual(rAni.total_menit, 540);
    assert.strictEqual(rAni.total_jam, 9);

    const rBudi = r.json.rekap.find((x) => x.staf_id === 'st_budi');
    assert.strictEqual(rBudi.hari_hadir, 1);
    assert.strictEqual(rBudi.total_menit, 90);
    assert.strictEqual(rBudi.total_jam, 1.5);
  });

  await test('8. Sanity DB lama (tanpa tabel absensi_staf), migrasi 0006, dan sanity UI kasir & bos', async () => {
    const sqlite = await createDb(hashPin, { withAbsensiTable: false });
    const env = { DB: makeSqliteD1(sqlite), ADMIN_KV: makeMockKv() };
    await seedShopSession(env, { token: 'tkas', kode: 'ABS1', peran: 'kasir', nama: 'Ani' });

    const r = await callWorker(worker, env, '/api/absen/masuk', {
      body: { kode_warung: 'ABS1', staf_id: 'st_ani', pin: '1234' },
      headers: { 'X-Shop-Token': 'tkas' },
    });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));

    // Migrasi 0006 dapat dijalankan di atas schema lama
    const sqliteMig = new DatabaseSync(':memory:');
    sqliteMig.exec(loadSql('migrations/0006_absensi_staf.sql'));
    const tbl = sqliteMig.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='absensi_staf'").get();
    assert.ok(tbl);

    // Sanity UI
    const kasirHtml = fs.readFileSync(path.join(ROOT, 'kasir.html'), 'utf8');
    const kasirJs = fs.readFileSync(path.join(ROOT, 'kasir.js'), 'utf8');
    const bosHtml = fs.readFileSync(path.join(ROOT, 'bos.html'), 'utf8');
    const bosAbsensiJs = fs.readFileSync(path.join(ROOT, 'bos-absensi.js'), 'utf8');
    assert.ok(kasirHtml.includes('id="btnBukaAbsen"'));
    assert.ok(kasirHtml.includes('id="modalAbsen"'));
    assert.ok(kasirHtml.includes('id="absenStafSelect"'));
    assert.ok(kasirHtml.includes('id="absenPinInput"'));
    assert.ok(kasirHtml.includes('id="btnAbsenMasuk"'));
    assert.ok(kasirHtml.includes('id="btnAbsenPulang"'));
    assert.ok(kasirJs.includes('function absenKirim'));
    assert.ok(bosHtml.includes('id="absensiBosCard"'));
    assert.ok(bosHtml.includes('id="absensiBelumPulangList"'));
    assert.ok(bosHtml.includes('id="absensiRekapList"'));
    assert.ok(bosHtml.includes('id="modalKoreksiAbsen"'));
    assert.ok(bosAbsensiJs.includes('function muatAbsensiBos'));
    assert.ok(bosAbsensiJs.includes('function simpanKoreksiAbsen'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nTotal: ${results.length}, Passed: ${results.length - failed.length}, Failed: ${failed.length}`);
  if (failed.length) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
