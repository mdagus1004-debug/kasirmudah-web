# Panduan Backup & Restore D1 (`warung-1`) — KasirMudah

Dokumen ini merupakan runbook resmi sistem backup otomatis **Cloudflare D1 -> R2 (`warungku-backups`)** dengan anggaran terkunci.

---

## 1. Arsitektur & Aturan Budget Terkunci

- **Jadwal Cron**: `0 19 * * *` (UTC), yaitu **03:00 MYT / 02:00 WIB** setiap malam (`[limits] cpu_ms = 300000` di `wrangler.toml`).
- **1x Export per Malam (Koreksi 3)**: Worker memanggil Cloudflare D1 REST API `POST /export` **maksimal 1 kali per malam**. Output dari `signed_url` langsung dialirkan melalui `CompressionStream('gzip')` + penghitungan SHA-256 streaming ke R2 Multipart Upload tanpa buffering seluruh file di memori.
- **Struktur Prefix R2**:
  - `daily/YYYY-MM-DD.sql.gz` — backup harian (tidak pernah menimpa key tanggal yang sama; jika sudah ada, worker berhenti dan mencatat `BACKUP_SKIP`).
  - `weekly/YYYY-Www.sql.gz` — dibuat tiap **Senin** dengan **menyalin langsung dari `daily/` di R2** (tanpa export kedua).
  - `monthly/YYYY-MM.sql.gz` — dibuat tiap **tanggal 1** dengan **menyalin langsung dari `daily/` di R2** (tanpa export kedua).
  - `backup-meta/YYYY-MM-DD.json` — manifest verifikasi berisi `sha256` file `.sql.gz`, ukuran byte, durasi, dan `COUNT` tabel `licenses`, `orders`, `menus`.
- **Rem Pengaman (`BACKUP_FAIL`)**:
  - Ukuran file `.sql.gz` > **2 GB** -> upload multipart dibatalkan (`abort`), status `BACKUP_FAIL`.
  - Total ukuran bucket R2 > **25 GB** -> dihentikan sebelum/saat upload, status `BACKUP_FAIL`.
  - Durasi proses export/upload > **12 menit** -> dibatalkan, status `BACKUP_FAIL`.
  - Secret hilang atau D1 `/export` gagal -> dicatat ke tabel `logs` (`aksi = 'BACKUP_FAIL'`) dan mengirim alert email via Resend ke `BACKUP_ALERT_EMAIL`. Aplikasi kasir utama tetap berjalan normal tanpa error.
- **Endpoint Admin** (wajib sesi admin):
  - `GET /api/admin/backup/status` — melihat hasil backup terakhir, ukuran file, manifest, dan kelengkapan secret (boolean saja).
  - `POST /api/admin/backup/trigger` — memicu backup manual oleh admin.

---

## 2. Angka Pantauan Biaya & Kuota (Skala 300 Kedai)

- **KV Writes Gabungan (Koreksi 1)**: Pada Cloudflare Workers Paid, operasi `put` dan `delete` berbagi satu jatah **1.000.000 write/bulan**. Pada skala **300 kedai**, total gabungan KV writes + deletes berada di angka **~873.000 / 1.000.000 (~87% kuota)** — wajib dipantau secara berkala di dashboard Cloudflare. (Angka pantauan; tidak mengubah alur auth `c53d432`.)
- **Biaya Storage R2 (Koreksi 2)**: Cloudflare R2 memberi **10 GB gratis pertama** per bulan ($0,015/GB untuk kelebihannya). Contoh: jika total backup di bucket mencapai **11,5 GB**, yang dibayar hanya **1,5 GB** (`1,5 × $0,015 ≈ $0,0225/bulan`). Dengan batas rem bucket 25 GB, biaya R2 tetap sangat rendah.
- **Peringatan Database Hidup D1 (> 5 GB)**: Workers Paid mencakup **5 GB** storage D1. Jika ukuran database hidup `warung-1` melebihi **5 GB**, kelebihannya dikenakan biaya **$0,75/GB/bulan**. Pemangkasan/pengarsipan data `orders` lama **bukan** bagian dari putaran ini dan dijadwalkan pada putaran terpisah sebelum mendekati ambang 5 GB.

---

## 3. Inventaris Secret (Disimpan Pemilik di Luar Kode)

**Jangan pernah menuliskan nilai token/secret di kode, `wrangler.toml`, atau dokumen ini.** Simpan daftar & nilai aslinya di password manager pemilik:

