-- 0003_webhook_audit_fields.sql
-- Additive migration for Paket 1 Tahap 3a: webhook audit fields on payment_transactions
-- Aman untuk data produksi yang sudah berjalan: hanya menambah kolom baru (tidak mengubah/menghapus data atau CHECK lama).

ALTER TABLE payment_transactions ADD COLUMN issue_status TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_transactions ADD COLUMN issue_note TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_transactions ADD COLUMN received_amount_sen INTEGER;
