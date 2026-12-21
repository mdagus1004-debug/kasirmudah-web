-- 0011_akun_uang_mutasi.sql
-- Paket 4 nomor 8 tahap 1: akun uang, mutasi rekening/kas, dan snapshot modal per order

CREATE TABLE IF NOT EXISTS akun_uang (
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
);
CREATE INDEX IF NOT EXISTS idx_akun_uang_kedai_jenis ON akun_uang (kedai, jenis, is_default, aktif);

CREATE TABLE IF NOT EXISTS akun_mutasi (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  akun_id TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  arah TEXT NOT NULL CHECK (arah IN ('masuk', 'keluar')),
  jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
  jenis TEXT NOT NULL CHECK (jenis IN ('penjualan', 'pembelian_lunas', 'pembelian_bayar', 'transfer')),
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
);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_akun_tgl ON akun_mutasi (kedai, akun_id, tanggal, created_at);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_ref ON akun_mutasi (kedai, ref_jenis, ref_id);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_transfer ON akun_mutasi (kedai, transfer_grup_id);

-- Snapshot modal per item order saat terjual
ALTER TABLE orders ADD COLUMN modal_snapshot REAL;

-- Akun uang sumber pembayaran pada nota pembelian & pembayaran hutang
ALTER TABLE pembelian ADD COLUMN akun_id TEXT NOT NULL DEFAULT '';
ALTER TABLE pembelian ADD COLUMN metode_bayar TEXT NOT NULL DEFAULT 'tunai';
ALTER TABLE pembelian_bayar ADD COLUMN akun_id TEXT NOT NULL DEFAULT '';
