# SUMMARY_FOR_QWEN.md — Audit Fakta WarungKu (`mdagus1004-debug/kasirmudah-web`)

Dokumen ringkas hasil scan seluruh file repo tanpa mengubah logika bisnis aplikasi.

---

## 1. Daftar File & Fungsi Utama

- `config.js`: Konfigurasi Appwrite (`APPWRITE_ENDPOINT`, `APPWRITE_PROJECT`, `DB_ID`, `LICENSE_DB_ID`, `LICENSE_TABLE_ID`, `TRIAL_HARI`, mapping `COL` untuk 11 tabel) + helper `getKodeWarungData()` / `queryKodeWarung()`.
- `license.js`: Cek, buat, dan update lisensi warung (`cekLisensi`, `cekLisensiByEmail`, `buatLicense`, `updatePinBos`, `isLisensiAktif`, `isKatalogAktif`, `wajibLisensi`, `ambilStafWarung`, `getKodeWarung`, `setKodeWarung`).
- `otp.js`: Kirim & verifikasi OTP email Appwrite (`OTP.kirimOTP`, `OTP.verifikasiOTP`), buat kode warung baru (`KM-XXXX-XXXX`), dan routing peran.
- `offline.js`: Antrean offline `km_offline_q` (`simpanOrderOffline`, `jumlahOffline`, `syncOffline`), cache menu/meja (`simpanCacheMenu`, `ambilCacheMenu`), dan event `km-sync` saat `online`.
- `bahasa.js`: Kamus i18n 3 bahasa (`ms`, `id`, `en`) + `T()` + `terapkanTerjemahanOtomatis()`, format mata uang (`UANG`, `pilihMataUangCepat`, `setMataUangSendiri`), kalkulator pajak/service (`getPajakConfig`, `hitungPajakDanService`), varian menu (`parseMenuVarianString`, `getMenuVarianList`), metadata order (`parseOrderMeta`, `buildOrderMeta`), audio beep (`playNotifBeep`), mode hemat writes (`isHematWritesAktif`), dan helper sync ke tabel `settings` (`simpanSettingServer`, `bacaSettingServer`).
- `index.html`: Halaman landing & pilih bahasa (`ms`/`id`/`en`), cek sesi `localStorage`, redirect ke halaman peran atau `masuk.html`.
- `masuk.html`: Halaman login/daftar (`BOS`, `Kasir`, `Pelayan`, `Dapur`) via `Kode + PIN` (`masukPakaiPin`) atau `Email + OTP` (`kirimOTP`, `verifikasi`).
- `bos.html`: Shell UI Backoffice BOS (PIN gate, Dashboard analitik, Rakit dapur/menu/meja/staf, Pengaturan/QR/Katalog/Pajak/Hemat Writes, Log) + helper inline (`gantiTabBos`, `tampilMataUangBos`, `simpanMataUangSendiri`, `logoutBos`).
- `bos.js`: Logika Backoffice BOS (`cekLisensiBos`, `cekPin`, `gantiPin`, `resetPinLupa`, `loadAll`, `startPush`, `addDoc`, `updDoc`, `delDoc`, `syncOfflineBos`, `tulisLog`, `loadLogs`, `loadTemplate`, `tambah`, `hapus`, `editMenu`, `tambahStok`, `editStaf`, `renderRakit`, `renderQR`, `printSatuQR`, `printSemuaQR`, `hitungOmset`, `prosesArsipList`, `arsipRekap45Hari`, `autoArsip45Hari`, `arsipLama`, `ubahStatusBos`, `selesaiBos`, `batalBos`, `beliTambah`, `ajukanAddon`).
- `bos-katalog.js`: Ekstensi BOS untuk add-on Katalog (`isKatalogAktif`, `kompresFoto`, `loadPengaturan`, `simpanPengaturanKatalog`, `uploadQrBayar`), override `ajukanAddon`/`beliTambah` untuk `katalog`, override `tambah` untuk kompres foto menu, dan override `qrItems` untuk menambah QR Katalog per meja.
- `kasir.html` & `kasir.js`: Terminal Kasir (`cekLisensiKasir`, `cekPinKasir`, `loadAll`, `startPush`, `updDocAman`, `syncOfflineKasir`, `hitungMeja`, `selesaiMeja`, `batalOrder`, `bukaPindahMeja`, `konfirmasiPindahMeja`, `bukaSplitBill`, `prosesSplitBill`, `lihatStruk`, `kirimRawBT`, `simpanShiftKasir`, `salinShiftKasir`).
- `pelayan.html` & `pelayan.js`: Terminal Pelayan (`cekLisensiPelayan`, `cekPinPelayan`, `loadAll`, `startPush`, `addDocAman`, `updDocAman`, `syncOfflinePelayan`, `tambahKeranjang`, `kirimOrder`, `terimaQrOrder`, `tolakQrOrder`, `terimaQrMeja`, `tolakQrMeja`, `ubahStatusPelayan`).
- `dapur.html` & `dapur.js`: Kitchen Display System / KDS (`cekLisensiDapur`, `cekPinDapur`, `loadAll`, `startPush`, `updDocAman`, `syncOfflineDapur`, `renderDapur`, `filterDapur`, `mulaiMasakDapur`, `selesaiDapur`, `batalDapur`).
- `menu.html`: Katalog QR Pelanggan (`loadAll`, `startPush`, `renderMenu`, `bukaDetail`, `tambahQrCart`, `renderQrCartModal`, `kirimQrOrder`, `renderPesanan`, `gantiMeja`, `beliKatalog`).
- `perpanjang.html`: Halaman pengajuan perpanjang masa aktif lisensi (`ajukan`, `cekLagi`).
- `tambahan.html`: Halaman pengajuan add-on kuota (`meja`, `pelayan`, `dapur`, `kasir`) (`ajukan`, `cekLagi`).
- `admin_perpanjang.html`: Panel Admin (`login`, `gantiPassword`, `loadList`, `approve`, `approveBeda`, `tolak`, `loadSemua`, `cariLisensi`, `matikan`, `aktifkan`, `ubahTanggal`, `tambahHariManual`, `hapusLisensi`, `buatLisensi`).
- `server.js`: Express server port `3000` (`GET /api/health`, `POST /api/admin/login`, `POST /api/webhook/payment`, static serving + proteksi file sensitif).
- `sw.js` & `manifest.json`: Konfigurasi PWA & service worker cache `kasirmudah-v13`.
- `style.css`: Stylesheet terpadu semua halaman.
- Lainnya: `package.json`, `metadata.json`, `.env.example`, `README.md`, `.github/workflows/test.yml`, `dana.jpg`, `icon-192.png`, `icon-512.png`.

