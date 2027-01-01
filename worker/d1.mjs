// worker/d1.mjs - D1 database query and auto-migration layer extracted from worker.mjs
import { mapRow, parseMissingColumnError } from './helpers.mjs';

const D1_COLUMN_MIGRATIONS = {
  orders: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    meja: "meja TEXT NOT NULL DEFAULT ''",
    menu: "menu TEXT NOT NULL DEFAULT ''",
    menu_id: "menu_id TEXT NOT NULL DEFAULT ''",
    qty: 'qty INTEGER NOT NULL DEFAULT 1',
    status: "status TEXT NOT NULL DEFAULT 'baru'",
    harga: "harga TEXT NOT NULL DEFAULT '0'",
    total: "total TEXT NOT NULL DEFAULT '0'",
    harga_asli: 'harga_asli REAL NOT NULL DEFAULT 0',
    diskon: 'diskon INTEGER NOT NULL DEFAULT 0',
    pelayan: "pelayan TEXT NOT NULL DEFAULT ''",
    kasir: "kasir TEXT NOT NULL DEFAULT ''",
    bayar: "bayar TEXT NOT NULL DEFAULT ''",
    items: "items TEXT NOT NULL DEFAULT ''",
    sebab: "sebab TEXT NOT NULL DEFAULT ''",
    dibatalkan_oleh: "dibatalkan_oleh TEXT NOT NULL DEFAULT ''",
    komisi_staf_id: "komisi_staf_id TEXT NOT NULL DEFAULT ''",
    komisi_staf: "komisi_staf TEXT NOT NULL DEFAULT ''",
    komisi_persen: 'komisi_persen REAL NOT NULL DEFAULT 0',
    komisi_nominal: 'komisi_nominal REAL NOT NULL DEFAULT 0',
    lunas_at: "lunas_at TEXT NOT NULL DEFAULT ''",
    modal_snapshot: 'modal_snapshot REAL',
    no_struk: "no_struk TEXT NOT NULL DEFAULT ''",
    pajak_sen: 'pajak_sen INTEGER NOT NULL DEFAULT 0',
    pajak_label: "pajak_label TEXT NOT NULL DEFAULT ''",
    pajak_persen: 'pajak_persen REAL NOT NULL DEFAULT 0',
    einvoice_minta: 'einvoice_minta INTEGER NOT NULL DEFAULT 0',
    einvoice_wajib: 'einvoice_wajib INTEGER NOT NULL DEFAULT 0',
    einvoice_pembeli_json: "einvoice_pembeli_json TEXT NOT NULL DEFAULT ''",
    saluran: "saluran TEXT NOT NULL DEFAULT ''",
    saluran_nama: "saluran_nama TEXT NOT NULL DEFAULT ''",
    saluran_order_no: "saluran_order_no TEXT NOT NULL DEFAULT ''",
    saluran_komisen_persen: 'saluran_komisen_persen REAL NOT NULL DEFAULT 0',
    saluran_komisen_sen: 'saluran_komisen_sen INTEGER NOT NULL DEFAULT 0',
    saluran_markup_persen: 'saluran_markup_persen REAL NOT NULL DEFAULT 0',
    saluran_harga_manual: 'saluran_harga_manual INTEGER NOT NULL DEFAULT 0',
    promo_platform: 'promo_platform INTEGER NOT NULL DEFAULT 0',
    ongkir_platform: 'ongkir_platform INTEGER NOT NULL DEFAULT 0',
    diskaun_platform: 'diskaun_platform INTEGER NOT NULL DEFAULT 0',
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
    no_antrian: "no_antrian TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  menus: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    nama: "nama TEXT NOT NULL DEFAULT ''",
    harga: 'harga REAL NOT NULL DEFAULT 0',
    modal: 'modal REAL NOT NULL DEFAULT 0',
    dapur: "dapur TEXT NOT NULL DEFAULT ''",
    kategori: "kategori TEXT NOT NULL DEFAULT 'Makanan'",
    stok: 'stok INTEGER NOT NULL DEFAULT 0',
    diskon: 'diskon INTEGER NOT NULL DEFAULT 0',
    foto_url: "foto_url TEXT NOT NULL DEFAULT ''",
    cara_stok: "cara_stok TEXT NOT NULL DEFAULT 'porsi' CHECK (cara_stok IN ('porsi', 'resep', 'tidak'))",
    ditandai_habis: 'ditandai_habis INTEGER NOT NULL DEFAULT 0',
    ditandai_habis_oleh: "ditandai_habis_oleh TEXT NOT NULL DEFAULT ''",
    ditandai_habis_pada: "ditandai_habis_pada TEXT NOT NULL DEFAULT ''",
    tampil_sisa_katalog: 'tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0',
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  mejas: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    nama: "nama TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  stafs: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    nama: "nama TEXT NOT NULL DEFAULT ''",
    peran: "peran TEXT NOT NULL DEFAULT ''",
    pin: "pin TEXT NOT NULL DEFAULT ''",
    dapur: "dapur TEXT NOT NULL DEFAULT ''",
    komisi_persen: 'komisi_persen REAL NOT NULL DEFAULT 0',
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  dapurs: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    nama: "nama TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  logs: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    aksi: "aksi TEXT NOT NULL DEFAULT 'INFO'",
    detail: "detail TEXT NOT NULL DEFAULT ''",
    oleh: "oleh TEXT NOT NULL DEFAULT ''",
    dari: "dari TEXT NOT NULL DEFAULT ''",
    ke: "ke TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  settings: {
    key: '"key" TEXT NOT NULL DEFAULT \'\'',
    value: "value TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  licenses: {
    kode_warung: "kode_warung TEXT NOT NULL DEFAULT ''",
    nama_warung: "nama_warung TEXT NOT NULL DEFAULT ''",
    email_pembeli: "email_pembeli TEXT NOT NULL DEFAULT ''",
    pin_bos: "pin_bos TEXT NOT NULL DEFAULT ''",
    aktif: 'aktif INTEGER NOT NULL DEFAULT 1',
    sampai_tanggal: "sampai_tanggal TEXT NOT NULL DEFAULT ''",
    tier: "tier TEXT NOT NULL DEFAULT 'RM 29'",
    periode: "periode TEXT NOT NULL DEFAULT 'bulanan'",
    paket: "paket TEXT NOT NULL DEFAULT ''",
    max_kasir: 'max_kasir INTEGER NOT NULL DEFAULT 1',
    max_pelayan: 'max_pelayan INTEGER NOT NULL DEFAULT 1',
    max_dapur: 'max_dapur INTEGER NOT NULL DEFAULT 2',
    max_staf_dapur: 'max_staf_dapur INTEGER NOT NULL DEFAULT 2',
    max_meja: 'max_meja INTEGER NOT NULL DEFAULT 15',
    max_menu: 'max_menu INTEGER NOT NULL DEFAULT 100',
    katalog: 'katalog INTEGER NOT NULL DEFAULT 0',
    status: "status TEXT NOT NULL DEFAULT 'aktif'",
    induk_kode: "induk_kode TEXT NOT NULL DEFAULT ''",
    addon_expires_json: "addon_expires_json TEXT NOT NULL DEFAULT ''",
    layar_token: "layar_token TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  addon_requests: {
    kode_warung: "kode_warung TEXT NOT NULL DEFAULT ''",
    email_pembeli: "email_pembeli TEXT NOT NULL DEFAULT ''",
    jenis_addon: "jenis_addon TEXT NOT NULL DEFAULT ''",
    paket: "paket TEXT NOT NULL DEFAULT ''",
    jumlah_lama: 'jumlah_lama INTEGER NOT NULL DEFAULT 0',
    jumlah_baru: 'jumlah_baru INTEGER NOT NULL DEFAULT 0',
    status: "status TEXT NOT NULL DEFAULT 'menunggu'",
    tanggal_bayar: "tanggal_bayar TEXT NOT NULL DEFAULT ''",
    sampai_tanggal: "sampai_tanggal TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  perpanjang_requests: {
    kode_warung: "kode_warung TEXT NOT NULL DEFAULT ''",
    email_pembeli: "email_pembeli TEXT NOT NULL DEFAULT ''",
    paket: "paket TEXT NOT NULL DEFAULT ''",
    tambah_hari: 'tambah_hari INTEGER NOT NULL DEFAULT 0',
    status: "status TEXT NOT NULL DEFAULT 'menunggu'",
    tanggal_bayar: "tanggal_bayar TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  pengaturan: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    nama_warung: "nama_warung TEXT NOT NULL DEFAULT ''",
    status_buka: "status_buka TEXT NOT NULL DEFAULT 'Buka'",
    no_wa: "no_wa TEXT NOT NULL DEFAULT ''",
    qr_bayar_url: "qr_bayar_url TEXT NOT NULL DEFAULT ''",
    katalog_aktif: 'katalog_aktif INTEGER NOT NULL DEFAULT 1',
    jam_buka: "jam_buka TEXT NOT NULL DEFAULT ''",
    banner_promo: "banner_promo TEXT NOT NULL DEFAULT ''",
    no_rekening: "no_rekening TEXT NOT NULL DEFAULT ''",
    nama_bank: "nama_bank TEXT NOT NULL DEFAULT ''",
    nama_pemilik: "nama_pemilik TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  otp_codes: {
    email: "email TEXT NOT NULL DEFAULT ''",
    code: "code TEXT NOT NULL DEFAULT ''",
    attempts: 'attempts INTEGER NOT NULL DEFAULT 0',
    expires_at: "expires_at TEXT NOT NULL DEFAULT ''",
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  grow_saran: {
    sumber: "sumber TEXT NOT NULL DEFAULT 'aturan'",
  },
  absensi_staf: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    staf_id: "staf_id TEXT NOT NULL DEFAULT ''",
    nama_staf: "nama_staf TEXT NOT NULL DEFAULT ''",
    peran: "peran TEXT NOT NULL DEFAULT ''",
    tanggal: "tanggal TEXT NOT NULL DEFAULT ''",
    jam_masuk: "jam_masuk TEXT NOT NULL DEFAULT ''",
    jam_pulang: "jam_pulang TEXT NOT NULL DEFAULT ''",
    durasi_menit: 'durasi_menit INTEGER',
    dikoreksi_bos: 'dikoreksi_bos INTEGER NOT NULL DEFAULT 0',
    catatan: "catatan TEXT NOT NULL DEFAULT ''",
    jadwal_masuk: "jadwal_masuk TEXT NOT NULL DEFAULT ''",
    jadwal_pulang: "jadwal_pulang TEXT NOT NULL DEFAULT ''",
    telat_menit: 'telat_menit INTEGER NOT NULL DEFAULT 0',
    created_at: "created_at TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  jadwal_staf: {
    kedai: "kedai TEXT NOT NULL DEFAULT ''",
    staf_id: "staf_id TEXT NOT NULL DEFAULT ''",
    hari: 'hari INTEGER NOT NULL DEFAULT 0',
    aktif: 'aktif INTEGER NOT NULL DEFAULT 0',
    jam_masuk: "jam_masuk TEXT NOT NULL DEFAULT ''",
    jam_pulang: "jam_pulang TEXT NOT NULL DEFAULT ''",
    updated_at: "updated_at TEXT NOT NULL DEFAULT ''",
  },
  payment_parts: {
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
  },
  pembelian: {
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
  },
  pembelian_bayar: {
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
  },
  akun_mutasi: {
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
  },
  biaya: {
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
  },
  licenses: {
    negara: "negara TEXT NOT NULL DEFAULT ''",
    mata_uang: "mata_uang TEXT NOT NULL DEFAULT ''",
    max_kiosk: 'max_kiosk INTEGER NOT NULL DEFAULT 0',
  },
};


