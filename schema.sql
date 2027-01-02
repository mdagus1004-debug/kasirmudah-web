-- schema.sql - Cloudflare D1 Schema (20 Tabel)
-- Pemetaan field sistem di layer Worker:
--   id -> $id (dan rowId)
--   created_at -> $createdAt
--   updated_at -> $updatedAt

-- 1. orders
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  meja TEXT NOT NULL,
  menu TEXT NOT NULL,
  menu_id TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'baru',
  harga TEXT NOT NULL DEFAULT '0',
  total TEXT NOT NULL DEFAULT '0',
  harga_asli REAL NOT NULL DEFAULT 0,
  diskon INTEGER NOT NULL DEFAULT 0,
  pelayan TEXT NOT NULL DEFAULT '',
  kasir TEXT NOT NULL DEFAULT '',
  bayar TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '',
  sebab TEXT NOT NULL DEFAULT '',
  dibatalkan_oleh TEXT NOT NULL DEFAULT '',
  komisi_staf_id TEXT NOT NULL DEFAULT '',
  komisi_staf TEXT NOT NULL DEFAULT '',
  komisi_persen REAL NOT NULL DEFAULT 0,
  komisi_nominal REAL NOT NULL DEFAULT 0,
  lunas_at TEXT NOT NULL DEFAULT '',
  modal_snapshot REAL,
  no_struk TEXT NOT NULL DEFAULT '',
  pajak_sen INTEGER NOT NULL DEFAULT 0,
  pajak_label TEXT NOT NULL DEFAULT '',
  pajak_persen REAL NOT NULL DEFAULT 0,
  einvoice_minta INTEGER NOT NULL DEFAULT 0,
  einvoice_wajib INTEGER NOT NULL DEFAULT 0,
  einvoice_pembeli_json TEXT NOT NULL DEFAULT '',
  saluran TEXT NOT NULL DEFAULT '',
  saluran_nama TEXT NOT NULL DEFAULT '',
  saluran_order_no TEXT NOT NULL DEFAULT '',
  saluran_komisen_persen REAL NOT NULL DEFAULT 0,
  saluran_komisen_sen INTEGER NOT NULL DEFAULT 0,
  saluran_markup_persen REAL NOT NULL DEFAULT 0,
  saluran_harga_manual INTEGER NOT NULL DEFAULT 0,
  promo_platform INTEGER NOT NULL DEFAULT 0,
  ongkir_platform INTEGER NOT NULL DEFAULT 0,
  diskaun_platform INTEGER NOT NULL DEFAULT 0,
  mata_uang TEXT NOT NULL DEFAULT '',
  no_antrian TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_kedai ON orders (kedai);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_meja_status_created ON orders (kedai, meja, status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_status_created ON orders (kedai, status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_created ON orders (kedai, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_menu_id ON orders (kedai, menu_id);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_struk ON orders (kedai, no_struk);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_antrian ON orders (kedai, no_antrian);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_einvoice ON orders (kedai, einvoice_minta, einvoice_wajib);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_saluran ON orders (kedai, saluran, status, created_at);

-- 2. menus
CREATE TABLE IF NOT EXISTS menus (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  harga REAL NOT NULL,
  modal REAL NOT NULL DEFAULT 0,
  dapur TEXT NOT NULL DEFAULT '',
  dapur_id TEXT NOT NULL DEFAULT '',
  kategori TEXT NOT NULL DEFAULT 'Makanan',
  stok INTEGER NOT NULL DEFAULT 0,
  diskon INTEGER NOT NULL DEFAULT 0,
  foto_url TEXT NOT NULL DEFAULT '',
  cara_stok TEXT NOT NULL DEFAULT 'porsi' CHECK (cara_stok IN ('porsi', 'resep', 'tidak')),
  ditandai_habis INTEGER NOT NULL DEFAULT 0,
  ditandai_habis_oleh TEXT NOT NULL DEFAULT '',
  ditandai_habis_pada TEXT NOT NULL DEFAULT '',
  tampil_sisa_katalog INTEGER NOT NULL DEFAULT 0,
  ambang_menipis INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_menus_kedai ON menus (kedai);
CREATE INDEX IF NOT EXISTS idx_menus_kedai_nama ON menus (kedai, nama);
CREATE INDEX IF NOT EXISTS idx_menus_kedai_dapur_id ON menus (kedai, dapur_id);

-- 3. mejas
CREATE TABLE IF NOT EXISTS mejas (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_mejas_kedai ON mejas (kedai);

-- 4. stafs
CREATE TABLE IF NOT EXISTS stafs (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  peran TEXT NOT NULL,
  pin TEXT NOT NULL,
  dapur TEXT NOT NULL DEFAULT '',
  komisi_persen REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_stafs_kedai ON stafs (kedai);

-- 5. dapurs
CREATE TABLE IF NOT EXISTS dapurs (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_dapurs_kedai ON dapurs (kedai);

-- 6. logs
CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  aksi TEXT NOT NULL DEFAULT 'INFO',
  detail TEXT NOT NULL DEFAULT '',
  oleh TEXT NOT NULL DEFAULT '',
  dari TEXT NOT NULL DEFAULT '',
  ke TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_logs_kedai_created ON logs (kedai, created_at DESC);

-- 7. settings
CREATE TABLE IF NOT EXISTS settings (
  id TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_settings_key ON settings ("key");

-- 8. licenses
CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  kode_warung TEXT NOT NULL UNIQUE,
  nama_warung TEXT NOT NULL DEFAULT '',
  email_pembeli TEXT NOT NULL DEFAULT '',
  pin_bos TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1,
  sampai_tanggal TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'RM 29',
  periode TEXT NOT NULL DEFAULT 'bulanan',
  paket TEXT NOT NULL DEFAULT '',
  max_kasir INTEGER NOT NULL DEFAULT 1,
  max_pelayan INTEGER NOT NULL DEFAULT 1,
  max_dapur INTEGER NOT NULL DEFAULT 2,
  max_staf_dapur INTEGER NOT NULL DEFAULT 2,
  max_meja INTEGER NOT NULL DEFAULT 15,
  max_menu INTEGER NOT NULL DEFAULT 100,
  max_kiosk INTEGER NOT NULL DEFAULT 0,
  katalog INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aktif',
  induk_kode TEXT NOT NULL DEFAULT '',
  addon_expires_json TEXT NOT NULL DEFAULT '',
  layar_token TEXT NOT NULL DEFAULT '',
  negara TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_licenses_kode ON licenses (kode_warung);
CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (email_pembeli);
CREATE INDEX IF NOT EXISTS idx_licenses_email_lower ON licenses (LOWER(email_pembeli), created_at, id);
CREATE INDEX IF NOT EXISTS idx_licenses_induk ON licenses (induk_kode);
CREATE INDEX IF NOT EXISTS idx_licenses_induk_upper ON licenses (UPPER(induk_kode), created_at, id);

-- 9. addon_requests
CREATE TABLE IF NOT EXISTS addon_requests (
  id TEXT PRIMARY KEY,
  kode_warung TEXT NOT NULL,
  email_pembeli TEXT NOT NULL DEFAULT '',
  jenis_addon TEXT NOT NULL,
  paket TEXT NOT NULL DEFAULT '',
  jumlah_lama INTEGER NOT NULL DEFAULT 0,
  jumlah_baru INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'menunggu',
  tanggal_bayar TEXT NOT NULL DEFAULT '',
  sampai_tanggal TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_addon_requests_status ON addon_requests (status);
CREATE INDEX IF NOT EXISTS idx_addon_requests_kode ON addon_requests (kode_warung);
CREATE INDEX IF NOT EXISTS idx_addon_requests_created ON addon_requests (created_at DESC);

-- 10. perpanjang_requests
CREATE TABLE IF NOT EXISTS perpanjang_requests (
  id TEXT PRIMARY KEY,
  kode_warung TEXT NOT NULL,
  email_pembeli TEXT NOT NULL DEFAULT '',
  paket TEXT NOT NULL,
  tambah_hari INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'menunggu',
  tanggal_bayar TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_perpanjang_requests_status ON perpanjang_requests (status);
CREATE INDEX IF NOT EXISTS idx_perpanjang_requests_kode ON perpanjang_requests (kode_warung);
CREATE INDEX IF NOT EXISTS idx_perpanjang_requests_created ON perpanjang_requests (created_at DESC);

-- 11. pengaturan (tidak ikut BACKUP_TABLES)
CREATE TABLE IF NOT EXISTS pengaturan (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  nama_warung TEXT NOT NULL DEFAULT '',
  status_buka TEXT NOT NULL DEFAULT 'Buka',
  no_wa TEXT NOT NULL DEFAULT '',
  qr_bayar_url TEXT NOT NULL DEFAULT '',
  katalog_aktif INTEGER NOT NULL DEFAULT 1,
  jam_buka TEXT NOT NULL DEFAULT '',
  banner_promo TEXT NOT NULL DEFAULT '',
  no_rekening TEXT NOT NULL DEFAULT '',
  nama_bank TEXT NOT NULL DEFAULT '',
  nama_pemilik TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pengaturan_kedai ON pengaturan (kedai);

-- 12. otp_codes (tidak ikut BACKUP_TABLES, TTL 5 menit, max 5 percobaan)
CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_otp_codes_email ON otp_codes (email);
CREATE INDEX IF NOT EXISTS idx_otp_codes_email_lower ON otp_codes (LOWER(email));

-- 13. bahan
CREATE TABLE IF NOT EXISTS bahan (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  stok REAL,
  harga_beli REAL,
  ambang_menipis REAL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_bahan_kedai_nama ON bahan (kedai, nama);

-- 14. rincian_menu
CREATE TABLE IF NOT EXISTS rincian_menu (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  menu_id TEXT NOT NULL,
  bahan_id TEXT NOT NULL,
  qty REAL NOT NULL,
  satuan TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, menu_id, bahan_id)
);
CREATE INDEX IF NOT EXISTS idx_rincian_menu_kedai_menu ON rincian_menu (kedai, menu_id);
CREATE INDEX IF NOT EXISTS idx_rincian_menu_kedai_bahan ON rincian_menu (kedai, bahan_id);

-- 15. pergerakan_stok
CREATE TABLE IF NOT EXISTS pergerakan_stok (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  menu_id TEXT,
  bahan_id TEXT,
  jenis TEXT NOT NULL CHECK (jenis IN ('awal', 'masuk', 'jual', 'retur', 'penyesuaian', 'opname')),
  qty REAL NOT NULL,
  stok_sebelum REAL,
  stok_sesudah REAL,
  sebab TEXT NOT NULL DEFAULT '',
  ref_jenis TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  oleh_role TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  nilai_uang_sen INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_created ON pergerakan_stok (kedai, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_menu_created ON pergerakan_stok (kedai, menu_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pergerakan_stok_kedai_bahan_created ON pergerakan_stok (kedai, bahan_id, created_at);

-- 15b. stok_opname (riwayat sesi opname)
CREATE TABLE IF NOT EXISTS stok_opname (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  oleh_role TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  jumlah_item INTEGER NOT NULL DEFAULT 0,
  jumlah_cocok INTEGER NOT NULL DEFAULT 0,
  jumlah_lebih INTEGER NOT NULL DEFAULT 0,
  jumlah_kurang INTEGER NOT NULL DEFAULT 0,
  total_nilai_kurang_sen INTEGER NOT NULL DEFAULT 0,
  total_nilai_lebih_sen INTEGER NOT NULL DEFAULT 0,
  rincian_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_stok_opname_kedai_created ON stok_opname (kedai, created_at);

-- 16. grow_saran
CREATE TABLE IF NOT EXISTS grow_saran (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  jenis TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  aksi TEXT NOT NULL,
  sumber TEXT NOT NULL DEFAULT 'aturan' CHECK (sumber IN ('aturan', 'ai')),
  status TEXT NOT NULL DEFAULT 'baru' CHECK (status IN ('baru', 'diterima', 'diabaikan', 'selesai')),
  alasan_abaikan TEXT NOT NULL DEFAULT '',
  dibuat_pada TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  diputuskan_pada TEXT,
  oleh_nama TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_grow_saran_kedai_status_dibuat ON grow_saran (kedai, status, dibuat_pada DESC);
CREATE INDEX IF NOT EXISTS idx_grow_saran_kedai_jenis_target ON grow_saran (kedai, jenis, target_id);
CREATE INDEX IF NOT EXISTS idx_grow_saran_kedai_diputuskan ON grow_saran (kedai, diputuskan_pada DESC);

-- 17. grow_briefing (briefing pagi harian, 1 kedai 1 tanggal)
CREATE TABLE IF NOT EXISTS grow_briefing (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  bahasa TEXT NOT NULL DEFAULT 'ms',
  sumber TEXT NOT NULL DEFAULT 'ai' CHECK (sumber IN ('ai', 'aturan')),
  keadaan_kemarin TEXT NOT NULL,
  prioritas_hari_ini TEXT NOT NULL,
  angka_dijaga TEXT NOT NULL,
  hasil_saran TEXT NOT NULL DEFAULT '[]',
  ringkasan_json TEXT NOT NULL DEFAULT '{}',
  status_respon TEXT NOT NULL DEFAULT '' CHECK (status_respon IN ('', 'buat', 'tidak_cocok')),
  direspon_pada TEXT,
  oleh_nama TEXT NOT NULL DEFAULT '',
  dibuat_pada TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, tanggal)
);
CREATE INDEX IF NOT EXISTS idx_grow_briefing_kedai_tanggal ON grow_briefing (kedai, tanggal DESC);

-- 18. grow_laporan_mingguan (laporan mingguan, 1 kedai 1 minggu ISO)
CREATE TABLE IF NOT EXISTS grow_laporan_mingguan (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  minggu_key TEXT NOT NULL,
  tanggal_mulai TEXT NOT NULL,
  tanggal_selesai TEXT NOT NULL,
  bahasa TEXT NOT NULL DEFAULT 'ms',
  sumber TEXT NOT NULL DEFAULT 'ai' CHECK (sumber IN ('ai', 'aturan')),
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  sorotan_json TEXT NOT NULL DEFAULT '[]',
  dibuat_pada TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, minggu_key)
);
CREATE INDEX IF NOT EXISTS idx_grow_mingguan_kedai_dibuat ON grow_laporan_mingguan (kedai, dibuat_pada DESC);

-- 19. grow_ai_usage (catatan pemakaian & plafon biaya AI per kedai per bulan untuk pemilik aplikasi)
CREATE TABLE IF NOT EXISTS grow_ai_usage (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  bulan TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  panggilan INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  biaya_rm REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, bulan)
);
CREATE INDEX IF NOT EXISTS idx_grow_ai_usage_bulan ON grow_ai_usage (bulan, kedai);

-- 20. grow_keputusan_riwayat (riwayat terstruktur umpan balik bos & hasil saran 7 hari per kedai)
CREATE TABLE IF NOT EXISTS grow_keputusan_riwayat (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  sumber_jenis TEXT NOT NULL CHECK (sumber_jenis IN ('saran', 'briefing', 'hasil_7_hari', 'select')),
  referensi_id TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  aksi_tipe TEXT NOT NULL DEFAULT '',
  judul TEXT NOT NULL DEFAULT '',
  keputusan TEXT NOT NULL CHECK (keputusan IN ('diterima', 'diabaikan', 'selesai', 'buat', 'tidak_cocok', 'dievaluasi')),
  alasan TEXT NOT NULL DEFAULT '',
  hasil_json TEXT NOT NULL DEFAULT '{}',
  data_tipis INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, sumber_jenis, referensi_id)
);
CREATE INDEX IF NOT EXISTS idx_grow_keputusan_kedai_created ON grow_keputusan_riwayat (kedai, created_at DESC);

-- 21. grow_select_sesi (konteks sesi SELECT bercabang untuk bos, kedaluwarsa 30 menit)
CREATE TABLE IF NOT EXISTS grow_select_sesi (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  pintu TEXT NOT NULL,
  bahasa TEXT NOT NULL DEFAULT 'ms',
  tingkat INTEGER NOT NULL DEFAULT 1,
  tahap TEXT NOT NULL DEFAULT 'pilihan' CHECK (tahap IN ('pilihan', 'tindakan')),
  jalur_json TEXT NOT NULL DEFAULT '[]',
  riwayat_json TEXT NOT NULL DEFAULT '[]',
  pilihan_json TEXT NOT NULL DEFAULT '[]',
  tindakan_json TEXT NOT NULL DEFAULT '{}',
  sumber TEXT NOT NULL DEFAULT 'aturan' CHECK (sumber IN ('ai', 'aturan')),
  status_respon TEXT NOT NULL DEFAULT '' CHECK (status_respon IN ('', 'buat', 'tidak_cocok')),
  direspon_pada TEXT,
  oleh_nama TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grow_select_sesi_kedai_exp ON grow_select_sesi (kedai, expires_at DESC);

-- 21b. grow_select_daily (penghitung sesi SELECT AI harian per kedai, tanggal MYT; tidak mengubah grow_ai_usage)
CREATE TABLE IF NOT EXISTS grow_select_daily (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  jumlah_sesi_ai INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, tanggal)
);
CREATE INDEX IF NOT EXISTS idx_grow_select_daily_kedai_tgl ON grow_select_daily (kedai, tanggal);

-- 22. payment_gateway_config (BYO API gateway per kedai; key/secret terenkripsi AES-256-GCM)
CREATE TABLE IF NOT EXISTS payment_gateway_config (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL UNIQUE,
  negara TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'billplz' CHECK (provider IN ('billplz', 'midtrans', 'toyyibpay', 'xendit')),
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'production')),
  api_key_enc TEXT NOT NULL DEFAULT '',
  webhook_secret_enc TEXT NOT NULL DEFAULT '',
  midtrans_webhook_secret_enc TEXT NOT NULL DEFAULT '',
  toyyibpay_webhook_secret_enc TEXT NOT NULL DEFAULT '',
  extra_json_enc TEXT NOT NULL DEFAULT '',
  provider_keys_enc TEXT NOT NULL DEFAULT '',
  midtrans_va_channels TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pgc_kedai ON payment_gateway_config (kedai);

-- 23. payment_transactions (transaksi Cara A / QR dinamis / checkout_url dengan masa kedaluwarsa 15 menit)
CREATE TABLE IF NOT EXISTS payment_transactions (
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
  payment_method TEXT NOT NULL DEFAULT '',
  bank_code TEXT NOT NULL DEFAULT '',
  va_number TEXT NOT NULL DEFAULT '',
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
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_status_exp ON payment_transactions (kedai, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_ptx_kedai_meja_status ON payment_transactions (kedai, meja, status);
CREATE INDEX IF NOT EXISTS idx_ptx_ref ON payment_transactions (payment_ref);

-- 24. webhook_events (idempotency & anti replay webhook per kedai/provider)
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  payment_ref TEXT NOT NULL,
  provider TEXT NOT NULL,
  event_key TEXT NOT NULL UNIQUE,
  processed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_we_kedai_ref ON webhook_events (kedai, payment_ref);

-- 25. payment_parts (bayar campur per order; TIDAK disimpan di metadata orders.items)
CREATE TABLE IF NOT EXISTS payment_parts (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  order_id TEXT NOT NULL,
  metode TEXT NOT NULL,
  amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
  payment_ref TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pp_kedai_order ON payment_parts (kedai, order_id);
CREATE INDEX IF NOT EXISTS idx_pp_ref ON payment_parts (payment_ref);

-- 26. table_groups (gabung meja & pisah kembali tanpa mengubah orders.meja asli)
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

-- 27. loyalty_config (aturan poin diatur BOS per kedai)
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

-- 28. loyalty_customers (pelanggan dikenali dari nomor telefon per kedai)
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

-- 29. loyalty_ledger (pemicu earn tunggal: saat pembayaran lunas; UNIQUE ref_key mencegah poin dobel)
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

-- 30. absensi_staf (absensi masuk/pulang staf per hari, koreksi bos & rekap rentang tanggal)
CREATE TABLE IF NOT EXISTS absensi_staf (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  staf_id TEXT NOT NULL,
  nama_staf TEXT NOT NULL DEFAULT '',
  peran TEXT NOT NULL DEFAULT '',
  tanggal TEXT NOT NULL,
  jam_masuk TEXT NOT NULL,
  jam_pulang TEXT NOT NULL DEFAULT '',
  durasi_menit INTEGER,
  dikoreksi_bos INTEGER NOT NULL DEFAULT 0,
  catatan TEXT NOT NULL DEFAULT '',
  jadwal_masuk TEXT NOT NULL DEFAULT '',
  jadwal_pulang TEXT NOT NULL DEFAULT '',
  telat_menit INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_absensi_kedai_tanggal ON absensi_staf (kedai, tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_absensi_kedai_staf_tanggal ON absensi_staf (kedai, staf_id, tanggal);
CREATE UNIQUE INDEX IF NOT EXISTS idx_absensi_aktif_unik ON absensi_staf (kedai, staf_id) WHERE jam_pulang = '';

-- 31. jadwal_staf (jadwal mingguan per staf: hari 0=Minggu..6=Sabtu)
CREATE TABLE IF NOT EXISTS jadwal_staf (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  staf_id TEXT NOT NULL,
  hari INTEGER NOT NULL CHECK (hari BETWEEN 0 AND 6),
  aktif INTEGER NOT NULL DEFAULT 0,
  jam_masuk TEXT NOT NULL DEFAULT '',
  jam_pulang TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kedai, staf_id, hari)
);
CREATE INDEX IF NOT EXISTS idx_jadwal_kedai_hari ON jadwal_staf (kedai, hari, aktif);

-- 32. suppliers (data supplier per kedai)
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  hp TEXT NOT NULL DEFAULT '',
  alamat TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_kedai_aktif ON suppliers (kedai, aktif, nama);

-- 33. pembelian (nota pembelian bahan)
CREATE TABLE IF NOT EXISTS pembelian (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nomor TEXT NOT NULL DEFAULT '',
  supplier_id TEXT NOT NULL,
  supplier_nama TEXT NOT NULL DEFAULT '',
  tanggal TEXT NOT NULL,
  total_sen INTEGER NOT NULL DEFAULT 0,
  catatan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
  cara_bayar TEXT NOT NULL DEFAULT 'lunas' CHECK (cara_bayar IN ('lunas', 'hutang', 'sebagian')),
  dibayar_sen INTEGER NOT NULL DEFAULT 0,
  sisa_sen INTEGER NOT NULL DEFAULT 0,
  status_bayar TEXT NOT NULL DEFAULT 'lunas' CHECK (status_bayar IN ('lunas', 'hutang', 'sebagian')),
  jatuh_tempo TEXT NOT NULL DEFAULT '',
  akun_id TEXT NOT NULL DEFAULT '',
  metode_bayar TEXT NOT NULL DEFAULT 'tunai',
  alasan_batal TEXT NOT NULL DEFAULT '',
  dibatalkan_oleh TEXT NOT NULL DEFAULT '',
  dibatalkan_at TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_tanggal ON pembelian (kedai, tanggal, created_at);
CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_supplier ON pembelian (kedai, supplier_id);
CREATE INDEX IF NOT EXISTS idx_pembelian_kedai_status_bayar ON pembelian (kedai, status, status_bayar, jatuh_tempo);

-- 34. pembelian_item (rincian item nota pembelian bahan & snapshot untuk pembatalan)
CREATE TABLE IF NOT EXISTS pembelian_item (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  pembelian_id TEXT NOT NULL,
  bahan_id TEXT NOT NULL,
  bahan_nama TEXT NOT NULL DEFAULT '',
  satuan TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL,
  harga_satuan REAL NOT NULL,
  subtotal_sen INTEGER NOT NULL DEFAULT 0,
  stok_sebelum REAL,
  stok_sesudah REAL NOT NULL DEFAULT 0,
  harga_beli_sebelum REAL,
  harga_beli_sesudah REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_nota ON pembelian_item (kedai, pembelian_id);
CREATE INDEX IF NOT EXISTS idx_pembelian_item_kedai_bahan ON pembelian_item (kedai, bahan_id, created_at);

-- 35. pembelian_bayar (riwayat pembayaran hutang supplier)
CREATE TABLE IF NOT EXISTS pembelian_bayar (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  pembelian_id TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  jumlah_sen INTEGER NOT NULL,
  metode TEXT NOT NULL DEFAULT 'tunai' CHECK (metode IN ('tunai', 'transfer', 'qr')),
  akun_id TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
  alasan_batal TEXT NOT NULL DEFAULT '',
  dibatalkan_oleh TEXT NOT NULL DEFAULT '',
  dibatalkan_at TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_nota ON pembelian_bayar (kedai, pembelian_id, status);
CREATE INDEX IF NOT EXISTS idx_pembelian_bayar_kedai_tanggal ON pembelian_bayar (kedai, tanggal);

-- 36. akun_uang (akun kas/bank/e-wallet per kedai)
CREATE TABLE IF NOT EXISTS akun_uang (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('kas', 'bank', 'ewallet')),
  saldo_awal_sen INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  catatan TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_akun_uang_kedai_jenis ON akun_uang (kedai, jenis, is_default, aktif);

-- 37. akun_mutasi (mutasi uang per akun; otomatis immutable, batal lewat sumbernya)
CREATE TABLE IF NOT EXISTS akun_mutasi (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  akun_id TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  arah TEXT NOT NULL CHECK (arah IN ('masuk', 'keluar')),
  jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
  jenis TEXT NOT NULL CHECK (jenis IN ('penjualan', 'pembelian_lunas', 'pembelian_bayar', 'transfer', 'biaya')),
  ref_jenis TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  mutasi_key TEXT UNIQUE,
  transfer_grup_id TEXT NOT NULL DEFAULT '',
  keterangan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
  alasan_batal TEXT NOT NULL DEFAULT '',
  dibatalkan_oleh TEXT NOT NULL DEFAULT '',
  dibatalkan_at TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_akun_tgl ON akun_mutasi (kedai, akun_id, tanggal, created_at);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_ref ON akun_mutasi (kedai, ref_jenis, ref_id);
CREATE INDEX IF NOT EXISTS idx_akun_mutasi_kedai_transfer ON akun_mutasi (kedai, transfer_grup_id);

-- 38. biaya_kategori (kategori biaya bawaan & custom per kedai)
CREATE TABLE IF NOT EXISTS biaya_kategori (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  is_bawaan INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(kedai, kode)
);
CREATE INDEX IF NOT EXISTS idx_biaya_kategori_kedai ON biaya_kategori (kedai, aktif, is_bawaan);

-- 39. biaya (catatan biaya per transaksi; otomatis jadi mutasi keluar di akun_mutasi)
CREATE TABLE IF NOT EXISTS biaya (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  kategori_kode TEXT NOT NULL,
  kategori_nama TEXT NOT NULL DEFAULT '',
  jumlah_sen INTEGER NOT NULL CHECK (jumlah_sen > 0),
  akun_id TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'batal')),
  alasan_batal TEXT NOT NULL DEFAULT '',
  dibatalkan_oleh TEXT NOT NULL DEFAULT '',
  dibatalkan_at TEXT NOT NULL DEFAULT '',
  oleh_nama TEXT NOT NULL DEFAULT '',
  mata_uang TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_biaya_kedai_tgl ON biaya (kedai, tanggal, status);
CREATE INDEX IF NOT EXISTS idx_biaya_kedai_kat ON biaya (kedai, kategori_kode, status);

-- 40. struk_counter (nomor urut struk tetap per kedai)
CREATE TABLE IF NOT EXISTS struk_counter (
  kedai TEXT PRIMARY KEY,
  last_no INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 40b. antrian_counter (nomor urut antrian harian D / T per kedai & tanggal)
CREATE TABLE IF NOT EXISTS antrian_counter (
  kedai TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  tipe TEXT NOT NULL CHECK (tipe IN ('D', 'T')),
  last_no INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (kedai, tanggal, tipe)
);

-- 41. einvoice_struk_ref (menjaga beberapa item dalam satu checkout berbagi nomor struk yang sama)
CREATE TABLE IF NOT EXISTS einvoice_struk_ref (
  kedai TEXT NOT NULL,
  checkout_key TEXT NOT NULL,
  no_struk TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (kedai, checkout_key)
);

-- 42. einvoice_rekap_log (riwayat unduhan CSV rekap e-Invoice bulanan per kedai)
CREATE TABLE IF NOT EXISTS einvoice_rekap_log (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  bulan TEXT NOT NULL,
  downloaded_at TEXT NOT NULL,
  oleh_nama TEXT NOT NULL DEFAULT '',
  UNIQUE (kedai, bulan)
);
CREATE INDEX IF NOT EXISTS idx_einvoice_rekap_log_kedai ON einvoice_rekap_log (kedai, bulan);

-- 43. einvoice_myinvois_config (kredensial MyInvois Malaysia terenkripsi AES-256-GCM)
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

-- 44. einvoice_submissions (riwayat pengiriman e-Invoice ke MyInvois per struk)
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

-- 45. payment_proof_index (indeks ringan bukti transfer & referensi R2 tanpa base64)
CREATE TABLE IF NOT EXISTS payment_proof_index (
  id TEXT PRIMARY KEY,
  pesanan_id TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('perpanjang', 'addon')),
  kode_warung TEXT NOT NULL,
  nomor_pesanan TEXT NOT NULL DEFAULT '',
  bukti_hash TEXT NOT NULL DEFAULT '',
  nomor_rujukan_normalisasi TEXT NOT NULL DEFAULT '',
  nominal REAL,
  tanggal_resi TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL DEFAULT '',
  proof_url TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Menunggu Verifikasi',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (jenis, pesanan_id)
);
CREATE INDEX IF NOT EXISTS idx_ppi_bukti_hash ON payment_proof_index (bukti_hash);
CREATE INDEX IF NOT EXISTS idx_ppi_rujukan_norm ON payment_proof_index (nomor_rujukan_normalisasi);
CREATE INDEX IF NOT EXISTS idx_ppi_status ON payment_proof_index (status);
CREATE INDEX IF NOT EXISTS idx_ppi_kode_warung ON payment_proof_index (kode_warung);
CREATE INDEX IF NOT EXISTS idx_ppi_r2_key ON payment_proof_index (r2_key);

