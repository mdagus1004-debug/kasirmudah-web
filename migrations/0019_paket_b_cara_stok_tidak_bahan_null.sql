-- Migration 0019 (PAKET-B):
-- 1. Tambah 'tidak' sebagai nilai sah menus.cara_stok ('porsi', 'resep', 'tidak')
-- 2. Jadikan bahan.stok boleh NULL (NULL = bahan hanya untuk modal, 0 = habis)
-- 3. Jadikan pergerakan_stok.stok_sebelum/stok_sesudah dan pembelian_item.stok_sebelum boleh NULL
--    agar transisi stok NULL -> angka (dan pembatalan pembelian) tidak menyamakan NULL dengan 0.

PRAGMA foreign_keys = OFF;

-- 1. menus: perbarui CHECK constraint cara_stok
CREATE TABLE menus_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  harga REAL NOT NULL,
  modal REAL NOT NULL DEFAULT 0,
  dapur TEXT NOT NULL DEFAULT '',
  kategori TEXT NOT NULL DEFAULT 'Makanan',
  stok INTEGER NOT NULL DEFAULT 0,
  diskon INTEGER NOT NULL DEFAULT 0,
  foto_url TEXT NOT NULL DEFAULT '',
  cara_stok TEXT NOT NULL DEFAULT 'porsi' CHECK (cara_stok IN ('porsi', 'resep', 'tidak')),
  ditandai_habis INTEGER NOT NULL DEFAULT 0,
  ditandai_habis_oleh TEXT NOT NULL DEFAULT '',
  ditandai_habis_pada TEXT NOT NULL DEFAULT '',
  tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO menus_new (
  id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url,
  cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada,
  tampil_sisa_katalog, created_at, updated_at
)
SELECT
  id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url,
  cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada,
  tampil_sisa_katalog, created_at, updated_at
FROM menus;
DROP TABLE menus;
ALTER TABLE menus_new RENAME TO menus;
CREATE INDEX IF NOT EXISTS idx_menus_kedai ON menus (kedai);
CREATE INDEX IF NOT EXISTS idx_menus_kedai_nama ON menus (kedai, nama);

-- 2. bahan: stok boleh NULL
CREATE TABLE bahan_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  stok REAL,
  harga_beli REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO bahan_new (id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at)
SELECT id, kedai, nama, satuan, stok, harga_beli, created_at, updated_at FROM bahan;
DROP TABLE bahan;
ALTER TABLE bahan_new RENAME TO bahan;
CREATE INDEX IF NOT EXISTS idx_bahan_kedai_nama ON bahan (kedai, nama);

-- 3. pergerakan_stok: stok_sebelum & stok_sesudah boleh NULL
CREATE TABLE pergerakan_stok_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  menu_id TEXT,
  bahan_id TEXT,
  jenis TEXT NOT NULL CHECK (jenis IN ('awal', 'masuk', 'jual', 'retur', 'penyesuaian')),
  qty REAL NOT NULL,
  stok_sebelum REAL,
  stok_sesudah REAL,
  sebab TEXT NOT NULL DEFAULT '',
  ref_jenis TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  oleh_role TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO pergerakan_stok_new (
  id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah,
  sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at
)
SELECT
  id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah,
  sebab, ref_jenis, ref_id, oleh_role, oleh_nama, created_at
FROM pergerakan_stok;
DROP TABLE pergerakan_stok;
ALTER TABLE pergerakan_stok_new RENAME TO pergerakan_stok;
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_created ON pergerakan_stok (kedai, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_menu_created ON pergerakan_stok (kedai, menu_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_bahan_created ON pergerakan_stok (kedai, bahan_id, created_at);

-- 4. pembelian_item: stok_sebelum boleh NULL
CREATE TABLE pembelian_item_new (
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
);
INSERT INTO pembelian_item_new (
  id, kedai, pembelian_id, bahan_id, bahan_nama, satuan, qty, harga_satuan,
  subtotal_sen, stok_sebelum, stok_sesudah, harga_beli_sebelum, harga_beli_sesudah, created_at
)
SELECT
  id, kedai, pembelian_id, bahan_id, bahan_nama, satuan, qty, harga_satuan,
  subtotal_sen, stok_sebelum, stok_sesudah, harga_beli_sebelum, harga_beli_sesudah, created_at
FROM pembelian_item;
DROP TABLE pembelian_item;
ALTER TABLE pembelian_item_new RENAME TO pembelian_item;
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_nota ON pembelian_item (kedai, pembelian_id);
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_bahan ON pembelian_item (kedai, bahan_id, created_at);

PRAGMA foreign_keys = ON;