async function tryAutoAddMissingColumns(env, err, sql, tableHint = '') {
  if (!env || !env.DB) return false;
  const parsed = parseMissingColumnError(err, sql, tableHint);
  if (!parsed || !parsed.table) return false;
  const colDefs = D1_COLUMN_MIGRATIONS[parsed.table];
  if (!colDefs) return false;

  let added = false;
  let addedCaraStok = false;
  try {
    const infoRes = await env.DB.prepare('PRAGMA table_info(' + parsed.table + ')').all();
    const existingCols = new Set(
      ((infoRes && Array.isArray(infoRes.results)) ? infoRes.results : [])
        .map((r) => String(r && r.name || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (existingCols.size > 0) {
      for (const [colName, colDef] of Object.entries(colDefs)) {
        if (!existingCols.has(colName.toLowerCase())) {
          try {
            await env.DB.prepare('ALTER TABLE ' + parsed.table + ' ADD COLUMN ' + colDef).run();
            added = true;
            if (parsed.table === 'menus' && colName === 'cara_stok') {
              addedCaraStok = true;
            }
          } catch (alterErr) {
            if (!/duplicate column name/i.test(String((alterErr && alterErr.message) || alterErr || ''))) {
              throw alterErr;
            }
          }
        }
      }
      if (addedCaraStok) {
        try {
          await env.DB.prepare(
            "UPDATE menus SET cara_stok = 'resep' WHERE EXISTS (SELECT 1 FROM rincian_menu r WHERE r.kedai = menus.kedai AND r.menu_id = menus.id)"
          ).run();
        } catch (bfErr) {
          if (!/no such table/i.test(String((bfErr && bfErr.message) || bfErr || ''))) {
            throw bfErr;
          }
        }
      }
      if (added) return true;
    }
  } catch (_) {}

  const singleDef = colDefs[parsed.col];
  if (!singleDef) return false;
  try {
    await env.DB.prepare('ALTER TABLE ' + parsed.table + ' ADD COLUMN ' + singleDef).run();
    if (parsed.table === 'menus' && parsed.col === 'cara_stok') {
      try {
        await env.DB.prepare(
          "UPDATE menus SET cara_stok = 'resep' WHERE EXISTS (SELECT 1 FROM rincian_menu r WHERE r.kedai = menus.kedai AND r.menu_id = menus.id)"
        ).run();
      } catch (bfErr) {
        if (!/no such table/i.test(String((bfErr && bfErr.message) || bfErr || ''))) {
          throw bfErr;
        }
      }
    }
    return true;
  } catch (alterErr) {
    if (/duplicate column name/i.test(String((alterErr && alterErr.message) || alterErr || ''))) return true;
    return false;
  }
}

async function d1All(env, table, sql, params = []) {
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      const stmt = env.DB.prepare(sql);
      const res = params.length ? await stmt.bind(...params).all() : await stmt.all();
      const rows = (res && Array.isArray(res.results)) ? res.results : [];
      return rows.map((r) => mapRow(table, r));
    } catch (err) {
      if (attempt < 15 && await tryAutoAddMissingColumns(env, err, sql, table)) continue;
      throw err;
    }
  }
}

async function d1First(env, table, sql, params = []) {
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      const stmt = env.DB.prepare(sql);
      const row = params.length ? await stmt.bind(...params).first() : await stmt.first();
      return row ? mapRow(table, row) : null;
    } catch (err) {
      if (attempt < 15 && await tryAutoAddMissingColumns(env, err, sql, table)) continue;
      throw err;
    }
  }
}

