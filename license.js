// license.js - KasirMudah v8 - FIX TablesDB Query
(function(){
  window.LICENSE_CONFIG = {
    PROJECT: '691fb27d0024bc8a5fc2',
    ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
    DB_ID: '6b0eb769002eaf3037c2',
    TABLE_ID: '6b0f0fee0023562e1174',
    KODE_BOS: 'BOS-MASTER-1',
    KODE_KEY: 'km_kode_warung'
  };

  window.getKodeWarung = function(){
    try{
      var u = new URLSearchParams(location.search);
      var q = u.get('kode') || u.get('code');
      if(q){
        q = q.trim().toUpperCase();
        localStorage.setItem(window.LICENSE_CONFIG.KODE_KEY, q);
        localStorage.setItem('kode_warung', q);
        localStorage.setItem('km_kode', q);
        return q;
      }
      var k = localStorage.getItem(window.LICENSE_CONFIG.KODE_KEY)
        || localStorage.getItem('kode_warung')
        || localStorage.getItem('km_kode')
        || '';
      return k.trim().toUpperCase();
    }catch(e){ return ''; }
  };

  window.setKodeWarung = function(kode){
    kode = (kode||'').trim().toUpperCase();
    try{
      localStorage.setItem(window.LICENSE_CONFIG.KODE_KEY, kode);
      localStorage.setItem('kode_warung', kode);
      localStorage.setItem('km_kode', kode);
    }catch(e){}
  };

  // CEK LISENSI - VERSI BETUL
  window.cekLisensi = async function(kode){
    kode = (kode || window.getKodeWarung() || '').trim().toUpperCase();
    if(!kode) return null;
    if(kode === window.LICENSE_CONFIG.KODE_BOS) return { kode_warung: kode, aktif: true, nama_warung: 'BOS MASTER' };

    if(!kode.startsWith('KM-')) return null;

    var cfg = window.LICENSE_CONFIG;
    try{
      // Ambil semua baris, cari di HP - tidak pakai equal() lagi
      var res = await fetch(cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?limit=100', {
        headers: { 'X-Appwrite-Project': cfg.PROJECT }
      });
      var data = await res.json();
      var rows = data.rows || data.documents || [];
      for(var i=0;i<rows.length;i++){
        if((rows[i].kode_warung||'').toUpperCase() === kode){
          return rows[i];
        }
      }
      return null;
    }catch(e){
      console.log('cekLisensi error', e);
      return null;
    }
  };

  window.wajibLisensi = async function(){
    var kode = window.getKodeWarung();
    if(!kode){
      location.href = 'index.html';
      return null;
    }
    var lis = await window.cekLisensi(kode);
    if(!lis || lis.aktif !== true){
      alert('Kode tidak valid / tidak aktif: ' + kode);
      location.href = 'index.html';
      return null;
    }
    return lis;
  };
})();
