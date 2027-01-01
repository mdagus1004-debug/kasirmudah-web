# Pemetaan Lengkap Script vs Cloudflare (`kasirmudah`)

Dokumen ini memetakan seluruh skema database D1, binding Cloudflare Worker, nama variabel/secret (tanpa isi nilai), dan file migrasi SQL yang dipakai oleh script proyek **KasirMudah** terhadap konfigurasi Cloudflare (`wrangler.toml`, `schema.sql`, `migrations/0001–0027`, `worker.mjs`, `worker/*.mjs`, dan `.env.example`).

> **Catatan Kejujuran Status:**
> - Lingkungan ini tidak terhubung langsung ke akun Cloudflare/D1 remote.
> - Status **`SUDAH ADA`** hanya diberikan untuk migrasi/kolom `0001–0017` yang **secara eksplisit tercatat sudah diterapkan dan terverifikasi** di `docs/DEPLOY.md`.
> - Status **`BELUM ADA`** diberikan untuk `licenses.layar_token` / `0027_licenses_layar_token.sql` karena gejala error produksi `HTTP 500` pada `/api/layar-token-get` cocok dengan ketiadaan kolom tersebut (tetap konfirmasi lewat perintah `wrangler` di bawah; kode di `worker/lisensi.mjs` juga sudah memiliki pengaman auto-migrate `ensureLayarTokenColumn()`).
> - Item remote lain yang tidak bisa dicek langsung ditandai **`BELUM DIPASTIKAN`** agar tidak ada klaim `SUDAH ADA` yang belum terverifikasi.
> - Tidak ada nilai secret apa pun yang ditulis di file ini — hanya nama variabel.
> - Tidak ada perubahan fitur, keamanan nomor 1/2/3, 7 tutorial, atau database D1 yang dilakukan.
> - Perbandingan lokal `schema.sql` vs hasil menjalankan `migrations/0001–0027` secara berurutan: **0 perbedaan** (46 tabel, 556 kolom identik).

## Ringkasan Jumlah Status

| Bagian | SUDAH ADA | BELUM ADA | TIDAK DIPAKAI LAGI | BELUM DIPASTIKAN | Total Baris |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tabel 1: D1 - Tabel dan Kolom | 514 | 1 | 0 | 41 | 556 |
| Tabel 2: Binding Worker | 0 | 0 | 0 | 6 | 6 |
| Tabel 3: Variabel dan Secret | 0 | 0 | 2 | 18 | 20 |
| Tabel 4: File Migrasi SQL | 17 | 1 | 0 | 9 | 27 |
| **Total Keseluruhan** | **531** | **2** | **2** | **74** | **609** |

---

## Tabel 1: D1 - Tabel dan Kolom

Mencakup seluruh **46 tabel** dan **556 kolom** dari `schema.sql` dan `migrations/0001–0027`.

