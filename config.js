// config.js - DASAR KUAT UNTUK 1000 WARUNG
window.WARUNG_CONFIG = {
  APPWRITE_ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  APPWRITE_PROJECT: '6b0eb6a000270b14b368',
  // DB 1 - Cuma untuk license, jangan campur dengan data
  LICENSE_DB_ID: '6b0eb769002eaf3037c2',
  LICENSE_TABLE_ID: '6b0f0fee0023562e1174',
  // DB 2 - Untuk semua data warung
  DB_ID: '6b0eb784003d89035381',
  COL: {
    dapurs: '6b0eb7cf002bd1fdbf55',
    menus: '6b0eb96e001b653b9591',
    mejas: '6b0eba170013a89a10bc',
    stafs: '6b0eba480019619d83cb',
    orders: '6b0eba8800128647bee8',
    logs: '6b0f00a90020ec804e49',
    licenses: '6b0f0fee0023562e1174'
  }
};
// Alias lama biar file lama tidak error
window.APPWRITE_CONFIG = {
  ENDPOINT: window.WARUNG_CONFIG.APPWRITE_ENDPOINT,
  PROJECT_ID: window.WARUNG_CONFIG.APPWRITE_PROJECT,
  PROJECT: window.WARUNG_CONFIG.APPWRITE_PROJECT
};
// Helper - WAJIB dipakai semua file kasir/bos/dapur
// Biar data 1000 warung tidak nyampur
window.getKodeWarungData = function(){
  return (localStorage.getItem('km_kode_warung') || '').trim().toUpperCase();
};
// Setiap query ke Appwrite HARUS tambah ini:
// equal("kode_warung", ["KM-XXXX"])
window.queryKodeWarung = function(){
  var kode = window.getKodeWarungData();
  return 'equal("kode_warung", ["' + kode + '"])';
};
