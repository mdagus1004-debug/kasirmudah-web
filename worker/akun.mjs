// worker/akun.mjs - Accounts (Kas, Bank, E-wallet/QR), immutable mutations, transfers & running balance
import { makeRowIdSafe, formatYmdInTz } from './helpers.mjs';
import { d1All, getD1RowById } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';
import { getShopTimezone, getShopCurrency } from './toko.mjs';

const _akunTablesReady = new WeakSet();
const _defaultAkunSeeded = new WeakMap();

const VALID_AKUN_JENIS = new Set(['kas', 'bank', 'ewallet']);
const DEFAULT_AKUN_NAMES = {
  kas: 'Kas Tunai',
  bank: 'Bank',
  ewallet: 'E-wallet / QR',
};

function isValidYmd(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || '').trim());
}

function metodeKeJenisAkun(metode) {
  const s = String(metode || '').trim().toLowerCase();
  if (s === 'transfer' || s === 'bank') return 'bank';
  if (s.startsWith('qr') || s === 'duitnow' || s === 'duit now' || s === 'ewallet' || s === 'e-wallet') return 'ewallet';
  if (s === 'grabfood' || s === 'foodpanda' || s === 'shopeefood' || s === 'gofood' || s === 'whatsapp') return 'ewallet';
  return 'kas';
}

function normalizeAkunJenis(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'kas' || s === 'cash' || s === 'tunai') return 'kas';
  if (s === 'bank' || s === 'transfer') return 'bank';
  if (s === 'ewallet' || s === 'e-wallet' || s === 'qr' || s === 'qris' || s === 'duitnow' || s === 'duit now') return 'ewallet';
  return '';
}

