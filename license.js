// license.js - PUSAT - v9.8 FIX - PROJECT LISENSI BEDA DARI DATA
(function(){
  // PROJECT LISENSI = 691fb... , JANGAN disamakan ke config.js
  // config.js 6b0eb... itu untuk DATA warung, bukan lisensi
  var PROJECT_LISENSI = '691fb27d0024bc8a5fc2';

  window.LICENSE_CONFIG = {
    PROJECT: PROJECT_LISENSI,
    ENDPOINT: 'https://sgp.cloud.appwrite.io/v1',
    DB_ID: '6b0eb769002eaf3037c2',
    TABLE_ID: '6b0f0fee0023562e1174',
    KODE_BOS: 'BOS-MASTER-1',
    KODE_KEY: 'km_kode_warung'
  };

  window.isLisensiAktif = function(lis){
    if(!lis) return false;
    if(lis.kode_warung === window.LICENSE_CONFIG.KODE_BOS) return true;
    return lis.aktif === true;
  };

  window.tanggalLisensiHariIni = function(){
    try{
      return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    }catch(e){
      return new Date().toISOString().slice(0,10);
    }
  };

  window.getKodeWarung = function(){
    try{
      var u = new URLSearchParams(location.search);
      var q = u.get('kode') || u.get('code');
      if(q){
        q = q.trim().toUpperCase();
        localStorage.setItem('km_kode_warung', q);
        localStorage.setItem('kode_warung', q);
        localStorage.setItem('km_kode', q);
        return q;
      }
      var k = localStorage.getItem('km_kode_warung')
        || localStorage.getItem('kode_warung')
        || localStorage.getItem('km_kode')
        || '';
      k = k.trim().toUpperCase();
      // Buang kode lama bukan dari Gmail
      if(k && k.indexOf('KM-') !== 0 && k !== 'BOS-MASTER-1') return '';
      return k;
    }catch(e){ return ''; }
  };

  window.setKodeWarung = function(kode){
    kode = (kode||'').trim().toUpperCase();
    try{
      localStorage.setItem('km_kode_warung', kode);
      localStorage.setItem('kode_warung', kode);
      localStorage.setItem('km_kode', kode);
    }catch(e){}
  };

  window.cekLisensi = async function(kode){
    kode = (kode || window.getKodeWarung() || '').trim().toUpperCase();
    if(!kode) return null;
    if(kode === window.LICENSE_CONFIG.KODE_BOS) return { kode_warung: kode, aktif: true, nama_warung: 'BOS MASTER' };
    if(!kode.startsWith('KM-')) return null;
    var cfg = window.LICENSE_CONFIG;
    // JANGAN timpa PROJECT dari config.js - sudah benar 691fb...
    try{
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
    if(!window.isLisensiAktif(lis)){
      alert('Kode tidak valid / tidak aktif: ' + kode);
      location.href = 'index.html';
      return null;
    }
    if(lis.sampai_tanggal){
      var today = window.tanggalLisensiHariIni();
      if(lis.sampai_tanggal < today){
        alert('Lisensi kedaluarsa sampai: ' + lis.sampai_tanggal);
        location.href = 'index.html';
        return null;
      }
    }
    return lis;
  };
})();
