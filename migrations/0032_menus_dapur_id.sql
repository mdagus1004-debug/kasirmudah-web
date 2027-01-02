-- 0032_menus_dapur_id.sql
-- Tahap 4D: Relasi menus -> dapurs memakai dapur_id (ID tetap, tidak putus saat nama dapur diubah)
-- Aman dijalankan berulang karena kolom bersifat tambahan (default '').

ALTER TABLE menus ADD COLUMN dapur_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_menus_kedai_dapur_id ON menus (kedai, dapur_id);

-- Backfill dapur_id dari tabel dapurs untuk baris lama (jika ada)
UPDATE menus
SET dapur_id = COALESCE(
  (SELECT d.id FROM dapurs d WHERE d.kedai = menus.kedai AND TRIM(LOWER(d.nama)) = TRIM(LOWER(menus.dapur)) LIMIT 1),
  ''
)
WHERE TRIM(COALESCE(dapur_id, '')) = '' AND TRIM(COALESCE(dapur, '')) != '';