async function ensureAkunTables(env) {
  if (!env || !env.DB) return;
  if (_akunTablesReady.has(env.DB)) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS akun_uang (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      nama TEXT NOT NULL,
      jenis TEXT NOT NULL CHECK (jenis IN ('kas', 'bank', 'ewallet')),
      saldo_awal_sen INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      aktif INTEGER NOT NULL DEFAULT 1,
      catatan TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_akun_uang_kedai_jenis ON akun_uang (kedai, jenis, is_default, aktif)`,
    `CREATE TABLE IF NOT EXISTS akun_mutasi (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      akun_id TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      arah TEXT NOT NULL CHECK (arah IN ('masuk', 'keluar')),
      jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
      jenis TEXT NOT NULL CHECK (jenis IN ('penjualan', 'pembelian_lunas', 'pembelian_bayar', 'transfer', 'biaya')),
      ref_jenis TEXT NOT NULL DEFAULT '',
      ref_id TEXT NOT NULL DEFAULT '',
      mutasi_key TEXT UNIQUE,
      transfer_grup_id TEXT NOT NULL DEFAULT '',
      keterangan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
      alasan_batal TEXT NOT NULL DEFAULT '',
      dibatalkan_oleh TEXT NOT NULL DEFAULT '',
      dibatalkan_at TEXT NOT NULL DEFAULT '',
      oleh_nama TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_akun_tgl ON akun_mutasi (kedai, akun_id, tanggal, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_ref ON akun_mutasi (kedai, ref_jenis, ref_id)`,
    `CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_transfer ON akun_mutasi (kedai, transfer_grup_id)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }

  // Rebuild older akun_mutasi tables whose CHECK constraint does not yet include 'biaya'
  try {
    const tbl = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'akun_mutasi' LIMIT 1").first();
    const tblSql = String((tbl && tbl.sql) || '');
    if (tblSql && !/'biaya'/.test(tblSql)) {
      await env.DB.batch([
        env.DB.prepare(`CREATE TABLE akun_mutasi_new (
          id TEXT PRIMARY KEY,
          kedai TEXT NOT NULL,
          akun_id TEXT NOT NULL,
          tanggal TEXT NOT NULL,
          arah TEXT NOT NULL CHECK (arah IN ('masuk', 'keluar')),
          jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
          jenis TEXT NOT NULL CHECK (jenis IN ('penjualan', 'pembelian_lunas', 'pembelian_bayar', 'transfer', 'biaya')),
          ref_jenis TEXT NOT NULL DEFAULT '',
          ref_id TEXT NOT NULL DEFAULT '',
          mutasi_key TEXT UNIQUE,
          transfer_grup_id TEXT NOT NULL DEFAULT '',
          keterangan TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
          alasan_batal TEXT NOT NULL DEFAULT '',
          dibatalkan_oleh TEXT NOT NULL DEFAULT '',
          dibatalkan_at TEXT NOT NULL DEFAULT '',
          oleh_nama TEXT NOT NULL DEFAULT '',
          mata_uang TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )`),
        env.DB.prepare(`INSERT INTO akun_mutasi_new (
          id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id,
          mutasi_key, transfer_grup_id, keterangan, status, alasan_batal,
          dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at
        ) SELECT
          id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id,
          mutasi_key, transfer_grup_id, keterangan, status, alasan_batal,
          dibatalkan_oleh, dibatalkan_at, oleh_nama, '', created_at, updated_at
        FROM akun_mutasi`),
        env.DB.prepare('DROP TABLE akun_mutasi'),
        env.DB.prepare('ALTER TABLE akun_mutasi_new RENAME TO akun_mutasi'),
        env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_akun_tgl ON akun_mutasi (kedai, akun_id, tanggal, created_at)'),
        env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_ref ON akun_mutasi (kedai, ref_jenis, ref_id)'),
        env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_transfer ON akun_mutasi (kedai, transfer_grup_id)'),
      ]);
    }
  } catch (_) {}

  // Ensure additive columns exist on older DBs
  const ensureCols = async (table, defs) => {
    try {
      const info = await env.DB.prepare(`PRAGMA table_info(${table})`).all();
      const have = new Set(((info && info.results) || []).map((c) => String(c.name || '').toLowerCase()));
      if (!have.size) return;
      for (const [col, sql] of defs) {
        if (!have.has(col)) {
          try { await env.DB.prepare(sql).run(); } catch (e) {
            if (!/duplicate column/i.test(String(e && e.message || e))) throw e;
          }
        }
      }
    } catch (_) {}
  };

  await ensureCols('orders', [
    ['modal_snapshot', 'ALTER TABLE orders ADD COLUMN modal_snapshot REAL'],
    ['mata_uang', "ALTER TABLE orders ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ]);
  await ensureCols('pembelian', [
    ['akun_id', "ALTER TABLE pembelian ADD COLUMN akun_id TEXT NOT NULL DEFAULT ''"],
    ['metode_bayar', "ALTER TABLE pembelian ADD COLUMN metode_bayar TEXT NOT NULL DEFAULT 'tunai'"],
    ['mata_uang', "ALTER TABLE pembelian ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ]);
  await ensureCols('pembelian_bayar', [
    ['akun_id', "ALTER TABLE pembelian_bayar ADD COLUMN akun_id TEXT NOT NULL DEFAULT ''"],
    ['mata_uang', "ALTER TABLE pembelian_bayar ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ]);
  await ensureCols('akun_mutasi', [
    ['mata_uang', "ALTER TABLE akun_mutasi ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ]);
  await ensureCols('payment_parts', [
    ['mata_uang', "ALTER TABLE payment_parts ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ]);

  _akunTablesReady.add(env.DB);
}

async function ensureDefaultAkunUang(env, kedai) {
  if (!env || !env.DB || !kedai) return;
  await ensureAkunTables(env);
  const cleanKode = String(kedai).trim().toUpperCase();
  if (!cleanKode) return;

  let seededSet = _defaultAkunSeeded.get(env.DB);
  if (!seededSet) {
    seededSet = new Set();
    _defaultAkunSeeded.set(env.DB, seededSet);
  }
  if (seededSet.has(cleanKode)) return;

  const existing = await d1All(env, 'akun_uang', 'SELECT id, jenis, is_default, aktif FROM akun_uang WHERE kedai = ?', [cleanKode]);
  const hasActiveByJenis = new Set();
  for (const r of existing) {
    if (Number(r.aktif) !== 0) hasActiveByJenis.add(String(r.jenis || ''));
  }

  const now = new Date().toISOString();
  const stmts = [];
  for (const jenis of ['kas', 'bank', 'ewallet']) {
    if (!hasActiveByJenis.has(jenis)) {
      const defId = `akun_def_${cleanKode}_${jenis}`;
      stmts.push(
        env.DB.prepare(
          'INSERT OR IGNORE INTO akun_uang (id, kedai, nama, jenis, saldo_awal_sen, is_default, aktif, catatan, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?, ?)'
        ).bind(defId, cleanKode, DEFAULT_AKUN_NAMES[jenis], jenis, '', now, now)
      );
    }
  }
  if (stmts.length) {
    await env.DB.batch(stmts);
  }
  seededSet.add(cleanKode);
}

async function resolveDefaultAkunId(env, kedai, jenisOrMetode) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  if (!cleanKode) return '';
  await ensureDefaultAkunUang(env, cleanKode);
  const jenis = VALID_AKUN_JENIS.has(String(jenisOrMetode || '').toLowerCase())
    ? String(jenisOrMetode).toLowerCase()
    : metodeKeJenisAkun(jenisOrMetode);
  const row = await env.DB.prepare(
    'SELECT id FROM akun_uang WHERE kedai = ? AND jenis = ? AND aktif = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1'
  ).bind(cleanKode, jenis).first();
  if (row && row.id) return String(row.id);
  const anyRow = await env.DB.prepare(
    'SELECT id FROM akun_uang WHERE kedai = ? AND aktif = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1'
  ).bind(cleanKode).first();
  return anyRow && anyRow.id ? String(anyRow.id) : '';
}

async function validateAkunForShop(env, kedai, akunId, { requireAktif = true } = {}) {
  await ensureAkunTables(env);
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanId = String(akunId || '').trim();
  if (!cleanId) return { ok: false, status: 400, error: 'Akun uang wajib dipilih.' };
  const row = await getD1RowById(env, 'akun_uang', cleanId);
  if (!row) return { ok: false, status: 404, error: 'Akun uang tidak ditemukan.' };
  if (String(row.kedai || '').trim().toUpperCase() !== cleanKode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (requireAktif && Number(row.aktif) === 0) {
    return { ok: false, status: 400, error: 'Akun uang sedang nonaktif.' };
  }
  return { ok: true, row };
}

function prepareMutasiInsert(env, {
  id = '',
  kedai,
  akunId,
  tanggal,
  arah,
  jumlahSen,
  jenis,
  refJenis = '',
  refId = '',
  mutasiKey = null,
  transferGrupId = '',
  keterangan = '',
  olehNama = '',
  mataUang = '',
  now = new Date().toISOString(),
}) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanJumlah = Math.round(Number(jumlahSen) || 0);
  const rid = id || makeRowIdSafe();
  const cleanMataUang = String(mataUang || '').trim().toUpperCase();
  return env.DB.prepare(
    `INSERT OR IGNORE INTO akun_mutasi
      (id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id, mutasi_key, transfer_grup_id, keterangan, status, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'aktif', '', '', '', ?, ?, ?, ?)`
  ).bind(
    rid,
    cleanKode,
    String(akunId || ''),
    String(tanggal || now.slice(0, 10)),
    arah === 'keluar' ? 'keluar' : 'masuk',
    cleanJumlah,
    String(jenis || 'penjualan'),
    String(refJenis || ''),
    String(refId || ''),
    mutasiKey ? String(mutasiKey) : null,
    String(transferGrupId || ''),
    String(keterangan || '').slice(0, 250),
    String(olehNama || '').slice(0, 80),
    cleanMataUang,
    now,
    now
  );
}

function prepareMutasiCancelByRef(env, {
  kedai,
  refJenis,
  refId,
  alasan = '',
  oleh = '',
  now = new Date().toISOString(),
}) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  return env.DB.prepare(
    `UPDATE akun_mutasi
     SET status = 'batal', alasan_batal = ?, dibatalkan_oleh = ?, dibatalkan_at = ?, updated_at = ?
     WHERE kedai = ? AND ref_jenis = ? AND ref_id = ? AND status = 'aktif'`
  ).bind(
    String(alasan || '').slice(0, 200),
    String(oleh || '').slice(0, 80),
    now,
    now,
    cleanKode,
    String(refJenis || ''),
    String(refId || '')
  );
}

async function buildOrderSaleMutasiStmts(env, {
  kedai,
  orderId,
  totalSen,
  bayar,
  paymentParts = [],
  saluran = '',
  isSaluran = false,
  tanggal = '',
  keterangan = '',
  olehNama = '',
  mataUang = '',
  now = new Date().toISOString(),
}) {
  const cleanKode = String(kedai || '').trim().toUpperCase();
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanKode || !cleanOrderId) return [];
  await ensureDefaultAkunUang(env, cleanKode);

  const tz = await getShopTimezone(env, cleanKode);
  const effMataUang = String(mataUang || '').trim().toUpperCase() || await getShopCurrency(env, cleanKode);
  const tgl = isValidYmd(tanggal) ? tanggal : formatYmdInTz(new Date(now), tz);
  const parts = Array.isArray(paymentParts) && paymentParts.length
    ? paymentParts
    : [{ metode: String(bayar || 'Tunai'), amount_sen: Math.round(Number(totalSen) || 0) }];

  const stmts = [];
  const akunCache = new Map();
  const ketBase = keterangan || `Order ${cleanOrderId}`;
  const forceEwalletSaluran = Boolean(isSaluran) || Boolean(String(saluran || '').trim());

  for (const pp of parts) {
    const amtSen = Math.round(Number(pp && pp.amount_sen !== undefined ? pp.amount_sen : (Number(pp && pp.amount) || 0) * 100) || 0);
    if (amtSen <= 0) continue;
    const rawMetode = String((pp && pp.metode) || bayar || 'Tunai').trim();
    const jenisAkun = forceEwalletSaluran ? 'ewallet' : metodeKeJenisAkun(rawMetode);
    if (!akunCache.has(jenisAkun)) {
      akunCache.set(jenisAkun, await resolveDefaultAkunId(env, cleanKode, jenisAkun));
    }
    const akunId = akunCache.get(jenisAkun);
    if (!akunId) continue;
    const mutKey = `order:${cleanOrderId}:${jenisAkun}`;
    stmts.push(
      prepareMutasiInsert(env, {
        kedai: cleanKode,
        akunId,
        tanggal: tgl,
        arah: 'masuk',
        jumlahSen: amtSen,
        jenis: 'penjualan',
        refJenis: 'order',
        refId: cleanOrderId,
        mutasiKey: mutKey,
        keterangan: `${ketBase} (${rawMetode})`.slice(0, 250),
        olehNama,
        mataUang: effMataUang,
        now,
      })
    );
  }
  return stmts;
}

function formatAkunRow(r, stats = null) {
  if (!r) return null;
  const id = String(r.id || '');
  const saldoAwalSen = Math.round(Number(r.saldo_awal_sen) || 0);
  const masukNonTrf = stats ? stats.masukNonTrf : 0;
  const keluarNonTrf = stats ? stats.keluarNonTrf : 0;
  const masukAll = stats ? stats.masukAll : 0;
  const keluarAll = stats ? stats.keluarAll : 0;
  const saldoSen = saldoAwalSen + masukAll - keluarAll;
  return {
    id,
    nama: String(r.nama || ''),
    jenis: String(r.jenis || 'kas'),
    saldo_awal_sen: saldoAwalSen,
    saldo_awal: saldoAwalSen / 100,
    total_masuk_sen: masukNonTrf,
    total_masuk: masukNonTrf / 100,
    total_keluar_sen: keluarNonTrf,
    total_keluar: keluarNonTrf / 100,
    saldo_sen: saldoSen,
    saldo: saldoSen / 100,
    is_default: Number(r.is_default) === 1 ? 1 : 0,
    aktif: Number(r.aktif) === 0 ? 0 : 1,
    catatan: String(r.catatan || ''),
    created_at: r.created_at || '',
    updated_at: r.updated_at || '',
  };
}

function formatMutasiRow(r, akunNameMap = null, saldoBerjalanSen = null) {
  if (!r) return null;
  const jumlahSen = Math.round(Number(r.jumlah_sen) || 0);
  const akunId = String(r.akun_id || '');
  const jenis = String(r.jenis || 'penjualan');
  return {
    id: String(r.id || ''),
    akun_id: akunId,
    akun_nama: (akunNameMap && akunNameMap.get(akunId)) || '',
    tanggal: String(r.tanggal || ''),
    arah: String(r.arah || 'masuk'),
    jumlah_sen: jumlahSen,
    jumlah: jumlahSen / 100,
    jenis,
    ref_jenis: String(r.ref_jenis || ''),
    ref_id: String(r.ref_id || ''),
    transfer_grup_id: String(r.transfer_grup_id || ''),
    keterangan: String(r.keterangan || ''),
    status: String(r.status || 'aktif') === 'batal' ? 'batal' : 'aktif',
    alasan_batal: String(r.alasan_batal || ''),
    dibatalkan_oleh: String(r.dibatalkan_oleh || ''),
    dibatalkan_at: String(r.dibatalkan_at || ''),
    oleh_nama: String(r.oleh_nama || ''),
    mata_uang: String(r.mata_uang || ''),
    bisa_edit: false,
    bisa_batal_langsung: jenis === 'transfer' && String(r.status || 'aktif') === 'aktif',
    saldo_berjalan_sen: saldoBerjalanSen,
    saldo_berjalan: saldoBerjalanSen !== null ? saldoBerjalanSen / 100 : null,
    created_at: r.created_at || '',
  };
}

async function handleAkunList(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const includeNonaktif = body?.include_nonaktif !== false;
  const sql = includeNonaktif
    ? 'SELECT * FROM akun_uang WHERE kedai = ? ORDER BY aktif DESC, jenis ASC, is_default DESC, LOWER(nama) ASC'
    : 'SELECT * FROM akun_uang WHERE kedai = ? AND aktif = 1 ORDER BY jenis ASC, is_default DESC, LOWER(nama) ASC';
  const [akunRows, aggRows] = await Promise.all([
    d1All(env, 'akun_uang', sql, [auth.kode]),
    d1All(
      env,
      'akun_mutasi',
      `SELECT akun_id,
              SUM(CASE WHEN arah = 'masuk' THEN jumlah_sen ELSE 0 END) AS masuk_all,
              SUM(CASE WHEN arah = 'keluar' THEN jumlah_sen ELSE 0 END) AS keluar_all,
              SUM(CASE WHEN arah = 'masuk' AND jenis != 'transfer' THEN jumlah_sen ELSE 0 END) AS masuk_non_trf,
              SUM(CASE WHEN arah = 'keluar' AND jenis != 'transfer' THEN jumlah_sen ELSE 0 END) AS keluar_non_trf
       FROM akun_mutasi
       WHERE kedai = ? AND status = 'aktif'
       GROUP BY akun_id`,
      [auth.kode]
    ),
  ]);

  const statsMap = new Map();
  for (const a of aggRows) {
    statsMap.set(String(a.akun_id || ''), {
      masukAll: Math.round(Number(a.masuk_all) || 0),
      keluarAll: Math.round(Number(a.keluar_all) || 0),
      masukNonTrf: Math.round(Number(a.masuk_non_trf) || 0),
      keluarNonTrf: Math.round(Number(a.keluar_non_trf) || 0),
    });
  }

  let totalSaldoSen = 0;
  let totalPemasukanSen = 0;
  let totalPengeluaranSen = 0;
  const rows = akunRows.map((r) => {
    const f = formatAkunRow(r, statsMap.get(String(r.id || '')) || null);
    totalSaldoSen += f.saldo_sen;
    totalPemasukanSen += f.total_masuk_sen;
    totalPengeluaranSen += f.total_keluar_sen;
    return f;
  });

  return {
    ok: true,
    status: 200,
    rows,
    summary: {
      total_saldo_sen: totalSaldoSen,
      total_saldo: totalSaldoSen / 100,
      total_pemasukan_sen: totalPemasukanSen,
      total_pemasukan: totalPemasukanSen / 100,
      total_pengeluaran_sen: totalPengeluaranSen,
      total_pengeluaran: totalPengeluaranSen / 100,
    },
  };
}

async function handleAkunSave(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const akunId = String(body?.akun_id || body?.id || '').trim();
  const nama = String(body?.nama || '').trim().slice(0, 80);
  const jenis = normalizeAkunJenis(body?.jenis);
  const catatan = String(body?.catatan || '').trim().slice(0, 200);
  const rawSaldoAwal = body?.saldo_awal;
  const hasSaldoAwal = rawSaldoAwal !== undefined && rawSaldoAwal !== null && String(rawSaldoAwal).trim() !== '';
  const saldoAwalSen = hasSaldoAwal ? Math.round(Number(rawSaldoAwal) * 100) : 0;

  if (!nama) return { ok: false, status: 400, error: 'Nama akun wajib diisi.' };
  if (hasSaldoAwal && !Number.isFinite(saldoAwalSen)) {
    return { ok: false, status: 400, error: 'Saldo awal tidak valid.' };
  }

  const now = new Date().toISOString();
  const wantDefault = body?.is_default === true || Number(body?.is_default) === 1;

  if (akunId) {
    const check = await validateAkunForShop(env, auth.kode, akunId, { requireAktif: false });
    if (!check.ok) return check;
    const existing = check.row;
    const effJenis = jenis || String(existing.jenis || 'kas');
    const effSaldoAwalSen = hasSaldoAwal ? saldoAwalSen : Math.round(Number(existing.saldo_awal_sen) || 0);
    const stmts = [];
    if (wantDefault) {
      stmts.push(
        env.DB.prepare('UPDATE akun_uang SET is_default = 0, updated_at = ? WHERE kedai = ? AND jenis = ? AND id != ?')
          .bind(now, auth.kode, effJenis, akunId)
      );
    }
    const nextDefault = wantDefault ? 1 : (Number(existing.is_default) === 1 ? 1 : 0);
    stmts.push(
      env.DB.prepare(
        'UPDATE akun_uang SET nama = ?, jenis = ?, saldo_awal_sen = ?, is_default = ?, catatan = ?, updated_at = ? WHERE id = ? AND kedai = ?'
      ).bind(nama, effJenis, effSaldoAwalSen, nextDefault, catatan, now, akunId, auth.kode)
    );
    await env.DB.batch(stmts);
    const updated = await getD1RowById(env, 'akun_uang', akunId);
    return { ok: true, status: 200, row: formatAkunRow(updated) };
  }

  if (!VALID_AKUN_JENIS.has(jenis)) {
    return { ok: false, status: 400, error: 'Jenis akun tidak valid (pilih kas, bank, atau ewallet).' };
  }
  const newId = makeRowIdSafe(body?.rowId);
  const stmts = [];
  if (wantDefault) {
    stmts.push(
      env.DB.prepare('UPDATE akun_uang SET is_default = 0, updated_at = ? WHERE kedai = ? AND jenis = ?')
        .bind(now, auth.kode, jenis)
    );
  }
  stmts.push(
    env.DB.prepare(
      'INSERT INTO akun_uang (id, kedai, nama, jenis, saldo_awal_sen, is_default, aktif, catatan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)'
    ).bind(newId, auth.kode, nama, jenis, saldoAwalSen, wantDefault ? 1 : 0, catatan, now, now)
  );
  await env.DB.batch(stmts);
  const created = await getD1RowById(env, 'akun_uang', newId);
  return { ok: true, status: 200, row: formatAkunRow(created) };
}

async function handleAkunToggle(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const akunId = String(body?.akun_id || body?.id || '').trim();
  const check = await validateAkunForShop(env, auth.kode, akunId, { requireAktif: false });
  if (!check.ok) return check;
  const existing = check.row;
  const nextAktif = body?.aktif === undefined
    ? (Number(existing.aktif) === 0 ? 1 : 0)
    : (Number(body.aktif) === 1 || body.aktif === true ? 1 : 0);

  if (nextAktif === 0) {
    const activeSameType = await d1All(
      env,
      'akun_uang',
      'SELECT id FROM akun_uang WHERE kedai = ? AND jenis = ? AND aktif = 1 AND id != ?',
      [auth.kode, String(existing.jenis || 'kas'), akunId]
    );
    if (!activeSameType.length) {
      return { ok: false, status: 400, error: 'Minimal 1 akun aktif harus tersedia untuk setiap jenis akun.' };
    }
  }
  const now = new Date().toISOString();
  await env.DB.prepare('UPDATE akun_uang SET aktif = ?, updated_at = ? WHERE id = ? AND kedai = ?')
    .bind(nextAktif, now, akunId, auth.kode).run();
  const updated = await getD1RowById(env, 'akun_uang', akunId);
  return { ok: true, status: 200, row: formatAkunRow(updated) };
}

async function handleAkunMutasiList(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const akunId = String(body?.akun_id || '').trim();
  const check = await validateAkunForShop(env, auth.kode, akunId, { requireAktif: false });
  if (!check.ok) return check;
  const akun = check.row;

  const dari = String(body?.dari || '').trim();
  const sampai = String(body?.sampai || '').trim();
  const jenisFilter = String(body?.jenis || '').trim().toLowerCase();
  const rawBatas = Number(body?.batas);
  const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(500, Math.floor(rawBatas)) : 200;

  const allAkuns = await d1All(env, 'akun_uang', 'SELECT id, nama FROM akun_uang WHERE kedai = ?', [auth.kode]);
  const akunNameMap = new Map(allAkuns.map((a) => [String(a.id || ''), String(a.nama || '')]));

  // Fetch all mutations for this account in chronological order to compute exact running balance
  const allRows = await d1All(
    env,
    'akun_mutasi',
    'SELECT * FROM akun_mutasi WHERE kedai = ? AND akun_id = ? ORDER BY tanggal ASC, created_at ASC, rowid ASC',
    [auth.kode, akunId]
  );

  const saldoAwalSen = Math.round(Number(akun.saldo_awal_sen) || 0);
  let running = saldoAwalSen;
  let saldoSebelumSen = saldoAwalSen;
  let sawInRange = false;
  let totalMasukSen = 0;
  let totalKeluarSen = 0;
  let totalTransferMasukSen = 0;
  let totalTransferKeluarSen = 0;
  const filtered = [];

  for (const r of allRows) {
    const tgl = String(r.tanggal || '');
    const isAktif = String(r.status || 'aktif') !== 'batal';
    const amt = Math.round(Number(r.jumlah_sen) || 0);
    const isMasuk = String(r.arah || 'masuk') === 'masuk';
    const isTrf = String(r.jenis || '') === 'transfer';

    if (dari && isValidYmd(dari) && tgl < dari) {
      if (isAktif) running += (isMasuk ? amt : -amt);
      saldoSebelumSen = running;
      continue;
    }

    if (!sawInRange) {
      saldoSebelumSen = running;
      sawInRange = true;
    }

    const inEndRange = !(sampai && isValidYmd(sampai) && tgl > sampai);
    if (isAktif) {
      running += (isMasuk ? amt : -amt);
      if (inEndRange) {
        if (isTrf) {
          if (isMasuk) totalTransferMasukSen += amt;
          else totalTransferKeluarSen += amt;
        } else {
          if (isMasuk) totalMasukSen += amt;
          else totalKeluarSen += amt;
        }
      }
    }

    if (inEndRange && (!jenisFilter || String(r.jenis || '') === jenisFilter)) {
      filtered.push(formatMutasiRow(r, akunNameMap, running));
    }
  }

  const sliced = filtered.length > batas ? filtered.slice(filtered.length - batas) : filtered;
  return {
    ok: true,
    status: 200,
    akun: formatAkunRow(akun),
    summary: {
      saldo_awal_sen: saldoAwalSen,
      saldo_awal: saldoAwalSen / 100,
      saldo_sebelum_sen: saldoSebelumSen,
      saldo_sebelum: saldoSebelumSen / 100,
      total_masuk_sen: totalMasukSen,
      total_masuk: totalMasukSen / 100,
      total_keluar_sen: totalKeluarSen,
      total_keluar: totalKeluarSen / 100,
      total_transfer_masuk_sen: totalTransferMasukSen,
      total_transfer_masuk: totalTransferMasukSen / 100,
      total_transfer_keluar_sen: totalTransferKeluarSen,
      total_transfer_keluar: totalTransferKeluarSen / 100,
      saldo_akhir_sen: running,
      saldo_akhir: running / 100,
    },
    rows: sliced.reverse(),
  };
}

async function handleAkunTransfer(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const dariAkunId = String(body?.dari_akun_id || '').trim();
  const keAkunId = String(body?.ke_akun_id || '').trim();
  if (!dariAkunId || !keAkunId) {
    return { ok: false, status: 400, error: 'Akun asal dan akun tujuan wajib dipilih.' };
  }
  if (dariAkunId === keAkunId) {
    return { ok: false, status: 400, error: 'Akun asal dan akun tujuan tidak boleh sama.' };
  }
  const [chkDari, chkKe] = await Promise.all([
    validateAkunForShop(env, auth.kode, dariAkunId, { requireAktif: true }),
    validateAkunForShop(env, auth.kode, keAkunId, { requireAktif: true }),
  ]);
  if (!chkDari.ok) return chkDari;
  if (!chkKe.ok) return chkKe;

  const rawJumlah = Number(body?.jumlah);
  if (body?.jumlah === undefined || body?.jumlah === null || String(body.jumlah).trim() === '' || !Number.isFinite(rawJumlah) || rawJumlah <= 0) {
    return { ok: false, status: 400, error: 'Jumlah transfer harus lebih dari 0.' };
  }
  const jumlahSen = Math.round(rawJumlah * 100);
  if (jumlahSen <= 0) return { ok: false, status: 400, error: 'Jumlah transfer harus lebih dari 0.' };

  const tz = await getShopTimezone(env, auth.kode);
  const shopCurrency = await getShopCurrency(env, auth.kode);
  const tanggalRaw = String(body?.tanggal || '').trim();
  const tanggal = tanggalRaw ? tanggalRaw : formatYmdInTz(new Date(), tz);
  if (!isValidYmd(tanggal)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  const catatan = String(body?.catatan || '').trim().slice(0, 180);
  const grupId = makeRowIdSafe();
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const dariNama = String(chkDari.row.nama || '');
  const keNama = String(chkKe.row.nama || '');

  const ketOut = `Transfer ke ${keNama}${catatan ? ' - ' + catatan : ''}`.slice(0, 250);
  const ketIn = `Transfer dari ${dariNama}${catatan ? ' - ' + catatan : ''}`.slice(0, 250);

  await env.DB.batch([
    prepareMutasiInsert(env, {
      kedai: auth.kode,
      akunId: dariAkunId,
      tanggal,
      arah: 'keluar',
      jumlahSen,
      jenis: 'transfer',
      refJenis: 'transfer',
      refId: grupId,
      mutasiKey: `transfer:${grupId}:keluar`,
      transferGrupId: grupId,
      keterangan: ketOut,
      olehNama: actor.oleh_nama,
      mataUang: shopCurrency,
      now,
    }),
    prepareMutasiInsert(env, {
      kedai: auth.kode,
      akunId: keAkunId,
      tanggal,
      arah: 'masuk',
      jumlahSen,
      jenis: 'transfer',
      refJenis: 'transfer',
      refId: grupId,
      mutasiKey: `transfer:${grupId}:masuk`,
      transferGrupId: grupId,
      keterangan: ketIn,
      olehNama: actor.oleh_nama,
      mataUang: shopCurrency,
      now,
    }),
  ]);

  return {
    ok: true,
    status: 200,
    transfer_grup_id: grupId,
    jumlah_sen: jumlahSen,
    jumlah: jumlahSen / 100,
    dari_akun_id: dariAkunId,
    ke_akun_id: keAkunId,
    tanggal,
  };
}

async function handleAkunTransferBatal(env, auth, body = {}) {
  await ensureDefaultAkunUang(env, auth.kode);
  const grupId = String(body?.transfer_grup_id || body?.id || '').trim();
  const alasan = String(body?.alasan || body?.alasan_batal || '').trim().slice(0, 200);
  if (!grupId) return { ok: false, status: 400, error: 'transfer_grup_id wajib diisi.' };
  if (!alasan) return { ok: false, status: 400, error: 'Alasan pembatalan wajib diisi.' };

  const legs = await d1All(
    env,
    'akun_mutasi',
    "SELECT id, status, jenis FROM akun_mutasi WHERE kedai = ? AND transfer_grup_id = ? AND jenis = 'transfer'",
    [auth.kode, grupId]
  );
  if (!legs.length) return { ok: false, status: 404, error: 'Data transfer tidak ditemukan.' };
  const hasActive = legs.some((l) => String(l.status || 'aktif') === 'aktif');
  if (!hasActive) return { ok: false, status: 409, error: 'Transfer ini sudah dibatalkan.' };

  const actor = getActorFromAuth(auth, 'BOS');
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE akun_mutasi
     SET status = 'batal', alasan_batal = ?, dibatalkan_oleh = ?, dibatalkan_at = ?, updated_at = ?
     WHERE kedai = ? AND transfer_grup_id = ? AND jenis = 'transfer' AND status = 'aktif'`
  ).bind(alasan, actor.oleh_nama, now, now, auth.kode, grupId).run();

  return { ok: true, status: 200, transfer_grup_id: grupId };
}

function handleAkunMutasiEditBlocked() {
  return {
    ok: false,
    status: 403,
    error: 'Mutasi otomatis tidak bisa diedit. Batalkan lewat transaksi sumbernya.',
  };
}

export {
  ensureAkunTables,
  ensureDefaultAkunUang,
  metodeKeJenisAkun,
  resolveDefaultAkunId,
  validateAkunForShop,
  prepareMutasiInsert,
  prepareMutasiCancelByRef,
  buildOrderSaleMutasiStmts,
  handleAkunList,
  handleAkunSave,
  handleAkunToggle,
  handleAkunMutasiList,
  handleAkunTransfer,
  handleAkunTransferBatal,
  handleAkunMutasiEditBlocked,
};
