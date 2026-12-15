// license.js - Worker Proxy Client + PIN BOS + Anti-Duplikat Warung + Katalog
(function(){
  var TRIAL_HARI = 14;
  var _buatLicenseInFlight = {};

  window.LICENSE_CONFIG = {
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

  window.normalizeTierWarung = function(rawTier, kodeOverride){
    var kode = String(kodeOverride || '').trim().toUpperCase();
    if(kode === window.LICENSE_CONFIG.KODE_BOS) return 'RM 99';
    var s = String(rawTier || '').trim().toUpperCase();
    if(!s) return 'RM 29';
    if(s === 'TRIAL') return 'TRIAL';
    if(s.indexOf('99') !== -1 || s.indexOf('VIP') !== -1 || s.indexOf('UNLIMITED') !== -1 || s.indexOf('ENTERPRISE') !== -1) return 'RM 99';
    if(s.indexOf('59') !== -1 || s.indexOf('PRO') !== -1 || s.indexOf('STANDARD') !== -1 || s.indexOf('STANDAR') !== -1) return 'RM 59';
    return 'RM 29';
  };

  window.normalizePeriodeWarung = function(rawPeriode, rawPaket){
    var p = String(rawPeriode || '').trim().toLowerCase();
    var pkt = String(rawPaket || '').trim().toLowerCase();
    if(/tahun|year|12|290|590|990/.test(p) || /tahun|year|12|290|590|990/.test(pkt)) return 'tahunan';
    return 'bulanan';
  };

  window.getTierWarung = function(kodeOverride){
    try{
      var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      if(kode === window.LICENSE_CONFIG.KODE_BOS) return 'RM 99';
      var raw = (kode && localStorage.getItem('km_tier_' + kode)) || localStorage.getItem('km_tier_warung') || '';
      return window.normalizeTierWarung(raw, kode);
    }catch(_){
      return 'RM 29';
    }
  };

  window.getPeriodeWarung = function(kodeOverride){
    try{
      var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      if(kode === window.LICENSE_CONFIG.KODE_BOS) return 'tahunan';
      var raw = (kode && localStorage.getItem('km_periode_' + kode)) || localStorage.getItem('km_periode_warung') || '';
      return window.normalizePeriodeWarung(raw);
    }catch(_){
      return 'bulanan';
    }
  };

  function simpanTierPeriodeLokal(kodeOverride, lis){
    if(!lis || typeof lis !== 'object') return lis;
    var kode = String(lis.kode_warung || kodeOverride || '').trim().toUpperCase();
    var tier = window.normalizeTierWarung(lis.tier, kode);
    var periode = window.normalizePeriodeWarung(lis.periode, lis.paket);
    lis.tier = tier;
    lis.periode = periode;
    try{
      if(kode){
        localStorage.setItem('km_tier_' + kode, tier);
        localStorage.setItem('km_periode_' + kode, periode);
      }
      localStorage.setItem('km_tier_warung', tier);
      localStorage.setItem('km_periode_warung', periode);
    }catch(_){}
    return lis;
  }

  window.isUnlimitedKuota = function(v){
    return Number(v) >= 999999;
  };

  window.isKatalogAktif = function(lis){
    if(!lis) return false;
    if(lis.kode_warung === window.LICENSE_CONFIG.KODE_BOS) return true;
    var hasExplicitTier = Boolean(lis.tier && String(lis.tier).trim());
    var tier = window.normalizeTierWarung(lis.tier, lis.kode_warung);
    if(tier === 'RM 99' || tier === 'TRIAL') return true;
    if(hasExplicitTier && tier === 'RM 29') return false;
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

  window.kmGetShopToken = function(kodeOverride, roleOverride){
    try{
      var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      if(!kode) return '';
      var role = String(roleOverride || window.KM_PAGE_ROLE || '').trim().toLowerCase();
      if(role){
        return localStorage.getItem('km_token_' + role + '_' + kode) || '';
      }
      var picked = String(localStorage.getItem('peran_dipilih') || '').trim().toLowerCase();
      if(picked){
        var pickedTok = localStorage.getItem('km_token_' + picked + '_' + kode);
        if(pickedTok) return pickedTok;
      }
      var roles = ['bos', 'kasir', 'pelayan', 'dapur'];
      for(var i=0;i<roles.length;i++){
        var tok = localStorage.getItem('km_token_' + roles[i] + '_' + kode);
        if(tok) return tok;
      }
    }catch(_){}
    return '';
  };

  window.kmSetShopToken = function(kode, role, token){
    try{
      var k = String(kode || '').trim().toUpperCase();
      var r = String(role || window.KM_PAGE_ROLE || localStorage.getItem('peran_dipilih') || 'bos').trim().toLowerCase();
      if(!k || !r || !token) return;
      localStorage.setItem('km_token_' + r + '_' + k, String(token));
    }catch(_){}
  };

  window.kmClearShopToken = function(kodeOverride, roleOverride){
    try{
      var k = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      var r = String(roleOverride || window.KM_PAGE_ROLE || '').trim().toLowerCase();
      if(k && r){
        localStorage.removeItem('km_token_' + r + '_' + k);
      } else if(k){
        ['bos', 'kasir', 'pelayan', 'dapur'].forEach(function(x){
          localStorage.removeItem('km_token_' + x + '_' + k);
        });
      }
    }catch(_){}
  };

  window.kmApiPost = async function(path, body, opts){
    opts = opts || {};
    var payload = body && typeof body === 'object' ? body : {};
    var kode = String(payload.kode_warung || payload.kode || payload.kedai || opts.kode || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
    var headers = { 'Content-Type': 'application/json' };
    var token = opts.token !== undefined ? opts.token : (opts.noAuth ? '' : window.kmGetShopToken(kode, opts.role));
    if(token){
      headers['Authorization'] = 'Bearer ' + token;
      headers['X-Shop-Token'] = token;
    }
    var res = await fetch(path, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload)
    });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || data.ok === false){
      if(res.status === 401 && !opts.noClearOn401 && token && kode){
        window.kmClearShopToken(kode, opts.role || window.KM_PAGE_ROLE);
      }
      var err = new Error(data.error || data.message || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };

  async function ambilSatuLisensi(kode, throwOnError){
    try{
      var data = await window.kmApiPost('/api/license/check', { kode_warung: kode }, { noAuth: true, noClearOn401: true });
      return data.lisensi || null;
    }catch(e){
      console.log('ERROR AMBIL KODE:', e.data || e.message);
      if(throwOnError) throw e;
      return null;
    }
  }

  async function ambilByEmail(email, throwOnError){
    try{
      var data = await window.kmApiPost('/api/license/check', { email: email }, { noAuth: true, noClearOn401: true });
      return data.lisensi || null;
    }catch(e){
      console.log('ERROR AMBIL EMAIL:', e.data || e.message);
      if(throwOnError) throw e;
      return null;
    }
  }

  window.cekLisensi = async function(kode){
    kode = (kode || window.getKodeWarung() || '').trim().toUpperCase();
    if(!kode) return null;
    if(kode === window.LICENSE_CONFIG.KODE_BOS){
      var masterLis = { kode_warung: kode, aktif: true, nama_warung: 'BOS MASTER', tier: 'RM 99', periode: 'tahunan', max_kasir: 5, max_pelayan: 10, max_dapur: 5, max_staf_dapur: 5, max_meja: 999999, max_menu: 999999, katalog: 1, has_pin_bos: true };
      return simpanTierPeriodeLokal(kode, masterLis);
    }
    var cacheKey = 'km_cache_lisensi_' + kode;
    try{
      var lis = await ambilSatuLisensi(kode, false);
      if(lis){
        simpanTierPeriodeLokal(kode, lis);
        try{ localStorage.setItem(cacheKey, JSON.stringify(lis)); }catch(e){}
        return lis;
      }
      if(!navigator.onLine){
        var cachedOff = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if(cachedOff) return simpanTierPeriodeLokal(kode, cachedOff);
      }
      return null;
    }catch(e){
      console.log('cekLisensi error', e);
      try{
        var cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if(cached) return simpanTierPeriodeLokal(kode, cached);
      }catch(_){}
      return null;
    }
  };

  window.cekLisensiByEmail = async function(email){
    email = (email || '').trim().toLowerCase();
    if(!email) return null;
    try{
      var lis = await ambilByEmail(email, false);
      return lis ? simpanTierPeriodeLokal(lis.kode_warung, lis) : null;
    }catch(e){
      console.log('cekLisensiByEmail error', e);
      return null;
    }
  };

  window.ambilStafWarung = async function(kode, roleOverride){
    kode = (kode || '').trim().toUpperCase();
    if(!kode) return [];
    var data = await window.kmApiPost('/api/staf/list', { kode_warung: kode }, { role: roleOverride });
    return data.rows || [];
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
    var data = await window.kmApiPost('/api/pin/update', body, { role: 'bos', kode: cleanKode });
    if(data.token) window.kmSetShopToken(cleanKode, 'bos', data.token);
    try{ localStorage.removeItem('km_cache_lisensi_' + cleanKode); }catch(_){}
    return data;
  };

  window.buatLicense = async function(email, namaWarung, kodeBaru, pinBos, otpSession, opts){
    email = (email || '').trim().toLowerCase();
    if(!email) throw new Error('Email wajib diisi');
    if(_buatLicenseInFlight[email]) return await _buatLicenseInFlight[email];

    var run = (async function(){
      var data = await window.kmApiPost('/api/license/create-by-otp', {
        email: email,
        namaWarung: (namaWarung || '').trim() || 'WarungKu',
        kodeBaru: (kodeBaru || '').trim().toUpperCase(),
        pinBos: (pinBos || '').trim(),
        otpSession: otpSession || null,
        isDaftar: !(opts && opts.isDaftar === false),
        peranTujuan: (opts && opts.peranTujuan) || 'bos'
      }, { noAuth: true, noClearOn401: true });
      var warung = data.warung || {};
      var peran = data.peran || (opts && opts.peranTujuan) || 'bos';
      if(data.token && warung.kode_warung){
        window.kmSetShopToken(warung.kode_warung, peran, data.token);
      }
      return Object.assign({}, warung, { _token: data.token || '', _sudahAda: !!data.sudahAda, _peran: peran });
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
      if(lis && lis.sampai_tanggal && lis.sampai_tanggal < window.tanggalLisensiHariIni(lis.kode_warung)){
        var tNorm = window.normalizeTierWarung(lis.tier, lis.kode_warung);
        if(tNorm === 'TRIAL'){
          alert('Trial 14 hari habis sampai: ' + lis.sampai_tanggal);
        } else {
          alert('Lisensi habis sampai: ' + lis.sampai_tanggal + '. Silakan perpanjang.');
        }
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
