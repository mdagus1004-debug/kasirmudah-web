-- fix-d1.sql FINAL — pakai yang ini saja
-- Database: kasirmudah

ALTER TABLE licenses RENAME TO licenses_old;

CREATE TABLE licenses (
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
  katalog INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO licenses (id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, paket, max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, created_at, updated_at)
SELECT id, kode_warung, nama_warung, email_pembeli, pin_bos, aktif, sampai_tanggal, tier, periode, '', max_kasir, max_pelayan, max_dapur, max_staf_dapur, max_meja, max_menu, katalog, created_at, updated_at FROM licenses_old;

DROP TABLE licenses_old;

CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, meja TEXT NOT NULL, menu TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'baru', harga TEXT NOT NULL DEFAULT '0', total TEXT NOT NULL DEFAULT '0', harga_asli INTEGER NOT NULL DEFAULT 0, diskon INTEGER NOT NULL DEFAULT 0, pelayan TEXT NOT NULL DEFAULT '', kasir TEXT NOT NULL DEFAULT '', bayar TEXT NOT NULL DEFAULT '', items TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS menus (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama TEXT NOT NULL, harga INTEGER NOT NULL, modal INTEGER NOT NULL DEFAULT 0, dapur TEXT NOT NULL DEFAULT '', kategori TEXT NOT NULL DEFAULT 'Makanan', stok INTEGER NOT NULL DEFAULT 50, diskon INTEGER NOT NULL DEFAULT 0, foto_url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS mejas (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS stafs (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama TEXT NOT NULL, peran TEXT NOT NULL, pin TEXT NOT NULL, dapur TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS dapurs (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, nama TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS logs (id TEXT PRIMARY KEY, kedai TEXT NOT NULL, aksi TEXT NOT NULL DEFAULT 'INFO', detail TEXT NOT NULL DEFAULT '', oleh TEXT NOT NULL DEFAULT '', dari TEXT NOT NULL DEFAULT '', ke TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, "key" TEXT NOT NULL UNIQUE, value TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS addon_requests (id TEXT PRIMARY KEY, kode_warung TEXT NOT NULL, email_pembeli TEXT NOT NULL DEFAULT '', jenis_addon TEXT NOT NULL, paket TEXT NOT NULL DEFAULT '', jumlah_lama INTEGER NOT NULL DEFAULT 0, jumlah_baru INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'menunggu', tanggal_bayar TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS perpanjang_requests (id TEXT PRIMARY KEY, kode_warung TEXT NOT NULL, email_pembeli TEXT NOT NULL DEFAULT '', paket TEXT NOT NULL, tambah_hari INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'menunggu', tanggal_bayar TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS pengaturan (id TEXT PRIMARY KEY, kedai TEXT NOT NULL UNIQUE, nama_warung TEXT NOT NULL DEFAULT '', status_buka TEXT NOT NULL DEFAULT 'Buka', no_wa TEXT NOT NULL DEFAULT '', qr_bayar_url TEXT NOT NULL DEFAULT '', katalog_aktif INTEGER NOT NULL DEFAULT 1, jam_buka TEXT NOT NULL DEFAULT '', banner_promo TEXT NOT NULL DEFAULT '', no_rekening TEXT NOT NULL DEFAULT '', nama_bank TEXT NOT NULL DEFAULT '', nama_pemilik TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));
CREATE TABLE IF NOT EXISTS otp_codes (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, code TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')));

CREATE INDEX IF NOT EXISTS idx_orders_kedai ON orders (kedai);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_meja_status ON orders (kedai, meja, status);
CREATE INDEX IF NOT EXISTS idx_orders_kedai_created ON orders (kedai, created_at);
CREATE INDEX IF NOT EXISTS idx_menus_kedai ON menus (kedai);
CREATE INDEX IF NOT EXISTS idx_mejas_kedai ON mejas (kedai);
CREATE INDEX IF NOT EXISTS idx_stafs_kedai ON stafs (kedai);
CREATE INDEX IF NOT EXISTS idx_dapurs_kedai ON dapurs (kedai);
CREATE INDEX IF NOT EXISTS idx_logs_kedai_created ON logs (kedai, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_settings_key ON settings ("key");
CREATE INDEX IF NOT EXISTS idx_licenses_kode ON licenses (kode_warung);
CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses (email_pembeli);
CREATE INDEX IF NOT EXISTS idx_addon_requests_status ON addon_requests (status);
CREATE INDEX IF NOT EXISTS idx_addon_requests_kode ON addon_requests (kode_warung);
CREATE INDEX IF NOT EXISTS idx_perpanjang_requests_status ON perpanjang_requests (status);
CREATE INDEX IF NOT EXISTS idx_perpanjang_requests_kode ON perpanjang_requests (kode_warung);
CREATE INDEX IF NOT EXISTS idx_pengaturan_kedai ON pengaturan (kedai);
CREATE INDEX IF NOT EXISTS idx_otp_codes_email ON otp_codes (email);
