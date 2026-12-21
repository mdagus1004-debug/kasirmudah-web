-- 0013_einvoice_readiness.sql
-- Kesiapan e-Invoice (tanpa integrasi API LHDN/Coretax):
-- 1. Nomor urut struk tetap per kedai (struk_counter + einvoice_struk_ref + orders.no_struk)
-- 2. Snapshot pajak per order & penanda permintaan/wajib e-Invoice (orders)
-- 3. Log unduhan CSV rekap bulanan (einvoice_rekap_log) untuk pengingat tanggal 1-7 kedai Malaysia

ALTER TABLE orders ADD COLUMN no_struk TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN pajak_sen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN pajak_label TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN pajak_persen REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN einvoice_minta INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN einvoice_wajib INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN einvoice_pembeli_json TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_orders_kedai_struk ON orders (kedai, no_struk);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_einvoice ON orders (kedai, einvoice_minta, einvoice_wajib);

CREATE TABLE IF NOT EXISTS struk_counter (
  kedai TEXT PRIMARY KEY,
  last_no INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS einvoice_struk_ref (
  kedai TEXT NOT NULL,
  checkout_key TEXT NOT NULL,
  no_struk TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (kedai, checkout_key)
);

CREATE TABLE IF NOT EXISTS einvoice_rekap_log (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  bulan TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  oleh_nama TEXT NOT NULL DEFAULT '',
  UNIQUE (kedai, bulan)
);
CREATE INDEX IF NOT EXISTS idx_einvoice_rekap_log_kedai ON einvoice_rekap_log (kedai, bulan);