---

## 2. Peta Kolom Kirim & Baca Per File (Tabel Appwrite)

### `license.js`
- **Baca** `licenses` (`6b0f0fee0023562e1174`): filter `kode_warung` / `email_pembeli`; membaca `kode_warung`, `aktif`, `sampai_tanggal`, `pin_bos`, `katalog`, `fitur_katalog`, `addon_katalog`, `katalog_aktif`, `$id`.
- **Baca** `stafs` (`6b0eba480019619d83cb`): filter `kedai`.
- **Kirim (POST)** `licenses`: `{ kode_warung, nama_warung, email_pembeli, pin_bos, max_dapur, max_pelayan, max_kasir, max_meja, max_staf_dapur, max_menu, katalog, aktif, sampai_tanggal }`.
- **Kirim (PATCH)** `licenses`: `{ pin_bos }`.

### `otp.js`
- **Kirim (POST)** Appwrite Account: `/account/tokens/email` `{ userId, email }`; `/account/sessions/token` `{ userId, secret }`.
- Memanggil `cekLisensiByEmail` & `buatLicense` dari `license.js`.

### `bahasa.js`
- **Baca & Kirim (GET/POST/PATCH)** `settings` (`6b1bd5ff003c6d5a0b83`): filter/tulis `{ key, value }` untuk prefix `mata_uang_<KODE>`, `pajak_<KODE>`, `menu_opsi_<KODE>`, `hemat_writes_<KODE>` (juga dipakai `bos.js`/`kasir.js`/`bos-katalog.js`/`menu.html` untuk `keuangan_<tgl>_<KODE>`, `shift_<tgl>_<KODE>`, `rekap_bulanan_<KODE>`, `katalog_extra_<KODE>`).

