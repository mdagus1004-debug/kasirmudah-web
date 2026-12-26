-- 0026_kiosk_dan_antrian.sql
-- Fondasi Kiosk & Nomor Antrian Harian D / T:
-- 1) Kuota add-on Kiosk (khusus Pro berbayar, default 0) di licenses
-- 2) Nomor antrian harian (D-01 / T-01) di orders
-- 3) Tabel counter atomik harian antrian_counter per (kedai, tanggal, tipe)

ALTER TABLE licenses ADD COLUMN max_kiosk INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN no_antrian TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS antrian_counter (
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  tipe TEXT NOT NULL CHECK (tipe IN ('D', 'T')),
  last_no INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (kedai, tanggal, tipe)
);

CREATE INDEX IF NOT EXISTS idx_orders_kedai_antrian ON orders (kedai, no_antrian);
