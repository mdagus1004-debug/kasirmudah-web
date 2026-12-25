// worker/keuangan.mjs - Per-transaction expenses, custom categories, Profit & Loss, and Cash Flow reports
import { makeRowIdSafe, formatYmdInTz, localWallTimeToUtcIso, roundQty } from './helpers.mjs';
import { d1All, d1First, getD1RowById } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';
import { getShopTimezone, getShopCurrency } from './toko.mjs';
import { requireAddonFeature } from './lisensi.mjs';
import { ensurePaketEColumns, normalisasiAlasanKurangBahan, normalisasiAlasanOpnameKurang } from './stok.mjs';
import {
  ensureAkunTables,
  ensureDefaultAkunUang,
  validateAkunForShop,
  prepareMutasiInsert,
  prepareMutasiCancelByRef,
} from './akun.mjs';

const _keuanganTablesReady = new WeakSet();
const _defaultKatSeeded = new WeakMap();

const DEFAULT_BIAYA_KATEGORI = [
  { kode: 'gaji', nama: 'Gaji' },
  { kode: 'sewa', nama: 'Sewa' },
  { kode: 'listrik', nama: 'Listrik' },
  { kode: 'air', nama: 'Air' },
  { kode: 'gas', nama: 'Gas' },
  { kode: 'transport', nama: 'Transport' },
  { kode: 'lain', nama: 'Lain' },
];

function isValidYmd(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || '').trim());
}