### `bos.js`
- **Baca** `dapurs` (`nama`), `menus` (`nama`, `harga`, `modal`, `dapur`, `stok`, `diskon`, `foto_url`, `foto`), `mejas` (`nama`), `stafs` (`nama`, `peran`, `pin`, `dapur`), `orders` (`meja`, `menu`, `qty`, `status`, `$createdAt`, `harga`, `total`, `pelayan`, `kasir`, `bayar`, `items`) — semua filter `kedai`.
- **Baca** `logs` (`aksi`, `detail`, `$createdAt`, `oleh`) — filter `kedai`.
- **Baca** `licenses` (via `cekLisensi`): `kode_warung`, `aktif`, `sampai_tanggal`, `pin_bos`, `max_dapur`/`maxdapur`, `max_pelayan`/`maxpelayan`, `max_kasir`/`maxkasir`, `max_staf_dapur`/`max_stafdapur`/`maxstafdapur`, `max_meja`/`maxmeja`, `max_menu`/`maxmenu`.
- **Kirim**:
  - `dapurs`: `{ nama, kedai }`
  - `mejas`: `{ nama, kedai }`
  - `stafs`: `{ nama, peran, pin, dapur, kedai }` / PATCH `{ pin, dapur }`
  - `menus`: `{ nama, harga, modal, dapur, kategori, stok, diskon, foto_url?, kedai }` / PATCH `{ nama, harga, modal, dapur, stok, diskon }` / `{ stok }`
  - `orders`: PATCH `{ status }` / `{ status, kasir, bayar, total }` / DELETE
  - `logs`: `{ kedai, aksi, detail, oleh, dari, ke }`
  - `addon_requests`: `{ kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status, tanggal_bayar }`

### `bos-katalog.js`
- **Baca & Kirim** `pengaturan` (`6b1df10b002aaa20ba5c`): filter `kedai`; baca/kirim `{ kedai, nama_warung, jam_buka, no_wa, banner_promo, status_buka, qr_bayar_url, no_rekening, nama_bank, nama_pemilik, katalog_aktif }`.
- **Baca & Kirim** `settings`: `katalog_extra` `{ selfOrder }`.
- **Kirim** `addon_requests`: `{ kode_warung, email_pembeli, jenis_addon: 'katalog', paket: 'Aktifkan Katalog', jumlah_lama: 0, jumlah_baru: 1, status: 'menunggu', tanggal_bayar }`.

### `kasir.js`
- **Baca** `dapurs`, `menus` (`nama`, `harga`, `modal`, `dapur`, `stok`, `diskon`), `mejas`, `stafs` (`nama`, `peran`, `pin`), `orders` (`meja`, `menu`, `qty`, `status`, `$createdAt`, `harga`, `harga_asli`, `total`, `pelayan`, `kasir`, `bayar`, `diskon`, `items`).
- **Kirim**:
  - `orders`: PATCH `{ status, kasir, bayar, total, harga_asli, diskon }` / `{ status: 'batal' }` / `{ meja }` / `{ qty, total }`; POST (split) `{ meja, menu, qty, status, harga, total, harga_asli, diskon, pelayan, kasir, bayar, items?, kedai }`.
  - `menus`: PATCH `{ stok }`.
  - `logs`: `{ kedai, aksi, detail, oleh, dari, ke }`.
  - `settings`: `shift_<tgl>` `{ tanggal, kasir, kasAwal, kasFisik, tunai, qris, transfer, total, count, updatedAt }`.

### `pelayan.js`
- **Baca** `dapurs`, `menus` (`nama`, `harga`, `modal`, `dapur`, `stok`, `diskon`, `foto_url`, `foto`), `mejas`, `stafs` (`nama`, `peran`, `pin`), `orders` (`meja`, `menu`, `qty`, `status`, `$createdAt`, `harga`, `total`, `pelayan`, `kasir`, `bayar`, `items`).
- **Kirim**:
  - `orders`: POST `{ meja, menu, qty, status: 'baru', harga, total, harga_asli, diskon, pelayan, kasir, bayar, items?, kedai }`; PATCH `{ status, pelayan? }`.
  - `logs`: `{ kedai, aksi, detail, oleh, dari, ke }`.

