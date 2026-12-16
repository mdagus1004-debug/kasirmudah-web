-- migration-sync-d1.sql
-- Migration aman untuk menyamakan tabel lama di Cloudflare D1 (warung-1) dengan schema.sql & worker.mjs
-- Tidak menghapus tabel dan tidak menghapus data warung yang sudah ada.
-- Catatan SQLite/D1:
--   1) Menggunakan constant DEFAULT ('', 0, 1) karena ALTER TABLE ... ADD COLUMN di SQLite
--      tidak mendukung non-constant expression seperti (strftime(...)).
--   2) Jika salah satu tabel sudah punya kolom tersebut, SQLite akan menolak perintah duplikat
--      ("duplicate column name"). Jalankan per blok tabel yang memang kurang, atau cek dulu:
--      PRAGMA table_info(dapurs);

-- 1. dapurs (penyebab error: table dapurs has no column named created_at)
ALTER TABLE dapurs ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE dapurs ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 2. mejas
ALTER TABLE mejas ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE mejas ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 3. stafs
ALTER TABLE stafs ADD COLUMN dapur TEXT NOT NULL DEFAULT '';
ALTER TABLE stafs ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE stafs ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 4. menus
ALTER TABLE menus ADD COLUMN modal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menus ADD COLUMN dapur TEXT NOT NULL DEFAULT '';
ALTER TABLE menus ADD COLUMN kategori TEXT NOT NULL DEFAULT 'Makanan';
ALTER TABLE menus ADD COLUMN stok INTEGER NOT NULL DEFAULT 50;
ALTER TABLE menus ADD COLUMN diskon INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menus ADD COLUMN foto_url TEXT NOT NULL DEFAULT '';
ALTER TABLE menus ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE menus ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 5. orders
ALTER TABLE orders ADD COLUMN harga_asli INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN diskon INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN pelayan TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN kasir TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN bayar TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN items TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 6. logs
ALTER TABLE logs ADD COLUMN oleh TEXT NOT NULL DEFAULT '';
ALTER TABLE logs ADD COLUMN dari TEXT NOT NULL DEFAULT '';
ALTER TABLE logs ADD COLUMN ke TEXT NOT NULL DEFAULT '';
ALTER TABLE logs ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE logs ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 7. settings
ALTER TABLE settings ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 8. licenses
ALTER TABLE licenses ADD COLUMN paket TEXT NOT NULL DEFAULT '';
ALTER TABLE licenses ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE licenses ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 9. addon_requests
ALTER TABLE addon_requests ADD COLUMN email_pembeli TEXT NOT NULL DEFAULT '';
ALTER TABLE addon_requests ADD COLUMN paket TEXT NOT NULL DEFAULT '';
ALTER TABLE addon_requests ADD COLUMN jumlah_lama INTEGER NOT NULL DEFAULT 0;
ALTER TABLE addon_requests ADD COLUMN jumlah_baru INTEGER NOT NULL DEFAULT 0;
ALTER TABLE addon_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'menunggu';
ALTER TABLE addon_requests ADD COLUMN tanggal_bayar TEXT NOT NULL DEFAULT '';
ALTER TABLE addon_requests ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE addon_requests ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 10. perpanjang_requests
ALTER TABLE perpanjang_requests ADD COLUMN email_pembeli TEXT NOT NULL DEFAULT '';
ALTER TABLE perpanjang_requests ADD COLUMN tambah_hari INTEGER NOT NULL DEFAULT 0;
ALTER TABLE perpanjang_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'menunggu';
ALTER TABLE perpanjang_requests ADD COLUMN tanggal_bayar TEXT NOT NULL DEFAULT '';
ALTER TABLE perpanjang_requests ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE perpanjang_requests ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 11. pengaturan
ALTER TABLE pengaturan ADD COLUMN jam_buka TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN banner_promo TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN no_rekening TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN nama_bank TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN nama_pemilik TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE pengaturan ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

-- 12. otp_codes
ALTER TABLE otp_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE otp_codes ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE otp_codes ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
