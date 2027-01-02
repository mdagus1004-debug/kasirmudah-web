// bahasa-core.js - KasirMudah V13.3 (inti bahasa tanpa kamus; kamus dimuat dari lang-*.js)
// Bahasa = ikut perangkat, hanya 3: ms, id, en
// Mata uang = ikut warung, pilihan RM / Rp / Tulis Sendiri, tetap
// Semua tulisan wajib ikut KAMUS ini

(function(){
  // ---------- BAHASA HP - CUMA 3 ----------
  var DAFTAR_BAHASA = ['ms','id','en'];
  var LANG_VERSION = '13.23';
  var KAMUS = {};
  var LANG_LOADING = {};
  var PESAN_BAHASA_OFFLINE = {
    ms: 'Tidak dapat menukar bahasa semasa luar talian kerana fail bahasa belum disimpan. Sila sambung ke internet dahulu.',
    id: 'Tidak bisa mengganti bahasa saat offline karena file bahasa belum tersimpan. Hubungkan ke internet terlebih dahulu.',
    en: 'Cannot switch language while offline because this language pack is not cached yet. Please connect to the internet first.'
  };
  var PESAN_BAHASA_FALLBACK_OFFLINE = {
    ms: 'Fail bahasa pilihan belum disimpan untuk luar talian. Paparan sementara menggunakan Bahasa Melayu.',
    id: 'File bahasa pilihan belum tersimpan untuk offline. Sementara tampil dalam Bahasa Melayu sampai tersambung ke internet.',
    en: 'Selected language pack is not cached for offline use yet. Temporarily showing Bahasa Melayu until online.'
  };
  var PESAN_BAHASA_GAGAL_MUAT = {
    ms: 'Fail bahasa gagal dimuat semasa luar talian. Sila sambung ke internet kemudian tekan Cuba Lagi.',
    id: 'File bahasa gagal dimuat saat offline. Hubungkan ke internet lalu tekan Coba Lagi.',
    en: 'Language pack failed to load while offline. Please reconnect to the internet and tap Retry.'
  };
  var LABEL_COBA_LAGI = { ms: 'Cuba Lagi', id: 'Coba Lagi', en: 'Retry' };
  function getLangScriptUrl(lang){
    return 'lang-' + lang + '.js?v=' + LANG_VERSION;
  }
  function isLangLoaded(lang){
    return !!(KAMUS[lang] && typeof KAMUS[lang] === 'object' && Object.keys(KAMUS[lang]).length > 0);
  }
  function registerBahasa(lang, dict){
    var b = String(lang || '').trim().toLowerCase();
    if(DAFTAR_BAHASA.indexOf(b) === -1 || !dict || typeof dict !== 'object') return false;
    KAMUS[b] = dict;
    window.KAMUS_KASIRMUDAH = KAMUS;
    return true;
  }
  function muatSatuSkrip(url){
    return new Promise(function(resolve){
      if(typeof document === 'undefined' || !document.createElement){ resolve(false); return; }
      var target = document.head || document.body || document.documentElement;
      if(!target || typeof target.appendChild !== 'function'){ resolve(false); return; }
      var s = document.createElement('script');
      s.src = url;
      s.async = false;
      var done = false;
      function finish(ok){ if(done) return; done = true; resolve(!!ok); }
      s.onload = function(){ finish(true); };
      s.onerror = function(){ try{ if(s.parentNode) s.parentNode.removeChild(s); }catch(_){} finish(false); };
      target.appendChild(s);
    });
  }
  function muatFileBahasa(lang){
    var b = String(lang || '').trim().toLowerCase();
    if(DAFTAR_BAHASA.indexOf(b) === -1) b = 'ms';
    if(isLangLoaded(b)) return Promise.resolve({ ok: true, bahasa: b, cached: true });
    if(LANG_LOADING[b]) return LANG_LOADING[b];
    if(typeof document === 'undefined' || !document.createElement) return Promise.resolve({ ok: false, bahasa: b, reason: 'no_dom' });
    var target = document.head || document.body || document.documentElement;
    if(!target || typeof target.appendChild !== 'function') return Promise.resolve({ ok: false, bahasa: b, reason: 'no_dom' });
    var p = muatSatuSkrip(getLangScriptUrl(b)).then(function(ok){
      if(!ok || !isLangLoaded(b)){ delete LANG_LOADING[b]; return { ok: false, bahasa: b, reason: 'load_error' }; }
      return { ok: true, bahasa: b };
    });
    LANG_LOADING[b] = p;
    return p;
  }
  function cekFileBahasaTersedia(b){
    if(isLangLoaded(b)) return Promise.resolve(true);
    var url = getLangScriptUrl(b);
    var isOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var cekCache = Promise.resolve(false);
    if(typeof caches !== 'undefined' && caches && typeof caches.match === 'function'){
      cekCache = caches.match(url, { ignoreSearch: true }).then(function(hit){ return !!(hit && hit.ok !== false); }).catch(function(){ return false; });
    }
    return cekCache.then(function(adaCache){
      if(adaCache) return true;
      if(isOffline) return false;
      return muatFileBahasa(b).then(function(res){ return !!(res && res.ok); });
    });
  }
  function kembalikanSelectBahasa(lang){
    try{
      ['pilihBahasaBos','pilihBahasaKasir','pilihBahasaPelayan','pilihBahasaDapur'].forEach(function(id){ var el = document.getElementById(id); if(el) el.value = lang; });
      if(typeof document !== 'undefined' && document.querySelectorAll){
        document.querySelectorAll('.store-lang button').forEach(function(btn){ btn.classList.remove('on'); });
        var act = document.getElementById('btn-' + lang); if(act) act.classList.add('on');
      }
    }catch(_){}
  }
  function tampilkanPesanBahasaOffline(){
    var cur = getBahasa();
    var msg = PESAN_BAHASA_OFFLINE[cur] || PESAN_BAHASA_OFFLINE.ms;
    try{
      if(typeof window.kmOnBahasaOffline === 'function'){ window.kmOnBahasaOffline(msg); return msg; }
      if(typeof document !== 'undefined' && document.body && typeof document.createElement === 'function'){
        var old = document.getElementById('kmBahasaOfflineToast'); if(old && old.parentNode) old.parentNode.removeChild(old);
        var box = document.createElement('div');
        box.id = 'kmBahasaOfflineToast';
        box.setAttribute('role', 'alert');
        box.textContent = msg;
        box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:20px;z-index:9999;max-width:420px;margin:0 auto;padding:12px 16px;border-radius:10px;background:#1e293b;color:#fff;font-size:13px;font-weight:600;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.22)';
        document.body.appendChild(box);
        setTimeout(function(){ try{ if(box.parentNode) box.parentNode.removeChild(box); }catch(_){} }, 4000);
        return msg;
      }
      if(typeof window.alert === 'function') window.alert(msg);
    }catch(_){}
    return msg;
  }
  function tempelElemenKeBody(el){
    if(typeof document === 'undefined' || !el) return;
    if(document.body && typeof document.body.appendChild === 'function'){
      document.body.appendChild(el);
      return;
    }
    if(typeof document.addEventListener === 'function'){
      document.addEventListener('DOMContentLoaded', function(){
        try{ if(document.body && typeof document.body.appendChild === 'function') document.body.appendChild(el); }catch(_){}
      });
    }
  }
  function tampilkanPesanBahasaFallback(langAsal){
    var b = (DAFTAR_BAHASA.indexOf(langAsal) !== -1) ? langAsal : getBahasa();
    var msg = PESAN_BAHASA_FALLBACK_OFFLINE[b] || PESAN_BAHASA_FALLBACK_OFFLINE.ms;
    try{
      if(typeof window.kmOnBahasaFallback === 'function'){ window.kmOnBahasaFallback(msg, b); return msg; }
      if(typeof document !== 'undefined' && typeof document.createElement === 'function'){
        var old = document.getElementById('kmBahasaFallbackToast'); if(old && old.parentNode) old.parentNode.removeChild(old);
        var box = document.createElement('div');
        box.id = 'kmBahasaFallbackToast';
        box.setAttribute('role', 'status');
        box.textContent = msg;
        box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:20px;z-index:9998;max-width:440px;margin:0 auto;padding:10px 14px;border-radius:10px;background:#334155;color:#fff;font-size:12.5px;font-weight:600;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.2)';
        tempelElemenKeBody(box);
        setTimeout(function(){ try{ if(box.parentNode) box.parentNode.removeChild(box); }catch(_){} }, 5000);
      }
    }catch(_){}
    return msg;
  }
  function tampilkanBannerBahasaGagal(langAsal){
    var b = (DAFTAR_BAHASA.indexOf(langAsal) !== -1) ? langAsal : getBahasa();
    var msg = PESAN_BAHASA_GAGAL_MUAT[b] || PESAN_BAHASA_GAGAL_MUAT.ms;
    var retryTxt = LABEL_COBA_LAGI[b] || LABEL_COBA_LAGI.ms;
    window.__kmBahasaLoadFailed = true;
    try{
      if(typeof window.kmOnBahasaLoadFailed === 'function'){ window.kmOnBahasaLoadFailed(msg, b); return msg; }
      if(typeof document !== 'undefined' && typeof document.createElement === 'function'){
        var old = document.getElementById('kmBahasaGagalBanner'); if(old && old.parentNode) old.parentNode.removeChild(old);
        var bar = document.createElement('div');
        bar.id = 'kmBahasaGagalBanner';
        bar.setAttribute('role', 'alert');
        bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:10000;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;padding:10px 14px;background:#991b1b;color:#fff;font-size:13px;font-weight:600;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.24)';
        var txt = document.createElement('span');
        txt.textContent = msg;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = retryTxt;
        btn.style.cssText = 'padding:5px 12px;border:0;border-radius:7px;background:#fff;color:#991b1b;font-size:12px;font-weight:700;cursor:pointer';
        if(typeof btn.addEventListener === 'function'){
          btn.addEventListener('click', function(){ try{ location.reload(); }catch(_){} });
        }
        if(typeof bar.appendChild === 'function'){ bar.appendChild(txt); bar.appendChild(btn); }
        tempelElemenKeBody(bar);
      }
    }catch(_){}
    return msg;
  }
  function getBahasa(){
    try{
      var b = localStorage.getItem('bahasa_hp') || 'ms';
      if(DAFTAR_BAHASA.indexOf(b) === -1) return 'ms';
      return b;
    }catch(e){ return 'ms'; }
  }
  function commitSetBahasa(b, opts){
    var noReload = !!(opts && opts.noReload);
    try{
      localStorage.setItem('bahasa_hp', b);
      localStorage.setItem('bahasa_manual', '1');
    }catch(e){}
    if(!noReload){
      try{ location.reload(); }catch(e){}
    } else if(isLangLoaded(b) && typeof terapkanTerjemahanOtomatis === 'function'){
      try{ terapkanTerjemahanOtomatis(); }catch(e){}
    }
    return { ok: true, bahasa: b };
  }
  function setBahasa(b, opts){
    b = String(b || '').trim().toLowerCase();
    if(DAFTAR_BAHASA.indexOf(b) === -1) return { ok: false, bahasa: getBahasa(), reason: 'invalid' };
    if(isLangLoaded(b)) return commitSetBahasa(b, opts);
    return cekFileBahasaTersedia(b).then(function(tersedia){
      if(!tersedia){
        kembalikanSelectBahasa(getBahasa());
        tampilkanPesanBahasaOffline();
        return { ok: false, bahasa: getBahasa(), cancelled: true, reason: 'offline_uncached' };
      }
      return commitSetBahasa(b, opts);
    });
  }
  function bahasaDariNegara(negara){
    var n = String(negara || '').trim().toUpperCase();
    if(n === 'ID') return 'id';
    if(n === 'MY') return 'ms';
    return 'ms';
  }
  function terapkanBahasaAwalDariNegara(negara){
    var manual = '';
    try{ manual = localStorage.getItem('bahasa_manual') || ''; }catch(e){}
    if(manual === '1'){
      return { changed: false, manual: true, bahasa: getBahasa() };
    }
    var hasSaved = '';
    try{ hasSaved = localStorage.getItem('bahasa_hp') || ''; }catch(e){}
    var target = bahasaDariNegara(negara);
    var changed = (!hasSaved && target !== 'ms') || (hasSaved !== target);
    try{ localStorage.setItem('bahasa_hp', target); }catch(e){}
    if(isLangLoaded(target) || typeof document === 'undefined' || !document.createElement){
      if(changed && typeof terapkanTerjemahanOtomatis === 'function') terapkanTerjemahanOtomatis();
    } else {
      muatFileBahasa(target).then(function(res){
        if(res && res.ok && changed && typeof terapkanTerjemahanOtomatis === 'function') terapkanTerjemahanOtomatis();
      });
    }
    return { changed: changed, manual: false, bahasa: target };
  }
  async function syncNegaraDariServer(kodeOverride){
    try{
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode) return { ok: false, negara: '' };
      var isKatalog = !!window.KM_IS_KATALOG_PAGE;
      var isKiosk = !!window.KM_IS_KIOSK_PAGE;
      var isLayar = !!window.KM_IS_LAYAR_PAGE;
      var tok = (!isKatalog && !isKiosk && !isLayar && window.kmGetShopToken) ? window.kmGetShopToken(kode) : '';
      if(!tok && !isKatalog && !isKiosk && !isLayar) return { ok: false, negara: '' };
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var payloadNeg = { kode_warung: kode, source: isKiosk ? 'kiosk' : (isLayar ? 'layar' : (isKatalog ? 'katalog' : '')) };
      if(isKiosk){
        try{
          var spNeg = new URLSearchParams((typeof location !== 'undefined' && location.search) ? location.search : '');
          var mejaNeg = String(spNeg.get('meja') || '').trim();
          if(mejaNeg) payloadNeg.meja = mejaNeg;
        }catch(_){}
      }
      var r = await fetch('/api/negara/get', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payloadNeg)
      });
      if(!r.ok) return { ok: false, negara: '' };
      var d = await r.json().catch(function(){ return null; });
      if(!d || !d.ok || !d.negara) return { ok: false, negara: '' };
      var negKode = String(d.negara).trim().toUpperCase();
      try{
        if(negKode === 'ID' || negKode === 'MY'){
          var objNeg = { negara: negKode };
          if(d.kode_hp) objNeg.kode_hp = String(d.kode_hp);
          localStorage.setItem('negara_' + kode, JSON.stringify(objNeg));
        }
      }catch(_){}
      return d;
    }catch(e){
      return { ok: false, negara: '' };
    }
  }
  async function syncBahasaDariNegara(kodeOverride, negaraOverride){
    try{
      var manual = '';
      try{ manual = localStorage.getItem('bahasa_manual') || ''; }catch(e){}
      if(manual === '1') return { changed: false, manual: true, bahasa: getBahasa() };
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      var negKode = String(negaraOverride || '').trim().toUpperCase();
      if(!negKode){
        var resNeg = await syncNegaraDariServer(kode);
        if(!resNeg || !resNeg.ok || !resNeg.negara) return { changed: false, manual: false, bahasa: getBahasa() };
        negKode = String(resNeg.negara).trim().toUpperCase();
      } else if(kode && (negKode === 'ID' || negKode === 'MY')){
        try{ localStorage.setItem('negara_' + kode, JSON.stringify({ negara: negKode })); }catch(_){}
      }
      var targetNegara = bahasaDariNegara(negKode);
      if(!isLangLoaded(targetNegara)){
        var loadRes = await muatFileBahasa(targetNegara);
        if(!loadRes || !loadRes.ok){
          return { changed: false, manual: false, bahasa: getBahasa(), loadFailed: true };
        }
      }
      return terapkanBahasaAwalDariNegara(negKode);
    }catch(e){
      return { changed: false, manual: false, bahasa: getBahasa() };
    }
  }
  window.getBahasa = getBahasa;
  window.setBahasa = setBahasa;
  window.bahasaDariNegara = bahasaDariNegara;
  window.terapkanBahasaAwalDariNegara = terapkanBahasaAwalDariNegara;
  window.syncNegaraDariServer = syncNegaraDariServer;
  window.syncBahasaDariNegara = syncBahasaDariNegara;
  window.registerBahasa = registerBahasa;
  window.muatFileBahasa = muatFileBahasa;
  window.isLangLoaded = isLangLoaded;
  window.PESAN_BAHASA_OFFLINE = PESAN_BAHASA_OFFLINE;

  // ---------- MATA UANG WARUNG ----------
  function getKodeWarungUntukMataUang(){
    try{
      if(window.getKodeWarung) return window.getKodeWarung() || '';
      return localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '';
    }catch(e){ return ''; }
  }
  function getMataUangSimbol(kodeOverride){
    try{
      var kode = String(kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      var s = '';
      if(kode){
        s = localStorage.getItem('mata_uang_simbol_' + kode) || '';
        if(!s){
          var negKode = parseNegaraWarungRaw(localStorage.getItem('negara_' + kode));
          if(negKode === 'ID') s = 'Rp';
          else if(negKode === 'MY') s = 'RM';
        }
      }else{
        s = localStorage.getItem('mata_uang_simbol') || '';
        if(!s) s = localStorage.getItem('mata_uang_warung') || '';
      }
      if(s === 'MYR') s = 'RM';
      if(s === 'IDR') s = 'Rp';
      if(s === 'SGD') s = 'S$';
      if(s === 'BND') s = 'B$';
      if(s === 'THB') s = '฿';
      if(s === 'VND') s = '₫';
      if(s === 'PHP') s = '₱';
      if(s === 'MMK') s = 'K';
      if(s === 'KHR') s = '៛';
      if(s === 'LAK') s = '₭';
      return s || 'RM';
    }catch(e){ return 'RM'; }
  }
  function getMataUangSen(kodeOverride){
    try{
      var kode = String(kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      var v = '';
      if(kode) v = localStorage.getItem('mata_uang_sen_' + kode) || '';
      else v = localStorage.getItem('mata_uang_sen') || '';
      if(v === '0' || v === '2') return v;
      var s = getMataUangSimbol(kode);
      if(s === 'Rp' || s === '₫' || s === '₭' || s === '៛' || s === 'K') return '0';
      return '2';
    }catch(e){ return '2'; }
  }
  function setMataUangSendiri(simbol, sen, kodeOverride){
    simbol = (simbol || '').trim();
    if(!simbol) return false;
    if(sen !== '0' && sen !== '2') sen = '2';
    try{
      var kode = String(kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(kode){
        localStorage.setItem('mata_uang_simbol_' + kode, simbol);
        localStorage.setItem('mata_uang_sen_' + kode, sen);
      }else{
        localStorage.setItem('mata_uang_simbol', simbol);
        localStorage.setItem('mata_uang_sen', sen);
        localStorage.setItem('mata_uang_warung', simbol);
      }
      return true;
    }catch(e){ return false; }
  }
  function pilihMataUangCepat(simbol, sen){
    if(simbol === 'RM') sen = '2';
    if(simbol === 'Rp') sen = '0';
    return setMataUangSendiri(simbol, sen);
  }
  function getMataUang(){ return getMataUangSimbol(); }
  function setMataUang(v){ return setMataUangSendiri(v, getMataUangSen()); }
  window.getMataUangSimbol = getMataUangSimbol;
  window.getMataUangSen = getMataUangSen;
  window.setMataUangSendiri = setMataUangSendiri;
  window.pilihMataUangCepat = pilihMataUangCepat;
  window.getMataUang = getMataUang;
  window.setMataUang = setMataUang;
  window.DAFTAR_MATA_UANG = [
    {kode:'RM', nama:'Malaysia - Ringgit (RM)', sen:'2'},
    {kode:'Rp', nama:'Indonesia - Rupiah (Rp)', sen:'0'},
    {kode:'S$', nama:'Singapura - Dollar (S$)', sen:'2'},
    {kode:'B$', nama:'Brunei - Dollar (B$)', sen:'2'}
  ];

  // ---------- KAMUS - CUMA 3 BAHASA ----------

  // ---------- KAMUS - DIISI OLEH lang-ms.js / lang-id.js / lang-en.js ----------

  // ---------- INISIALISASI MUAT BAHASA TERPILIH ----------
  var _bahasaAwal = getBahasa();
  function muatBahasaDenganFallback(target){
    var b = (DAFTAR_BAHASA.indexOf(target) !== -1) ? target : 'ms';
    if(isLangLoaded(b)) return Promise.resolve({ ok: true, bahasa: b });
    return muatFileBahasa(b).then(function(res){
      if(res && res.ok) return res;
      if(b !== 'ms'){
        return muatFileBahasa('ms').then(function(fb){
          if(fb && fb.ok){
            tampilkanPesanBahasaFallback(b);
            return { ok: true, bahasa: 'ms', fallbackFrom: b };
          }
          tampilkanBannerBahasaGagal(b);
          return fb;
        });
      }
      tampilkanBannerBahasaGagal(b);
      return res;
    });
  }
  function ambilNegaraBootDenganBatas(kode){
    if(!kode) return Promise.resolve({ ok: false, negara: '' });
    if(window._kmNegaraBootPromise && typeof window._kmNegaraBootPromise.then === 'function'){
      return window._kmNegaraBootPromise;
    }
    var p = new Promise(function(resolve){
      var done = false;
      var timer = setTimeout(function(){
        if(done) return;
        done = true;
        resolve({ ok: false, negara: '', timeout: true });
      }, 4000);
      Promise.resolve(syncNegaraDariServer(kode)).then(function(r){
        if(done) return;
        done = true;
        clearTimeout(timer);
        resolve(r || { ok: false, negara: '' });
      }).catch(function(){
        if(done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, negara: '' });
      });
    });
    window._kmNegaraBootPromise = p;
    return p;
  }
  var kmBahasaReady = (function(){
    if(window.KM_DEFER_BAHASA_BOOT){
      var manualBoot = '';
      var rawSavedBoot = '';
      try{
        manualBoot = localStorage.getItem('bahasa_manual') || '';
        rawSavedBoot = localStorage.getItem('bahasa_hp') || '';
      }catch(e){}
      var hasValidSaved = DAFTAR_BAHASA.indexOf(rawSavedBoot) !== -1;
      if(manualBoot === '1' && hasValidSaved){
        return muatBahasaDenganFallback(rawSavedBoot);
      }
      var kodeBoot = (getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kodeBoot){
        return muatBahasaDenganFallback(hasValidSaved ? rawSavedBoot : 'ms');
      }
      return ambilNegaraBootDenganBatas(kodeBoot).then(function(resNeg){
        var target = '';
        if(resNeg && resNeg.ok && resNeg.negara){
          var negUp = String(resNeg.negara).trim().toUpperCase();
          if(negUp === 'ID' || negUp === 'MY'){
            target = bahasaDariNegara(negUp);
            try{ localStorage.setItem('bahasa_hp', target); }catch(e){}
          }
        }
        if(!target){
          try{
            var cachedNeg = parseNegaraWarungRaw(localStorage.getItem('negara_' + kodeBoot));
            if(cachedNeg === 'ID' || cachedNeg === 'MY') target = bahasaDariNegara(cachedNeg);
          }catch(e){}
        }
        if(!target) target = hasValidSaved ? rawSavedBoot : 'ms';
        return muatBahasaDenganFallback(target);
      });
    }
    return muatBahasaDenganFallback(_bahasaAwal);
  })();
  function kmSaatBahasaSiap(fn){
    return kmBahasaReady.then(function(res){
      try{ terapkanTerjemahanOtomatis(); }catch(_){}
      try{ renderPilihBahasa(); }catch(_){}
      if(typeof fn === 'function') return fn(res);
      return res;
    });
  }
  function kmMuatSetelahBahasa(scripts, onReady){
    var list = Array.isArray(scripts) ? scripts : [];
    return kmSaatBahasaSiap(function(){
      if(typeof onReady === 'function'){ try{ onReady(); }catch(_){} }
      var chain = Promise.resolve(true);
      for(var i = 0; i < list.length; i++){
        (function(url){ chain = chain.then(function(){ return muatSatuSkrip(url); }); })(list[i]);
      }
      return chain;
    });
  }
  window.kmBahasaReady = kmBahasaReady;
  window.kmSaatBahasaSiap = kmSaatBahasaSiap;
  window.kmMuatSetelahBahasa = kmMuatSetelahBahasa;
  function saatDomSiap(fn){
    if(typeof document === 'undefined') return;
    if(document.readyState && document.readyState !== 'loading'){
      fn();
    } else if(typeof document.addEventListener === 'function'){
      document.addEventListener('DOMContentLoaded', fn);
    }
  }


  function T(kunci){
    var b = getBahasa();
    if(KAMUS[b] && KAMUS[b][kunci]) return KAMUS[b][kunci];
    if(KAMUS.ms && KAMUS.ms[kunci]) return KAMUS.ms[kunci];
    return kunci;
  }
  window.T = T;
  window.KAMUS_KASIRMUDAH = KAMUS;

  function terapkanTerjemahanOtomatis(){
    try{
      document.documentElement.lang = getBahasa();
      document.querySelectorAll('[data-i18n]').forEach(function(el){
        var k = el.getAttribute('data-i18n');
        if(!k) return;
        var val = T(k);
        if(!val || val === k) return;
        if(el.tagName === 'TITLE') document.title = val;
        else el.textContent = val;
      });
      document.querySelectorAll('[data-i18n-html]').forEach(function(el){
        var k = el.getAttribute('data-i18n-html');
        if(!k) return;
        var val = T(k);
        if(!val || val === k) return;
        el.innerHTML = val;
      });
      document.querySelectorAll('[data-i18n-ph]').forEach(function(el){
        var k = el.getAttribute('data-i18n-ph');
        if(!k) return;
        var val = T(k);
        if(!val || val === k) return;
        el.placeholder = val;
      });
      document.querySelectorAll('[data-i18n-title]').forEach(function(el){
        var k = el.getAttribute('data-i18n-title');
        if(!k) return;
        var val = T(k);
        if(!val || val === k) return;
        el.title = val;
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach(function(el){
        var k = el.getAttribute('data-i18n-aria-label');
        if(!k) return;
        var val = T(k);
        if(!val || val === k) return;
        el.setAttribute('aria-label', val);
      });
    }catch(e){}
  }
  window.terapkanTerjemahanOtomatis = terapkanTerjemahanOtomatis;
  saatDomSiap(function(){ kmBahasaReady.then(terapkanTerjemahanOtomatis); });

  // ---------- KONFIGURASI PUSAT PER NEGARA (DINDING PEMISAH 4F1) ----------
  var NEGARA_CONFIG = {
    ID: {
      kode: 'ID',
      nama: 'Indonesia',
      simbol: 'Rp',
      currency: 'IDR',
      nama_mata_uang: 'Rupiah',
      sen: '0',
      format_locale: 'id-ID',
      format_decimals: 0,
      format_space: false,
      kode_hp: '62',
      kode_hp_label: '+62',
      contoh_hp: '08123456789',
      contoh_wa: '6281234567890',
      contoh_bank: 'BCA',
      contoh_akun_uang: 'BCA Toko',
      gateway_providers: [
        { value: 'midtrans', label: 'Midtrans', ready: true },
        { value: 'xendit', label: 'Xendit', ready: true }
      ],
      gateway_default: 'midtrans',
      metode_non_tunai: 'QRIS',
      pajak_mode: 'id',
      pajak_label: 'Pajak Restoran',
      pajak_tarif_contoh: '11',
      pajak_custom_contoh: 'PB1',
      einvoice_jenis: 'coretax',
      tz_default: 'Asia/Jakarta',
      timezones: [
        { value: 'Asia/Jakarta', label: 'WIB — Asia/Jakarta (+07:00)' },
        { value: 'Asia/Makassar', label: 'WITA — Asia/Makassar (+08:00)' },
        { value: 'Asia/Jayapura', label: 'WIT — Asia/Jayapura (+09:00)' }
      ]
    },
    MY: {
      kode: 'MY',
      nama: 'Malaysia',
      simbol: 'RM',
      currency: 'MYR',
      nama_mata_uang: 'Ringgit',
      sen: '2',
      format_locale: 'en-MY',
      format_decimals: 2,
      format_space: true,
      kode_hp: '60',
      kode_hp_label: '+60',
      contoh_hp: '0123456789',
      contoh_wa: '60123456789',
      contoh_bank: 'Maybank',
      contoh_akun_uang: 'Maybank Kedai',
      gateway_providers: [
        { value: 'billplz', label: 'Billplz', ready: true },
        { value: 'toyyibpay', label: 'ToyyibPay', ready: true }
      ],
      gateway_default: 'billplz',
      metode_non_tunai: 'DuitNow',
      pajak_mode: 'ms',
      pajak_label: 'SST',
      pajak_tarif_contoh: '6',
      pajak_custom_contoh: 'SST',
      einvoice_jenis: 'myinvois',
      tz_default: 'Asia/Kuala_Lumpur',
      timezones: [
        { value: 'Asia/Kuala_Lumpur', label: 'MYT — Asia/Kuala_Lumpur (+08:00)' }
      ]
    }
  };
  function parseNegaraWarungRaw(raw){
    if(!raw) return '';
    var s = String(raw).trim();
    if(!s) return '';
    if(s.charAt(0) === '{'){
      try{
        var obj = JSON.parse(s);
        s = String((obj && (obj.negara || obj.kode)) || '').trim();
      }catch(_){ return ''; }
    }
    var up = s.toUpperCase();
    if(up === 'ID' || up === 'MY') return up;
    return '';
  }
  function negaraWarungAktif(kodeOverride){
    try{
      var kode = String(kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      var neg = '';
      if(kode){
        neg = parseNegaraWarungRaw(localStorage.getItem('negara_' + kode));
      }
      if(neg === 'ID' || neg === 'MY') return neg;
      var cur = '';
      if(kode){
        cur = localStorage.getItem('mata_uang_simbol_' + kode) || '';
      }else{
        cur = localStorage.getItem('mata_uang_simbol') || '';
        if(!cur) cur = localStorage.getItem('mata_uang_warung') || '';
      }
      var curUp = String(cur || '').trim().toUpperCase();
      if(curUp === 'IDR' || curUp === 'RP') return 'ID';
      if(curUp === 'MYR' || curUp === 'RM') return 'MY';
      return '';
    }catch(e){
      return '';
    }
  }
  function getNegaraConfig(negaraKode){
    var kd = String(negaraKode || negaraWarungAktif() || '').trim().toUpperCase();
    if(NEGARA_CONFIG[kd]) return NEGARA_CONFIG[kd];
    return null;
  }
  function getMetodeNonTunaiWarung(kodeOverride){
    var cfg = getNegaraConfig(negaraWarungAktif(kodeOverride));
    return (cfg && cfg.metode_non_tunai) ? cfg.metode_non_tunai : '';
  }
  function getEinvoiceInfoWarung(kodeOverride){
    var kd = negaraWarungAktif(kodeOverride);
    var cfg = getNegaraConfig(kd);
    var jenis = (cfg && cfg.einvoice_jenis) ? String(cfg.einvoice_jenis).toLowerCase() : '';
    if(jenis === 'coretax'){
      return {
        negara: 'ID',
        jenis: 'coretax',
        nama: 'Coretax',
        taxLabel: 'NPWP',
        taxPlaceholderKey: 'einv_pembeli_tax_id',
        taxPlaceholderFb: 'NPWP Pembeli (opsional)',
        helpTitle: 'Panduan Coretax',
        helpUrl: 'https://coretaxdjp.pajak.go.id'
      };
    }
    if(jenis === 'myinvois'){
      return {
        negara: 'MY',
        jenis: 'myinvois',
        nama: 'MyInvois',
        taxLabel: 'TIN',
        taxPlaceholderKey: 'einv_pembeli_tax_my',
        taxPlaceholderFb: 'TIN Pembeli (opsional)',
        helpTitle: 'Panduan MyInvois',
        helpUrl: 'https://myinvois.hasil.gov.my'
      };
    }
    return {
      negara: '',
      jenis: '',
      nama: 'e-Invoice',
      taxLabel: 'ID Pajak',
      taxPlaceholderKey: '',
      taxPlaceholderFb: 'ID Pajak Pembeli (opsional)',
      helpTitle: '',
      helpUrl: ''
    };
  }
  // ---------- TABEL HARGA IDR LANGSUNG & KURS WARISAN (RM -> RP) ----------
  var KURS_RM_RP = 3000;
  var HARGA_PAKET_IDR = {
    'RM 29|bulanan': 87000,
    'RM 59|bulanan': 177000,
    'RM 99|bulanan': 297000,
    'RM 29|tahunan': 870000,
    'RM 59|tahunan': 1770000,
    'RM 99|tahunan': 2970000
  };
  var CABANG_PRICES_IDR = {
    'RM 29|bulanan': 87000,
    'RM 59|bulanan': 177000,
    'RM 99|bulanan': 297000,
    'RM 29|tahunan': 870000,
    'RM 59|tahunan': 1770000,
    'RM 99|tahunan': 2970000
  };
  var ADDON_PRICES_IDR = {
    pelayan: 30000,
    kasir: 45000,
    dapur: 45000,
    meja: 30000,
    menu: 15000,
    katalog: 75000,
    laporan: 15000,
    grow: 45000,
    efaktur: 15000
  };
  var HARGA_IDR_BY_RM = {
    5: 15000,
    10: 30000,
    15: 45000,
    25: 75000,
    29: 87000,
    59: 177000,
    99: 297000,
    290: 870000,
    590: 1770000,
    990: 2970000
  };
  function hitungHargaIdrDariRm(hargaRm){
    var rm = Number(hargaRm) || 0;
    return Math.round(rm * KURS_RM_RP);
  }
  function _normalisasiNegaraHargaAdmin(kodeOverride){
    var raw = String(kodeOverride || '').trim().toUpperCase();
    if(raw === 'ID' || raw === 'IDR' || raw === 'RP') return 'ID';
    if(raw === 'MY' || raw === 'MYR' || raw === 'RM') return 'MY';
    var neg = negaraWarungAktif(kodeOverride);
    return (neg === 'ID' || neg === 'MY') ? neg : '';
  }
  function formatHargaAdmin(hargaRm, kodeOverride){
    var neg = _normalisasiNegaraHargaAdmin(kodeOverride);
    var rm = Number(hargaRm) || 0;
    if(neg === 'ID'){
      var idrVal = Object.prototype.hasOwnProperty.call(HARGA_IDR_BY_RM, rm) ? HARGA_IDR_BY_RM[rm] : 0;
      return formatUang(idrVal, 'ID', { admin: true });
    }
    if(neg === 'MY'){
      return formatUang(rm, 'MY', { admin: true });
    }
    return '-';
  }
  function formatTierLabelAdmin(tier, kodeOverride){
    var s = String(tier || '').trim().toUpperCase();
    if(s === 'TRIAL'){
      var trialLbl = (typeof T === 'function') ? T('bos_tier_trial') : 'bos_tier_trial';
      return (trialLbl && trialLbl !== 'bos_tier_trial') ? trialLbl : 'Trial';
    }
    var rm = 29;
    var nama = 'Starter';
    if(s === 'RM 99' || s === 'PRO'){ rm = 99; nama = 'Pro'; }
    else if(s === 'RM 59' || s === 'BUSINESS'){ rm = 59; nama = 'Business'; }
    else if(s === 'RM 29' || s === 'STARTER'){ rm = 29; nama = 'Starter'; }
    else if(!s){ return '-'; }
    var neg = _normalisasiNegaraHargaAdmin(kodeOverride);
    if(!neg) return nama;
    return nama + ' (' + formatHargaAdmin(rm, neg) + ')';
  }
  function formatPaketLabelAdmin(paket, kodeOverride, isCabang){
    var s = String(paket || '');
    var neg = _normalisasiNegaraHargaAdmin(kodeOverride);
    if(neg === 'ID'){
      return s
        .replace(/\bRM\s*290\b/gi, function(){ return 'Starter (' + formatUang(HARGA_PAKET_IDR['RM 29|tahunan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*590\b/gi, function(){ return 'Business (' + formatUang(HARGA_PAKET_IDR['RM 59|tahunan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*990\b/gi, function(){ return 'Pro (' + formatUang(HARGA_PAKET_IDR['RM 99|tahunan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*29\b/gi, function(){ return 'Starter (' + formatUang(HARGA_PAKET_IDR['RM 29|bulanan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*59\b/gi, function(){ return 'Business (' + formatUang(HARGA_PAKET_IDR['RM 59|bulanan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*99\b/gi, function(){ return 'Pro (' + formatUang(HARGA_PAKET_IDR['RM 99|bulanan'], 'ID', { admin: true }) + ')'; })
        .replace(/\bRM\s*(\d+(?:\.\d+)?)\b/gi, function(m, n){
          var k = Number(n);
          return Object.prototype.hasOwnProperty.call(HARGA_IDR_BY_RM, k)
            ? formatUang(HARGA_IDR_BY_RM[k], 'ID', { admin: true })
            : m;
        });
    }
    if(neg === 'MY'){
      return s;
    }
    return s
      .replace(/\bRM\s*290\b/gi, 'Starter')
      .replace(/\bRM\s*590\b/gi, 'Business')
      .replace(/\bRM\s*990\b/gi, 'Pro')
      .replace(/\bRM\s*29\b/gi, 'Starter')
      .replace(/\bRM\s*59\b/gi, 'Business')
      .replace(/\bRM\s*99\b/gi, 'Pro');
  }
  window.NEGARA_CONFIG = NEGARA_CONFIG;
  window.negaraWarungAktif = negaraWarungAktif;
  window.getNegaraConfig = getNegaraConfig;
  window.getMetodeNonTunaiWarung = getMetodeNonTunaiWarung;
  window.getEinvoiceInfoWarung = getEinvoiceInfoWarung;
  window.HARGA_PAKET_IDR = HARGA_PAKET_IDR;
  window.CABANG_PRICES_IDR = CABANG_PRICES_IDR;
  window.ADDON_PRICES_IDR = ADDON_PRICES_IDR;
  window.HARGA_IDR_BY_RM = HARGA_IDR_BY_RM;
  window.KURS_RM_RP = KURS_RM_RP;
  window.hitungHargaIdrDariRm = hitungHargaIdrDariRm;
  window.formatHargaAdmin = formatHargaAdmin;
  window.formatTierLabelAdmin = formatTierLabelAdmin;
  window.formatPaketLabelAdmin = formatPaketLabelAdmin;

  // ---------- LOCALE TANGGAL/JAM: BAHASA UI + WILAYAH NEGARA WARUNG ----------
  function getWilayahNegaraWarung(kodeOverride){
    return negaraWarungAktif(kodeOverride);
  }
  function getLocaleTanggalBahasa(langOverride, kodeOverride){
    var b = '';
    try{ b = String(langOverride || getBahasa() || 'ms').trim().toLowerCase(); }catch(_){ b = 'ms'; }
    if(b !== 'id' && b !== 'en' && b !== 'ms') b = 'ms';
    var wilayah = getWilayahNegaraWarung(kodeOverride);
    if(!wilayah){
      wilayah = (b === 'id') ? 'ID' : 'MY';
    }
    return b + '-' + wilayah;
  }
  window.getLocaleTanggalBahasa = getLocaleTanggalBahasa;

  // ---------- LOCALE NEGARA WARUNG (UNTUK ANGKA & UANG) ----------
  function localeNegaraWarung(kodeOverride){
    var wilayah = getWilayahNegaraWarung(kodeOverride);
    if(wilayah === 'ID') return 'id-ID';
    if(wilayah === 'MY') return 'en-MY';
    return 'en-MY';
  }
  window.localeNegaraWarung = localeNegaraWarung;

  // ---------- FORMAT UANG PUSAT (PERBAIKAN 4G) ----------
  function _normalisasiTargetUang(override){
    var raw = String(override === undefined || override === null ? '' : override).trim();
    if(!raw){
      var negAktif = negaraWarungAktif();
      return { negara: negAktif, customSimbol: '' };
    }
    var up = raw.toUpperCase();
    if(up === 'ID' || up === 'IDR' || up === 'RP') return { negara: 'ID', customSimbol: '' };
    if(up === 'MY' || up === 'MYR' || up === 'RM') return { negara: 'MY', customSimbol: '' };
    if(up.indexOf('KM-') === 0 || up.indexOf('WARUNG') === 0 || up.indexOf('TOKO') === 0){
      return { negara: negaraWarungAktif(raw), customSimbol: '' };
    }
    try{
      if(localStorage.getItem('negara_' + up) || localStorage.getItem('mata_uang_simbol_' + up)){
        return { negara: negaraWarungAktif(up), customSimbol: '' };
      }
    }catch(_){}
    var mapSimbol = { SGD:'S$', BND:'B$', THB:'฿', VND:'₫', PHP:'₱', MMK:'K', KHR:'៛', LAK:'₭', JPY:'¥', KRW:'₩' };
    return { negara: '', customSimbol: mapSimbol[up] || raw };
  }
  function formatUang(nominal, negaraOverride, opts){
    var n = Number(nominal);
    if(!isFinite(n)) n = 0;
    var isNeg = n < 0;
    var abs = Math.abs(n);
    var isAdmin = !!(opts && opts.admin);
    var target = _normalisasiTargetUang(negaraOverride);
    var neg = target.negara;
    var simbol = '';
    var loc = 'en-MY';
    var des = 2;
    var sep = ' ';
    var val = abs;
    if(neg && NEGARA_CONFIG[neg]){
      var cfg = NEGARA_CONFIG[neg];
      simbol = cfg.simbol;
      loc = cfg.format_locale || (neg === 'ID' ? 'id-ID' : 'en-MY');
      sep = (cfg.format_space === false) ? '' : ' ';
      if(neg === 'ID'){
        des = 0;
        val = Math.round(abs);
      } else {
        val = Math.round(abs * 100) / 100;
        des = isAdmin ? (Number.isInteger(val) ? 0 : 2) : 2;
      }
    } else if(target.customSimbol){
      simbol = target.customSimbol;
      loc = localeNegaraWarung();
      var upCustom = String(negaraOverride || '').trim().toUpperCase();
      if(opts && opts.decimals !== undefined && isFinite(parseInt(opts.decimals, 10))){
        des = Math.max(0, parseInt(opts.decimals, 10));
      } else if(upCustom === 'JPY' || upCustom === 'VND' || upCustom === 'KRW' || simbol === '₫' || simbol === '₭' || simbol === '៛' || simbol === 'K'){
        des = 0;
      } else {
        des = isAdmin && Number.isInteger(abs) ? 0 : 2;
      }
      val = des === 0 ? Math.round(abs) : (Math.round(abs * 100) / 100);
    } else {
      simbol = getMataUangSimbol();
      loc = localeNegaraWarung();
      var senFallback = (opts && opts.decimals !== undefined) ? opts.decimals : getMataUangSen();
      des = parseInt(senFallback, 10);
      if(!isFinite(des) || des < 0) des = 0;
      if(simbol === 'Rp'){
        sep = '';
        des = 0;
        loc = 'id-ID';
        val = Math.round(abs);
      } else if(simbol === 'RM'){
        sep = ' ';
        loc = 'en-MY';
        val = Math.round(abs * 100) / 100;
        des = isAdmin ? (Number.isInteger(val) ? 0 : 2) : 2;
      } else {
        val = des === 0 ? Math.round(abs) : (Math.round(abs * 100) / 100);
      }
    }
    var sign = (isNeg && val !== 0) ? '-' : '';
    var txt = '';
    try{
      txt = new Intl.NumberFormat(loc, { minimumFractionDigits: des, maximumFractionDigits: des }).format(val);
    }catch(e){
      try{
        txt = val.toLocaleString(loc, { minimumFractionDigits: des, maximumFractionDigits: des });
      }catch(_){
        txt = des === 0 ? String(Math.round(val)) : val.toFixed(des);
      }
    }
    return sign + simbol + sep + txt;
  }
  function parseUangInput(raw, negaraOverride){
    if(raw === null || raw === undefined || raw === '') return 0;
    if(typeof raw === 'number') return isFinite(raw) ? raw : 0;
    var s = String(raw).trim().replace(/[^0-9.,-]/g, '');
    if(!s) return 0;
    var sign = s.charAt(0) === '-' ? -1 : 1;
    s = s.replace(/-/g, '');
    if(!s) return 0;
    var target = _normalisasiTargetUang(negaraOverride);
    var neg = target.negara;
    if(neg === 'ID'){
      var hasDot = s.indexOf('.') > -1;
      var hasComma = s.indexOf(',') > -1;
      if(hasDot && hasComma){
        if(s.lastIndexOf(',') > s.lastIndexOf('.')){
          s = s.replace(/\./g, '').replace(',', '.');
        } else {
          s = s.replace(/,/g, '');
        }
      } else if(hasDot){
        var dp = s.split('.');
        if(dp.length > 2){
          s = dp.join('');
        } else if(dp.length === 2 && dp[1].length === 3){
          s = dp[0] + dp[1];
        }
      } else if(hasComma){
        var cp = s.split(',');
        if(cp.length === 2 && cp[1].length <= 2){
          s = cp[0] + '.' + cp[1];
        } else {
          s = cp.join('');
        }
      }
    } else {
      if(s.indexOf(',') > -1 && s.indexOf('.') === -1){
        var p = s.split(',');
        if(p.length === 2 && p[1].length <= 2) s = p[0] + '.' + p[1];
        else s = s.replace(/,/g, '');
      } else {
        s = s.replace(/,/g, '');
      }
    }
    var n = parseFloat(s);
    return isNaN(n) ? 0 : (sign * n);
  }
  function UANG(nilai){
    return formatUang(nilai);
  }
  window.UANG = UANG;
  window.formatUang = formatUang;
  window.parseUangInput = parseUangInput;

  // ---------- TOMBOL BAHASA - CUMA 3 ----------
  function renderPilihBahasa(){
    var el = document.getElementById('pilihBahasa');
    if(!el) return;
    if(el.querySelector('select')) return;
    var b = getBahasa();
    var list = [{k:'ms', l:'Melayu'}, {k:'id', l:'Indonesia'}, {k:'en', l:'English'}];
    var html = '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">';
    list.forEach(function(x){
      html += '<button onclick="setBahasa(\'' + x.k + '\')" style="flex:1;min-width:70px;padding:8px;border-radius:8px;border:1px solid #e8e2d9;background:' + (b === x.k ? '#111;color:#fff' : '#fff') + ';font-weight:700;font-size:12px">' + x.l + '</button>';
    });
    html += '</div>';
    el.innerHTML = html;
  }
  window.renderPilihBahasa = renderPilihBahasa;
  saatDomSiap(function(){ kmBahasaReady.then(renderPilihBahasa); });

  // ---------- PILIH MATA UANG - RM / Rp / TULIS SENDIRI ----------
  function renderPilihMataUang(){
    var el = document.getElementById('pilihMataUang');
    if(!el) return;
    if(el.querySelector('input')) return;
    var s = getMataUangSimbol();
    var sen = getMataUangSen();
    var aktifRM = (s === 'RM') ? '#111;color:#fff' : '#fff';
    var aktifRp = (s === 'Rp') ? '#111;color:#fff' : '#fff';
    el.innerHTML = '<div style="display:flex;gap:8px">'
      + '<button onclick="pilihMataUangCepat(\'RM\',\'2\');location.reload()" style="flex:1;padding:11px;border-radius:8px;border:1px solid #e8e2d9;background:'+aktifRM+';font-weight:700">'+T('bos_uang_btn_rm','RM - Malaysia')+'</button>'
      + '<button onclick="pilihMataUangCepat(\'Rp\',\'0\');location.reload()" style="flex:1;padding:11px;border-radius:8px;border:1px solid #e8e2d9;background:'+aktifRp+';font-weight:700">'+T('bos_uang_btn_rp','Rp - Indonesia')+'</button></div>'
      + '<input id="mataUangSimbolOld" value="'+(s!=='RM'&&s!=='Rp'?s:'')+'" placeholder="'+T('mata_uang_simbol_ph','Tulis sendiri: S$ / B$ / dll')+'" style="width:100%;padding:10px;border-radius:8px;border:1px solid #e8e2d9;margin-top:8px">'
      + '<select id="mataUangSenOld" style="width:100%;padding:10px;border-radius:8px;border:1px solid #e8e2d9;margin-top:8px"><option value="2"'+(sen==='2'?' selected':'')+'>'+T('ada_sen','Ada sen (2 desimal)')+'</option><option value="0"'+(sen==='0'?' selected':'')+'>'+T('tidak_sen','Tidak ada sen (0 desimal)')+'</option></select>'
      + '<button onclick="window._kmKonfirmSimpanMataUangOld()" style="width:100%;padding:10px;border-radius:8px;background:#111;color:#fff;margin-top:8px;font-weight:700">'+T('simpan_mata_uang','Simpan Mata Uang Toko')+'</button>'
      + '<p style="font-size:12px;color:#6b6b6b">'+T('bos_uang_sekarang','Sekarang:')+' '+s+' - '+(sen==='2'?T('bos_uang_ada_sen','Ada sen'):T('bos_uang_tidak_sen','Tidak ada sen'))+'</p>';
  }
  window._kmKonfirmSimpanMataUangOld = function(){
    if(confirm(T('mata_uang_konfirm_simpan','Simpan mata uang toko?'))){
      if(confirm(T('mata_uang_konfirm_ok','Betul? Tekan OK sekali lagi.'))){
        setMataUangSendiri(document.getElementById('mataUangSimbolOld').value, document.getElementById('mataUangSenOld').value);
        location.reload();
      }
    }
  };
  window.renderPilihMataUang = renderPilihMataUang;
  saatDomSiap(function(){ kmBahasaReady.then(renderPilihMataUang); });

  // ---------- SYNC SETTINGS UMUM LINTAS PERANGKAT ----------
  async function simpanSettingServer(keyPrefix, dataObj, kodeOverride){
    window._kmLastSettingError = null;
    try{
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode || !keyPrefix) return false;
      var tok = window.kmGetShopToken ? window.kmGetShopToken(kode) : '';
      if(window.kmApiPost){
        await window.kmApiPost('/api/setting/set', { kode_warung: kode, keyPrefix: keyPrefix, data: dataObj }, { kode: kode, token: tok });
        return true;
      }
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var r = await fetch('/api/setting/set', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ kode_warung: kode, keyPrefix: keyPrefix, data: dataObj })
      });
      if(!r.ok){
        var errData = {};
        try{ errData = await r.json(); }catch(_){}
        window._kmLastSettingError = { status: r.status, code: errData && errData.code, error: errData && errData.error, data: errData };
        return false;
      }
      return true;
    }catch(e){
      var ed = (e && e.data) || {};
      window._kmLastSettingError = { status: (e && e.status) || 0, code: ed.code || (e && e.code) || '', error: ed.error || (e && e.message) || '', data: ed };
      return false;
    }
  }
  async function bacaSettingServer(keyPrefix, kodeOverride){
    try{
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode || !keyPrefix) return null;
      var isKatalog = !!window.KM_IS_KATALOG_PAGE;
      var tok = (!isKatalog && window.kmGetShopToken) ? window.kmGetShopToken(kode) : '';
      if(!tok && !isKatalog) return null;
      if(window.kmApiPost){
        var res = await window.kmApiPost('/api/setting/get', { kode_warung: kode, keyPrefix: keyPrefix, source: isKatalog ? 'katalog' : '' }, { kode: kode, token: tok, noAuth: isKatalog });
        return res.data !== undefined ? res.data : null;
      }
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var r = await fetch('/api/setting/get', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ kode_warung: kode, keyPrefix: keyPrefix, source: isKatalog ? 'katalog' : '' })
      });
      if(!r.ok) return null;
      var d = await r.json();
      return d && d.data !== undefined ? d.data : null;
    }catch(e){}
    return null;
  }
  window.simpanSettingServer = simpanSettingServer;
  window.bacaSettingServer = bacaSettingServer;

  // ---------- SYNC MATA UANG LINTAS PERANGKAT ----------
  async function simpanMataUangKeServer(simbol, sen){
    var ok = await simpanSettingServer('mata_uang', { simbol: simbol, sen: sen });
    if(!ok && window._kmLastSettingError && (window._kmLastSettingError.status === 409 || window._kmLastSettingError.code === 'CURRENCY_LOCKED')){
      var err = new Error(window._kmLastSettingError.error || 'CURRENCY_LOCKED');
      err.status = window._kmLastSettingError.status;
      err.code = window._kmLastSettingError.code || 'CURRENCY_LOCKED';
      err.data = window._kmLastSettingError.data || {};
      throw err;
    }
    return ok;
  }
  async function syncMataUangDariServer(kodeOverride){
    var parsed = await bacaSettingServer('mata_uang', kodeOverride);
    if(parsed && parsed.simbol){
      setMataUangSendiri(parsed.simbol, parsed.sen || '2', kodeOverride);
      return parsed;
    }
    return null;
  }
  window.simpanMataUangKeServer = simpanMataUangKeServer;
  window.syncMataUangDariServer = syncMataUangDariServer;

  // ---------- SYNC TIMEZONE WARUNG LINTAS PERANGKAT ----------
  function normTz(tz){
    if(typeof window.normalizeTimezoneWarung === 'function') return window.normalizeTimezoneWarung(tz);
    var t = String(tz || '').trim();
    if(t === 'Asia/Singapura') t = 'Asia/Singapore';
    if(!t) return 'Asia/Kuala_Lumpur';
    try{
      new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
      return t;
    }catch(_){
      return 'Asia/Kuala_Lumpur';
    }
  }
  async function simpanTimezoneKeServer(tz, kodeOverride){
    var cleanTz = normTz(tz);
    if(typeof window.setTimezoneWarung === 'function'){
      window.setTimezoneWarung(cleanTz, kodeOverride);
    }else{
      try{
        var k = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
        if(k) localStorage.setItem('km_tz_' + k, cleanTz);
        else localStorage.setItem('km_tz_warung', cleanTz);
      }catch(_){}
    }
    return await simpanSettingServer('tz', { tz: cleanTz }, kodeOverride);
  }
  async function syncTimezoneDariServer(kodeOverride){
    var parsed = await bacaSettingServer('tz', kodeOverride);
    if(parsed && parsed.tz){
      var cleanTz = normTz(parsed.tz);
      if(typeof window.setTimezoneWarung === 'function') window.setTimezoneWarung(cleanTz, kodeOverride);
      else{
        try{
          var k = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
          if(k) localStorage.setItem('km_tz_' + k, cleanTz);
          else localStorage.setItem('km_tz_warung', cleanTz);
        }catch(_){}
      }
      return cleanTz;
    }
    if(typeof window.getTimezoneWarung === 'function') return window.getTimezoneWarung(kodeOverride);
    try{
      var kf = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(kf){
        var rawNeg = localStorage.getItem('negara_' + kf);
        if(parseNegaraWarungRaw(rawNeg) === 'ID') return 'Asia/Jakarta';
      }
    }catch(_){}
    return 'Asia/Kuala_Lumpur';
  }
  window.simpanTimezoneKeServer = simpanTimezoneKeServer;
  window.syncTimezoneDariServer = syncTimezoneDariServer;

  // ---------- PAJAK (PAJAK RESTORAN INDONESIA / SST MALAYSIA) & SERVICE CHARGE ----------
  function getPajakConfig(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var def = { mode: 'auto', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' };
    try{
      var raw = kode
        ? (localStorage.getItem('km_pajak_' + kode) || '')
        : (localStorage.getItem('km_pajak') || '');
      if(raw){
        var p = JSON.parse(raw);
        return {
          mode: p.mode || 'auto',
          pajakPersen: Math.max(0, Math.min(100, Number(p.pajakPersen) || 0)),
          servicePersen: Math.max(0, Math.min(100, Number(p.servicePersen) || 0)),
          termasukPajak: !!p.termasukPajak,
          serviceHanyaDineIn: !!p.serviceHanyaDineIn,
          labelCustom: String(p.labelCustom || '').trim()
        };
      }
    }catch(e){}
    return def;
  }
  function setPajakConfig(cfg, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = {
      mode: (cfg && cfg.mode) || 'auto',
      pajakPersen: Math.max(0, Math.min(100, Number(cfg && cfg.pajakPersen) || 0)),
      servicePersen: Math.max(0, Math.min(100, Number(cfg && cfg.servicePersen) || 0)),
      termasukPajak: !!(cfg && cfg.termasukPajak),
      serviceHanyaDineIn: !!(cfg && cfg.serviceHanyaDineIn),
      labelCustom: String((cfg && cfg.labelCustom) || '').trim()
    };
    try{
      if(kode) localStorage.setItem('km_pajak_' + kode, JSON.stringify(clean));
      else localStorage.setItem('km_pajak', JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  async function simpanPajakKeServer(cfg, kodeOverride){
    var clean = setPajakConfig(cfg, kodeOverride);
    return await simpanSettingServer('pajak', clean, kodeOverride);
  }
  async function syncPajakDariServer(kodeOverride){
    var parsed = await bacaSettingServer('pajak', kodeOverride);
    if(parsed && typeof parsed === 'object'){
      return setPajakConfig(parsed, kodeOverride);
    }
    return getPajakConfig(kodeOverride);
  }
  function getLabelPajak(cfg, kodeOverride){
    var c = cfg || getPajakConfig(kodeOverride);
    if(c.mode === 'id') return 'Pajak Restoran';
    if(c.mode === 'ms') return 'SST';
    if(c.mode === 'custom' && c.labelCustom) return c.labelCustom;
    var neg = negaraWarungAktif(kodeOverride);
    if(neg === 'ID') return 'Pajak Restoran';
    if(neg === 'MY') return 'SST';
    var sim = getMataUangSimbol(kodeOverride);
    if(sim === 'Rp') return 'Pajak Restoran';
    if(sim === 'RM') return 'SST';
    var b = getBahasa();
    if(b === 'id') return 'Pajak Restoran';
    if(b === 'ms') return 'SST';
    return 'Tax';
  }
  function hitungPajakDanService(subtotalSetelahDiskon, cfg, tipeOrder){
    var c = cfg || getPajakConfig();
    var sub = Math.max(0, Number(subtotalSetelahDiskon) || 0);
    var svcPct = Math.max(0, Number(c.servicePersen) || 0);
    if(c.serviceHanyaDineIn && tipeOrder === 'takeaway') svcPct = 0;
    var taxPct = Math.max(0, Number(c.pajakPersen) || 0);
    var label = getLabelPajak(c);
    var serviceNilai = Math.round(sub * (svcPct / 100) * 100) / 100;
    var pajakNilai = 0;
    var totalAkhir = sub + serviceNilai;
    if(taxPct > 0){
      if(c.termasukPajak){
        pajakNilai = Math.round((totalAkhir - (totalAkhir / (1 + taxPct / 100))) * 100) / 100;
      } else {
        pajakNilai = Math.round(totalAkhir * (taxPct / 100) * 100) / 100;
        totalAkhir = Math.round((totalAkhir + pajakNilai) * 100) / 100;
      }
    } else {
      totalAkhir = Math.round(totalAkhir * 100) / 100;
    }
    return {
      servicePersen: svcPct,
      serviceNilai: serviceNilai,
      pajakPersen: taxPct,
      pajakLabel: label,
      pajakNilai: pajakNilai,
      termasukPajak: !!c.termasukPajak,
      totalAkhir: totalAkhir
    };
  }
  window.getPajakConfig = getPajakConfig;
  window.setPajakConfig = setPajakConfig;
  window.simpanPajakKeServer = simpanPajakKeServer;
  window.syncPajakDariServer = syncPajakDariServer;
  window.getLabelPajak = getLabelPajak;
  window.hitungPajakDanService = hitungPajakDanService;

  // ---------- VARIAN / TOPPING MENU & QUICK NOTES ----------
  function parseMenuVarianString(str){
    var out = [];
    String(str || '').split(',').forEach(function(part){
      var s = part.trim();
      if(!s) return;
      var idx = s.lastIndexOf(':');
      var nama = s;
      var tambah = 0;
      if(idx > 0){
        nama = s.slice(0, idx).trim();
        var num = parseFloat(s.slice(idx + 1).replace(/[^0-9.-]/g, ''));
        if(!isNaN(num)) tambah = Math.max(0, Math.round(num * 100) / 100);
      }
      if(nama) out.push({ nama: nama.slice(0, 40), tambah: tambah });
    });
    return out;
  }
  function formatMenuVarianString(arr){
    if(!Array.isArray(arr) || !arr.length) return '';
    return arr.map(function(v){
      return v.nama + (v.tambah > 0 ? ':+' + v.tambah : ':0');
    }).join(', ');
  }
  function getMenuVarianMap(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    try{
      var raw = (kode && localStorage.getItem('km_menu_opsi_' + kode)) || '{}';
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : {};
    }catch(e){ return {}; }
  }
  function setMenuVarianMap(mapObj, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = (mapObj && typeof mapObj === 'object') ? mapObj : {};
    try{
      if(kode) localStorage.setItem('km_menu_opsi_' + kode, JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  async function simpanMenuVarianKeServer(mapObj, kodeOverride){
    var clean = setMenuVarianMap(mapObj, kodeOverride);
    return await simpanSettingServer('menu_opsi', clean, kodeOverride);
  }
  async function syncMenuVarianDariServer(kodeOverride){
    var parsed = await bacaSettingServer('menu_opsi', kodeOverride);
    if(parsed && typeof parsed === 'object'){
      return setMenuVarianMap(parsed, kodeOverride);
    }
    return getMenuVarianMap(kodeOverride);
  }
  function makeVarianId(){
    return 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }
  function normalisasiVarianList(raw){
    if(typeof raw === 'string') return parseMenuVarianString(raw).map(function(v){
      return { id: makeVarianId(), nama: v.nama, tambah: v.tambah };
    });
    if(!Array.isArray(raw)) return [];
    return raw.map(function(v){
      if(!v || typeof v !== 'object') return null;
      var nama = String(v.nama || '').trim().slice(0, 40);
      if(!nama) return null;
      var num = Number(v.tambah);
      var tambah = Number.isFinite(num) ? Math.max(0, Math.round(num * 100) / 100) : 0;
      var id = String(v.id || '').trim().slice(0, 48) || makeVarianId();
      var item = { id: id, nama: nama, tambah: tambah };
      var asalTipe = String(v.asal_tipe || '').trim().toLowerCase();
      if(asalTipe === 'tambah_bahan' || asalTipe === 'naik_porsi'){
        item.asal_tipe = asalTipe;
      }
      if(Array.isArray(v.bahan_list) && v.bahan_list.length){
        var bClean = v.bahan_list.map(function(b){
          if(!b || typeof b !== 'object') return null;
          var bNama = String(b.nama || '').trim().slice(0, 120);
          if(!bNama) return null;
          var bQty = Number(b.qty);
          var bSat = String(b.satuan || '').trim().slice(0, 30);
          var bObj = {
            nama: bNama,
            qty: Number.isFinite(bQty) && bQty > 0 ? Math.round(bQty * 1e6) / 1e6 : 1,
            satuan: bSat,
          };
          if(b.bahan_id) bObj.bahan_id = String(b.bahan_id).trim().slice(0, 64);
          return bObj;
        }).filter(Boolean);
        if(bClean.length) item.bahan_list = bClean;
      }
      return item;
    }).filter(Boolean);
  }
  function getMenuVarianList(menuId, kodeOverride){
    var key = String(menuId || '').trim();
    if(!key) return [];
    var map = getMenuVarianMap(kodeOverride);
    if(!Object.prototype.hasOwnProperty.call(map, key)) return [];
    return normalisasiVarianList(map[key]);
  }
  function getQuickNotes(){
    var b = getBahasa();
    if(b === 'ms') return ['Pedas', 'Kurang Pedas', 'Kurang Manis', 'Tanpa Ais', 'Panas', 'Asing Sos'];
    if(b === 'en') return ['Spicy', 'Not Spicy', 'Less Sugar', 'No Ice', 'Hot', 'Sauce Aside'];
    return ['Pedas', 'Tidak Pedas', 'Kurang Manis', 'Tanpa Es', 'Panas', 'Pisah Sambal'];
  }
  function normNamaVarian(s){
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function _escapeRegexVarian(s){
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function _isNegatedBeforeMatch(catatanLower, matchStart){
    var before = String(catatanLower || '').slice(0, matchStart).replace(/[\s:;,.\-–—/+]+$/g, '').trim();
    if(!before) return false;
    var negPhrases = [
      'jangan tambah', 'tidak tambah', 'tak tambah', 'tanpa tambah',
      'jangan pakai', 'tidak pakai', 'tak pakai', 'tanpa pakai',
      'tak mahu', 'tak nak', 'tidak mahu', 'tidak mau', 'jangan kasih',
      'do not add', 'dont add', "don't add", 'no extra', 'without extra',
      'jangan', 'tanpa', 'tidak', 'tak', 'no', 'without', 'skip', 'kurang', 'tiada', 'bukan', 'ga', 'gak', 'nggak', 'ngga'
    ];
    for(var i = 0; i < negPhrases.length; i++){
      var np = negPhrases[i];
      if(before === np) return true;
      if(before.length > np.length && before.slice(-(np.length + 1)) === (' ' + np)) return true;
      var reSep = new RegExp('(?:^|[\\s,;:.()\\/+\\-])' + _escapeRegexVarian(np) + '$');
      if(reSep.test(before)) return true;
    }
    return false;
  }
  function cariVarianDiCatatan(catatan, varsList, alreadySelectedNames){
    var raw = String(catatan || '').trim();
    if(!raw || !Array.isArray(varsList) || !varsList.length) return [];
    var normText = raw.toLowerCase();
    var selectedSet = {};
    if(Array.isArray(alreadySelectedNames)){
      alreadySelectedNames.forEach(function(n){
        var k = normNamaVarian(n);
        if(k) selectedSet[k] = true;
      });
    }else if(typeof alreadySelectedNames === 'string' && alreadySelectedNames.trim()){
      alreadySelectedNames.split(',').forEach(function(n){
        var k = normNamaVarian(n);
        if(k) selectedSet[k] = true;
      });
    }
    var found = [];
    for(var i = 0; i < varsList.length; i++){
      var v = varsList[i];
      if(!v || !v.nama) continue;
      var vNorm = normNamaVarian(v.nama);
      if(!vNorm || selectedSet[vNorm]) continue;
      var parts = vNorm.split(' ').map(_escapeRegexVarian);
      var re = new RegExp('(^|[\\s,.;:/()+\\-])(' + parts.join('\\s+') + ')(?=$|[\\s,.;:/()+\\-])', 'gi');
      var m;
      var matchedPositive = '';
      while((m = re.exec(normText)) !== null){
        var prefixLen = m[1] ? m[1].length : 0;
        var startIdx = m.index + prefixLen;
        if(!_isNegatedBeforeMatch(normText, startIdx)){
          matchedPositive = raw.slice(startIdx, startIdx + m[2].length);
          break;
        }
      }
      if(matchedPositive){
        found.push({
          index: i,
          id: v.id || '',
          nama: String(v.nama),
          tambah: Number(v.tambah) || 0,
          matchedText: matchedPositive
        });
      }
    }
    return found;
  }
  function hapusNamaVarianDariCatatan(catatan, matchedNames){
    var text = String(catatan || '');
    if(!text.trim() || !Array.isArray(matchedNames) || !matchedNames.length) return text.trim();
    matchedNames.forEach(function(nm){
      var vNorm = normNamaVarian(nm);
      if(!vNorm) return;
      var parts = vNorm.split(' ').map(_escapeRegexVarian);
      var re = new RegExp('(^|[\\s,.;:/()+\\-])(' + parts.join('\\s+') + ')(?=$|[\\s,.;:/()+\\-])', 'gi');
      text = text.replace(re, function(full, lead){
        return lead || '';
      });
    });
    text = text
      .replace(/\s*,\s*,+/g, ', ')
      .replace(/^[\s,.;:/+\-]+|[\s,.;:/+\-]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+,/g, ',')
      .trim();
    return text;
  }
  window.parseMenuVarianString = parseMenuVarianString;
  window.formatMenuVarianString = formatMenuVarianString;
  window.getMenuVarianMap = getMenuVarianMap;
  window.setMenuVarianMap = setMenuVarianMap;
  window.simpanMenuVarianKeServer = simpanMenuVarianKeServer;
  window.syncMenuVarianDariServer = syncMenuVarianDariServer;
  window.getMenuVarianList = getMenuVarianList;
  window.makeVarianId = makeVarianId;
  window.getQuickNotes = getQuickNotes;
  window.normNamaVarian = normNamaVarian;
  window.cariVarianDiCatatan = cariVarianDiCatatan;
  window.hapusNamaVarianDariCatatan = hapusNamaVarianDariCatatan;

  // ---------- ORDER METADATA (CATATAN / VARIAN / TIPE / SOURCE / PAYMENT CLAIM / GRUP NOTA) ----------
  function parseOrderMeta(rawItems){
    if(!rawItems) return {};
    if(typeof rawItems === 'object'){
      var objCopy = Object.assign({}, rawItems);
      if(objCopy.g !== undefined && objCopy.g !== null) objCopy.g = String(objCopy.g).trim().slice(0, 40);
      if(objCopy.hp !== undefined && objCopy.hp !== null) objCopy.hp = String(objCopy.hp).replace(/\D+/g, '').slice(0, 16);
      return objCopy;
    }
    try{
      var p = JSON.parse(String(rawItems));
      if(p && typeof p === 'object'){
        if(p.g !== undefined && p.g !== null) p.g = String(p.g).trim().slice(0, 40);
        if(p.hp !== undefined && p.hp !== null) p.hp = String(p.hp).replace(/\D+/g, '').slice(0, 16);
        return p;
      }
    }catch(e){}
    return { c: String(rawItems) };
  }
  function buildOrderMeta(obj){
    try{
      var out = {};
      if(obj && obj.c) out.c = String(obj.c).trim().slice(0, 120);
      if(obj && obj.v) out.v = String(obj.v).trim().slice(0, 50);
      if(obj && obj.tip) out.tip = obj.tip === 'takeaway' ? 'takeaway' : 'dine';
      if(obj && obj.src) out.src = String(obj.src).slice(0, 20);
      if(obj && obj.pay) out.pay = String(obj.pay).slice(0, 30);
      if(obj && obj.tax) out.tax = obj.tax;
      if(obj && obj.g) out.g = String(obj.g).trim().slice(0, 40);
      if(obj && obj.hp){
        var hpDigits = String(obj.hp).replace(/\D+/g, '').slice(0, 16);
        if(hpDigits.length >= 7) out.hp = hpDigits;
      }
      if(!Object.keys(out).length) return '';
      return JSON.stringify(out);
    }catch(e){ return ''; }
  }
  function buatNotaGrupId(){
    var ts = Date.now().toString(36).toUpperCase();
    var rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
    return ('N-' + ts + '-' + rnd).replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  }
  window.parseOrderMeta = parseOrderMeta;
  window.buildOrderMeta = buildOrderMeta;
  window.buatNotaGrupId = buatNotaGrupId;

  // ---------- ALASAN BATAL ORDER (SHARED) ----------
  var ALASAN_BATAL_LIST = [
    'Salah pesan',
    'Pelanggan batal',
    'Bahan habis',
    'Salah input',
    'Lainnya'
  ];
  window.ALASAN_BATAL_LIST = ALASAN_BATAL_LIST;

  function pilihAlasanBatal(opts){
    opts = opts || {};
    return new Promise(function(resolve){
      if(typeof document === 'undefined' || !document.body){
        resolve(null);
        return;
      }
      var existing = document.getElementById('modalAlasanBatal');
      if(existing && existing.parentNode) existing.parentNode.removeChild(existing);

      var overlay = document.createElement('div');
      overlay.id = 'modalAlasanBatal';
      overlay.className = 'modal open';
      overlay.style.zIndex = '120';

      var box = document.createElement('div');
      box.className = 'modal-box';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');

      var title = document.createElement('h2');
      title.style.margin = '0 0 6px';
      title.textContent = opts.judul || TT('pilih_alasan_batal', 'Alasan Pembatalan');
      box.appendChild(title);

      if(opts.deskripsi){
        var desc = document.createElement('p');
        desc.className = 'muted';
        desc.style.margin = '0 0 12px';
        desc.style.fontSize = '13px';
        desc.textContent = String(opts.deskripsi);
        box.appendChild(desc);
      }

      var listWrap = document.createElement('div');
      listWrap.style.display = 'flex';
      listWrap.style.flexDirection = 'column';
      listWrap.style.gap = '8px';

      var selected = '';
      var optionBtns = [];

      var lainWrap = document.createElement('div');
      lainWrap.style.marginTop = '10px';
      lainWrap.style.display = 'none';

      var lainLabel = document.createElement('label');
      lainLabel.setAttribute('for', 'inputAlasanBatalLain');
      lainLabel.textContent = TT('alasan_batal_lain_label', 'Tulis alasan pembatalan');
      lainLabel.style.display = 'block';
      lainLabel.style.marginBottom = '4px';
      lainLabel.style.fontSize = '13px';

      var lainInput = document.createElement('input');
      lainInput.id = 'inputAlasanBatalLain';
      lainInput.type = 'text';
      lainInput.maxLength = 140;
      lainInput.placeholder = TT('alasan_batal_lain_ph', 'Contoh: Tamu pindah ruangan / pesanan dobel');
      lainInput.style.width = '100%';
      lainWrap.appendChild(lainLabel);
      lainWrap.appendChild(lainInput);

      var errEl = document.createElement('p');
      errEl.id = 'errAlasanBatal';
      errEl.className = 'text-danger';
      errEl.style.margin = '8px 0 0';
      errEl.style.fontSize = '12.5px';
      errEl.style.display = 'none';

      function updateBtnStyles(){
        optionBtns.forEach(function(item){
          var active = item.value === selected;
          item.btn.className = active ? 'btn-primary' : 'btn-ghost';
          item.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        lainWrap.style.display = selected === 'Lainnya' ? 'block' : 'none';
        if(selected === 'Lainnya'){
          try{ lainInput.focus(); }catch(_){}
        }
        errEl.style.display = 'none';
        errEl.textContent = '';
      }

      ALASAN_BATAL_LIST.forEach(function(alasan){
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-ghost';
        btn.style.width = '100%';
        btn.style.textAlign = 'left';
        btn.style.justifyContent = 'flex-start';
        btn.textContent = alasan;
        btn.addEventListener('click', function(){
          selected = alasan;
          updateBtnStyles();
        });
        optionBtns.push({ value: alasan, btn: btn });
        listWrap.appendChild(btn);
      });

      box.appendChild(listWrap);
      box.appendChild(lainWrap);
      box.appendChild(errEl);

      var actRow = document.createElement('div');
      actRow.className = 'row';
      actRow.style.gap = '8px';
      actRow.style.marginTop = '14px';

      var btnTutup = document.createElement('button');
      btnTutup.type = 'button';
      btnTutup.className = 'btn-ghost';
      btnTutup.style.flex = '1';
      btnTutup.textContent = TT('tutup', 'Tutup');

      var btnOk = document.createElement('button');
      btnOk.type = 'button';
      btnOk.className = 'btn-danger';
      btnOk.style.flex = '1';
      btnOk.textContent = opts.tombolOk || TT('konfirmasi_batal', 'Konfirmasi Batal');

      actRow.appendChild(btnTutup);
      actRow.appendChild(btnOk);
      box.appendChild(actRow);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

      var settled = false;
      function cleanup(val){
        if(settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve(val);
      }
      function submit(){
        if(!selected){
          errEl.textContent = TT('alasan_batal_wajib', 'Pilih alasan batal dulu.');
          errEl.style.display = 'block';
          return;
        }
        if(selected === 'Lainnya'){
          var ket = String(lainInput.value || '').trim().replace(/\s+/g, ' ');
          if(!ket){
            errEl.textContent = TT('alasan_batal_lain_wajib', 'Tuliskan keterangan untuk alasan "Lainnya".');
            errEl.style.display = 'block';
            try{ lainInput.focus(); }catch(_){}
            return;
          }
          cleanup(('Lainnya: ' + ket).slice(0, 160));
          return;
        }
        cleanup(selected);
      }
      function onKey(ev){
        if(ev.key === 'Escape') cleanup(null);
        else if(ev.key === 'Enter' && selected === 'Lainnya' && document.activeElement === lainInput){
          ev.preventDefault();
          submit();
        }
      }
      btnTutup.addEventListener('click', function(){ cleanup(null); });
      btnOk.addEventListener('click', submit);
      overlay.addEventListener('click', function(ev){
        if(ev.target === overlay) cleanup(null);
      });
      document.addEventListener('keydown', onKey);
    });
  }
  window.pilihAlasanBatal = pilihAlasanBatal;

  // ---------- AUDIO BEEP NOTIFIKASI ----------
  function playNotifBeep(freq){
    try{
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if(!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq || 880;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    }catch(e){}
  }
  window.playNotifBeep = playNotifBeep;

  // ---------- MODE HEMAT WRITES (DATABASE) ----------
  function getHematWritesConfig(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    try{
      var raw = (kode && localStorage.getItem('km_hemat_writes_' + kode)) || localStorage.getItem('km_hemat_writes') || '';
      if(raw){
        var p = JSON.parse(raw);
        if(p && typeof p === 'object' && p.aktif !== undefined){
          return { aktif: !!p.aktif };
        }
      }
    }catch(e){}
    return { aktif: true };
  }
  function setHematWritesConfig(aktif, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = { aktif: !!aktif };
    try{
      if(kode) localStorage.setItem('km_hemat_writes_' + kode, JSON.stringify(clean));
      localStorage.setItem('km_hemat_writes', JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  function isHematWritesAktif(kodeOverride){
    return !!getHematWritesConfig(kodeOverride).aktif;
  }
  async function simpanHematWritesKeServer(aktif, kodeOverride){
    var clean = setHematWritesConfig(aktif, kodeOverride);
    return await simpanSettingServer('hemat_writes', clean, kodeOverride);
  }
  async function syncHematWritesDariServer(kodeOverride){
    var parsed = await bacaSettingServer('hemat_writes', kodeOverride);
    if(parsed && typeof parsed === 'object' && parsed.aktif !== undefined){
      return setHematWritesConfig(!!parsed.aktif, kodeOverride);
    }
    return getHematWritesConfig(kodeOverride);
  }
  window.getHematWritesConfig = getHematWritesConfig;
  window.setHematWritesConfig = setHematWritesConfig;
  window.isHematWritesAktif = isHematWritesAktif;
  window.simpanHematWritesKeServer = simpanHematWritesKeServer;
  window.syncHematWritesDariServer = syncHematWritesDariServer;

  // ---------- PESAN ERROR RAMAH (TUTUP KEBOCORAN TEKNIS) ----------
  var _KM_ERROR_RAMAH = {
    ms: 'Perkhidmatan sedang mengalami gangguan, sila cuba lagi sebentar.',
    id: 'Layanan sedang gangguan, coba lagi sebentar.',
    en: 'Service is temporarily unavailable, please try again shortly.'
  };
  var _KM_ERROR_TEKNIS_RE = /(database|d1\b|sqlite|admin_kv|kedai_room|backup_bucket|assets belum|belum di-?bind|resend_api_key|openrouter|model_flash|model_max|syntaxerror|typeerror|referenceerror|rangeerror|no such table|no such column|ai_gagal|ai_tidak_tersedia|evaluasi_gagal|cannot read propert|undefined is not|not found:\s*\/|via resend|http\s*5\d\d|failed to fetch|networkerror|load failed|unexpected token|json\.parse|econnrefused|etimedout|stack trace)/i;
  function kmPesanRamahError(rawMsg, fallbackMsg){
    var b = 'ms';
    try{ b = getBahasa(); }catch(_){}
    var defaultFriendly = _KM_ERROR_RAMAH[b] || _KM_ERROR_RAMAH.ms;
    var s = String(rawMsg || '').trim();
    if(!s) return fallbackMsg && !_KM_ERROR_TEKNIS_RE.test(String(fallbackMsg)) ? String(fallbackMsg) : defaultFriendly;
    if(_KM_ERROR_TEKNIS_RE.test(s)) return defaultFriendly;
    return s;
  }
  window.kmPesanRamahError = kmPesanRamahError;
})();
