-- 0016_gateway_toyyibpay_xendit.sql
-- Paket B: Tambah provider 'toyyibpay' dan 'xendit' pada CHECK constraint
-- payment_gateway_config dan payment_transactions tanpa mengubah migrasi 0001-0015.

CREATE TABLE payment_gateway_config_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  aktif INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'billplz' CHECK (provider IN ('billplz', 'midtrans', 'toyyibpay', 'xendit')),
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  api_key_enc TEXT NOT NULL DEFAULT '',
  webhook_secret_enc TEXT NOT NULL DEFAULT '',
  extra_json_enc TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO payment_gateway_config_new (
  id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at
)
SELECT
  id, kedai, aktif, provider, mode, api_key_enc, webhook_secret_enc, extra_json_enc, updated_at
FROM payment_gateway_config;

DROP TABLE payment_gateway_config;
ALTER TABLE payment_gateway_config_new RENAME TO payment_gateway_config;
CREATE INDEX IF NOT EXISTS idx_pgc_kedai ON payment_gateway_config (kedai);

CREATE TABLE payment_transactions_new (
  id TEXT PRIMARY KEY,
  payment_ref TEXT NOT NULL UNIQUE,
  kedai TEXT NOT NULL,
  meja TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('billplz', 'midtrans', 'toyyibpay', 'xendit')),
  provider_tx_id TEXT NOT NULL DEFAULT '',
  amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
  currency TEXT NOT NULL DEFAULT 'MYR',
  qr_string TEXT NOT NULL DEFAULT '',
  qr_url TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  meja_session_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
  issue_status TEXT NOT NULL DEFAULT '',
  issue_note TEXT NOT NULL DEFAULT '',
  received_amount_sen INTEGER,
  issue_resolved_at TEXT,
  issue_resolved_by TEXT NOT NULL DEFAULT '',
  webhook_event_id TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO payment_transactions_new (
  id, payment_ref, kedai, meja, order_ids_json, provider, provider_tx_id,
  amount_sen, currency, qr_string, qr_url, checkout_url, meja_session_hash,
  status, issue_status, issue_note, received_amount_sen, issue_resolved_at,
  issue_resolved_by, webhook_event_id, expires_at, paid_at, created_at, updated_at
)
SELECT
  id, payment_ref, kedai, meja, order_ids_json, provider, provider_tx_id,
  amount_sen, currency, qr_string, qr_url, checkout_url, meja_session_hash,
  status, issue_status, issue_note, received_amount_sen, issue_resolved_at,
  issue_resolved_by, webhook_event_id, expires_at, paid_at, created_at, updated_at
FROM payment_transactions;

DROP TABLE payment_transactions;
ALTER TABLE payment_transactions_new RENAME TO payment_transactions;
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_status_exp ON payment_transactions (kedai, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_meja_status ON payment_transactions (kedai, meja, status);
CREATE INDEX IF NOT EXISTS idx_ptx_ref ON payment_transactions (payment_ref);
