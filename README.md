# kasirmudah-web


## Deploy Cloudflare

Aplikasi ini dideploy menggunakan **Wrangler Worker + Static Assets** (`worker.mjs` & `wrangler.toml`), **BUKAN** Cloudflare Pages preset Node/Express.
Untuk menjalankan Worker dan aset statis secara lokal, gunakan perintah `npx wrangler dev` (bukan untuk deploy produksi ke Cloudflare).

### Prasyarat & Resource Cloudflare
1. Buat KV namespace untuk sesi admin & rate-limit, lalu isi `id` pada `[[kv_namespaces]]` (`binding = "ADMIN_KV"`) di `wrangler.toml`:
   ```bash
   npx wrangler kv namespace create ADMIN_KV
   ```
2. Buat R2 bucket untuk backup persisten & terjadwal (setiap 6 jam via cron `0 */6 * * *`):
   ```bash
   npx wrangler r2 bucket create warungku-backups
   ```

### Secret yang Wajib Diset
Set secret berikut di Cloudflare Worker melalui terminal sebelum deploy (jangan taruh di `wrangler.toml` atau git):
- `ADMIN_PASSWORD` — password login panel admin (`admin_perpanjang.html`)
- `APPWRITE_API_KEY` — API key server Appwrite dengan izin baca/tulis tabel & user
- `PAYMENT_WEBHOOK_SECRET` — secret verifikasi webhook pembayaran (`/api/webhook/payment`)

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put APPWRITE_API_KEY
npx wrangler secret put PAYMENT_WEBHOOK_SECRET
```

### Perintah Deploy
```bash
npx wrangler deploy
```