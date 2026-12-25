-- Migration 0021: Paket G
-- 1) Ambang menipis hidangan per menu (menus.ambang_menipis, NULL = pakai batas umum 5)
-- 2) Tambah jenis 'opname' pada CHECK constraint pergerakan_stok
-- 3) Tabel ringkasan & riwayat sesi stok opname (stok_opname)

ALTER TABLE menus ADD COLUMN ambang_menipis INTEGER;

PRAGMA foreign_keys = OFF;
CREATE TABLE IF NOT EXISTS pergerakan_stok_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  menu_id TEXT,
  bahan_id TEXT,
  jenis TEXT NOT NULL CHECK (jenis IN ('awal', 'masuk', 'jual', 'retur', 'penyesuaian', 'opname')),
  qty REAL NOT NULL,
  stok_sebelum REAL,
  stok_sesudah REAL,
  sebab TEXT NOT NULL DEFAULT '',
  ref_jenis TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  oleh_role TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  nilai_uang_sen INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO pergerakan_stok_new (id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at)
SELECT id, kedai, menu_id, bahan_id, jenis, qty, stok_sebelum, stok_sesudah, sebab, ref_jenis, ref_id, oleh_role, oleh_nama, nilai_uang_sen, created_at
FROM pergerakan_stok;
DROP TABLE pergerakan_stok;
ALTER TABLE pergerakan_stok_new RENAME TO pergerakan_stok;
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_created ON pergerakan_stok (kedai, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_menu_created ON pergerakan_stok (kedai, menu_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_bahan_created ON pergerakan_stok (kedai, bahan_id, created_at);
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS stok_opname (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  oleh_role TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  jumlah_item INTEGER NOT NULL DEFAULT 0,
  jumlah_cocok INTEGER NOT NULL DEFAULT 0,
  jumlah_lebih INTEGER NOT NULL DEFAULT 0,
  jumlah_kurang INTEGER NOT NULL DEFAULT 0,
  total_nilai_kurang_sen INTEGER NOT NULL DEFAULT 0,
  total_nilai_lebih_sen INTEGER NOT NULL DEFAULT 0,
  rincian_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_stok_opname_kedai_created ON stok_opname (kedai, created_at);