| Nama Tabel | Nama Kolom | Dipakai di file apa | Status di D1 | Tindakan |
| --- | --- | --- | --- | --- |
| `absensi_staf` | `id` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `kedai` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `staf_id` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `nama_staf` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `peran` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `tanggal` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `jam_masuk` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `jam_pulang` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `durasi_menit` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `dikoreksi_bos` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `catatan` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `jadwal_masuk` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `absensi_staf` | `jadwal_pulang` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `absensi_staf` | `telat_menit` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `absensi_staf` | `created_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `absensi_staf` | `updated_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0006`); verifikasi ulang jika perlu |
| `addon_requests` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `kode_warung` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `email_pembeli` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `jenis_addon` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `paket` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `jumlah_lama` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `jumlah_baru` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `status` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `tanggal_bayar` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `sampai_tanggal` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(addon_requests);` (berasal dari migrasi `0022`) |
| `addon_requests` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `addon_requests` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `akun_mutasi` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `akun_id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `tanggal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `arah` | `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `jumlah_sen` | `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `jenis` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `ref_jenis` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `ref_id` | `worker.mjs`, `worker/akun.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `mutasi_key` | `worker/akun.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `transfer_grup_id` | `worker/akun.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `keterangan` | `worker.mjs`, `worker/akun.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `status` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `alasan_batal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `dibatalkan_oleh` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `dibatalkan_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `oleh_nama` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(akun_mutasi);` (berasal dari migrasi `0018`) |
| `akun_mutasi` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_mutasi` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `nama` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `jenis` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `saldo_awal_sen` | `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `is_default` | `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `aktif` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `catatan` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `akun_uang` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `antrian_counter` | `kedai` | `worker/einvoice.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(antrian_counter);` (berasal dari migrasi `0026`) |
| `antrian_counter` | `tanggal` | `worker/einvoice.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(antrian_counter);` (berasal dari migrasi `0026`) |
| `antrian_counter` | `tipe` | `worker/einvoice.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(antrian_counter);` (berasal dari migrasi `0026`) |
| `antrian_counter` | `last_no` | `worker/einvoice.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(antrian_counter);` (berasal dari migrasi `0026`) |
| `antrian_counter` | `updated_at` | `worker/einvoice.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(antrian_counter);` (berasal dari migrasi `0026`) |
| `bahan` | `id` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `kedai` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `nama` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `satuan` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `stok` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `harga_beli` | `worker.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `ambang_menipis` | `worker.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(bahan);` (berasal dari migrasi `0020`) |
| `bahan` | `created_at` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `bahan` | `updated_at` | `worker.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `biaya` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `tanggal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `kategori_kode` | `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `kategori_nama` | `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `jumlah_sen` | `worker/akun.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `akun_id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `catatan` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `status` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `alasan_batal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `dibatalkan_oleh` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `dibatalkan_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `oleh_nama` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(biaya);` (berasal dari migrasi `0018`) |
| `biaya` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/keuangan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `id` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `kedai` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `kode` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `nama` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `is_bawaan` | `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `aktif` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `created_at` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `biaya_kategori` | `updated_at` | `worker.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0012`); verifikasi ulang jika perlu |
| `dapurs` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `dapurs` | `kedai` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `dapurs` | `nama` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `dapurs` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `dapurs` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `id` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `kedai` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `mode` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `client_id_enc` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `client_secret_enc` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `tin` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_myinvois_config` | `updated_at` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_rekap_log` | `id` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_rekap_log` | `kedai` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_rekap_log` | `bulan` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_rekap_log` | `downloaded_at` | `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_rekap_log` | `oleh_nama` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_struk_ref` | `kedai` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_struk_ref` | `checkout_key` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_struk_ref` | `no_struk` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_struk_ref` | `created_at` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `id` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `kedai` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `no_struk` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `order_ids_json` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `mode` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `status` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `uuid` | `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `submission_uid` | `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `long_id` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `validation_url` | `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `error_message` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `attempts` | `worker.mjs`, `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `sent_at` | `worker/einvoice-myinvois.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `created_at` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `einvoice_submissions` | `updated_at` | `worker.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0017`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `kedai` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `bulan` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `model` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `panggilan` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `prompt_tokens` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `completion_tokens` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `reasoning_tokens` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `biaya_rm` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_ai_usage` | `updated_at` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `id` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `kedai` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `tanggal` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `bahasa` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `sumber` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `keadaan_kemarin` | `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `prioritas_hari_ini` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `angka_dijaga` | `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `hasil_saran` | `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `ringkasan_json` | `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `status_respon` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `direspon_pada` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `oleh_nama` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_briefing` | `dibuat_pada` | `worker.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `kedai` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `sumber_jenis` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `referensi_id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `tanggal` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `jenis` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `target_id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `aksi_tipe` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `judul` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `keputusan` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `alasan` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `hasil_json` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `data_tipis` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_keputusan_riwayat` | `created_at` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `kedai` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `minggu_key` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `tanggal_mulai` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `tanggal_selesai` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `bahasa` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `sumber` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `judul` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `isi` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `sorotan_json` | `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_laporan_mingguan` | `dibuat_pada` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `kedai` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `jenis` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `target_id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `judul` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `isi` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `aksi` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `sumber` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `status` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `alasan_abaikan` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `dibuat_pada` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `diputuskan_pada` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_saran` | `oleh_nama` | `worker.mjs`, `worker/d1.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `id` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `kedai` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `pintu` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `bahasa` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `tingkat` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `tahap` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `jalur_json` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `riwayat_json` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `pilihan_json` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `tindakan_json` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `sumber` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `status_respon` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `direspon_pada` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `oleh_nama` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `version` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `created_at` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `updated_at` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `grow_select_sesi` | `expires_at` | `worker.mjs`, `worker/grow.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `jadwal_staf` | `id` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `kedai` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `staf_id` | `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `hari` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `aktif` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `jam_masuk` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `jam_pulang` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `jadwal_staf` | `updated_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0007`); verifikasi ulang jika perlu |
| `licenses` | `id` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `kode_warung` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `nama_warung` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `email_pembeli` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `pin_bos` | `worker.mjs`, `worker/d1.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `aktif` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `sampai_tanggal` | `worker.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `tier` | `worker.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `periode` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `paket` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_kasir` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_pelayan` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_dapur` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_staf_dapur` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_meja` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_menu` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `max_kiosk` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(licenses);` (berasal dari migrasi `0026`) |
| `licenses` | `katalog` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `status` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `induk_kode` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `addon_expires_json` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(licenses);` (berasal dari migrasi `0022`) |
| `licenses` | `layar_token` | `worker.mjs`, `worker/d1.mjs`, `worker/lisensi.mjs` | BELUM ADA | Jalankan migrasi `0027_licenses_layar_token.sql` (indikasi error HTTP 500 `/api/layar-token-get`; auto-migrate sudah ada di `worker/lisensi.mjs`, tetap verifikasi di D1) |
| `licenses` | `negara` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(licenses);` (berasal dari migrasi `0023`) |
| `licenses` | `mata_uang` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(licenses);` (berasal dari migrasi `0023`) |
| `licenses` | `created_at` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `licenses` | `updated_at` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/grow-nightly.mjs`, `worker/helpers.mjs`, `worker/lisensi.mjs`, `worker/pembayaran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `id` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `kedai` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `aksi` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `detail` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `oleh` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `dari` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `ke` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `created_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `logs` | `updated_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow.mjs`, `worker/komisi.mjs`, `worker/pembayaran.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `loyalty_config` | `id` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `kedai` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `aktif` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `poin_per_nominal` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `nominal_per_unit` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `nilai_tukar_sen` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `min_tukar_poin` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_config` | `updated_at` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `id` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `kedai` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `phone_norm` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `nama` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `poin_saldo` | `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `total_belanja_sen` | `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `total_kunjungan` | `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `created_at` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_customers` | `updated_at` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `id` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `kedai` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `customer_id` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `jenis` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `poin` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `ref_key` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `catatan` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `loyalty_ledger` | `created_at` | `worker.mjs`, `worker/loyalty.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `mejas` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `mejas` | `kedai` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `mejas` | `nama` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `mejas` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `mejas` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `id` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `kedai` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `nama` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `harga` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `modal` | `worker.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `dapur` | `worker.mjs`, `worker/d1.mjs`, `worker/grow-select.mjs`, `worker/menu.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `kategori` | `worker.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `stok` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `diskon` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `foto_url` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `cara_stok` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `ditandai_habis` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `ditandai_habis_oleh` | `worker.mjs`, `worker/d1.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `ditandai_habis_pada` | `worker.mjs`, `worker/d1.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `tampil_sisa_katalog` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `ambang_menipis` | `worker.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(menus);` (berasal dari migrasi `0021`) |
| `menus` | `created_at` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `menus` | `updated_at` | `worker.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/menu.mjs`, `worker/selisih-bahan.mjs`, `worker/sinkron-menu.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `meja` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-select.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `menu` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `menu_id` | `worker.mjs`, `worker/d1.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `qty` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `status` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `harga` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `total` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `harga_asli` | `worker.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `diskon` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `pelayan` | `worker.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `kasir` | `worker.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/grow-select.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `bayar` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/keuangan.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `items` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `sebab` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0005`); verifikasi ulang jika perlu |
| `orders` | `dibatalkan_oleh` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0005`); verifikasi ulang jika perlu |
| `orders` | `komisi_staf_id` | `worker.mjs`, `worker/d1.mjs`, `worker/komisi.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `orders` | `komisi_staf` | `worker.mjs`, `worker/d1.mjs`, `worker/komisi.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `orders` | `komisi_persen` | `worker.mjs`, `worker/d1.mjs`, `worker/komisi.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `orders` | `komisi_nominal` | `worker.mjs`, `worker/d1.mjs`, `worker/komisi.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `orders` | `lunas_at` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/komisi.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `orders` | `modal_snapshot` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `orders` | `no_struk` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `pajak_sen` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `pajak_label` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `pajak_persen` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `einvoice_minta` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `einvoice_wajib` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `einvoice_pembeli_json` | `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `orders` | `saluran` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_nama` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_order_no` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_komisen_persen` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_komisen_sen` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_markup_persen` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `saluran_harga_manual` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0014`); verifikasi ulang jika perlu |
| `orders` | `promo_platform` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0015`); verifikasi ulang jika perlu |
| `orders` | `ongkir_platform` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0015`); verifikasi ulang jika perlu |
| `orders` | `diskaun_platform` | `worker.mjs`, `worker/d1.mjs`, `worker/saluran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0015`); verifikasi ulang jika perlu |
| `orders` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(orders);` (berasal dari migrasi `0018`) |
| `orders` | `no_antrian` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/layar.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(orders);` (berasal dari migrasi `0026`) |
| `orders` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `orders` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/backup.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow-select.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/loyalty.mjs`, `worker/pesanan.mjs`, `worker/saluran.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `id` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `email` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `code` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `attempts` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `expires_at` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `created_at` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `otp_codes` | `updated_at` | `worker.mjs`, `worker/d1.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `id` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `kedai` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `negara` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_gateway_config);` (berasal dari migrasi `0024`) |
| `payment_gateway_config` | `aktif` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `provider` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `mode` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `api_key_enc` | `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `webhook_secret_enc` | `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `midtrans_webhook_secret_enc` | `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_gateway_config);` (berasal dari migrasi `0024`) |
| `payment_gateway_config` | `toyyibpay_webhook_secret_enc` | `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_gateway_config);` (berasal dari migrasi `0024`) |
| `payment_gateway_config` | `extra_json_enc` | `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_gateway_config` | `provider_keys_enc` | `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_gateway_config);` (berasal dari migrasi `0024`) |
| `payment_gateway_config` | `midtrans_va_channels` | `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_gateway_config);` (berasal dari migrasi `0024`) |
| `payment_gateway_config` | `updated_at` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `order_id` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `metode` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `amount_sen` | `worker.mjs`, `worker/akun.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `payment_ref` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_parts` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_parts);` (berasal dari migrasi `0018`) |
| `payment_parts` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/pesanan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `id` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `payment_ref` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `kedai` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `meja` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `order_ids_json` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `provider` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `provider_tx_id` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `amount_sen` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `currency` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `qr_string` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `qr_url` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `checkout_url` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `payment_method` | `worker.mjs`, `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_transactions);` (berasal dari migrasi `0025`) |
| `payment_transactions` | `bank_code` | `worker.mjs`, `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_transactions);` (berasal dari migrasi `0025`) |
| `payment_transactions` | `va_number` | `worker/gateway.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(payment_transactions);` (berasal dari migrasi `0025`) |
| `payment_transactions` | `meja_session_hash` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `status` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `issue_status` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0003`); verifikasi ulang jika perlu |
| `payment_transactions` | `issue_note` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0003`); verifikasi ulang jika perlu |
| `payment_transactions` | `received_amount_sen` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0003`); verifikasi ulang jika perlu |
| `payment_transactions` | `issue_resolved_at` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0004`); verifikasi ulang jika perlu |
| `payment_transactions` | `issue_resolved_by` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0004`); verifikasi ulang jika perlu |
| `payment_transactions` | `webhook_event_id` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `expires_at` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `paid_at` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `created_at` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `payment_transactions` | `updated_at` | `worker.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `pembelian` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `nomor` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `supplier_id` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `supplier_nama` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `tanggal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `total_sen` | `worker.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `catatan` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `status` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `cara_bayar` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian` | `dibayar_sen` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian` | `sisa_sen` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian` | `status_bayar` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian` | `jatuh_tempo` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian` | `akun_id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `pembelian` | `metode_bayar` | `worker/akun.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `pembelian` | `alasan_batal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `dibatalkan_oleh` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `dibatalkan_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `oleh_nama` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(pembelian);` (berasal dari migrasi `0018`) |
| `pembelian` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/selisih-bahan.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `kedai` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `pembelian_id` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `tanggal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `jumlah_sen` | `worker/akun.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `metode` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `akun_id` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0011`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `catatan` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `status` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `alasan_batal` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `dibatalkan_oleh` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `dibatalkan_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `oleh_nama` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `mata_uang` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(pembelian_bayar);` (berasal dari migrasi `0018`) |
| `pembelian_bayar` | `created_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_bayar` | `updated_at` | `worker.mjs`, `worker/akun.mjs`, `worker/d1.mjs`, `worker/keuangan.mjs`, `worker/pembelian.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0010`); verifikasi ulang jika perlu |
| `pembelian_item` | `id` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `kedai` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `pembelian_id` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `bahan_id` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `bahan_nama` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `satuan` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `qty` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `harga_satuan` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `subtotal_sen` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `stok_sebelum` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `stok_sesudah` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `harga_beli_sebelum` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `harga_beli_sesudah` | `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pembelian_item` | `created_at` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `pengaturan` | `id` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/helpers.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `kedai` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/helpers.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `nama_warung` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/helpers.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `status_buka` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `no_wa` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `qr_bayar_url` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `katalog_aktif` | `worker.mjs`, `worker/d1.mjs`, `worker/helpers.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `jam_buka` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `banner_promo` | `worker.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `no_rekening` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/gateway.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `nama_bank` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `nama_pemilik` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `created_at` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/helpers.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pengaturan` | `updated_at` | `worker.mjs`, `worker/customer-display.mjs`, `worker/d1.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/helpers.mjs`, `worker/komisi.mjs`, `worker/layar.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `id` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `kedai` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `menu_id` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `bahan_id` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `jenis` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `qty` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `stok_sebelum` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `stok_sesudah` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `sebab` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `ref_jenis` | `worker.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `ref_id` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `oleh_role` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `oleh_nama` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `pergerakan_stok` | `nilai_uang_sen` | `worker.mjs`, `worker/keuangan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(pergerakan_stok);` (berasal dari migrasi `0020`) |
| `pergerakan_stok` | `created_at` | `worker.mjs`, `worker/grow.mjs`, `worker/keuangan.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `kode_warung` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `email_pembeli` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `paket` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `tambah_hari` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `status` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `tanggal_bayar` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `perpanjang_requests` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/pembayaran.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `kedai` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `menu_id` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `bahan_id` | `worker.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `qty` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `satuan` | `worker.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `rincian_menu` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/menu.mjs`, `worker/stok.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `settings` | `id` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs`, `worker/lisensi.mjs`, `worker/menu.mjs`, `worker/pembayaran.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `settings` | `key` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs`, `worker/lisensi.mjs`, `worker/menu.mjs`, `worker/pembayaran.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `settings` | `value` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs`, `worker/lisensi.mjs`, `worker/menu.mjs`, `worker/pembayaran.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `settings` | `created_at` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs`, `worker/lisensi.mjs`, `worker/menu.mjs`, `worker/pembayaran.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `settings` | `updated_at` | `worker.mjs`, `worker/d1.mjs`, `worker/einvoice-myinvois.mjs`, `worker/einvoice.mjs`, `worker/error-messages.mjs`, `worker/gateway.mjs`, `worker/grow-nightly.mjs`, `worker/grow.mjs`, `worker/lisensi.mjs`, `worker/menu.mjs`, `worker/pembayaran.mjs`, `worker/saluran.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `id` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `kedai` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `nama` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `peran` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `pin` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `dapur` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `komisi_persen` | `worker.mjs`, `worker/d1.mjs`, `worker/komisi.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0008`); verifikasi ulang jika perlu |
| `stafs` | `created_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stafs` | `updated_at` | `worker.mjs`, `worker/absensi.mjs`, `worker/d1.mjs`, `worker/komisi.mjs`, `worker/toko.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0001`); verifikasi ulang jika perlu |
| `stok_opname` | `id` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `kedai` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `tanggal` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `oleh_role` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `oleh_nama` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `jumlah_item` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `jumlah_cocok` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `jumlah_lebih` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `jumlah_kurang` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `total_nilai_kurang_sen` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `total_nilai_lebih_sen` | `worker.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `rincian_json` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `stok_opname` | `created_at` | `worker.mjs`, `worker/selisih-bahan.mjs`, `worker/stok.mjs` | BELUM DIPASTIKAN | Cek dengan `PRAGMA table_info(stok_opname);` (berasal dari migrasi `0021`) |
| `struk_counter` | `kedai` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `struk_counter` | `last_no` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `struk_counter` | `updated_at` | `worker.mjs`, `worker/einvoice.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0013`); verifikasi ulang jika perlu |
| `suppliers` | `id` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `kedai` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `nama` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `hp` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `alamat` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `catatan` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `aktif` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `created_at` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `suppliers` | `updated_at` | `worker.mjs`, `worker/pembelian.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0009`); verifikasi ulang jika perlu |
| `table_groups` | `id` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `kedai` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `nama_grup` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `meja_utama` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `meja_list_json` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `aktif` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `dibuat_oleh` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `created_at` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `table_groups` | `updated_at` | `worker.mjs`, `worker/pesanan.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `id` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `kedai` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `payment_ref` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `provider` | `worker.mjs`, `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `event_key` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |
| `webhook_events` | `processed_at` | `worker/gateway.mjs` | SUDAH ADA | Aman menurut catatan `docs/DEPLOY.md` (migrasi `0002`); verifikasi ulang jika perlu |

