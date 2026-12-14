// license.js - FINAL - Query JSON Appwrite + PIN BOS + Anti-Duplikat Warung + Katalog
(function(){
  var base = (window.WARUNG_CONFIG || {});
  var PROJECT_LISENSI = base.APPWRITE_PROJECT || '6b0eb6a000270b14b368';
  var ENDPOINT = base.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
  var DB_ID = base.LICENSE_DB_ID || base.DB_ID || '6b0eb769002eaf3037c2';
  var TABLE_ID = base.LICENSE_TABLE_ID || (base.COL && base.COL.licenses) || '6b0f0fee0023562e1174';

  var TRIAL_HARI = 14;
  var _buatLicenseInFlight = {};

  window.LICENSE_CONFIG = {
    PROJECT: PROJECT_LISENSI,
    ENDPOINT: ENDPOINT,
    DB_ID: DB_ID,
    TABLE_ID: TABLE_ID,
    TRIAL_HARI: TRIAL_HARI,
    KODE_BOS: 'BOS-MASTER-1',
    KODE_KEY: 'km_kode_warung'
  };

  window.normalizeTimezoneWarung = function(tz){
    var t = String(tz || '').trim();
    if(t === 'Asia/Singapura') t = 'Asia/Singapore';
    if(!t) return 'Asia/Jakarta';
    try{
      new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
      return t;
    }catch(_){
      return 'Asia/Jakarta';
    }
  };

  window.getTimezoneWarung = function(kodeOverride){
    try{
      var kode = (kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      var raw = (kode && localStorage.getItem('km_tz_' + kode)) || localStorage.getItem('km_tz_warung') || '';
      return window.normalizeTimezoneWarung(raw);
    }catch(_){
      return 'Asia/Jakarta';
    }
  };

  window.setTimezoneWarung = function(tz, kodeOverride){
    var clean = window.normalizeTimezoneWarung(tz);
    try{
      var kode = (kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      if(kode) localStorage.setItem('km_tz_' + kode, clean);
      localStorage.setItem('km_tz_warung', clean);
    }catch(_){}
    return clean;
  };

  window.tanggalLisensiHariIni = function(kodeOverride){
    var tz = window.getTimezoneWarung(kodeOverride);
    try{
      return new Date().toLocaleDateString('en-CA', { timeZone: tz });
    }catch(e){
      return new Date().toISOString().slice(0,10);
    }
  };

  window.hitungSampaiTanggal = function(tambahHari, kodeOverride){
    var baseYmd = window.tanggalLisensiHariIni(kodeOverride);
    var d = new Date(baseYmd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + (Number(tambahHari) || TRIAL_HARI));
    return d.toISOString().slice(0,10);
  };

  window.isLisensiAktif = function(lis){
    if(!lis) return false;
    if(lis.kode_warung === window.LICENSE_CONFIG.KODE_BOS) return true;
    if(lis.aktif !== true) return false;
    if(lis.sampai_tanggal){
      var today = window.tanggalLisensiHariIni(lis.kode_warung);
      if(lis.sampai_tanggal < today) return false;
    }
    return true;
  };

  window.isKatalogAktif = function(lis){
    if(!lis) return false;
    if(lis.kode_warung === window.LICENSE_CONFIG.KODE_BOS) return true;
    var v = lis.katalog ?? lis.fitur_katalog ?? lis.addon_katalog ?? lis.katalog_aktif;
    return (v === 1 || v === '1' || v === true || v === 'aktif');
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

  async function ambilSatuLisensi(kode, throwOnError){
    var cfg = window.LICENSE_CONFIG;
    var q = encodeURIComponent(JSON.stringify({ method: "equal", attribute: "kode_warung", values: [kode] }));
    var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?queries[]=' + q + '&limit=1';
    var res = await fetch(url, {
      headers: { 'X-Appwrite-Project': cfg.PROJECT }
    });
    var data = await res.json();
    if(!res.ok){
      console.log('ERROR AMBIL KODE:', data);
      if(throwOnError) throw new Error(data.message || 'Gagal cek kode warung');
      return null;
    }
    var rows = data.rows || data.documents || [];
    return rows[0] || null;
  }

  async function ambilByEmail(email, throwOnError){
    var cfg = window.LICENSE_CONFIG;
    var q = encodeURIComponent(JSON.stringify({ method: "equal", attribute: "email_pembeli", values: [email] }));
    var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows?queries[]=' + q + '&limit=1';
    var res = await fetch(url, {
      headers: { 'X-Appwrite-Project': cfg.PROJECT }
    });
    var data = await res.json();
    if(!res.ok){
      console.log('ERROR AMBIL EMAIL:', data);
      if(throwOnError) throw new Error(data.message || 'Gagal cek email');
      return null;
    }
    var rows = data.rows || data.documents || [];
    return rows[0] || null;
  }

  window.cekLisensi = async function(kode){
    kode = (kode || window.getKodeWarung() || '').trim().toUpperCase();
    if(!kode) return null;
    if(kode === window.LICENSE_CONFIG.KODE_BOS) return { kode_warung: kode, aktif: true, nama_warung: 'BOS MASTER', katalog: 1 };
    var cacheKey = 'km_cache_lisensi_' + kode;
    try{
      var lis = await ambilSatuLisensi(kode, false);
      if(lis){
        try{ localStorage.setItem(cacheKey, JSON.stringify(lis)); }catch(e){}
        return lis;
      }
      if(!navigator.onLine){
        var cachedOff = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if(cachedOff) return cachedOff;
      }
      return null;
    }catch(e){
      console.log('cekLisensi error', e);
      try{
        var cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if(cached) return cached;
      }catch(_){}
      return null;
    }
  };

  window.cekLisensiByEmail = async function(email){
    email = (email || '').trim().toLowerCase();
    if(!email) return null;
    try{
      return await ambilByEmail(email, false);
    }catch(e){
      console.log('cekLisensiByEmail error', e);
      return null;
    }
  };

  window.ambilStafWarung = async function(kode){
    kode = (kode || '').trim().toUpperCase();
    if(!kode) return [];
    var cfg = window.WARUNG_CONFIG || {};
    var tableId = (cfg.COL && cfg.COL.stafs) || '6b0eba480019619d83cb';
    var q = encodeURIComponent(JSON.stringify({ method: "equal", attribute: "kedai", values: [kode] }));
    var url = (cfg.APPWRITE_ENDPOINT || window.LICENSE_CONFIG.ENDPOINT) + '/tablesdb/' + (cfg.DB_ID || window.LICENSE_CONFIG.DB_ID) + '/tables/' + tableId + '/rows?queries[]=' + q + '&limit=100';
    var res = await fetch(url, {
      headers: { 'X-Appwrite-Project': cfg.APPWRITE_PROJECT || window.LICENSE_CONFIG.PROJECT }
    });
    var data = await res.json();
    if(!res.ok) throw new Error(data.message || 'Gagal muat daftar staf');
    return data.rows || data.documents || [];
  };

  window.updatePinBos = async function(kode, pinBaru, authProof){
    var cleanKode = String(kode || '').trim().toUpperCase();
    var cleanPin = String(pinBaru || '').trim();
    if(!cleanKode || !/^\d{4}$/.test(cleanPin)) throw new Error('Kode warung dan PIN 4 angka wajib valid');
    var body = { kode: cleanKode, pinBaru: cleanPin };
    if(authProof && typeof authProof === 'object'){
      if(authProof.otpSession) body.otpSession = authProof.otpSession;
      if(authProof.currentPin) body.currentPin = authProof.currentPin;
    }
    var res = await fetch('/api/pin/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || !data.ok) throw new Error(data.error || data.message || 'Gagal update PIN');
    try{ localStorage.removeItem('km_cache_lisensi_' + cleanKode); }catch(_){}
    return data;
  };

  window.buatLicense = async function(email, namaWarung, kodeBaru, pinBos){
    email = (email || '').trim().toLowerCase();
    if(!email) throw new Error('Email wajib diisi');
    if(_buatLicenseInFlight[email]) return await _buatLicenseInFlight[email];

    var run = (async function(){
      var cfg = window.LICENSE_CONFIG;
      var sudahAda = await ambilByEmail(email, true);
      if(sudahAda && sudahAda.kode_warung){
        console.log('Email sudah ada, pakai kode lama:', sudahAda.kode_warung);
        return sudahAda;
      }

      if(kodeBaru){
        var kodeSudahAda = await ambilSatuLisensi(kodeBaru, true);
        if(kodeSudahAda && kodeSudahAda.kode_warung){
          return kodeSudahAda;
        }
      }

      var url = cfg.ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.TABLE_ID + '/rows';
      var body = {
        rowId: 'unique()',
        data: {
          kode_warung: kodeBaru,
          nama_warung: (namaWarung || '').trim() || 'WarungKu',
          email_pembeli: email,
          pin_bos: (pinBos || '').trim() || '',
          max_dapur: 1,
          max_pelayan: 2,
          max_kasir: 1,
          max_meja: 10,
          max_staf_dapur: 2,
          max_menu: 50,
          katalog: 0,
          aktif: true,
          sampai_tanggal: window.hitungSampaiTanggal(14)
        }
      };
      var res = await fetch(url, {
        method: 'POST',
        headers: {
          'X-Appwrite-Project': cfg.PROJECT,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      var data = await res.json();
      if(!res.ok){
        console.log('Gagal buat license detail:', data);
        throw new Error(data.message || 'Gagal buat license');
      }
      return data;
    })();

    _buatLicenseInFlight[email] = run;
    try{
      return await run;
    }finally{
      delete _buatLicenseInFlight[email];
    }
  };

  window.wajibLisensi = async function(){
    var kode = window.getKodeWarung();
    if(!kode){
      location.href = 'masuk.html';
      return null;
    }
    var lis = await window.cekLisensi(kode);
    if(!window.isLisensiAktif(lis)){
      if(lis && lis.sampai_tanggal && lis.sampai_tanggal < window.tanggalLisensiHariIni()){
        alert('Trial 14 hari habis sampai: ' + lis.sampai_tanggal + '. Silakan perpanjang.');
        location.href = 'perpanjang.html';
        return null;
      }
      alert('Kode tidak valid / tidak aktif: ' + kode);
      location.href = 'masuk.html';
      return null;
    }
    return lis;
  };
})(); 
