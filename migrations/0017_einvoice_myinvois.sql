-- 0017_einvoice_myinvois.sql
-- Paket C: Tabel konfigurasi kredensial MyInvois terenkripsi & log pengiriman e-Invoice per struk.
-- Tidak mengubah migrasi 0001-0016.

CREATE TABLE IF NOT EXISTS einvoice_myinvois_config (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  client_id_enc TEXT NOT NULL DEFAULT '',
  client_secret_enc TEXT NOT NULL DEFAULT '',
  tin TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_einvoice_myinvois_cfg_kedai ON einvoice_myinvois_config (kedai);

CREATE TABLE IF NOT EXISTS einvoice_submissions (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  no_struk TEXT NOT NULL,
  order_ids_json TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'valid', 'failed')),
  uuid TEXT NOT NULL DEFAULT '',
  submission_uid TEXT NOT NULL DEFAULT '',
  long_id TEXT NOT NULL DEFAULT '',
  validation_url TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, no_struk)
);
CREATE INDEX IF NOT EXISTS idx_einvoice_sub_kedai_status ON einvoice_submissions (kedai, status);