### `dapur.js`
- **Baca** `dapurs`, `menus` (`nama`, `harga`, `modal`, `dapur`), `mejas`, `stafs` (`nama`, `peran`, `pin`, `dapur`), `orders` (`meja`, `menu`, `qty`, `status`, `$createdAt`, `harga`, `total`, `pelayan`, `kasir`, `bayar`, `items`).
- **Kirim**:
  - `orders`: PATCH `{ status: 'masak' | 'siap' | 'batal' }`.
  - `logs`: `{ kedai, aksi, detail, oleh, dari, ke }`.

### `menu.html`
- **Baca** `licenses` (via `cekLisensi`), `menus` (`nama`, `harga`, `dapur`, `stok`, `diskon`, `foto_url`, `foto`, `laris`), `mejas` (`nama`), `pengaturan` (`nama_warung`, `jam_buka`, `no_wa`, `banner_promo`, `status_buka`, `qr_bayar_url`, `no_rekening`, `nama_bank`, `nama_pemilik`), `settings` (`katalog_extra`), `orders` (`meja`, `menu`, `qty`, `status`, `harga`, `items`).
- **Kirim** `orders`: POST `{ kedai, meja, menu, qty, status: 'tunggu', harga, total, harga_asli, diskon, pelayan, kasir, bayar, items? }`.

### `perpanjang.html`
- **Baca** `licenses` (via `cekLisensi`).
- **Kirim** `perpanjang_requests` (`6b1bd51a00283d4e9ca0`): POST `{ kode_warung, email_pembeli, paket, tambah_hari, status: 'menunggu', tanggal_bayar }`.

### `tambahan.html`
- **Baca** `licenses` (via `cekLisensi`).
- **Kirim** `addon_requests` (`6961e3e2000c1c5ba2e9`): POST `{ kode_warung, email_pembeli, jenis_addon, paket, jumlah_lama, jumlah_baru, status: 'menunggu', tanggal_bayar }`.

### `admin_perpanjang.html`
- **Baca** `settings` (`key="admin_password"`, baca `value`), `perpanjang_requests` (filter `status="menunggu"`, baca `kode_warung`, `paket`, `email_pembeli`, `tambah_hari`), `licenses` (baca `kode_warung`, `aktif`, `sampai_tanggal`).
- **Kirim**:
  - `settings`: PATCH `{ value }` (ganti password).
  - `licenses`: PATCH `{ sampai_tanggal, aktif }` / `{ aktif }` / `{ sampai_tanggal }`; POST `{ kode_warung, sampai_tanggal, aktif }`; DELETE row.
  - `perpanjang_requests`: PATCH `{ status: 'disetujui' | 'ditolak' }`.
  - **(Catatan)** Tidak membaca/meng-update `addon_requests`.

### `server.js`
- **Baca** `orders` (`6b0eba8800128647bee8`): query `kode_warung` (mismatch!), `meja`, `status='tunggu'`; baca `row.items`.
- **Kirim** `orders`: PATCH `{ status: 'baru', items? }`.

---

## 3. Daftar Bug Fakta Ditemukan

1. **`offline.js` vs `bos.js` vs `pelayan.js`/`kasir.js`/`dapur.js` (Ketidakcocokan skema antrean offline)**:
   - `bos.js` menulis & membaca properti `type` dan `col` (tanpa underscore).
   - `pelayan.js`, `kasir.js`, `dapur.js` menulis & membaca properti `_type` dan `_col` (dengan underscore, sedangkan `updDocAman` memakai `_type` + `col`).
   - Akibatnya: saat `syncOfflineBos` memproses item `_type: 'upd'` milik Pelayan/Kasir/Dapur, item dilewati diam-diam dan dihapus dari `km_offline_q`; item `_type: 'create'` milik Pelayan masuk cabang `else if(item && item.meja)` sehingga mengirim `_type` dan `_col` ke Appwrite; sebaliknya jika Pelayan/Kasir/Dapur memproses item `type: 'create'/'del'` milik BOS (seperti `menus`/`mejas`), item dilewati diam-diam dan terhapus dari antrean.
2. **`server.js` baris 126 (Mismatch nama kolom tabel `orders`)**:
   - `server.js` mengirim query `qEqual('kode_warung', kode)` ke tabel `orders` (`6b0eba8800128647bee8`), padahal semua file lain (`bos.js`, `pelayan.js`, `kasir.js`, `dapur.js`, `menu.html`) menulis dan membaca kolom `kedai` pada tabel `orders`.
