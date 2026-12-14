# Panduan Drill Restore Backup WarungKu (Staging)

Dokumen ini menjelaskan langkah pemulihan (*restore*) data WarungKu dari file backup JSON terjadwal ke database *staging* Appwrite.

## 1. Lokasi & Retensi File Backup
- File backup otomatis disimpan server di direktori privat `private_backups/` (di luar static HTTP server; akses HTTP ke `/private_backups/*` mengembalikan `404`).
- Format nama file: `backup-YYYY-MM-DDTHH-MM-SS-SSSZ.json`
- Retensi otomatis: **7 hari** (file lebih lama dari 7 hari dihapus otomatis setelah backup sukses).
- Tabel yang dicakup (10 tabel):
  1. `orders` (`6b0eba8800128647bee8`)
  2. `menus` (`6b0eb96e001b653b9591`)
  3. `mejas` (`6b0eba170013a89a10bc`)
  4. `stafs` (`6b0eba480019619d83cb`)
  5. `dapurs` (`6b0eb7cf002bd1fdbf55`)
  6. `logs` (`6b0f00a90020ec804e49`)
  7. `settings` (`6b1bd5ff003c6d5a0b83`)
  8. `licenses` (`6b0f0fee0023562e1174`)
  9. `addon_requests` (`6961e3e2000c1c5ba2e9`)
  10. `perpanjang_requests` (`6b1bd51a00283d4e9ca0`)

## 2. Prasyarat Drill Restore
1. Siapkan database Appwrite *staging* terpisah (`STAGING_DB_ID`) dengan 10 tabel dan ID tabel yang sama seperti `config.js`.
2. Pastikan environment variable tersedia di terminal/server:
   - `APPWRITE_ENDPOINT` (default: `https://sgp.cloud.appwrite.io/v1`)
   - `APPWRITE_PROJECT`
   - `APPWRITE_API_KEY` (key yang punya izin baca/tulis ke `STAGING_DB_ID`)
3. Cek status backup terakhir lewat `GET /api/health` pada bagian `backup.lastBackupAt` dan `backup.counts`.

## 3. Langkah Restore ke Staging
1. **Verifikasi isi file backup**:
   ```bash
   node -e "const d=require('./private_backups/<NAMA_FILE_BACKUP>.json'); console.log(d.createdAt, d.counts);"
   ```
2. **Jalankan restore ke database staging** menggunakan helper `restoreFromBackupFile` di `server.js` (wajib memakai `targetDbId` staging agar tidak menimpa produksi):
   ```bash
   node -e "
   const path = require('path');
   const { restoreFromBackupFile } = require('./server');
   (async () => {
     const res = await restoreFromBackupFile(
       path.join(__dirname, 'private_backups', '<NAMA_FILE_BACKUP>.json'),
       { targetDbId: '<STAGING_DB_ID>' }
     );
     console.log('RESTORE_OK', res);
   })();
   "
   ```
3. **Verifikasi jumlah baris (row count)**:
   Bandingkan output `res.counts` dari hasil restore dengan `counts` pada file backup sumber dan jumlah baris di Appwrite Console database staging. Pastikan seluruh 10 tabel memiliki jumlah row yang cocok persis.
4. **Uji fungsional ringan di staging**:
   Arahkan environment staging ke `<STAGING_DB_ID>`, lalu buka aplikasi (`index.html`, `kasir.html`, `bos.html`, `admin_perpanjang.html`) untuk memastikan data order, menu, lisensi, dan rekap tampil normal.
