-- 0027_licenses_layar_token.sql
-- Token rahasia per toko untuk melindungi tautan Layar Status Pesanan (status.html?kode=...&token=...).

ALTER TABLE licenses ADD COLUMN layar_token TEXT NOT NULL DEFAULT '';
