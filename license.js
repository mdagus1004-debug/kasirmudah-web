// license.js v2 - SATU FILE UNTUK SEMUA WARUNG - 2026-12-02
window.LICENSE_CONFIG = {
  ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  PROJECT: '6b0eb6a000270b14b368',
  DB_ID: '6b0eb784003d89035381',
  COL_LICENSE: '6b0f0fee0023562e1174'
};

// Ambil kode: 1. dari link ?kode= dulu, 2. baru dari simpanan HP
window.getKodeWarung = function(){
  try{
    var params = new URLSearchParams(window.location.search);
    var kodeUrl = params.get('kode');
    if(kodeUrl){
      kodeUrl = kodeUrl.trim().toUpperCase();
      localStorage.setItem('km_kode_warung', kodeUrl);
      return kodeUrl;
    }
  }catch(e){}
  return (localStorage.getItem('km_kode_warung') || '').trim().toUpperCase();
};

// Tanya ke Appwrite, ada atau tidak warung ini
window.cekLisensi = async function(){
  var kode = window.getKodeWarung();
  if(!kode){
    kode = prompt('Masukkan Kode Warung:');
    if(!kode) return null;
    kode = kode.trim().toUpperCase();
    localStorage.setItem('km_kode_warung', kode);
  }
  var cfg = window.LICENSE_CONFIG;
  var q = encodeURIComponent('equal("kode_warung", "' + kode + '")');
  var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.COL_LICENSE + '/rows?queries[]=' + q;
  var res = await fetch(url, { headers: { 'X-Appwrite-Project': cfg.PROJECT } });
  var data = await res.json();
  var rows = data.rows || data.documents || [];
  if(!rows || rows.length === 0) return null;
  return rows[0];
};

// Untuk bos.html panggil - supaya bos.html tidak perlu fikir lagi
window.cekLisensiBos = async function(){
  var lic = await window.cekLisensi();
  return lic;
};
