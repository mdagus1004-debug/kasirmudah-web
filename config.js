// config.js - VERSI 31 - FINAL IKUT APPWRITE + TRIAL 14 HARI + PERPANJANG
window.WARUNG_CONFIG = {
  APPWRITE_ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  APPWRITE_PROJECT: '6b0eb6a000270b14b368',
  // CUMA 1 DB - sesuai Appwrite Free Plan
  DB_ID: '6b0eb769002eaf3037c2',
  LICENSE_DB_ID: '6b0eb769002eaf3037c2',
  LICENSE_TABLE_ID: '6b0f0fee0023562e1174',
  // PATOK TRIAL - FIX 14 HARI
  TRIAL_HARI: 14,
  COL: {
    licenses: '6b0f0fee0023562e1174',
    dapurs: '6b0eb7cf002bd1fdbf55',
    menus: '6b0eb96e001b653b9591',
    mejas: '6b0eba170013a89a10bc',
    stafs: '6b0eba480019619d83cb',
    orders: '6b0eba8800128647bee8',
    logs: '6b0f00a90020ec804e49',
    // BARU V31 - BUAT CARA B + PASSWORD CARA 2
    // Isi ID-nya setelah kamu buat table-nya di Appwrite
    perpanjang_requests: 'ISI_ID_TABLE_PERPANJANG_REQUESTS',
    settings: 'ISI_ID_TABLE_SETTINGS'
  }
};

// Alias lama biar file lama tidak error
window.APPWRITE_CONFIG = {
  ENDPOINT: window.WARUNG_CONFIG.APPWRITE_ENDPOINT,
  PROJECT_ID: window.WARUNG_CONFIG.APPWRITE_PROJECT,
  PROJECT: window.WARUNG_CONFIG.APPWRITE_PROJECT
};

// Helper - WAJIB dipakai semua file
window.getKodeWarungData = function(){
  return (localStorage.getItem('km_kode_warung') || '').trim().toUpperCase();
};

// Query bener pakai SDK, bukan string
window.queryKodeWarung = function(){
  var kode = window.getKodeWarungData();
  // Nanti di file lain pakai: Query.equal("kode_warung", [kode])
  return kode;
};
