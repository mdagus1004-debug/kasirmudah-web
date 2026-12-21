// worker/pembelian.mjs - Supplier management & purchase notes with weighted-average ingredient costing and rollback
import {
  makeRowIdSafe,
  roundQty,
  parsePosReal,
  parseNonNegReal,
  formatYmdInTz,
} from './helpers.mjs';
import { d1All, d1First, getD1RowById } from './d1.mjs';
import { getActorFromAuth } from './auth.mjs';
import { getShopTimezone } from './toko.mjs';
import { broadcastMenuUpdates } from './menu.mjs';
import {
  normalisasiSatuan,
  keBasisSatuan,
  dariBasisSatuan,
  decimalToScaledBigInt,
  scaledBigIntToNumber,
  preparePergerakanStok,
  prepareLogStok,
  hitungUlangPorsiDariBahan,
} from './stok.mjs';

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
      alasan_batal TEXT NOT NULL DEFAULT '',
      dibatalkan_oleh TEXT NOT NULL DEFAULT '',
      dibatalkan_at TEXT NOT NULL DEFAULT '',
      oleh_nama TEXT NOT NULL DEFAULT '',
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
      stok_sebelum REAL NOT NULL DEFAULT 0,
      stok_sesudah REAL NOT NULL DEFAULT 0,
      harga_beli_sebelum REAL,
      harga_beli_sesudah REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_nota ON pembelian_item (kedai, pembelian_id)`,
    `CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_bahan ON pembelian_item (kedai, bahan_id, created_at)`,
  ];
  for (const sql of ddl) {
    await env.DB.prepare(sql).run();
  }
  _pembelianTablesReady.add(env.DB);
}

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
  if (sat) {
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
  if (sat) {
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

function generateNomorPembelian(tanggalYmd) {
  const datePart = String(tanggalYmd || '').replace(/-/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '');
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
    stok_sebelum: roundQty(r.stok_sebelum),
    stok_sesudah: roundQty(r.stok_sesudah),
    harga_beli_sebelum: normalizeNullableHarga(r.harga_beli_sebelum),
    harga_beli_sesudah: roundQty(r.harga_beli_sesudah),
    created_at: r.created_at || '',
  };
}

function formatPembelianRow(r, items = []) {
  if (!r) return null;
  const id = String(r.id || r.$id || '');
  const totalSen = Math.round(Number(r.total_sen) || 0);
  return {
    id,
    $id: id,
    nomor: String(r.nomor || ''),
    supplier_id: String(r.supplier_id || ''),
    supplier_nama: String(r.supplier_nama || ''),
    tanggal: String(r.tanggal || ''),
    total_sen: totalSen,
    total: totalSen / 100,
    catatan: String(r.catatan || ''),
    status: String(r.status || 'aktif') === 'batal' ? 'batal' : 'aktif',
    alasan_batal: String(r.alasan_batal || ''),
    dibatalkan_oleh: String(r.dibatalkan_oleh || ''),
    dibatalkan_at: String(r.dibatalkan_at || ''),
    oleh_nama: String(r.oleh_nama || ''),
    created_at: r.created_at || r.$createdAt || '',
    updated_at: r.updated_at || r.$updatedAt || '',
    items: Array.isArray(items) ? items : [],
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

async function handlePembelianList(env, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const supplierId = String(body?.supplier_id || '').trim();
  const status = String(body?.status || '').trim().toLowerCase();
  const dari = String(body?.dari || '').trim();
  const sampai = String(body?.sampai || '').trim();
  const rawBatas = Number(body?.batas);
  const batas = (Number.isFinite(rawBatas) && rawBatas > 0) ? Math.min(200, Math.floor(rawBatas)) : 50;

  const where = ['kedai = ?'];
  const params = [auth.kode];
  if (supplierId) { where.push('supplier_id = ?'); params.push(supplierId); }
  if (status === 'aktif' || status === 'batal') { where.push('status = ?'); params.push(status); }
  if (dari && isValidYmd(dari)) { where.push('tanggal >= ?'); params.push(dari); }
  if (sampai && isValidYmd(sampai)) { where.push('tanggal <= ?'); params.push(sampai); }

  const notas = await d1All(
    env,
    'pembelian',
    'SELECT * FROM pembelian WHERE ' + where.join(' AND ') + ' ORDER BY tanggal DESC, created_at DESC LIMIT ' + batas,
    params
  );

  const itemsByNota = new Map();
  if (notas.length) {
    const notaIds = notas.map((n) => String(n.id || n.$id || '')).filter(Boolean);
    for (let i = 0; i < notaIds.length; i += 90) {
      const chunk = notaIds.slice(i, i + 90);
      const ph = chunk.map(() => '?').join(', ');
      const itemRows = await d1All(
        env,
        'pembelian_item',
        `SELECT * FROM pembelian_item WHERE kedai = ? AND pembelian_id IN (${ph}) ORDER BY created_at ASC, rowid ASC`,
        [auth.kode, ...chunk]
      );
      for (const it of itemRows) {
        const pid = String(it.pembelian_id || '');
        if (!itemsByNota.has(pid)) itemsByNota.set(pid, []);
        itemsByNota.get(pid).push(formatPembelianItemRow(it));
      }
    }
  }

  return {
    ok: true,
    status: 200,
    rows: notas.map((n) => formatPembelianRow(n, itemsByNota.get(String(n.id || n.$id || '')) || [])),
  };
}

async function handlePembelianSimpan(env, ctx, auth, body = {}) {
  await ensureSupplierPembelianTables(env);
  const supplierId = String(body?.supplier_id || '').trim();
  if (!supplierId) return { ok: false, status: 400, error: 'Supplier wajib dipilih.' };
  const supplier = await getD1RowById(env, 'suppliers', supplierId);
  if (!supplier) return { ok: false, status: 404, error: 'Supplier tidak ditemukan.' };
  if (String(supplier.kedai || '').trim().toUpperCase() !== auth.kode) {
    return { ok: false, status: 403, error: 'Akses ditolak: beda warung.' };
  }
  if (Number(supplier.aktif) === 0) {
    return { ok: false, status: 400, error: 'Supplier sudah nonaktif. Aktifkan dulu atau pilih supplier lain.' };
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

  const seenBahan = new Set();
  const parsedItems = [];
  let totalSen = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i] || {};
    const bahanId = String(raw.bahan_id || '').trim();
    if (!bahanId) return { ok: false, status: 400, error: `Item #${i + 1}: bahan wajib dipilih.` };
    if (seenBahan.has(bahanId)) {
      return { ok: false, status: 400, error: `Item #${i + 1}: bahan tidak boleh duplikat dalam satu nota.` };
    }
    const bahan = bahanMap.get(bahanId);
    if (!bahan) {
      return { ok: false, status: 404, error: `Item #${i + 1}: bahan tidak ditemukan di kedai ini.` };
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

    const stokSebelum = roundQty(bahan.stok);
    const stokSesudah = addQtyExact(stokSebelum, qty, bahan.satuan);
    const hargaSebelum = normalizeNullableHarga(bahan.harga_beli);
    const hargaSesudah = hitungHargaRataTertimbang(stokSebelum, hargaSebelum, qty, hargaSatuan);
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
    });
  }

  const notaId = makeRowIdSafe(body?.rowId);
  const nomor = generateNomorPembelian(tanggal);
  const now = new Date().toISOString();
  const actor = getActorFromAuth(auth, 'BOS');
  const supplierNama = String(supplier.nama || '');
  const sebabText = `Pembelian ${nomor} (${supplierNama})${catatan ? ' - ' + catatan : ''}`.slice(0, 200);

  const stmts = [
    env.DB.prepare(
      'INSERT INTO pembelian (id, kedai, nomor, supplier_id, supplier_nama, tanggal, total_sen, catatan, status, alasan_batal, dibatalkan_oleh, dibatalkan_at, oleh_nama, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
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
      '',
      '',
      '',
      actor.oleh_nama,
      now,
      now
    ),
  ];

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
    stmts.push(
      env.DB.prepare('UPDATE bahan SET stok = ?, harga_beli = ?, updated_at = ? WHERE id = ? AND kedai = ?')
        .bind(it.stok_sesudah, it.harga_beli_sesudah, now, it.bahan_id, auth.kode)
    );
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
  const savedItems = await d1All(
    env,
    'pembelian_item',
    'SELECT * FROM pembelian_item WHERE kedai = ? AND pembelian_id = ? ORDER BY created_at ASC, rowid ASC',
    [auth.kode, notaId]
  );

  return {
    ok: true,
    status: 200,
    row: formatPembelianRow(savedNota, savedItems.map(formatPembelianItemRow)),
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
  ];

  const touchedBahanIds = [];
  const stokOverrideMap = new Map();
  const hargaOverrideMap = new Map();

  for (const item of notaItems) {
    const bahanId = String(item.bahan_id || '');
    const bahan = bahanMap.get(bahanId);
    if (!bahan) continue;

    const qty = roundQty(item.qty);
    const curStok = roundQty(bahan.stok);
    const nextStok = subQtyExact(curStok, qty, bahan.satuan);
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

    let nextHarga = itemHargaSebelum;
    if (laterRows.length > 0) {
      let rollingHarga = itemHargaSebelum;
      for (const lr of laterRows) {
        const effStokBeforeRaw = subQtyExact(roundQty(lr.stok_sebelum), qty, bahan.satuan);
        const effStokBefore = effStokBeforeRaw > 0 ? effStokBeforeRaw : 0;
        const effStokAfter = addQtyExact(effStokBeforeRaw, roundQty(lr.qty), bahan.satuan);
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
  const updatedNota = await getD1RowById(env, 'pembelian', notaId);
  const updatedItems = await d1All(
    env,
    'pembelian_item',
    'SELECT * FROM pembelian_item WHERE kedai = ? AND pembelian_id = ? ORDER BY created_at ASC, rowid ASC',
    [auth.kode, notaId]
  );

  return {
    ok: true,
    status: 200,
    row: formatPembelianRow(updatedNota, updatedItems.map(formatPembelianItemRow)),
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

export {
  ensureSupplierPembelianTables,
  hitungHargaRataTertimbang,
  handleSupplierList,
  handleSupplierSave,
  handleSupplierToggle,
  handlePembelianList,
  handlePembelianSimpan,
  handlePembelianBatal,
};