**Perintah `wrangler` untuk mengecek Tabel 1 di D1 remote (`warung-1`):**

```bash
# Cek daftar semua tabel yang ada di D1 remote
npx wrangler d1 execute warung-1 --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"

# Cek daftar kolom pada tabel tertentu (contoh: licenses dan orders)
npx wrangler d1 execute warung-1 --remote --command "PRAGMA table_info(licenses);"
npx wrangler d1 execute warung-1 --remote --command "PRAGMA table_info(orders);"

# Ganti nama tabel untuk memeriksa tabel lain dari daftar di atas
npx wrangler d1 execute warung-1 --remote --command "PRAGMA table_info(<nama_tabel>);"
```

---

## Tabel 2: Binding Worker

Mencakup seluruh binding `env.*` yang dipakai di `worker.mjs` dan `worker/*.mjs` serta dikonfigurasi di `wrangler.toml`.

| Nama di Script | Nama di wrangler.toml | Nama di Dashboard Cloudflare | Status | Tindakan |
| --- | --- | --- | --- | --- |
| `env.DB` | `DB` | `warung-1` (D1, `2dc94108-66c4-4767-b0a1-23f86d14283c`) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml`; cek live dengan `wrangler d1 list` dan tab Bindings Worker |
| `env.ADMIN_KV` | `ADMIN_KV` | `ADMIN_KV` (KV, `0265495973054e03a492faaace00ff63`) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml`; cek live dengan `wrangler kv namespace list` |
| `env.BACKUP_BUCKET` | `BACKUP_BUCKET` | `warungku-backups` (R2 Bucket) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml`; cek live dengan `wrangler r2 bucket list` |
| `env.KEDAI_ROOM` | `KEDAI_ROOM` | `KedaiRoom` (Durable Object, migration tag `v1`, `new_sqlite_classes`) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml` dan diekspor di `worker.mjs`; cek di Dashboard Worker → Settings → Bindings |
| `env.ASSETS` | `ASSETS` | Static Assets (`directory = "./"`, `run_worker_first`) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml`; pastikan aset ikut terdeploy via `wrangler deploy` |
| `env.AI` | `AI` | Workers AI (`binding = "AI"`, dipakai `bacaResit()` di `worker/pembayaran.mjs`) | BELUM DIPASTIKAN | Sudah didefinisikan di `wrangler.toml`; cek di Dashboard Worker → Settings → Bindings bahwa Workers AI aktif |

> **Catatan:** Script **tidak** memakai nama generik `env.KV` atau `env.R2`; binding KV memakai nama `env.ADMIN_KV` dan binding R2 memakai nama `env.BACKUP_BUCKET`. Cron triggers di `wrangler.toml`: `0 18 * * *`, `0 19 * * *`, `0 * * * *`.

**Perintah `wrangler` untuk mengecek Tabel 2 di Cloudflare:**

```bash
npx wrangler d1 list
npx wrangler kv namespace list
npx wrangler r2 bucket list
npx wrangler deployments list
```

*(Untuk Durable Object `KEDAI_ROOM`, `ASSETS`, dan Workers AI `AI`, periksa juga di Dashboard Cloudflare → Workers & Pages → `kasirmudah` → Settings → Bindings.)*

---

## Tabel 3: Variabel dan Secret

Hanya mencantumkan **nama** variabel/secret (tidak pernah menuliskan isi nilainya). Mencakup `[vars]` di `wrangler.toml`, seluruh referensi `env.*` di Worker, dan seluruh entri di `.env.example`.

| Nama Variabel | Dipakai di file apa | Status di Cloudflare | Tindakan |
| --- | --- | --- | --- |
| `OTP_FROM_EMAIL` | `worker/alert.mjs`, `server.js` (`wrangler.toml` `[vars]`) | BELUM DIPASTIKAN | Sudah tertulis di `[vars]` `wrangler.toml`; cek di Dashboard Worker → Settings → Variables |
| `BACKUP_ALERT_EMAIL` | `worker/alert.mjs`, `worker/backup.mjs`, `server.js` (`wrangler.toml` `[vars]`) | BELUM DIPASTIKAN | Sudah tertulis di `[vars]` `wrangler.toml`; cek di Dashboard Worker → Settings → Variables |
| `ADMIN_PASSWORD` | `worker.mjs`, `worker/auth.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk login admin; cek nama ada di `wrangler secret list` |
| `ALLOW_LOOPBACK_ORIGIN` | `worker/helpers.mjs`, `server.js` | BELUM DIPASTIKAN | Opsional (umumnya hanya untuk pengujian lokal, tidak wajib di produksi) |
| `CF_ACCOUNT_ID` | `worker/backup.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk cron backup D1 otomatis ke R2; cek via `wrangler secret list` |
| `CF_API_TOKEN` | `worker/backup.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk cron backup D1 otomatis ke R2; cek via `wrangler secret list` |
| `CF_D1_DATABASE_ID` | `worker/backup.mjs`, `server.js` | BELUM DIPASTIKAN | Opsional (ada fallback `D1_DATABASE_ID` di `worker/backup.mjs`); cek via `wrangler secret list` |
| `GATEWAY_ENC_KEY` | `worker/gateway.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk enkripsi kredensial payment gateway & MyInvois; cek via `wrangler secret list` |
| `GROW_AI_API_KEY` | `worker/grow.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib jika fitur Grow AI aktif (atau gunakan `OPENROUTER_API_KEY` sebagai fallback) |
| `GROW_AI_BASE_URL` | `worker/grow.mjs`, `server.js` | BELUM DIPASTIKAN | Opsional; override endpoint API Grow AI |
| `MODEL_FLASH` | `worker/grow.mjs`, `server.js` | BELUM DIPASTIKAN | Opsional; nama model AI mode cepat untuk Grow |
| `MODEL_MAX` | `worker/grow.mjs`, `server.js` | BELUM DIPASTIKAN | Opsional; nama model AI mode lanjutan untuk Grow |
| `OPENROUTER_API_KEY` | `worker/grow.mjs`, `server.js` | BELUM DIPASTIKAN | Fallback jika `GROW_AI_API_KEY` belum diset |
| `PAYMENT_WEBHOOK_SECRET` | `worker.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk verifikasi webhook pembayaran lisensi; cek via `wrangler secret list` |
| `RESEND_API_KEY` | `worker.mjs`, `worker/alert.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib untuk kirim email OTP & alert lewat Resend; cek via `wrangler secret list` |
| `TELEGRAM_BOT_TOKEN` | `worker/alert.mjs`, `worker/backup.mjs`, `server.js` | BELUM DIPASTIKAN | Diperlukan jika notifikasi Telegram aktif; cek via `wrangler secret list` |
| `TELEGRAM_CHAT_ID` | `worker.mjs`, `worker/alert.mjs`, `worker/backup.mjs`, `server.js` | BELUM DIPASTIKAN | Diperlukan jika notifikasi Telegram aktif; cek via `wrangler secret list` |
| `TELEGRAM_WEBHOOK_SECRET` | `worker.mjs`, `server.js` | BELUM DIPASTIKAN | Wajib jika webhook bot Telegram dipakai; cek via `wrangler secret list` |
| `DEMO_NEGARA` | `server.js` (tidak dipakai di Worker Cloudflare) | TIDAK DIPAKAI LAGI | Hanya untuk seeding toko demo lokal di `server.js`; tidak perlu dipasang di Cloudflare |
| `PORT` | `server.js` (tidak dipakai di Worker Cloudflare & tidak ada di `.env.example`) | TIDAK DIPAKAI LAGI | Hanya untuk server Node.js lokal; tidak perlu dipasang di Cloudflare |

