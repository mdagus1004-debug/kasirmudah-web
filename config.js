// config.js - V31 FINAL - ID SUDAH LENGKAP
window.WARUNG_CONFIG = {
  APPWRITE_ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  APPWRITE_PROJECT: '6b0eb6a000270b14b368',
  DB_ID: '6b0eb769002eaf3037c2',
  LICENSE_DB_ID: '6b0eb769002eaf3037c2',
  LICENSE_TABLE_ID: '6b0f0fee0023562e1174',
  TRIAL_HARI: 14,
  COL: {
    licenses: '6b0f0fee0023562e1174',
    dapurs: '6b0eb7cf002bd1fdbf55',
    menus: '6b0eb96e001b653b9591',
    mejas: '6b0eba170013a89a10bc',
    stafs: '6b0eba480019619d83cb',
    orders: '6b0eba8800128647bee8',
    logs: '6b0f00a90020ec804e49',
    perpanjang_requests: '6b1bd51a00283d4e9ca0',
    settings: '6b1bd5ff003c6d5a0b83',
    addon_requests: '6b1dcd970021495f7361',
    pengaturan: '6b1df10b002aaa20ba5c'
  }
};

window.APPWRITE_CONFIG = {
  ENDPOINT: window.WARUNG_CONFIG.APPWRITE_ENDPOINT,
  PROJECT_ID: window.WARUNG_CONFIG.APPWRITE_PROJECT,
  PROJECT: window.WARUNG_CONFIG.APPWRITE_PROJECT
};

window.getKodeWarungData = function(){
  return (localStorage.getItem('km_kode_warung') || '').trim().toUpperCase();
};

window.queryKodeWarung = function(){
  return window.getKodeWarungData();
};
