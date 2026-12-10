// license.js v4 - FIX query format, localStorage fallback & network error handling
window.LICENSE_CONFIG = {
  ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  PROJECT: '6b0eb6a000270b14b368',
  DB_ID: '6b0eb784003d89035381',
  COL_LICENSE: '6b0f0fee0023562e1174'
};

window.getKodeWarung = function(){
  try{
    var params = new URLSearchParams(window.location.search);
    var kodeUrl = params.get('kode');
    if(kodeUrl){
      kodeUrl = kodeUrl.trim().toUpperCase().replace(/["\\]/g, '');
      localStorage.setItem('km_kode_warung', kodeUrl);
      localStorage.setItem('kode_warung', kodeUrl);
      return kodeUrl;
    }
  }catch(e){}
  var stored = (localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '').trim().toUpperCase().replace(/["\\]/g, '');
  if(stored){
    localStorage.setItem('km_kode_warung', stored);
    localStorage.setItem('kode_warung', stored);
  }
  return stored;
};

window.isLisensiAktif = function(lic){
  if(!lic) return false;
  if(lic.aktif === false || lic.aktif === 'false' || lic.aktif === 0 || lic.aktif === '0') return false;
  return Boolean(lic.aktif);
};

window.tanggalLisensiHariIni = function(){
  try{
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  }catch(e){
    return new Date().toISOString().slice(0, 10);
  }
};

window.cekLisensi = async function(){
  var kode = window.getKodeWarung();
  if(!kode){
    kode = prompt('Masukkan Kode Warung:');
    if(!kode) return null;
    kode = kode.trim().toUpperCase().replace(/["\\]/g, '');
    if(!kode) return null;
    localStorage.setItem('km_kode_warung', kode);
    localStorage.setItem('kode_warung', kode);
  }
  var cfg = window.LICENSE_CONFIG;
  var q = encodeURIComponent('equal("kode_warung", ["' + kode + '"])');
  var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.COL_LICENSE + '/rows?queries[]=' + q;
  var res = await fetch(url, { headers: { 'X-Appwrite-Project': cfg.PROJECT } });
  var data = await res.json();
  if(!res.ok){
    console.log('Lisensi error:', data);
    throw new Error(data && data.message ? data.message : 'Gagal memeriksa lisensi (' + res.status + ')');
  }
  var rows = data.rows || data.documents || [];
  if(!rows || rows.length === 0) return null;
  return rows[0];
};

window.cekLisensiBos = async function(){
  return await window.cekLisensi();
};
