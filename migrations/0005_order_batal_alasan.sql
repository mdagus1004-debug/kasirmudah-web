-- 0005_order_batal_alasan.sql
-- Additive migration for Paket 3 nomor 10 langkah 1: alasan batal & pencatat pembatalan pada orders.
-- Aman untuk data produksi yang sudah berjalan: hanya menambah kolom baru.

ALTER TABLE orders ADD COLUMN sebab TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN dibatalkan_oleh TEXT NOT NULL DEFAULT '';