| Nama Secret | Scope / Kegunaan | Lokasi Penyimpanan Resmi |
|---|---|---|
| `CF_API_TOKEN` | API Token Cloudflare (`Account > D1 > Edit`) untuk D1 `/export` | `wrangler secret put CF_API_TOKEN` + Password Manager Pemilik |
| `CF_ACCOUNT_ID` | Account ID Cloudflare milik akun D1 `warung-1` | `wrangler secret put CF_ACCOUNT_ID` + Password Manager Pemilik |
| `BACKUP_ALERT_EMAIL` | Alamat email penerima notifikasi `BACKUP_FAIL` | `wrangler secret put BACKUP_ALERT_EMAIL` + Password Manager Pemilik |
| `ADMIN_PASSWORD` | Login panel admin & endpoint `/api/admin/*` | `wrangler secret put ADMIN_PASSWORD` + Password Manager Pemilik |
| `RESEND_API_KEY` | Pengiriman email OTP & alert `BACKUP_FAIL` | `wrangler secret put RESEND_API_KEY` + Password Manager Pemilik |
| `PAYMENT_WEBHOOK_SECRET` | Verifikasi webhook pembayaran (jika aktif) | `wrangler secret put PAYMENT_WEBHOOK_SECRET` + Password Manager Pemilik |

---

## 4. Aturan Lifecycle R2 (Sudah Terpasang di Dashboard Cloudflare)

Di **Cloudflare Dashboard > R2 > `warungku-backups` > Settings > Object lifecycle rules**, 4 aturan berikut sudah terpasang dan tersimpan (jangan diubah tanpa konfirmasi):

1. **`daily-7-hari`**: Prefix `daily/` -> **Delete after `7` Days**.
2. **`weekly-28-hari`**: Prefix `weekly/` -> **Delete after `28` Days**.
3. **`monthly-365-hari`**: Prefix `monthly/` -> **Delete after `365` Days**.
4. **`backup-meta-365-hari`**: Prefix `backup-meta/` -> **Delete after `365` Days**.

Sumber tunggal di kode: `RETENTION_DAYS` / `RETENTION_POLICY` di `worker/backup.mjs`.

---

## 5. Enkripsi 7-Zip AES-256 untuk Salinan Bulanan Off-Site

Setiap awal bulan setelah backup tanggal 1 selesai:
1. Unduh file bulanan dan manifest:
   ```bash
   npx wrangler r2 object get warungku-backups/monthly/YYYY-MM.sql.gz --file=./YYYY-MM.sql.gz --remote
   npx wrangler r2 object get warungku-backups/backup-meta/YYYY-MM-01.json --file=./YYYY-MM-01.json --remote
   ```
2. Verifikasi SHA-256 terlebih dahulu memakai helper:
   ```bash
   node scripts/restore.mjs --gz ./YYYY-MM.sql.gz --manifest ./YYYY-MM-01.json --verify-only
   ```
3. Enkripsi dengan **7-Zip AES-256** (termasuk enkripsi nama file `-mhe=on`) sebelum disimpan ke penyimpanan offline/cold storage terpisah:
   ```bash
   7z a -t7z -m0=lzma2 -mx=5 -mhe=on -p kasirmudah-monthly-YYYY-MM.7z ./YYYY-MM.sql.gz ./YYYY-MM-01.json
   ```
4. Simpan passphrase 7-Zip di password manager pemilik (terpisah dari file `.7z`).

---

## 6. Runbook Restore

### A. Restore Tes Rutin (Ke Database Dummy)
1. Siapkan database D1 dummy sekali saja (misal `warung-1-restore-test`):
   ```bash
   npx wrangler d1 create warung-1-restore-test
   ```
2. Jalankan helper restore untuk tanggal tertentu (otomatis mengunduh `.sql.gz` + manifest dari R2, memverifikasi SHA-256, mengeksekusi SQL ke DB dummy, dan mencocokkan `COUNT` tabel `licenses`, `orders`, `menus`):
   ```bash
   node scripts/restore.mjs --date YYYY-MM-DD --dummy-db warung-1-restore-test
   ```
3. Jika **hash SHA-256 tidak cocok**, skrip akan berhenti dengan `HASH_MISMATCH` sebelum menyentuh database.

### B. Restore Darurat (Ke Database Produksi `warung-1`)
1. Pastikan penyebab insiden sudah dihentikan dan buat snapshot kondisi terakhir bila masih bisa diakses.
2. **Wajib uji dulu ke database dummy** (`warung-1-restore-test`) sesuai langkah 6A dan pastikan output `RESTORE_VERIFIED_OK`.
3. Setelah terverifikasi di database dummy, jalankan restore darurat ke `warung-1`:
   ```bash
   node scripts/restore.mjs --date YYYY-MM-DD --dummy-db warung-1 --allow-production
   ```
4. Cek kembali endpoint `GET /api/health` dan `GET /api/admin/backup/status` untuk memastikan aplikasi dan data kembali normal.
