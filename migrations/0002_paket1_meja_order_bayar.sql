-- 0002_paket1_meja_order_bayar.sql
-- Additive schema for Paket 1: Meja, Order & Bayar
-- Aman untuk data kedai yang sudah berjalan: tidak menghapus atau mengubah kolom lama.

-- 1. payment_gateway_config (BYO API gateway per kedai; key/secret terenkripsi AES-256-GCM)
CREATE TABLE IF NOT EXISTS payment_gateway_config (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  aktif INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'billplz' CHECK (provider IN ('billplz', 'midtrans')),
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  api_key_enc TEXT NOT NULL DEFAULT '',
  webhook_secret_enc TEXT NOT NULL DEFAULT '',
  extra_json_enc TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pgc_kedai ON payment_gateway_config (kedai);

-- 2. payment_transactions (transaksi Cara A / QR dinamis / checkout_url dengan masa kedaluwarsa 15 menit)
CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  payment_ref TEXT NOT NULL UNIQUE,
  kedai TEXT NOT NULL,
  meja TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('billplz', 'midtrans')),
  provider_tx_id TEXT NOT NULL DEFAULT '',
  amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
  currency TEXT NOT NULL DEFAULT 'MYR',
  qr_string TEXT NOT NULL DEFAULT '',
  qr_url TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  meja_session_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
  webhook_event_id TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_status_exp ON payment_transactions (kedai, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_meja_status ON payment_transactions (kedai, meja, status);
CREATE INDEX IF NOT EXISTS idx_ptx_ref ON payment_transactions (payment_ref);

-- 3. webhook_events (idempotency & anti replay webhook per kedai/provider)
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  provider TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  processed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_we_kedai_ref ON webhook_events (kedai, payment_ref);

-- 4. payment_parts (bayar campur per order; TIDAK disimpan di metadata orders.items)
CREATE TABLE IF NOT EXISTS payment_parts (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  order_id TEXT NOT NULL,
  metode TEXT NOT NULL,
  amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
  payment_ref TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pp_kedai_order ON payment_parts (kedai, order_id);
CREATE INDEX IF NOT EXISTS idx_pp_ref ON payment_parts (payment_ref);

-- 5. table_groups (gabung meja & pisah kembali tanpa mengubah orders.meja asli)
CREATE TABLE IF NOT EXISTS table_groups (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama_grup TEXT NOT NULL,
  meja_utama TEXT NOT NULL,
  meja_list_json TEXT NOT NULL,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat_oleh TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_tg_kedai_aktif ON table_groups (kedai, aktif);

-- 6. loyalty_config (aturan poin diatur BOS per kedai)
CREATE TABLE IF NOT EXISTS loyalty_config (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  aktif INTEGER NOT NULL DEFAULT 0,
  poin_per_nominal INTEGER NOT NULL DEFAULT 1,
  nominal_per_unit INTEGER NOT NULL DEFAULT 1,
  nilai_tukar_sen INTEGER NOT NULL DEFAULT 10,
  min_tukar_poin INTEGER NOT NULL DEFAULT 10,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_lcfg_kedai ON loyalty_config (kedai);

-- 7. loyalty_customers (pelanggan dikenali dari nomor telefon per kedai)
CREATE TABLE IF NOT EXISTS loyalty_customers (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  phone_norm TEXT NOT NULL,
  nama TEXT NOT NULL DEFAULT '',
  poin_saldo INTEGER NOT NULL DEFAULT 0,
  total_belanja_sen INTEGER NOT NULL DEFAULT 0,
  total_kunjungan INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, phone_norm)
);
CREATE INDEX IF NOT EXISTS idx_lc_kedai_phone ON loyalty_customers (kedai, phone_norm);

-- 8. loyalty_ledger (pemicu earn tunggal: saat pembayaran lunas; UNIQUE ref_key mencegah poin dobel)
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('earn', 'redeem', 'adjust', 'reverse')),
  poin INTEGER NOT NULL,
  ref_key TEXT NOT NULL UNIQUE,
  catatan TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_ll_kedai_customer ON loyalty_ledger (kedai, customer_id, created_at DESC);
