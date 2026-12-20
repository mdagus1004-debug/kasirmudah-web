// tests/alur-warung-pertama.test.js
// Tes E2E Playwright untuk alur warung pertama:
// 1. Login dengan akun tes (kredensial dari env; keputusan OTP opsi a — akun tes di DB lokal/terisolasi)
// 2. Buat minimal 3 menu harga berbeda, pastikan tampil
// 3. Transaksi pertama pakai menu tersebut, pastikan total benar & tercatat di server
// 4. Matikan jaringan di browser (setOffline(true)), buat transaksi kedua, pastikan tidak error & tersimpan lokal
// 5. Nyalakan jaringan lagi (setOffline(false)), pastikan transaksi tersinkron & tercatat di server
// 6. Cetak struk: pastikan modal/tampilan struk (#modalStruk / window.print) muncul dengan item & total cocok
//
// ATURAN KEAMANAN:
// - Tidak pernah boleh diarahkan ke production kasirmudah.app / warung-1.
// - URL dan kredensial selalu dari environment variable.
// - Data uji memakai penanda unik per jalan (E2E_RUN_TAG) dan dibersihkan di akhir.

const crypto = require('node:crypto');
const { test, expect } = require('@playwright/test');

const BASE_URL = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
const KODE_WARUNG = (process.env.KODE_WARUNG_TEST || '').trim().toUpperCase();
const PIN_BOS = (process.env.PIN_BOS_TEST || '').trim();
const RUN_TAG = (process.env.E2E_RUN_TAG || crypto.randomBytes(3).toString('hex')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

const DAPUR_NAME = `Dapur E2E-${RUN_TAG}`;
const MEJA_1 = `Meja1 E2E-${RUN_TAG}`;
const MEJA_2 = `Meja2 E2E-${RUN_TAG}`;
const MENUS = [
  { nama: `Nasi E2E-${RUN_TAG}`, harga: 12000, modal: 6000, stok: 20 },
  { nama: `Ayam E2E-${RUN_TAG}`, harga: 25000, modal: 12000, stok: 20 },
  { nama: `Teh E2E-${RUN_TAG}`, harga: 8000, modal: 2000, stok: 20 },
];
const TX1_EXPECTED_TOTAL = MENUS[0].harga + MENUS[1].harga; // 37000
const TX2_EXPECTED_TOTAL = MENUS[2].harga; // 8000

function assertSafeTargetUrl(urlStr) {
  if (!urlStr) {
    throw new Error('BASE_URL wajib diisi via environment variable (contoh: http://127.0.0.1:8787).');
  }
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch (_) {
    throw new Error(`BASE_URL tidak valid: ${urlStr}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'kasirmudah.app' || host.endsWith('.kasirmudah.app')) {
    throw new Error(`DITOLAK: tes alur-warung-pertama tidak boleh berjalan ke production (${host}).`);
  }
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!isLoopback && process.env.CONFIRM_NON_PROD_STAGING !== '1') {
    throw new Error(
      `DITOLAK: BASE_URL non-lokal (${host}) tanpa CONFIRM_NON_PROD_STAGING=1. ` +
      'Gunakan Worker lokal (127.0.0.1) atau staging terisolasi non-production.'
    );
  }
}

function parseMoneyNumber(raw) {
  const txt = String(raw || '').trim();
  const match = txt.match(/-?\d[\d.,]*/);
  if (!match) return NaN;
  let num = match[0];
  if (num.includes(',') && num.includes('.')) {
    if (num.lastIndexOf(',') > num.lastIndexOf('.')) {
      num = num.replace(/\./g, '').replace(',', '.');
    } else {
      num = num.replace(/,/g, '');
    }
  } else if (num.includes(',')) {
    const parts = num.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      num = parts[0] + '.' + parts[1];
    } else {
      num = num.replace(/,/g, '');
    }
  } else if (num.includes('.')) {
    const parts = num.split('.');
    if (parts.length === 2 && parts[1].length === 3) {
      num = parts[0] + parts[1];
    } else if (parts.length > 2) {
      num = num.replace(/\./g, '');
    }
  }
  return Number(num);
}

function isErrorLikeAlert(msg) {
  return /\b(gagal|error|salah|tidak valid|habis|kosong|wajib|kurang|ditolak)\b/i.test(String(msg || ''));
}

test('Alur warung pertama (6 langkah berurutan)', async ({ browser, request }) => {
  assertSafeTargetUrl(BASE_URL);
  if (!KODE_WARUNG || !/^\d{4}$/.test(PIN_BOS)) {
    throw new Error('KODE_WARUNG_TEST dan PIN_BOS_TEST (4 angka) wajib diisi lewat environment variable.');
  }

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    window.__printCount = 0;
    window.print = () => { window.__printCount += 1; };
  });

  const page = await context.newPage();
  const pageErrors = [];
  const alerts = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err && err.message ? err.message : String(err));
  });
  page.on('dialog', async (dialog) => {
    if (dialog.type() === 'alert') {
      alerts.push(dialog.message());
      await dialog.accept();
    } else if (dialog.type() === 'confirm') {
      await dialog.accept();
    } else {
      await dialog.accept(dialog.defaultValue());
    }
  });

  async function fetchServerOrdersForMeja(token, mejaName) {
    const res = await request.post(`${BASE_URL}/api/order/list`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Shop-Token': token,
      },
      data: {
        kode_warung: KODE_WARUNG,
        meja: mejaName,
        cutoffIso: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
    });
    expect(res.ok(), `POST /api/order/list gagal: HTTP ${res.status()}`).toBeTruthy();
    const json = await res.json();
    expect(json.ok, `POST /api/order/list ok=false: ${JSON.stringify(json)}`).toBeTruthy();
    return Array.isArray(json.rows) ? json.rows : [];
  }

  async function getShopToken(role) {
    return page.evaluate(({ kode, r }) => {
      if (typeof window.kmGetShopToken === 'function') return window.kmGetShopToken(kode, r) || '';
      return localStorage.getItem('km_token_' + r + '_' + kode) || '';
    }, { kode: KODE_WARUNG, r: role });
  }

  let createdDapur = false;
  let createdMeja1 = false;
  let createdMeja2 = false;
  const createdMenuNames = [];
  let kasirToken = '';

  try {
    // -----------------------------------------------------------------------
    // LANGKAH 1: Masuk dengan akun tes (Kode + PIN di masuk.html)
    // -----------------------------------------------------------------------
    await test.step('1. Login akun tes BOS', async () => {
      await page.goto(`${BASE_URL}/masuk.html`, { waitUntil: 'domcontentloaded' });
      await page.locator('#peran-bos').click();
      await page.locator('#tabMasuk').click();
      await page.locator('#tabLoginPin').click();
      await page.locator('#kodeWarungMasuk').fill(KODE_WARUNG);
      await page.locator('#pinMasuk').fill(PIN_BOS);
      await Promise.all([
        page.waitForURL(/\/bos(\.html)?(\?|#|$)/, { timeout: 20000 }),
        page.locator('#t-masukPinBtn').click(),
      ]);
      await expect(page.locator('#bosContent')).toBeVisible({ timeout: 20000 });
      const bosToken = await getShopToken('bos');
      expect(bosToken.length, 'Token sesi BOS harus tersimpan').toBeGreaterThan(10);
    });

    // -----------------------------------------------------------------------
    // LANGKAH 2: Buat dapur, 2 meja, dan minimal 3 menu harga berbeda
    // -----------------------------------------------------------------------
    await test.step('2. Buat 3 menu harga berbeda di BOS', async () => {
      const btnLewatiSemak = page.locator('#btnLewatiSemakPagi');
      const semakShown = await page.locator('#modalSemakPagi.open').waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
      if (semakShown) {
        await btnLewatiSemak.click();
        await expect(page.locator('#modalSemakPagi.open')).toBeHidden({ timeout: 5000 }).catch(() => {});
      }
      await page.locator('#sideRakit').click();
      await expect(page.locator('#bosRakit')).toBeVisible({ timeout: 10000 });

      // Dapur wajib ada sebelum membuat menu (bos.js:2367)
      alerts.length = 0;
      await page.locator('#inDapur').fill(DAPUR_NAME);
      await page.locator('#btnTambahDapur').click();
      await expect(page.locator('#listDapur')).toContainText(DAPUR_NAME, { timeout: 15000 });
      createdDapur = true;

      // Buat 2 meja agar transaksi online (Meja 1) & offline (Meja 2) terpisah jelas
      await page.locator('#inMeja').fill(MEJA_1);
      await page.locator('#btnTambahMeja').click();
      await expect(page.locator('#listMeja')).toContainText(MEJA_1, { timeout: 15000 });
      createdMeja1 = true;

      await page.locator('#inMeja').fill(MEJA_2);
      await page.locator('#btnTambahMeja').click();
      await expect(page.locator('#listMeja')).toContainText(MEJA_2, { timeout: 15000 });
      createdMeja2 = true;

      // Buat 3 menu berbeda harga
      for (const m of MENUS) {
        await page.locator('#inMenuNama').fill(m.nama);
        await page.locator('#inMenuHarga').fill(String(m.harga));
        await page.locator('#inMenuModal').fill(String(m.modal));
        await page.locator('#inMenuCaraPorsi').check();
        await page.locator('#inMenuStok').fill(String(m.stok));
        await page.locator('#inMenuDapur').selectOption({ label: DAPUR_NAME });
        await page.locator('#btnTambahMenu').click();
        await expect(page.locator('#listMenu')).toContainText(m.nama, { timeout: 15000 });
        createdMenuNames.push(m.nama);
      }

      // Pastikan ketiga menu dan harganya tampil
      const listMenuText = await page.locator('#listMenu').innerText();
      for (const m of MENUS) {
        expect(listMenuText, `Menu ${m.nama} harus tampil`).toContain(m.nama);
        const itemRow = page.locator(`#listMenu .item:has-text("${m.nama}")`).first();
        const rowText = await itemRow.innerText();
        expect(rowText.replace(/[.,\s]/g, ''), `Harga ${m.harga} harus tampil di baris ${m.nama}`).toContain(String(m.harga));
      }
    });

    // -----------------------------------------------------------------------
    // LANGKAH 3: Transaksi pertama online, verifikasi total & tercatat di server
    // -----------------------------------------------------------------------
    await test.step('3. Transaksi pertama (online) tercatat di server', async () => {
      await page.goto(`${BASE_URL}/kasir.html?kode=${encodeURIComponent(KODE_WARUNG)}`, { waitUntil: 'domcontentloaded' });
      const pinGate = page.locator('#pinGateKasir');
      if (await pinGate.isVisible({ timeout: 4000 }).catch(() => false)) {
        await page.locator('#inputPinKasir').fill(PIN_BOS);
        await page.locator('#btnBukaKasir').click();
      }
      await expect(page.locator('#kasirContent')).toBeVisible({ timeout: 20000 });

      kasirToken = await getShopToken('kasir');
      expect(kasirToken.length, 'Token sesi Kasir harus tersimpan').toBeGreaterThan(10);

      await page.locator('#tabKasirOrder').click();
      await expect(page.locator('#panelKasirOrder')).toBeVisible();
      await expect(page.locator('#listMenuKasirOrder')).toContainText(MENUS[0].nama, { timeout: 15000 });

      await page.locator(`#listMejaKasirOrder button:has-text("${MEJA_1}")`).first().click();
      await expect(page.locator('#mejaKasirOrderDipilih')).toContainText(MEJA_1);

      await page.locator(`#listMenuKasirOrder .pelayan-menu-card:has-text("${MENUS[0].nama}") button`).click();
      await page.locator(`#listMenuKasirOrder .pelayan-menu-card:has-text("${MENUS[1].nama}") button`).click();

      const cartTotalText = await page.locator('#totalKeranjangKasir').innerText();
      expect(parseMoneyNumber(cartTotalText), `Total keranjang harus ${TX1_EXPECTED_TOTAL}, terbaca "${cartTotalText}"`).toBe(TX1_EXPECTED_TOTAL);

      await page.locator('#btnKirimOrderKasir').click();
      await expect(page.locator('#kasirOrderMsg')).toContainText(/(terkirim|dihantar|sent)/i, { timeout: 15000 });
      await expect(page.locator('#kasirOrderMsg')).not.toHaveClass(/\b(err|error|danger)\b/);
      await expect(page.locator('#isiKeranjangKasir')).toContainText(/(kosong|empty)/i, { timeout: 15000 });

      // Verifikasi langsung ke API server
      const rows = await fetchServerOrdersForMeja(kasirToken, MEJA_1);
      expect(rows.length, `Server harus mencatat 2 baris order untuk ${MEJA_1}`).toBe(2);
      const serverSum = rows.reduce((acc, r) => acc + parseMoneyNumber(r.total), 0);
      expect(serverSum, `Total server untuk ${MEJA_1} harus ${TX1_EXPECTED_TOTAL}`).toBe(TX1_EXPECTED_TOTAL);
      const serverMenus = rows.map((r) => r.menu).sort();
      expect(serverMenus).toEqual([MENUS[0].nama, MENUS[1].nama].sort());
    });

    // -----------------------------------------------------------------------
    // LANGKAH 4: Offline di browser, buat transaksi kedua, pastikan tersimpan lokal
    // -----------------------------------------------------------------------
    await test.step('4. Transaksi kedua saat offline tersimpan lokal tanpa error', async () => {
      pageErrors.length = 0;
      alerts.length = 0;

      await context.setOffline(true);
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);

      await page.locator(`#listMejaKasirOrder button:has-text("${MEJA_2}")`).first().click();
      await expect(page.locator('#mejaKasirOrderDipilih')).toContainText(MEJA_2);

      await page.locator(`#listMenuKasirOrder .pelayan-menu-card:has-text("${MENUS[2].nama}") button`).click();
      const cartTotalOffline = await page.locator('#totalKeranjangKasir').innerText();
      expect(parseMoneyNumber(cartTotalOffline)).toBe(TX2_EXPECTED_TOTAL);

      await page.locator('#btnKirimOrderKasir').click();
      await expect(page.locator('#kasirOrderMsg')).toContainText(/(offline|luar talian)/i, { timeout: 10000 });
      await expect(page.locator('#isiKeranjangKasir')).toContainText(/(kosong|empty)/i);

      const errorAlerts = alerts.filter(isErrorLikeAlert);
      expect(pageErrors, `Tidak boleh ada uncaught pageerror saat offline: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(errorAlerts, `Tidak boleh ada alert error saat offline: ${errorAlerts.join(' | ')}`).toEqual([]);

      const offlineQueue = await page.evaluate(() => {
        try { return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); } catch (_) { return null; }
      });
      expect(Array.isArray(offlineQueue), 'km_offline_q harus berupa array').toBe(true);
      const matching = offlineQueue.filter((entry) => {
        const raw = (entry && entry.order !== undefined) ? entry.order : entry;
        return raw && raw.meja === MEJA_2 && raw.menu === MENUS[2].nama;
      });
      expect(matching.length, `Transaksi offline ${MEJA_2} (${MENUS[2].nama}) harus tersimpan di km_offline_q`).toBe(1);
    });

    // -----------------------------------------------------------------------
    // LANGKAH 5: Online kembali, pastikan transaksi offline tersinkron ke server
    // -----------------------------------------------------------------------
    await test.step('5. Kembali online, transaksi offline tersinkron ke server', async () => {
      await context.setOffline(false);
      await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);

      // Tunggu antrean offline terkirim otomatis oleh listener 'online' -> 'km-sync'
      await expect.poll(async () => {
        const q = await page.evaluate(() => {
          try { return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); } catch (_) { return []; }
        });
        return q.filter((entry) => {
          const raw = (entry && entry.order !== undefined) ? entry.order : entry;
          return raw && raw.meja === MEJA_2 && raw.menu === MENUS[2].nama;
        }).length;
      }, { timeout: 20000, intervals: [500, 1000] }).toBe(0);

      const rows = await fetchServerOrdersForMeja(kasirToken, MEJA_2);
      expect(rows.length, `Server harus mencatat 1 baris order hasil sync untuk ${MEJA_2}`).toBe(1);
      expect(rows[0].menu).toBe(MENUS[2].nama);
      expect(parseMoneyNumber(rows[0].total)).toBe(TX2_EXPECTED_TOTAL);
    });

    // -----------------------------------------------------------------------
    // LANGKAH 6: Verifikasi struk / perintah cetak cocok item & total
    // -----------------------------------------------------------------------
    await test.step('6. Cetak struk menampilkan item & total yang cocok', async () => {
      await page.locator('#tabKasirBayar').click();
      await expect(page.locator('#panelKasirBayar')).toBeVisible();

      const mejaCard = page.locator(`#listKasir .meja-kasir:has-text("${MEJA_1}")`).first();
      await expect(mejaCard, `Kartu meja ${MEJA_1} harus tampil di Bayar Meja`).toBeVisible({ timeout: 15000 });

      await mejaCard.locator('button[onclick*="lihatStruk"]').click();
      await expect(page.locator('#modalStruk')).toBeVisible({ timeout: 10000 });

      const strukText = await page.locator('#strukPrint').innerText();
      expect(strukText).toContain(MEJA_1);
      expect(strukText).toContain(MENUS[0].nama);
      expect(strukText).toContain(MENUS[1].nama);

      const totalLine = strukText.split('\n').find((line) => /\b(TOTAL|JUMLAH)\b/i.test(line) && !/\b(SUBTOTAL|SUBJUMLAH)\b/i.test(line)) || '';
      expect(totalLine, `Baris TOTAL/JUMLAH wajib ada di struk:\n${strukText}`).not.toBe('');
      expect(parseMoneyNumber(totalLine), `Total di struk (${totalLine}) harus ${TX1_EXPECTED_TOTAL}`).toBe(TX1_EXPECTED_TOTAL);

      await page.locator('#btnPrintStruk').click();
      const printCount = await page.evaluate(() => window.__printCount || 0);
      expect(printCount, 'Tombol Print harus memanggil window.print()').toBeGreaterThanOrEqual(1);

      await page.locator('#btnTutupStruk').click();
      await expect(page.locator('#modalStruk')).toBeHidden();
    });
  } finally {
    // Cleanup master data uji (menu, meja, dapur) bila memungkinkan
    await context.setOffline(false).catch(() => {});
    if (createdMenuNames.length || createdMeja1 || createdMeja2 || createdDapur) {
      try {
        await page.goto(`${BASE_URL}/bos.html`, { waitUntil: 'domcontentloaded' });
        if (await page.locator('#bosContent').waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
          if (await page.locator('#modalSemakPagi.open').waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) {
            await page.locator('#btnLewatiSemakPagi').click().catch(() => {});
            await expect(page.locator('#modalSemakPagi.open')).toBeHidden({ timeout: 5000 }).catch(() => {});
          }
          await page.locator('#sideRakit').click();
          await expect(page.locator('#bosRakit')).toBeVisible({ timeout: 8000 });
          for (const nama of createdMenuNames) {
            const row = page.locator(`#listMenu .item:has-text("${nama}")`).first();
            if ((await row.count()) > 0) {
              await row.locator('button[onclick*="hapus"]').click();
              await expect(page.locator(`#listMenu .item:has-text("${nama}")`)).toHaveCount(0, { timeout: 10000 }).catch(() => {});
            }
          }
          for (const [flag, mejaName] of [[createdMeja1, MEJA_1], [createdMeja2, MEJA_2]]) {
            if (!flag) continue;
            const row = page.locator(`#listMeja .item:has-text("${mejaName}")`).first();
            if ((await row.count()) > 0) {
              await row.locator('button[onclick*="hapus"]').click();
              await expect(page.locator(`#listMeja .item:has-text("${mejaName}")`)).toHaveCount(0, { timeout: 10000 }).catch(() => {});
            }
          }
          if (createdDapur) {
            const row = page.locator(`#listDapur .item:has-text("${DAPUR_NAME}")`).first();
            if ((await row.count()) > 0) {
              await row.locator('button[onclick*="hapus"]').click();
              await expect(page.locator(`#listDapur .item:has-text("${DAPUR_NAME}")`)).toHaveCount(0, { timeout: 10000 }).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }
    await context.close();
  }
});