function slugifyKategori(nama) {
  const base = String(nama || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || 'kat';
}

async function ensureKeuanganTables(env) {
  if (!env || !env.DB) return;
  if (_keuanganTablesReady.has(env.DB)) return;
  await ensureAkunTables(env);
  const ddl = [
    `CREATE TABLE IF NOT EXISTS biaya_kategori (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      kode TEXT NOT NULL,
      nama TEXT NOT NULL,
      is_bawaan INTEGER NOT NULL DEFAULT 0,
      aktif INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(kedai, kode)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_biaya_kategori_kedai ON biaya_kategori (kedai, aktif, is_bawaan)`,
    `CREATE TABLE IF NOT EXISTS biaya (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      kategori_kode TEXT NOT NULL,
      kategori_nama TEXT NOT NULL DEFAULT '',
      jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
      akun_id TEXT NOT NULL,
      catatan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
      alasan_batal TEXT NOT NULL DEFAULT '',
      dibatalkan_oleh TEXT NOT NULL DEFAULT '',
      dibatalkan_at TEXT NOT NULL DEFAULT '',
      oleh_nama TEXT NOT NULL DEFAULT '',
      mata_uang TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_biaya_kedai_tgl ON biaya (kedai, tanggal, status)`,
    `CREATE INDEX IF NOT EXISTS idx_biaya_kedai_kat ON biaya (kedai, kategori_kode, status)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }
  try {
    const info = await env.DB.prepare('PRAGMA table_info(biaya)').all();
    const have = new Set(((info && info.results) || []).map((c) => String(c.name || '').toLowerCase()));
    if (have.size && !have.has('mata_uang')) {
      await env.DB.prepare("ALTER TABLE biaya ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''").run();
    }
  } catch (e) {
    if (!/duplicate column/i.test(String((e && e.message) || e))) { /* ignore missing table */ }
  }
  await ensurePaketEColumns(env);
  _keuanganTablesReady.add(env.DB);
}

async function ensureDefaultBiayaKategori(env, kedai) {
  if (!env || !env.DB || !kedai) return;
  await ensureKeuanganTables(env);
  const cleanKode = String(kedai).trim().toUpperCase();
  if (!cleanKode) return;

  let seededSet = _defaultKatSeeded.get(env.DB);
  if (!seededSet) {
    seededSet = new Set();
    _defaultKatSeeded.set(env.DB, seededSet);
  }
  if (seededSet.has(cleanKode)) return;

  const now = new Date().toISOString();
  const stmts = DEFAULT_BIAYA_KATEGORI.map((cat) => {
    const id = `bkat_def_${cleanKode}_${cat.kode}`;
    return env.DB.prepare(
      'INSERT OR IGNORE INTO biaya_kategori (id, kedai, kode, nama, is_bawaan, aktif, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, ?, ?)'
    ).bind(id, cleanKode, cat.kode, cat.nama, now, now);
  });
  await env.DB.batch(stmts);
  seededSet.add(cleanKode);
}

function formatKategoriRow(r) {
  if (!r) return null;
  return {
    id: String(r.id || ''),
    kode: String(r.kode || ''),
    nama: String(r.nama || ''),
    is_bawaan: Number(r.is_bawaan) === 1 ? 1 : 0,
    aktif: Number(r.aktif) === 0 ? 0 : 1,
    created_at: r.created_at || '',
    updated_at: r.updated_at || '',
  };
}

function formatBiayaRow(r, akunNameMap = null, katNameMap = null) {
  if (!r) return null;
  const jumlahSen = Math.round(Number(r.jumlah_sen) || 0);
  const akunId = String(r.akun_id || '');
  const katKode = String(r.kategori_kode || '');
  return {
    id: String(r.id || ''),
    tanggal: String(r.tanggal || ''),
    kategori_kode: katKode,
    kategori_nama: String(r.kategori_nama || (katNameMap && katNameMap.get(katKode)) || katKode),
    jumlah_sen: jumlahSen,
    jumlah: jumlahSen / 100,
    akun_id: akunId,
    akun_nama: (akunNameMap && akunNameMap.get(akunId)) || '',
    catatan: String(r.catatan || ''),
    status: String(r.status || 'aktif') === 'batal' ? 'batal' : 'aktif',
    alasan_batal: String(r.alasan_batal || ''),
    dibatalkan_oleh: String(r.dibatalkan_oleh || ''),
    dibatalkan_at: String(r.dibatalkan_at || ''),
    oleh_nama: String(r.oleh_nama || ''),
    mata_uang: String(r.mata_uang || ''),
    created_at: r.created_at || '',
    updated_at: r.updated_at || '',
  };
}

async function resolveDateRange(env, kedai, body = {}) {
  const tz = await getShopTimezone(env, kedai);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const rawDari = String(body?.dari || body?.tanggal || '').trim();
  const rawSampai = String(body?.sampai || body?.tanggal || '').trim();
  const dari = rawDari || todayYmd;
  const sampai = rawSampai || dari;
  if (!isValidYmd(dari) || !isValidYmd(sampai)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  if (dari > sampai) {
    return { ok: false, status: 400, error: 'Tanggal Dari tidak boleh lebih besar dari Sampai.' };
  }
  return { ok: true, tz, todayYmd, dari, sampai };
}

async function handleBiayaKategoriList(env, auth, body = {}) {
  await ensureDefaultBiayaKategori(env, auth.kode);
  const includeNonaktif = body?.include_nonaktif !== false;
  const sql = includeNonaktif
    ? 'SELECT * FROM biaya_kategori WHERE kedai = ? ORDER BY is_bawaan DESC, aktif DESC, LOWER(nama) ASC'
    : 'SELECT * FROM biaya_kategori WHERE kedai = ? AND aktif = 1 ORDER BY is_bawaan DESC, LOWER(nama) ASC';
  const rows = await d1All(env, 'biaya_kategori', sql, [auth.kode]);
  return { ok: true, status: 200, rows: rows.map(formatKategoriRow) };
}

async function handleBiayaKategoriSave(env, auth, body = {}) {
  await ensureDefaultBiayaKategori(env, auth.kode);
  const katId = String(body?.id || body?.kategori_id || '').trim();
  const nama = String(body?.nama || '').trim().slice(0, 60);
  if (!nama) {
    return { ok: false, status: 400, error: 'Nama kategori biaya wajib diisi.' };
  }
  const now = new Date().toISOString();

  if (katId) {
    const existing = await getD1RowById(env, 'biaya_kategori', katId);
    if (!existing) return { ok: false, status: 404, error: 'Kategori biaya tidak ditemukan.' };
    if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
      return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
    }
    const dup = await d1First(
      env,
      'biaya_kategori',
      'SELECT id FROM biaya_kategori WHERE kedai = ? AND LOWER(TRIM(nama)) = ? AND id != ? LIMIT 1',
      [auth.kode, nama.toLowerCase(), katId]
    );
    if (dup) return { ok: false, status: 409, error: 'Kategori biaya sudah ada.' };
    await env.DB.prepare('UPDATE biaya_kategori SET nama = ?, updated_at = ? WHERE id = ? AND kedai = ?')
      .bind(nama, now, katId, auth.kode).run();
    const updated = await getD1RowById(env, 'biaya_kategori', katId);
    return { ok: true, status: 200, row: formatKategoriRow(updated) };
  }

  const dup = await d1First(
    env,
    'biaya_kategori',
    'SELECT id FROM biaya_kategori WHERE kedai = ? AND LOWER(TRIM(nama)) = ? LIMIT 1',
    [auth.kode, nama.toLowerCase()]
  );
  if (dup) return { ok: false, status: 409, error: 'Kategori biaya sudah ada.' };

  let kode = slugifyKategori(body?.kode || nama);
  const dupKode = await d1First(
    env,
    'biaya_kategori',
    'SELECT id FROM biaya_kategori WHERE kedai = ? AND kode = ? LIMIT 1',
    [auth.kode, kode]
  );
  if (dupKode) {
    const suffix = makeRowIdSafe().slice(-5).toLowerCase();
    kode = `${kode}_${suffix}`.slice(0, 48);
  }

  const newId = makeRowIdSafe(body?.rowId);
  await env.DB.prepare(
    'INSERT INTO biaya_kategori (id, kedai, kode, nama, is_bawaan, aktif, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 1, ?, ?)'
  ).bind(newId, auth.kode, kode, nama, now, now).run();
  const created = await getD1RowById(env, 'biaya_kategori', newId);
  return { ok: true, status: 200, row: formatKategoriRow(created) };
}

async function handleBiayaList(env, auth, body = {}) {
  await ensureDefaultBiayaKategori(env, auth.kode);
  await ensureDefaultAkunUang(env, auth.kode);

  const range = await resolveDateRange(env, auth.kode, body);
  if (!range.ok) return range;

  const where = ['kedai = ?', 'tanggal >= ?', 'tanggal <= ?'];
  const params = [auth.kode, range.dari, range.sampai];

  const katFilter = String(body?.kategori_kode || '').trim().toLowerCase();
  if (katFilter) {
    where.push('kategori_kode = ?');
    params.push(katFilter);
  }
  const statusFilter = String(body?.status || '').trim().toLowerCase();
  if (statusFilter === 'aktif' || statusFilter === 'batal') {
    where.push('status = ?');
    params.push(statusFilter);
  }

  const [rowsRaw, akunRows, katRows] = await Promise.all([
    d1All(
      env,
      'biaya',
      `SELECT * FROM biaya WHERE ${where.join(' AND ')} ORDER BY tanggal DESC, created_at DESC, rowid DESC LIMIT 500`,
      params
    ),
    d1All(env, 'akun_uang', 'SELECT id, nama FROM akun_uang WHERE kedai = ?', [auth.kode]),
    d1All(env, 'biaya_kategori', 'SELECT kode, nama FROM biaya_kategori WHERE kedai = ?', [auth.kode]),
  ]);

  const akunNameMap = new Map(akunRows.map((a) => [String(a.id || ''), String(a.nama || '')]));
  const katNameMap = new Map(katRows.map((k) => [String(k.kode || ''), String(k.nama || '')]));

  let totalSen = 0;
  let aktifCount = 0;
  const perKatMap = new Map();
  const rows = rowsRaw.map((r) => {
    const f = formatBiayaRow(r, akunNameMap, katNameMap);
    if (f.status === 'aktif') {
      totalSen += f.jumlah_sen;
      aktifCount += 1;
      const cur = perKatMap.get(f.kategori_kode) || {
        kode: f.kategori_kode,
        nama: f.kategori_nama,
        total_sen: 0,
        jumlah_transaksi: 0,
      };
      cur.total_sen += f.jumlah_sen;
      cur.jumlah_transaksi += 1;
      perKatMap.set(f.kategori_kode, cur);
    }
    return f;
  });

  const perKategori = Array.from(perKatMap.values())
    .sort((a, b) => b.total_sen - a.total_sen || a.nama.localeCompare(b.nama))
    .map((k) => ({ ...k, total: k.total_sen / 100 }));

  return {
    ok: true,
    status: 200,
    dari: range.dari,
    sampai: range.sampai,
    rows,
    summary: {
      total_sen: totalSen,
      total: totalSen / 100,
      jumlah_transaksi: aktifCount,
      per_kategori: perKategori,
    },
  };
}

async function handleBiayaSimpan(env, auth, body = {}) {
  await ensureDefaultBiayaKategori(env, auth.kode);
  await ensureDefaultAkunUang(env, auth.kode);

  const tz = await getShopTimezone(env, auth.kode);
  const tanggalRaw = String(body?.tanggal || '').trim();
  const tanggal = tanggalRaw || formatYmdInTz(new Date(), tz);
  if (!isValidYmd(tanggal)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }

  const katKodeRaw = String(body?.kategori_kode || body?.kategori || '').trim().toLowerCase();
  if (!katKodeRaw) {
    return { ok: false, status: 400, error: 'Kategori biaya wajib dipilih.' };
  }
  const katRow = await d1First(
    env,
    'biaya_kategori',
    'SELECT * FROM biaya_kategori WHERE kedai = ? AND kode = ? AND aktif = 1 LIMIT 1',
    [auth.kode, katKodeRaw]
  );
  if (!katRow) {
    return { ok: false, status: 404, error: 'Kategori biaya tidak ditemukan.' };
  }

  const rawJumlah = Number(body?.jumlah);
  if (body?.jumlah === undefined || body?.jumlah === null || String(body.jumlah).trim() === '' || !Number.isFinite(rawJumlah) || rawJumlah <= 0) {
    return { ok: false, status: 400, error: 'Jumlah biaya harus lebih dari 0.' };
  }
  const jumlahSen = Math.round(rawJumlah * 100);
  if (jumlahSen <= 0) {
    return { ok: false, status: 400, error: 'Jumlah biaya harus lebih dari 0.' };
  }

  const akunId = String(body?.akun_id || '').trim();
  const akChk = await validateAkunForShop(env, auth.kode, akunId, { requireAktif: true });
  if (!akChk.ok) return akChk;

  const catatan = String(body?.catatan || '').trim().slice(0, 250);
  const biayaId = makeRowIdSafe(body?.rowId);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const shopCurrency = await getShopCurrency(env, auth.kode);
  const katNama = String(katRow.nama || katKodeRaw);
  const keteranganMut = `Biaya ${katNama}${catatan ? ' - ' + catatan : ''}`.slice(0, 250);

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO biaya (id, kedai, tanggal, kategori_kode, kategori_nama, jumlah_sen, akun_id, catatan, status, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', '', '', '', ?, ?, ?, ?)`
    ).bind(
      biayaId,
      auth.kode,
      tanggal,
      String(katRow.kode),
      katNama,
      jumlahSen,
      String(akChk.row.id),
      catatan,
      actor.oleh_nama,
      shopCurrency,
      now,
      now
    ),
    prepareMutasiInsert(env, {
      kedai: auth.kode,
      akunId: String(akChk.row.id),
      tanggal,
      arah: 'keluar',
      jumlahSen,
      jenis: 'biaya',
      refJenis: 'biaya',
      refId: biayaId,
      mutasiKey: `biaya:${biayaId}`,
      keterangan: keteranganMut,
      olehNama: actor.oleh_nama,
      mataUang: shopCurrency,
      now,
    }),
  ]);

  const saved = await getD1RowById(env, 'biaya', biayaId);
  const akunNameMap = new Map([[String(akChk.row.id), String(akChk.row.nama || '')]]);
  return {
    ok: true,
    status: 200,
    row: formatBiayaRow(saved, akunNameMap),
  };
}

