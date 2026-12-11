// license.js - VERSI 31 - FIX IKUT APPWRITE + TRIAL 14 HARI + PERPANJANG
(function(){
  // AMBIL DARI config.js BIAR TIDAK BEDA LAGI
  var base = (window.WARUNG_CONFIG || {});
  var PROJECT_LISENSI = base.APPWRITE_PROJECT || '6b0eb6a000270b14b368';
  var ENDPOINT = base.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
  var DB_ID = base.LICENSE_DB_ID || base.DB_ID || '6b0eb769002eaf3037c2';
  var TABLE_ID = base.LICENSE_TABLE_ID || (base.COL && base.COL.licenses) || '6b0f0fee0023562e1174';

  // PATOK TRIAL - FIX 14 HARI - JANGAN UBAH LAGI
  var TRIAL_HARI = 14;

  window.LICENSE_CONFIG = {
    PROJECT: PROJECT_LISENSI,
    ENDPOINT: ENDPOINT,
    DB_ID: DB_ID,
    TABLE_ID: TABLE_ID,
    TRIAL_HARI: TRIAL_HARI,
    KODE_BOS: 'BOS-MASTER-1',
    KODE_KEY: 'km_kode_warung'
  };

  window.tanggalLisensiHariIni = function(){
    try{
      return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    }catch(e){
      return new Date().toISOString().slice(0,10);
    }
  };

  // Hitung sampai_tanggal otomatis: hari ini + 14 hari
  window.hitungSampaiTanggal = function(tambahHari){
    var d = new Date();
    d.setDate(d.getDate() + (tambahHari || TRIAL_HARI));
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  };

  // FIX V31: cek aktif + cek sampai_tanggal sekaligus
  window.isLisensiAktif = function(lis){
    if(!lis) return false;
    if(lis.kode_warung === window.LICENSE_CONFIG.KODE_BOS) return true;
    if(lis.aktif !== true) return false;
    // Kalau sampai_tanggal ada dan sudah lewat, tidak aktif lagi
    if(lis.sampai_tanggal){
      var today = window.tanggalLisensiHariIni();
      if(lis.sampai_tanggal < today) return false;
    }
    return true;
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

  // Cari 1 kode saja, tidak ambil semua lagi
  async function ambilSatuLisensi(kode){
    var cfg = window.LICENSE_CONFIG;
    var q = encodeURIComponent('equal("kode_warung", ["' + kode + '"])');
    var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?queries[]=' + q + '&limit=1';
    var res = await fetch(url, {
      headers: { 'X-Appwrite-Project': cfg.PROJECT }
    });
    var data = await res.json();
    var rows = data.rows || data.documents || [];
    return rows[0] || null;
  }

  async function ambilByEmail(email){
    var cfg = window.LICENSE_CONFIG;
    var q = encodeURIComponent('equal("email_pembeli", ["' + email + '"])');
    var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?queries[]=' + q + '&limit=1';
    var res = await fetch(url, {
      headers: { 'X-Appwrite-Project': cfg.PROJECT }
    });
    var data = await res.json();
    var rows = data.rows || data.documents || [];
    return rows[0] || null;
  }

  window.cekLisensi = async function(kode){
    kode = (kode || window.getKodeWarung() || '').trim().toUpperCase();
    if(!kode) return null;
    if(kode === window.LICENSE_CONFIG.KODE_BOS) return { kode_warung: kode, aktif: true, nama_warung: 'BOS MASTER' };
    if(!kode.startsWith('KM-')) return null;
    try{
      return await ambilSatuLisensi(kode);
    }catch(e){
      console.log('cekLisensi error', e);
      return null;
    }
  };

  window.cekLisensiByEmail = async function(email){
    email = (email || '').trim().toLowerCase();
    if(!email) return null;
    try{
      return await ambilByEmail(email);
    }catch(e){
      console.log('cekLisensiByEmail error', e);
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
      // FIX V31: kalau kedaluarsa, lempar ke perpanjang.html, bukan index.html
      // Biar user langsung bisa pilih paket + klik Sudah Bayar
      if(lis && lis.sampai_tanggal && lis.sampai_tanggal < window.tanggalLisensiHariIni()){
        alert('Trial 14 hari habis sampai: ' + lis.sampai_tanggal + '. Silakan perpanjang.');
        location.href = 'perpanjang.html';
        return null;
      }
      alert('Kode tidak valid / tidak aktif: ' + kode);
      location.href = 'index.html';
      return null;
    }
    return lis;
  };
})();
