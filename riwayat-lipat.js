(function (root) {
  'use strict';

  var AWAL = 5;
  var TAHAP = 50;

  function tt(ttFn, key, fallback) {
    return typeof ttFn === 'function' ? ttFn(key, fallback) : fallback;
  }

  function normLimit(val) {
    if (val === true) return TAHAP;
    var n = Number(val);
    if (!n || !isFinite(n) || n <= AWAL) return AWAL;
    return Math.floor(n);
  }

  function lanjut(cur) {
    var n = normLimit(cur);
    return n <= AWAL ? TAHAP : n + TAHAP;
  }

  function tutup() {
    return AWAL;
  }

  function hitung(total, filteredTotal, shownLimit, ttFn) {
    var t = Math.max(0, Number(total) || 0);
    var ft = Math.max(0, Number(filteredTotal) || 0);
    var lblLihat = tt(ttFn, 'lihat_semua', 'Lihat semua');
    var lblLagi = tt(ttFn, 'tampilkan_lagi', 'Tampilkan lagi');
    var lblTutup = tt(ttFn, 'tutup', 'Tutup');

    if (!t) {
      return {
        kosong: true,
        cariKosong: false,
        barHidden: true,
        aksiHidden: true,
        expanded: false,
        limit: AWAL,
        tampilCount: 0,
        hasMore: false,
        showToggle: false,
        toggleMode: '',
        toggleText: lblLihat,
        showClose: false,
        closeText: lblTutup,
        meta: '',
      };
    }

    if (!ft) {
      return {
        kosong: false,
        cariKosong: true,
        barHidden: false,
        aksiHidden: true,
        expanded: false,
        limit: AWAL,
        tampilCount: 0,
        hasMore: false,
        showToggle: false,
        toggleMode: '',
        toggleText: lblLihat,
        showClose: false,
        closeText: lblTutup,
        meta: 'Menampilkan 0 dari ' + t,
      };
    }

    var needFold = ft > AWAL;
    var limit = normLimit(shownLimit);
    var expanded = needFold && limit > AWAL;
    var tampilCount = needFold ? Math.min(limit, ft) : ft;
    var hasMore = expanded && tampilCount < ft;
    var showToggle = needFold && (!expanded || hasMore);
    var showClose = expanded;
    var toggleMode = !needFold ? '' : (!expanded ? 'lihat_semua' : (hasMore ? 'tampilkan_lagi' : ''));
    var toggleText = toggleMode === 'tampilkan_lagi' ? lblLagi : lblLihat;

    return {
      kosong: false,
      cariKosong: false,
      barHidden: false,
      aksiHidden: !needFold,
      expanded: expanded,
      limit: tampilCount,
      tampilCount: tampilCount,
      hasMore: hasMore,
      showToggle: showToggle,
      toggleMode: toggleMode,
      toggleText: toggleText,
      showClose: showClose,
      closeText: lblTutup,
      meta: 'Menampilkan ' + tampilCount + ' dari ' + ft,
    };
  }

  function terapkanKontrol(els, st) {
    if (!els || !st) return;
    if (els.barEl) els.barEl.hidden = st.barHidden;
    if (els.aksiEl) els.aksiEl.hidden = st.aksiHidden;
    if (els.metaEl) els.metaEl.textContent = st.meta;
    if (els.btnEl) {
      els.btnEl.hidden = !st.showToggle;
      els.btnEl.textContent = st.toggleText;
      if (typeof els.btnEl.setAttribute === 'function') {
        els.btnEl.setAttribute('aria-expanded', st.expanded ? 'true' : 'false');
      }
    }
    if (els.closeBtnEl) {
      els.closeBtnEl.hidden = !st.showClose;
      els.closeBtnEl.textContent = st.closeText;
    }
  }

  var api = {
    AWAL: AWAL,
    TAHAP: TAHAP,
    normLimit: normLimit,
    lanjut: lanjut,
    tutup: tutup,
    hitung: hitung,
    terapkanKontrol: terapkanKontrol,
  };

  if (typeof window !== 'undefined') window.KMRiwayatLipat = api;
  if (root && root !== (typeof window !== 'undefined' ? window : null)) root.KMRiwayatLipat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
