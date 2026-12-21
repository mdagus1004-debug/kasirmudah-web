-- 0008_komisi_staf.sql
-- Additive migration for Paket 3 nomor 10 langkah 4: komisi staf.
-- Aman untuk data produksi yang sudah berjalan: hanya menambah kolom dengan nilai default.

ALTER TABLE stafs ADD COLUMN komisi_persen REAL NOT NULL DEFAULT 0;

ALTER TABLE orders ADD COLUMN komisi_staf_id TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN komisi_staf TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN komisi_persen REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN komisi_nominal REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN lunas_at TEXT NOT NULL DEFAULT '';
