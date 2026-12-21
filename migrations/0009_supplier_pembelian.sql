-- 0009_supplier_pembelian.sql
-- Additive migration for Paket 4 nomor 6 tahap 1: supplier dan pembelian bahan.

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  hp TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_kedai_aktif ON suppliers (kedai, aktif, nama);

CREATE TABLE IF NOT EXISTS pembelian (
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
);
CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_tanggal ON pembelian (kedai, tanggal, created_at);
CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_supplier ON pembelian (kedai, supplier_id);

CREATE TABLE IF NOT EXISTS pembelian_item (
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
);
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_nota ON pembelian_item (kedai, pembelian_id);
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_bahan ON pembelian_item (kedai, bahan_id, created_at);
