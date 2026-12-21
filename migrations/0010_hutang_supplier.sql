-- 0010_hutang_supplier.sql
-- Additive migration for Paket 4 nomor 6 tahap 2: hutang supplier.

ALTER TABLE pembelian ADD COLUMN cara_bayar TEXT NOT NULL DEFAULT 'lunas';
ALTER TABLE pembelian ADD COLUMN dibayar_sen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pembelian ADD COLUMN sisa_sen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pembelian ADD COLUMN status_bayar TEXT NOT NULL DEFAULT 'lunas';
ALTER TABLE pembelian ADD COLUMN jatuh_tempo TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_status_bayar ON pembelian (kedai, status, status_bayar, jatuh_tempo);

CREATE TABLE IF NOT EXISTS pembelian_bayar (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_nota ON pembelian_bayar (kedai, pembelian_id, status);
CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_tanggal ON pembelian_bayar (kedai, tanggal);
