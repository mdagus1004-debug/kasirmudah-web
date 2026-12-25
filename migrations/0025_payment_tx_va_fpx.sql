-- 0025_payment_tx_va_fpx.sql
-- Tahap 2: Tambah kolom metode bayar, kode bank, dan nomor Virtual Account pada payment_transactions.
-- Tidak mengubah kolom lama dan tidak menambah kolom baru di payment_gateway_config.

ALTER TABLE payment_transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_transactions ADD COLUMN bank_code TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_transactions ADD COLUMN va_number TEXT NOT NULL DEFAULT '';
