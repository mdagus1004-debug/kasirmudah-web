// panduan-peran.js - Panduan 1 halaman (3 langkah + tombol asli berkedip) untuk Kasir, Pelayan, Dapur, dan Bos
// Tanpa gambar foto, 1 desain seragam untuk semua peran, wajib 3 bahasa (ID, MS, EN).
(function(){
  'use strict';

  var ROLE_CONFIGS = {
    kasir: {
      contentId: 'kasirContent',
      titleKey: 'pp_kasir_judul',
      titleFb: 'Cara Pakai Kasir',
      steps: [
        {
          titleKey: 'pp_kasir_s1_judul',
          titleFb: 'Langkah 1: Tekan Menu',
          descKey: 'pp_kasir_s1_desc',
          descFb: 'Tekan tab Pesanan atau tombol Menu yang berkedip kuning untuk mulai memilih makanan.',
          selectors: [
            '#listMenuKasirOrder button',
            '#listMenuKasirOrder .menu-btn',
            '#tabKasirOrder',
            '#navBotKasirOrder',
            '#navSideKasirOrder',
            '#listMenuKasirOrder'
          ]
        },
        {
          titleKey: 'pp_kasir_s2_judul',
          titleFb: 'Langkah 2: Tekan Bayar',
          descKey: 'pp_kasir_s2_desc',
          descFb: 'Tekan tombol Bayar Meja atau Lunas yang berkedip kuning saat pelanggan membayar.',
          selectors: [
            'button[id^="btnLunas_"]',
            '#btnKasirStickyLunas',
            '#tabKasirBayar',
            '#navBotKasirBayar',
            '#navSideKasirBayar'
          ]
        },
        {
          titleKey: 'pp_kasir_s3_judul',
          titleFb: 'Langkah 3: Tekan Tutup Shift',
          descKey: 'pp_kasir_s3_desc',
          descFb: 'Tekan tombol Shift yang berkedip kuning di akhir kerja untuk menghitung uang laci.',
          selectors: [
            '#btnMenuKasirTop',
            'nav.pos-bottom-bar button[onclick*="shift"]',
            'aside.pos-sidebar button[onclick*="shift"]',
            '#kasirShiftSection button[onclick*="toggleShiftCard"]'
          ]
        }
      ]
    },
    pelayan: {
      contentId: 'pelayanContent',
      titleKey: 'pp_pelayan_judul',
      titleFb: 'Cara Pakai Pelayan',
      steps: [
        {
          titleKey: 'pp_pelayan_s1_judul',
          titleFb: 'Langkah 1: Pilih Meja',
          descKey: 'pp_pelayan_s1_desc',
          descFb: 'Tekan tombol meja yang berkedip kuning sesuai tempat duduk tamu.',
          selectors: [
            '#pelayanSetupSummaryBar button[onclick*="meja"]',
            '#listMejaBtn button',
            '#listMejaBtn'
          ]
        },
        {
          titleKey: 'pp_pelayan_s2_judul',
          titleFb: 'Langkah 2: Buat Pesanan',
          descKey: 'pp_pelayan_s2_desc',
          descFb: 'Tekan tombol menu yang berkedip kuning untuk memasukkan pesanan tamu ke keranjang.',
          selectors: [
            '#listMenuPelayan button',
            '#listMenuPelayan .menu-card',
            '#tabPelayanMenu',
            '#navBotPelayanMenu',
            '#listMenuPelayan'
          ]
        },
        {
          titleKey: 'pp_pelayan_s3_judul',
          titleFb: 'Langkah 3: Kirim ke Dapur',
          descKey: 'pp_pelayan_s3_desc',
          descFb: 'Tekan tombol Kirim ke Dapur yang berkedip kuning agar dapur langsung mulai memasak.',
          selectors: [
            '#btnKirimOrder',
            '#btnPelayanStickyKirim',
            '#navBotPelayanCart'
          ]
        }
      ]
    },
    dapur: {
      contentId: 'dapurContent',
      titleKey: 'pp_dapur_judul',
      titleFb: 'Cara Pakai Dapur',
      steps: [
        {
          titleKey: 'pp_dapur_s1_judul',
          titleFb: 'Langkah 1: Lihat Pesanan Baru',
          descKey: 'pp_dapur_s1_desc',
          descFb: 'Tekan atau periksa kartu pesanan baru yang berkedip kuning di layar dapur.',
          selectors: [
            '.kds-ticket:not(.is-masak):not(.is-batal)',
            '.kds-ticket',
            '#listDapurBtn button',
            '#orderDapur'
          ]
        },
        {
          titleKey: 'pp_dapur_s2_judul',
          titleFb: 'Langkah 2: Tekan Mulai Masak',
          descKey: 'pp_dapur_s2_desc',
          descFb: 'Tekan tombol Masak yang berkedip kuning saat pesanan mulai dikerjakan.',
          selectors: [
            '.kds-actions button.btn-orange',
            '.kds-actions button[onclick*="mulaiMasakDapur"]',
            '#orderDapur'
          ]
        },
        {
          titleKey: 'pp_dapur_s3_judul',
          titleFb: 'Langkah 3: Tekan Sudah Siap',
          descKey: 'pp_dapur_s3_desc',
          descFb: 'Tekan tombol Masak Selesai yang berkedip kuning saat makanan siap diantar.',
          selectors: [
            '.kds-actions button.btn-primary',
            '.kds-actions button[onclick*="selesaiDapur"]',
            '#orderDapur'
          ]
        }
      ]
    },
    bos: {
      contentId: 'bosContent',
      titleKey: 'pp_bos_judul',
      titleFb: 'Cara Pakai Pemilik',
      steps: [
        {
          titleKey: 'pp_bos_s1_judul',
          titleFb: 'Langkah 1: Lihat Laporan',
          descKey: 'pp_bos_s1_desc',
          descFb: 'Tekan tombol Laporan yang berkedip kuning untuk melihat omset dan pesanan.',
          selectors: [
            '#dashTabBtnLaporan',
            '#bosHubDashboard button[onclick*="\'laporan\'"]',
            '#sideDashboard',
            '#barDashboard'
          ]
        },
        {
          titleKey: 'pp_bos_s2_judul',
          titleFb: 'Langkah 2: Cek Stok',
          descKey: 'pp_bos_s2_desc',
          descFb: 'Tekan tombol Stok yang berkedip kuning untuk memantau bahan dan porsi.',
          selectors: [
            '#sideStok',
            '#barStok'
          ]
        },
        {
          titleKey: 'pp_bos_s3_judul',
          titleFb: 'Langkah 3: Tambah Staf',
          descKey: 'pp_bos_s3_desc',
          descFb: 'Tekan tombol yang berkedip kuning untuk membuka bagian Kelola Menu lalu tambah staf dan PIN.',
          selectors: [
            '#btnTambahStaf',
            '#rakitStafCard',
            '#sideRakit',
            '#barRakit'
          ]
        }
      ]
    }
  };

  var _role = '';
  var _isOpen = false;
  var _stepIdx = 0; // 0, 1, 2, 3 (3 = selesai)
  var _activeTarget = null;
  var _watchTimer = null;
  var _bootTimer = null;
  var _autoChecked = false;
  var _clickBound = false;

  function _t(key, fb, vars){
    var txt = fb || key;
    try{
      if(typeof window.T === 'function'){
        var v = window.T(key);
        if(v && v !== key) txt = v;
      }else if(typeof TT === 'function'){
        var v2 = TT(key, fb);
        if(v2 && v2 !== key) txt = v2;
      }
    }catch(_){}
    if(vars && typeof vars === 'object'){
      Object.keys(vars).forEach(function(k){
        txt = txt.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
      });
    }
    return txt;
  }

  function _kode(){
    try{
      if(typeof window.getKodeWarung === 'function'){
        var k = window.getKodeWarung();
        if(k) return String(k).trim().toUpperCase();
      }
    }catch(_){}
    try{
      if(typeof KODE !== 'undefined' && KODE) return String(KODE).trim().toUpperCase();
    }catch(_){}
    return '';
  }

  function _storageKey(role){
    var k = _kode();
    return 'km_panduan_peran_paham_' + role + (k ? '_' + k : '');
  }

  function _sessionCloseKey(role){
    var k = _kode();
    return 'km_panduan_peran_tutup_' + role + (k ? '_' + k : '');
  }

  function _isPaham(role){
    try{
      return localStorage.getItem(_storageKey(role)) === '1';
    }catch(_){ return false; }
  }

  function _isTutupSesi(role){
    try{
      return sessionStorage.getItem(_sessionCloseKey(role)) === '1';
    }catch(_){ return false; }
  }

  function _detectRole(){
    if(typeof window !== 'undefined' && window.KM_PAGE_ROLE && ROLE_CONFIGS[window.KM_PAGE_ROLE]){
      return window.KM_PAGE_ROLE;
    }
    if(document.getElementById('kasirContent')) return 'kasir';
    if(document.getElementById('pelayanContent')) return 'pelayan';
    if(document.getElementById('dapurContent')) return 'dapur';
    if(document.getElementById('bosContent')) return 'bos';
    return '';
  }

  function _isVisible(el){
    if(!el || !el.getBoundingClientRect) return false;
    if(el.classList && el.classList.contains('hidden')) return false;
    if(el.hidden) return false;
    var style;
    try{ style = window.getComputedStyle(el); }catch(_){ style = null; }
    if(style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function _findStepTarget(step){
    if(!step || !Array.isArray(step.selectors)) return null;
    for(var i = 0; i < step.selectors.length; i++){
      var sel = step.selectors[i];
      var nodes;
      try{ nodes = document.querySelectorAll(sel); }catch(_){ nodes = []; }
      for(var j = 0; j < nodes.length; j++){
        var el = nodes[j];
        if(_isVisible(el)) return el;
      }
    }
    return null;
  }

  function _clearHighlight(){
    try{
      var prev = document.querySelectorAll('.km-panduan-blink');
      for(var i = 0; i < prev.length; i++){
        prev[i].classList.remove('km-panduan-blink');
      }
    }catch(_){}
    _activeTarget = null;
  }

  function _applyHighlight(shouldScroll){
    _clearHighlight();
    if(!_isOpen || !_role || _stepIdx >= 3) return null;
    var cfg = ROLE_CONFIGS[_role];
    if(!cfg) return null;
    var step = cfg.steps[_stepIdx];
    var target = _findStepTarget(step);
    if(target){
      target.classList.add('km-panduan-blink');
      _activeTarget = target;
      if(shouldScroll && typeof target.scrollIntoView === 'function'){
        try{
          var r = target.getBoundingClientRect();
          var vh = window.innerHeight || 640;
          if(r.top < 60 || r.bottom > vh - 140){
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }catch(_){}
      }
    }
    return target;
  }

  function _ensureCardDom(){
    var card = document.getElementById('kmPanduanPeranCard');
    if(card) return card;
    card = document.createElement('section');
    card.id = 'kmPanduanPeranCard';
    card.className = 'km-panduan-card hidden no-print';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-live', 'polite');
    document.body.appendChild(card);
    return card;
  }

  function _buildHeaderBtnLabel(){
    var btn = document.getElementById('btnCaraPakaiHeader');
    if(!btn) return;
    var lbl = _t('pp_btn_cara_pakai', 'Cara Pakai');
    var aria = _t('pp_aria_cara_pakai', 'Buka panduan cara pakai');
    btn.setAttribute('title', lbl);
    btn.setAttribute('aria-label', aria);
    var span = btn.querySelector('.km-cp-lbl');
    if(span) span.textContent = lbl;
  }

  function _renderCard(){
    var card = _ensureCardDom();
    if(!_isOpen || !_role || !ROLE_CONFIGS[_role]){
      card.classList.add('hidden');
      return;
    }
    var cfg = ROLE_CONFIGS[_role];
    var isDone = _stepIdx >= cfg.steps.length;
    var target = isDone ? null : _applyHighlight(false);

    while(card.firstChild) card.removeChild(card.firstChild);

    // Header
    var head = document.createElement('div');
    head.className = 'km-panduan-head';

    var titleWrap = document.createElement('div');
    titleWrap.className = 'km-panduan-title-wrap';

    var qBadge = document.createElement('span');
    qBadge.className = 'km-panduan-q';
    qBadge.setAttribute('aria-hidden', 'true');
    qBadge.textContent = '?';

    var titleBox = document.createElement('div');
    var titleEl = document.createElement('b');
    titleEl.className = 'km-panduan-title';
    titleEl.textContent = _t(cfg.titleKey, cfg.titleFb);

    var subEl = document.createElement('small');
    subEl.className = 'km-panduan-sub';
    subEl.textContent = isDone
      ? _t('pp_selesai_judul', 'Selesai! Semua 3 langkah sudah dicoba.')
      : _t('pp_sub_umum', '3 langkah singkat. Ikuti tombol asli yang berkedip kuning.');

    titleBox.appendChild(titleEl);
    titleBox.appendChild(subEl);
    titleWrap.appendChild(qBadge);
    titleWrap.appendChild(titleBox);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-ghost btn-sm km-panduan-close';
    closeBtn.id = 'btnTutupPanduanPeran';
    closeBtn.textContent = _t('pp_tutup', 'Tutup');
    closeBtn.addEventListener('click', function(){ tutupPanduanPeran(false); });

    head.appendChild(titleWrap);
    head.appendChild(closeBtn);
    card.appendChild(head);

    // Daftar 3 langkah
    var list = document.createElement('ol');
    list.className = 'km-panduan-steps';

    cfg.steps.forEach(function(st, idx){
      var li = document.createElement('li');
      var cls = 'km-panduan-step';
      if(idx < _stepIdx) cls += ' is-done';
      else if(idx === _stepIdx) cls += ' is-active';
      li.className = cls;

      var num = document.createElement('span');
      num.className = 'km-panduan-num';
      num.textContent = idx < _stepIdx ? '✓' : String(idx + 1);

      var body = document.createElement('div');
      body.className = 'km-panduan-step-body';

      var stTitle = document.createElement('div');
      stTitle.className = 'km-panduan-step-title';
      stTitle.textContent = _t(st.titleKey, st.titleFb);
      body.appendChild(stTitle);

      if(idx === _stepIdx && !isDone){
        var stDesc = document.createElement('div');
        stDesc.className = 'km-panduan-step-desc';
        stDesc.textContent = _t(st.descKey, st.descFb);
        body.appendChild(stDesc);

        var hint = document.createElement('div');
        hint.className = target ? 'km-panduan-hint' : 'km-panduan-hint is-missing';
        hint.textContent = target
          ? _t('pp_hint_berkedip', 'Tekan tombol yang berkedip')
          : _t('pp_hint_tidak_ada', 'Tombol untuk langkah ini belum terlihat di layar saat ini. Tekan Lanjut untuk ke langkah berikutnya.');
        body.appendChild(hint);
      }

      li.appendChild(num);
      li.appendChild(body);
      li.addEventListener('click', function(){
        if(idx !== _stepIdx){
          _stepIdx = idx;
          _renderCard();
          _applyHighlight(true);
        }
      });
      list.appendChild(li);
    });

    card.appendChild(list);

    if(isDone){
      var doneNote = document.createElement('p');
      doneNote.className = 'km-panduan-done-note';
      doneNote.textContent = _t('pp_selesai_desc', 'Anda bisa membuka panduan ini kapan saja lewat tombol (?) Cara Pakai di bagian atas.');
      card.appendChild(doneNote);
    }

    // Footer actions
    var foot = document.createElement('div');
    foot.className = 'km-panduan-foot';

    if(!isDone){
      var nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'btn-ghost btn-sm';
      nextBtn.id = 'btnLanjutPanduanPeran';
      nextBtn.textContent = _t('pp_lanjut', 'Lanjut ›');
      nextBtn.addEventListener('click', function(){
        lanjutLangkahPanduan();
      });
      foot.appendChild(nextBtn);
    }else{
      var restartBtn = document.createElement('button');
      restartBtn.type = 'button';
      restartBtn.className = 'btn-ghost btn-sm';
      restartBtn.id = 'btnUlangPanduanPeran';
      restartBtn.textContent = _t('pp_ulang', 'Ulang');
      restartBtn.addEventListener('click', function(){
        _stepIdx = 0;
        _renderCard();
        _applyHighlight(true);
      });
      foot.appendChild(restartBtn);
    }

    var pahamBtn = document.createElement('button');
    pahamBtn.type = 'button';
    pahamBtn.className = 'btn-primary btn-sm km-panduan-paham';
    pahamBtn.id = 'btnPahamPanduanPeran';
    pahamBtn.textContent = _t('pp_paham', 'Saya Sudah Paham');
    pahamBtn.addEventListener('click', function(){
      tutupPanduanPeran(true);
    });
    foot.appendChild(pahamBtn);

    card.appendChild(foot);
    card.classList.remove('hidden');
  }

  function _onDocumentClickCapture(ev){
    if(!_isOpen || !_activeTarget || _stepIdx >= 3) return;
    var tgt = ev.target;
    if(!tgt) return;
    var card = document.getElementById('kmPanduanPeranCard');
    if(card && card.contains(tgt)) return;
    var hdrBtn = document.getElementById('btnCaraPakaiHeader');
    if(hdrBtn && hdrBtn.contains(tgt)) return;

    if(_activeTarget === tgt || (typeof _activeTarget.contains === 'function' && _activeTarget.contains(tgt))){
      // Biarkan aksi asli tombol berjalan 100% normal, lalu pindah ke langkah berikutnya
      var curStep = _stepIdx;
      setTimeout(function(){
        if(_isOpen && _stepIdx === curStep){
          lanjutLangkahPanduan();
        }
      }, 120);
    }
  }

  function _startWatcher(){
    if(_watchTimer) return;
    _watchTimer = setInterval(function(){
      if(!_isOpen || _stepIdx >= 3) return;
      var cfg = ROLE_CONFIGS[_role];
      if(!cfg) return;
      var nextTarget = _findStepTarget(cfg.steps[_stepIdx]);
      if(nextTarget !== _activeTarget){
        _renderCard();
      }
    }, 350);
  }

  function _stopWatcher(){
    if(_watchTimer){
      clearInterval(_watchTimer);
      _watchTimer = null;
    }
  }

  function bukaPanduanPeran(roleOverride){
    var r = roleOverride && ROLE_CONFIGS[roleOverride] ? roleOverride : _detectRole();
    if(!r) return;
    _role = r;
    _stepIdx = 0;
    _isOpen = true;
    _renderCard();
    _applyHighlight(true);
    _startWatcher();
  }

  function lanjutLangkahPanduan(){
    if(!_isOpen || !_role) return;
    var cfg = ROLE_CONFIGS[_role];
    if(!cfg) return;
    if(_stepIdx < cfg.steps.length){
      _stepIdx++;
    }
    _renderCard();
    if(_stepIdx < cfg.steps.length){
      _applyHighlight(true);
    }else{
      _clearHighlight();
    }
  }

  function tutupPanduanPeran(markPaham){
    if(markPaham && _role){
      try{ localStorage.setItem(_storageKey(_role), '1'); }catch(_){}
    }
    if(_role){
      try{ sessionStorage.setItem(_sessionCloseKey(_role), '1'); }catch(_){}
    }
    _isOpen = false;
    _clearHighlight();
    _stopWatcher();
    var card = document.getElementById('kmPanduanPeranCard');
    if(card) card.classList.add('hidden');
  }

  function refreshBahasaPanduanPeran(){
    _buildHeaderBtnLabel();
    if(_isOpen) _renderCard();
  }

  function _tryAutoShowOnce(){
    if(_autoChecked) return;
    var r = _detectRole();
    if(!r) return;
    var cfg = ROLE_CONFIGS[r];
    var content = document.getElementById(cfg.contentId);
    if(!content || content.classList.contains('hidden')) return;

    _autoChecked = true;
    if(_bootTimer){ clearInterval(_bootTimer); _bootTimer = null; }
    _role = r;

    if(_isPaham(r) || _isTutupSesi(r)) return;
    setTimeout(function(){
      if(!_isOpen && !_isPaham(r) && !_isTutupSesi(r)){
        bukaPanduanPeran(r);
      }
    }, 350);
  }

  function _init(){
    _role = _detectRole();
    _buildHeaderBtnLabel();
    if(!_clickBound){
      _clickBound = true;
      document.addEventListener('click', _onDocumentClickCapture, true);
    }
    _tryAutoShowOnce();
    if(!_autoChecked && !_bootTimer){
      _bootTimer = setInterval(_tryAutoShowOnce, 500);
    }
  }

  if(typeof window !== 'undefined'){
    window.bukaPanduanPeran = bukaPanduanPeran;
    window.tutupPanduanPeran = tutupPanduanPeran;
    window.lanjutLangkahPanduan = lanjutLangkahPanduan;
    window.refreshBahasaPanduanPeran = refreshBahasaPanduanPeran;
    window._panduanPeranConfig = ROLE_CONFIGS;
    window._panduanPeranStorageKey = _storageKey;
  }

  if(typeof document !== 'undefined'){
    if(document.readyState === 'loading'){
      document.addEventListener('DOMContentLoaded', _init);
    }else{
      _init();
    }
  }
})();
