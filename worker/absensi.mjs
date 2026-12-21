// worker/absensi.mjs - Staff attendance (masuk/pulang, BOS correction, range recap) & weekly schedules
import {
  formatYmdInTz,
  localWallTimeToUtcIso,
  makeRowIdSafe,
  isDuplicateConstraintError,
} from './helpers.mjs';
import { d1All, d1First, d1Run } from './d1.mjs';
import {
  PIN_LOGIN_MAX_ATTEMPTS,
  checkLoginRateLimit,
  recordLoginFailure,
  verifyPinHash,
  getClientIp,
} from './auth.mjs';
import { getShopTimezone } from './toko.mjs';

const _absensiTableReady = new WeakSet();
const _jadwalTableReady = new WeakSet();
const TELAT_TOLERANSI_MENIT = 15;
const NAMA_HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function getWeekdayInYmd(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date().getUTCDay();
  const d = new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)));
  return d.getUTCDay();
}

function isValidHHMM(str) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(str || '').trim());
}

function hhmmToMinutes(str) {
  const m = String(str || '').trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function hitungTelatMenit(masukIso, tanggalYmd, jadwalMasukHHMM, tz) {
  const jm = String(jadwalMasukHHMM || '').trim();
  if (!isValidHHMM(jm)) return 0;
  const parts = jm.split(':');
  const jadwalIso = localWallTimeToUtcIso(
    tanggalYmd,
    parseInt(parts[0], 10),
    parseInt(parts[1], 10),
    0,
    0,
    tz
  );
  const masukMs = Date.parse(String(masukIso || ''));
  const jadwalMs = Date.parse(jadwalIso);
  if (!Number.isFinite(masukMs) || !Number.isFinite(jadwalMs)) return 0;
  const diffMenit = Math.floor((masukMs - jadwalMs) / 60000);
  return diffMenit > TELAT_TOLERANSI_MENIT ? diffMenit : 0;
}

async function ensureAbsensiTable(env) {
  if (!env || !env.DB) return;
  if (_absensiTableReady.has(env.DB)) return;
  await d1Run(env, `
    CREATE TABLE IF NOT EXISTS absensi_staf (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      staf_id TEXT NOT NULL,
      nama_staf TEXT NOT NULL DEFAULT '',
      peran TEXT NOT NULL DEFAULT '',
      tanggal TEXT NOT NULL,
      jam_masuk TEXT NOT NULL,
      jam_pulang TEXT NOT NULL DEFAULT '',
      durasi_menit INTEGER,
      dikoreksi_bos INTEGER NOT NULL DEFAULT 0,
      catatan TEXT NOT NULL DEFAULT '',
      jadwal_masuk TEXT NOT NULL DEFAULT '',
      jadwal_pulang TEXT NOT NULL DEFAULT '',
      telat_menit INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  await d1Run(env, 'CREATE INDEX IF NOT EXISTS idx_absensi_kedai_tanggal ON absensi_staf (kedai, tanggal DESC)');
  await d1Run(env, 'CREATE INDEX IF NOT EXISTS idx_absensi_kedai_staf_tanggal ON absensi_staf (kedai, staf_id, tanggal)');
  await d1Run(env, "CREATE UNIQUE INDEX IF NOT EXISTS idx_absensi_aktif_unik ON absensi_staf (kedai, staf_id) WHERE jam_pulang = ''");
  _absensiTableReady.add(env.DB);
}

async function ensureJadwalTable(env) {
  if (!env || !env.DB) return;
  if (_jadwalTableReady.has(env.DB)) return;
  await d1Run(env, `
    CREATE TABLE IF NOT EXISTS jadwal_staf (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      staf_id TEXT NOT NULL,
      hari INTEGER NOT NULL CHECK (hari BETWEEN 0 AND 6),
      aktif INTEGER NOT NULL DEFAULT 0,
      jam_masuk TEXT NOT NULL DEFAULT '',
      jam_pulang TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE (kedai, staf_id, hari)
    )
  `);
  await d1Run(env, 'CREATE INDEX IF NOT EXISTS idx_jadwal_kedai_hari ON jadwal_staf (kedai, hari, aktif)');
  _jadwalTableReady.add(env.DB);
}

function sanitizeAbsensiRow(row) {
  if (!row || typeof row !== 'object') return null;
  const jamPulang = String(row.jam_pulang || '').trim();
  const durasiRaw = row.durasi_menit;
  const durasiMenit = (durasiRaw === null || durasiRaw === undefined || durasiRaw === '')
    ? null
    : Math.max(0, Math.round(Number(durasiRaw) || 0));
  const telatMenit = Math.max(0, Math.round(Number(row.telat_menit) || 0));
  return {
    id: String(row.id || row.$id || ''),
    kedai: String(row.kedai || ''),
    staf_id: String(row.staf_id || ''),
    nama_staf: String(row.nama_staf || ''),
    peran: String(row.peran || ''),
    tanggal: String(row.tanggal || ''),
    jam_masuk: String(row.jam_masuk || ''),
    jam_pulang: jamPulang,
    belum_pulang: !jamPulang,
    durasi_menit: durasiMenit,
    dikoreksi_bos: Boolean(row.dikoreksi_bos === true || Number(row.dikoreksi_bos) === 1),
    catatan: String(row.catatan || ''),
    jadwal_masuk: String(row.jadwal_masuk || ''),
    jadwal_pulang: String(row.jadwal_pulang || ''),
    telat_menit: telatMenit,
    telat: telatMenit > 0,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function buildAbsensiRekap(rows) {
  const map = new Map();
  for (const raw of (Array.isArray(rows) ? rows : [])) {
    const r = sanitizeAbsensiRow(raw);
    if (!r || !r.staf_id) continue;
    if (!map.has(r.staf_id)) {
      map.set(r.staf_id, {
        staf_id: r.staf_id,
        nama_staf: r.nama_staf,
        peran: r.peran,
        hari_set: new Set(),
        total_sesi: 0,
        total_menit: 0,
        belum_pulang_count: 0,
        telat_count: 0,
        total_telat_menit: 0,
      });
    }
    const g = map.get(r.staf_id);
    if (r.nama_staf) g.nama_staf = r.nama_staf;
    if (r.peran) g.peran = r.peran;
    if (r.tanggal) g.hari_set.add(r.tanggal);
    g.total_sesi += 1;
    if (r.belum_pulang) {
      g.belum_pulang_count += 1;
    } else if (typeof r.durasi_menit === 'number' && Number.isFinite(r.durasi_menit)) {
      g.total_menit += Math.max(0, r.durasi_menit);
    }
    if (r.telat_menit > 0) {
      g.telat_count += 1;
      g.total_telat_menit += r.telat_menit;
    }
  }
  return Array.from(map.values())
    .map((g) => ({
      staf_id: g.staf_id,
      nama_staf: g.nama_staf,
      peran: g.peran,
      hari_hadir: g.hari_set.size,
      total_sesi: g.total_sesi,
      total_menit: g.total_menit,
      total_jam: Math.round((g.total_menit / 60) * 100) / 100,
      belum_pulang_count: g.belum_pulang_count,
      telat_count: g.telat_count,
      total_telat_menit: g.total_telat_menit,
    }))
    .sort((a, b) => (b.hari_hadir - a.hari_hadir) || (b.total_menit - a.total_menit) || a.nama_staf.localeCompare(b.nama_staf));
}

async function resolveAndVerifyStafPin(request, env, kedai, body) {
  const stafId = String(body?.staf_id || '').trim();
  const namaReq = String(body?.nama || body?.nama_staf || '').trim();
  const pin = String(body?.pin || '').trim();

  if (!stafId && !namaReq) {
    return { ok: false, status: 400, code: 'STAF_REQUIRED', error: 'Pilih nama staf terlebih dahulu.' };
  }
  if (!/^\d{4}$/.test(pin)) {
    return { ok: false, status: 400, code: 'PIN_INVALID', error: 'PIN wajib 4 angka.' };
  }

  let staf = null;
  if (stafId) {
    staf = await d1First(env, 'stafs', 'SELECT * FROM stafs WHERE id = ? AND kedai = ? LIMIT 1', [stafId, kedai]);
  } else {
    staf = await d1First(env, 'stafs', 'SELECT * FROM stafs WHERE kedai = ? AND LOWER(nama) = LOWER(?) LIMIT 1', [kedai, namaReq]);
  }
  if (!staf) {
    return { ok: false, status: 404, code: 'STAF_NOT_FOUND', error: 'Staf tidak ditemukan di toko ini.' };
  }

  const rlKey = env.ADMIN_KV ? ('absen_rl:' + getClientIp(request) + ':' + kedai + ':' + staf.id) : '';
  const nowMs = Date.now();
  let rlCheck = { blocked: false, rec: null };
  if (rlKey) {
    rlCheck = await checkLoginRateLimit(env, rlKey, nowMs);
    if (rlCheck.blocked) {
      return {
        ok: false,
        status: 429,
        code: 'PIN_THROTTLED',
        retryAfterSec: rlCheck.retryAfterSec,
        error: 'Terlalu banyak percobaan PIN salah. Coba lagi dalam ' + rlCheck.retryAfterSec + ' detik.',
      };
    }
  }

  const storedHash = String(staf.pin || '').trim();
  const matched = storedHash ? await verifyPinHash(pin, storedHash) : false;
  if (!matched) {
    if (rlKey) {
      const failRes = await recordLoginFailure(env, rlKey, rlCheck.rec, PIN_LOGIN_MAX_ATTEMPTS, nowMs);
      if (failRes.lockedNow) {
        return {
          ok: false,
          status: 429,
          code: 'PIN_THROTTLED',
          retryAfterSec: failRes.retryAfterSec,
          error: 'Terlalu banyak percobaan PIN salah. Coba lagi dalam ' + failRes.retryAfterSec + ' detik.',
        };
      }
    }
    return { ok: false, status: 401, code: 'PIN_SALAH', error: 'PIN salah.' };
  }

  if (rlKey) {
    await env.ADMIN_KV.delete(rlKey);
  }
  return {
    ok: true,
    staf: {
      id: String(staf.id || staf.$id || ''),
      nama: String(staf.nama || '').trim(),
      peran: String(staf.peran || '').trim(),
    },
  };
}

async function handleAbsenMasuk(request, env, auth, body) {
  await ensureAbsensiTable(env);
  await ensureJadwalTable(env);
  const check = await resolveAndVerifyStafPin(request, env, auth.kode, body);
  if (!check.ok) return check;

  const { staf } = check;
  const openRow = await d1First(
    env,
    'absensi_staf',
    "SELECT * FROM absensi_staf WHERE kedai = ? AND staf_id = ? AND jam_pulang = '' ORDER BY jam_masuk DESC LIMIT 1",
    [auth.kode, staf.id]
  );
  if (openRow) {
    return {
      ok: false,
      status: 409,
      code: 'SUDAH_MASUK',
      error: staf.nama + ' sudah absen masuk dan belum pulang. Silakan absen pulang dulu.',
    };
  }

  const tz = await getShopTimezone(env, auth.kode);
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const tanggal = formatYmdInTz(nowDate, tz);
  const hari = getWeekdayInYmd(tanggal);
  const id = makeRowIdSafe();

  // Snapshot jadwal hari ini & hitung telat saat masuk agar perubahan jadwal nanti tidak mengubah riwayat lama
  let jadwalMasuk = '';
  let jadwalPulang = '';
  let telatMenit = 0;
  try {
    const jd = await d1First(
      env,
      'jadwal_staf',
      'SELECT jam_masuk, jam_pulang, aktif FROM jadwal_staf WHERE kedai = ? AND staf_id = ? AND hari = ? AND aktif = 1 LIMIT 1',
      [auth.kode, staf.id, hari]
    );
    if (jd && isValidHHMM(jd.jam_masuk)) {
      jadwalMasuk = String(jd.jam_masuk).trim();
      jadwalPulang = isValidHHMM(jd.jam_pulang) ? String(jd.jam_pulang).trim() : '';
      telatMenit = hitungTelatMenit(nowIso, tanggal, jadwalMasuk, tz);
    }
  } catch (_) {}

  try {
    await d1Run(
      env,
      'INSERT INTO absensi_staf (id, kedai, staf_id, nama_staf, peran, tanggal, jam_masuk, jam_pulang, durasi_menit, dikoreksi_bos, catatan, jadwal_masuk, jadwal_pulang, telat_menit, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?)',
      [id, auth.kode, staf.id, staf.nama, staf.peran, tanggal, nowIso, '', '', jadwalMasuk, jadwalPulang, telatMenit, nowIso, nowIso]
    );
  } catch (err) {
    if (isDuplicateConstraintError(err)) {
      return {
        ok: false,
        status: 409,
        code: 'SUDAH_MASUK',
        error: staf.nama + ' sudah absen masuk dan belum pulang. Silakan absen pulang dulu.',
      };
    }
    throw err;
  }

  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      makeRowIdSafe(),
      auth.kode,
      'ABSEN_MASUK',
      staf.nama + ' (' + staf.peran + ') masuk pada ' + tanggal + (telatMenit > 0 ? ' (telat ' + telatMenit + ' menit)' : ''),
      staf.nama,
      '',
      'masuk',
      nowIso,
      nowIso,
    ]
  ).catch(() => {});

  const saved = await d1First(env, 'absensi_staf', 'SELECT * FROM absensi_staf WHERE id = ? LIMIT 1', [id]);
  return { ok: true, status: 200, tz, row: sanitizeAbsensiRow(saved) };
}

async function handleAbsenPulang(request, env, auth, body) {
  await ensureAbsensiTable(env);
  const check = await resolveAndVerifyStafPin(request, env, auth.kode, body);
  if (!check.ok) return check;

  const { staf } = check;
  const openRow = await d1First(
    env,
    'absensi_staf',
    "SELECT * FROM absensi_staf WHERE kedai = ? AND staf_id = ? AND jam_pulang = '' ORDER BY jam_masuk DESC LIMIT 1",
    [auth.kode, staf.id]
  );
  if (!openRow) {
    return {
      ok: false,
      status: 409,
      code: 'BELUM_MASUK',
      error: staf.nama + ' belum absen masuk. Silakan absen masuk dulu.',
    };
  }

  const nowIso = new Date().toISOString();
  const masukMs = Date.parse(String(openRow.jam_masuk || ''));
  const pulangMs = Date.parse(nowIso);
  const durasiMenit = Number.isFinite(masukMs) && Number.isFinite(pulangMs)
    ? Math.max(0, Math.round((pulangMs - masukMs) / 60000))
    : 0;

  const upd = await d1Run(
    env,
    "UPDATE absensi_staf SET jam_pulang = ?, durasi_menit = ?, updated_at = ? WHERE id = ? AND kedai = ? AND jam_pulang = ''",
    [nowIso, durasiMenit, nowIso, openRow.id, auth.kode]
  );
  if (!upd || !upd.meta || Number(upd.meta.changes || 0) < 1) {
    return {
      ok: false,
      status: 409,
      code: 'BELUM_MASUK',
      error: staf.nama + ' sudah tercatat pulang.',
    };
  }

  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      makeRowIdSafe(),
      auth.kode,
      'ABSEN_PULANG',
      staf.nama + ' (' + staf.peran + ') pulang (' + durasiMenit + ' menit)',
      staf.nama,
      'masuk',
      'pulang',
      nowIso,
      nowIso,
    ]
  ).catch(() => {});

  const tz = await getShopTimezone(env, auth.kode);
  const saved = await d1First(env, 'absensi_staf', 'SELECT * FROM absensi_staf WHERE id = ? LIMIT 1', [openRow.id]);
  return { ok: true, status: 200, tz, row: sanitizeAbsensiRow(saved) };
}

async function handleAbsenList(env, auth, body) {
  await ensureAbsensiTable(env);
  const tz = await getShopTimezone(env, auth.kode);
  const today = formatYmdInTz(new Date(), tz);
  const rawDari = String(body?.dari || '').trim();
  const rawSampai = String(body?.sampai || '').trim();
  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;

  if (rawDari && !ymdRe.test(rawDari)) {
    return { ok: false, status: 400, error: 'Format tanggal dari harus YYYY-MM-DD.' };
  }
  if (rawSampai && !ymdRe.test(rawSampai)) {
    return { ok: false, status: 400, error: 'Format tanggal sampai harus YYYY-MM-DD.' };
  }

  const dari = rawDari || today;
  const sampai = rawSampai || rawDari || today;
  if (dari > sampai) {
    return { ok: false, status: 400, error: 'Tanggal dari tidak boleh lebih besar dari sampai.' };
  }

  const [rangeRows, openRows] = await Promise.all([
    d1All(
      env,
      'absensi_staf',
      'SELECT * FROM absensi_staf WHERE kedai = ? AND tanggal >= ? AND tanggal <= ? ORDER BY tanggal DESC, jam_masuk DESC',
      [auth.kode, dari, sampai]
    ),
    d1All(
      env,
      'absensi_staf',
      "SELECT * FROM absensi_staf WHERE kedai = ? AND jam_pulang = '' ORDER BY jam_masuk ASC",
      [auth.kode]
    ),
  ]);

  const rows = rangeRows.map(sanitizeAbsensiRow);
  const belumPulang = openRows.map(sanitizeAbsensiRow);
  const rekap = buildAbsensiRekap(rows);

  return { ok: true, status: 200, dari, sampai, tz, rows, belum_pulang: belumPulang, rekap };
}

async function handleAbsenKoreksi(env, auth, body) {
  await ensureAbsensiTable(env);
  const id = String(body?.id || '').trim();
  const rawJamPulang = String(body?.jam_pulang || '').trim();
  const rawTglPulang = String(body?.tanggal_pulang || '').trim();
  const catatan = String(body?.catatan || '').trim().slice(0, 120);

  if (!id) return { ok: false, status: 400, error: 'ID absensi wajib diisi.' };
  if (!rawJamPulang) return { ok: false, status: 400, error: 'Jam pulang wajib diisi.' };

  const existing = await d1First(
    env,
    'absensi_staf',
    'SELECT * FROM absensi_staf WHERE id = ? AND kedai = ? LIMIT 1',
    [id, auth.kode]
  );
  if (!existing) {
    return { ok: false, status: 404, error: 'Data absensi tidak ditemukan.' };
  }

  const tz = await getShopTimezone(env, auth.kode);
  let pulangIso = '';
  const hhmmMatch = rawJamPulang.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (hhmmMatch) {
    const tglTarget = /^\d{4}-\d{2}-\d{2}$/.test(rawTglPulang) ? rawTglPulang : String(existing.tanggal || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tglTarget)) {
      return { ok: false, status: 400, error: 'Tanggal pulang tidak valid.' };
    }
    pulangIso = localWallTimeToUtcIso(
      tglTarget,
      parseInt(hhmmMatch[1], 10),
      parseInt(hhmmMatch[2], 10),
      hhmmMatch[3] ? parseInt(hhmmMatch[3], 10) : 0,
      0,
      tz
    );
  } else {
    const parsed = Date.parse(rawJamPulang);
    if (!Number.isFinite(parsed)) {
      return { ok: false, status: 400, error: 'Format jam pulang tidak valid (gunakan HH:MM atau ISO).' };
    }
    pulangIso = new Date(parsed).toISOString();
  }

  const masukMs = Date.parse(String(existing.jam_masuk || ''));
  const pulangMs = Date.parse(pulangIso);
  if (!Number.isFinite(masukMs) || !Number.isFinite(pulangMs)) {
    return { ok: false, status: 400, error: 'Waktu masuk/pulang tidak valid.' };
  }
  if (pulangMs < masukMs) {
    return { ok: false, status: 400, error: 'Jam pulang tidak boleh lebih awal dari jam masuk.' };
  }

  const durasiMenit = Math.round((pulangMs - masukMs) / 60000);
  const nowIso = new Date().toISOString();
  const nextCatatan = catatan || String(existing.catatan || 'Dikoreksi pemilik');

  await d1Run(
    env,
    'UPDATE absensi_staf SET jam_pulang = ?, durasi_menit = ?, dikoreksi_bos = 1, catatan = ?, updated_at = ? WHERE id = ? AND kedai = ?',
    [pulangIso, durasiMenit, nextCatatan, nowIso, id, auth.kode]
  );

  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      makeRowIdSafe(),
      auth.kode,
      'ABSEN_KOREKSI',
      String(existing.nama_staf || '') + ' (' + String(existing.tanggal || '') + ') jam pulang dikoreksi (' + durasiMenit + ' menit)',
      String((auth.session && auth.session.nama) || 'BOS'),
      String(existing.jam_pulang || 'belum_pulang'),
      pulangIso,
      nowIso,
      nowIso,
    ]
  ).catch(() => {});

  const saved = await d1First(env, 'absensi_staf', 'SELECT * FROM absensi_staf WHERE id = ? LIMIT 1', [id]);
  return { ok: true, status: 200, tz, row: sanitizeAbsensiRow(saved) };
}

async function handleJadwalList(env, auth, body) {
  await ensureJadwalTable(env);
  const filterStafId = String(body?.staf_id || '').trim();
  const [stafs, jadwalRows] = await Promise.all([
    d1All(env, 'stafs', 'SELECT id, nama, peran, dapur FROM stafs WHERE kedai = ? ORDER BY nama ASC', [auth.kode]),
    filterStafId
      ? d1All(env, 'jadwal_staf', 'SELECT * FROM jadwal_staf WHERE kedai = ? AND staf_id = ? ORDER BY hari ASC', [auth.kode, filterStafId])
      : d1All(env, 'jadwal_staf', 'SELECT * FROM jadwal_staf WHERE kedai = ? ORDER BY staf_id ASC, hari ASC', [auth.kode]),
  ]);

  const byStaf = new Map();
  for (const r of jadwalRows) {
    const sid = String(r.staf_id || '');
    if (!sid) continue;
    if (!byStaf.has(sid)) byStaf.set(sid, new Map());
    byStaf.get(sid).set(Number(r.hari), {
      hari: Number(r.hari),
      aktif: Boolean(r.aktif === true || Number(r.aktif) === 1),
      jam_masuk: String(r.jam_masuk || ''),
      jam_pulang: String(r.jam_pulang || ''),
    });
  }

  const targetStafs = filterStafId ? stafs.filter((s) => String(s.id || s.$id) === filterStafId) : stafs;
  const stafList = targetStafs.map((s) => {
    const sid = String(s.id || s.$id || '');
    const m = byStaf.get(sid) || new Map();
    const hariList = [];
    for (let h = 0; h <= 6; h++) {
      const existing = m.get(h);
      hariList.push(existing || { hari: h, aktif: false, jam_masuk: '', jam_pulang: '' });
    }
    return {
      staf_id: sid,
      nama_staf: String(s.nama || ''),
      peran: String(s.peran || ''),
      jadwal: hariList,
    };
  });

  return {
    ok: true,
    status: 200,
    stafs: stafList,
    rows: jadwalRows.map((r) => ({
      id: String(r.id || r.$id || ''),
      staf_id: String(r.staf_id || ''),
      hari: Number(r.hari),
      aktif: Boolean(r.aktif === true || Number(r.aktif) === 1),
      jam_masuk: String(r.jam_masuk || ''),
      jam_pulang: String(r.jam_pulang || ''),
    })),
  };
}

async function handleJadwalSave(env, auth, body) {
  await ensureJadwalTable(env);
  const stafId = String(body?.staf_id || '').trim();
  const list = Array.isArray(body?.jadwal) ? body.jadwal : null;
  if (!stafId) return { ok: false, status: 400, error: 'Pilih staf terlebih dahulu.' };
  if (!list || !list.length) return { ok: false, status: 400, error: 'Data jadwal mingguan wajib diisi.' };

  const staf = await d1First(env, 'stafs', 'SELECT id, nama, peran FROM stafs WHERE id = ? AND kedai = ? LIMIT 1', [stafId, auth.kode]);
  if (!staf) return { ok: false, status: 404, error: 'Staf tidak ditemukan di toko ini.' };

  const normalized = [];
  const seenHari = new Set();
  for (const item of list) {
    const hari = Number(item && item.hari);
    if (!Number.isInteger(hari) || hari < 0 || hari > 6) {
      return { ok: false, status: 400, error: 'Nilai hari tidak valid (harus 0-6).' };
    }
    if (seenHari.has(hari)) {
      return { ok: false, status: 400, error: 'Hari duplikat dalam jadwal: ' + NAMA_HARI[hari] + '.' };
    }
    seenHari.add(hari);
    const aktif = Boolean(item && (item.aktif === true || item.aktif === 1 || item.aktif === '1'));
    const jamMasuk = aktif ? String(item.jam_masuk || '').trim() : '';
    const jamPulang = aktif ? String(item.jam_pulang || '').trim() : '';
    if (aktif) {
      if (!isValidHHMM(jamMasuk) || !isValidHHMM(jamPulang)) {
        return { ok: false, status: 400, error: 'Jam masuk & pulang wajib format HH:MM pada hari ' + NAMA_HARI[hari] + '.' };
      }
      if (hhmmToMinutes(jamPulang) <= hhmmToMinutes(jamMasuk)) {
        return { ok: false, status: 400, error: 'Jam pulang harus lebih besar dari jam masuk pada hari ' + NAMA_HARI[hari] + '.' };
      }
    }
    normalized.push({ hari, aktif: aktif ? 1 : 0, jam_masuk: jamMasuk, jam_pulang: jamPulang });
  }

  const nowIso = new Date().toISOString();
  for (const row of normalized) {
    const rowId = makeRowIdSafe();
    await d1Run(
      env,
      `INSERT INTO jadwal_staf (id, kedai, staf_id, hari, aktif, jam_masuk, jam_pulang, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (kedai, staf_id, hari) DO UPDATE SET
         aktif = excluded.aktif,
         jam_masuk = excluded.jam_masuk,
         jam_pulang = excluded.jam_pulang,
         updated_at = excluded.updated_at`,
      [rowId, auth.kode, stafId, row.hari, row.aktif, row.jam_masuk, row.jam_pulang, nowIso]
    );
  }

  await d1Run(
    env,
    'INSERT INTO logs (id, kedai, aksi, detail, oleh, dari, ke, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      makeRowIdSafe(),
      auth.kode,
      'JADWAL_UPDATE',
      'Jadwal mingguan diperbarui untuk ' + String(staf.nama || ''),
      String((auth.session && auth.session.nama) || 'BOS'),
      '',
      '',
      nowIso,
      nowIso,
    ]
  ).catch(() => {});

  return await handleJadwalList(env, auth, { staf_id: stafId });
}

async function handleJadwalHariIni(env, auth) {
  await ensureJadwalTable(env);
  const tz = await getShopTimezone(env, auth.kode);
  const tanggal = formatYmdInTz(new Date(), tz);
  const hari = getWeekdayInYmd(tanggal);
  const [stafs, jadwalRows] = await Promise.all([
    d1All(env, 'stafs', 'SELECT id, nama, peran FROM stafs WHERE kedai = ?', [auth.kode]),
    d1All(env, 'jadwal_staf', 'SELECT staf_id, jam_masuk, jam_pulang FROM jadwal_staf WHERE kedai = ? AND hari = ? AND aktif = 1', [auth.kode, hari]),
  ]);

  const stafById = new Map();
  for (const s of stafs) {
    stafById.set(String(s.id || s.$id || ''), {
      nama: String(s.nama || '').trim(),
      peran: String(s.peran || '').trim(),
    });
  }

  const rows = [];
  for (const r of jadwalRows) {
    const info = stafById.get(String(r.staf_id || ''));
    if (!info) continue;
    rows.push({
      staf_id: String(r.staf_id || ''),
      nama_staf: info.nama,
      peran: info.peran,
      jam_masuk: String(r.jam_masuk || ''),
      jam_pulang: String(r.jam_pulang || ''),
    });
  }
  rows.sort((a, b) => a.jam_masuk.localeCompare(b.jam_masuk) || a.nama_staf.localeCompare(b.nama_staf));

  return {
    ok: true,
    status: 200,
    tz,
    tanggal,
    hari,
    nama_hari: NAMA_HARI[hari] || '',
    rows,
  };
}

export {
  TELAT_TOLERANSI_MENIT,
  NAMA_HARI,
  getWeekdayInYmd,
  hitungTelatMenit,
  ensureAbsensiTable,
  ensureJadwalTable,
  sanitizeAbsensiRow,
  buildAbsensiRekap,
  handleAbsenMasuk,
  handleAbsenPulang,
  handleAbsenList,
  handleAbsenKoreksi,
  handleJadwalList,
  handleJadwalSave,
  handleJadwalHariIni,
};
