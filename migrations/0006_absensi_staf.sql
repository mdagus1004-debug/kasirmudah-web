-- 0006_absensi_staf.sql
-- Additive migration for Paket 3 nomor 10 langkah 2: absensi staf (masuk/pulang, koreksi bos, rekap).
-- Aman untuk data produksi yang sudah berjalan: hanya membuat tabel dan index baru.

CREATE TABLE IF NOT EXISTS absensi_staf (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  staf_id TEXT NOT NULL,
  nama_staf TEXT NOT NULL DEFAULT '',
  peran TEXT NOT NULL DEFAULT '',
  tanggal TEXT NOT NULL,
  jam_masuk TEXT NOT NULL,
  jam_pulang TEXT NOT NULL DEFAULT '',
  durasi_menit INTEGER,
  dikoreksi_bos INTEGER NOT NULL DEFAULT 0,
  catatan TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_absensi_kedai_tanggal ON absensi_staf (kedai, tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_absensi_kedai_staf_tanggal ON absensi_staf (kedai, staf_id, tanggal);
CREATE UNIQUE INDEX IF NOT EXISTS idx_absensi_aktif_unik ON absensi_staf (kedai, staf_id) WHERE jam_pulang = '';
