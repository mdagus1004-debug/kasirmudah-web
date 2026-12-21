-- 0016_order_bukti_bayar_pelanggan.sql
-- Tambah kolom opsional bukti_bayar_pelanggan (JPEG data URL < 50KB) pada tabel orders.
-- Terpisah dari alur bukti_bayar langganan/add-on pemilik ke admin.

ALTER TABLE orders ADD COLUMN bukti_bayar_pelanggan TEXT NOT NULL DEFAULT '';