async function d1Run(env, sql, params = []) {
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      const stmt = env.DB.prepare(sql);
      return params.length ? await stmt.bind(...params).run() : await stmt.run();
    } catch (err) {
      if (attempt < 15 && await tryAutoAddMissingColumns(env, err, sql, '')) continue;
      throw err;
    }
  }
}

async function getD1RowById(env, table, id) {
  return await d1First(env, table, 'SELECT * FROM ' + table + ' WHERE id = ? LIMIT 1', [id]);
}

async function getD1RowsByIds(env, table, ids, opts = {}) {
  const cleanIds = Array.from(new Set(
    (Array.isArray(ids) ? ids : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean)
  ));
  const out = new Map();
  if (!cleanIds.length) return out;
  const chunkSize = Math.max(1, Math.min(95, Number(opts.chunkSize) || 90));
  for (let i = 0; i < cleanIds.length; i += chunkSize) {
    const chunk = cleanIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await d1All(env, table, `SELECT * FROM ${table} WHERE id IN (${placeholders})`, chunk);
    for (const r of rows) {
      const rid = String((r && (r.id || r.$id)) || '').trim();
      if (rid) out.set(rid, r);
    }
  }
  return out;
}

const _menusNegCheckMigrated = new WeakSet();

async function ensureMenusAllowNegativeStok(env) {
  if (!env || !env.DB) return { migrated: false };
  if (_menusNegCheckMigrated.has(env.DB)) return { migrated: false };
  let tblRes;
  try {
    tblRes = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'menus' LIMIT 1"
    ).first();
  } catch (err) {
    const msg = String((err && err.message) || err || '');
    if (/unsupported sql|no such table: sqlite_master/i.test(msg)) {
      _menusNegCheckMigrated.add(env.DB);
      return { migrated: false };
    }
    throw err;
  }
  const tblSql = String((tblRes && tblRes.sql) || '');
  if (!tblSql || !/CHECK\s*\(\s*stok\s*>=\s*0\s*\)/i.test(tblSql)) {
    _menusNegCheckMigrated.add(env.DB);
    return { migrated: false };
  }
  try {
    const infoRes = await env.DB.prepare('PRAGMA table_info(menus)').all();
    const colsInfo = (infoRes && Array.isArray(infoRes.results)) ? infoRes.results : [];
    const existingCols = new Set(colsInfo.map((c) => String(c && c.name || '').trim().toLowerCase()).filter(Boolean));
    const hasTampilSisa = existingCols.has('tampil_sisa_katalog');
    const copyCols = colsInfo.map((c) => String(c.name || '').trim()).filter(Boolean);

    const newColDefs = [
      'id TEXT PRIMARY KEY',
      'kedai TEXT NOT NULL',
      'nama TEXT NOT NULL',
      'harga REAL NOT NULL',
      'modal REAL NOT NULL DEFAULT 0',
      "dapur TEXT NOT NULL DEFAULT ''",
      "kategori TEXT NOT NULL DEFAULT 'Makanan'",
      'stok INTEGER NOT NULL DEFAULT 0',
      'diskon INTEGER NOT NULL DEFAULT 0',
      "foto_url TEXT NOT NULL DEFAULT ''",
      "cara_stok TEXT NOT NULL DEFAULT 'porsi' CHECK (cara_stok IN ('porsi', 'resep', 'tidak'))",
      'ditandai_habis INTEGER NOT NULL DEFAULT 0',
      "ditandai_habis_oleh TEXT NOT NULL DEFAULT ''",
      "ditandai_habis_pada TEXT NOT NULL DEFAULT ''",
      'tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0',
      "created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
      "updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
    ];
    const standardSet = new Set([
      'id', 'kedai', 'nama', 'harga', 'modal', 'dapur', 'kategori', 'stok', 'diskon',
      'foto_url', 'cara_stok', 'ditandai_habis', 'ditandai_habis_oleh', 'ditandai_habis_pada',
      'tampil_sisa_katalog', 'created_at', 'updated_at',
    ]);
    for (const c of colsInfo) {
      const cn = String(c.name || '').trim();
      if (cn && !standardSet.has(cn.toLowerCase())) {
        newColDefs.push(cn + ' ' + String(c.type || 'TEXT'));
      }
    }
    const targetCols = copyCols.filter(Boolean);
    const colListSql = targetCols.map((cn) => '"' + cn.replace(/"/g, '') + '"').join(', ');
    const insertColsSql = hasTampilSisa ? colListSql : (colListSql + ', "tampil_sisa_katalog"');
    const insertSelectSql = hasTampilSisa ? colListSql : (colListSql + ', 0');

    await env.DB.prepare('DROP TABLE IF EXISTS menus_new').run();
    await env.DB.prepare('CREATE TABLE menus_new (' + newColDefs.join(', ') + ')').run();
    await env.DB.prepare('INSERT INTO menus_new (' + insertColsSql + ') SELECT ' + insertSelectSql + ' FROM menus').run();
    await env.DB.prepare('DROP TABLE menus').run();
    await env.DB.prepare('ALTER TABLE menus_new RENAME TO menus').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_menus_kedai ON menus (kedai)').run();
    _menusNegCheckMigrated.add(env.DB);
    return { migrated: true };
  } catch (err) {
    try { await env.DB.prepare('DROP TABLE IF EXISTS menus_new').run(); } catch (_) {}
    throw err;
  }
}

export {
  tryAutoAddMissingColumns,
  ensureMenusAllowNegativeStok,
  d1All,
  d1First,
  d1Run,
  getD1RowById,
  getD1RowsByIds,
};
