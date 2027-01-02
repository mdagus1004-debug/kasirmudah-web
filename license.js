// license.js - Worker Proxy Client + PIN BOS + Anti-Duplikat Warung + Katalog
(function(){
  var TRIAL_HARI = 14;
  var _buatLicenseInFlight = {};

  window.LICENSE_CONFIG = {
    TRIAL_HARI: TRIAL_HARI,
    KODE_KEY: 'km_kode_warung'
  };

  window.normalizeTimezoneWarung = function(tz){
    var t = String(tz || '').trim();
    if(t === 'Asia/Singapura') t = 'Asia/Singapore';
    if(!t) return 'Asia/Kuala_Lumpur';
    try{
      new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
      return t;
    }catch(_){
      return 'Asia/Kuala_Lumpur';
    }
  };

  window.getTimezoneWarung = function(kodeOverride){
    try{
      var kode = (kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      var raw = kode
        ? (localStorage.getItem('km_tz_' + kode) || '')
        : (localStorage.getItem('km_tz_warung') || '');
      if(!raw && kode){
        var negRaw = localStorage.getItem('negara_' + kode) || '';
        if(negRaw && negRaw.charAt(0) === '{'){
          try{ negRaw = (JSON.parse(negRaw) || {}).negara || ''; }catch(_){ negRaw = ''; }
        }
        if(String(negRaw || '').trim().toUpperCase() === 'ID') return 'Asia/Jakarta';
      }
      return window.normalizeTimezoneWarung(raw);
    }catch(_){
      return 'Asia/Kuala_Lumpur';
    }
  };

  window.setTimezoneWarung = function(tz, kodeOverride){
    var clean = window.normalizeTimezoneWarung(tz);
    try{
      var kode = (kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
      if(kode) localStorage.setItem('km_tz_' + kode, clean);
      else localStorage.setItem('km_tz_warung', clean);
    }catch(_){}
    return clean;
  };

  window.terapkanCoreSettingsLokal = function(kodeOverride, settings){
    if(!settings || typeof settings !== 'object') return false;
    var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
    try{
      if(settings.negara && typeof settings.negara === 'object'){
        var negRaw = String(settings.negara.negara || settings.negara.kode || '').trim().toUpperCase();
        if(kode && (negRaw === 'ID' || negRaw === 'MY')){
          var negObj = { negara: negRaw };
          if(settings.negara.kode_hp) negObj.kode_hp = String(settings.negara.kode_hp);
          localStorage.setItem('negara_' + kode, JSON.stringify(negObj));
        }
      }else if(typeof settings.negara === 'string'){
        var negStr = String(settings.negara).trim().toUpperCase();
        if(kode && (negStr === 'ID' || negStr === 'MY')){
          localStorage.setItem('negara_' + kode, JSON.stringify({ negara: negStr }));
        }
      }
      if(settings.mata_uang && typeof settings.mata_uang === 'object' && settings.mata_uang.simbol){
        var sim = String(settings.mata_uang.simbol).trim();
        var sen = String(settings.mata_uang.sen === '0' || settings.mata_uang.sen === 0 ? '0' : (settings.mata_uang.sen || '2'));
        if(kode){
          localStorage.setItem('mata_uang_simbol_' + kode, sim);
          localStorage.setItem('mata_uang_sen_' + kode, sen);
        }else{
          localStorage.setItem('mata_uang_simbol', sim);
          localStorage.setItem('mata_uang_sen', sen);
        }
      }
      if(settings.tz){
        var tzVal = typeof settings.tz === 'object' ? settings.tz.tz : settings.tz;
        if(tzVal) window.setTimezoneWarung(tzVal, kode);
      }
      if(settings.pajak && typeof settings.pajak === 'object'){
        var p = settings.pajak;
        var cleanPajak = {
          mode: p.mode || 'auto',
          pajakPersen: Math.max(0, Math.min(100, Number(p.pajakPersen) || 0)),
          servicePersen: Math.max(0, Math.min(100, Number(p.servicePersen) || 0)),
          termasukPajak: !!p.termasukPajak,
          serviceHanyaDineIn: !!p.serviceHanyaDineIn,
          labelCustom: String(p.labelCustom || '').trim()
        };
        var pajakJson = JSON.stringify(cleanPajak);
        if(kode) localStorage.setItem('km_pajak_' + kode, pajakJson);
        else localStorage.setItem('km_pajak', pajakJson);
      }
      return true;
    }catch(_){
      return false;
    }
  };

  window.tanggalLisensiHariIni = function(kodeOverride){
    var tz = window.getTimezoneWarung(kodeOverride);
    var nowMs = Date.now();
    if(typeof window._serverTimeOffsetMs === 'number' && isFinite(window._serverTimeOffsetMs)){
      nowMs = Date.now() + window._serverTimeOffsetMs;
    }else if(window._serverTimeISO){
      var parsedSrv = Date.parse(window._serverTimeISO);
      if(isFinite(parsedSrv)) nowMs = parsedSrv;
    }
    var nowDate = new Date(nowMs);
    if(isNaN(nowDate.getTime())) nowDate = new Date();
    try{
      return nowDate.toLocaleDateString('en-CA', { timeZone: tz });
    }catch(e){
      return nowDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    }
  };

  window.hitungSampaiTanggal = function(tambahHari, kodeOverride){
    var baseYmd = window.tanggalLisensiHariIni(kodeOverride);
    var tz = window.getTimezoneWarung(kodeOverride);
    var d = new Date(baseYmd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + (Number(tambahHari) || TRIAL_HARI));
    try{
      return d.toLocaleDateString('en-CA', { timeZone: tz });
    }catch(_){
      return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    }
  };

  var LICENSE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  window.simpanCacheLisensi = function(kodeOverride, lis){
    if(!lis || typeof lis !== 'object') return null;
    var kode = String(kodeOverride || lis.kode_warung || '').trim().toUpperCase();
    if(!kode) return null;
    var clean = Object.assign({}, lis);
    delete clean._offlineDisplayOnly;
    delete clean._displayOnly;
    delete clean._cachedAt;
    try{
      localStorage.setItem('km_cache_lisensi_' + kode, JSON.stringify({
        lis: clean,
        cachedAt: Date.now()
      }));
    }catch(_){}
    return clean;
  };

  window.bacaCacheLisensiDisplayOnly = function(kodeOverride){
    var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
    if(!kode) return null;
    var cacheKey = 'km_cache_lisensi_' + kode;
    try{
      var raw = localStorage.getItem(cacheKey);
      if(!raw) return null;
      var parsed = JSON.parse(raw);
      var lis = (parsed && typeof parsed === 'object' && parsed.lis && typeof parsed.lis === 'object') ? parsed.lis : parsed;
      var cachedAt = (parsed && typeof parsed === 'object' && parsed.cachedAt) ? Number(parsed.cachedAt) : 0;
      if(!lis || typeof lis !== 'object') return null;
      if(cachedAt > 0 && (Date.now() - cachedAt) > LICENSE_CACHE_TTL_MS){
        try{ localStorage.removeItem(cacheKey); }catch(_){}
        return null;
      }
      var norm = simpanTierPeriodeLokal(kode, Object.assign({}, lis));
      norm._offlineDisplayOnly = true;
      norm._displayOnly = true;
      norm._cachedAt = cachedAt;
      return norm;
    }catch(_){
      try{ localStorage.removeItem(cacheKey); }catch(__){}
      return null;
    }
  };

  window.isLisensiAktif = function(lis){
    if(!lis) return false;
    // Aturan audit: cache offline hanya untuk tampilan, TIDAK boleh mengizinkan jualan/akses
    if(lis._offlineDisplayOnly === true || lis._displayOnly === true) return false;
    if(lis.aktif !== true) return false;
    if(lis.sampai_tanggal){
      var today = window.tanggalLisensiHariIni(lis.kode_warung);
      if(lis.sampai_tanggal < today) return false;
    }
    return true;
  };

  window.isLisensiSetup = function(lis){
    if(!lis) return false;
    if(lis._offlineDisplayOnly === true || lis._displayOnly === true) return false;
    return String(lis.status || '').trim().toLowerCase() === 'setup';
  };

  window.normalizeTierWarung = function(rawTier, kodeOverride){
    var s = String(rawTier || '').trim().toUpperCase();
    if(!s) return 'RM 29';
    if(s === 'TRIAL') return 'TRIAL';
    if(s.indexOf('99') !== -1 || s.indexOf('VIP') !== -1 || s.indexOf('UNLIMITED') !== -1 || s.indexOf('ENTERPRISE') !== -1) return 'RM 99';
    if(s.indexOf('59') !== -1 || s.indexOf('BUSINESS') !== -1 || s.indexOf('STANDARD') !== -1 || s.indexOf('STANDAR') !== -1) return 'RM 59';
    if(s.indexOf('PRO') !== -1) return 'RM 99';
    if(s.indexOf('STARTER') !== -1) return 'RM 29';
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
      var raw = (kode && localStorage.getItem('km_tier_' + kode)) || localStorage.getItem('km_tier_warung') || '';
      return window.normalizeTierWarung(raw, kode);
    }catch(_){
      return 'RM 29';
    }
  };

  window.getPeriodeWarung = function(kodeOverride){
    try{
      var kode = String(kodeOverride || (window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase();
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
    if(lis._offlineDisplayOnly === true || lis._displayOnly === true) return false;
    if(String(lis.status || '').trim().toLowerCase() === 'setup') return false;
    if(lis.sampai_tanggal && String(lis.sampai_tanggal) < window.tanggalLisensiHariIni(lis.kode_warung)) return false;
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
      if(k && k.indexOf('KM-') !== 0) return '';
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
      if(data && data.waktu_server){
        window._serverTimeISO = data.waktu_server;
        var parsedSrv = Date.parse(data.waktu_server);
        if(isFinite(parsedSrv)) window._serverTimeOffsetMs = parsedSrv - Date.now();
      }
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
      if(data && data.waktu_server){
        window._serverTimeISO = data.waktu_server;
        var parsedSrv = Date.parse(data.waktu_server);
        if(isFinite(parsedSrv)) window._serverTimeOffsetMs = parsedSrv - Date.now();
      }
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
    var isOnline = (typeof navigator === 'undefined') ? true : (navigator.onLine !== false);
    if(!isOnline){
      // Offline: hanya kembalikan snapshot untuk TAMPILAN saja (_offlineDisplayOnly: true)
      return window.bacaCacheLisensiDisplayOnly(kode);
    }
    // Online: WAJIB cek server langsung, JANGAN beralih ke cache
    try{
      var data = await window.kmApiPost('/api/license/check', { kode_warung: kode }, { noAuth: true, noClearOn401: true });
      if(data && data.waktu_server){
        window._serverTimeISO = data.waktu_server;
        var parsedSrv = Date.parse(data.waktu_server);
        if(isFinite(parsedSrv)) window._serverTimeOffsetMs = parsedSrv - Date.now();
      }
      var lis = (data && data.lisensi) || null;
      if(lis){
        simpanTierPeriodeLokal(kode, lis);
        window.simpanCacheLisensi(kode, lis);
        if(typeof window.renderBannerPaket === 'function'){
          try{ window.renderBannerPaket(lis); }catch(_){}
        }
        return lis;
      }
      return null;
    }catch(e){
      console.log('ERROR AMBIL KODE:', e.data || e.message);
      console.log('cekLisensi error', e);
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
    if(!cleanKode || !/^\d{6}$/.test(cleanPin)){
      var _langPin = 'ms';
      try{ _langPin = String((window.getBahasa && window.getBahasa()) || localStorage.getItem('bahasa_hp') || 'ms').trim().toLowerCase(); }catch(_){}
      var _msgPin = _langPin.indexOf('id') === 0
        ? 'PIN Bos harus 6 angka. Contoh: 123456.'
        : (_langPin.indexOf('en') === 0
          ? 'Bos PIN must be 6 digits. Example: 123456.'
          : 'PIN Bos mesti 6 digit. Contoh: 123456.');
      throw new Error(_msgPin);
    }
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
      var payload = {
        email: email,
        namaWarung: (namaWarung || '').trim() || 'WarungKu',
        kodeBaru: (kodeBaru || '').trim().toUpperCase(),
        pinBos: (pinBos || '').trim(),
        otpSession: otpSession || null,
        isDaftar: !(opts && opts.isDaftar === false),
        peranTujuan: (opts && opts.peranTujuan) || 'bos'
      };
      if(opts && opts.negara !== undefined){
        payload.negara = String(opts.negara || '').trim().toUpperCase();
      }
      var data = await window.kmApiPost('/api/license/create-by-otp', payload, { noAuth: true, noClearOn401: true });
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
    if(!window.isLisensiAktif(lis) && !window.isLisensiSetup(lis)){
      if(lis && lis.sampai_tanggal && lis.sampai_tanggal < window.tanggalLisensiHariIni(lis.kode_warung)){
        var tNorm = window.normalizeTierWarung(lis.tier, lis.kode_warung);
        if(tNorm === 'TRIAL'){
          alert((window.T ? window.T('lic_trial_habis_sampai', 'Trial 14 hari habis sampai: ') : 'Trial 14 hari habis sampai: ') + lis.sampai_tanggal);
        } else {
          alert((window.T ? window.T('lic_habis_sampai', 'Lisensi habis sampai: ') : 'Lisensi habis sampai: ') + lis.sampai_tanggal + (window.T ? window.T('lic_silakan_perpanjang', '. Silakan perpanjang.') : '. Silakan perpanjang.'));
        }
        location.href = 'perpanjang.html';
        return null;
      }
      alert((window.T ? window.T('lic_kode_tidak_valid', 'Kode tidak valid / tidak aktif: ') : 'Kode tidak valid / tidak aktif: ') + kode);
      location.href = 'masuk.html';
      return null;
    }
    if(typeof window.renderBannerPaket === 'function'){
      try{ window.renderBannerPaket(lis); }catch(_){}
    }
    return lis;
  };

  window.formatTanggalManusia = function(ymd, langOverride){
    var raw = String(ymd || '').trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if(!m) return raw;
    var y = m[1];
    var mo = parseInt(m[2], 10);
    var d = parseInt(m[3], 10);
    if(mo < 1 || mo > 12 || d < 1 || d > 31) return raw;
    var lang = '';
    try{
      lang = String(langOverride || (window.kmGetBahasa && window.kmGetBahasa()) || (typeof localStorage !== 'undefined' && localStorage.getItem('km_bahasa')) || 'id').trim().toLowerCase();
    }catch(_){
      lang = String(langOverride || 'id').trim().toLowerCase();
    }
    var monthsMap = {
      id: ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'],
      ms: ['Jan','Feb','Mac','Apr','Mei','Jun','Jul','Ogo','Sep','Okt','Nov','Dis'],
      en: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    };
    var months = monthsMap[lang] || monthsMap.id;
    return d + ' ' + months[mo - 1] + ' ' + y;
  };

  window.ambilSisaHariLisensi = function(lis){
    if(!lis) return null;
    if(typeof lis.sisa_hari === 'number' && isFinite(lis.sisa_hari)){
      return Math.round(lis.sisa_hari);
    }
    var expRaw = String(lis.sampai_tanggal || '').trim();
    var mExp = /^(\d{4})-(\d{2})-(\d{2})/.exec(expRaw);
    if(!mExp) return null;
    var todayYmd = '';
    try{
      if(typeof window.tanggalLisensiHariIni === 'function'){
        todayYmd = String(window.tanggalLisensiHariIni(lis.kode_warung) || '').trim();
      }
    }catch(_){}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(todayYmd)){
      var nowMs = (typeof window._serverTimeOffsetMs === 'number' && isFinite(window._serverTimeOffsetMs))
        ? (Date.now() + window._serverTimeOffsetMs)
        : Date.now();
      var tzRaw = (lis && lis.timezone) || (window.getTimezoneWarung ? window.getTimezoneWarung(lis && lis.kode_warung) : 'Asia/Kuala_Lumpur');
      var tz = window.normalizeTimezoneWarung ? window.normalizeTimezoneWarung(tzRaw) : (tzRaw || 'Asia/Kuala_Lumpur');
      try{
        todayYmd = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: tz });
      }catch(_){
        todayYmd = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
      }
    }
    var mBase = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayYmd);
    if(!mBase) return null;
    var utcT = Date.UTC(Number(mExp[1]), Number(mExp[2]) - 1, Number(mExp[3]));
    var utcB = Date.UTC(Number(mBase[1]), Number(mBase[2]) - 1, Number(mBase[3]));
    return Math.round((utcT - utcB) / 86400000);
  };

  window.hitungPengingatAddon = function(lis, todayYmdOverride){
    if(!lis || typeof lis !== 'object') return [];
    var aktifFlag = (lis.aktif === true || lis.aktif === 1 || lis.aktif === '1');
    var statusNorm = String(lis.status || '').trim().toLowerCase();
    if(!aktifFlag || statusNorm === 'setup') return [];
    var tier = window.normalizeTierWarung
      ? window.normalizeTierWarung(lis.tier, lis.kode_warung)
      : String(lis.tier || '').trim().toUpperCase();
    if(tier === 'TRIAL') return [];

    var parseExpMap = function(raw){
      if(!raw) return {};
      try{
        var parsed = (typeof raw === 'string') ? JSON.parse(raw) : raw;
        if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        var out = {};
        var ks = Object.keys(parsed);
        for(var i = 0; i < ks.length; i++){
          var key = String(ks[i] || '').trim().toLowerCase();
          var val = String(parsed[ks[i]] || '').trim();
          if(key && /^\d{4}-\d{2}-\d{2}$/.test(val)) out[key] = val;
        }
        return out;
      }catch(_){
        return {};
      }
    };

    var expMap = parseExpMap(lis.addon_expires_json);
    var keys = Object.keys(expMap);
    if(!keys.length) return [];

    var todayYmd = String(todayYmdOverride || '').trim();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(todayYmd)){
      try{
        if(typeof window.tanggalLisensiHariIni === 'function'){
          todayYmd = String(window.tanggalLisensiHariIni(lis.kode_warung) || '').trim();
        }
      }catch(_){}
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(todayYmd)){
      var nowMs = (typeof window._serverTimeOffsetMs === 'number' && isFinite(window._serverTimeOffsetMs))
        ? (Date.now() + window._serverTimeOffsetMs)
        : Date.now();
      var tzRaw = (lis && lis.timezone) || (window.getTimezoneWarung ? window.getTimezoneWarung(lis && lis.kode_warung) : 'Asia/Kuala_Lumpur');
      var tz = window.normalizeTimezoneWarung ? window.normalizeTimezoneWarung(tzRaw) : (tzRaw || 'Asia/Kuala_Lumpur');
      try{
        todayYmd = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: tz });
      }catch(_){
        todayYmd = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
      }
    }
    var mBase = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayYmd);
    if(!mBase) return [];
    var utcBase = Date.UTC(Number(mBase[1]), Number(mBase[2]) - 1, Number(mBase[3]));

    var includedAll = { backup: true, offline: true };
    var proIncluded = { katalog: true, grow: true, laporan: true, myinvois: true, efaktur: true };
    var businessIncluded = { laporan: true, myinvois: true, efaktur: true };
    var list = [];

    for(var j = 0; j < keys.length; j++){
      var addon = String(keys[j] || '').trim().toLowerCase();
      var expDate = expMap[addon];
      if(!addon || !/^\d{4}-\d{2}-\d{2}$/.test(expDate)) continue;
      if(includedAll[addon]) continue;
      if(tier === 'RM 99' && proIncluded[addon]) continue;
      if(tier === 'RM 59' && businessIncluded[addon]) continue;
      var mExp = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expDate);
      if(!mExp) continue;
      var utcExp = Date.UTC(Number(mExp[1]), Number(mExp[2]) - 1, Number(mExp[3]));
      var sisaHari = Math.round((utcExp - utcBase) / 86400000);
      if(sisaHari < 0 || sisaHari > 7) continue;
      var level = 'kuning';
      var urgency = '7 hari';
      if(sisaHari <= 1){
        level = 'merah';
        urgency = (sisaHari === 0) ? '0 hari' : '1 hari';
      } else if(sisaHari <= 3){
        level = 'jingga';
        urgency = '3 hari';
      }
      list.push({
        addon: addon,
        sampai_tanggal: expDate,
        sisa_hari: sisaHari,
        level: level,
        urgency: urgency
      });
    }
    list.sort(function(a, b){
      return (a.sisa_hari - b.sisa_hari) || a.addon.localeCompare(b.addon);
    });
    return list;
  };

  window.renderBannerAddonReminder = function(lis){
    if(typeof document === 'undefined' || typeof document.getElementById !== 'function') return [];
    var wrap = document.getElementById('bannerAddonReminder');
    var hideWrap = function(){
      if(!wrap) return;
      wrap.innerHTML = '';
      wrap.hidden = true;
      if(wrap.style) wrap.style.display = 'none';
    };

    var role = '';
    try{
      role = String(window.KM_PAGE_ROLE || localStorage.getItem('peran_dipilih') || '').trim().toLowerCase();
    }catch(_){
      role = String(window.KM_PAGE_ROLE || '').trim().toLowerCase();
    }
    if(role !== 'bos'){
      hideWrap();
      return [];
    }
    if(!lis || typeof lis !== 'object'){
      hideWrap();
      return [];
    }
    var tier = window.normalizeTierWarung
      ? window.normalizeTierWarung(lis.tier, lis.kode_warung)
      : String(lis.tier || '').trim().toUpperCase();
    var aktifFlag = (lis.aktif === true || lis.aktif === 1 || lis.aktif === '1');
    var statusNorm = String(lis.status || '').trim().toLowerCase();
    if(!aktifFlag || statusNorm === 'setup' || tier === 'TRIAL'){
      hideWrap();
      return [];
    }

    var reminders = window.hitungPengingatAddon(lis);
    if(!reminders.length){
      hideWrap();
      return [];
    }
    if(!wrap) return reminders;

    var lang = 'id';
    try{
      var rawLang = (typeof window.getBahasa === 'function' ? window.getBahasa() : '')
        || (typeof window.kmGetBahasa === 'function' ? window.kmGetBahasa() : '')
        || localStorage.getItem('bahasa_hp')
        || localStorage.getItem('km_bahasa')
        || '';
      rawLang = String(rawLang || '').trim().toLowerCase();
      if(rawLang === 'ms' || rawLang === 'id' || rawLang === 'en'){
        lang = rawLang;
      } else {
        var neg = String((lis && lis.negara) || (window.getNegaraWarung && window.getNegaraWarung(lis && lis.kode_warung)) || '').trim().toUpperCase();
        lang = (neg === 'MY') ? 'ms' : 'id';
      }
    }catch(_){
      lang = 'id';
    }

    var namaMap = {
      id: {
        layar_status: 'Layar Status Pesanan',
        kiosk: 'Kios',
        grow: 'Grow',
        katalog: 'Katalog',
        laporan: 'Laporan Lanjutan',
        myinvois: 'MyInvois',
        efaktur: 'e-Faktur',
        pelayan: 'Pelayan',
        kasir: 'Kasir',
        dapur: 'Dapur',
        meja: 'Meja',
        menu: 'Menu'
      },
      ms: {
        layar_status: 'Layar Status Pesanan',
        kiosk: 'Kios',
        grow: 'Grow',
        katalog: 'Katalog',
        laporan: 'Laporan Lanjutan',
        myinvois: 'MyInvois',
        efaktur: 'e-Faktur',
        pelayan: 'Pelayan',
        kasir: 'Juruwang',
        dapur: 'Dapur',
        meja: 'Meja',
        menu: 'Menu'
      },
      en: {
        layar_status: 'Order Status Display',
        kiosk: 'Kiosk',
        grow: 'Grow',
        katalog: 'Catalog',
        laporan: 'Advanced Reports',
        myinvois: 'MyInvois',
        efaktur: 'e-Faktur',
        pelayan: 'Waiter',
        kasir: 'Cashier',
        dapur: 'Kitchen',
        meja: 'Tables',
        menu: 'Menu'
      }
    };

    var copyMap = {
      id: {
        hari_ini: 'Tambahan {nama} habis hari ini ({tgl}). Segera perpanjang agar tidak berhenti saat jam sibuk.',
        besok: 'Tambahan {nama} habis besok (1 hari lagi, {tgl}). Segera perpanjang agar tidak berhenti saat jam sibuk.',
        sisa: 'Tambahan {nama} akan habis dalam {n} hari lagi ({tgl}).',
        btn_perpanjang: 'Perpanjang {nama}',
        btn_lihat: 'Perpanjang'
      },
      ms: {
        hari_ini: 'Tambahan {nama} tamat hari ini ({tgl}). Segera perbaharui supaya tidak terhenti semasa waktu sibuk.',
        besok: 'Tambahan {nama} tamat esok (1 hari lagi, {tgl}). Segera perbaharui supaya tidak terhenti semasa waktu sibuk.',
        sisa: 'Tambahan {nama} akan tamat dalam {n} hari lagi ({tgl}).',
        btn_perpanjang: 'Perbaharui {nama}',
        btn_lihat: 'Perbaharui'
      },
      en: {
        hari_ini: 'Add-on {nama} expires today ({tgl}). Renew now so it does not stop during peak hours.',
        besok: 'Add-on {nama} expires tomorrow (1 day left, {tgl}). Renew now so it does not stop during peak hours.',
        sisa: 'Add-on {nama} expires in {n} days ({tgl}).',
        btn_perpanjang: 'Renew {nama}',
        btn_lihat: 'Renew'
      }
    };

    var escHtml = function(s){
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };
    var copy = copyMap[lang] || copyMap.id;
    var labels = namaMap[lang] || namaMap.id;
    var kodeEnc = (lis && lis.kode_warung) ? encodeURIComponent(String(lis.kode_warung).trim()) : '';

    var html = [];
    for(var i = 0; i < reminders.length; i++){
      var item = reminders[i];
      var nama = labels[item.addon] || item.addon;
      var tglNice = (typeof window.formatTanggalManusia === 'function')
        ? window.formatTanggalManusia(item.sampai_tanggal, lang)
        : item.sampai_tanggal;
      var msg = '';
      if(item.sisa_hari === 0){
        msg = copy.hari_ini.replace('{nama}', nama).replace('{tgl}', tglNice);
      } else if(item.sisa_hari === 1){
        msg = copy.besok.replace('{nama}', nama).replace('{tgl}', tglNice);
      } else {
        msg = copy.sisa.replace('{nama}', nama).replace('{n}', String(item.sisa_hari)).replace('{tgl}', tglNice);
      }
      var cls = 'banner-addon-item banner-addon-' + (item.level === 'merah' ? 'merah' : (item.level === 'jingga' ? 'jingga' : 'kuning'));
      var btnCls = 'banner-addon-btn' + (item.level === 'merah' ? ' banner-addon-btn-merah' : '');
      var btnTxt = (item.level === 'merah') ? copy.btn_perpanjang.replace('{nama}', nama) : copy.btn_lihat;
      var qs = [];
      if(kodeEnc) qs.push('kode=' + kodeEnc);
      qs.push('addon=' + encodeURIComponent(item.addon));
      var href = 'tambahan.html?' + qs.join('&');
      html.push(
        '<div class="' + cls + '" data-addon="' + escHtml(item.addon) + '" data-level="' + escHtml(item.level) + '" data-sisa="' + escHtml(String(item.sisa_hari)) + '">' +
          '<span class="banner-addon-item-text">' + escHtml(msg) + '</span>' +
          '<a class="' + btnCls + '" href="' + escHtml(href) + '">' + escHtml(btnTxt) + '</a>' +
        '</div>'
      );
    }

    wrap.innerHTML = html.join('');
    wrap.hidden = false;
    if(wrap.style) wrap.style.display = 'flex';
    return reminders;
  };

  window.renderBannerPaket = function(lis){
    if(window._bannerPaketTimer){
      clearInterval(window._bannerPaketTimer);
      window._bannerPaketTimer = null;
    }
    if(typeof window.renderBannerAddonReminder === 'function'){
      window.renderBannerAddonReminder(lis);
    }
    if(typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    var el = document.getElementById('bannerPaket');
    if(!el) return;

    var hideBanner = function(){
      if(el.style) el.style.display = 'none';
      el.innerHTML = '';
    };

    var escHtml = function(s){
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };

    var tr = function(key, fb){
      try{
        if(typeof window.kmT === 'function') return window.kmT(key, fb);
        if(typeof window.TT === 'function') return window.TT(key, fb);
      }catch(_){}
      return fb;
    };

    var role = '';
    try{
      role = String(window.KM_PAGE_ROLE || localStorage.getItem('peran_dipilih') || '').trim().toLowerCase();
    }catch(_){
      role = String(window.KM_PAGE_ROLE || '').trim().toLowerCase();
    }
    if(role !== 'bos'){
      hideBanner();
      return;
    }

    if(!lis || !lis.sampai_tanggal){
      hideBanner();
      return;
    }

    var getServerNowMs = function(){
      if(typeof window._serverTimeOffsetMs === 'number' && isFinite(window._serverTimeOffsetMs)){
        return Date.now() + window._serverTimeOffsetMs;
      }
      if(window._serverTimeISO){
        var parsed = Date.parse(window._serverTimeISO);
        if(isFinite(parsed)) return parsed;
      }
      return Date.now();
    };

    var tzRaw = (lis && lis.timezone) || (window.getTimezoneWarung ? window.getTimezoneWarung(lis && lis.kode_warung) : 'Asia/Kuala_Lumpur');
    var tz = window.normalizeTimezoneWarung ? window.normalizeTimezoneWarung(tzRaw) : (tzRaw || 'Asia/Kuala_Lumpur');

    var serverTime = new Date(getServerNowMs());
    if(isNaN(serverTime.getTime())) serverTime = new Date();
    var todayYmd;
    try{
      todayYmd = serverTime.toLocaleDateString('en-CA', { timeZone: tz });
    }catch(_){
      todayYmd = serverTime.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    }

    var sisaHari = window.ambilSisaHariLisensi(lis);
    if(sisaHari === null || sisaHari > 7 || sisaHari < 0){
      hideBanner();
      return;
    }

    var kodeParam = (lis && lis.kode_warung) ? ('?kode=' + encodeURIComponent(String(lis.kode_warung).trim())) : '';
    var hrefPerpanjang = 'perpanjang.html' + kodeParam;
    var tglManusia = window.formatTanggalManusia(lis.sampai_tanggal);
    var closeAria = escHtml(tr('banner_paket_tutup_aria', 'Tutup'));
    var attachDismiss = function(){
      var btnTutup = typeof el.querySelector === 'function' ? el.querySelector('.banner-paket-tutup') : null;
      if(btnTutup){
        btnTutup.onclick = function(){
          try{ localStorage.setItem('bannerPaketTutup', todayYmd); }catch(_){}
          hideBanner();
        };
      }
    };

    if(sisaHari >= 4 && sisaHari <= 7){
      try{
        if(localStorage.getItem('bannerPaketTutup') === todayYmd){
          hideBanner();
          return;
        }
      }catch(_){}
      var msgLembut = tr('banner_paket_lembut', 'Masa aktif tersisa {n} hari lagi (s/d {tgl}). Perpanjang lebih awal tanpa kehilangan sisa hari.')
        .replace('{n}', String(sisaHari))
        .replace('{tgl}', tglManusia);
      el.className = 'banner-paket banner-paket-lembut no-print';
      el.innerHTML = escHtml(msgLembut) + ' - <a href="' + hrefPerpanjang + '">' + escHtml(tr('banner_paket_perpanjang', 'Perpanjang')) + ' &gt;</a><button type="button" class="banner-paket-tutup" aria-label="' + closeAria + '">&times;</button>';
      if(el.style) el.style.display = 'block';
      attachDismiss();
      return;
    }

    if(sisaHari >= 1 && sisaHari <= 3){
      try{
        if(localStorage.getItem('bannerPaketTutup') === todayYmd){
          hideBanner();
          return;
        }
      }catch(_){}
      var msgSegera = tr('banner_paket_segera', 'Paket habis dalam {n} hari lagi').replace('{n}', String(sisaHari));
      el.className = 'banner-paket banner-paket-kuning no-print';
      el.innerHTML = escHtml(msgSegera) + ' - <a href="' + hrefPerpanjang + '">' + escHtml(tr('banner_paket_perpanjang', 'Perpanjang')) + ' &gt;</a><button type="button" class="banner-paket-tutup" aria-label="' + closeAria + '">&times;</button>';
      if(el.style) el.style.display = 'block';
      attachDismiss();
      return;
    }

    var formatCountdown = function(){
      var nowMs = getServerNowMs();
      var h = 0, m = 0, s = 0, curYmd = todayYmd;
      try{
        var parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        }).formatToParts(new Date(nowMs));
        var map = {};
        for(var i = 0; i < parts.length; i++){
          map[parts[i].type] = parts[i].value;
        }
        curYmd = map.year + '-' + map.month + '-' + map.day;
        h = parseInt(map.hour, 10) || 0;
        if(h === 24) h = 0;
        m = parseInt(map.minute, 10) || 0;
        s = parseInt(map.second, 10) || 0;
      }catch(_){
        var d = new Date(nowMs);
        try{
          curYmd = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
        }catch(__){
          curYmd = todayYmd;
        }
        var msMy = nowMs + 8 * 3600000;
        var dMy = new Date(msMy);
        h = dMy.getUTCHours();
        m = dMy.getUTCMinutes();
        s = dMy.getUTCSeconds();
      }
      var rem = (curYmd === todayYmd) ? Math.max(0, 86399 - (h * 3600 + m * 60 + s)) : 0;
      var hh = String(Math.floor(rem / 3600)).padStart(2, '0');
      var mm = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
      var ss = String(rem % 60).padStart(2, '0');
      return hh + ':' + mm + ':' + ss;
    };

    var msgHariIni = tr('banner_paket_hari_ini', 'Paket habis dalam');
    el.className = 'banner-paket banner-paket-merah no-print';
    el.innerHTML = escHtml(msgHariIni) + ' <span class="banner-paket-hitungan" id="bannerPaketHitungan">' + formatCountdown() + '</span> - <a href="' + hrefPerpanjang + '">' + escHtml(tr('banner_paket_perpanjang_sekarang', 'Perpanjang Sekarang')) + '</a>';
    if(el.style) el.style.display = 'block';
    window._bannerPaketTimer = setInterval(function(){
      var span = document.getElementById('bannerPaketHitungan');
      if(!span){
        if(window._bannerPaketTimer){
          clearInterval(window._bannerPaketTimer);
          window._bannerPaketTimer = null;
        }
        return;
      }
      span.textContent = formatCountdown();
    }, 1000);
  };

  window.tierLabel = function(tier){
    var norm = window.normalizeTierWarung ? window.normalizeTierWarung(tier) : String(tier || '').trim().toUpperCase();
    if(typeof window.formatTierLabelAdmin === 'function'){
      return window.formatTierLabelAdmin(norm);
    }
    if(norm === 'TRIAL') return 'Trial';
    if(norm === 'RM 99') return 'Pro';
    if(norm === 'RM 59') return 'Business';
    return 'Starter';
  };

  window.kmSyncHeaderStatus = function(){
    if(typeof document === 'undefined' || !document.getElementById) return;
    var sk = document.getElementById('statusKonek');
    var dot = document.getElementById('statusDotHeader');
    var lbl = document.getElementById('statusHeaderLabel');
    var trig = document.getElementById('statusMenuTrigger');
    var menu = document.getElementById('posStatusMenu');
    if(!sk || !dot || !lbl || !trig) return;
    var raw = String(sk.textContent || sk.innerText || '').trim();
    var html = String(sk.innerHTML || '');
    var hasBtn = /<button\b/i.test(html);
    var isErr = hasBtn || /\b(gagal|error|fail)\b/i.test(raw);
    var isOffline = /\boffline\b/i.test(raw) || (typeof navigator !== 'undefined' && navigator.onLine === false);
    var isOk = !isErr && !isOffline && (/dot\s+on/i.test(html) || /\b(tersambung|terhubung|connected)\b/i.test(raw));
    var tr = function(k, fb){
      try{ if(typeof window.T === 'function'){ var v = window.T(k); if(v && v !== k) return v; } }catch(_){}
      return fb;
    };
    var hasCacheHint = /data per/i.test(raw);
    dot.className = 'dot' + (isErr ? ' err' : (isOffline ? ' off' : (isOk ? ' on' : '')));
    trig.className = 'pos-live-ind pos-status-trigger' + (isErr ? ' is-err' : (isOffline ? ' is-off' : (isOk ? ' is-ok' : '')));
    if(isErr){
      lbl.textContent = tr('gagal', 'Gagal');
      if(menu && hasBtn && typeof menu.setAttribute === 'function') menu.setAttribute('open', '');
    }else if(isOffline){
      lbl.textContent = hasCacheHint ? 'Offline, data tersimpan' : tr('offline', 'Offline');
    }else if(isOk){
      lbl.textContent = tr('tersambung', 'Terhubung');
    }else{
      lbl.textContent = raw ? raw.slice(0, 22) : tr('menghubungkan', 'Menghubungkan...');
    }
  };

  function _initHeaderStatusObserver(){
    if(typeof document === 'undefined' || !document.getElementById) return;
    var sk = document.getElementById('statusKonek');
    var menu = document.getElementById('posStatusMenu');
    if(!sk || !document.getElementById('statusDotHeader')) return;
    window.kmSyncHeaderStatus();
    if(typeof MutationObserver === 'function'){
      try{
        var obs = new MutationObserver(function(){ window.kmSyncHeaderStatus(); });
        obs.observe(sk, { childList: true, characterData: true, subtree: true });
      }catch(_){}
    }
    if(typeof window.addEventListener === 'function'){
      window.addEventListener('online', function(){ window.kmSyncHeaderStatus(); });
      window.addEventListener('offline', function(){ window.kmSyncHeaderStatus(); });
    }
    if(menu && typeof document.addEventListener === 'function'){
      document.addEventListener('click', function(ev){
        if(!menu.hasAttribute('open')) return;
        if(menu.contains && menu.contains(ev.target)) return;
        if(/<button\b/i.test(String(sk.innerHTML || ''))) return;
        menu.removeAttribute('open');
      });
      document.addEventListener('keydown', function(ev){
        if(ev && ev.key === 'Escape' && menu.hasAttribute('open')){
          if(/<button\b/i.test(String(sk.innerHTML || ''))) return;
          menu.removeAttribute('open');
        }
      });
    }
  }
  if(typeof document !== 'undefined' && document.addEventListener){
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _initHeaderStatusObserver);
    else _initHeaderStatusObserver();
  }
})();
