# Panduan Deploy & Migrasi D1 Produksi

## Status D1 Produksi

- Database: **`warung-1`** (Cloudflare D1)
- Migrasi **`0001` sampai `0017`** (`0017_einvoice_myinvois.sql`) **sudah diterapkan** dan terverifikasi `ada` di D1 produksi (sinkronisasi manual Batch 1–4 telah selesai dijalankan melalui Console D1; file sementara `d1-sync-0003-0017.sql` sudah dihapus).

## Aturan Wajib Migrasi & Deploy

- Setiap migrasi baru **wajib dijalankan ke D1 produksi pada hari yang sama dengan deploy kodenya** (sebelum atau bersamaan dengan deploy, **tidak boleh ditunda**).
- Kode yang sudah live tanpa migrasi database-nya dapat membuat fitur gagal/error secara diam-diam.
- **Jangan mengubah** file migrasi lama (`0001`–`0017`) yang sudah berjalan; selalu tambahkan file migrasi baru dengan nomor urut berikutnya.

## Cara Menjalankan Migrasi Manual Lewat Console D1

1. Buka Cloudflare Dashboard → **Storage & Databases** → **D1** → **`warung-1`** → tab **Console**.
2. **Cek dulu** apakah tabel/kolom baru dari migrasi tersebut sudah ada (gunakan `sqlite_master` untuk tabel dan `pragma_table_info('<nama_tabel>')` untuk kolom).
3. Buka file migrasi baru di folder `migrations/`, salin seluruh isinya, tempel ke Console D1, lalu jalankan.
4. Jika file terlalu besar untuk dijalankan sekaligus di Console, jalankan bertahap per kelompok statement sesuai urutan nomor.
5. Setelah berhasil, **verifikasi ulang** bahwa semua tabel, kolom, dan (bila ada) `CHECK` constraint baru sudah benar-benar ada di D1.

## Peringatan Penting (SQLite / D1)

- SQLite **tidak memiliki `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`**.
- **Migrasi yang sama tidak boleh dijalankan dua kali** pada database yang sudah memiliki kolomnya karena akan error (`duplicate column name`).
- Selalu periksa status kolom/tabel terlebih dahulu sebelum menjalankan statement `ALTER TABLE`.
- Jika suatu migrasi melakukan rebuild tabel (`CREATE TABLE ..._new` → `INSERT` → `DROP` → `RENAME`), pastikan semua migrasi sebelumnya yang menambah kolom pada tabel tersebut sudah dijalankan lebih dulu, dan backup D1 bila memungkinkan (`npx wrangler d1 export warung-1 --remote --output backup.sql`).