> **Catatan:** Workflow GitHub Actions (`.github/workflows/d1-migrations.yml` dan `.github/workflows/deploy.yml`) juga memakai `CLOUDFLARE_API_TOKEN` dan `CLOUDFLARE_ACCOUNT_ID`, tetapi keduanya adalah **GitHub Actions Secrets** (bukan secret Worker Cloudflare).

**Perintah `wrangler` untuk mengecek Tabel 3 di Cloudflare:**

```bash
# Menampilkan daftar nama secret yang sudah diset di Worker (nilai tidak ditampilkan)
npx wrangler secret list

# Untuk melihat teks/vars non-secret, cek di Dashboard Cloudflare → Workers & Pages → kasirmudah → Settings → Variables and Secrets
```

---

## Tabel 4: File Migrasi SQL

Diurutkan dari `0001` sampai `0027` (`migrations/`). Catatan di `README.md` masih menyebut `0017_einvoice_myinvois.sql`, namun di repo saat ini sudah ada **27 file migrasi**.

| Nama File Migrasi | Isi Singkat | Sudah Dijalankan ke D1? | Tindakan |
| --- | --- | --- | --- |
| `0001_baseline.sql` | Skema dasar 21 tabel (`orders`, `menus`, `mejas`, `stafs`, `dapurs`, `logs`, `settings`, `licenses`, `addon_requests`, `perpanjang_requests`, `pengaturan`, `otp_codes`, `bahan`, `rincian_menu`, `pergerakan_stok`, dan 6 tabel `grow_*`) | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0002_paket1_meja_order_bayar.sql` | Buat 8 tabel pembayaran/loyalty/grup meja (`payment_gateway_config`, `payment_transactions`, `webhook_events`, `payment_parts`, `table_groups`, `loyalty_config`, `loyalty_customers`, `loyalty_ledger`) | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0003_webhook_audit_fields.sql` | Tambah kolom audit webhook di `payment_transactions` (`issue_status`, `issue_note`, `received_amount_sen`) | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0004_payment_issue_resolve.sql` | Tambah kolom penyelesaian issue di `payment_transactions` (`issue_resolved_at`, `issue_resolved_by`) | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0005_order_batal_alasan.sql` | Tambah kolom alasan batal di `orders` (`sebab`, `dibatalkan_oleh`) | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0006_absensi_staf.sql` | Buat tabel `absensi_staf` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0007_jadwal_staf.sql` | Buat tabel `jadwal_staf` dan tambah `jadwal_masuk`, `jadwal_pulang`, `telat_menit` di `absensi_staf` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0008_komisi_staf.sql` | Tambah `komisi_persen` di `stafs` dan 5 kolom komisi/`lunas_at` di `orders` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0009_supplier_pembelian.sql` | Buat tabel `suppliers`, `pembelian`, `pembelian_item` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0010_hutang_supplier.sql` | Buat tabel `pembelian_bayar` dan tambah 5 kolom hutang/tempo di `pembelian` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0011_akun_uang_mutasi.sql` | Buat tabel `akun_uang`, `akun_mutasi`; tambah `modal_snapshot` di `orders` serta `akun_id`/`metode_bayar` di `pembelian` & `pembelian_bayar` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0012_biaya_laporan_keuangan.sql` | Buat tabel `biaya_kategori`, `biaya`, dan rebuild tabel `akun_mutasi` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0013_einvoice_readiness.sql` | Buat tabel `struk_counter`, `einvoice_struk_ref`, `einvoice_rekap_log`; tambah 7 kolom struk/pajak/e-Invoice di `orders` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0014_saluran_penjualan.sql` | Tambah 7 kolom saluran penjualan di `orders` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0015_saluran_promo_ongkir.sql` | Tambah 3 kolom promo/ongkir/diskaun platform di `orders` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0016_gateway_toyyibpay_xendit.sql` | Rebuild `payment_gateway_config` & `payment_transactions` untuk provider ToyyibPay & Xendit | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0017_einvoice_myinvois.sql` | Buat tabel `einvoice_myinvois_config` dan `einvoice_submissions` | SUDAH ADA | Sudah diterapkan menurut `docs/DEPLOY.md` (tetap cek via `wrangler d1 migrations list`) |
| `0018_mata_uang_transaksi.sql` | Tambah kolom `mata_uang` di `orders`, `payment_parts`, `pembelian`, `pembelian_bayar`, `akun_mutasi`, `biaya` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0019_paket_b_cara_stok_tidak_bahan_null.sql` | Rebuild `menus`, `bahan`, `pergerakan_stok`, `pembelian_item` (dukung mode stok `tidak` dan `bahan_id` nullable) | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0020_paket_e_ambang_nilai_buang.sql` | Tambah `bahan.ambang_menipis` dan `pergerakan_stok.nilai_uang_sen` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0021_paket_g_opname_ambang_menu.sql` | Tambah `menus.ambang_menipis`, rebuild `pergerakan_stok`, buat tabel `stok_opname` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0022_addon_masa_berlaku.sql` | Tambah `licenses.addon_expires_json` dan `addon_requests.sampai_tanggal` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0023_licenses_negara_mata_uang.sql` | Tambah `licenses.negara` dan `licenses.mata_uang` (+ backfill) | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0024_gateway_multi_provider_webhook_va.sql` | Tambah 5 kolom multi-provider/webhook secret/VA di `payment_gateway_config` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0025_payment_tx_va_fpx.sql` | Tambah `payment_method`, `bank_code`, `va_number` di `payment_transactions` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0026_kiosk_dan_antrian.sql` | Tambah `licenses.max_kiosk`, `orders.no_antrian`, dan buat tabel `antrian_counter` | BELUM DIPASTIKAN | Tidak tercatat di `docs/DEPLOY.md`; cek dulu dengan `wrangler d1 migrations list warung-1 --remote` sebelum menjalankan |
| `0027_licenses_layar_token.sql` | Tambah kolom `licenses.layar_token` | BELUM ADA | Indikasi kuat belum dijalankan (HTTP 500 `/api/layar-token-get`). Cek dulu lalu jalankan via `wrangler d1 migrations apply warung-1 --remote` atau Console D1 |

**Perintah `wrangler` untuk mengecek Tabel 4 di D1 remote (`warung-1`):**

```bash
# Lihat migrasi mana saja yang belum dijalankan ke D1 remote
npx wrangler d1 migrations list warung-1 --remote

# Cek riwayat migrasi yang tercatat di tabel d1_migrations
npx wrangler d1 execute warung-1 --remote --command "SELECT id, name, applied_at FROM d1_migrations ORDER BY id;"

# (Jika migrasi lama 0001–0017 dijalankan manual lewat Console D1, cocokkan kolom dengan PRAGMA table_info dulu sebelum menjalankan apply agar tidak muncul error duplicate column name!)
```
