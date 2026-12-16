# Panduan Restore Backup WarungKu (Cloudflare D1 `warung-1`)

Dokumen ini menjelaskan langkah pemulihan (*restore*) data WarungKu dari file backup JSON di R2 (`warungku-backups`) ke database Cloudflare D1 `warung-1` menggunakan `wrangler`.

## 1. Lokasi & Format File Backup
- File backup otomatis disimpan Worker ke bucket R2 `warungku-backups` (`binding = "BACKUP_BUCKET"` di `wrangler.toml`) setiap 6 jam (`0 */6 * * *`) atau manual lewat `POST /api/admin/backup/run` (wajib login sesi admin).
- Format nama file di R2: `backup-YYYY-MM-DDTHH-MM-SS-SSSZ.json`
- Retensi acuan: **7 hari**.
- Tabel yang dicakup (12 tabel):
  1. `orders`
  2. `menus`
  3. `mejas`
  4. `stafs`
  5. `dapurs`
  6. `logs`
  7. `settings`
  8. `licenses`
  9. `addon_requests`
  10. `perpanjang_requests`
  11. `pengaturan`
  12. `otp_codes`

## 2. Prasyarat Restore
1. Pastikan `wrangler` sudah login (`npx wrangler login`) dan `wrangler.toml` sudah mengarah ke D1 `database_name = "warung-1"` serta R2 `bucket_name = "warungku-backups"`.
2. Cek status backup terakhir lewat endpoint `GET /api/health` pada bagian `backup.lastBackupAt`, `backup.counts`, dan `backup.totalRows`.
3. Jika database D1 target masih kosong, terapkan skema tabel terlebih dahulu:
   ```bash
   npx wrangler d1 execute warung-1 --remote --file=./schema.sql
   ```
   *(Ganti `--remote` menjadi `--local` jika melakukan uji restore di D1 lokal bersama `npx wrangler dev`.)*

## 3. Langkah Restore ke D1 `warung-1`
1. **Unduh file backup JSON dari R2 (`warungku-backups`)**:
   ```bash
   npx wrangler r2 object get warungku-backups/<NAMA_FILE_BACKUP>.json --file=./<NAMA_FILE_BACKUP>.json --remote
   ```
2. **Verifikasi isi dan jumlah baris file backup**:
   ```bash
   node -e "const d=require('./<NAMA_FILE_BACKUP>.json'); console.log(d.createdAt, d.totalRows, d.counts);"
   ```
3. **Konversi JSON backup menjadi file SQL sementara (`restore.sql`)**:
   ```bash
   node -e "
   const fs = require('fs');
   const bak = JSON.parse(fs.readFileSync('./<NAMA_FILE_BACKUP>.json', 'utf8'));
   const esc = (v) => v === null || v === undefined ? 'NULL' : (typeof v === 'number' ? String(v) : (typeof v === 'boolean' ? (v ? '1' : '0') : \"'\" + String(v).replace(/'/g, \"''\") + \"'\"));
   const out = [];
   for (const tbl of bak.tableNames || Object.keys(bak.tables || {})) {
     for (const raw of (bak.tables && bak.tables[tbl]) || []) {
       const row = { ...raw };
       if (!row.id && row.\$id) row.id = row.\$id;
       if (!row.created_at && row.\$createdAt) row.created_at = row.\$createdAt;
       if (!row.updated_at && row.\$updatedAt) row.updated_at = row.\$updatedAt;
       delete row.\$id; delete row.\$createdAt; delete row.\$updatedAt;
       const cols = Object.keys(row);
       if (!cols.length) continue;
       const colSql = cols.map((c) => '\"' + c + '\"').join(', ');
       const valSql = cols.map((c) => esc(row[c])).join(', ');
       out.push('INSERT OR REPLACE INTO \"' + tbl + '\" (' + colSql + ') VALUES (' + valSql + ');');
     }
   }
   fs.writeFileSync('./restore.sql', out.join('\n') + '\n');
   console.log('SQL statements:', out.length);
   "
   ```
4. **Jalankan file `restore.sql` ke D1 `warung-1`**:
   ```bash
   npx wrangler d1 execute warung-1 --remote --file=./restore.sql
   ```
5. **Verifikasi jumlah baris (row count) di D1 `warung-1`**:
   Bandingkan jumlah baris setiap tabel dengan `counts` di file backup JSON:
   ```bash
   npx wrangler d1 execute warung-1 --remote --command="SELECT 'orders' AS tbl, COUNT(*) AS n FROM orders UNION ALL SELECT 'menus', COUNT(*) FROM menus UNION ALL SELECT 'mejas', COUNT(*) FROM mejas UNION ALL SELECT 'stafs', COUNT(*) FROM stafs UNION ALL SELECT 'dapurs', COUNT(*) FROM dapurs UNION ALL SELECT 'logs', COUNT(*) FROM logs UNION ALL SELECT 'settings', COUNT(*) FROM settings UNION ALL SELECT 'licenses', COUNT(*) FROM licenses UNION ALL SELECT 'addon_requests', COUNT(*) FROM addon_requests UNION ALL SELECT 'perpanjang_requests', COUNT(*) FROM perpanjang_requests UNION ALL SELECT 'pengaturan', COUNT(*) FROM pengaturan UNION ALL SELECT 'otp_codes', COUNT(*) FROM otp_codes;"
   ```
6. **Bersihkan file sementara & uji fungsional ringan**:
   Hapus file `./<NAMA_FILE_BACKUP>.json` dan `./restore.sql` setelah selesai, lalu buka `index.html`, `kasir.html`, `bos.html`, dan `admin_perpanjang.html` untuk memastikan data order, menu, lisensi, dan pengaturan katalog tampil normal.
