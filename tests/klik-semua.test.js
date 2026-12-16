// tests/klik-semua.test.js
// Robot Playwright menyeluruh: Login PIN (BOS, Kasir, Pelayan, Dapur) -> klik semua tombol
// Menggunakan data dummy berawalan/mengandung "TEST" saja untuk create/edit/bayar/batal/hapus.
// Tidak pernah menyentuh data asli, pembayaran DANA asli, atau paket perpanjang/addon berbayar.
//
// Cara menjalankan (1 perintah):
// KODE_WARUNG=KM-XXXX-XXXX PIN_BOS=1234 PIN_KASIR=2222 PIN_PELAYAN=1111 PIN_DAPUR=3333 npx playwright test tests/klik-semua.test.js

const { test, expect } = require('@playwright/test');

const BASE_URL = (process.env.BASE_URL || 'https://kasirmudah.app').replace(/\/+$/, '');
const KODE_WARUNG = (process.env.KODE_WARUNG || '').trim().toUpperCase();
const PIN_BOS = (process.env.PIN_BOS || '').trim();
const PIN_KASIR = (process.env.PIN_KASIR || '').trim();
const PIN_PELAYAN = (process.env.PIN_PELAYAN || '').trim();
const PIN_DAPUR = (process.env.PIN_DAPUR || '').trim();

const TAG = 'TEST';
const DUMMY_DAPUR = `Dapur ${TAG}`;
const DUMMY_MEJA_1 = `Meja ${TAG} 1`;
const DUMMY_MEJA_2 = `Meja ${TAG} 2`;
const DUMMY_MENU = `Menu ${TAG}`;
const DUMMY_STAF = `Staf ${TAG}`;

test.setTimeout(240000);

function pad(str, len) {
  const s = String(str || '').replace(/[\r\n|]+/g, ' ').trim();
  if (s.length >= len) return s.slice(0, len);
  return s + ' '.repeat(len - s.length);
}

function formatReportTable(rows) {
  const w1 = Math.max(24, ...rows.map((r) => String(r.tombol || '').length));
  const w2 = Math.max(14, ...rows.map((r) => String(r.halaman || '').length));
  const w3 = Math.max(17, ...rows.map((r) => String(r.status || '').length));
  const header = `${pad('Nama Tombol', w1)} | ${pad('Halaman', w2)} | ${pad('Berfungsi / Rusak', w3)} | Pesan Error-nya`;
  const sep = `${'-'.repeat(w1)}-+-${'-'.repeat(w2)}-+-${'-'.repeat(w3)}-+----------------`;
  const lines = rows.map((r) => `${pad(r.tombol, w1)} | ${pad(r.halaman, w2)} | ${pad(r.status, w3)} | ${String(r.error || '-').replace(/[\r\n]+/g, ' ').trim()}`);
  return [header, sep, ...lines].join('\n');
}