async function handleBiayaBatal(env, auth, body = {}) {
  await ensureKeuanganTables(env);
  const biayaId = String(body?.biaya_id || body?.id || '').trim();
  const alasan = String(body?.alasan || body?.alasan_batal || '').trim().slice(0, 200);
  if (!biayaId) return { ok: false, status: 400, error: 'biaya_id wajib diisi.' };
  if (!alasan) return { ok: false, status: 400, error: 'Alasan pembatalan wajib diisi.' };

  const existing = await getD1RowById(env, 'biaya', biayaId);
  if (!existing) return { ok: false, status: 404, error: 'Catatan biaya tidak ditemukan.' };
  if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (String(existing.status || 'aktif') === 'batal') {
    return { ok: false, status: 409, error: 'Catatan biaya ini sudah dibatalkan.' };
  }

  const actor = getActorFromAuth(auth, 'BOS');
  const now = new Date().toISOString();
  const katNama = String(existing.kategori_nama || existing.kategori_kode || 'Biaya');

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE biaya
       SET status = 'batal', alasan_batal = ?, dibatalkan_oleh = ?, dibatalkan_at = ?, updated_at = ?
       WHERE id = ? AND kedai = ? AND status = 'aktif'`
    ).bind(alasan, actor.oleh_nama, now, now, biayaId, auth.kode),
    prepareMutasiCancelByRef(env, {
      kedai: auth.kode,
      refJenis: 'biaya',
      refId: biayaId,
      alasan: `Batal biaya ${katNama}: ${alasan}`,
      oleh: actor.oleh_nama,
      now,
    }),
  ]);

  const updated = await getD1RowById(env, 'biaya', biayaId);
  const akunRow = await getD1RowById(env, 'akun_uang', String(existing.akun_id || ''));
  const akunNameMap = akunRow ? new Map([[String(akunRow.id), String(akunRow.nama || '')]]) : null;
  return {
    ok: true,
    status: 200,
    row: formatBiayaRow(updated, akunNameMap),
  };
}

async function handleLaporanLabaRugi(env, auth, body = {}) {
  const tzCheck = await getShopTimezone(env, auth.kode);
  const access = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
  if (!access.ok) return access;

  await ensureDefaultBiayaKategori(env, auth.kode);
  await ensureDefaultAkunUang(env, auth.kode);
  await ensurePaketEColumns(env);

  const range = await resolveDateRange(env, auth.kode, body);
  if (!range.ok) return range;
  const { tz, dari, sampai } = range;

  // Widen UTC bounds by +/- 24h so timezone boundary orders are never missed; exact filtering happens via formatYmdInTz
  const startUtcMs = Date.parse(localWallTimeToUtcIso(dari, 0, 0, 0, 0, tz)) - 24 * 3600000;
  const endUtcMs = Date.parse(localWallTimeToUtcIso(sampai, 23, 59, 59, 999, tz)) + 24 * 3600000;
  const queryStartIso = new Date(startUtcMs).toISOString();
  const queryEndIso = new Date(endUtcMs).toISOString();

  const [ordersRaw, menusRaw, biayaRaw, katRows, bahanRaw, rugiRaw, shopCurrency] = await Promise.all([
    d1All(
      env,
      'orders',
      `SELECT id, status, menu, menu_id, qty, total, bayar, modal_snapshot, mata_uang, created_at
       FROM orders
       WHERE kedai = ? AND status IN ('selesai', 'batal') AND created_at >= ? AND created_at <= ?`,
      [auth.kode, queryStartIso, queryEndIso]
    ),
    d1All(env, 'menus', 'SELECT id, nama, harga, modal FROM menus WHERE kedai = ?', [auth.kode]),
    d1All(
      env,
      'biaya',
      `SELECT id, tanggal, kategori_kode, kategori_nama, jumlah_sen, status, mata_uang
       FROM biaya
       WHERE kedai = ? AND status = 'aktif' AND tanggal >= ? AND tanggal <= ?`,
      [auth.kode, dari, sampai]
    ),
    d1All(env, 'biaya_kategori', 'SELECT kode, nama FROM biaya_kategori WHERE kedai = ?', [auth.kode]),
    d1All(env, 'bahan', 'SELECT id, nama, satuan FROM bahan WHERE kedai = ?', [auth.kode]).catch(() => []),
    d1All(
      env,
      'pergerakan_stok',
      `SELECT id, menu_id, bahan_id, qty, sebab, ref_jenis, nilai_uang_sen, created_at
       FROM pergerakan_stok
       WHERE kedai = ? AND ref_jenis IN ('buang_pagi', 'kurang_bahan', 'opname')
         AND nilai_uang_sen IS NOT NULL AND nilai_uang_sen > 0
         AND created_at >= ? AND created_at <= ?`,
      [auth.kode, queryStartIso, queryEndIso]
    ).catch(() => []),
    getShopCurrency(env, auth.kode),
  ]);

  const menuById = new Map();
  const menuByNama = new Map();
  for (const m of menusRaw) {
    const mid = String(m.id || '').trim();
    const mn = String(m.nama || '').trim();
    if (mid && !menuById.has(mid)) menuById.set(mid, m);
    if (mn && !menuByNama.has(mn)) menuByNama.set(mn, m);
  }
  const katNameMap = new Map(katRows.map((k) => [String(k.kode || ''), String(k.nama || '')]));

  let penjualanSen = 0;
  let modalSen = 0;
  let orderCount = 0;
  let batalCount = 0;
  let totalPorsi = 0;
  const topMenuMap = new Map();

  for (const o of ordersRaw) {
    const ts = o.created_at;
    if (!ts) continue;
    const tgl = formatYmdInTz(ts, tz);
    if (tgl < dari || tgl > sampai) continue;

    if (String(o.status || '') === 'batal') {
      batalCount += 1;
      continue;
    }
    if (String(o.status || '') !== 'selesai') continue;

    const qty = Math.max(1, Number(o.qty) || 1);
    const mRef = menuById.get(String(o.menu_id || '').trim()) || menuByNama.get(String(o.menu || '').trim()) || null;
    const rawTotal = Number(o.total);
    const orderTotal = (Number.isFinite(rawTotal) && rawTotal > 0)
      ? rawTotal
      : ((mRef ? Number(mRef.harga) || 0 : 0) * qty);

    const hasSnap = o.modal_snapshot !== null && o.modal_snapshot !== undefined && String(o.modal_snapshot).trim() !== '' && Number.isFinite(Number(o.modal_snapshot));
    const unitModal = hasSnap
      ? Number(o.modal_snapshot)
      : (mRef && Number.isFinite(Number(mRef.modal)) ? Number(mRef.modal) : 0);

    penjualanSen += Math.round(orderTotal * 100);
    modalSen += Math.round(unitModal * qty * 100);
    orderCount += 1;
    totalPorsi += qty;

    const mNama = String(o.menu || (mRef && mRef.nama) || '-').trim();
    topMenuMap.set(mNama, (topMenuMap.get(mNama) || 0) + qty);
  }

  // Only active expenses in `biaya` table are counted here.
  // Ingredient purchases (`pembelian` / `pembelian_bayar`) are strictly excluded
  // because ingredient cost is already reflected in `modal_snapshot` when menu items sell.
  let totalBiayaSen = 0;
  const biayaPerKatMap = new Map();
  for (const b of biayaRaw) {
    if (String(b.status || 'aktif') !== 'aktif') continue;
    const amtSen = Math.round(Number(b.jumlah_sen) || 0);
    if (amtSen <= 0) continue;
    totalBiayaSen += amtSen;
    const kode = String(b.kategori_kode || 'lain');
    const nama = String(b.kategori_nama || katNameMap.get(kode) || kode);
    const cur = biayaPerKatMap.get(kode) || { kode, nama, total_sen: 0, jumlah_transaksi: 0 };
    cur.total_sen += amtSen;
    cur.jumlah_transaksi += 1;
    biayaPerKatMap.set(kode, cur);
  }

  const biayaPerKategori = Array.from(biayaPerKatMap.values())
    .sort((a, b) => b.total_sen - a.total_sen || a.nama.localeCompare(b.nama))
    .map((k) => ({ ...k, total: k.total_sen / 100 }));

  const bahanById = new Map(bahanRaw.map((b) => [String(b.id || ''), b]));
  let kerugianBuangSen = 0;
  let kerugianTumpahSen = 0;
  let kerugianMakanStafSen = 0;
  let kerugianOpnameSen = 0;
  const rincianKerugian = [];

  for (const p of rugiRaw) {
    if (!p || !p.created_at) continue;
    const tgl = formatYmdInTz(p.created_at, tz);
    if (tgl < dari || tgl > sampai) continue;
    const nilaiSen = Math.round(Number(p.nilai_uang_sen) || 0);
    if (nilaiSen <= 0) continue;

    const refJenis = String(p.ref_jenis || '').trim().toLowerCase();
    let kategori = '';
    let alasan = '';
    if (refJenis === 'buang_pagi') {
      kategori = 'buang';
      alasan = 'buang_pagi';
      kerugianBuangSen += nilaiSen;
    } else if (refJenis === 'kurang_bahan') {
      const rawAlasan = normalisasiAlasanKurangBahan(String(p.sebab || '').split('•')[0]);
      if (rawAlasan === 'basi' || rawAlasan === 'rusak') {
        kategori = 'buang';
        alasan = rawAlasan;
        kerugianBuangSen += nilaiSen;
      } else if (rawAlasan === 'tumpah') {
        kategori = 'tumpah';
        alasan = 'tumpah';
        kerugianTumpahSen += nilaiSen;
      } else if (rawAlasan === 'makan staf') {
        kategori = 'makan_staf';
        alasan = 'makan staf';
        kerugianMakanStafSen += nilaiSen;
      } else {
        continue;
      }
    } else if (refJenis === 'opname') {
      // Selisih lebih (qty > 0) hanya koreksi stok, tidak pernah menambah laba.
      if (Number(p.qty) >= 0) continue;
      const rawAlasan = normalisasiAlasanOpnameKurang(String(p.sebab || '').split('•')[0]);
      if (rawAlasan === 'basi' || rawAlasan === 'rusak') {
        kategori = 'buang';
        alasan = rawAlasan;
        kerugianBuangSen += nilaiSen;
      } else if (rawAlasan === 'tumpah') {
        kategori = 'tumpah';
        alasan = 'tumpah';
        kerugianTumpahSen += nilaiSen;
      } else if (rawAlasan === 'makan staf') {
        kategori = 'makan_staf';
        alasan = 'makan staf';
        kerugianMakanStafSen += nilaiSen;
      } else if (rawAlasan === 'hilang tidak tahu') {
        kategori = 'opname_hilang';
        alasan = 'hilang tidak tahu';
        kerugianOpnameSen += nilaiSen;
      } else {
        // salah catat (dan lainnya): koreksi saja, tidak masuk kerugian.
        continue;
      }
    } else {
      continue;
    }

    const menuId = String(p.menu_id || '').trim();
    const bahanId = String(p.bahan_id || '').trim();
    const mObj = menuId ? menuById.get(menuId) : null;
    const bObj = bahanId ? bahanById.get(bahanId) : null;
    rincianKerugian.push({
      id: String(p.id || ''),
      tanggal: tgl,
      created_at: String(p.created_at || ''),
      menu_id: menuId,
      bahan_id: bahanId,
      nama: bObj ? String(bObj.nama || '') : (mObj ? String(mObj.nama || '') : '-'),
      jumlah: Math.abs(roundQty(p.qty)),
      satuan: bObj ? String(bObj.satuan || '') : '',
      nilai_sen: nilaiSen,
      nilai: nilaiSen / 100,
      alasan,
      kategori,
      sebab: String(p.sebab || ''),
    });
  }
  rincianKerugian.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const totalKerugianStokSen = kerugianBuangSen + kerugianTumpahSen + kerugianMakanStafSen + kerugianOpnameSen;

  const labaKotorSen = penjualanSen - modalSen;
  const labaBersihSen = labaKotorSen - totalBiayaSen - totalKerugianStokSen;
  const topArr = Array.from(topMenuMap.entries()).sort((a, b) => b[1] - a[1]);

  const currencySet = new Set();
  for (const o of ordersRaw) {
    if (!o || !o.created_at) continue;
    const tgl = formatYmdInTz(o.created_at, tz);
    if (tgl < dari || tgl > sampai) continue;
    if (String(o.status || '') !== 'selesai') continue;
    const cur = String(o.mata_uang || '').trim().toUpperCase() || shopCurrency;
    currencySet.add(cur);
  }
  for (const b of biayaRaw) {
    if (!b || String(b.status || 'aktif') !== 'aktif') continue;
    const cur = String(b.mata_uang || '').trim().toUpperCase() || shopCurrency;
    currencySet.add(cur);
  }
  const currencyList = Array.from(currencySet);
  const reportCurrency = currencyList.length === 1 ? currencyList[0] : (currencyList[0] || shopCurrency);

  return {
    ok: true,
    status: 200,
    dari,
    sampai,
    zona_waktu: tz,
    mata_uang: reportCurrency,
    mata_uang_list: currencyList.length ? currencyList : [shopCurrency],
    penjualan_sen: penjualanSen,
    penjualan: penjualanSen / 100,
    modal_sen: modalSen,
    modal: modalSen / 100,
    laba_kotor_sen: labaKotorSen,
    laba_kotor: labaKotorSen / 100,
    biaya_per_kategori: biayaPerKategori,
    total_biaya_sen: totalBiayaSen,
    total_biaya: totalBiayaSen / 100,
    kerugian_buang_sen: kerugianBuangSen,
    kerugian_buang: kerugianBuangSen / 100,
    kerugian_tumpah_sen: kerugianTumpahSen,
    kerugian_tumpah: kerugianTumpahSen / 100,
    kerugian_makan_staf_sen: kerugianMakanStafSen,
    kerugian_makan_staf: kerugianMakanStafSen / 100,
    kerugian_opname_sen: kerugianOpnameSen,
    kerugian_opname: kerugianOpnameSen / 100,
    total_kerugian_stok_sen: totalKerugianStokSen,
    total_kerugian_stok: totalKerugianStokSen / 100,
    rincian_kerugian: rincianKerugian,
    laba_bersih_sen: labaBersihSen,
    laba_bersih: labaBersihSen / 100,
    order_count: orderCount,
    total_porsi: totalPorsi,
    batal_count: batalCount,
    top_menu: topArr.length ? `${topArr[0][0]} (${topArr[0][1]}x)` : '-',
    pembelian_bahan_dikecualikan: true,
  };
}

async function handleLaporanArusKas(env, auth, body = {}) {
  const tzCheck = await getShopTimezone(env, auth.kode);
  const access = await requireAddonFeature(env, auth.kode, 'laporan', 'Laporan Lanjutan', tzCheck);
  if (!access.ok) return access;

  await ensureDefaultAkunUang(env, auth.kode);

  const range = await resolveDateRange(env, auth.kode, body);
  if (!range.ok) return range;
  const { tz, dari, sampai } = range;

  const [akunRows, mutRows, shopCurrency] = await Promise.all([
    d1All(env, 'akun_uang', 'SELECT * FROM akun_uang WHERE kedai = ? ORDER BY aktif DESC, jenis ASC, is_default DESC, LOWER(nama) ASC', [auth.kode]),
    d1All(
      env,
      'akun_mutasi',
      "SELECT akun_id, tanggal, arah, jumlah_sen, jenis, mata_uang FROM akun_mutasi WHERE kedai = ? AND status = 'aktif' AND tanggal <= ? ORDER BY tanggal ASC, created_at ASC, rowid ASC",
      [auth.kode, sampai]
    ),
    getShopCurrency(env, auth.kode),
  ]);

  const byAkun = new Map();
  for (const a of akunRows) {
    const id = String(a.id || '');
    byAkun.set(id, {
      akun_id: id,
      nama: String(a.nama || ''),
      jenis: String(a.jenis || 'kas'),
      aktif: Number(a.aktif) === 0 ? 0 : 1,
      saldo_awal_sen: Math.round(Number(a.saldo_awal_sen) || 0),
      uang_masuk_sen: 0,
      uang_keluar_sen: 0,
      keluar_supplier_sen: 0,
      keluar_biaya_sen: 0,
      masuk_penjualan_sen: 0,
      transfer_masuk_sen: 0,
      transfer_keluar_sen: 0,
      saldo_akhir_sen: Math.round(Number(a.saldo_awal_sen) || 0),
    });
  }

  for (const m of mutRows) {
    const akunId = String(m.akun_id || '');
    const st = byAkun.get(akunId);
    if (!st) continue;
    const tgl = String(m.tanggal || '');
    const amt = Math.round(Number(m.jumlah_sen) || 0);
    if (amt <= 0) continue;
    const arah = String(m.arah || 'masuk');
    const jenis = String(m.jenis || '');

    if (tgl < dari) {
      const delta = arah === 'masuk' ? amt : -amt;
      st.saldo_awal_sen += delta;
      st.saldo_akhir_sen += delta;
      continue;
    }

    // Within [dari, sampai]
    if (jenis === 'transfer') {
      // Transfers are strictly excluded from cash inflow/outflow totals,
      // while tracked per account so actual account balances reconcile cleanly.
      if (arah === 'masuk') {
        st.transfer_masuk_sen += amt;
        st.saldo_akhir_sen += amt;
      } else {
        st.transfer_keluar_sen += amt;
        st.saldo_akhir_sen -= amt;
      }
      continue;
    }

    if (arah === 'masuk') {
      st.uang_masuk_sen += amt;
      if (jenis === 'penjualan') st.masuk_penjualan_sen += amt;
      st.saldo_akhir_sen += amt;
    } else {
      st.uang_keluar_sen += amt;
      if (jenis === 'pembelian_lunas' || jenis === 'pembelian_bayar') st.keluar_supplier_sen += amt;
      else if (jenis === 'biaya') st.keluar_biaya_sen += amt;
      st.saldo_akhir_sen -= amt;
    }
  }

  let totalSaldoAwalSen = 0;
  let totalMasukSen = 0;
  let totalKeluarSen = 0;
  let totalKeluarSupplierSen = 0;
  let totalKeluarBiayaSen = 0;
  let totalSaldoAkhirSen = 0;

  const perAkun = Array.from(byAkun.values()).map((st) => {
    totalSaldoAwalSen += st.saldo_awal_sen;
    totalMasukSen += st.uang_masuk_sen;
    totalKeluarSen += st.uang_keluar_sen;
    totalKeluarSupplierSen += st.keluar_supplier_sen;
    totalKeluarBiayaSen += st.keluar_biaya_sen;
    totalSaldoAkhirSen += st.saldo_akhir_sen;
    return {
      akun_id: st.akun_id,
      nama: st.nama,
      jenis: st.jenis,
      aktif: st.aktif,
      saldo_awal_sen: st.saldo_awal_sen,
      saldo_awal: st.saldo_awal_sen / 100,
      uang_masuk_sen: st.uang_masuk_sen,
      uang_masuk: st.uang_masuk_sen / 100,
      uang_keluar_sen: st.uang_keluar_sen,
      uang_keluar: st.uang_keluar_sen / 100,
      masuk_penjualan_sen: st.masuk_penjualan_sen,
      masuk_penjualan: st.masuk_penjualan_sen / 100,
      keluar_supplier_sen: st.keluar_supplier_sen,
      keluar_supplier: st.keluar_supplier_sen / 100,
      keluar_biaya_sen: st.keluar_biaya_sen,
      keluar_biaya: st.keluar_biaya_sen / 100,
      transfer_masuk_sen: st.transfer_masuk_sen,
      transfer_masuk: st.transfer_masuk_sen / 100,
      transfer_keluar_sen: st.transfer_keluar_sen,
      transfer_keluar: st.transfer_keluar_sen / 100,
      saldo_akhir_sen: st.saldo_akhir_sen,
      saldo_akhir: st.saldo_akhir_sen / 100,
    };
  });

  const mutCurrencySet = new Set();
  for (const m of mutRows) {
    const tgl = String(m.tanggal || '');
    if (tgl < dari || tgl > sampai) continue;
    mutCurrencySet.add(String(m.mata_uang || '').trim().toUpperCase() || shopCurrency);
  }
  const mutCurrencyList = Array.from(mutCurrencySet);
  const reportCurrency = mutCurrencyList.length === 1 ? mutCurrencyList[0] : (mutCurrencyList[0] || shopCurrency);

  return {
    ok: true,
    status: 200,
    dari,
    sampai,
    zona_waktu: tz,
    mata_uang: reportCurrency,
    mata_uang_list: mutCurrencyList.length ? mutCurrencyList : [shopCurrency],
    transfer_dikecualikan: true,
    per_akun: perAkun,
    summary: {
      saldo_awal_sen: totalSaldoAwalSen,
      saldo_awal: totalSaldoAwalSen / 100,
      uang_masuk_sen: totalMasukSen,
      uang_masuk: totalMasukSen / 100,
      uang_keluar_sen: totalKeluarSen,
      uang_keluar: totalKeluarSen / 100,
      keluar_supplier_sen: totalKeluarSupplierSen,
      keluar_supplier: totalKeluarSupplierSen / 100,
      keluar_biaya_sen: totalKeluarBiayaSen,
      keluar_biaya: totalKeluarBiayaSen / 100,
      saldo_akhir_sen: totalSaldoAkhirSen,
      saldo_akhir: totalSaldoAkhirSen / 100,
    },
  };
}

export {
  DEFAULT_BIAYA_KATEGORI,
  ensureKeuanganTables,
  ensureDefaultBiayaKategori,
  handleBiayaKategoriList,
  handleBiayaKategoriSave,
  handleBiayaList,
  handleBiayaSimpan,
  handleBiayaBatal,
  handleLaporanLabaRugi,
  handleLaporanArusKas,
};
