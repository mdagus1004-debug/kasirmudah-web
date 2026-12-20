// playwright.alur-warung.config.js
// Konfigurasi khusus tes E2E alur warung pertama (screenshot & trace saat gagal).

const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'alur-warung-pertama.test.js',
  timeout: 180000,
  retries: 0,
  workers: 1,
  outputDir: 'test-results/alur-warung',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report/alur-warung', open: 'never' }],
  ],
  use: {
    baseURL: (process.env.BASE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, ''),
    viewport: { width: 1366, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 15000,
  },
});
