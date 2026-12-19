# RESTORE.md — Panduan Darurat Restore KasirMudah (Cloudflare D1 `warung-1`)

Tarik napas dulu. Jangan buru-buru menyentuh database produksi.
Backup sekarang **bukan** file JSON 12 tabel lagi — format resminya adalah **`.sql.gz` + manifest SHA-256** di bucket R2 `warungku-backups` (lihat `docs/BACKUP.md` dan `scripts/restore.mjs`).

---

## 0. Kapan Harus Berhenti dengan Selamat

Kalau ragu di tengah jalan, **STOP** di langkah mana pun sebelum langkah **Restore ke Produksi** (Bagian 4):
- Selama kamu memakai `--verify-only` atau `--dummy-db warung-1-restore-test`, **database produksi `warung-1` tidak tersentuh sama sekali**.
- `scripts/restore.mjs` otomatis **menolak** menulis ke `warung-1` kecuali kamu sengaja menambahkan `--allow-production`.
- Kalau muncul `HASH_MISMATCH`, **JANGAN lanjut**. Skrip berhenti sebelum mengeksekusi SQL.
- Untuk membatalkan proses di terminal, tekan `Ctrl + C`. Tidak ada data produksi yang berubah kalau kamu masih di Bagian 1–3.

---

## 1. Cek Lokasi & Tanggal Backup Terbaru

Format file di R2 `warungku-backups` (`worker.mjs` `runBackup`, cron `0 19 * * *` UTC = **03:00 MYT / 02:00 WIB**):
- Harian: `daily/YYYY-MM-DD.sql.gz` (retensi lifecycle 7 hari)
- Mingguan (Senin): `weekly/YYYY-Www.sql.gz` (retensi 28 hari)
- Bulanan (tanggal 1): `monthly/YYYY-MM.sql.gz` (retensi 365 hari)
- Manifest verifikasi: `backup-meta/YYYY-MM-DD.json` (berisi `sha256`, ukuran byte, dan `counts` tabel `licenses`, `orders`, `menus`)

Cek backup terakhir (tidak mengubah data):
1. Buka `https://kasirmudah.app/api/health` atau login ke panel admin lalu cek `GET /api/admin/backup/status`.
2. Catat **tanggal backup terakhir** (format `YYYY-MM-DD`, contoh: `2026-12-18`).
3. Pastikan kamu sudah login Wrangler di laptop/komputer:
   ```bash
   npx wrangler whoami
   ```
   Kalau belum login:
   ```bash
   npx wrangler login
   ```

---

## 2. Cek Hash File Backup Saja (Paling Aman, Tanpa Sentuh DB)

Ganti `YYYY-MM-DD` dengan tanggal backup yang mau dicek:

```bash
mkdir -p ./tmp-restore-check
npx wrangler r2 object get warungku-backups/daily/YYYY-MM-DD.sql.gz --file=./tmp-restore-check/YYYY-MM-DD.sql.gz --remote
npx wrangler r2 object get warungku-backups/backup-meta/YYYY-MM-DD.json --file=./tmp-restore-check/YYYY-MM-DD.json --remote
node scripts/restore.mjs --gz ./tmp-restore-check/YYYY-MM-DD.sql.gz --manifest ./tmp-restore-check/YYYY-MM-DD.json --verify-only
```

- **Bukti lulus:** muncul `RESTORE_VERIFIED_OK` dengan `"verifyOnly":true` dan `"verifiedHash":"..."`.
- **Kalau gagal (`HASH_MISMATCH`):** STOP. File rusak atau tidak cocok manifest. Coba tanggal backup satu hari sebelumnya.

---

## 3. Uji Restore ke Database Dummy (TIDAK Menyentuh Produksi)

> **PENTING:** Langkah ini aman dijalankan kapan saja untuk uji rutin. Targetnya database terpisah `warung-1-restore-test`, bukan `warung-1`.

1. **Buat database dummy** (cukup sekali saja):
   ```bash
   npx wrangler d1 create warung-1-restore-test
   ```
   *(Kalau sudah pernah dibuat, lewati langkah ini.)*

2. **Jalankan helper restore ke database dummy:**
   ```bash
   node scripts/restore.mjs --date YYYY-MM-DD --dummy-db warung-1-restore-test
   ```
   *(Jika ingin memakai file dari folder lokal yang sudah diunduh di Bagian 2:)*
   ```bash
   node scripts/restore.mjs --gz ./tmp-restore-check/YYYY-MM-DD.sql.gz --manifest ./tmp-restore-check/YYYY-MM-DD.json --dummy-db warung-1-restore-test
   ```
   *(Jika ingin menguji salinan mingguan/bulanan di R2, tambahkan `--r2-key weekly/YYYY-Www.sql.gz` atau `--r2-key monthly/YYYY-MM.sql.gz`.)*

