// license.js v7 - PERMANEN + COMPATIBLE dengan kasir.js lama
window.LICENSE_CONFIG = {
  ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
  PROJECT: '6b0eb6a000270b14b368',
  DB_ID: '6b0eb769002eaf3037c2',
  TABLE_ID: '6b0f0fee0023562e1174',
  KODE_BOS: 'WARUNG-8821'
};

window.getKodeWarung = function(){
  try{
    var k = new URLSearchParams(window.location.search).get('kode');
    if(k){ k = k.trim().toUpperCase().replace(/["\\]/g, ''); localStorage.setItem('km_kode_warung', k); localStorage.setItem('kode_warung', k); return k; }
  }catch(e){}
  return (localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '').trim().toUpperCase().replace(/["\\]/g, '');
};

// Fungsi lama, JANGAN dihapus, kasir.js masih pakai ini
window.isLisensiAktif = function(lic){
  if(!lic) return false;
  if(lic.aktif === false || lic.aktif === 'false' || lic.aktif === 0 || lic.aktif === '0') return false;
  return true;
};

window.tanggalLisensiHariIni = function(){
  try{ return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }); }
  catch(e){ return new Date().toISOString().slice(0, 10); }
};

window.cekLisensi = async function(kode){
  kode = (kode || window.getKodeWarung()).trim().toUpperCase();
  if(!kode) return null;
  if(kode === window.LICENSE_CONFIG.KODE_BOS) return { kode_warung: kode, aktif: true };
  if(!kode.startsWith('KM-')) return null;
  var cfg = window.LICENSE_CONFIG;
  var q = encodeURIComponent('equal("kode_warung", ["' + kode + '"])');
  var res = await fetch(cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?queries[]=' + q, { headers: { 'X-Appwrite-Project': cfg.PROJECT } });
  var data = await res.json();
  var rows = data.rows || [];
  if(!rows.length) return null;
  return rows[0];
};

window.cekLisensiBos = async function(){ return await window.cekLisensi(); };

window.wajibLisensi = async function(){
  var kode = window.getKodeWarung();
  if(!kode){ alert('Masukkan kode lisensi dulu'); location.href = 'index.html'; return null; }
  var lic = await window.cekLisensi(kode).catch(()=>null);
  if(!lic || !window.isLisensiAktif(lic)){ alert('Kode tidak valid / tidak aktif'); location.href = 'index.html'; return null; }
  // Kalau ada sampai_tanggal (versi lama), cek juga. Kalau tidak ada = PERMANEN, lolos.
  if(lic.sampai_tanggal){
    var today = window.tanggalLisensiHariIni();
    if(lic.sampai_tanggal < today){ alert('Lisensi kedaluwarsa'); location.href = 'index.html'; return null; }
  }
  return lic;
};
