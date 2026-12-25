// update.js - Logika update aplikasi bersama (auto-apply saat aman, bar tanya saat sibuk, tidak menyentuh antrean offline/data lokal)
(function (root) {
  'use strict';

  var UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
  var SAFE_POLL_WHEN_WAITING_MS = 3000;
  var AUTO_RELOAD_COOLDOWN_MS = 6000;
  var FIRST_LOAD_SAFE_WINDOW_MS = 2000;
  var NAV_WAIT_MAX_MS = 350;
  var BAR_ID = 'kmUpdateBar';
  var STYLE_ID = 'kmUpdateBarStyle';
  var SS_RELOADED_KEY = 'km_sw_reloaded_at';
  var SS_DISMISSED_KEY = 'km_sw_update_dismissed';

  var KNOWN_PAGES = {
    index: true,
    kasir: true,
    pelayan: true,
    dapur: true,
    bos: true,
    menu: true,
    masuk: true,
    perpanjang: true,
    tambahan: true
  };

  var _started = false;
  var _reg = null;
  var _waitingWorker = null;
  var _reloading = false;
  var _applyingUpdate = false;
  var _dismissed = false;
  var _hasInteracted = false;
  var _bootAt = Date.now();
  var _checkTimer = null;
  var _safeWatchTimer = null;
  var _controllerChangeBound = false;
  var _hadControllerAtBoot = false;
  var _dirtyElements = typeof Set === 'function' ? new Set() : null;
  var _pageHook = null;

  function safeStorageGet(store, key) {
    try { return store && typeof store.getItem === 'function' ? store.getItem(key) : null; } catch (_) { return null; }
  }
  function safeStorageSet(store, key, val) {
    try { if (store && typeof store.setItem === 'function') store.setItem(key, val); } catch (_) {}
  }
  function safeStorageRemove(store, key) {
    try { if (store && typeof store.removeItem === 'function') store.removeItem(key); } catch (_) {}
  }

  function detectPage() {
    var win = root || {};
    var explicit = String(win.KM_UPDATE_PAGE || '').trim().toLowerCase();
    if (explicit) return KNOWN_PAGES[explicit] ? explicit : 'unknown';

    var path = '';
    try {
      path = String((win.location && win.location.pathname) || '').toLowerCase();
    } catch (_) {
      return 'unknown';
    }
    var base = path.split('/').pop() || '';
    if (!base || base === 'index.html') return 'index';
    var m = base.match(/^([a-z0-9_-]+)\.html$/);
    if (!m) return 'unknown';
    var name = m[1];
    return KNOWN_PAGES[name] ? name : 'unknown';
  }

  function isVisibleEl(el) {
    if (!el) return false;
    try {
      if (el.hidden) return false;
      if (el.classList && (el.classList.contains('hidden') || el.classList.contains('hide'))) return false;
      if (el.style && el.style.display === 'none') return false;
      if (root && typeof root.getComputedStyle === 'function') {
        var cs = root.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      }
      return true;
    } catch (_) {
      return true;
    }
  }

  function hasOpenModal() {
    try {
      var doc = root && root.document;
      if (!doc || typeof doc.querySelectorAll !== 'function') return true;
      var nodes = doc.querySelectorAll('.modal.open, .store-modal.open, [role="dialog"]');
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n) continue;
        if (n.classList && (n.classList.contains('open') && isVisibleEl(n))) return true;
        if (n.getAttribute && n.getAttribute('role') === 'dialog' && isVisibleEl(n)) return true;
      }
      // Jaga-jaga bila ada modal dibuka hanya dengan style.display='flex'/'block' tanpa class .open
      var maybeModals = doc.querySelectorAll('.modal, .store-modal');
      for (var j = 0; j < maybeModals.length; j++) {
        var m = maybeModals[j];
        if (m && m.style && (m.style.display === 'flex' || m.style.display === 'block')) return true;
      }
      return false;
    } catch (_) {
      return true;
    }
  }

  function hasFocusedEditableInput() {
    try {
      var doc = root && root.document;
      var active = doc && doc.activeElement;
      if (!active || active === doc.body || active === doc.documentElement) return false;
      var tag = String(active.tagName || '').toUpperCase();
      if (tag === 'INPUT') {
        var t = String(active.type || 'text').toLowerCase();
        if (t === 'button' || t === 'submit' || t === 'reset' || t === 'hidden') return false;
        if (active.readOnly || active.disabled) return false;
        return true;
      }
      if (tag === 'TEXTAREA' || tag === 'SELECT') {
        return !active.readOnly && !active.disabled;
      }
      if (active.isContentEditable) return true;
      return false;
    } catch (_) {
      return true;
    }
  }

  function isFormControlDirty(el) {
    if (!el) return false;
    try {
      if (el.getAttribute && el.getAttribute('data-km-ignore-dirty') === '1') return false;
      var tag = String(el.tagName || '').toUpperCase();
      if (tag === 'INPUT') {
        var type = String(el.type || 'text').toLowerCase();
        if (type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset') return false;
        if (el.readOnly || el.disabled) return false;
        if (type === 'file') return Boolean(el.files && el.files.length > 0);
        if (type === 'checkbox' || type === 'radio') return Boolean(el.checked) !== Boolean(el.defaultChecked);
        return String(el.value || '') !== String(el.defaultValue || '');
      }
      if (tag === 'TEXTAREA') {
        if (el.readOnly || el.disabled) return false;
        return String(el.value || '') !== String(el.defaultValue || '');
      }
      if (tag === 'SELECT') {
        if (el.disabled) return false;
        var opts = el.options || [];
        for (var i = 0; i < opts.length; i++) {
          if (Boolean(opts[i].selected) !== Boolean(opts[i].defaultSelected)) return true;
        }
        return false;
      }
      return false;
    } catch (_) {
      return true;
    }
  }

  function hasDirtyTrackedInput() {
    try {
      if (_dirtyElements && _dirtyElements.size > 0) {
        var stillDirty = [];
        _dirtyElements.forEach(function (el) {
          if (el && el.isConnected !== false && isFormControlDirty(el)) {
            stillDirty.push(el);
          }
        });
        if (stillDirty.length !== _dirtyElements.size) {
          _dirtyElements.clear();
          for (var k = 0; k < stillDirty.length; k++) _dirtyElements.add(stillDirty[k]);
        }
        if (stillDirty.length > 0) return true;
      }
      var doc = root && root.document;
      if (doc && typeof doc.querySelectorAll === 'function') {
        var files = doc.querySelectorAll('input[type="file"]');
        for (var i = 0; i < files.length; i++) {
          if (files[i] && files[i].files && files[i].files.length > 0) return true;
        }
      }
      return false;
    } catch (_) {
      return true;
    }
  }

  function getValueOf(id) {
    try {
      var doc = root && root.document;
      var el = doc && doc.getElementById ? doc.getElementById(id) : null;
      return el ? String(el.value || '').trim() : '';
    } catch (_) {
      return '';
    }
  }

  function getCartCountFromStorage(prefix) {
    try {
      var ls = root && root.localStorage;
      if (!ls) return 0;
      var kode = '';
      if (root.getKodeWarung) kode = String(root.getKodeWarung() || '').trim().toUpperCase();
      var key = kode ? (prefix + kode) : '';
      if (key) {
        var raw = safeStorageGet(ls, key);
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) return arr.length;
        }
      }
      return 0;
    } catch (_) {
      return 0;
    }
  }

  function isElEnabled(id) {
    try {
      var doc = root && root.document;
      var el = doc && doc.getElementById ? doc.getElementById(id) : null;
      return Boolean(el && !el.disabled && isVisibleEl(el));
    } catch (_) {
      return false;
    }
  }

  function hasNonEmptyInputsByIds(ids) {
    for (var i = 0; i < ids.length; i++) {
      if (getValueOf(ids[i])) return true;
    }
    return false;
  }

  function callPageHook(page) {
    var hook = _pageHook || (root && root.__kmPageBusy);
    if (typeof hook !== 'function') {
      // Halaman transaksi utama WAJIB punya hook status nyata; bila hilang, anggap sibuk (jangan nekat reload)
      if (page === 'kasir' || page === 'pelayan' || page === 'menu') {
        return { missing: true, busy: true, reason: 'hook_' + page + '_tidak_tersedia' };
      }
      return null;
    }
    try {
      var res = hook();
      if (typeof res === 'boolean') {
        return { busy: res, reason: res ? 'transaksi_aktif_' + page : '' };
      }
      if (res && typeof res === 'object' && typeof res.busy === 'boolean') {
        return { busy: res.busy, reason: String(res.reason || (res.busy ? 'sibuk_' + page : '')) };
      }
      return { busy: true, reason: 'status_' + page + '_tidak_jelas' };
    } catch (_) {
      return { busy: true, reason: 'gagal_cek_' + page };
    }
  }

  function getBusyStatus() {
    var page = detectPage();
    if (page === 'unknown') {
      return { busy: true, page: page, reason: 'halaman_tidak_dikenal' };
    }
    if (hasFocusedEditableInput()) {
      return { busy: true, page: page, reason: 'input_sedang_fokus' };
    }
    if (hasOpenModal()) {
      return { busy: true, page: page, reason: 'modal_terbuka' };
    }
    if (hasDirtyTrackedInput()) {
      return { busy: true, page: page, reason: 'form_belum_disimpan' };
    }

    // Cek spesifik per halaman
    if (page === 'kasir') {
      if (getCartCountFromStorage('km_keranjang_kasir_') > 0) {
        return { busy: true, page: page, reason: 'keranjang_kasir_berisi' };
      }
      if (hasNonEmptyInputsByIds(['splitBayarInp', 'splitDiskon', 'gabungNamaInput', 'absenPinInput'])) {
        return { busy: true, page: page, reason: 'input_transaksi_terisi' };
      }
      var hk = callPageHook(page);
      if (hk && hk.busy) return { busy: true, page: page, reason: hk.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'pelayan') {
      var hp = callPageHook(page);
      if (hp && hp.busy) return { busy: true, page: page, reason: hp.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'dapur') {
      var hd = callPageHook(page);
      if (hd && hd.busy) return { busy: true, page: page, reason: hd.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'bos') {
      var hb = callPageHook(page);
      if (hb && hb.busy) return { busy: true, page: page, reason: hb.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'menu') {
      var hm = callPageHook(page);
      if (hm && hm.busy) return { busy: true, page: page, reason: hm.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'masuk') {
      if (hasNonEmptyInputsByIds(['emailDaftar', 'namaWarung', 'pinBosDaftar', 'otp', 'kodeWarungMasuk', 'pinMasuk', 'emailMasuk', 'otpMasuk'])) {
        return { busy: true, page: page, reason: 'form_masuk_terisi' };
      }
      var hm2 = callPageHook(page);
      if (hm2 && hm2.busy) return { busy: true, page: page, reason: hm2.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'perpanjang' || page === 'tambahan') {
      if (isElEnabled('btnKirimBukti')) {
        return { busy: true, page: page, reason: 'bukti_bayar_siap_kirim' };
      }
      if (getValueOf('kodeInput')) {
        return { busy: true, page: page, reason: 'kode_toko_sedang_diedit' };
      }
      var hpt = callPageHook(page);
      if (hpt && hpt.busy) return { busy: true, page: page, reason: hpt.reason };
      return { busy: false, page: page, reason: 'aman' };
    }

    if (page === 'index') {
      return { busy: false, page: page, reason: 'aman' };
    }

    return { busy: true, page: page, reason: 'tidak_yakin' };
  }

  function ensureBarStyle() {
    var doc = root && root.document;
    if (!doc || !doc.head || (doc.getElementById && doc.getElementById(STYLE_ID))) return;
    var st = doc.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '#' + BAR_ID + '{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:95;display:flex;justify-content:center;pointer-events:none}',
      'body.pos-shell #' + BAR_ID + '{top:calc(env(safe-area-inset-top,0px) + 58px)}',
      '#' + BAR_ID + ' .km-upd-card{pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:420px;width:fit-content;background:#0f172a;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:7px 10px 7px 12px;box-shadow:0 8px 24px rgba(15,23,42,.28);font-family:inherit;font-size:12.5px;line-height:1.3}',
      '#' + BAR_ID + ' .km-upd-text{font-weight:600;white-space:nowrap}',
      '#' + BAR_ID + ' .km-upd-btn{appearance:none;border:0;background:#16a34a;color:#fff;font-weight:700;font-size:12px;padding:6px 10px;border-radius:8px;cursor:pointer;white-space:nowrap;min-height:30px}',
      '#' + BAR_ID + ' .km-upd-btn:disabled{opacity:.7;cursor:default}',
      '#' + BAR_ID + ' .km-upd-close{appearance:none;border:0;background:transparent;color:#cbd5e1;font-size:17px;line-height:1;padding:4px 6px;border-radius:6px;cursor:pointer;min-width:28px;min-height:28px}',
      '#' + BAR_ID + ' .km-upd-close:hover{color:#fff;background:rgba(255,255,255,.1)}',
      '@media print{#' + BAR_ID + '{display:none!important}}'
    ].join('\n');
    doc.head.appendChild(st);
  }

  function hideBanner() {
    try {
      var doc = root && root.document;
      var el = doc && doc.getElementById ? doc.getElementById(BAR_ID) : null;
      if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (_) {}
  }

  function showBanner() {
    if (_dismissed || _applyingUpdate || _reloading) return;
    var doc = root && root.document;
    if (!doc || !doc.body || typeof doc.createElement !== 'function') return;
    if (doc.getElementById && doc.getElementById(BAR_ID)) return;

    ensureBarStyle();

    var wrap = doc.createElement('div');
    wrap.id = BAR_ID;
    wrap.setAttribute('role', 'status');
    wrap.setAttribute('aria-live', 'polite');

    var card = doc.createElement('div');
    card.className = 'km-upd-card';

    var text = doc.createElement('span');
    text.className = 'km-upd-text';
    text.textContent = (root && typeof root.T === 'function' ? root.T('upd_versi_baru', 'Versi baru tersedia') : 'Versi baru tersedia');

    var btnReload = doc.createElement('button');
    btnReload.type = 'button';
    btnReload.className = 'km-upd-btn';
    btnReload.textContent = (root && typeof root.T === 'function' ? root.T('upd_muat_ulang', 'Muat Ulang') : 'Muat Ulang');
    btnReload.addEventListener('click', function () {
      btnReload.disabled = true;
      btnReload.textContent = (root && typeof root.T === 'function' ? root.T('upd_memuat_ulang', 'Memuat ulang...') : 'Memuat ulang...');
      applyUpdate({ manual: true });
    });

    var btnClose = doc.createElement('button');
    btnClose.type = 'button';
    btnClose.className = 'km-upd-close';
    btnClose.setAttribute('aria-label', 'Tutup');
    btnClose.textContent = '\u00d7';
    btnClose.addEventListener('click', function () {
      dismissBanner();
    });

    card.appendChild(text);
    card.appendChild(btnReload);
    card.appendChild(btnClose);
    wrap.appendChild(card);
    doc.body.appendChild(wrap);
  }

  function dismissBanner() {
    _dismissed = true;
    safeStorageSet(root && root.sessionStorage, SS_DISMISSED_KEY, '1');
    hideBanner();
    // Tetap pantau sampai halaman aman (kosong/tidak sibuk) lalu terapkan otomatis
    ensureSafeWatcher();
  }

  function canReloadNow() {
    if (_reloading) return false;
    var last = Number(safeStorageGet(root && root.sessionStorage, SS_RELOADED_KEY) || '0') || 0;
    if (last > 0 && (Date.now() - last) < AUTO_RELOAD_COOLDOWN_MS) {
      return false;
    }
    return true;
  }

  function reloadOnce() {
    if (!canReloadNow()) return false;
    _reloading = true;
    stopSafeWatcher();
    hideBanner();
    safeStorageSet(root && root.sessionStorage, SS_RELOADED_KEY, String(Date.now()));
    safeStorageRemove(root && root.sessionStorage, SS_DISMISSED_KEY);
    try {
      if (root && root.location && typeof root.location.reload === 'function') {
        root.location.reload();
        return true;
      }
    } catch (_) {}
    return false;
  }

  function applyUpdate(opts) {
    var manual = Boolean(opts && opts.manual);
    var skipReload = Boolean(opts && opts.skipReload);
    if (_applyingUpdate || _reloading) return false;
    if (!manual && !skipReload && getBusyStatus().busy) {
      showBanner();
      return false;
    }
    var target = _waitingWorker || (_reg && _reg.waiting) || null;
    if (!target) {
      if (manual) return reloadOnce();
      return false;
    }
    if (!skipReload && !canReloadNow()) {
      return false;
    }

    _applyingUpdate = true;
    stopSafeWatcher();
    hideBanner();
    try {
      target.postMessage({ type: 'SKIP_WAITING' });
    } catch (_) {
      _applyingUpdate = false;
      if (manual) return reloadOnce();
      return false;
    }

    if (!skipReload) {
      // Fallback bila browser tidak memicu event controllerchange tepat waktu
      setTimeout(function () {
        if (!_reloading) {
          if (!manual && getBusyStatus().busy) {
            _applyingUpdate = false;
            showBanner();
            ensureSafeWatcher();
            return;
          }
          reloadOnce();
        }
      }, 2000);
    }
    return true;
  }

  function evaluateWaitingWorker() {
    var waiting = _waitingWorker || (_reg && _reg.waiting) || null;
    if (!waiting) {
      hideBanner();
      stopSafeWatcher();
      return;
    }
    _waitingWorker = waiting;
    var status = getBusyStatus();
    if (!status.busy) {
      // Momen aman: pertama dibuka, pindah halaman, atau halaman benar-benar kosong & idle
      applyUpdate({ manual: false });
      return;
    }
    // Sedang sibuk: JANGAN reload, tampilkan bar kecil kecuali sudah ditutup di sesi ini
    if (!_dismissed) {
      showBanner();
    }
    ensureSafeWatcher();
  }

  function ensureSafeWatcher() {
    if (_safeWatchTimer) return;
    if (typeof setInterval !== 'function') return;
    _safeWatchTimer = setInterval(function () {
      if (!_waitingWorker && !(_reg && _reg.waiting)) {
        stopSafeWatcher();
        return;
      }
      var status = getBusyStatus();
      if (!status.busy) {
        applyUpdate({ manual: false });
      }
    }, SAFE_POLL_WHEN_WAITING_MS);
    if (_safeWatchTimer && typeof _safeWatchTimer.unref === 'function') {
      _safeWatchTimer.unref();
    }
  }

  function stopSafeWatcher() {
    if (_safeWatchTimer) {
      try { clearInterval(_safeWatchTimer); } catch (_) {}
      _safeWatchTimer = null;
    }
  }

  function onWaitingWorkerDetected(worker) {
    if (!worker) return;
    _waitingWorker = worker;
    // Reset flag tutup bila worker baru berbeda dari sesi sebelumnya? Tidak, tetap hormati selama masih sibuk di sesi ini.
    evaluateWaitingWorker();
  }

  function bindRegistration(reg) {
    if (!reg) return;
    _reg = reg;

    if (reg.waiting) {
      onWaitingWorkerDetected(reg.waiting);
    }

    if (typeof reg.addEventListener === 'function') {
      reg.addEventListener('updatefound', function () {
        var newWorker = reg.installing;
        if (!newWorker || typeof newWorker.addEventListener !== 'function') return;
        newWorker.addEventListener('statechange', function () {
          if (newWorker.state === 'installed') {
            if (root.navigator && root.navigator.serviceWorker && root.navigator.serviceWorker.controller) {
              onWaitingWorkerDetected(newWorker);
            }
          }
        });
      });
    }
  }

  function checkForUpdate() {
    if (!_reg || typeof _reg.update !== 'function') return Promise.resolve(false);
    try {
      if (root.navigator && root.navigator.onLine === false) return Promise.resolve(false);
      return Promise.resolve(_reg.update()).then(function () { return true; }).catch(function () { return false; });
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function handleControllerChange() {
    // Instalasi pertama kali (sebelumnya tidak ada controller): jangan reload ulang agar tidak berkedip
    if (!_hadControllerAtBoot && !_applyingUpdate) {
      _hadControllerAtBoot = true;
      return;
    }
    if (_applyingUpdate) {
      reloadOnce();
      return;
    }
    // Jika controller berganti di luar kontrol (mis. dari tab lain), reload hanya bila benar-benar aman
    if (!getBusyStatus().busy) {
      reloadOnce();
    }
  }

  function bindActivityListeners() {
    var doc = root && root.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;

    var markInteract = function () {
      _hasInteracted = true;
    };
    doc.addEventListener('pointerdown', markInteract, { passive: true });
    doc.addEventListener('keydown', markInteract, { passive: true });

    var onFormChange = function (e) {
      var target = e && e.target;
      if (!target || !_dirtyElements) return;
      if (isFormControlDirty(target)) {
        _dirtyElements.add(target);
      } else {
        _dirtyElements.delete(target);
      }
      if (_waitingWorker && !getBusyStatus().busy) {
        applyUpdate({ manual: false });
      }
    };
    doc.addEventListener('input', onFormChange, true);
    doc.addEventListener('change', onFormChange, true);

    doc.addEventListener('focusout', function () {
      if (!_waitingWorker) return;
      setTimeout(function () {
        if (_waitingWorker && !getBusyStatus().busy) {
          applyUpdate({ manual: false });
        }
      }, 250);
    }, true);

    // Saat pindah halaman antar file HTML internal dan kondisi aman: aktifkan SW menunggu agar halaman berikutnya langsung pakai versi baru
    doc.addEventListener('click', function (e) {
      var target = e && e.target;
      var anchor = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
      if (!anchor) return;
      var href = String(anchor.getAttribute('href') || '').trim();
      if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (!/\.html(?:[?#]|$)/i.test(href) && href !== './' && href !== '/') return;

      var waiting = _waitingWorker || (_reg && _reg.waiting);
      if (!waiting) return;
      if (getBusyStatus().busy) return;

      try {
        var resolved = new URL(href, root.location.href);
        if (resolved.origin !== root.location.origin) return;
        e.preventDefault();
        _applyingUpdate = true;
        try { waiting.postMessage({ type: 'SKIP_WAITING' }); } catch (_) {}
        setTimeout(function () {
          root.location.href = resolved.href;
        }, NAV_WAIT_MAX_MS);
      } catch (_) {}
    }, true);

    doc.addEventListener('visibilitychange', function () {
      if (doc.visibilityState === 'visible') {
        checkForUpdate();
        if (_waitingWorker) evaluateWaitingWorker();
      }
    });

    if (typeof root.addEventListener === 'function') {
      root.addEventListener('focus', function () {
        checkForUpdate();
        if (_waitingWorker) evaluateWaitingWorker();
      });
      root.addEventListener('online', function () {
        checkForUpdate();
      });
      root.addEventListener('km-offline-updated', function () {
        if (_waitingWorker && !getBusyStatus().busy) {
          applyUpdate({ manual: false });
        }
      });
    }
  }

  function init(opts) {
    if (opts && typeof opts.isBusy === 'function') {
      _pageHook = opts.isBusy;
    }
    if (_started) return;
    _started = true;
    _bootAt = Date.now();
    _dismissed = safeStorageGet(root && root.sessionStorage, SS_DISMISSED_KEY) === '1';

    var nav = root && root.navigator;
    if (!nav || !nav.serviceWorker || typeof nav.serviceWorker.register !== 'function') {
      return;
    }

    _hadControllerAtBoot = Boolean(nav.serviceWorker.controller);
    if (!_controllerChangeBound && typeof nav.serviceWorker.addEventListener === 'function') {
      _controllerChangeBound = true;
      nav.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    }

    bindActivityListeners();

    var doRegister = function () {
      Promise.resolve(nav.serviceWorker.register('sw.js', { updateViaCache: 'none' }))
        .then(function (reg) {
          bindRegistration(reg);
          // Periksa update berkala saat halaman dibuka seharian
          if (!_checkTimer && typeof setInterval === 'function') {
            _checkTimer = setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
            if (_checkTimer && typeof _checkTimer.unref === 'function') _checkTimer.unref();
          }
          // Pada momen awal setelah buka/muat ulang, cek sekali lagi apakah sudah aman sebelum user mulai interaksi
          if (reg && reg.waiting && !_hasInteracted && (Date.now() - _bootAt) <= FIRST_LOAD_SAFE_WINDOW_MS) {
            evaluateWaitingWorker();
          }
        })
        .catch(function () {});
    };

    if (root && root.document && root.document.readyState === 'loading' && typeof root.addEventListener === 'function') {
      root.addEventListener('load', doRegister);
    } else {
      doRegister();
    }
  }

  function setBusyChecker(fn) {
    if (typeof fn === 'function') _pageHook = fn;
  }

  function resetForTest() {
    stopSafeWatcher();
    if (_checkTimer) { try { clearInterval(_checkTimer); } catch (_) {} _checkTimer = null; }
    _started = false;
    _reg = null;
    _waitingWorker = null;
    _reloading = false;
    _applyingUpdate = false;
    _dismissed = false;
    _hasInteracted = false;
    _hadControllerAtBoot = false;
    _controllerChangeBound = false;
    _pageHook = null;
    if (_dirtyElements) _dirtyElements.clear();
    hideBanner();
  }

  var api = {
    init: init,
    setBusyChecker: setBusyChecker,
    detectPage: detectPage,
    getBusyStatus: getBusyStatus,
    isBusy: function () { return getBusyStatus().busy; },
    checkForUpdate: checkForUpdate,
    evaluateWaitingWorker: evaluateWaitingWorker,
    applyUpdate: applyUpdate,
    dismissBanner: dismissBanner,
    showBanner: showBanner,
    hideBanner: hideBanner,
    handleWaitingWorker: onWaitingWorkerDetected,
    handleControllerChange: handleControllerChange,
    UPDATE_CHECK_INTERVAL_MS: UPDATE_CHECK_INTERVAL_MS,
    SAFE_POLL_WHEN_WAITING_MS: SAFE_POLL_WHEN_WAITING_MS,
    BAR_ID: BAR_ID,
    _resetForTest: resetForTest
  };

  root.KMUpdate = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  // Auto-init saat berjalan di browser (bukan saat di-require langsung oleh tes tanpa window.location)
  if (root && root.document && root.navigator && root.navigator.serviceWorker && !root.KM_UPDATE_MANUAL_INIT) {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