3. **Apa yang otomatis dilakukan `scripts/restore.mjs`:**
   - Mengunduh manifest `backup-meta/YYYY-MM-DD.json` dan file `.sql.gz` dari R2 `warungku-backups` ke folder temp.
   - Memverifikasi **SHA-256** file `.sql.gz` terhadap `manifest.sha256`. Jika beda 1 byte pun → berhenti dengan `HASH_MISMATCH`.
   - Melakukan gunzip ke file SQL sementara.
   - Mengeksekusi SQL ke `warung-1-restore-test`.
   - Menjalankan `SELECT COUNT(*)` untuk semua tabel yang ada di `manifest.counts` (`licenses`, `orders`, `menus`) dan mencocokkannya satu per satu.
   - Menghapus file SQL sementara dan folder temp saat selesai.

4. **Bukti lulus uji dummy:**
   - Output terminal berisi **`RESTORE_VERIFIED_OK`**, dengan `expectedCounts` dan `actualCounts` sama persis.
   - Tidak ada `HASH_MISMATCH` maupun `COUNT_MISMATCH`.

5. **Bersihkan file sementara lokal** setelah selesai:
   ```bash
   rm -rf ./tmp-restore-check
   ```

*(Catatan: jika database dummy sudah berisi tabel dari uji lama dan eksekusi `CREATE TABLE` / `INSERT` bentrok, hapus dulu DB dummy lalu buat ulang dengan `npx wrangler d1 delete warung-1-restore-test && npx wrangler d1 create warung-1-restore-test`. **Periksa nama DB dua kali — jangan sampai salah ketik `warung-1`.**)*

---

## 4. Restore Darurat ke Produksi `warung-1`

> **PERINGATAN — MENIMPA DATA PRODUKSI**
> Perintah di bawah ini menulis langsung ke database hidup `warung-1`.
> Data yang masuk **setelah** jam backup `YYYY-MM-DD` (03:00 MYT / 02:00 WIB) **tidak ada** di file backup ini.
> **Jangan pernah** jalankan langkah ini sebelum Bagian 3 lulus dengan `RESTORE_VERIFIED_OK`.

1. Pastikan sumber masalah (bug/hapus tidak sengaja) sudah dihentikan.
2. Catat dulu kondisi produksi saat ini (opsional bila DB masih terbaca) agar ada pegangan kalau perlu investigasi.
3. Pastikan Bagian 3 (`warung-1-restore-test`) sudah keluar **`RESTORE_VERIFIED_OK`**.
4. Jalankan restore produksi dengan flag pengaman eksplisit:
   ```bash
   node scripts/restore.mjs --date YYYY-MM-DD --dummy-db warung-1 --allow-production
   ```
5. Tunggu sampai muncul **`RESTORE_VERIFIED_OK`**.
6. Verifikasi cepat:
   - Buka `https://kasirmudah.app/api/health` — pastikan status sehat.
   - Login ke `admin_perpanjang.html` — cek jumlah kedai dan status backup.
   - Login sebagai bos di salah satu kedai — cek menu, pesanan, dan stok.
7. Kalau di tengah jalan muncul `COUNT_MISMATCH` atau error SQL:
   - **Berhenti**, jangan ulangi perintah secara membabi buta.
   - Simpan pesan error lengkap dari terminal.
   - Cek isi tabel di `warung-1` (baca saja):
     ```bash
     npx wrangler d1 execute warung-1 --remote --command="SELECT 'licenses' AS tbl, COUNT(*) AS cnt FROM licenses UNION ALL SELECT 'orders', COUNT(*) FROM orders UNION ALL SELECT 'menus', COUNT(*) FROM menus;"
     ```

---

## 5. Catatan Enkripsi Salinan Bulanan Off-Site

Sesuai `docs/BACKUP.md` Bagian 5, salinan bulanan (`monthly/YYYY-MM.sql.gz` + `backup-meta/YYYY-MM-01.json`) diverifikasi SHA-256 lalu dienkripsi 7-Zip AES-256 (`-mhe=on`) sebelum disimpan offline. Saat memulihkan dari file `.7z`, ekstrak dulu ke folder lokal, lalu jalankan perintah **Bagian 2** dan **Bagian 3** menggunakan `--gz` dan `--manifest`.
