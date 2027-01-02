-- SUDAH DITERAPKAN MANUAL OLEH BOS DI CONSOLE D1, JANGAN JALANKAN LAGI.
-- (Bos sudah rebuild tabel menus langsung di Console D1 database warung-1
--  dengan 18 kolom + CHECK (cara_stok IN ('porsi', 'resep', 'tidak')) + ambang_menipis.)
--
-- Migration 0031 (AMAN - HANYA tabel menus):
-- Tujuan: Menambahkan 'tidak' ke CHECK constraint menus.cara_stok
--         dari CHECK (cara_stok IN ('porsi', 'resep'))
--         menjadi CHECK (cara_stok IN ('porsi', 'resep', 'tidak'))
--         TANPA menghilangkan kolom ambang_menipis maupun kolom lain.
--
-- Tabel yang TIDAK disentuh (sudah aman di produksi warung-1):
-- - pergerakan_stok (nilai 'opname' sudah ada)
-- - bahan (kolom ambang_menipis sudah ada)
-- - pembelian_item (kolom stok_sebelum & stok_sesudah sudah ada)
--
-- CATATAN PENTING SEBELUM JALANKAN DI PRODUKSI:
-- Cek daftar kolom aktual tabel menus dengan:
--   PRAGMA table_info(menus);
-- Pastikan hanya 18 kolom di bawah ini yang ada di produksi.
-- Jika ada kolom tambahan (misal kolom lama foto/laris/created/updated),
-- TAMBAHKAN kolom tersebut ke CREATE TABLE menus_new, INSERT, dan SELECT
-- sebelum menjalankan migrasi ini.
--
-- File ini tidak memakai BEGIN/COMMIT eksplisit karena Cloudflare D1
-- membungkus setiap file migrasi dalam transaksi otomatis.

PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS menus_new;
DROP TABLE IF EXISTS _mig0031_guard;

-- 1. Buat tabel menus_new dengan 18 kolom sesuai schema.sql + CHECK baru
CREATE TABLE menus_new (
  id TEXT PRIMARY KEY,
  kedai TEXT NOT NULL,
  nama TEXT NOT NULL,
  harga REAL NOT NULL,
  modal REAL NOT NULL DEFAULT 0,
  dapur TEXT NOT NULL DEFAULT '',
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

-- 2. Salin seluruh data dari menus lama ke menus_new tanpa ubah data
INSERT INTO menus_new (
  id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url,
  cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada,
  tampil_sisa_katalog, ambang_menipis, created_at, updated_at
)
SELECT
  id, kedai, nama, harga, modal, dapur, kategori, stok, diskon, foto_url,
  cara_stok, ditandai_habis, ditandai_habis_oleh, ditandai_habis_pada,
  tampil_sisa_katalog, ambang_menipis, created_at, updated_at
FROM menus;

-- 3. Pengaman jumlah baris: jika COUNT(*) tidak sama, SQLite/D1 gagal & batal sebelum DROP TABLE menus
CREATE TABLE _mig0031_guard (
  old_cnt INTEGER NOT NULL,
  new_cnt INTEGER NOT NULL,
  CHECK (old_cnt = new_cnt)
);
INSERT INTO _mig0031_guard (old_cnt, new_cnt)
SELECT (SELECT COUNT(*) FROM menus), (SELECT COUNT(*) FROM menus_new);
DROP TABLE _mig0031_guard;

-- 4. Ganti tabel lama dengan menus_new dan buat ulang indeks
DROP TABLE menus;
ALTER TABLE menus_new RENAME TO menus;

CREATE INDEX IF NOT EXISTS idx_menus_kedai ON menus (kedai);
CREATE INDEX IF NOT EXISTS idx_menus_kedai_nama ON menus (kedai, nama);

PRAGMA foreign_keys = ON;
