// worker/pembelian.mjs - Supplier management & purchase notes with weighted-average ingredient costing and rollback
import {
  makeRowIdSafe,
  roundQty,
  parsePosReal,
  parseNonNegReal,
  formatYmdInTz,
  addDaysYmd,
} from './helpers.mjs';
import { d1All, d1First, getD1RowById } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';
import { getShopTimezone, getShopCurrency } from './toko.mjs';
import { broadcastMenuUpdates } from './menu.mjs';
import {
  isStokBahanKosong,
  parseNullableStokBahan,
  ensurePaketEColumns,
  parseOptionalAmbangMenipis,
  normalisasiSatuan,
  isSatuanKnown,
  keBasisSatuan,
  dariBasisSatuan,
  decimalToScaledBigInt,
  scaledBigIntToNumber,
  preparePergerakanStok,
  prepareLogStok,
  hitungUlangPorsiDariBahan,
} from './stok.mjs';
import {
  ensureAkunTables,
  resolveDefaultAkunId,
  validateAkunForShop,
  prepareMutasiInsert,
  prepareMutasiCancelByRef,
} from './akun.mjs';

const _pembelianTablesReady = new WeakSet();

async function ensureSupplierPembelianTables(env) {
  if (!env || !env.DB) return;
  if (_pembelianTablesReady.has(env.DB)) return;
  const ddl = [
    `CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      nama TEXT NOT NULL,
      hp TEXT NOT NULL DEFAULT '',
      alamat TEXT NOT NULL DEFAULT '',
      catatan TEXT NOT NULL DEFAULT '',
      aktif INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_suppliers_kedai_aktif ON suppliers (kedai, aktif, nama)`,
    `CREATE TABLE IF NOT EXISTS pembelian (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      nomor TEXT NOT NULL DEFAULT '',
      supplier_id TEXT NOT NULL,
      supplier_nama TEXT NOT NULL DEFAULT '',
      tanggal TEXT NOT NULL,
      total_sen INTEGER NOT NULL DEFAULT 0,
      catatan TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
      cara_bayar TEXT NOT NULL DEFAULT 'lunas',
      dibayar_sen INTEGER NOT NULL DEFAULT 0,
      sisa_sen INTEGER NOT NULL DEFAULT 0,
      status_bayar TEXT NOT NULL DEFAULT 'lunas',
      jatuh_tempo TEXT NOT NULL DEFAULT '',
      alasan_batal TEXT NOT NULL DEFAULT '',
      dibatalkan_oleh TEXT NOT NULL DEFAULT '',
      dibatalkan_at TEXT NOT NULL DEFAULT '',
      oleh_nama TEXT NOT NULL DEFAULT '',
      mata_uang TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_tanggal ON pembelian (kedai, tanggal, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_supplier ON pembelian (kedai, supplier_id)`,
    `CREATE TABLE IF NOT EXISTS pembelian_item (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      pembelian_id TEXT NOT NULL,
      bahan_id TEXT NOT NULL,
      bahan_nama TEXT NOT NULL DEFAULT '',
      satuan TEXT NOT NULL DEFAULT '',
      qty REAL NOT NULL,
      harga_satuan REAL NOT NULL,
      subtotal_sen INTEGER NOT NULL DEFAULT 0,
      stok_sebelum REAL,
      stok_sesudah REAL NOT NULL DEFAULT 0,
      harga_beli_sebelum REAL,
      harga_beli_sesudah REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_nota ON pembelian_item (kedai, pembelian_id)`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_bahan ON pembelian_item (kedai, bahan_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS pembelian_bayar (
      id TEXT PRIMARY KEY,
      kedai TEXT NOT NULL,
      pembelian_id TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      jumlah_sen INTEGER NOT NULL,
      metode TEXT NOT NULL DEFAULT 'tunai' CHECK (metode IN ('tunai', 'transfer', 'qr')),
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
    `CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_nota ON pembelian_bayar (kedai, pembelian_id, status)`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_tanggal ON pembelian_bayar (kedai, tanggal)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }
  // Ensure tahap 2 columns exist on older pembelian tables (from migration 0009)
  const colRes = await env.DB.prepare('PRAGMA table_info(pembelian)').all();
  const existingCols = new Set(((colRes && colRes.results) || []).map((c) => String(c.name || '').toLowerCase()));
  const alterDefs = [
    ['cara_bayar', "ALTER TABLE pembelian ADD COLUMN cara_bayar TEXT NOT NULL DEFAULT 'lunas'"],
    ['dibayar_sen', 'ALTER TABLE pembelian ADD COLUMN dibayar_sen INTEGER NOT NULL DEFAULT 0'],
    ['sisa_sen', 'ALTER TABLE pembelian ADD COLUMN sisa_sen INTEGER NOT NULL DEFAULT 0'],
    ['status_bayar', "ALTER TABLE pembelian ADD COLUMN status_bayar TEXT NOT NULL DEFAULT 'lunas'"],
    ['jatuh_tempo', "ALTER TABLE pembelian ADD COLUMN jatuh_tempo TEXT NOT NULL DEFAULT ''"],
    ['akun_id', "ALTER TABLE pembelian ADD COLUMN akun_id TEXT NOT NULL DEFAULT ''"],
    ['metode_bayar', "ALTER TABLE pembelian ADD COLUMN metode_bayar TEXT NOT NULL DEFAULT 'tunai'"],
    ['mata_uang', "ALTER TABLE pembelian ADD COLUMN mata_uang TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, sql] of alterDefs) {
    if (!existingCols.has(col)) {
      try { await env.DB.prepare(sql).run(); } catch (e) {
        if (!/duplicate column/i.test(String(e && e.message || e))) throw e;
      }
    }
  }
  await ensureAkunTables(env);
  await ensurePaketEColumns(env);
  try {
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_status_bayar ON pembelian (kedai, status, status_bayar, jatuh_tempo)').run();
  } catch (_) {}
  _pembelianTablesReady.add(env.DB);
}

const VALID_CARA_BAYAR = new Set(['lunas', 'hutang', 'sebagian']);
const VALID_METODE_BAYAR = new Set(['tunai', 'transfer', 'qr']);

function isValidYmd(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(str || '').trim());
}

function hasValidHarga(val) {
  if (val === null || val === undefined || String(val).trim() === '') return false;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0;
}

function normalizeNullableHarga(val) {
  return hasValidHarga(val) ? roundQty(Number(val)) : null;
}

function addQtyExact(a, b, satuan) {
  const numA = roundQty(a);
  const numB = roundQty(b);
  const sat = normalisasiSatuan(satuan);
  if (sat && isSatuanKnown(sat)) {
    const ba = keBasisSatuan(numA, sat);
    const bb = keBasisSatuan(numB, sat);
    if (ba !== null && bb !== null) return dariBasisSatuan(ba + bb, sat);
  }
  const sa = decimalToScaledBigInt(numA);
  const sb = decimalToScaledBigInt(numB);
  if (sa !== null && sb !== null) return scaledBigIntToNumber(sa + sb, 1);
  return roundQty(numA + numB);
}

function subQtyExact(a, b, satuan) {
  const numA = roundQty(a);
  const numB = roundQty(b);
  const sat = normalisasiSatuan(satuan);
  if (sat && isSatuanKnown(sat)) {
    const ba = keBasisSatuan(numA, sat);
    const bb = keBasisSatuan(numB, sat);
    if (ba !== null && bb !== null) return dariBasisSatuan(ba - bb, sat);
  }
  const sa = decimalToScaledBigInt(numA);
  const sb = decimalToScaledBigInt(numB);
  if (sa !== null && sb !== null) return scaledBigIntToNumber(sa - sb, 1);
  return roundQty(numA - numB);
}

function hitungHargaRataTertimbang(stokLama, hargaLama, qtyBaru, hargaBaru) {
  const sOld = Number(stokLama);
  const qNew = Number(qtyBaru);
  const hNew = Number(hargaBaru);
  const oldValid = hasValidHarga(hargaLama);
  if (!Number.isFinite(qNew) || qNew <= 0) return oldValid ? roundQty(Number(hargaLama)) : 0;
  if (!Number.isFinite(sOld) || sOld <= 0 || !oldValid) {
    return roundQty(hNew);
  }
  const hOld = Number(hargaLama);
  const totalQty = sOld + qNew;
  if (!Number.isFinite(totalQty) || totalQty <= 0) return roundQty(hNew);
  return roundQty(((sOld * hOld) + (qNew * hNew)) / totalQty);
}

function generateNomorPembelian(tanggalYmd, tz) {
  const datePart = String(tanggalYmd || '').replace(/-/g, '') || formatYmdInTz(new Date(), tz || 'Asia/Kuala_Lumpur').replace(/-/g, '');
  const rand = new Uint8Array(3);
  crypto.getRandomValues(rand);
  const suffix = Array.from(rand).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `PB-${datePart}-${suffix}`;
}

function formatSupplierRow(r) {
  if (!r) return null;
  const id = String(r.id || r.$id || '');
  return {
    id,
    $id: id,
    nama: String(r.nama || ''),
    hp: String(r.hp || ''),
    alamat: String(r.alamat || ''),
    catatan: String(r.catatan || ''),
    aktif: Number(r.aktif) === 0 ? 0 : 1,
    created_at: r.created_at || r.$createdAt || '',
    updated_at: r.updated_at || r.$updatedAt || '',
  };
}

function formatPembelianItemRow(r) {
  if (!r) return null;
  const id = String(r.id || r.$id || '');
  const subtotalSen = Math.round(Number(r.subtotal_sen) || 0);
  return {
    id,
    pembelian_id: String(r.pembelian_id || ''),
    bahan_id: String(r.bahan_id || ''),
    bahan_nama: String(r.bahan_nama || ''),
    satuan: String(r.satuan || ''),
    qty: roundQty(r.qty),
    harga_satuan: roundQty(r.harga_satuan),
    subtotal_sen: subtotalSen,
    subtotal: subtotalSen / 100,
    stok_sebelum: parseNullableStokBahan(r.stok_sebelum),
    stok_sesudah: roundQty(r.stok_sesudah),
    harga_beli_sebelum: normalizeNullableHarga(r.harga_beli_sebelum),
    harga_beli_sesudah: roundQty(r.harga_beli_sesudah),
    created_at: r.created_at || '',
  };
}

function formatPembelianBayarRow(r) {
  if (!r) return null;
  const id = String(r.id || r.$id || '');
  const jumlahSen = Math.round(Number(r.jumlah_sen) || 0);
  return {
    id,
    pembelian_id: String(r.pembelian_id || ''),
    tanggal: String(r.tanggal || ''),
    jumlah_sen: jumlahSen,
    jumlah: jumlahSen / 100,
    metode: String(r.metode || 'tunai'),
    akun_id: String(r.akun_id || ''),
    catatan: String(r.catatan || ''),
    status: String(r.status || 'aktif') === 'batal' ? 'batal' : 'aktif',
    alasan_batal: String(r.alasan_batal || ''),
    dibatalkan_oleh: String(r.dibatalkan_oleh || ''),
    dibatalkan_at: String(r.dibatalkan_at || ''),
    oleh_nama: String(r.oleh_nama || ''),
    mata_uang: String(r.mata_uang || ''),
    created_at: r.created_at || '',
  };
}

function computeDueFlags(status, sisaSen, jatuhTempo, todayYmd) {
  const activeUnpaid = status !== 'batal' && sisaSen > 0 && isValidYmd(jatuhTempo) && isValidYmd(todayYmd);
  if (!activeUnpaid) return { lewat_jatuh_tempo: false, jatuh_tempo_minggu_ini: false };
  const mingguAkhir = addDaysYmd(todayYmd, 7);
  return {
    lewat_jatuh_tempo: jatuhTempo < todayYmd,
    jatuh_tempo_minggu_ini: jatuhTempo >= todayYmd && jatuhTempo <= mingguAkhir,
  };
}

function formatPembelianRow(r, items = [], pembayaran = [], todayYmd = '') {
  if (!r) return null;
  const id = String(r.id || r.$id || '');
  const totalSen = Math.round(Number(r.total_sen) || 0);
  const status = String(r.status || 'aktif') === 'batal' ? 'batal' : 'aktif';
  const caraBayar = VALID_CARA_BAYAR.has(String(r.cara_bayar || '')) ? String(r.cara_bayar) : 'lunas';
  const dibayarSen = (r.dibayar_sen !== undefined && r.dibayar_sen !== null)
    ? Math.max(0, Math.round(Number(r.dibayar_sen) || 0))
    : (caraBayar === 'lunas' ? totalSen : 0);
  const sisaSen = (r.sisa_sen !== undefined && r.sisa_sen !== null)
    ? Math.max(0, Math.round(Number(r.sisa_sen) || 0))
    : Math.max(0, totalSen - dibayarSen);
  const statusBayar = sisaSen === 0 ? 'lunas' : (dibayarSen > 0 ? 'sebagian' : 'hutang');
  const jatuhTempo = String(r.jatuh_tempo || '');
  const flags = computeDueFlags(status, sisaSen, jatuhTempo, todayYmd);
  const bayarList = Array.isArray(pembayaran) ? pembayaran : [];
  const activeBayarCount = bayarList.filter((b) => b && b.status === 'aktif').length;
  return {
    id,
    $id: id,
    nomor: String(r.nomor || ''),
    supplier_id: String(r.supplier_id || ''),
    supplier_nama: String(r.supplier_nama || ''),
    tanggal: String(r.tanggal || ''),
    total_sen: totalSen,
    total: totalSen / 100,
    cara_bayar: caraBayar,
    dibayar_sen: dibayarSen,
    dibayar: dibayarSen / 100,
    sisa_sen: sisaSen,
    sisa: sisaSen / 100,
    mata_uang: String(r.mata_uang || ''),
    status_bayar: statusBayar,
    jatuh_tempo: jatuhTempo,
    akun_id: String(r.akun_id || ''),
    metode_bayar: String(r.metode_bayar || 'tunai'),
    lewat_jatuh_tempo: flags.lewat_jatuh_tempo,
    jatuh_tempo_minggu_ini: flags.jatuh_tempo_minggu_ini,
    catatan: String(r.catatan || ''),
    status,
    alasan_batal: String(r.alasan_batal || ''),
    dibatalkan_oleh: String(r.dibatalkan_oleh || ''),
    dibatalkan_at: String(r.dibatalkan_at || ''),
    oleh_nama: String(r.oleh_nama || ''),
    created_at: r.created_at || r.$createdAt || '',
    updated_at: r.updated_at || r.$updatedAt || '',
    items: Array.isArray(items) ? items : [],
    pembayaran: bayarList,
    jumlah_bayar_aktif: activeBayarCount,
  };
}

async function handleSupplierList(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const includeNonaktif = body?.include_nonaktif !== false;
  const sql = includeNonaktif
    ? 'SELECT * FROM suppliers WHERE kedai = ? ORDER BY aktif DESC, LOWER(nama) ASC'
    : 'SELECT * FROM suppliers WHERE kedai = ? AND aktif = 1 ORDER BY LOWER(nama) ASC';
  const rows = await d1All(env, 'suppliers', sql, [auth.kode]);
  return { ok: true, status: 200, rows: rows.map(formatSupplierRow) };
}

async function handleSupplierSave(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const supplierId = String(body?.supplier_id || body?.id || '').trim();
  const nama = String(body?.nama || '').trim().slice(0, 120);
  const hp = String(body?.hp || '').trim().slice(0, 40);
  const alamat = String(body?.alamat || '').trim().slice(0, 250);
  const catatan = String(body?.catatan || '').trim().slice(0, 300);
  if (!nama) return { ok: false, status: 400, error: 'Nama supplier wajib diisi.' };

  const actor = getActorFromAuth(auth, 'BOS');
  const now = new Date().toISOString();

  if (supplierId) {
    const existing = await getD1RowById(env, 'suppliers', supplierId);
    if (!existing) return { ok: false, status: 404, error: 'Supplier tidak ditemukan.' };
    if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
      return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
    }
    const dup = await d1First(
      env,
      'suppliers',
      'SELECT id FROM suppliers WHERE kedai = ? AND LOWER(TRIM(nama)) = ? AND id != ? LIMIT 1',
      [auth.kode, nama.toLowerCase(), supplierId]
    );
    if (dup) return { ok: false, status: 409, error: 'Nama supplier "' + nama + '" sudah ada di kedai ini.' };

    const updStmt = env.DB.prepare(
      'UPDATE suppliers SET nama = ?, hp = ?, alamat = ?, catatan = ?, updated_at = ? WHERE id = ? AND kedai = ?'
    ).bind(nama, hp, alamat, catatan, now, supplierId, auth.kode);
    const logStmt = prepareLogStok(env, {
      kedai: auth.kode,
      aksi: 'SUPPLIER_UBAH',
      detail: `${nama}${hp ? ' (' + hp + ')' : ''}`,
      oleh: actor.oleh_nama,
      dari: String(existing.nama || ''),
      ke: nama,
      now,
    });
    await env.DB.batch([updStmt, logStmt]);
    const updated = await getD1RowById(env, 'suppliers', supplierId);
    return { ok: true, status: 200, row: formatSupplierRow(updated) };
  }

  const dup = await d1First(
    env,
    'suppliers',
    'SELECT id FROM suppliers WHERE kedai = ? AND LOWER(TRIM(nama)) = ? LIMIT 1',
    [auth.kode, nama.toLowerCase()]
  );
  if (dup) return { ok: false, status: 409, error: 'Nama supplier "' + nama + '" sudah ada di kedai ini.' };

  const rid = makeRowIdSafe(body?.rowId);
  const insStmt = env.DB.prepare(
    'INSERT INTO suppliers (id, kedai, nama, hp, alamat, catatan, aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'
  ).bind(rid, auth.kode, nama, hp, alamat, catatan, now, now);
  const logStmt = prepareLogStok(env, {
    kedai: auth.kode,
    aksi: 'SUPPLIER_TAMBAH',
    detail: `${nama}${hp ? ' (' + hp + ')' : ''}`,
    oleh: actor.oleh_nama,
    ke: nama,
    now,
  });
  await env.DB.batch([insStmt, logStmt]);
  const created = await getD1RowById(env, 'suppliers', rid);
  return { ok: true, status: 200, row: formatSupplierRow(created) };
}

async function handleSupplierToggle(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const supplierId = String(body?.supplier_id || body?.id || '').trim();
  if (!supplierId) return { ok: false, status: 400, error: 'supplier_id wajib diisi.' };
  const existing = await getD1RowById(env, 'suppliers', supplierId);
  if (!existing) return { ok: false, status: 404, error: 'Supplier tidak ditemukan.' };
  if (String(existing.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  const nextAktif = body?.aktif === undefined
    ? (Number(existing.aktif) === 0 ? 1 : 0)
    : (Number(body.aktif) === 1 || body.aktif === true ? 1 : 0);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const updStmt = env.DB.prepare(
    'UPDATE suppliers SET aktif = ?, updated_at = ? WHERE id = ? AND kedai = ?'
  ).bind(nextAktif, now, supplierId, auth.kode);
  const logStmt = prepareLogStok(env, {
    kedai: auth.kode,
    aksi: 'SUPPLIER_STATUS',
    detail: `${String(existing.nama || '')}: ${nextAktif ? 'aktif' : 'nonaktif'}`,
    oleh: actor.oleh_nama,
    dari: Number(existing.aktif) === 0 ? 'nonaktif' : 'aktif',
    ke: nextAktif ? 'aktif' : 'nonaktif',
    now,
  });
  await env.DB.batch([updStmt, logStmt]);
  const updated = await getD1RowById(env, 'suppliers', supplierId);
  return { ok: true, status: 200, row: formatSupplierRow(updated) };
}

async function loadPembelianDetails(env, kedai, notaIds) {
  const itemsByNota = new Map();
  const bayarByNota = new Map();
  if (!notaIds.length) return { itemsByNota, bayarByNota };
  for (let i = 0; i < notaIds.length; i += 90) {
    const chunk = notaIds.slice(i, i + 90);
    const ph = chunk.map(() => '?').join(', ');
    const [itemRows, bayarRows] = await Promise.all([
      d1All(
        env,
        'pembelian_item',
        `SELECT * FROM pembelian_item WHERE kedai = ? AND pembelian_id IN (${ph}) ORDER BY created_at ASC, rowid ASC`,
        [kedai, ...chunk]
      ),
      d1All(
        env,
        'pembelian_bayar',
        `SELECT * FROM pembelian_bayar WHERE kedai = ? AND pembelian_id IN (${ph}) ORDER BY tanggal DESC, created_at DESC, rowid DESC`,
        [kedai, ...chunk]
      ),
    ]);
    for (const it of itemRows) {
      const pid = String(it.pembelian_id || '');
      if (!itemsByNota.has(pid)) itemsByNota.set(pid, []);
      itemsByNota.get(pid).push(formatPembelianItemRow(it));
    }
    for (const by of bayarRows) {
      const pid = String(by.pembelian_id || '');
      if (!bayarByNota.has(pid)) bayarByNota.set(pid, []);
      bayarByNota.get(pid).push(formatPembelianBayarRow(by));
    }
  }
  return { itemsByNota, bayarByNota };
}

async function handlePembelianList(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const supplierId = String(body?.supplier_id || '').trim();
  const status = String(body?.status || '').trim().toLowerCase();
  const statusBayar = String(body?.status_bayar || '').trim().toLowerCase();
  const dari = String(body?.dari || '').trim();
  const sampai = String(body?.sampai || '').trim();
  const rawBatas = Number(body?.batas);
  const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(200, Math.floor(rawBatas)) : 50;

  const where = ['kedai = ?'];
  const params = [auth.kode];
  if (supplierId) { where.push('supplier_id = ?'); params.push(supplierId); }
  if (status === 'aktif' || status === 'batal') { where.push('status = ?'); params.push(status); }
  if (statusBayar === 'belum_lunas') { where.push("status = 'aktif' AND sisa_sen > 0"); }
  else if (VALID_CARA_BAYAR.has(statusBayar)) { where.push('status_bayar = ?'); params.push(statusBayar); }
  if (dari && isValidYmd(dari)) { where.push('tanggal >= ?'); params.push(dari); }
  if (sampai && isValidYmd(sampai)) { where.push('tanggal <= ?'); params.push(sampai); }

  const tz = await getShopTimezone(env, auth.kode);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const notas = await d1All(
    env,
    'pembelian',
    'SELECT * FROM pembelian WHERE ' + where.join(' AND ') + ' ORDER BY tanggal DESC, created_at DESC LIMIT ' + batas,
    params
  );

  const notaIds = notas.map((n) => String(n.id || n.$id || '')).filter(Boolean);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, notaIds);

  return {
    ok: true,
    status: 200,
    today: todayYmd,
    rows: notas.map((n) => {
      const nid = String(n.id || n.$id || '');
      return formatPembelianRow(n, itemsByNota.get(nid) || [], bayarByNota.get(nid) || [], todayYmd);
    }),
  };
}

async function handlePembelianSimpan(env, ctx, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const rawSupId = String(body?.supplier_id || '').trim();
  const supBaruObj = (body?.supplier_baru && typeof body.supplier_baru === 'object') ? body.supplier_baru : null;
  let supplierId = rawSupId;
  let supplierNama = '';
  let newSupplierInsert = null;

  if ((!rawSupId || rawSupId === '__new__') && supBaruObj) {
    const namaSup = String(supBaruObj.nama || '').trim().slice(0, 120);
    if (!namaSup) return { ok: false, status: 400, error: 'Nama supplier baru wajib diisi.' };
    const dupSup = await d1First(
      env,
      'suppliers',
      'SELECT id FROM suppliers WHERE kedai = ? AND LOWER(TRIM(nama)) = ? LIMIT 1',
      [auth.kode, namaSup.toLowerCase()]
    );
    if (dupSup) return { ok: false, status: 409, error: 'Nama supplier "' + namaSup + '" sudah ada di kedai ini.' };
    supplierId = makeRowIdSafe();
    supplierNama = namaSup;
    newSupplierInsert = {
      id: supplierId,
      nama: namaSup,
      hp: String(supBaruObj.hp || '').trim().slice(0, 40),
      alamat: String(supBaruObj.alamat || '').trim().slice(0, 250),
      catatan: String(supBaruObj.catatan || '').trim().slice(0, 300),
    };
  } else {
    if (!supplierId || supplierId === '__new__') return { ok: false, status: 400, error: 'Supplier wajib dipilih.' };
    const supplier = await getD1RowById(env, 'suppliers', supplierId);
    if (!supplier) return { ok: false, status: 404, error: 'Supplier tidak ditemukan.' };
    if (String(supplier.kedai || '').trim().toUpperCase() !== auth.kode) {
      return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
    }
    if (Number(supplier.aktif) === 0) {
      return { ok: false, status: 400, error: 'Supplier sudah nonaktif. Aktifkan dulu atau pilih supplier lain.' };
    }
    supplierNama = String(supplier.nama || '');
  }

  const tz = await getShopTimezone(env, auth.kode);
  const tanggalRaw = String(body?.tanggal || '').trim();
  const tanggal = tanggalRaw ? tanggalRaw : formatYmdInTz(new Date(), tz);
  if (!isValidYmd(tanggal)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  const catatan = String(body?.catatan || '').trim().slice(0, 300);

  const rawItems = Array.isArray(body?.items) ? body.items : [];
  if (!rawItems.length) {
    return { ok: false, status: 400, error: 'Daftar bahan pembelian wajib berisi minimal 1 item.' };
  }
  if (rawItems.length > 100) {
    return { ok: false, status: 400, error: 'Maksimal 100 item per nota pembelian.' };
  }

  const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
  const bahanMap = new Map(allBahan.map((b) => [String(b.id || b.$id || ''), b]));
  const existingBahanNames = new Set(allBahan.map((b) => String(b.nama || '').trim().toLowerCase()));

  const seenBahan = new Set();
  const seenNewBahanNames = new Set();
  const parsedItems = [];
  let totalSen = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i] || {};
    const rawBahanId = String(raw.bahan_id || '').trim();
    const bahanBaruObj = (raw.bahan_baru && typeof raw.bahan_baru === 'object') ? raw.bahan_baru : null;

    if ((!rawBahanId || rawBahanId === '__new__') && bahanBaruObj) {
      const namaBaru = String(bahanBaruObj.nama || '').trim().slice(0, 120);
      if (!namaBaru) return { ok: false, status: 400, error: `Item #${i + 1}: nama bahan baru wajib diisi.` };
      const satBaru = normalisasiSatuan(bahanBaruObj.satuan);
      if (!satBaru) return { ok: false, status: 400, error: `Item #${i + 1}: satuan bahan baru wajib diisi.` };
      const namaLower = namaBaru.toLowerCase();
      if (existingBahanNames.has(namaLower)) {
        return { ok: false, status: 409, error: `Item #${i + 1}: nama bahan "${namaBaru}" sudah ada di kedai ini.` };
      }
      if (seenNewBahanNames.has(namaLower)) {
        return { ok: false, status: 400, error: `Item #${i + 1}: bahan baru "${namaBaru}" duplikat dalam satu nota.` };
      }
      const ambRaw = Object.prototype.hasOwnProperty.call(bahanBaruObj, 'ambang_menipis')
        ? bahanBaruObj.ambang_menipis
        : raw.ambang_menipis;
      const ambRes = parseOptionalAmbangMenipis(ambRaw);
      if (!ambRes.ok) {
        return { ok: false, status: 400, error: `Item "${namaBaru}": ambang menipis harus angka >= 0.` };
      }
      const qty = parsePosReal(raw.qty);
      if (qty === null) {
        return { ok: false, status: 400, error: `Item "${namaBaru}": qty harus lebih dari 0.` };
      }
      const hargaSatuan = parseNonNegReal(raw.harga_satuan);
      if (hargaSatuan === null) {
        return { ok: false, status: 400, error: `Item "${namaBaru}": harga satuan tidak valid.` };
      }
      const newBahanId = makeRowIdSafe();
      seenNewBahanNames.add(namaLower);
      seenBahan.add(newBahanId);
      const subtotalSen = Math.round(qty * hargaSatuan * 100);
      totalSen += subtotalSen;

      parsedItems.push({
        id: makeRowIdSafe(),
        bahan_id: newBahanId,
        bahan_nama: namaBaru,
        satuan: satBaru,
        qty,
        harga_satuan: hargaSatuan,
        subtotal_sen: subtotalSen,
        stok_sebelum: null,
        stok_sesudah: qty,
        harga_beli_sebelum: null,
        harga_beli_sesudah: roundQty(hargaSatuan),
        is_new_bahan: true,
        has_ambang: true,
        ambang_menipis: ambRes.value,
      });
      continue;
    }

    const bahanId = rawBahanId;
    if (!bahanId || bahanId === '__new__') return { ok: false, status: 400, error: `Item #${i + 1}: bahan wajib dipilih.` };
    if (seenBahan.has(bahanId)) {
      return { ok: false, status: 400, error: `Item #${i + 1}: bahan tidak boleh duplikat dalam satu nota.` };
    }
    const bahan = bahanMap.get(bahanId);
    if (!bahan) {
      return { ok: false, status: 404, error: `Item #${i + 1}: bahan tidak ditemukan di kedai ini.` };
    }
    const hasAmbang = Object.prototype.hasOwnProperty.call(raw, 'ambang_menipis') && raw.ambang_menipis !== undefined;
    const ambRes = hasAmbang ? parseOptionalAmbangMenipis(raw.ambang_menipis) : { ok: true, value: null };
    if (!ambRes.ok) {
      return { ok: false, status: 400, error: `Item "${bahan.nama}": ambang menipis harus angka >= 0.` };
    }
    const qty = parsePosReal(raw.qty);
    if (qty === null) {
      return { ok: false, status: 400, error: `Item "${bahan.nama}": qty harus lebih dari 0.` };
    }
    const hargaSatuan = parseNonNegReal(raw.harga_satuan);
    if (hargaSatuan === null) {
      return { ok: false, status: 400, error: `Item "${bahan.nama}": harga satuan tidak valid.` };
    }
    seenBahan.add(bahanId);

    const stokSebelumKosong = isStokBahanKosong(bahan.stok);
    const stokSebelum = stokSebelumKosong ? null : roundQty(bahan.stok);
    const stokSesudah = stokSebelumKosong ? qty : addQtyExact(stokSebelum, qty, bahan.satuan);
    const hargaSebelum = normalizeNullableHarga(bahan.harga_beli);
    const hargaSesudah = hitungHargaRataTertimbang(stokSebelumKosong ? 0 : stokSebelum, hargaSebelum, qty, hargaSatuan);
    const subtotalSen = Math.round(qty * hargaSatuan * 100);
    totalSen += subtotalSen;

    parsedItems.push({
      id: makeRowIdSafe(),
      bahan_id: bahanId,
      bahan_nama: String(bahan.nama || ''),
      satuan: String(bahan.satuan || ''),
      qty,
      harga_satuan: hargaSatuan,
      subtotal_sen: subtotalSen,
      stok_sebelum: stokSebelum,
      stok_sesudah: stokSesudah,
      harga_beli_sebelum: hargaSebelum,
      harga_beli_sesudah: hargaSesudah,
      is_new_bahan: false,
      has_ambang: hasAmbang,
      ambang_menipis: ambRes.value,
    });
  }

  const caraBayarRaw = String(body?.cara_bayar || 'lunas').trim().toLowerCase();
  if (!VALID_CARA_BAYAR.has(caraBayarRaw)) {
    return { ok: false, status: 400, error: 'Cara bayar tidak valid (pilih lunas, hutang, atau sebagian).' };
  }
  const metodeBayarRaw = String(body?.metode_bayar || 'tunai').trim().toLowerCase();
  const metodeBayar = VALID_METODE_BAYAR.has(metodeBayarRaw) ? metodeBayarRaw : 'tunai';
  const jatuhTempoRaw = String(body?.jatuh_tempo || '').trim();

  let dibayarSen = totalSen;
  let sisaSen = 0;
  let statusBayar = 'lunas';
  let jatuhTempo = '';

  if (caraBayarRaw === 'hutang') {
    dibayarSen = 0;
    sisaSen = totalSen;
    statusBayar = totalSen === 0 ? 'lunas' : 'hutang';
    if (sisaSen > 0) {
      if (!isValidYmd(jatuhTempoRaw)) {
        return { ok: false, status: 400, error: 'Tanggal jatuh tempo wajib diisi (YYYY-MM-DD) untuk nota belum lunas.' };
      }
      jatuhTempo = jatuhTempoRaw;
    }
  } else if (caraBayarRaw === 'sebagian') {
    const rawAwal = Number(body?.bayar_awal);
    const awalSen = (body?.bayar_awal !== undefined && body?.bayar_awal !== null && String(body.bayar_awal).trim() !== '' && Number.isFinite(rawAwal))
      ? Math.round(rawAwal * 100)
      : NaN;
    if (!Number.isFinite(awalSen) || awalSen <= 0) {
      return { ok: false, status: 400, error: 'Jumlah bayar awal harus lebih dari 0 untuk bayar sebagian.' };
    }
    if (awalSen >= totalSen) {
      return { ok: false, status: 400, error: 'Jumlah bayar awal harus kurang dari total nota (pilih lunas jika dibayar penuh).' };
    }
    if (!isValidYmd(jatuhTempoRaw)) {
      return { ok: false, status: 400, error: 'Tanggal jatuh tempo wajib diisi (YYYY-MM-DD) untuk nota belum lunas.' };
    }
    dibayarSen = awalSen;
    sisaSen = totalSen - awalSen;
    statusBayar = 'sebagian';
    jatuhTempo = jatuhTempoRaw;
  }

  // Resolve source money account when paying cash/full or initial partial payment
  let effAkunId = '';
  const rawAkunId = String(body?.akun_id || '').trim();
  const needAccountNow = (caraBayarRaw === 'lunas' && totalSen > 0) || (caraBayarRaw === 'sebagian' && dibayarSen > 0);
  if (needAccountNow) {
    if (rawAkunId) {
      const akChk = await validateAkunForShop(env, auth.kode, rawAkunId, { requireAktif: true });
      if (!akChk.ok) return akChk;
      effAkunId = String(akChk.row.id);
    } else {
      effAkunId = await resolveDefaultAkunId(env, auth.kode, metodeBayar);
    }
  }

  const todayYmd = formatYmdInTz(new Date(), tz);
  const notaId = makeRowIdSafe(body?.rowId);
  const nomor = generateNomorPembelian(tanggal, tz);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const shopCurrency = await getShopCurrency(env, auth.kode);
  const sebabText = `Pembelian ${nomor} (${supplierNama})${catatan ? ' - ' + catatan : ''}`.slice(0, 200);

  const stmts = [];
  if (newSupplierInsert) {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO suppliers (id, kedai, nama, hp, alamat, catatan, aktif, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'
      ).bind(
        newSupplierInsert.id,
        auth.kode,
        newSupplierInsert.nama,
        newSupplierInsert.hp,
        newSupplierInsert.alamat,
        newSupplierInsert.catatan,
        now,
        now
      )
    );
    stmts.push(
      prepareLogStok(env, {
        kedai: auth.kode,
        aksi: 'SUPPLIER_TAMBAH',
        detail: `${newSupplierInsert.nama}${newSupplierInsert.hp ? ' (' + newSupplierInsert.hp + ')' : ''} (inline pembelian)`,
        oleh: actor.oleh_nama,
        ke: newSupplierInsert.nama,
        now,
      })
    );
  }
  stmts.push(
    env.DB.prepare(
      'INSERT INTO pembelian (id, kedai, nomor, supplier_id, supplier_nama, tanggal, total_sen, catatan, status, cara_bayar, dibayar_sen, sisa_sen, status_bayar, jatuh_tempo, akun_id, metode_bayar, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(
      notaId,
      auth.kode,
      nomor,
      supplierId,
      supplierNama,
      tanggal,
      totalSen,
      catatan,
      'aktif',
      caraBayarRaw,
      dibayarSen,
      sisaSen,
      statusBayar,
      jatuhTempo,
      caraBayarRaw === 'lunas' ? effAkunId : '',
      metodeBayar,
      '',
      '',
      '',
      actor.oleh_nama,
      shopCurrency,
      now,
      now
    )
  );

  // Record outgoing money mutation for cash/full purchase
  if (caraBayarRaw === 'lunas' && totalSen > 0 && effAkunId) {
    stmts.push(
      prepareMutasiInsert(env, {
        kedai: auth.kode,
        akunId: effAkunId,
        tanggal,
        arah: 'keluar',
        jumlahSen: totalSen,
        jenis: 'pembelian_lunas',
        refJenis: 'pembelian',
        refId: notaId,
        mutasiKey: `pembelian_lunas:${notaId}`,
        keterangan: `Pembelian lunas ${nomor} (${supplierNama})`.slice(0, 250),
        olehNama: actor.oleh_nama,
        mataUang: shopCurrency,
        now,
      })
    );
  }

  // Record initial partial payment in pembelian_bayar so payments are the single source of truth
  if (caraBayarRaw === 'sebagian' && dibayarSen > 0) {
    const dpBayarId = makeRowIdSafe();
    stmts.push(
      env.DB.prepare(
        'INSERT INTO pembelian_bayar (id, kedai, pembelian_id, tanggal, jumlah_sen, metode, akun_id, catatan, status, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        dpBayarId,
        auth.kode,
        notaId,
        tanggal,
        dibayarSen,
        metodeBayar,
        effAkunId,
        catatan ? ('Bayar awal: ' + catatan).slice(0, 200) : 'Bayar awal',
        'aktif',
        '',
        '',
        '',
        actor.oleh_nama,
        shopCurrency,
        now,
        now
      )
    );
    if (effAkunId) {
      stmts.push(
        prepareMutasiInsert(env, {
          kedai: auth.kode,
          akunId: effAkunId,
          tanggal,
          arah: 'keluar',
          jumlahSen: dibayarSen,
          jenis: 'pembelian_bayar',
          refJenis: 'pembelian_bayar',
          refId: dpBayarId,
          mutasiKey: `pembelian_bayar:${dpBayarId}`,
          keterangan: `Bayar awal ${nomor} (${supplierNama})`.slice(0, 250),
          olehNama: actor.oleh_nama,
          mataUang: shopCurrency,
          now,
        })
      );
    }
  }

  const stokOverrideMap = new Map();
  const hargaOverrideMap = new Map();
  const touchedBahanIds = [];

  for (const it of parsedItems) {
    touchedBahanIds.push(it.bahan_id);
    stokOverrideMap.set(it.bahan_id, it.stok_sesudah);
    hargaOverrideMap.set(it.bahan_id, it.harga_beli_sesudah);

    stmts.push(
      env.DB.prepare(
        'INSERT INTO pembelian_item (id, kedai, pembelian_id, bahan_id, bahan_nama, satuan, qty, harga_satuan, subtotal_sen, stok_sebelum, stok_sesudah, harga_beli_sebelum, harga_beli_sesudah, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        it.id,
        auth.kode,
        notaId,
        it.bahan_id,
        it.bahan_nama,
        it.satuan,
        it.qty,
        it.harga_satuan,
        it.subtotal_sen,
        it.stok_sebelum,
        it.stok_sesudah,
        it.harga_beli_sebelum,
        it.harga_beli_sesudah,
        now
      )
    );
    if (it.is_new_bahan) {
      allBahan.push({
        id: it.bahan_id,
        kedai: auth.kode,
        nama: it.bahan_nama,
        satuan: it.satuan,
        stok: it.stok_sesudah,
        harga_beli: it.harga_beli_sesudah,
        ambang_menipis: it.ambang_menipis,
        created_at: now,
        updated_at: now,
      });
      stmts.push(
        env.DB.prepare(
          'INSERT INTO bahan (id, kedai, nama, satuan, stok, harga_beli, ambang_menipis, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).bind(it.bahan_id, auth.kode, it.bahan_nama, it.satuan, it.stok_sesudah, it.harga_beli_sesudah, it.ambang_menipis, now, now)
      );
    } else if (it.has_ambang) {
      stmts.push(
        env.DB.prepare('UPDATE bahan SET stok = ?, harga_beli = ?, ambang_menipis = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(it.stok_sesudah, it.harga_beli_sesudah, it.ambang_menipis, now, it.bahan_id, auth.kode)
      );
    } else {
      stmts.push(
        env.DB.prepare('UPDATE bahan SET stok = ?, harga_beli = ?, updated_at = ? WHERE id = ? AND kedai = ?')
          .bind(it.stok_sesudah, it.harga_beli_sesudah, now, it.bahan_id, auth.kode)
      );
    }
    stmts.push(
      preparePergerakanStok(env, {
        kedai: auth.kode,
        menuId: null,
        bahanId: it.bahan_id,
        jenis: 'masuk',
        qty: it.qty,
        stokSebelum: it.stok_sebelum,
        stokSesudah: it.stok_sesudah,
        sebab: sebabText,
        refJenis: 'pembelian',
        refId: notaId,
        olehRole: actor.oleh_role,
        olehNama: actor.oleh_nama,
        now,
      })
    );
  }

  const recalc = await hitungUlangPorsiDariBahan(
    env,
    auth.kode,
    touchedBahanIds,
    now,
    stokOverrideMap,
    { allBahan },
    hargaOverrideMap
  );
  stmts.push(...recalc.stmts);
  stmts.push(
    prepareLogStok(env, {
      kedai: auth.kode,
      aksi: 'PEMBELIAN_SIMPAN',
      detail: `${nomor} • ${supplierNama} • ${parsedItems.length} item • total ${(totalSen / 100).toFixed(2)}`,
      oleh: actor.oleh_nama,
      ke: nomor,
      now,
    })
  );

  await env.DB.batch(stmts);
  const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
  const savedNota = await getD1RowById(env, 'pembelian', notaId);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, [notaId]);

  return {
    ok: true,
    status: 200,
    row: formatPembelianRow(savedNota, itemsByNota.get(notaId) || [], bayarByNota.get(notaId) || [], todayYmd),
    menu_diperbarui: recalc.updatedMenus.map((u) => ({
      menu_id: u.menu_id,
      nama: u.nama,
      stok_sebelum: u.stok_sebelum,
      stok_sesudah: u.stok_sesudah,
      modal_sebelum: u.modal_sebelum,
      modal_sesudah: u.modal_sesudah,
      modal_lengkap: u.modal_lengkap,
      modal_bahan_kurang: u.modal_bahan_kurang,
    })),
    ...(newSupplierInsert ? { supplier_baru_id: newSupplierInsert.id } : {}),
    ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
  };
}

async function handlePembelianBatal(env, ctx, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const notaId = String(body?.pembelian_id || body?.id || '').trim();
  const alasan = String(body?.alasan || body?.alasan_batal || '').trim().slice(0, 200);
  if (!notaId) return { ok: false, status: 400, error: 'pembelian_id wajib diisi.' };
  if (!alasan) return { ok: false, status: 400, error: 'Alasan pembatalan wajib diisi.' };

  const nota = await getD1RowById(env, 'pembelian', notaId);
  if (!nota) return { ok: false, status: 404, error: 'Nota pembelian tidak ditemukan.' };
  if (String(nota.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (String(nota.status || 'aktif') === 'batal') {
    return { ok: false, status: 409, error: 'Nota pembelian ini sudah dibatalkan.' };
  }

  // Requirement 6: Block cancelling a note that still has active payment records
  const activePayRes = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM pembelian_bayar WHERE kedai = ? AND pembelian_id = ? AND status = 'aktif'"
  ).bind(auth.kode, notaId).first();
  const activePayCount = Math.max(0, Number(activePayRes && activePayRes.cnt) || 0);
  if (activePayCount > 0) {
    return {
      ok: false,
      status: 409,
      error: `Nota tidak bisa dibatalkan karena masih ada ${activePayCount} pembayaran aktif. Batalkan pembayarannya terlebih dahulu.`,
    };
  }

  const notaItems = await d1All(
    env,
    'pembelian_item',
    'SELECT * FROM pembelian_item WHERE kedai = ? AND pembelian_id = ? ORDER BY created_at ASC, rowid ASC',
    [auth.kode, notaId]
  );
  const allBahan = await d1All(env, 'bahan', 'SELECT * FROM bahan WHERE kedai = ?', [auth.kode]);
  const bahanMap = new Map(allBahan.map((b) => [String(b.id || b.$id || ''), b]));

  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const nomor = String(nota.nomor || notaId);
  const sebabText = `Batal pembelian ${nomor}: ${alasan}`.slice(0, 200);

  const stmts = [
    env.DB.prepare(
      'UPDATE pembelian SET status = ?, alasan_batal = ?, dibatalkan_oleh = ?, dibatalkan_at = ?, updated_at = ? WHERE id = ? AND kedai = ?'
    ).bind('batal', alasan, actor.oleh_nama, now, now, notaId, auth.kode),
    prepareMutasiCancelByRef(env, {
      kedai: auth.kode,
      refJenis: 'pembelian',
      refId: notaId,
      alasan: `Batal nota ${nomor}: ${alasan}`,
      oleh: actor.oleh_nama,
      now,
    }),
  ];

  const touchedBahanIds = [];
  const stokOverrideMap = new Map();
  const hargaOverrideMap = new Map();

  for (const item of notaItems) {
    const bahanId = String(item.bahan_id || '');
    const bahan = bahanMap.get(bahanId);
    if (!bahan) continue;

    const qty = roundQty(item.qty);
    const curStokKosong = isStokBahanKosong(bahan.stok);
    const curStok = curStokKosong ? null : roundQty(bahan.stok);
    const wasNullBefore = isStokBahanKosong(item.stok_sebelum);
    const itemHargaSebelum = normalizeNullableHarga(item.harga_beli_sebelum);

    // Check if there are any later active purchase items for this ingredient
    const laterRes = await env.DB.prepare(
      `SELECT pi.id, pi.pembelian_id, pi.qty, pi.harga_satuan, pi.stok_sebelum, pi.stok_sesudah, pi.harga_beli_sebelum, pi.harga_beli_sesudah
       FROM pembelian_item pi
       INNER JOIN pembelian p ON p.id = pi.pembelian_id
       WHERE pi.kedai = ? AND pi.bahan_id = ? AND p.status = 'aktif' AND p.id != ?
         AND (p.created_at > ? OR (p.created_at = ? AND p.id > ?))
       ORDER BY p.created_at ASC, p.id ASC, pi.rowid ASC`
    ).bind(
      auth.kode,
      bahanId,
      notaId,
      String(nota.created_at || ''),
      String(nota.created_at || ''),
      notaId
    ).all();
    const laterRows = (laterRes && Array.isArray(laterRes.results)) ? laterRes.results : [];

    const nextStok = (wasNullBefore && laterRows.length === 0)
      ? null
      : (curStokKosong ? null : subQtyExact(curStok, qty, bahan.satuan));

    let nextHarga = itemHargaSebelum;
    if (laterRows.length > 0) {
      let rollingHarga = itemHargaSebelum;
      for (let li = 0; li < laterRows.length; li++) {
        const lr = laterRows[li];
        const lrWasNull = wasNullBefore && li === 0;
        const effStokBeforeRaw = lrWasNull
          ? null
          : subQtyExact(isStokBahanKosong(lr.stok_sebelum) ? 0 : roundQty(lr.stok_sebelum), qty, bahan.satuan);
        const effStokBefore = (effStokBeforeRaw !== null && effStokBeforeRaw > 0) ? effStokBeforeRaw : 0;
        const effStokAfter = lrWasNull
          ? roundQty(lr.qty)
          : addQtyExact(effStokBeforeRaw, roundQty(lr.qty), bahan.satuan);
        const newHargaAfter = hitungHargaRataTertimbang(effStokBefore, rollingHarga, roundQty(lr.qty), roundQty(lr.harga_satuan));
        stmts.push(
          env.DB.prepare(
            'UPDATE pembelian_item SET stok_sebelum = ?, stok_sesudah = ?, harga_beli_sebelum = ?, harga_beli_sesudah = ? WHERE id = ? AND kedai = ?'
          ).bind(effStokBeforeRaw, effStokAfter, rollingHarga, newHargaAfter, String(lr.id), auth.kode)
        );
        rollingHarga = newHargaAfter;
      }
      nextHarga = rollingHarga;
    }

    touchedBahanIds.push(bahanId);
    stokOverrideMap.set(bahanId, nextStok);
    hargaOverrideMap.set(bahanId, nextHarga);

    stmts.push(
      env.DB.prepare('UPDATE bahan SET stok = ?, harga_beli = ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(nextStok, nextHarga, now, bahanId, auth.kode)
    );
    stmts.push(
      preparePergerakanStok(env, {
        kedai: auth.kode,
        menuId: null,
        bahanId,
        jenis: 'penyesuaian',
        qty: -qty,
        stokSebelum: curStok,
        stokSesudah: nextStok,
        sebab: sebabText,
        refJenis: 'pembelian_batal',
        refId: notaId,
        olehRole: actor.oleh_role,
        olehNama: actor.oleh_nama,
        now,
      })
    );
  }

  const recalc = await hitungUlangPorsiDariBahan(
    env,
    auth.kode,
    touchedBahanIds,
    now,
    stokOverrideMap,
    { allBahan },
    hargaOverrideMap
  );
  stmts.push(...recalc.stmts);
  stmts.push(
    prepareLogStok(env, {
      kedai: auth.kode,
      aksi: 'PEMBELIAN_BATAL',
      detail: `${nomor} • ${alasan}`,
      oleh: actor.oleh_nama,
      dari: 'aktif',
      ke: 'batal',
      now,
    })
  );

  await env.DB.batch(stmts);
  const versiMenu = await broadcastMenuUpdates(env, ctx, auth.kode, recalc.updatedMenus, { preloaded: recalc.preloaded });
  const tz = await getShopTimezone(env, auth.kode);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const updatedNota = await getD1RowById(env, 'pembelian', notaId);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, [notaId]);

  return {
    ok: true,
    status: 200,
    row: formatPembelianRow(updatedNota, itemsByNota.get(notaId) || [], bayarByNota.get(notaId) || [], todayYmd),
    menu_diperbarui: recalc.updatedMenus.map((u) => ({
      menu_id: u.menu_id,
      nama: u.nama,
      stok_sebelum: u.stok_sebelum,
      stok_sesudah: u.stok_sesudah,
      modal_sebelum: u.modal_sebelum,
      modal_sesudah: u.modal_sesudah,
      modal_lengkap: u.modal_lengkap,
      modal_bahan_kurang: u.modal_bahan_kurang,
    })),
    ...(versiMenu !== null ? { versi_menu: versiMenu } : {}),
  };
}

async function handlePembelianBayar(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const notaId = String(body?.pembelian_id || body?.id || '').trim();
  if (!notaId) return { ok: false, status: 400, error: 'pembelian_id wajib diisi.' };

  const nota = await getD1RowById(env, 'pembelian', notaId);
  if (!nota) return { ok: false, status: 404, error: 'Nota pembelian tidak ditemukan.' };
  if (String(nota.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (String(nota.status || 'aktif') === 'batal') {
    return { ok: false, status: 400, error: 'Nota pembelian sudah dibatalkan.' };
  }

  const totalSen = Math.round(Number(nota.total_sen) || 0);
  const dibayarLamaSen = Math.max(0, Math.round(Number(nota.dibayar_sen) || 0));
  const sisaLamaSen = Math.max(0, Math.round(Number(nota.sisa_sen) || 0));
  if (sisaLamaSen <= 0) {
    return { ok: false, status: 409, error: 'Nota pembelian ini sudah lunas.' };
  }

  const rawJumlah = Number(body?.jumlah);
  if (body?.jumlah === undefined || body?.jumlah === null || String(body.jumlah).trim() === '' || !Number.isFinite(rawJumlah) || rawJumlah <= 0) {
    return { ok: false, status: 400, error: 'Jumlah pembayaran harus lebih dari 0.' };
  }
  const jumlahSen = Math.round(rawJumlah * 100);
  if (jumlahSen <= 0) return { ok: false, status: 400, error: 'Jumlah pembayaran harus lebih dari 0.' };
  if (jumlahSen > sisaLamaSen) {
    return { ok: false, status: 400, error: `Jumlah pembayaran melebihi sisa hutang (${(sisaLamaSen / 100).toFixed(2)}).` };
  }

  const metode = String(body?.metode || '').trim().toLowerCase();
  if (!VALID_METODE_BAYAR.has(metode)) {
    return { ok: false, status: 400, error: 'Cara bayar tidak valid (pilih tunai, transfer, atau qr).' };
  }

  const tz = await getShopTimezone(env, auth.kode);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const tanggalRaw = String(body?.tanggal || '').trim();
  const tanggal = tanggalRaw ? tanggalRaw : todayYmd;
  if (!isValidYmd(tanggal)) {
    return { ok: false, status: 400, error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD).' };
  }
  const catatan = String(body?.catatan || '').trim().slice(0, 200);

  const newDibayarSen = Math.min(totalSen, dibayarLamaSen + jumlahSen);
  const newSisaSen = Math.max(0, totalSen - newDibayarSen);
  const newStatusBayar = newSisaSen === 0 ? 'lunas' : 'sebagian';

  const rawAkunId = String(body?.akun_id || '').trim();
  let effAkunId = '';
  if (rawAkunId) {
    const akChk = await validateAkunForShop(env, auth.kode, rawAkunId, { requireAktif: true });
    if (!akChk.ok) return akChk;
    effAkunId = String(akChk.row.id);
  } else {
    effAkunId = await resolveDefaultAkunId(env, auth.kode, metode);
  }

  const bayarId = makeRowIdSafe(body?.rowId);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const notaCurrency = String(nota.mata_uang || '').trim().toUpperCase() || await getShopCurrency(env, auth.kode);
  const nomor = String(nota.nomor || notaId);
  const supplierNama = String(nota.supplier_nama || '');

  const stmts = [
    env.DB.prepare(
      'INSERT INTO pembelian_bayar (id, kedai, pembelian_id, tanggal, jumlah_sen, metode, akun_id, catatan, status, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, mata_uang, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(
      bayarId, auth.kode, notaId, tanggal, jumlahSen, metode, effAkunId, catatan,
      'aktif', '', '', '', actor.oleh_nama, notaCurrency, now, now
    ),
    env.DB.prepare(
      'UPDATE pembelian SET dibayar_sen = ?, sisa_sen = ?, status_bayar = ?, updated_at = ? WHERE id = ? AND kedai = ?'
    ).bind(newDibayarSen, newSisaSen, newStatusBayar, now, notaId, auth.kode),
    prepareLogStok(env, {
      kedai: auth.kode,
      aksi: 'PEMBELIAN_BAYAR',
      detail: `${nomor} • ${metode} • ${(jumlahSen / 100).toFixed(2)} • sisa ${(newSisaSen / 100).toFixed(2)}`,
      oleh: actor.oleh_nama,
      ke: newStatusBayar,
      now,
    }),
  ];
  if (effAkunId) {
    stmts.push(
      prepareMutasiInsert(env, {
        kedai: auth.kode,
        akunId: effAkunId,
        tanggal,
        arah: 'keluar',
        jumlahSen,
        jenis: 'pembelian_bayar',
        refJenis: 'pembelian_bayar',
        refId: bayarId,
        mutasiKey: `pembelian_bayar:${bayarId}`,
        keterangan: `Bayar hutang ${nomor}${supplierNama ? ' (' + supplierNama + ')' : ''}${catatan ? ' - ' + catatan : ''}`.slice(0, 250),
        olehNama: actor.oleh_nama,
        mataUang: notaCurrency,
        now,
      })
    );
  }
  await env.DB.batch(stmts);

  const updatedNota = await getD1RowById(env, 'pembelian', notaId);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, [notaId]);
  const savedBayar = await getD1RowById(env, 'pembelian_bayar', bayarId);

  return {
    ok: true,
    status: 200,
    bayar: formatPembelianBayarRow(savedBayar),
    row: formatPembelianRow(updatedNota, itemsByNota.get(notaId) || [], bayarByNota.get(notaId) || [], todayYmd),
  };
}

async function handlePembelianBayarBatal(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const bayarId = String(body?.bayar_id || body?.id || '').trim();
  const alasan = String(body?.alasan || body?.alasan_batal || '').trim().slice(0, 200);
  if (!bayarId) return { ok: false, status: 400, error: 'bayar_id wajib diisi.' };
  if (!alasan) return { ok: false, status: 400, error: 'Alasan pembatalan wajib diisi.' };

  const bayar = await getD1RowById(env, 'pembelian_bayar', bayarId);
  if (!bayar) return { ok: false, status: 404, error: 'Data pembayaran tidak ditemukan.' };
  if (String(bayar.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (String(bayar.status || 'aktif') === 'batal') {
    return { ok: false, status: 409, error: 'Pembayaran ini sudah dibatalkan.' };
  }

  const notaId = String(bayar.pembelian_id || '');
  const nota = await getD1RowById(env, 'pembelian', notaId);
  if (!nota) return { ok: false, status: 404, error: 'Nota pembelian tidak ditemukan.' };

  const totalSen = Math.round(Number(nota.total_sen) || 0);
  const bayarSen = Math.max(0, Math.round(Number(bayar.jumlah_sen) || 0));
  const dibayarLamaSen = Math.max(0, Math.round(Number(nota.dibayar_sen) || 0));
  const newDibayarSen = Math.max(0, dibayarLamaSen - bayarSen);
  const newSisaSen = Math.max(0, totalSen - newDibayarSen);
  const newStatusBayar = newSisaSen === 0 ? 'lunas' : (newDibayarSen > 0 ? 'sebagian' : 'hutang');

  const tz = await getShopTimezone(env, auth.kode);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const nomor = String(nota.nomor || notaId);

  const stmts = [
    env.DB.prepare(
      'UPDATE pembelian_bayar SET status = ?, alasan_batal = ?, dibatalkan_oleh = ?, dibatalkan_at = ?, updated_at = ? WHERE id = ? AND kedai = ?'
    ).bind('batal', alasan, actor.oleh_nama, now, now, bayarId, auth.kode),
    env.DB.prepare(
      'UPDATE pembelian SET dibayar_sen = ?, sisa_sen = ?, status_bayar = ?, updated_at = ? WHERE id = ? AND kedai = ?'
    ).bind(newDibayarSen, newSisaSen, newStatusBayar, now, notaId, auth.kode),
    prepareMutasiCancelByRef(env, {
      kedai: auth.kode,
      refJenis: 'pembelian_bayar',
      refId: bayarId,
      alasan: `Batal bayar ${nomor}: ${alasan}`,
      oleh: actor.oleh_nama,
      now,
    }),
    prepareLogStok(env, {
      kedai: auth.kode,
      aksi: 'PEMBELIAN_BAYAR_BATAL',
      detail: `${nomor} • ${(bayarSen / 100).toFixed(2)} • ${alasan}`,
      oleh: actor.oleh_nama,
      dari: 'aktif',
      ke: 'batal',
      now,
    }),
  ];
  await env.DB.batch(stmts);

  const updatedNota = await getD1RowById(env, 'pembelian', notaId);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, [notaId]);
  const updatedBayar = await getD1RowById(env, 'pembelian_bayar', bayarId);

  return {
    ok: true,
    status: 200,
    bayar: formatPembelianBayarRow(updatedBayar),
    row: formatPembelianRow(updatedNota, itemsByNota.get(notaId) || [], bayarByNota.get(notaId) || [], todayYmd),
  };
}

async function handleHutangRingkasan(env, auth) {
  await ensureSupplierPembelianTables(env);
  const tz = await getShopTimezone(env, auth.kode);
  const todayYmd = formatYmdInTz(new Date(), tz);
  const mingguAkhir = addDaysYmd(todayYmd, 7);

  const [notas, suppliers] = await Promise.all([
    d1All(
      env,
      'pembelian',
      "SELECT * FROM pembelian WHERE kedai = ? AND status = 'aktif' AND sisa_sen > 0 ORDER BY jatuh_tempo ASC, tanggal ASC, created_at ASC",
      [auth.kode]
    ),
    d1All(env, 'suppliers', 'SELECT id, nama, hp FROM suppliers WHERE kedai = ?', [auth.kode]),
  ]);

  const supInfoMap = new Map(suppliers.map((s) => [String(s.id || s.$id || ''), s]));
  const notaIds = notas.map((n) => String(n.id || n.$id || '')).filter(Boolean);
  const { itemsByNota, bayarByNota } = await loadPembelianDetails(env, auth.kode, notaIds);

  let totalHutangSen = 0;
  let jatuhTempoMingguIniSen = 0;
  let lewatJatuhTempoSen = 0;
  let jumlahNotaMingguIni = 0;
  let jumlahNotaLewat = 0;
  const bySup = new Map();

  for (const n of notas) {
    const nid = String(n.id || n.$id || '');
    const f = formatPembelianRow(n, itemsByNota.get(nid) || [], bayarByNota.get(nid) || [], todayYmd);
    totalHutangSen += f.sisa_sen;
    if (f.lewat_jatuh_tempo) {
      lewatJatuhTempoSen += f.sisa_sen;
      jumlahNotaLewat += 1;
    } else if (f.jatuh_tempo_minggu_ini) {
      jatuhTempoMingguIniSen += f.sisa_sen;
      jumlahNotaMingguIni += 1;
    }

    const sid = f.supplier_id;
    if (!bySup.has(sid)) {
      const sInfo = supInfoMap.get(sid);
      bySup.set(sid, {
        supplier_id: sid,
        supplier_nama: (sInfo && sInfo.nama) ? String(sInfo.nama) : f.supplier_nama,
        hp: (sInfo && sInfo.hp) ? String(sInfo.hp) : '',
        jumlah_nota: 0,
        total_nota_sen: 0,
        sudah_dibayar_sen: 0,
        sisa_sen: 0,
        jatuh_tempo_terdekat: '',
        lewat_jatuh_tempo: false,
        lewat_count: 0,
        minggu_ini_count: 0,
        notas: [],
      });
    }
    const g = bySup.get(sid);
    g.jumlah_nota += 1;
    g.total_nota_sen += f.total_sen;
    g.sudah_dibayar_sen += f.dibayar_sen;
    g.sisa_sen += f.sisa_sen;
    if (f.jatuh_tempo && (!g.jatuh_tempo_terdekat || f.jatuh_tempo < g.jatuh_tempo_terdekat)) {
      g.jatuh_tempo_terdekat = f.jatuh_tempo;
    }
    if (f.lewat_jatuh_tempo) {
      g.lewat_jatuh_tempo = true;
      g.lewat_count += 1;
    } else if (f.jatuh_tempo_minggu_ini) {
      g.minggu_ini_count += 1;
    }
    g.notas.push(f);
  }

  const supplierList = Array.from(bySup.values())
    .map((g) => ({
      ...g,
      total_nota: g.total_nota_sen / 100,
      sudah_dibayar: g.sudah_dibayar_sen / 100,
      sisa: g.sisa_sen / 100,
    }))
    .sort((a, b) => {
      if (a.lewat_jatuh_tempo !== b.lewat_jatuh_tempo) return a.lewat_jatuh_tempo ? -1 : 1;
      if (a.jatuh_tempo_terdekat && b.jatuh_tempo_terdekat && a.jatuh_tempo_terdekat !== b.jatuh_tempo_terdekat) {
        return a.jatuh_tempo_terdekat.localeCompare(b.jatuh_tempo_terdekat);
      }
      return b.sisa_sen - a.sisa_sen;
    });

  return {
    ok: true,
    status: 200,
    summary: {
      total_hutang_sen: totalHutangSen,
      total_hutang: totalHutangSen / 100,
      jatuh_tempo_minggu_ini_sen: jatuhTempoMingguIniSen,
      jatuh_tempo_minggu_ini: jatuhTempoMingguIniSen / 100,
      lewat_jatuh_tempo_sen: lewatJatuhTempoSen,
      lewat_jatuh_tempo: lewatJatuhTempoSen / 100,
      jumlah_nota_belum_lunas: notas.length,
      jumlah_nota_minggu_ini: jumlahNotaMingguIni,
      jumlah_nota_lewat: jumlahNotaLewat,
      today: todayYmd,
      minggu_akhir: mingguAkhir,
    },
    suppliers: supplierList,
  };
}

export {
  ensureSupplierPembelianTables,
  hitungHargaRataTertimbang,
  handleSupplierList,
  handleSupplierSave,
  handleSupplierToggle,
  handlePembelianList,
  handlePembelianSimpan,
  handlePembelianBatal,
  handlePembelianBayar,
  handlePembelianBayarBatal,
  handleHutangRingkasan,
};
