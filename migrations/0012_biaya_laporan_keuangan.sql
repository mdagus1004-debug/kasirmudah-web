-- 0012_biaya_laporan_keuangan.sql
-- Paket 4 nomor 8 tahap 2: catatan biaya per transaksi, kategori biaya, mutasi keluar biaya, dan laporan keuangan

CREATE TABLE IF NOT EXISTS biaya_kategori (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  is_bawaan INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(kedai, kode)
);
CREATE INDEX IF NOT EXISTS idx_biaya_kategori_kedai ON biaya_kategori (kedai, aktif, is_bawaan);

CREATE TABLE IF NOT EXISTS biaya (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_biaya_kedai_tgl ON biaya (kedai, tanggal, status);
CREATE INDEX IF NOT EXISTS idx_biaya_kedai_kat ON biaya (kedai, kategori_kode, status);

-- Rebuild akun_mutasi to allow jenis = 'biaya' in CHECK constraint
CREATE TABLE akun_mutasi_new (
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
);
INSERT INTO akun_mutasi_new (
  id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id,
  mutasi_key, transfer_grup_id, keterangan, status, alasan_batal,
  dibatalkan_oleh, dibatalkan_at, oleh_nama, created_at, updated_at
)
SELECT
  id, kedai, akun_id, tanggal, arah, jumlah_sen, jenis, ref_jenis, ref_id,
  mutasi_key, transfer_grup_id, keterangan, status, alasan_batal,
  dibatalkan_oleh, dibatalkan_at, oleh_nama, created_at, updated_at
FROM akun_mutasi;
DROP TABLE akun_mutasi;
ALTER TABLE akun_mutasi_new RENAME TO akun_mutasi;
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_akun_tgl ON akun_mutasi (kedai, akun_id, tanggal, created_at);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_ref ON akun_mutasi (kedai, ref_jenis, ref_id);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_transfer ON akun_mutasi (kedai, transfer_grup_id);