test('Klik semua tombol BOS, Pelayan, Dapur, Kasir dengan data dummy TEST', async ({ browser }) => {
  if (!KODE_WARUNG || !PIN_BOS) {
    throw new Error(
      'Set env KODE_WARUNG dan PIN_BOS dulu. Contoh:\n' +
      'KODE_WARUNG=KM-XXXX-XXXX PIN_BOS=1234 PIN_KASIR=2222 PIN_PELAYAN=1111 PIN_DAPUR=3333 npx playwright test tests/klik-semua.test.js'
    );
  }

  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    window.__printCount = 0;
    window.print = () => { window.__printCount += 1; };
    window.__openedUrls = [];
    const origOpen = window.open;
    window.open = (u) => {
      window.__openedUrls.push(String(u || ''));
      return { document: { write() {}, close() {} }, focus() {}, print() {}, close() {} };
    };
    window.__origOpen = origOpen;
  });

  const page = await context.newPage();
  const report = [];

  // Buffer error sementara per langkah
  let stepPageErrors = [];
  let stepConsoleErrors = [];
  let stepApiErrors = [];
  let stepAlerts = [];
  let promptQueue = [];
  let confirmHandler = () => true;

  page.on('pageerror', (err) => {
    stepPageErrors.push(err && err.message ? err.message : String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!/favicon\.ico|WebSocket/i.test(txt)) stepConsoleErrors.push(txt);
    }
  });
  page.on('response', async (res) => {
    try {
      const u = res.url();
      if (u.includes('/api/') && res.status() >= 400) {
        let detail = `HTTP ${res.status()}`;
        try {
          const j = await res.json();
          if (j && (j.error || j.message)) detail += `: ${j.error || j.message}`;
        } catch (_) {}
        stepApiErrors.push(`${new URL(u).pathname} -> ${detail}`);
      }
    } catch (_) {}
  });
  page.on('dialog', async (dialog) => {
    const type = dialog.type();
    const msg = dialog.message();
    if (type === 'prompt') {
      const ans = promptQueue.length ? promptQueue.shift() : dialog.defaultValue();
      await dialog.accept(ans === null || ans === undefined ? '' : String(ans));
    } else if (type === 'confirm') {
      const ok = typeof confirmHandler === 'function' ? confirmHandler(msg) : true;
      if (ok) await dialog.accept();
      else await dialog.dismiss();
    } else {
      stepAlerts.push(msg);
      await dialog.accept();
    }
  });

  function resetStepBuffers() {
    stepPageErrors = [];
    stepConsoleErrors = [];
    stepApiErrors = [];
    stepAlerts = [];
    promptQueue = [];
    confirmHandler = () => true;
  }

  async function checkPageNotBlank() {
    const len = await page.evaluate(() => (document.body && document.body.innerText ? document.body.innerText.trim().length : 0));
    if (len === 0) throw new Error('Halaman blank (body kosong)');
  }

  async function runStep(tombol, halaman, fn, opts = {}) {
    resetStepBuffers();
    let status = 'Berfungsi';
    const errs = [];
    try {
      await fn();
      await page.waitForTimeout(opts.waitMs || 350);
      await checkPageNotBlank();
    } catch (e) {
      status = 'Rusak';
      errs.push(e && e.message ? e.message : String(e));
    }
    if (stepPageErrors.length) {
      status = 'Rusak';
      errs.push('JS Error: ' + stepPageErrors.join('; '));
    }
    if (stepConsoleErrors.length) {
      status = 'Rusak';
      errs.push('Console Error: ' + stepConsoleErrors.join('; '));
    }
    if (stepApiErrors.length && !opts.allowApiError) {
      status = 'Rusak';
      errs.push('API Gagal: ' + stepApiErrors.join('; '));
    }
    if (stepAlerts.length && !opts.allowAlert) {
      for (const a of stepAlerts) {
        if (/gagal|error|salah|tidak valid|habis|terkunci|ditolak|unauthorized|blank/i.test(a)) {
          status = 'Rusak';
          errs.push('Alert: ' + a);
        }
      }
    }
    report.push({
      tombol,
      halaman,
      status,
      error: errs.length ? errs.join(' | ') : '-',
    });
    return status === 'Berfungsi';
  }

  async function loginViaPin(role, pin, targetPage) {
    await page.goto(`${BASE_URL}/masuk.html`, { waitUntil: 'domcontentloaded' });
    await page.locator(`#peran-${role}`).click();
    await page.locator('#tabMasuk').click();
    await page.locator('#tabLoginPin').click();
    await page.locator('#kodeWarungMasuk').fill(KODE_WARUNG);
    await page.locator('#pinMasuk').fill(pin);
    await Promise.all([
      page.waitForURL(new RegExp(targetPage.replace('.', '\\.')), { timeout: 20000 }),
      page.locator('#t-masukPinBtn').click(),
    ]);
    await page.waitForLoadState('networkidle').catch(() => {});
  }

  async function safeLogout(halaman, btnSelector) {
    await runStep('Logout', halaman, async () => {
      await Promise.all([
        page.waitForURL(/masuk\.html/, { timeout: 15000 }),
        page.locator(btnSelector).first().click(),
      ]);
    });
  }

  // Simpan nama item dummy yang berhasil dibuat agar cleanup hanya menghapus data TEST
  let createdDapur = false;
  let createdMeja1 = false;
  let createdMeja2 = false;
  let createdMenu = false;
  let createdStaf = false;
  let dummyDapurForMenu = DUMMY_DAPUR;

  // =========================================================================
  // 1. BOS: Login PIN + Dashboard + Rakit (Dummy TEST) + Pengaturan + Log
  // =========================================================================
  const bosLoginOk = await runStep('Login PIN BOS', 'masuk.html', async () => {
    await loginViaPin('bos', PIN_BOS, 'bos.html');
    await expect(page.locator('#bosContent')).toBeVisible({ timeout: 20000 });
  });

  if (bosLoginOk) {
    // --- Tab Dashboard ---
    await runStep('Refresh Data', 'bos.html (Dashboard)', async () => {
      await page.locator('#btnRefresh').click();
    }, { waitMs: 700 });

    await runStep('Tampilkan Tanggal', 'bos.html (Dashboard)', async () => {
      const today = new Date().toISOString().slice(0, 10);
      await page.locator('#filterTanggal').fill(today);
      await page.locator('#btnTampilkan').click();
    });

    await runStep('Tampilkan Rentang', 'bos.html (Dashboard)', async () => {
      const today = new Date().toISOString().slice(0, 10);
      await page.locator('#filterDari').fill(today);
      await page.locator('#filterSampai').fill(today);
      await page.locator('#btnRentang').click();
    });

    await runStep('Reset Hari Ini', 'bos.html (Dashboard)', async () => {
      await page.locator('#btnHariIni').click();
    });

    await runStep('Simpan Target Harian', 'bos.html (Dashboard)', async () => {
      const cur = await page.locator('#inputTarget').inputValue();
      if (!cur) await page.locator('#inputTarget').fill('0');
      await page.locator('#btnSimpanTarget').click();
    });

    await runStep('Simpan Kas', 'bos.html (Dashboard)', async () => {
      const a = await page.locator('#inputKasAwal').inputValue();
      const f = await page.locator('#inputKasFisik').inputValue();
      if (!a) await page.locator('#inputKasAwal').fill('0');
      if (!f) await page.locator('#inputKasFisik').fill('0');
      await page.locator('#btnSimpanKas').click();
    });

    await runStep('Simpan Biaya', 'bos.html (Dashboard)', async () => {
      for (const id of ['#biayaGaji', '#biayaListrik', '#biayaSewa', '#biayaLain']) {
        if (!(await page.locator(id).inputValue())) await page.locator(id).fill('0');
      }
      await page.locator('#btnSimpanBiaya').click();
    });

    await runStep('Cari Order', 'bos.html (Dashboard)', async () => {
      await page.locator('#inputCari').fill(TAG);
      await page.locator('#btnCari').click();
    });

    await runStep('Tampilkan Semua Order', 'bos.html (Dashboard)', async () => {
      await page.locator('#btnTampilSemua').click();
    });

    await runStep('Print Laporan', 'bos.html (Dashboard)', async () => {
      await page.locator('#btnPrint').click();
    });

    await runStep('Salin Laporan', 'bos.html (Dashboard)', async () => {
      await page.locator('#btnSalin').click();
    });

    await runStep('Export CSV Tanggal', 'bos.html (Dashboard)', async () => {
      const dlPromise = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
      await page.locator('#btnCsvHarian').click();
      await dlPromise;
    }, { allowAlert: true });

    await runStep('Export CSV Rentang', 'bos.html (Dashboard)', async () => {
      const dlPromise = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
      await page.locator('#btnCsvRentang').click();
      await dlPromise;
    }, { allowAlert: true });

    await runStep('Export CSV Bulanan', 'bos.html (Dashboard)', async () => {
      const ym = new Date().toISOString().slice(0, 7);
      await page.locator('#csvBulanPilih').fill(ym);
      const dlPromise = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
      await page.locator('#btnCsvBulanan').click();
      await dlPromise;
    }, { allowAlert: true });

    // --- Tab Rakit (khusus data dummy TEST) ---
    await runStep('Buka Tab Rakit', 'bos.html (Rakit)', async () => {
      await page.locator('#sideRakit').click();
      await expect(page.locator('#bosRakit')).toBeVisible();
    });

    await runStep('Tambah Dapur TEST', 'bos.html (Rakit)', async () => {
      confirmHandler = () => false; // kalau kuota penuh, JANGAN buka beliTambah/perpanjang
      await page.locator('#inDapur').fill(DUMMY_DAPUR);
      await page.locator('#btnTambahDapur').click();
      await page.waitForTimeout(800);
      createdDapur = (await page.locator(`#listDapur .item:has-text("${DUMMY_DAPUR}")`).count()) > 0;
    }, { waitMs: 800, allowAlert: true });

    await runStep('Tambah Meja TEST 1', 'bos.html (Rakit)', async () => {
      confirmHandler = () => false;
      await page.locator('#inMeja').fill(DUMMY_MEJA_1);
      await page.locator('#btnTambahMeja').click();
      await page.waitForTimeout(800);
      createdMeja1 = (await page.locator(`#listMeja .item:has-text("${DUMMY_MEJA_1}")`).count()) > 0;
    }, { waitMs: 800, allowAlert: true });

    await runStep('Tambah Meja TEST 2', 'bos.html (Rakit)', async () => {
      confirmHandler = () => false;
      await page.locator('#inMeja').fill(DUMMY_MEJA_2);
      await page.locator('#btnTambahMeja').click();
      await page.waitForTimeout(800);
      createdMeja2 = (await page.locator(`#listMeja .item:has-text("${DUMMY_MEJA_2}")`).count()) > 0;
    }, { waitMs: 800, allowAlert: true });

    await runStep('Tambah Menu TEST', 'bos.html (Rakit)', async () => {
      confirmHandler = () => false;
      const dapurOpts = await page.locator('#inMenuDapur option').allTextContents();
      dummyDapurForMenu = dapurOpts.includes(DUMMY_DAPUR) ? DUMMY_DAPUR : (dapurOpts.find((x) => x && !/Buat Dapur/i.test(x)) || '');
      if (!dummyDapurForMenu) throw new Error('Tidak ada pilihan dapur untuk Menu TEST');
      await page.locator('#inMenuNama').fill(DUMMY_MENU);
      await page.locator('#inMenuHarga').fill('10000');
      await page.locator('#inMenuModal').fill('5000');
      await page.locator('#inMenuStok').fill('50');
      await page.locator('#inMenuDiskon').fill('0');
      await page.locator('#inMenuDapur').selectOption(dummyDapurForMenu);
      await page.locator('#btnTambahMenu').click();
      await page.waitForTimeout(900);
      createdMenu = (await page.locator(`#listMenu .item:has-text("${DUMMY_MENU}")`).count()) > 0;
      if (!createdMenu) throw new Error('Menu TEST belum muncul di #listMenu');
    }, { waitMs: 900 });

    if (createdMenu) {
      await runStep('+Stok Menu TEST', 'bos.html (Rakit)', async () => {
        promptQueue = ['5'];
        const row = page.locator(`#listMenu .item:has-text("${DUMMY_MENU}")`).first();
        await row.locator('button[onclick*="tambahStok"]').click();
      }, { waitMs: 700 });

      await runStep('Edit Menu TEST', 'bos.html (Rakit)', async () => {
        promptQueue = [DUMMY_MENU, '12000', '6000', '55', '0', dummyDapurForMenu, ''];
        const row = page.locator(`#listMenu .item:has-text("${DUMMY_MENU}")`).first();
        await row.locator('button[onclick*="editMenu"]').click();
      }, { waitMs: 800 });
    }

    await runStep('Tambah Staf TEST', 'bos.html (Rakit)', async () => {
      confirmHandler = () => false; // jika jatah habis, batalkan dialog beli tambah
      await page.locator('#inStaf').fill(DUMMY_STAF);
      await page.locator('#inStafPeran').selectOption('Pelayan');
      await page.locator('#inStafPin').fill('9876');
      await page.locator('#btnTambahStaf').click();
      await page.waitForTimeout(800);
      createdStaf = (await page.locator(`#listStaf .item:has-text("${DUMMY_STAF}")`).count()) > 0;
    }, { waitMs: 800, allowAlert: true, allowApiError: true });

    if (createdStaf) {
      await runStep('Edit PIN Staf TEST', 'bos.html (Rakit)', async () => {
        promptQueue = ['9875'];
        const row = page.locator(`#listStaf .item:has-text("${DUMMY_STAF}")`).first();
        await row.locator('button[onclick*="editStaf"]').click();
      }, { waitMs: 700 });

      await runStep('Hapus Staf TEST', 'bos.html (Rakit)', async () => {
        confirmHandler = () => true;
        const row = page.locator(`#listStaf .item:has-text("${DUMMY_STAF}")`).first();
        await row.locator('button[onclick*="hapus"]').click();
        createdStaf = false;
      }, { waitMs: 700 });
    }

    // --- Tab Pengaturan ---
    await runStep('Buka Tab Pengaturan', 'bos.html (Pengaturan)', async () => {
      await page.locator('#sidePengaturan').click();
      await expect(page.locator('#bosPengaturan')).toBeVisible();
    });

    await runStep('Refresh QR', 'bos.html (Pengaturan)', async () => {
      await page.locator('#btnRefreshQr').click();
    });

    await runStep('Print Semua QR', 'bos.html (Pengaturan)', async () => {
      await page.locator('#btnPrintSemua').click();
    });

    await runStep('Simpan Zona Waktu', 'bos.html (Pengaturan)', async () => {
      await page.locator('button[onclick*="simpanTimezoneBos"]').click();
    }, { waitMs: 600 });

    await runStep('Simpan Pengaturan Pajak', 'bos.html (Pengaturan)', async () => {
      await page.locator('button[onclick*="simpanPajakBos"]').click();
    }, { waitMs: 600 });

    await runStep('Simpan Pengaturan Hemat', 'bos.html (Pengaturan)', async () => {
      await page.locator('button[onclick*="simpanHematBos"]').click();
    }, { waitMs: 600 });

    const katalogVisible = await page.locator('#boxPengaturanKatalog').isVisible();
    if (katalogVisible) {
      await runStep('Simpan Pengaturan Katalog', 'bos.html (Pengaturan)', async () => {
        await page.locator('button[onclick*="simpanPengaturanKatalog"]').click();
      }, { waitMs: 700 });
    }

    // --- Tab Log ---
    await runStep('Buka Tab Log', 'bos.html (Log)', async () => {
      await page.locator('#sideLog').click();
      await expect(page.locator('#bosLog')).toBeVisible();
    });

    await runStep('Refresh Log', 'bos.html (Log)', async () => {
      await page.locator('#btnRefreshLog').click();
    }, { waitMs: 600 });

    await safeLogout('bos.html', 'button[onclick*="logoutBos"]');
  }

  // =========================================================================
  // 2. PELAYAN: Login PIN + Pilih Meja TEST + Tambah Menu TEST + Kirim Order
  // =========================================================================
  let sentOrderToDapur = false;
  if (!PIN_PELAYAN) {
    report.push({ tombol: 'Login PIN Pelayan', halaman: 'masuk.html', status: 'Rusak', error: 'Env PIN_PELAYAN belum diisi' });
  } else {
    const pelLoginOk = await runStep('Login PIN Pelayan', 'masuk.html', async () => {
      await loginViaPin('pelayan', PIN_PELAYAN, 'pelayan.html');
      await expect(page.locator('#pelayanContent')).toBeVisible({ timeout: 20000 });
    });

    if (pelLoginOk) {
      await runStep('Refresh Pelayan', 'pelayan.html', async () => {
        await page.locator('button[onclick*="loadAll"]').first().click();
      }, { waitMs: 700 });

      await runStep('Tipe Takeaway / Dine-In', 'pelayan.html', async () => {
        await page.locator('#btnTipeTake').click();
        await page.locator('#btnTipeDine').click();
      });

      await runStep('Pilih Staf Pelayan', 'pelayan.html', async () => {
        const btns = page.locator('#pilihPelayanArea button');
        if ((await btns.count()) > 0) await btns.first().click();
      });

      const targetMejaPelayan = createdMeja1 ? DUMMY_MEJA_1 : null;
      await runStep('Pilih Meja TEST (Pelayan)', 'pelayan.html', async () => {
        if (targetMejaPelayan && (await page.locator(`#listMejaBtn button:has-text("${targetMejaPelayan}")`).count()) > 0) {
          await page.locator(`#listMejaBtn button:has-text("${targetMejaPelayan}")`).first().click();
        } else {
          const firstMeja = page.locator('#listMejaBtn button').first();
          if ((await firstMeja.count()) === 0) throw new Error('Daftar meja kosong');
          await firstMeja.click();
        }
      });

      if (createdMenu) {
        await runStep('Tambah Menu TEST ke Keranjang (Pelayan)', 'pelayan.html', async () => {
          const card = page.locator(`#listMenuPelayan .pelayan-menu-card:has-text("${DUMMY_MENU}")`).first();
          await card.locator('button[onclick*="tambahKeranjang"]').click();
          if (await page.locator('#modalVarianPelayan').isVisible()) {
            await page.locator('#varianModalList button').first().click();
          }
          await expect(page.locator('#isiKeranjang .item')).toHaveCount(1);
        });

        await runStep('Tombol +/-/Hapus Keranjang (Pelayan)', 'pelayan.html', async () => {
          await page.locator('#isiKeranjang button[onclick*="tambahByIdx"]').first().click();
          await page.locator('#isiKeranjang button[onclick*="kurangKeranjangIdx"]').first().click();
          await page.locator('#isiKeranjang button[onclick*="hapusKeranjangIdx"]').first().click();
          // Tambah ulang 2x untuk tes Dapur & Kasir
          const card = page.locator(`#listMenuPelayan .pelayan-menu-card:has-text("${DUMMY_MENU}")`).first();
          await card.locator('button[onclick*="tambahKeranjang"]').click();
          await page.locator('#isiKeranjang button[onclick*="tambahByIdx"]').first().click();
        });

        sentOrderToDapur = await runStep('Kirim Order TEST ke Dapur (Pelayan)', 'pelayan.html', async () => {
          await page.locator('#btnKirimOrder').click();
          await page.waitForTimeout(900);
        }, { waitMs: 900 });
      }

      await safeLogout('pelayan.html', 'button[onclick*="logoutPelayan"]');
    }
  }

  // =========================================================================
  // 3. DAPUR: Login PIN + Filter Stasiun + Masak/Selesai (Order Menu TEST)
  // =========================================================================
  if (!PIN_DAPUR) {
    report.push({ tombol: 'Login PIN Dapur', halaman: 'masuk.html', status: 'Rusak', error: 'Env PIN_DAPUR belum diisi' });
  } else {
    const dapLoginOk = await runStep('Login PIN Dapur', 'masuk.html', async () => {
      await loginViaPin('dapur', PIN_DAPUR, 'dapur.html');
      await expect(page.locator('#dapurContent')).toBeVisible({ timeout: 20000 });
    });

    if (dapLoginOk) {
      await runStep('Refresh Dapur', 'dapur.html', async () => {
        await page.locator('button[onclick*="loadAll"]').first().click();
      }, { waitMs: 700 });

      await runStep('Pilih Stasiun Dapur', 'dapur.html', async () => {
        const stationBtn = page.locator(`#listDapurBtn button:has-text("${dummyDapurForMenu}")`);
        if ((await stationBtn.count()) > 0) await stationBtn.first().click();
        else if ((await page.locator('#listDapurBtn button').count()) > 0) await page.locator('#listDapurBtn button').first().click();
      });

      if (sentOrderToDapur && createdMenu) {
        const ticketSelector = `#orderDapur .kds-ticket:has-text("${DUMMY_MENU}")`;
        const ticketCount = await page.locator(ticketSelector).count();
        if (ticketCount > 0) {
          const masakBtn = page.locator(ticketSelector).first().locator('button[onclick*="mulaiMasakDapur"]');
          if ((await masakBtn.count()) > 0) {
            await runStep('Masak Order TEST (Dapur)', 'dapur.html', async () => {
              await masakBtn.first().click();
            }, { waitMs: 700 });
          }

          await runStep('Masak Selesai Order TEST (Dapur)', 'dapur.html', async () => {
            const ticket = page.locator(ticketSelector).first();
            await ticket.locator('button[onclick*="selesaiDapur"]').click();
          }, { waitMs: 700 });
        }
      }

      await safeLogout('dapur.html', 'button[onclick*="logoutDapur"]');
    }
  }

  // =========================================================================
  // 4. KASIR: Login PIN + Buat Order TEST + Pindah Meja + Split + Batal + Bayar Tunai + Shift
  // =========================================================================
  if (!PIN_KASIR) {
    report.push({ tombol: 'Login PIN Kasir', halaman: 'masuk.html', status: 'Rusak', error: 'Env PIN_KASIR belum diisi' });
  } else {
    const kasLoginOk = await runStep('Login PIN Kasir', 'masuk.html', async () => {
      await loginViaPin('kasir', PIN_KASIR, 'kasir.html');
      await expect(page.locator('#kasirContent')).toBeVisible({ timeout: 20000 });
    });

    if (kasLoginOk) {
      await runStep('Refresh Kasir', 'kasir.html', async () => {
        await page.locator('button[onclick*="loadAll"]').first().click();
      }, { waitMs: 700 });

      await runStep('Pilih Kasir & Cara Bayar Tunai', 'kasir.html', async () => {
        const ks = page.locator('#pilihKasirArea button');
        if ((await ks.count()) > 0) await ks.first().click();
        await page.locator('#pilihBayarArea button[onclick*="Tunai"]').first().click();
      });

      // Buat Order Dummy via Tab Buat Order Kasir (untuk uji +/-/Batal Order)
      await runStep('Tab Buat Order (Kasir)', 'kasir.html', async () => {
        await page.locator('#tabKasirOrder').click();
        await expect(page.locator('#panelKasirOrder')).toBeVisible();
      });

      await runStep('Tipe Takeaway / Dine-In (Kasir)', 'kasir.html', async () => {
        await page.locator('#btnKasirTipeTake').click();
        await page.locator('#btnKasirTipeDine').click();
      });

      if (createdMenu && createdMeja1) {
        await runStep('Pilih Meja TEST & Tambah Menu TEST (Kasir)', 'kasir.html', async () => {
          await page.locator(`#listMejaKasirOrder button:has-text("${DUMMY_MEJA_1}")`).first().click();
          const card = page.locator(`#listMenuKasirOrder .pelayan-menu-card:has-text("${DUMMY_MENU}")`).first();
          await card.locator('button[onclick*="tambahKeranjangKasir"]').click();
          if (await page.locator('#modalVarianKasir').isVisible()) {
            await page.locator('#varianKasirList button').first().click();
          }
          await page.locator('#isiKeranjangKasir button[onclick*="tambahKasirCartIdx"]').first().click();
          await page.locator('#isiKeranjangKasir button[onclick*="kurangKasirCartIdx"]').first().click();
          await expect(page.locator('#isiKeranjangKasir .item')).toHaveCount(1);
        });

        await runStep('Kirim Order TEST dari Kasir', 'kasir.html', async () => {
          await page.locator('#btnKirimOrderKasir').click();
          await page.waitForTimeout(900);
        }, { waitMs: 900 });
      }

      await runStep('Tab Bayar Meja (Kasir)', 'kasir.html', async () => {
        await page.locator('#tabKasirBayar').click();
        await expect(page.locator('#panelKasirBayar')).toBeVisible();
      });

      // Semua aksi meja hanya dijalankan pada kartu meja dummy TEST
      const cardMejaTest1 = page.locator(`#listKasir .meja-kasir:has-text("${DUMMY_MEJA_1}")`).first();
      if (createdMeja1 && (await cardMejaTest1.count()) > 0) {
        let activeDummyMeja = DUMMY_MEJA_1;

        if (createdMeja2) {
          const moved = await runStep('Pindah Meja (TEST 1 -> TEST 2)', 'kasir.html', async () => {
            await cardMejaTest1.locator('button[onclick*="bukaPindahMeja"]').click();
            await expect(page.locator('#modalPindah')).toBeVisible();
            await page.locator('#pindahTujuan').selectOption(DUMMY_MEJA_2);
            await page.locator('#modalPindah button[onclick*="konfirmasiPindahMeja"]').click();
          }, { waitMs: 900 });
          if (moved) activeDummyMeja = DUMMY_MEJA_2;
        } else {
          await runStep('Buka & Tutup Modal Pindah Meja', 'kasir.html', async () => {
            await cardMejaTest1.locator('button[onclick*="bukaPindahMeja"]').click();
            if (await page.locator('#modalPindah').isVisible()) {
              await page.locator('#modalPindah button[onclick*="tutupPindahMeja"]').click();
            }
          }, { allowAlert: true });
        }

        const activeCard = page.locator(`#listKasir .meja-kasir:has-text("${activeDummyMeja}")`).first();

        // Uji Batal 1 item order dummy jika ada > 1 item
        if ((await activeCard.locator('button[onclick*="batalOrder"]').count()) > 1) {
          await runStep('Batal 1 Item Order TEST (Kasir)', 'kasir.html', async () => {
            await activeCard.locator('button[onclick*="batalOrder"]').last().click();
          }, { waitMs: 800 });
        }

        await runStep('Lihat, Print, Salin & Tutup Struk', 'kasir.html', async () => {
          await activeCard.locator('button[onclick*="lihatStruk"]').click();
          await expect(page.locator('#modalStruk')).toBeVisible();
          await page.locator('#btnPrintStruk').click();
          await page.locator('#btnSalinStruk').click();
          await page.locator('#btnTutupStruk').click();
        });

        await runStep('Buka & Tutup Split Bill', 'kasir.html', async () => {
          await activeCard.locator('button[onclick*="bukaSplitBill"]').click();
          await expect(page.locator('#modalSplit')).toBeVisible();
          await page.locator('#modalSplit button[onclick*="tutupSplitBill"]').click();
        });

        await runStep('Bayar Tunai Pas & Lunas Meja TEST', 'kasir.html', async () => {
          await activeCard.locator('button[onclick*="setBayarPas"]').click();
          await activeCard.locator('button[onclick*="selesaiMeja"]').click();
          await expect(page.locator('#modalStruk')).toBeVisible({ timeout: 10000 });
          await page.locator('#btnTutupStruk').click();
        }, { waitMs: 900 });
      }

      // Tutup Shift Kasir
      await runStep('Buka & Simpan Tutup Shift Kasir', 'kasir.html', async () => {
        await page.locator('button[onclick*="toggleShiftCard"]').click();
        await expect(page.locator('#boxShiftKasir')).toBeVisible();
        await page.locator('button[onclick*="simpanShiftKasir"]').click();
        await page.locator('button[onclick*="salinShiftKasir"]').click();
      }, { waitMs: 700, allowAlert: true });

      await safeLogout('kasir.html', 'button[onclick*="logoutKasir"]');
    }
  }

  // =========================================================================
  // 5. CLEANUP DATA DUMMY TEST DI BOS (hanya hapus item TEST)
  // =========================================================================
  if (createdMenu || createdMeja1 || createdMeja2 || createdDapur || createdStaf) {
    const reLoginOk = await runStep('Login BOS (Cleanup TEST)', 'masuk.html', async () => {
      await loginViaPin('bos', PIN_BOS, 'bos.html');
      await expect(page.locator('#bosContent')).toBeVisible({ timeout: 20000 });
      await page.locator('#sideRakit').click();
      await expect(page.locator('#bosRakit')).toBeVisible();
    });

    if (reLoginOk) {
      if (createdMenu) {
        await runStep('Hapus Menu TEST', 'bos.html (Cleanup)', async () => {
          confirmHandler = () => true;
          const row = page.locator(`#listMenu .item:has-text("${DUMMY_MENU}")`).first();
          if ((await row.count()) > 0) await row.locator('button[onclick*="hapus"]').click();
        }, { waitMs: 700 });
      }
      if (createdMeja1) {
        await runStep('Hapus Meja TEST 1', 'bos.html (Cleanup)', async () => {
          confirmHandler = () => true;
          const row = page.locator(`#listMeja .item:has-text("${DUMMY_MEJA_1}")`).first();
          if ((await row.count()) > 0) await row.locator('button[onclick*="hapus"]').click();
        }, { waitMs: 700 });
      }
      if (createdMeja2) {
        await runStep('Hapus Meja TEST 2', 'bos.html (Cleanup)', async () => {
          confirmHandler = () => true;
          const row = page.locator(`#listMeja .item:has-text("${DUMMY_MEJA_2}")`).first();
          if ((await row.count()) > 0) await row.locator('button[onclick*="hapus"]').click();
        }, { waitMs: 700 });
      }
      if (createdDapur) {
        await runStep('Hapus Dapur TEST', 'bos.html (Cleanup)', async () => {
          confirmHandler = () => true;
          const row = page.locator(`#listDapur .item:has-text("${DUMMY_DAPUR}")`).first();
          if ((await row.count()) > 0) await row.locator('button[onclick*="hapus"]').click();
        }, { waitMs: 700 });
      }
      if (createdStaf) {
        await runStep('Hapus Staf TEST', 'bos.html (Cleanup)', async () => {
          confirmHandler = () => true;
          const row = page.locator(`#listStaf .item:has-text("${DUMMY_STAF}")`).first();
          if ((await row.count()) > 0) await row.locator('button[onclick*="hapus"]').click();
        }, { waitMs: 700 });
      }
    }
  }

  await context.close();

  const tableText = formatReportTable(report);
  console.log('\n==================== LAPORAN KLIK SEMUA TOMBOL ====================\n' + tableText + '\n===================================================================\n');

  await test.info().attach('laporan-klik-semua.txt', {
    body: Buffer.from(tableText + '\n', 'utf8'),
    contentType: 'text/plain',
  });

  const broken = report.filter((r) => r.status !== 'Berfungsi');
  expect(broken.length, `Ada ${broken.length} tombol rusak:\n${tableText}`).toBe(0);
});
