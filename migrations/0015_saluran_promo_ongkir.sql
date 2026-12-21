-- 0015_saluran_promo_ongkir.sql
-- Tambah kolom opsional promo, ongkir, dan diskaun platform (nominal sen, default 0) pada tabel orders.
-- Order bukan saluran tidak berubah (seluruh kolom default 0).

ALTER TABLE orders ADD COLUMN promo_platform INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN ongkir_platform INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN diskaun_platform INTEGER NOT NULL DEFAULT 0;
