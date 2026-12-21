# KasirMudah (`kasirmudah-web`)

Aplikasi kasir restoran (POS) berbasis web/PWA multi-peran (**Pemilik/Bos, Kasir, Pelayan, Dapur**) dengan katalog menu QR self-order, manajemen meja & gabung/split bayar, stok & modal resep, absensi/jadwal/komisi staf, supplier/pembelian/hutang, akun uang/biaya/laporan laba rugi & arus kas, loyalty pelanggan, saluran penjualan, dan e-Invoice.

## Arsitektur

- **Produksi**: **Cloudflare Worker + Static Assets** (`worker.mjs`, modul domain di `worker/*.mjs`, `wrangler.toml`) — **bukan** Cloudflare Pages preset Node/Express.
- **Tampilan (Frontend)**: HTML/CSS/JS vanilla PWA di root (`index.html`, `masuk.html`, `bos.html`, `kasir.html`, `pelayan.html`, `dapur.html`, `menu.html`, `perpanjang.html`, `tambahan.html`, `admin_perpanjang.html`, `sw.js`, `manifest.json`).
- **Database**: **Cloudflare D1 (SQLite)** — skema penuh di `schema.sql`, riwayat migrasi di `migrations/`.
- **Storage & Realtime**:
  - **KV** (`ADMIN_KV`): sesi login, tiket WebSocket, dan rate-limit.
  - **R2** (`BACKUP_BUCKET`): backup database terjadwal.
  - **Durable Object** (`KedaiRoom`): siaran realtime WebSocket per kedai (fallback polling otomatis di `subscribe.js`).
  - **Workers AI / OpenRouter**: opsional untuk fitur Grow AI.
- **Adapter Lokal**: `server.js` (Express 5 + SQLite in-memory `node:sqlite`) membungkus `worker.mjs` di `/api/*` untuk pengembangan lokal tanpa Cloudflare.

## Migrasi Database

- Folder: `migrations/`
- Migrasi terakhir: **`0017_einvoice_myinvois.sql`** (tabel `einvoice_myinvois_config` dan `einvoice_submissions`).
- Total file migrasi saat ini: `0001`–`0017`.

## Gateway Pembayaran yang Didukung (BYO per Kedai)

- **Malaysia**:
  - **Billplz** (`worker/gateway-billplz.mjs`) — model `checkout_url`
  - **ToyyibPay** (`worker/gateway-toyyibpay.mjs`) — model `checkout_url`
- **Indonesia**:
  - **Midtrans** (`worker/gateway-midtrans.mjs`) — model `qris` dinamis
  - **Xendit** (`worker/gateway-xendit.mjs`) — model `checkout_url`

Kredensial API masing-masing gateway diisi langsung oleh pemilik kedai melalui dashboard Bos dan disimpan terenkripsi menggunakan `GATEWAY_ENC_KEY`.

## Dukungan e-Invoice

- **Malaysia**: Adapter **LHDN MyInvois** v1.0 (`worker/einvoice-myinvois.mjs`, OAuth + kirim UBL 2.1, mode `sandbox`/`production`) serta ekspor CSV template MyInvois (`worker/einvoice.mjs`). *(Catatan: tanda tangan digital MyInvois v1.1 dengan sertifikat X.509 CA resmi belum dibuat di kode ini.)*
- **Indonesia**: Ekspor **CSV template Coretax** (`worker/einvoice.mjs`). Pengiriman API otomatis ke Coretax belum tersedia.

## Menjalankan Lokal

### Opsi 1: Node.js + Express (SQLite in-memory)
```bash
npm install
npm run dev
```
Server berjalan di `http://localhost:3000`. Saat kosong, database in-memory otomatis diisi toko demo `KM-DEMO-2026` (PIN Bos `1234`, Kasir `2222`, Pelayan `1111`, Dapur `3333`). Data reset saat server dimulai ulang.

### Opsi 2: Cloudflare Wrangler (lokal)
```bash
npx wrangler dev
```

## Pengujian & Pemeriksaan

```bash
npm test      # Menjalankan seluruh suite tes Node
npm run lint  # Memeriksa sintaks server.js, *.js, dan worker.mjs
npm run build # Verifikasi build aset statis
```

Tes end-to-end Playwright opsional menggunakan konfigurasi `playwright.alur-warung.config.js`.

## Kredensial & Environment Variables yang Harus Diisi Pemilik

Jangan pernah menulis kredensial asli di repo, `wrangler.toml`, atau git. Lihat daftar lengkap nama variabel di `.env.example` dan set di Cloudflare Worker melalui `npx wrangler secret put <NAMA>`:

- **Wajib inti**:
  - `ADMIN_PASSWORD` — password login panel admin (`admin_perpanjang.html`)
  - `GATEWAY_ENC_KEY` — kunci enkripsi AES-GCM (minimal 16 karakter) untuk kredensial gateway & MyInvois
  - `PAYMENT_WEBHOOK_SECRET` — secret verifikasi webhook pembayaran
- **OTP & Alert Email (Resend)**:
  - `RESEND_API_KEY`
  - `OTP_FROM_EMAIL`
  - `BACKUP_ALERT_EMAIL`
- **Notifikasi Telegram Admin (opsional)**:
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_CHAT_ID`
  - `TELEGRAM_WEBHOOK_SECRET`
- **Grow AI (opsional)**:
  - `OPENROUTER_API_KEY` / `GROW_AI_API_KEY`
  - `GROW_AI_BASE_URL`
  - `MODEL_FLASH`
  - `MODEL_MAX`
- **Backup / Otomasi Cloudflare D1 (opsional)**:
  - `CF_ACCOUNT_ID`
  - `CF_API_TOKEN`
  - `CF_D1_DATABASE_ID`
- **Lokal saja**:
  - `ALLOW_LOOPBACK_ORIGIN` (`1` hanya untuk pengujian lokal)

Kredensial **gateway pembayaran** (Billplz, ToyyibPay, Midtrans, Xendit) dan **LHDN MyInvois** (Client ID, Client Secret, TIN) diisi per kedai dari dashboard Bos.

## Prasyarat & Deploy Cloudflare

1. Pastikan binding D1 (`DB`), KV (`ADMIN_KV`), R2 (`BACKUP_BUCKET`), Durable Object (`KEDAI_ROOM`), dan Workers AI (`AI`) sudah sesuai di `wrangler.toml`.
2. Terapkan migrasi D1 (sampai `0017_einvoice_myinvois.sql`).
3. Set secret yang dibutuhkan dengan `npx wrangler secret put <NAMA>`.
4. Deploy:
```bash
npx wrangler deploy
```