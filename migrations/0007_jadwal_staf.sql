-- 0007_jadwal_staf.sql
-- Additive migration for Paket 3 nomor 10 langkah 3: jadwal mingguan staf & snapshot telat absensi.
-- Aman untuk data produksi yang sudah berjalan: hanya membuat tabel baru & menambah kolom default.

CREATE TABLE IF NOT EXISTS jadwal_staf (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  staf_id TEXT NOT NULL,
  hari INTEGER NOT NULL CHECK (hari BETWEEN 0 AND 6),
  aktif INTEGER NOT NULL DEFAULT 0,
  jam_masuk TEXT NOT NULL DEFAULT '',
  jam_pulang TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, staf_id, hari)
);

CREATE INDEX IF NOT EXISTS idx_jadwal_kedai_hari ON jadwal_staf (kedai, hari, aktif);

ALTER TABLE absensi_staf ADD COLUMN jadwal_masuk TEXT NOT NULL DEFAULT '';
ALTER TABLE absensi_staf ADD COLUMN jadwal_pulang TEXT NOT NULL DEFAULT '';
ALTER TABLE absensi_staf ADD COLUMN telat_menit INTEGER NOT NULL DEFAULT 0;
