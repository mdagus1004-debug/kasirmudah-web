window.KM_PAGE_ROLE = 'bos';
function getShopToken(){
  try{
    if(window.kmGetShopToken) return window.kmGetShopToken(KODE, 'bos');
    return localStorage.getItem('km_token_bos_' + KODE) || '';
  }catch(_){ return ''; }
}
async function apiPost(path, body, opts){
  opts = opts || {};
  if(window.kmApiPost) return await window.kmApiPost(path, body, { role: 'bos', kode: KODE, ...opts });
  const tok = opts.noAuth ? '' : getShopToken();
  const headers = { 'Content-Type': 'application/json' };
  if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
  const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  if(!res.ok || data.ok === false){
    const err = new Error(data.error || data.message || ('HTTP ' + res.status));
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}
let _bosToastTimer = null;
function tampilFeedbackBos(tipe, pesan){
  try{
    if(typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
    let el = document.getElementById('bosFeedbackToast');
    if(!el){
      el = document.createElement('div');
      el.id = 'bosFeedbackToast';
      el.className = 'km-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.onclick = function(){ el.style.display = 'none'; };
      document.body.appendChild(el);
    }
    if(_bosToastTimer){ clearTimeout(_bosToastTimer); _bosToastTimer = null; }
    let ikon = tipe === 'error' ? '❌ ' : (tipe === 'success' ? '✅ ' : '⏳ ');
    el.className = 'km-toast' + (tipe === 'error' ? ' is-error' : (tipe === 'success' ? ' is-success' : ''));
    el.setAttribute('role', tipe === 'error' ? 'alert' : 'status');
    el.setAttribute('aria-live', tipe === 'error' ? 'assertive' : 'polite');
    el.textContent = ikon + String(pesan || '');
    el.style.display = 'block';
    if(tipe === 'success' || tipe === 'error'){
      _bosToastTimer = setTimeout(() => { if(el) el.style.display = 'none'; }, tipe === 'error' ? 6000 : 4000);
    }
  }catch(_){}
}
function resolveActionBtn(btnEl, fallbackId){
  if(btnEl && typeof btnEl === 'object' && 'disabled' in btnEl) return btnEl;
  try{
    if(typeof window !== 'undefined' && window.event){
      let t = window.event.currentTarget || window.event.target;
      if(t && typeof t.closest === 'function'){
        let b = t.closest('button');
        if(b) return b;
      }
      if(t && t.tagName === 'BUTTON') return t;
    }
  }catch(_){}
  if(fallbackId && typeof document !== 'undefined' && document.getElementById){
    return document.getElementById(fallbackId);
  }
  return null;
}
function setBtnBusy(btn, busy, busyLabel){
  if(!btn) return;
  try{
    if(busy){
      if(btn._kmErrTimer){ try{ clearTimeout(btn._kmErrTimer); }catch(_){} btn._kmErrTimer = null; }
      if(btn.classList) btn.classList.remove('btn-save-err');
      if(!btn.dataset) btn.dataset = {};
      if(btn.dataset.hasSaveErr) delete btn.dataset.hasSaveErr;
      if(btn.dataset.origLabelErr !== undefined && btn.dataset.origText === undefined){
        btn.textContent = btn.dataset.origLabelErr;
        delete btn.dataset.origLabelErr;
      }
      if(btn.dataset.origText === undefined) btn.dataset.origText = btn.textContent || btn.innerText || '';
      btn.disabled = true;
      if(busyLabel) btn.textContent = busyLabel;
    }else{
      btn.disabled = false;
      if(btn.dataset && btn.dataset.origText !== undefined){
        if(btn.dataset.hasSaveErr !== '1'){
          btn.textContent = btn.dataset.origText;
        }
        delete btn.dataset.origText;
      }
    }
  }catch(_){}
}
function setBtnSaveError(btn, errText){
  if(!btn) return;
  try{
    if(btn._kmErrTimer){ try{ clearTimeout(btn._kmErrTimer); }catch(_){} btn._kmErrTimer = null; }
    if(!btn.dataset) btn.dataset = {};
    let orig = (btn.dataset.origLabelErr !== undefined)
      ? btn.dataset.origLabelErr
      : ((btn.dataset.origText !== undefined) ? btn.dataset.origText : (btn.textContent || btn.innerText || ''));
    btn.dataset.origLabelErr = orig;
    btn.dataset.hasSaveErr = '1';
    if(btn.classList) btn.classList.add('btn-save-err');
    btn.textContent = errText || 'Belum tersimpan, coba lagi';
    btn._kmErrTimer = setTimeout(() => {
      try{
        if(btn.classList) btn.classList.remove('btn-save-err');
        if(btn.dataset){
          if(btn.dataset.origLabelErr !== undefined) btn.textContent = btn.dataset.origLabelErr;
          delete btn.dataset.origLabelErr;
          delete btn.dataset.hasSaveErr;
        }
      }catch(_){}
      btn._kmErrTimer = null;
    }, 4500);
    if(btn._kmErrTimer && typeof btn._kmErrTimer.unref === 'function') btn._kmErrTimer.unref();
  }catch(_){}
}
if(typeof window !== 'undefined') window.setBtnSaveError = setBtnSaveError;
function tanganiKuotaPenuhBos(err, btn){
  let data = err && err.data ? err.data : null;
  if(!data) return false;
  let isKuotaPenuh = data.kode === 'kuota_penuh' || data.quotaFull === true;
  if(!isKuotaPenuh) return false;
  if(btn) setBtnSaveError(btn, TT('bos_kuota_penuh_lbl','Kuota penuh'));
  let msg = data.error || TT('bos_kuota_sudah_penuh','Kuota sudah penuh.');
  let jenis = String(data.jenis || '').trim().toLowerCase();
  if(jenis === 'staf_dapur') jenis = 'dapur';
  tampilFeedbackBos('error', msg);
  let bolehBeli = jenis ? cekBolehAddonBos(jenis, 'nav').ok : false;
  if(bolehBeli && confirm(msg + ' ' + TT('bos_tanya_tambah_kuota','Tambah kuota sekarang?'))){
    beliTambah(jenis);
  }else{
    alert(msg);
  }
  return true;
}
let _handling401Bos = false;
function isNetworkErrorBos(err){
  if(!err) return false;
  if(Number(err.status) > 0) return false;
  if(err.data && Number(err.data.status) > 0) return false;
  if(typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  let m = String((err && err.message) || err || '');
  return /failed to fetch|networkerror|load failed|network request failed|err_internet_disconnected|timeout|offline|jaringan/i.test(m);
}
window.isNetworkErrorBos = isNetworkErrorBos;
function tanganiErrorBos(err, aksiLabel, btn){
  if(btn) setBtnSaveError(btn, TT('bos_belum_tersimpan','Belum tersimpan, coba lagi'));
  let is401 = !!(err && (err.status === 401 || (err.data && err.data.status === 401)));
  if(is401){
    if(_handling401Bos) return true;
    _handling401Bos = true;
    let pesan401 = TT('bos_sesi_habis','Sesi Pemilik habis, silakan login lagi');
    if(!KODE){
      tampilFeedbackBos('error', pesan401);
      alert(pesan401);
      location.href = 'masuk.html';
      return true;
    }
    tutupGateBos();
    let errEl = typeof document !== 'undefined' && document.getElementById ? document.getElementById('pinError') : null;
    if(errEl) errEl.innerText = pesan401;
    cekKunciPin();
    tampilFeedbackBos('error', pesan401);
    let pg = typeof document !== 'undefined' && document.getElementById ? document.getElementById('pinGate') : null;
    if(pg && typeof pg.scrollIntoView === 'function') try{ pg.scrollIntoView({ behavior: 'smooth', block: 'center' }); }catch(_){}
    let inp = typeof document !== 'undefined' && document.getElementById ? document.getElementById('inputPin') : null;
    if(inp && typeof inp.focus === 'function') try{ inp.focus(); }catch(_){}
    alert(pesan401);
    return true;
  }
  if(tanganiKuotaPenuhBos(err, btn)) return true;
  let serverMsg = isNetworkErrorBos(err)
    ? TT('err_jaringan_aman','Gagal tersimpan karena gangguan jaringan atau server. Data Anda tetap aman, silakan coba lagi.')
    : ((err && err.data && (err.data.error || err.data.message)) || (err && err.message) || String(err || TT('bos_terjadi_kesalahan','Terjadi kesalahan')));
  let fullMsg = aksiLabel ? (aksiLabel + ': ' + serverMsg) : serverMsg;
  tampilFeedbackBos('error', fullMsg);
  alert(fullMsg);
  return false;
}
function setVal(id, v){
  let el = typeof document !== 'undefined' && document.getElementById ? document.getElementById(id) : null;
  if(el) el.value = v;
  return el;
}
function todayYmdTzFallback(){
  let tz = typeof tzWarung === 'function' ? tzWarung() : 'UTC';
  try{ return new Date().toLocaleDateString('en-CA', { timeZone: tz || 'UTC' }); }
  catch(_){ return new Date().toISOString().slice(0, 10); }
}
function FM(n){
try{ if(typeof window !== 'undefined' && typeof window.formatUang === 'function') return window.formatUang(n); }catch(e){}
try{ if(typeof UANG === 'function') return UANG(n); }catch(e){}
let loc = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function') ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '') : 'en-MY';
let isId = loc === 'id-ID';
let num = Number(n) || 0;
let isNeg = num < 0;
let abs = Math.abs(num);
let val = isId ? Math.round(abs) : (Math.round(abs * 100) / 100);
let sim = isId ? 'Rp' : 'RM';
let sep = isId ? '' : ' ';
let des = isId ? 0 : 2;
let sign = (isNeg && val !== 0) ? '-' : '';
try{ return sign + sim + sep + new Intl.NumberFormat(loc, { minimumFractionDigits:des, maximumFractionDigits:des }).format(val); }catch(e){ return sign + sim + sep + (des === 0 ? String(val) : val.toFixed(des)); }
}
function TT(k, fallback){ try{ if(typeof T === 'function'){ var v = T(k); if(v !== k ) return v; } }catch(e){} return fallback || k; }
let KODE = window.getKodeWarung ? window.getKodeWarung() : '';
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: []  };
let unsubscribe = null;
let tanggalDipilih = '', tanggalDari = '', tanggalSampai = '', kataCari = '';
let laporanTerakhir = { omset:0, order:0, modal:0, untung:0, untungBersih:0 , biaya:0, tunai:0, qris:0, duitnow:0, transfer:0, top:'-', tanggal:'', batal:0, untungMenuText:'' };
let JATAH = { maxDapur:2, maxPelayan:1, maxKasir:1, maxStafDapur:2, maxMeja:15, maxMenu:9999 };
let LISENSI = null;
let loading = false;
let pendingCb = null;
let versiMenuBos = 1;
try{ if(KODE) versiMenuBos = parseInt(localStorage.getItem('km_versi_menu_' + KODE) || '1', 10) || 1; }catch(_){}
let snapshotAtBos = 0;
function localeTanggalBos(){
  return typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY';
}
function formatWaktuBos(ts){
  if(typeof window.formatWaktuSnapshot === 'function') return window.formatWaktuSnapshot(ts || Date.now(), tzWarung());
  try{ return new Date(ts || Date.now()).toLocaleTimeString(localeTanggalBos(), { timeZone: tzWarung() }); }catch(_){ return '-'; }
}
function renderCacheStatusBos(){
  try{
    if(typeof document === 'undefined' || !document.getElementById) return;
    let vEl = document.getElementById('versiMenuBosInfo');
    if(vEl) vEl.textContent = 'v' + versiMenuBos;
    let cEl = document.getElementById('cacheInfoBos');
    if(cEl) cEl.textContent = 'v' + versiMenuBos + ' • ' + TT('bos_data_per','Data per') + ' ' + (snapshotAtBos ? formatWaktuBos(snapshotAtBos) : '-');
  }catch(_){}
}
async function bersihkanCacheBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnBersihkanCacheBos');
  setBtnBusy(btn, true, TT('bos_membersihkan','Membersihkan...'));
  try{
    if(typeof window.bersihkanSemuaCache === 'function'){
      await window.bersihkanSemuaCache(KODE);
    }
    try{ localStorage.removeItem('km_versi_menu_' + KODE); }catch(_){}
    versiMenuBos = 1;
    snapshotAtBos = 0;
    renderCacheStatusBos();
    await loadAll(() => { renderRakit(); hitungOmset(); });
    tampilFeedbackBos('success', TT('bos_cache_dibersihkan','Cache lokal berhasil dibersihkan & data dimuat ulang.'));
  }catch(e){
    tanganiErrorBos(e, TT('bos_cache_gagal','Gagal bersihkan cache'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
let rekapBulananMap = {};
try{
if(KODE) rekapBulananMap = JSON.parse(localStorage.getItem('km_rekap_bulanan_' + KODE) || '{}') || {};
}catch(e){ rekapBulananMap = {}; }
function lisensiHTML(judul, isi, btn){
return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}
function getQuotaByTier(tier){
let t = window.normalizeTierWarung ? window.normalizeTierWarung(tier, KODE) : String(tier || 'RM 29').trim().toUpperCase();
if(t === 'TRIAL'){
return { tier: 'TRIAL', maxDapur: 5, maxPelayan: 10, maxKasir: 5, maxStafDapur: 5, maxMeja: 999999, maxMenu: 999999 };
}
if(t === 'RM 99' || t.indexOf('99') !== -1){
return { tier: 'RM 99', maxDapur: 4, maxPelayan: 7, maxKasir: 1, maxStafDapur: 4, maxMeja: 60, maxMenu: 999999 };
}
if(t === 'RM 59' || t.indexOf('59') !== -1){
return { tier: 'RM 59', maxDapur: 3, maxPelayan: 3, maxKasir: 1, maxStafDapur: 3, maxMeja: 30, maxMenu: 300 };
}
return { tier: 'RM 29', maxDapur: 2, maxPelayan: 1, maxKasir: 1, maxStafDapur: 2, maxMeja: 15, maxMenu: 100 };
}
function getTierAktifBosCore(){
let t = (LISENSI && LISENSI.tier) || (window.getTierWarung ? window.getTierWarung(KODE) : 'RM 29');
let norm = window.normalizeTierWarung ? window.normalizeTierWarung(t, KODE) : String(t || 'RM 29').trim().toUpperCase();
return norm || 'RM 29';
}
function isTierTrial(){
return getTierAktifBosCore() === 'TRIAL';
}
function isTierRm99(){
return getTierAktifBosCore() === 'RM 99';
}
function getJenisAddonFromBtn(b){
if(!b || typeof b.getAttribute !== 'function') return '';
let oc = String(b.getAttribute('onclick') || '');
let m = oc.match(/beliTambah\(\s*['"]([^'"]+)['"]\s*\)/);
if(m) return String(m[1]).trim().toLowerCase();
if(oc.indexOf('tambahan.html') !== -1) return '_tambahan_page';
return '';
}
function isAddonFeatureAktifBos(jenis){
let tier = getTierAktifBosCore();
let j = String(jenis || '').trim().toLowerCase();
if(j === 'backup' || j === 'offline') return true;
let lis = (typeof LISENSI !== 'undefined' && LISENSI && typeof LISENSI === 'object') ? LISENSI : null;
let neg = String((lis && lis.negara) || (window.negaraWarungAktif ? window.negaraWarungAktif(KODE) : '') || '').trim().toUpperCase();
if(j === 'myinvois' && neg !== 'MY') return false;
if(j === 'efaktur' && neg !== 'ID') return false;
if(tier === 'RM 99' || tier === 'TRIAL') return true;
if(tier === 'RM 59' && (j === 'laporan' || j === 'myinvois' || j === 'efaktur')) return true;
if(!lis) return false;
return Boolean(lis[j + '_aktif'] === true || lis[j + '_aktif'] === 1 || lis[j + '_aktif'] === '1');
}
function isLaporanAktifBos(){ return isAddonFeatureAktifBos('laporan'); }
function isMyInvoisAktifBos(){ return isAddonFeatureAktifBos('myinvois'); }
function isEfakturAktifBos(){ return isAddonFeatureAktifBos('efaktur'); }
function pesanTerkunciLaporanBos(){
let msg = 'Fitur Laporan Lanjutan terkunci. Aktifkan Laporan Lanjutan di Tambah Fitur atau naik ke paket Business/Pro.';
if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
let info = document.getElementById('salinInfo');
if(info) info.innerText = msg;
return msg;
}
function bolehTampilAddonBtn(jenis, tierOpt){
let tier = tierOpt || getTierAktifBosCore();
if(tier === 'TRIAL') return false;
let j = String(jenis || '').trim().toLowerCase();
if(j === 'backup' || j === 'offline') return false;
if(tier === 'RM 99'){
return j === 'pelayan' || j === 'kasir' || j === 'dapur' || j === 'meja' || j === '_tambahan_page';
}
if(tier === 'RM 59'){
if(j === 'laporan' || j === 'myinvois' || j === 'efaktur') return false;
return true;
}
if(tier === 'RM 29'){
if(j === 'katalog' || j === 'grow') return false;
return true;
}
return true;
}
function cekBolehAddonBos(jenis, mode){
let tier = getTierAktifBosCore();
let j = String(jenis || '').trim().toLowerCase();
let isQuotaAll = (j === 'pelayan' || j === 'kasir' || j === 'dapur' || j === 'meja' || j === 'menu');
let lis = (typeof LISENSI !== 'undefined' && LISENSI && typeof LISENSI === 'object') ? LISENSI : null;
let neg = String((lis && lis.negara) || (window.negaraWarungAktif ? window.negaraWarungAktif(KODE) : '') || '').trim().toUpperCase();
if(j === 'backup' || j === 'offline'){
return { ok: false, msg: 'Fitur ini sudah termasuk di semua paket.' };
}
if(tier === 'TRIAL'){
return { ok: false, msg: 'Paket TRIAL sudah termasuk semua fitur dan kuota.' };
}
if(tier === 'RM 99'){
if(j === 'menu'){
return { ok: false, msg: 'Menu sudah Unlimited di Pro.' };
}
let _h99Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(99, KODE) : '';
let _lblProCore = 'Pro' + (_h99Core ? ' (' + _h99Core + ')' : '');
if(!isQuotaAll){
return { ok: false, msg: 'Paket ' + _lblProCore + ' sudah termasuk semua fitur.' };
}
return { ok: true };
}
if(j === 'myinvois' && neg !== 'MY'){
return { ok: false, msg: neg ? 'MyInvois hanya tersedia untuk toko Malaysia (MY).' : 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' };
}
if(j === 'efaktur' && neg !== 'ID'){
return { ok: false, msg: neg ? 'e-Faktur hanya tersedia untuk toko Indonesia (ID).' : 'Negara warung wajib dipilih terlebih dahulu (Indonesia atau Malaysia).' };
}
if(j === 'katalog' && tier !== 'RM 59'){
let _h59Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59, KODE) : '';
let _lblBusCore = 'Business' + (_h59Core ? ' (' + _h59Core + ')' : '');
return { ok: false, msg: 'Fitur Menu Digital hanya tersedia untuk paket ' + _lblBusCore + '.' };
}
if(j === 'grow' && tier !== 'RM 59'){
let _h59Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59, KODE) : '';
let _lblBusCore = 'Business' + (_h59Core ? ' (' + _h59Core + ')' : '');
return { ok: false, msg: 'Fitur Grow hanya tersedia untuk paket ' + _lblBusCore + '.' };
}
if((j === 'laporan' || j === 'myinvois' || j === 'efaktur') && tier !== 'RM 29'){
let _h59Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59, KODE) : '';
let _lblBusCore = 'Business' + (_h59Core ? ' (' + _h59Core + ')' : '');
return { ok: false, msg: 'Fitur ini sudah termasuk di paket ' + _lblBusCore + '.' };
}
return { ok: true };
}
function isPelayanDisembunyikanBos(){
let tpHide = (typeof TAMPILKAN_PELAYAN_STATE !== 'undefined' && TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan === false);
let mrSelf = (typeof MODE_RESTORAN_STATE !== 'undefined' && MODE_RESTORAN_STATE.mode_restoran === 'layan_diri');
return tpHide || mrSelf;
}
function terapkanVisibilitasPelayanStafBos(){
let sembunyi = isPelayanDisembunyikanBos();
let optPl = document.getElementById('optStafPeranPelayan');
if(optPl){
optPl.hidden = sembunyi;
optPl.disabled = sembunyi;
if(optPl.style) optPl.style.display = sembunyi ? 'none' : '';
}
let selPeran = document.getElementById('inStafPeran');
if(sembunyi && selPeran && selPeran.value === 'Pelayan'){
selPeran.value = 'Kasir';
if(typeof toggleDapurStaf === 'function') toggleDapurStaf();
}
let btnKuotaPl = document.getElementById('btnTambahKuotaPelayan');
if(btnKuotaPl){
if(btnKuotaPl.classList) btnKuotaPl.classList.toggle('hidden', sembunyi);
if(btnKuotaPl.style && sembunyi) btnKuotaPl.style.display = 'none';
}
return sembunyi;
}
function terapkanVisibilitasBtnLockBos(tierOpt){
let tier = tierOpt || getTierAktifBosCore();
let sembunyiPelayan = isPelayanDisembunyikanBos();
document.querySelectorAll('.btn-lock').forEach(function(b){
if(b.id === 'btnBeliKatalog') return;
if(b.id === 'btnTambahKuotaPelayan' && sembunyiPelayan){
b.style.display = 'none';
return;
}
let jenis = getJenisAddonFromBtn(b);
if(jenis){
b.style.display = bolehTampilAddonBtn(jenis, tier) ? '' : 'none';
}else{
b.style.display = tier === 'TRIAL' ? 'none' : '';
}
});
let lapLocked = !isLaporanAktifBos();
['btnCsvHarian', 'btnCsvRentang', 'btnCsvBulanan', 'btnArsip45'].forEach(function(id){
let el = document.getElementById(id);
if(!el) return;
if(lapLocked){
if(typeof el.setAttribute === 'function'){
el.setAttribute('data-addon-locked', 'laporan');
el.setAttribute('title', 'Memerlukan Laporan Lanjutan atau paket Business/Pro.');
}
if(el.style) el.style.opacity = '0.65';
}else{
if(typeof el.removeAttribute === 'function'){
el.removeAttribute('data-addon-locked');
el.removeAttribute('title');
}
if(el.style) el.style.opacity = '';
}
});
}
function isTrialExpired(){
try{
if(!LISENSI) return false;
let t = window.normalizeTierWarung ? window.normalizeTierWarung(LISENSI.tier, KODE) : String(LISENSI.tier || '').trim().toUpperCase();
if(t !== 'TRIAL') return false;
if(!LISENSI.sampai_tanggal) return false;
let today = window.tanggalLisensiHariIni ? window.tanggalLisensiHariIni(LISENSI.kode_warung) : todayYmdTzFallback();
return String(LISENSI.sampai_tanggal) < today;
}catch(_){ return false; }
}
function formatLabelPaketBarAtas(tierRaw, kodeOverride){
let t = String(tierRaw || 'RM 29').trim().toUpperCase();
if(t === 'TRIAL') return TT('bos_tier_trial', 'Trial');
let lbl = (typeof window.formatTierLabelAdmin === 'function')
  ? window.formatTierLabelAdmin(t, kodeOverride)
  : (t === 'RM 99' || t === 'PRO' ? 'Pro' : (t === 'RM 59' || t === 'BUSINESS' ? 'Business' : 'Starter'));
return String(lbl || '').replace(/\bRp(?=\d)/g, 'Rp ');
}
function updateBosTierBadge(tierAktif){
try{
let t = String(tierAktif || 'RM 29').trim().toUpperCase();
let chip = document.querySelector('.pos-role-chip');
if(chip){
chip.textContent = formatLabelPaketBarAtas(t, KODE);
chip.id = 'bosHeaderTierBadge';
if(t === 'TRIAL'){
chip.style.background = '#fef3c7';
chip.style.color = '#92400e';
chip.style.borderColor = '#fcd34d';
}else{
chip.style.background = '';
chip.style.color = '';
chip.style.borderColor = '';
}
}
let masaEl = document.getElementById('bosHeaderMasaAktif');
if(masaEl){
let sisa = (typeof window.ambilSisaHariLisensi === 'function') ? window.ambilSisaHariLisensi(LISENSI) : null;
if(sisa === null || isSetupBranch()){
masaEl.hidden = true;
masaEl.textContent = '';
}else{
let sisaTxt = sisa < 0
  ? TT('bos_masa_habis', 'Habis')
  : TT('bos_masa_sisa_hari', 'Sisa {n} hari').replace('{n}', String(sisa));
masaEl.textContent = sisaTxt;
masaEl.href = 'perpanjang.html' + (KODE ? ('?kode=' + encodeURIComponent(KODE)) : '');
if(masaEl.classList){
masaEl.classList.remove('is-soft-warn', 'is-urgent');
if(sisa <= 3) masaEl.classList.add('is-urgent');
else if(sisa <= 7) masaEl.classList.add('is-soft-warn');
}
if(LISENSI && LISENSI.sampai_tanggal){
let tglNice = window.formatTanggalManusia ? window.formatTanggalManusia(LISENSI.sampai_tanggal) : LISENSI.sampai_tanggal;
masaEl.title = TT('prp_sd', 's/d') + ' ' + tglNice;
}
masaEl.hidden = false;
}
}
}catch(_){}
}
function renderBannerTrialExpired(){
try{
let existing = document.getElementById('trialExpiredBanner');
if(!isTrialExpired()){
if(existing && existing.parentNode) existing.parentNode.removeChild(existing);
return;
}
if(!existing){
existing = document.createElement('div');
existing.id = 'trialExpiredBanner';
existing.className = 'card no-print';
existing.style.cssText = 'background:#fef2f2;border:1px solid #fecaca;color:#991b1b;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap';
let bosContent = document.getElementById('bosContent');
if(bosContent && bosContent.parentNode){
bosContent.parentNode.insertBefore(existing, bosContent);
}else{
let wrap = document.querySelector('.wrap');
if(wrap) wrap.insertBefore(existing, wrap.firstChild);
}
}
let tglExpTrial = window.formatTanggalManusia ? window.formatTanggalManusia(LISENSI.sampai_tanggal) : (LISENSI.sampai_tanggal || '-');
existing.innerHTML = '<div><b>' + esc(TT('bos_trial_banner_judul', '⚠️ Trial habis — Anda masih bisa melihat laporan')) + '</b><br><small>' + esc(TT('bos_trial_banner_isi_a', 'Masa trial 14 hari berakhir pada')) + ' ' + esc(tglExpTrial || '-') + '. ' + esc(TT('bos_trial_banner_isi_b', 'Perpanjang paket untuk lanjut transaksi & tambah data.')) + '</small></div><a href="perpanjang.html?kode=' + encodeURIComponent(KODE || '') + '" class="btn-primary" style="text-decoration:none;white-space:nowrap">' + esc(TT('perpanjang', 'Perpanjang')) + '</a>';
}catch(_){}
}
function isSetupBranch(){
try{
if(!LISENSI) return false;
if(window.isLisensiSetup) return window.isLisensiSetup(LISENSI);
return String(LISENSI.status || '').trim().toLowerCase() === 'setup';
}catch(_){ return false; }
}
function renderBannerSetupBranch(){
try{
let existing = document.getElementById('setupBranchBanner');
if(!isSetupBranch()){
if(existing && existing.parentNode) existing.parentNode.removeChild(existing);
return;
}
if(!existing){
existing = document.createElement('div');
existing.id = 'setupBranchBanner';
existing.className = 'card no-print';
existing.style.cssText = 'background:var(--warn-bg);border:1px solid var(--warn-line);color:var(--warn);margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap';
let bosContent = document.getElementById('bosContent');
if(bosContent && bosContent.parentNode){
bosContent.parentNode.insertBefore(existing, bosContent);
}else{
let wrap = document.querySelector('.wrap');
if(wrap) wrap.insertBefore(existing, wrap.firstChild);
}
}
existing.innerHTML = '<div><b>' + esc(TT('cabang_setup_banner_judul','Cabang ini masih status Setup')) + '</b><br><small>' + esc(TT('cabang_setup_banner_isi','Kamu bisa atur menu, meja, dapur & staf. Order dan Menu Digital publik belum bisa diterima sampai paket diaktifkan.')) + '</small></div><a href="perpanjang.html?kode=' + encodeURIComponent(KODE || '') + '" class="btn-primary" style="text-decoration:none;white-space:nowrap">' + esc(TT('cabang_setup_banner_btn','Aktifkan Cabang')) + '</a>';
}catch(_){}
}
async function cekLisensiBos(){
LISENSI = await window.cekLisensi(KODE);
if(!LISENSI){
document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode warung tidak ditemukan: ' + KODE + '. Daftar pakai Gmail dulu.', '<button id="btnGantiKode" class="btn-primary" style="width:100%;padding:13px;border-radius:11px">Ke Daftar</button>');
let bGanti = document.getElementById('btnGantiKode');
if(bGanti) bGanti.onclick = function(){ location.href = 'masuk.html'; };
throw new Error('Lisensi tidak aktif');
}
if(LISENSI._offlineDisplayOnly || LISENSI._displayOnly){
let infoHtml = TT('bos_offline_view_judul','Mode Offline (Tampilan Saja)') + '. ' + TT('bos_offline_view_toko','Toko: ') + '<b>' + esc(LISENSI.nama_warung || LISENSI.kode_warung || KODE) + '</b> • ' + TT('bos_offline_view_kode','Kode: ') + '<b>' + esc(LISENSI.kode_warung || KODE) + '</b> • ' + TT('bos_offline_view_paket','Paket: ') + '<b>' + esc(LISENSI.tier || '-') + '</b>.<br><br>' + TT('bos_offline_view_desc','Koneksi internet wajib aktif untuk membuka Pemilik dan mengubah data.');
document.body.innerHTML = lisensiHTML(TT('bos_offline_view_judul','Mode Offline (Tampilan Saja)'), infoHtml, '<button id="btnCobaOnlineBos" class="btn-primary" style="width:100%;padding:13px;border-radius:11px">' + esc(TT('coba_lagi','Coba Lagi')) + '</button>');
let bCoba = document.getElementById('btnCobaOnlineBos');
if(bCoba) bCoba.onclick = function(){ location.reload(); };
throw new Error('Mode offline hanya tampilan');
}
let tierAktif = window.normalizeTierWarung ? window.normalizeTierWarung(LISENSI.tier, KODE) : (LISENSI.tier || 'RM 29');
LISENSI.tier = tierAktif;
LISENSI.periode = window.normalizePeriodeWarung ? window.normalizePeriodeWarung(LISENSI.periode, LISENSI.paket) : (LISENSI.periode || 'bulanan');
if(LISENSI.aktif !== true && !isSetupBranch()){
document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode ' + esc(LISENSI.kode_warung) + ' sudah dimatikan.', '');
throw new Error('Lisensi tidak aktif');
}
if(LISENSI.sampai_tanggal){
let today = window.tanggalLisensiHariIni(LISENSI.kode_warung);
if(LISENSI.sampai_tanggal < today && tierAktif !== 'TRIAL'){
let tglExpNice = window.formatTanggalManusia ? window.formatTanggalManusia(LISENSI.sampai_tanggal) : LISENSI.sampai_tanggal;
document.body.innerHTML = lisensiHTML(TT('lisensi_kedaluwarsa','Lisensi Kedaluwarsa'), 'Sampai: ' + esc(tglExpNice) + '<br><br><a href="perpanjang.html' + (KODE ? ('?kode=' + encodeURIComponent(KODE)) : '') + '" style="display:block;width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;text-align:center;text-decoration:none;font-weight:650">' + esc(TT('perpanjang','Perpanjang')) + '</a>', '');
throw new Error('Kedaluarsa');
}
}
if(LISENSI.kode_warung && LISENSI.kode_warung !== KODE){
KODE = LISENSI.kode_warung;
if(window.setKodeWarung) window.setKodeWarung(KODE);
}
let qTier = getQuotaByTier(tierAktif);
if(isSetupBranch()){
JATAH = {
maxDapur: Math.max(Number(LISENSI.max_dapur) || 0, qTier.maxDapur),
maxPelayan: Math.max(Number(LISENSI.max_pelayan) || 0, qTier.maxPelayan),
maxKasir: Math.max(Number(LISENSI.max_kasir) || 0, qTier.maxKasir),
maxStafDapur: Math.max(Number(LISENSI.max_staf_dapur) || 0, qTier.maxStafDapur),
maxMeja: Math.max(Number(LISENSI.max_meja) || 0, qTier.maxMeja),
maxMenu: Math.max(Number(LISENSI.max_menu) || 0, qTier.maxMenu),
katalog: 0
};
}else{
JATAH = {
maxDapur: Math.max(Number(LISENSI.max_dapur) || 0, qTier.maxDapur),
maxPelayan: Math.max(Number(LISENSI.max_pelayan) || 0, qTier.maxPelayan),
maxKasir: Math.max(Number(LISENSI.max_kasir) || 0, qTier.maxKasir),
maxStafDapur: Math.max(Number(LISENSI.max_staf_dapur) || 0, qTier.maxStafDapur),
maxMeja: Math.max(Number(LISENSI.max_meja) || 0, qTier.maxMeja),
maxMenu: Math.max(Number(LISENSI.max_menu) || 0, qTier.maxMenu),
};
}
if(isSetupBranch() || isTrialExpired()){
JATAH.katalog = 0;
let btnKat = document.getElementById('btnBeliKatalog');
if(btnKat) btnKat.style.display = 'none';
}else if(tierAktif === 'RM 99' || tierAktif === 'TRIAL'){
JATAH.katalog = 1;
let btnKat = document.getElementById('btnBeliKatalog');
if(btnKat) btnKat.style.display = 'none';
}
terapkanVisibilitasBtnLockBos(tierAktif);
updateBosTierBadge(tierAktif);
renderBannerTrialExpired();
renderBannerSetupBranch();
if(typeof window.renderBannerAddonReminder === 'function') window.renderBannerAddonReminder(LISENSI);
if(typeof muatStatusLayarPelangganBos === 'function') muatStatusLayarPelangganBos();
}

// PERBAIKAN DI SINI: Mengarahkan ke halaman tambahan.html
function beliTambah(jenis){
let cek = cekBolehAddonBos(jenis, 'nav');
if(!cek.ok){ alert(cek.msg); return; }
window.location.href = 'tambahan.html';
}

function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function escAttr(s){ return esc(String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n')); }
function defaultMenuSvg(nama){
let clean = String(nama || 'M').trim(); let parts = clean.split(/\s+/);
let init = ((parts[0][0] || 'M') + (parts[1] ? parts[1][0] : (parts[0][1] || ''))).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MK';
let isDrink = /teh|kopi|air|jus|sirup|minum|milk|latte|milo|ice|es /i.test(clean);
let bg = isDrink ? '#e0f2fe' : '#fdfaf3', fg = isDrink ? '#0369a1' : '#8a6d2b', border = isDrink ? '#bae6fd' : '#e8d8b5';
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="14" fill="${bg}" stroke="${border}" stroke-width="2"/><text x="40" y="47" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="${fg}">${init}</text></svg>`;
return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}
function getMenuImg(nama){
try{
let m = db.menus.find(x => String(x.n || '').toLowerCase() === String(nama || '').toLowerCase());
if(m && m.foto && typeof m.foto === 'string' && m.foto.trim()) return m.foto.trim();
let map = JSON.parse(localStorage.getItem('km_menu_img_' + KODE) || '{}'); let u = map[String(nama || '').toLowerCase()]; if(u && typeof u === 'string' && u.trim()) return u.trim();
}catch(e){}
return defaultMenuSvg(nama);
}
function setMenuImg(nama, url){
try{
let map = JSON.parse(localStorage.getItem('km_menu_img_' + KODE) || '{}');
if(url && url.trim()) map[String(nama || '').toLowerCase()] = url.trim();
else delete map[String(nama || '').toLowerCase()];
localStorage.setItem('km_menu_img_' + KODE, JSON.stringify(map));
}catch(e){}
}
function toAngka(v){
if(typeof window !== 'undefined' && typeof window.parseUangInput === 'function'){
  return window.parseUangInput(v, typeof KODE !== 'undefined' ? KODE : '');
}
if(v === null || v === undefined || v === '') return 0;
if(typeof v === 'number') return isFinite(v) ? v : 0;
let s = String(v).trim().replace(/[^0-9.,-]/g, '');
if(!s) return 0;
if(s.indexOf(',') > -1 && s.indexOf('.') === -1){
let p = s.split(',');
if(p.length === 2 && p[1].length <= 2) s = p[0] + '.' + p[1];
else s = s.replace(/,/g, '');
}else{ s = s.replace(/,/g, ''); }
let n = parseFloat(s);
return isNaN(n) ? 0 : n;
}
function parseHargaInputBos(raw){
if(raw === null || raw === undefined) return NaN;
let s = String(raw).trim();
if(!s) return NaN;
if((s.match(/-/g) || []).length > 1) return NaN;
let norm = s.replace(/^(?:-\s*)?(?:(?:rp\.?|rm)\s*)?(?:-\s*)?/i, function(prefix){
  let neg = prefix.indexOf('-') > -1 ? '-' : '';
  return neg;
});
if(!/^-?[0-9][0-9.,\s]*$/.test(norm)) return NaN;
let n = toAngka(s);
return Number.isFinite(n) ? n : NaN;
}
function bulatHargaPerNegara(v){
  let n = Number(v) || 0;
  let neg = (typeof window !== 'undefined' && typeof window.negaraWarungAktif === 'function')
    ? window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '')
    : '';
  return neg === 'ID' ? Math.round(n) : (Math.round(n * 100) / 100);
}
// Sengaja tanpa Math.max(0, ...) di bos: bos perlu membaca & menampilkan stok minus dari server (mis. menu_minus di periksa pagi) untuk koreksi; cukup_porsi dijepit Math.max(0, ...) di pemanggilnya.
function parseStok(v){ if(v === null || v === undefined || v === '') return 0; return Math.floor(toAngka(v)); }
function tzWarung(){ return typeof window.getTimezoneWarung === 'function' ? window.getTimezoneWarung(KODE) : 'UTC'; }
function tzLabelShort(tz){
  if(tz === 'Asia/Kuala_Lumpur') return 'MYT';
  if(tz === 'Asia/Singapore' || tz === 'Asia/Singapura') return 'SGT';
  if(tz === 'Asia/Brunei') return 'BNT';
  if(tz === 'Asia/Jakarta' || tz === 'Asia/Pontianak') return 'WIB';
  if(tz === 'Asia/Makassar') return 'WITA';
  if(tz === 'Asia/Jayapura') return 'WIT';
  return tz || '';
}
function tanggalJakarta(d){ try{ return new Date(d).toLocaleDateString('en-CA', { timeZone: tzWarung() }); }catch(e){ return new Date(d).toISOString().slice(0, 10); } }
function tambahHariJakarta(ymd, delta){ let d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + (delta || 0)); return d.toISOString().slice(0, 10); }
function tanggalJakartaHariIni(o){ let todayYmd = tanggalJakarta(new Date()); return o ? tambahHariJakarta(todayYmd, o) : todayYmd; }
const ORDER_CUTOFF_DAYS_BOS = 2;
let dbOrdersCutoffIso = '';
let ordersLaporanBos = null;
let ordersLaporanRangeKey = '';
let ordersCariBos = null;
let ringkasanServerBos = null;
function getLocalPartsInTzBos(dateObj, tz){
  let d = new Date(dateObj);
  try{
    let fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    let map = {};
    fmt.formatToParts(d).forEach(p => { if(p.type !== 'literal') map[p.type] = parseInt(p.value, 10); });
    return {
      year: map.year || d.getUTCFullYear(),
      month: map.month || (d.getUTCMonth() + 1),
      day: map.day || d.getUTCDate(),
      hour: map.hour === 24 ? 0 : (map.hour || 0),
      minute: map.minute || 0,
      second: map.second || 0
    };
  }catch(_){
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds()
    };
  }
}
function getTzOffsetMinutesBos(dateObj, tz){
  let d = new Date(dateObj);
  let p = getLocalPartsInTzBos(d, tz);
  let asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  let actualUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  return Math.round((asUtc - actualUtc) / 60000);
}
function ymdStartUtcIsoBos(ymd){
  let parts = String(ymd || '').split('-').map(x => parseInt(x, 10));
  if(parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return '';
  let tz = tzWarung();
  let targetAsUtc = Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
  let off1 = getTzOffsetMinutesBos(new Date(targetAsUtc), tz);
  let guess = targetAsUtc - off1 * 60000;
  let off2 = getTzOffsetMinutesBos(new Date(guess), tz);
  if(off2 !== off1) guess = targetAsUtc - off2 * 60000;
  return new Date(guess).toISOString();
}
function nextMonthStartYmdBos(ym){
  let y = parseInt(String(ym || '').slice(0, 4), 10);
  let m = parseInt(String(ym || '').slice(5, 7), 10) + 1;
  if(m > 12){ m = 1; y += 1; }
  return String(y) + '-' + String(m).padStart(2, '0') + '-01';
}
async function fetchOrdersServer(opts){
  let cfg = opts || {};
  let body = { kode_warung: KODE };
  if(cfg.full) body.full = true;
  if(cfg.cutoffIso) body.cutoffIso = cfg.cutoffIso;
  if(cfg.endIso) body.endIso = cfg.endIso;
  let r = await apiPost('/api/order/list', body);
  let rows = (r && Array.isArray(r.rows)) ? r.rows : [];
  return { rows: rows.map(mapOrderRowBos), meta: r || {} };
}
async function loadRingkasanOrderBos(tgl, endIso){
  if(!KODE) return null;
  let targetTgl = (tgl && /^\d{4}-\d{2}-\d{2}$/.test(tgl)) ? tgl : tanggalJakartaHariIni(0);
  let body = { kode_warung: KODE, tanggal: targetTgl };
  if(endIso) body.endIso = endIso;
  try{
    let r = await apiPost('/api/order/ringkasan', body);
    if(r && r.ok && r.omset7){
      ringkasanServerBos = r;
      return r;
    }
  }catch(_){}
  ringkasanServerBos = null;
  return null;
}
async function muatOrdersLaporanBos(dari, sampai){
  let d = String(dari || '').trim();
  let s = String(sampai || d).trim();
  if(!d || !s) return null;
  let key = d + '_' + s + '_' + tzWarung();
  let cutoffIso = ymdStartUtcIsoBos(tambahHariJakarta(d, -1));
  let endIso = ymdStartUtcIsoBos(tambahHariJakarta(s, 1));
  let res = await fetchOrdersServer({ cutoffIso: cutoffIso, endIso: endIso });
  ordersLaporanBos = res.rows;
  ordersLaporanRangeKey = key;
  return ordersLaporanBos;
}
const API_PREFIX = { dapurs:'dapur', menus:'menu', mejas:'meja', stafs:'staf', orders:'order', logs:'log' };
async function getAll(c){
let prefix = API_PREFIX[c] || c;
let body = { kode_warung: KODE };
let cutoff = '';
if(c === 'orders'){
  cutoff = new Date(Date.now() - ORDER_CUTOFF_DAYS_BOS * 86400000).toISOString();
  body.cutoffIso = cutoff;
}
let r = await apiPost('/api/' + prefix + '/list', body);
if(c === 'orders'){
  dbOrdersCutoffIso = (r && r.cutoff_iso) ? String(r.cutoff_iso) : cutoff;
}
if(c === 'menus' && r && r.versi_menu !== undefined){
  let v = parseInt(r.versi_menu, 10);
  if(isFinite(v) && v >= 1){
    versiMenuBos = v;
    try{ localStorage.setItem('km_versi_menu_' + KODE, String(v)); }catch(_){}
  }
}
return r.rows || [];
}
function makeRowId(){
return typeof window.buatOrderRowId === 'function'
  ? window.buatOrderRowId()
  : ('km' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}
function isSudahAdaErr(err){
if(typeof window.isAppwriteSudahAdaError === 'function') return window.isAppwriteSudahAdaError(err);
if(!err) return false;
return err.code === 409 || err.status === 409 || /already exists|duplicate|requested id/i.test(String(err.message || err || ''));
}
async function addDoc(c, d){
let clean = { ...d };
let rid = clean._rowId || makeRowId();
delete clean._rowId;
let prefix = API_PREFIX[c] || c;
if(typeof navigator !== 'undefined' && navigator.onLine === false){
  throw new Error('Tidak ada koneksi internet. Belum tersimpan, coba lagi saat online.');
}
try{
  let r = await apiPost('/api/' + prefix + '/create', { kode_warung: KODE, rowId: rid, data: clean });
  return r.duplicateIgnored ? { $id: rid, duplicateIgnored: true } : (r.row || { $id: rid });
}catch(e){
  if(isSudahAdaErr(e)) return { $id: rid, duplicateIgnored: true };
  throw e;
}
}
async function delDoc(c, id){
let prefix = API_PREFIX[c] || c;
if(typeof navigator !== 'undefined' && navigator.onLine === false){
  throw new Error('Tidak ada koneksi internet. Belum tersimpan, coba lagi saat online.');
}
return await apiPost('/api/' + prefix + '/delete', { kode_warung: KODE, id: id });
}
function isOrderSelesaiTerkunci(c, id, d){
if(c !== 'orders' || !d || !Object.prototype.hasOwnProperty.call(d, 'status')) return false;
if(d.status === 'selesai') return false;
let existing = db.orders.find(x => x.id === id);
return !!(existing && existing.status === 'selesai');
}
function getBaseUpdatedAt(c, id){
let arr = db[c];
if(!Array.isArray(arr)) return '';
let row = arr.find(x => x.id === id);
return (row && (row.updatedAt || row.created)) || '';
}
async function bacaRowServer(c, id){
if(c !== 'orders') return null;
try{
  let r = await apiPost('/api/order/get', { kode_warung: KODE, id: id });
  return r.row || null;
}catch(e){
  if(e && e.status === 404) return null;
  throw e;
}
}
async function updDoc(c, id, d, opts){
if(isOrderSelesaiTerkunci(c, id, d)) throw new Error('Order selesai terkunci, tidak bisa diubah statusnya.');
let prefix = API_PREFIX[c] || c;
if(typeof navigator !== 'undefined' && navigator.onLine === false){
  throw new Error('Tidak ada koneksi internet. Belum tersimpan, coba lagi saat online.');
}
let body = { kode_warung: KODE, id: id, data: d };
if(c === 'orders'){
  let baseTs = (opts && opts.expected_updated_at) || getBaseUpdatedAt(c, id);
  if(baseTs) body.expected_updated_at = baseTs;
}
let r = await apiPost('/api/' + prefix + '/update', body);
return r.row || { $id: id };
}
async function syncOfflineBos(ev){
if(!window.syncOffline || !getShopToken()) return;
var respectBackoff = !!(ev && ev.detail && ev.detail.respectBackoff);
var n = await window.syncOffline(async function(item){
var targetCol = item && (item._col || item.col);
if(item && item._type === 'upd'){
  if(isOrderSelesaiTerkunci(targetCol, item.id, item.data)) return true;
  if(typeof window.jalankanUpdOfflineDenganKonflik === 'function'){
    await window.jalankanUpdOfflineDenganKonflik({
      col: targetCol,
      id: item.id,
      data: item.data,
      baseUpdatedAt: item._baseUpdatedAt || item.baseUpdatedAt || '',
      getRowFn: bacaRowServer,
      updateRowFn: async (c, id, d, opts) => {
        if(isOrderSelesaiTerkunci(c, id, d)) throw new Error('Order selesai terkunci, tidak bisa diubah statusnya.');
        let p = API_PREFIX[c] || c;
        let body = { kode_warung: KODE, id: id, data: d };
        if(c === 'orders'){
          let baseTs = (opts && opts.expected_updated_at) || item._baseUpdatedAt || item.baseUpdatedAt || getBaseUpdatedAt(c, id);
          if(baseTs) body.expected_updated_at = baseTs;
        }
        let r = await apiPost('/api/' + p + '/update', body);
        return r.row || { $id: id };
      },
      logKonflikFn: async (detail, dari, ke) => {
        await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: 'KONFLIK', detail: detail, oleh: 'BOS SYNC', dari: String(dari || ''), ke: String(ke || '') } });
      }
    });
    return true;
  }
  let p = API_PREFIX[targetCol] || targetCol;
  await apiPost('/api/' + p + '/update', { kode_warung: KODE, id: item.id, data: item.data });
  return true;
}
else if(item && item._type === 'del'){
  let p = API_PREFIX[targetCol] || targetCol;
  await apiPost('/api/' + p + '/delete', { kode_warung: KODE, id: item.id });
  return true;
}
else if(item && (item._type === 'create' || (item.meja && !item._type))){
  let copy = { ...item };
  let rid = copy._rowId || makeRowId();
  delete copy._type; delete copy._col; delete copy._kedai; delete copy.kedai; delete copy._rowId; delete copy._baseUpdatedAt; delete copy.baseUpdatedAt;
  let p = API_PREFIX[targetCol || 'orders'] || 'order';
  try{ await apiPost('/api/' + p + '/create', { kode_warung: KODE, rowId: rid, data: copy }); }
  catch(e){ if(!isSudahAdaErr(e)) throw e; }
  return true;
}
return false;
}, { respectBackoff: respectBackoff });
if(n > 0){ tampilFeedbackBos('success', n + ' ' + TT('bos_data_offline_terkirim','data offline terkirim.')); await loadAll(() => { renderRakit(); hitungOmset(); }); }
}
window.addEventListener('km-sync', syncOfflineBos);
let _notifiedOfflineFailBos = {};
function cekNotifOfflineGagalBos(){
  try{
    if(typeof window.getOfflineQueue !== 'function' || typeof tampilFeedbackBos !== 'function') return;
    let maxRetries = window.MAX_OFFLINE_RETRIES || 5;
    let q = window.getOfflineQueue(KODE) || [];
    let gagalItems = [];
    for(let i = 0; i < q.length; i++){
      let it = q[i];
      if(!it || (Number(it.retries) || 0) < maxRetries) continue;
      let key = it.rowId || (it.order && (it.order._rowId || it.order.id)) || it._qid;
      if(!key || _notifiedOfflineFailBos[key]) continue;
      _notifiedOfflineFailBos[key] = true;
      let ord = it.order || {};
      let lbl = (ord.menu || ord.aksi || ord.meja || ord._type || 'Data') + (ord.meja && ord.menu ? ' (' + ord.meja + ')' : '');
      gagalItems.push(lbl);
    }
    if(gagalItems.length){
      tampilFeedbackBos('error', 'Antrean offline gagal: ' + gagalItems.join(', '));
    }
  }catch(_){}
}
window.addEventListener('km-offline-updated', cekNotifOfflineGagalBos);
async function tulisLog(aksi, detail, dari, ke){
let payload = { aksi: aksi, detail: detail, oleh: 'BOS', dari: String(dari || ''), ke: String(ke || '') };
let auditWajib = aksi === 'SELESAI_BOS' || aksi.indexOf('ARSIP') !== -1;
if(!navigator.onLine && auditWajib && typeof window.simpanOrderOffline === 'function'){
  window.simpanOrderOffline({ _type: 'create', _col: 'logs', _rowId: makeRowId(), ...payload });
  return { offline: true };
}
try{ return await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: payload }); }
catch(e){
  if(!navigator.onLine && auditWajib && typeof window.simpanOrderOffline === 'function'){
    window.simpanOrderOffline({ _type: 'create', _col: 'logs', _rowId: makeRowId(), ...payload });
    return { offline: true };
  }
  console.log('Log gagal', e.message);
}
}
const RIWAYAT_LIPAT_LIMIT = 5;
let _logRowsCache = [];
let _logExpanded = 5;
let _logQuery = '';
function formatWaktuLogBos(createdAt){
  return new Date(createdAt).toLocaleString(localeTanggalBos(), { timeZone: tzWarung() });
}
function teksCariLogBos(x){
  let waktu = (x && x.$createdAt) ? formatWaktuLogBos(x.$createdAt) : '';
  return [x && x.aksi, x && x.detail, waktu, x && x.oleh].map(v => String(v || '')).join(' ').toLowerCase();
}
function renderLogAktivitas(){
  let el = document.getElementById('listLog'); if(!el) return;
  let barEl = document.getElementById('barCariLog');
  let aksiEl = document.getElementById('aksiLipatLog');
  let btnEl = document.getElementById('btnToggleLog');
  let closeBtnEl = document.getElementById('btnTutupLog');
  let metaEl = document.getElementById('metaLogAktivitas');
  let lipat = KMRiwayatLipat;
  let total = _logRowsCache.length;
  if(!total){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_aktivitas_bos', 'Belum ada aktivitas.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, lipat.hitung(0, 0, _logExpanded, TT));
    return;
  }
  let q = String(_logQuery || '').trim().toLowerCase();
  let filtered = q ? _logRowsCache.filter(x => teksCariLogBos(x).includes(q)) : _logRowsCache;
  let st = lipat.hitung(total, filtered.length, _logExpanded, TT);
  if(st.cariKosong){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_aktivitas_cari', 'Tidak ada aktivitas yang cocok. Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  el.innerHTML = tampil.map(x => `<div class="item riwayat-lipat-item"><div><b>${esc(x.aksi)}</b><br><small>${esc(x.detail)}</small><br><small>${formatWaktuLogBos(x.$createdAt)} • ${esc(x.oleh)}</small></div></div>`).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariLogAktivitas(val){
  let nextQ = String(val || '');
  if(nextQ !== _logQuery){
    _logQuery = nextQ;
    _logExpanded = KMRiwayatLipat.tutup();
  }
  renderLogAktivitas();
}
function toggleLipatLog(){
  _logExpanded = KMRiwayatLipat.lanjut(_logExpanded);
  renderLogAktivitas();
}
function tutupLipatLog(){
  _logExpanded = KMRiwayatLipat.tutup();
  renderLogAktivitas();
}
async function loadLogs(){
let el = document.getElementById('listLog'); if(!el) return; el.innerHTML = TT('loading','Memuat...');
try{
let r = await apiPost('/api/log/list', { kode_warung: KODE });
_logRowsCache = Array.isArray(r.rows) ? r.rows : [];
renderLogAktivitas();
}catch(e){ el.innerHTML = 'Gagal load log: ' + esc(e.message); }
}
function toggleDapurStaf(){
let p = document.getElementById('inStafPeran').value; let isDapur = p === 'Dapur';
document.getElementById('rowDapurStaf').style.display = isDapur ? 'flex' : 'none';
document.getElementById('rowPinStaf').style.display = isDapur ? 'none' : 'flex';
if(isDapur){ document.getElementById('inStafDapur').innerHTML = db.dapurs.length ? db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') : '<option value="">Buat Dapur Dulu</option>'; }
}
let loadedOnceBos = false;
function mapOrderRowBos(x){
let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(x.items) : {};
let id = x.$id || x.id || '';
let created = x.$createdAt || x.created_at || x.created || '';
let updatedAt = x.$updatedAt || x.updated_at || created || '';
return { id: id, meja: x.meja, menu: x.menu, menu_id: x.menu_id || '', qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: created, updatedAt: updatedAt, harga: toAngka(x.harga), total: toAngka(x.total), modal_snapshot: (x.modal_snapshot !== null && x.modal_snapshot !== undefined && x.modal_snapshot !== '' && Number.isFinite(Number(x.modal_snapshot))) ? Number(x.modal_snapshot) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', sebab: x.sebab || '', dibatalkan_oleh: x.dibatalkan_oleh || '', payment_parts: Array.isArray(x.payment_parts) ? x.payment_parts : [], no_struk: x.no_struk || '', mata_uang: x.mata_uang || '', einvoice_minta: Number(x.einvoice_minta) === 1 ? 1 : 0, einvoice_wajib: Number(x.einvoice_wajib) === 1 ? 1 : 0, catatan: meta.c || '', varian: meta.v || '', tipe: meta.tip || 'dine', grup: meta.g || '', meta: meta };
}
function mergePartialOrderBos(existing, d){
if(d.meja !== undefined && d.menu !== undefined) return mapOrderRowBos(d);
let next = Object.assign({}, existing);
if(d.meja !== undefined) next.meja = d.meja;
if(d.menu !== undefined) next.menu = d.menu;
if(d.menu_id !== undefined) next.menu_id = d.menu_id || '';
if(d.qty !== undefined) next.qty = Math.max(1, toAngka(d.qty) || 1);
if(d.status !== undefined) next.status = d.status;
if(d.harga !== undefined) next.harga = toAngka(d.harga);
if(d.total !== undefined) next.total = toAngka(d.total);
if(d.modal_snapshot !== undefined) next.modal_snapshot = (d.modal_snapshot !== null && d.modal_snapshot !== undefined && d.modal_snapshot !== '' && Number.isFinite(Number(d.modal_snapshot))) ? Number(d.modal_snapshot) : null;
if(d.diskon !== undefined) next.diskon = Math.min(100, Math.max(0, toAngka(d.diskon)));
if(d.pelayan !== undefined) next.pelayan = d.pelayan || '';
if(d.kasir !== undefined) next.kasir = d.kasir || '';
if(d.bayar !== undefined) next.bayar = d.bayar || '';
if(d.sebab !== undefined) next.sebab = d.sebab || '';
if(d.dibatalkan_oleh !== undefined) next.dibatalkan_oleh = d.dibatalkan_oleh || '';
if(Array.isArray(d.payment_parts)) next.payment_parts = d.payment_parts;
if(d.no_struk !== undefined) next.no_struk = d.no_struk || '';
if(d.mata_uang !== undefined) next.mata_uang = d.mata_uang || '';
if(d.einvoice_minta !== undefined) next.einvoice_minta = Number(d.einvoice_minta) === 1 ? 1 : 0;
if(d.einvoice_wajib !== undefined) next.einvoice_wajib = Number(d.einvoice_wajib) === 1 ? 1 : 0;
if(d.$updatedAt !== undefined || d.updated_at !== undefined) next.updatedAt = d.$updatedAt || d.updated_at || next.updatedAt;
if(d.items !== undefined){
let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(d.items) : {};
next.catatan = meta.c || '';
next.varian = meta.v || '';
next.tipe = meta.tip || 'dine';
next.grup = meta.g || '';
next.meta = meta;
}
return next;
}
async function loadAll(cb, scope){
if(loading){ pendingCb = cb || pendingCb; return; }
loading = true;
let mode = (loadedOnceBos && scope) ? scope : 'all';
try{
if(mode === 'all'){
let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
db.menus = m.map(mapMenuRowBos);
db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, hasPin: !!x.has_pin, dapur: x.dapur || '', komisiPersen: Number(x.komisi_persen) || 0 }));
db.orders = o.map(mapOrderRowBos);
let tglRing = (tanggalDari && tanggalSampai) ? tanggalDari : (tanggalDipilih || tanggalJakartaHariIni(0));
await loadRingkasanOrderBos(tglRing, dbOrdersCutoffIso);
if(tanggalDari && tanggalSampai) await muatOrdersLaporanBos(tanggalDari, tanggalSampai).catch(() => {});
else if(tanggalDipilih) await muatOrdersLaporanBos(tanggalDipilih, tanggalDipilih).catch(() => {});
}else{
if(mode === 'menus' || mode === 'om'){
let m = await getAll('menus');
db.menus = m.map(mapMenuRowBos);
}
if(mode === 'orders' || mode === 'om'){
let o = await getAll('orders');
db.orders = o.map(mapOrderRowBos);
let tglRing = (tanggalDari && tanggalSampai) ? tanggalDari : (tanggalDipilih || tanggalJakartaHariIni(0));
await loadRingkasanOrderBos(tglRing, dbOrdersCutoffIso);
if(tanggalDari && tanggalSampai) await muatOrdersLaporanBos(tanggalDari, tanggalSampai).catch(() => {});
else if(tanggalDipilih) await muatOrdersLaporanBos(tanggalDipilih, tanggalDipilih).catch(() => {});
}
}
loadedOnceBos = true;
snapshotAtBos = Date.now();
let tierNormBar = (LISENSI && LISENSI.tier) ? String(LISENSI.tier).trim().toUpperCase() : '';
let tierNamaBar = tierNormBar ? formatLabelPaketBarAtas(tierNormBar, KODE) : '';
let tierLbl = tierNamaBar ? (' • <span id="bosTierBadge" style="display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;' + (tierNormBar === 'TRIAL' ? 'background:#fef3c7;color:#92400e' : 'background:#eef2ff;color:#3730a3') + '">' + esc(tierNamaBar) + (tierNormBar === 'TRIAL' ? '' : ' (' + esc(LISENSI.periode === 'tahunan' ? TT('bos_periode_tahunan','Tahunan') : TT('bos_periode_bulanan','Bulanan')) + ')') + '</span>') : '';
let skEl = document.getElementById('statusKonek');
if(skEl) skEl.innerHTML = esc(TT('bos_status_label','Status')) + ': <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + tierLbl + ' • ' + TT('bos_pesanan_2_hari','Pesanan (2 hari): ') + db.orders.length + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
let luEl = document.getElementById('lastUpdate');
if(luEl) luEl.innerText = TT('bos_data_per','Data per') + ' ' + formatWaktuBos(snapshotAtBos) + ' • ' + TT('menu_v_label','Menu v') + versiMenuBos;
renderCacheStatusBos();
if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas, { versi_menu: versiMenuBos, kode: KODE });
try{ localStorage.setItem('km_cache_bos_' + KODE, JSON.stringify({ ...db, at: snapshotAtBos, versi_menu: versiMenuBos, cachedAt: snapshotAtBos })); }catch(e){}
updateCekOtomatis();
if(cb) cb();
if(mode === 'all' && typeof window.cekSemakPagiBos === 'function' && !window.cekSemakPagiBos.__kmLazyStub){ window.cekSemakPagiBos(); }
else if(mode === 'all' && typeof _jadwalkanHangatStokBos === 'function'){ _jadwalkanHangatStokBos(); }
if(mode === 'all' && typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub){ window.muatAbsensiBos(); }
if(mode === 'all' && typeof window.muatKomisiBos === 'function' && !window.muatKomisiBos.__kmLazyStub){ window.muatKomisiBos(); }
if(mode === 'all' && typeof window.muatHutangRingkasanBos === 'function' && !window.muatHutangRingkasanBos.__kmLazyStub){ window.muatHutangRingkasanBos().catch(function(){}); }
else if(mode === 'all' && typeof _jadwalkanHangatSupplierBos === 'function'){ _jadwalkanHangatSupplierBos(); }
if(mode === 'all' && typeof window.muatAkunUangBos === 'function' && !window.muatAkunUangBos.__kmLazyStub){ window.muatAkunUangBos().catch(function(){}); }
if(mode === 'all' && typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub){ window.muatKeuanganBos().catch(function(){}); }
else if(mode === 'all' && typeof _jadwalkanHangatBiayaBos === 'function'){ _jadwalkanHangatBiayaBos(); }
if(mode === 'all' && typeof window.muatEinvoiceBos === 'function' && !window.muatEinvoiceBos.__kmLazyStub){ window.muatEinvoiceBos().catch(function(){}); }
if(mode === 'all' && typeof window.muatSaluranBos === 'function' && !window.muatSaluranBos.__kmLazyStub){ window.muatSaluranBos().catch(function(){}); }
if(mode === 'all' && typeof muatTautanLayarTvBos === 'function'){ muatTautanLayarTvBos().catch(function(){}); }
}catch(e){
if(e && e.status === 401){
if(_handling401Bos) return false;
_handling401Bos = true;
let bc = document.getElementById('bosContent');
let wasOpen = !!(bc && bc.classList && !bc.classList.contains('hidden'));
tutupGateBos();
let errEl = document.getElementById('pinError');
let msg401Load = TT('bos_sesi_habis','Sesi Pemilik habis, silakan login lagi');
if(errEl) errEl.innerText = msg401Load;
cekKunciPin();
tampilFeedbackBos('error', msg401Load);
if(wasOpen) alert(msg401Load);
return false;
}
let skErr = document.getElementById('statusKonek');
try{
let cache = JSON.parse(localStorage.getItem('km_cache_bos_' + KODE) || 'null');
if(cache && cache.menus){
  db = cache;
  if(cache.versi_menu) versiMenuBos = Number(cache.versi_menu) || versiMenuBos;
  if(cache.at || cache.cachedAt) snapshotAtBos = Number(cache.at || cache.cachedAt) || snapshotAtBos;
  if(skErr) skErr.innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - ' + TT('bos_data_per','Data per') + ' ' + esc(formatWaktuBos(snapshotAtBos)) + TT('bos_baca_saja',' (baca saja)') + ' • ' + esc(KODE);
  let luErr = document.getElementById('lastUpdate');
  if(luErr) luErr.innerText = TT('bos_data_per','Data per') + ' ' + formatWaktuBos(snapshotAtBos) + ' • ' + TT('menu_v_label','Menu v') + versiMenuBos;
  renderCacheStatusBos();
  updateCekOtomatis();
  if(cb) cb();
}
else { if(skErr) skErr.innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); }
}catch(_){ if(skErr) skErr.innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); }
}finally{
loading = false;
if(pendingCb){ let next = pendingCb; pendingCb = null; await loadAll(next); }
}
}
let _dirtyOrderRenderBos = false;
function defaultRenderBos(){
renderRakit();
let bc = typeof document !== 'undefined' && document.getElementById ? document.getElementById('bosContent') : null;
if(!bc || !bc.classList || !bc.classList.contains('hidden')) hitungOmset();
let bs = typeof document !== 'undefined' && document.getElementById ? document.getElementById('bosStok') : null;
if(bs && bs.classList && !bs.classList.contains('hidden') && typeof window.muatRuangStok === 'function' && !window.muatRuangStok.__kmLazyStub){
  window.muatRuangStok();
}
let bg = typeof document !== 'undefined' && document.getElementById ? document.getElementById('bosGrow') : null;
if(bg && bg.classList && !bg.classList.contains('hidden') && typeof window.muatRuangGrow === 'function'){
  window.muatRuangGrow();
}
}
function handlerBos(ev, requestSync, meta, onRender){
if(!ev || !ev.type) return;
let renderFn = typeof onRender === 'function' ? onRender : defaultRenderBos;
let doSync = (sc) => {
if(typeof requestSync === 'function') requestSync(sc);
else loadAll(renderFn, sc);
};
let d = ev.data && typeof ev.data === 'object' ? ev.data : null;
let oid = d ? (d.$id || d.id || '') : '';
const applyOrderUpdate = (item) => {
let itemId = item && typeof item === 'object' ? (item.$id || item.id || '') : '';
if(!itemId) return false;
let idx = db.orders.findIndex(o => o.id === itemId);
if(idx >= 0){
db.orders[idx] = mergePartialOrderBos(db.orders[idx], item);
_dirtyOrderRenderBos = true;
return true;
} else if(item.meja !== undefined && item.menu !== undefined){
db.orders.push(mapOrderRowBos(item));
_dirtyOrderRenderBos = true;
return true;
}
return false;
};
if(ev.type === 'order_created'){
if(!oid || d.meja === undefined || d.menu === undefined){ doSync('om'); return; }
if(!db.orders.some(o => o.id === oid)){
db.orders.push(mapOrderRowBos(d));
}
_dirtyOrderRenderBos = true;
} else if(ev.type === 'order_batch_updated'){
let list = d && Array.isArray(d.orders) ? d.orders : null;
if(!list || !list.length){ doSync('om'); return; }
let valid = list.every(item => {
let itemId = item && typeof item === 'object' ? (item.$id || item.id || '') : '';
if(!itemId) return false;
return db.orders.some(o => o.id === itemId) || (item.meja !== undefined && item.menu !== undefined);
});
if(!valid){ doSync('om'); return; }
for(let i = 0; i < list.length; i++) applyOrderUpdate(list[i]);
} else if(ev.type === 'order_updated'){
if(!applyOrderUpdate(d)){ doSync('om'); return; }
} else if(ev.type === 'order_deleted'){
if(!oid){ doSync('om'); return; }
let idx = db.orders.findIndex(o => o.id === oid);
if(idx >= 0){
db.orders.splice(idx, 1);
_dirtyOrderRenderBos = true;
}
} else if(ev.type === 'menu_batch_updated'){
if(!applyMenuPatchListBos(d.menus, d.versi_menu)){ doSync('menus'); return; }
} else if(ev.type === 'menu_updated'){
if(!applyMenuPatchListBos(d && (d.id || d.$id) ? [d] : [], d && d.versi_menu)){ doSync('menus'); return; }
} else if(ev.type === 'menu_created' || ev.type === 'menu_deleted'){
doSync('menus');
} else if(/^(meja|staf|dapur)_/.test(ev.type) || ev.type === 'setting_changed' || ev.type === 'pengaturan_changed'){
if(ev.type === 'setting_changed'){
let kp = d && typeof d.keyPrefix === 'string' ? d.keyPrefix : '';
if(!kp || kp === 'mata_uang' || kp === 'tz' || kp === 'negara' || kp === 'pajak') syncPengaturanLiveBos(renderFn);
if(kp === 'printer' && typeof syncPrinterDariServerBos === 'function') syncPrinterDariServerBos().then(() => { if(typeof tampilPrinterBos === 'function') tampilPrinterBos(); });
if((kp === 'mode_restoran' || kp === 'kiosk_config' || kp === 'menu_qr_config') && typeof muatModeRestoranBos === 'function') muatModeRestoranBos();
if(kp === 'tampilkan_pelayan' && typeof muatTampilkanPelayanBos === 'function') muatTampilkanPelayanBos();
}
doSync('all');
} else if(ev.type === 'log_created'){
if(typeof loadLogs === 'function') loadLogs();
} else if(ev.type === 'payment_issue'){
if(typeof muatMasalahPembayaranBos === 'function') muatMasalahPembayaranBos();
}
if((!meta || meta.isLast) && _dirtyOrderRenderBos){
_dirtyOrderRenderBos = false;
renderFn();
snapshotAtBos = Date.now();
try{ localStorage.setItem('km_cache_bos_' + KODE, JSON.stringify({ ...db, at: snapshotAtBos, versi_menu: versiMenuBos, cachedAt: snapshotAtBos })); }catch(e){}
renderCacheStatusBos();
}
}
let _syncSettingBosPromise = null;
function syncPengaturanLiveBos(renderFn){
  if(_syncSettingBosPromise) return _syncSettingBosPromise;
  _syncSettingBosPromise = (async () => {
    try{
      let negRes = null;
      let tasks = [];
      if(typeof window !== 'undefined' && typeof window.syncNegaraDariServer === 'function'){
        tasks.push(window.syncNegaraDariServer(KODE).then(r => { negRes = r; return r; }));
      }
      if(typeof window !== 'undefined' && typeof window.syncMataUangDariServer === 'function'){
        tasks.push(window.syncMataUangDariServer(KODE));
      }
      if(typeof window !== 'undefined' && typeof window.syncTimezoneDariServer === 'function'){
        tasks.push(window.syncTimezoneDariServer(KODE));
      }
      if(typeof window !== 'undefined' && typeof window.syncPajakDariServer === 'function'){
        tasks.push(window.syncPajakDariServer(KODE));
      }
      if(tasks.length) await Promise.all(tasks);
      if(negRes && negRes.ok && negRes.negara){
        negaraAktifBos = negRes;
        if(typeof renderInfoNegaraBos === 'function') renderInfoNegaraBos(negRes);
      }
      if(typeof window !== 'undefined' && typeof window.tampilMataUangBos === 'function'){
        window.tampilMataUangBos();
      }
      if(typeof tampilTimezoneBos === 'function') tampilTimezoneBos();
      if(typeof tampilPajakBos === 'function') tampilPajakBos();
      if(typeof renderFn === 'function') renderFn();
    }catch(_){}
    finally{
      _syncSettingBosPromise = null;
    }
  })();
  return _syncSettingBosPromise;
}
function mapMenuRowBos(x){
  let cara = (x.cara_stok === 'resep' || x.cara_stok === 'tidak') ? x.cara_stok : 'porsi';
  let base = { id: x.$id || x.id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur, kategori: String(x.kategori || 'Makanan'), stok: cara === 'porsi' ? parseStok(x.stok) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '', cara_stok: cara, tampil_sisa_katalog: cara === 'porsi' && Number(x.tampil_sisa_katalog) === 1 ? 1 : 0, ambang_menipis: (cara === 'porsi' && x.ambang_menipis !== null && x.ambang_menipis !== undefined && String(x.ambang_menipis).trim() !== '' && Number.isFinite(Number(x.ambang_menipis)) && Number(x.ambang_menipis) >= 0) ? Math.floor(Number(x.ambang_menipis)) : null, ditandai_habis: Number(x.ditandai_habis) === 1, ditandai_habis_oleh: x.ditandai_habis_oleh || '', ditandai_habis_pada: x.ditandai_habis_pada || '' };
  if(base.cara_stok === 'resep'){
    base.dari_bahan = Boolean(x.dari_bahan);
    base.cukup_porsi = x.cukup_porsi !== undefined ? (x.cukup_porsi === null ? null : Math.max(0, parseStok(x.cukup_porsi))) : null;
    base.pembatas = Array.isArray(x.pembatas) ? x.pembatas : [];
    base.berbagi = Boolean(x.berbagi);
    base.berbagi_bahan = Array.isArray(x.berbagi_bahan) ? x.berbagi_bahan : [];
    base.modal_otomatis = true;
    if(x.modal_lengkap !== undefined){
      base.modal_lengkap = Boolean(x.modal_lengkap);
      base.modal_resep = x.modal_lengkap && x.modal_resep !== null && x.modal_resep !== undefined ? toAngka(x.modal_resep) : null;
      base.modal_bahan_kurang = Array.isArray(x.modal_bahan_kurang) ? x.modal_bahan_kurang : [];
      base.modal_belum_ada_resep = Boolean(x.modal_belum_ada_resep);
      if(base.modal_lengkap && base.modal_resep !== null) base.modal = base.modal_resep;
    }
  }
  return base;
}
function applyMenuPatchListBos(list, versiMenu){
  if(!Array.isArray(list) || !list.length) return false;
  for(let i = 0; i < list.length; i++){
    let x = list[i];
    let mid = x && (x.id || x.$id);
    if(!mid || x.nama === undefined) return false;
  }
  for(let i = 0; i < list.length; i++){
    let mapped = mapMenuRowBos(list[i]);
    let idx = db.menus.findIndex(m => m.id === mapped.id);
    if(idx >= 0) db.menus[idx] = mapped;
    else db.menus.push(mapped);
  }
  let vNum = Number(versiMenu || (list[0] && list[0].versi_menu) || 0);
  if(vNum > 0 && vNum >= versiMenuBos){
    versiMenuBos = vNum;
    try{ if(KODE) localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuBos)); }catch(_){}
  }
  _dirtyOrderRenderBos = true;
  return true;
}
function startPush(cb){
if(unsubscribe) unsubscribe();
const onRender = typeof cb === 'function' ? cb : defaultRenderBos;
_dirtyOrderRenderBos = false;
if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.start === 'function'){
window.KMSubscribe.start({
kode: KODE,
role: 'bos',
token: getShopToken,
sync: (scope) => loadAll(onRender, scope || 'all'),
applyEvent: (ev, requestSync, meta) => handlerBos(ev, requestSync, meta, onRender),
statusEl: 'statusRealtime'
});
unsubscribe = () => {
_dirtyOrderRenderBos = false;
if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){
window.KMSubscribe.stop();
}
};
} else {
unsubscribe = () => { _dirtyOrderRenderBos = false; };
}
}
function tutupGateBos(){
localStorage.removeItem('bos_pin_ok_' + KODE);
localStorage.removeItem('km_sesi_bos_' + KODE);
if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'bos');
let pg = document.getElementById('pinGate');
let bc = document.getElementById('bosContent');
if(pg) pg.classList.remove('hidden');
if(bc) bc.classList.add('hidden');
if(unsubscribe){ unsubscribe(); unsubscribe = null; }
}
function kunciPinKey(){ return 'pin_kunci_' + KODE; }
function gagalPinKey(){ return 'pin_gagal_' + KODE; }
function cekKunciPin(){
try{
let sampai = parseInt(localStorage.getItem(kunciPinKey()) || '0', 10);
if(sampai > Date.now()){
let sisa = Math.ceil((sampai - Date.now()) / 1000);
let m = Math.floor(sisa / 60), d = sisa % 60;
let el = document.getElementById('pinError');
if(el) el.innerText = TT('bos_pin_terkunci_coba','Terkunci. Coba lagi ') + (m > 0 ? m + ' ' + TT('bos_menit_lbl','menit') + ' ' : '') + d + ' ' + TT('detik','detik') + '.';
let btn = document.getElementById('btnBukaBos');
if(btn) btn.disabled = true;
setTimeout(cekKunciPin, 1000);
return true;
}
let btn2 = document.getElementById('btnBukaBos');
if(btn2) btn2.disabled = false;
if(sampai) localStorage.removeItem(kunciPinKey());
}catch(e){}
return false;
}
function getLangTokoBos(){
  var raw = '';
  try{
    if(typeof window.getBahasa === 'function') raw = window.getBahasa();
    else if(typeof localStorage !== 'undefined') raw = localStorage.getItem('bahasa_hp') || '';
  }catch(_){}
  var s = String(raw || '').trim().toLowerCase();
  if(s === 'id' || s.indexOf('id-') === 0 || s.indexOf('id_') === 0) return 'id';
  if(s === 'en' || s.indexOf('en-') === 0 || s.indexOf('en_') === 0) return 'en';
  if(s === 'ms' || s.indexOf('ms-') === 0 || s.indexOf('ms_') === 0) return 'ms';
  return 'ms';
}
function getTeksK1Bos(key){
  var lang = getLangTokoBos();
  var t = {
    pin_bos_6: {
      id: 'PIN Bos harus 6 angka. Contoh: 123456.',
      ms: 'PIN Bos mesti 6 digit. Contoh: 123456.',
      en: 'Bos PIN must be 6 digits. Example: 123456.'
    },
    pin_lock_15: {
      id: 'Salah PIN 5 kali. Warung ini dikunci 15 menit. Coba lagi nanti.',
      ms: 'Salah PIN 5 kali. Kedai ini dikunci 15 minit. Cuba lagi nanti.',
      en: 'Wrong PIN 5 times. This shop is locked for 15 minutes. Try again later.'
    },
    mig_title: { id: 'Keamanan PIN Bos', ms: 'Keselamatan PIN Bos', en: 'Bos PIN Security' },
    mig_desc: {
      id: 'Keamanan ditingkatkan. Silakan buat PIN baru 6 angka untuk Bos.',
      ms: 'Keselamatan ditingkatkan. Sila buat PIN baru 6 digit untuk Bos.',
      en: 'Security improved. Please create a new 6-digit PIN for Bos.'
    },
    mig_lbl1: { id: 'PIN Baru (6 angka)', ms: 'PIN Baru (6 digit)', en: 'New PIN (6 digits)' },
    mig_lbl2: { id: 'Ulangi PIN Baru (6 angka)', ms: 'Ulang PIN Baru (6 digit)', en: 'Repeat New PIN (6 digits)' },
    mig_btn: { id: 'Simpan PIN 6 Angka', ms: 'Simpan PIN 6 Digit', en: 'Save 6-Digit PIN' },
    mig_mismatch: {
      id: 'Kedua PIN baru harus sama.',
      ms: 'Kedua-dua PIN baru mesti sama.',
      en: 'Both new PINs must match.'
    },
    mig_logout: { id: 'Keluar', ms: 'Log Keluar', en: 'Log Out' },
    mig_ok: {
      id: 'PIN Bos 6 angka berhasil disimpan.',
      ms: 'PIN Bos 6 digit berjaya disimpan.',
      en: '6-digit Bos PIN saved successfully.'
    },
    lapor_btn: { id: 'Lapor Masalah', ms: 'Lapor Masalah', en: 'Report Problem' },
    lapor_lbl_jenis: { id: 'Jenis Masalah', ms: 'Jenis Masalah', en: 'Problem Type' },
    lapor_lbl_isi: { id: 'Jelaskan Masalah', ms: 'Terangkan Masalah', en: 'Describe the Problem' },
    lapor_ph_isi: {
      id: 'Ceritakan singkat apa yang terjadi...',
      ms: 'Ceritakan ringkas apa yang berlaku...',
      en: 'Briefly describe what happened...'
    },
    lapor_lbl_foto: {
      id: 'Foto (Opsional — hanya pratinjau)',
      ms: 'Foto (Pilihan — pratonton sahaja)',
      en: 'Photo (Optional — preview only)'
    },
    lapor_foto_reminder: {
      id: 'Foto tidak ikut terkirim otomatis. Selepas tekan Kirim, lampirkan foto ini secara manual di Email / Telegram.',
      ms: 'Foto tidak dihantar automatik. Selepas tekan Hantar, lampirkan foto ini secara manual di Email / Telegram.',
      en: 'Photo is not sent automatically. After pressing Send, attach this photo manually in Email / Telegram.'
    },
    lapor_riwayat: { id: 'Riwayat Laporan', ms: 'Sejarah Laporan', en: 'Report History' },
    lapor_kosong: { id: 'Belum ada laporan.', ms: 'Belum ada laporan.', en: 'No reports yet.' },
    lapor_tutup: { id: 'Tutup', ms: 'Tutup', en: 'Close' },
    lapor_email_btn: { id: 'Kirim via Email', ms: 'Hantar via Emel', en: 'Send via Email' },
    lapor_tg_btn: { id: 'Kirim via Telegram', ms: 'Hantar via Telegram', en: 'Send via Telegram' },
    lapor_isi_wajib: {
      id: 'Tulis penjelasan masalah dulu.',
      ms: 'Tulis penerangan masalah dahulu.',
      en: 'Please describe the problem first.'
    },
    lapor_saving: { id: 'Menyimpan laporan...', ms: 'Menyimpan laporan...', en: 'Saving report...' },
    lapor_email_ok: {
      id: 'Laporan tersimpan ({id}). Membuka aplikasi Email...',
      ms: 'Laporan disimpan ({id}). Membuka aplikasi Emel...',
      en: 'Report saved ({id}). Opening Email app...'
    },
    lapor_tg_ok: {
      id: 'Laporan tersimpan ({id}) & teks disalin! Tempel di Telegram.',
      ms: 'Laporan disimpan ({id}) & teks disalin! Tampal di Telegram.',
      en: 'Report saved ({id}) & text copied! Paste in Telegram.'
    },
    lapor_foto_err: {
      id: 'Gagal memproses pratinjau foto.',
      ms: 'Gagal memproses pratonton foto.',
      en: 'Failed to preview photo.'
    }
  };
  var row = t[key];
  return row ? (row[lang] || row.ms) : '';
}
function getJenisMasalahOptionsBos(){
  var lang = getLangTokoBos();
  var opts = {
    id: ['Kasir Error', 'Stok Salah', 'Laporan Salah', 'Bayar / Lisensi', 'Lainnya'],
    ms: ['Juruwang Ralat', 'Stok Salah', 'Laporan Salah', 'Bayar / Lesen', 'Lain-lain'],
    en: ['Cashier Error', 'Wrong Stock', 'Wrong Report', 'Payment / License', 'Other']
  };
  return opts[lang] || opts.ms;
}
function mustUpgradePinKeyBos(){ return 'km_must_upgrade_pin_' + KODE; }
function bukaModalMigrasiPinBos(){
  var m = document.getElementById('modalMigrasiPinBos');
  if(!m) return;
  var j = document.getElementById('migPinJudulBos'); if(j) j.textContent = getTeksK1Bos('mig_title');
  var d = document.getElementById('migPinDescBos'); if(d) d.textContent = getTeksK1Bos('mig_desc');
  var l1 = document.getElementById('migPinLbl1Bos'); if(l1) l1.textContent = getTeksK1Bos('mig_lbl1');
  var l2 = document.getElementById('migPinLbl2Bos'); if(l2) l2.textContent = getTeksK1Bos('mig_lbl2');
  var b1 = document.getElementById('btnSimpanMigPinBos'); if(b1) b1.textContent = getTeksK1Bos('mig_btn');
  var b2 = document.getElementById('btnLogoutMigPinBos'); if(b2) b2.textContent = getTeksK1Bos('mig_logout');
  var e = document.getElementById('migPinErrBos'); if(e) e.textContent = '';
  m.style.display = 'flex';
  if(m.classList) m.classList.add('open');
}
async function simpanMigrasiPinBos(){
  var p1 = String((document.getElementById('migPinBaru1Bos') || {}).value || '').trim();
  var p2 = String((document.getElementById('migPinBaru2Bos') || {}).value || '').trim();
  var errEl = document.getElementById('migPinErrBos');
  var btn = document.getElementById('btnSimpanMigPinBos');
  if(!/^\d{6}$/.test(p1)){
    if(errEl) errEl.textContent = getTeksK1Bos('pin_bos_6');
    return;
  }
  if(p1 !== p2){
    if(errEl) errEl.textContent = getTeksK1Bos('mig_mismatch');
    return;
  }
  if(btn) btn.disabled = true;
  if(errEl) errEl.textContent = '';
  try{
    await window.updatePinBos(KODE, p1);
    try{ sessionStorage.removeItem(mustUpgradePinKeyBos()); }catch(_){}
    if(LISENSI) LISENSI.has_pin_bos = true;
    localStorage.removeItem('pin_bos_' + KODE);
    localStorage.removeItem(gagalPinKey());
    var m = document.getElementById('modalMigrasiPinBos');
    if(m){ if(m.classList) m.classList.remove('open'); m.style.display = 'none'; }
    var i1 = document.getElementById('migPinBaru1Bos'); if(i1) i1.value = '';
    var i2 = document.getElementById('migPinBaru2Bos'); if(i2) i2.value = '';
    tampilFeedbackBos('success', getTeksK1Bos('mig_ok'));
    await bootAuthenticatedBos();
    await tulisLog('UPGRADE_PIN_BOS_6', 'PIN BOS ditingkatkan 4 -> 6 angka', '', '');
  }catch(e){
    if(errEl) errEl.textContent = (e && e.message) || getTeksK1Bos('pin_bos_6');
  }finally{
    if(btn) btn.disabled = false;
  }
}
window.simpanMigrasiPinBos = simpanMigrasiPinBos;

// Kontak diambil persis dari bayar-lisensi.js:16-17 (tanpa WhatsApp / tanpa email lain)
const LAPOR_TELEGRAM_ADMIN = 'kasirmudah';
const LAPOR_EMAIL_ADMIN = 'admin@kasirmudah.app';
let _laporFotoPreviewMetaBos = '';
let _lastErrorBos = '';
window.addEventListener('unhandledrejection', function(ev){
  try{
    var r = ev && ev.reason;
    if(r && r.message) _lastErrorBos = String(r.message).slice(0, 300);
  }catch(_){}
});
function terapkanTeksLaporBos(){
  var btnTxt = document.getElementById('txtBtnLaporMasalahBos'); if(btnTxt) btnTxt.textContent = getTeksK1Bos('lapor_btn');
  var j = document.getElementById('laporJudulBos'); if(j) j.textContent = getTeksK1Bos('lapor_btn');
  var lj = document.getElementById('laporLblJenisBos'); if(lj) lj.textContent = getTeksK1Bos('lapor_lbl_jenis');
  var li = document.getElementById('laporLblIsiBos'); if(li) li.textContent = getTeksK1Bos('lapor_lbl_isi');
  var isi = document.getElementById('laporIsiBos'); if(isi) isi.placeholder = getTeksK1Bos('lapor_ph_isi');
  var lf = document.getElementById('laporLblFotoBos'); if(lf) lf.textContent = getTeksK1Bos('lapor_lbl_foto');
  var rm = document.getElementById('laporFotoReminderBos'); if(rm) rm.textContent = getTeksK1Bos('lapor_foto_reminder');
  var rw = document.getElementById('laporRiwayatJudulBos'); if(rw) rw.textContent = getTeksK1Bos('lapor_riwayat');
  var bt = document.getElementById('btnTutupLaporBos'); if(bt) bt.textContent = getTeksK1Bos('lapor_tutup');
  var be = document.getElementById('btnKirimLaporEmailBos'); if(be) be.textContent = getTeksK1Bos('lapor_email_btn');
  var bg = document.getElementById('btnKirimLaporTgBos'); if(bg) bg.textContent = getTeksK1Bos('lapor_tg_btn');
  var sel = document.getElementById('laporJenisBos');
  if(sel && sel.options.length === 0){
    getJenisMasalahOptionsBos().forEach(function(lbl){
      var opt = document.createElement('option');
      opt.value = lbl;
      opt.textContent = lbl;
      sel.appendChild(opt);
    });
  }
}
function bukaModalLaporMasalahBos(){
  terapkanTeksLaporBos();
  var sel = document.getElementById('laporJenisBos');
  if(sel){
    sel.innerHTML = '';
    getJenisMasalahOptionsBos().forEach(function(lbl){
      var opt = document.createElement('option');
      opt.value = lbl;
      opt.textContent = lbl;
      sel.appendChild(opt);
    });
  }
  var st = document.getElementById('laporStatusMsgBos'); if(st) st.textContent = '';
  var m = document.getElementById('modalLaporMasalahBos');
  if(m){ m.style.display = 'flex'; if(m.classList) m.classList.add('open'); }
  muatRiwayatLaporBos();
}
function tutupModalLaporMasalahBos(){
  var m = document.getElementById('modalLaporMasalahBos');
  if(m){ if(m.classList) m.classList.remove('open'); m.style.display = 'none'; }
}
function onPilihFotoLaporBos(input){
  var wrap = document.getElementById('laporFotoPreviewWrapBos');
  var img = document.getElementById('laporFotoPreviewImgBos');
  var meta = document.getElementById('laporFotoMetaBos');
  var st = document.getElementById('laporStatusMsgBos');
  var file = input && input.files && input.files[0];
  if(!file){
    if(wrap) wrap.classList.add('hidden');
    _laporFotoPreviewMetaBos = '';
    return;
  }
  try{
    var reader = new FileReader();
    reader.onload = function(ev){
      var rawImg = new Image();
      rawImg.onload = function(){
        var maxSide = 1280;
        var w = rawImg.width, h = rawImg.height;
        if(w > maxSide || h > maxSide){
          var scale = maxSide / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(rawImg, 0, 0, w, h);
        var q = 0.78;
        var dataUrl = canvas.toDataURL('image/jpeg', q);
        while(dataUrl.length * 0.75 > 950 * 1024 && q > 0.35){
          q -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', q);
        }
        var kb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
        if(img) img.src = dataUrl;
        if(meta) meta.textContent = w + 'x' + h + ' • ~' + kb + ' KB';
        if(wrap) wrap.classList.remove('hidden');
        _laporFotoPreviewMetaBos = kb + ' KB';
      };
      rawImg.onerror = function(){ if(st) st.textContent = getTeksK1Bos('lapor_foto_err'); };
      rawImg.src = String(ev.target.result || '');
    };
    reader.onerror = function(){ if(st) st.textContent = getTeksK1Bos('lapor_foto_err'); };
    reader.readAsDataURL(file);
  }catch(_){
    if(st) st.textContent = getTeksK1Bos('lapor_foto_err');
  }
}
async function muatRiwayatLaporBos(){
  var box = document.getElementById('laporRiwayatListBos');
  if(!box || !KODE) return;
  try{
    var res = await apiPost('/api/lapor/list', { kode_warung: KODE });
    var rows = (res && Array.isArray(res.rows)) ? res.rows : [];
    if(!rows.length){
      box.innerHTML = '<div class="muted">' + esc(getTeksK1Bos('lapor_kosong')) + '</div>';
      return;
    }
    box.innerHTML = rows.map(function(r){
      var tgl = String(r.created_at || '').slice(0, 16).replace('T', ' ');
      return '<div style="padding:8px 0;border-bottom:1px solid var(--line-soft)">'
        + '<div><b>' + esc(r.jenis || '-') + '</b> • <span class="mono">' + esc(r.id || '-') + '</span></div>'
        + '<div style="margin:2px 0;white-space:pre-wrap">' + esc(r.isi || '') + '</div>'
        + '<small class="muted">' + esc(tgl) + '</small>'
        + '</div>';
    }).join('');
  }catch(_){
    box.innerHTML = '<div class="muted">' + esc(getTeksK1Bos('lapor_kosong')) + '</div>';
  }
}
async function kirimLaporMasalahBos(kanal){
  var jenisEl = document.getElementById('laporJenisBos');
  var isiEl = document.getElementById('laporIsiBos');
  var st = document.getElementById('laporStatusMsgBos');
  var jenis = jenisEl ? String(jenisEl.value || '').trim() : '';
  var isi = isiEl ? String(isiEl.value || '').trim() : '';
  if(!isi){
    if(st) st.textContent = getTeksK1Bos('lapor_isi_wajib');
    if(isiEl && isiEl.focus) isiEl.focus();
    return;
  }
  var lang = getLangTokoBos();
  var bEmail = document.getElementById('btnKirimLaporEmailBos');
  var bTg = document.getElementById('btnKirimLaporTgBos');
  if(bEmail) bEmail.disabled = true;
  if(bTg) bTg.disabled = true;
  if(st) st.textContent = getTeksK1Bos('lapor_saving');
  try{
    var res = await apiPost('/api/lapor/create', {
      kode_warung: KODE,
      jenis: jenis,
      isi: isi,
      error_terakhir: _lastErrorBos || '',
      bahasa: lang
    });
    var idLap = (res && res.id) || '-';
    var namaWarung = (LISENSI && (LISENSI.nama_warung || LISENSI.kode_warung)) || KODE;
    var waktuTxt = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
    var prefixJudul = lang === 'en' ? 'Report Problem' : 'Lapor Masalah';
    var subj = prefixJudul + ' - ' + namaWarung + ' - ' + KODE + ' - ' + jenis;
    var bodyLines = [
      (lang === 'en' ? 'Shop Code' : (lang === 'ms' ? 'Kod Kedai' : 'Kode Warung')) + ': ' + KODE,
      (lang === 'en' ? 'Shop Name' : (lang === 'ms' ? 'Nama Kedai' : 'Nama Warung')) + ': ' + namaWarung,
      (lang === 'en' ? 'Time' : (lang === 'ms' ? 'Masa' : 'Waktu')) + ': ' + waktuTxt,
      (lang === 'en' ? 'Type' : 'Jenis') + ': ' + jenis,
      (lang === 'en' ? 'Message' : (lang === 'ms' ? 'Penerangan' : 'Deskripsi')) + ': ' + isi,
      (lang === 'en' ? 'Last Error' : (lang === 'ms' ? 'Ralat Terakhir' : 'Error Terakhir')) + ': ' + (_lastErrorBos || '-'),
      (lang === 'en' ? 'Report ID' : 'ID Laporan') + ': ' + idLap,
      '',
      getTeksK1Bos('lapor_foto_reminder')
    ];
    if(kanal === 'email'){
      var mailtoHref = 'mailto:' + LAPOR_EMAIL_ADMIN + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(bodyLines.join('\n'));
      if(st) st.textContent = getTeksK1Bos('lapor_email_ok').replace('{id}', idLap);
      window.location.href = mailtoHref;
    }else{
      var tgText = prefixJudul + ' - ' + namaWarung + ' - ' + KODE + ' - ' + jenis + ' - ' + isi + ' - ' + idLap;
      try{
        if(navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(tgText);
        else {
          var ta = document.createElement('textarea');
          ta.value = tgText; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        }
      }catch(_){}
      if(st) st.textContent = getTeksK1Bos('lapor_tg_ok').replace('{id}', idLap);
      window.open('https://t.me/' + LAPOR_TELEGRAM_ADMIN, '_blank', 'noopener');
    }
    if(isiEl) isiEl.value = '';
    await muatRiwayatLaporBos();
  }catch(e){
    _lastErrorBos = String((e && e.message) || '').slice(0, 300);
    if(st) st.textContent = (e && e.message) || 'Error';
  }finally{
    if(bEmail) bEmail.disabled = false;
    if(bTg) bTg.disabled = false;
  }
}
window.bukaModalLaporMasalahBos = bukaModalLaporMasalahBos;
window.tutupModalLaporMasalahBos = tutupModalLaporMasalahBos;
window.onPilihFotoLaporBos = onPilihFotoLaporBos;
window.muatRiwayatLaporBos = muatRiwayatLaporBos;
window.kirimLaporMasalahBos = kirimLaporMasalahBos;

function bukaGateBos(){
_handling401Bos = false;
localStorage.setItem('bos_pin_ok_' + KODE, '1');
localStorage.setItem('km_sesi_bos_' + KODE, '1');
localStorage.setItem('peran_dipilih', 'bos');
document.getElementById('pinGate').classList.add('hidden');
document.getElementById('bosContent').classList.remove('hidden');
var btnLapor = document.getElementById('btnLaporMasalahBos');
if(btnLapor){ btnLapor.hidden = false; terapkanTeksLaporBos(); }
hitungOmset();
setTimeout(autoArsip45Hari, 1500);
}
async function cekPin(){
if(cekKunciPin()) return;
let inp = document.getElementById('inputPin');
let input = (inp ? inp.value : '').trim();
let errEl = document.getElementById('pinError');
let btn = document.getElementById('btnBukaBos');
if(LISENSI && LISENSI.has_pin_bos === false){
  if(!/^\d{6}$/.test(input)){
    if(errEl) errEl.innerText = getTeksK1Bos('pin_bos_6');
    return;
  }
}else if(!/^\d{6}$/.test(input) && !/^\d{4}$/.test(input)){
  if(errEl) errEl.innerText = getTeksK1Bos('pin_bos_6');
  return;
}
if(btn) btn.disabled = true;
if(errEl) errEl.innerText = '';
try{
  if(LISENSI && LISENSI.has_pin_bos === false){
    await window.updatePinBos(KODE, input);
    LISENSI.has_pin_bos = true;
    localStorage.removeItem('pin_bos_' + KODE);
    localStorage.removeItem(gagalPinKey());
    if(inp) inp.value = '';
    await bootAuthenticatedBos();
    await tulisLog('PIN_BOS_BARU', 'PIN BOS dibuat pertama kali', '', '');
    return;
  }
  let res = await apiPost('/api/auth/login-pin', { kode_warung: KODE, pin: input, peran: 'bos' }, { noAuth: true, noClearOn401: true });
  if(res.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(KODE, res.settings);
  if(typeof window.tampilMataUangBos === 'function') window.tampilMataUangBos();
  if(res.token && window.kmSetShopToken) window.kmSetShopToken(KODE, 'bos', res.token);
  else if(res.token) localStorage.setItem('km_token_bos_' + KODE, res.token);
  localStorage.removeItem(gagalPinKey());
  if(inp) inp.value = '';
  if(res.mustUpgradePin){
    try{ sessionStorage.setItem(mustUpgradePinKeyBos(), '1'); }catch(_){}
    bukaModalMigrasiPinBos();
    return;
  }
  try{ sessionStorage.removeItem(mustUpgradePinKeyBos()); }catch(_){}
  await bootAuthenticatedBos();
}catch(e){
  if(e && e.data && e.data.noPinSet){
    if(!/^\d{6}$/.test(input)){
      if(errEl) errEl.innerText = getTeksK1Bos('pin_bos_6');
      return;
    }
    try{
      await window.updatePinBos(KODE, input);
      if(LISENSI) LISENSI.has_pin_bos = true;
      localStorage.removeItem(gagalPinKey());
      if(inp) inp.value = '';
      await bootAuthenticatedBos();
      await tulisLog('PIN_BOS_BARU', 'PIN BOS dibuat pertama kali', '', '');
      return;
    }catch(e2){
      if(errEl) errEl.innerText = TT('bos_gagal_simpan_pin','Gagal simpan PIN: ') + e2.message;
      return;
    }
  }
  if(e && e.status === 429){
    let sec = (e.data && e.data.retryAfterSec) || 900;
    localStorage.setItem(kunciPinKey(), String(Date.now() + sec * 1000));
    if(errEl) errEl.innerText = (e.data && e.data.error) || getTeksK1Bos('pin_lock_15');
    cekKunciPin();
  }else if(errEl){
    errEl.innerText = e.message || 'PIN salah!';
  }
  if(inp) inp.value = '';
}finally{
  if(btn && !cekKunciPin()) btn.disabled = false;
}
}
async function gantiPin(btnEl){
let btn = resolveActionBtn(btnEl, 'btnGantiPin');
let inp = document.getElementById('pinBaru');
let infoEl = document.getElementById('pinInfo');
let b = (inp ? inp.value : '').trim();
if(!b || !/^\d{6}$/.test(b)){
  let msg = getTeksK1Bos('pin_bos_6');
  if(infoEl) infoEl.innerText = msg;
  tampilFeedbackBos('error', msg);
  alert(msg);
  if(inp && typeof inp.focus === 'function') inp.focus();
  return;
}
if(!confirm(TT('bos_konfirm_tukar_pin_a','Tukar PIN Pemilik jadi "') + b + TT('bos_konfirm_tukar_pin_b','"? Semua perangkat ikut PIN baru ini.'))) return;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
if(infoEl) infoEl.innerText = TT('bos_menyimpan_pin_baru','Menyimpan PIN baru...');
tampilFeedbackBos('loading', TT('bos_menyimpan_pin_pemilik','Menyimpan PIN Pemilik baru...'));
try{
await window.updatePinBos(KODE, b);
try{ sessionStorage.removeItem(mustUpgradePinKeyBos()); }catch(_){}
if(LISENSI) LISENSI.has_pin_bos = true;
localStorage.removeItem('pin_bos_' + KODE);
localStorage.removeItem(gagalPinKey());
await tulisLog('GANTI_PIN_BOS', 'PIN BOS ditukar', '', '');
if(infoEl) infoEl.innerText = TT('bos_pin_baru_disimpan','PIN baru disimpan.');
if(inp) inp.value = '';
let okMsg = TT('bos_pin_pemilik_tersimpan','PIN Pemilik baru berhasil disimpan.');
tampilFeedbackBos('success', okMsg);
}catch(e){
if(infoEl) infoEl.innerText = TT('bos_gagal_ganti_pin','Gagal ganti PIN') + ': ' + ((e && e.message) || 'Error');
tanganiErrorBos(e, TT('bos_gagal_ganti_pin','Gagal ganti PIN'), btn);
}finally{
setBtnBusy(btn, false);
}
}
async function simpanBahasaBosKeServer(b){
  if(!KODE) return;
  let safe = String(b || '').trim().toLowerCase();
  if(safe !== 'ms' && safe !== 'id' && safe !== 'en') return;
  try{
    await apiPost('/api/grow/bahasa', { kode_warung: KODE, bahasa: safe });
  }catch(_){}
}
if(typeof window !== 'undefined'){
  window.simpanBahasaBosKeServer = simpanBahasaBosKeServer;
}
var _scriptPromisesBos = {};
function ensureScriptOnceBos(src, isReadyFn, errLabel){
if(typeof isReadyFn === 'function' && isReadyFn()) return Promise.resolve(true);
if(_scriptPromisesBos[src]) return _scriptPromisesBos[src];
var p = new Promise(function(resolve, reject){
if(typeof document === 'undefined' || !document.createElement){
delete _scriptPromisesBos[src];
reject(new Error(errLabel || ('Gagal memuat ' + src)));
return;
}
var s = document.createElement('script');
s.src = src;
s.async = true;
var done = false;
var timer = setTimeout(function(){
if(done) return;
done = true;
delete _scriptPromisesBos[src];
reject(new Error((errLabel || src) + ' timeout'));
}, 8000);
s.onload = function(){
if(done) return;
done = true;
clearTimeout(timer);
if(typeof isReadyFn === 'function' && !isReadyFn()){
delete _scriptPromisesBos[src];
reject(new Error((errLabel || src) + ' tidak siap'));
return;
}
resolve(true);
};
s.onerror = function(){
if(done) return;
done = true;
clearTimeout(timer);
try{ if(s.parentNode) s.parentNode.removeChild(s); }catch(_){}
delete _scriptPromisesBos[src];
reject(new Error(errLabel || ('Gagal memuat ' + src)));
};
(document.head || document.body || document.documentElement).appendChild(s);
});
_scriptPromisesBos[src] = p;
return p;
}
function ensureOtpBos(){
return ensureScriptOnceBos(
'otp.js',
function(){ return Boolean(window.OTP && typeof window.OTP.kirimOTP === 'function' && typeof window.OTP.buatSesiOTP === 'function'); },
TT('bos_modul_otp_belum_siap','Modul OTP belum siap')
);
}
function ensureBosKatalogLoaded(){
return ensureScriptOnceBos(
'bos-katalog.js?v=13.1',
function(){ return typeof window.loadPengaturan === 'function' && typeof window.simpanPengaturanKatalog === 'function' && !window.simpanPengaturanKatalog.__kmLazyStub; },
TT('bos_gagal_muat_katalog','Gagal memuat pengaturan Menu Digital. Periksa koneksi internet.')
);
}
function ensureBosEinvoiceLoaded(){
return ensureScriptOnceBos(
'bos-einvoice.js?v=13.6',
function(){ return typeof window.muatEinvoiceBos === 'function' && !window.muatEinvoiceBos.__kmLazyStub; },
TT('bos_gagal_muat_einvoice','Gagal memuat fitur e-Invoice. Periksa koneksi internet.')
);
}
function ensureBosGrowLoaded(){
return ensureScriptOnceBos(
'bos-grow.js?v=13.5',
function(){ return typeof window.muatRuangGrow === 'function' && !window.muatRuangGrow.__kmLazyStub; },
TT('bos_gagal_muat_grow','Gagal memuat fitur Grow AI. Periksa koneksi internet.')
);
}
function ensureBosSupplierLoaded(){
return ensureScriptOnceBos(
'bos-supplier.js?v=13.6',
function(){ return typeof window.muatHutangRingkasanBos === 'function' && !window.muatHutangRingkasanBos.__kmLazyStub; },
TT('bos_gagal_muat_supplier','Gagal memuat fitur Supplier & Pembelian. Periksa koneksi internet.')
);
}
function ensureBosAbsensiLoaded(){
return ensureScriptOnceBos(
'bos-absensi.js?v=13.4',
function(){ return typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub; },
TT('bos_gagal_muat_absensi','Gagal memuat fitur Absensi, Jadwal & Komisi. Periksa koneksi internet.')
);
}
function ensureBosAkunUangLoaded(){
return ensureScriptOnceBos(
'bos-akun-uang.js?v=13.5',
function(){ return typeof window.muatAkunUangBos === 'function' && !window.muatAkunUangBos.__kmLazyStub; },
TT('bos_gagal_muat_akun_uang','Gagal memuat fitur Akun Uang & Mutasi. Periksa koneksi internet.')
);
}
function ensureBosBiayaLoaded(){
return ensureScriptOnceBos(
'bos-biaya.js?v=13.5',
function(){ return typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub; },
TT('bos_gagal_muat_biaya','Gagal memuat fitur Biaya & Laporan Keuangan. Periksa koneksi internet.')
);
}
function ensureBosSaluranLoaded(){
return ensureScriptOnceBos(
'bos-saluran.js?v=13.4',
function(){ return typeof window.muatSaluranBos === 'function' && !window.muatSaluranBos.__kmLazyStub; },
TT('bos_gagal_muat_saluran','Gagal memuat fitur Saluran Penjualan. Periksa koneksi internet.')
);
}
function ensureBosStokLoaded(){
return ensureScriptOnceBos(
'bos-stok.js?v=13.6',
function(){ return typeof window.muatRuangStok === 'function' && !window.muatRuangStok.__kmLazyStub; },
TT('bos_gagal_muat_stok','Gagal memuat fitur Ruang Stok & Resep. Periksa koneksi internet.')
);
}
var _supplierWarmScheduled = false;
function _jadwalkanHangatSupplierBos(){
if(_supplierWarmScheduled) return;
if(typeof window === 'undefined' || typeof document === 'undefined' || !document.createElement) return;
if(typeof window.muatHutangRingkasanBos === 'function' && !window.muatHutangRingkasanBos.__kmLazyStub) return;
_supplierWarmScheduled = true;
var run = function(){
ensureBosSupplierLoaded().then(function(){
if(typeof window.muatHutangRingkasanBos === 'function' && !window.muatHutangRingkasanBos.__kmLazyStub){
window.muatHutangRingkasanBos().catch(function(){});
}
}).catch(function(){});
};
if(typeof window.requestIdleCallback === 'function'){
window.requestIdleCallback(run, { timeout: 2000 });
}else{
setTimeout(run, 1500);
}
}
var _biayaWarmScheduled = false;
function _jadwalkanHangatBiayaBos(){
if(_biayaWarmScheduled) return;
if(typeof window === 'undefined' || typeof document === 'undefined' || !document.createElement) return;
if(typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub) return;
_biayaWarmScheduled = true;
var run = function(){
ensureBosBiayaLoaded().then(function(){
if(typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub){
window.muatKeuanganBos().catch(function(){});
}
}).catch(function(){});
};
if(typeof window.requestIdleCallback === 'function'){
window.requestIdleCallback(run, { timeout: 2000 });
}else{
setTimeout(run, 1500);
}
}
var _stokWarmScheduled = false;
function _jadwalkanHangatStokBos(){
if(_stokWarmScheduled) return;
if(typeof window === 'undefined' || typeof document === 'undefined' || !document.createElement) return;
if(typeof window.cekSemakPagiBos === 'function' && !window.cekSemakPagiBos.__kmLazyStub) return;
_stokWarmScheduled = true;
var run = function(){
ensureBosStokLoaded().then(function(){
if(typeof window.cekSemakPagiBos === 'function' && !window.cekSemakPagiBos.__kmLazyStub){
window.cekSemakPagiBos();
}
}).catch(function(){});
};
if(typeof window.requestIdleCallback === 'function'){
window.requestIdleCallback(run, { timeout: 2000 });
}else{
setTimeout(run, 1500);
}
}
function _setEinvoiceStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeEinvoiceLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setEinvoiceStatusText(statusId, loadingTxt);
try{
await ensureBosEinvoiceLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_einvoice','Gagal memuat fitur e-Invoice. Periksa koneksi internet.');
if(statusId) _setEinvoiceStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setGrowStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeGrowLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setGrowStatusText(statusId, loadingTxt);
try{
await ensureBosGrowLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_grow','Gagal memuat fitur Grow AI. Periksa koneksi internet.');
if(statusId) _setGrowStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setSupplierStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeSupplierLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setSupplierStatusText(statusId, loadingTxt);
try{
await ensureBosSupplierLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_supplier','Gagal memuat fitur Supplier & Pembelian. Periksa koneksi internet.');
if(statusId) _setSupplierStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setAbsensiStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeAbsensiLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setAbsensiStatusText(statusId, loadingTxt);
try{
await ensureBosAbsensiLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_absensi','Gagal memuat fitur Absensi, Jadwal & Komisi. Periksa koneksi internet.');
if(statusId) _setAbsensiStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setAkunUangStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeAkunUangLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setAkunUangStatusText(statusId, loadingTxt);
try{
await ensureBosAkunUangLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_akun_uang','Gagal memuat fitur Akun Uang & Mutasi. Periksa koneksi internet.');
if(statusId) _setAkunUangStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setBiayaStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeBiayaLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setBiayaStatusText(statusId, loadingTxt);
try{
await ensureBosBiayaLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_biaya','Gagal memuat fitur Biaya & Laporan Keuangan. Periksa koneksi internet.');
if(statusId) _setBiayaStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setSaluranStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeSaluranLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setSaluranStatusText(statusId, loadingTxt);
try{
await ensureBosSaluranLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_saluran','Gagal memuat fitur Saluran Penjualan. Periksa koneksi internet.');
if(statusId) _setSaluranStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
function _setStokStatusText(targetId, text){
var el = document.getElementById(targetId);
if(el) el.textContent = text;
}
function _makeStokLazyStub(fnName, statusId){
var stub = async function(){
var args = Array.prototype.slice.call(arguments);
var loadingTxt = TT('bos_memuat','Memuat...');
if(statusId) _setStokStatusText(statusId, loadingTxt);
try{
await ensureBosStokLoaded();
}catch(err){
var errTxt = (err && err.message) || TT('bos_gagal_muat_stok','Gagal memuat fitur Ruang Stok & Resep. Periksa koneksi internet.');
if(statusId) _setStokStatusText(statusId, errTxt);
return null;
}
var real = window[fnName];
if(typeof real === 'function' && real !== stub && !real.__kmLazyStub){
return real.apply(window, args);
}
return null;
};
stub.__kmLazyStub = true;
return stub;
}
if(typeof window !== 'undefined'){
window.ensureOtpBos = ensureOtpBos;
window.ensureBosKatalogLoaded = ensureBosKatalogLoaded;
window.ensureBosEinvoiceLoaded = ensureBosEinvoiceLoaded;
window.ensureBosGrowLoaded = ensureBosGrowLoaded;
window.ensureBosSupplierLoaded = ensureBosSupplierLoaded;
window.ensureBosAbsensiLoaded = ensureBosAbsensiLoaded;
window.ensureBosAkunUangLoaded = ensureBosAkunUangLoaded;
window.ensureBosBiayaLoaded = ensureBosBiayaLoaded;
window.ensureBosSaluranLoaded = ensureBosSaluranLoaded;
window.ensureBosStokLoaded = ensureBosStokLoaded;
[
['toggleEinvoiceFieldsByNegara', 'einvoicePajakInfo'],
['muatEinvoiceConfigBos', 'einvoicePajakInfo'],
['simpanEinvoicePajakBos', 'einvoicePajakInfo'],
['muatMyInvoisConfigBos', 'myinvoisConfigInfo'],
['simpanMyInvoisConfigBos', 'myinvoisConfigInfo'],
['muatMyInvoisSubmissionsBos', 'myinvoisSubmissionsList'],
['kirimMyInvoisBos', 'einvoiceRekapStatus'],
['muatEinvoiceReminderBos', null],
['muatEinvoiceRekapBos', 'einvoiceRekapBody'],
['unduhEinvoiceCsvBos', 'einvoiceRekapStatus'],
['unduhEinvoiceTemplateCsvBos', 'einvoiceRekapStatus'],
['unduhEinvoiceBulanLaluDariBanner', 'einvoiceRekapStatus'],
['muatEinvoiceBos', 'einvoiceRekapBody'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeEinvoiceLazyStub(pair[0], pair[1]);
}
});
[
['muatRuangGrow', 'growMetaInfo'],
['renderRuangGrow', 'growMetaInfo'],
['renderGrowJamChartHtml', null],
['formatAngkaGrow1', null],
['muatSaranGrow', 'growSaranInfo'],
['renderSaranGrow', 'growSaranInfo'],
['periksaSaranGrow', 'growSaranInfo'],
['terimaSaranGrow', 'growSaranInfo'],
['bukaAbaikanSaranGrow', 'growSaranInfo'],
['tutupAbaikanSaranGrow', 'growSaranInfo'],
['kirimAbaikanSaranGrow', 'growSaranInfo'],
['formatAkibatSaranGrow', null],
['renderBriefingGrow', 'growBriefingMeta'],
['renderMingguanGrow', 'growMingguanMeta'],
['responBriefingGrow', 'growBriefingMeta'],
['getBahasaAktifGrow', null],
['renderSelectGrow', 'growSelectMeta'],
['mulaiSelectGrow', 'growSelectMeta'],
['pilihSelectGrow', 'growSelectMeta'],
['tidakCocokSelectGrow', 'growSelectMeta'],
['kembaliSelectGrow', 'growSelectMeta'],
['tutupSelectGrow', 'growSelectMeta'],
['responSelectGrow', 'growSelectMeta'],
['bukaDemoGrow', 'growMetaInfo'],
['pilihDemoGrow', 'growMetaInfo'],
['langkahDemoGrow', 'growMetaInfo'],
['tutupDemoGrow', 'growMetaInfo'],
['pergiBeliDariDemo', 'growMetaInfo'],
['renderGrowLocked', 'growMetaInfo'],
['renderGrowOnboarding', 'growMetaInfo'],
['renderDemoGrow', 'growMetaInfo'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeGrowLazyStub(pair[0], pair[1]);
}
});
[
['muatSupplierBos', 'listSupplierBos'],
['bukaModalSupplier', 'listSupplierBos'],
['tutupModalSupplier', null],
['simpanSupplierBos', 'supModalErr'],
['toggleSupplierBos', 'listSupplierBos'],
['muatPembelianBos', 'listPembelianBos'],
['bukaModalPembelian', 'listPembelianBos'],
['tutupModalPembelian', null],
['onUbahCaraBayarPembelian', null],
['tambahBarisPembelian', null],
['hapusBarisPembelian', null],
['onUbahBarisPembelian', null],
['simpanPembelianBos', 'pmbModalErr'],
['bukaModalBatalPembelian', 'listPembelianBos'],
['tutupModalBatalPembelian', null],
['konfirmBatalPembelianBos', 'pmbBatalErr'],
['muatHutangRingkasanBos', 'listHutangSupplierBos'],
['bukaRuangHutangBos', 'listHutangSupplierBos'],
['bukaModalBayarHutang', 'listHutangSupplierBos'],
['tutupModalBayarHutang', null],
['simpanBayarHutangBos', 'htgBayarErr'],
['bukaModalBatalBayar', 'listHutangSupplierBos'],
['tutupModalBatalBayar', null],
['konfirmBatalBayarBos', 'htgBatalBayarErr'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeSupplierLazyStub(pair[0], pair[1]);
}
});
[
['muatAbsensiBos', 'absensiBosSummary'],
['bukaKoreksiAbsen', 'koreksiAbsenErr'],
['tutupKoreksiAbsen', null],
['simpanKoreksiAbsen', 'koreksiAbsenErr'],
['bukaModalJadwal', 'jadwalModalErr'],
['tutupModalJadwal', null],
['muatJadwalStafBos', 'jadwalModalErr'],
['onGantiStafJadwal', null],
['onToggleHariJadwal', null],
['simpanJadwalStaf', 'jadwalModalErr'],
['muatKomisiBos', 'komisiBosSummary'],
['bukaModalKomisi', 'komisiModalErr'],
['tutupModalKomisi', null],
['simpanKomisiStaf', 'komisiModalErr'],
['bukaModalSinkronMenu', 'sinkronMenuSummary'],
['tutupModalSinkronMenu', null],
['muatPreviewSinkronMenu', 'sinkronMenuSummary'],
['terapkanSinkronMenu', 'sinkronMenuErr'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeAbsensiLazyStub(pair[0], pair[1]);
}
});
[
['muatAkunUangBos', 'listAkunUangBos'],
['bukaModalAkunUang', 'listAkunUangBos'],
['tutupModalAkunUang', null],
['simpanAkunUangBos', 'akunModalErr'],
['toggleAkunUangBos', 'listAkunUangBos'],
['bukaModalTransferAkun', 'listAkunUangBos'],
['tutupModalTransferAkun', null],
['simpanTransferAkunBos', 'trfModalErr'],
['bukaModalMutasiAkun', 'listAkunUangBos'],
['tutupModalMutasiAkun', null],
['muatMutasiAkunBos', 'listMutasiAkunBos'],
['bukaBoxBatalTransfer', 'listMutasiAkunBos'],
['batalTransferAkunBos', 'listMutasiAkunBos'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeAkunUangLazyStub(pair[0], pair[1]);
}
});
[
['gantiTabLaporanKeu', 'laporanLabaRugiBody'],
['muatKeuanganBos', 'listBiayaBos'],
['bukaModalBiaya', 'listBiayaBos'],
['tutupModalBiaya', null],
['simpanBiayaBos', 'biayaModalErr'],
['bukaModalKategoriBiaya', 'listBiayaBos'],
['tutupModalKategoriBiaya', null],
['simpanKategoriBiayaBos', 'biayaKatModalErr'],
['bukaModalBatalBiaya', 'listBiayaBos'],
['tutupModalBatalBiaya', null],
['konfirmBatalBiayaBos', 'batalBiayaErr'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeBiayaLazyStub(pair[0], pair[1]);
}
});
[
['muatSaluranConfigBos', 'saluranConfigInfo'],
['tambahSaluranCustomBos', 'saluranConfigInfo'],
['simpanSaluranConfigBos', 'saluranConfigInfo'],
['gantiModeRekapSaluranBos', 'saluranRekapBody'],
['muatSaluranRekapBos', 'saluranRekapBody'],
['muatSaluranBos', 'saluranRekapBody'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeSaluranLazyStub(pair[0], pair[1]);
}
});
[
['muatRuangStok', 'listStokMenu'],
['renderRuangStok', 'listStokMenu'],
['renderDaftarBahan', 'listBahanStok'],
['bukaSheetTambahStok', 'listStokMenu'],
['bukaSheetAturStok', 'listStokMenu'],
['bukaSheetTambahBahan', 'listBahanStok'],
['bukaSheetAturBahan', 'listBahanStok'],
['bukaSheetKurangBahan', 'listBahanStok'],
['tutupSheetKurangBahan', null],
['simpanKurangBahan', 'kurangBahanErr'],
['tutupSheetStok', null],
['simpanSheetStok', 'stokSheetErr'],
['toggleRiwayatMenuStok', 'listStokMenu'],
['toggleRiwayatBahanStok', 'listBahanStok'],
['toggleSebabLainStok', null],
['setCepatTambahStok', null],
['bukaSheetBahanBaru', 'listBahanStok'],
['tutupSheetBahanBaru', null],
['simpanBahanBaru', 'bahanBaruErr'],
['hapusBahanStok', 'listBahanStok'],
['bukaSheetRincianMenu', 'listStokMenu'],
['tutupSheetRincianMenu', null],
['tambahBarisRincian', null],
['ubahBarisRincian', null],
['hapusBarisRincian', null],
['simpanRincianMenu', 'rincianSheetErr'],
['hitungPerkiraanPorsiLayar', null],
['hitungDetailPerkiraanPorsiLayar', null],
['getSatuanSekeluargaLayar', null],
['bukaModalTukarCara', 'tukarCaraErr'],
['tutupModalTukarCara', null],
['tambahBarisTukarRincian', null],
['ubahBarisTukarRincian', null],
['hapusBarisTukarRincian', null],
['simpanTukarCara', 'tukarCaraErr'],
['cekSemakPagiBos', null],
['renderModalSemakPagi', null],
['pilihSemakHabis', null],
['pilihSemakSisa', null],
['ubahStokSemakSisa', null],
['betulkanMinusDariSemak', 'semakPagiErr'],
['lewatiSemakPagi', 'semakPagiErr'],
['selesaiSemakPagi', 'semakPagiErr'],
['bukaModalOpnameBos', 'stokOpnameHistoryCard'],
['ubahHargaBahanBos', 'listBahanStok'],
].forEach(function(pair){
if(typeof window[pair[0]] !== 'function'){
window[pair[0]] = _makeStokLazyStub(pair[0], pair[1]);
}
});
if(typeof window.simpanPengaturanKatalog !== 'function'){
var _lazySimpanKatalog = async function(btnEl){
var info = document.getElementById('katalogInfo');
if(info) info.textContent = TT('bos_memuat','Memuat...');
await ensureBosKatalogLoaded();
if(typeof window.simpanPengaturanKatalog === 'function' && window.simpanPengaturanKatalog !== _lazySimpanKatalog){
return window.simpanPengaturanKatalog(btnEl);
}
};
_lazySimpanKatalog.__kmLazyStub = true;
window.simpanPengaturanKatalog = _lazySimpanKatalog;
}
if(typeof window.uploadQrBayar !== 'function'){
var _lazyUploadQr = async function(input){
var info = document.getElementById('katalogInfo');
if(info) info.textContent = TT('bos_memuat','Memuat...');
await ensureBosKatalogLoaded();
if(typeof window.uploadQrBayar === 'function' && window.uploadQrBayar !== _lazyUploadQr){
return window.uploadQrBayar(input);
}
};
_lazyUploadQr.__kmLazyStub = true;
window.uploadQrBayar = _lazyUploadQr;
}
}
function tampilLupaPin(){
let box = document.getElementById('boxLupaPin');
box.classList.toggle('hidden');
let emailSimpan = localStorage.getItem('km_email') || '';
let elEmailLupa = document.getElementById('emailLupaPin');
if(emailSimpan && elEmailLupa && !elEmailLupa.value) elEmailLupa.value = emailSimpan;
if(!box.classList.contains('hidden')){
ensureOtpBos().catch(function(){});
}
}
async function kirimOtpLupaPin(){
let email = document.getElementById('emailLupaPin').value.trim().toLowerCase();
if(!email){ alert(TT('bos_isi_email_dulu','Isi Email dulu')); return; }
let infoEl = document.getElementById('lupaPinInfo');
try{
let lis = await window.cekLisensiByEmail(email);
if(!lis || lis.kode_warung !== KODE){ alert(TT('bos_email_bukan_pemilik','Email ini bukan pemilik warung ini.')); return; }
if(infoEl) infoEl.innerText = TT('bos_memuat','Memuat...');
await ensureOtpBos();
await window.OTP.kirimOTP(email);
if(infoEl) infoEl.innerText = TT('bos_otp_dikirim_ke','OTP dikirim ke') + ' ' + email;
}catch(e){
if(infoEl) infoEl.innerText = e.message || '';
alert(e.message);
}
}
async function resetPinLupa(){
let otp = document.getElementById('otpLupaPin').value.trim();
let pinBaru = document.getElementById('pinBaruLupa').value.trim();
let email = document.getElementById('emailLupaPin').value.trim().toLowerCase();
if(!/^\d{6}$/.test(pinBaru)){ alert(getTeksK1Bos('pin_bos_6')); return; }
if(!otp){ alert(TT('bos_isi_otp_dulu','Isi OTP dulu')); return; }
let infoEl = document.getElementById('lupaPinInfo');
try{
if(!window.OTP || typeof window.OTP.buatSesiOTP !== 'function'){
if(infoEl) infoEl.innerText = TT('bos_memuat','Memuat...');
await ensureOtpBos();
}
if(!window.OTP || typeof window.OTP.buatSesiOTP !== 'function') throw new Error(TT('bos_modul_otp_belum_siap','Modul OTP belum siap'));
let otpSession = await window.OTP.buatSesiOTP(otp);
let emailCek = email || otpSession.email;
let lis = await window.cekLisensiByEmail(emailCek);
if(!lis || lis.kode_warung !== KODE) throw new Error(TT('bos_email_bukan_pemilik','Email bukan pemilik warung ini.'));
otpSession.email = emailCek;
await window.updatePinBos(KODE, pinBaru, { otpSession: otpSession });
if(LISENSI) LISENSI.has_pin_bos = true;
localStorage.removeItem(gagalPinKey());
localStorage.removeItem(kunciPinKey());
await tulisLog('RESET_PIN_LUPA', 'PIN BOS direset via OTP Email', '', '');
tampilFeedbackBos('success', TT('bos_pin_reset_ok','PIN baru disimpan. Silakan masuk pakai PIN baru.'));
document.getElementById('boxLupaPin').classList.add('hidden');
setVal('inputPin', '');
}catch(e){ alert(e.message); }
}
setTimeout(cekKunciPin, 500);
const BOS_HASH_TABS = ['dashboard','rakit','stok','grow','pengaturan','log'];
function _bacaHashTabBos(){
  try{
    var h = String((typeof location !== 'undefined' && location.hash) || '').replace(/^#/, '').trim().toLowerCase();
    return BOS_HASH_TABS.indexOf(h) !== -1 ? h : '';
  }catch(_){ return ''; }
}
function gantiTabBos(t, opts){
if(BOS_HASH_TABS.indexOf(t) === -1) t = 'dashboard';
if(!(opts && opts.fromHash)){
  try{
    var curH = String((typeof location !== 'undefined' && location.hash) || '').replace(/^#/, '').trim().toLowerCase();
    if(curH !== t && typeof location !== 'undefined') location.hash = '#' + t;
  }catch(_){}
}
if(typeof window.tutupTempatKhususBos === 'function') window.tutupTempatKhususBos();
if(typeof window.tutupTempatKhususStok === 'function') window.tutupTempatKhususStok();
if(typeof window.tutupTempatKhususRakit === 'function') window.tutupTempatKhususRakit();
if(typeof window.tutupTempatKhususGrow === 'function') window.tutupTempatKhususGrow();
if(typeof window.tutupTempatKhususPengaturan === 'function') window.tutupTempatKhususPengaturan();
var map={dashboard:'bosDashboard',rakit:'bosRakit',stok:'bosStok',grow:'bosGrow',pengaturan:'bosPengaturan',log:'bosLog'};
Object.keys(map).forEach(function(k){ var el=document.getElementById(map[k]); if(el) el.classList.toggle('hidden', k!==t); });
['sideDashboard','sideRakit','sideStok','sideGrow','sidePengaturan','sideLog','barDashboard','barRakit','barStok','barGrow','barPengaturan','barLog','barLainnya'].forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.remove('active'); });
var act={dashboard:['sideDashboard','barDashboard'],rakit:['sideRakit','barRakit'],stok:['sideStok','barStok'],grow:['sideGrow','barGrow','barLainnya'],pengaturan:['sidePengaturan','barPengaturan'],log:['sideLog','barLog','barLainnya']};
(act[t]||[]).forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.add('active'); });
if(t === 'dashboard'){ hitungOmset(); if(typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub) window.muatAbsensiBos(); if(typeof window.muatKomisiBos === 'function' && !window.muatKomisiBos.__kmLazyStub) window.muatKomisiBos(); if(typeof window.muatHutangRingkasanBos === 'function' && !window.muatHutangRingkasanBos.__kmLazyStub) window.muatHutangRingkasanBos().catch(function(){}); if(typeof window.muatAkunUangBos === 'function' && !window.muatAkunUangBos.__kmLazyStub) window.muatAkunUangBos().catch(function(){}); if(typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub) window.muatKeuanganBos().catch(function(){}); if(typeof window.muatEinvoiceBos === 'function' && !window.muatEinvoiceBos.__kmLazyStub) window.muatEinvoiceBos().catch(function(){}); if(typeof window.muatSaluranBos === 'function' && !window.muatSaluranBos.__kmLazyStub) window.muatSaluranBos().catch(function(){}); }
if(t === 'rakit'){ renderRakit(); ensureBosKatalogLoaded().catch(function(){}); }
if(t === 'stok' && typeof window.muatRuangStok === 'function') window.muatRuangStok();
if(t === 'grow' && typeof window.muatRuangGrow === 'function') window.muatRuangGrow();
if(t === 'pengaturan'){
  var _katInfoEl = document.getElementById('katalogInfo');
  if(typeof window.loadPengaturan !== 'function' && _katInfoEl) _katInfoEl.textContent = TT('bos_memuat','Memuat...');
  ensureBosKatalogLoaded().then(function(){
    if(typeof window.syncJatahKatalog === 'function') window.syncJatahKatalog();
    if(typeof window.loadPengaturan === 'function') window.loadPengaturan();
    if(typeof renderQR === 'function') renderQR();
  }).catch(function(err){
    if(_katInfoEl) _katInfoEl.textContent = (err && err.message) || TT('bos_gagal_muat_katalog','Gagal memuat pengaturan Menu Digital. Periksa koneksi internet.');
  });
  renderQR(); muatTampilkanPelayanBos(); muatModeRestoranBos(); muatNegaraBos(); muatGatewayBos(); muatMasalahPembayaranBos(); muatLoyaltyBos(); if(typeof muatTautanLayarTvBos === 'function') muatTautanLayarTvBos().catch(function(){}); if(typeof muatStatusLayarPelangganBos === 'function') muatStatusLayarPelangganBos(); if(typeof window.muatEinvoiceConfigBos === 'function' && !window.muatEinvoiceConfigBos.__kmLazyStub) window.muatEinvoiceConfigBos().catch(function(){}); if(typeof window.muatSaluranConfigBos === 'function' && !window.muatSaluranConfigBos.__kmLazyStub) window.muatSaluranConfigBos().catch(function(){});
}
if(t === 'log') loadLogs();
if(typeof window.syncHubDashboardBos === 'function') window.syncHubDashboardBos();
}
async function terapkanTanggal(){
let v = document.getElementById('filterTanggal').value;
if(!v) return alert(TT('bos_pilih_tanggal','Pilih tanggal!'));
tanggalDipilih = v; tanggalDari = ''; tanggalSampai = '';
if(typeof window._tulisBosView === 'function') window._tulisBosView({ tanggalDipilih: v, tanggalDari: '', tanggalSampai: '' });
try{
  await Promise.all([
    muatOrdersLaporanBos(v, v),
    loadRingkasanOrderBos(v, dbOrdersCutoffIso),
    (typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub ? window.muatAbsensiBos() : Promise.resolve()),
    (typeof window.muatKomisiBos === 'function' && !window.muatKomisiBos.__kmLazyStub ? window.muatKomisiBos() : Promise.resolve()),
    (typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub ? window.muatKeuanganBos() : Promise.resolve())
  ]);
}catch(e){ alert(TT('gagal','Gagal') + ': ' + e.message); }
hitungOmset();
}
async function terapkanRentang(){
let d = document.getElementById('filterDari').value, s = document.getElementById('filterSampai').value;
if(!d || !s) return alert(TT('bos_isi_dari_sampai','Isi Dari & Sampai!'));
if(d > s) return alert(TT('bos_dari_lebih_sampai','Tanggal Dari tidak boleh lebih besar dari Sampai!'));
tanggalDari = d; tanggalSampai = s; tanggalDipilih = '';
if(typeof window._tulisBosView === 'function') window._tulisBosView({ tanggalDipilih: '', tanggalDari: d, tanggalSampai: s });
try{
  await Promise.all([
    muatOrdersLaporanBos(d, s),
    loadRingkasanOrderBos(d, dbOrdersCutoffIso),
    (typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub ? window.muatAbsensiBos() : Promise.resolve()),
    (typeof window.muatKomisiBos === 'function' && !window.muatKomisiBos.__kmLazyStub ? window.muatKomisiBos() : Promise.resolve()),
    (typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub ? window.muatKeuanganBos() : Promise.resolve())
  ]);
}catch(e){ alert(TT('gagal','Gagal') + ': ' + e.message); }
hitungOmset();
}
async function resetTanggal(){
tanggalDipilih = ''; tanggalDari = ''; tanggalSampai = ''; kataCari = '';
ordersLaporanBos = null; ordersLaporanRangeKey = ''; ordersCariBos = null;
setVal('filterTanggal', '');
setVal('filterDari', '');
setVal('filterSampai', '');
setVal('inputCari', '');
if(typeof window._tulisBosView === 'function') window._tulisBosView({ tanggalDipilih: '', tanggalDari: '', tanggalSampai: '', kataCari: '' });
let hariIni = tanggalJakartaHariIni(0);
if(!ringkasanServerBos || ringkasanServerBos.tanggal !== hariIni){
  await loadRingkasanOrderBos(hariIni, dbOrdersCutoffIso);
}
if(typeof window.muatAbsensiBos === 'function' && !window.muatAbsensiBos.__kmLazyStub) window.muatAbsensiBos();
if(typeof window.muatKomisiBos === 'function' && !window.muatKomisiBos.__kmLazyStub) window.muatKomisiBos();
if(typeof window.muatKeuanganBos === 'function' && !window.muatKeuanganBos.__kmLazyStub) window.muatKeuanganBos().catch(function(){});
hitungOmset();
}
async function simpanKeuanganServer(tgl){
if(typeof navigator !== 'undefined' && navigator.onLine === false){
  throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
}
if(typeof window.simpanSettingServer !== 'function') return;
let target = toAngka(localStorage.getItem('target_' + KODE + '_' + tgl) || '0');
let kKey = 'harian_' + KODE + '_' + tgl;
let kasAwal = localStorage.getItem('kasAwal_' + kKey);
let kasFisik = localStorage.getItem('kasFisik_' + kKey);
let ok = await window.simpanSettingServer('keuangan_' + tgl, { target: target, kasAwal: kasAwal, kasFisik: kasFisik }, KODE);
if(ok === false) throw new Error(TT('bos_gagal_simpan_server','Gagal menyimpan ke server'));
}
async function syncKeuanganHariIni(tgl){
try{
if(typeof window.bacaSettingServer !== 'function') return;
let t = tgl || tanggalDipilih || tanggalJakartaHariIni(0);
let d = await window.bacaSettingServer('keuangan_' + t, KODE);
if(d && typeof d === 'object'){
if(d.target) localStorage.setItem('target_' + KODE + '_' + t, String(d.target));
let kKey = 'harian_' + KODE + '_' + t;
if(d.kasAwal !== null && d.kasAwal !== undefined) localStorage.setItem('kasAwal_' + kKey, String(d.kasAwal));
if(d.kasFisik !== null && d.kasFisik !== undefined) localStorage.setItem('kasFisik_' + kKey, String(d.kasFisik));
}
let sh = await window.bacaSettingServer('shift_' + t, KODE);
if(sh && typeof sh === 'object'){
localStorage.setItem('km_shift_' + KODE + '_' + t, JSON.stringify(sh));
}
}catch(e){}
}
async function simpanTarget(btnEl){
let btn = resolveActionBtn(btnEl, 'btnSimpanTarget');
if(tanggalDari && tanggalSampai) return alert(TT('bos_pilih_tanggal_dulu','Pilih 1 tanggal dulu!'));
let t = tanggalDipilih || tanggalJakartaHariIni(0);
let v = toAngka(document.getElementById('inputTarget').value); if(v <= 0) return alert(TT('bos_isi_target_positif','Isi target lebih dari 0!'));
let prev = localStorage.getItem('target_' + KODE + '_' + t);
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
try{
  localStorage.setItem('target_' + KODE + '_' + t, v);
  await simpanKeuanganServer(t);
  hitungOmset();
  tampilFeedbackBos('success', TT('bos_target_disimpan','Target harian disimpan.'));
}catch(e){
  if(prev === null) localStorage.removeItem('target_' + KODE + '_' + t);
  else localStorage.setItem('target_' + KODE + '_' + t, prev);
  hitungOmset();
  tanganiErrorBos(e, TT('bos_gagal_simpan_target','Gagal simpan target'), btn);
}finally{
  setBtnBusy(btn, false);
}
}
async function simpanKas(btnEl){
let btn = resolveActionBtn(btnEl, 'btnSimpanKas');
if(tanggalDari && tanggalSampai) return alert(TT('bos_pilih_tanggal_dulu','Pilih 1 tanggal dulu!'));
let t = tanggalDipilih || tanggalJakartaHariIni(0);
let k = 'harian_' + KODE + '_' + t;
let aRaw = document.getElementById('inputKasAwal').value; let fRaw = document.getElementById('inputKasFisik').value;
let prevA = localStorage.getItem('kasAwal_' + k);
let prevF = localStorage.getItem('kasFisik_' + k);
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
try{
  if(aRaw !== '') localStorage.setItem('kasAwal_' + k, Math.max(0, toAngka(aRaw)));
  if(fRaw !== '') localStorage.setItem('kasFisik_' + k, Math.max(0, toAngka(fRaw)));
  await simpanKeuanganServer(t);
  hitungOmset();
  tampilFeedbackBos('success', TT('bos_kas_disimpan','Data kas harian disimpan.'));
}catch(e){
  if(prevA === null) localStorage.removeItem('kasAwal_' + k);
  else localStorage.setItem('kasAwal_' + k, prevA);
  if(prevF === null) localStorage.removeItem('kasFisik_' + k);
  else localStorage.setItem('kasFisik_' + k, prevF);
  hitungOmset();
  tanganiErrorBos(e, TT('bos_gagal_simpan_kas','Gagal simpan kas'), btn);
}finally{
  setBtnBusy(btn, false);
}
}
function _getNegaraConfigBos(negaraOverride){
  let kd = String(negaraOverride || (negaraAktifBos && negaraAktifBos.negara) || (typeof window !== 'undefined' && typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '') : '') || '').trim().toUpperCase();
  if(typeof window !== 'undefined' && window.NEGARA_CONFIG && window.NEGARA_CONFIG[kd]){
    return window.NEGARA_CONFIG[kd];
  }
  return null;
}
function renderPajakOptionsBos(negaraKode){
  let cfg = _getNegaraConfigBos(negaraKode);
  let sel = document.getElementById('pajakMode');
  let customIn = document.getElementById('pajakLabelCustom');
  let persenIn = document.getElementById('pajakPersen');
  let cardTitle = document.getElementById('txtPajakCard');
  if(!cfg) return;
  if(sel){
    let prev = sel.value;
    let html =
      '<option value="auto">' + esc(TT('pajak_auto_negara','Otomatis')) + ' (' + esc(cfg.pajak_label) + ')</option>' +
      '<option value="' + escAttr(cfg.pajak_mode) + '">' + esc(cfg.nama + ' — ' + cfg.pajak_label) + '</option>' +
      '<option value="custom">' + esc(TT('pajak_custom','Tulis Sendiri')) + '</option>';
    sel.innerHTML = html;
    if(prev === 'auto' || prev === cfg.pajak_mode || prev === 'custom') sel.value = prev;
    else sel.value = cfg.pajak_mode;
  }
  if(customIn) customIn.placeholder = cfg.pajak_custom_contoh;
  if(persenIn) persenIn.placeholder = '0 (' + cfg.pajak_tarif_contoh + ')';
  if(cardTitle) cardTitle.textContent = TT('pajak_label_short','Pajak') + ' (' + cfg.pajak_label + ') & ' + TT('service_charge','Service Charge');
}
function toggleCustomPajak(){
  let cfg = _getNegaraConfigBos();
  let m = (document.getElementById('pajakMode') || {}).value;
  let w = document.getElementById('pajakCustomWrap');
  if(w) w.classList.toggle('hidden', m !== 'custom');
  let lbl = document.getElementById('lblPajakPersen');
  if(lbl){
    if(cfg) lbl.textContent = TT('pajak_persen_prefix','% Pajak') + ' (' + cfg.pajak_label + ')';
    else if(m === 'id') lbl.textContent = TT('bos_pajak_persen_ppn','% Pajak (Pajak Restoran)');
    else if(m === 'ms') lbl.textContent = TT('bos_pajak_persen_sst','% Pajak (SST)');
    else lbl.textContent = TT('pajak_persen_prefix','% Pajak');
  }
}
function tampilPajakBos(){
  if(typeof window.getPajakConfig !== 'function') return;
  let cfgNeg = _getNegaraConfigBos();
  renderPajakOptionsBos(cfgNeg ? cfgNeg.kode : '');
  let c = window.getPajakConfig(KODE);
  let mEl = document.getElementById('pajakMode');
  if(mEl){
    let allowedMode = (c.mode === 'auto' || c.mode === 'custom' || (cfgNeg && c.mode === cfgNeg.pajak_mode))
      ? c.mode
      : (cfgNeg ? cfgNeg.pajak_mode : 'auto');
    mEl.value = allowedMode;
  }
  let cEl = document.getElementById('pajakLabelCustom'); if(cEl) cEl.value = c.labelCustom || '';
  let pEl = document.getElementById('pajakPersen'); if(pEl) pEl.value = c.pajakPersen || '';
  let sEl = document.getElementById('servicePersen'); if(sEl) sEl.value = c.servicePersen || '';
  let tEl = document.getElementById('pajakTermasuk'); if(tEl) tEl.checked = !!c.termasukPajak;
  let dEl = document.getElementById('pajakServiceDineOnly'); if(dEl) dEl.checked = !!c.serviceHanyaDineIn;
  toggleCustomPajak();
  let lbl = typeof window.getLabelPajak === 'function' ? window.getLabelPajak(c) : (cfgNeg ? cfgNeg.pajak_label : 'Pajak');
  let info = document.getElementById('pajakInfo');
  if(info){
    info.textContent = (c.pajakPersen > 0 || c.servicePersen > 0)
      ? (lbl + ' ' + c.pajakPersen + '% • ' + TT('service_charge','Service') + ' ' + c.servicePersen + '%' + (c.termasukPajak ? ' (' + TT('bos_pajak_inklusif','inklusif') + ')' : '') + (c.serviceHanyaDineIn ? ' (' + TT('dine_in','Dine-In') + ')' : ''))
      : TT('pajak_nonaktif','Pajak: Nonaktif (0%)');
  }
}
async function simpanPajakBos(btnEl){
let btn = resolveActionBtn(btnEl, 'btnSimpanPajak');
let mode = (document.getElementById('pajakMode') || {}).value || 'auto';
let labelCustom = ((document.getElementById('pajakLabelCustom') || {}).value || '').trim();
let pajakPersen = Math.max(0, Math.min(100, toAngka((document.getElementById('pajakPersen') || {}).value || 0)));
let servicePersen = Math.max(0, Math.min(100, toAngka((document.getElementById('servicePersen') || {}).value || 0)));
let termasukPajak = !!((document.getElementById('pajakTermasuk') || {}).checked);
let serviceHanyaDineIn = !!((document.getElementById('pajakServiceDineOnly') || {}).checked);
let cfg = { mode, labelCustom, pajakPersen, servicePersen, termasukPajak, serviceHanyaDineIn };
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
try{
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
  }
  if(typeof window.simpanPajakKeServer === 'function'){
    let ok = await window.simpanPajakKeServer(cfg, KODE);
    if(ok === false) throw new Error(TT('bos_pajak_gagal_server','Gagal menyimpan pengaturan pajak ke server'));
  }
  tampilPajakBos();
  renderPanduanSetup();
  await tulisLog('SET_PAJAK', (window.getLabelPajak ? window.getLabelPajak(cfg) : 'Pajak') + ' ' + pajakPersen + '% Service ' + servicePersen + '%' + (serviceHanyaDineIn ? ' (Dine-In only)' : ''), '', '');
  let msg = TT('simpan_pajak_ok','Pengaturan Pajak disimpan & disinkronkan ke Kasir.');
  tampilFeedbackBos('success', msg);
  alert(msg);
}catch(e){
  tanganiErrorBos(e, TT('bos_pajak_gagal_simpan','Gagal simpan pajak'), btn);
}finally{
  setBtnBusy(btn, false);
}
}
function tampilHematBos(){
let aktif = typeof window.isHematWritesAktif === 'function' ? window.isHematWritesAktif(KODE) : true;
let chk = document.getElementById('hematWritesAktif');
if(chk) chk.checked = !!aktif;
let info = document.getElementById('hematWritesInfo');
if(info) info.textContent = aktif ? TT('hemat_status_on','Status: AKTIF (Hemat beban database ~40-60%)') : TT('hemat_status_off','Status: PENUH (Semua status Masak/Antar & semua log aktif)');
}
async function simpanHematBos(btnEl){
let btn = resolveActionBtn(btnEl, 'btnSimpanHemat');
let chk = document.getElementById('hematWritesAktif');
let aktif = chk ? !!chk.checked : true;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
try{
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
  }
  if(typeof window.simpanHematWritesKeServer === 'function'){
    let ok = await window.simpanHematWritesKeServer(aktif, KODE);
    if(ok === false) throw new Error(TT('bos_hemat_gagal_server','Gagal menyimpan mode hemat ke server'));
  }
  tampilHematBos();
  await tulisLog('SET_HEMAT_WRITES', aktif ? 'AKTIF' : 'PENUH', '', '');
  let msg = TT('hemat_simpan_ok','Pengaturan Mode Hemat disimpan & disinkronkan.');
  tampilFeedbackBos('success', msg);
  alert(msg);
}catch(e){
  tanganiErrorBos(e, TT('bos_hemat_gagal_simpan','Gagal simpan mode hemat'), btn);
}finally{
  setBtnBusy(btn, false);
}
}
const KM_RAWBT_PLAYSTORE_URL_BOS = 'https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter';
const KM_RAWBT_FALLBACK_MSG_BOS = 'Aplikasi RawBT belum terpasang. Install dulu dari Play Store, pairing printer Bluetooth sekali, baru bisa cetak.';
let _strukTerakhirBos = '';
let _rawbtFallbackTimerBos = null;
let _rawbtCleanupBos = null;
let _orderTerbaruMapBos = new Map();

function normalizePrinterConfigBos(raw){
  return {
    autoRawBT: Boolean(raw && (raw.autoRawBT === true || raw.autoRawBT === 1 || raw.autoRawBT === '1' || raw.autoRawBT === 'true')),
    paperWidth: Number(raw && raw.paperWidth) === 80 ? 80 : 58
  };
}
function getPrinterConfigBos(){
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(!kode) return { autoRawBT: false, paperWidth: 58 };
    let raw = localStorage.getItem('km_printer_' + kode);
    if(!raw) return { autoRawBT: false, paperWidth: 58 };
    return normalizePrinterConfigBos(JSON.parse(raw));
  }catch(_){
    return { autoRawBT: false, paperWidth: 58 };
  }
}
function setPrinterConfigBos(cfg){
  let norm = normalizePrinterConfigBos(cfg);
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(kode) localStorage.setItem('km_printer_' + kode, JSON.stringify(norm));
  }catch(_){}
  let m = document.getElementById('modalStrukBos');
  if(m && m.classList){
    if(norm.paperWidth === 80) m.classList.add('paper-80');
    else m.classList.remove('paper-80');
  }
  return norm;
}
async function syncPrinterDariServerBos(){
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(!kode || typeof window === 'undefined' || typeof window.bacaSettingServer !== 'function') return getPrinterConfigBos();
    let d = await window.bacaSettingServer('printer', kode);
    if(d && typeof d === 'object') return setPrinterConfigBos(d);
  }catch(_){}
  return getPrinterConfigBos();
}
function tampilPrinterBos(){
  let cfg = getPrinterConfigBos();
  let chk = document.getElementById('printerAutoRawBT');
  if(chk) chk.checked = !!cfg.autoRawBT;
  let sel = document.getElementById('printerPaperWidth');
  if(sel) sel.value = String(cfg.paperWidth);
  let info = document.getElementById('printerInfo');
  if(info){
    info.textContent = 'Kode ' + (KODE || '-') + ': Auto RawBT ' + (cfg.autoRawBT ? 'ON' : 'OFF') + ' • Lebar kertas ' + cfg.paperWidth + 'mm';
  }
}
async function simpanPrinterBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanPrinter');
  let chk = document.getElementById('printerAutoRawBT');
  let sel = document.getElementById('printerPaperWidth');
  let cfg = normalizePrinterConfigBos({
    autoRawBT: chk ? !!chk.checked : false,
    paperWidth: sel ? Number(sel.value) : 58
  });
  setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
  try{
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
    }
    if(typeof window.simpanSettingServer === 'function'){
      let ok = await window.simpanSettingServer('printer', cfg, KODE);
      if(ok === false) throw new Error('Gagal menyimpan pengaturan printer ke server.');
    }
    setPrinterConfigBos(cfg);
    tampilPrinterBos();
    await tulisLog('SET_PRINTER', 'Auto RawBT ' + (cfg.autoRawBT ? 'ON' : 'OFF') + ', ' + cfg.paperWidth + 'mm', '', '');
    let msg = 'Pengaturan printer (' + cfg.paperWidth + 'mm, Auto RawBT ' + (cfg.autoRawBT ? 'ON' : 'OFF') + ') disimpan untuk ' + KODE + '.';
    tampilFeedbackBos('success', msg);
  }catch(e){
    tanganiErrorBos(e, 'Gagal simpan pengaturan printer', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
const MODE_RESTORAN_STATE = {
  mode_restoran: 'tidak_layan_diri',
  kiosk_mode: 'pelayan',
  menu_qr_mode: 'pelayan',
  draft_mode: 'tidak_layan_diri',
  draft_kiosk: 'pelayan',
  draft_menu_qr: 'pelayan',
  source: 'default',
  pendingPayload: null,
};
function _getLangModeRestoran(){
  try{
    let l = String((typeof window !== 'undefined' && typeof window.getBahasa === 'function' ? window.getBahasa() : '') || localStorage.getItem('bahasa_hp') || '').trim().toLowerCase();
    if(l === 'ms' || l === 'id' || l === 'en') return l;
    let neg = String((LISENSI && LISENSI.negara) || (typeof window !== 'undefined' && typeof window.getNegaraWarung === 'function' ? window.getNegaraWarung(KODE) : '') || '').trim().toUpperCase();
    return neg === 'MY' ? 'ms' : 'id';
  }catch(_){
    return 'id';
  }
}
function _copyModeRestoran(){
  let lang = _getLangModeRestoran();
  let map = {
    id: {
      title: 'Mode Restoran',
      sub: 'Pilih cara pemesanan untuk Kios dan Menu Kode QR di toko ini. Data pesanan, meja, dapur, kasir, paket, kuota, dan harga tidak berubah.',
      layan_diri: 'Layan Diri',
      tidak_layan_diri: 'Tidak Layan Diri',
      campuran: 'Campuran',
      layan_diri_desc: 'Kios dan Menu Kode QR sama-sama layan diri (pelanggan pesan & bayar sendiri).',
      tidak_layan_diri_desc: 'Kios dan Menu Kode QR sama-sama ada pelayan (nilai awal untuk toko baru).',
      campuran_desc: 'Atur Kios dan Menu Kode QR secara terpisah sesuai kebutuhan toko.',
      campuran_warn: 'Perhatian: Mode ini Campuran. Cara pesan Kios dan Menu Kode QR bisa berbeda — pastikan staf memahami alurnya.',
      kios: 'Kios',
      menu_qr: 'Menu Kode QR',
      opt_pelayan: 'Ada Pelayan',
      opt_self: 'Layan Diri',
      btn_ubah: 'Ubah Mode',
      btn_simpan: 'Simpan Mode Restoran',
      modal_title: 'Konfirmasi Ganti Mode Restoran',
      modal_body: 'Ganti mode akan mengubah cara Kios dan Menu Kode QR jalan. Pelanggan harus memuat ulang halaman Kios atau Menu Kode QR setelah perubahan disimpan.',
      modal_batal: 'Batal',
      modal_setuju: 'Setuju & Simpan',
      summary_tpl: 'Perubahan: {from} → {to} ({kios}: {kVal}, {qr}: {qVal})',
      saved_ok: 'Mode Restoran disimpan: {mode}. Pelanggan perlu memuat ulang halaman Kios atau Menu Kode QR.',
      save_fail: 'Gagal menyimpan Mode Restoran.',
      no_change: 'Tidak ada perubahan mode restoran.',
      saving: 'Menyimpan...',
      offline_err: 'Tidak ada koneksi internet. Belum tersimpan, coba lagi.'
    },
    ms: {
      title: 'Mode Restoran',
      sub: 'Pilih cara pesanan untuk Kios dan Menu Kod QR di kedai ini. Data pesanan, meja, dapur, juruwang, pakej, kuota, dan harga tidak berubah.',
      layan_diri: 'Layan Diri',
      tidak_layan_diri: 'Tidak Layan Diri',
      campuran: 'Campuran',
      layan_diri_desc: 'Kios dan Menu Kod QR kedua-duanya layan diri (pelanggan pesan & bayar sendiri).',
      tidak_layan_diri_desc: 'Kios dan Menu Kod QR kedua-duanya ada pelayan (nilai awal untuk kedai baharu).',
      campuran_desc: 'Tetapkan Kios dan Menu Kod QR secara berasingan mengikut keperluan kedai.',
      campuran_warn: 'Perhatian: Mode ini Campuran. Cara pesan Kios dan Menu Kod QR boleh berbeza — pastikan staf memahami alirannya.',
      kios: 'Kios',
      menu_qr: 'Menu Kod QR',
      opt_pelayan: 'Ada Pelayan',
      opt_self: 'Layan Diri',
      btn_ubah: 'Tukar Mode',
      btn_simpan: 'Simpan Mode Restoran',
      modal_title: 'Sahkan Tukar Mode Restoran',
      modal_body: 'Tukar mode akan mengubah cara Kios dan Menu Kod QR berjalan. Pelanggan perlu memuat semula halaman Kios atau Menu Kod QR selepas perubahan disimpan.',
      modal_batal: 'Batal',
      modal_setuju: 'Setuju & Simpan',
      summary_tpl: 'Perubahan: {from} → {to} ({kios}: {kVal}, {qr}: {qVal})',
      saved_ok: 'Mode Restoran disimpan: {mode}. Pelanggan perlu memuat semula halaman Kios atau Menu Kod QR.',
      save_fail: 'Gagal menyimpan Mode Restoran.',
      no_change: 'Tiada perubahan mode restoran.',
      saving: 'Menyimpan...',
      offline_err: 'Tiada sambungan internet. Belum disimpan, cuba lagi.'
    },
    en: {
      title: 'Restaurant Mode',
      sub: 'Choose how ordering works for Kiosk and QR Code Menu. Orders, tables, kitchen, cashier, plan, quotas, and prices are unchanged.',
      layan_diri: 'Self-Service',
      tidak_layan_diri: 'Table Service',
      campuran: 'Mixed',
      layan_diri_desc: 'Both Kiosk and QR Code Menu use self-service (customers order & pay themselves).',
      tidak_layan_diri_desc: 'Both Kiosk and QR Code Menu use waiter service (default for new shops).',
      campuran_desc: 'Configure Kiosk and QR Code Menu independently.',
      campuran_warn: 'Notice: This is Mixed Mode. Kiosk and QR Code Menu may behave differently — make sure staff know the workflow.',
      kios: 'Kiosk',
      menu_qr: 'QR Code Menu',
      opt_pelayan: 'Waiter Service',
      opt_self: 'Self-Service',
      btn_ubah: 'Change Mode',
      btn_simpan: 'Save Restaurant Mode',
      modal_title: 'Confirm Restaurant Mode Change',
      modal_body: 'Changing the mode alters how Kiosk and QR Code Menu work. Customers must reload the Kiosk or QR Code Menu page after saving.',
      modal_batal: 'Cancel',
      modal_setuju: 'Confirm & Save',
      summary_tpl: 'Change: {from} → {to} ({kios}: {kVal}, {qr}: {qVal})',
      saved_ok: 'Restaurant Mode saved: {mode}. Customers must reload Kiosk or QR Code Menu.',
      save_fail: 'Failed to save Restaurant Mode.',
      no_change: 'No restaurant mode changes to save.',
      saving: 'Saving...',
      offline_err: 'No internet connection. Not saved, please try again.'
    }
  };
  return map[lang] || map.id;
}
function _labelModeRestoran(mode, copyOpt){
  let c = copyOpt || _copyModeRestoran();
  let m = String(mode || '').trim().toLowerCase();
  if(m === 'layan_diri') return c.layan_diri;
  if(m === 'campuran') return c.campuran;
  return c.tidak_layan_diri;
}
function _labelChannelModeRestoran(ch, copyOpt){
  let c = copyOpt || _copyModeRestoran();
  return String(ch || '').trim().toLowerCase() === 'self_service' ? c.opt_self : c.opt_pelayan;
}
function _terapkanKelasBadgeMode(el, mode){
  if(!el) return;
  el.className = 'mode-restoran-badge' + (mode === 'layan_diri' ? ' is-layan-diri' : (mode === 'campuran' ? ' is-campuran' : ''));
}
function renderModeRestoranBos(){
  let c = _copyModeRestoran();
  let setTxt = (id, val) => { let el = document.getElementById(id); if(el) el.textContent = val; };
  setTxt('dashModeRestoranTitle', c.title);
  setTxt('btnDashUbahModeRestoran', c.btn_ubah);
  setTxt('lblModeRestoranTitle', c.title);
  setTxt('lblModeRestoranSub', c.sub);
  setTxt('txtModeLayanDiriTitle', c.layan_diri);
  setTxt('txtModeLayanDiriDesc', c.layan_diri_desc);
  setTxt('txtModeTidakLayanDiriTitle', c.tidak_layan_diri);
  setTxt('txtModeTidakLayanDiriDesc', c.tidak_layan_diri_desc);
  setTxt('txtModeCampuranTitle', c.campuran);
  setTxt('txtModeCampuranDesc', c.campuran_desc);
  setTxt('modeRestoranCampuranWarn', c.campuran_warn);
  setTxt('lblModeRestoranKiosk', c.kios);
  setTxt('lblModeRestoranMenuQr', c.menu_qr);
  setTxt('btnSimpanModeRestoranBos', c.btn_simpan);
  setTxt('konfirmModeRestoranTitle', c.modal_title);
  setTxt('konfirmModeRestoranBody', c.modal_body);
  setTxt('btnBatalKonfirmModeRestoran', c.modal_batal);
  setTxt('btnSetujuKonfirmModeRestoran', c.modal_setuju);

  let activeMode = MODE_RESTORAN_STATE.mode_restoran || 'tidak_layan_diri';
  let activeLabel = _labelModeRestoran(activeMode, c);
  let dashBadge = document.getElementById('dashModeRestoranBadge');
  let setBadge = document.getElementById('badgeModeRestoranAktif');
  if(dashBadge){ dashBadge.textContent = activeLabel; _terapkanKelasBadgeMode(dashBadge, activeMode); }
  if(setBadge){ setBadge.textContent = activeLabel; _terapkanKelasBadgeMode(setBadge, activeMode); }
  setTxt(
    'dashModeRestoranDetail',
    c.kios + ': ' + _labelChannelModeRestoran(MODE_RESTORAN_STATE.kiosk_mode, c)
    + ' • ' + c.menu_qr + ': ' + _labelChannelModeRestoran(MODE_RESTORAN_STATE.menu_qr_mode, c)
  );

  let selK = document.getElementById('selModeRestoranKiosk');
  let selQ = document.getElementById('selModeRestoranMenuQr');
  let updateSelLabels = (sel) => {
    if(!sel || !sel.options) return;
    for(let i = 0; i < sel.options.length; i++){
      let o = sel.options[i];
      if(o.value === 'self_service') o.textContent = c.opt_self;
      if(o.value === 'pelayan') o.textContent = c.opt_pelayan;
    }
  };
  updateSelLabels(selK);
  updateSelLabels(selQ);
  if(selK) selK.value = MODE_RESTORAN_STATE.draft_kiosk === 'self_service' ? 'self_service' : 'pelayan';
  if(selQ) selQ.value = MODE_RESTORAN_STATE.draft_menu_qr === 'self_service' ? 'self_service' : 'pelayan';

  pilihModeRestoranUi(MODE_RESTORAN_STATE.draft_mode || activeMode);
  terapkanVisibilitasPelayanStafBos();
  if(typeof terapkanVisibilitasBtnLockBos === 'function') terapkanVisibilitasBtnLockBos();
  if(typeof renderAktifkanKioskBos === 'function') renderAktifkanKioskBos();
}
const KIOSK_APP_ORIGIN = 'https://app.kasirmudah.app';
const KIOSK_SETUP_SLOTS = ['Kiosk1', 'Kiosk2'];
let KIOSK_SETUP_CARA = 'qr';
let _kioskSalinTimer = null;
function deriveKioskShortCodeBos(kode, meja){
  let cleanKode = String(kode || '').trim().toUpperCase();
  let targetMeja = String(meja || '').trim().toLowerCase();
  if(!cleanKode || !targetMeja) return '';
  let used = {};
  for(let slot = 1; slot <= 10; slot++){
    let m = 'kiosk' + slot;
    let s = cleanKode + '|kiosk-short|' + m;
    let h = 2166136261 >>> 0;
    for(let i = 0; i < s.length; i++){
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    let n = h % 9000;
    while(used[n]) n = (n + 1) % 9000;
    used[n] = true;
    if(m === targetMeja) return String(1000 + n);
  }
  return '';
}
function getKioskSetupUrlBos(slot){
  let cleanKode = String(KODE || '').trim().toUpperCase();
  if(!cleanKode) return '';
  return KIOSK_APP_ORIGIN + '/kiosk.html?kode=' + encodeURIComponent(cleanKode) + '&meja=' + encodeURIComponent(slot);
}
function pilihKioskSetupCara(cara){
  let c = (cara === 'link' || cara === 'code') ? cara : 'qr';
  KIOSK_SETUP_CARA = c;
  let toggleBtn = (id, on) => {
    let el = document.getElementById(id);
    if(el && el.classList) el.classList.toggle('is-selected', !!on);
  };
  let togglePanel = (id, on) => {
    let el = document.getElementById(id);
    if(el && el.classList) el.classList.toggle('hidden', !on);
  };
  toggleBtn('btnKioskCaraQr', c === 'qr');
  toggleBtn('btnKioskCaraLink', c === 'link');
  toggleBtn('btnKioskCaraCode', c === 'code');
  togglePanel('panelKioskCaraQr', c === 'qr');
  togglePanel('panelKioskCaraLink', c === 'link');
  togglePanel('panelKioskCaraCode', c === 'code');
  if(c === 'qr') renderQrAktifkanKioskBos();
}
function renderQrAktifkanKioskBos(){
  let cleanKode = String(KODE || '').trim().toUpperCase();
  let drawOne = (idx, slot) => {
    let box = document.getElementById('kioskSetupQrBox' + idx);
    if(!box) return;
    box.innerHTML = '';
    if(!cleanKode){
      box.textContent = '-';
      return;
    }
    let url = getKioskSetupUrlBos(slot);
    if(typeof QRCode !== 'undefined'){
      new QRCode(box, { text: url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
    }else{
      box.textContent = TT('memuat_qr', 'Memuat QR...');
    }
  };
  if(!cleanKode){
    drawOne(1, 'Kiosk1');
    drawOne(2, 'Kiosk2');
    return;
  }
  if(typeof QRCode !== 'undefined'){
    drawOne(1, 'Kiosk1');
    drawOne(2, 'Kiosk2');
    return;
  }
  drawOne(1, 'Kiosk1');
  drawOne(2, 'Kiosk2');
  if(typeof loadQrCodeLibBos === 'function'){
    loadQrCodeLibBos().then(() => {
      if(KIOSK_SETUP_CARA === 'qr'){
        drawOne(1, 'Kiosk1');
        drawOne(2, 'Kiosk2');
      }
    }).catch(() => {
      for(let i = 1; i <= 2; i++){
        let box = document.getElementById('kioskSetupQrBox' + i);
        if(!box) continue;
        box.innerHTML = '';
        let wrap = document.createElement('div');
        wrap.style.cssText = 'font-size:12px;color:#b91c1c;line-height:1.4;text-align:center;padding:8px';
        wrap.textContent = TT('qr_gagal_muat', 'Gagal memuat pembuat QR. Periksa koneksi internet.');
        let btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-ghost';
        btn.style.cssText = 'margin-top:8px;min-height:32px;padding:4px 12px;font-size:12px';
        btn.textContent = TT('coba_lagi', 'Coba Lagi');
        btn.onclick = function(){ renderQrAktifkanKioskBos(); };
        wrap.appendChild(document.createElement('br'));
        wrap.appendChild(btn);
        box.appendChild(wrap);
      }
    });
  }
}
function salinTautanKioskBos(slot){
  let url = getKioskSetupUrlBos(slot);
  if(!url) return;
  let fb = document.getElementById('kioskSalinFeedback');
  let showDone = () => {
    if(_kioskSalinTimer){ clearTimeout(_kioskSalinTimer); _kioskSalinTimer = null; }
    if(fb) fb.textContent = 'Tautan Tersalin';
    _kioskSalinTimer = setTimeout(() => {
      if(fb) fb.textContent = '';
      _kioskSalinTimer = null;
    }, 2000);
  };
  let fallbackCopy = () => {
    try{
      let ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showDone();
    }catch(_){
      if(fb) fb.textContent = url;
    }
  };
  if(typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function'){
    navigator.clipboard.writeText(url).then(showDone).catch(fallbackCopy);
  }else{
    fallbackCopy();
  }
}
function renderAktifkanKioskBos(){
  let cleanKode = String(KODE || '').trim().toUpperCase();
  let setTxt = (id, val) => { let el = document.getElementById(id); if(el) el.textContent = val; };
  setTxt('badgeKioskSetupKode', cleanKode || '-');
  setTxt('kioskShortRestoKode', cleanKode || '-');
  for(let i = 0; i < KIOSK_SETUP_SLOTS.length; i++){
    let slot = KIOSK_SETUP_SLOTS[i];
    let idx = i + 1;
    setTxt('kioskShortCode' + idx, cleanKode ? deriveKioskShortCodeBos(cleanKode, slot) : '----');
    setTxt('kioskEmergencyUrl' + idx, cleanKode ? getKioskSetupUrlBos(slot) : '-');
  }
  pilihKioskSetupCara(KIOSK_SETUP_CARA);
}
function pilihModeRestoranUi(mode){
  let m = String(mode || '').trim().toLowerCase();
  if(m !== 'layan_diri' && m !== 'campuran') m = 'tidak_layan_diri';
  MODE_RESTORAN_STATE.draft_mode = m;
  let radios = typeof document !== 'undefined' && document.getElementsByName ? document.getElementsByName('bosModeRestoranRadio') : [];
  for(let i = 0; i < radios.length; i++){
    radios[i].checked = (radios[i].value === m);
  }
  let toggleSel = (id, on) => {
    let el = document.getElementById(id);
    if(!el || !el.classList) return;
    el.classList.toggle('is-selected', !!on);
  };
  toggleSel('optBosModeLayanDiri', m === 'layan_diri');
  toggleSel('optBosModeTidakLayanDiri', m === 'tidak_layan_diri');
  toggleSel('optBosModeCampuran', m === 'campuran');
  let wrap = document.getElementById('modeRestoranCampuranWrap');
  if(wrap && wrap.classList){
    wrap.classList.toggle('hidden', m !== 'campuran');
  }
}
function bukaPengaturanModeRestoran(){
  if(typeof gantiTabBos === 'function') gantiTabBos('pengaturan');
  if(typeof window !== 'undefined' && typeof window.bukaTempatKhususPengaturan === 'function'){
    window.bukaTempatKhususPengaturan('toko');
  } else if(typeof window !== 'undefined' && typeof window.pilihSettingBos === 'function'){
    window.pilihSettingBos('toko', false);
  }
  muatModeRestoranBos();
  let card = document.getElementById('cardModeRestoranBos');
  if(card && typeof card.scrollIntoView === 'function'){
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
async function muatModeRestoranBos(){
  try{
    if(!KODE || typeof fetch !== 'function') return MODE_RESTORAN_STATE;
    let res = await fetch('/api/setting/get', {
      method: 'POST',
      headers: typeof bosAuthHeaders === 'function' ? bosAuthHeaders() : { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kode_warung: KODE, keyPrefix: 'mode_restoran' }),
    });
    let d = await res.json().catch(() => ({}));
    if(res.ok && d && d.ok && d.data && typeof d.data === 'object'){
      let dm = String(d.data.mode_restoran || '').trim().toLowerCase();
      if(dm !== 'layan_diri' && dm !== 'campuran') dm = 'tidak_layan_diri';
      let dk = d.data.kiosk_mode === 'self_service' ? 'self_service' : 'pelayan';
      let dq = d.data.menu_qr_mode === 'self_service' ? 'self_service' : 'pelayan';
      MODE_RESTORAN_STATE.mode_restoran = dm;
      MODE_RESTORAN_STATE.kiosk_mode = dk;
      MODE_RESTORAN_STATE.menu_qr_mode = dq;
      MODE_RESTORAN_STATE.draft_mode = dm;
      MODE_RESTORAN_STATE.draft_kiosk = dk;
      MODE_RESTORAN_STATE.draft_menu_qr = dq;
      MODE_RESTORAN_STATE.source = String(d.data.source || 'default');
    }
  }catch(_){}
  renderModeRestoranBos();
  return MODE_RESTORAN_STATE;
}
function mintaSimpanModeRestoranBos(){
  let c = _copyModeRestoran();
  let msgEl = document.getElementById('modeRestoranMsg');
  let targetMode = MODE_RESTORAN_STATE.draft_mode || 'tidak_layan_diri';
  let selK = document.getElementById('selModeRestoranKiosk');
  let selQ = document.getElementById('selModeRestoranMenuQr');
  let targetK = targetMode === 'layan_diri'
    ? 'self_service'
    : (targetMode === 'tidak_layan_diri' ? 'pelayan' : (selK && selK.value === 'self_service' ? 'self_service' : 'pelayan'));
  let targetQ = targetMode === 'layan_diri'
    ? 'self_service'
    : (targetMode === 'tidak_layan_diri' ? 'pelayan' : (selQ && selQ.value === 'self_service' ? 'self_service' : 'pelayan'));
  MODE_RESTORAN_STATE.draft_kiosk = targetK;
  MODE_RESTORAN_STATE.draft_menu_qr = targetQ;

  if(
    targetMode === MODE_RESTORAN_STATE.mode_restoran
    && targetK === MODE_RESTORAN_STATE.kiosk_mode
    && targetQ === MODE_RESTORAN_STATE.menu_qr_mode
  ){
    if(msgEl) msgEl.textContent = c.no_change;
    return false;
  }

  let needsPelayanWarn = (TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan === false) && (targetMode === 'tidak_layan_diri' || targetMode === 'campuran');
  MODE_RESTORAN_STATE.pendingPayload = {
    mode_restoran: targetMode,
    kiosk_mode: targetK,
    menu_qr_mode: targetQ,
    needsPelayanWarn: needsPelayanWarn,
  };
  let sumEl = document.getElementById('konfirmModeRestoranSummary');
  if(sumEl){
    sumEl.textContent = c.summary_tpl
      .replace('{from}', _labelModeRestoran(MODE_RESTORAN_STATE.mode_restoran, c))
      .replace('{to}', _labelModeRestoran(targetMode, c))
      .replace('{kios}', c.kios)
      .replace('{kVal}', _labelChannelModeRestoran(targetK, c))
      .replace('{qr}', c.menu_qr)
      .replace('{qVal}', _labelChannelModeRestoran(targetQ, c));
  }
  let pWarnWrap = document.getElementById('konfirmModeRestoranPelayanWarnWrap');
  let pWarnText = document.getElementById('konfirmModeRestoranPelayanWarnText');
  let pWarnChk = document.getElementById('chkTampilkanPelayanLagi');
  let pWarnChkTxt = document.getElementById('txtChkTampilkanPelayanLagi');
  let cp = _copyTampilkanPelayan();
  if(pWarnText) pWarnText.textContent = cp.warn_mode_butuh_pelayan;
  if(pWarnChkTxt) pWarnChkTxt.textContent = cp.warn_chk_tampilkan_lagi;
  if(pWarnChk) pWarnChk.checked = false;
  if(pWarnWrap && pWarnWrap.classList) pWarnWrap.classList.toggle('hidden', !needsPelayanWarn);
  let modal = document.getElementById('modalKonfirmModeRestoran');
  if(modal && modal.classList) modal.classList.add('open');
  return true;
}
function tutupModalKonfirmModeRestoran(){
  let modal = document.getElementById('modalKonfirmModeRestoran');
  if(modal && modal.classList) modal.classList.remove('open');
  MODE_RESTORAN_STATE.pendingPayload = null;
}
async function konfirmSimpanModeRestoranBos(){
  let c = _copyModeRestoran();
  let cp = _copyTampilkanPelayan();
  let payload = MODE_RESTORAN_STATE.pendingPayload;
  if(!payload){
    tutupModalKonfirmModeRestoran();
    return false;
  }
  let pWarnChk = document.getElementById('chkTampilkanPelayanLagi');
  let showPelayanLagi = Boolean(payload.needsPelayanWarn && pWarnChk && pWarnChk.checked);
  let apiPayload = {
    mode_restoran: payload.mode_restoran,
    kiosk_mode: payload.kiosk_mode,
    menu_qr_mode: payload.menu_qr_mode,
  };
  let msgEl = document.getElementById('modeRestoranMsg');
  let btnOk = document.getElementById('btnSetujuKonfirmModeRestoran');
  if(btnOk){ btnOk.disabled = true; btnOk.textContent = c.saving; }
  try{
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      throw new Error(c.offline_err);
    }
    let res = await fetch('/api/setting/set', {
      method: 'POST',
      headers: typeof bosAuthHeaders === 'function' ? bosAuthHeaders() : { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kode_warung: KODE,
        keyPrefix: 'mode_restoran',
        data: apiPayload,
      }),
    });
    let d = await res.json().catch(() => ({}));
    if(!res.ok || !d || !d.ok){
      throw new Error((d && d.error) || c.save_fail);
    }
    let saved = (d.data && typeof d.data === 'object') ? d.data : apiPayload;
    let savedMode = String(saved.mode_restoran || apiPayload.mode_restoran).trim().toLowerCase();
    if(savedMode !== 'layan_diri' && savedMode !== 'campuran') savedMode = 'tidak_layan_diri';
    let savedK = saved.kiosk_mode === 'self_service' ? 'self_service' : 'pelayan';
    let savedQ = saved.menu_qr_mode === 'self_service' ? 'self_service' : 'pelayan';
    MODE_RESTORAN_STATE.mode_restoran = savedMode;
    MODE_RESTORAN_STATE.kiosk_mode = savedK;
    MODE_RESTORAN_STATE.menu_qr_mode = savedQ;
    MODE_RESTORAN_STATE.draft_mode = savedMode;
    MODE_RESTORAN_STATE.draft_kiosk = savedK;
    MODE_RESTORAN_STATE.draft_menu_qr = savedQ;
    MODE_RESTORAN_STATE.source = 'explicit';
    let extraMsg = '';
    if(showPelayanLagi){
      let resTp = await fetch('/api/setting/set', {
        method: 'POST',
        headers: typeof bosAuthHeaders === 'function' ? bosAuthHeaders() : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kode_warung: KODE,
          keyPrefix: 'tampilkan_pelayan',
          data: { tampilkan_pelayan: true },
        }),
      });
      let dTp = await resTp.json().catch(() => ({}));
      if(resTp.ok && dTp && dTp.ok){
        TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan = true;
        TAMPILKAN_PELAYAN_STATE.draft_tampil = true;
        TAMPILKAN_PELAYAN_STATE.source = 'setting';
        renderTampilkanPelayanBos();
        if(typeof renderQR === 'function') renderQR();
        extraMsg = ' ' + cp.saved_tampil;
      }
    }
    tutupModalKonfirmModeRestoran();
    renderModeRestoranBos();
    terapkanVisibilitasPelayanStafBos();
    if(typeof renderRakit === 'function' && document.getElementById('countDapur')) renderRakit();
    let okMsg = c.saved_ok.replace('{mode}', _labelModeRestoran(savedMode, c)) + extraMsg;
    if(msgEl) msgEl.textContent = okMsg;
    if(typeof tulisLog === 'function'){
      tulisLog('SET_MODE_RESTORAN', savedMode + ' (kiosk=' + savedK + ', menu_qr=' + savedQ + (showPelayanLagi ? ', tampilkan_pelayan=true' : '') + ')', '', '').catch(() => {});
    }
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', okMsg);
    return true;
  }catch(e){
    let errTxt = (e && e.message) ? e.message : c.save_fail;
    if(msgEl) msgEl.textContent = errTxt;
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', errTxt);
    tutupModalKonfirmModeRestoran();
    return false;
  }finally{
    if(btnOk){ btnOk.disabled = false; btnOk.textContent = c.modal_setuju; }
  }
}
const TAMPILKAN_PELAYAN_STATE = {
  tampilkan_pelayan: true,
  draft_tampil: true,
  source: 'default',
};
function _copyTampilkanPelayan(){
  let lang = _getLangModeRestoran();
  let map = {
    id: {
      title: 'Menu Pelayan',
      sub: 'Tampilkan atau sembunyikan menu Pelayan di papan pemilik dan daftar layar. Data pelayan, akun pelayan, riwayat pesanan, paket, kuota, dan harga tidak dihapus atau berubah.',
      tampil: 'Tampil',
      sembunyi: 'Sembunyi',
      dash_tampil: 'Pelayan: Tampil',
      dash_sembunyi: 'Pelayan: Sembunyi',
      tampil_desc: 'Menu dan tautan layar Pelayan ditampilkan (nilai awal untuk toko baru).',
      sembunyi_desc: 'Menu Pelayan disembunyikan dari papan pemilik, daftar layar, dan tautan biasa. Bisa ditampilkan lagi kapan saja.',
      btn_simpan: 'Simpan Pengaturan Pelayan',
      saving: 'Menyimpan...',
      no_change: 'Tidak ada perubahan pengaturan Pelayan.',
      saved_tampil: 'Menu Pelayan ditampilkan kembali.',
      saved_sembunyi: 'Menu Pelayan disembunyikan. Data dan riwayat pelayan tetap aman.',
      save_fail: 'Gagal menyimpan pengaturan Pelayan.',
      offline_err: 'Tidak ada koneksi internet. Belum tersimpan, coba lagi.',
      warn_mode_butuh_pelayan: 'Mode ini butuh Pelayan, apakah mau tampilkan lagi menu Pelayan?',
      warn_chk_tampilkan_lagi: 'Ya, tampilkan lagi menu Pelayan'
    },
    ms: {
      title: 'Menu Pelayan',
      sub: 'Paparkan atau sembunyikan menu Pelayan pada papan pemilik dan senarai skrin. Data pelayan, akaun pelayan, sejarah pesanan, pakej, kuota, dan harga tidak dipadam atau berubah.',
      tampil: 'Tampil',
      sembunyi: 'Sembunyi',
      dash_tampil: 'Pelayan: Tampil',
      dash_sembunyi: 'Pelayan: Sembunyi',
      tampil_desc: 'Menu dan pautan skrin Pelayan dipaparkan (nilai awal untuk kedai baharu).',
      sembunyi_desc: 'Menu Pelayan disembunyikan daripada papan pemilik, senarai skrin, dan pautan biasa. Boleh dipaparkan semula bila-bila masa.',
      btn_simpan: 'Simpan Tetapan Pelayan',
      saving: 'Menyimpan...',
      no_change: 'Tiada perubahan tetapan Pelayan.',
      saved_tampil: 'Menu Pelayan dipaparkan semula.',
      saved_sembunyi: 'Menu Pelayan disembunyikan. Data dan sejarah pelayan kekal selamat.',
      save_fail: 'Gagal menyimpan tetapan Pelayan.',
      offline_err: 'Tiada sambungan internet. Belum disimpan, cuba lagi.',
      warn_mode_butuh_pelayan: 'Mode ini perlukan Pelayan, adakah mahu paparkan semula menu Pelayan?',
      warn_chk_tampilkan_lagi: 'Ya, paparkan semula menu Pelayan'
    },
    en: {
      title: 'Waiter Menu',
      sub: 'Show or hide the Waiter menu from the owner panel and screen list. Waiter records, accounts, order history, plan, quotas, and prices are never deleted or changed.',
      tampil: 'Show',
      sembunyi: 'Hide',
      dash_tampil: 'Waiter: Show',
      dash_sembunyi: 'Waiter: Hide',
      tampil_desc: 'Waiter menu and screen link are visible (default for new shops).',
      sembunyi_desc: 'Waiter menu is hidden from the owner panel, screen list, and normal links. You can show it again anytime.',
      btn_simpan: 'Save Waiter Setting',
      saving: 'Saving...',
      no_change: 'No waiter visibility changes to save.',
      saved_tampil: 'Waiter menu is visible again.',
      saved_sembunyi: 'Waiter menu is hidden. Waiter data and history remain safe.',
      save_fail: 'Failed to save waiter setting.',
      offline_err: 'No internet connection. Not saved, please try again.',
      warn_mode_butuh_pelayan: 'This mode needs a Waiter. Do you want to show the Waiter menu again?',
      warn_chk_tampilkan_lagi: 'Yes, show the Waiter menu again'
    }
  };
  return map[lang] || map.id;
}
function renderTampilkanPelayanBos(){
  let c = _copyTampilkanPelayan();
  let setTxt = (id, val) => { let el = document.getElementById(id); if(el) el.textContent = val; };
  setTxt('lblTampilkanPelayanTitle', c.title);
  setTxt('lblTampilkanPelayanSub', c.sub);
  setTxt('txtTampilPelayanYaTitle', c.tampil);
  setTxt('txtTampilPelayanYaDesc', c.tampil_desc);
  setTxt('txtTampilPelayanTidakTitle', c.sembunyi);
  setTxt('txtTampilPelayanTidakDesc', c.sembunyi_desc);
  setTxt('btnSimpanTampilkanPelayanBos', c.btn_simpan);
  let aktif = TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan !== false;
  let badge = document.getElementById('badgeTampilkanPelayanAktif');
  if(badge){
    badge.textContent = aktif ? c.tampil : c.sembunyi;
    badge.className = 'mode-restoran-badge' + (aktif ? ' is-layan-diri' : ' is-campuran');
  }
  let dashBadge = document.getElementById('dashTampilkanPelayanBadge');
  if(dashBadge){
    dashBadge.textContent = aktif ? c.dash_tampil : c.dash_sembunyi;
    dashBadge.className = 'mode-restoran-badge' + (aktif ? ' is-layan-diri' : ' is-campuran');
  }
  pilihTampilkanPelayanUi(TAMPILKAN_PELAYAN_STATE.draft_tampil !== false);
  terapkanVisibilitasPelayanStafBos();
  if(typeof terapkanVisibilitasBtnLockBos === 'function') terapkanVisibilitasBtnLockBos();
}
function pilihTampilkanPelayanUi(tampil){
  let on = tampil !== false && tampil !== 'sembunyi' && tampil !== 'false' && tampil !== 0 && tampil !== '0';
  TAMPILKAN_PELAYAN_STATE.draft_tampil = on;
  let radios = typeof document !== 'undefined' && document.getElementsByName ? document.getElementsByName('bosTampilkanPelayanRadio') : [];
  for(let i = 0; i < radios.length; i++){
    radios[i].checked = (radios[i].value === (on ? 'tampil' : 'sembunyi'));
  }
  let yaEl = document.getElementById('optBosTampilPelayanYa');
  let noEl = document.getElementById('optBosTampilPelayanTidak');
  if(yaEl && yaEl.classList) yaEl.classList.toggle('is-selected', on);
  if(noEl && noEl.classList) noEl.classList.toggle('is-selected', !on);
}
async function muatTampilkanPelayanBos(){
  let prevAktif = TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan !== false;
  try{
    if(!KODE || typeof fetch !== 'function') return TAMPILKAN_PELAYAN_STATE;
    let res = await fetch('/api/setting/get', {
      method: 'POST',
      headers: typeof bosAuthHeaders === 'function' ? bosAuthHeaders() : { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kode_warung: KODE, keyPrefix: 'tampilkan_pelayan' }),
    });
    let d = await res.json().catch(() => ({}));
    if(res.ok && d && d.ok){
      let val = d.tampilkan_pelayan !== undefined ? d.tampilkan_pelayan : (d.data && d.data.tampilkan_pelayan);
      let aktif = val !== false;
      TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan = aktif;
      TAMPILKAN_PELAYAN_STATE.draft_tampil = aktif;
      TAMPILKAN_PELAYAN_STATE.source = String((d.data && d.data.source) || 'default');
    }
  }catch(_){}
  renderTampilkanPelayanBos();
  let nextAktif = TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan !== false;
  if(prevAktif !== nextAktif && typeof renderQR === 'function' && document.getElementById('qrList')) renderQR();
  return TAMPILKAN_PELAYAN_STATE;
}
async function simpanTampilkanPelayanBos(){
  let c = _copyTampilkanPelayan();
  let nextVal = TAMPILKAN_PELAYAN_STATE.draft_tampil !== false;
  let msgEl = document.getElementById('tampilkanPelayanMsg');
  if(nextVal === (TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan !== false)){
    if(msgEl) msgEl.textContent = c.no_change;
    return false;
  }
  let btn = document.getElementById('btnSimpanTampilkanPelayanBos');
  if(btn){ btn.disabled = true; btn.textContent = c.saving; }
  try{
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      throw new Error(c.offline_err);
    }
    let res = await fetch('/api/setting/set', {
      method: 'POST',
      headers: typeof bosAuthHeaders === 'function' ? bosAuthHeaders() : { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kode_warung: KODE,
        keyPrefix: 'tampilkan_pelayan',
        data: { tampilkan_pelayan: nextVal },
      }),
    });
    let d = await res.json().catch(() => ({}));
    if(!res.ok || !d || !d.ok){
      throw new Error((d && d.error) || c.save_fail);
    }
    let savedVal = d.tampilkan_pelayan !== undefined ? Boolean(d.tampilkan_pelayan) : nextVal;
    TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan = savedVal;
    TAMPILKAN_PELAYAN_STATE.draft_tampil = savedVal;
    TAMPILKAN_PELAYAN_STATE.source = 'setting';
    renderTampilkanPelayanBos();
    if(typeof renderQR === 'function') renderQR();
    if(typeof renderRakit === 'function' && document.getElementById('countDapur')) renderRakit();
    let okMsg = savedVal ? c.saved_tampil : c.saved_sembunyi;
    if(msgEl) msgEl.textContent = okMsg;
    if(typeof tulisLog === 'function'){
      tulisLog('SET_TAMPILKAN_PELAYAN', savedVal ? 'tampil' : 'sembunyi', '', '').catch(() => {});
    }
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', okMsg);
    return true;
  }catch(e){
    let errTxt = (e && e.message) ? e.message : c.save_fail;
    if(msgEl) msgEl.textContent = errTxt;
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', errTxt);
    return false;
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = c.btn_simpan; }
  }
}
function formatUangStrukBos(n, currencyCode){
  let code = String(currencyCode || '').trim().toUpperCase();
  if(!code) return FM(n);
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(n, code);
  }
  let num = Number(n) || 0;
  let isNeg = num < 0;
  let abs = Math.abs(num);
  let simbol = code;
  let decimals = 2;
  let sep = ' ';
  let loc = (code === 'IDR' || code === 'RP') ? 'id-ID' : 'en-MY';
  if(code === 'MYR' || code === 'RM'){ simbol = 'RM'; decimals = 2; sep = ' '; loc = 'en-MY'; }
  else if(code === 'IDR' || code === 'RP'){ simbol = 'Rp'; decimals = 0; sep = ''; loc = 'id-ID'; }
  else if(code === 'JPY' || code === 'VND' || code === 'KRW'){ decimals = 0; }
  let val = decimals === 0 ? Math.round(abs) : (Math.round(abs * 100) / 100);
  let fmt = '';
  try{ fmt = new Intl.NumberFormat(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(val); }
  catch(_){ fmt = val.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); }
  return ((isNeg && val !== 0) ? '-' : '') + simbol + sep + fmt;
}
function formatBarisStrukBos(kiri, kanan, totalWidth){
  let sKiri = String(kiri || '');
  let sKanan = String(kanan || '');
  let maxKiri = Math.max(1, totalWidth - sKanan.length - 1);
  if(sKiri.length > maxKiri) sKiri = sKiri.slice(0, maxKiri);
  return sKiri.padEnd(totalWidth - sKanan.length, ' ') + sKanan;
}
function centerStrukBos(teks, totalWidth){
  let s = String(teks || '');
  if(s.length >= totalWidth) return s;
  return ' '.repeat(Math.floor((totalWidth - s.length) / 2)) + s;
}
function buatStrukBos(items, labelExtra){
  let cfg = getPrinterConfigBos();
  let is80 = cfg.paperWidth === 80;
  let W = is80 ? 46 : 28;
  let eqLine = '='.repeat(W) + '\n';
  let dashLine = '-'.repeat(W) + '\n';
  let lineKV = function(k, v){
    if(is80) return formatBarisStrukBos(k, v, W) + '\n';
    return String(k || '').padEnd(20, ' ') + String(v || '') + '\n';
  };
  let first = items[0] || {};
  let cur = items.find(x => x && x.mata_uang)?.mata_uang || '';
  let fmt = function(n){ return cur ? formatUangStrukBos(n, cur) : FM(n); };
  let total = Math.round(items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
  let noStruk = items.find(x => x && x.no_struk)?.no_struk || '';
  let uniqGrups = [...new Set(items.map(x => x.grup).filter(Boolean))];
  let uniqBayar = [...new Set(items.map(x => String((x && x.bayar) || '').trim()).filter(Boolean))];
  let bayarLbl = uniqBayar.length === 1 ? uniqBayar[0] : (first.bayar || 'Tunai');
  let tz = typeof tzWarung === 'function' ? tzWarung() : 'UTC';
  let dt = new Date(first.updatedAt || first.created || Date.now());
  if(isNaN(dt.getTime())) dt = new Date();
  let tgl = dt.toLocaleString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tz });
  let isTakeaway = items.every(o => o.tipe === 'takeaway' || /^(take\s*away|bungkus)$/i.test(String(o.meja || '').trim()));
  let headSubTxt = KODE + (labelExtra ? ' (' + labelExtra + ')' : '');
  let t = (is80 ? centerStrukBos('KASIRMUDAH', W) : '        KASIRMUDAH') + '\n';
  t += (is80 ? centerStrukBos(headSubTxt, W) : ('      ' + headSubTxt)) + '\n';
  t += eqLine;
  if(noStruk) t += TT('einv_no_struk_lbl','No. Struk') + ' : ' + noStruk + '\n';
  t += TT('meja','Meja') + '  : ' + (first.meja || '-') + ' (' + (isTakeaway ? TT('takeaway','Takeaway') : TT('dine_in','Dine-In')) + ')\n';
  if(uniqGrups.length === 1) t += TT('nota_grup','Nota') + '  : ' + uniqGrups[0] + '\n';
  t += TT('kasir','Kasir') + ' : ' + (first.kasir || '-') + '\n';
  t += TT('bayar','Bayar') + ' : ' + bayarLbl + '\n';
  t += TT('tanggal','Tgl') + '   : ' + tgl + '\n';
  t += dashLine;
  items.forEach(o => {
    let itemFmt = o && o.mata_uang ? function(n){ return formatUangStrukBos(n, o.mata_uang); } : fmt;
    let title = (o.menu || '-') + (o.varian ? ' [' + o.varian + ']' : '') + ' x' + (o.qty || 1);
    if(is80){
      t += formatBarisStrukBos(title, itemFmt(o.total), W) + '\n';
      if(o.catatan) t += '  * ' + o.catatan + '\n';
    }else{
      t += title + '\n';
      if(o.catatan) t += '  * ' + o.catatan + '\n';
      t += '  '.padEnd(18, ' ') + itemFmt(o.total) + '\n';
    }
  });
  t += dashLine;
  t += lineKV(TT('total','TOTAL').toUpperCase(), fmt(total));
  let allParts = [];
  items.forEach(x => { if(Array.isArray(x.payment_parts) && x.payment_parts.length) allParts = allParts.concat(x.payment_parts); });
  if(String(bayarLbl).toLowerCase() === 'campur' && allParts.length){
    allParts.forEach(pp => {
      let pv = pp.amount_sen !== undefined ? (pp.amount_sen / 100) : (Number(pp.amount) || 0);
      let ppFmt = pp && pp.mata_uang ? function(n){ return formatUangStrukBos(n, pp.mata_uang); } : fmt;
      t += lineKV('  - ' + (pp.metode || 'Tunai'), ppFmt(pv));
    });
  }
  let thankTxt = TT('terima_kasih','Terima kasih atas kunjungan Anda.');
  t += eqLine;
  t += (is80 ? centerStrukBos(thankTxt, W) : ('  ' + thankTxt)) + '\n';
  return t;
}
function setRawbtFallbackVisibleBos(show){
  let el = document.getElementById('rawbtFallbackBos');
  if(!el || !el.classList) return;
  if(show) el.classList.remove('hidden');
  else el.classList.add('hidden');
}
function clearRawbtWatchBos(){
  if(_rawbtFallbackTimerBos){ clearTimeout(_rawbtFallbackTimerBos); _rawbtFallbackTimerBos = null; }
  if(typeof _rawbtCleanupBos === 'function'){
    try{ _rawbtCleanupBos(); }catch(_){}
    _rawbtCleanupBos = null;
  }
}
function cetakUlangStrukBos(shortKey){
  let items = _orderTerbaruMapBos.get(shortKey);
  if(!items || !items.length) return;
  let cfg = getPrinterConfigBos();
  _strukTerakhirBos = buatStrukBos(items, 'CETAK ULANG');
  let pEl = document.getElementById('strukPrintBos');
  if(pEl) pEl.innerText = _strukTerakhirBos;
  let infoEl = document.getElementById('strukInfoBos');
  let first = items[0] || {};
  let noStruk = items.find(x => x && x.no_struk)?.no_struk || '';
  if(infoEl) infoEl.innerText = 'Cetak ulang struk ' + (first.meja || '-') + (noStruk ? ' (' + noStruk + ')' : '') + ' • ' + cfg.paperWidth + 'mm';
  setRawbtFallbackVisibleBos(false);
  clearRawbtWatchBos();
  let m = document.getElementById('modalStrukBos');
  if(m){
    if(cfg.paperWidth === 80) m.classList.add('paper-80');
    else m.classList.remove('paper-80');
    m.style.display = 'flex';
    m.classList.add('open');
  }
}
function tutupStrukBos(){
  clearRawbtWatchBos();
  setRawbtFallbackVisibleBos(false);
  let m = document.getElementById('modalStrukBos');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
}
async function salinStrukBos(){
  let info = document.getElementById('strukInfoBos');
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(_strukTerakhirBos);
      if(info) info.innerText = TT('struk_tersalin','Struk tersalin!');
      return;
    }
  }catch(_){}
  try{
    let ta = document.createElement('textarea');
    ta.value = _strukTerakhirBos;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if(info) info.innerText = ok ? TT('struk_tersalin','Struk tersalin!') : TT('struk_gagal_salin','Gagal menyalin struk.');
  }catch(_){
    if(info) info.innerText = TT('struk_gagal_salin','Gagal menyalin struk.');
  }
}
function printStrukBos(){
  if(typeof document !== 'undefined' && document.body && document.body.classList){
    document.body.classList.add('printing-struk-bos');
  }
  let cleanup = function(){
    if(typeof document !== 'undefined' && document.body && document.body.classList){
      document.body.classList.remove('printing-struk-bos');
    }
    if(typeof window !== 'undefined' && typeof window.removeEventListener === 'function'){
      window.removeEventListener('afterprint', cleanup);
    }
  };
  if(typeof window !== 'undefined' && typeof window.addEventListener === 'function'){
    window.addEventListener('afterprint', cleanup);
  }
  window.print();
  setTimeout(cleanup, 1500);
}
function kirimRawBTBos(){
  if(!_strukTerakhirBos) return;
  clearRawbtWatchBos();
  setRawbtFallbackVisibleBos(false);
  let info = document.getElementById('strukInfoBos');
  let leftApp = false;
  let markLeft = function(){ leftApp = true; clearRawbtWatchBos(); };
  let onVis = function(){ if(typeof document !== 'undefined' && document.hidden) markLeft(); };
  try{
    if(typeof document !== 'undefined' && typeof document.addEventListener === 'function'){
      document.addEventListener('visibilitychange', onVis);
    }
    if(typeof window !== 'undefined' && typeof window.addEventListener === 'function'){
      window.addEventListener('pagehide', markLeft);
      window.addEventListener('blur', markLeft);
    }
    _rawbtCleanupBos = function(){
      if(typeof document !== 'undefined' && typeof document.removeEventListener === 'function'){
        document.removeEventListener('visibilitychange', onVis);
      }
      if(typeof window !== 'undefined' && typeof window.removeEventListener === 'function'){
        window.removeEventListener('pagehide', markLeft);
        window.removeEventListener('blur', markLeft);
      }
    };
    let b64 = btoa(unescape(encodeURIComponent(_strukTerakhirBos + '\n\n\n')));
    location.href = 'rawbt:base64,' + b64;
    if(info) info.innerText = TT('kirim_rawbt_info','Membuka aplikasi RawBT (Printer Thermal Bluetooth)...');
    _rawbtFallbackTimerBos = setTimeout(function(){
      _rawbtFallbackTimerBos = null;
      if(leftApp){ clearRawbtWatchBos(); return; }
      clearRawbtWatchBos();
      setRawbtFallbackVisibleBos(true);
      if(info) info.innerText = KM_RAWBT_FALLBACK_MSG_BOS;
    }, 1400);
  }catch(_){
    clearRawbtWatchBos();
    setRawbtFallbackVisibleBos(true);
    if(info) info.innerText = KM_RAWBT_FALLBACK_MSG_BOS;
  }
}
const GW_WEBHOOK_URL_PROD = 'https://app.kasirmudah.app/api/webhook/payment';
let _gwConfigState = {
  loaded: false,
  provider: '',
  mode: 'sandbox',
  aktif: false,
  terkonfigurasi: false,
  has_api_key: false,
  has_webhook_secret: false,
  has_extra: false,
  updated_at: '',
};
function _setGwInfo(tipe, pesan){
  let el = document.getElementById('gwInfo');
  if(!el) return;
  el.textContent = pesan || '-';
  el.className = 'muted' + (tipe === 'success' ? ' text-success' : (tipe === 'error' ? ' text-danger' : ''));
}
function _getNegaraKodeGatewayBos(){
  let kd = String((_gwConfigState && _gwConfigState.negara) || (negaraAktifBos && negaraAktifBos.negara) || '').trim().toUpperCase();
  if(kd === 'ID' || kd === 'MY') return kd;
  try{
    if(typeof window !== 'undefined' && typeof window.negaraWarungAktif === 'function'){
      let w = window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '');
      if(w === 'ID' || w === 'MY') return w;
    }
  }catch(_){}
  return '';
}
function _getGatewayListForNegaraBos(negaraKode){
  let kd = (negaraKode === 'ID' || negaraKode === 'MY') ? negaraKode : _getNegaraKodeGatewayBos();
  if(typeof window !== 'undefined' && window.NEGARA_CONFIG && window.NEGARA_CONFIG[kd]){
    return window.NEGARA_CONFIG[kd].gateway_providers || [];
  }
  return [];
}
function _getDefaultGatewayForNegaraBos(negaraKode){
  let kd = (negaraKode === 'ID' || negaraKode === 'MY') ? negaraKode : _getNegaraKodeGatewayBos();
  if(typeof window !== 'undefined' && window.NEGARA_CONFIG && window.NEGARA_CONFIG[kd]){
    return window.NEGARA_CONFIG[kd].gateway_default || '';
  }
  return '';
}
function _isGatewayAllowedForNegaraBos(provider, negaraKode){
  let opts = _getGatewayListForNegaraBos(negaraKode);
  return opts.some(o => o.value === provider);
}
function renderGatewayProviderOptionsBos(negaraKode, savedProvider){
  let selProv = document.getElementById('gwProvider');
  let descEl = document.getElementById('gwDescText');
  let whUrlLbl = document.getElementById('gwWebhookUrlLbl');
  let kd = (negaraKode === 'ID' || negaraKode === 'MY') ? negaraKode : _getNegaraKodeGatewayBos();
  let opts = _getGatewayListForNegaraBos(kd);
  if(!opts.length){
    if(selProv) selProv.innerHTML = '';
    return;
  }
  let namaList = opts.map(o => o.label);
  let namaGabung = namaList.length > 1
    ? (namaList.slice(0, -1).join(', ') + ' ' + TT('gw_atau','atau') + ' ' + namaList[namaList.length - 1])
    : (namaList[0] || '');
  let namaSlash = namaList.join(' / ');
  if(descEl){
    descEl.innerHTML = esc(TT('gw_desc_dyn_a','Terima pembayaran QR dinamis / checkout otomatis lewat akun ')) +
      esc(namaGabung) +
      esc(TT('gw_desc_dyn_b',' milik toko sendiri. Masa berlaku 15 menit. ')) +
      '<b>' + esc(TT('gw_desc_dyn_on','Aktif = Cara A')) + '</b> ' + esc(TT('gw_desc_dyn_on_d','(bayar dulu, langsung masuk dapur). ')) +
      '<b>' + esc(TT('gw_desc_dyn_off','Nonaktif = Cara B')) + '</b> ' + esc(TT('gw_desc_dyn_off_d','(pesan dulu, tunggu pelayan sahkan).'));
  }
  if(whUrlLbl){
    whUrlLbl.textContent = TT('gw_wh_url_dyn_a','Alamat Webhook (tempel di dashboard ') + namaSlash + ')';
  }
  let prov = String(savedProvider || (_gwConfigState && _gwConfigState.provider) || (opts[0] && opts[0].value) || '').trim().toLowerCase();
  if(selProv){
    selProv.innerHTML = opts.map(o => '<option value="' + escAttr(o.value) + '">' + esc(o.label) + '</option>').join('');
    if(opts.some(o => o.value === prov)){
      selProv.value = prov;
    } else if(opts[0]){
      selProv.value = opts[0].value;
    }
  }
}
function onChangeGatewayProvider(){
  let selProv = document.getElementById('gwProvider');
  let rawProv = selProv ? String(selProv.value || '').trim().toLowerCase() : '';
  let allowed = _getGatewayListForNegaraBos();
  let provider = allowed.some(o => o.value === rawProv) ? rawProv : _getDefaultGatewayForNegaraBos();
  let needsWhSecret = true;
  let showExtra = provider !== 'xendit';
  let showMidtransVa = provider === 'midtrans';
  let lblApi = document.getElementById('lblGwApiKey');
  let inApi = document.getElementById('gwApiKey');
  let whWrap = document.getElementById('gwWebhookSecretWrap');
  let lblWh = document.getElementById('lblGwWebhookSecret');
  let inWh = document.getElementById('gwWebhookSecret');
  let extraWrap = document.getElementById('gwExtraWrap');
  let lblExtra = document.getElementById('lblGwExtra');
  let inExtra = document.getElementById('gwExtra');
  let vaWrap = document.getElementById('gwVaChannelsWrap');

  if(provider === 'midtrans'){
    if(lblApi) lblApi.textContent = TT('gw_serverkey_midtrans_lbl','Server Key (Midtrans)');
    if(inApi) inApi.placeholder = TT('gw_serverkey_ph','Masukkan Server Key');
    if(lblWh) lblWh.textContent = TT('gw_wh_secret_midtrans_lbl','Webhook Secret (Midtrans)');
    if(inWh) inWh.placeholder = TT('gw_wh_secret_midtrans_ph','Masukkan Webhook Secret Midtrans');
    if(lblExtra) lblExtra.textContent = TT('gw_extra_midtrans_lbl','Acquirer (opsional)');
    if(inExtra) inExtra.placeholder = TT('gw_extra_midtrans_ph','Contoh: gopay (boleh kosong)');
  } else if(provider === 'toyyibpay'){
    if(lblApi) lblApi.textContent = TT('gw_secretkey_toyyibpay_lbl','Secret Key (ToyyibPay)');
    if(inApi) inApi.placeholder = TT('gw_secretkey_toyyibpay_ph','Masukkan User Secret Key');
    if(lblWh) lblWh.textContent = TT('gw_wh_secret_toyyibpay_lbl','Webhook Secret (ToyyibPay)');
    if(inWh) inWh.placeholder = TT('gw_wh_secret_toyyibpay_ph','Masukkan Webhook Secret ToyyibPay');
    if(lblExtra) lblExtra.textContent = TT('gw_extra_toyyibpay_lbl','Category Code (wajib)');
    if(inExtra) inExtra.placeholder = TT('gw_extra_toyyibpay_ph','Contoh: j0tz3r4x');
  } else if(provider === 'xendit'){
    if(lblApi) lblApi.textContent = TT('gw_apikey_xendit_lbl','Secret API Key (Xendit)');
    if(inApi) inApi.placeholder = TT('gw_apikey_xendit_ph','Masukkan Secret API Key (xnd_...)');
    if(lblWh) lblWh.textContent = TT('gw_wh_secret_xendit_lbl','Webhook Verification Token (Xendit)');
    if(inWh) inWh.placeholder = TT('gw_wh_secret_xendit_ph','Masukkan Webhook Verification Token');
  } else {
    if(lblApi) lblApi.textContent = TT('gw_apikey_billplz_lbl','API Key (Billplz)');
    if(inApi) inApi.placeholder = TT('gw_apikey_ph','Masukkan API Key');
    if(lblWh) lblWh.textContent = TT('gw_wh_secret_lbl','Webhook Secret (x_signature)');
    if(inWh) inWh.placeholder = TT('gw_wh_secret_ph','Masukkan X-Signature Key');
    if(lblExtra) lblExtra.textContent = TT('gw_extra_billplz_lbl','collection_id (wajib)');
    if(inExtra) inExtra.placeholder = TT('gw_extra_billplz_ph','Contoh: coll_xxxxxxxx');
  }
  if(whWrap) whWrap.classList.toggle('hidden', !needsWhSecret);
  if(extraWrap) extraWrap.classList.toggle('hidden', !showExtra);
  if(vaWrap) vaWrap.classList.toggle('hidden', !showMidtransVa);

  let provSavedMap = (_gwConfigState.providers_saved && typeof _gwConfigState.providers_saved === 'object') ? _gwConfigState.providers_saved : {};
  let provFlags = provSavedMap[provider] || (_gwConfigState.loaded && _gwConfigState.provider === provider ? _gwConfigState : {});
  let apiHint = document.getElementById('gwApiKeyHint');
  let whHint = document.getElementById('gwWebhookSecretHint');
  let extraHint = document.getElementById('gwExtraHint');
  let txtSaved = TT('gw_saved_hint','sudah tersimpan, isi hanya jika mau ganti');

  if(apiHint){
    apiHint.textContent = txtSaved;
    apiHint.classList.toggle('hidden', !provFlags.has_api_key);
  }
  if(whHint){
    whHint.textContent = txtSaved;
    whHint.classList.toggle('hidden', !(needsWhSecret && provFlags.has_webhook_secret));
  }
  if(extraHint){
    extraHint.textContent = txtSaved;
    extraHint.classList.toggle('hidden', !(showExtra && provFlags.has_extra));
  }
}
function tampilGatewayBos(cfg, negaraOverride){
  if(cfg && typeof cfg === 'object'){
    let rawNeg = String(negaraOverride || cfg.negara || (negaraAktifBos && negaraAktifBos.negara) || '').trim().toUpperCase();
    let cfgProv = String(cfg.provider || '').trim().toLowerCase();
    let resolvedNeg = (rawNeg === 'ID' || rawNeg === 'MY') ? rawNeg : _getNegaraKodeGatewayBos();
    let allowedProv = _getGatewayListForNegaraBos(resolvedNeg);
    let defaultProv = _getDefaultGatewayForNegaraBos(resolvedNeg);
    _gwConfigState = {
      loaded: true,
      negara: resolvedNeg,
      provider: allowedProv.some(o => o.value === cfgProv) ? cfgProv : defaultProv,
      mode: cfg.mode === 'production' ? 'production' : 'sandbox',
      aktif: Boolean(cfg.aktif),
      terkonfigurasi: Boolean(cfg.terkonfigurasi),
      has_api_key: Boolean(cfg.has_api_key),
      has_webhook_secret: Boolean(cfg.has_webhook_secret),
      has_extra: Boolean(cfg.has_extra),
      midtrans_va_channels: Array.isArray(cfg.midtrans_va_channels) ? cfg.midtrans_va_channels : [],
      providers_saved: (cfg.providers_saved && typeof cfg.providers_saved === 'object') ? cfg.providers_saved : {},
      updated_at: String(cfg.updated_at || ''),
    };
  }
  let elMode = document.getElementById('gwMode');
  let elAktif = document.getElementById('gwAktif');
  let elApi = document.getElementById('gwApiKey');
  let elWh = document.getElementById('gwWebhookSecret');
  let elExtra = document.getElementById('gwExtra');
  let elUrl = document.getElementById('gwWebhookUrl');
  let vaSet = new Set(Array.isArray(_gwConfigState.midtrans_va_channels) ? _gwConfigState.midtrans_va_channels : []);
  document.querySelectorAll('.gw-va-channel').forEach(cb => {
    cb.checked = vaSet.has(String(cb.value || '').toLowerCase());
  });

  renderGatewayProviderOptionsBos(_getNegaraKodeGatewayBos(), _gwConfigState.provider);
  if(elMode) elMode.value = _gwConfigState.mode;
  if(elAktif) elAktif.checked = _gwConfigState.aktif;
  // Jangan pernah menampilkan isi secret asli di form
  if(elApi) elApi.value = '';
  if(elWh) elWh.value = '';
  if(elExtra) elExtra.value = '';
  if(elUrl) elUrl.value = GW_WEBHOOK_URL_PROD;

  onChangeGatewayProvider();
  if(_gwConfigState.loaded){
    let statusLbl = _gwConfigState.aktif
      ? (TT('gw_status_aktif','Status: AKTIF') + ' • ' + _gwConfigState.provider.toUpperCase() + ' (' + _gwConfigState.mode + ')')
      : (TT('gw_status_nonaktif','Status: Nonaktif') + (_gwConfigState.terkonfigurasi ? ' • ' + TT('gw_cred_tersimpan','Kredensial sudah tersimpan') : ' • ' + TT('gw_belum_konfig','Belum dikonfigurasi')));
    _setGwInfo(_gwConfigState.aktif ? 'success' : '', statusLbl);
  }
}
async function muatGatewayBos(){
  if(!KODE || !getShopToken()) return;
  try{
    let res = await apiPost('/api/gateway/config/get', { kode_warung: KODE });
    if(res && res.config){
      tampilGatewayBos(res.config, res.negara);
    }
  }catch(e){
    _setGwInfo('error', TT('gw_gagal_muat','Gagal memuat konfigurasi gateway') + ': ' + ((e && e.message) || ''));
  }
}
async function simpanGatewayBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanGateway');
  let rawProv = String((document.getElementById('gwProvider') || {}).value || '').trim().toLowerCase();
  let negaraKd = _getNegaraKodeGatewayBos();
  let allowedList = _getGatewayListForNegaraBos(negaraKd);
  let provider = allowedList.some(o => o.value === rawProv) ? rawProv : _getDefaultGatewayForNegaraBos(negaraKd);
  if(!provider || !_isGatewayAllowedForNegaraBos(provider, negaraKd)){
    let msg = TT('gw_tolak_beda_negara', 'Provider tidak tersedia untuk negara warung ini.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  let mode = (document.getElementById('gwMode') || {}).value === 'production' ? 'production' : 'sandbox';
  let aktif = Boolean((document.getElementById('gwAktif') || {}).checked);
  let apiKey = String((document.getElementById('gwApiKey') || {}).value || '').trim();
  let webhookSecret = String((document.getElementById('gwWebhookSecret') || {}).value || '').trim();
  let extraVal = String((document.getElementById('gwExtra') || {}).value || '').trim();

  let provSavedMap = (_gwConfigState.providers_saved && typeof _gwConfigState.providers_saved === 'object') ? _gwConfigState.providers_saved : {};
  let provFlags = provSavedMap[provider] || (_gwConfigState.loaded && _gwConfigState.provider === provider ? _gwConfigState : {});
  if(aktif && !apiKey && !provFlags.has_api_key){
    let msg = provider === 'midtrans'
      ? TT('gw_wajib_midtrans_key','Server Key Midtrans wajib diisi sebelum mengaktifkan Cara A.')
      : (provider === 'toyyibpay'
        ? TT('gw_wajib_toyyibpay_key','Secret Key ToyyibPay wajib diisi sebelum mengaktifkan Cara A.')
        : (provider === 'xendit'
          ? TT('gw_wajib_xendit_key','Secret API Key Xendit wajib diisi sebelum mengaktifkan Cara A.')
          : TT('gw_wajib_billplz_key','API Key Billplz wajib diisi sebelum mengaktifkan Cara A.')));
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(aktif && !webhookSecret && !provFlags.has_webhook_secret){
    let msg = provider === 'midtrans'
      ? TT('gw_wajib_midtrans_wh','Webhook Secret Midtrans wajib diisi sebelum mengaktifkan Cara A.')
      : (provider === 'toyyibpay'
        ? TT('gw_wajib_toyyibpay_wh','Webhook Secret ToyyibPay wajib diisi sebelum mengaktifkan Cara A.')
        : (provider === 'xendit'
          ? TT('gw_wajib_xendit_wh','Webhook Verification Token Xendit wajib diisi.')
          : TT('gw_wajib_billplz_wh','Webhook Secret (x_signature) Billplz wajib diisi.')));
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(provider === 'billplz' && aktif && !extraVal && !provFlags.has_extra){
    let msg = TT('gw_wajib_billplz_coll','collection_id Billplz wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(provider === 'toyyibpay' && aktif && !extraVal && !provFlags.has_extra){
    let msg = TT('gw_wajib_toyyibpay_cat','Category Code ToyyibPay wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }

  let payload = { kode_warung: KODE, provider: provider, mode: mode, aktif: aktif };
  if(apiKey) payload.api_key = apiKey;
  if(webhookSecret) payload.webhook_secret = webhookSecret;
  if(extraVal && provider !== 'xendit'){
    payload.extra = provider === 'midtrans'
      ? { acquirer: extraVal }
      : (provider === 'toyyibpay' ? { category_code: extraVal } : { collection_id: extraVal });
  }
  if(provider === 'midtrans'){
    payload.midtrans_va_channels = Array.from(document.querySelectorAll('.gw-va-channel:checked')).map(cb => String(cb.value || '').toLowerCase());
  }

  setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
  try{
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
    }
    let res = await apiPost('/api/gateway/config/save', payload);
    if(res && res.config){
      tampilGatewayBos(res.config, _getNegaraKodeGatewayBos());
    }
    let provLabel = GATEWAY_LABEL_MAP_BOS[provider] || provider.toUpperCase();
    let msg = TT('gw_simpan_ok','Pengaturan gateway berhasil disimpan') + ' (' + provLabel + ' • ' + mode + (aktif ? ' • ' + TT('gw_status_aktif','AKTIF') : ' • ' + TT('gw_status_nonaktif','Nonaktif')) + ').';
    _setGwInfo('success', msg);
    tampilFeedbackBos('success', msg);
  }catch(e){
    let errMsg = TT('gw_gagal_simpan','Gagal menyimpan pengaturan gateway') + ': ' + ((e && e.message) || '');
    _setGwInfo('error', errMsg);
    tanganiErrorBos(e, TT('gw_gagal_simpan_lbl','Gagal simpan gateway'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function salinWebhookGateway(){
  let elUrl = document.getElementById('gwWebhookUrl');
  let val = (elUrl && elUrl.value) ? elUrl.value : GW_WEBHOOK_URL_PROD;
  try{
    if(typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function'){
      await navigator.clipboard.writeText(val);
    }else if(elUrl){
      elUrl.select();
      document.execCommand('copy');
    }
    let msg = TT('gw_wh_disalin','Alamat webhook disalin:') + ' ' + val;
    _setGwInfo('success', msg);
    tampilFeedbackBos('success', msg);
  }catch(_){
    try{
      if(elUrl){ elUrl.select(); document.execCommand('copy'); }
      let msg = TT('gw_wh_disalin','Alamat webhook disalin:') + ' ' + val;
      _setGwInfo('success', msg);
      tampilFeedbackBos('success', msg);
    }catch(__){
      _setGwInfo('error', TT('gw_wh_salin_manual','Gagal menyalin otomatis. Salin manual:') + ' ' + val);
    }
  }
}
function _formatNominalMasalahBos(row){
  let rawSen = (row && row.received_amount_sen !== null && row.received_amount_sen !== undefined)
    ? Number(row.received_amount_sen)
    : Number((row && row.amount_sen) || 0);
  if(!Number.isFinite(rawSen)) return '-';
  let cur = String((row && row.currency) || '').trim().toUpperCase();
  let val = rawSen / 100;
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(val, cur || undefined);
  }
  if(cur === 'IDR') return 'Rp' + Math.round(val).toLocaleString('id-ID');
  if(cur === 'MYR') return 'RM ' + (Math.round(val * 100) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if(typeof FM === 'function') return FM(val);
  return (cur ? (cur + ' ') : '') + val.toFixed(2);
}
function _labelJenisMasalahBos(issueStatus){
  let s = String(issueStatus || '').trim().toLowerCase();
  if(s === 'paid_late') return TT('gw_issue_telat','Bayar Telat');
  if(s === 'create_failed') return TT('gw_issue_create_failed','Gagal Buat Tagihan');
  if(s === 'refund') return 'Refund';
  if(s === 'chargeback') return 'Chargeback';
  return s ? s.toUpperCase() : TT('gw_issue_masalah','Masalah');
}
function renderMasalahPembayaranBos(rows){
  let box = document.getElementById('gwIssuesList');
  if(!box) return;
  let list = Array.isArray(rows) ? rows : [];
  if(!list.length){
    box.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('gw_issues_kosong','Tidak ada masalah pembayaran.')) + '</div>';
    return;
  }
  box.innerHTML = list.map((r) => {
    let jenis = String(r.issue_status || '').toLowerCase();
    let label = _labelJenisMasalahBos(jenis);
    let nominal = _formatNominalMasalahBos(r);
    let waktu = formatWaktuBos(r.paid_at || r.updated_at || r.created_at);
    let meja = r.meja ? String(r.meja).trim() : '-';
    let mejaLabel = (meja === '-' || /^meja\b/i.test(meja)) ? meja : (TT('meja','Meja') + ' ' + meja);
    let ref = String(r.payment_ref || '');
    let ketTelat = jenis === 'paid_late'
      ? '<div style="margin-top:4px;font-size:13px;font-weight:600;color:var(--danger,#c0392b)">' + esc(TT('gw_issue_ket_telat','Bayar telat, order sudah batal. Refund atau masak manual.')) + '</div>'
      : (r.issue_note ? '<div class="muted" style="margin-top:4px;font-size:12px">' + esc(r.issue_note) + '</div>' : '');
    return '<div style="padding:10px 0;border-top:1px solid var(--line-soft);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">'
      + '<div style="flex:1;min-width:200px">'
      + '<div style="font-weight:700;font-size:14px">' + esc(label) + ' • ' + esc(mejaLabel) + ' • ' + esc(nominal) + '</div>'
      + '<div class="muted" style="font-size:12px;margin-top:2px">' + esc(TT('gw_issue_jam','Jam:')) + ' ' + esc(waktu) + ' • Ref: <code>' + esc(ref) + '</code></div>'
      + ketTelat
      + '</div>'
      + '<button type="button" class="btn-ghost" data-ref="' + esc(ref) + '" onclick="tandaiSelesaiMasalahPembayaran(this)">' + esc(TT('gw_issue_tandai_selesai','Tandai Selesai')) + '</button>'
      + '</div>';
  }).join('');
}
async function muatMasalahPembayaranBos(){
  if(!KODE || !getShopToken()) return;
  let box = document.getElementById('gwIssuesList');
  if(!box) return;
  try{
    let res = await apiPost('/api/gateway/issues/list', { kode_warung: KODE });
    if(res && Array.isArray(res.rows)){
      renderMasalahPembayaranBos(res.rows);
    }
  }catch(e){
    box.innerHTML = '<p class="muted" style="margin:6px 0 0;color:var(--danger,#c0392b)">' + esc(TT('gw_issue_gagal_muat','Gagal memuat masalah pembayaran')) + ': ' + esc((e && e.message) || '') + '</p>';
  }
}
async function tandaiSelesaiMasalahPembayaran(btnEl){
  let ref = btnEl && typeof btnEl.getAttribute === 'function' ? String(btnEl.getAttribute('data-ref') || '').trim() : '';
  if(!ref) return;
  setBtnBusy(btnEl, true, TT('bos_menyimpan','Menyimpan...'));
  try{
    let res = await apiPost('/api/gateway/issues/resolve', { kode_warung: KODE, payment_ref: ref });
    if(!res || !res.ok) throw new Error((res && res.error) || TT('gw_issue_gagal_resolve','Gagal menandai selesai'));
    tampilFeedbackBos('success', TT('gw_issue_ditandai_ok','Masalah pembayaran ditandai selesai.'));
    await muatMasalahPembayaranBos();
  }catch(e){
    tanganiErrorBos(e, TT('gw_issue_gagal_resolve','Gagal menandai selesai'), btnEl);
    setBtnBusy(btnEl, false);
  }
}
async function muatLoyaltyBos(){
  if(!KODE || !getShopToken()) return;
  let chk = document.getElementById('loyAktif');
  let inp = document.getElementById('loyNominalUnit');
  let inpTukar = document.getElementById('loyNilaiTukarUnit');
  let inpMin = document.getElementById('loyMinTukarPoin');
  let info = document.getElementById('loyInfo');
  if(!chk && !inp) return;
  try{
    let res = await apiPost('/api/loyalty/config/get', { kode_warung: KODE });
    let cfg = (res && res.config) || { aktif: false, nominal_per_unit: 10, poin_per_nominal: 1, nilai_tukar_sen: 10, min_tukar_poin: 10 };
    if(chk) chk.checked = Boolean(cfg.aktif);
    if(inp) inp.value = String(cfg.nominal_per_unit || 10);
    if(inpTukar) inpTukar.value = String(Math.round(Number(cfg.nilai_tukar_sen) || 0) / 100);
    if(inpMin) inpMin.value = String(cfg.min_tukar_poin || 10);
    if(info) info.textContent = cfg.aktif
      ? (TT('loy_status_aktif_belanja','Aktif • Belanja') + ' ' + FM(cfg.nominal_per_unit || 10) + ' = ' + (cfg.poin_per_nominal || 1) + ' ' + TT('loy_status_poin','poin') + ' • 1 ' + TT('loy_status_poin','poin') + ' = ' + FM((Number(cfg.nilai_tukar_sen) || 0) / 100) + ' • ' + TT('loy_status_min','Min') + ' ' + (cfg.min_tukar_poin || 10) + ' ' + TT('loy_status_poin','poin'))
      : TT('loy_status_nonaktif','Nonaktif • Poin belum dihitung saat bayar.');
  }catch(e){
    if(info) info.textContent = TT('loy_gagal_muat','Gagal memuat pengaturan loyalty') + ': ' + ((e && e.message) || '');
  }
}
async function simpanLoyaltyBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanLoyalty');
  let chk = document.getElementById('loyAktif');
  let inp = document.getElementById('loyNominalUnit');
  let inpTukar = document.getElementById('loyNilaiTukarUnit');
  let inpMin = document.getElementById('loyMinTukarPoin');
  let info = document.getElementById('loyInfo');
  let aktif = Boolean(chk && chk.checked);
  let rawNom = String(inp && inp.value !== undefined ? inp.value : '').trim();
  let nominalUnit = rawNom === '' ? 0 : Math.floor(parseHargaInputBos(rawNom));
  let rawTukar = String(inpTukar && inpTukar.value !== undefined ? inpTukar.value : '').trim();
  let nilaiTukarUnit = rawTukar === '' ? 0 : parseHargaInputBos(rawTukar);
  let nilaiTukarSen = Number.isFinite(nilaiTukarUnit) ? Math.round(nilaiTukarUnit * 100) : NaN;
  let minTukarPoin = Math.floor(Number(inpMin ? inpMin.value : 10) || 0);
  if(!Number.isFinite(nominalUnit) || nominalUnit < 1){
    let msg = TT('loy_err_nominal','Nominal belanja per 1 poin harus minimal 1.');
    if(info) info.textContent = msg;
    tampilFeedbackBos('error', msg);
    return;
  }
  if(!Number.isFinite(nilaiTukarSen) || nilaiTukarSen < 0){
    let msg = TT('loy_err_tukar','Nilai tukar per 1 poin harus 0 atau lebih.');
    if(info) info.textContent = msg;
    tampilFeedbackBos('error', msg);
    return;
  }
  if(!Number.isFinite(minTukarPoin) || minTukarPoin < 1){
    let msg = TT('loy_err_min','Minimal tukar poin harus minimal 1.');
    if(info) info.textContent = msg;
    tampilFeedbackBos('error', msg);
    return;
  }
  setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
  try{
    let res = await apiPost('/api/loyalty/config/save', {
      kode_warung: KODE,
      aktif,
      nominal_per_unit: nominalUnit,
      poin_per_nominal: 1,
      nilai_tukar_sen: nilaiTukarSen,
      min_tukar_poin: minTukarPoin,
    });
    if(!res || !res.ok) throw new Error((res && res.error) || TT('loy_gagal_simpan_srv','Gagal menyimpan pengaturan loyalty'));
    let cfg = res.config || { aktif, nominal_per_unit: nominalUnit, poin_per_nominal: 1, nilai_tukar_sen: nilaiTukarSen, min_tukar_poin: minTukarPoin };
    if(info) info.textContent = cfg.aktif
      ? (TT('loy_status_aktif_belanja','Aktif • Belanja') + ' ' + FM(cfg.nominal_per_unit || nominalUnit) + ' = ' + (cfg.poin_per_nominal || 1) + ' ' + TT('loy_status_poin','poin') + ' • 1 ' + TT('loy_status_poin','poin') + ' = ' + FM((Number(cfg.nilai_tukar_sen) || 0) / 100) + ' • ' + TT('loy_status_min','Min') + ' ' + (cfg.min_tukar_poin || 10) + ' ' + TT('loy_status_poin','poin'))
      : TT('loy_status_nonaktif','Nonaktif • Poin belum dihitung saat bayar.');
    tampilFeedbackBos('success', TT('loy_simpan_ok','Pengaturan loyalty berhasil disimpan.'));
  }catch(e){
    tanganiErrorBos(e, TT('loy_gagal_simpan','Gagal menyimpan loyalty'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function renderTimezoneOptionsBos(negaraKode){
  let sel = document.getElementById('tzWarungSelect');
  if(!sel) return;
  let cfg = _getNegaraConfigBos(negaraKode);
  if(!cfg || !Array.isArray(cfg.timezones)) return;
  sel.innerHTML = cfg.timezones.map(z => '<option value="' + escAttr(z.value) + '">' + esc(z.label) + '</option>').join('');
}
function tampilTimezoneBos(){
  let cfg = _getNegaraConfigBos();
  renderTimezoneOptionsBos(cfg ? cfg.kode : '');
  let tz = tzWarung();
  let sel = document.getElementById('tzWarungSelect');
  if(sel){
    let hasOpt = Array.from(sel.options || []).some(o => o.value === tz);
    if(hasOpt) sel.value = tz;
    else if(cfg && cfg.tz_default) sel.value = cfg.tz_default;
  }
  let info = document.getElementById('tzWarungInfo');
  if(info) info.textContent = TT('bos_tz_aktif_prefix','Aktif:') + ' ' + tz + ' (' + tzLabelShort(tz) + ') • ' + TT('bos_tz_hari_ini','Hari ini:') + ' ' + tanggalJakartaHariIni(0);
}
async function simpanTimezoneBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanTimezone');
  let sel = document.getElementById('tzWarungSelect');
  let cfg = _getNegaraConfigBos();
  let tz = (sel && sel.value) || (cfg && cfg.tz_default) || 'Asia/Kuala_Lumpur';
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
try{
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    throw new Error(TT('bos_tidak_ada_internet','Tidak ada koneksi internet. Belum tersimpan, coba lagi.'));
  }
  if(typeof window.simpanTimezoneKeServer === 'function'){
    let ok = await window.simpanTimezoneKeServer(tz, KODE);
    if(ok === false) throw new Error(TT('bos_tz_gagal_server','Gagal menyimpan zona waktu ke server'));
  }else if(typeof window.setTimezoneWarung === 'function'){
    window.setTimezoneWarung(tz, KODE);
  }
  tampilTimezoneBos();
  await syncKeuanganHariIni(tanggalJakartaHariIni(0));
  await tulisLog('SET_TIMEZONE', tz, '', '');
  let msg = TT('bos_tz_disimpan','Zona waktu warung disimpan:') + ' ' + tz;
  try{
    let bcEl = document.getElementById('bosContent');
    if(bcEl && !bcEl.classList.contains('hidden')) hitungOmset();
  }catch(errRefresh){
    console.error('Refresh hitungOmset gagal setelah simpan timezone:', errRefresh);
    let warnMsg = msg + ' (tetapi muat ulang ringkasan gagal, silakan refresh halaman)';
    tampilFeedbackBos('error', warnMsg);
    alert(warnMsg);
    return;
  }
  tampilFeedbackBos('success', msg);
  alert(msg);
}catch(e){
  console.error('simpanTimezoneBos gagal:', e);
  tanganiErrorBos(e, TT('bos_tz_gagal','Gagal simpan zona waktu'), btn);
}finally{
  setBtnBusy(btn, false);
}
}
async function cariOrder(){
kataCari = document.getElementById('inputCari').value.trim().toLowerCase();
if(typeof window._tulisBosView === 'function') window._tulisBosView({ kataCari: kataCari });
if(!kataCari){ ordersCariBos = null; hitungOmset(); return; }
try{
  let res = await fetchOrdersServer({ full: true });
  ordersCariBos = res.rows;
}catch(e){
  ordersCariBos = null;
  alert(TT('gagal','Gagal') + ': ' + e.message);
}
hitungOmset();
}
function resetCari(){ kataCari = ''; ordersCariBos = null; setVal('inputCari', ''); if(typeof window._tulisBosView === 'function') window._tulisBosView({ kataCari: '' }); hitungOmset(); }
function teksLaporan(){
let l = laporanTerakhir;
let lr = laporanLabaRugiBos;
let ak = laporanArusKasBos;
if(lr && lr.ok){
  let periode = lr.dari === lr.sampai ? lr.dari : (lr.dari + ' s/d ' + lr.sampai);
  let lines = [
    TT('lap_judul','LAPORAN') + ' ' + KODE,
    TT('lap_wa_periode','Periode') + ': ' + periode,
    '',
    '[' + TT('lap_wa_lr','LABA RUGI') + ']',
    TT('lap_lr_penjualan','Penjualan') + ': ' + FM(lr.penjualan),
    TT('lap_order','Pesanan') + ': ' + (lr.order_count || 0),
    TT('lap_lr_modal','Modal (Snapshot)') + ': ' + FM(lr.modal),
    TT('lap_lr_laba_kotor','Laba Kotor') + ': ' + FM(lr.laba_kotor),
  ];
  let katList = Array.isArray(lr.biaya_per_kategori) ? lr.biaya_per_kategori : [];
  if(katList.length){
    lines.push(TT('lap_lr_biaya_judul','Biaya per Kategori') + ':');
    katList.forEach(function(k){
      lines.push('- ' + _labelKategoriBiaya(k.kode, k.nama) + ': ' + FM(k.total));
    });
  }
  lines.push(TT('lap_lr_total_biaya','Total Biaya') + ': ' + FM(lr.total_biaya));
  lines.push(TT('lap_lr_laba_bersih','Laba Bersih') + ': ' + FM(lr.laba_bersih));
  if(ak && ak.ok && ak.summary){
    let s = ak.summary;
    lines.push('');
    lines.push('[' + TT('lap_wa_ak','ARUS KAS') + ']');
    lines.push(TT('lap_ak_saldo_awal','Saldo Awal') + ': ' + FM(s.saldo_awal));
    lines.push(TT('lap_ak_masuk','Uang Masuk') + ': ' + FM(s.uang_masuk));
    lines.push(TT('lap_ak_keluar','Uang Keluar') + ': ' + FM(s.uang_keluar));
    lines.push('- ' + TT('lap_ak_keluar_supplier','Bayar Supplier') + ': ' + FM(s.keluar_supplier));
    lines.push('- ' + TT('lap_ak_keluar_biaya','Biaya') + ': ' + FM(s.keluar_biaya));
    lines.push(TT('lap_ak_saldo_akhir','Saldo Akhir') + ': ' + FM(s.saldo_akhir));
  }
  lines.push('');
  lines.push(TT('lap_menu_laku','Menu Laku') + ': ' + (lr.top_menu || l.top || '-'));
  lines.push(TT('lap_batal','Batal') + ': ' + (lr.batal_count !== undefined ? lr.batal_count : l.batal));
  return lines.join('\n');
}
let metodeNt = (typeof window !== 'undefined' && typeof window.getMetodeNonTunaiWarung === 'function') ? window.getMetodeNonTunaiWarung(KODE) : '';
let nonTunaiLines = [];
if(metodeNt === 'DuitNow'){
  nonTunaiLines.push('DuitNow: ' + FM(l.duitnow || 0));
  if((Number(l.qris) || 0) > 0) nonTunaiLines.push('QRIS: ' + FM(l.qris));
} else if(metodeNt === 'QRIS'){
  nonTunaiLines.push('QRIS: ' + FM(l.qris || 0));
  if((Number(l.duitnow) || 0) > 0) nonTunaiLines.push('DuitNow: ' + FM(l.duitnow));
} else {
  if((Number(l.qris) || 0) > 0) nonTunaiLines.push('QRIS: ' + FM(l.qris));
  if((Number(l.duitnow) || 0) > 0) nonTunaiLines.push('DuitNow: ' + FM(l.duitnow));
}
let nonTunaiBlock = nonTunaiLines.length ? (nonTunaiLines.join('\n') + '\n') : '';
return TT('lap_judul','LAPORAN') + ' ' + KODE + '\n' + TT('lap_tanggal','Tanggal') + ': ' + l.tanggal + '\n' + TT('lap_omset','Omzet') + ': ' + FM(l.omset) + '\n' + TT('lap_order','Pesanan') + ': ' + l.order + '\n' + TT('lap_modal','Modal') + ': ' + FM(l.modal) + '\n' + TT('lap_laba_kotor','Laba Kotor') + ': ' + FM(l.untung) + '\n' + TT('lap_biaya','Biaya') + ': ' + FM(l.biaya) + '\n' + TT('lap_laba_bersih','Laba Bersih') + ': ' + FM(l.untungBersih) + '\n' + TT('lap_tunai','Tunai') + ': ' + FM(l.tunai) + '\n' + nonTunaiBlock + TT('lap_transfer','Transfer') + ': ' + FM(l.transfer) + '\n' + TT('lap_menu_laku','Menu Laku') + ': ' + l.top + '\n' + l.untungMenuText + TT('lap_batal','Batal') + ': ' + l.batal;
}
async function simpanWaBos(btnEl){
let inp = document.getElementById('inputWaBos');
let no = (inp ? inp.value : '').trim().replace(/[^0-9]/g, '');
if(!no){ tampilFeedbackBos('error', TT('bos_isi_no_wa','Isi nomor WA!')); alert(TT('bos_isi_no_wa','Isi nomor WA!')); return false; }
if(inp) inp.value = no;
try{ localStorage.setItem('wa_bos_' + KODE, no); }catch(_){}
setBtnBusy(btnEl, true, TT('bos_menyimpan','Menyimpan...'));
try{
  if(typeof window.simpanSettingServer === 'function'){
    await window.simpanSettingServer('wa_bos', { nomor: no }, KODE);
  }
  tampilFeedbackBos('success', TT('bos_wa_tersimpan', 'Nomor WA Bos tersimpan.'));
  return true;
}catch(e){
  tampilFeedbackBos('error', TT('gagal','Gagal') + ': ' + ((e && e.message) || ''));
  return false;
}finally{
  setBtnBusy(btnEl, false);
}
}
function kirimWaBos(){
let no = (document.getElementById('inputWaBos').value || '').trim().replace(/[^0-9]/g, '');
if(!no) return alert(TT('bos_isi_no_wa','Isi nomor WA!'));
try{ localStorage.setItem('wa_bos_' + KODE, no); }catch(_){}
if(typeof window.simpanSettingServer === 'function'){
  Promise.resolve(window.simpanSettingServer('wa_bos', { nomor: no }, KODE)).catch(function(){});
}
window.open('https://wa.me/' + no + '?text=' + encodeURIComponent(teksLaporan()), '_blank');
}
async function salinLaporan(){
let teks = teksLaporan(); let info = document.getElementById('salinInfo');
try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(teks); if(info) info.innerText = TT('bos_salin_ok','Tersalin!'); return; } }catch(e){}
try{
let ta = document.createElement('textarea'); ta.value = teks; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = document.execCommand('copy'); document.body.removeChild(ta);
if(ok){ if(info) info.innerText = TT('bos_salin_ok','Tersalin!'); }else{ alert(TT('bos_salin_gagal_auto','Gagal menyalin otomatis. Gunakan tombol Print atau WhatsApp.')); }
}catch(e){ alert(TT('bos_salin_gagal','Gagal menyalin:') + ' ' + e.message); }
}
function csvEscapeCell(val, isNum){
if(isNum){
  let n = Number(val);
  return isFinite(n) ? String(n) : '0';
}
let s = String(val === null || val === undefined ? '' : val);
if(/^[=+\-@\t\r]/.test(s)) s = "'" + s;
if(/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
return s;
}
function buildCsvLaporan(opts){
let cfg = opts || {};
let mode = cfg.mode || 'harian';
let hargaMap = {};
db.menus.forEach(m => { hargaMap[m.n] = m.h || 0; });
let headers = ['tanggal','meja','menu','qty','harga','total','diskon','bayar','kasir','pelayan','status','varian','catatan'];
let suffix = '';
let rows = [];
let totalOmset = 0;
let ymTarget = '';
let filterFn = () => false;
if(mode === 'rentang'){
  let dari = String(cfg.dari || tanggalDari || '').trim();
  let sampai = String(cfg.sampai || tanggalSampai || '').trim();
  if(!dari || !sampai) throw new Error('Isi tanggal Dari & Sampai dulu!');
  if(dari > sampai) throw new Error('Tanggal Dari tidak boleh lebih besar dari Sampai!');
  suffix = dari + '_sd_' + sampai;
  filterFn = (tgl) => tgl >= dari && tgl <= sampai;
}else if(mode === 'bulanan'){
  ymTarget = String(cfg.bulan || '').trim() || (tanggalDipilih || tanggalDari || tanggalJakartaHariIni(0)).slice(0, 7);
  if(!/^\d{4}-\d{2}$/.test(ymTarget)) throw new Error('Format bulan harus YYYY-MM');
  suffix = ymTarget;
  filterFn = (tgl) => tgl.slice(0, 7) === ymTarget;
}else{
  let tglTarget = String(cfg.tanggal || tanggalDipilih || tanggalJakartaHariIni(0)).trim();
  suffix = tglTarget;
  filterFn = (tgl) => tgl === tglTarget;
}
let sourceOrders = Array.isArray(cfg.ordersOverride) ? cfg.ordersOverride : db.orders;
let matched = sourceOrders.filter(o => o.status === 'selesai' && filterFn(tanggalJakarta(o.created)))
  .sort((a, b) => new Date(a.created) - new Date(b.created));
matched.forEach(o => {
  let tgl = tanggalJakarta(o.created);
  let qty = Math.max(1, Number(o.qty) || 1);
  let total = o.total > 0 ? o.total : Math.round((hargaMap[o.menu] || 0) * qty * 100) / 100;
  let hrg = o.harga > 0 ? o.harga : (hargaMap[o.menu] || (qty ? Math.round((total / qty) * 100) / 100 : 0));
  let disc = Math.min(100, Math.max(0, Number(o.diskon) || 0));
  totalOmset = Math.round((totalOmset + total) * 100) / 100;
  rows.push([
    csvEscapeCell(tgl, false),
    csvEscapeCell(o.meja || '', false),
    csvEscapeCell(o.menu || '', false),
    csvEscapeCell(qty, true),
    csvEscapeCell(hrg, true),
    csvEscapeCell(total, true),
    csvEscapeCell(disc, true),
    csvEscapeCell((String(o.bayar || '').toLowerCase() === 'campur' && Array.isArray(o.payment_parts) && o.payment_parts.length) ? ('Campur (' + o.payment_parts.map(pp => (pp.metode || 'Tunai') + ':' + (Math.round(((Number(pp.amount_sen) || 0) / 100) * 100) / 100)).join(', ') + ')') : (o.bayar || 'Tunai'), false),
    csvEscapeCell(o.kasir || '', false),
    csvEscapeCell(o.pelayan || '', false),
    csvEscapeCell(o.status || 'selesai', false),
    csvEscapeCell(o.varian || '', false),
    csvEscapeCell(o.catatan || '', false)
  ].join(','));
});
if(mode === 'bulanan' && rekapBulananMap && typeof rekapBulananMap === 'object' && rekapBulananMap[ymTarget]){
  let r = rekapBulananMap[ymTarget];
  let rOmset = Math.round((Number(r.omset) || 0) * 100) / 100;
  let rOrder = Number(r.order) || 0;
  if(rOmset > 0 || rOrder > 0){
    let rQty = Number(r.porsi) || rOrder || 1;
    totalOmset = Math.round((totalOmset + rOmset) * 100) / 100;
    let byrParts = ['Tunai:' + (Number(r.tunai) || 0)];
    let qrisVal = Number(r.qris) || 0;
    let dnVal = Number(r.duitnow) || 0;
    let mNtCsv = (typeof window !== 'undefined' && typeof window.getMetodeNonTunaiWarung === 'function') ? window.getMetodeNonTunaiWarung(KODE) : '';
    if(mNtCsv === 'DuitNow'){
      byrParts.push('DuitNow:' + dnVal);
      if(qrisVal > 0) byrParts.push('QRIS:' + qrisVal);
    } else if(mNtCsv === 'QRIS'){
      byrParts.push('QRIS:' + qrisVal);
      if(dnVal > 0) byrParts.push('DuitNow:' + dnVal);
    } else {
      if(qrisVal > 0) byrParts.push('QRIS:' + qrisVal);
      if(dnVal > 0) byrParts.push('DuitNow:' + dnVal);
    }
    byrParts.push('Transfer:' + (Number(r.transfer) || 0));
    let byrNote = byrParts.join(' ');
    rows.push([
      csvEscapeCell(ymTarget + '-01', false),
      csvEscapeCell('ARSIP', false),
      csvEscapeCell('Rekap Arsip ' + ymTarget + ' (' + rOrder + ' order)', false),
      csvEscapeCell(rQty, true),
      csvEscapeCell(rOmset, true),
      csvEscapeCell(rOmset, true),
      csvEscapeCell(0, true),
      csvEscapeCell(byrNote, false),
      csvEscapeCell('ARSIP', false),
      csvEscapeCell('', false),
      csvEscapeCell('selesai', false),
      csvEscapeCell('', false),
      csvEscapeCell('Rekap arsip bulanan >45 hari', false)
    ].join(','));
  }
}
let safeKode = (KODE || 'WARUNGKU').replace(/[^a-zA-Z0-9_-]/g, '');
let filename = safeKode + '_' + suffix + '.csv';
let csv = headers.join(',') + '\r\n' + rows.join('\r\n');
return { filename, csv, totalOmset, rowCount: rows.length };
}
function downloadCsvFile(filename, csvText){
let blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
let url = URL.createObjectURL(blob);
let a = document.createElement('a');
a.href = url;
a.download = filename;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
setTimeout(() => { try{ URL.revokeObjectURL(url); }catch(_){} }, 1000);
}
async function exportCsvHarian(){
if(!isLaporanAktifBos()){ pesanTerkunciLaporanBos(); return; }
try{
  let tglTarget = String(tanggalDipilih || tanggalJakartaHariIni(0)).trim();
  let resOrders = await fetchOrdersServer({
    cutoffIso: ymdStartUtcIsoBos(tglTarget),
    endIso: ymdStartUtcIsoBos(tambahHariJakarta(tglTarget, 1))
  });
  let res = buildCsvLaporan({ mode: 'harian', tanggal: tglTarget, ordersOverride: resOrders.rows });
  downloadCsvFile(res.filename, res.csv);
  let info = document.getElementById('salinInfo');
  if(info) info.innerText = 'CSV: ' + res.filename + ' (' + res.rowCount + ' • ' + FM(res.totalOmset) + ')';
}catch(e){ alert(e.message); }
}
async function exportCsvRentang(){
if(!isLaporanAktifBos()){ pesanTerkunciLaporanBos(); return; }
try{
  let dariEl = document.getElementById('filterDari');
  let sampaiEl = document.getElementById('filterSampai');
  let dari = tanggalDari || (dariEl ? dariEl.value : '');
  let sampai = tanggalSampai || (sampaiEl ? sampaiEl.value : '');
  if(!dari || !sampai) throw new Error('Isi tanggal Dari & Sampai dulu!');
  if(dari > sampai) throw new Error('Tanggal Dari tidak boleh lebih besar dari Sampai!');
  let resOrders = await fetchOrdersServer({
    cutoffIso: ymdStartUtcIsoBos(dari),
    endIso: ymdStartUtcIsoBos(tambahHariJakarta(sampai, 1))
  });
  let res = buildCsvLaporan({ mode: 'rentang', dari, sampai, ordersOverride: resOrders.rows });
  downloadCsvFile(res.filename, res.csv);
  let info = document.getElementById('salinInfo');
  if(info) info.innerText = 'CSV: ' + res.filename + ' (' + res.rowCount + ' • ' + FM(res.totalOmset) + ')';
}catch(e){ alert(e.message); }
}
async function exportCsvBulanan(bulanArg){
if(!isLaporanAktifBos()){ pesanTerkunciLaporanBos(); return; }
try{
  let inp = document.getElementById('csvBulanPilih');
  let bulan = bulanArg || (inp ? inp.value : '') || (tanggalDipilih || tanggalDari || tanggalJakartaHariIni(0)).slice(0, 7);
  if(!/^\d{4}-\d{2}$/.test(bulan)) throw new Error('Format bulan harus YYYY-MM');
  let resOrders = await fetchOrdersServer({
    cutoffIso: ymdStartUtcIsoBos(bulan + '-01'),
    endIso: ymdStartUtcIsoBos(nextMonthStartYmdBos(bulan))
  });
  let res = buildCsvLaporan({ mode: 'bulanan', bulan, ordersOverride: resOrders.rows });
  downloadCsvFile(res.filename, res.csv);
  let info = document.getElementById('salinInfo');
  if(info) info.innerText = 'CSV: ' + res.filename + ' (' + res.rowCount + ' • ' + FM(res.totalOmset) + ')';
}catch(e){ alert(e.message); }
}
let autoArsipRunning = false;
async function syncRekapBulanan(){
try{
if(typeof window.bacaSettingServer !== 'function') return;
let d = await window.bacaSettingServer('rekap_bulanan', KODE);
if(d && typeof d === 'object'){
rekapBulananMap = d;
try{ localStorage.setItem('km_rekap_bulanan_' + KODE, JSON.stringify(rekapBulananMap)); }catch(_){}
}
}catch(e){}
}
function mergeRekapDelta(baseMap, deltaMap){
let nextMap = JSON.parse(JSON.stringify(baseMap || {}));
Object.entries(deltaMap || {}).forEach(([ym, r]) => {
if(!/^\d{4}-\d{2}$/.test(ym) || !r) return;
if(!nextMap[ym]) nextMap[ym] = { omset: 0, modal: 0, order: 0, porsi: 0, tunai: 0, qris: 0, duitnow: 0, transfer: 0 };
nextMap[ym].omset = Math.round((Number(nextMap[ym].omset || 0) + (Number(r.omset) || 0)) * 100) / 100;
nextMap[ym].modal = Math.round((Number(nextMap[ym].modal || 0) + (Number(r.modal) || 0)) * 100) / 100;
nextMap[ym].order = (Number(nextMap[ym].order) || 0) + (Number(r.order) || 0);
nextMap[ym].porsi = (Number(nextMap[ym].porsi) || 0) + (Number(r.porsi) || 0);
nextMap[ym].tunai = Math.round((Number(nextMap[ym].tunai || 0) + (Number(r.tunai) || 0)) * 100) / 100;
nextMap[ym].qris = Math.round((Number(nextMap[ym].qris || 0) + (Number(r.qris) || 0)) * 100) / 100;
nextMap[ym].duitnow = Math.round((Number(nextMap[ym].duitnow || 0) + (Number(r.duitnow) || 0)) * 100) / 100;
nextMap[ym].transfer = Math.round((Number(nextMap[ym].transfer || 0) + (Number(r.transfer) || 0)) * 100) / 100;
nextMap[ym].updatedAt = new Date().toISOString();
});
return nextMap;
}
function buildRekapDelta(ordersList){
let harga = {}, modal = {}; db.menus.forEach(m => { harga[m.n] = m.h || 0; modal[m.n] = m.modal || 0; });
let delta = {}, totalOmset = 0;
ordersList.forEach(o => {
if(o.status !== 'selesai') return;
let ym = tanggalJakarta(o.created).slice(0, 7);
if(!/^\d{4}-\d{2}$/.test(ym)) return;
let total = o.total > 0 ? o.total : (harga[o.menu] || 0) * (o.qty || 1);
let mdlUnit = (o.modal_snapshot !== null && o.modal_snapshot !== undefined && Number.isFinite(Number(o.modal_snapshot))) ? Number(o.modal_snapshot) : (modal[o.menu] || 0);
let mdl = mdlUnit * (o.qty || 1);
totalOmset += total;
if(!delta[ym]) delta[ym] = { omset: 0, modal: 0, order: 0, porsi: 0, tunai: 0, qris: 0, duitnow: 0, transfer: 0 };
delta[ym].omset = Math.round((delta[ym].omset + total) * 100) / 100;
delta[ym].modal = Math.round((delta[ym].modal + mdl) * 100) / 100;
delta[ym].order += 1;
delta[ym].porsi += (o.qty || 1);
let byr = o.bayar || 'Tunai';
if(String(byr).toLowerCase() === 'campur' && Array.isArray(o.payment_parts) && o.payment_parts.length){
  o.payment_parts.forEach(pp => {
    let pm = String(pp.metode || 'Tunai');
    let pv = Math.round(((pp.amount_sen !== undefined ? Number(pp.amount_sen) / 100 : Number(pp.amount) || 0)) * 100) / 100;
    if(pv <= 0) return;
    if(pm === 'QRIS') delta[ym].qris = Math.round((delta[ym].qris + pv) * 100) / 100;
    else if(pm === 'DuitNow') delta[ym].duitnow = Math.round((delta[ym].duitnow + pv) * 100) / 100;
    else if(pm === 'Transfer') delta[ym].transfer = Math.round((delta[ym].transfer + pv) * 100) / 100;
    else delta[ym].tunai = Math.round((delta[ym].tunai + pv) * 100) / 100;
  });
} else {
  if(byr === 'QRIS') delta[ym].qris = Math.round((delta[ym].qris + total) * 100) / 100;
  else if(byr === 'DuitNow') delta[ym].duitnow = Math.round((delta[ym].duitnow + total) * 100) / 100;
  else if(byr === 'Transfer') delta[ym].transfer = Math.round((delta[ym].transfer + total) * 100) / 100;
  else delta[ym].tunai = Math.round((delta[ym].tunai + total) * 100) / 100;
}
});
return { delta, totalOmset };
}
async function flushPendingRekap(){
if(!KODE || !navigator.onLine) return true;
let key = 'km_pending_rekap_' + KODE;
let raw = '';
try{ raw = localStorage.getItem(key) || ''; }catch(_){}
if(!raw) return true;
try{
let pending = JSON.parse(raw);
if(!pending || typeof pending !== 'object' || !Object.keys(pending).length){
localStorage.removeItem(key);
return true;
}
await syncRekapBulanan();
let nextMap = mergeRekapDelta(rekapBulananMap, pending);
if(typeof window.simpanSettingServer !== 'function') return false;
let ok = await window.simpanSettingServer('rekap_bulanan', nextMap, KODE);
if(!ok) return false;
rekapBulananMap = nextMap;
try{
localStorage.setItem('km_rekap_bulanan_' + KODE, JSON.stringify(rekapBulananMap));
localStorage.removeItem(key);
}catch(_){}
return true;
}catch(e){
return false;
}
}
window.addEventListener('online', () => { flushPendingRekap(); });
async function prosesArsipList(targetList){
let flushed = await flushPendingRekap();
if(!flushed) throw new Error('Gagal menyinkronkan rekap tertunda ke server');
let archivedCount = 0, archivedOmset = 0;
let CHUNK = 25;
for(let i = 0; i < targetList.length; i += CHUNK){
let chunk = targetList.slice(i, i + CHUNK);
let deletedChunk = [];
let deletedIds = {};
let stoppedErr = null;
for(let o of chunk){
try{
await apiPost('/api/order/delete', { kode_warung: KODE, id: o.id });
deletedChunk.push(o);
deletedIds[o.id] = true;
}catch(e){
let msg = String((e && e.message) || '');
if((e && (e.code === 404 || e.status === 404)) || /not found/i.test(msg)){
deletedIds[o.id] = true;
}else{
stoppedErr = e;
break;
}
}
}
if(Object.keys(deletedIds).length){
db.orders = db.orders.filter(x => !deletedIds[x.id]);
if(Array.isArray(ordersLaporanBos)) ordersLaporanBos = ordersLaporanBos.filter(x => !deletedIds[x.id]);
if(Array.isArray(ordersCariBos)) ordersCariBos = ordersCariBos.filter(x => !deletedIds[x.id]);
}
if(deletedChunk.length){
let { delta, totalOmset } = buildRekapDelta(deletedChunk);
archivedCount += deletedChunk.length;
archivedOmset += totalOmset;
if(Object.keys(delta).length){
await syncRekapBulanan();
let nextMap = mergeRekapDelta(rekapBulananMap, delta);
let ok = typeof window.simpanSettingServer === 'function'
? await window.simpanSettingServer('rekap_bulanan', nextMap, KODE)
: false;
if(ok){
rekapBulananMap = nextMap;
try{ localStorage.setItem('km_rekap_bulanan_' + KODE, JSON.stringify(rekapBulananMap)); }catch(_){}
}else{
try{
let pKey = 'km_pending_rekap_' + KODE;
let curPending = JSON.parse(localStorage.getItem(pKey) || '{}') || {};
localStorage.setItem(pKey, JSON.stringify(mergeRekapDelta(curPending, delta)));
}catch(_){}
throw new Error('Order terhapus, tetapi gagal menyimpan rekap ke server (tersimpan di antrean lokal).');
}
}
}
if(stoppedErr) throw stoppedErr;
}
return { count: archivedCount, omset: archivedOmset };
}
function renderRekapArsip(){
let b45 = new Date(); b45.setDate(b45.getDate() - 45);
let siap45 = db.orders.filter(o => (o.status === 'selesai' || o.status === 'batal') && new Date(o.created) < b45);
let infoEl = document.getElementById('arsipInfo');
if(infoEl){
infoEl.textContent = siap45.length
? (siap45.length + ' ' + TT('siap_arsip_45','order >45 hari siap direkap & diarsip'))
: '';
}
let listEl = document.getElementById('rekapBulananList');
if(listEl){
let entries = Object.entries(rekapBulananMap || {}).filter(([ym]) => /^\d{4}-\d{2}$/.test(ym)).sort((a, b) => b[0].localeCompare(a[0]));
listEl.innerHTML = entries.length
? entries.map(([ym, r]) => {
let unt = (Number(r.omset) || 0) - (Number(r.modal) || 0);
return `<div class="item"><div><b>${esc(ym)}</b><br><small class="muted num">${Number(r.order) || 0} order • ${TT('untung_kotor','Untung')}: ${FM(unt)}</small></div><b class="num">${FM(r.omset || 0)}</b></div>`;
}).join('')
: '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada_arsip','Belum ada rekap arsip bulanan.')) + '</div>';
}
}
async function arsipLama(){
let b = new Date(); b.setDate(b.getDate() - 30);
let resOrders = await fetchOrdersServer({ full: true, endIso: b.toISOString() });
let lama = resOrders.rows.filter(o => o.status === 'batal' && new Date(o.created) < b);
if(!lama.length) return alert(TT('bos_arsip_batal_kosong','Tidak ada order BATAL >30 hari. Untuk order SELESAI >45 hari, gunakan tombol Rekap & Arsip >45 Hari.'));
if(!confirm(TT('bos_arsip_batal_konfirm_a','Hapus ') + lama.length + TT('bos_arsip_batal_konfirm_b',' order BATAL >30 hari?'))) return;
for(let o of lama) await delDoc('orders', o.id); await tulisLog('ARSIP_BATAL', 'Hapus ' + lama.length + ' order batal >30 hari', '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function autoArsip45Hari(){
if(!KODE || !navigator.onLine || !loadedOnceBos || autoArsipRunning) return;
let bc = document.getElementById('bosContent');
if(!bc || bc.classList.contains('hidden')) return;
let lastRun = 0;
try{ lastRun = parseInt(localStorage.getItem('km_last_auto_arsip_' + KODE) || '0', 10) || 0; }catch(_){}
if(lastRun > 0 && Date.now() - lastRun < 6 * 3600 * 1000) return;
autoArsipRunning = true;
try{
let flushed = await flushPendingRekap();
if(!flushed) return;
let b = new Date(); b.setDate(b.getDate() - 45);
let resOrders = await fetchOrdersServer({ full: true, endIso: b.toISOString() });
let target = resOrders.rows
.filter(o => (o.status === 'selesai' || o.status === 'batal') && new Date(o.created) < b)
.sort((a, b) => new Date(a.created) - new Date(b.created));
if(!target.length){
try{ localStorage.setItem('km_last_auto_arsip_' + KODE, String(Date.now())); }catch(_){}
return;
}
let batch = target.slice(0, 100);
let res = await prosesArsipList(batch);
if(res.count > 0){
if(target.length <= batch.length){
try{ localStorage.setItem('km_last_auto_arsip_' + KODE, String(Date.now())); }catch(_){}
}
await tulisLog('AUTO_ARSIP_45', 'Auto-arsip ' + res.count + ' order >45 hari (Omset direkap: ' + FM(res.omset) + ')', '', '');
let autoEl = document.getElementById('autoArsipInfo');
if(autoEl){
autoEl.textContent = TT('auto_arsip_selesai','Auto-arsip selesai:') + ' ' + res.count + ' order (' + FM(res.omset) + ')';
}
let tglRing = (tanggalDari && tanggalSampai) ? tanggalDari : (tanggalDipilih || tanggalJakartaHariIni(0));
await loadRingkasanOrderBos(tglRing, dbOrdersCutoffIso);
hitungOmset();
}
}catch(e){
console.log('Auto-arsip dilewati:', e && e.message ? e.message : e);
}finally{
autoArsipRunning = false;
}
}
async function arsipRekap45Hari(){
if(!isLaporanAktifBos()){ pesanTerkunciLaporanBos(); return; }
if(!navigator.onLine) return alert(TT('bos_arsip_harus_online','Harus online untuk menyimpan rekap & mengarsip order.'));
if(autoArsipRunning) return alert(TT('bos_arsip_auto_berjalan','Auto-arsip sedang berjalan, tunggu beberapa detik lalu coba lagi.'));
let b = new Date(); b.setDate(b.getDate() - 45);
let resOrders = await fetchOrdersServer({ full: true, endIso: b.toISOString() });
let target = resOrders.rows.filter(o => (o.status === 'selesai' || o.status === 'batal') && new Date(o.created) < b);
if(!target.length) return alert(TT('bos_arsip_45_kosong','Belum ada order SELESAI/BATAL yang lebih dari 45 hari.'));
let selesaiList = target.filter(o => o.status === 'selesai');
let batalCount = target.length - selesaiList.length;
let { totalOmset } = buildRekapDelta(selesaiList);
let pesan = TT('bos_arsip_45_konfirm_judul','Rekap & arsip ') + target.length + ' ' + TT('bos_arsip_order_45','order >45 hari') + '?\n'
+ '- ' + TT('bos_arsip_45_order_selesai','Order selesai:') + ' ' + selesaiList.length + ' (' + FM(totalOmset) + ')\n'
+ '- ' + TT('bos_arsip_45_order_batal','Order batal:') + ' ' + batalCount + '\n'
+ TT('bos_arsip_45_konfirm_nota','Ringkasan omset bulanan akan disimpan permanen sebelum rincian order dihapus.');
if(!confirm(pesan)) return;
let btn = document.getElementById('btnArsip45');
if(btn){ btn.disabled = true; btn.textContent = TT('memproses','Memproses...'); }
autoArsipRunning = true;
try{
let res = await prosesArsipList(target);
try{ localStorage.setItem('km_last_auto_arsip_' + KODE, String(Date.now())); }catch(_){}
await tulisLog('ARSIP_REKAP_45', 'Arsip ' + res.count + ' order >45 hari (Omset direkap: ' + FM(res.omset) + ')', '', '');
await loadAll(() => { renderRakit(); hitungOmset(); });
tampilFeedbackBos('success', TT('bos_arsip_45_ok_a','Berhasil! ') + res.count + TT('bos_arsip_45_ok_b',' order >45 hari sudah direkap & diarsipkan.'));
}catch(e){
alert(TT('gagal','Gagal') + ': ' + e.message);
}finally{
autoArsipRunning = false;
if(btn){ btn.disabled = false; btn.textContent = TT('rekap_arsip_45','Rekap & Arsip >45 Hari'); }
}
}
async function loadTemplate(t){
if(!confirm(TT('bos_konfirm_timpa_data','Timpa semua data?'))) return;
let allOrdersRes = await fetchOrdersServer({ full: true });
for(let x of db.dapurs) await delDoc('dapurs', x.id); for(let x of db.menus) await delDoc('menus', x.id); for(let x of db.mejas) await delDoc('mejas', x.id); for(let x of db.stafs) await delDoc('stafs', x.id); for(let x of allOrdersRes.rows) await delDoc('orders', x.id);
let data = t === 'kopi' ? { dapurs: ['Bar Kopi', 'Dapur Snack'], menus: [ { n: 'Kopi Hitam', h: 8000, modal: 4000, d: 'Bar Kopi' }, { n: 'Es Kopi Susu', h: 15000, modal: 7000, d: 'Bar Kopi' }, { n: 'Roti Bakar', h: 10000, modal: 5000, d: 'Dapur Snack' } ], mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Take Away'], stafs: [ { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' } ] } : { dapurs: ['Dapur Gorengan', 'Dapur Minuman'], menus: [ { n: 'Ayam Geprek', h: 18000, modal: 10000, d: 'Dapur Gorengan' }, { n: 'Nasi Goreng', h: 15000, modal: 8000, d: 'Dapur Gorengan' }, { n: 'Es Teh', h: 5000, modal: 2000, d: 'Dapur Minuman' } ], mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Meja 4', 'Meja 5', 'Take Away'], stafs: [ { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' }, { n: 'Ani', p: 'Pelayan', pin: '2222', dapur: '' }, { n: 'Kasir', p: 'Kasir', pin: '3333', dapur: '' }, { n: 'Dedi', p: 'Dapur', pin: '4444', dapur: 'Dapur Gorengan' } ] };
if(t === 'kosong') data = { dapurs: [], menus: [], mejas: [], stafs: [] };
for(let v of data.dapurs) await addDoc('dapurs', { nama: v }); for(let m of data.menus) await addDoc('menus', { nama: m.n, harga: m.h, modal: m.modal, dapur: m.d, kategori: 'Makanan', stok: 0, diskon: 0 }); for(let v of data.mejas) await addDoc('mejas', { nama: v }); for(let s of data.stafs) await addDoc('stafs', { nama: s.n, peran: s.p, pin: s.pin, dapur: s.dapur || '' });
await tulisLog('LOAD_TEMPLATE', 'Template ' + t, '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
tampilFeedbackBos('success', TT('bos_template_ok', 'Template berhasil diterapkan & disimpan.'));
}
function isMenuContoh(m){
  return String((m && (m.id || m.$id)) || '').indexOf('contoh_') === 0;
}
function syncTombolMenuContoh(){
  if(typeof document === 'undefined' || !document.getElementById) return;
  let adaMenu = db.menus.length > 0;
  let adaContoh = db.menus.some(isMenuContoh);
  ['btnPasangContohDash', 'btnPasangContohDashMini', 'btnPasangContohRakit'].forEach(function(id){
    let el = document.getElementById(id);
    if(el && el.classList) el.classList.toggle('hidden', adaMenu);
  });
  ['btnHapusContohDash', 'btnHapusContohDashMini', 'btnHapusContohRakit'].forEach(function(id){
    let el = document.getElementById(id);
    if(el && el.classList) el.classList.toggle('hidden', !adaContoh);
  });
}
async function pasangMenuContoh(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnPasangContohDash');
  if(isTrialExpired()){
    let msgTr = TT('bos_trial_habis_tambah','Trial habis, tidak bisa menambah data baru');
    tampilFeedbackBos('error', msgTr);
    alert(msgTr);
    return;
  }
  let bhs = (typeof window.getBahasa === 'function') ? window.getBahasa() : 'ms';
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let r = await apiPost('/api/menu/contoh/pasang', { kode_warung: KODE, bahasa: bhs });
    if(r && r.added > 0){
      await tulisLog('MENU_CONTOH_PASANG', r.added + ' menu contoh (' + bhs + ')', '', '');
      await loadAll(() => { renderRakit(); hitungOmset(); });
      let msg = r.added + ' ' + TT('menu_contoh_ok','menu contoh dipasang.');
      tampilFeedbackBos('success', msg);
      alert(msg);
    }else{
      let msg = TT('menu_contoh_sudah','Menu contoh sudah terpasang.');
      tampilFeedbackBos('success', msg);
      alert(msg);
    }
  }catch(e){
    tanganiErrorBos(e, TT('bos_gagal_pasang_contoh','Gagal pasang menu contoh'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function hapusMenuContoh(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnHapusContohDash');
  if(!db.menus.some(isMenuContoh)){
    alert(TT('menu_contoh_kosong','Tidak ada menu contoh untuk dihapus.'));
    return;
  }
  if(!confirm(TT('menu_contoh_konfirm_hapus','Hapus semua menu contoh saja? Menu buatan Anda tidak disentuh.'))) return;
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let r = await apiPost('/api/menu/contoh/hapus', { kode_warung: KODE });
    if(r && r.deleted > 0){
      await tulisLog('MENU_CONTOH_HAPUS', r.deleted + ' menu contoh dihapus', '', '');
    }
    await loadAll(() => { renderRakit(); hitungOmset(); });
    let msg = (r && r.deleted ? r.deleted + ' ' + TT('menu_contoh_hapus_ok','menu contoh dihapus.') : TT('menu_contoh_kosong','Tidak ada menu contoh untuk dihapus.'));
    tampilFeedbackBos('success', msg);
    alert(msg);
  }catch(e){
    tanganiErrorBos(e, TT('bos_gagal_hapus_contoh','Gagal hapus menu contoh'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function buatMejaCepat(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnMejaCepat');
  if(isTrialExpired()){
    let msgTr = TT('bos_trial_habis_tambah','Trial habis, tidak bisa menambah data baru');
    tampilFeedbackBos('error', msgTr);
    alert(msgTr);
    return;
  }
  let prefix = TT('meja','Meja');
  let ada = new Set(db.mejas.map(m => String(m.nama || '').trim().toLowerCase()));
  let dibuat = 0;
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    for(let i = 1; i <= 5; i++){
      let nama = prefix + ' ' + i;
      if(ada.has(nama.toLowerCase()) || ada.has(('meja ' + i)) || ada.has(('table ' + i))) continue;
      if(db.mejas.length + dibuat >= JATAH.maxMeja) break;
      await addDoc('mejas', { nama: nama });
      await tulisLog('TAMBAH_MEJA', nama, '', '');
      dibuat++;
    }
    await loadAll(() => { renderRakit(); hitungOmset(); });
    let msg = dibuat > 0 ? (dibuat + ' ' + TT('panduan_meja_ok','meja berhasil dibuat.')) : TT('panduan_meja_sudah','Meja 1-5 sudah lengkap.');
    tampilFeedbackBos('success', msg);
    alert(msg);
  }catch(e){
    tanganiErrorBos(e, TT('bos_gagal_meja_cepat','Gagal bikin meja cepat'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function tutupPanduanSetup(){
  try{ localStorage.setItem('km_panduan_tutup_' + KODE, '1'); }catch(_){}
  renderPanduanSetup();
}
function isPengaturanSiap(){
  let pajakOk = false;
  try{
    if(typeof window.getPajakConfig === 'function'){
      let c = window.getPajakConfig(KODE);
      if(c && (Number(c.pajakPersen) > 0 || Number(c.servicePersen) > 0 || c.termasukPajak || String(c.labelCustom || '').trim())) pajakOk = true;
    }
  }catch(_){}
  let qrOk = false;
  try{
    if(typeof pengaturan !== 'undefined' && pengaturan && String(pengaturan.qr_bayar_url || '').trim()) qrOk = true;
    let elQr = document.getElementById('inQrBayar');
    if(!qrOk && elQr && String(elQr.value || '').trim()) qrOk = true;
  }catch(_){}
  return pajakOk || qrOk;
}
function renderPanduanSetup(){
  syncTombolMenuContoh();
  if(typeof document === 'undefined' || !document.getElementById) return;
  let card = document.getElementById('cardPanduanSetup');
  let mini = document.getElementById('boxMenuContohDash');
  let ditutup = false;
  try{ ditutup = localStorage.getItem('km_panduan_tutup_' + KODE) === '1'; }catch(_){}
  if(card && card.classList) card.classList.toggle('hidden', ditutup);
  if(mini && mini.classList) mini.classList.toggle('hidden', !ditutup);
  if(ditutup) return;
  let list = document.getElementById('listPanduanSetup');
  if(!list) return;
  let langkah = [
    { done: db.menus.length > 0, label: TT('panduan_s1','Isi menu atau pasang contoh'), act: `<button class="btn-ghost" style="min-height:30px;padding:2px 8px;font-size:12px" onclick="gantiTabBos('rakit')">${esc(TT('panduan_btn_kelola','Kelola Menu'))}</button>` },
    { done: db.mejas.length > 0, label: TT('panduan_s2','Atur meja'), act: `<button class="btn-ghost" style="min-height:30px;padding:2px 8px;font-size:12px" onclick="gantiTabBos('rakit')">${esc(TT('meja','Meja'))}</button>` },
    { done: db.stafs.length > 0, label: TT('panduan_s3','Tambah staf + PIN'), act: `<button class="btn-ghost" style="min-height:30px;padding:2px 8px;font-size:12px" onclick="gantiTabBos('rakit');setTimeout(function(){var e=document.getElementById('inStaf');if(e)e.focus();},100)">${esc(TT('panduan_btn_staf','Tambah Staf'))}</button>` },
    { done: isPengaturanSiap(), label: TT('panduan_s4','Atur pajak dan QR bayar'), act: `<button class="btn-ghost" style="min-height:30px;padding:2px 8px;font-size:12px" onclick="gantiTabBos('pengaturan')">${esc(TT('panduan_btn_pengaturan','Buka Pengaturan'))}</button>` },
    { done: db.orders.length > 0 || !!(ringkasanServerBos && ringkasanServerBos.order_total > 0), label: TT('panduan_s5','Coba order pertama'), act: `<a class="btn-ghost" style="min-height:30px;padding:4px 8px;font-size:12px;text-decoration:none;display:inline-flex;align-items:center" href="kasir.html">${esc(TT('panduan_btn_kasir','Buka Kasir'))}</a>` },
  ];
  let selesai = langkah.filter(x => x.done).length;
  let prog = document.getElementById('panduanProgress');
  if(prog) prog.textContent = selesai + '/5' + (selesai === 5 ? ' ✓' : '');
  list.innerHTML = langkah.map((x, idx) =>
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--line-soft);border-radius:8px;${x.done ? 'opacity:.75' : ''}">` +
    `<span style="font-size:13px">${x.done ? '✅' : '⬜'} <b>${idx + 1}.</b> ${x.done ? '<s>' + esc(x.label) + '</s>' : esc(x.label)}</span>` +
    `<span>${x.act}</span></div>`
  ).join('') + (selesai === 5 ? `<p class="text-success" style="margin:4px 0 0;font-weight:700;font-size:13px">🎉 ${esc(TT('panduan_selesai','Semua langkah selesai!'))}</p>` : '');
}
let cabangRowsBos = [];
let emailBosCabangDefault = '';
function renderCabangNegaraInfoBos(){
  let el = document.getElementById('cabangNegaraInfo');
  let sel = document.getElementById('inCabangNegara');
  let warnBox = document.getElementById('cabangLintasNegaraWarn');
  let warnText = document.getElementById('cabangLintasNegaraWarnText');
  let chk = document.getElementById('chkKonfirmasiLintasNegara');
  let cfg = _getNegaraConfigBos();
  let indukKode = cfg ? String(cfg.kode || '').toUpperCase() : '';
  let nama = cfg ? cfg.nama : '';
  let pilihKode = sel ? String(sel.value || '').trim().toUpperCase() : '';
  let lintas = Boolean(pilihKode && indukKode && pilihKode !== indukKode);
  if(el){
    if(lintas){
      el.textContent = TT('cabang_negara_prefix','Negara:') + ' ' + pilihKode + ' (berbeda dari induk ' + indukKode + ')';
    }else{
      el.textContent = TT('cabang_negara_prefix','Negara:') + ' ' + nama + ', ' + TT('cabang_negara_ikut_induk','mengikuti warung induk');
    }
  }
  if(warnBox && warnBox.classList){
    let wasHidden = warnBox.classList.contains('hidden');
    warnBox.classList.toggle('hidden', !lintas);
    if(!lintas && chk) chk.checked = false;
    else if(lintas && wasHidden && chk) chk.checked = false;
  }
  if(warnText && lintas){
    warnText.textContent = 'Peringatan: Negara cabang (' + pilihKode + ') berbeda dari induk (' + indukKode + '). Harga dan modal menu induk disalin apa adanya dan belum dikonversi mata uang. Cek ulang semua harga sebelum simpan.';
  }
}
function toggleFormCabang(){
  let box = document.getElementById('formCabangBaru');
  if(!box || !box.classList) return;
  let willShow = box.classList.contains('hidden');
  box.classList.toggle('hidden', !willShow);
  if(willShow){
    renderCabangNegaraInfoBos();
    let em = document.getElementById('inCabangEmail');
    if(em && !em.value && emailBosCabangDefault) em.value = emailBosCabangDefault;
    let nm = document.getElementById('inCabangNama');
    if(nm && typeof nm.focus === 'function') nm.focus();
  }
}
function renderCabangBos(){
  let el = document.getElementById('listCabangBos');
  if(!el) return;
  if(!cabangRowsBos.length){
    el.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('cabang_kosong','Belum ada cabang lain.'))}</div>`;
    return;
  }
  el.innerHTML = cabangRowsBos.map(c => {
    let aktif = String(c.kode_warung || '').toUpperCase() === String(KODE || '').toUpperCase();
    let isSetup = String(c.status || '').trim().toLowerCase() === 'setup';
    let badge = aktif
      ? `<span class="tag">${esc(TT('cabang_aktif','Aktif'))}</span>`
      : (isSetup ? `<span class="tag" style="background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-line)">${esc(TT('cabang_setup','Setup'))}</span>` : '');
    let emailTxt = (!aktif && c.email_pembeli) ? `<small class="muted">${esc(c.email_pembeli)}</small>` : '';
    let tierTxt = c.tier ? `<small class="muted">${esc(c.tier)}</small>` : '';
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--line-soft);border-radius:8px">` +
      `<span style="min-width:0"><b>${esc(c.nama_warung || c.kode_warung)}</b> <small class="muted">(${esc(c.kode_warung)})</small></span>` +
      `<span style="display:flex;align-items:center;gap:6px;flex-shrink:0">${tierTxt}${emailTxt}${badge}</span>` +
      `</div>`;
  }).join('');
}
function fmtUangCabang(nilai, simbol, sen){
  let v = Number(nilai) || 0;
  let sym = String(simbol || 'RM').trim() || 'RM';
  let des = (sen === '0' || sen === 0 || sen === false) ? 0 : 2;
  let symUp = sym.toUpperCase();
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(v, sym, { decimals: des });
  }
  let isId = (symUp === 'RP' || symUp === 'IDR');
  let useSim = isId ? 'Rp' : (symUp === 'MYR' ? 'RM' : sym);
  let sep = isId ? '' : ' ';
  let useDes = isId ? 0 : (symUp === 'MYR' || symUp === 'RM' ? 2 : des);
  let loc = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function')
    ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '')
    : (isId ? 'id-ID' : 'en-MY');
  if(isId) loc = 'id-ID';
  else if(symUp === 'MYR' || symUp === 'RM') loc = 'en-MY';
  let isNeg = v < 0;
  let abs = Math.abs(v);
  let val = useDes === 0 ? Math.round(abs) : (Math.round(abs * 100) / 100);
  let sign = (isNeg && val !== 0) ? '-' : '';
  try{
    return sign + useSim + sep + new Intl.NumberFormat(loc, { minimumFractionDigits: useDes, maximumFractionDigits: useDes }).format(val);
  }catch(_){
    return sign + useSim + sep + val;
  }
}
function hideRingkasanGabunganCabang(){
  let box = document.getElementById('ringkasanGabunganCabang');
  if(!box) return;
  if(box.classList) box.classList.add('hidden');
  box.innerHTML = '';
}
function renderRingkasanGabunganCabang(data){
  let box = document.getElementById('ringkasanGabunganCabang');
  if(!box) return;
  let toko = (data && Array.isArray(data.toko)) ? data.toko : [];
  if(!data || !data.multi_toko || toko.length <= 1){
    hideRingkasanGabunganCabang();
    return;
  }
  let totals = Array.isArray(data.total_per_mata_uang) ? data.total_per_mata_uang : [];
  let tzFallbackDefault = String(data.tz_fallback_default || 'Asia/Kuala_Lumpur');
  let curFallbackDefault = String(data.currency_fallback_default || 'MYR');
  let rowsHtml = toko.map(t => {
    let tzBadge = t.tz_fallback
      ? `<small class="muted">(${esc(t.zona_waktu)} - fallback)</small>`
      : `<small class="muted">(${esc(t.zona_waktu)})</small>`;
    let tglTxt = t.tanggal_lokal ? `<small class="muted">${esc(t.tanggal_lokal)}</small>` : '';
    let hariStr = fmtUangCabang(t.omzet_hari_ini, t.simbol, t.sen);
    let bulanStr = fmtUangCabang(t.omzet_bulan_ini, t.simbol, t.sen);
    return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:8px;border:1px solid var(--line-soft);border-radius:8px;flex-wrap:wrap">` +
      `<div style="min-width:0"><b>${esc(t.nama_warung || t.kode_warung)}</b> <small class="muted">(${esc(t.kode_warung)})</small><br>${tzBadge} ${tglTxt}</div>` +
      `<div style="text-align:right;font-size:12.5px;flex-shrink:0">` +
        `<div><span class="muted">${esc(TT('cabang_hari_ini_lbl','Hari ini:'))}</span> <b>${esc(hariStr)}</b> <small class="muted">(${esc(t.order_hari_ini || 0)})</small></div>` +
        `<div><span class="muted">${esc(TT('cabang_bulan_ini_lbl','Bulan ini:'))}</span> <b>${esc(bulanStr)}</b> <small class="muted">(${esc(t.order_bulan_ini || 0)})</small></div>` +
      `</div>` +
    `</div>`;
  }).join('');
  let totalsHtml = totals.map(g => {
    let label = totals.length > 1 ? (TT('cabang_total_label','Total') + ' ' + g.mata_uang) : (TT('cabang_total_gabungan','Total Gabungan') + ' (' + g.mata_uang + ')');
    let hariTot = fmtUangCabang(g.omzet_hari_ini, g.simbol, g.sen);
    let bulanTot = fmtUangCabang(g.omzet_bulan_ini, g.simbol, g.sen);
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;background:var(--card-soft, rgba(0,0,0,0.03));border-radius:8px;flex-wrap:wrap">` +
      `<div><b>${esc(label)}</b> <small class="muted">(${esc(g.jumlah_toko || 0)} ${esc(TT('cabang_toko_unit','toko'))})</small></div>` +
      `<div style="text-align:right;font-size:12.5px">` +
        `<span class="muted">${esc(TT('cabang_hari_ini_lbl','Hari ini:'))}</span> <b>${esc(hariTot)}</b> &bull; <span class="muted">${esc(TT('cabang_bulan_ini_lbl','Bulan ini:'))}</span> <b>${esc(bulanTot)}</b>` +
      `</div>` +
    `</div>`;
  }).join('');
  let notes = [];
  if(totals.length > 1){
    notes.push(TT('cabang_note_pisah_uang','Total dipisahkan per mata uang dan tidak dijumlahkan lintas mata uang.'));
  }
  if(data.ada_tz_fallback){
    notes.push(TT('cabang_note_tz_fb','Toko tanpa zona waktu tersimpan memakai fallback') + ' ' + tzFallbackDefault + '.');
  }
  if(data.ada_currency_fallback){
    notes.push(TT('cabang_note_cur_fb','Toko tanpa pengaturan mata uang memakai fallback') + ' ' + curFallbackDefault + '.');
  }
  let noteHtml = notes.length ? `<p class="muted" style="margin:6px 0 0;font-size:12px">${esc(notes.join(' '))}</p>` : '';
  box.innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">` +
      `<h3 style="margin:0;font-size:14px">${esc(TT('cabang_ringkasan_judul','Ringkasan Gabungan Multi-Toko'))}</h3>` +
      `<button class="btn-ghost" type="button" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="loadRingkasanGabunganCabang()">${esc(TT('cabang_ringkasan_refresh','Segarkan'))}</button>` +
    `</div>` +
    `<div style="display:flex;flex-direction:column;gap:6px">${rowsHtml}</div>` +
    `<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">${totalsHtml}</div>` +
    noteHtml;
  if(box.classList) box.classList.remove('hidden');
}
async function loadRingkasanGabunganCabang(){
  if(typeof document === 'undefined' || !document.getElementById('ringkasanGabunganCabang')) return;
  if(!Array.isArray(cabangRowsBos) || cabangRowsBos.length <= 1){
    hideRingkasanGabunganCabang();
    return;
  }
  try{
    let r = await apiPost('/api/cabang/ringkasan', { kode_warung: KODE });
    renderRingkasanGabunganCabang(r);
  }catch(e){
    let box = document.getElementById('ringkasanGabunganCabang');
    if(box){
      box.innerHTML = `<p class="muted" style="margin:0">${esc(e.message || TT('cabang_gagal_ringkasan','Gagal memuat ringkasan gabungan'))}</p>`;
      if(box.classList) box.classList.remove('hidden');
    }
  }
}
async function loadCabangBos(){
  if(typeof document === 'undefined' || !document.getElementById('listCabangBos')) return;
  try{
    let r = await apiPost('/api/cabang/list', { kode_warung: KODE });
    cabangRowsBos = (r && Array.isArray(r.rows)) ? r.rows : [];
    emailBosCabangDefault = (r && r.email_bos) ? String(r.email_bos) : ((LISENSI && LISENSI.email_pembeli) || '');
    renderCabangBos();
    renderCabangNegaraInfoBos();
    if(typeof window.syncHubDashboardBos === 'function') window.syncHubDashboardBos();
    if(cabangRowsBos.length > 1){
      await loadRingkasanGabunganCabang();
    }else{
      hideRingkasanGabunganCabang();
    }
  }catch(e){
    let el = document.getElementById('listCabangBos');
    if(el) el.innerHTML = `<p class="muted" style="margin:0">${esc(e.message || TT('cabang_gagal_muat','Gagal memuat cabang'))}</p>`;
    hideRingkasanGabunganCabang();
  }
}
async function bikinCabangBaru(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanCabang');
  let nmEl = document.getElementById('inCabangNama');
  let emEl = document.getElementById('inCabangEmail');
  let tierEl = document.getElementById('inCabangTier');
  let negEl = document.getElementById('inCabangNegara');
  let chkLintasEl = document.getElementById('chkKonfirmasiLintasNegara');
  let infoEl = document.getElementById('cabangInfo');
  let nama = (nmEl ? nmEl.value : '').trim();
  let email = (emEl ? emEl.value : '').trim().toLowerCase() || emailBosCabangDefault;
  let tier = (tierEl && tierEl.value) ? String(tierEl.value).trim() : 'RM 29';
  let negaraCabang = (negEl && negEl.value) ? String(negEl.value).trim().toUpperCase() : '';
  let cfgInduk = _getNegaraConfigBos();
  let indukKode = cfgInduk ? String(cfgInduk.kode || '').toUpperCase() : '';
  let lintasNegara = Boolean(negaraCabang && indukKode && negaraCabang !== indukKode);
  let konfirmasiLintas = Boolean(chkLintasEl && chkLintasEl.checked);
  if(!nama){ alert(TT('cabang_isi_nama_dulu','Isi nama cabang dulu.')); if(nmEl && typeof nmEl.focus === 'function') nmEl.focus(); return; }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ alert(TT('cabang_email_tidak_valid','Email bos cabang tidak valid.')); if(emEl && typeof emEl.focus === 'function') emEl.focus(); return; }
  if(lintasNegara && !konfirmasiLintas){
    let msgWarn = 'Negara cabang (' + negaraCabang + ') berbeda dari induk (' + indukKode + '). Harga dan modal menu induk disalin apa adanya dan belum dikonversi mata uang. Centang konfirmasi dan cek ulang harga sebelum simpan.';
    if(infoEl) infoEl.textContent = msgWarn;
    alert(msgWarn);
    if(chkLintasEl && typeof chkLintasEl.focus === 'function') chkLintasEl.focus();
    return;
  }
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let payloadCabang = { kode_warung: KODE, nama_cabang: nama, email_bos: email, tier: tier };
    if(negaraCabang) payloadCabang.negara = negaraCabang;
    if(lintasNegara) payloadCabang.konfirmasi_lintas_negara = true;
    let r = await apiPost('/api/cabang/buat', payloadCabang);
    let cb = r && r.cabang ? r.cabang : {};
    let ds = r && r.disalin ? r.disalin : {};
    let tierLabel = (typeof window.formatTierLabelAdmin === 'function') ? window.formatTierLabelAdmin(cb.tier || tier, KODE) : (cb.tier || tier);
    let hargaInfo = '';
    if(r && r.harga_bulanan){
      let _hCb = (typeof window.formatHargaAdmin === 'function') ? window.formatHargaAdmin(r.harga_bulanan, KODE) : '';
      if(_hCb && _hCb !== '-') hargaInfo = ' • ' + _hCb + '/bln';
    }
    let msg = TT('cabang_ok','Cabang berhasil dibuat:') + ' ' + (cb.kode_warung || '') + ' [' + tierLabel + hargaInfo + '] (' + (ds.menus || 0) + ' menu, ' + (ds.dapurs || 0) + ' dapur, ' + (ds.mejas || 0) + ' meja)';
    if(r && r.peringatan_harga) msg += ' — ' + r.peringatan_harga;
    if(infoEl) infoEl.textContent = msg;
    if(nmEl) nmEl.value = '';
    if(negEl) negEl.value = '';
    if(chkLintasEl) chkLintasEl.checked = false;
    await tulisLog('BIKIN_CABANG', (cb.nama_warung || nama) + ' (' + (cb.kode_warung || '') + ') ' + tierLabel + ' -> ' + email, '', '');
    await loadCabangBos();
    tampilFeedbackBos(r && r.peringatan_harga ? 'warning' : 'success', msg);
    alert(msg);
  }catch(e){
    tanganiErrorBos(e, TT('cabang_gagal_bikin','Gagal bikin cabang'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function tambah(k, btnEl){
let btnMap = { dapurs: 'btnTambahDapur', mejas: 'btnTambahMeja', menus: 'btnTambahMenu', stafs: 'btnTambahStaf' };
let btn = resolveActionBtn(btnEl, btnMap[k]);
if(!k){
alert(TT('bos_jenis_tidak_valid','Jenis data tidak valid.'));
return;
}
if(isTrialExpired()){
let msgTr = TT('bos_trial_habis_tambah','Trial habis, tidak bisa menambah data baru');
tampilFeedbackBos('error', msgTr);
alert(msgTr);
return;
}
let isTrial = isTierTrial();
let rm99 = isTierRm99();
let pesanSukses = '';
if(k === 'dapurs'){
if(db.dapurs.length >= JATAH.maxDapur){ if(isTrial){ alert(TT('bos_kuota_dapur_penuh','Kuota Dapur paket TRIAL penuh') + ' (' + db.dapurs.length + '/' + JATAH.maxDapur + ').'); } else if(confirm(TT('bos_kuota_dapur_habis','Kuota Dapur habis') + ' (' + db.dapurs.length + '/' + JATAH.maxDapur + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))){ beliTambah('dapur'); } return; }
let inp = document.getElementById('inDapur');
let v = (inp ? inp.value : '').trim();
if(!v){ let msgD = TT('bos_isi_nama_dapur','Isi dulu nama dapur!'); tampilFeedbackBos('error', msgD); alert(msgD); if(inp && typeof inp.focus === 'function') inp.focus(); return; }
if(db.dapurs.some(d => d.nama.toLowerCase() === v.toLowerCase())){ let msgDup = TT('bos_nama_dapur_ada_a','Nama dapur "') + v + TT('bos_sudah_ada_b','" sudah ada!'); tampilFeedbackBos('error', msgDup); return alert(msgDup); }
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_dapur','Menambahkan dapur') + ' "' + v + '"...');
try{
await addDoc('dapurs', { nama: v });
await tulisLog('TAMBAH_DAPUR', v, '', '');
if(inp) inp.value = '';
pesanSukses = TT('dapur','Dapur') + ' "' + v + '" ' + TT('bos_berhasil_ditambah','berhasil ditambahkan.');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
tampilFeedbackBos('success', pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_dapur','Gagal tambah dapur'), btn); }
finally{ setBtnBusy(btn, false); }
return;
}
if(k === 'mejas'){
if(db.mejas.length >= JATAH.maxMeja){ if(isTrial){ alert(TT('bos_kuota_meja_penuh','Kuota Meja penuh.')); } else if(confirm(TT('bos_kuota_meja_habis','Kuota Meja habis') + ' (' + db.mejas.length + '/' + JATAH.maxMeja + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))){ beliTambah('meja'); } return; }
let inp = document.getElementById('inMeja');
let v = (inp ? inp.value : '').trim();
if(!v){ let msgM = TT('bos_isi_nama_meja','Isi dulu nama meja!'); tampilFeedbackBos('error', msgM); alert(msgM); if(inp && typeof inp.focus === 'function') inp.focus(); return; }
if(db.mejas.some(m => m.nama.toLowerCase() === v.toLowerCase())){ let msgDup = TT('bos_nama_meja_ada_a','Nama meja "') + v + TT('bos_sudah_ada_b','" sudah ada!'); tampilFeedbackBos('error', msgDup); return alert(msgDup); }
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_meja','Menambahkan meja') + ' "' + v + '"...');
try{
await addDoc('mejas', { nama: v });
await tulisLog('TAMBAH_MEJA', v, '', '');
if(inp) inp.value = '';
pesanSukses = TT('meja','Meja') + ' "' + v + '" ' + TT('bos_berhasil_ditambah','berhasil ditambahkan.');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
tampilFeedbackBos('success', pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_meja','Gagal tambah meja'), btn); }
finally{ setBtnBusy(btn, false); }
return;
}
if(k === 'stafs'){
let inpNama = document.getElementById('inStaf');
let v = (inpNama ? inpNama.value : '').trim();
let p = (document.getElementById('inStafPeran') || {}).value || 'Pelayan';
if(!v){ let msgS = TT('bos_isi_nama_staf','Isi dulu nama staf!'); tampilFeedbackBos('error', msgS); alert(msgS); if(inpNama && typeof inpNama.focus === 'function') inpNama.focus(); return; }
let pinEl = p === 'Dapur' ? document.getElementById('inStafPinDapur') : document.getElementById('inStafPin');
let pin = (pinEl ? pinEl.value : '').trim();
let dapurStaf = p === 'Dapur' ? ((document.getElementById('inStafDapur') || {}).value || '') : '';
if(!pin){ let msgP = TT('bos_isi_pin_staf_4','Isi dulu PIN staf 4 angka!'); tampilFeedbackBos('error', msgP); alert(msgP); if(pinEl && typeof pinEl.focus === 'function') pinEl.focus(); return; }
if(!/^\d{4}$/.test(pin)){ let m = TT('pin_wajib_4','PIN Staf wajib 4 angka!'); tampilFeedbackBos('error', m); return alert(m); }
if(p === 'Dapur' && !dapurStaf){ let msgD = TT('bos_pilih_dapur_staf','Isi dulu / pilih Dapur untuk staf ini!'); tampilFeedbackBos('error', msgD); return alert(msgD); }
let hitung = db.stafs.filter(s => s.p === p).length; let max = p === 'Pelayan' ? JATAH.maxPelayan : p === 'Kasir' ? JATAH.maxKasir : p === 'Dapur' ? JATAH.maxStafDapur : 99;
if(hitung >= max){ if(!isTrial && (p === 'Pelayan' || p === 'Kasir')){ if(confirm(TT('bos_kuota_lbl','Kuota') + ' ' + p + ' ' + TT('bos_kuota_staf_habis','habis') + ' (' + hitung + '/' + max + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))) beliTambah(p.toLowerCase()); } else { alert(TT('bos_kuota_lbl','Kuota') + ' ' + p + ' ' + TT('bos_kuota_staf_habis','habis') + ' (' + hitung + '/' + max + ').'); } return; }
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_staf','Menambahkan staf') + ' "' + v + '"...');
try{
await addDoc('stafs', { nama: v, peran: p, pin: pin, dapur: dapurStaf });
if(inpNama) inpNama.value = '';
if(pinEl) pinEl.value = '';
await tulisLog('TAMBAH_STAF', v + ' - ' + p + (dapurStaf ? ' - ' + dapurStaf : ''), '', '');
pesanSukses = TT('staf','Staf') + ' "' + v + '" ' + TT('bos_berhasil_ditambah','berhasil ditambahkan.');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
tampilFeedbackBos('success', pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_staf','Gagal tambah staf'), btn); }
finally{ setBtnBusy(btn, false); }
return;
}
if(k === 'menus'){
if(_menuFormMode === 'edit' && _menuEditId){
  await simpanEditMenu(btn);
  return;
}
if(db.menus.length >= JATAH.maxMenu){ if(isTrial){ alert(TT('bos_kuota_menu_penuh','Kuota Menu penuh.')); } else if(confirm(TT('bos_kuota_menu_habis','Kuota Menu habis') + ' (' + db.menus.length + '/' + JATAH.maxMenu + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))){ beliTambah('menu'); } return; }
let nEl = document.getElementById('inMenuNama');
let hEl = document.getElementById('inMenuHarga');
let moEl = document.getElementById('inMenuModal');
let dEl = document.getElementById('inMenuDapur');
let katEl = document.getElementById('inMenuKategori');
let n = (nEl ? nEl.value : '').trim();
let h = toAngka(hEl ? hEl.value : '');
let caraEl = document.querySelector('input[name="inMenuCaraStok"]:checked');
let modeUi = caraEl ? String(caraEl.value || '').trim() : '';
if(modeUi !== 'tidak' && modeUi !== 'porsi' && modeUi !== 'resep'){
  let msgCara = TT('wajib_pilih_cara_stok', 'Pilih cara hitung stok dulu.');
  tampilFeedbackBos('error', msgCara);
  alert(msgCara);
  return;
}
let mo = modeUi === 'resep' ? 0 : Math.max(0, toAngka(moEl ? moEl.value : ''));
let d = dEl ? dEl.value : '';
let kategori = ((katEl ? katEl.value : '').trim() || _lastMenuKategori || 'Makanan').slice(0, 60);
if(!n){ let msgN = TT('bos_isi_nama_menu','Isi dulu nama menu!'); tampilFeedbackBos('error', msgN); alert(msgN); if(nEl && typeof nEl.focus === 'function') nEl.focus(); return; }
if(h <= 0){ let msgH = TT('bos_isi_harga_positif','Isi dulu harga jual (> 0)!'); tampilFeedbackBos('error', msgH); alert(msgH); if(hEl && typeof hEl.focus === 'function') hEl.focus(); return; }
if(!d){ let msgD = TT('bos_buat_dapur_dulu','Buat Dapur dulu!'); tampilFeedbackBos('error', msgD); alert(msgD); return; }
if(db.menus.some(m => m.n.toLowerCase() === n.toLowerCase())){ let msgDup = TT('bos_nama_menu_ada_a','Nama menu "') + n + TT('bos_sudah_ada_b','" sudah ada!'); tampilFeedbackBos('error', msgDup); return alert(msgDup); }

let resepErrEl = document.getElementById('resepErrorMsg');
if(resepErrEl){ resepErrEl.textContent = ''; resepErrEl.classList.add('hidden'); }
let resepPlan = [];
if(modeUi === 'resep'){
  let validasi = validasiBarisResepForm();
  if(!validasi.ok){
    if(resepErrEl){ resepErrEl.textContent = validasi.error; resepErrEl.classList.remove('hidden'); }
    tampilFeedbackBos('error', validasi.error);
    alert(validasi.error);
    return;
  }
  resepPlan = validasi.rows;
}

let varianErrEl = document.getElementById('varianErrorMsg');
if(varianErrEl){ varianErrEl.textContent = ''; varianErrEl.classList.add('hidden'); }
let validasiVarian = validasiBarisVarianForm();
if(!validasiVarian.ok){
  if(varianErrEl){ varianErrEl.textContent = validasiVarian.error; varianErrEl.classList.remove('hidden'); }
  tampilFeedbackBos('error', validasiVarian.error);
  alert(validasiVarian.error);
  return;
}
let varianPlan = validasiVarian.rows;

let caraStokServer = (modeUi === 'resep' || modeUi === 'tidak') ? modeUi : 'porsi';
let stokEl = document.getElementById('inMenuStok');
let stokMinEl = document.getElementById('inMenuStokMin');
let discEl = document.getElementById('inMenuDiskon');
let imgEl = document.getElementById('inMenuGambar');
let stok = 0;
if(modeUi === 'porsi'){
  stok = stokEl && stokEl.value !== '' ? parseInt(stokEl.value, 10) : 0;
  if(isNaN(stok) || stok < 0){ let msgSt = TT('bos_stok_awal_invalid','Stok awal tidak valid!'); tampilFeedbackBos('error', msgSt); return alert(msgSt); }
}
let ambMenuVal = null;
if(modeUi === 'porsi' && stokMinEl && String(stokMinEl.value || '').trim() !== ''){
  let smParsed = Number(stokMinEl.value);
  if(!Number.isFinite(smParsed) || smParsed < 0 || Math.floor(smParsed) !== smParsed){
    let msgAmb = TT('ambang_menu_tidak_valid', 'Batas menipis harus bilangan bulat >= 0.');
    tampilFeedbackBos('error', msgAmb); return alert(msgAmb);
  }
  ambMenuVal = Math.floor(smParsed);
}
let stokMin = ambMenuVal !== null ? ambMenuVal : 5;
let disc = discEl && discEl.value !== '' ? parseInt(discEl.value, 10) : 0;
if(isNaN(disc) || disc < 0 || disc > 100){ let msgDc = TT('bos_diskon_invalid','Diskon harus 0 - 100%!'); tampilFeedbackBos('error', msgDc); return alert(msgDc); }
let imgVal = imgEl ? imgEl.value.trim() : '';
if(imgVal) setMenuImg(n, imgVal);
let tampilSisaEl = document.getElementById('inMenuTampilSisa');
let tampilSisa = (modeUi === 'porsi' && tampilSisaEl && tampilSisaEl.checked) ? 1 : 0;
let _dObjCreate = db.dapurs.find(x => x.id === d || x.nama === d);
let menuPayload = { nama: n, harga: bulatHargaPerNegara(h), modal: bulatHargaPerNegara(mo), dapur_id: _dObjCreate ? _dObjCreate.id : '', dapur: _dObjCreate ? _dObjCreate.nama : d, kategori: kategori, stok: stok, diskon: disc, cara_stok: caraStokServer, tampil_sisa_katalog: tampilSisa, ambang_menipis: modeUi === 'porsi' ? ambMenuVal : null };
let prevDapur = d;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_menu','Menambahkan menu') + ' "' + n + '"...');
try{
let createdMenu = null;
if(imgVal){
  try{ createdMenu = await addDoc('menus', { ...menuPayload, foto_url: imgVal }); }
  catch(errImg){
    if(errImg && (errImg.status === 401 || (errImg.data && (errImg.data.kode === 'kuota_penuh' || errImg.data.quotaFull === true)))) throw errImg;
    createdMenu = await addDoc('menus', menuPayload);
  }
} else {
  createdMenu = await addDoc('menus', menuPayload);
}
let newMenuId = createdMenu ? (createdMenu.id || createdMenu.$id || '') : '';
if(newMenuId && modeUi === 'porsi'){
  setMenuLowThresh(newMenuId, ambMenuVal);
}
if(modeUi === 'resep' && newMenuId && resepPlan.length){
  let simpanResep = await simpanBahanDanRincianBaru(newMenuId, resepPlan);
  if(!simpanResep.ok){
    tampilFeedbackBos('error', simpanResep.error);
    alert(TT('resep_menu_terbuat_gagal_simpan', 'Menu sudah dibuat, tetapi resep belum tersimpan: ') + simpanResep.error);
  }
}
if(newMenuId && varianPlan.length && typeof window.simpanMenuVarianKeServer === 'function'){
  let vMap = window.getMenuVarianMap ? window.getMenuVarianMap(KODE) : {};
  vMap[newMenuId] = varianPlan;
  await window.simpanMenuVarianKeServer(vMap, KODE);
}
_lastMenuKategori = kategori;
await tulisLog('TAMBAH_MENU', n + ' harga ' + FM(h) + ' mode ' + modeUi + ' stok ' + stok + ' diskon ' + disc + '%', '', '');
resetMenuFormKeTambah({ preserveDapur: false, preserveKategori: false });
pesanSukses = TT('menu','Menu') + ' "' + n + '" ' + TT('bos_berhasil_ditambah','berhasil ditambahkan.');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
if(dEl && prevDapur){
  let hasOpt = Array.from(dEl.options || []).some(o => o.value === prevDapur || o.text === prevDapur);
  if(hasOpt) dEl.value = prevDapur;
}
if(katEl) katEl.value = _lastMenuKategori;
updateMenuFormPreview();
tampilFeedbackBos('success', pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_menu','Gagal tambah menu'), btn); }
finally{ setBtnBusy(btn, false); }
}
}

var _lastMenuKategori = 'Makanan';
var _menuFotoPreviewUrl = '';
var _bahanSuggestCache = [];
var _bahanSuggestLoaded = false;
var _resepFormRows = [];
var _resepRowSeq = 1;
var _menuPreviewListenersBound = false;
var _menuFormMode = 'tambah'; // 'tambah' | 'edit' | 'duplikat'
var _menuEditId = '';
var _menuEditOrigCara = '';
var _menuEditOrigNama = '';
var _varianFormRows = [];
var _varianRowSeq = 1;
var _menuDraftRestoring = false;

function _keyDraftMenuBos(){
  let k = (typeof KODE !== 'undefined' && KODE) ? String(KODE).trim().toUpperCase() : '';
  return 'km_bos_menu_draft_' + (k || 'DEFAULT');
}
function _syncDraftBadgeBos(show){
  if(typeof document === 'undefined' || !document.getElementById) return;
  let badge = document.getElementById('menuDraftBadge');
  if(!badge) return;
  badge.classList.toggle('hidden', !show);
}
function _bacaDraftMenuBos(){
  try{
    if(typeof sessionStorage === 'undefined') return null;
    let raw = sessionStorage.getItem(_keyDraftMenuBos());
    if(!raw) return null;
    let obj = JSON.parse(raw);
    return (obj && typeof obj === 'object') ? obj : null;
  }catch(_){ return null; }
}
function _hapusDraftMenuBos(){
  if(_menuDraftRestoring) return;
  try{
    if(typeof sessionStorage !== 'undefined') sessionStorage.removeItem(_keyDraftMenuBos());
  }catch(_){}
  _syncDraftBadgeBos(false);
}
function _simpanDraftMenuBos(){
  if(_menuDraftRestoring || (typeof window !== 'undefined' && window._bosRestoringView)) return;
  if(typeof document === 'undefined' || !document.getElementById) return;
  let g = function(id){ return document.getElementById(id); };
  let nVal = (g('inMenuNama') || {}).value || '';
  let hVal = (g('inMenuHarga') || {}).value || '';
  let moVal = (g('inMenuModal') || {}).value || '';
  let dVal = (g('inMenuDapur') || {}).value || '';
  let katVal = (g('inMenuKategori') || {}).value || '';
  let stokVal = (g('inMenuStok') || {}).value || '';
  let stokMinVal = (g('inMenuStokMin') || {}).value || '';
  let discVal = (g('inMenuDiskon') || {}).value || '';
  let imgVal = (g('inMenuGambar') || {}).value || '';
  let tsVal = !!(g('inMenuTampilSisa') && g('inMenuTampilSisa').checked);
  let caraEl = document.querySelector ? document.querySelector('input[name="inMenuCaraStok"]:checked') : null;
  let caraVal = caraEl ? String(caraEl.value || 'porsi') : 'porsi';
  let detL = g('menuFormLanjutan');
  let lanjutanOpen = !!(detL && detL.hasAttribute && detL.hasAttribute('open'));
  let hasContent = _menuFormMode !== 'tambah'
    || !!String(nVal).trim()
    || !!String(hVal).trim()
    || !!String(moVal).trim()
    || !!String(stokVal).trim()
    || !!String(discVal).trim()
    || !!String(imgVal).trim()
    || tsVal
    || (caraVal !== 'porsi')
    || _resepFormRows.length > 0
    || _varianFormRows.length > 0;
  if(!hasContent){
    _hapusDraftMenuBos();
    return;
  }
  let payload = {
    mode: _menuFormMode || 'tambah',
    editId: _menuEditId || '',
    editOrigCara: _menuEditOrigCara || '',
    editOrigNama: _menuEditOrigNama || '',
    nama: nVal,
    harga: hVal,
    modal: moVal,
    dapur: dVal,
    kategori: katVal,
    stok: stokVal,
    stokMin: stokMinVal,
    diskon: discVal,
    gambar: imgVal,
    tampilSisa: tsVal,
    caraStok: caraVal,
    lanjutanOpen: lanjutanOpen,
    resepRows: _resepFormRows.map(function(r){ return Object.assign({}, r); }),
    varianRows: _varianFormRows.map(function(v){ return Object.assign({}, v); }),
    updatedAt: Date.now()
  };
  try{
    if(typeof sessionStorage !== 'undefined') sessionStorage.setItem(_keyDraftMenuBos(), JSON.stringify(payload));
  }catch(_){}
  _syncDraftBadgeBos(true);
}
function _pulihkanDraftMenuBos(){
  let d = _bacaDraftMenuBos();
  if(!d) return false;
  if(typeof document === 'undefined' || !document.getElementById) return false;
  _menuDraftRestoring = true;
  try{
    _menuFormMode = (d.mode === 'edit' || d.mode === 'duplikat') ? d.mode : 'tambah';
    _menuEditId = String(d.editId || '');
    _menuEditOrigCara = String(d.editOrigCara || '');
    _menuEditOrigNama = String(d.editOrigNama || '');
    if(d.nama !== undefined) setVal('inMenuNama', String(d.nama));
    if(d.harga !== undefined) setVal('inMenuHarga', String(d.harga));
    if(d.modal !== undefined) setVal('inMenuModal', String(d.modal));
    if(d.kategori !== undefined) setVal('inMenuKategori', String(d.kategori));
    if(d.stok !== undefined) setVal('inMenuStok', String(d.stok));
    if(d.stokMin !== undefined) setVal('inMenuStokMin', String(d.stokMin));
    if(d.diskon !== undefined) setVal('inMenuDiskon', String(d.diskon));
    if(d.gambar !== undefined) setVal('inMenuGambar', String(d.gambar));
    let dEl = document.getElementById('inMenuDapur');
    if(dEl && d.dapur){
      let hasOpt = Array.from(dEl.options || []).some(o => o.value === d.dapur || o.text === d.dapur);
      if(hasOpt) dEl.value = d.dapur;
    }
    let tsEl = document.getElementById('inMenuTampilSisa');
    if(tsEl) tsEl.checked = !!d.tampilSisa;
    let cara = (d.caraStok === 'resep' || d.caraStok === 'tidak') ? d.caraStok : 'porsi';
    let radioId = cara === 'resep' ? 'inMenuCaraResep' : (cara === 'tidak' ? 'inMenuCaraTidak' : 'inMenuCaraPorsi');
    let rEl = document.getElementById(radioId);
    if(rEl) rEl.checked = true;
    _resepFormRows = Array.isArray(d.resepRows) ? d.resepRows.map(function(r, idx){
      return {
        id: String((r && r.id) || ('rd_' + (idx + 1))),
        nama: String((r && r.nama) || ''),
        qty: (r && r.qty !== undefined && r.qty !== null) ? String(r.qty) : '',
        satuan: String((r && r.satuan) || ''),
        bahan_id: String((r && r.bahan_id) || ''),
        harga_kemasan: (r && r.harga_kemasan !== undefined && r.harga_kemasan !== null) ? String(r.harga_kemasan) : '',
        isi_kemasan: (r && r.isi_kemasan !== undefined && r.isi_kemasan !== null) ? String(r.isi_kemasan) : '',
        stok_awal: (r && r.stok_awal !== undefined && r.stok_awal !== null) ? String(r.stok_awal) : ''
      };
    }) : [];
    _resepRowSeq = Math.max(_resepRowSeq, _resepFormRows.length + 1);
    _varianFormRows = Array.isArray(d.varianRows) ? d.varianRows.map(function(v, idx){
      let bList = Array.isArray(v && v.bahan_list) ? v.bahan_list.map(function(b){
        return {
          nama: String(b && b.nama || ''),
          qty: (b && b.qty !== undefined && b.qty !== null) ? String(b.qty) : '',
          satuan: String(b && b.satuan || ''),
          bahan_id: String(b && b.bahan_id || '')
        };
      }) : [];
      return {
        rowId: String((v && v.rowId) || ('vrd_' + (idx + 1))),
        id: String((v && v.id) || genVarianRowId()),
        nama: String((v && v.nama) || ''),
        tambah: (v && v.tambah !== undefined && v.tambah !== null) ? String(v.tambah) : '',
        asal_tipe: (v && (v.asal_tipe === 'tambah_bahan' || v.asal_tipe === 'naik_porsi')) ? v.asal_tipe : '',
        bahan_list: bList
      };
    }) : [];
    _varianRowSeq = Math.max(_varianRowSeq, _varianFormRows.length + 1);
    let detL = document.getElementById('menuFormLanjutan');
    if(detL && d.lanjutanOpen && typeof detL.setAttribute === 'function') detL.setAttribute('open', '');
    onChangeCaraStokMenu();
    renderBarisResepForm();
    renderBarisVarianForm();
    syncMenuFormModeUI();
    updateMenuFormPreview();
    _syncDraftBadgeBos(true);
    return true;
  }finally{
    _menuDraftRestoring = false;
  }
}

function getMenuLowThreshMap(){
  try{ return JSON.parse(localStorage.getItem('km_menu_low_thresh_' + KODE) || '{}') || {}; }
  catch(_){ return {}; }
}
function getMenuLowThresh(menuId){
  if(!menuId) return 5;
  let dm = Array.isArray(db && db.menus) ? db.menus.find(x => x && x.id === menuId) : null;
  if(dm && dm.ambang_menipis !== null && dm.ambang_menipis !== undefined && String(dm.ambang_menipis).trim() !== ''){
    let nv = Number(dm.ambang_menipis);
    if(Number.isFinite(nv) && nv >= 0) return Math.floor(nv);
  }
  let m = getMenuLowThreshMap();
  let v = Number(m[String(menuId)]);
  return Number.isFinite(v) && v >= 0 ? v : 5;
}
function setMenuLowThresh(menuId, val){
  if(!menuId) return;
  try{
    let m = getMenuLowThreshMap();
    if(val === null || val === undefined || String(val).trim() === ''){
      delete m[String(menuId)];
    }else{
      let n = Number(val);
      if(Number.isFinite(n) && n >= 0) m[String(menuId)] = Math.floor(n);
      else delete m[String(menuId)];
    }
    localStorage.setItem('km_menu_low_thresh_' + KODE, JSON.stringify(m));
  }catch(_){}
}

function mapSatuanUiToServer(raw){
  let s = String(raw || '').trim().toLowerCase().slice(0, 30);
  if(!s) return { ui: '', server: '', mapped: false };
  if(Object.prototype.hasOwnProperty.call(SATUAN_SINONIM_LAYAR, s)){
    let canon = SATUAN_SINONIM_LAYAR[s];
    return { ui: s, server: canon, mapped: s !== canon };
  }
  return { ui: s, server: s, mapped: false };
}
function getSatuanKeluargaClient(sat){
  let norm = mapSatuanUiToServer(sat).server;
  if(!norm) return '';
  if(norm === 'kg' || norm === 'g' || norm === 'mg') return 'berat';
  if(norm === 'l' || norm === 'ml') return 'volume';
  return norm;
}
function konversiSatuanClient(qty, fromSat, toSat){
  let f = mapSatuanUiToServer(fromSat).server;
  let t = mapSatuanUiToServer(toSat).server;
  let q = Number(qty);
  if(!Number.isFinite(q) || !f || !t) return null;
  if(f === t) return q;
  if(typeof SATUAN_BAHAN_INFO !== 'undefined'
    && Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, f)
    && Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, t)
    && SATUAN_BAHAN_INFO[f].keluarga === SATUAN_BAHAN_INFO[t].keluarga){
    let num = SATUAN_BAHAN_INFO[f].faktor;
    let den = SATUAN_BAHAN_INFO[t].faktor;
    if(typeof decimalToScaledBigIntLayar === 'function' && typeof BASIS_SCALE_DIGITS_LAYAR !== 'undefined'){
      let sc = decimalToScaledBigIntLayar(q, BASIS_SCALE_DIGITS_LAYAR);
      if(sc !== null){
        let div = (10n ** BigInt(BASIS_SCALE_DIGITS_LAYAR)) * den;
        let prod = sc * num;
        let neg = prod < 0n;
        let abs = neg ? -prod : prod;
        let whole = abs / div;
        let rem = abs % div;
        if(rem === 0n){
          let out = Number(whole);
          return neg && out !== 0 ? -out : out;
        }
        let digits = String(div).length - 1;
        let frac = String(rem).padStart(digits, '0').replace(/0+$/, '');
        let out = Number(whole.toString() + '.' + frac);
        return neg ? -out : out;
      }
    }
    return (q * Number(num)) / Number(den);
  }
  return null;
}

function triggerInputFotoMenu(){
  let el = document.getElementById('inMenuFoto');
  if(el && typeof el.click === 'function') el.click();
}
function hapusFotoTerpilihMenu(skipPreview){
  let fEl = document.getElementById('inMenuFoto');
  let nmEl = document.getElementById('menuFotoNama');
  let rmEl = document.getElementById('btnHapusFotoMenu');
  if(fEl) fEl.value = '';
  if(_menuFotoPreviewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'){
    try{ URL.revokeObjectURL(_menuFotoPreviewUrl); }catch(_){}
  }
  _menuFotoPreviewUrl = '';
  if(nmEl){ nmEl.textContent = ''; nmEl.classList.add('hidden'); }
  if(rmEl) rmEl.classList.add('hidden');
  if(!skipPreview) updateMenuFormPreview();
}
function onChangeFotoMenu(){
  let fEl = document.getElementById('inMenuFoto');
  let nmEl = document.getElementById('menuFotoNama');
  let rmEl = document.getElementById('btnHapusFotoMenu');
  let file = fEl && fEl.files && fEl.files[0];
  if(_menuFotoPreviewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'){
    try{ URL.revokeObjectURL(_menuFotoPreviewUrl); }catch(_){}
  }
  _menuFotoPreviewUrl = '';
  if(file){
    if(typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'){
      try{ _menuFotoPreviewUrl = URL.createObjectURL(file); }catch(_){}
    }
    if(nmEl){ nmEl.textContent = file.name || TT('foto_dipilih', 'Foto dipilih'); nmEl.classList.remove('hidden'); }
    if(rmEl) rmEl.classList.remove('hidden');
  } else {
    if(nmEl){ nmEl.textContent = ''; nmEl.classList.add('hidden'); }
    if(rmEl) rmEl.classList.add('hidden');
  }
  updateMenuFormPreview();
}

function renderMarginPreviewHtml(harga, modal){
  let h = Number(harga);
  let m = Number(modal);
  if(!Number.isFinite(h) || h <= 0) return '';
  if(!Number.isFinite(m) || m < 0) m = 0;
  let untung = Math.round((h - m) * 100) / 100;
  let pctRaw = ((h - m) / h) * 100;
  let pctR = Math.round(pctRaw * 10) / 10;
  let pctStr = (Number.isInteger(pctR) ? String(pctR) : pctR.toFixed(1)) + '%';
  let cls = 'is-sehat';
  let teks = '';
  if(m > h){
    cls = 'is-rugi';
    teks = TT('margin_rugi_detail', 'Rugi') + ' ' + FM(Math.abs(untung)) + ' ' + TT('per_porsi', 'per porsi') + ' (' + pctStr + ')';
  } else if(m === h){
    cls = 'is-impas';
    teks = TT('margin_impas_detail', 'Impas') + ' ' + FM(0) + ' ' + TT('per_porsi', 'per porsi') + ' (0%)';
  } else if(pctRaw < 15){
    cls = 'is-tipis';
    teks = TT('untung_per_porsi', 'Untung') + ' ' + FM(untung) + ' ' + TT('per_porsi', 'per porsi') + ' (' + pctStr + ')';
  } else {
    cls = 'is-sehat';
    teks = TT('untung_per_porsi', 'Untung') + ' ' + FM(untung) + ' ' + TT('per_porsi', 'per porsi') + ' (' + pctStr + ')';
  }
  return '<span class="menu-margin-pill ' + cls + '">' + esc(teks) + '</span>';
}

function findBahanByNama(nama){
  let key = String(nama || '').trim().toLowerCase();
  if(!key) return null;
  return _bahanSuggestCache.find(b => String(b.nama || '').trim().toLowerCase() === key) || null;
}

async function muatBahanSuggestResep(force){
  if(_bahanSuggestLoaded && !force) return _bahanSuggestCache;
  if(typeof apiPost !== 'function' || !KODE) return _bahanSuggestCache;
  try{
    let res = await apiPost('/api/bahan/list', { kode_warung: KODE });
    if(res && Array.isArray(res.rows)){
      _bahanSuggestCache = res.rows;
      _bahanSuggestLoaded = true;
      renderDatalistBahanResep();
      renderBarisResepForm();
    }
  }catch(_){}
  return _bahanSuggestCache;
}

function renderDatalistBahanResep(){
  let dl = document.getElementById('resepBahanSuggest');
  if(!dl) return;
  dl.innerHTML = _bahanSuggestCache.map(b => `<option value="${escAttr(b.nama)}">${esc(b.satuan)}</option>`).join('');
}

function tambahBarisResepMenu(){
  let newId = 'r_' + (_resepRowSeq++);
  _resepFormRows.push({
    id: newId,
    nama: '',
    qty: '',
    satuan: '',
    bahan_id: '',
    harga_kemasan: '',
    isi_kemasan: '',
    stok_awal: ''
  });
  let errEl = document.getElementById('resepErrorMsg');
  if(errEl){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  renderBarisResepForm();
  updateMenuFormPreview();
  _simpanDraftMenuBos();
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('.resep-row[data-row-id="' + newId + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let namaInp = rowEl.querySelector ? rowEl.querySelector('.resep-col-nama input') : null;
    if(namaInp && typeof namaInp.focus === 'function'){
      try { namaInp.focus({ preventScroll: true }); } catch(_) { namaInp.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}

function hapusBarisResepMenu(rowId){
  _resepFormRows = _resepFormRows.filter(r => r.id !== rowId);
  renderBarisResepForm();
  updateMenuFormPreview();
  _simpanDraftMenuBos();
}

function updateFieldBarisResep(rowId, field, value){
  let row = _resepFormRows.find(r => r.id === rowId);
  if(!row) return;
  row[field] = value;
  if(field === 'nama'){
    let matched = findBahanByNama(value);
    if(matched){
      row.bahan_id = matched.id || matched.$id || '';
      if(!String(row.satuan || '').trim()) row.satuan = matched.satuan || '';
      renderBarisResepForm();
    } else if(row.bahan_id){
      row.bahan_id = '';
      renderBarisResepForm();
    }
  } else if(field === 'satuan' || field === 'harga_kemasan' || field === 'isi_kemasan' || field === 'stok_awal' || field === 'qty'){
    updateMetaBarisResepDOM(row);
    updateRingkasanResepDOM();
  }
  updateMenuFormPreview();
  _simpanDraftMenuBos();
}

function hitungInfoBarisResep(row){
  let matched = row.bahan_id ? _bahanSuggestCache.find(b => (b.id || b.$id) === row.bahan_id) : findBahanByNama(row.nama);
  let qty = toAngka(row.qty);
  let satMap = mapSatuanUiToServer(row.satuan || (matched ? matched.satuan : ''));
  let unitPrice = null;
  let stockNum = null;
  let stockStatus = 'kosong'; // 'kosong' | 'habis' | 'ada'
  if(matched){
    if(matched.harga_beli !== null && matched.harga_beli !== undefined && matched.harga_beli !== '' && Number.isFinite(Number(matched.harga_beli))){
      unitPrice = Number(matched.harga_beli);
    }
    let rawBs = matched.stok;
    if(rawBs !== null && rawBs !== undefined && String(rawBs).trim() !== ''){
      let bs = Number(rawBs);
      if(Number.isFinite(bs)){
        stockNum = bs;
        stockStatus = bs <= 0 ? 'habis' : 'ada';
      }
    }
  } else {
    let hKem = toAngka(row.harga_kemasan);
    let isiKem = toAngka(row.isi_kemasan);
    if(hKem > 0 && isiKem > 0){
      unitPrice = Math.round((hKem / isiKem) * 1000000) / 1000000;
    }
    let rawStok = String(row.stok_awal === null || row.stok_awal === undefined ? '' : row.stok_awal).trim();
    if(rawStok !== ''){
      let sn = Number(rawStok);
      if(Number.isFinite(sn) && sn >= 0){
        stockNum = sn;
        stockStatus = sn <= 0 ? 'habis' : 'ada';
      }
    }
  }
  let costPerPortion = null;
  let unitMismatch = false;
  if(matched && satMap.server && matched.satuan){
    let kelA = getSatuanKeluargaClient(matched.satuan);
    let kelB = getSatuanKeluargaClient(satMap.server);
    if(kelA && kelB && kelA !== kelB) unitMismatch = true;
  }
  if(!unitMismatch && unitPrice !== null && qty > 0){
    if(matched && matched.satuan && satMap.server){
      let conv = konversiSatuanClient(qty, satMap.server, matched.satuan);
      if(conv !== null) costPerPortion = conv * unitPrice;
    } else {
      costPerPortion = qty * unitPrice;
    }
  }
  let porsiBisa = null;
  if(!unitMismatch && stockStatus !== 'kosong' && qty > 0){
    if(stockStatus === 'habis'){
      porsiBisa = 0;
    } else if(matched && matched.satuan && satMap.server){
      let needInBahan = konversiSatuanClient(qty, satMap.server, matched.satuan);
      if(needInBahan !== null && needInBahan > 0) porsiBisa = Math.floor(stockNum / needInBahan);
    } else {
      porsiBisa = Math.floor(stockNum / qty);
    }
  }
  return { matched, qty, satMap, unitPrice, stockNum, stockStatus, costPerPortion, porsiBisa, unitMismatch };
}

function hitungRingkasanResepForm(){
  let totalModal = 0;
  let hargaLengkap = _resepFormRows.length > 0;
  let adaModalDiketahui = false;
  let minPorsi = Infinity;
  let adaStokDiisi = false;
  let pembatasHabis = [];
  let pembatasTerbatas = [];
  _resepFormRows.forEach(function(row){
    let info = hitungInfoBarisResep(row);
    if(info.costPerPortion !== null){
      totalModal += info.costPerPortion;
      adaModalDiketahui = true;
    } else {
      hargaLengkap = false;
    }
    if(info.porsiBisa !== null){
      adaStokDiisi = true;
      if(info.porsiBisa < minPorsi){
        minPorsi = info.porsiBisa;
        pembatasTerbatas = [row.nama || (info.matched ? info.matched.nama : '')];
      } else if(info.porsiBisa === minPorsi){
        pembatasTerbatas.push(row.nama || (info.matched ? info.matched.nama : ''));
      }
      if(info.porsiBisa === 0){
        pembatasHabis.push(row.nama || (info.matched ? info.matched.nama : ''));
      }
    }
  });
  return {
    kosong: _resepFormRows.length === 0,
    totalModal: Math.round(totalModal * 100) / 100,
    hargaLengkap,
    adaModalDiketahui,
    perkiraanPorsi: adaStokDiisi && Number.isFinite(minPorsi) ? minPorsi : null,
    pembatasHabis: pembatasHabis.filter(Boolean),
    pembatasTerbatas: pembatasTerbatas.filter(Boolean)
  };
}

function updateMetaBarisResepDOM(row){
  let metaEl = document.getElementById('resepRowMeta_' + row.id);
  if(!metaEl) return;
  let info = hitungInfoBarisResep(row);
  let parts = [];
  if(info.matched){
    let satDisp = labelSatuanLayar(info.matched.satuan);
    let matchLbl = TT('resep_bahan_terpakai', 'Pakai bahan lama');
    let stokTxt = info.stockNum !== null ? (info.stockNum + ' ' + satDisp) : TT('resep_stok_kosong_modal', 'Kosong = hitung modal saja');
    let hargaTxt = info.unitPrice !== null ? (FM(info.unitPrice) + '/' + satDisp) : TT('resep_harga_belum_ada', 'harga belum diisi');
    parts.push('<span class="resep-chip-match" title="' + escAttr(matchLbl) + '" aria-label="' + escAttr(matchLbl) + '">✓</span>');
    parts.push(esc(hargaTxt) + ' · ' + esc(TT('rincian_stok_label', 'Stok')) + ' <b>' + esc(stokTxt) + '</b>');
    if(info.stockStatus === 'habis') parts.push('<span class="text-danger"><b>' + esc(TT('stok_habis', 'HABIS')) + '</b></span>');
  } else {
    if(info.unitPrice !== null){
      let satLbl = labelSatuanLayar(info.satMap.server || row.satuan || '') || TT('satuan_umum', 'satuan');
      parts.push(esc(TT('resep_harga_per', 'Harga per')) + ' ' + esc(satLbl) + ': <b>' + FM(info.unitPrice) + '</b>');
    }
    if(info.satMap.mapped && info.satMap.ui){
      parts.push('<span class="muted">' + esc(TT('resep_satuan_peta', 'Disimpan sebagai')) + ' ' + esc(labelSatuanLayar(info.satMap.server)) + '</span>');
    }
    if(info.stockStatus === 'habis'){
      parts.push('<span class="text-danger"><b>' + esc(TT('resep_stok_nol_habis', 'Stok 0 = Habis (menu terkunci)')) + '</b></span>');
    } else if(info.stockStatus === 'kosong'){
      parts.push('<span class="muted">' + esc(TT('resep_stok_kosong_modal', 'Kosong = hitung modal saja')) + '</span>');
    }
  }
  if(info.unitMismatch){
    parts.push('<span class="text-danger"><b>' + esc(TT('rincian_satuan_beda_keluarga', 'Satuan beda keluarga dengan bahan!')) + '</b></span>');
  }
  if(info.costPerPortion !== null){
    parts.push(esc(TT('resep_biaya_baris', 'Biaya')) + ': <b>' + FM(info.costPerPortion) + '</b>');
  }
  metaEl.innerHTML = parts.join(' · ');
}

function updateRingkasanResepDOM(){
  let box = document.getElementById('resepRingkasan');
  if(!box) return;
  let r = hitungRingkasanResepForm();
  if(r.kosong){
    box.innerHTML = '<div class="muted">' + esc(TT('resep_kosong_hint', 'Tambahkan minimal 1 bahan agar modal dan stok dihitung otomatis.')) + '</div>';
    return;
  }
  let hEl = document.getElementById('inMenuHarga');
  let harga = toAngka(hEl ? hEl.value : '');
  let modalLbl = r.adaModalDiketahui ? FM(r.totalModal) : '-';
  let porsiHtml = '';
  if(r.perkiraanPorsi === null){
    porsiHtml = '<span class="muted">' + esc(TT('resep_porsi_tanpa_stok', 'Perkiraan porsi: - (belum ada bahan yang diisi stoknya)')) + '</span>';
  } else if(r.perkiraanPorsi === 0){
    porsiHtml = '<span class="text-danger"><b>' + esc(TT('resep_porsi_habis', 'Perkiraan porsi: 0 (HABIS)')) + '</b>' + (r.pembatasHabis.length ? ' · ' + esc(r.pembatasHabis.join(', ')) : '') + '</span>';
  } else {
    porsiHtml = '<span>' + esc(TT('resep_perkiraan_bisa', 'Perkiraan bisa dibuat:')) + ' <b>' + r.perkiraanPorsi + ' ' + esc(TT('stok_porsi', 'porsi')) + '</b>' + (r.pembatasTerbatas.length ? ' (' + esc(r.pembatasTerbatas.join(', ')) + ')' : '') + '</span>';
  }
  let marginHtml = (harga > 0 && r.adaModalDiketahui) ? '<div class="resep-ringkasan-margin">' + renderMarginPreviewHtml(harga, r.totalModal) + '</div>' : '';
  let belumLengkap = !r.hargaLengkap ? ' <span class="text-danger">(' + esc(TT('resep_sebagian_tanpa_harga', 'sebagian bahan belum berharga')) + ')</span>' : '';
  box.innerHTML = '<div class="resep-ringkasan-line"><span>' + esc(TT('resep_modal_per_porsi', 'Modal per porsi:')) + ' <b>' + modalLbl + '</b>' + belumLengkap + '</span></div>'
    + marginHtml
    + '<div class="resep-ringkasan-line">' + porsiHtml + '</div>';
}

function renderBarisResepForm(){
  let wrap = document.getElementById('resepRowsWrap');
  if(!wrap) return;
  if(!_resepFormRows.length){
    wrap.innerHTML = '<div class="resep-empty muted">' + esc(TT('resep_belum_ada_baris', 'Belum ada bahan. Tekan + Tambah Bahan untuk mulai menyusun resep.')) + '</div>';
    updateRingkasanResepDOM();
    return;
  }
  wrap.innerHTML = _resepFormRows.map(function(row){
    let matched = row.bahan_id ? _bahanSuggestCache.find(b => (b.id || b.$id) === row.bahan_id) : findBahanByNama(row.nama);
    let newFields = matched ? '' : (
      '<div class="resep-new-grid">'
      + '<div class="menu-field"><label>' + esc(TT('resep_harga_kemasan_lbl', 'Harga beli kemasan')) + '</label>'
      + '<input type="text" inputmode="decimal" value="' + escAttr(row.harga_kemasan) + '" placeholder="15" oninput="updateFieldBarisResep(\'' + row.id + '\',\'harga_kemasan\',this.value)"></div>'
      + '<div class="menu-field"><label>' + esc(TT('resep_isi_kemasan_lbl', 'Isi kemasan')) + '</label>'
      + '<input type="text" inputmode="decimal" value="' + escAttr(row.isi_kemasan) + '" placeholder="30" oninput="updateFieldBarisResep(\'' + row.id + '\',\'isi_kemasan\',this.value)"></div>'
      + '<div class="menu-field"><label>' + esc(TT('resep_stok_awal_ops_lbl', 'Stok awal (opsional)')) + '</label>'
      + '<input type="number" min="0" step="any" value="' + escAttr(row.stok_awal) + '" placeholder="' + escAttr(TT('resep_stok_ops_ph', 'Kosong = modal saja')) + '" oninput="updateFieldBarisResep(\'' + row.id + '\',\'stok_awal\',this.value)"></div>'
      + '</div>'
    );
    return '<div class="resep-row" data-row-id="' + row.id + '">'
      + '<div class="resep-row-main">'
      + '<div class="menu-field resep-col-nama"><label>' + esc(TT('nama_bahan', 'Nama Bahan')) + '</label>'
      + '<input type="text" list="resepBahanSuggest" value="' + escAttr(row.nama) + '" placeholder="' + escAttr(TT('nama_bahan_ph', 'Contoh: Ayam, Telur')) + '" oninput="updateFieldBarisResep(\'' + row.id + '\',\'nama\',this.value)" autocomplete="off"></div>'
      + '<div class="menu-field resep-col-qty"><label>' + esc(TT('resep_takaran_lbl', 'Takaran')) + '</label>'
      + '<input type="text" inputmode="decimal" value="' + escAttr(row.qty) + '" placeholder="1" oninput="updateFieldBarisResep(\'' + row.id + '\',\'qty\',this.value)"></div>'
      + '<div class="menu-field resep-col-sat"><label>' + esc(TT('satuan_bahan', 'Satuan')) + '</label>'
      + '<input type="text" list="resepSatuanSuggest" value="' + escAttr(row.satuan) + '" placeholder="g" oninput="updateFieldBarisResep(\'' + row.id + '\',\'satuan\',this.value)" autocomplete="off"></div>'
      + '<button type="button" class="btn-ghost resep-del-btn" onclick="hapusBarisResepMenu(\'' + row.id + '\')" title="' + escAttr(TT('hapus', 'Hapus')) + '">×</button>'
      + '</div>'
      + newFields
      + '<div class="resep-row-meta" id="resepRowMeta_' + row.id + '"></div>'
      + '</div>';
  }).join('');
  _resepFormRows.forEach(updateMetaBarisResepDOM);
  updateRingkasanResepDOM();
}

function validasiBarisResepForm(){
  if(!_resepFormRows.length){
    return { ok: false, error: TT('resep_wajib_isi', 'Isi minimal 1 bahan di resep untuk mode Hitung bahan.') };
  }
  let seenNames = new Set();
  let out = [];
  for(let i = 0; i < _resepFormRows.length; i++){
    let row = _resepFormRows[i];
    let nm = String(row.nama || '').trim();
    if(!nm) return { ok: false, error: TT('bahan_nama_wajib', 'Nama bahan wajib diisi.') };
    let nmKey = nm.toLowerCase();
    if(seenNames.has(nmKey)) return { ok: false, error: TT('rincian_bahan_dobel', 'Bahan tidak boleh dobel dalam satu rincian.') + ' (' + nm + ')' };
    seenNames.add(nmKey);
    let qty = toAngka(row.qty);
    if(!Number.isFinite(qty) || qty <= 0) return { ok: false, error: TT('rincian_qty_wajib_pos', 'Qty rincian harus lebih dari 0.') + ' (' + nm + ')' };
    let matched = row.bahan_id ? _bahanSuggestCache.find(b => (b.id || b.$id) === row.bahan_id) : findBahanByNama(nm);
    let satRaw = String(row.satuan || (matched ? matched.satuan : '') || '').trim();
    let satMap = mapSatuanUiToServer(satRaw);
    if(!satMap.server) return { ok: false, error: TT('rincian_satuan_wajib', 'Pilih satuan pada setiap baris rincian.') + ' (' + nm + ')' };
    if(matched){
      let kelA = getSatuanKeluargaClient(matched.satuan);
      let kelB = getSatuanKeluargaClient(satMap.server);
      if(kelA && kelB && kelA !== kelB){
        return { ok: false, error: TT('rincian_satuan_beda_keluarga', 'Satuan rincian harus sekeluarga dengan satuan bahan.') + ' (' + nm + ')' };
      }
      out.push({ isNew: false, bahan_id: matched.id || matched.$id, nama: nm, qty, satuan: satMap.server });
    } else {
      let hKem = toAngka(row.harga_kemasan);
      let isiKem = toAngka(row.isi_kemasan);
      let hasHKem = String(row.harga_kemasan || '').trim() !== '';
      let hasIsiKem = String(row.isi_kemasan || '').trim() !== '';
      if((hasHKem || hasIsiKem) && (hKem < 0 || isiKem <= 0)){
        return { ok: false, error: TT('resep_kemasan_invalid', 'Isi kemasan harus > 0 dan harga beli tidak boleh negatif.') + ' (' + nm + ')' };
      }
      let hargaPerSatuan = (hKem >= 0 && isiKem > 0) ? Math.round((hKem / isiKem) * 1000000) / 1000000 : '';
      let rawStok = String(row.stok_awal === null || row.stok_awal === undefined ? '' : row.stok_awal).trim();
      let stokVal = '';
      if(rawStok !== ''){
        let sn = Number(rawStok);
        if(!Number.isFinite(sn) || sn < 0) return { ok: false, error: TT('bahan_stok_tidak_negatif', 'Stok bahan tidak boleh negatif.') + ' (' + nm + ')' };
        stokVal = sn;
      }
      out.push({ isNew: true, nama: nm, qty, satuan: satMap.server, harga_beli: hargaPerSatuan, stok_awal: stokVal });
    }
  }
  return { ok: true, rows: out };
}

async function siapkanBahanDanPayloadRincian(planRows){
  try{
    let rincianPayload = [];
    for(let i = 0; i < planRows.length; i++){
      let item = planRows[i];
      let bId = item.bahan_id || '';
      if(item.isNew || !bId){
        let exist = findBahanByNama(item.nama);
        if(exist){
          bId = exist.id || exist.$id;
        } else {
          try{
            let bRes = await apiPost('/api/bahan/buat', {
              kode_warung: KODE,
              nama: item.nama,
              satuan: item.satuan,
              stok_awal: (item.stok_awal === '' || item.stok_awal === null || item.stok_awal === undefined) ? null : item.stok_awal,
              harga_beli: item.harga_beli === '' ? '' : item.harga_beli
            });
            if(bRes && bRes.row){
              bId = bRes.row.id || bRes.row.$id;
              _bahanSuggestCache.push(bRes.row);
            }
          }catch(errB){
            if(errB && errB.status === 409){
              await muatBahanSuggestResep(true);
              let dup = findBahanByNama(item.nama);
              if(dup) bId = dup.id || dup.$id;
              else throw errB;
            } else {
              throw errB;
            }
          }
        }
      }
      rincianPayload.push({ bahan_id: bId, qty: item.qty, satuan: item.satuan });
    }
    renderDatalistBahanResep();
    return { ok: true, rincianPayload };
  }catch(e){
    return { ok: false, error: (e && e.message) ? e.message : String(e || 'Gagal menyimpan bahan') };
  }
}

async function simpanBahanDanRincianBaru(menuId, planRows){
  let prep = await siapkanBahanDanPayloadRincian(planRows);
  if(!prep.ok) return prep;
  try{
    await apiPost('/api/rincian/atur', { kode_warung: KODE, menu_id: menuId, rincian: prep.rincianPayload });
    return { ok: true };
  }catch(e){
    return { ok: false, error: (e && e.message) ? e.message : String(e || 'Gagal menyimpan resep') };
  }
}

var _menuPreviewOpen = false;
function syncPratinjauMenuUI(){
  if(typeof document === 'undefined' || !document.getElementById) return;
  let panel = document.getElementById('menuPreviewPanel');
  let btnToggle = document.getElementById('btnTogglePratinjauMenu');
  if(panel) panel.classList.toggle('hidden', !_menuPreviewOpen);
  if(btnToggle){
    btnToggle.textContent = _menuPreviewOpen
      ? TT('sembunyikan_pratinjau_btn', 'Sembunyikan Pratinjau')
      : TT('lihat_pratinjau_btn', 'Lihat Pratinjau');
    btnToggle.setAttribute('aria-expanded', _menuPreviewOpen ? 'true' : 'false');
  }
  if(_menuPreviewOpen) updateMenuFormPreview();
}
function togglePratinjauMenuBos(forceState){
  _menuPreviewOpen = (typeof forceState === 'boolean') ? forceState : !_menuPreviewOpen;
  syncPratinjauMenuUI();
  if(typeof window !== 'undefined' && typeof window._tulisBosView === 'function'){
    window._tulisBosView({ menuPreviewOpen: !!_menuPreviewOpen });
  }
}
if(typeof window !== 'undefined'){
  window.togglePratinjauMenuBos = togglePratinjauMenuBos;
  window.syncPratinjauMenuUI = syncPratinjauMenuUI;
}

function updateMenuFormPreview(){
  let cardWrap = document.getElementById('menuPreviewCard');
  let marginEl = document.getElementById('menuMarginLive');
  let nEl = document.getElementById('inMenuNama');
  let hEl = document.getElementById('inMenuHarga');
  let moEl = document.getElementById('inMenuModal');
  let dEl = document.getElementById('inMenuDiskon');
  let stEl = document.getElementById('inMenuStok');
  let katEl = document.getElementById('inMenuKategori');
  let imgEl = document.getElementById('inMenuGambar');
  let tsEl = document.getElementById('inMenuTampilSisa');
  let caraEl = document.querySelector('input[name="inMenuCaraStok"]:checked');
  let modeUi = caraEl ? caraEl.value : 'porsi';

  let nama = (nEl ? nEl.value : '').trim() || TT('nama_menu', 'Nama Menu');
  let harga = Math.max(0, toAngka(hEl ? hEl.value : ''));
  let modal = Math.max(0, toAngka(moEl ? moEl.value : ''));
  let diskon = dEl && dEl.value !== '' ? Math.min(100, Math.max(0, parseInt(dEl.value, 10) || 0)) : 0;
  let hargaAkhir = diskon > 0 ? Math.round(harga * (100 - diskon)) / 100 : harga;
  let kategori = (katEl ? katEl.value : '').trim() || _lastMenuKategori || 'Makanan';
  let imgSrc = _menuFotoPreviewUrl || ((imgEl && imgEl.value.trim()) ? imgEl.value.trim() : defaultMenuSvg(nama));
  let fallbackSvg = defaultMenuSvg(nama);
  let varCount = Array.isArray(_varianFormRows) ? _varianFormRows.filter(v => String(v && v.nama || '').trim() !== '').length : 0;

  let habis = false;
  let sisaBadge = '';
  if(modeUi === 'porsi'){
    let stokVal = stEl && stEl.value !== '' ? parseInt(stEl.value, 10) : NaN;
    if(Number.isFinite(stokVal)){
      if(stokVal <= 0) habis = true;
      else if(tsEl && tsEl.checked) sisaBadge = ' · ' + TT('tinggal_sisa', 'Tinggal') + ' ' + stokVal;
    }
  } else if(modeUi === 'resep'){
    let rr = hitungRingkasanResepForm();
    if(rr.perkiraanPorsi === 0) habis = true;
    modal = rr.totalModal;
    if(marginEl){
      if(harga > 0 && rr.adaModalDiketahui){
        marginEl.innerHTML = renderMarginPreviewHtml(harga, rr.totalModal);
        marginEl.classList.remove('hidden');
      } else {
        marginEl.innerHTML = '';
        marginEl.classList.add('hidden');
      }
    }
    updateRingkasanResepDOM();
  }

  if(modeUi !== 'resep' && marginEl){
    if(harga > 0){
      marginEl.innerHTML = renderMarginPreviewHtml(harga, modal);
      marginEl.classList.remove('hidden');
    } else {
      marginEl.innerHTML = '';
      marginEl.classList.add('hidden');
    }
  }

  if(!cardWrap) return;
  let metaLine = (habis ? TT('stok_habis', 'Habis') : TT('stok_ada', 'Ada')) + sisaBadge
    + (kategori ? ' · ' + esc(kategori) : '')
    + (varCount ? ' · ' + varCount + ' ' + TT('opt_label', 'opt') : '');
  let btnTxt = varCount ? TT('pilih', 'Pilih') : TT('tambah_menu', '+ Pesan');
  cardWrap.innerHTML = '<div class="store-card menu-preview-card ' + (habis ? 'habis' : '') + '">'
    + '<div class="store-card-click">'
    + '<div class="store-card-media"><img src="' + escAttr(imgSrc) + '" alt="' + escAttr(nama) + '" onerror="this.onerror=null;this.src=\'' + escAttr(fallbackSvg) + '\'"></div>'
    + '<div class="store-card-body">'
    + '<div class="store-card-title">' + esc(nama) + '</div>'
    + '<div class="store-card-price">' + FM(hargaAkhir) + (diskon > 0 ? '<span class="coret">' + FM(harga) + '</span>' : '') + '</div>'
    + '<div class="store-card-meta">' + metaLine + '</div>'
    + '</div></div>'
    + '<button type="button" class="btn-pesan-kartu" disabled>' + esc(habis ? TT('stok_habis', 'Habis') : btnTxt) + '</button>'
    + '</div>';
}

function bindMenuFormPreviewListeners(){
  if(_menuPreviewListenersBound || typeof document === 'undefined') return;
  _menuPreviewListenersBound = true;
  let onMenuFieldChange = function(){
    updateMenuFormPreview();
    _simpanDraftMenuBos();
  };
  ['inMenuNama', 'inMenuHarga', 'inMenuModal', 'inMenuDiskon', 'inMenuStok', 'inMenuStokMin', 'inMenuKategori', 'inMenuGambar', 'inMenuDapur'].forEach(function(id){
    let el = document.getElementById(id);
    if(el && typeof el.addEventListener === 'function'){
      el.addEventListener('input', onMenuFieldChange);
      el.addEventListener('change', onMenuFieldChange);
    }
  });
  let tsEl = document.getElementById('inMenuTampilSisa');
  if(tsEl && typeof tsEl.addEventListener === 'function') tsEl.addEventListener('change', onMenuFieldChange);
  let fEl = document.getElementById('inMenuFoto');
  if(fEl && typeof fEl.addEventListener === 'function') fEl.addEventListener('change', onChangeFotoMenu);
}

function onChangeCaraStokMenu(){
  let sel = document.querySelector('input[name="inMenuCaraStok"]:checked');
  let val = sel ? sel.value : 'porsi';
  let wrapModal = document.getElementById('wrapInMenuModal');
  let modalEl = document.getElementById('inMenuModal');
  let wrapPorsi = document.getElementById('wrapStokPorsi');
  let wrapResep = document.getElementById('wrapResepBuilder');
  let wrapTampil = document.getElementById('wrapTampilSisaKatalog');
  let chkTampil = document.getElementById('inMenuTampilSisa');
  let errEl = document.getElementById('resepErrorMsg');

  if(wrapModal){
    wrapModal.classList.toggle('hidden', val === 'resep');
  }
  if(modalEl){
    if(val === 'resep'){
      modalEl.value = '';
      modalEl.disabled = true;
    } else {
      modalEl.disabled = false;
    }
  }
  if(wrapPorsi){
    wrapPorsi.classList.toggle('hidden', val !== 'porsi');
  }
  if(wrapResep){
    wrapResep.classList.toggle('hidden', val !== 'resep');
  }
  if(wrapTampil){
    if(val === 'porsi'){
      wrapTampil.classList.remove('hidden');
    } else {
      wrapTampil.classList.add('hidden');
      if(chkTampil) chkTampil.checked = false;
    }
  }
  if(errEl && val !== 'resep'){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  if(val === 'resep'){
    muatBahanSuggestResep(false);
    renderBarisResepForm();
  }
  syncMenuFormModeUI();
  updateMenuFormPreview();
  _simpanDraftMenuBos();
}
async function toggleTampilSisaKatalog(menuId, checked, cbEl){
  let m = db.menus.find(x => x.id === menuId) || stokRuangRows.find(x => x.id === menuId);
  if(!m || m.cara_stok !== 'porsi'){
    if(cbEl) cbEl.checked = false;
    return;
  }
  let nextVal = checked ? 1 : 0;
  try{
    await apiPost('/api/menu/update', { kode_warung: KODE, id: menuId, data: { tampil_sisa_katalog: nextVal } });
    let dm = db.menus.find(x => x.id === menuId); if(dm) dm.tampil_sisa_katalog = nextVal;
    let sm = stokRuangRows.find(x => x.id === menuId); if(sm) sm.tampil_sisa_katalog = nextVal;
    tampilFeedbackBos('success', (m.n || m.nama || '') + ' • ' + TT('tampilkan_sisa_katalog', 'Tampilkan sisa di Menu Digital'));
  }catch(e){
    if(cbEl) cbEl.checked = !checked;
    tanganiErrorBos(e, TT('bos_gagal_ubah_sisa','Gagal ubah saklar sisa Menu Digital'), null);
  }
}
async function toggleMenuHabisBos(menuId, habis, btnEl){
  let m = db.menus.find(x => x.id === menuId) || (typeof stokRuangRows !== 'undefined' && Array.isArray(stokRuangRows) ? stokRuangRows.find(x => x.id === menuId) : null);
  if(!m) return;
  let namaMenu = m.n || m.nama || '';
  setBtnBusy(btnEl, true, '...');
  try{
    let res = await apiPost('/api/menu/habis', { kode_warung: KODE, menu_id: menuId, habis: !!habis });
    let row = res && res.row ? res.row : null;
    if(typeof stokRuangRows !== 'undefined' && Array.isArray(stokRuangRows)){
      let sm = stokRuangRows.find(x => x.id === menuId);
      if(sm){
        sm.ditandai_habis = row ? (Number(row.ditandai_habis) === 1 ? 1 : 0) : (habis ? 1 : 0);
        sm.ditandai_habis_oleh = row ? String(row.ditandai_habis_oleh || '') : sm.ditandai_habis_oleh;
        sm.ditandai_habis_pada = row ? String(row.ditandai_habis_pada || '') : sm.ditandai_habis_pada;
      }
      if(typeof renderRuangStok === 'function') renderRuangStok();
    }
    if((await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus')) === false) return;
    tampilFeedbackBos('success', namaMenu + ' • ' + (habis ? TT('menu_ditandai_habis', 'Ditandai habis') : TT('buka_lagi', 'Buka lagi')));
  }catch(e){ tanganiErrorBos(e, TT('bos_gagal_ubah_habis','Gagal ubah status habis menu'), btnEl); }
  finally{ setBtnBusy(btnEl, false); }
}
async function hapus(k, id, btnEl){
let btn = resolveActionBtn(btnEl);
if(!k || !id){ alert(TT('bos_hapus_tidak_ditemukan','Data yang akan dihapus tidak ditemukan.')); return; }
let nama = '', lama = '';
if(k === 'menus'){ let m = db.menus.find(x => x.id === id); if(m){ nama = m.n; lama = FM(m.h); } }
if(k === 'dapurs'){ let m = db.dapurs.find(x => x.id === id); if(m) nama = m.nama; }
if(k === 'mejas'){ let m = db.mejas.find(x => x.id === id); if(m) nama = m.nama; }
if(k === 'stafs'){ let m = db.stafs.find(x => x.id === id); if(m) nama = m.n; }
if(!confirm(TT('hapus','Hapus') + (nama ? ' "' + nama + '"' : '') + '?')) return;
setBtnBusy(btn, true, TT('bos_menghapus','Menghapus...'));
tampilFeedbackBos('loading', TT('bos_menghapus','Menghapus') + ' ' + (nama || k) + '...');
try{
await delDoc(k, id);
await tulisLog('HAPUS ' + k.toUpperCase(), nama + ' ' + lama, '', '');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
let msg = (nama || 'Data') + ' ' + TT('bos_berhasil_dihapus','berhasil dihapus.');
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('bos_gagal_hapus','Gagal hapus') + ' ' + (nama || k), btn);
}finally{
setBtnBusy(btn, false);
}
}
function genVarianRowId(){
  return (typeof window.makeVarianId === 'function')
    ? window.makeVarianId()
    : ('v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7));
}
function tambahBarisVarianMenu(preset){
  let p = preset || {};
  let newRowId = 'vr_' + (_varianRowSeq++);
  _varianFormRows.push({
    rowId: newRowId,
    id: String(p.id || '').trim() || genVarianRowId(),
    nama: String(p.nama || ''),
    tambah: (p.tambah !== undefined && p.tambah !== null && p.tambah !== 0 && p.tambah !== '0') ? String(p.tambah) : (p.tambah === 0 ? '0' : ''),
    asal_tipe: (p.asal_tipe === 'tambah_bahan' || p.asal_tipe === 'naik_porsi') ? p.asal_tipe : '',
    bahan_list: Array.isArray(p.bahan_list) ? p.bahan_list.map(function(b){
      return {
        nama: String(b && b.nama || ''),
        qty: (b && b.qty !== undefined && b.qty !== null) ? String(b.qty) : '1',
        satuan: String(b && b.satuan || ''),
        bahan_id: String(b && b.bahan_id || '')
      };
    }) : []
  });
  let errEl = document.getElementById('varianErrorMsg');
  if(errEl){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  renderBarisVarianForm();
  if(typeof muatBahanSuggestResep === 'function') muatBahanSuggestResep(false);
  updateMenuFormPreview();
  _simpanDraftMenuBos();
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('.varian-row[data-varian-row="' + newRowId + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let namaInp = rowEl.querySelector ? rowEl.querySelector('.varian-col-nama input') : null;
    if(namaInp && typeof namaInp.focus === 'function'){
      try { namaInp.focus({ preventScroll: true }); } catch(_) { namaInp.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}
function updateFieldBarisVarian(rowId, field, val){
  let row = _varianFormRows.find(r => r.rowId === rowId);
  if(!row) return;
  row[field] = val;
  if(field === 'asal_tipe'){
    if(val === 'tambah_bahan' || val === 'naik_porsi'){
      if(!Array.isArray(row.bahan_list) || !row.bahan_list.length){
        row.bahan_list = [{ nama: '', qty: '1', satuan: 'pcs', bahan_id: '' }];
      }
      if(typeof muatBahanSuggestResep === 'function') muatBahanSuggestResep(false);
    } else {
      row.bahan_list = [];
    }
    renderBarisVarianForm();
  }
  let errEl = document.getElementById('varianErrorMsg');
  if(errEl){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  updateMenuFormPreview();
  _simpanDraftMenuBos();
}
function tambahBahanVarianMenu(rowId){
  let row = _varianFormRows.find(r => r.rowId === rowId);
  if(!row) return;
  if(!Array.isArray(row.bahan_list)) row.bahan_list = [];
  row.bahan_list.push({ nama: '', qty: '1', satuan: 'pcs', bahan_id: '' });
  renderBarisVarianForm();
  _simpanDraftMenuBos();
}
function hapusBahanVarianMenu(rowId, bIdx){
  let row = _varianFormRows.find(r => r.rowId === rowId);
  if(!row || !Array.isArray(row.bahan_list)) return;
  row.bahan_list.splice(bIdx, 1);
  if(!row.bahan_list.length && (row.asal_tipe === 'tambah_bahan' || row.asal_tipe === 'naik_porsi')){
    row.bahan_list.push({ nama: '', qty: '1', satuan: 'pcs', bahan_id: '' });
  }
  renderBarisVarianForm();
  _simpanDraftMenuBos();
}
function updateBahanVarianMenu(rowId, bIdx, field, val){
  let row = _varianFormRows.find(r => r.rowId === rowId);
  if(!row || !Array.isArray(row.bahan_list) || !row.bahan_list[bIdx]) return;
  row.bahan_list[bIdx][field] = val;
  if(field === 'nama'){
    let found = typeof findBahanByNama === 'function' ? findBahanByNama(val) : null;
    row.bahan_list[bIdx].bahan_id = found ? String(found.id || '') : '';
    if(found && !String(row.bahan_list[bIdx].satuan || '').trim()) row.bahan_list[bIdx].satuan = String(found.satuan || '');
    renderBarisVarianForm();
  }
  let errEl = document.getElementById('varianErrorMsg');
  if(errEl){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  _simpanDraftMenuBos();
}
async function buatBahanDariVarianForm(rowId, bIdx, btnEl){
  let row = _varianFormRows.find(r => r.rowId === rowId);
  if(!row || !Array.isArray(row.bahan_list) || !row.bahan_list[bIdx]) return;
  let b = row.bahan_list[bIdx];
  let bNama = String(b.nama || '').trim();
  if(!bNama) return;
  if(btnEl) btnEl.disabled = true;
  try{
    let res = await apiPost('/api/bahan/buat', {
      kode_warung: KODE,
      nama: bNama,
      satuan: String(b.satuan || '').trim() || 'pcs',
      stok_awal: '',
    });
    let created = res && res.row ? res.row : null;
    if(created){
      let normNew = String(created.nama || '').trim().toLowerCase();
      if(typeof _bahanSuggestCache !== 'undefined' && Array.isArray(_bahanSuggestCache)){
        if(!_bahanSuggestCache.some(x => x.id === created.id || String(x.nama || '').trim().toLowerCase() === normNew)){
          _bahanSuggestCache.push(created);
        }
      }
      if(typeof stokBahanRows !== 'undefined' && Array.isArray(stokBahanRows)){
        if(!stokBahanRows.some(x => x.id === created.id || String(x.nama || '').trim().toLowerCase() === normNew)){
          stokBahanRows.push(created);
        }
      }
      b.bahan_id = String(created.id || '');
      if(!String(b.satuan || '').trim()) b.satuan = String(created.satuan || 'pcs');
    }else if(typeof muatBahanSuggestResep === 'function'){
      await muatBahanSuggestResep(true);
    }
    if(typeof renderDatalistBahanResep === 'function') renderDatalistBahanResep();
    if(typeof window.renderDaftarBahan === 'function'){ try{ window.renderDaftarBahan(); }catch(_){} }
    renderBarisVarianForm();
    _simpanDraftMenuBos();
    let okTxt = TT('varian_buat_bahan_ok', 'Bahan "{nama}" berhasil ditambahkan (belum dihitung, harga beli bisa diisi nanti).').replace('{nama}', bNama);
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', okTxt);
  }catch(e){
    if(e && e.status === 409 && typeof muatBahanSuggestResep === 'function'){
      await muatBahanSuggestResep(true);
      renderBarisVarianForm();
      return;
    }
    let errTxt = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', errTxt);
    if(btnEl) btnEl.disabled = false;
  }
}
function hapusBarisVarianMenu(rowId){
  _varianFormRows = _varianFormRows.filter(r => r.rowId !== rowId);
  let errEl = document.getElementById('varianErrorMsg');
  if(errEl){ errEl.textContent = ''; errEl.classList.add('hidden'); }
  renderBarisVarianForm();
  updateMenuFormPreview();
  _simpanDraftMenuBos();
}
function renderBarisVarianForm(){
  let wrap = document.getElementById('varianRowsWrap');
  if(!wrap) return;
  let curSim = '';
  try{
    if(typeof window.getMataUangSimbol === 'function') curSim = String(window.getMataUangSimbol(KODE) || '').trim();
  }catch(_){}
  if(curSim === 'IDR' || curSim === 'RP') curSim = 'Rp';
  else if(curSim === 'MYR') curSim = 'RM';
  if(!curSim){
    let loc = '';
    try{ loc = typeof window.localeNegaraWarung === 'function' ? window.localeNegaraWarung(KODE) : ''; }catch(_){}
    curSim = loc === 'id-ID' ? 'Rp' : 'RM';
  }
  let isRp = curSim === 'Rp';
  let langNow = '';
  try{ langNow = typeof window.getBahasa === 'function' ? window.getBahasa() : 'id'; }catch(_){ langNow = 'id'; }
  let exTxt = langNow === 'en'
    ? (isRp ? 'Example: Add Egg +3000' : 'Example: Add Egg +3')
    : (isRp ? 'Contoh: Tambah Telur +3000' : 'Contoh: Tambah Telur +3');
  let exNoteEl = document.getElementById('varianContohNote');
  if(exNoteEl){
    exNoteEl.textContent = langNow === 'en'
      ? (exTxt + '. Enter name and price for this shop, then click Save Menu.')
      : (langNow === 'ms'
        ? (exTxt + '. Isi nama dan harga ikut menu kedai ini, lalu klik Simpan Menu.')
        : (exTxt + '. Isi nama dan harga sesuai menu toko ini, lalu klik Simpan Menu.'));
  }
  let lblHargaSym = TT('varian_harga_tambah_sym_lbl', 'Harga tambahan ({sim})').replace('{sim}', curSim);
  let phNama = langNow === 'en' ? 'Example: Add Egg' : TT('varian_nama_ph', 'Contoh: Tambah Telur');
  if(!_varianFormRows.length){
    wrap.innerHTML = '<div class="resep-empty muted">' + esc(TT('varian_kosong_hint', 'Belum ada varian. Tekan + Tambah Varian untuk mengisi varian sendiri.')) + '</div>'
      + '<small class="muted" style="display:block;margin-top:4px;font-size:11.5px">' + esc(exTxt) + '</small>';
    return;
  }
  let _normVKey = function(s){
    return (typeof window.normNamaVarian === 'function')
      ? window.normNamaVarian(s)
      : String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  };
  let _dupCountMap = {};
  _varianFormRows.forEach(function(r){
    let k = _normVKey(r && r.nama);
    if(k) _dupCountMap[k] = (_dupCountMap[k] || 0) + 1;
  });
  wrap.innerHTML = _varianFormRows.map(function(row){
    let rowKey = _normVKey(row && row.nama);
    let isDupRow = !!(rowKey && _dupCountMap[rowKey] > 1);
    let asal = (row.asal_tipe === 'tambah_bahan' || row.asal_tipe === 'naik_porsi') ? row.asal_tipe : '';
    let bList = Array.isArray(row.bahan_list) ? row.bahan_list : [];
    let asalHtml = '';
    if(!asal){
      asalHtml = '<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:#fef3c7;border:1px solid #f59e0b;color:#92400e;font-size:12px;font-weight:600">'
        + '⚠ ' + esc(TT('varian_belum_asal_bahan_warn', 'Belum ada asal bahan, stok dan modal belum dihitung'))
        + '</div>';
    }else{
      let bRowsHtml = bList.map(function(b, bIdx){
        let bNamaTrim = String(b && b.nama || '').trim();
        let found = bNamaTrim && typeof findBahanByNama === 'function' ? findBahanByNama(bNamaTrim) : null;
        let isMissing = !!bNamaTrim && !found;
        let rowBg = isMissing ? 'rgba(239,68,68,.09)' : (found ? 'rgba(16,185,129,.09)' : 'transparent');
        let rowBorder = isMissing ? '#ef4444' : (found ? '#10b981' : 'var(--line-soft,#e5e7eb)');
        let statusHtml = '';
        if(isMissing){
          let btnLbl = TT('td_btn_buat_bahan_tpl', 'Buat Bahan {nama}').replace('{nama}', bNamaTrim);
          statusHtml = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px">'
            + '<small class="text-danger" style="font-weight:700">' + esc(TT('varian_bahan_tidak_ada_err', 'Bahan belum ada di daftar Bahan')) + '</small>'
            + '<button type="button" class="btn-primary" style="min-height:28px;padding:3px 10px;font-size:11.5px" onclick="buatBahanDariVarianForm(\'' + escAttr(row.rowId) + '\',' + bIdx + ',this)">' + esc(btnLbl) + '</button>'
            + '</div>';
        }else if(found){
          statusHtml = '<small class="text-success" style="display:block;margin-top:4px;font-weight:700">✓ ' + esc(TT('varian_bahan_ok_lbl', 'Bahan tersedia')) + '</small>';
        }
        return '<div style="padding:6px 8px;border-radius:8px;border:1px solid ' + rowBorder + ';background:' + rowBg + ';margin-top:6px">'
          + '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">'
          + '<input type="text" list="resepBahanSuggest" style="flex:2;min-width:120px" value="' + escAttr(b.nama || '') + '" placeholder="' + escAttr(TT('varian_bahan_nama_ph', 'Nama bahan (mis: Telur)')) + '" oninput="updateBahanVarianMenu(\'' + escAttr(row.rowId) + '\',' + bIdx + ',\'nama\',this.value)" autocomplete="off">'
          + '<input type="text" inputmode="decimal" style="width:72px" value="' + escAttr(b.qty !== undefined ? b.qty : '1') + '" placeholder="' + escAttr(TT('varian_bahan_qty_ph', 'Jumlah')) + '" oninput="updateBahanVarianMenu(\'' + escAttr(row.rowId) + '\',' + bIdx + ',\'qty\',this.value)">'
          + '<input type="text" style="width:76px" value="' + escAttr(b.satuan || '') + '" placeholder="' + escAttr(TT('varian_bahan_satuan_ph', 'Satuan')) + '" oninput="updateBahanVarianMenu(\'' + escAttr(row.rowId) + '\',' + bIdx + ',\'satuan\',this.value)">'
          + (asal === 'naik_porsi' && bList.length > 1 ? '<button type="button" class="btn-ghost resep-del-btn" onclick="hapusBahanVarianMenu(\'' + escAttr(row.rowId) + '\',' + bIdx + ')">×</button>' : '')
          + '</div>'
          + statusHtml
          + '</div>';
      }).join('');
      let addMoreBtn = asal === 'naik_porsi'
        ? '<button type="button" class="btn-ghost" style="margin-top:6px;min-height:28px;padding:3px 10px;font-size:11.5px" onclick="tambahBahanVarianMenu(\'' + escAttr(row.rowId) + '\')">' + esc(TT('varian_tambah_bahan_row', '+ Tambah Baris Bahan')) + '</button>'
        : '';
      asalHtml = bRowsHtml + addMoreBtn;
    }
    let dupErrHtml = isDupRow
      ? '<div style="margin-top:6px;padding:6px 10px;border-radius:8px;background:rgba(239,68,68,.1);border:1px solid #ef4444;color:#b91c1c;font-size:12px;font-weight:700">✕ '
        + esc(TT('varian_nama_dobel_menu', 'Nama varian sudah ada di menu ini. Edit varian yang lama saja, jangan buat baru.'))
        + '</div>'
      : '';
    return '<div class="varian-row" data-varian-row="' + escAttr(row.rowId) + '"' + (isDupRow ? ' style="border-color:#ef4444"' : '') + '>'
      + '<div class="varian-row-main">'
      + '<div class="menu-field varian-col-nama"><label>' + esc(TT('varian_nama_lbl', 'Nama varian')) + '</label>'
      + '<input type="text" maxlength="40" value="' + escAttr(row.nama) + '" placeholder="' + escAttr(phNama) + '" oninput="updateFieldBarisVarian(\'' + escAttr(row.rowId) + '\',\'nama\',this.value)" autocomplete="off"></div>'
      + '<div class="menu-field varian-col-harga"><label>' + esc(lblHargaSym) + '</label>'
      + '<input type="text" inputmode="decimal" value="' + escAttr(row.tambah) + '" placeholder="0" oninput="updateFieldBarisVarian(\'' + escAttr(row.rowId) + '\',\'tambah\',this.value)"></div>'
      + '<button type="button" class="btn-ghost resep-del-btn" onclick="hapusBarisVarianMenu(\'' + escAttr(row.rowId) + '\')" title="' + escAttr(TT('hapus', 'Hapus')) + '">×</button>'
      + '</div>'
      + dupErrHtml
      + '<div style="margin-top:6px"><label style="font-size:11.5px;display:block;margin-bottom:3px" class="muted">' + esc(TT('varian_asal_label', 'Asal bahan (opsional)')) + '</label>'
      + '<select style="width:100%;max-width:260px;min-height:34px;font-size:12.5px" onchange="updateFieldBarisVarian(\'' + escAttr(row.rowId) + '\',\'asal_tipe\',this.value)">'
      + '<option value=""' + (!asal ? ' selected' : '') + '>' + esc(TT('varian_asal_kosong', 'Tanpa asal bahan')) + '</option>'
      + '<option value="tambah_bahan"' + (asal === 'tambah_bahan' ? ' selected' : '') + '>' + esc(TT('varian_asal_tambah', 'Tambah Bahan')) + '</option>'
      + '<option value="naik_porsi"' + (asal === 'naik_porsi' ? ' selected' : '') + '>' + esc(TT('varian_asal_naik', 'Naik Porsi')) + '</option>'
      + '</select></div>'
      + asalHtml
      + '</div>';
  }).join('') + '<small class="muted" style="display:block;margin-top:4px;font-size:11.5px">' + esc(exTxt) + '</small>';
}
function validasiBarisVarianForm(){
  if(!_varianFormRows.length) return { ok: true, rows: [] };
  let _normVKey = function(s){
    return (typeof window.normNamaVarian === 'function')
      ? window.normNamaVarian(s)
      : String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  };
  let seen = new Set();
  let out = [];
  for(let i = 0; i < _varianFormRows.length; i++){
    let r = _varianFormRows[i];
    let nm = String(r && r.nama || '').trim().slice(0, 40);
    if(!nm) return { ok: false, error: TT('varian_nama_wajib', 'Nama varian wajib diisi.') };
    let k = _normVKey(nm);
    if(seen.has(k)) return { ok: false, error: TT('varian_nama_dobel_menu', 'Nama varian sudah ada di menu ini. Edit varian yang lama saja, jangan buat baru.') + ' (' + nm + ')' };
    seen.add(k);
    let rawT = String(r && r.tambah !== undefined && r.tambah !== null ? r.tambah : '').trim();
    let tambah = 0;
    if(rawT !== ''){
      let parsed = toAngka(rawT);
      if(!Number.isFinite(parsed) || parsed < 0){
        return { ok: false, error: TT('varian_harga_invalid', 'Harga tambahan varian tidak boleh negatif.') + ' (' + nm + ')' };
      }
      tambah = Math.round(parsed * 100) / 100;
    }
    let id = String(r && r.id || '').trim() || genVarianRowId();
    let item = { id: id, nama: nm, tambah: tambah };
    let asal = (r && (r.asal_tipe === 'tambah_bahan' || r.asal_tipe === 'naik_porsi')) ? r.asal_tipe : '';
    if(asal && Array.isArray(r.bahan_list)){
      let cleanBahan = [];
      for(let j = 0; j < r.bahan_list.length; j++){
        let b = r.bahan_list[j];
        let bNama = String(b && b.nama || '').trim();
        if(!bNama) continue;
        let found = typeof findBahanByNama === 'function' ? findBahanByNama(bNama) : null;
        if(!found){
          return { ok: false, error: TT('varian_bahan_tidak_ada_err', 'Bahan belum ada di daftar Bahan') + ': ' + bNama + ' (' + nm + ')' };
        }
        let bQtyParsed = toAngka(b.qty);
        let bQty = (Number.isFinite(bQtyParsed) && bQtyParsed > 0) ? Math.round(bQtyParsed * 1e6) / 1e6 : 1;
        cleanBahan.push({
          bahan_id: String(found.id || ''),
          nama: String(found.nama || bNama),
          qty: bQty,
          satuan: String(b.satuan || found.satuan || 'pcs').trim()
        });
      }
      if(cleanBahan.length){
        item.asal_tipe = asal;
        item.bahan_list = cleanBahan;
      }
    }
    out.push(item);
  }
  return { ok: true, rows: out };
}
function syncMenuFormModeUI(){
  let banner = document.getElementById('menuFormModeBanner');
  let modeText = document.getElementById('menuFormModeText');
  let submitBtn = document.getElementById('btnTambahMenu');
  let hintEl = document.getElementById('menuCaraStokHint');
  let isEdit = _menuFormMode === 'edit' && !!_menuEditId;
  let isDup = _menuFormMode === 'duplikat';

  if(banner){
    banner.classList.toggle('hidden', !isEdit && !isDup);
    banner.classList.toggle('is-duplikat', isDup);
  }
  if(modeText){
    if(isEdit) modeText.textContent = TT('menu_mode_edit_lbl', 'Sedang mengedit menu:') + ' ' + _menuEditOrigNama;
    else if(isDup) modeText.textContent = TT('menu_mode_duplikat_lbl', 'Menyalin menu — periksa nama lalu tekan Tambah Menu');
    else modeText.textContent = '';
  }
  if(submitBtn){
    submitBtn.textContent = isEdit
      ? TT('simpan_perubahan_btn', 'Simpan Perubahan')
      : TT('tambah_menu_btn', 'Tambah Menu');
  }
  let topbarTitle = document.getElementById('menuFormTopbarTitle');
  if(topbarTitle){
    topbarTitle.textContent = isEdit
      ? TT('edit_menu_btn', 'Edit Menu')
      : (isDup ? TT('duplikat_menu_btn', 'Duplikat Menu') : TT('tambah_menu_btn', 'Tambah Menu'));
  }
  if(hintEl){
    let caraEl = document.querySelector('input[name="inMenuCaraStok"]:checked');
    let curMode = caraEl ? caraEl.value : 'porsi';
    if(isEdit && _menuEditOrigCara && curMode !== _menuEditOrigCara){
      let txt = '';
      if(curMode === 'resep') txt = TT('tukar_cara_akibat_ke_resep', 'Stok porsi lama tidak dibawa ke mode bahan. Isi resep di bawah sebelum menyimpan.');
      else if(curMode === 'porsi') txt = TT('tukar_cara_akibat_ke_porsi', 'Rincian resep lama akan dihapus setelah Anda menyimpan. Isi stok porsi di bawah.');
      else txt = TT('tukar_cara_akibat_ke_tidak', 'Stok dan resep tidak lagi dipakai untuk menu ini. Menu selalu bisa dipesan.');
      hintEl.textContent = txt;
      hintEl.classList.remove('hidden');
    } else {
      hintEl.textContent = '';
      hintEl.classList.add('hidden');
    }
  }
}
function resetMenuFormKeTambah(opts){
  let o = opts || {};
  _menuFormMode = 'tambah';
  _menuEditId = '';
  _menuEditOrigCara = '';
  _menuEditOrigNama = '';
  let nEl = document.getElementById('inMenuNama');
  let hEl = document.getElementById('inMenuHarga');
  let moEl = document.getElementById('inMenuModal');
  let stokEl = document.getElementById('inMenuStok');
  let stokMinEl = document.getElementById('inMenuStokMin');
  let discEl = document.getElementById('inMenuDiskon');
  let imgEl = document.getElementById('inMenuGambar');
  let tsEl = document.getElementById('inMenuTampilSisa');
  let katEl = document.getElementById('inMenuKategori');
  let resepErrEl = document.getElementById('resepErrorMsg');
  let varianErrEl = document.getElementById('varianErrorMsg');
  if(nEl) nEl.value = '';
  if(hEl) hEl.value = '';
  if(moEl) moEl.value = '';
  if(stokEl) stokEl.value = '';
  if(stokMinEl) stokMinEl.value = '5';
  if(discEl) discEl.value = '';
  if(imgEl) imgEl.value = '';
  if(tsEl) tsEl.checked = false;
  if(resepErrEl){ resepErrEl.textContent = ''; resepErrEl.classList.add('hidden'); }
  if(varianErrEl){ varianErrEl.textContent = ''; varianErrEl.classList.add('hidden'); }
  if(o.preserveKategori && katEl) katEl.value = _lastMenuKategori || 'Makanan';
  hapusFotoTerpilihMenu(true);
  _resepFormRows = [];
  _varianFormRows = [];
  renderBarisResepForm();
  renderBarisVarianForm();
  let detLanjut = document.getElementById('menuFormLanjutan');
  if(detLanjut && detLanjut.hasAttribute('open')) detLanjut.removeAttribute('open');
  let rPorsi = document.getElementById('inMenuCaraPorsi');
  if(rPorsi) rPorsi.checked = true;
  onChangeCaraStokMenu();
  syncMenuFormModeUI();
  updateMenuFormPreview();
  _hapusDraftMenuBos();
}
function batalEditMenu(){
  resetMenuFormKeTambah({ preserveDapur: true, preserveKategori: true });
}
async function isiFormDariMenu(l, isDuplicate){
  let cara = (l.cara_stok === 'resep' || l.cara_stok === 'tidak') ? l.cara_stok : 'porsi';
  let nEl = document.getElementById('inMenuNama');
  let hEl = document.getElementById('inMenuHarga');
  let moEl = document.getElementById('inMenuModal');
  let dEl = document.getElementById('inMenuDapur');
  let katEl = document.getElementById('inMenuKategori');
  let stokEl = document.getElementById('inMenuStok');
  let stokMinEl = document.getElementById('inMenuStokMin');
  let discEl = document.getElementById('inMenuDiskon');
  let imgEl = document.getElementById('inMenuGambar');
  let tsEl = document.getElementById('inMenuTampilSisa');
  let detLanjut = document.getElementById('menuFormLanjutan');

  hapusFotoTerpilihMenu(true);
  if(nEl) nEl.value = isDuplicate ? (String(l.n || '') + ' (' + TT('salinan_label', 'Salinan') + ')') : String(l.n || '');
  if(hEl) hEl.value = (l.h !== undefined && l.h !== null) ? String(l.h) : '';
  if(moEl) moEl.value = (cara !== 'resep' && l.modal !== undefined && l.modal !== null) ? String(l.modal) : '';
  if(katEl) katEl.value = String(l.kategori || _lastMenuKategori || 'Makanan');
  if(dEl && l.d){
    let opts = Array.from(dEl.options || []);
    if(!opts.some(o => o.value === l.d || o.text === l.d)){
      let opt = document.createElement('option');
      opt.value = l.d; opt.text = l.d;
      if(typeof dEl.appendChild === 'function') dEl.appendChild(opt);
    }
    dEl.value = l.d;
  }
  if(discEl) discEl.value = (Number(l.diskon) > 0) ? String(l.diskon) : '';
  let fotoUrl = String(l.foto_url || l.foto || '').trim();
  if(imgEl) imgEl.value = fotoUrl;
  if(tsEl) tsEl.checked = (cara === 'porsi' && Number(l.tampil_sisa_katalog) === 1);

  let radioId = cara === 'resep' ? 'inMenuCaraResep' : (cara === 'tidak' ? 'inMenuCaraTidak' : 'inMenuCaraPorsi');
  let radioEl = document.getElementById(radioId);
  if(radioEl) radioEl.checked = true;

  if(stokEl) stokEl.value = (cara === 'porsi' && l.stok !== null && l.stok !== undefined) ? String(l.stok) : '';
  if(stokMinEl) stokMinEl.value = (cara === 'porsi' && l.ambang_menipis !== null && l.ambang_menipis !== undefined && String(l.ambang_menipis).trim() !== '') ? String(l.ambang_menipis) : '';

  let existingVars = (typeof window.getMenuVarianList === 'function') ? window.getMenuVarianList(l.id, KODE) : [];
  _varianFormRows = existingVars.map(function(v){
    return {
      rowId: 'vr_' + (_varianRowSeq++),
      id: isDuplicate ? genVarianRowId() : (String(v.id || '').trim() || genVarianRowId()),
      nama: String(v.nama || ''),
      tambah: String(v.tambah !== undefined && v.tambah !== null ? v.tambah : 0),
      asal_tipe: (v.asal_tipe === 'tambah_bahan' || v.asal_tipe === 'naik_porsi') ? v.asal_tipe : '',
      bahan_list: Array.isArray(v.bahan_list) ? v.bahan_list.map(function(b){
        return {
          nama: String(b && b.nama || ''),
          qty: (b && b.qty !== undefined && b.qty !== null) ? String(b.qty) : '1',
          satuan: String(b && b.satuan || ''),
          bahan_id: String(b && b.bahan_id || '')
        };
      }) : []
    };
  });
  if(_varianFormRows.length && typeof muatBahanSuggestResep === 'function'){
    await muatBahanSuggestResep(false);
  }
  let hasLanjutData = Number(l.diskon) > 0 || !!fotoUrl || (cara === 'porsi' && Number(l.tampil_sisa_katalog) === 1) || _varianFormRows.length > 0;
  if(detLanjut && hasLanjutData && typeof detLanjut.setAttribute === 'function') detLanjut.setAttribute('open', '');

  _resepFormRows = [];
  if(cara === 'resep'){
    await muatBahanSuggestResep(false);
    try{
      let rRes = await apiPost('/api/rincian/list', { kode_warung: KODE, menu_id: l.id });
      let rows = (rRes && Array.isArray(rRes.rows)) ? rRes.rows : [];
      _resepFormRows = rows.map(function(r){
        let matched = _bahanSuggestCache.find(b => (b.id || b.$id) === r.bahan_id);
        return {
          id: 'rr_' + (_resepRowSeq++),
          bahan_id: r.bahan_id || '',
          nama: String((matched && matched.nama) || r.bahan_nama || r.nama_bahan || ''),
          qty: (r.qty !== undefined && r.qty !== null) ? String(r.qty) : '',
          satuan: String(r.satuan || (matched && matched.satuan) || ''),
          harga_kemasan: '',
          isi_kemasan: '',
          stok_awal: ''
        };
      });
    }catch(_){ _resepFormRows = []; }
  }
  onChangeCaraStokMenu();
  renderBarisResepForm();
  renderBarisVarianForm();
  syncMenuFormModeUI();
  updateMenuFormPreview();
  _simpanDraftMenuBos();
  let card = document.getElementById('cardMenuRakit');
  if(card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if(nEl && typeof nEl.focus === 'function') nEl.focus();
}
async function editMenu(id, btnEl){
  let l = db.menus.find(x => x.id === id);
  if(!l){ tampilFeedbackBos('error', TT('bos_menu_tidak_ditemukan','Menu tidak ditemukan.')); return; }
  _menuFormMode = 'edit';
  _menuEditId = l.id;
  _menuEditOrigCara = (l.cara_stok === 'resep' || l.cara_stok === 'tidak') ? l.cara_stok : 'porsi';
  _menuEditOrigNama = l.n || '';
  await isiFormDariMenu(l, false);
}
async function duplikatMenu(id, btnEl){
  let l = db.menus.find(x => x.id === id);
  if(!l){ tampilFeedbackBos('error', TT('bos_menu_tidak_ditemukan','Menu tidak ditemukan.')); return; }
  _menuFormMode = 'duplikat';
  _menuEditId = '';
  _menuEditOrigCara = '';
  _menuEditOrigNama = '';
  await isiFormDariMenu(l, true);
}
async function simpanEditMenu(btn){
  let menuId = _menuEditId;
  let l = db.menus.find(x => x.id === menuId);
  if(!l){
    tampilFeedbackBos('error', TT('bos_menu_tidak_ditemukan','Menu tidak ditemukan.'));
    batalEditMenu();
    return;
  }
  let nEl = document.getElementById('inMenuNama');
  let hEl = document.getElementById('inMenuHarga');
  let moEl = document.getElementById('inMenuModal');
  let dEl = document.getElementById('inMenuDapur');
  let katEl = document.getElementById('inMenuKategori');
  let stokEl = document.getElementById('inMenuStok');
  let stokMinEl = document.getElementById('inMenuStokMin');
  let discEl = document.getElementById('inMenuDiskon');
  let imgEl = document.getElementById('inMenuGambar');
  let tampilSisaEl = document.getElementById('inMenuTampilSisa');

  let n = (nEl ? nEl.value : '').trim();
  let h = toAngka(hEl ? hEl.value : '');
  let caraEl = document.querySelector('input[name="inMenuCaraStok"]:checked');
  let modeUi = caraEl ? String(caraEl.value || '').trim() : '';
  if(modeUi !== 'tidak' && modeUi !== 'porsi' && modeUi !== 'resep'){
    let msgCara = TT('wajib_pilih_cara_stok', 'Pilih cara hitung stok dulu.');
    tampilFeedbackBos('error', msgCara); alert(msgCara); return;
  }
  if(!n){ let msgN = TT('bos_isi_nama_menu','Isi dulu nama menu!'); tampilFeedbackBos('error', msgN); alert(msgN); if(nEl && typeof nEl.focus === 'function') nEl.focus(); return; }
  if(h <= 0){ let msgH = TT('bos_isi_harga_positif','Isi dulu harga jual (> 0)!'); tampilFeedbackBos('error', msgH); alert(msgH); if(hEl && typeof hEl.focus === 'function') hEl.focus(); return; }
  let d = dEl ? dEl.value : '';
  if(!d){ let msgD = TT('bos_buat_dapur_dulu','Buat Dapur dulu!'); tampilFeedbackBos('error', msgD); alert(msgD); return; }
  if(db.menus.some(m => m.id !== menuId && m.n.toLowerCase() === n.toLowerCase())){
    let msgDup = TT('bos_nama_menu_ada_a','Nama menu "') + n + TT('bos_sudah_ada_b','" sudah ada!');
    tampilFeedbackBos('error', msgDup); alert(msgDup); return;
  }
  let mo = modeUi === 'resep' ? 0 : Math.max(0, toAngka(moEl ? moEl.value : ''));
  let kategori = ((katEl ? katEl.value : '').trim() || _lastMenuKategori || 'Makanan').slice(0, 60);

  let resepErrEl = document.getElementById('resepErrorMsg');
  if(resepErrEl){ resepErrEl.textContent = ''; resepErrEl.classList.add('hidden'); }
  let resepPlan = [];
  if(modeUi === 'resep'){
    let validasi = validasiBarisResepForm();
    if(!validasi.ok){
      if(resepErrEl){ resepErrEl.textContent = validasi.error; resepErrEl.classList.remove('hidden'); }
      tampilFeedbackBos('error', validasi.error); alert(validasi.error); return;
    }
    resepPlan = validasi.rows;
  }

  let varianErrEl = document.getElementById('varianErrorMsg');
  if(varianErrEl){ varianErrEl.textContent = ''; varianErrEl.classList.add('hidden'); }
  let validasiVarian = validasiBarisVarianForm();
  if(!validasiVarian.ok){
    if(varianErrEl){ varianErrEl.textContent = validasiVarian.error; varianErrEl.classList.remove('hidden'); }
    tampilFeedbackBos('error', validasiVarian.error); alert(validasiVarian.error); return;
  }
  let varianPlan = validasiVarian.rows;

  let stok = 0;
  if(modeUi === 'porsi'){
    stok = stokEl && stokEl.value !== '' ? parseInt(stokEl.value, 10) : 0;
    if(isNaN(stok) || stok < 0){ let msgSt = TT('bos_stok_awal_invalid','Stok awal tidak valid!'); tampilFeedbackBos('error', msgSt); alert(msgSt); return; }
  }
  let ambMenuVal = null;
  if(modeUi === 'porsi' && stokMinEl && String(stokMinEl.value || '').trim() !== ''){
    let smParsed = Number(stokMinEl.value);
    if(!Number.isFinite(smParsed) || smParsed < 0 || Math.floor(smParsed) !== smParsed){
      let msgAmb = TT('ambang_menu_tidak_valid', 'Batas menipis harus bilangan bulat >= 0.');
      tampilFeedbackBos('error', msgAmb); alert(msgAmb); return;
    }
    ambMenuVal = Math.floor(smParsed);
  }
  let disc = discEl && discEl.value !== '' ? parseInt(discEl.value, 10) : 0;
  if(isNaN(disc) || disc < 0 || disc > 100){ let msgDc = TT('bos_diskon_invalid','Diskon harus 0 - 100%!'); tampilFeedbackBos('error', msgDc); alert(msgDc); return; }
  let imgVal = imgEl ? imgEl.value.trim() : '';
  if(imgVal) setMenuImg(n, imgVal);
  let tampilSisa = (modeUi === 'porsi' && tampilSisaEl && tampilSisaEl.checked) ? 1 : 0;
  let origCara = _menuEditOrigCara || ((l.cara_stok === 'resep' || l.cara_stok === 'tidak') ? l.cara_stok : 'porsi');
  let modeChanged = modeUi !== origCara;

  setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
  tampilFeedbackBos('loading', TT('bos_menyimpan_menu','Menyimpan perubahan menu') + ' "' + n + '"...');
  try{
    if(modeChanged){
      if(modeUi === 'resep'){
        let prep = await siapkanBahanDanPayloadRincian(resepPlan);
        if(!prep.ok){ throw new Error(prep.error); }
        await apiPost('/api/menu/tukar-cara', { kode_warung: KODE, menu_id: menuId, cara_stok_baru: 'resep', rincian: prep.rincianPayload });
      } else if(modeUi === 'porsi'){
        await apiPost('/api/menu/tukar-cara', { kode_warung: KODE, menu_id: menuId, cara_stok_baru: 'porsi', stok_awal: stok });
      } else {
        await apiPost('/api/menu/tukar-cara', { kode_warung: KODE, menu_id: menuId, cara_stok_baru: 'tidak' });
      }
    } else if(modeUi === 'resep'){
      let sr = await simpanBahanDanRincianBaru(menuId, resepPlan);
      if(!sr.ok){ throw new Error(sr.error); }
    }

    // Tidak pernah mengirim ditandai_habis* agar tanda habis manual PAKET-B3 tetap utuh.
    let _dObjEdit = db.dapurs.find(x => x.id === d || x.nama === d);
    let updPayload = { nama: n, harga: bulatHargaPerNegara(h), dapur_id: _dObjEdit ? _dObjEdit.id : '', dapur: _dObjEdit ? _dObjEdit.nama : d, kategori: kategori, diskon: disc, foto_url: imgVal };
    if(modeUi !== 'resep') updPayload.modal = bulatHargaPerNegara(mo);
    if(modeUi === 'porsi'){
      updPayload.tampil_sisa_katalog = tampilSisa;
      updPayload.ambang_menipis = ambMenuVal;
      if(!modeChanged) updPayload.stok = stok;
    }
    await updDoc('menus', menuId, updPayload);

    if(modeUi === 'porsi') setMenuLowThresh(menuId, ambMenuVal);
    if(typeof window.simpanMenuVarianKeServer === 'function'){
      let vMap = window.getMenuVarianMap ? window.getMenuVarianMap(KODE) : {};
      if(varianPlan.length) vMap[menuId] = varianPlan;
      else delete vMap[menuId];
      await window.simpanMenuVarianKeServer(vMap, KODE);
    }
    await tulisLog('EDIT_MENU', l.n + ' -> ' + n + ' harga ' + l.h + ' -> ' + h + ' mode ' + origCara + ' -> ' + modeUi + ' diskon ' + (l.diskon || 0) + '% -> ' + disc + '% dapur ' + l.d + ' -> ' + d, String(l.h), String(h));
    _lastMenuKategori = kategori;
    resetMenuFormKeTambah({ preserveDapur: true, preserveKategori: true });
    if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
    let msg = TT('menu','Menu') + ' "' + n + '" ' + TT('bos_berhasil_diubah','berhasil diperbarui.');
    tampilFeedbackBos('success', msg);
  }catch(e){
    tanganiErrorBos(e, TT('bos_gagal_edit_menu','Gagal edit menu'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function tambahStok(id, btnEl){
let btn = resolveActionBtn(btnEl);
let l = db.menus.find(x => x.id === id);
if(!l){ alert(TT('bos_menu_tidak_ditemukan','Menu tidak ditemukan.')); return; }
let raw = prompt(TT('bos_prompt_tambah_stok_a','Tambah stok ') + l.n + TT('bos_prompt_tambah_stok_b',' sebanyak?'), '20'); if(raw === null) return;
if(!String(raw).trim()){ let m1 = TT('bos_isi_jumlah_stok','Isi dulu jumlah stok!'); tampilFeedbackBos('error', m1); return alert(m1); }
let t = parseInt(raw, 10); if(isNaN(t) || t <= 0){ let m2 = TT('bos_jumlah_stok_positif','Jumlah stok harus lebih dari 0!'); tampilFeedbackBos('error', m2); return alert(m2); }
let baru = (l.stok || 0) + t;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_stok','Menambah stok') + ' "' + l.n + '"...');
try{
await updDoc('menus', id, { stok: baru });
await tulisLog('TAMBAH_STOK', l.n + ' stok ' + l.stok + ' -> ' + baru + ' (+' + t + ')', '', '');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
let msg = TT('stok','Stok') + ' "' + l.n + '" -> ' + baru + '.';
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('bos_gagal_tambah_stok','Gagal tambah stok'), btn);
}finally{
setBtnBusy(btn, false);
}
}
async function editStaf(id, btnEl){
let btn = resolveActionBtn(btnEl);
let s = db.stafs.find(x => x.id === id);
if(!s){ alert(TT('bos_staf_tidak_ditemukan','Staf tidak ditemukan.')); return; }
let pin = prompt(TT('bos_prompt_pin_staf','PIN baru 4 angka untuk') + ' ' + s.n + ' (' + s.p + ')' + (s.p === 'Dapur' ? ' ' + TT('bos_prompt_pin_kosong','(kosongkan jika tidak ganti):') : ':'), '');
if(pin === null) return;
pin = pin.trim();
if(!pin && s.p !== 'Dapur'){ let m1 = TT('bos_isi_pin_staf_4','Isi dulu PIN staf 4 angka!'); tampilFeedbackBos('error', m1); return alert(m1); }
if(pin && !/^\d{4}$/.test(pin)){ let m = TT('pin_wajib_4','PIN 4 angka!'); tampilFeedbackBos('error', m); return alert(m); }
let dapur = s.dapur || '';
if(s.p === 'Dapur'){
dapur = prompt(TT('bos_prompt_dapur_untuk','Dapur untuk') + ' ' + s.n + ':', s.dapur || '');
if(dapur === null) return;
if(!dapur.trim()){ let m2 = TT('bos_pilih_dapur_staf','Isi dulu dapur untuk staf Dapur!'); tampilFeedbackBos('error', m2); return alert(m2); }
dapur = dapur.trim();
}
let patch = { dapur: dapur };
if(pin) patch.pin = pin;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menyimpan','Menyimpan...') + ' "' + s.n + '"');
try{
await updDoc('stafs', id, patch);
await tulisLog('EDIT_STAF', s.n + (pin ? ' PIN diubah' : '') + (dapur ? ', dapur -> ' + dapur : ''), '', '');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
let msg = TT('staf','Staf') + ' "' + s.n + '" ' + TT('bos_berhasil_diubah','berhasil diperbarui.');
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('bos_gagal_tambah_staf','Gagal edit staf'), btn);
}finally{
setBtnBusy(btn, false);
}
}
function getMenuTanpaDapurValid(){
if(typeof db === 'undefined' || !db || !Array.isArray(db.menus) || !Array.isArray(db.dapurs)) return [];
let dapurNames = new Set(db.dapurs.map(d => d.nama));
return db.menus.filter(m => m && !dapurNames.has(m.d));
}
function updateCekOtomatis(){
let warnings = [];
if(!db.dapurs.length) warnings.push('Belum ada Dapur.');
if(!db.menus.length) warnings.push('Belum ada Menu.');
if(!db.mejas.length) warnings.push('Belum ada Meja.');
if(!db.stafs.some(s => s.p === 'Pelayan' || s.p === 'Bos')) warnings.push('Belum ada Pelayan.');
if(!db.stafs.some(s => s.p === 'Kasir' || s.p === 'Bos')) warnings.push('Belum ada Kasir.');
let dapurNames = new Set(db.dapurs.map(d => d.nama));
let orphanMenus = getMenuTanpaDapurValid().map(m => m.n + ' (' + m.d + ')');
if(orphanMenus.length) warnings.push('Menu tanpa dapur valid: ' + orphanMenus.join(', '));
let orphanStaf = db.stafs.filter(s => s.p === 'Dapur' && !dapurNames.has(s.dapur)).map(s => s.n + ' (' + s.dapur + ')');
if(orphanStaf.length) warnings.push('Staf Dapur tanpa dapur valid: ' + orphanStaf.join(', '));
let msg = warnings.length ? warnings.join(' • ') : 'Semua siap dipakai! (' + db.dapurs.length + ' dapur, ' + db.menus.length + ' menu, ' + db.mejas.length + ' meja, ' + db.stafs.length + ' staf)';
let c2 = document.getElementById('cek2'); if(c2) c2.innerText = msg;
renderPanduanSetup();
}
function fmtMaxKuota(n){ return Number(n) >= 999999 ? 'Unlimited' : String(n); }
function hitungInfoMarginMenuBos(x){
  if(!x) return null;
  let isResep = x.cara_stok === 'resep';
  if(isResep && !(x.modal_lengkap === true && x.modal_resep !== null && x.modal_resep !== undefined)){
    return { terpercaya: false, untung: null, marginPct: null, marginTeks: '', status: '' };
  }
  let harga = Number(x.h ?? x.harga) || 0;
  let modal = isResep ? Number(x.modal_resep) : (Number(x.modal) || 0);
  if(!Number.isFinite(harga) || harga <= 0 || !Number.isFinite(modal)){
    return { terpercaya: false, untung: null, marginPct: null, marginTeks: '', status: '' };
  }
  let untung = Math.round((harga - modal) * 100) / 100;
  let marginRaw = ((harga - modal) / harga) * 100;
  let marginRound1 = Math.round(marginRaw * 10) / 10;
  let marginTeks = (Number.isInteger(marginRound1) ? String(marginRound1) : marginRound1.toFixed(1)) + '%';
  let status = '';
  if(modal > harga) status = 'rugi';
  else if(modal === harga) status = 'impas';
  else if(marginRaw < 15) status = 'tipis';
  return { terpercaya: true, untung, marginPct: marginRound1, marginTeks, status };
}
function renderBadgeMarginMenuBos(info){
  if(!info || !info.terpercaya || !info.status) return '';
  if(info.status === 'rugi'){
    return ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('margin_rugi', 'RUGI'))}</span>`;
  }
  if(info.status === 'impas'){
    return ` <span class="tag" style="font-size:10px">${esc(TT('margin_impas', 'IMPAS'))}</span>`;
  }
  if(info.status === 'tipis'){
    return ` <span class="tag status-badge-wait" style="font-size:10px">${esc(TT('margin_tipis', 'TIPIS'))}</span>`;
  }
  return '';
}
function renderRakit(){
if(!document.getElementById('countDapur')) return;
let isTrial = isTierTrial();
let rm99 = isTierRm99();
terapkanVisibilitasBtnLockBos();
document.getElementById('countDapur').innerText = db.dapurs.length + ' / ' + JATAH.maxDapur + ' ' + TT('dapur', 'Dapur');
document.getElementById('countMenu').innerText = db.menus.length + ' / ' + fmtMaxKuota(JATAH.maxMenu) + ' ' + TT('menu', 'Menu');
document.getElementById('countMeja').innerText = db.mejas.length + ' / ' + fmtMaxKuota(JATAH.maxMeja) + ' ' + TT('meja', 'Meja');
document.getElementById('countStaf').innerText = db.stafs.length + ' ' + TT('staf', 'Staf');
let jD = document.getElementById('infoJatahDapur'); if(jD) jD.innerHTML = TT('bos_kuota_lbl', 'Kuota') + ': ' + db.dapurs.length + '/' + JATAH.maxDapur + ' ' + esc(TT('dapur', 'Dapur')) + '. ' + (!isTrial && db.dapurs.length >= JATAH.maxDapur ? '<button class="btn-ghost" onclick="beliTambah(\'dapur\')">🔒 ' + esc(TT('beli_tambah_dapur', 'Tambah Kuota Dapur')) + '</button>' : '');
let jS = document.getElementById('infoJatahStaf');
let sembunyiPelayanBos = (typeof terapkanVisibilitasPelayanStafBos === 'function') ? terapkanVisibilitasPelayanStafBos() : false;
if(jS){ let p = db.stafs.filter(s => s.p === 'Pelayan').length, k = db.stafs.filter(s => s.p === 'Kasir').length, d = db.stafs.filter(s => s.p === 'Dapur').length; let parts = []; if(!sembunyiPelayanBos){ parts.push(esc(TT('pelayan', 'Pelayan')) + ' ' + p + '/' + JATAH.maxPelayan + ' ' + (!isTrial && p >= JATAH.maxPelayan ? '<button class="btn-ghost" onclick="beliTambah(\'pelayan\')">🔒 ' + esc(TT('beli_tambah_pelayan', 'Tambah Kuota Pelayan')) + '</button>' : '')); } parts.push(esc(TT('kasir', 'Kasir')) + ' ' + k + '/' + JATAH.maxKasir + ' ' + (!isTrial && k >= JATAH.maxKasir ? '<button class="btn-ghost" onclick="beliTambah(\'kasir\')">🔒 ' + esc(TT('beli_tambah_kasir', 'Tambah Kuota Kasir')) + '</button>' : '')); parts.push(esc(TT('dapur', 'Dapur')) + ' ' + d + '/' + JATAH.maxStafDapur); jS.innerHTML = TT('bos_kuota_lbl', 'Kuota') + ': ' + parts.join(' • '); }
let jM = document.getElementById('infoJatahMeja'); if(jM) jM.innerHTML = TT('bos_kuota_lbl', 'Kuota') + ': ' + db.mejas.length + '/' + fmtMaxKuota(JATAH.maxMeja) + ' ' + esc(TT('meja', 'Meja')) + '. ' + (!isTrial && db.mejas.length >= JATAH.maxMeja ? '<button class="btn-ghost" onclick="beliTambah(\'meja\')">🔒 ' + esc(TT('beli_tambah_meja', 'Tambah Kuota Meja')) + '</button>' : '');
document.getElementById('listDapur').innerHTML = db.dapurs.length ? db.dapurs.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('dapurs','${x.id}',this)">${TT('hapus','Hapus')}</button></div>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_dapur_rakit', 'Belum ada dapur. Isi nama dapur di atas untuk menambah dapur pertama.')) + '</div>';
document.getElementById('listMenu').innerHTML = db.menus.length ? db.menus.map(x => {
let vars = typeof window.getMenuVarianList === 'function' ? window.getMenuVarianList(x.id, KODE) : [];
let varInfo = vars.length ? `<br><small class="muted">🏷️ ${esc(vars.map(v => v.nama + (v.tambah > 0 ? ' (+' + FM(v.tambah) + ')' : '')).join(', '))}</small>` : '';
let isResep = x.cara_stok === 'resep';
let isNoTrack = x.cara_stok === 'tidak';
let resepSemuaKosong = isResep && x.dari_bahan && (x.cukup_porsi === null || x.cukup_porsi === undefined);
let lowThresh = getMenuLowThresh(x.id);
let caraLbl = isResep ? TT('cara_stok_resep', 'Hitung bahan') : (isNoTrack ? TT('cara_stok_tidak', 'Tidak dihitung') : TT('cara_stok_porsi', 'Hitung porsi'));
let habisBadge = x.ditandai_habis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : '';
let berbagiBadge = isResep && x.berbagi ? ` <span class="tag" style="font-size:10px">${esc(TT('berbagi', 'Berbagi'))}</span>` : '';
let pembatasInfo = isResep && Array.isArray(x.pembatas) && x.pembatas.length ? ` • ${esc(TT('menu_pembatas_label', 'Pembatas'))}: <b>${esc(x.pembatas.join(', '))}</b>` : '';
let stokQtyTampil = isResep && x.cukup_porsi !== null && x.cukup_porsi !== undefined ? x.cukup_porsi : x.stok;
let stokInfo = isNoTrack
  ? `<span class="text-success">${esc(TT('cara_stok_tidak_desc', 'Selalu bisa dipesan'))}</span>`
  : (isResep
    ? (resepSemuaKosong
      ? `<span class="muted">${esc(TT('bahan_stok_modal_saja', 'Modal saja'))}</span>`
      : `${esc(TT('cukup_porsi', 'Cukup'))}: <b class="${stokQtyTampil <= 5 ? 'text-danger' : 'text-success'}">${stokQtyTampil}</b>${stokQtyTampil <= 0 ? ' ' + TT('stok_habis','HABIS') : stokQtyTampil <= 5 ? ' ' + TT('stok_mau_habis','MAU HABIS') : ''}${pembatasInfo}`)
    : `${TT('stok','Stok')}: <b class="${x.stok <= lowThresh ? 'text-danger' : 'text-success'}">${x.stok}</b>${x.stok <= 0 ? ' ' + TT('stok_habis','HABIS') : x.stok <= lowThresh ? ' ' + TT('stok_mau_habis','MAU HABIS') : ''}`);
let switchSisa = (!isResep && !isNoTrack)
  ? `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;margin:4px 0 0;cursor:pointer"><input type="checkbox" style="width:auto;margin:0"${Number(x.tampil_sisa_katalog) === 1 ? ' checked' : ''} onchange="toggleTampilSisaKatalog('${esc(x.id)}',this.checked,this)"><span>${esc(TT('tampilkan_sisa_katalog','Tampilkan sisa di Menu Digital'))}</span></label>`
  : '';
let btnHabis = `<button class="${x.ditandai_habis ? 'btn-primary' : 'btn-danger'}" onclick="toggleMenuHabisBos('${x.id}',${x.ditandai_habis ? 'false' : 'true'},this)">${esc(x.ditandai_habis ? TT('buka_lagi', 'Buka lagi') : TT('tandai_habis', 'Tandai habis'))}</button>`;
let btnTukar = `<button class="btn-ghost" onclick="bukaModalTukarCara('${esc(x.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>`;
let modalInfoHtml = '';
if(isResep){
  if(x.modal_lengkap === true && x.modal_resep !== null && x.modal_resep !== undefined){
    modalInfoHtml = `${esc(TT('modal_resep_label', 'Modal (resep)'))} <b>${FM(x.modal_resep)}</b>`;
  } else if(x.modal_belum_ada_resep){
    modalInfoHtml = `<span class="text-danger"><b>${esc(TT('modal_belum_ada_resep', 'Modal: belum ada resep'))}</b></span>`;
  } else {
    let kurangTxt = Array.isArray(x.modal_bahan_kurang) && x.modal_bahan_kurang.length ? ' (' + x.modal_bahan_kurang.join(', ') + ')' : '';
    modalInfoHtml = `<span class="text-danger" title="${esc(TT('harga_bahan_belum_lengkap', 'harga bahan belum lengkap') + kurangTxt)}"><b>⚠ ${esc(TT('harga_bahan_belum_lengkap', 'harga bahan belum lengkap'))}${esc(kurangTxt)}</b></span>`;
  }
} else {
  modalInfoHtml = `${TT('modal','Modal')} ${FM(x.modal || 0)}`;
}
let marginInfo = hitungInfoMarginMenuBos(x);
let marginBadge = renderBadgeMarginMenuBos(marginInfo);
let marginLineHtml = '';
if(marginInfo && marginInfo.terpercaya){
  let uCls = marginInfo.status === 'rugi' ? 'text-danger' : (marginInfo.status === 'impas' ? 'muted' : (marginInfo.status === 'tipis' ? '' : 'text-success'));
  let uStyle = marginInfo.status === 'tipis' ? ' style="color:var(--warn,#b45309)"' : '';
  marginLineHtml = ` • <span class="${uCls}"${uStyle}>${esc(TT('untung_per_porsi', 'Untung'))} <b>${FM(marginInfo.untung)}</b> (${esc(marginInfo.marginTeks)})</span>`;
}
let btnTambahStokHtml = (!isResep && !isNoTrack) ? `<button class="btn-primary" onclick="tambahStok('${x.id}',this)">${TT('tambah_stok','+Stok')}</button>` : '';
return `<div class="item"><div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 200px"><img src="${esc(getMenuImg(x.n))}" alt="${esc(x.n)}" style="width:42px;height:42px;flex-shrink:0;border-radius:8px;object-fit:cover;border:1px solid #e8e2d9" onerror="this.onerror=null;this.src='${esc(defaultMenuSvg(x.n))}'"><div style="min-width:0;flex:1"><b>${esc(x.n)} ${isMenuContoh(x) ? '<span class="tag" style="font-size:10px">' + esc(TT('menu_contoh_badge','Contoh')) + '</span> ' : ''}${x.diskon > 0 ? '<span class="text-danger">- ' + x.diskon + '%</span>' : ''}${marginBadge}${habisBadge}${berbagiBadge}</b><br><small>${FM(x.h)} • ${modalInfoHtml}${marginLineHtml} • ${esc(x.d)} • ${esc(caraLbl)} • ${stokInfo}</small>${switchSisa ? '<br>' + switchSisa : ''}${varInfo}</div></div><div class="aksi">${btnHabis}${btnTukar}${btnTambahStokHtml}<button class="btn-ghost" onclick="editMenu('${x.id}',this)">${TT('edit','Edit')}</button><button class="btn-ghost" onclick="duplikatMenu('${x.id}',this)">${esc(TT('duplikat_btn','Duplikat'))}</button><button class="btn-ghost" onclick="hapus('menus','${x.id}',this)">${TT('hapus','Hapus')}</button></div></div>`;
}).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_menu_rakit', 'Belum ada menu. Isi nama menu di atas untuk menambah menu pertama.')) + '</div>';
document.getElementById('listMeja').innerHTML = db.mejas.length ? db.mejas.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('mejas','${x.id}',this)">${TT('hapus','Hapus')}</button></div>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_meja_rakit', 'Belum ada meja. Isi nama meja di atas untuk menambah meja pertama.')) + '</div>';
document.getElementById('listStaf').innerHTML = db.stafs.length ? db.stafs.map(x => `<div class="item"><div><b>${esc(x.n)}</b><br><small>${esc(x.p)} ${x.dapur ? '• ' + esc(x.dapur) : ''} • PIN: <b>${(x.hasPin || x.pin) ? '••••' : '-'}</b>${Number(x.komisiPersen) > 0 ? ' • Komisi: <b>' + esc(Number(x.komisiPersen)) + '%</b>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="editStaf('${x.id}',this)">${TT('edit_pin_dapur','Edit PIN/Dapur')}</button><button class="btn-ghost" onclick="hapus('stafs','${x.id}',this)">${TT('hapus','Hapus')}</button></div></div>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_staf_rakit', 'Belum ada staf. Isi nama staf dan PIN di atas untuk menambah staf pertama.')) + '</div>';
let selDapurEl = document.getElementById('inMenuDapur');
let prevDapurVal = selDapurEl ? selDapurEl.value : '';
if(selDapurEl){
  selDapurEl.innerHTML = db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') || '<option value="">' + esc(TT('bos_buat_dapur_dulu', 'Buat Dapur dulu!')) + '</option>';
  if(prevDapurVal && db.dapurs.some(d => d.nama === prevDapurVal)) selDapurEl.value = prevDapurVal;
  else if(db.dapurs.length) selDapurEl.value = db.dapurs[0].nama;
}
let katInputEl = document.getElementById('inMenuKategori');
if(katInputEl && !katInputEl.value.trim()) katInputEl.value = _lastMenuKategori || 'Makanan';
syncTombolMenuContoh();
bindMenuFormPreviewListeners();
renderBarisVarianForm();
syncMenuFormModeUI();
onChangeCaraStokMenu();
toggleDapurStaf(); updateCekOtomatis();
}
function getDeviceId(){
  try{
    let id = localStorage.getItem('km_device_id') || '';
    if(!id){
      id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('km_device_id', id);
    }
    return id;
  }catch(e){
    return 'dev_' + Date.now().toString(36);
  }
}
function baseUrl(){ return location.origin + location.pathname.substring(0, location.pathname.lastIndexOf('/') + 1); }
function qrItems(){
let items = [];
let devParam = '&device=' + encodeURIComponent(getDeviceId());
db.dapurs.forEach(d => { items.push({ judul: d.nama, sub: 'DAPUR • ' + d.nama, url: baseUrl() + 'dapur.html?kode=' + encodeURIComponent(KODE) + '&dapur=' + encodeURIComponent(d.nama) + '&lock=1' + devParam }); });
items.push({ judul: 'KASIR', sub: 'KASIR • ' + KODE, url: baseUrl() + 'kasir.html?kode=' + encodeURIComponent(KODE) + '&lock=1' + devParam });
if(typeof TAMPILKAN_PELAYAN_STATE === 'undefined' || TAMPILKAN_PELAYAN_STATE.tampilkan_pelayan !== false){
  items.push({ judul: 'PELAYAN', sub: 'PELAYAN • ' + KODE, url: baseUrl() + 'pelayan.html?kode=' + encodeURIComponent(KODE) + '&lock=1' + devParam });
}
return items;
}
let _layarTvTokenBos = '';
let _layarTvLoadPromiseBos = null;
function buildLayarTvUrlBos(token){
  if(!KODE || !token) return '';
  return baseUrl() + 'status.html?kode=' + encodeURIComponent(KODE) + '&token=' + encodeURIComponent(token);
}
function _layarTvErrMsgBos(){
  return TT('bos_tv_err_buat', 'Tautan TV belum bisa dibuat, coba lagi.');
}
function _isRawHttpErrBos(msg){
  let s = String(msg || '').trim();
  if(!s) return true;
  return /^HTTP\s*\d{3}\b/i.test(s) || /no such column|SQLITE_|D1_ERROR|internal server|failed to fetch|networkerror/i.test(s);
}
async function muatTautanLayarTvBos(){
  if(!KODE) return '';
  if(_layarTvLoadPromiseBos) return _layarTvLoadPromiseBos;
  _layarTvLoadPromiseBos = (async function(){
    let inputEl = document.getElementById('layarTvUrlInput');
    let openEl = document.getElementById('btnBukaLayarTv');
    let infoEl = document.getElementById('layarTvInfo');
    let noteEl = document.getElementById('layarTvMigrasiNote');
    try{
      let res = await apiPost('/api/layar-token-get', { kode_warung: KODE });
      if(!res || !res.ok || !res.layar_token){
        if(infoEl) infoEl.textContent = _layarTvErrMsgBos();
        return '';
      }
      _layarTvTokenBos = String(res.layar_token).trim();
      let tvUrl = buildLayarTvUrlBos(_layarTvTokenBos);
      if(inputEl) inputEl.value = tvUrl;
      if(openEl) openEl.setAttribute('href', tvUrl);
      if(noteEl) noteEl.textContent = TT('bos_tv_old_notice', 'Tautan TV lama sudah tidak berlaku, silakan salin tautan baru ini.');
      if(infoEl) infoEl.textContent = '';
      if(res.newly_created){
        tampilFeedbackBos('info', TT('bos_tv_old_notice', 'Tautan TV lama sudah tidak berlaku, silakan salin tautan baru ini.'));
      }
      return tvUrl;
    }catch(e){
      let rawMsg = (e && e.message) ? String(e.message) : '';
      let st = Number(e && e.status) || 0;
      if(infoEl) infoEl.textContent = (st >= 500 || _isRawHttpErrBos(rawMsg)) ? _layarTvErrMsgBos() : rawMsg;
      return '';
    }finally{
      _layarTvLoadPromiseBos = null;
    }
  })();
  return _layarTvLoadPromiseBos;
}
async function salinTautanLayarTvBos(){
  let infoEl = document.getElementById('layarTvInfo');
  let tvUrl = _layarTvTokenBos ? buildLayarTvUrlBos(_layarTvTokenBos) : await muatTautanLayarTvBos();
  if(!tvUrl){
    if(infoEl) infoEl.textContent = _layarTvErrMsgBos();
    tampilFeedbackBos('error', _layarTvErrMsgBos());
    return;
  }
  let inputEl = document.getElementById('layarTvUrlInput');
  let okMsg = TT('bos_tv_copied_msg', 'Tautan TV baru berhasil disalin.');
  try{
    if(navigator.clipboard && typeof navigator.clipboard.writeText === 'function'){
      await navigator.clipboard.writeText(tvUrl);
    }else if(inputEl){
      inputEl.select();
      document.execCommand('copy');
    }
    if(infoEl) infoEl.textContent = okMsg;
    tampilFeedbackBos('success', okMsg);
  }catch(_){
    if(inputEl) inputEl.select();
    if(infoEl) infoEl.textContent = okMsg;
  }
}
function bukaTautanLayarTvBos(ev){
  if(_layarTvTokenBos){
    let urlReady = buildLayarTvUrlBos(_layarTvTokenBos);
    let openEl = document.getElementById('btnBukaLayarTv');
    if(openEl && urlReady) openEl.setAttribute('href', urlReady);
    return true;
  }
  if(ev && typeof ev.preventDefault === 'function') ev.preventDefault();
  muatTautanLayarTvBos().then(function(tvUrl){
    if(tvUrl){
      window.open(tvUrl, '_blank', 'noopener,noreferrer');
    }else{
      let infoEl = document.getElementById('layarTvInfo');
      if(infoEl) infoEl.textContent = _layarTvErrMsgBos();
      tampilFeedbackBos('error', _layarTvErrMsgBos());
    }
  });
  return false;
}
window.bukaTautanLayarTvBos = bukaTautanLayarTvBos;
function toggleCaraPasangBos(panelId, btnEl){
  let panel = document.getElementById(panelId);
  if(!panel) return;
  let willShow = panel.hasAttribute('hidden');
  if(willShow){
    panel.removeAttribute('hidden');
  }else{
    panel.setAttribute('hidden', '');
  }
  if(btnEl && typeof btnEl.setAttribute === 'function'){
    btnEl.setAttribute('aria-expanded', willShow ? 'true' : 'false');
  }
}
window.toggleCaraPasangBos = toggleCaraPasangBos;
function muatStatusLayarPelangganBos(){
  let statusEl = document.getElementById('layarPelangganStatusBos');
  let btnTambah = document.getElementById('btnTambahLayarPelangganBos');
  let aktif = Boolean(typeof LISENSI !== 'undefined' && LISENSI && LISENSI.customer_display_aktif);
  if(statusEl){
    let key = aktif ? 'bos_cd_status_aktif' : 'bos_cd_status_belum';
    statusEl.setAttribute('data-i18n', key);
    statusEl.textContent = TT(key, aktif ? 'Status: Aktif' : 'Status: Belum aktif');
    statusEl.style.color = aktif ? '#047857' : '#b45309';
  }
  if(btnTambah){
    let url = 'tambahan.html?' + (KODE ? ('kode=' + encodeURIComponent(KODE) + '&') : '') + 'addon=customer_display';
    btnTambah.setAttribute('href', url);
    btnTambah.style.display = aktif ? 'none' : 'inline-flex';
  }
}
window.muatStatusLayarPelangganBos = muatStatusLayarPelangganBos;
var _qrLibPromiseBos = null;
function loadQrCodeLibBos(){
  if(typeof QRCode !== 'undefined') return Promise.resolve(true);
  if(_qrLibPromiseBos) return _qrLibPromiseBos;
  _qrLibPromiseBos = new Promise(function(resolve, reject){
    let s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.async = true;
    let done = false;
    let timer = setTimeout(function(){
      if(done) return;
      done = true;
      _qrLibPromiseBos = null;
      reject(new Error('QR timeout'));
    }, 8000);
    s.onload = function(){
      if(done) return;
      done = true;
      clearTimeout(timer);
      if(typeof QRCode !== 'undefined') resolve(true);
      else { _qrLibPromiseBos = null; reject(new Error('QR unavailable')); }
    };
    s.onerror = function(){
      if(done) return;
      done = true;
      clearTimeout(timer);
      _qrLibPromiseBos = null;
      reject(new Error('QR load failed'));
    };
    document.head.appendChild(s);
  });
  return _qrLibPromiseBos;
}
let _lastRenderedQrItemsBos = null;
function renderQR(){
let el = document.getElementById('qrList'); if(!el) return; let items = qrItems();
_lastRenderedQrItemsBos = items.slice();
el.innerHTML = items.map((it, i) => `<div class="qr-card" id="qrCard${i}"><h3 style="margin:0">${esc(it.judul)}</h3><p class="muted" style="margin:4px 0">${esc(it.sub)}<br><small>${esc(KODE)}</small></p><div class="qr-box" id="qrBox${i}"><span class="muted" style="font-size:11px">${esc(TT('memuat_qr','Memuat QR...'))}</span></div><p class="muted" style="font-size:11px;word-break:break-all">${esc(it.url)}</p><button class="btn-primary no-print" onclick="printSatuQR(${i})">${TT('print_ini','Print Ini')}</button></div>`).join('');
let drawAll = function(){
  items.forEach((it, i) => {
    let box = document.getElementById('qrBox' + i);
    if(box){
      box.innerHTML = '';
      if(typeof QRCode !== 'undefined') new QRCode(box, { text: it.url, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M });
    }
  });
};
let showQrErr = function(){
  items.forEach((_, i) => {
    let box = document.getElementById('qrBox' + i);
    if(!box) return;
    box.innerHTML = '';
    let wrap = document.createElement('div');
    wrap.style.cssText = 'font-size:11.5px;color:#b91c1c;line-height:1.35;text-align:center;padding:6px';
    wrap.textContent = TT('qr_gagal_muat','Gagal memuat pembuat QR. Periksa koneksi internet.');
    let btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost no-print';
    btn.style.cssText = 'margin-top:6px;min-height:30px;padding:4px 10px;font-size:11.5px';
    btn.textContent = TT('coba_lagi','Coba Lagi');
    btn.onclick = function(){ renderQR(); };
    wrap.appendChild(document.createElement('br'));
    wrap.appendChild(btn);
    box.appendChild(wrap);
  });
};
if(typeof QRCode !== 'undefined'){
  drawAll();
}else{
  loadQrCodeLibBos().then(drawAll).catch(showQrErr);
}
updateCekOtomatis();
}
function getQrSrc(i){
  let canvas = document.querySelector('#qrBox' + i + ' canvas');
  if(canvas && typeof canvas.toDataURL === 'function'){
    try{
      let dataUrl = canvas.toDataURL('image/png');
      if(dataUrl && dataUrl.indexOf('data:image/') === 0) return dataUrl;
    }catch(_){}
  }
  let img = document.querySelector('#qrBox' + i + ' img');
  if(img){
    let rawAttr = img.getAttribute('src') || '';
    if(rawAttr && rawAttr.indexOf('data:image/') === 0) return rawAttr;
  }
  return '';
}
function _printQrWindowBos(title, bodyHtml){
  let w = window.open('', '_blank');
  if(!w) return tampilFeedbackBos('error', TT('bos_popup_diblokir','Popup diblokir browser. Izinkan popup untuk mencetak QR.'));
  w.document.write('<html><head><title>' + esc(title) + '</title></head><body style="text-align:center;font-family:sans-serif">' + bodyHtml + '</body></html>');
  w.document.close();
  let printed = false;
  let triggerPrint = function(){
    if(printed) return;
    printed = true;
    try{ w.focus(); w.print(); }catch(_){}
  };
  let imgs = w.document.querySelectorAll('img');
  if(imgs && imgs.length){
    let pending = 0;
    for(let k = 0; k < imgs.length; k++){
      if(!imgs[k].complete){
        pending++;
        imgs[k].addEventListener('load', function(){ pending--; if(pending <= 0) triggerPrint(); });
        imgs[k].addEventListener('error', function(){ pending--; if(pending <= 0) triggerPrint(); });
      }
    }
    if(pending === 0) setTimeout(triggerPrint, 150);
    else setTimeout(triggerPrint, 800);
  }else{
    setTimeout(triggerPrint, 300);
  }
}
function printSatuQR(i){
  let list = (Array.isArray(_lastRenderedQrItemsBos) && _lastRenderedQrItemsBos.length) ? _lastRenderedQrItemsBos : qrItems();
  let it = list[i]; if(!it) return; let src = getQrSrc(i);
  if(!src) return tampilFeedbackBos('error', TT('qr_belum_siap','QR belum siap dimuat. Pastikan koneksi internet aktif lalu tekan Coba Lagi.'));
  _printQrWindowBos(it.judul, '<h1>' + esc(it.judul) + '</h1><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + escAttr(src) + '" style="width:300px;height:300px"><p>Scan untuk buka ' + esc(it.judul) + '</p>');
}
function printSemuaQR(){
  let items = (Array.isArray(_lastRenderedQrItemsBos) && _lastRenderedQrItemsBos.length) ? _lastRenderedQrItemsBos : qrItems();
  let srcs = items.map((_, i) => getQrSrc(i));
  if(!srcs.some(Boolean)) return tampilFeedbackBos('error', TT('qr_belum_siap','QR belum siap dimuat. Pastikan koneksi internet aktif lalu tekan Coba Lagi.'));
  let html = items.map((it, i) => { let src = srcs[i]; if(!src) return ''; return '<div style="display:inline-block;width:45%;border:2px dashed #999;margin:10px;padding:14px;text-align:center"><h2>' + esc(it.judul) + '</h2><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + escAttr(src) + '" style="width:220px;height:220px"><p>Scan untuk buka ' + esc(it.judul) + '</p></div>'; }).join('');
  _printQrWindowBos('QR ' + KODE, html);
}
function renderRingkasanAtasBos(hargaMap){
  let elOmzet = document.getElementById('ringkasanOmzetHariIni');
  if(!elOmzet) return;
  let elDelta = document.getElementById('ringkasanOmzetDelta');
  let elTrx = document.getElementById('ringkasanTransaksiHariIni');
  let elTrxSub = document.getElementById('ringkasanTransaksiSub');
  let elTop = document.getElementById('ringkasanMenuTerlaris');
  let elTopSub = document.getElementById('ringkasanMenuTerlarisSub');
  let elStok = document.getElementById('ringkasanStokMauHabis');
  let elStokSub = document.getElementById('ringkasanStokSub');

  let hariIniAsli = tanggalJakartaHariIni(0);
  let kemarinAsli = tanggalJakartaHariIni(-1);
  let omzetHariIni = 0, omzetKemarin = 0, trxHariIni = 0;
  let menuQty = {};

  (db.orders || []).forEach(o => {
    if(!o || o.status !== 'selesai') return;
    let tgl = tanggalJakarta(o.created);
    if(tgl !== hariIniAsli && tgl !== kemarinAsli) return;
    let qty = Number(o.qty) || 1;
    let total = Number(o.total) > 0 ? Number(o.total) : ((hargaMap && hargaMap[o.menu]) || 0) * qty;
    if(tgl === hariIniAsli){
      omzetHariIni += total;
      trxHariIni++;
      if(o.menu) menuQty[o.menu] = (menuQty[o.menu] || 0) + qty;
    }else if(tgl === kemarinAsli){
      omzetKemarin += total;
    }
  });

  elOmzet.textContent = FM(omzetHariIni);
  if(elDelta){
    elDelta.className = 'bos-ringkasan-sub mono';
    if(omzetKemarin > 0){
      let pct = Math.round(((omzetHariIni - omzetKemarin) / omzetKemarin) * 1000) / 10;
      let sign = pct > 0 ? '+' : '';
      let arrow = pct > 0 ? '▲ ' : (pct < 0 ? '▼ ' : '');
      elDelta.textContent = arrow + sign + pct + '% ' + TT('ringkasan_vs_kemarin', 'vs kemarin');
      elDelta.classList.add(pct > 0 ? 'text-success' : (pct < 0 ? 'text-danger' : 'muted'));
    }else if(omzetHariIni > 0){
      elDelta.textContent = '▲ ' + TT('ringkasan_kemarin_nol', 'Kemarin 0');
      elDelta.classList.add('text-success');
    }else{
      elDelta.textContent = '0% ' + TT('ringkasan_vs_kemarin', 'vs kemarin');
      elDelta.classList.add('muted');
    }
  }

  if(elTrx) elTrx.textContent = String(trxHariIni);
  if(elTrxSub){
    elTrxSub.textContent = trxHariIni > 0
      ? TT('ringkasan_pesanan_selesai', 'pesanan selesai')
      : TT('ringkasan_belum_transaksi', 'Belum ada transaksi hari ini');
  }

  let topMenu = Object.entries(menuQty).sort((a, b) => b[1] - a[1])[0];
  if(elTop) elTop.textContent = topMenu ? topMenu[0] : '-';
  if(elTopSub){
    elTopSub.textContent = topMenu
      ? (topMenu[1] + ' ' + TT('ringkasan_terjual', 'terjual'))
      : TT('ringkasan_belum_transaksi', 'Belum ada transaksi hari ini');
  }

  let stokMauHabis = (db.menus || []).filter(m => {
    if(!m || m.stok === null || m.stok === undefined || m.stok === '' || String(m.stok).trim() === '') return false;
    let s = Number(m.stok);
    return Number.isFinite(s) && s <= 5;
  }).length;
  if(elStok){
    elStok.textContent = String(stokMauHabis);
    elStok.className = 'mono ' + (stokMauHabis > 0 ? 'text-danger' : 'text-success');
  }
  if(elStokSub){
    elStokSub.className = 'bos-ringkasan-sub ' + (stokMauHabis > 0 ? 'text-danger' : 'text-success');
    elStokSub.textContent = stokMauHabis > 0
      ? TT('ringkasan_menu_perlu_isi', 'menu perlu diisi (≤5)')
      : TT('ringkasan_stok_aman', 'Stok aman');
  }
  renderPerluTindakanBos();
}
function bukaPesananMenungguBos(){
  if(typeof window.bukaTempatKhususBos === 'function') window.bukaTempatKhususBos('laporan');
  else if(typeof window.pilihDashTabBos === 'function') window.pilihDashTabBos('laporan');
  let target = document.getElementById('orderBelumList');
  if(target && typeof target.scrollIntoView === 'function'){
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
function renderPerluTindakanBos(belumOverride){
  let box = document.getElementById('bosPerluTindakan');
  let list = document.getElementById('bosPerluTindakanList');
  if(!box || !list) return;
  let items = [];
  let belumEl = document.getElementById('orderBelum');
  let belumCount = (typeof belumOverride === 'number' && Number.isFinite(belumOverride))
    ? belumOverride
    : (Number(String((belumEl && belumEl.innerText) || '0').trim()) || 0);
  if(belumCount > 0){
    items.push('<button type="button" class="btn-ghost bos-tindakan-btn" onclick="bukaPesananMenungguBos()"><span>Pesanan menunggu</span><b class="mono text-danger">' + belumCount + '</b></button>');
  }
  let stokEl = document.getElementById('ringkasanStokMauHabis');
  let stokCount = Number(String((stokEl && (stokEl.textContent || stokEl.innerText)) || '0').trim()) || 0;
  if(stokCount > 0){
    items.push('<button type="button" class="btn-ghost bos-tindakan-btn" onclick="gantiTabBos(\'stok\')"><span>Stok habis / menipis</span><b class="mono text-danger">' + stokCount + '</b></button>');
  }
  let htgWrap = document.getElementById('dashHtgLewatWrap');
  let htgEl = document.getElementById('dashHtgLewat');
  let htgHidden = !htgWrap || (htgWrap.classList && htgWrap.classList.contains('hidden'));
  let htgText = String((htgEl && (htgEl.innerText || htgEl.textContent)) || '').trim();
  if(!htgHidden && htgText && htgText !== '0'){
    items.push('<button type="button" class="btn-ghost bos-tindakan-btn" onclick="if(typeof bukaRuangHutangBos===\'function\')bukaRuangHutangBos()"><span>Hutang lewat jatuh tempo</span><b class="mono text-danger">' + esc(htgText) + '</b></button>');
  }
  let orphanMenus = typeof getMenuTanpaDapurValid === 'function' ? getMenuTanpaDapurValid() : [];
  if(orphanMenus.length > 0){
    let orphanNames = orphanMenus.map(m => (m.n || '-') + ' (' + (m.d || '-') + ')').join(', ');
    items.push('<button type="button" class="btn-ghost bos-tindakan-btn" title="' + esc(orphanNames) + '" onclick="gantiTabBos(\'rakit\')"><span>' + esc(TT('bos_tindakan_menu_tanpa_dapur', 'Menu tanpa stasiun dapur')) + '</span><b class="mono text-danger">' + orphanMenus.length + '</b></button>');
  }
  if(!items.length){
    box.hidden = true;
    list.innerHTML = '';
    return;
  }
  list.innerHTML = items.join('');
  box.hidden = false;
}
window.renderPerluTindakanBos = renderPerluTindakanBos;
window.bukaPesananMenungguBos = bukaPesananMenungguBos;
function hitungLaporanBatalBos(list){
  let perAlasanMap = {};
  let perStafMap = {};
  let totalJumlah = 0;
  let totalNominal = 0;
  (Array.isArray(list) ? list : []).forEach(o => {
    if(!o) return;
    let nominal = Math.round((Number(o.total) || 0) * 100) / 100;
    let alasan = String(o.sebab || '').trim() || TT('alasan_tidak_tercatat', 'Tidak tercatat');
    let staf = String(o.dibatalkan_oleh || '').trim() || TT('staf_tidak_tercatat', 'Tidak tercatat');
    totalJumlah += 1;
    totalNominal = Math.round((totalNominal + nominal) * 100) / 100;
    if(!perAlasanMap[alasan]) perAlasanMap[alasan] = { label: alasan, jumlah: 0, nominal: 0 };
    perAlasanMap[alasan].jumlah += 1;
    perAlasanMap[alasan].nominal = Math.round((perAlasanMap[alasan].nominal + nominal) * 100) / 100;
    if(!perStafMap[staf]) perStafMap[staf] = { label: staf, jumlah: 0, nominal: 0 };
    perStafMap[staf].jumlah += 1;
    perStafMap[staf].nominal = Math.round((perStafMap[staf].nominal + nominal) * 100) / 100;
  });
  let sortFn = (a, b) => (b.jumlah - a.jumlah) || (b.nominal - a.nominal) || a.label.localeCompare(b.label);
  return {
    totalJumlah: totalJumlah,
    totalNominal: totalNominal,
    perAlasan: Object.values(perAlasanMap).sort(sortFn),
    perStaf: Object.values(perStafMap).sort(sortFn),
  };
}
function _normCurrencySimVarian(rawCur, kodeFallback){
  let s = String(rawCur || '').trim().toUpperCase();
  if(!s){
    try{
      if(typeof window.getMataUangSimbol === 'function') s = String(window.getMataUangSimbol(kodeFallback || KODE) || '').trim().toUpperCase();
    }catch(_){}
  }
  if(!s){
    try{
      let loc = typeof window.localeNegaraWarung === 'function' ? window.localeNegaraWarung(kodeFallback || KODE) : '';
      s = loc === 'id-ID' ? 'RP' : 'RM';
    }catch(_){ s = 'RM'; }
  }
  if(s === 'IDR' || s === 'RP' || s === 'RUPIAH') return 'Rp';
  if(s === 'MYR' || s === 'RM' || s === 'RINGGIT') return 'RM';
  return s;
}
function _fmtUangVarian(nominal, curSim){
  let n = Math.round((Number(nominal) || 0) * 100) / 100;
  let sim = _normCurrencySimVarian(curSim);
  if(sim === 'Rp'){
    try{ return 'Rp ' + Math.round(n).toLocaleString('id-ID'); }catch(_){ return 'Rp ' + Math.round(n); }
  }
  let hasFrac = Math.abs(n - Math.round(n)) > 0.001;
  try{
    return sim + ' ' + n.toLocaleString('en-MY', { minimumFractionDigits: hasFrac ? 2 : 0, maximumFractionDigits: 2 });
  }catch(_){
    return sim + ' ' + (hasFrac ? n.toFixed(2) : Math.round(n));
  }
}
function formatRingkasanUangTerpisahVarian(totalsByCurrency){
  if(!totalsByCurrency || typeof totalsByCurrency !== 'object') return '-';
  let keys = Object.keys(totalsByCurrency).filter(k => totalsByCurrency[k]);
  if(!keys.length) return '-';
  keys.sort((a, b) => (a === 'Rp' ? -1 : (b === 'Rp' ? 1 : a.localeCompare(b))));
  return keys.map(k => _fmtUangVarian(totalsByCurrency[k].omzet, k)).join(' | ');
}
function hitungLaporanVarianBerbayarBos(ordersList, opts){
  let opt = opts && typeof opts === 'object' ? opts : {};
  let list = Array.isArray(ordersList) ? ordersList : [];
  let menusArr = Array.isArray(opt.menus) ? opt.menus : (typeof db !== 'undefined' && Array.isArray(db.menus) ? db.menus : []);
  let bahanArr = Array.isArray(opt.bahanRows) ? opt.bahanRows : (typeof stokBahanRows !== 'undefined' && Array.isArray(stokBahanRows) ? stokBahanRows : []);
  let getVarsFn = typeof opt.getVarianList === 'function'
    ? opt.getVarianList
    : (mid) => (typeof window.getMenuVarianList === 'function' ? window.getMenuVarianList(mid, opt.kode || KODE) : []);
  let normKey = (s) => (typeof window.normNamaVarian === 'function' ? window.normNamaVarian(s) : String(s || '').trim().toLowerCase().replace(/\s+/g, ' '));
  let bahanById = new Map();
  let bahanByName = new Map();
  bahanArr.forEach(b => {
    if(!b) return;
    if(b.id) bahanById.set(String(b.id), b);
    let nk = normKey(b.nama);
    if(nk && !bahanByName.has(nk)) bahanByName.set(nk, b);
  });
  let map = {};
  let totalsByCurrency = {};
  list.forEach(o => {
    if(!o || !o.varian) return;
    let rawV = String(o.varian || '').trim();
    if(!rawV) return;
    let qty = Math.max(1, parseInt(o.qty, 10) || 1);
    let curSim = _normCurrencySimVarian(o.mata_uang, o.kedai || opt.kode || KODE);
    let menuId = String(o.menu_id || ((menusArr.find(m => m.n === o.menu || m.nama === o.menu) || {}).id || '')).trim();
    let vList = menuId ? getVarsFn(menuId, o.kedai || opt.kode || KODE) : [];
    let rawParts = [];
    let exactMatch = vList.find(vv => normKey(vv.nama) === normKey(rawV));
    if(exactMatch){
      rawParts.push({ nama: exactMatch.nama, def: exactMatch });
    }else{
      let seenInOrder = new Set();
      rawV.split(',').map(s => s.trim()).filter(Boolean).forEach(part => {
        let pk = normKey(part);
        if(!pk || seenInOrder.has(pk)) return;
        seenInOrder.add(pk);
        let foundV = vList.find(vv => normKey(vv.nama) === pk) || null;
        rawParts.push({ nama: foundV ? foundV.nama : part, def: foundV });
      });
    }
    rawParts.forEach(item => {
      let key = normKey(item.nama) + '|' + curSim;
      if(!map[key]){
        map[key] = {
          nama: item.nama,
          curSim: curSim,
          qty: 0,
          omzet: 0,
          modal: 0,
          hasModal: true,
          untung: 0,
        };
      }
      let extraUnit = item.def ? (Number(item.def.tambah) || 0) : 0;
      let extraOmzet = Math.round((extraUnit * qty) * 100) / 100;
      map[key].qty += qty;
      map[key].omzet = Math.round((map[key].omzet + extraOmzet) * 100) / 100;
      let bList = (item.def && Array.isArray(item.def.bahan_list)) ? item.def.bahan_list : [];
      if(!bList.length){
        map[key].hasModal = false;
      }else{
        let unitModal = 0;
        let allValid = true;
        for(let bi = 0; bi < bList.length; bi++){
          let bv = bList[bi];
          let matchedB = (bv.bahan_id && bahanById.get(String(bv.bahan_id))) || bahanByName.get(normKey(bv.nama));
          if(!matchedB || matchedB.harga_beli === null || matchedB.harga_beli === undefined || matchedB.harga_beli === '' || !Number.isFinite(Number(matchedB.harga_beli))){
            allValid = false;
            break;
          }
          let convQty = Number(bv.qty) || 0;
          if(typeof konversiSatuanClient === 'function' && bv.satuan && matchedB.satuan){
            let converted = konversiSatuanClient(convQty, bv.satuan, matchedB.satuan);
            if(converted === null){
              allValid = false;
              break;
            }
            convQty = converted;
          }
          unitModal += convQty * Number(matchedB.harga_beli);
        }
        if(!allValid){
          map[key].hasModal = false;
        }else{
          map[key].modal = Math.round((map[key].modal + (unitModal * qty)) * 100) / 100;
        }
      }
      map[key].untung = map[key].hasModal
        ? Math.round((map[key].omzet - map[key].modal) * 100) / 100
        : map[key].omzet;
      if(!totalsByCurrency[curSim]){
        totalsByCurrency[curSim] = { curSim: curSim, omzet: 0, modal: 0, untung: 0, qty: 0 };
      }
      totalsByCurrency[curSim].qty += qty;
      totalsByCurrency[curSim].omzet = Math.round((totalsByCurrency[curSim].omzet + extraOmzet) * 100) / 100;
    });
  });
  let rows = Object.values(map).sort((a, b) => (b.omzet - a.omzet) || (b.qty - a.qty) || a.nama.localeCompare(b.nama));
  rows.forEach(r => {
    let tc = totalsByCurrency[r.curSim];
    if(tc){
      if(r.hasModal) tc.modal = Math.round((tc.modal + r.modal) * 100) / 100;
      tc.untung = Math.round((tc.untung + r.untung) * 100) / 100;
    }
  });
  return {
    rows: rows,
    totalsByCurrency: totalsByCurrency,
    multiCurrency: Object.keys(totalsByCurrency).length > 1,
    ringkasanText: formatRingkasanUangTerpisahVarian(totalsByCurrency),
  };
}
function renderLaporanVarianBerbayarBos(hariList){
  let el = document.getElementById('lapVarianBerbayarList');
  if(!el) return;
  let data = hitungLaporanVarianBerbayarBos(hariList);
  if(!data.rows.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_lap_varian_list', 'Belum ada penjualan varian berbayar pada periode ini.')) + '</div>';
    return;
  }
  let headHtml = `<thead><tr style="text-align:left;border-bottom:1px solid var(--line-soft,#e5e7eb);font-size:12px">`
    + `<th style="padding:6px 6px 6px 0">${esc(TT('lap_varian_col_nama','Nama Varian'))}</th>`
    + `<th style="padding:6px;text-align:right">${esc(TT('lap_varian_col_laku','Jumlah Laku'))}</th>`
    + `<th style="padding:6px;text-align:right">${esc(TT('lap_varian_col_omzet','Omzet Tambahan'))}</th>`
    + `<th style="padding:6px;text-align:right">${esc(TT('lap_varian_col_modal','Modal Bahan'))}</th>`
    + `<th style="padding:6px 0 6px 6px;text-align:right">${esc(TT('lap_varian_col_untung','Untung Varian'))}</th>`
    + `</tr></thead>`;
  let bodyHtml = data.rows.map(r => {
    let modalStr = r.hasModal ? _fmtUangVarian(r.modal, r.curSim) : '-';
    let untungStr = _fmtUangVarian(r.untung, r.curSim);
    let omzetStr = _fmtUangVarian(r.omzet, r.curSim);
    return `<tr style="border-bottom:1px solid var(--line-soft,#f1f5f9);font-size:12.5px">`
      + `<td style="padding:7px 6px 7px 0;font-weight:600">${esc(r.nama)}${data.multiCurrency ? ` <small class="muted">(${esc(r.curSim)})</small>` : ''}</td>`
      + `<td style="padding:7px 6px;text-align:right" class="num">${r.qty}x</td>`
      + `<td style="padding:7px 6px;text-align:right" class="num">${esc(omzetStr)}</td>`
      + `<td style="padding:7px 6px;text-align:right" class="num">${esc(modalStr)}</td>`
      + `<td style="padding:7px 0 7px 6px;text-align:right;font-weight:700" class="num">${esc(untungStr)}</td>`
      + `</tr>`;
  }).join('');
  let footerHtml = '';
  if(data.multiCurrency){
    footerHtml = `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:var(--surface-subtle,#f8fafc);font-size:12px"><b>${esc(data.ringkasanText)}</b><div class="muted" style="margin-top:3px">${esc(TT('lap_varian_multi_note','Omzet varian dipisah per mata uang toko (Rp dan RM tidak pernah dijumlahkan bersama).'))}</div></div>`;
  }
  el.innerHTML = `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse">${headHtml}<tbody>${bodyHtml}</tbody></table></div>${footerHtml}`;
}
if(typeof window !== 'undefined'){
  window.hitungLaporanVarianBerbayarBos = hitungLaporanVarianBerbayarBos;
  window.formatRingkasanUangTerpisahVarian = formatRingkasanUangTerpisahVarian;
}
function hitungOmset(){
let harga = {}, modal = {}; db.menus.forEach(m => { harga[m.n] = m.h || 0; modal[m.n] = m.modal || 0; });
let isRentang = !!(tanggalDari && tanggalSampai); let hariIni = isRentang ? tanggalDari : (tanggalDipilih || tanggalJakartaHariIni(0)); let label = isRentang ? (tanggalDari + ' s/d ' + tanggalSampai) : hariIni;
let kemarin = (!tanggalDipilih && !isRentang) ? tanggalJakartaHariIni(-1) : tambahHariJakarta(hariIni, -1);
let bulanIni = hariIni.slice(0, 7); let y = parseInt(bulanIni.slice(0, 4), 10), mm = parseInt(bulanIni.slice(5, 7), 10); mm--; if(mm === 0){ mm = 12; y--; } let bulanLalu = y + '-' + String(mm).padStart(2, '0');
function masuk(t){ if(isRentang) return t >= tanggalDari && t <= tanggalSampai; return t === hariIni; }
if(!document.getElementById('labelTanggal')) return;
renderPanduanSetup();
renderRingkasanAtasBos(harga);
document.getElementById('labelTanggal').innerText = TT('menampilkan','Menampilkan') + ': ' + label;
document.getElementById('labelOmsetHari').innerText = isRentang ? TT('omset_rentang','Omzet Rentang') : TT('omset_dipilih','Penjualan Terpilih');
let omsetHari = 0, orderHari = 0, omsetKem = 0, orderKem = 0, omsetBulan = 0, omsetBulanLalu = 0, omsetTotal = 0, batalHari = 0, modalHari = 0, totalPorsi = 0;
let hitungMenu = {}, hitungMeja = {}, hitungStaf = {}, hitungBayar = {}, hitungJam = {}, belum = [], hariList = [], omset7 = {}, batalListHari = []; let untungPerMenu = {};
for(let i = 6; i >= 0; i--){ omset7[tambahHariJakarta(hariIni, -i)] = 0; }
let useLaporanPool = !!(ordersLaporanBos && (isRentang || tanggalDipilih));
let poolLaporan = useLaporanPool ? ordersLaporanBos : db.orders;
let useRingkasan = !!(ringkasanServerBos && ringkasanServerBos.tanggal === hariIni && ringkasanServerBos.omset7 && (!ringkasanServerBos.end_iso || ringkasanServerBos.end_iso === dbOrdersCutoffIso));
let ringkasanEndMs = (useRingkasan && ringkasanServerBos.end_iso) ? Date.parse(ringkasanServerBos.end_iso) : NaN;
if(useRingkasan){
  omsetTotal = Number(ringkasanServerBos.omset_total) || 0;
  omsetBulan = Number(ringkasanServerBos.omset_bulan_ini) || 0;
  omsetBulanLalu = Number(ringkasanServerBos.omset_bulan_lalu) || 0;
  Object.keys(omset7).forEach(k => { omset7[k] = Number(ringkasanServerBos.omset7[k]) || 0; });
  if(Number.isFinite(ringkasanEndMs)){
    db.orders.forEach(o => {
      if(o.status !== 'selesai') return;
      let ms = Date.parse(o.created);
      if(!Number.isFinite(ms) || ms < ringkasanEndMs) return;
      let tgl = tanggalJakarta(o.created);
      let total = o.total > 0 ? o.total : (harga[o.menu] || 0) * (o.qty || 1);
      omsetTotal += total;
      if(tgl.slice(0, 7) === bulanIni) omsetBulan += total;
      if(tgl.slice(0, 7) === bulanLalu) omsetBulanLalu += total;
      if(omset7[tgl] !== undefined) omset7[tgl] += total;
    });
  }
}else{
  db.orders.forEach(o => {
    if(o.status !== 'selesai') return;
    let tgl = tanggalJakarta(o.created);
    let total = o.total > 0 ? o.total : (harga[o.menu] || 0) * (o.qty || 1);
    omsetTotal += total;
    if(tgl.slice(0, 7) === bulanIni) omsetBulan += total;
    if(tgl.slice(0, 7) === bulanLalu) omsetBulanLalu += total;
    if(omset7[tgl] !== undefined) omset7[tgl] += total;
  });
}
poolLaporan.forEach(o => {
let tgl = tanggalJakarta(o.created); let total = o.total > 0 ? o.total : (harga[o.menu] || 0) * (o.qty || 1); let mdlUnit = (o.modal_snapshot !== null && o.modal_snapshot !== undefined && Number.isFinite(Number(o.modal_snapshot))) ? Number(o.modal_snapshot) : (modal[o.menu] || 0); let mdl = mdlUnit * (o.qty || 1);
if(o.status === 'batal'){ if(masuk(tgl)){ batalHari++; batalListHari.push({ ...o, total }); } return; }
if(o.status !== 'selesai'){ if(masuk(tgl)) belum.push({ ...o, total }); return; }
if(masuk(tgl)){
omsetHari += total; orderHari++; modalHari += mdl; totalPorsi += (o.qty || 1); hariList.push({ ...o, total });
hitungMenu[o.menu] = (hitungMenu[o.menu] || 0) + (o.qty || 1); hitungMeja[o.meja] = (hitungMeja[o.meja] || 0) + 1;
let ns = o.pelayan || 'Tidak pilih'; hitungStaf[ns] = (hitungStaf[ns] || 0) + 1; if(o.kasir && o.kasir !== o.pelayan) hitungStaf['Kasir: ' + o.kasir] = (hitungStaf['Kasir: ' + o.kasir] || 0) + 1;
let b = o.bayar || 'Tunai';
if(String(b).toLowerCase() === 'campur' && Array.isArray(o.payment_parts) && o.payment_parts.length){
  o.payment_parts.forEach(pp => {
    let pm = String(pp.metode || 'Tunai');
    let pv = Math.round(((pp.amount_sen !== undefined ? Number(pp.amount_sen) / 100 : Number(pp.amount) || 0)) * 100) / 100;
    if(pv > 0) hitungBayar[pm] = Math.round(((hitungBayar[pm] || 0) + pv) * 100) / 100;
  });
} else {
  hitungBayar[b] = Math.round(((hitungBayar[b] || 0) + total) * 100) / 100;
}
let jam = ''; try{ let jStr = new Date(o.created).toLocaleTimeString(localeTanggalBos(), { timeZone: tzWarung(), hour: '2-digit', hour12: false }); if(jStr === '24') jStr = '00'; jam = jStr + ':00'; }catch(e){ jam = '-'; } hitungJam[jam] = (hitungJam[jam] || 0) + 1;
let hrg = harga[o.menu] || (o.qty ? Math.round(total / o.qty) : total), mdlS = (o.modal_snapshot !== null && o.modal_snapshot !== undefined && Number.isFinite(Number(o.modal_snapshot))) ? Number(o.modal_snapshot) : (modal[o.menu] || 0);
if(!untungPerMenu[o.menu]) untungPerMenu[o.menu] = { qty: 0, omset: 0, modal: 0, untung: 0, harga: hrg, modalSatuan: mdlS };
untungPerMenu[o.menu].qty += (o.qty || 1); untungPerMenu[o.menu].omset += total; untungPerMenu[o.menu].modal += mdl; untungPerMenu[o.menu].untung += (total - mdl);
}else if(tgl === kemarin){ omsetKem += total; orderKem++; }
});
if(rekapBulananMap && typeof rekapBulananMap === 'object'){
if(rekapBulananMap[bulanIni]) omsetBulan += Number(rekapBulananMap[bulanIni].omset) || 0;
if(rekapBulananMap[bulanLalu]) omsetBulanLalu += Number(rekapBulananMap[bulanLalu].omset) || 0;
Object.entries(rekapBulananMap).forEach(([ym, r]) => {
if(/^\d{4}-\d{2}$/.test(ym)) omsetTotal += Number(r && r.omset) || 0;
});
}
renderRekapArsip();
let untungHari = omsetHari - modalHari;
let totalBiaya = (laporanLabaRugiBos && laporanLabaRugiBos.ok)
  ? (Number(laporanLabaRugiBos.total_biaya) || 0)
  : (biayaSummaryBos ? (Number(biayaSummaryBos.total) || 0) : 0);
let untungBersih = untungHari - totalBiaya;
if(laporanLabaRugiBos && laporanLabaRugiBos.ok){
  let effRange = _getActiveKeuRange();
  if(laporanLabaRugiBos.dari === effRange.dari && laporanLabaRugiBos.sampai === effRange.sampai){
    omsetHari = Number(laporanLabaRugiBos.penjualan) || 0;
    modalHari = Number(laporanLabaRugiBos.modal) || 0;
    untungHari = Number(laporanLabaRugiBos.laba_kotor) || 0;
    totalBiaya = Number(laporanLabaRugiBos.total_biaya) || 0;
    untungBersih = Number(laporanLabaRugiBos.laba_bersih) || 0;
  }
}
let rata = orderHari > 0 ? Math.round((omsetHari / orderHari) * 100) / 100 : 0; let persen = omsetHari > 0 ? Math.round((untungHari / omsetHari) * 100) : 0;
document.getElementById('omsetHariIni').innerText = FM(omsetHari);
document.getElementById('orderHariIni').innerText = orderHari + ' Order';
document.getElementById('omsetSemalam').innerText = FM(omsetKem);
document.getElementById('orderSemalam').innerText = orderKem + ' Order';
document.getElementById('omsetBulanIni').innerText = FM(omsetBulan);
document.getElementById('omsetBulanLalu').innerText = FM(omsetBulanLalu);
let diffB = omsetBulan - omsetBulanLalu;
document.getElementById('bandingBulan').innerText = omsetBulanLalu === 0 ? TT('bos_bulan_lalu_lbl','Bulan lalu') + ' ' + FM(0) : (diffB >= 0 ? TT('bos_naik_lbl','Naik') + ' ' + FM(diffB) : TT('bos_turun_lbl','Turun') + ' ' + FM(Math.abs(diffB)));
document.getElementById('omsetTotal').innerText = TT('bos_total_semua_lbl','Total semua') + ': ' + FM(omsetTotal);
document.getElementById('infoBatal').innerText = TT('bos_batal_lbl','Batal') + ': ' + batalHari;
document.getElementById('orderBelum').innerText = belum.length;
renderPerluTindakanBos(belum.length);
document.getElementById('modalHariIni').innerText = FM(modalHari);
document.getElementById('untungHariIni').innerText = FM(untungHari);
document.getElementById('persenUntung').innerText = TT('bos_untung_pct_lbl','Untung') + ' ' + persen + '%';
document.getElementById('totalPorsi').innerText = totalPorsi;
document.getElementById('rataOrder').innerText = FM(rata);
document.getElementById('totalItemInfo').innerText = totalPorsi + ' ' + TT('bos_porsi_lbl','porsi') + ' / ' + orderHari + ' ' + TT('bos_pesanan_lbl','pesanan');
document.getElementById('biayaInfo').innerText = TT('biaya_total_lbl','Total Biaya') + ': ' + FM(totalBiaya);
document.getElementById('untungBersihInfo').innerText = TT('untung_bersih','Laba Bersih') + ': ' + FM(untungBersih);
document.getElementById('untungBersihBox').innerText = FM(untungBersih);
document.getElementById('biayaBox').innerText = TT('biaya','Biaya') + ' ' + FM(totalBiaya);
let mejaTop = Object.entries(hitungMeja).sort((a, b) => b[1] - a[1])[0];
document.getElementById('mejaRamai').innerText = TT('bos_meja_ramai_lbl','Meja ramai') + ': ' + (mejaTop ? mejaTop[0] : '-');
let diff = omsetHari - omsetKem;
document.getElementById('bandingHari').innerText = omsetKem === 0 ? TT('bos_banding_sehari_lbl','Banding: Sehari sebelumnya') + ' ' + FM(0) : (diff >= 0 ? TT('bos_naik_lbl','Naik') + ' ' + FM(diff) : TT('bos_turun_lbl','Turun') + ' ' + FM(Math.abs(diff)));
let target = toAngka(localStorage.getItem('target_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0))) || '0');
setVal('inputTarget', target || '');
let pctT = target > 0 ? Math.min(100, Math.round((omsetHari / target) * 100)) : 0;
let elTargetInfo = document.getElementById('targetInfo'); if(elTargetInfo) elTargetInfo.innerText = target > 0 ? TT('bos_target_lbl','Target') + ': ' + FM(target) + ' • ' + pctT + '%' : TT('bos_target_belum_diisi','Target: Belum diisi');
let elTargetBar = document.getElementById('targetBar'); if(elTargetBar) elTargetBar.style.width = pctT + '%';
let elTargetSisa = document.getElementById('targetSisa'); if(elTargetSisa) elTargetSisa.innerText = target > 0 ? (omsetHari >= target ? TT('bos_target_tercapai','Tercapai!') : TT('bos_target_kurang','Kurang') + ' ' + FM(target - omsetHari)) : TT('bos_isi_target_dulu','Isi target dulu.');
let tglAktif = tanggalDipilih || tanggalJakartaHariIni(0);
let kKey = 'harian_' + KODE + '_' + tglAktif;
let kasAwal = toAngka(localStorage.getItem('kasAwal_' + kKey) || '0'); let kasFisikRaw = localStorage.getItem('kasFisik_' + kKey); let kasFisik = kasFisikRaw === null ? '' : toAngka(kasFisikRaw);
let shiftText = '';
try{
let sh = JSON.parse(localStorage.getItem('km_shift_' + KODE + '_' + tglAktif) || 'null');
if(sh && (sh.kasAwal || sh.kasFisik)){
shiftText = ' • ' + TT('bos_shift_kasir_lbl','Shift Kasir') + ' (' + (sh.kasir || '-') + '): ' + TT('bos_awal_lbl','Awal') + ' ' + FM(sh.kasAwal || 0) + ', ' + TT('bos_fisik_lbl','Fisik') + ' ' + FM(sh.kasFisik || 0);
}
}catch(e){}
setVal('inputKasAwal', kasAwal || ''); setVal('inputKasFisik', kasFisikRaw === null ? '' : kasFisik);
let tunaiHari = hitungBayar['Tunai'] || 0; let harusnya = kasAwal + tunaiHari;
let elKasInfo = document.getElementById('kasInfo'); if(elKasInfo) elKasInfo.innerText = TT('bos_kas_awal_lbl','Kas Awal') + ' ' + FM(kasAwal) + ' • ' + TT('bos_tunai_lbl','Tunai') + ' ' + FM(tunaiHari) + ' • ' + TT('bos_harusnya_lbl','Harusnya') + ' ' + FM(harusnya) + ' • ' + TT('bos_selisih_lbl','Selisih') + ': ' + (kasFisikRaw === null ? '-' : FM(kasFisik - harusnya)) + shiftText;
let waSaved = localStorage.getItem('wa_bos_' + KODE) || ''; if(waSaved) setVal('inputWaBos', waSaved);
let bayarEntries = Object.entries(hitungBayar).sort((a, b) => b[1] - a[1]); let maxBayar = bayarEntries.length ? Math.max(bayarEntries[0][1], 1) : 1;
document.getElementById('bayarList').innerHTML = bayarEntries.length ? bayarEntries.map(([n, v]) => { let p = Math.max(0, Math.min(100, Math.round((v / maxBayar) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${FM(v)}</b></div>`; }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_bayar_list','Belum ada transaksi bayar pada periode ini.')) + '</div>';
let max7 = Math.max(...Object.values(omset7), 1);
document.getElementById('grafik7Hari').innerHTML = Object.entries(omset7).map(([tgl, v]) => { let p = Math.max(0, Math.min(100, Math.round((v / max7) * 100))); return `<div class="bar-row"><span>${tgl}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${FM(v)}</b></div>`; }).join('');
let jamEntries = Object.entries(hitungJam).sort((a, b) => b[1] - a[1]).slice(0, 5); let maxJam = jamEntries.length ? Math.max(jamEntries[0][1], 1) : 1; let jamZona = esc(tzLabelShort(tzWarung()));
document.getElementById('jamRamaiList').innerHTML = jamEntries.length ? jamEntries.map(([j, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / maxJam) * 100))); return `<div class="bar-row"><span>${esc(j)} ${jamZona}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q} order</b></div>`; }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_jam_ramai_list','Belum ada data jam ramai pada periode ini.')) + '</div>';
let top = Object.entries(hitungMenu).sort((a, b) => b[1] - a[1]).slice(0, 5); let max = top.length ? Math.max(top[0][1], 1) : 1;
document.getElementById('topMenuList').innerHTML = top.length ? top.map(([n, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / max) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`; }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_top_menu_list','Belum ada penjualan menu pada periode ini.')) + '</div>';
let untungArr = Object.entries(untungPerMenu).sort((a, b) => b[1].untung - a[1].untung); let maxU = untungArr.length ? Math.max(...untungArr.map(x => x[1].untung), 1) : 1;
document.getElementById('untungMenuList').innerHTML = untungArr.length ? untungArr.map(([n, d]) => {
  let p = Math.max(0, Math.min(100, Math.round((d.untung / maxU) * 100)));
  let menuObj = db.menus.find(m => m.n === n);
  let modalTerpercaya = !menuObj || menuObj.cara_stok !== 'resep' || (menuObj.modal_lengkap === true && menuObj.modal_resep !== null && menuObj.modal_resep !== undefined);
  let isRugi = modalTerpercaya && d.untung < 0;
  let namaHtml = isRugi
    ? `<b class="text-danger">${esc(n)}</b> <span class="tag status-badge-err" style="font-size:10px">${esc(TT('margin_rugi', 'RUGI'))}</span>`
    : `<b>${esc(n)}</b>`;
  let untungHtml = isRugi ? `<b class="text-danger">${FM(d.untung)}</b>` : `<b>${FM(d.untung)}</b>`;
  return `<div class="item"><div style="flex:1">${namaHtml}<br><small>${d.qty}x • ${FM(d.omset)} • ${TT('modal','Modal')} ${FM(d.modal)}</small><div class="bar-bg" style="margin-top:6px"><div class="bar-fill" style="width:${p}%"></div></div></div>${untungHtml}</div>`;
}).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_untung_menu_list','Belum ada data untung per menu pada periode ini.')) + '</div>';
let untungText = untungArr.length ? 'Untung Per Menu:\n' + untungArr.slice(0, 5).map(([n, d]) => '- ' + n + ': ' + d.qty + 'x, ' + FM(d.untung)).join('\n') + '\n' : '';
renderLaporanVarianBerbayarBos(hariList);
let sepi = db.menus.filter(m => !hitungMenu[m.n]).map(m => m.n);
document.getElementById('menuSepiList').innerHTML = sepi.length ? sepi.map(n => `<div class="item"><b>${esc(n)}</b><span class="muted">0x</span></div>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_menu_sepi_list','Tidak ada menu sepi pada periode ini.')) + '</div>';
let topStaf = Object.entries(hitungStaf).sort((a, b) => b[1] - a[1]).slice(0, 5); let maxS = topStaf.length ? Math.max(topStaf[0][1], 1) : 1;
document.getElementById('topStafList').innerHTML = topStaf.length ? topStaf.map(([n, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / maxS) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`; }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_top_staf_list','Belum ada data penjualan per staf pada periode ini.')) + '</div>';
let lapBatal = hitungLaporanBatalBos(batalListHari);
let elBatalSum = document.getElementById('laporanBatalSummary');
if(elBatalSum) elBatalSum.innerText = lapBatal.totalJumlah + ' order • ' + FM(lapBatal.totalNominal);
let elBatalAlasan = document.getElementById('batalPerAlasanList');
if(elBatalAlasan){
  let maxBA = lapBatal.perAlasan.length ? Math.max(lapBatal.perAlasan[0].jumlah, 1) : 1;
  elBatalAlasan.innerHTML = lapBatal.perAlasan.length
    ? lapBatal.perAlasan.map(x => {
      let p = Math.max(0, Math.min(100, Math.round((x.jumlah / maxBA) * 100)));
      return `<div class="bar-row"><span>${esc(x.label)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${x.jumlah}x • ${FM(x.nominal)}</b></div>`;
    }).join('')
    : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_batal_alasan_list','Belum ada pesanan batal pada periode ini.')) + '</div>';
}
let elBatalStaf = document.getElementById('batalPerStafList');
if(elBatalStaf){
  let maxBS = lapBatal.perStaf.length ? Math.max(lapBatal.perStaf[0].jumlah, 1) : 1;
  elBatalStaf.innerHTML = lapBatal.perStaf.length
    ? lapBatal.perStaf.map(x => {
      let p = Math.max(0, Math.min(100, Math.round((x.jumlah / maxBS) * 100)));
      return `<div class="bar-row"><span>${esc(x.label)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${x.jumlah}x • ${FM(x.nominal)}</b></div>`;
    }).join('')
    : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_batal_staf_list','Belum ada pesanan batal per staf pada periode ini.')) + '</div>';
}
let csvBulanEl = document.getElementById('csvBulanPilih');
if(csvBulanEl && !csvBulanEl.value) csvBulanEl.value = bulanIni;
function groupOrdersByNota(list){
  let out = [];
  let gMap = new Map();
  list.forEach(o => {
    if(o.grup){
      if(!gMap.has(o.grup)){
        let grp = { grup: o.grup, items: [] };
        gMap.set(o.grup, grp);
        out.push(grp);
      }
      gMap.get(o.grup).items.push(o);
    }else{
      out.push({ grup: '', items: [o] });
    }
  });
  return out;
}
let hariSorted = [...hariList].sort((a, b) => new Date(b.created) - new Date(a.created));
_orderTerbaruGroups = groupOrdersByNota(hariSorted);
renderOrderTerbaruBos();
let belumGrouped = groupOrdersByNota(belum);
document.getElementById('orderBelumList').innerHTML = belumGrouped.length ? belumGrouped.map(grp => {
  let renderBelumRow = (o) => {
    let st = (o.status || 'baru').toLowerCase();
    return `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b>${o.varian ?` <span class="tag">${esc(o.varian)}</span>`: ''}${o.tipe === 'takeaway' ?` <span class="tag">🥡</span>`: ''}<br><small><span class="tag">${esc(st)}</span> • ${FM(o.total)}${o.catatan ? ' • 📝 ' + esc(o.catatan) : ''}</small></div><div class="aksi"><button class="btn-ghost ${st==='baru'?'active':''}" onclick="ubahStatusBos('${o.id}','baru',this)">${TT('baru','Baru')}</button><button class="btn-ghost ${st==='masak'?'active':''}" onclick="ubahStatusBos('${o.id}','masak',this)">${TT('masak','Masak')}</button><button class="btn-ghost ${st==='siap'?'active':''}" onclick="ubahStatusBos('${o.id}','siap',this)">${TT('siap','Siap')}</button><button class="btn-ghost ${st==='antar'?'active':''}" onclick="ubahStatusBos('${o.id}','antar',this)">${TT('antar','Antar')}</button><button class="btn-primary" onclick="selesaiBos('${o.id}',this)">${TT('selesai','Selesai')}</button><button class="btn-danger" onclick="batalBos('${o.id}',this)">${TT('batal','Batal')}</button></div></div>`;
  };
  if(grp.grup){
    let first = grp.items[0];
    let gTot = Math.round(grp.items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
    return `<div style="border:1px solid var(--line-soft,#e5e7eb);border-radius:10px;padding:6px 10px;margin-bottom:8px"><div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;margin-bottom:4px"><span>🧾 <b>${esc(TT('nota_grup','Nota'))} ${esc(grp.grup)}</b> • ${esc(first.meja)} (${grp.items.length} item)</span><b class="num">${FM(gTot)}</b></div>${grp.items.map(renderBelumRow).join('')}</div>`;
  }
  return renderBelumRow(grp.items[0]);
}).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada_order_aktif','Belum ada order aktif.')) + '</div>';
if(kataCari){
let hasilPool = Array.isArray(ordersCariBos) ? ordersCariBos : db.orders;
let hasil = hasilPool.filter(o => (o.meja + ' ' + o.menu + ' ' + o.pelayan + ' ' + o.kasir + ' ' + o.status + ' ' + o.bayar + ' ' + (o.varian || '') + ' ' + (o.grup || '') + ' ' + tanggalJakarta(o.created)).toLowerCase().includes(kataCari)).sort((a, b) => new Date(b.created) - new Date(a.created)).slice(0, 30);
let hasilGrouped = groupOrdersByNota(hasil);
document.getElementById('hasilCari').innerHTML = '<p><b>"' + esc(kataCari) + '": ' + hasil.length + '</b></p>' + (hasilGrouped.length ? hasilGrouped.map(grp => {
  if(grp.grup){
    let first = grp.items[0];
    let gTot = Math.round(grp.items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
    return `<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center"><div><b>${esc(first.meja)}</b> <span class="tag">🧾 ${esc(grp.grup)}</span></div><b class="num">${FM(gTot)}</b></div><div style="margin-top:4px;font-size:12.5px">${grp.items.map(o => `<div>• ${esc(o.menu)} x${o.qty}${o.varian ? ' <span class="tag">' + esc(o.varian) + '</span>' : ''} — ${tanggalJakarta(o.created)} • ${esc(o.status)} • ${FM(o.total)}</div>`).join('')}</div></div>`;
  }
  let o = grp.items[0];
  return `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b>${o.varian ?` <span class="tag">${esc(o.varian)}</span>`: ''}<br><small>${tanggalJakarta(o.created)} • ${esc(o.status)} • ${FM(o.total)}</small></div><span class="tag">${esc(o.status)}</span></div>`;
}).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_hasil_cari_order','Tidak ada pesanan yang cocok. Coba ubah kata kunci pencarian.')) + '</div>');
}else{ document.getElementById('hasilCari').innerHTML = ''; }
laporanTerakhir = { omset: omsetHari, order: orderHari, modal: modalHari, untung: untungHari, untungBersih: untungBersih, biaya: totalBiaya, tunai: hitungBayar['Tunai'] || 0, qris: hitungBayar['QRIS'] || 0, duitnow: hitungBayar['DuitNow'] || 0, transfer: hitungBayar['Transfer'] || 0, top: top.length ? top[0][0] + ' (' + top[0][1] + 'x)' : '-', tanggal: label, batal: batalHari, untungMenuText: untungText };
}
async function ubahStatusBos(id, statusBaru, btnEl){
let btn = resolveActionBtn(btnEl);
let o = db.orders.find(x => x.id === id);
if(!o){ alert(TT('bos_order_tidak_ditemukan','Order tidak ditemukan.')); return; }
if(o.status === 'selesai'){ alert(TT('bos_order_selesai_kunci','Order sudah SELESAI dan terkunci.')); return; }
if(o.status === 'batal'){ alert(TT('bos_order_sudah_batal','Order sudah dibatalkan.')); return; }
if(o.status === statusBaru){ let m = TT('bos_order_status_sudah','Status order sudah') + ' "' + statusBaru + '".'; tampilFeedbackBos('success', m); return; }
let lama = o.status;
setBtnBusy(btn, true, TT('bos_menyimpan','Mengubah...'));
tampilFeedbackBos('loading', o.menu + ' -> ' + statusBaru + '...');
try{
await updDoc('orders', id, { status: statusBaru });
await tulisLog('UBAH_STATUS', o.meja + ' - ' + o.menu + ' (' + lama + ' -> ' + statusBaru + ')', lama, statusBaru);
if((await loadAll(hitungOmset)) === false) return;
let msg = '"' + o.menu + '" -> "' + statusBaru + '".';
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('gagal','Gagal'), btn);
if(e && e.status === 409) await loadAll(hitungOmset).catch(() => {});
}finally{
setBtnBusy(btn, false);
}
}
async function selesaiBos(id, btnEl){
let btn = resolveActionBtn(btnEl);
let o = db.orders.find(x => x.id === id);
if(!o){ alert(TT('bos_order_tidak_ditemukan','Order tidak ditemukan.')); return; }
if(o.status === 'selesai'){ alert(TT('bos_order_berstatus_selesai','Order sudah berstatus SELESAI.')); return; }
if(o.status === 'batal'){ alert(TT('bos_order_sudah_batal','Order sudah dibatalkan.')); return; }
let m = db.menus.find(x => x.n === o.menu); let totalFinal = o.total > 0 ? o.total : (m ? Math.round((m.h * (100 - (m.diskon || 0)) / 100) * (o.qty || 1) * 100) / 100 : 0);
setBtnBusy(btn, true, TT('bos_menyimpan','Menyelesaikan...'));
tampilFeedbackBos('loading', o.menu + '...');
try{
await updDoc('orders', id, { status: 'selesai', kasir: o.kasir || 'BOS', bayar: o.bayar || 'Tunai', total: String(totalFinal) });
await tulisLog('SELESAI_BOS', o.meja + ' - ' + o.menu + ' x' + o.qty + ' ' + FM(totalFinal), o.status, 'selesai');
if((await loadAll(hitungOmset)) === false) return;
let msg = '"' + o.menu + '" -> ' + TT('selesai','SELESAI') + '.';
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('gagal','Gagal'), btn);
if(e && e.status === 409) await loadAll(hitungOmset).catch(() => {});
}finally{
setBtnBusy(btn, false);
}
}
async function batalBos(id, btnEl){
let btn = resolveActionBtn(btnEl);
let o = db.orders.find(x => x.id === id);
if(!o){ alert(TT('bos_order_tidak_ditemukan','Order tidak ditemukan.')); return; }
if(o.status === 'selesai'){ let m = TT('bos_order_selesai_tidak_batal','Order SELESAI terkunci, tidak bisa dibatalkan!'); tampilFeedbackBos('error', m); return alert(m); }
if(o.status === 'batal'){ alert(TT('bos_order_berstatus_batal','Order sudah berstatus BATAL.')); return; }
let sebab = typeof window.pilihAlasanBatal === 'function'
  ? await window.pilihAlasanBatal({ judul: TT('alasan_batal_order', 'Alasan Batal Order'), deskripsi: o.meja + ' - ' + o.menu + ' x' + o.qty })
  : '';
if(!sebab) return;
setBtnBusy(btn, true, TT('bos_menyimpan','Membatalkan...'));
tampilFeedbackBos('loading', o.menu + '...');
try{
await updDoc('orders', id, { status: 'batal', sebab: sebab });
await tulisLog('BATAL_ORDER', o.meja + ' - ' + o.menu + ' x' + o.qty + ' ' + FM(o.total) + ' (' + sebab + ')', o.status, 'batal');
if((await loadAll(hitungOmset)) === false) return;
let msg = '"' + o.menu + '" -> ' + TT('batal','BATAL') + '.';
tampilFeedbackBos('success', msg);
alert(msg);
}catch(e){
tanganiErrorBos(e, TT('gagal','Gagal'), btn);
if(e && e.status === 409) await loadAll(hitungOmset).catch(() => {});
}finally{
setBtnBusy(btn, false);
}
}
async function bootAuthenticatedBos(){
try{
  if(KODE && sessionStorage.getItem(mustUpgradePinKeyBos()) === '1'){
    bukaModalMigrasiPinBos();
    return;
  }
}catch(_){}
if(typeof window.syncNegaraDariServer === 'function'){
await window.syncNegaraDariServer(KODE);
}
if(typeof window.syncMataUangDariServer === 'function'){
await window.syncMataUangDariServer(KODE);
}
if(typeof window.tampilMataUangBos === 'function') window.tampilMataUangBos();
if(typeof window.syncTimezoneDariServer === 'function'){
await window.syncTimezoneDariServer(KODE);
}
if(typeof window.syncPajakDariServer === 'function'){
await window.syncPajakDariServer(KODE);
}
if(typeof window.syncMenuVarianDariServer === 'function'){
await window.syncMenuVarianDariServer(KODE);
}
if(typeof window.syncMenuKategoriDariServer === 'function'){
await window.syncMenuKategoriDariServer(KODE);
}
if(typeof window.syncHematWritesDariServer === 'function'){
await window.syncHematWritesDariServer(KODE);
}
if(typeof syncPrinterDariServerBos === 'function'){
await syncPrinterDariServerBos();
}
tampilTimezoneBos();
tampilPajakBos();
tampilHematBos();
if(typeof tampilPrinterBos === 'function') tampilPrinterBos();
await muatModeRestoranBos();
await muatTampilkanPelayanBos();
await syncRekapBulanan();
await syncKeuanganHariIni(tanggalJakartaHariIni(0));
if(typeof window.syncJatahKatalog === 'function') window.syncJatahKatalog();
if(typeof window.loadPengaturan === 'function') await window.loadPengaturan();
await muatNegaraBos();
await muatGatewayBos();
await muatMasalahPembayaranBos();
await muatLoyaltyBos();
if(typeof window.bacaSettingServer === 'function'){
  try{
    let waSrv = await window.bacaSettingServer('wa_bos', KODE);
    let waNo = waSrv && waSrv.nomor ? String(waSrv.nomor).trim().replace(/[^0-9]/g, '') : '';
    if(waNo){
      try{ localStorage.setItem('wa_bos_' + KODE, waNo); }catch(_){}
      setVal('inputWaBos', waNo);
    }
  }catch(_){}
}
let _savedBosView = (typeof window._bacaBosView === 'function') ? window._bacaBosView() : {};
window._bosRestoringView = true;
bukaGateBos();
let _hashTabAwal = _bacaHashTabBos();
if(_hashTabAwal && _hashTabAwal !== 'dashboard'){
  gantiTabBos(_hashTabAwal, { fromHash: true });
}
if(_savedBosView.dashTab && typeof window.pilihDashTabBos === 'function'){
  window.pilihDashTabBos(_savedBosView.dashTab);
}
if(_savedBosView.settingGroup && typeof window.pilihSettingBos === 'function'){
  window.pilihSettingBos(String(_savedBosView.settingGroup), false);
}
if(_savedBosView.stokTab && typeof window.pilihTabStokBos === 'function'){
  window.pilihTabStokBos(String(_savedBosView.stokTab));
}
if(_savedBosView.special && _savedBosView.special.scope && _savedBosView.special.key){
  var sp = _savedBosView.special;
  if(sp.scope === 'dash' && typeof window.bukaTempatKhususBos === 'function') window.bukaTempatKhususBos(sp.key);
  else if(sp.scope === 'stok' && typeof window.bukaTempatKhususStok === 'function') window.bukaTempatKhususStok(sp.key, { fromDash: !!sp.fromDash });
  else if(sp.scope === 'rakit' && typeof window.bukaTempatKhususRakit === 'function') window.bukaTempatKhususRakit(sp.key);
  else if(sp.scope === 'grow' && typeof window.bukaTempatKhususGrow === 'function') window.bukaTempatKhususGrow(sp.key);
  else if(sp.scope === 'pengaturan' && typeof window.bukaTempatKhususPengaturan === 'function') window.bukaTempatKhususPengaturan(sp.key);
}
_menuPreviewOpen = Boolean(_savedBosView.menuPreviewOpen);
syncPratinjauMenuUI();
if(_savedBosView.tanggalDipilih){
  tanggalDipilih = String(_savedBosView.tanggalDipilih);
  tanggalDari = ''; tanggalSampai = '';
  setVal('filterTanggal', tanggalDipilih);
} else if(_savedBosView.tanggalDari && _savedBosView.tanggalSampai){
  tanggalDari = String(_savedBosView.tanggalDari);
  tanggalSampai = String(_savedBosView.tanggalSampai);
  tanggalDipilih = '';
  setVal('filterDari', tanggalDari);
  setVal('filterSampai', tanggalSampai);
}
if(_savedBosView.kataCari){
  kataCari = String(_savedBosView.kataCari).trim().toLowerCase();
  setVal('inputCari', kataCari);
}
window._bosRestoringView = false;
if(typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !window._bosHashListenerAttached){
  window._bosHashListenerAttached = true;
  window.addEventListener('hashchange', function(){
    var hTab = _bacaHashTabBos() || 'dashboard';
    gantiTabBos(hTab, { fromHash: true });
  });
  var _bosScrollTimer = null;
  window.addEventListener('scroll', function(){
    if(window._bosRestoringView) return;
    if(_bosScrollTimer) clearTimeout(_bosScrollTimer);
    _bosScrollTimer = setTimeout(function(){
      if(typeof window._tulisBosView === 'function') window._tulisBosView({ scrollY: Math.max(0, Math.round(window.scrollY || 0)) });
    }, 150);
  }, { passive: true });
  var _bosSpScrollTimer = null;
  ['bosDashboard','bosStok','bosRakit','bosGrow','bosPengaturan'].forEach(function(cid){
    var cel = document.getElementById(cid);
    if(cel && typeof cel.addEventListener === 'function'){
      cel.addEventListener('scroll', function(){
        if(window._bosRestoringView) return;
        if(_bosSpScrollTimer) clearTimeout(_bosSpScrollTimer);
        _bosSpScrollTimer = setTimeout(function(){
          if(typeof window._tulisBosView === 'function'){
            window._tulisBosView({ specialScrollTop: { id: cid, top: Math.max(0, Math.round(cel.scrollTop || 0)) } });
          }
        }, 150);
      }, { passive: true });
    }
  });
}
_menuDraftRestoring = true;
await loadAll(() => {
renderRakit();
if(!document.getElementById('bosContent').classList.contains('hidden')) hitungOmset();
});
_menuDraftRestoring = false;
_pulihkanDraftMenuBos();
if(tanggalDipilih){
  await Promise.all([
    muatOrdersLaporanBos(tanggalDipilih, tanggalDipilih).catch(function(){}),
    loadRingkasanOrderBos(tanggalDipilih, dbOrdersCutoffIso).catch(function(){}),
  ]);
  hitungOmset();
} else if(tanggalDari && tanggalSampai){
  await Promise.all([
    muatOrdersLaporanBos(tanggalDari, tanggalSampai).catch(function(){}),
    loadRingkasanOrderBos(tanggalDari, dbOrdersCutoffIso).catch(function(){}),
  ]);
  hitungOmset();
}
if(kataCari){
  try{
    let resCari = await fetchOrdersServer({ full: true });
    ordersCariBos = resCari.rows;
  }catch(_){ ordersCariBos = null; }
  hitungOmset();
}
if(_savedBosView.modal && _savedBosView.modal.type){
  var _rm = _savedBosView.modal;
  try{
    if(_rm.type === 'opname' || _rm.type === 'bahanBaru' || _rm.type === 'rincian' || _rm.type === 'stokSheet' || _rm.type === 'hargaBahan'){
      if(typeof window.ensureBosStokLoaded === 'function') await window.ensureBosStokLoaded().catch(function(){});
    } else if(_rm.type === 'supplier' || _rm.type === 'pembelian'){
      if(typeof window.ensureBosSupplierLoaded === 'function') await window.ensureBosSupplierLoaded().catch(function(){});
    } else if(_rm.type === 'akun'){
      if(typeof window.ensureBosAkunUangLoaded === 'function') await window.ensureBosAkunUangLoaded().catch(function(){});
    } else if(_rm.type === 'biaya'){
      if(typeof window.ensureBosBiayaLoaded === 'function') await window.ensureBosBiayaLoaded().catch(function(){});
    }
    if(_rm.type === 'opname' && typeof window.bukaModalOpnameBos === 'function'){
      if(typeof window.muatRuangStok === 'function') await window.muatRuangStok().catch(function(){});
      await window.bukaModalOpnameBos();
    } else if(_rm.type === 'bahanBaru' && typeof window.bukaSheetBahanBaru === 'function'){
      window.bukaSheetBahanBaru();
    } else if(_rm.type === 'supplier' && typeof window.bukaModalSupplier === 'function'){
      if(typeof window.muatSupplierBos === 'function') await window.muatSupplierBos().catch(function(){});
      window.bukaModalSupplier(_rm.supplierId || '');
    } else if(_rm.type === 'pembelian' && typeof window.bukaModalPembelian === 'function'){
      await window.bukaModalPembelian();
    } else if(_rm.type === 'rincian' && _rm.menuId && typeof window.bukaSheetRincianMenu === 'function'){
      if(typeof window.muatRuangStok === 'function') await window.muatRuangStok().catch(function(){});
      await window.bukaSheetRincianMenu(_rm.menuId);
    } else if(_rm.type === 'stokSheet' && _rm.id){
      if(typeof window.muatRuangStok === 'function') await window.muatRuangStok().catch(function(){});
      if(_rm.target === 'bahan' && _rm.mode === 'tambah' && typeof window.bukaSheetTambahBahan === 'function') window.bukaSheetTambahBahan(_rm.id);
      else if(_rm.target === 'bahan' && _rm.mode === 'atur' && typeof window.bukaSheetAturBahan === 'function') window.bukaSheetAturBahan(_rm.id);
      else if(_rm.target === 'bahan' && _rm.mode === 'kurang' && typeof window.bukaSheetKurangBahan === 'function') window.bukaSheetKurangBahan(_rm.id);
      else if(_rm.mode === 'tambah' && typeof window.bukaSheetTambahStok === 'function') window.bukaSheetTambahStok(_rm.id);
      else if(_rm.mode === 'atur' && typeof window.bukaSheetAturStok === 'function') window.bukaSheetAturStok(_rm.id);
    } else if(_rm.type === 'hargaBahan' && _rm.bahanId && typeof window.ubahHargaBahanBos === 'function'){
      if(typeof window.muatRuangStok === 'function') await window.muatRuangStok().catch(function(){});
      window.ubahHargaBahanBos(_rm.bahanId);
    } else if(_rm.type === 'akun' && typeof window.bukaModalAkunUang === 'function'){
      if(typeof window.muatAkunUangBos === 'function') await window.muatAkunUangBos().catch(function(){});
      window.bukaModalAkunUang(_rm.akunId || '');
    } else if(_rm.type === 'biaya' && typeof window.bukaModalBiaya === 'function'){
      await window.bukaModalBiaya();
    }
  }catch(_){}
}
if(_savedBosView.scrollY && Number(_savedBosView.scrollY) > 0 && typeof window.scrollTo === 'function'){
  setTimeout(function(){ try{ window.scrollTo(0, Number(_savedBosView.scrollY)); }catch(_){} }, 80);
}
if(_savedBosView.specialScrollTop && _savedBosView.specialScrollTop.id && Number(_savedBosView.specialScrollTop.top) > 0){
  setTimeout(function(){
    var sEl = document.getElementById(String(_savedBosView.specialScrollTop.id));
    if(sEl) sEl.scrollTop = Number(_savedBosView.specialScrollTop.top);
  }, 120);
}
loadCabangBos();
startPush(() => { renderRakit(); if(!document.getElementById('bosContent').classList.contains('hidden')) hitungOmset(); });
setTimeout(syncOfflineBos, 2000);
}
if(!KODE){ location.href = 'masuk.html'; }
else {
(async () => {
  try{
    await cekLisensiBos();
  }catch(e){
    console.error('cekLisensiBos gagal:', e);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = 'Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
    return;
  }
  if(getShopToken() && (localStorage.getItem('bos_pin_ok_' + KODE) === '1' || localStorage.getItem('km_sesi_bos_' + KODE) === '1')){
    try{
      await bootAuthenticatedBos();
    }catch(eBoot){
      console.error('bootAuthenticatedBos gagal:', eBoot);
      let sk = document.getElementById('statusKonek');
      if(sk) sk.innerHTML = 'Gagal memuat dashboard: ' + esc(eBoot && eBoot.message ? eBoot.message : String(eBoot)) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
    }
  }else{
    localStorage.removeItem('bos_pin_ok_' + KODE);
    localStorage.removeItem('km_sesi_bos_' + KODE);
    tampilTimezoneBos();
    tampilPajakBos();
    tampilHematBos();
    if(typeof window.syncJatahKatalog === 'function') window.syncJatahKatalog();
    cekKunciPin();
  }
})();
}

// ---------- RUANGAN STOK BOS ----------
let stokRuangRows = [];
let stokBahanRows = [];
const SATUAN_BAHAN_LIST = ['kg', 'g', 'mg', 'l', 'ml', 'pcs', 'butir', 'potong', 'slice'];
const SATUAN_BAHAN_INFO = {
  kg: { keluarga: 'berat', faktor: 1000000n },
  g: { keluarga: 'berat', faktor: 1000n },
  mg: { keluarga: 'berat', faktor: 1n },
  l: { keluarga: 'volume', faktor: 1000n },
  ml: { keluarga: 'volume', faktor: 1n },
  pcs: { keluarga: 'pcs', faktor: 1n },
  butir: { keluarga: 'butir', faktor: 1n },
  potong: { keluarga: 'potong', faktor: 1n },
  slice: { keluarga: 'slice', faktor: 1n },
};
const SATUAN_SINONIM_LAYAR = {
  kg: 'kg', kilo: 'kg', kilogram: 'kg', kgs: 'kg',
  g: 'g', gr: 'g', gram: 'g', grams: 'g',
  mg: 'mg', miligram: 'mg', milligram: 'mg', milligrams: 'mg',
  l: 'l', ltr: 'l', liter: 'l', litre: 'l', liters: 'l', litres: 'l',
  ml: 'ml', mililiter: 'ml', milliliter: 'ml', milliliters: 'ml',
  pcs: 'pcs', pc: 'pcs', piece: 'pcs', pieces: 'pcs',
  butir: 'butir', biji: 'butir', bj: 'butir',
  potong: 'potong', ptg: 'potong',
  slice: 'slice', slices: 'slice',
};
const BASIS_SCALE_DIGITS_LAYAR = 6;
function normalisasiSatuanLayar(v){
  let s = String(v ?? '').trim().toLowerCase().slice(0, 30);
  if(!s) return '';
  if(Object.prototype.hasOwnProperty.call(SATUAN_SINONIM_LAYAR, s)) return SATUAN_SINONIM_LAYAR[s];
  return s;
}
function isSatuanKnownLayar(v){
  let s = normalisasiSatuanLayar(v);
  return Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, s);
}
function labelSatuanLayar(v){
  let s = normalisasiSatuanLayar(v);
  if(!s) return String(v || '').trim();
  if(s === 'l') return TT('satuan_L', 'L');
  if(Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, s)) return TT('satuan_' + s, s);
  return s;
}
function formatAngkaStok(v){
  let n = Number(v);
  if(!Number.isFinite(n)) return '0';
  let r = Math.round(n * 1e6) / 1e6;
  return String(Object.is(r, -0) ? 0 : r);
}
function formatWaktuRiwayatStok(iso){
  if(!iso) return '-';
  try{
    return new Date(iso).toLocaleString(localeTanggalBos(), { timeZone: tzWarung(), day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }catch(_){
    return String(iso).slice(0, 16);
  }
}
if(typeof window !== 'undefined'){
  window.toggleTampilSisaKatalog = toggleTampilSisaKatalog;
}
// Modul Ruang Stok, Bahan Baku, Riwayat Stok, Resep, Tukar Cara Stok, & Periksa Pagi dipisah ke bos-stok.js (dimuat bertahap lewat ensureBosStokLoaded)

// Modul Grow AI dipisah ke bos-grow.js (dimuat lazy lewat ensureBosGrowLoaded)

// Modul Absensi, Jadwal Staf, Komisi, & Sinkron Menu Cabang dipisah ke bos-absensi.js (dimuat lazy lewat ensureBosAbsensiLoaded)
let negaraAktifBos = null;
function terapkanDindingNegaraBos(negaraKode){
  let cfg = _getNegaraConfigBos(negaraKode);
  if(!cfg) return;
  let lockedEl = document.getElementById('negaraWarungLocked');
  if(lockedEl) lockedEl.textContent = TT('cabang_negara_prefix','Negara:') + ' ' + cfg.nama + ' (' + cfg.kode_hp_label + ')';
  let inBank = document.getElementById('inBank');
  if(inBank) inBank.placeholder = cfg.contoh_bank;
  let inNoWa = document.getElementById('inNoWa');
  if(inNoWa) inNoWa.placeholder = cfg.contoh_wa;
  let inWaBos = document.getElementById('inputWaBos');
  if(inWaBos) inWaBos.placeholder = cfg.contoh_wa;
  let supHp = document.getElementById('supHpInput');
  if(supHp) supHp.placeholder = TT('contoh_prefix','Contoh:') + ' ' + cfg.contoh_hp;
  let akunNama = document.getElementById('akunNamaInput');
  if(akunNama) akunNama.placeholder = TT('contoh_prefix','Contoh:') + ' ' + cfg.contoh_akun_uang;
  if(typeof renderTimezoneOptionsBos === 'function') renderTimezoneOptionsBos(cfg.kode);
  if(typeof renderPajakOptionsBos === 'function') renderPajakOptionsBos(cfg.kode);
  if(typeof renderGatewayProviderOptionsBos === 'function'){
    if(_gwConfigState && _gwConfigState.loaded) _gwConfigState.negara = cfg.kode;
    renderGatewayProviderOptionsBos(cfg.kode, _gwConfigState && _gwConfigState.provider);
  }
  if(typeof window !== 'undefined' && typeof window.tampilMataUangBos === 'function'){
    window.tampilMataUangBos();
  }
  if(typeof renderCabangTierOptionsBos === 'function') renderCabangTierOptionsBos(cfg.kode);
  if(typeof renderCabangNegaraInfoBos === 'function') renderCabangNegaraInfoBos();
}
function renderCabangTierOptionsBos(negaraKode){
  let sel = document.getElementById('inCabangTier');
  if(!sel || typeof sel.querySelectorAll !== 'function') return;
  let kd = String(negaraKode || (typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(KODE) : '') || '').toUpperCase();
  let fmt = typeof window.formatHargaAdmin === 'function' ? function(rm){ return window.formatHargaAdmin(rm, kd); } : function(){ return ''; };
  let items = [
    { val: 'RM 29', nama: 'Starter', rm: 29, cb: 29 },
    { val: 'RM 59', nama: 'Business', rm: 59, cb: 59 },
    { val: 'RM 99', nama: 'Pro', rm: 99, cb: 99 }
  ];
  let curVal = sel.value || 'RM 29';
  let cbWord = TT('cabang_lbl_pendek', 'Cabang');
  let blnWord = TT('per_bln_short', 'bln');
  let optsHtml = items.map(function(it){
    let hUtama = fmt(it.rm);
    let hCabang = fmt(it.cb);
    let lbl = (hUtama && hUtama !== '-')
      ? (hUtama + ' — ' + it.nama + ' (' + cbWord + ' ' + hCabang + '/' + blnWord + ')')
      : it.nama;
    return '<option value="' + escAttr(it.val) + '">' + esc(lbl) + '</option>';
  }).join('');
  sel.innerHTML = optsHtml;
  sel.value = curVal;
}
function renderInfoNegaraBos(info){
  let cfg = _getNegaraConfigBos(info && info.negara);
  if(!cfg) return;
  terapkanDindingNegaraBos(cfg.kode);
  let infoEl = document.getElementById('negaraWarungInfo');
  if(!infoEl) return;
  infoEl.textContent = TT('negara_terkunci_info','Negara warung terkunci sejak dibuat dan tidak dapat diubah.');
}
async function muatNegaraBos(){
  if(!KODE) return null;
  try{
    let data = await apiPost('/api/negara/get', { kode_warung: KODE });
    if(data && data.ok){
      negaraAktifBos = data;
      try{ if(data.negara === 'ID' || data.negara === 'MY') localStorage.setItem('negara_' + KODE, JSON.stringify({ negara: data.negara })); }catch(_){}
      renderInfoNegaraBos(data);
      return data;
    }
  }catch(e){
    let infoEl = document.getElementById('negaraWarungInfo');
    if(infoEl) infoEl.textContent = TT('negara_gagal_muat','Gagal memuat negara kedai:') + ' ' + ((e && e.message) || e);
  }
  return null;
}
if(typeof window !== 'undefined'){
  window.muatNegaraBos = muatNegaraBos;
  window.terapkanDindingNegaraBos = terapkanDindingNegaraBos;
  window.renderPajakOptionsBos = renderPajakOptionsBos;
  window.renderTimezoneOptionsBos = renderTimezoneOptionsBos;
}

// Modul Supplier, Pembelian Bahan, & Hutang Supplier dipisah ke bos-supplier.js (dimuat lazy lewat ensureBosSupplierLoaded)
let akunUangBosRows = [];
let akunSummaryBos = null;

function _labelJenisAkun(jenis){
  if(jenis === 'bank') return TT('akun_jenis_bank', 'Bank');
  if(jenis === 'ewallet') return TT('akun_jenis_ewallet', 'E-wallet / QR');
  return TT('akun_jenis_kas', 'Kas Tunai');
}
function _buildAkunSelectHtml(selectedId, includeAuto){
  let active = akunUangBosRows.filter(a => a.aktif);
  let opts = [];
  if(includeAuto){
    opts.push('<option value="">' + esc(TT('akun_auto_opt', 'Ikut cara bayar (akun utama)')) + '</option>');
  }
  active.forEach(a => {
    let sel = (selectedId && a.id === selectedId) ? ' selected' : '';
    let tag = a.is_default ? ' (' + TT('akun_default_badge', 'Utama') + ')' : '';
    opts.push(`<option value="${esc(a.id)}"${sel}>${esc(a.nama)} — ${esc(_labelJenisAkun(a.jenis))}${esc(tag)}</option>`);
  });
  return opts.join('');
}
// Modul Akun Uang & Mutasi dipisah ke bos-akun-uang.js (dimuat lazy lewat ensureBosAkunUangLoaded)

// ============================================================
// PAKET 4 NOMOR 8 TAHAP 2: BIAYA & LAPORAN KEUANGAN
// ============================================================
let biayaKategoriBosRows = [];
let biayaBosRows = [];
let biayaSummaryBos = null;
let laporanLabaRugiBos = null;
let laporanArusKasBos = null;

function _getActiveKeuRange(){
  let today = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : new Date().toISOString().slice(0, 10);
  if(tanggalDari && tanggalSampai) return { dari: tanggalDari, sampai: tanggalSampai };
  let t = tanggalDipilih || today;
  return { dari: t, sampai: t };
}
function _labelKategoriBiaya(kode, fallbackNama){
  let k = String(kode || '').trim().toLowerCase();
  if(k === 'gaji') return TT('biaya_kat_gaji', 'Gaji');
  if(k === 'sewa') return TT('biaya_kat_sewa', 'Sewa');
  if(k === 'listrik') return TT('biaya_kat_listrik', 'Listrik');
  if(k === 'air') return TT('biaya_kat_air', 'Air');
  if(k === 'gas') return TT('biaya_kat_gas', 'Gas');
  if(k === 'transport') return TT('biaya_kat_transport', 'Transport');
  if(k === 'lain') return TT('biaya_kat_lain', 'Lain');
  return String(fallbackNama || kode || '-');
}
// Modul Biaya & Laporan Keuangan dipisah ke bos-biaya.js (dimuat lazy lewat ensureBosBiayaLoaded)

// Modul e-Invoice & MyInvois dipisah ke bos-einvoice.js (dimuat lazy lewat ensureBosEinvoiceLoaded)

// Modul Saluran Penjualan Manual dipisah ke bos-saluran.js (dimuat lazy lewat ensureBosSaluranLoaded)

const ORDER_TERBARU_LIPAT_LIMIT = 5;
let _orderTerbaruGroups = [];
let _orderTerbaruExpanded = 5;
let _orderTerbaruQuery = '';

function teksCariOrderTerbaruGrp(grp){
  if(!grp || !Array.isArray(grp.items)) return '';
  let parts = [grp.grup || ''];
  grp.items.forEach(o => {
    if(!o) return;
    parts.push(
      o.meja,
      o.menu,
      o.varian,
      o.status,
      o.bayar,
      o.pelayan,
      o.kasir,
      o.catatan,
      o.no_struk,
      o.saluran_nama,
      o.saluran_order_no,
      tanggalJakarta(o.created)
    );
  });
  return parts.map(v => String(v || '')).join(' ').toLowerCase();
}
function renderOrderTerbaruBos(){
  let el = document.getElementById('orderTerbaru');
  if(!el) return;
  let barEl = document.getElementById('barCariOrderTerbaru');
  let aksiEl = document.getElementById('aksiLipatOrderTerbaru');
  let metaEl = document.getElementById('metaOrderTerbaru');
  let btnEl = document.getElementById('btnToggleOrderTerbaru');
  let closeBtnEl = document.getElementById('btnTutupOrderTerbaru');
  let lipat = KMRiwayatLipat;
  let all = Array.isArray(_orderTerbaruGroups) ? _orderTerbaruGroups : [];
  let total = all.length;
  if(!total){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_order_terbaru','Belum ada pesanan pada periode ini.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, lipat.hitung(0, 0, _orderTerbaruExpanded, TT));
    return;
  }
  let q = String(_orderTerbaruQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(g => teksCariOrderTerbaruGrp(g).includes(q)) : all;
  let st = lipat.hitung(total, filtered.length, _orderTerbaruExpanded, TT);
  if(st.cariKosong){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_order_cari_kosong', 'Tidak ada pesanan yang cocok')) + '. ' + esc(TT('kosong_cari_hint','Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  _orderTerbaruMapBos = new Map();
  el.innerHTML = tampil.map((grp, idx) => {
    let shortKey = 'ob_' + idx;
    _orderTerbaruMapBos.set(shortKey, grp.items);
    let canReprint = grp.items.some(x => x && String(x.status || '').toLowerCase() === 'selesai');
    let safeKey = typeof escAttr === 'function' ? escAttr(shortKey) : esc(shortKey);
    let btnReprint = canReprint
      ? ` <button type="button" class="btn-ghost btn-sm no-print" style="min-height:30px;padding:4px 8px;font-size:12px" onclick="cetakUlangStrukBos('${safeKey}')">Cetak Ulang</button>`
      : '';
    if(grp.grup){
      let first = grp.items[0];
      let gTot = Math.round(grp.items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
      return `<div class="item riwayat-lipat-item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(first.meja)}</b> <span class="tag">🧾 ${esc(grp.grup)}</span> <small class="muted">${tanggalJakarta(first.created)}${first.bayar ? ' • ' + esc(first.bayar) : ''}</small></div><div style="display:flex;align-items:center;gap:6px"><b class="num">${FM(gTot)}</b>${btnReprint}</div></div><div style="margin-top:4px;font-size:12.5px">${grp.items.map(o => `<div>• ${esc(o.menu)} x${o.qty}${o.varian ? ` <span class="tag">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ' 🥡' : ''} — ${FM(o.total)}${o.catatan ? ' • 📝 ' + esc(o.catatan) : ''}</div>`).join('')}</div></div>`;
    }
    let o = grp.items[0];
    return `<div class="item riwayat-lipat-item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b>${o.varian ?` <span class="tag">${esc(o.varian)}</span>`: ''}${o.tipe === 'takeaway' ?` <span class="tag">🥡</span>`: ''}<br><small>${esc(o.status)} • ${FM(o.total)} • ${tanggalJakarta(o.created)}${o.bayar ? ' • ' + esc(o.bayar) : ''}${o.catatan ? ' • 📝 ' + esc(o.catatan) : ''}</small></div><div style="display:flex;align-items:center;gap:6px"><span class="tag">${esc(o.status)}</span>${btnReprint}</div></div>`;
  }).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariOrderTerbaruBos(val){
  let nextQ = String(val || '');
  if(nextQ !== _orderTerbaruQuery){
    _orderTerbaruQuery = nextQ;
    _orderTerbaruExpanded = KMRiwayatLipat.tutup();
  }
  renderOrderTerbaruBos();
}
function toggleLipatOrderTerbaruBos(){
  _orderTerbaruExpanded = KMRiwayatLipat.lanjut(_orderTerbaruExpanded);
  renderOrderTerbaruBos();
}
function tutupLipatOrderTerbaruBos(){
  _orderTerbaruExpanded = KMRiwayatLipat.tutup();
  renderOrderTerbaruBos();
}

if(typeof window !== 'undefined'){
  window.renderOrderTerbaruBos = renderOrderTerbaruBos;
  window.cariOrderTerbaruBos = cariOrderTerbaruBos;
  window.toggleLipatOrderTerbaruBos = toggleLipatOrderTerbaruBos;
  window.tutupLipatOrderTerbaruBos = tutupLipatOrderTerbaruBos;
  window.tampilPrinterBos = tampilPrinterBos;
  window.simpanPrinterBos = simpanPrinterBos;
  window.cetakUlangStrukBos = cetakUlangStrukBos;
  window.tutupStrukBos = tutupStrukBos;
  window.salinStrukBos = salinStrukBos;
  window.printStrukBos = printStrukBos;
  window.kirimRawBTBos = kirimRawBTBos;
  window.muatModeRestoranBos = muatModeRestoranBos;
  window.renderModeRestoranBos = renderModeRestoranBos;
  window.pilihModeRestoranUi = pilihModeRestoranUi;
  window.bukaPengaturanModeRestoran = bukaPengaturanModeRestoran;
  window.mintaSimpanModeRestoranBos = mintaSimpanModeRestoranBos;
  window.tutupModalKonfirmModeRestoran = tutupModalKonfirmModeRestoran;
  window.konfirmSimpanModeRestoranBos = konfirmSimpanModeRestoranBos;
  window.muatTampilkanPelayanBos = muatTampilkanPelayanBos;
  window.renderTampilkanPelayanBos = renderTampilkanPelayanBos;
  window.pilihTampilkanPelayanUi = pilihTampilkanPelayanUi;
  window.simpanTampilkanPelayanBos = simpanTampilkanPelayanBos;
  window.pilihKioskSetupCara = pilihKioskSetupCara;
  window.renderAktifkanKioskBos = renderAktifkanKioskBos;
  window.salinTautanKioskBos = salinTautanKioskBos;
  window.qrItems = qrItems;
  window.__kmPageBusy = function(){
    return { busy: false };
  };
}

const DEFAULT_MENU_KATEGORI_LIST = ['Makanan', 'Minuman', 'Snack', 'Dessert', 'Lainnya'];
function normalisasiDaftarKategoriMenu(list){
  let out = [];
  let seen = {};
  (Array.isArray(list) ? list : []).forEach(function(item){
    let s = String(item || '').trim().slice(0, 60);
    if(!s) return;
    let key = s.toLowerCase();
    if(seen[key]) return;
    seen[key] = true;
    out.push(s);
  });
  return out;
}
function getMenuKategoriListBos(){
  let kode = String(KODE || '').trim().toUpperCase();
  let raw = null;
  if(kode){
    try{
      let s = localStorage.getItem('km_menu_kategori_' + kode);
      if(s) raw = JSON.parse(s);
    }catch(_){}
  }
  let base = Array.isArray(raw) && raw.length ? raw : DEFAULT_MENU_KATEGORI_LIST;
  return normalisasiDaftarKategoriMenu(base);
}
function renderDatalistKategoriMenu(list){
  let dl = (typeof document !== 'undefined') ? document.getElementById('menuKategoriList') : null;
  if(!dl) return;
  let items = normalisasiDaftarKategoriMenu(Array.isArray(list) && list.length ? list : getMenuKategoriListBos());
  while(dl.firstChild) dl.removeChild(dl.firstChild);
  items.forEach(function(kat){
    let opt = document.createElement('option');
    opt.value = kat;
    dl.appendChild(opt);
  });
}
async function syncMenuKategoriDariServer(kodeOverride){
  let kode = String(kodeOverride || KODE || '').trim().toUpperCase();
  let list = getMenuKategoriListBos();
  if(kode && typeof window !== 'undefined' && typeof window.bacaSettingServer === 'function'){
    try{
      let srv = await window.bacaSettingServer('menu_kategori', kode);
      let arr = Array.isArray(srv) ? srv : (srv && Array.isArray(srv.list) ? srv.list : null);
      if(arr && arr.length){
        list = normalisasiDaftarKategoriMenu(DEFAULT_MENU_KATEGORI_LIST.concat(arr));
        try{ localStorage.setItem('km_menu_kategori_' + kode, JSON.stringify(list)); }catch(_){}
      }
    }catch(_){}
  }
  renderDatalistKategoriMenu(list);
  return list;
}
if(typeof window !== 'undefined'){
  window.getMenuKategoriListBos = getMenuKategoriListBos;
  window.renderDatalistKategoriMenu = renderDatalistKategoriMenu;
  window.syncMenuKategoriDariServer = syncMenuKategoriDariServer;
}

