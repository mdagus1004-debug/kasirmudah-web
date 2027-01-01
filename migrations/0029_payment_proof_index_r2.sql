-- 0029_payment_proof_index_r2.sql - Tambah kolom metadata R2 pada payment_proof_index
-- Sebagai satu sumber indeks foto bukti pembayaran bersama bucket R2 warungku-resi.

ALTER TABLE payment_proof_index ADD COLUMN r2_key TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_proof_index ADD COLUMN proof_url TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_proof_index ADD COLUMN mime TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_proof_index ADD COLUMN size INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_ppi_r2_key ON payment_proof_index (r2_key);
