-- 0030_grow_select_daily.sql
-- Tabel penghitung kuota harian sesi SELECT AI per kedai (reset 00:00 Asia/Kuala_Lumpur / MYT).
-- Tabel grow_ai_usage (bulanan, UNIQUE(kedai, bulan)) tetap utuh tanpa perubahan.

CREATE TABLE IF NOT EXISTS grow_select_daily (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  jumlah_sesi_ai INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, tanggal)
);
CREATE INDEX IF NOT EXISTS idx_grow_select_daily_kedai_tgl ON grow_select_daily (kedai, tanggal);
