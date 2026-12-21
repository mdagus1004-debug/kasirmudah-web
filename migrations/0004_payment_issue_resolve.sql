-- 0004_payment_issue_resolve.sql
-- Additive migration for Paket 1 Tahap 3b: resolve markers for payment_transactions issues
-- Aman untuk data produksi yang sudah berjalan: hanya menambah kolom baru.

ALTER TABLE payment_transactions ADD COLUMN issue_resolved_at TEXT;
ALTER TABLE payment_transactions ADD COLUMN issue_resolved_by TEXT NOT NULL DEFAULT '';
