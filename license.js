// license.js - SATU FILE UNTUK SEMUA WARUNG, JANGAN DIUBAH LAGI
window.LICENSE_CONFIG = {
  ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  PROJECT: '6b0eb6a000270b14b368',
  DB_ID: '6b0eb784003d89035381',
  COL_LICENSE: '6b0f0fee0023562e1174'
};

window.getKodeWarung = function(){
  return localStorage.getItem('km_kode_warung') || '';
};

window.cekLisensi = async function(){
  let kode = window.getKodeWarung();
  if(!kode){
    kode = prompt('Masukkan Kode Warung kamu (contoh: WARUNG-8821):');
    if(!kode) return null;
    kode = kode.trim();
    localStorage.setItem('km_kode_warung', kode);
  }
  const cfg = window.LICENSE_CONFIG;
  const q = encodeURIComponent('equal("kode_warung", "' + kode + '")');
  const url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.COL_LICENSE + '/rows?queries[]=' + q;
  const res = await fetch(url, { headers: { 'X-Appwrite-Project': cfg.PROJECT } });
  const data = await res.json();
  const rows = data.rows || data.documents || [];
  if(!rows || rows.length === 0) return null;
  return rows[0];
};