3. **`tambahan.html` baris 96 & 153 (`event` implisit global)**:
   - `ajukan()` memakai `event.target.closest('button')` dan `cekLagi()` memakai `event.target` tanpa parameter `event` (`ReferenceError: event is not defined` bila dipanggil tanpa `window.event`).
4. **`tambahan.html` + `bahasa.js` (6 key `data-i18n` hilang dari `KAMUS`)**:
   - `tambah_fitur`, `tambah_fitur_desc`, `tambah_meja`, `tambah_pelayan`, `tambah_dapur`, `tambah_kasir` tidak ada di `bahasa.js`, sehingga `terapkanTerjemahanOtomatis()` menimpa teks tombol/judul menjadi teks key mentah (`tambah_fitur`, `tambah_meja`, dll.).
5. **`tambahan.html` & `bos-katalog.js` vs `admin_perpanjang.html` (Tidak ada handler `addon_requests`)**:
   - `tambahan.html` dan `bos-katalog.js` mengirim request ke `COL.addon_requests` (`6961e3e2000c1c5ba2e9`), tetapi `admin_perpanjang.html` hanya membaca `COL.perpanjang_requests` (`6b1bd51a00283d4e9ca0`) dan tidak punya UI/logika approve add-on.
6. **`admin_perpanjang.html` baris 95 & 101 & 117 & 73-75**:
   - Baris 95: `onclick="approve('...','...',${x.tambah_hari})"` jika `x.tambah_hari` kosong/undefined menghasilkan `sampai_tanggal: "Invalid Date"`.
   - Baris 95 & 117: field row (`kode_warung`, `paket`, `email_pembeli`, `sampai_tanggal`) dirender langsung ke HTML & atribut `onclick` tanpa `esc()`.
   - Baris 73-75: `login()` tidak mengecek `res.ok` saat fallback ke Appwrite `settings`, sehingga error jaringan/izin tampil sebagai `'Password salah'`.
   - Baris 49 & 124: Mutasi `licenses`/`perpanjang_requests` dari browser hanya mengirim `X-Appwrite-Project` (tanpa API key / session admin).
7. **`menu.html` baris 209 (`gantiMeja`)**:
   - Tombol "Ganti Meja" mengarahkan pelanggan QR (`location.href='masuk.html'`) ke halaman login staf, bukan pemilihan meja di `menu.html`.
8. **`bos.html` baris 373 vs `bos.js` baris 374 & `bos.js` baris 864**:
   - `function gantiTabBos` didefinisikan ganda (inline di `bos.html` lalu ditimpa di `bos.js`).
   - `bos.js` memanggil `document.getElementById('cek')` padahal di `bos.html` hanya ada `id="cek2"`.
9. **`kasir.js` baris 591 (`prosesSplitBill` saat offline)**:
   - Saat offline, `prosesSplitBill` memanggil `loadAll(renderKasir)` yang gagal fetch lalu memuat ulang cache lama `km_cache_kasir_<KODE>`, sehingga perubahan split bill lokal tidak langsung terlihat.
10. **`sw.js`**:
    - Tidak ada satu pun file HTML yang memanggil `navigator.serviceWorker.register('sw.js')`, sehingga service worker tidak aktif.

---

## 4. Perbaikan yang Sudah Ada di `bos.js` (`esc` HTML Entity)

- Fungsi `esc(s)` di `bos.js` baris 78 sudah meng-escape 5 karakter entity HTML (`&` -> `&amp;`, `<` -> `&lt;`, `>` -> `&gt;`, `"` -> `&quot;`, `'` -> `&#39;`).
- Pemanggilan `esc(...)` sudah diterapkan di `bos.js` pada render status lisensi (`LISENSI.kode_warung`, `LISENSI.sampai_tanggal`), log (`x.aksi`, `x.detail`, `x.oleh`), daftar rakit (`dapur`, `menu`, `meja`, `staf`), atribut `src` & fallback `onerror` (`esc(getMenuImg(x.n))` dan `esc(defaultMenuSvg(x.n))`), QR card/print (`it.judul`, `it.sub`, `it.url`, `KODE`), dan daftar order/pencarian. (Catatan: baris 32 `KODE` pada pesan lisensi tidak ditemukan masih belum memakai `esc(KODE)`).
