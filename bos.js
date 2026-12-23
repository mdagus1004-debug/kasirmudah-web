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
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;bottom:74px;transform:translateX(-50%);z-index:9999;max-width:92vw;padding:10px 16px;border-radius:12px;font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.22);color:#fff;text-align:center;cursor:pointer;line-height:1.4';
      el.onclick = function(){ el.style.display = 'none'; };
      document.body.appendChild(el);
    }
    if(_bosToastTimer){ clearTimeout(_bosToastTimer); _bosToastTimer = null; }
    let bg = tipe === 'error' ? '#b91c1c' : (tipe === 'success' ? '#15803d' : '#1e293b');
    let ikon = tipe === 'error' ? '❌ ' : (tipe === 'success' ? '✅ ' : '⏳ ');
    el.style.background = bg;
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
function tanganiErrorBos(err, aksiLabel, btn){
  if(btn) setBtnSaveError(btn, TT('bos_belum_tersimpan','Belum tersimpan, coba lagi'));
  let is401 = !!(err && (err.status === 401 || (err.data && err.data.status === 401)));
  if(is401){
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
  let serverMsg = (err && err.data && (err.data.error || err.data.message)) || (err && err.message) || String(err || TT('bos_terjadi_kesalahan','Terjadi kesalahan'));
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
  try{ return new Date().toLocaleDateString('en-CA', { timeZone: typeof tzWarung === 'function' ? tzWarung() : 'Asia/Kuala_Lumpur' }); }
  catch(_){ return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }); }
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
return { tier: 'RM 99', maxDapur: 5, maxPelayan: 10, maxKasir: 5, maxStafDapur: 5, maxMeja: 999999, maxMenu: 999999 };
}
if(t === 'RM 59' || t.indexOf('59') !== -1){
return { tier: 'RM 59', maxDapur: 3, maxPelayan: 3, maxKasir: 2, maxStafDapur: 3, maxMeja: 30, maxMenu: 300 };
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
function bolehTampilAddonBtn(jenis, tierOpt){
let tier = tierOpt || getTierAktifBosCore();
if(tier === 'TRIAL') return false;
let j = String(jenis || '').trim().toLowerCase();
if(j === 'laporan' || j === 'backup' || j === 'offline') return false;
if(tier === 'RM 99'){
return j === 'pelayan' || j === 'kasir' || j === 'dapur' || j === '_tambahan_page';
}
return true;
}
function cekBolehAddonBos(jenis, mode){
let tier = getTierAktifBosCore();
let j = String(jenis || '').trim().toLowerCase();
let isQuotaAll = (j === 'pelayan' || j === 'kasir' || j === 'dapur' || j === 'meja' || j === 'menu');
let isQuotaDitawarkanRm99 = (j === 'pelayan' || j === 'kasir' || j === 'dapur');
if(j === 'laporan' || j === 'backup' || j === 'offline'){
return { ok: false, msg: 'Fitur ini sudah termasuk di semua paket.' };
}
if(tier === 'TRIAL'){
return { ok: false, msg: 'Paket TRIAL sudah termasuk semua fitur dan kuota.' };
}
if(tier === 'RM 99'){
let _h99Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(99, KODE) : '';
let _lblProCore = 'Pro' + (_h99Core ? ' (' + _h99Core + ')' : '');
if(mode === 'nav'){
if(isQuotaDitawarkanRm99) return { ok: true };
if(j === 'meja' || j === 'menu'){
return { ok: false, msg: 'Kuota ' + (j === 'meja' ? 'Meja' : 'Menu') + ' sudah tanpa batas pada paket ' + _lblProCore + '.' };
}
return { ok: false, msg: 'Paket ' + _lblProCore + ' sudah termasuk semua fitur.' };
}
if(!isQuotaAll){
return { ok: false, msg: 'Paket ' + _lblProCore + ' sudah termasuk semua fitur.' };
}
return { ok: true };
}
if(j === 'katalog' && tier !== 'RM 59'){
let _h59Core = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59, KODE) : '';
let _lblBusCore = 'Business' + (_h59Core ? ' (' + _h59Core + ')' : '');
return { ok: false, msg: 'Fitur Katalog hanya tersedia sebagai add-on untuk paket ' + _lblBusCore + '.' };
}
return { ok: true };
}
function terapkanVisibilitasBtnLockBos(tierOpt){
let tier = tierOpt || getTierAktifBosCore();
document.querySelectorAll('.btn-lock').forEach(function(b){
if(b.id === 'btnBeliKatalog') return;
let jenis = getJenisAddonFromBtn(b);
if(jenis){
b.style.display = bolehTampilAddonBtn(jenis, tier) ? '' : 'none';
}else{
b.style.display = tier === 'TRIAL' ? 'none' : '';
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
function updateBosTierBadge(tierAktif){
try{
let chip = document.querySelector('.pos-role-chip');
if(chip){
let t = String(tierAktif || 'RM 29').toUpperCase();
chip.textContent = (typeof window.formatTierLabelAdmin === 'function')
  ? window.formatTierLabelAdmin(t, KODE)
  : (t === 'TRIAL' ? 'Trial' : t);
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
existing.innerHTML = '<div><b>⚠️ Trial habis — Anda masih bisa melihat laporan</b><br><small>Masa trial 14 hari berakhir pada ' + esc(LISENSI.sampai_tanggal || '-') + '. Perpanjang paket untuk lanjut transaksi &amp; tambah data.</small></div><a href="perpanjang.html" class="btn-primary" style="text-decoration:none;white-space:nowrap">Perpanjang</a>';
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
existing.innerHTML = '<div><b>' + esc(TT('cabang_setup_banner_judul','Cabang ini masih status Setup')) + '</b><br><small>' + esc(TT('cabang_setup_banner_isi','Kamu bisa atur menu, meja, dapur & staf. Order dan katalog publik belum bisa diterima sampai paket diaktifkan.')) + '</small></div><a href="perpanjang.html?kode=' + encodeURIComponent(KODE || '') + '" class="btn-primary" style="text-decoration:none;white-space:nowrap">' + esc(TT('cabang_setup_banner_btn','Aktifkan Cabang')) + '</a>';
}catch(_){}
}
async function cekLisensiBos(){
LISENSI = await window.cekLisensi(KODE);
if(!LISENSI){
document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode warung tidak ditemukan: ' + KODE + '. Daftar pakai Gmail dulu.', '<button id="btnGantiKode" style="width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;border:0;font-weight:650">Ke Daftar</button>');
let bGanti = document.getElementById('btnGantiKode');
if(bGanti) bGanti.onclick = function(){ location.href = 'masuk.html'; };
throw new Error('Lisensi tidak aktif');
}
if(LISENSI._offlineDisplayOnly || LISENSI._displayOnly){
let infoHtml = 'Mode Offline (Tampilan Saja). Toko: <b>' + esc(LISENSI.nama_warung || LISENSI.kode_warung || KODE) + '</b> • Kode: <b>' + esc(LISENSI.kode_warung || KODE) + '</b> • Paket: <b>' + esc(LISENSI.tier || '-') + '</b>.<br><br>Koneksi internet wajib aktif untuk membuka Pemilik dan mengubah data.';
document.body.innerHTML = lisensiHTML('Mode Offline (Tampilan Saja)', infoHtml, '<button id="btnCobaOnlineBos" style="width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;border:0;font-weight:650">Coba Lagi</button>');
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
document.body.innerHTML = lisensiHTML(TT('lisensi_kedaluwarsa','Lisensi Kedaluwarsa'), 'Sampai: ' + esc(LISENSI.sampai_tanggal) + '<br><br><a href="perpanjang.html" style="display:block;width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;text-align:center;text-decoration:none;font-weight:650">Perpanjang</a>', '');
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
if(tierAktif === 'RM 99' || tierAktif === 'TRIAL'){
JATAH.katalog = 1;
let btnKat = document.getElementById('btnBeliKatalog');
if(btnKat) btnKat.style.display = 'none';
}
terapkanVisibilitasBtnLockBos(tierAktif);
updateBosTierBadge(tierAktif);
renderBannerTrialExpired();
renderBannerSetupBranch();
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
function bulatHargaPerNegara(v){
  let n = Number(v) || 0;
  let neg = (typeof window !== 'undefined' && typeof window.negaraWarungAktif === 'function')
    ? window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '')
    : '';
  return neg === 'ID' ? Math.round(n) : (Math.round(n * 100) / 100);
}
// Sengaja tanpa Math.max(0, ...) di bos: bos perlu membaca & menampilkan stok minus dari server (mis. menu_minus di semak pagi) untuk koreksi; cukup_porsi dijepit Math.max(0, ...) di pemanggilnya.
function parseStok(v){ if(v === null || v === undefined || v === '') return 0; return Math.floor(toAngka(v)); }
function tzWarung(){ return typeof window.getTimezoneWarung === 'function' ? window.getTimezoneWarung(KODE) : 'Asia/Kuala_Lumpur'; }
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
if(n > 0){ alert(n + ' ' + TT('bos_data_offline_terkirim','data offline terkirim.')); await loadAll(() => { renderRakit(); hitungOmset(); }); }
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
async function loadLogs(){
let el = document.getElementById('listLog'); if(!el) return; el.innerHTML = TT('loading','Memuat...');
try{
let r = await apiPost('/api/log/list', { kode_warung: KODE });
let d = r.rows || []; if(!d.length){ el.innerHTML = '<p class="muted">'+TT('belum_ada','Belum ada')+' log.</p>'; return; }
el.innerHTML = d.map(x => `<div class="item"><div><b>${esc(x.aksi)}</b><br><small>${esc(x.detail)}</small><br><small>${new Date(x.$createdAt).toLocaleString(localeTanggalBos(), { timeZone: tzWarung() })} • ${esc(x.oleh)}</small></div></div>`).join('');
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
return { id: id, meja: x.meja, menu: x.menu, menu_id: x.menu_id || '', qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: created, updatedAt: updatedAt, harga: toAngka(x.harga), total: toAngka(x.total), modal_snapshot: (x.modal_snapshot !== null && x.modal_snapshot !== undefined && x.modal_snapshot !== '' && Number.isFinite(Number(x.modal_snapshot))) ? Number(x.modal_snapshot) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', sebab: x.sebab || '', dibatalkan_oleh: x.dibatalkan_oleh || '', payment_parts: Array.isArray(x.payment_parts) ? x.payment_parts : [], catatan: meta.c || '', varian: meta.v || '', tipe: meta.tip || 'dine', grup: meta.g || '', meta: meta };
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
let tierLbl = (LISENSI && LISENSI.tier) ? (' • <span id="bosTierBadge" style="display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;' + (LISENSI.tier === 'TRIAL' ? 'background:#fef3c7;color:#92400e' : 'background:#eef2ff;color:#3730a3') + '">' + esc(LISENSI.tier) + (LISENSI.tier === 'TRIAL' ? '' : ' (' + esc(LISENSI.periode === 'tahunan' ? 'Tahunan' : 'Bulanan') + ')') + '</span>') : '';
let skEl = document.getElementById('statusKonek');
if(skEl) skEl.innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + tierLbl + ' • Pesanan (2 hari): ' + db.orders.length + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
let luEl = document.getElementById('lastUpdate');
if(luEl) luEl.innerText = 'Data per ' + formatWaktuBos(snapshotAtBos) + ' • Menu v' + versiMenuBos;
renderCacheStatusBos();
if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas, { versi_menu: versiMenuBos, kode: KODE });
try{ localStorage.setItem('km_cache_bos_' + KODE, JSON.stringify({ ...db, at: snapshotAtBos, versi_menu: versiMenuBos, cachedAt: snapshotAtBos })); }catch(e){}
updateCekOtomatis();
if(cb) cb();
if(mode === 'all' && typeof cekSemakPagiBos === 'function'){ cekSemakPagiBos(); }
if(mode === 'all' && typeof muatAbsensiBos === 'function'){ muatAbsensiBos(); }
if(mode === 'all' && typeof muatKomisiBos === 'function'){ muatKomisiBos(); }
if(mode === 'all' && typeof muatHutangRingkasanBos === 'function'){ muatHutangRingkasanBos().catch(function(){}); }
if(mode === 'all' && typeof muatAkunUangBos === 'function'){ muatAkunUangBos().catch(function(){}); }
if(mode === 'all' && typeof muatKeuanganBos === 'function'){ muatKeuanganBos().catch(function(){}); }
if(mode === 'all' && typeof muatEinvoiceBos === 'function'){ muatEinvoiceBos().catch(function(){}); }
if(mode === 'all' && typeof muatSaluranBos === 'function'){ muatSaluranBos().catch(function(){}); }
}catch(e){
if(e && e.status === 401){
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
  if(skErr) skErr.innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - data per ' + esc(formatWaktuBos(snapshotAtBos)) + ' (baca saja) • ' + esc(KODE);
  let luErr = document.getElementById('lastUpdate');
  if(luErr) luErr.innerText = 'Data per ' + formatWaktuBos(snapshotAtBos) + ' • Menu v' + versiMenuBos;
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
if(bs && bs.classList && !bs.classList.contains('hidden') && typeof window.muatRuangStok === 'function'){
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
  let cara = x.cara_stok === 'resep' ? 'resep' : 'porsi';
  let base = { id: x.$id || x.id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), d: x.dapur, stok: cara === 'resep' ? null : parseStok(x.stok), diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '', cara_stok: cara, tampil_sisa_katalog: cara === 'porsi' && Number(x.tampil_sisa_katalog) === 1 ? 1 : 0, ditandai_habis: Number(x.ditandai_habis) === 1, ditandai_habis_oleh: x.ditandai_habis_oleh || '', ditandai_habis_pada: x.ditandai_habis_pada || '' };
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
if(el) el.innerText = 'Terkunci. Coba lagi ' + (m > 0 ? m + ' menit ' : '') + d + ' detik.';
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
function bukaGateBos(){
localStorage.setItem('bos_pin_ok_' + KODE, '1');
localStorage.setItem('km_sesi_bos_' + KODE, '1');
localStorage.setItem('peran_dipilih', 'bos');
document.getElementById('pinGate').classList.add('hidden');
document.getElementById('bosContent').classList.remove('hidden');
hitungOmset();
setTimeout(autoArsip45Hari, 1500);
}
async function cekPin(){
if(cekKunciPin()) return;
let inp = document.getElementById('inputPin');
let input = (inp ? inp.value : '').trim();
let errEl = document.getElementById('pinError');
let btn = document.getElementById('btnBukaBos');
if(!/^\d{4}$/.test(input)){
  if(errEl) errEl.innerText = (!input && LISENSI && !LISENSI.has_pin_bos) ? 'Buat PIN Pemilik baru 4 angka dulu, isi di atas.' : 'PIN 4 angka!';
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
  await bootAuthenticatedBos();
}catch(e){
  if(e && e.data && e.data.noPinSet){
    try{
      await window.updatePinBos(KODE, input);
      if(LISENSI) LISENSI.has_pin_bos = true;
      localStorage.removeItem(gagalPinKey());
      if(inp) inp.value = '';
      await bootAuthenticatedBos();
      await tulisLog('PIN_BOS_BARU', 'PIN BOS dibuat pertama kali', '', '');
      return;
    }catch(e2){
      if(errEl) errEl.innerText = 'Gagal simpan PIN: ' + e2.message;
      return;
    }
  }
  if(e && e.status === 429){
    let sec = (e.data && e.data.retryAfterSec) || 60;
    localStorage.setItem(kunciPinKey(), String(Date.now() + sec * 1000));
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
if(!b){
  let msg = TT('bos_isi_pin_baru_4','Isi dulu PIN baru 4 angka!');
  if(infoEl) infoEl.innerText = msg;
  tampilFeedbackBos('error', msg);
  alert(msg);
  if(inp && typeof inp.focus === 'function') inp.focus();
  return;
}
if(!/^\d{4}$/.test(b)){
  let msg = TT('bos_pin_harus_4','PIN harus 4 angka!');
  if(infoEl) infoEl.innerText = msg;
  tampilFeedbackBos('error', msg);
  return alert(msg);
}
if(!confirm(TT('bos_konfirm_tukar_pin_a','Tukar PIN Pemilik jadi "') + b + TT('bos_konfirm_tukar_pin_b','"? Semua perangkat ikut PIN baru ini.'))) return;
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
if(infoEl) infoEl.innerText = TT('bos_menyimpan_pin_baru','Menyimpan PIN baru...');
tampilFeedbackBos('loading', TT('bos_menyimpan_pin_pemilik','Menyimpan PIN Pemilik baru...'));
try{
await window.updatePinBos(KODE, b);
if(LISENSI) LISENSI.has_pin_bos = true;
localStorage.removeItem('pin_bos_' + KODE);
localStorage.removeItem(gagalPinKey());
await tulisLog('GANTI_PIN_BOS', 'PIN BOS ditukar', '', '');
if(infoEl) infoEl.innerText = TT('bos_pin_baru_disimpan','PIN baru disimpan.');
if(inp) inp.value = '';
let okMsg = TT('bos_pin_pemilik_tersimpan','PIN Pemilik baru berhasil disimpan.');
tampilFeedbackBos('success', okMsg);
alert(okMsg);
}catch(e){
if(infoEl) infoEl.innerText = TT('bos_gagal_ganti_pin','Gagal ganti PIN') + ': ' + ((e && e.message) || 'Error');
tanganiErrorBos(e, TT('bos_gagal_ganti_pin','Gagal ganti PIN'), btn);
}finally{
setBtnBusy(btn, false);
}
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
'bos-katalog.js?v=13.0',
function(){ return typeof window.loadPengaturan === 'function' && typeof window.simpanPengaturanKatalog === 'function' && !window.simpanPengaturanKatalog.__kmLazyStub; },
TT('bos_gagal_muat_katalog','Gagal memuat pengaturan katalog. Periksa koneksi internet.')
);
}
if(typeof window !== 'undefined'){
window.ensureOtpBos = ensureOtpBos;
window.ensureBosKatalogLoaded = ensureBosKatalogLoaded;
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
if(!/^\d{4}$/.test(pinBaru)){ alert(TT('bos_isi_pin_baru_4','PIN Baru 4 angka!')); return; }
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
alert(TT('bos_pin_reset_ok','PIN baru disimpan. Silakan masuk pakai PIN baru.'));
document.getElementById('boxLupaPin').classList.add('hidden');
setVal('inputPin', '');
}catch(e){ alert(e.message); }
}
setTimeout(cekKunciPin, 500);
function gantiTabBos(t){
var map={dashboard:'bosDashboard',rakit:'bosRakit',stok:'bosStok',grow:'bosGrow',pengaturan:'bosPengaturan',log:'bosLog'};
Object.keys(map).forEach(function(k){ var el=document.getElementById(map[k]); if(el) el.classList.toggle('hidden', k!==t); });
['sideDashboard','sideRakit','sideStok','sideGrow','sidePengaturan','sideLog','barDashboard','barRakit','barStok','barGrow','barPengaturan','barLog','barLainnya'].forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.remove('active'); });
var act={dashboard:['sideDashboard','barDashboard'],rakit:['sideRakit','barRakit'],stok:['sideStok','barStok'],grow:['sideGrow','barGrow','barLainnya'],pengaturan:['sidePengaturan','barPengaturan'],log:['sideLog','barLog','barLainnya']};
(act[t]||[]).forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.add('active'); });
if(t === 'dashboard'){ hitungOmset(); if(typeof muatAbsensiBos === 'function') muatAbsensiBos(); if(typeof muatKomisiBos === 'function') muatKomisiBos(); if(typeof muatHutangRingkasanBos === 'function') muatHutangRingkasanBos().catch(function(){}); if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){}); if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){}); if(typeof muatEinvoiceBos === 'function') muatEinvoiceBos().catch(function(){}); if(typeof muatSaluranBos === 'function') muatSaluranBos().catch(function(){}); }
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
    if(_katInfoEl) _katInfoEl.textContent = (err && err.message) || TT('bos_gagal_muat_katalog','Gagal memuat pengaturan katalog. Periksa koneksi internet.');
  });
  renderQR(); muatNegaraBos(); muatGatewayBos(); muatMasalahPembayaranBos(); muatLoyaltyBos(); if(typeof muatEinvoiceConfigBos === 'function') muatEinvoiceConfigBos().catch(function(){}); if(typeof muatSaluranConfigBos === 'function') muatSaluranConfigBos().catch(function(){});
}
if(t === 'log') loadLogs();
}
async function terapkanTanggal(){
let v = document.getElementById('filterTanggal').value;
if(!v) return alert(TT('bos_pilih_tanggal','Pilih tanggal!'));
tanggalDipilih = v; tanggalDari = ''; tanggalSampai = '';
try{
  await Promise.all([
    muatOrdersLaporanBos(v, v),
    loadRingkasanOrderBos(v, dbOrdersCutoffIso),
    (typeof muatAbsensiBos === 'function' ? muatAbsensiBos() : Promise.resolve()),
    (typeof muatKomisiBos === 'function' ? muatKomisiBos() : Promise.resolve()),
    (typeof muatKeuanganBos === 'function' ? muatKeuanganBos() : Promise.resolve())
  ]);
}catch(e){ alert(TT('gagal','Gagal') + ': ' + e.message); }
hitungOmset();
}
async function terapkanRentang(){
let d = document.getElementById('filterDari').value, s = document.getElementById('filterSampai').value;
if(!d || !s) return alert(TT('bos_isi_dari_sampai','Isi Dari & Sampai!'));
if(d > s) return alert(TT('bos_dari_lebih_sampai','Tanggal Dari tidak boleh lebih besar dari Sampai!'));
tanggalDari = d; tanggalSampai = s; tanggalDipilih = '';
try{
  await Promise.all([
    muatOrdersLaporanBos(d, s),
    loadRingkasanOrderBos(d, dbOrdersCutoffIso),
    (typeof muatAbsensiBos === 'function' ? muatAbsensiBos() : Promise.resolve()),
    (typeof muatKomisiBos === 'function' ? muatKomisiBos() : Promise.resolve()),
    (typeof muatKeuanganBos === 'function' ? muatKeuanganBos() : Promise.resolve())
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
let hariIni = tanggalJakartaHariIni(0);
if(!ringkasanServerBos || ringkasanServerBos.tanggal !== hariIni){
  await loadRingkasanOrderBos(hariIni, dbOrdersCutoffIso);
}
if(typeof muatAbsensiBos === 'function') muatAbsensiBos();
if(typeof muatKomisiBos === 'function') muatKomisiBos();
if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){});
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
const GW_WEBHOOK_URL_PROD = 'https://kasirmudah.app/api/webhook/payment';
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
  let needsWhSecret = provider === 'billplz' || provider === 'xendit';
  let showExtra = provider !== 'xendit';
  let lblApi = document.getElementById('lblGwApiKey');
  let inApi = document.getElementById('gwApiKey');
  let whWrap = document.getElementById('gwWebhookSecretWrap');
  let lblWh = document.getElementById('lblGwWebhookSecret');
  let inWh = document.getElementById('gwWebhookSecret');
  let extraWrap = document.getElementById('gwExtraWrap');
  let lblExtra = document.getElementById('lblGwExtra');
  let inExtra = document.getElementById('gwExtra');

  if(provider === 'midtrans'){
    if(lblApi) lblApi.textContent = TT('gw_serverkey_midtrans_lbl','Server Key (Midtrans)');
    if(inApi) inApi.placeholder = TT('gw_serverkey_ph','Masukkan Server Key');
    if(lblExtra) lblExtra.textContent = TT('gw_extra_midtrans_lbl','Acquirer (opsional)');
    if(inExtra) inExtra.placeholder = TT('gw_extra_midtrans_ph','Contoh: gopay (boleh kosong)');
  } else if(provider === 'toyyibpay'){
    if(lblApi) lblApi.textContent = TT('gw_secretkey_toyyibpay_lbl','Secret Key (ToyyibPay)');
    if(inApi) inApi.placeholder = TT('gw_secretkey_toyyibpay_ph','Masukkan User Secret Key');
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

  let sameSavedProvider = _gwConfigState.loaded && _gwConfigState.provider === provider;
  let apiHint = document.getElementById('gwApiKeyHint');
  let whHint = document.getElementById('gwWebhookSecretHint');
  let extraHint = document.getElementById('gwExtraHint');
  let txtSaved = TT('gw_saved_hint','sudah tersimpan, isi hanya jika mau ganti');

  if(apiHint){
    apiHint.textContent = txtSaved;
    apiHint.classList.toggle('hidden', !(sameSavedProvider && _gwConfigState.has_api_key));
  }
  if(whHint){
    whHint.textContent = txtSaved;
    whHint.classList.toggle('hidden', !(needsWhSecret && sameSavedProvider && _gwConfigState.has_webhook_secret));
  }
  if(extraHint){
    extraHint.textContent = txtSaved;
    extraHint.classList.toggle('hidden', !(showExtra && sameSavedProvider && _gwConfigState.has_extra));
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
      updated_at: String(cfg.updated_at || ''),
    };
  }
  let elMode = document.getElementById('gwMode');
  let elAktif = document.getElementById('gwAktif');
  let elApi = document.getElementById('gwApiKey');
  let elWh = document.getElementById('gwWebhookSecret');
  let elExtra = document.getElementById('gwExtra');
  let elUrl = document.getElementById('gwWebhookUrl');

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

  let sameSaved = _gwConfigState.loaded && _gwConfigState.provider === provider;
  if(aktif && !apiKey && !(sameSaved && _gwConfigState.has_api_key)){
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
  if(provider === 'billplz' && aktif && !webhookSecret && !(sameSaved && _gwConfigState.has_webhook_secret)){
    let msg = TT('gw_wajib_billplz_wh','Webhook Secret (x_signature) Billplz wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(provider === 'billplz' && aktif && !extraVal && !(sameSaved && _gwConfigState.has_extra)){
    let msg = TT('gw_wajib_billplz_coll','collection_id Billplz wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(provider === 'toyyibpay' && aktif && !extraVal && !(sameSaved && _gwConfigState.has_extra)){
    let msg = TT('gw_wajib_toyyibpay_cat','Category Code ToyyibPay wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }
  if(provider === 'xendit' && aktif && !webhookSecret && !(sameSaved && _gwConfigState.has_webhook_secret)){
    let msg = TT('gw_wajib_xendit_wh','Webhook Verification Token Xendit wajib diisi.');
    _setGwInfo('error', msg);
    tampilFeedbackBos('error', msg);
    return;
  }

  let payload = { kode_warung: KODE, provider: provider, mode: mode, aktif: aktif };
  if(apiKey) payload.api_key = apiKey;
  if((provider === 'billplz' || provider === 'xendit') && webhookSecret) payload.webhook_secret = webhookSecret;
  if(extraVal && provider !== 'xendit'){
    payload.extra = provider === 'midtrans'
      ? { acquirer: extraVal }
      : (provider === 'toyyibpay' ? { category_code: extraVal } : { collection_id: extraVal });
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
    box.innerHTML = '<p class="muted" style="margin:6px 0 0">' + esc(TT('gw_issues_kosong','Tidak ada masalah pembayaran.')) + '</p>';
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
  let nominalUnit = Math.floor(Number(inp && inp.value) || 0);
  let nilaiTukarUnit = Number(inpTukar ? inpTukar.value : 0);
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
function resetCari(){ kataCari = ''; ordersCariBos = null; setVal('inputCari', ''); hitungOmset(); }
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
function kirimWaBos(){ let no = document.getElementById('inputWaBos').value.trim().replace(/[^0-9]/g, ''); if(!no) return alert(TT('bos_isi_no_wa','Isi nomor WA!')); localStorage.setItem('wa_bos_' + KODE, no); window.open('https://wa.me/' + no + '?text=' + encodeURIComponent(teksLaporan()), '_blank'); }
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
: '<p class="muted">' + TT('belum_ada_arsip','Belum ada rekap arsip bulanan.') + '</p>';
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
alert(TT('bos_arsip_45_ok_a','Berhasil! ') + res.count + TT('bos_arsip_45_ok_b',' order >45 hari sudah direkap & diarsipkan.'));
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
}
function isMenuContoh(m){
  return String((m && (m.id || m.$id)) || '').indexOf('contoh_') === 0;
}
function syncTombolMenuContoh(){
  if(typeof document === 'undefined' || !document.getElementById) return;
  let adaContoh = db.menus.some(isMenuContoh);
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
  if(!el) return;
  let cfg = _getNegaraConfigBos();
  let nama = cfg ? cfg.nama : '';
  el.textContent = TT('cabang_negara_prefix','Negara:') + ' ' + nama + ', ' + TT('cabang_negara_ikut_induk','mengikuti warung induk');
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
    el.innerHTML = `<p class="muted" style="margin:0">${esc(TT('cabang_kosong','Belum ada cabang lain.'))}</p>`;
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
  let infoEl = document.getElementById('cabangInfo');
  let nama = (nmEl ? nmEl.value : '').trim();
  let email = (emEl ? emEl.value : '').trim().toLowerCase() || emailBosCabangDefault;
  let tier = (tierEl && tierEl.value) ? String(tierEl.value).trim() : 'RM 29';
  if(!nama){ alert(TT('cabang_isi_nama_dulu','Isi nama cabang dulu.')); if(nmEl && typeof nmEl.focus === 'function') nmEl.focus(); return; }
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ alert(TT('cabang_email_tidak_valid','Email bos cabang tidak valid.')); if(emEl && typeof emEl.focus === 'function') emEl.focus(); return; }
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let r = await apiPost('/api/cabang/buat', { kode_warung: KODE, nama_cabang: nama, email_bos: email, tier: tier });
    let cb = r && r.cabang ? r.cabang : {};
    let ds = r && r.disalin ? r.disalin : {};
    let tierLabel = (typeof window.formatTierLabelAdmin === 'function') ? window.formatTierLabelAdmin(cb.tier || tier, KODE) : (cb.tier || tier);
    let hargaInfo = '';
    if(r && r.harga_bulanan){
      let _hCb = (typeof window.formatHargaAdmin === 'function') ? window.formatHargaAdmin(r.harga_bulanan, KODE) : '';
      if(_hCb && _hCb !== '-') hargaInfo = ' • ' + _hCb + '/bln';
    }
    let msg = TT('cabang_ok','Cabang berhasil dibuat:') + ' ' + (cb.kode_warung || '') + ' [' + tierLabel + hargaInfo + '] (' + (ds.menus || 0) + ' menu, ' + (ds.dapurs || 0) + ' dapur, ' + (ds.mejas || 0) + ' meja)';
    if(infoEl) infoEl.textContent = msg;
    if(nmEl) nmEl.value = '';
    await tulisLog('BIKIN_CABANG', (cb.nama_warung || nama) + ' (' + (cb.kode_warung || '') + ') ' + tierLabel + ' -> ' + email, '', '');
    await loadCabangBos();
    tampilFeedbackBos('success', msg);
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
alert(pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_dapur','Gagal tambah dapur'), btn); }
finally{ setBtnBusy(btn, false); }
return;
}
if(k === 'mejas'){
if(db.mejas.length >= JATAH.maxMeja){ if(isTrial || rm99){ alert(TT('bos_kuota_meja_penuh','Kuota Meja penuh.')); } else if(confirm(TT('bos_kuota_meja_habis','Kuota Meja habis') + ' (' + db.mejas.length + '/' + JATAH.maxMeja + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))){ beliTambah('meja'); } return; }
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
alert(pesanSukses);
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
alert(pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_staf','Gagal tambah staf'), btn); }
finally{ setBtnBusy(btn, false); }
return;
}
if(k === 'menus'){
if(db.menus.length >= JATAH.maxMenu){ if(isTrial || rm99){ alert(TT('bos_kuota_menu_penuh','Kuota Menu penuh.')); } else if(confirm(TT('bos_kuota_menu_habis','Kuota Menu habis') + ' (' + db.menus.length + '/' + JATAH.maxMenu + '). ' + TT('bos_tanya_tambah_kuota','Tambah kuota?'))){ beliTambah('menu'); } return; }
let nEl = document.getElementById('inMenuNama');
let hEl = document.getElementById('inMenuHarga');
let moEl = document.getElementById('inMenuModal');
let dEl = document.getElementById('inMenuDapur');
let n = (nEl ? nEl.value : '').trim();
let h = toAngka(hEl ? hEl.value : '');
let mo = 0;
let caraElPre = document.querySelector('input[name="inMenuCaraStok"]:checked');
if(!caraElPre || caraElPre.value !== 'resep') mo = Math.max(0, toAngka(moEl ? moEl.value : ''));
let d = dEl ? dEl.value : '';
if(!n){ let msgN = TT('bos_isi_nama_menu','Isi dulu nama menu!'); tampilFeedbackBos('error', msgN); alert(msgN); if(nEl && typeof nEl.focus === 'function') nEl.focus(); return; }
if(h <= 0){ let msgH = TT('bos_isi_harga_positif','Isi dulu harga jual (> 0)!'); tampilFeedbackBos('error', msgH); alert(msgH); if(hEl && typeof hEl.focus === 'function') hEl.focus(); return; }
if(!d){ let msgD = TT('bos_buat_dapur_dulu','Buat Dapur dulu!'); tampilFeedbackBos('error', msgD); alert(msgD); return; }
if(db.menus.some(m => m.n.toLowerCase() === n.toLowerCase())){ let msgDup = TT('bos_nama_menu_ada_a','Nama menu "') + n + TT('bos_sudah_ada_b','" sudah ada!'); tampilFeedbackBos('error', msgDup); return alert(msgDup); }
let caraEl = document.querySelector('input[name="inMenuCaraStok"]:checked');
let caraStok = caraEl ? String(caraEl.value || '').trim() : '';
if(caraStok !== 'porsi' && caraStok !== 'resep'){
  let msgCara = TT('wajib_pilih_cara_stok', 'Pilih Kira porsi atau Kira resep dulu.');
  tampilFeedbackBos('error', msgCara);
  alert(msgCara);
  return;
}
let stokEl = document.getElementById('inMenuStok');
let discEl = document.getElementById('inMenuDiskon');
let varEl = document.getElementById('inMenuVarian');
let imgEl = document.getElementById('inMenuGambar');
let stok = caraStok === 'resep' ? 0 : (stokEl && stokEl.value !== '' ? parseInt(stokEl.value, 10) : 0);
if(isNaN(stok) || stok < 0){ let msgSt = TT('bos_stok_awal_invalid','Stok awal tidak valid!'); tampilFeedbackBos('error', msgSt); return alert(msgSt); }
let disc = discEl && discEl.value !== '' ? parseInt(discEl.value, 10) : 0;
if(isNaN(disc) || disc < 0 || disc > 100){ let msgDc = TT('bos_diskon_invalid','Diskon harus 0 - 100%!'); tampilFeedbackBos('error', msgDc); return alert(msgDc); }
let imgVal = imgEl ? imgEl.value.trim() : '';
if(imgVal) setMenuImg(n, imgVal);
let tampilSisaEl = document.getElementById('inMenuTampilSisa');
let tampilSisa = (caraStok === 'porsi' && tampilSisaEl && tampilSisaEl.checked) ? 1 : 0;
let menuPayload = { nama: n, harga: bulatHargaPerNegara(h), modal: bulatHargaPerNegara(mo), dapur: d, kategori: 'Makanan', stok: stok, diskon: disc, cara_stok: caraStok, tampil_sisa_katalog: tampilSisa };
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menambah_menu','Menambahkan menu') + ' "' + n + '"...');
try{
if(imgVal){
  try{ await addDoc('menus', { ...menuPayload, foto_url: imgVal }); }
  catch(errImg){
    if(errImg && (errImg.status === 401 || (errImg.data && (errImg.data.kode === 'kuota_penuh' || errImg.data.quotaFull === true)))) throw errImg;
    await addDoc('menus', menuPayload);
  }
} else {
  await addDoc('menus', menuPayload);
}
if(varEl && varEl.value.trim() && typeof window.parseMenuVarianString === 'function' && typeof window.simpanMenuVarianKeServer === 'function'){
  let parsedVars = window.parseMenuVarianString(varEl.value);
  if(parsedVars.length){
    let vMap = window.getMenuVarianMap ? window.getMenuVarianMap(KODE) : {};
    vMap[n] = parsedVars;
    await window.simpanMenuVarianKeServer(vMap, KODE);
  }
}
await tulisLog('TAMBAH_MENU', n + ' harga ' + FM(h) + ' cara ' + caraStok + ' stok ' + stok + ' diskon ' + disc + '%', '', '');
if(nEl) nEl.value = ''; if(hEl) hEl.value = ''; if(moEl) moEl.value = '';
if(stokEl) stokEl.value = ''; if(discEl) discEl.value = ''; if(varEl) varEl.value = ''; if(imgEl) imgEl.value = '';
document.querySelectorAll('input[name="inMenuCaraStok"]').forEach(function(r){ r.checked = false; });
onChangeCaraStokMenu();
pesanSukses = TT('menu','Menu') + ' "' + n + '" ' + TT('bos_berhasil_ditambah','berhasil ditambahkan.');
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
tampilFeedbackBos('success', pesanSukses);
alert(pesanSukses);
}catch(e){ tanganiErrorBos(e, TT('bos_gagal_tambah_menu','Gagal tambah menu'), btn); }
finally{ setBtnBusy(btn, false); }
}
}
function onChangeCaraStokMenu(){
  let sel = document.querySelector('input[name="inMenuCaraStok"]:checked');
  let val = sel ? sel.value : '';
  let stokEl = document.getElementById('inMenuStok');
  let modalEl = document.getElementById('inMenuModal');
  let infoModalEl = document.getElementById('infoModalResepAuto');
  let wrapTampil = document.getElementById('wrapTampilSisaKatalog');
  let chkTampil = document.getElementById('inMenuTampilSisa');
  if(stokEl){
    if(val === 'resep'){
      stokEl.value = '';
      stokEl.style.display = 'none';
    } else {
      stokEl.style.display = '';
    }
  }
  if(modalEl){
    if(val === 'resep'){
      modalEl.value = '';
      modalEl.disabled = true;
      modalEl.style.display = 'none';
    } else {
      modalEl.disabled = false;
      modalEl.style.display = '';
    }
  }
  if(infoModalEl){
    if(val === 'resep') infoModalEl.classList.remove('hidden');
    else infoModalEl.classList.add('hidden');
  }
  if(wrapTampil){
    if(val === 'porsi'){
      wrapTampil.classList.remove('hidden');
    } else {
      wrapTampil.classList.add('hidden');
      if(chkTampil) chkTampil.checked = false;
    }
  }
}
async function toggleTampilSisaKatalog(menuId, checked, cbEl){
  let m = db.menus.find(x => x.id === menuId) || stokRuangRows.find(x => x.id === menuId);
  if(!m || m.cara_stok === 'resep'){
    if(cbEl) cbEl.checked = false;
    return;
  }
  let nextVal = checked ? 1 : 0;
  try{
    await apiPost('/api/menu/update', { kode_warung: KODE, id: menuId, data: { tampil_sisa_katalog: nextVal } });
    let dm = db.menus.find(x => x.id === menuId); if(dm) dm.tampil_sisa_katalog = nextVal;
    let sm = stokRuangRows.find(x => x.id === menuId); if(sm) sm.tampil_sisa_katalog = nextVal;
    tampilFeedbackBos('success', (m.n || m.nama || '') + ' • ' + TT('tampilkan_sisa_katalog', 'Tampilkan sisa di katalog'));
  }catch(e){
    if(cbEl) cbEl.checked = !checked;
    tanganiErrorBos(e, TT('bos_gagal_ubah_sisa','Gagal ubah saklar sisa katalog'), null);
  }
}
async function toggleMenuHabisBos(menuId, habis, btnEl){
  let m = db.menus.find(x => x.id === menuId); if(!m) return;
  setBtnBusy(btnEl, true, '...');
  try{
    await apiPost('/api/menu/habis', { kode_warung: KODE, menu_id: menuId, habis: !!habis });
    if((await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus')) === false) return;
    tampilFeedbackBos('success', m.n + ' • ' + (habis ? TT('menu_ditandai_habis', 'Ditandai habis') : TT('buka_lagi', 'Buka lagi')));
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
async function editMenu(id, btnEl){
let btn = resolveActionBtn(btnEl);
let l = db.menus.find(x => x.id === id);
if(!l){ alert(TT('bos_menu_tidak_ditemukan','Menu tidak ditemukan.')); return; }
let nama = prompt(TT('nama_menu','Nama') + ':', l.n); if(nama === null) return; if(!nama.trim()){ let m1 = TT('bos_isi_nama_menu','Isi dulu nama menu!'); tampilFeedbackBos('error', m1); return alert(m1); }
let hRaw = prompt(TT('harga_jual','Harga') + ':', l.h); if(hRaw === null) return; if(!String(hRaw).trim()){ let m2 = TT('bos_isi_harga_menu','Isi dulu harga menu!'); tampilFeedbackBos('error', m2); return alert(m2); } let h = toAngka(hRaw); if(isNaN(h) || h <= 0){ let m3 = TT('bos_harga_lebih_0','Harga harus lebih dari 0!'); tampilFeedbackBos('error', m3); return alert(m3); }
let isResepEdit = l.cara_stok === 'resep';
let mo = isResepEdit ? (l.modal || 0) : null;
if(!isResepEdit){
  let moRaw = prompt(TT('modal','Modal') + ':', l.modal || 0); if(moRaw === null) return; mo = Math.max(0, toAngka(moRaw));
}
let stok = isResepEdit ? 0 : null;
if(!isResepEdit){
  let stokRaw = prompt(TT('stok','Stok') + ':', l.stok); if(stokRaw === null) return; if(!String(stokRaw).trim()){ let m4 = TT('bos_isi_stok_menu','Isi dulu stok menu!'); tampilFeedbackBos('error', m4); return alert(m4); } stok = parseInt(stokRaw, 10); if(isNaN(stok) || stok < 0){ let m5 = TT('bos_stok_invalid','Stok tidak valid!'); tampilFeedbackBos('error', m5); return alert(m5); }
}
let discRaw = prompt(TT('bos_diskon_prompt','Diskon %:'), l.diskon || 0); if(discRaw === null) return; let disc = String(discRaw).trim() === '' ? 0 : parseInt(discRaw, 10); if(isNaN(disc) || disc < 0 || disc > 100){ let m6 = TT('bos_diskon_invalid','Diskon harus 0 - 100%!'); tampilFeedbackBos('error', m6); return alert(m6); }
let d = prompt(TT('dapur','Dapur') + ':', l.d); if(d === null) return; if(!d.trim()){ let m7 = TT('bos_isi_nama_dapur','Isi dulu nama dapur!'); tampilFeedbackBos('error', m7); return alert(m7); }
let curVarStr = (typeof window.getMenuVarianList === 'function' && typeof window.formatMenuVarianString === 'function')
? window.formatMenuVarianString(window.getMenuVarianList(l.n, KODE))
: '';
let varRaw = prompt(TT('varian_opsional','Varian / Topping (opsional):'), curVarStr);
let newName = nama.trim();
setBtnBusy(btn, true, TT('bos_menyimpan','Menyimpan...'));
tampilFeedbackBos('loading', TT('bos_menyimpan_menu','Menyimpan perubahan menu') + ' "' + newName + '"...');
try{
let updPayload = isResepEdit
  ? { nama: newName, harga: bulatHargaPerNegara(h), dapur: d.trim(), diskon: disc }
  : { nama: newName, harga: bulatHargaPerNegara(h), modal: bulatHargaPerNegara(mo), dapur: d.trim(), stok: stok, diskon: disc };
await updDoc('menus', id, updPayload);
if(varRaw !== null && typeof window.parseMenuVarianString === 'function' && typeof window.simpanMenuVarianKeServer === 'function'){
let vMap = window.getMenuVarianMap ? window.getMenuVarianMap(KODE) : {};
if(newName !== l.n) delete vMap[l.n];
let parsedVars = window.parseMenuVarianString(varRaw);
if(parsedVars.length) vMap[newName] = parsedVars;
else delete vMap[newName];
await window.simpanMenuVarianKeServer(vMap, KODE);
}
await tulisLog('EDIT_MENU', l.n + ' harga ' + l.h + ' -> ' + h + ' modal ' + l.modal + ' -> ' + mo + ' stok ' + l.stok + ' -> ' + stok + ' diskon ' + l.diskon + '% -> ' + disc + '% dapur ' + l.d + ' -> ' + d.trim(), String(l.h), String(h));
if((await loadAll(() => { renderRakit(); hitungOmset(); })) === false) return;
let msg = TT('menu','Menu') + ' "' + newName + '" ' + TT('bos_berhasil_diubah','berhasil diperbarui.');
tampilFeedbackBos('success', msg);
alert(msg);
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
function updateCekOtomatis(){
let warnings = [];
if(!db.dapurs.length) warnings.push('Belum ada Dapur.');
if(!db.menus.length) warnings.push('Belum ada Menu.');
if(!db.mejas.length) warnings.push('Belum ada Meja.');
if(!db.stafs.some(s => s.p === 'Pelayan' || s.p === 'Bos')) warnings.push('Belum ada Pelayan.');
if(!db.stafs.some(s => s.p === 'Kasir' || s.p === 'Bos')) warnings.push('Belum ada Kasir.');
let dapurNames = new Set(db.dapurs.map(d => d.nama));
let orphanMenus = db.menus.filter(m => !dapurNames.has(m.d)).map(m => m.n + ' (' + m.d + ')');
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
document.getElementById('countDapur').innerText = db.dapurs.length + ' / ' + JATAH.maxDapur + ' Dapur';
document.getElementById('countMenu').innerText = db.menus.length + ' / ' + fmtMaxKuota(JATAH.maxMenu) + ' Menu';
document.getElementById('countMeja').innerText = db.mejas.length + ' / ' + fmtMaxKuota(JATAH.maxMeja) + ' Meja';
document.getElementById('countStaf').innerText = db.stafs.length + ' Staf';
let jD = document.getElementById('infoJatahDapur'); if(jD) jD.innerHTML = 'Kuota: ' + db.dapurs.length + '/' + JATAH.maxDapur + ' Dapur. ' + (!isTrial && db.dapurs.length >= JATAH.maxDapur ? '<button class="btn-ghost" onclick="beliTambah(\'dapur\')">🔒 Tambah Kuota</button>' : '');
let jS = document.getElementById('infoJatahStaf');
if(jS){ let p = db.stafs.filter(s => s.p === 'Pelayan').length, k = db.stafs.filter(s => s.p === 'Kasir').length, d = db.stafs.filter(s => s.p === 'Dapur').length; jS.innerHTML = 'Kuota: Pelayan ' + p + '/' + JATAH.maxPelayan + ' ' + (!isTrial && p >= JATAH.maxPelayan ? '<button class="btn-ghost" onclick="beliTambah(\'pelayan\')">🔒 Tambah Kuota</button>' : '') + ' • Kasir ' + k + '/' + JATAH.maxKasir + ' ' + (!isTrial && k >= JATAH.maxKasir ? '<button class="btn-ghost" onclick="beliTambah(\'kasir\')">🔒 Tambah Kuota</button>' : '') + ' • Dapur ' + d + '/' + JATAH.maxStafDapur; }
let jM = document.getElementById('infoJatahMeja'); if(jM) jM.innerHTML = 'Kuota: ' + db.mejas.length + '/' + fmtMaxKuota(JATAH.maxMeja) + ' Meja. ' + (!isTrial && !rm99 && db.mejas.length >= JATAH.maxMeja ? '<button class="btn-ghost" onclick="beliTambah(\'meja\')">🔒 Tambah Kuota</button>' : '');
document.getElementById('listDapur').innerHTML = db.dapurs.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('dapurs','${x.id}',this)">${TT('hapus','Hapus')}</button></div>`).join('');
document.getElementById('listMenu').innerHTML = db.menus.map(x => {
let vars = typeof window.getMenuVarianList === 'function' ? window.getMenuVarianList(x.n, KODE) : [];
let varInfo = vars.length ? `<br><small class="muted">🏷️ ${esc(vars.map(v => v.nama + (v.tambah > 0 ? ' (+' + FM(v.tambah) + ')' : '')).join(', '))}</small>` : '';
let isResep = x.cara_stok === 'resep';
let caraLbl = isResep ? TT('kira_resep', 'Kira resep') : TT('kira_porsi', 'Kira porsi');
let habisBadge = x.ditandai_habis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : '';
let berbagiBadge = isResep && x.berbagi ? ` <span class="tag" style="font-size:10px">${esc(TT('berbagi', 'Berbagi'))}</span>` : '';
let pembatasInfo = isResep && Array.isArray(x.pembatas) && x.pembatas.length ? ` • ${esc(TT('menu_pembatas_label', 'Pembatas'))}: <b>${esc(x.pembatas.join(', '))}</b>` : '';
let stokQtyTampil = isResep && x.cukup_porsi !== null && x.cukup_porsi !== undefined ? x.cukup_porsi : x.stok;
let stokInfo = isResep
  ? `${esc(TT('cukup_porsi', 'Cukup'))}: <b class="${stokQtyTampil <= 5 ? 'text-danger' : 'text-success'}">${stokQtyTampil}</b>${stokQtyTampil <= 0 ? ' ' + TT('stok_habis','HABIS') : stokQtyTampil <= 5 ? ' ' + TT('stok_mau_habis','MAU HABIS') : ''}${pembatasInfo}`
  : `${TT('stok','Stok')}: <b class="${x.stok <= 5 ? 'text-danger' : 'text-success'}">${x.stok}</b>${x.stok <= 0 ? ' ' + TT('stok_habis','HABIS') : x.stok <= 5 ? ' ' + TT('stok_mau_habis','MAU HABIS') : ''}`;
let switchSisa = !isResep
  ? `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;margin:4px 0 0;cursor:pointer"><input type="checkbox" style="width:auto;margin:0"${Number(x.tampil_sisa_katalog) === 1 ? ' checked' : ''} onchange="toggleTampilSisaKatalog('${esc(x.id)}',this.checked,this)"><span>${esc(TT('tampilkan_sisa_katalog','Tampilkan sisa di katalog'))}</span></label>`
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
return `<div class="item"><div style="display:flex;align-items:center;gap:10px"><img src="${esc(getMenuImg(x.n))}" alt="${esc(x.n)}" style="width:42px;height:42px;border-radius:8px;object-fit:cover;border:1px solid #e8e2d9" onerror="this.onerror=null;this.src='${esc(defaultMenuSvg(x.n))}'"><div><b>${esc(x.n)} ${isMenuContoh(x) ? '<span class="tag" style="font-size:10px">' + esc(TT('menu_contoh_badge','Contoh')) + '</span> ' : ''}${x.diskon > 0 ? '<span class="text-danger">- ' + x.diskon + '%</span>' : ''}${marginBadge}${habisBadge}${berbagiBadge}</b><br><small>${FM(x.h)} • ${modalInfoHtml}${marginLineHtml} • ${esc(x.d)} • ${esc(caraLbl)} • ${stokInfo}</small>${switchSisa ? '<br>' + switchSisa : ''}${varInfo}</div></div><div class="aksi">${btnHabis}${btnTukar}<button class="btn-primary" onclick="tambahStok('${x.id}',this)">${TT('tambah_stok','+Stok')}</button><button class="btn-ghost" onclick="editMenu('${x.id}',this)">${TT('edit','Edit')}</button><button class="btn-ghost" onclick="hapus('menus','${x.id}',this)">${TT('hapus','Hapus')}</button></div></div>`;
}).join('');
document.getElementById('listMeja').innerHTML = db.mejas.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('mejas','${x.id}',this)">${TT('hapus','Hapus')}</button></div>`).join('');
document.getElementById('listStaf').innerHTML = db.stafs.map(x => `<div class="item"><div><b>${esc(x.n)}</b><br><small>${esc(x.p)} ${x.dapur ? '• ' + esc(x.dapur) : ''} • PIN: <b>${(x.hasPin || x.pin) ? '••••' : '-'}</b>${Number(x.komisiPersen) > 0 ? ' • Komisi: <b>' + esc(Number(x.komisiPersen)) + '%</b>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="editStaf('${x.id}',this)">${TT('edit_pin_dapur','Edit PIN/Dapur')}</button><button class="btn-ghost" onclick="hapus('stafs','${x.id}',this)">${TT('hapus','Hapus')}</button></div></div>`).join('');
document.getElementById('inMenuDapur').innerHTML = db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') || '<option value="">Buat Dapur Dulu</option>';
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
items.push({ judul: 'PELAYAN', sub: 'PELAYAN • ' + KODE, url: baseUrl() + 'pelayan.html?kode=' + encodeURIComponent(KODE) + '&lock=1' + devParam });
return items;
}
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
function renderQR(){
let el = document.getElementById('qrList'); if(!el) return; let items = qrItems();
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
function getQrSrc(i){ let img = document.querySelector('#qrBox' + i + ' img'); if(img && img.src) return img.src; let canvas = document.querySelector('#qrBox' + i + ' canvas'); return canvas ? canvas.toDataURL('image/png') : ''; }
function printSatuQR(i){
let it = qrItems()[i]; if(!it) return; let src = getQrSrc(i);
if(!src) return alert(TT('qr_belum_siap','QR belum siap dimuat. Pastikan koneksi internet aktif lalu tekan Coba Lagi.'));
let w = window.open('', '_blank'); if(!w) return alert(TT('bos_popup_diblokir','Popup diblokir browser. Izinkan popup untuk mencetak QR.'));
w.document.write('<html><head><title>' + esc(it.judul) + '</title></head><body style="text-align:center;font-family:sans-serif"><h1>' + esc(it.judul) + '</h1><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + src + '" style="width:300px;height:300px"><p>Scan untuk buka ' + esc(it.judul) + '</p></body></html>'); w.document.close(); setTimeout(function(){ w.print(); }, 500);
}
function printSemuaQR(){
let items = qrItems();
let srcs = items.map((_, i) => getQrSrc(i));
if(!srcs.some(Boolean)) return alert(TT('qr_belum_siap','QR belum siap dimuat. Pastikan koneksi internet aktif lalu tekan Coba Lagi.'));
let html = items.map((it, i) => { let src = srcs[i]; if(!src) return ''; return '<div style="display:inline-block;width:45%;border:2px dashed #999;margin:10px;padding:14px;text-align:center"><h2>' + esc(it.judul) + '</h2><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + src + '" style="width:220px;height:220px"><p>Scan untuk buka ' + esc(it.judul) + '</p></div>'; }).join('');
let w = window.open('', '_blank'); if(!w) return alert(TT('bos_popup_diblokir','Popup diblokir browser. Izinkan popup untuk mencetak QR.'));
w.document.write('<html><head><title>QR ' + esc(KODE) + '</title></head><body style="text-align:center;font-family:sans-serif">' + html + '</body></html>'); w.document.close(); setTimeout(function(){ w.print(); }, 500);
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
}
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
document.getElementById('bandingBulan').innerText = omsetBulanLalu === 0 ? 'Bulan lalu ' + FM(0) : (diffB >= 0 ? 'Naik ' + FM(diffB) : 'Turun ' + FM(Math.abs(diffB)));
document.getElementById('omsetTotal').innerText = 'Total semua: ' + FM(omsetTotal);
document.getElementById('infoBatal').innerText = 'Batal: ' + batalHari;
document.getElementById('orderBelum').innerText = belum.length;
document.getElementById('modalHariIni').innerText = FM(modalHari);
document.getElementById('untungHariIni').innerText = FM(untungHari);
document.getElementById('persenUntung').innerText = 'Untung ' + persen + '%';
document.getElementById('totalPorsi').innerText = totalPorsi;
document.getElementById('rataOrder').innerText = FM(rata);
document.getElementById('totalItemInfo').innerText = totalPorsi + ' porsi / ' + orderHari + ' pesanan';
document.getElementById('biayaInfo').innerText = TT('biaya_total_lbl','Total Biaya') + ': ' + FM(totalBiaya);
document.getElementById('untungBersihInfo').innerText = TT('untung_bersih','Laba Bersih') + ': ' + FM(untungBersih);
document.getElementById('untungBersihBox').innerText = FM(untungBersih);
document.getElementById('biayaBox').innerText = TT('biaya','Biaya') + ' ' + FM(totalBiaya);
let mejaTop = Object.entries(hitungMeja).sort((a, b) => b[1] - a[1])[0];
document.getElementById('mejaRamai').innerText = 'Meja ramai: ' + (mejaTop ? mejaTop[0] : '-');
let diff = omsetHari - omsetKem;
document.getElementById('bandingHari').innerText = omsetKem === 0 ? 'Banding: Sehari sebelumnya ' + FM(0) : (diff >= 0 ? 'Naik ' + FM(diff) : 'Turun ' + FM(Math.abs(diff)));
let target = toAngka(localStorage.getItem('target_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0))) || '0');
setVal('inputTarget', target || '');
let pctT = target > 0 ? Math.min(100, Math.round((omsetHari / target) * 100)) : 0;
let elTargetInfo = document.getElementById('targetInfo'); if(elTargetInfo) elTargetInfo.innerText = target > 0 ? 'Target: ' + FM(target) + ' • ' + pctT + '%' : 'Target: Belum diisi';
let elTargetBar = document.getElementById('targetBar'); if(elTargetBar) elTargetBar.style.width = pctT + '%';
let elTargetSisa = document.getElementById('targetSisa'); if(elTargetSisa) elTargetSisa.innerText = target > 0 ? (omsetHari >= target ? 'Tercapai!' : 'Kurang ' + FM(target - omsetHari)) : 'Isi target dulu.';
let tglAktif = tanggalDipilih || tanggalJakartaHariIni(0);
let kKey = 'harian_' + KODE + '_' + tglAktif;
let kasAwal = toAngka(localStorage.getItem('kasAwal_' + kKey) || '0'); let kasFisikRaw = localStorage.getItem('kasFisik_' + kKey); let kasFisik = kasFisikRaw === null ? '' : toAngka(kasFisikRaw);
let shiftText = '';
try{
let sh = JSON.parse(localStorage.getItem('km_shift_' + KODE + '_' + tglAktif) || 'null');
if(sh && (sh.kasAwal || sh.kasFisik)){
shiftText = ' • Shift Kasir (' + (sh.kasir || '-') + '): Awal ' + FM(sh.kasAwal || 0) + ', Fisik ' + FM(sh.kasFisik || 0);
}
}catch(e){}
setVal('inputKasAwal', kasAwal || ''); setVal('inputKasFisik', kasFisikRaw === null ? '' : kasFisik);
let tunaiHari = hitungBayar['Tunai'] || 0; let harusnya = kasAwal + tunaiHari;
let elKasInfo = document.getElementById('kasInfo'); if(elKasInfo) elKasInfo.innerText = 'Kas Awal ' + FM(kasAwal) + ' • Tunai ' + FM(tunaiHari) + ' • Harusnya ' + FM(harusnya) + ' • Selisih: ' + (kasFisikRaw === null ? '-' : FM(kasFisik - harusnya)) + shiftText;
let waSaved = localStorage.getItem('wa_bos_' + KODE) || ''; if(waSaved) setVal('inputWaBos', waSaved);
let bayarEntries = Object.entries(hitungBayar).sort((a, b) => b[1] - a[1]); let maxBayar = bayarEntries.length ? Math.max(bayarEntries[0][1], 1) : 1;
document.getElementById('bayarList').innerHTML = bayarEntries.length ? bayarEntries.map(([n, v]) => { let p = Math.max(0, Math.min(100, Math.round((v / maxBayar) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${FM(v)}</b></div>`; }).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
let max7 = Math.max(...Object.values(omset7), 1);
document.getElementById('grafik7Hari').innerHTML = Object.entries(omset7).map(([tgl, v]) => { let p = Math.max(0, Math.min(100, Math.round((v / max7) * 100))); return `<div class="bar-row"><span>${tgl}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${FM(v)}</b></div>`; }).join('');
let jamEntries = Object.entries(hitungJam).sort((a, b) => b[1] - a[1]).slice(0, 5); let maxJam = jamEntries.length ? Math.max(jamEntries[0][1], 1) : 1; let jamZona = esc(tzLabelShort(tzWarung()));
document.getElementById('jamRamaiList').innerHTML = jamEntries.length ? jamEntries.map(([j, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / maxJam) * 100))); return `<div class="bar-row"><span>${esc(j)} ${jamZona}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q} order</b></div>`; }).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
let top = Object.entries(hitungMenu).sort((a, b) => b[1] - a[1]).slice(0, 5); let max = top.length ? Math.max(top[0][1], 1) : 1;
document.getElementById('topMenuList').innerHTML = top.length ? top.map(([n, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / max) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`; }).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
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
}).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
let untungText = untungArr.length ? 'Untung Per Menu:\n' + untungArr.slice(0, 5).map(([n, d]) => '- ' + n + ': ' + d.qty + 'x, ' + FM(d.untung)).join('\n') + '\n' : '';
let sepi = db.menus.filter(m => !hitungMenu[m.n]).map(m => m.n);
document.getElementById('menuSepiList').innerHTML = sepi.length ? sepi.map(n => `<div class="item"><b>${esc(n)}</b><span class="muted">0x</span></div>`).join('') : '<p class="muted">-</p>';
let topStaf = Object.entries(hitungStaf).sort((a, b) => b[1] - a[1]).slice(0, 5); let maxS = topStaf.length ? Math.max(topStaf[0][1], 1) : 1;
document.getElementById('topStafList').innerHTML = topStaf.length ? topStaf.map(([n, q]) => { let p = Math.max(0, Math.min(100, Math.round((q / maxS) * 100))); return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`; }).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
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
    : '<p class="muted" style="margin:0">' + TT('belum_ada','Belum ada.') + '</p>';
}
let elBatalStaf = document.getElementById('batalPerStafList');
if(elBatalStaf){
  let maxBS = lapBatal.perStaf.length ? Math.max(lapBatal.perStaf[0].jumlah, 1) : 1;
  elBatalStaf.innerHTML = lapBatal.perStaf.length
    ? lapBatal.perStaf.map(x => {
      let p = Math.max(0, Math.min(100, Math.round((x.jumlah / maxBS) * 100)));
      return `<div class="bar-row"><span>${esc(x.label)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${x.jumlah}x • ${FM(x.nominal)}</b></div>`;
    }).join('')
    : '<p class="muted" style="margin:0">' + TT('belum_ada','Belum ada.') + '</p>';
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
let terbaruGrouped = groupOrdersByNota(hariSorted).slice(0, 10);
document.getElementById('orderTerbaru').innerHTML = terbaruGrouped.length ? terbaruGrouped.map(grp => {
  if(grp.grup){
    let first = grp.items[0];
    let gTot = Math.round(grp.items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
    return `<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div><b>${esc(first.meja)}</b> <span class="tag">🧾 ${esc(grp.grup)}</span> <small class="muted">${tanggalJakarta(first.created)}${first.bayar ? ' • ' + esc(first.bayar) : ''}</small></div><b class="num">${FM(gTot)}</b></div><div style="margin-top:4px;font-size:12.5px">${grp.items.map(o => `<div>• ${esc(o.menu)} x${o.qty}${o.varian ? ` <span class="tag">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ' 🥡' : ''} — ${FM(o.total)}${o.catatan ? ' • 📝 ' + esc(o.catatan) : ''}</div>`).join('')}</div></div>`;
  }
  let o = grp.items[0];
  return `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b>${o.varian ?` <span class="tag">${esc(o.varian)}</span>`: ''}${o.tipe === 'takeaway' ?` <span class="tag">🥡</span>`: ''}<br><small>${esc(o.status)} • ${FM(o.total)} • ${tanggalJakarta(o.created)}${o.catatan ? ' • 📝 ' + esc(o.catatan) : ''}</small></div><span class="tag">${esc(o.status)}</span></div>`;
}).join('') : '<p class="muted">' + TT('belum_ada','Belum ada.') + '</p>';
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
}).join('') : '<p class="muted">' + TT('belum_ada_order_aktif','Belum ada order aktif.') + '</p>';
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
}).join('') : '<p class="muted">-</p>');
}else{ document.getElementById('hasilCari').innerHTML = ''; }
laporanTerakhir = { omset: omsetHari, order: orderHari, modal: modalHari, untung: untungHari, untungBersih: untungBersih, biaya: totalBiaya, tunai: hitungBayar['Tunai'] || 0, qris: hitungBayar['QRIS'] || 0, duitnow: hitungBayar['DuitNow'] || 0, transfer: hitungBayar['Transfer'] || 0, top: top.length ? top[0][0] + ' (' + top[0][1] + 'x)' : '-', tanggal: label, batal: batalHari, untungMenuText: untungText };
}
async function ubahStatusBos(id, statusBaru, btnEl){
let btn = resolveActionBtn(btnEl);
let o = db.orders.find(x => x.id === id);
if(!o){ alert(TT('bos_order_tidak_ditemukan','Order tidak ditemukan.')); return; }
if(o.status === 'selesai'){ alert(TT('bos_order_selesai_kunci','Order sudah SELESAI dan terkunci.')); return; }
if(o.status === 'batal'){ alert(TT('bos_order_sudah_batal','Order sudah dibatalkan.')); return; }
if(o.status === statusBaru){ let m = TT('bos_order_status_sudah','Status order sudah') + ' "' + statusBaru + '".'; tampilFeedbackBos('success', m); alert(m); return; }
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
if(typeof window.syncMataUangDariServer === 'function'){
await window.syncMataUangDariServer();
if(typeof window.tampilMataUangBos === 'function') window.tampilMataUangBos();
}
if(typeof window.syncTimezoneDariServer === 'function'){
await window.syncTimezoneDariServer(KODE);
}
tampilTimezoneBos();
if(typeof window.syncPajakDariServer === 'function'){
await window.syncPajakDariServer(KODE);
}
if(typeof window.syncMenuVarianDariServer === 'function'){
await window.syncMenuVarianDariServer(KODE);
}
if(typeof window.syncHematWritesDariServer === 'function'){
await window.syncHematWritesDariServer(KODE);
}
tampilPajakBos();
tampilHematBos();
await syncRekapBulanan();
await syncKeuanganHariIni(tanggalJakartaHariIni(0));
if(typeof window.syncJatahKatalog === 'function') window.syncJatahKatalog();
if(typeof window.loadPengaturan === 'function') await window.loadPengaturan();
await muatNegaraBos();
await muatGatewayBos();
await muatMasalahPembayaranBos();
await muatLoyaltyBos();
bukaGateBos();
await loadAll(() => {
renderRakit();
if(!document.getElementById('bosContent').classList.contains('hidden')) hitungOmset();
});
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
let stokRiwayatSemuaRows = [];
let stokMenuRiwayatOpenId = '';
let stokMenuRiwayatCache = {};
let stokBahanRiwayatOpenId = '';
let stokBahanRiwayatCache = {};
let stokSheetState = { target: 'menu', mode: '', id: '', menuId: '' };
let rincianSheetState = { menuId: '', namaMenu: '', rows: [] };
let _stokLoading = false;
let _stokNeedReload = false;

const SATUAN_BAHAN_LIST = ['gram', 'kilo', 'ml', 'liter', 'pcs', 'potong', 'biji'];
const SATUAN_BAHAN_INFO = {
  gram: { keluarga: 'berat', faktor: 1n },
  kilo: { keluarga: 'berat', faktor: 1000n },
  ml: { keluarga: 'volume', faktor: 1n },
  liter: { keluarga: 'volume', faktor: 1000n },
  pcs: { keluarga: 'pcs', faktor: 1n },
  potong: { keluarga: 'potong', faktor: 1n },
  biji: { keluarga: 'biji', faktor: 1n },
};
const BASIS_SCALE_DIGITS_LAYAR = 6;
function normalisasiSatuanLayar(v){
  let s = String(v ?? '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, s) ? s : '';
}
function getSatuanSekeluargaLayar(v){
  let s = normalisasiSatuanLayar(v);
  if(!s) return [];
  let kel = SATUAN_BAHAN_INFO[s].keluarga;
  return SATUAN_BAHAN_LIST.filter(u => SATUAN_BAHAN_INFO[u].keluarga === kel);
}
function satuanSekeluargaLayar(a, b){
  let sa = normalisasiSatuanLayar(a);
  let sb = normalisasiSatuanLayar(b);
  if(!sa || !sb) return false;
  return SATUAN_BAHAN_INFO[sa].keluarga === SATUAN_BAHAN_INFO[sb].keluarga;
}
function labelSatuanLayar(v){
  let s = normalisasiSatuanLayar(v);
  if(!s) return String(v || '').trim();
  return TT('satuan_' + s, s);
}
function decimalToScaledBigIntLayar(val, scaleDigits){
  let sd = scaleDigits === undefined ? BASIS_SCALE_DIGITS_LAYAR : scaleDigits;
  let n = Number(val);
  if(!Number.isFinite(n)) return null;
  if(n === 0) return 0n;
  let neg = n < 0;
  let absStr = Math.abs(n).toString();
  if(absStr.includes('e') || absStr.includes('E')){
    absStr = Math.abs(n).toFixed(Math.max(sd + 2, 12));
  }
  let parts = absStr.split('.');
  let intPart = parts[0] || '0';
  let fracPart = parts[1] || '';
  if(fracPart.length <= sd){
    fracPart = fracPart.padEnd(sd, '0');
  }else{
    let keep = fracPart.slice(0, sd);
    let nextDigit = Number(fracPart[sd] || '0');
    let bi = BigInt(intPart + keep);
    if(nextDigit >= 5) bi += 1n;
    return neg ? -bi : bi;
  }
  let bi = BigInt(intPart + fracPart);
  return neg ? -bi : bi;
}
function keBasisSatuanLayar(qty, satuan){
  let s = normalisasiSatuanLayar(satuan);
  if(!s) return null;
  let scaled = decimalToScaledBigIntLayar(qty, BASIS_SCALE_DIGITS_LAYAR);
  if(scaled === null) return null;
  return scaled * SATUAN_BAHAN_INFO[s].faktor;
}

function formatAngkaStok(v){
  let n = Number(v);
  if(!Number.isFinite(n)) return '0';
  let r = Math.round(n * 1e6) / 1e6;
  return String(Object.is(r, -0) ? 0 : r);
}
function labelJenisPergerakanStok(jenis, refJenis){
  let j = String(jenis || '').toLowerCase();
  let rj = String(refJenis || '').toLowerCase();
  if(j === 'penyesuaian'){
    if(rj === 'kurang_bahan') return TT('tombol_kurang_bahan', 'Kurang bahan');
    if(rj === 'selisih_fizikal') return TT('selisih', 'Selisih');
    if(rj === 'batal_buang') return TT('buang', 'Buang');
    if(rj === 'buang_pagi') return TT('buang_sisa', 'Buang sisa');
    if(rj === 'tukar_cara') return TT('tukar_cara_stok', 'Tukar cara stok');
    if(rj === 'pembelian_batal') return TT('pmb_jenis_batal', 'Batal Beli');
    return TT('jenis_stok_penyesuaian', 'Koreksi');
  }
  if(j === 'awal') return TT('jenis_stok_awal', 'Awal');
  if(j === 'masuk'){
    if(rj === 'pembelian') return TT('pmb_jenis_masuk', 'Pembelian');
    return TT('jenis_stok_masuk', 'Masuk');
  }
  if(j === 'jual') return TT('jenis_stok_jual', 'Terjual');
  if(j === 'retur') return TT('jenis_stok_retur', 'Kembali');
  return jenis || '-';
}
function tagClassJenisStok(jenis){
  let j = String(jenis || '').toLowerCase();
  if(j === 'masuk') return 'siap';
  if(j === 'jual') return 'takeaway';
  if(j === 'retur') return 'antar';
  if(j === 'penyesuaian') return 'masak';
  return '';
}
function formatWaktuRiwayatStok(iso){
  if(!iso) return '-';
  try{
    return new Date(iso).toLocaleString(localeTanggalBos(), { timeZone: tzWarung(), day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }catch(_){
    return String(iso).slice(0, 16);
  }
}
function renderBarisRiwayatStokHtml(rows, sertakanNamaMenu, sembunyiNamaBahan){
  if(!Array.isArray(rows) || !rows.length){
    return '<p class="muted" style="margin:4px 0">' + esc(TT('belum_ada_riwayat_stok', 'Belum ada riwayat pergerakan stok.')) + '</p>';
  }
  return rows.map(r => {
    let q = Number(r.qty) || 0;
    let isBahan = Boolean(r.is_bahan || r.bahan_id || r.nama_bahan);
    let sat = isBahan && r.satuan_bahan ? (' ' + String(r.satuan_bahan).trim()) : '';
    let qStr = (q > 0 ? ('+' + formatAngkaStok(q)) : formatAngkaStok(q)) + sat;
    let qCls = q > 0 ? 'text-success' : (q < 0 ? 'text-danger' : 'muted');
    let jCls = tagClassJenisStok(r.jenis);
    let titleHtml = '';
    if(isBahan){
      let namaB = r.nama_bahan || r.bahan_id || '';
      if(!sembunyiNamaBahan && namaB){
        titleHtml += `<b>${esc(namaB)}</b>`;
      }
      if(sertakanNamaMenu && r.nama_menu){
        titleHtml += sembunyiNamaBahan ? `<small class="muted">${esc(r.nama_menu)}</small>` : `<small class="muted">(${esc(r.nama_menu)})</small>`;
      }
    }else if(sertakanNamaMenu && r.nama_menu){
      titleHtml = `<b>${esc(r.nama_menu)}</b>`;
    }
    let sisaStr = formatAngkaStok(r.stok_sesudah) + sat;
    return `<div class="stok-hist-row">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${titleHtml}
          <span class="tag ${jCls}">${esc(labelJenisPergerakanStok(r.jenis, r.ref_jenis))}</span>
        </div>
        <small class="muted">${esc(formatWaktuRiwayatStok(r.created_at))}${r.sebab ? ' • ' + esc(r.sebab) : ''}${r.oleh_nama ? ' • ' + esc(TT('stok_oleh_label', 'Oleh')) + ': ' + esc(r.oleh_nama) : ''}</small>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <b class="num-mono ${qCls}">${esc(qStr)}</b><br>
        <small class="muted num-mono">${esc(TT('stok_sisa_label', 'Sisa'))}: ${esc(sisaStr)}</small>
      </div>
    </div>`;
  }).join('');
}
function renderRiwayatStokSemua(){
  let el = document.getElementById('listRiwayatStokSemua');
  if(!el) return;
  el.innerHTML = renderBarisRiwayatStokHtml(stokRiwayatSemuaRows, true, false);
}
function hitungRingkasanStok(rows){
  let list = Array.isArray(rows) ? rows : [];
  let habis = 0, menipis = 0, aman = 0;
  list.forEach(m => {
    let s = (m && m.cara_stok === 'resep')
      ? (m.cukup_porsi !== null && m.cukup_porsi !== undefined ? Number(m.cukup_porsi) || 0 : 0)
      : (Number(m && m.stok) || 0);
    if(s <= 0) habis++;
    else if(s <= 5) menipis++;
    else aman++;
  });
  return { habis, menipis, aman };
}
function renderRuangStok(){
  let listEl = document.getElementById('listStokMenu');
  if(!listEl) return;
  let sum = hitungRingkasanStok(stokRuangRows);
  let cH = document.getElementById('stokCountHabis'); if(cH) cH.textContent = String(sum.habis);
  let cM = document.getElementById('stokCountMenipis'); if(cM) cM.textContent = String(sum.menipis);
  let cA = document.getElementById('stokCountAman'); if(cA) cA.textContent = String(sum.aman);
  if(!stokRuangRows.length){
    listEl.innerHTML = '<p class="muted">' + esc(TT('belum_ada_menu_stok', 'Belum ada menu. Tambahkan menu di tab Kelola Menu.')) + '</p>';
    return;
  }
  let qEl = document.getElementById('inCariStok');
  let q = (qEl ? qEl.value : '').trim().toLowerCase();
  let filtered = q ? stokRuangRows.filter(m => String(m.nama || '').toLowerCase().includes(q)) : stokRuangRows;
  if(!filtered.length){
    listEl.innerHTML = '<p class="muted">' + esc(TT('stok_cari_kosong', 'Tidak ada menu yang cocok dengan pencarian.')) + '</p>';
    return;
  }
  let hintText = TT('stok_mengikuti_bahan_hint', 'Stok menu ini mengikuti bahan.');
  listEl.innerHTML = filtered.map(m => {
    let isResep = m.cara_stok === 'resep';
    let s = isResep
      ? (m.cukup_porsi !== null && m.cukup_porsi !== undefined ? Number(m.cukup_porsi) || 0 : 0)
      : (Number(m.stok) || 0);
    let cls = s <= 0 ? 'is-habis' : (s <= 5 ? 'is-menipis' : 'is-aman');
    let badge = s <= 0
      ? `<span class="tag status-badge-err">${esc(TT('stok_habis', 'HABIS'))}</span>`
      : (s <= 5 ? `<span class="tag status-badge-wait">${esc(TT('stok_status_menipis', 'MENIPIS'))}</span>` : '');
    let dariBahan = isResep;
    let badgeBahan = isResep ? `<span class="tag stok-tag-bahan">${esc(TT('label_dari_bahan', 'Dari bahan'))}</span>` : '';
    let badgeBerbagi = isResep && m.berbagi ? `<span class="tag">${esc(TT('berbagi', 'Berbagi'))}</span>` : '';
    let pembatasArr = isResep && Array.isArray(m.pembatas) ? m.pembatas.filter(Boolean) : [];
    let pembatasText = pembatasArr.length ? `${esc(TT('menu_pembatas_label', 'Pembatas'))}: <b>${esc(pembatasArr.join(', '))}</b>` : '';
    let noteParts = [];
    if(isResep) noteParts.push(esc(hintText));
    if(pembatasText) noteParts.push(pembatasText);
    let noteBahan = noteParts.length ? `<small class="muted stok-dari-bahan-note">${noteParts.join(' · ')}</small>` : '';
    let qtyLabel = isResep ? TT('cukup_porsi', 'Cukup') : '';
    let disAttr = isResep ? ` disabled title="${esc(hintText)}"` : '';
    let switchSisaRuang = !isResep
      ? `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;margin:4px 0 0;cursor:pointer"><input type="checkbox" style="width:auto;margin:0"${Number(m.tampil_sisa_katalog) === 1 ? ' checked' : ''} onchange="toggleTampilSisaKatalog('${esc(m.id)}',this.checked,this)"><span>${esc(TT('tampilkan_sisa_katalog','Tampilkan sisa di katalog'))}</span></label>`
      : '';
    let isOpen = stokMenuRiwayatOpenId === m.id;
    let histHtml = '';
    if(isOpen){
      let cached = stokMenuRiwayatCache[m.id];
      histHtml = `<div class="stok-riwayat-inline" id="stokMenuHist_${esc(m.id)}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <small style="font-weight:700">${esc(TT('riwayat_menu_stok', 'Riwayat Menu'))}: ${esc(m.nama)}</small>
          <button type="button" class="btn-ghost" style="min-height:28px;padding:2px 8px;font-size:11.5px" onclick="toggleRiwayatMenuStok('${esc(m.id)}')">${esc(TT('tutup', 'Tutup'))}</button>
        </div>
        ${cached === undefined ? '<p class="muted" style="margin:4px 0">' + esc(TT('loading', 'Memuat...')) + '</p>' : renderBarisRiwayatStokHtml(cached, false, false)}
      </div>`;
    }
    return `<div class="stok-menu-row">
      <div class="stok-menu-main">
        <div class="stok-menu-info">
          <button type="button" class="stok-menu-toggle" onclick="toggleRiwayatMenuStok('${esc(m.id)}')" title="${esc(TT('lihat_riwayat', 'Riwayat'))}">
            <span>${esc(m.nama)}</span>
            ${badgeBahan}
            ${badgeBerbagi}
            ${badge}
            <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(TT('lihat_riwayat', 'Riwayat'))}</small>
          </button>
          <div class="stok-qty-wrap">
            ${qtyLabel ? `<small class="muted">${esc(qtyLabel)}</small> ` : ''}
            <b class="stok-qty-big ${cls}">${s}</b>
            <small class="muted">${esc(TT('stok_porsi', 'porsi'))}</small>
          </div>
          ${noteBahan}
          ${switchSisaRuang}
        </div>
        <div class="aksi">
          <button type="button" class="btn-ghost" onclick="bukaModalTukarCara('${esc(m.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>
          ${isResep ? `<button type="button" class="btn-ghost" onclick="bukaSheetRincianMenu('${esc(m.id)}')">${esc(TT('tombol_rincian', 'Rincian'))}</button>` : ''}
          <button type="button" class="btn-primary" onclick="bukaSheetTambahStok('${esc(m.id)}')"${disAttr}>${esc(TT('tombol_tambah_stok', 'Tambah'))}</button>
          <button type="button" class="btn-ghost" onclick="bukaSheetAturStok('${esc(m.id)}')"${disAttr}>${esc(TT('betulkan_stok', 'Betulkan'))}</button>
        </div>
      </div>
      ${histHtml}
    </div>`;
  }).join('');
}
function renderDaftarBahan(){
  let listEl = document.getElementById('listBahanStok');
  if(!listEl) return;
  if(!stokBahanRows.length){
    listEl.innerHTML = '<p class="muted">' + esc(TT('belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dengan tombol Bahan Baru.')) + '</p>';
    return;
  }
  let qEl = document.getElementById('inCariBahan');
  let q = (qEl ? qEl.value : '').trim().toLowerCase();
  let filtered = q ? stokBahanRows.filter(b => String(b.nama || '').toLowerCase().includes(q)) : stokBahanRows;
  if(!filtered.length){
    listEl.innerHTML = '<p class="muted">' + esc(TT('bahan_cari_kosong', 'Tidak ada bahan yang cocok dengan pencarian.')) + '</p>';
    return;
  }
  listEl.innerHTML = filtered.map(b => {
    let s = Number(b.stok) || 0;
    let cls = s <= 0 ? 'is-habis' : 'is-aman';
    let badge = s <= 0 ? `<span class="tag status-badge-err">${esc(TT('stok_habis', 'HABIS'))}</span>` : '';
    let sat = String(b.satuan || '').trim();
    let hargaHtml = '';
    if(b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== ''){
      let hbStr = typeof FM === 'function' ? FM(Number(b.harga_beli) || 0) : formatAngkaStok(b.harga_beli);
      let perSat = sat ? ' / ' + labelSatuanLayar(sat) : ' / satuan';
      hargaHtml = `<small class="muted">• ${esc(hbStr + perSat)}</small>`;
    } else {
      hargaHtml = `<small class="text-danger" style="font-weight:700">• ${esc(TT('belum_ada_harga', 'Belum ada harga'))}</small>`;
    }
    let isOpen = stokBahanRiwayatOpenId === b.id;
    let histHtml = '';
    if(isOpen){
      let cached = stokBahanRiwayatCache[b.id];
      histHtml = `<div class="stok-riwayat-inline" id="stokBahanHist_${esc(b.id)}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <small style="font-weight:700">${esc(TT('riwayat_bahan_stok', 'Riwayat Bahan'))}: ${esc(b.nama)}</small>
          <button type="button" class="btn-ghost" style="min-height:28px;padding:2px 8px;font-size:11.5px" onclick="toggleRiwayatBahanStok('${esc(b.id)}')">${esc(TT('tutup', 'Tutup'))}</button>
        </div>
        ${cached === undefined ? '<p class="muted" style="margin:4px 0">' + esc(TT('loading', 'Memuat...')) + '</p>' : renderBarisRiwayatStokHtml(cached, true, true)}
      </div>`;
    }
    return `<div class="stok-menu-row">
      <div class="stok-menu-main">
        <div class="stok-menu-info">
          <button type="button" class="stok-menu-toggle" onclick="toggleRiwayatBahanStok('${esc(b.id)}')" title="${esc(TT('lihat_riwayat', 'Riwayat'))}">
            <span>${esc(b.nama)}</span>
            ${badge}
            <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(TT('lihat_riwayat', 'Riwayat'))}</small>
          </button>
          <div class="stok-qty-wrap">
            <b class="stok-qty-big ${cls}">${esc(formatAngkaStok(s))}</b>
            ${sat ? `<small class="muted">${esc(sat)}</small>` : ''}
            ${hargaHtml}
          </div>
        </div>
        <div class="aksi">
          <button type="button" class="btn-primary" onclick="bukaSheetTambahBahan('${esc(b.id)}')">${esc(TT('tombol_tambah_stok', 'Tambah'))}</button>
          <button type="button" class="btn-ghost" onclick="ubahHargaBahanBos('${esc(b.id)}', this)">${esc(TT('tombol_harga_bahan', 'Harga'))}</button>
          <button type="button" class="btn-ghost" onclick="bukaSheetKurangBahan('${esc(b.id)}')">${esc(TT('tombol_kurang_bahan', 'Kurang'))}</button>
          <button type="button" class="btn-ghost" onclick="bukaSheetAturBahan('${esc(b.id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
          <button type="button" class="btn-danger" onclick="hapusBahanStok('${esc(b.id)}', this)">${esc(TT('hapus', 'Hapus'))}</button>
        </div>
      </div>
      ${histHtml}
    </div>`;
  }).join('');
}
async function muatRuangStok(){
  if(!KODE) return;
  if(_stokLoading){ _stokNeedReload = true; return; }
  _stokLoading = true;
  let listEl = document.getElementById('listStokMenu');
  let bahanEl = document.getElementById('listBahanStok');
  let histEl = document.getElementById('listRiwayatStokSemua');
  if(!stokRuangRows.length && listEl) listEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  if(!stokBahanRows.length && bahanEl) bahanEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  if(!stokRiwayatSemuaRows.length && histEl) histEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  try{
    let reqs = [
      apiPost('/api/stok/list', { kode_warung: KODE }),
      apiPost('/api/bahan/list', { kode_warung: KODE }),
      apiPost('/api/stok/riwayat', { kode_warung: KODE, batas: 20 }),
    ];
    let idxMenuHist = -1;
    let idxBahanHist = -1;
    if(stokMenuRiwayatOpenId){
      idxMenuHist = reqs.length;
      reqs.push(apiPost('/api/stok/riwayat', { kode_warung: KODE, menu_id: stokMenuRiwayatOpenId, batas: 50 }));
    }
    if(stokBahanRiwayatOpenId){
      idxBahanHist = reqs.length;
      reqs.push(apiPost('/api/stok/riwayat', { kode_warung: KODE, bahan_id: stokBahanRiwayatOpenId, batas: 50 }));
    }
    let res = await Promise.all(reqs);
    stokRuangRows = Array.isArray(res[0] && res[0].rows) ? res[0].rows : [];
    stokBahanRows = Array.isArray(res[1] && res[1].rows) ? res[1].rows : [];
    stokRiwayatSemuaRows = Array.isArray(res[2] && res[2].rows) ? res[2].rows : [];
    if(idxMenuHist >= 0 && res[idxMenuHist]){
      stokMenuRiwayatCache[stokMenuRiwayatOpenId] = Array.isArray(res[idxMenuHist].rows) ? res[idxMenuHist].rows : [];
    }
    if(idxBahanHist >= 0 && res[idxBahanHist]){
      stokBahanRiwayatCache[stokBahanRiwayatOpenId] = Array.isArray(res[idxBahanHist].rows) ? res[idxBahanHist].rows : [];
    }
    if(Array.isArray(db.menus) && db.menus.length){
      let mapStok = new Map(stokRuangRows.map(x => [x.id, x]));
      db.menus.forEach(m => {
        if(!mapStok.has(m.id)) return;
        let row = mapStok.get(m.id);
        m.stok = Number(row.stok) || 0;
        if(m.cara_stok === 'resep'){
          m.dari_bahan = Boolean(row.dari_bahan);
          m.cukup_porsi = row.cukup_porsi !== undefined ? (row.cukup_porsi === null ? null : Number(row.cukup_porsi) || 0) : m.stok;
          m.pembatas = Array.isArray(row.pembatas) ? row.pembatas : [];
          m.berbagi = Boolean(row.berbagi);
          m.berbagi_bahan = Array.isArray(row.berbagi_bahan) ? row.berbagi_bahan : [];
        }
      });
    }
    renderRuangStok();
    renderDaftarBahan();
    renderRiwayatStokSemua();
    if(typeof muatSupplierBos === 'function') muatSupplierBos().catch(function(){});
    if(typeof muatPembelianBos === 'function') muatPembelianBos().catch(function(){});
    if(typeof muatHutangRingkasanBos === 'function') muatHutangRingkasanBos().catch(function(){});
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(listEl) listEl.innerHTML = '<p class="muted text-danger">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }finally{
    _stokLoading = false;
    if(_stokNeedReload){
      _stokNeedReload = false;
      muatRuangStok();
    }
  }
}
async function toggleRiwayatMenuStok(menuId){
  if(!menuId) return;
  if(stokMenuRiwayatOpenId === menuId){
    stokMenuRiwayatOpenId = '';
    renderRuangStok();
    return;
  }
  stokMenuRiwayatOpenId = menuId;
  delete stokMenuRiwayatCache[menuId];
  renderRuangStok();
  try{
    let r = await apiPost('/api/stok/riwayat', { kode_warung: KODE, menu_id: menuId, batas: 50 });
    stokMenuRiwayatCache[menuId] = Array.isArray(r && r.rows) ? r.rows : [];
    if(stokMenuRiwayatOpenId === menuId) renderRuangStok();
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(stokMenuRiwayatOpenId === menuId){
      stokMenuRiwayatCache[menuId] = [];
      renderRuangStok();
    }
    tampilFeedbackBos('error', (e && e.message) || TT('gagal', 'Gagal'));
  }
}
async function toggleRiwayatBahanStok(bahanId){
  if(!bahanId) return;
  if(stokBahanRiwayatOpenId === bahanId){
    stokBahanRiwayatOpenId = '';
    renderDaftarBahan();
    return;
  }
  stokBahanRiwayatOpenId = bahanId;
  delete stokBahanRiwayatCache[bahanId];
  renderDaftarBahan();
  try{
    let r = await apiPost('/api/stok/riwayat', { kode_warung: KODE, bahan_id: bahanId, batas: 50 });
    stokBahanRiwayatCache[bahanId] = Array.isArray(r && r.rows) ? r.rows : [];
    if(stokBahanRiwayatOpenId === bahanId) renderDaftarBahan();
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(stokBahanRiwayatOpenId === bahanId){
      stokBahanRiwayatCache[bahanId] = [];
      renderDaftarBahan();
    }
    tampilFeedbackBos('error', (e && e.message) || TT('gagal', 'Gagal'));
  }
}
function toggleSebabLainStok(mode){
  if(mode === 'tambah'){
    let sel = document.getElementById('inTambahSebabPilih');
    let inp = document.getElementById('inTambahSebabLain');
    if(inp) inp.classList.toggle('hidden', !sel || sel.value !== 'lainnya');
  }else{
    let sel = document.getElementById('inAturSebabPilih');
    let inp = document.getElementById('inAturSebabLain');
    if(inp) inp.classList.toggle('hidden', !sel || sel.value !== 'lainnya');
  }
}
function setCepatTambahStok(n){
  let inp = document.getElementById('inTambahJumlahStok');
  if(inp) inp.value = String(n);
}
function setQuickButtonsStok(vals){
  let list = Array.isArray(vals) ? vals : [5, 10, 20];
  ['stokQuick1', 'stokQuick2', 'stokQuick3'].forEach((id, i) => {
    let btn = document.getElementById(id);
    if(!btn || list[i] === undefined) return;
    let v = list[i];
    btn.textContent = '+' + v;
    btn.onclick = function(){ setCepatTambahStok(v); };
  });
}
function bukaSheetTambahStok(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.dari_bahan){
    tampilFeedbackBos('error', TT('stok_mengikuti_bahan_hint', 'Stok menu ini mengikuti bahan.'));
    return;
  }
  let nama = m.nama || m.n || '';
  let curStok = Number(m.stok) || 0;
  stokSheetState = { target: 'menu', mode: 'tambah', id: m.id, menuId: m.id };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('panel_tambah_stok', 'Tambah Stok');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + curStok + ' ' + TT('stok_porsi', 'porsi');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.remove('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.add('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  setQuickButtonsStok([5, 10, 20]);
  let jInp = document.getElementById('inTambahJumlahStok');
  if(jInp){ jInp.step = '1'; jInp.min = '1'; jInp.value = '10'; jInp.placeholder = '10'; }
  let sel = document.getElementById('inTambahSebabPilih'); if(sel) sel.value = 'beli_pagi';
  let lain = document.getElementById('inTambahSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
}
function bukaSheetAturStok(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.dari_bahan){
    tampilFeedbackBos('error', TT('stok_mengikuti_bahan_hint', 'Stok menu ini mengikuti bahan.'));
    return;
  }
  let nama = m.nama || m.n || '';
  let curStok = Number(m.stok) || 0;
  stokSheetState = { target: 'menu', mode: 'atur', id: m.id, menuId: m.id };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('betulkan_stok', 'Betulkan Stok');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + curStok + ' ' + TT('stok_porsi', 'porsi');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.add('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.remove('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  let sInp = document.getElementById('inAturStokBaru');
  if(sInp){ sInp.step = '1'; sInp.min = '0'; sInp.value = String(Math.max(0, curStok)); }
  let sel = document.getElementById('inAturSebabPilih'); if(sel) sel.value = 'koreksi';
  let lain = document.getElementById('inAturSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
}
function bukaSheetTambahBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let curStok = Number(b.stok) || 0;
  stokSheetState = { target: 'bahan', mode: 'tambah', id: b.id, menuId: '' };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('panel_tambah_bahan', 'Tambah Bahan');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + formatAngkaStok(curStok) + (sat ? ' ' + sat : '');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.remove('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.add('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.remove('hidden');
  let lblHb = document.getElementById('lblTambahHargaBeli');
  if(lblHb){
    let satLbl = sat ? labelSatuanLayar(sat) : 'satuan';
    lblHb.textContent = 'Harga beli per ' + satLbl + ' (opsional, untuk hitung modal resep)';
  }
  let hbInp = document.getElementById('inTambahHargaBeli');
  if(hbInp){
    hbInp.value = '';
    hbInp.placeholder = (b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? formatAngkaStok(b.harga_beli) + (sat ? ' / ' + labelSatuanLayar(sat) : '') : ('0' + (sat ? ' / ' + labelSatuanLayar(sat) : ' / satuan'));
  }
  setQuickButtonsStok([100, 500, 1000]);
  let jInp = document.getElementById('inTambahJumlahStok');
  if(jInp){ jInp.step = 'any'; jInp.min = '0.0001'; jInp.value = ''; jInp.placeholder = sat ? ('0 ' + sat) : '0'; }
  let sel = document.getElementById('inTambahSebabPilih'); if(sel) sel.value = 'beli_pagi';
  let lain = document.getElementById('inTambahSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
}
function bukaSheetAturBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let curStok = Number(b.stok) || 0;
  stokSheetState = { target: 'bahan', mode: 'atur', id: b.id, menuId: '' };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('betulkan_stok', 'Betulkan Stok');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + formatAngkaStok(curStok) + (sat ? ' ' + sat : '');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.add('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.remove('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  let sInp = document.getElementById('inAturStokBaru');
  if(sInp){ sInp.step = 'any'; sInp.min = '0'; sInp.value = formatAngkaStok(Math.max(0, curStok)); }
  let sel = document.getElementById('inAturSebabPilih'); if(sel) sel.value = 'koreksi';
  let lain = document.getElementById('inAturSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
}
let kurangBahanSheetId = '';
function bukaSheetKurangBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  kurangBahanSheetId = b.id;
  let sat = String(b.satuan || '').trim();
  let curStok = Number(b.stok) || 0;
  let subEl = document.getElementById('kurangBahanSub');
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + formatAngkaStok(curStok) + (sat ? ' ' + sat : '');
  let jInp = document.getElementById('inKurangBahanJumlah');
  if(jInp){ jInp.value = ''; jInp.placeholder = sat ? ('0 ' + sat) : '0'; }
  let aSel = document.getElementById('inKurangBahanAlasan');
  if(aSel) aSel.value = 'rusak';
  let cInp = document.getElementById('inKurangBahanCatatan');
  if(cInp) cInp.value = '';
  let errEl = document.getElementById('kurangBahanErr');
  if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalKurangBahanBos');
  if(modal) modal.classList.add('open');
}
function tutupSheetKurangBahan(){
  let modal = document.getElementById('modalKurangBahanBos');
  if(modal) modal.classList.remove('open');
  kurangBahanSheetId = '';
}
async function simpanKurangBahan(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanKurangBahan');
  let errEl = document.getElementById('kurangBahanErr');
  if(errEl) errEl.textContent = '';
  if(!kurangBahanSheetId) return;
  let rawJ = (document.getElementById('inKurangBahanJumlah')?.value || '').trim();
  let jNum = Number(rawJ);
  if(!rawJ || !Number.isFinite(jNum) || jNum <= 0){
    if(errEl) errEl.textContent = TT('kurang_bahan_wajib_pos', 'Jumlah kurang bahan harus lebih dari 0.');
    return;
  }
  let alasan = document.getElementById('inKurangBahanAlasan')?.value || 'rusak';
  let catatan = (document.getElementById('inKurangBahanCatatan')?.value || '').trim();
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/bahan/kurang', {
      kode_warung: KODE,
      bahan_id: kurangBahanSheetId,
      jumlah: jNum,
      alasan,
      catatan,
    });
    if(res && Array.isArray(res.menu_diperbarui) && Array.isArray(db.menus)){
      res.menu_diperbarui.forEach(u => {
        let mMenu = db.menus.find(x => x.id === u.menu_id);
        if(mMenu && u.stok_sesudah !== undefined) mMenu.stok = Number(u.stok_sesudah) || 0;
      });
    }
    tutupSheetKurangBahan();
    renderRakit();
    await muatRuangStok();
    tampilFeedbackBos('success', TT('kurang_bahan_berhasil', 'Pengurangan bahan berhasil dicatat.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetKurangBahan(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
function tutupSheetStok(){
  let modal = document.getElementById('modalStokBos');
  if(modal) modal.classList.remove('open');
  stokSheetState = { target: 'menu', mode: '', id: '', menuId: '' };
}
async function simpanSheetStok(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanStokSheet');
  let errEl = document.getElementById('stokSheetErr');
  if(errEl) errEl.textContent = '';
  let target = (stokSheetState && stokSheetState.target) || 'menu';
  let itemId = (stokSheetState && (stokSheetState.id || stokSheetState.menuId)) || '';
  if(!stokSheetState || !itemId) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let mode = stokSheetState.mode;
  let endpoint = '';
  let payload = target === 'bahan'
    ? { kode_warung: KODE, bahan_id: itemId }
    : { kode_warung: KODE, menu_id: itemId };
  if(mode === 'tambah'){
    let rawJ = (document.getElementById('inTambahJumlahStok')?.value || '').trim();
    let jNum = Number(rawJ);
    if(target === 'bahan'){
      if(!rawJ || !Number.isFinite(jNum) || jNum <= 0){
        if(errEl) errEl.textContent = TT('bahan_jumlah_wajib_pos', 'Jumlah tambah bahan harus lebih dari 0.');
        return;
      }
      let rawHb = (document.getElementById('inTambahHargaBeli')?.value || '').trim();
      if(rawHb !== ''){
        let hbNum = Number(rawHb);
        if(!Number.isFinite(hbNum) || hbNum < 0){
          if(errEl) errEl.textContent = TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.');
          return;
        }
        payload.harga_beli = hbNum;
      }
    }else if(!rawJ || !Number.isFinite(jNum) || jNum <= 0 || Math.floor(jNum) !== jNum){
      if(errEl) errEl.textContent = TT('stok_jumlah_wajib_pos', 'Jumlah tambah harus lebih dari 0.');
      return;
    }
    let selVal = document.getElementById('inTambahSebabPilih')?.value || 'beli_pagi';
    let sebab = '';
    if(selVal === 'lainnya'){
      sebab = (document.getElementById('inTambahSebabLain')?.value || '').trim();
      if(!sebab){
        if(errEl) errEl.textContent = TT('stok_sebab_wajib', 'Sebab wajib diisi.');
        return;
      }
    }else{
      sebab = TT('sebab_beli_pagi', 'Beli / Buat pagi');
    }
    endpoint = target === 'bahan' ? '/api/bahan/tambah' : '/api/stok/tambah';
    payload.jumlah = target === 'bahan' ? jNum : Math.floor(jNum);
    payload.sebab = sebab;
  }else if(mode === 'atur'){
    let rawS = (document.getElementById('inAturStokBaru')?.value ?? '').trim();
    let sNum = Number(rawS);
    if(target === 'bahan'){
      if(rawS === '' || !Number.isFinite(sNum) || sNum < 0){
        if(errEl) errEl.textContent = TT('bahan_stok_tidak_negatif', 'Stok bahan tidak boleh negatif.');
        return;
      }
    }else if(rawS === '' || !Number.isFinite(sNum) || sNum < 0 || Math.floor(sNum) !== sNum){
      if(errEl) errEl.textContent = TT('stok_baru_tidak_negatif', 'Stok baru tidak boleh negatif.');
      return;
    }
    let selVal = document.getElementById('inAturSebabPilih')?.value || 'koreksi';
    let sebab = '';
    if(selVal === 'lainnya'){
      sebab = (document.getElementById('inAturSebabLain')?.value || '').trim();
    }else if(selVal === 'rusak'){
      sebab = TT('sebab_rusak_buang', 'Rusak / terbuang');
    }else{
      sebab = TT('sebab_koreksi_hitung', 'Koreksi hitung');
    }
    if(!sebab){
      if(errEl) errEl.textContent = TT('stok_sebab_wajib', 'Sebab wajib diisi.');
      return;
    }
    endpoint = target === 'bahan' ? '/api/bahan/atur' : '/api/stok/atur';
    payload.stok_baru = target === 'bahan' ? sNum : Math.floor(sNum);
    payload.sebab = sebab;
  }else{
    return;
  }
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost(endpoint, payload);
    if(target === 'menu'){
      let mMenu = db.menus.find(x => x.id === itemId);
      if(mMenu && res && res.stok_baru !== undefined) mMenu.stok = Number(res.stok_baru) || 0;
    }else if(res && Array.isArray(res.menu_diperbarui) && Array.isArray(db.menus)){
      res.menu_diperbarui.forEach(u => {
        let mMenu = db.menus.find(x => x.id === u.menu_id);
        if(mMenu){
          if(u.stok_sesudah !== undefined) mMenu.stok = Number(u.stok_sesudah) || 0;
          if(u.modal_lengkap !== undefined){
            mMenu.modal_lengkap = Boolean(u.modal_lengkap);
            mMenu.modal_bahan_kurang = Array.isArray(u.modal_bahan_kurang) ? u.modal_bahan_kurang : [];
            if(u.modal_lengkap && u.modal_sesudah !== undefined){
              mMenu.modal_resep = Number(u.modal_sesudah) || 0;
              mMenu.modal = Number(u.modal_sesudah) || 0;
            } else {
              mMenu.modal_resep = null;
            }
          }
        }
      });
    }
    tutupSheetStok();
    renderRakit();
    await muatRuangStok();
    if(target === 'bahan') await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', (res && res.disahkan) ? TT('pengesahan_stok', 'Pengesahan kira fizikal tercatat.') : TT('stok_berhasil_disimpan', 'Stok berhasil diperbarui.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetStok(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
function updateLabelHargaBahanBaru(){
  let sInp = document.getElementById('inBahanBaruSatuan');
  let lbl = document.getElementById('lblBahanBaruHargaBeli');
  let hInp = document.getElementById('inBahanBaruHargaBeli');
  let sat = normalisasiSatuanLayar(sInp ? sInp.value : '');
  if(lbl){
    lbl.textContent = sat
      ? ('Harga beli per ' + labelSatuanLayar(sat) + ' (opsional)')
      : 'Harga beli per satuan (opsional, contoh: per kilo / per liter)';
  }
  if(hInp){
    hInp.placeholder = sat ? ('0 / ' + labelSatuanLayar(sat)) : '0 / satuan';
  }
}
async function ubahHargaBahanBos(bahanId, btnEl){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let satLbl = sat ? labelSatuanLayar(sat) : 'satuan';
  let cur = (b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? formatAngkaStok(b.harga_beli) : '';
  let raw = prompt(TT('bos_prompt_harga_beli_a','Harga beli ') + b.nama + TT('bos_prompt_harga_beli_b',' per ') + satLbl + TT('bos_prompt_harga_beli_c',' (kosongkan untuk hapus harga):'), cur);
  if(raw === null) return;
  let trimmed = String(raw).trim();
  let hargaVal = null;
  if(trimmed !== ''){
    let n = Number(trimmed);
    if(!Number.isFinite(n) || n < 0){
      tampilFeedbackBos('error', TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.'));
      return;
    }
    hargaVal = n;
  }
  setBtnBusy(btnEl, true, '...');
  try{
    await apiPost('/api/bahan/harga', { kode_warung: KODE, bahan_id: bahanId, harga_beli: hargaVal });
    await muatRuangStok();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', 'Harga ' + b.nama + ' per ' + satLbl + ' diperbarui.');
  }catch(e){
    tanganiErrorBos(e, 'Gagal ubah harga bahan', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
function bukaSheetBahanBaru(){
  let nInp = document.getElementById('inBahanBaruNama'); if(nInp) nInp.value = '';
  let sInp = document.getElementById('inBahanBaruSatuan');
  if(sInp){
    sInp.value = '';
    if(!sInp._hargaLblBound){
      sInp.addEventListener('change', updateLabelHargaBahanBaru);
      sInp._hargaLblBound = true;
    }
  }
  let aInp = document.getElementById('inBahanBaruStokAwal'); if(aInp) aInp.value = '0';
  let hInp = document.getElementById('inBahanBaruHargaBeli'); if(hInp) hInp.value = '';
  let errEl = document.getElementById('bahanBaruErr'); if(errEl) errEl.textContent = '';
  updateLabelHargaBahanBaru();
  let modal = document.getElementById('modalBahanBaruBos'); if(modal) modal.classList.add('open');
}
function tutupSheetBahanBaru(){
  let modal = document.getElementById('modalBahanBaruBos');
  if(modal) modal.classList.remove('open');
}
async function simpanBahanBaru(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBahanBaru');
  let errEl = document.getElementById('bahanBaruErr');
  if(errEl) errEl.textContent = '';
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let nama = (document.getElementById('inBahanBaruNama')?.value || '').trim();
  if(!nama){
    if(errEl) errEl.textContent = TT('bahan_nama_wajib', 'Nama bahan wajib diisi.');
    return;
  }
  let satuanRaw = (document.getElementById('inBahanBaruSatuan')?.value || '').trim();
  let satuan = normalisasiSatuanLayar(satuanRaw);
  if(!satuan){
    if(errEl) errEl.textContent = TT('bahan_satuan_wajib', 'Pilih satuan bahan dari daftar tetap: gram, kilo, ml, liter, pcs, potong, biji.');
    return;
  }
  let rawAwal = (document.getElementById('inBahanBaruStokAwal')?.value ?? '').trim();
  let stokAwal = rawAwal === '' ? 0 : Number(rawAwal);
  if(!Number.isFinite(stokAwal) || stokAwal < 0){
    if(errEl) errEl.textContent = TT('bahan_stok_tidak_negatif', 'Stok bahan tidak boleh negatif.');
    return;
  }
  let rawHb = (document.getElementById('inBahanBaruHargaBeli')?.value || '').trim();
  let payload = { kode_warung: KODE, nama, satuan, stok_awal: stokAwal };
  if(rawHb !== ''){
    let hbNum = Number(rawHb);
    if(!Number.isFinite(hbNum) || hbNum < 0){
      if(errEl) errEl.textContent = TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.');
      return;
    }
    payload.harga_beli = hbNum;
  }
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/bahan/buat', payload);
    tutupSheetBahanBaru();
    await muatRuangStok();
    tampilFeedbackBos('success', TT('bahan_berhasil_dibuat', 'Bahan berhasil ditambahkan.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetBahanBaru(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function hapusBahanStok(bahanId, btnEl){
  if(!bahanId) return;
  let b = stokBahanRows.find(x => x.id === bahanId);
  let label = TT('konfirmasi_hapus_bahan', 'Hapus bahan ini?') + (b && b.nama ? ' (' + b.nama + ')' : '');
  if(!confirm(label)) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    tampilFeedbackBos('error', TT('offline', 'OFFLINE'));
    return;
  }
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/bahan/hapus', { kode_warung: KODE, bahan_id: bahanId });
    if(stokBahanRiwayatOpenId === bahanId) stokBahanRiwayatOpenId = '';
    delete stokBahanRiwayatCache[bahanId];
    await muatRuangStok();
    tampilFeedbackBos('success', TT('bahan_berhasil_dihapus', 'Bahan berhasil dihapus.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btnEl); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
function hitungDetailPerkiraanPorsiLayar(rows, bahanList){
  if(!Array.isArray(rows) || !rows.length) return { porsi: null, pembatas: [] };
  let map = new Map((Array.isArray(bahanList) ? bahanList : []).map(b => [b.id, b]));
  let minPorsi = null;
  let pembatasSet = new Set();
  for(let i = 0; i < rows.length; i++){
    let r = rows[i];
    if(!r || !r.bahan_id) return { porsi: null, pembatas: [] };
    let q = Number(r.qty);
    if(!Number.isFinite(q) || q <= 0) return { porsi: null, pembatas: [] };
    let b = map.get(r.bahan_id);
    if(!b) return { porsi: null, pembatas: [] };
    let stok = Number(b.stok);
    if(!Number.isFinite(stok)) return { porsi: null, pembatas: [] };
    let bSatRaw = String(b.satuan || '').trim();
    let rSatRaw = String(r.satuan || '').trim();
    let p;
    if(!bSatRaw && !rSatRaw){
      if(stok <= 0){ p = 0n; }
      else{
        let stokBi = decimalToScaledBigIntLayar(stok, BASIS_SCALE_DIGITS_LAYAR);
        let qtyBi = decimalToScaledBigIntLayar(q, BASIS_SCALE_DIGITS_LAYAR);
        if(stokBi === null || qtyBi === null || qtyBi <= 0n) return { porsi: null, pembatas: [] };
        p = stokBi / qtyBi;
      }
    }else{
      let bSat = normalisasiSatuanLayar(bSatRaw);
      let rSat = rSatRaw ? normalisasiSatuanLayar(rSatRaw) : bSat;
      if(!bSat || !rSat || !satuanSekeluargaLayar(bSat, rSat)) return { porsi: null, pembatas: [] };
      if(stok <= 0){ p = 0n; }
      else{
        let stokBasis = keBasisSatuanLayar(stok, bSat);
        let qtyBasis = keBasisSatuanLayar(q, rSat);
        if(stokBasis === null || qtyBasis === null || qtyBasis <= 0n) return { porsi: null, pembatas: [] };
        p = stokBasis / qtyBasis;
      }
    }
    if(p < 0n) p = 0n;
    if(minPorsi === null || p < minPorsi){
      minPorsi = p;
      pembatasSet = new Set();
      if(b.nama) pembatasSet.add(String(b.nama));
    }else if(p === minPorsi){
      if(b.nama) pembatasSet.add(String(b.nama));
    }
  }
  return {
    porsi: minPorsi === null ? null : Number(minPorsi),
    pembatas: Array.from(pembatasSet).sort((a, b) => a.localeCompare(b)),
  };
}
function hitungPerkiraanPorsiLayar(rows, bahanList){
  return hitungDetailPerkiraanPorsiLayar(rows, bahanList).porsi;
}
function hitungModalPreviewLayar(rows, bahanList){
  if(!Array.isArray(rows) || !rows.length) return { kosong: true, lengkap: false, modal: null, kurang: [] };
  let bahanMap = new Map((Array.isArray(bahanList) ? bahanList : []).map(b => [b.id, b]));
  let total = 0;
  let kurang = [];
  let kurangSet = new Set();
  for(let i = 0; i < rows.length; i++){
    let r = rows[i];
    if(!r || !r.bahan_id) continue;
    let q = Number(r.qty);
    if(!Number.isFinite(q) || q <= 0) continue;
    let b = bahanMap.get(r.bahan_id);
    if(!b){ continue; }
    let hasHb = b.harga_beli !== null && b.harga_beli !== undefined && String(b.harga_beli).trim() !== '' && Number.isFinite(Number(b.harga_beli)) && Number(b.harga_beli) >= 0;
    if(!hasHb){
      if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
      continue;
    }
    let bSat = normalisasiSatuanLayar(b.satuan);
    let rSat = normalisasiSatuanLayar(r.satuan) || bSat;
    let qtyBahan = q;
    if(bSat && rSat){
      if(!satuanSekeluargaLayar(bSat, rSat)){
        if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
        continue;
      }
      let fR = keBasisSatuanLayar(q, rSat);
      let fB = keBasisSatuanLayar(1, bSat);
      if(fR === null || fB === null || fB <= 0n){
        if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
        continue;
      }
      qtyBahan = Number(fR) / Number(fB);
    }
    total += qtyBahan * Number(b.harga_beli);
  }
  return {
    kosong: false,
    lengkap: kurang.length === 0,
    modal: kurang.length === 0 ? Math.round(total * 100) / 100 : null,
    kurang: kurang.sort((a, b) => a.localeCompare(b)),
  };
}
function updatePreviewRincian(){
  let el = document.getElementById('rincianPreviewPorsi');
  if(!el) return;
  let detail = hitungDetailPerkiraanPorsiLayar(rincianSheetState.rows, stokBahanRows);
  let porsi = detail.porsi;
  el.classList.remove('is-habis', 'is-menipis', 'is-aman');
  if(porsi === null){
    el.textContent = '-';
  } else {
    let pText = porsi + ' ' + TT('stok_porsi', 'porsi');
    if(detail.pembatas.length){
      pText += ' · ' + TT('menu_pembatas_label', 'Pembatas') + ': ' + detail.pembatas.join(', ');
    }
    el.textContent = pText;
    el.classList.add(porsi <= 0 ? 'is-habis' : (porsi <= 5 ? 'is-menipis' : 'is-aman'));
  }
  let mEl = document.getElementById('rincianPreviewModal');
  if(mEl){
    let mPrev = hitungModalPreviewLayar(rincianSheetState.rows, stokBahanRows);
    mEl.classList.remove('text-danger', 'text-success');
    if(mPrev.kosong){
      mEl.textContent = '-';
    } else if(mPrev.lengkap && mPrev.modal !== null){
      mEl.textContent = FM(mPrev.modal);
      mEl.classList.add('text-success');
    } else {
      mEl.textContent = '⚠ ' + TT('harga_bahan_belum_lengkap', 'harga bahan belum lengkap') + (mPrev.kurang.length ? ' (' + mPrev.kurang.join(', ') + ')' : '');
      mEl.classList.add('text-danger');
    }
  }
}
function renderBarisRincian(){
  let wrap = document.getElementById('listRincianRows');
  if(!wrap) return;
  let rows = Array.isArray(rincianSheetState.rows) ? rincianSheetState.rows : [];
  if(!stokBahanRows.length){
    wrap.innerHTML = '<p class="muted" style="margin:6px 0">' + esc(TT('rincian_belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dulu di bagian Daftar Bahan.')) + '</p>';
    updatePreviewRincian();
    return;
  }
  if(!rows.length){
    wrap.innerHTML = '';
    updatePreviewRincian();
    return;
  }
  let bahanMap = new Map(stokBahanRows.map(b => [b.id, b]));
  let stokLbl = TT('rincian_stok_label', 'Stok');
  let pilihLbl = TT('rincian_pilih_bahan', '-- Pilih bahan --');
  let qtyPh = TT('rincian_qty_per_porsi', 'Qty / porsi');
  wrap.innerHTML = rows.map((r, idx) => {
    let selB = r.bahan_id ? bahanMap.get(r.bahan_id) : null;
    let famUnits = selB ? getSatuanSekeluargaLayar(selB.satuan) : [];
    let curUnit = normalisasiSatuanLayar(r.satuan) || (selB ? normalisasiSatuanLayar(selB.satuan) : '');
    if(famUnits.length && famUnits.indexOf(curUnit) < 0) curUnit = famUnits[0];
    let opts = `<option value="">${esc(pilihLbl)}</option>` + stokBahanRows.map(b => {
      let satB = String(b.satuan || '').trim();
      let info = `${b.nama} (${stokLbl}: ${formatAngkaStok(b.stok)}${satB ? ' ' + labelSatuanLayar(satB) : ''})`;
      let selAttr = b.id === r.bahan_id ? ' selected' : '';
      return `<option value="${esc(b.id)}"${selAttr}>${esc(info)}</option>`;
    }).join('');
    let unitSelectHtml = famUnits.length
      ? `<select class="stok-rincian-unit" id="rincianUnit_${idx}" onchange="ubahBarisRincian(${idx}, 'satuan', this.value)">${famUnits.map(u => `<option value="${esc(u)}"${u === curUnit ? ' selected' : ''}>${esc(labelSatuanLayar(u))}</option>`).join('')}</select>`
      : `<select class="stok-rincian-unit" id="rincianUnit_${idx}" disabled><option value="">-</option></select>`;
    let qtyVal = (r.qty === undefined || r.qty === null) ? '' : String(r.qty);
    return `<div class="stok-rincian-row">
      <select onchange="ubahBarisRincian(${idx}, 'bahan_id', this.value)">${opts}</select>
      <input type="number" min="0.0001" step="any" placeholder="${esc(qtyPh)}" value="${esc(qtyVal)}" oninput="ubahBarisRincian(${idx}, 'qty', this.value)">
      ${unitSelectHtml}
      <button type="button" class="btn-ghost" style="min-height:36px;padding:4px 10px" onclick="hapusBarisRincian(${idx})" aria-label="${esc(TT('hapus', 'Hapus'))}">&times;</button>
    </div>`;
  }).join('');
  updatePreviewRincian();
}
async function bukaSheetRincianMenu(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.cara_stok !== 'resep'){
    tampilFeedbackBos('error', m.cara_stok === 'porsi'
      ? 'Menu kira porsi tidak boleh memiliki rincian bahan.'
      : 'Cara hitung stok menu tidak valid; rincian hanya untuk menu kira resep.');
    return;
  }
  let nama = m.nama || m.n || '';
  rincianSheetState = { menuId: m.id, namaMenu: nama, rows: [] };
  let subEl = document.getElementById('rincianSheetSub');
  if(subEl) subEl.textContent = nama;
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  let wrap = document.getElementById('listRincianRows');
  if(wrap) wrap.innerHTML = '<p class="muted" style="margin:6px 0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  let prevEl = document.getElementById('rincianPreviewPorsi');
  if(prevEl){ prevEl.textContent = '-'; prevEl.classList.remove('is-habis', 'is-menipis', 'is-aman'); }
  let modal = document.getElementById('modalRincianBos');
  if(modal) modal.classList.add('open');
  try{
    let reqs = [apiPost('/api/rincian/list', { kode_warung: KODE, menu_id: m.id })];
    if(!stokBahanRows.length){
      reqs.push(apiPost('/api/bahan/list', { kode_warung: KODE }));
    }
    let res = await Promise.all(reqs);
    if(res[1] && Array.isArray(res[1].rows)){
      stokBahanRows = res[1].rows;
      renderDaftarBahan();
    }
    let rRows = Array.isArray(res[0] && res[0].rows) ? res[0].rows : [];
    rincianSheetState.rows = rRows.map(r => {
      let b = stokBahanRows.find(x => x.id === r.bahan_id);
      let sat = normalisasiSatuanLayar(r.satuan) || (b ? normalisasiSatuanLayar(b.satuan) : '');
      return { bahan_id: r.bahan_id || '', qty: r.qty !== undefined ? formatAngkaStok(r.qty) : '', satuan: sat };
    });
    renderBarisRincian();
  }catch(e){
    if(e && e.status === 401){ tutupSheetRincianMenu(); tanganiErrorBos(e, '', null); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    if(wrap) wrap.innerHTML = '';
  }
}
function tutupSheetRincianMenu(){
  let modal = document.getElementById('modalRincianBos');
  if(modal) modal.classList.remove('open');
  rincianSheetState = { menuId: '', namaMenu: '', rows: [] };
}
function tambahBarisRincian(){
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  if(!stokBahanRows.length){
    if(errEl) errEl.textContent = TT('rincian_belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dulu di bagian Daftar Bahan.');
    return;
  }
  rincianSheetState.rows.push({ bahan_id: '', qty: '', satuan: '' });
  renderBarisRincian();
}
function ubahBarisRincian(idx, field, val){
  if(!rincianSheetState.rows || !rincianSheetState.rows[idx]) return;
  rincianSheetState.rows[idx][field] = val;
  if(field === 'bahan_id'){
    let b = stokBahanRows.find(x => x.id === val);
    rincianSheetState.rows[idx].satuan = b ? normalisasiSatuanLayar(b.satuan) : '';
    renderBarisRincian();
    return;
  }
  updatePreviewRincian();
}
function hapusBarisRincian(idx){
  if(!rincianSheetState.rows || idx < 0 || idx >= rincianSheetState.rows.length) return;
  rincianSheetState.rows.splice(idx, 1);
  renderBarisRincian();
}
async function simpanRincianMenu(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanRincian');
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  if(!rincianSheetState || !rincianSheetState.menuId) return;
  let mTargetRincian = stokRuangRows.find(x => x.id === rincianSheetState.menuId) || db.menus.find(x => x.id === rincianSheetState.menuId);
  if(!mTargetRincian || mTargetRincian.cara_stok !== 'resep'){
    let msgCara = (mTargetRincian && mTargetRincian.cara_stok === 'porsi')
      ? 'Menu kira porsi tidak boleh memiliki rincian bahan.'
      : 'Cara hitung stok menu tidak valid; rincian hanya untuk menu kira resep.';
    if(errEl) errEl.textContent = msgCara;
    tampilFeedbackBos('error', msgCara);
    return;
  }
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let seen = new Set();
  let items = [];
  for(let i = 0; i < rincianSheetState.rows.length; i++){
    let r = rincianSheetState.rows[i];
    let bId = String(r && r.bahan_id || '').trim();
    if(!bId){
      if(errEl) errEl.textContent = TT('rincian_bahan_wajib', 'Pilih bahan pada setiap baris.');
      return;
    }
    if(seen.has(bId)){
      if(errEl) errEl.textContent = TT('rincian_bahan_dobel', 'Bahan tidak boleh dobel dalam satu rincian.');
      return;
    }
    let rawQ = String(r && r.qty !== undefined ? r.qty : '').trim();
    let qNum = Number(rawQ);
    if(!rawQ || !Number.isFinite(qNum) || qNum <= 0){
      if(errEl) errEl.textContent = TT('rincian_qty_wajib_pos', 'Qty rincian harus lebih dari 0.');
      return;
    }
    let b = stokBahanRows.find(x => x.id === bId);
    let bSat = b ? normalisasiSatuanLayar(b.satuan) : '';
    let rSat = normalisasiSatuanLayar(r && r.satuan) || bSat;
    if(!rSat){
      if(errEl) errEl.textContent = TT('rincian_satuan_wajib', 'Pilih satuan pada setiap baris rincian.');
      return;
    }
    if(bSat && !satuanSekeluargaLayar(bSat, rSat)){
      if(errEl) errEl.textContent = TT('rincian_satuan_beda_keluarga', 'Satuan rincian harus sekeluarga dengan satuan bahan.');
      return;
    }
    seen.add(bId);
    items.push({ bahan_id: bId, qty: qNum, satuan: rSat });
  }
  let menuId = rincianSheetState.menuId;
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/rincian/atur', { kode_warung: KODE, menu_id: menuId, rincian: items });
    let mMenu = db.menus.find(x => x.id === menuId);
    if(mMenu && res){
      if(res.stok_baru !== undefined) mMenu.stok = Number(res.stok_baru) || 0;
      if(res.modal_lengkap !== undefined){
        mMenu.modal_lengkap = Boolean(res.modal_lengkap);
        mMenu.modal_bahan_kurang = Array.isArray(res.modal_bahan_kurang) ? res.modal_bahan_kurang : [];
        mMenu.modal_belum_ada_resep = Boolean(res.modal_belum_ada_resep);
        if(res.modal_lengkap && res.modal_resep !== null && res.modal_resep !== undefined){
          mMenu.modal_resep = Number(res.modal_resep) || 0;
          mMenu.modal = Number(res.modal_resep) || 0;
        } else {
          mMenu.modal_resep = null;
        }
      }
    }
    tutupSheetRincianMenu();
    renderRakit();
    await muatRuangStok();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', TT('rincian_berhasil_disimpan', 'Rincian menu berhasil disimpan.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetRincianMenu(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
// TAHAP 4: TUKAR CARA STOK & SEMAK PAGI
let _tukarMenuTarget = null;
let _tukarCaraTujuan = '';
let _tukarRincianRows = [];
let _semakPagiSudahCek = false;
let _semakPagiData = null;
let _semakHabisPilihan = {};
let _semakSisaPilihan = {};
let _semakSisaAngka = {};

async function bukaModalTukarCara(menuId){
  let m = (Array.isArray(stokRuangRows) && stokRuangRows.find(x => x.id === menuId))
    || (Array.isArray(db.menus) && db.menus.find(x => x.id === menuId));
  if(!m) return;
  let caraLama = m.cara_stok === 'resep' ? 'resep' : 'porsi';
  let caraBaru = caraLama === 'porsi' ? 'resep' : 'porsi';
  _tukarMenuTarget = { id: m.id, nama: m.nama || m.n || '', caraLama, stokLama: Number(m.stok) || 0 };
  _tukarCaraTujuan = caraBaru;
  _tukarRincianRows = [];
  let titleEl = document.getElementById('tukarCaraTitle');
  let subEl = document.getElementById('tukarCaraSub');
  let noticeEl = document.getElementById('tukarCaraNotice');
  let wrapResep = document.getElementById('wrapTukarKeResep');
  let wrapPorsi = document.getElementById('wrapTukarKePorsi');
  let errEl = document.getElementById('tukarCaraErr');
  let inAwal = document.getElementById('inTukarStokAwal');
  if(errEl) errEl.textContent = '';
  if(titleEl) titleEl.textContent = TT('tukar_cara_stok', 'Tukar cara stok');
  if(subEl){
    let fromLbl = caraLama === 'resep' ? TT('kira_resep', 'Kira resep') : TT('kira_porsi', 'Kira porsi');
    let toLbl = caraBaru === 'resep' ? TT('kira_resep', 'Kira resep') : TT('kira_porsi', 'Kira porsi');
    subEl.textContent = _tukarMenuTarget.nama + ' • ' + fromLbl + ' → ' + toLbl;
  }
  if(noticeEl){
    if(caraBaru === 'resep'){
      noticeEl.textContent = TT('pengesahan_tukar_ke_resep', 'Stok porsi tersisa akan diabaikan dan tidak diubah jadi bahan. Penjualan sesudah ini mengurangi bahan.')
        + ' (' + _tukarMenuTarget.stokLama + ' ' + TT('stok_porsi', 'porsi') + ')';
    }else{
      noticeEl.textContent = TT('pengesahan_tukar_ke_porsi', 'Bahan tidak lagi dikurangi untuk menu ini. Stok bahan tetap untuk menu lain.');
    }
  }
  if(wrapResep) wrapResep.style.display = caraBaru === 'resep' ? 'block' : 'none';
  if(wrapPorsi) wrapPorsi.style.display = caraBaru === 'porsi' ? 'block' : 'none';
  if(inAwal) inAwal.value = '';
  let modal = document.getElementById('modalTukarCaraStok');
  if(modal) modal.classList.add('open');

  if(caraBaru === 'resep'){
    try{
      if(!Array.isArray(stokBahanRows) || !stokBahanRows.length){
        let bRes = await apiPost('/api/bahan/list', { kode_warung: KODE });
        if(bRes && Array.isArray(bRes.rows)) stokBahanRows = bRes.rows;
      }
      let rRes = await apiPost('/api/rincian/list', { kode_warung: KODE, menu_id: m.id });
      if(rRes && Array.isArray(rRes.rows) && rRes.rows.length){
        _tukarRincianRows = rRes.rows.map(r => ({
          bahan_id: r.bahan_id || '',
          qty: r.qty !== undefined ? String(r.qty) : '',
          satuan: r.satuan || r.satuan_bahan || '',
        }));
      }else if(stokBahanRows.length){
        _tukarRincianRows = [{ bahan_id: stokBahanRows[0].id || '', qty: '', satuan: stokBahanRows[0].satuan || '' }];
      }
    }catch(_){
      if(stokBahanRows.length){
        _tukarRincianRows = [{ bahan_id: stokBahanRows[0].id || '', qty: '', satuan: stokBahanRows[0].satuan || '' }];
      }
    }
    renderListTukarRincian();
  }
}
function tutupModalTukarCara(){
  let modal = document.getElementById('modalTukarCaraStok');
  if(modal) modal.classList.remove('open');
  _tukarMenuTarget = null;
  _tukarCaraTujuan = '';
  _tukarRincianRows = [];
}
function renderListTukarRincian(){
  let el = document.getElementById('listTukarRincian');
  if(!el) return;
  if(!Array.isArray(stokBahanRows) || !stokBahanRows.length){
    el.innerHTML = '<p class="muted">' + esc(TT('belum_ada_bahan', 'Belum ada bahan.')) + '</p>';
    return;
  }
  el.innerHTML = _tukarRincianRows.map((row, idx) => {
    let bOpts = stokBahanRows.map(b => `<option value="${esc(b.id)}"${b.id === row.bahan_id ? ' selected' : ''}>${esc(b.nama)} (${esc(b.satuan)})</option>`).join('');
    let chosenBahan = stokBahanRows.find(b => b.id === row.bahan_id);
    let satList = chosenBahan ? getSatuanSekeluargaLayar(chosenBahan.satuan) : [];
    let curSat = row.satuan || (chosenBahan ? chosenBahan.satuan : '');
    let sOpts = satList.map(u => `<option value="${esc(u)}"${u === curSat ? ' selected' : ''}>${esc(labelSatuanBahan(u))}</option>`).join('');
    return `<div style="display:grid;grid-template-columns:1.5fr .8fr .8fr auto;gap:6px;align-items:center">
      <select onchange="ubahBarisTukarRincian(${idx},'bahan_id',this.value)">${bOpts}</select>
      <input type="number" min="0.0001" step="any" value="${esc(row.qty)}" placeholder="Qty" oninput="ubahBarisTukarRincian(${idx},'qty',this.value)">
      <select onchange="ubahBarisTukarRincian(${idx},'satuan',this.value)">${sOpts}</select>
      <button type="button" class="btn-ghost" style="min-height:36px;padding:4px 8px" onclick="hapusBarisTukarRincian(${idx})">×</button>
    </div>`;
  }).join('');
}
function tambahBarisTukarRincian(){
  if(!Array.isArray(stokBahanRows) || !stokBahanRows.length) return;
  let b0 = stokBahanRows[0];
  _tukarRincianRows.push({ bahan_id: b0.id || '', qty: '', satuan: b0.satuan || '' });
  renderListTukarRincian();
}
function ubahBarisTukarRincian(idx, field, val){
  if(!_tukarRincianRows[idx]) return;
  _tukarRincianRows[idx][field] = val;
  if(field === 'bahan_id'){
    let b = stokBahanRows.find(x => x.id === val);
    _tukarRincianRows[idx].satuan = b ? (b.satuan || '') : '';
    renderListTukarRincian();
  }
}
function hapusBarisTukarRincian(idx){
  _tukarRincianRows.splice(idx, 1);
  renderListTukarRincian();
}
async function simpanTukarCara(btnEl){
  if(!_tukarMenuTarget || !_tukarCaraTujuan) return;
  let errEl = document.getElementById('tukarCaraErr');
  if(errEl) errEl.textContent = '';
  let payload = { kode_warung: KODE, menu_id: _tukarMenuTarget.id, cara_stok_baru: _tukarCaraTujuan };
  if(_tukarCaraTujuan === 'resep'){
    let items = _tukarRincianRows.map(r => ({
      bahan_id: String(r.bahan_id || '').trim(),
      qty: Number(r.qty),
      satuan: String(r.satuan || '').trim(),
    }));
    if(!items.length){
      if(errEl) errEl.textContent = TT('isi_rincian_dulu', 'Isi rincian dulu.');
      return;
    }
    payload.rincian = items;
  }else{
    let inAwal = document.getElementById('inTukarStokAwal');
    let raw = inAwal ? String(inAwal.value || '').trim() : '';
    if(raw === '' || isNaN(Number(raw)) || Number(raw) < 0 || Math.floor(Number(raw)) !== Number(raw)){
      if(errEl) errEl.textContent = TT('stok_porsi_awal', 'Stok porsi awal') + ' wajib bilangan bulat >= 0.';
      return;
    }
    payload.stok_awal = Math.floor(Number(raw));
  }
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/menu/tukar-cara', payload);
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    tutupModalTukarCara();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    if(typeof muatRuangStok === 'function') await muatRuangStok();
    tampilFeedbackBos('success', TT('tukar_cara_stok', 'Tukar cara stok') + ' berhasil.');
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}

async function cekSemakPagiBos(force){
  if(!KODE) return;
  if(_semakPagiSudahCek && !force) return;
  _semakPagiSudahCek = true;
  try{
    let res = await apiPost('/api/semak-pagi/cek', { kode_warung: KODE });
    if(res && res.ok && res.perlu_semak){
      _semakPagiData = res;
      _semakHabisPilihan = {};
      _semakSisaPilihan = {};
      _semakSisaAngka = {};
      (res.habis_lama || []).forEach(x => { _semakHabisPilihan[x.menu_id] = 'tetap'; });
      (res.sisa_porsi || []).forEach(x => { _semakSisaPilihan[x.menu_id] = 'jual'; _semakSisaAngka[x.menu_id] = String(x.stok); });
      renderModalSemakPagi(res);
      let modal = document.getElementById('modalSemakPagi');
      if(modal) modal.classList.add('open');
    }
  }catch(_){}
}
function renderModalSemakPagi(data){
  let d = data || _semakPagiData;
  if(!d) return;
  let tglEl = document.getElementById('semakPagiTanggal');
  if(tglEl) tglEl.textContent = (d.tanggal || '') + (d.zona_waktu ? ' • ' + d.zona_waktu : '');
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';

  let habisList = Array.isArray(d.habis_lama) ? d.habis_lama : [];
  let wHabis = document.getElementById('wrapSemakHabis');
  let lHabis = document.getElementById('listSemakHabis');
  if(wHabis) wHabis.style.display = habisList.length ? 'block' : 'none';
  if(lHabis && habisList.length){
    lHabis.innerHTML = habisList.map(m => {
      let pil = _semakHabisPilihan[m.menu_id] || 'tetap';
      return `<div class="stok-menu-row" style="padding:8px 10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <b>${esc(m.nama)}</b>
          <div style="display:flex;gap:6px">
            <button type="button" class="${pil === 'buka' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakHabis('${esc(m.menu_id)}','buka')">${esc(TT('buka_lagi', 'Buka lagi'))}</button>
            <button type="button" class="${pil === 'tetap' ? 'btn-danger' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakHabis('${esc(m.menu_id)}','tetap')">${esc(TT('tetap_habis', 'Tetap habis'))}</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  let sisaList = Array.isArray(d.sisa_porsi) ? d.sisa_porsi : [];
  let wSisa = document.getElementById('wrapSemakSisa');
  let lSisa = document.getElementById('listSemakSisa');
  if(wSisa) wSisa.style.display = sisaList.length ? 'block' : 'none';
  if(lSisa && sisaList.length){
    lSisa.innerHTML = sisaList.map(m => {
      let pil = _semakSisaPilihan[m.menu_id] || 'jual';
      let val = _semakSisaAngka[m.menu_id] !== undefined ? _semakSisaAngka[m.menu_id] : String(m.stok);
      let inputBetul = pil === 'betulkan'
        ? `<div style="margin-top:6px"><input type="number" min="0" step="1" value="${esc(val)}" style="max-width:120px" oninput="ubahStokSemakSisa('${esc(m.menu_id)}',this.value)"></div>`
        : '';
      return `<div class="stok-menu-row" style="padding:8px 10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div><b>${esc(m.nama)}</b> <small class="muted">(${esc(String(m.stok))} ${esc(TT('stok_porsi', 'porsi'))})</small></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="${pil === 'jual' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','jual')">${esc(TT('masih_bisa_jual', 'Masih bisa jual'))}</button>
            <button type="button" class="${pil === 'buang' ? 'btn-danger' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','buang')">${esc(TT('buang_sisa', 'Buang sisa'))}</button>
            <button type="button" class="${pil === 'betulkan' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','betulkan')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
          </div>
        </div>
        ${inputBetul}
      </div>`;
    }).join('');
  }

  let menuMinus = Array.isArray(d.menu_minus) ? d.menu_minus : [];
  let bahanMinus = Array.isArray(d.bahan_minus) ? d.bahan_minus : [];
  let wMinus = document.getElementById('wrapSemakMinus');
  let lMinus = document.getElementById('listSemakMinus');
  if(wMinus) wMinus.style.display = (menuMinus.length || bahanMinus.length) ? 'block' : 'none';
  if(lMinus && (menuMinus.length || bahanMinus.length)){
    let htmlM = menuMinus.map(m => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border:1px solid rgba(220,38,38,.25);border-radius:8px">
      <span><b>${esc(m.nama)}</b> <b class="text-danger">${esc(String(m.stok))}</b> <small class="muted">${esc(TT('stok_porsi', 'porsi'))}</small></span>
      <button type="button" class="btn-ghost" style="min-height:30px;padding:3px 10px;font-size:12px" onclick="betulkanMinusDariSemak('menu','${esc(m.menu_id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
    </div>`).join('');
    let htmlB = bahanMinus.map(b => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border:1px solid rgba(220,38,38,.25);border-radius:8px">
      <span><b>${esc(b.nama)}</b> <b class="text-danger">${esc(formatQtyBahan(b.stok))}</b> <small class="muted">${esc(b.satuan)}</small></span>
      <button type="button" class="btn-ghost" style="min-height:30px;padding:3px 10px;font-size:12px" onclick="betulkanMinusDariSemak('bahan','${esc(b.bahan_id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
    </div>`).join('');
    lMinus.innerHTML = htmlM + htmlB;
  }
}
function pilihSemakHabis(menuId, pilih){
  _semakHabisPilihan[menuId] = pilih;
  renderModalSemakPagi();
}
function pilihSemakSisa(menuId, pilih){
  _semakSisaPilihan[menuId] = pilih;
  renderModalSemakPagi();
}
function ubahStokSemakSisa(menuId, val){
  _semakSisaAngka[menuId] = val;
}
async function betulkanMinusDariSemak(jenis, id){
  if(typeof muatRuangStok === 'function' && (!stokRuangRows.length || !stokBahanRows.length)){
    try{ await muatRuangStok(); }catch(_){}
  }
  if(jenis === 'menu') bukaSheetAturStok(id);
  else bukaSheetAturBahan(id);
}
async function lewatiSemakPagi(btnEl){
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/semak-pagi/simpan', { kode_warung: KODE, aksi: 'lewati' });
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    let modal = document.getElementById('modalSemakPagi');
    if(modal) modal.classList.remove('open');
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function selesaiSemakPagi(btnEl){
  if(!_semakPagiData) return;
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';
  let kepHabis = (_semakPagiData.habis_lama || []).map(m => ({ menu_id: m.menu_id, pilih: _semakHabisPilihan[m.menu_id] || 'tetap' }));
  let kepSisa = [];
  for(const m of (_semakPagiData.sisa_porsi || [])){
    let pil = _semakSisaPilihan[m.menu_id] || 'jual';
    let item = { menu_id: m.menu_id, pilih: pil };
    if(pil === 'betulkan'){
      let raw = String(_semakSisaAngka[m.menu_id] ?? '').trim();
      if(raw === '' || isNaN(Number(raw)) || Number(raw) < 0 || Math.floor(Number(raw)) !== Number(raw)){
        if(errEl) errEl.textContent = m.nama + ': angka fizikal harus bilangan bulat >= 0.';
        return;
      }
      item.stok_baru = Math.floor(Number(raw));
    }
    kepSisa.push(item);
  }
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/semak-pagi/simpan', {
      kode_warung: KODE,
      aksi: 'selesai',
      keputusan_habis: kepHabis,
      keputusan_sisa: kepSisa,
    });
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    let modal = document.getElementById('modalSemakPagi');
    if(modal) modal.classList.remove('open');
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    if(typeof muatRuangStok === 'function') await muatRuangStok();
    tampilFeedbackBos('success', TT('semak_pagi', 'Semak pagi') + ' selesai.');
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}

if(typeof window !== 'undefined'){
  window.muatRuangStok = muatRuangStok;
  window.renderRuangStok = renderRuangStok;
  window.renderDaftarBahan = renderDaftarBahan;
  window.bukaSheetTambahStok = bukaSheetTambahStok;
  window.bukaSheetAturStok = bukaSheetAturStok;
  window.bukaSheetTambahBahan = bukaSheetTambahBahan;
  window.bukaSheetAturBahan = bukaSheetAturBahan;
  window.bukaSheetKurangBahan = bukaSheetKurangBahan;
  window.tutupSheetKurangBahan = tutupSheetKurangBahan;
  window.simpanKurangBahan = simpanKurangBahan;
  window.toggleTampilSisaKatalog = toggleTampilSisaKatalog;
  window.tutupSheetStok = tutupSheetStok;
  window.simpanSheetStok = simpanSheetStok;
  window.toggleRiwayatMenuStok = toggleRiwayatMenuStok;
  window.toggleRiwayatBahanStok = toggleRiwayatBahanStok;
  window.toggleSebabLainStok = toggleSebabLainStok;
  window.setCepatTambahStok = setCepatTambahStok;
  window.bukaSheetBahanBaru = bukaSheetBahanBaru;
  window.tutupSheetBahanBaru = tutupSheetBahanBaru;
  window.simpanBahanBaru = simpanBahanBaru;
  window.hapusBahanStok = hapusBahanStok;
  window.bukaSheetRincianMenu = bukaSheetRincianMenu;
  window.tutupSheetRincianMenu = tutupSheetRincianMenu;
  window.tambahBarisRincian = tambahBarisRincian;
  window.ubahBarisRincian = ubahBarisRincian;
  window.hapusBarisRincian = hapusBarisRincian;
  window.simpanRincianMenu = simpanRincianMenu;
  window.hitungPerkiraanPorsiLayar = hitungPerkiraanPorsiLayar;
  window.hitungDetailPerkiraanPorsiLayar = hitungDetailPerkiraanPorsiLayar;
  window.getSatuanSekeluargaLayar = getSatuanSekeluargaLayar;
  window.bukaModalTukarCara = bukaModalTukarCara;
  window.tutupModalTukarCara = tutupModalTukarCara;
  window.tambahBarisTukarRincian = tambahBarisTukarRincian;
  window.ubahBarisTukarRincian = ubahBarisTukarRincian;
  window.hapusBarisTukarRincian = hapusBarisTukarRincian;
  window.simpanTukarCara = simpanTukarCara;
  window.cekSemakPagiBos = cekSemakPagiBos;
  window.renderModalSemakPagi = renderModalSemakPagi;
  window.pilihSemakHabis = pilihSemakHabis;
  window.pilihSemakSisa = pilihSemakSisa;
  window.ubahStokSemakSisa = ubahStokSemakSisa;
  window.betulkanMinusDariSemak = betulkanMinusDariSemak;
  window.lewatiSemakPagi = lewatiSemakPagi;
  window.selesaiSemakPagi = selesaiSemakPagi;
}

// RUANGAN GROW BOS (hanya membaca ringkasan angka)
let growData = null;
let _growLoading = false;
let _growNeedReload = false;

function formatAngkaGrow1(v){
  let n = Number(v);
  if(!Number.isFinite(n)) return '0';
  let r = Math.round(n * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
}
function renderGrowListHtml(items, emptyText, mapFn){
  if(!Array.isArray(items) || !items.length){
    return '<p class="muted" style="margin:4px 0">' + esc(emptyText) + '</p>';
  }
  return items.map(mapFn).join('');
}
function renderGrowJamChartHtml(jamRamai){
  let jr = jamRamai && typeof jamRamai === 'object' ? jamRamai : null;
  let perJam = jr && Array.isArray(jr.per_jam) ? jr.per_jam : [];
  let maxVal = 0;
  for(let i = 0; i < perJam.length; i++){
    let p = Number(perJam[i] && perJam[i].pesanan) || 0;
    if(p > maxVal) maxVal = p;
  }
  if(!perJam.length || maxVal <= 0){
    return '<p class="muted" style="margin:4px 0">' + esc(TT('grow_kosong_jam_ramai', 'Belum ada pesanan selesai dalam 14 hari terakhir untuk menampilkan jam ramai.')) + '</p>';
  }
  let map = {};
  perJam.forEach(r => {
    let h = Number(r && r.jam);
    if(Number.isInteger(h) && h >= 0 && h <= 23) map[h] = Number(r.pesanan) || 0;
  });
  let peakJam = jr.jam !== null && jr.jam !== undefined ? Number(jr.jam) : -1;
  let pesananLbl = TT('grow_pesanan_label', 'pesanan');
  let cols = [];
  for(let h = 0; h < 24; h++){
    let cnt = map[h] || 0;
    let pct = cnt > 0 ? Math.min(100, Math.max(8, Math.round((cnt / maxVal) * 100))) : 2;
    let isPeak = h === peakJam && cnt > 0;
    let hh = String(h).padStart(2, '0');
    let barCls = 'grow-hour-bar' + (isPeak ? ' is-peak' : (cnt === 0 ? ' is-zero' : ''));
    let lblCls = 'grow-hour-lbl' + (isPeak ? ' is-peak' : '') + ((h % 2 === 1) ? ' is-odd-hide' : '');
    let tip = hh + ':00 — ' + cnt + ' ' + pesananLbl;
    cols.push(`<div class="grow-hour-col" title="${esc(tip)}"><div class="grow-hour-bar-wrap"><div class="${barCls}" style="height:${pct}%"></div></div><span class="${lblCls}">${esc(hh)}</span></div>`);
  }
  return '<div class="grow-hours-chart">' + cols.join('') + '</div>';
}
function renderRuangGrow(){
  let d = growData;
  if(!d || typeof d !== 'object') return;
  let hariIni = d.hari_ini || { omzet: 0, pesanan: 0, porsi_terjual: 0 };
  let kemarin = d.kemarin_sama_jam || { omzet: 0, pesanan: 0 };
  let batal = d.batal || { jumlah_7_hari: 0, persen_dari_pesanan: 0 };
  let jamRamai = d.jam_ramai || { jam: null, pesanan: 0, per_jam: [] };
  let porsiLbl = TT('grow_porsi_label', 'porsi');
  let pesananLbl = TT('grow_pesanan_label', 'pesanan');

  let metaEl = document.getElementById('growMetaInfo');
  if(metaEl){
    let tgl = d.tanggal ? String(d.tanggal) : '-';
    let tzLbl = tzLabelShort(d.zona_waktu || tzWarung());
    metaEl.textContent = tgl + ' • ' + tzLbl;
  }
  let omzetEl = document.getElementById('growOmzetHariIni');
  if(omzetEl) omzetEl.textContent = FM(hariIni.omzet || 0);
  let porsiEl = document.getElementById('growPorsiMeta');
  if(porsiEl) porsiEl.textContent = TT('grow_porsi_terjual', 'Porsi terjual') + ': ' + (Number(hariIni.porsi_terjual) || 0) + ' ' + porsiLbl;

  let deltaEl = document.getElementById('growPerubahan');
  let kemEl = document.getElementById('growKemarinMeta');
  if(deltaEl){
    if(d.perubahan_persen === null || d.perubahan_persen === undefined || !Number.isFinite(Number(d.perubahan_persen))){
      deltaEl.className = 'grow-delta is-flat';
      deltaEl.textContent = '—';
      if(kemEl) kemEl.textContent = TT('grow_kemarin_kosong', 'Belum ada data kemarin');
    }else{
      let pct = Number(d.perubahan_persen);
      if(pct > 0){
        deltaEl.className = 'grow-delta is-up';
        deltaEl.textContent = '▲ +' + formatAngkaGrow1(pct) + '%';
      }else if(pct < 0){
        deltaEl.className = 'grow-delta is-down';
        deltaEl.textContent = '▼ ' + formatAngkaGrow1(pct) + '%';
      }else{
        deltaEl.className = 'grow-delta is-flat';
        deltaEl.textContent = '— 0%';
      }
      if(kemEl) kemEl.textContent = TT('grow_kemarin_label', 'Kemarin') + ': ' + FM(kemarin.omzet || 0) + ' (' + (Number(kemarin.pesanan) || 0) + ' ' + pesananLbl + ')';
    }
  }

  let pesEl = document.getElementById('growPesananHariIni');
  if(pesEl) pesEl.textContent = String(Number(hariIni.pesanan) || 0);
  let batEl = document.getElementById('growBatalMeta');
  if(batEl) batEl.textContent = TT('grow_batal_7_hari', 'Batal 7 hari') + ': ' + (Number(batal.jumlah_7_hari) || 0) + ' (' + formatAngkaGrow1(batal.persen_dari_pesanan || 0) + '%)';

  let puncakEl = document.getElementById('growJamPuncak');
  if(puncakEl){
    if(jamRamai.jam !== null && jamRamai.jam !== undefined && Number(jamRamai.pesanan) > 0){
      let hh = String(Number(jamRamai.jam)).padStart(2, '0');
      puncakEl.textContent = TT('grow_jam_puncak', 'Jam paling ramai') + ': ' + hh + ':00 (' + Number(jamRamai.pesanan) + ' ' + pesananLbl + ')';
    }else{
      puncakEl.textContent = '-';
    }
  }
  let chartEl = document.getElementById('growJamChart');
  if(chartEl) chartEl.innerHTML = renderGrowJamChartHtml(jamRamai);

  let terlarisEl = document.getElementById('growListTerlaris');
  if(terlarisEl){
    terlarisEl.innerHTML = renderGrowListHtml(d.menu_terlaris, TT('grow_kosong_terlaris', 'Belum ada penjualan selesai dalam 7 hari terakhir.'), (r, idx) =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${idx + 1}. ${esc(r.nama)}</b></div>
        <div style="text-align:right;flex-shrink:0">
          <b class="num-mono">${esc(String(Number(r.porsi) || 0))} ${esc(porsiLbl)}</b><br>
          <small class="muted num-mono">${esc(FM(r.omzet || 0))}</small>
        </div>
      </div>`
    );
  }

  let habisEl = document.getElementById('growListStokHabis');
  if(habisEl){
    let tjLbl = TT('grow_terjual_7_hari', 'Terjual 7 hari');
    habisEl.innerHTML = renderGrowListHtml(d.stok_habis, TT('grow_kosong_stok_habis', 'Tidak ada menu aktif yang stoknya habis.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted">${esc(tjLbl)}: ${esc(String(Number(r.terjual_7_hari) || 0))} ${esc(porsiLbl)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><span class="tag batal">${esc(TT('stok_habis', 'HABIS'))}</span></div>
      </div>`
    );
  }

  let menipisEl = document.getElementById('growListStokMenipis');
  if(menipisEl){
    let lajuLbl = TT('grow_laju_hari', '/hari');
    let sisaLbl = TT('grow_sisa_hari', 'hari lagi');
    let stokLbl = TT('stok', 'Stok');
    menipisEl.innerHTML = renderGrowListHtml(d.stok_menipis, TT('grow_kosong_stok_menipis', 'Tidak ada stok menu yang diperkirakan habis dalam 3 hari.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(String(Number(r.stok) || 0))} • ${esc(formatAngkaGrow1(r.laju_per_hari))}${esc(lajuLbl)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono text-danger">${esc(formatAngkaGrow1(r.sisa_hari))} ${esc(sisaLbl)}</b></div>
      </div>`
    );
  }

  let bahanEl = document.getElementById('growListBahanMenipis');
  if(bahanEl){
    let sisaLbl = TT('grow_sisa_hari', 'hari lagi');
    let stokLbl = TT('stok', 'Stok');
    bahanEl.innerHTML = renderGrowListHtml(d.bahan_menipis, TT('grow_kosong_bahan_menipis', 'Tidak ada bahan yang diperkirakan habis dalam 3 hari.'), r => {
      let sat = r.satuan ? (' ' + String(r.satuan).trim()) : '';
      return `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(formatAngkaStok(r.stok) + sat)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono text-danger">${esc(formatAngkaGrow1(r.sisa_hari))} ${esc(sisaLbl)}</b></div>
      </div>`;
    });
  }

  let sepiEl = document.getElementById('growListMenuSepi');
  if(sepiEl){
    let stokLbl = TT('stok', 'Stok');
    sepiEl.innerHTML = renderGrowListHtml(d.menu_sepi, TT('grow_kosong_sepi', 'Tidak ada menu sepi. Semua menu aktif terjual dalam 14 hari terakhir.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${esc(r.nama)}</b></div>
        <div style="text-align:right;flex-shrink:0">
          <b class="num-mono">${esc(FM(r.harga || 0))}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(String(Number(r.stok) || 0))}</small>
        </div>
      </div>`
    );
  }
}
async function muatRuangGrow(){
  if(!KODE) return;
  if(_growLoading){ _growNeedReload = true; return; }
  _growLoading = true;
  let metaEl = document.getElementById('growMetaInfo');
  let chartEl = document.getElementById('growJamChart');
  let baruEl = document.getElementById('growListSaranBaru');
  if(!growData){
    if(metaEl) metaEl.textContent = TT('loading', 'Memuat...');
    if(chartEl) chartEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  }
  if(!_growSaranLoaded && baruEl){
    baruEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  }
  try{
    let bhs = getBahasaAktifGrow();
    let br = await apiPost('/api/grow/briefing', { kode_warung: KODE, bahasa: bhs });
    growLockedState = null;
    if(br && br.ok !== false && br.mode_awal){
      growBriefingState = br;
      renderGrowOnboarding(br);
      if(!growDemoData) setGrowViewMode('onboarding');
      return;
    }
    let [r, sr, sel] = await Promise.all([
      apiPost('/api/grow/ringkasan', { kode_warung: KODE }),
      apiPost('/api/grow/saran/list', { kode_warung: KODE }),
      apiPost('/api/grow/select/beranda', { kode_warung: KODE, bahasa: bhs }).catch(() => null),
    ]);
    if(!growDemoData) setGrowViewMode('active');
    if(r && r.ok !== false){
      growData = r;
      renderRuangGrow();
    }
    if(sr && sr.ok !== false){
      growSaranBaru = Array.isArray(sr.baru) ? sr.baru : [];
      growSaranRiwayat = Array.isArray(sr.riwayat) ? sr.riwayat : [];
      _growSaranLoaded = true;
      renderSaranGrow();
    }
    if(br && br.ok !== false){
      growBriefingState = br;
      renderBriefingGrow();
      renderMingguanGrow();
    }
    if(sel && sel.ok !== false){
      growSelectBeranda = sel;
      if(!growSelectSesi) renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(e && e.status === 403 && e.data && e.data.locked === true){
      growLockedState = e.data;
      renderGrowLocked(e.data);
      if(!growDemoData) setGrowViewMode('locked');
      return;
    }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(metaEl) metaEl.textContent = TT('gagal', 'Gagal') + ': ' + msg;
    if(!growData && chartEl) chartEl.innerHTML = '<p class="muted text-danger">' + esc(msg) + '</p>';
  }finally{
    _growLoading = false;
    if(_growNeedReload){
      _growNeedReload = false;
      muatRuangGrow();
    }
  }
}
if(typeof window !== 'undefined'){
  window.muatRuangGrow = muatRuangGrow;
  window.renderRuangGrow = renderRuangGrow;
  window.renderGrowJamChartHtml = renderGrowJamChartHtml;
  window.formatAngkaGrow1 = formatAngkaGrow1;
}

// BAGIAN SARAN DI RUANGAN GROW (Putaran 5 — manual, daftar putih)
let growSaranBaru = [];
let growSaranRiwayat = [];
let _growSaranLoaded = false;
let _growAbaikanOpenId = '';

function formatAkibatSaranGrow(s){
  let aksi = (s && s.aksi_obj && typeof s.aksi_obj === 'object') ? s.aksi_obj : null;
  if(!aksi && s && typeof s.aksi === 'string'){
    try{ aksi = JSON.parse(s.aksi); }catch(_){ aksi = null; }
  }
  if(!aksi || typeof aksi.tipe !== 'string') return '';
  if(aksi.tipe === 'diskon_menu'){
    let nama = (s && s.target_nama) ? String(s.target_nama) : '';
    if(!nama && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === aksi.menu_id);
      if(m && m.n) nama = String(m.n);
    }
    if(!nama) nama = TT('menu', 'Menu');
    return nama + ' ' + TT('grow_saran_akibat_diskon', 'diskon') + ' ' + (Number(aksi.diskon) || 0) + ' ' + TT('grow_saran_persen', 'persen');
  }
  if(aksi.tipe === 'harga_menu'){
    let nama = (s && s.target_nama) ? String(s.target_nama) : '';
    if(!nama && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === aksi.menu_id);
      if(m && m.n) nama = String(m.n);
    }
    if(!nama) nama = TT('menu', 'Menu');
    return nama + ' ' + TT('grow_saran_akibat_harga', 'harga menjadi') + ' ' + FM(Number(aksi.harga) || 0);
  }
  if(aksi.tipe === 'pengingat'){
    return TT('grow_saran_akibat_pengingat', 'Pengingat saja, tidak mengubah data.');
  }
  return TT('grow_saran_aksi_tidak_dikenal', 'Aksi tidak dikenali.');
}
function labelStatusSaranGrow(status){
  let st = String(status || '').toLowerCase();
  if(st === 'diterima') return { text: TT('grow_saran_status_diterima', 'Diterima'), cls: 'siap' };
  if(st === 'selesai') return { text: TT('grow_saran_status_selesai', 'Selesai'), cls: 'siap' };
  if(st === 'diabaikan') return { text: TT('grow_saran_status_diabaikan', 'Diabaikan'), cls: 'batal' };
  return { text: TT('grow_saran_status_baru', 'Baru'), cls: '' };
}
function renderSaranGrow(){
  let baruEl = document.getElementById('growListSaranBaru');
  let riwEl = document.getElementById('growListSaranRiwayat');
  if(baruEl){
    if(!growSaranBaru.length){
      baruEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('grow_saran_kosong', 'Belum ada saran baru. Tekan Periksa Saran.')) + '</p>';
    }else{
      let lblTerima = TT('grow_saran_terima', 'Terima');
      let lblAbaikan = TT('grow_saran_abaikan', 'Abaikan');
      let lblKonf = TT('grow_saran_konfirmasi_abaikan', 'Konfirmasi Abaikan');
      let lblBatal = TT('batal', 'Batal');
      let phAlasan = TT('grow_saran_alasan_ph', 'Alasan singkat (opsional)...');
      let lblAkibat = TT('grow_saran_akibat', 'Akibat');
      baruEl.innerHTML = growSaranBaru.map(s => {
        let sid = String(s.id || '');
        let efek = formatAkibatSaranGrow(s);
        let isDiskon = s.aksi_obj && (s.aksi_obj.tipe === 'diskon_menu' || s.aksi_obj.tipe === 'harga_menu');
        let efekHtml = efek
          ? (isDiskon
              ? `<div class="grow-saran-efek">${esc(lblAkibat)}: ${esc(efek)}</div>`
              : `<div class="grow-sub-meta">${esc(efek)}</div>`)
          : '';
        let abaikanBox = '';
        if(_growAbaikanOpenId === sid){
          abaikanBox = `<div class="grow-saran-abaikan-box">
            <input type="text" id="inAlasanAbaikanGrow" maxlength="300" placeholder="${esc(phAlasan)}">
            <div class="grow-saran-aksi" style="margin-top:0">
              <button type="button" class="btn-primary" data-saran-id="${esc(sid)}" onclick="kirimAbaikanSaranGrow(this)">${esc(lblKonf)}</button>
              <button type="button" class="btn-ghost" onclick="tutupAbaikanSaranGrow()">${esc(lblBatal)}</button>
            </div>
          </div>`;
        }
        let aiBadge = s.sumber === 'ai'
          ? `<span class="grow-ai-badge">${esc(TT('grow_saran_badge_ai', 'AI'))}</span>`
          : '';
        return `<div class="grow-saran-item">
          <div class="grow-saran-judul">${esc(s.judul)}${aiBadge}</div>
          <p class="grow-saran-isi">${esc(s.isi)}</p>
          ${efekHtml}
          <div class="grow-saran-aksi">
            <button type="button" class="btn-primary" data-saran-id="${esc(sid)}" onclick="terimaSaranGrow(this)">${esc(lblTerima)}</button>
            <button type="button" class="btn-ghost" data-saran-id="${esc(sid)}" onclick="bukaAbaikanSaranGrow(this)">${esc(lblAbaikan)}</button>
          </div>
          ${abaikanBox}
        </div>`;
      }).join('');
    }
  }
  if(riwEl){
    if(!growSaranRiwayat.length){
      riwEl.innerHTML = '<p class="muted" style="margin:4px 0;font-size:12px">' + esc(TT('grow_saran_riwayat_kosong', 'Belum ada keputusan saran.')) + '</p>';
    }else{
      let lblOleh = TT('stok_oleh_label', 'Oleh');
      let lblAlasan = TT('grow_saran_alasan_label', 'Alasan');
      riwEl.innerHTML = growSaranRiwayat.map(s => {
        let st = labelStatusSaranGrow(s.status);
        let meta = formatWaktuRiwayatStok(s.diputuskan_pada || s.dibuat_pada);
        if(s.oleh_nama) meta += ' • ' + lblOleh + ': ' + s.oleh_nama;
        let alasanHtml = s.alasan_abaikan
          ? `<br><small class="muted">${esc(lblAlasan)}: ${esc(s.alasan_abaikan)}</small>`
          : '';
        return `<div class="stok-hist-row">
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <b>${esc(s.judul)}</b>
              <span class="tag ${st.cls}">${esc(st.text)}</span>
            </div>
            <small class="muted">${esc(meta)}</small>${alasanHtml}
          </div>
        </div>`;
      }).join('');
    }
  }
}
async function muatSaranGrow(){
  if(!KODE) return;
  let sr = await apiPost('/api/grow/saran/list', { kode_warung: KODE });
  if(sr && sr.ok !== false){
    growSaranBaru = Array.isArray(sr.baru) ? sr.baru : [];
    growSaranRiwayat = Array.isArray(sr.riwayat) ? sr.riwayat : [];
    _growSaranLoaded = true;
    renderSaranGrow();
  }
}
async function periksaSaranGrow(btn){
  if(!KODE) return;
  let infoEl = document.getElementById('growSaranInfo');
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/saran/buat', { kode_warung: KODE });
    let dibuat = Number(r && r.dibuat) || 0;
    let dilewati = Number(r && r.dilewati) || 0;
    let msg = dibuat + ' ' + TT('grow_saran_hasil_dibuat', 'saran baru dibuat') + ', ' + dilewati + ' ' + TT('grow_saran_hasil_dilewati', 'dilewati') + '.';
    if(infoEl) infoEl.textContent = msg;
    await muatSaranGrow();
    tampilFeedbackBos('success', msg);
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(infoEl) infoEl.textContent = TT('gagal', 'Gagal') + ': ' + msg;
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
function bukaAbaikanSaranGrow(btn){
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  _growAbaikanOpenId = (_growAbaikanOpenId === sid) ? '' : sid;
  renderSaranGrow();
}
function tutupAbaikanSaranGrow(){
  _growAbaikanOpenId = '';
  renderSaranGrow();
}
async function terimaSaranGrow(btn){
  if(!KODE) return;
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/saran/terima', { kode_warung: KODE, saran_id: sid });
    if(r && r.menu && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === r.menu.id || x.id === r.menu.$id);
      if(m){
        if(r.menu.diskon !== undefined) m.diskon = Math.min(100, Math.max(0, Number(r.menu.diskon) || 0));
        if(r.menu.harga !== undefined) m.h = Number(r.menu.harga) || m.h;
      }
      renderRakit();
    }
    if(_growAbaikanOpenId === sid) _growAbaikanOpenId = '';
    await muatSaranGrow();
    let isSelesai = r && r.row && r.row.status === 'selesai';
    tampilFeedbackBos('success', isSelesai
      ? TT('grow_saran_berhasil_selesai', 'Pengingat ditandai selesai.')
      : TT('grow_saran_berhasil_diterima', 'Saran diterima dan dijalankan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
async function kirimAbaikanSaranGrow(btn){
  if(!KODE) return;
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  let inEl = document.getElementById('inAlasanAbaikanGrow');
  let alasan = inEl ? String(inEl.value || '').trim() : '';
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/grow/saran/abaikan', { kode_warung: KODE, saran_id: sid, alasan: alasan });
    _growAbaikanOpenId = '';
    await muatSaranGrow();
    tampilFeedbackBos('success', TT('grow_saran_berhasil_diabaikan', 'Saran diabaikan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
// BAGIAN BRIEFING PAGI, MODE AWAL, LAPORAN MINGGUAN, & BAHASA (Putaran 6)
let growBriefingState = null;

function getBahasaAktifGrow(){
  try{
    let b = (typeof window !== 'undefined' && typeof window.getBahasa === 'function')
      ? window.getBahasa()
      : (localStorage.getItem('bahasa_hp') || 'ms');
    b = String(b || 'ms').trim().toLowerCase();
    return (b === 'ms' || b === 'id' || b === 'en') ? b : 'ms';
  }catch(_){
    return 'ms';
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

function renderBriefingGrow(){
  let bodyEl = document.getElementById('growBriefingBody');
  let metaEl = document.getElementById('growBriefingMeta');
  if(!bodyEl) return;
  let st = growBriefingState;
  if(!st){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<p class="muted" style="margin:4px 0;font-size:12.5px">' + esc(TT('grow_briefing_kosong', 'Briefing pagi belum tersedia. Dibuat otomatis sekitar jam 2 pagi bila kedai ada jualan kemarin.')) + '</p>';
    return;
  }
  let lblKemarin = TT('grow_briefing_kemarin', 'Keadaan Kemarin');
  let lblPrio = TT('grow_briefing_prioritas', 'Satu Prioritas Hari Ini');
  let lblAngka = TT('grow_briefing_angka', 'Satu Angka yang Dijaga');

  if(st.mode_awal){
    let demo = st.contoh_demo || {};
    let hari = Number(st.hari_jualan) || 0;
    let minHari = Number(st.min_hari_jualan) || 3;
    let badge = demo.label_demo || TT('grow_briefing_demo_badge', 'Contoh dari kedai demo');
    let ket = demo.keterangan || TT('grow_briefing_demo_info', 'Saran kedai sendiri muncul sesudah 3 hari jualan.');
    if(metaEl) metaEl.textContent = TT('grow_briefing_hari_jualan', 'Hari jualan tercatat') + ': ' + hari + '/' + minHari;
    bodyEl.innerHTML = `<div class="grow-briefing-demo"><b>${esc(badge)}</b> — ${esc(ket)}</div>
      <div class="grow-briefing-grid">
        <div class="grow-briefing-box"><small>${esc(lblKemarin)}</small><p>${esc(demo.keadaan_kemarin || '')}</p></div>
        <div class="grow-briefing-box"><small>${esc(lblPrio)}</small><p>${esc(demo.prioritas_hari_ini || '')}</p></div>
        <div class="grow-briefing-box"><small>${esc(lblAngka)}</small><p>${esc(demo.angka_dijaga || '')}</p></div>
      </div>`;
    return;
  }

  let b = st.briefing;
  if(!b){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<p class="muted" style="margin:4px 0;font-size:12.5px">' + esc(TT('grow_briefing_kosong', 'Briefing pagi belum tersedia. Dibuat otomatis sekitar jam 2 pagi bila kedai ada jualan kemarin.')) + '</p>';
    return;
  }

  let aiTag = b.sumber === 'ai' ? ' • ' + TT('grow_saran_badge_ai', 'AI') : '';
  if(metaEl) metaEl.textContent = (b.tanggal || '') + aiTag;

  let hasilHtml = '';
  let hasilList = Array.isArray(b.hasil_saran) ? b.hasil_saran : [];
  if(hasilList.length){
    let itemsHtml = hasilList.map(h => `<li>${esc(h && h.catatan ? h.catatan : '')}</li>`).join('');
    hasilHtml = `<div class="grow-briefing-hasil"><b>${esc(TT('grow_briefing_hasil_judul', 'Hasil Saran 7 Hari Lalu'))}</b><ul>${itemsHtml}</ul></div>`;
  }

  let bid = String(b.id || '');
  let respon = String(b.status_respon || '');
  let clsBuat = respon === 'buat' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
  let clsTidak = respon === 'tidak_cocok' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
  let lblBuat = TT('grow_briefing_saya_buat', 'Saya buat');
  let lblTidak = TT('grow_briefing_tidak_cocok', 'Tidak cocok');
  let statusNote = '';
  if(respon === 'buat'){
    statusNote = `<small class="muted" style="align-self:center">${esc(TT('grow_briefing_respon_buat_ok', 'Ditandai: Saya buat'))}</small>`;
  }else if(respon === 'tidak_cocok'){
    statusNote = `<small class="muted" style="align-self:center">${esc(TT('grow_briefing_respon_tidak_ok', 'Ditandai: Tidak cocok'))}</small>`;
  }

  bodyEl.innerHTML = `<div class="grow-briefing-grid">
      <div class="grow-briefing-box"><small>${esc(lblKemarin)}</small><p>${esc(b.keadaan_kemarin)}</p></div>
      <div class="grow-briefing-box"><small>${esc(lblPrio)}</small><p>${esc(b.prioritas_hari_ini)}</p></div>
      <div class="grow-briefing-box"><small>${esc(lblAngka)}</small><p>${esc(b.angka_dijaga)}</p></div>
    </div>
    ${hasilHtml}
    <div class="grow-saran-aksi">
      <button type="button" class="${clsBuat}" data-briefing-id="${esc(bid)}" data-respon="buat" onclick="responBriefingGrow(this)">${esc(lblBuat)}</button>
      <button type="button" class="${clsTidak}" data-briefing-id="${esc(bid)}" data-respon="tidak_cocok" onclick="responBriefingGrow(this)">${esc(lblTidak)}</button>
      ${statusNote}
    </div>`;
}

function renderMingguanGrow(){
  let cardEl = document.getElementById('growMingguanCard');
  let bodyEl = document.getElementById('growMingguanBody');
  let metaEl = document.getElementById('growMingguanMeta');
  if(!cardEl || !bodyEl) return;
  let m = growBriefingState && growBriefingState.mingguan;
  if(!m){
    cardEl.classList.add('hidden');
    return;
  }
  cardEl.classList.remove('hidden');
  let aiTag = m.sumber === 'ai' ? ' • ' + TT('grow_saran_badge_ai', 'AI') : '';
  if(metaEl) metaEl.textContent = (m.minggu_key || '') + (m.tanggal_mulai && m.tanggal_selesai ? ' (' + m.tanggal_mulai + ' - ' + m.tanggal_selesai + ')' : '') + aiTag;
  let sorotan = Array.isArray(m.sorotan) ? m.sorotan : [];
  let sorotanHtml = sorotan.length
    ? `<div class="grow-briefing-hasil"><b>${esc(TT('grow_mingguan_sorotan', 'Sorotan Minggu Ini'))}</b><ul>${sorotan.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`
    : '';
  bodyEl.innerHTML = `<div class="grow-saran-judul">${esc(m.judul)}</div>
    <p class="grow-saran-isi" style="color:var(--ink)">${esc(m.isi)}</p>
    ${sorotanHtml}`;
}

async function responBriefingGrow(btn){
  if(!KODE || !btn || !btn.getAttribute) return;
  let bid = String(btn.getAttribute('data-briefing-id') || '');
  let respon = String(btn.getAttribute('data-respon') || '');
  if(!bid || (respon !== 'buat' && respon !== 'tidak_cocok')) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/briefing/respon', { kode_warung: KODE, briefing_id: bid, respon: respon });
    if(r && r.row && growBriefingState){
      growBriefingState.briefing = r.row;
      renderBriefingGrow();
    }
    tampilFeedbackBos('success', TT('grow_briefing_respon_tersimpan', 'Jawaban disimpan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.muatSaranGrow = muatSaranGrow;
  window.renderSaranGrow = renderSaranGrow;
  window.periksaSaranGrow = periksaSaranGrow;
  window.terimaSaranGrow = terimaSaranGrow;
  window.bukaAbaikanSaranGrow = bukaAbaikanSaranGrow;
  window.tutupAbaikanSaranGrow = tutupAbaikanSaranGrow;
  window.kirimAbaikanSaranGrow = kirimAbaikanSaranGrow;
  window.formatAkibatSaranGrow = formatAkibatSaranGrow;
  window.renderBriefingGrow = renderBriefingGrow;
  window.renderMingguanGrow = renderMingguanGrow;
  window.responBriefingGrow = responBriefingGrow;
  window.simpanBahasaBosKeServer = simpanBahasaBosKeServer;
  window.getBahasaAktifGrow = getBahasaAktifGrow;
}

var growSelectBeranda = null;
var growSelectSesi = null;

function formatRmSelect(v){
  let n = Number(v);
  if(!isFinite(n) || n < 0) n = 0;
  return typeof FM === 'function' ? FM(n) : ((typeof window !== 'undefined' && typeof window.formatUang === 'function') ? window.formatUang(n) : String(n));
}

function renderSelectGrow(){
  let bodyEl = document.getElementById('growSelectBody');
  let metaEl = document.getElementById('growSelectMeta');
  if(!bodyEl) return;

  let sesi = growSelectSesi;
  if(sesi){
    let aiTag = sesi.sumber === 'ai' ? ' • ' + TT('grow_saran_badge_ai', 'AI') : '';
    let maxT = Number(sesi.max_tingkat) || 3;
    let curT = Number(sesi.tingkat) || 1;
    let jalur = Array.isArray(sesi.jalur) ? sesi.jalur : [];
    let pathText = [sesi.pintu_label || sesi.pintu].concat(jalur.map(j => String(j.label || ''))).filter(Boolean).join(' → ');

    if(sesi.tahap === 'tindakan' && sesi.tindakan){
      let td = sesi.tindakan;
      let usahaRaw = String(td.usaha || 'ringan').toLowerCase();
      let usahaLbl = usahaRaw === 'sedang'
        ? TT('grow_select_usaha_sedang', 'Sedang')
        : TT('grow_select_usaha_ringan', 'Ringan');
      let respon = String(sesi.status_respon || '');
      let clsBuat = respon === 'buat' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
      let clsTidak = respon === 'tidak_cocok' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
      if(metaEl) metaEl.textContent = (sesi.pintu_label || '') + aiTag;
      let dasarHtml = td.dasar_perkiraan
        ? `<div class="grow-sub-meta" style="margin:0 0 8px">${esc(td.dasar_perkiraan)}</div>`
        : '';
      bodyEl.innerHTML = `<div class="grow-select-path">${esc(pathText)}</div>
        <div class="grow-select-action-card">
          <div class="grow-select-action-title">${esc(td.judul || '')}</div>
          <p class="grow-select-action-body">${esc(td.tindakan || '')}</p>
          <div class="grow-select-metrics">
            <div class="grow-select-metric"><small>${esc(TT('grow_select_perkiraan', 'Perkiraan hasil'))}</small><b>${esc(formatRmSelect(td.perkiraan_hasil_rm))}</b></div>
            <div class="grow-select-metric"><small>${esc(TT('grow_select_usaha', 'Usaha'))}</small><b>${esc(usahaLbl)}</b></div>
            <div class="grow-select-metric"><small>${esc(TT('grow_select_modal', 'Modal'))}</small><b>${esc(formatRmSelect(td.modal_rm))}</b></div>
          </div>
          ${dasarHtml}
          <div class="grow-select-risk"><b>${esc(TT('grow_select_risiko', 'Risiko'))}:</b> ${esc(td.risiko || '')}</div>
          <div class="grow-saran-aksi">
            <button type="button" class="${clsBuat}" data-respon="buat" onclick="responSelectGrow(this)">${esc(TT('grow_select_saya_buat', 'Saya buat'))}</button>
            <button type="button" class="${clsTidak}" data-respon="tidak_cocok" onclick="responSelectGrow(this)">${esc(TT('grow_select_tidak_cocok', 'Tidak cocok'))}</button>
            <button type="button" class="btn-ghost" onclick="kembaliSelectGrow(this)">${esc(TT('grow_select_kembali', 'Kembali'))}</button>
            <button type="button" class="btn-ghost" onclick="tutupSelectGrow()">${esc(TT('grow_select_mula_semula', 'Pilih masalah lain'))}</button>
          </div>
        </div>`;
      return;
    }

    if(metaEl) metaEl.textContent = TT('grow_select_tingkat', 'Langkah') + ' ' + curT + '/' + maxT + aiTag;
    let choices = Array.isArray(sesi.pilihan) ? sesi.pilihan : [];
    let choicesHtml = choices.map(c =>
      `<button type="button" class="grow-select-choice" data-pilihan-id="${esc(c.id || '')}" onclick="pilihSelectGrow(this)">
        <b>${esc(c.label || '')}</b>
        ${c.ringkas ? `<small>${esc(c.ringkas)}</small>` : ''}
      </button>`
    ).join('');
    bodyEl.innerHTML = `<div class="grow-select-path">${esc(pathText)}</div>
      <div class="grow-select-q">${esc(sesi.pertanyaan || sesi.judul_langkah || '')}</div>
      <div class="grow-select-choices">${choicesHtml}</div>
      <div class="grow-saran-aksi">
        <button type="button" class="btn-ghost" onclick="tidakCocokSelectGrow(this)">${esc(TT('grow_select_tidak_cocok', 'Tidak cocok'))}</button>
        <button type="button" class="btn-ghost" onclick="kembaliSelectGrow(this)">${esc(TT('grow_select_kembali', 'Kembali'))}</button>
      </div>`;
    return;
  }

  let st = growSelectBeranda;
  if(!st){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<p class="muted" style="margin:4px 0;font-size:12.5px">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  if(metaEl) metaEl.textContent = '';
  let pp = st.paling_penting || null;
  let topHtml = '';
  if(pp && pp.pintu){
    topHtml = `<button type="button" class="grow-select-top" data-pintu="${esc(pp.pintu)}" onclick="mulaiSelectGrow(this)">
      <div class="grow-select-top-body">
        <span class="grow-select-top-kicker">${esc(TT('grow_select_paling_penting', 'Paling penting hari ini'))}</span>
        <span class="grow-select-top-title">${esc(pp.judul || pp.pintu_label || '')}</span>
        <span class="grow-select-top-sub">${esc(pp.alasan || '')}</span>
      </div>
      <span class="grow-select-top-go">${esc(TT('grow_select_masuk', 'Buka →'))}</span>
    </button>`;
  }
  let doors = Array.isArray(st.pintu) ? st.pintu : [];
  let doorsHtml = doors.map(d =>
    `<button type="button" class="grow-select-door" data-pintu="${esc(d.id || '')}" onclick="mulaiSelectGrow(this)">
      <b>${esc(d.label || '')}</b>
      <small>${esc(d.desc || '')}</small>
    </button>`
  ).join('');
  bodyEl.innerHTML = `${topHtml}<div class="grow-select-doors">${doorsHtml}</div>`;
}

function handleSelectExpired(){
  growSelectSesi = null;
  renderSelectGrow();
  tampilFeedbackBos('info', TT('grow_select_sesi_habis', 'Sesi habis (30 menit). Silakan pilih ulang.'));
}

function handleSelectConflict(err){
  let latest = err && err.data && err.data.sesi;
  if(latest && latest.sesi_id){
    growSelectSesi = latest;
    renderSelectGrow();
    return;
  }
  growSelectSesi = null;
  renderSelectGrow();
  if(typeof muatRuangGrow === 'function') muatRuangGrow();
}

async function mulaiSelectGrow(btnOrPintu){
  if(!KODE) return;
  let pintu = typeof btnOrPintu === 'string'
    ? btnOrPintu
    : String((btnOrPintu && btnOrPintu.getAttribute && btnOrPintu.getAttribute('data-pintu')) || '');
  if(!pintu) return;
  let btn = typeof btnOrPintu === 'object' ? btnOrPintu : null;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/mulai', { kode_warung: KODE, pintu: pintu, bahasa: getBahasaAktifGrow() });
    if(r && r.ok !== false && r.sesi_id){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function pilihSelectGrow(btn){
  if(!KODE || !growSelectSesi || !btn || !btn.getAttribute) return;
  let pid = String(btn.getAttribute('data-pilihan-id') || '');
  if(!pid) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/pilih', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, pilihan_id: pid });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function tidakCocokSelectGrow(btn){
  if(!KODE || !growSelectSesi) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/pilih', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, tidak_cocok: true });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function kembaliSelectGrow(btn){
  if(!KODE || !growSelectSesi) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/kembali', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id });
    if(r && r.kembali_ke_pintu){
      growSelectSesi = null;
      renderSelectGrow();
    }else if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

function tutupSelectGrow(){
  growSelectSesi = null;
  renderSelectGrow();
}

async function responSelectGrow(btn){
  if(!KODE || !growSelectSesi || !btn || !btn.getAttribute) return;
  let respon = String(btn.getAttribute('data-respon') || '');
  if(respon !== 'buat' && respon !== 'tidak_cocok') return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/respon', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, respon: respon });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
      tampilFeedbackBos('success', TT('grow_select_tersimpan', 'Keputusan SELECT disimpan.'));
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.renderSelectGrow = renderSelectGrow;
  window.mulaiSelectGrow = mulaiSelectGrow;
  window.pilihSelectGrow = pilihSelectGrow;
  window.tidakCocokSelectGrow = tidakCocokSelectGrow;
  window.kembaliSelectGrow = kembaliSelectGrow;
  window.tutupSelectGrow = tutupSelectGrow;
  window.responSelectGrow = responSelectGrow;
}

// KUNCI PAKET, MODE AWAL, & ETALASE DEMO 3 LANGKAH GROW
let growLockedState = null;
let growDemoData = null;
let growDemoStep = 1;
let growDemoChoice = '';
let growDemoSentDone = false;
let _growViewBeforeDemo = 'active';

function formatHargaGrowPayload(rm, tampilan, mataUang){
  let cur = String(mataUang || 'MYR').toUpperCase();
  if(cur === 'IDR'){
    let v = Number(tampilan);
    if(!Number.isFinite(v)){
      v = (typeof window.hitungHargaIdrDariRm === 'function')
        ? window.hitungHargaIdrDariRm(rm)
        : Math.round((Number(rm) || 0) * (Number(window.KURS_RM_RP) || 3000));
    }
    if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
      return window.formatUang(v, 'ID', { admin: true });
    }
    return 'Rp' + new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(v));
  }
  let n = Number(rm) || 0;
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(n, 'MY', { admin: true });
  }
  let minD = Number.isInteger(n) ? 0 : 2;
  return 'RM ' + new Intl.NumberFormat('en-MY', { minimumFractionDigits: minD, maximumFractionDigits: 2 }).format(n);
}

function setGrowViewMode(mode){
  let lockedEl = document.getElementById('growLockedBox');
  let onbEl = document.getElementById('growOnboardingBox');
  let demoEl = document.getElementById('growDemoBox');
  let activeEl = document.getElementById('growActiveContent');
  if(lockedEl) lockedEl.classList.toggle('hidden', mode !== 'locked');
  if(onbEl) onbEl.classList.toggle('hidden', mode !== 'onboarding');
  if(demoEl) demoEl.classList.toggle('hidden', mode !== 'demo');
  if(activeEl) activeEl.classList.toggle('hidden', mode !== 'active');
}

function renderGrowLocked(data){
  let el = document.getElementById('growLockedBox');
  if(!el || !data) return;
  let pkgName = String(data.paket_pembuka_nama || 'Pro');
  let pkgCode = String(data.paket_pembuka || '');
  let cur = String(data.mata_uang || (typeof window.negaraWarungAktif === 'function' && window.negaraWarungAktif(KODE) === 'ID' ? 'IDR' : 'MYR'));
  let negGrow = cur.toUpperCase() === 'IDR' ? 'ID' : 'MY';
  let addonPrice = formatHargaGrowPayload(data.addon_harga_rm, data.addon_harga_tampilan, cur);
  let pkgPrice = formatHargaGrowPayload(data.paket_pembuka_harga_rm, data.paket_pembuka_harga_tampilan, cur);
  let pkgLbl = (typeof window.formatTierLabelAdmin === 'function' && pkgCode) ? window.formatTierLabelAdmin(pkgCode, negGrow) : (pkgName + (pkgCode ? ' (' + pkgCode + ')' : ''));
  let tierLbl = (typeof window.formatTierLabelAdmin === 'function' && data.tier) ? window.formatTierLabelAdmin(data.tier, negGrow) : String(data.tier || '');
  let perBln = TT('grow_lock_per_bln', '/ bulan');
  el.innerHTML = `<span class="grow-gate-kicker">${esc(TT('grow_lock_badge', 'Fitur Pro / Add-on'))}</span>
    <h2 class="grow-gate-title">${esc(TT('grow_lock_judul', 'Grow + SELECT terkunci untuk kedai ini'))}</h2>
    <p class="grow-gate-desc">${esc(TT('grow_lock_desc', 'Lihat ringkasan harian, briefing pagi, saran tindakan, dan jalur SELECT dari data kedai Anda sendiri.'))}</p>
    <div class="grow-gate-price-grid">
      <div class="grow-gate-price-box">
        <small>${esc(TT('grow_lock_addon_lbl', 'Add-on Grow'))}</small>
        <b>${esc(addonPrice)} <span style="font-size:12px;font-weight:600;color:var(--muted)">${esc(perBln)}</span></b>
        <span>${esc(tierLbl)}</span>
      </div>
      <div class="grow-gate-price-box">
        <small>${esc(TT('grow_lock_paket_lbl', 'Termasuk di paket'))}</small>
        <b>${esc(pkgLbl)}</b>
        <span>${esc(pkgPrice)} ${esc(perBln)}</span>
      </div>
    </div>
    <div class="grow-gate-actions">
      <a class="btn-primary" href="tambahan.html">${esc(TT('grow_lock_beli_addon', 'Beli Add-on Grow'))}</a>
      <a class="btn-ghost" href="perpanjang.html">${esc(TT('grow_lock_naik_paket', 'Naik ke'))} ${esc(pkgName)}</a>
      <button type="button" class="btn-ghost" onclick="bukaDemoGrow(this)">${esc(TT('grow_lock_lihat_contoh', 'Lihat Contoh'))}</button>
    </div>`;
}

function renderGrowOnboarding(st){
  let el = document.getElementById('growOnboardingBox');
  if(!el || !st) return;
  let menuCount = Number(st.menu_count) || 0;
  let stokCount = Number(st.stok_terisi_count) || 0;
  let hari = Number(st.hari_jualan) || 0;
  let minHari = Number(st.min_hari_jualan) || 3;
  let d1 = menuCount > 0;
  let d2 = stokCount > 0;
  let d3 = hari >= minHari;
  el.innerHTML = `<span class="grow-gate-kicker">${esc(TT('grow_onboard_badge', 'Mode Awal'))}</span>
    <h2 class="grow-gate-title">${esc(TT('grow_onboard_judul', 'Siapkan kedai agar Grow mulai bekerja'))}</h2>
    <p class="grow-gate-desc">${esc(TT('grow_onboard_desc', 'Grow menampilkan briefing dan saran nyata setelah data penjualan cukup.'))}</p>
    <div class="grow-onboard-list">
      <div class="grow-onboard-step ${d1 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s1_judul', '1. Isi menu'))} (${menuCount})</b>
          <small>${esc(TT('grow_onboard_s1_desc', 'Tambahkan nama menu, harga jual, dan modal.'))}</small>
        </div>
        <button type="button" class="btn-ghost" onclick="gantiTabBos('rakit')">${esc(TT('grow_onboard_s1_btn', 'Buka Kelola Menu'))}</button>
      </div>
      <div class="grow-onboard-step ${d2 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s2_judul', '2. Isi stok'))} (${stokCount})</b>
          <small>${esc(TT('grow_onboard_s2_desc', 'Isi stok menu dan bahan agar Grow bisa memantau stok menipis.'))}</small>
        </div>
        <button type="button" class="btn-ghost" onclick="gantiTabBos('stok')">${esc(TT('grow_onboard_s2_btn', 'Buka Stok'))}</button>
      </div>
      <div class="grow-onboard-step ${d3 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s3_judul', '3. Catat penjualan'))} (${hari}/${minHari} ${esc(TT('grow_onboard_hari', 'hari'))})</b>
          <small>${esc(TT('grow_onboard_s3_desc', 'Catat pesanan di Kasir minimal'))} ${minHari} ${esc(TT('grow_onboard_hari', 'hari'))}.</small>
        </div>
      </div>
    </div>
    <div class="grow-gate-actions">
      <button type="button" class="btn-primary" onclick="bukaDemoGrow(this)">${esc(TT('grow_lock_lihat_contoh', 'Lihat Contoh'))}</button>
    </div>`;
}

function catatEventDemoGrow(ev, target){
  if(!KODE || !ev) return;
  try{
    apiPost('/api/grow/demo/event', { kode_warung: KODE, event: ev, target: target || '' }).catch(() => {});
  }catch(_){}
}

async function bukaDemoGrow(btn){
  if(!KODE) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('loading', 'Memuat...'));
  try{
    if(growLockedState) _growViewBeforeDemo = 'locked';
    else if(growBriefingState && growBriefingState.mode_awal) _growViewBeforeDemo = 'onboarding';
    else _growViewBeforeDemo = 'active';
    let r = await apiPost('/api/grow/demo', { kode_warung: KODE, bahasa: getBahasaAktifGrow() });
    if(r && r.demo){
      growDemoData = r.demo;
      growDemoStep = 1;
      growDemoChoice = '';
      growDemoSentDone = false;
      renderDemoGrow();
      setGrowViewMode('demo');
      catatEventDemoGrow('buka');
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

function langkahDemoGrow(step){
  if(!growDemoData) return;
  let next = Math.max(1, Math.min(3, Number(step) || 1));
  growDemoStep = next;
  if(next === 3 && !growDemoSentDone){
    growDemoSentDone = true;
    catatEventDemoGrow('selesai');
  }
  renderDemoGrow();
}

function pilihDemoGrow(btn){
  if(!growDemoData || !btn || !btn.getAttribute) return;
  let id = String(btn.getAttribute('data-demo-opsi') || '');
  if(!id || !growDemoData.hasil_map || !growDemoData.hasil_map[id]) return;
  growDemoChoice = id;
  langkahDemoGrow(3);
}

function tutupDemoGrow(){
  growDemoData = null;
  growDemoStep = 1;
  growDemoChoice = '';
  growDemoSentDone = false;
  setGrowViewMode(_growViewBeforeDemo || (growLockedState ? 'locked' : 'onboarding'));
}

async function pergiBeliDariDemo(target){
  let safeTarget = target === 'upgrade' ? 'upgrade' : 'addon';
  try{
    await apiPost('/api/grow/demo/event', { kode_warung: KODE, event: 'beli', target: safeTarget });
  }catch(_){}
  window.location.href = safeTarget === 'upgrade' ? 'perpanjang.html' : 'tambahan.html';
}

function renderDemoGrow(){
  let el = document.getElementById('growDemoBox');
  if(!el || !growDemoData) return;
  let d = growDemoData;
  let badge = String(d.label_contoh || 'Contoh');
  let stepLbl = growDemoStep === 1
    ? TT('grow_demo_langkah_1', 'Langkah 1/3 • Masalah')
    : (growDemoStep === 2
        ? TT('grow_demo_langkah_2', 'Langkah 2/3 • Pilihan')
        : TT('grow_demo_langkah_3', 'Langkah 3/3 • Hasil'));
  let exitBtn = `<button type="button" class="btn-ghost" style="min-height:34px;padding:4px 12px;font-size:12px" onclick="tutupDemoGrow()">${esc(TT('grow_demo_tutup', 'Tutup contoh'))}</button>`;
  let srcNote = d.pakai_menu_asli
    ? TT('grow_demo_menu_asli', 'Memakai nama menu kedai Anda')
    : TT('grow_demo_menu_umum', 'Memakai contoh kedai makan Malaysia');

  let bodyHtml = '';
  if(growDemoStep === 1){
    let m = d.masalah || {};
    let nums = Array.isArray(m.angka) ? m.angka : [];
    let numsHtml = nums.map(a =>
      `<div class="grow-demo-num"><small>${esc(a.label || '')}</small><b>${esc(a.nilai || '')}</b></div>`
    ).join('');
    bodyHtml = `<div class="grow-select-q">${esc(m.judul || '')}</div>
      <p class="muted" style="margin:0 0 8px;font-size:13px">${esc(srcNote)}</p>
      <p class="grow-saran-isi" style="color:var(--ink);font-size:13.5px">${esc(m.ringkasan || '')}</p>
      <div class="grow-demo-nums">${numsHtml}</div>
      <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      <div class="grow-gate-actions">
        <button type="button" class="btn-primary" onclick="langkahDemoGrow(2)">${esc(TT('grow_demo_lanjut', 'Lihat Pilihan →'))}</button>
        ${exitBtn}
      </div>`;
  }else if(growDemoStep === 2){
    let p = d.pilihan || {};
    let opts = Array.isArray(p.opsi) ? p.opsi : [];
    let optsHtml = opts.map(o =>
      `<button type="button" class="grow-select-choice" data-demo-opsi="${esc(o.id || '')}" onclick="pilihDemoGrow(this)">
        <b>${esc(o.label || '')}</b>
        <small>${esc(o.ringkas || '')}</small>
      </button>`
    ).join('');
    bodyHtml = `<div class="grow-select-q">${esc(p.pertanyaan || '')}</div>
      <div class="grow-select-choices">${optsHtml}</div>
      <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      <div class="grow-gate-actions">
        <button type="button" class="btn-ghost" onclick="langkahDemoGrow(1)">${esc(TT('grow_demo_kembali', '← Kembali'))}</button>
        ${exitBtn}
      </div>`;
  }else{
    let h = (d.hasil_map && d.hasil_map[growDemoChoice]) || (d.hasil_map && d.hasil_map.naik_harga) || {};
    let ctaHtml = d.terkunci
      ? `<button type="button" class="btn-primary" onclick="pergiBeliDariDemo('addon')">${esc(TT('grow_lock_beli_addon', 'Beli Add-on Grow'))} (${esc(formatHargaGrowPayload(d.addon_harga_rm, d.addon_harga_tampilan, d.mata_uang))} ${esc(TT('grow_lock_per_bln', '/ bulan'))})</button>
         <button type="button" class="btn-ghost" onclick="pergiBeliDariDemo('upgrade')">${esc(TT('grow_lock_naik_paket', 'Naik ke'))} ${esc(d.paket_pembuka_nama || 'Pro')}</button>`
      : `<button type="button" class="btn-primary" onclick="tutupDemoGrow()">${esc(TT('grow_demo_kembali_awal', 'Kembali ke Panduan Awal'))}</button>`;
    bodyHtml = `<div class="grow-select-action-card">
        <div class="grow-select-action-title">${esc(h.judul || '')}</div>
        <p class="grow-select-action-body">${esc(h.tindakan || '')}</p>
        <div class="grow-demo-big-profit">
          <small>${esc(badge)} • ${esc(TT('grow_demo_tambahan_bln', 'Perkiraan tambahan untung / bulan'))}</small>
          <b>${esc(h.perkiraan_bulanan_teks || '')}</b>
          <div style="font-size:12px;margin-top:2px">${esc(h.dasar || '')}</div>
        </div>
        <div class="grow-select-metrics">
          <div class="grow-select-metric"><small>${esc(TT('grow_select_usaha', 'Usaha'))}</small><b>${esc(h.usaha || 'ringan')}</b></div>
          <div class="grow-select-metric"><small>${esc(TT('grow_select_modal', 'Modal (RM)'))}</small><b>${esc(h.modal_teks || '0')}</b></div>
          <div class="grow-select-metric"><small>${esc(badge)}</small><b>${esc(d.menu_nama || '')}</b></div>
        </div>
        <div class="grow-select-risk"><b>${esc(TT('grow_select_risiko', 'Risiko'))}:</b> ${esc(h.risiko || '')}</div>
        <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      </div>
      <div class="grow-gate-actions">
        ${ctaHtml}
        <button type="button" class="btn-ghost" onclick="langkahDemoGrow(2)">${esc(TT('grow_demo_kembali', '← Kembali'))}</button>
        ${exitBtn}
      </div>`;
  }

  el.innerHTML = `<div class="grow-demo-head">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="grow-demo-badge">${esc(badge)}</span>
        <span class="grow-demo-steps">${esc(stepLbl)}</span>
      </div>
      ${exitBtn}
    </div>
    ${bodyHtml}`;
}

if(typeof window !== 'undefined'){
  window.bukaDemoGrow = bukaDemoGrow;
  window.pilihDemoGrow = pilihDemoGrow;
  window.langkahDemoGrow = langkahDemoGrow;
  window.tutupDemoGrow = tutupDemoGrow;
  window.pergiBeliDariDemo = pergiBeliDariDemo;
  window.renderGrowLocked = renderGrowLocked;
  window.renderGrowOnboarding = renderGrowOnboarding;
  window.renderDemoGrow = renderDemoGrow;
}

let absensiDataBos = { rows: [], belum_pulang: [], rekap: [], dari: '', sampai: '' };
let absensiKoreksiId = '';

function formatJamAbsenBos(iso, tzOverride){
  if(!iso) return '-';
  try{
    let locNeg = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function')
      ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '')
      : '';
    let opts = {
      timeZone: tzOverride || tzWarung(),
      hour: '2-digit',
      minute: '2-digit'
    };
    if(locNeg === 'id-ID') opts.hour12 = false;
    return new Date(iso).toLocaleTimeString(localeTanggalBos(), opts);
  }catch(_){
    return String(iso).slice(11, 16) || '-';
  }
}
function formatDurasiAbsenBos(menit){
  if(menit === null || menit === undefined || menit === '') return '-';
  let m = Math.max(0, Math.round(Number(menit) || 0));
  let j = Math.floor(m / 60);
  let s = m % 60;
  return j > 0 ? (j + 'j ' + s + 'm') : (s + 'm');
}
function getRentangAbsensiBos(){
  if(tanggalDari && tanggalSampai) return { dari: tanggalDari, sampai: tanggalSampai };
  let t = tanggalDipilih || tanggalJakartaHariIni(0);
  return { dari: t, sampai: t };
}
function renderAbsensiBos(data){
  let d = data || absensiDataBos || { rows: [], belum_pulang: [], rekap: [] };
  let rows = Array.isArray(d.rows) ? d.rows : [];
  let belum = Array.isArray(d.belum_pulang) ? d.belum_pulang : [];
  let rekap = Array.isArray(d.rekap) ? d.rekap : [];
  let tz = d.tz || tzWarung();

  let sumEl = document.getElementById('absensiBosSummary');
  if(sumEl){
    let totalTelat = rekap.reduce((acc, x) => acc + (Number(x.telat_count) || 0), 0);
    let lbl = (d.dari && d.sampai && d.dari !== d.sampai) ? (d.dari + ' – ' + d.sampai) : (d.dari || '-');
    sumEl.innerText = rekap.length + ' ' + TT('absen_staf_hadir','staf hadir') + ' • ' + belum.length + ' ' + TT('absen_belum_pulang_low','belum pulang') + (totalTelat > 0 ? ' • ' + totalTelat + 'x ' + TT('absen_telat_low','telat') : '') + ' • ' + lbl;
  }

  let bpWrap = document.getElementById('absensiBelumPulangWrap');
  let bpList = document.getElementById('absensiBelumPulangList');
  if(bpWrap && bpList){
    if(belum.length){
      bpWrap.classList.remove('hidden');
      bpList.innerHTML = belum.map(r => `
        <div class="item" style="align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b>${esc(r.nama_staf)}</b> <span class="tag status-badge-err" style="font-size:10px">${esc(TT('absen_belum_pulang','Belum Pulang'))}</span>${Number(r.telat_menit) > 0 ? ' <span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Math.round(Number(r.telat_menit)) + ' ' + esc(TT('absen_mnt','mnt')) + '</span>' : ''}<br>
            <small class="muted">${esc(r.tanggal)} • ${esc(TT('absen_masuk_lbl','Masuk'))} ${esc(formatJamAbsenBos(r.jam_masuk, tz))}${r.jadwal_masuk ? ' (' + esc(TT('absen_jadwal_lbl','Jadwal')) + ' ' + esc(r.jadwal_masuk) + (r.jadwal_pulang ? '–' + esc(r.jadwal_pulang) : '') + ')' : ''}</small>
          </div>
          <button type="button" class="btn-primary no-print" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaKoreksiAbsen('${esc(r.id)}')">${esc(TT('absen_betulkan_btn','Betulkan Jam Pulang'))}</button>
        </div>
      `).join('');
    }else{
      bpWrap.classList.add('hidden');
      bpList.innerHTML = '';
    }
  }

  let rekapEl = document.getElementById('absensiRekapList');
  if(rekapEl){
    rekapEl.innerHTML = rekap.length ? rekap.map(x => `
      <div class="item" style="align-items:center;gap:8px">
        <div>
          <b>${esc(x.nama_staf)}</b> <small class="muted">(${esc(x.peran || '-')})</small><br>
          <small class="muted">${x.hari_hadir} ${esc(TT('absen_hari_hadir','hari hadir'))}${x.belum_pulang_count > 0 ? ' • <span class="text-danger">' + x.belum_pulang_count + ' ' + esc(TT('absen_belum_pulang_low','belum pulang')) + '</span>' : ''}${Number(x.telat_count) > 0 ? ' • <span class="text-danger">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Number(x.telat_count) + 'x (' + Math.round(Number(x.total_telat_menit) || 0) + ' ' + esc(TT('absen_mnt','mnt')) + ')</span>' : ''}</small>
        </div>
        <b class="num">${Number(x.total_jam || 0).toFixed(2)} ${esc(TT('absen_jam_unit','jam'))}<br><small class="muted" style="font-weight:500">${esc(formatDurasiAbsenBos(x.total_menit))}</small></b>
      </div>
    `).join('') : '<p class="muted" style="margin:0">' + TT('belum_ada','Belum ada.') + '</p>';
  }

  let riwEl = document.getElementById('absensiRiwayatList');
  if(riwEl){
    riwEl.innerHTML = rows.length ? rows.map(r => {
      let badges = [];
      if(r.belum_pulang) badges.push('<span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_belum_pulang','Belum Pulang')) + '</span>');
      else if(r.dikoreksi_bos) badges.push('<span class="tag" style="font-size:10px">' + esc(TT('absen_dikoreksi_bos','Dikoreksi BOS')) + '</span>');
      if(Number(r.telat_menit) > 0) badges.push('<span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Math.round(Number(r.telat_menit)) + ' ' + esc(TT('absen_mnt','mnt')) + '</span>');
      let badge = badges.join(' ');
      let pulangTxt = r.belum_pulang ? TT('absen_belum_pulang','Belum Pulang') : formatJamAbsenBos(r.jam_pulang, tz);
      let jadwalTxt = r.jadwal_masuk ? (' • ' + esc(TT('absen_jadwal_lbl','Jadwal')) + ' ' + esc(r.jadwal_masuk) + (r.jadwal_pulang ? '–' + esc(r.jadwal_pulang) : '')) : '';
      return `
        <div class="item" style="align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b>${esc(r.nama_staf)}</b> ${badge}<br>
            <small class="muted num">${esc(r.tanggal)} • ${esc(formatJamAbsenBos(r.jam_masuk, tz))} – ${esc(pulangTxt)}${r.belum_pulang ? '' : ' • ' + esc(formatDurasiAbsenBos(r.durasi_menit))}${jadwalTxt}</small>
            ${r.catatan ? '<br><small class="muted">📝 ' + esc(r.catatan) + '</small>' : ''}
          </div>
          <button type="button" class="btn-ghost no-print" style="min-height:28px;padding:3px 9px;font-size:11.5px" onclick="bukaKoreksiAbsen('${esc(r.id)}')">${esc(TT('absen_edit_pulang','Edit Pulang'))}</button>
        </div>
      `;
    }).join('') : '<p class="muted" style="margin:0">' + TT('belum_ada','Belum ada.') + '</p>';
  }
}
async function muatAbsensiBos(){
  if(!KODE) return null;
  let r = getRentangAbsensiBos();
  try{
    let data = await apiPost('/api/absen/list', {
      kode_warung: KODE,
      dari: r.dari,
      sampai: r.sampai
    });
    absensiDataBos = data;
    renderAbsensiBos(data);
    return data;
  }catch(e){
    let sumEl = document.getElementById('absensiBosSummary');
    if(sumEl) sumEl.innerText = TT('absen_gagal_muat','Gagal memuat absensi:') + ' ' + ((e && e.message) || e);
    return null;
  }
}
function bukaKoreksiAbsen(id){
  let all = [...(absensiDataBos.belum_pulang || []), ...(absensiDataBos.rows || [])];
  let row = all.find(x => x && x.id === id);
  if(!row){ alert(TT('absen_data_tidak_ada','Data absensi tidak ditemukan.')); return; }
  absensiKoreksiId = id;
  let tz = absensiDataBos.tz || tzWarung();
  let infoEl = document.getElementById('koreksiAbsenInfo');
  if(infoEl){
    infoEl.innerText = (row.nama_staf || '-') + ' • ' + (row.tanggal || '-') + ' • ' + TT('absen_masuk_lbl','Masuk') + ' ' + formatJamAbsenBos(row.jam_masuk, tz);
  }
  let tglEl = document.getElementById('koreksiTglPulang');
  if(tglEl) tglEl.value = row.jam_pulang ? tanggalJakarta(row.jam_pulang) : (row.tanggal || tanggalJakartaHariIni(0));
  let jamEl = document.getElementById('koreksiJamPulang');
  if(jamEl){
    let raw = row.jam_pulang ? formatJamAbsenBos(row.jam_pulang, tz) : '';
    jamEl.value = /^\d{2}:\d{2}$/.test(raw) ? raw : '17:00';
  }
  let catEl = document.getElementById('koreksiCatatan');
  if(catEl) catEl.value = row.catatan || '';
  let errEl = document.getElementById('koreksiAbsenErr');
  if(errEl) errEl.innerText = '';
  let modal = document.getElementById('modalKoreksiAbsen');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupKoreksiAbsen(){
  absensiKoreksiId = '';
  let modal = document.getElementById('modalKoreksiAbsen');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKoreksiAbsen(btnEl){
  if(!absensiKoreksiId) return;
  let tgl = String((document.getElementById('koreksiTglPulang') || {}).value || '').trim();
  let jam = String((document.getElementById('koreksiJamPulang') || {}).value || '').trim();
  let catatan = String((document.getElementById('koreksiCatatan') || {}).value || '').trim();
  let errEl = document.getElementById('koreksiAbsenErr');
  if(errEl) errEl.innerText = '';
  if(!jam){ if(errEl) errEl.innerText = TT('absen_jam_pulang_wajib','Jam pulang wajib diisi.'); return; }
  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    await apiPost('/api/absen/koreksi', {
      kode_warung: KODE,
      id: absensiKoreksiId,
      tanggal_pulang: tgl,
      jam_pulang: jam,
      catatan: catatan
    });
    tutupKoreksiAbsen();
    await muatAbsensiBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('absen_gagal_koreksi','Gagal menyimpan koreksi.');
  }finally{
    if(btn) btn.disabled = false;
  }
}

let jadwalDataBos = { stafs: [] };
const JADWAL_HARI_ORDER = [1, 2, 3, 4, 5, 6, 0];
const NAMA_HARI_BOS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function namaHariBos(h){ return TT('hari_' + h, NAMA_HARI_BOS[h] || ''); }

function renderJadwalFormBos(stafId){
  let rowsEl = document.getElementById('jadwalHariRows');
  if(!rowsEl) return;
  let stafs = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
  let staf = stafs.find(s => s.staf_id === stafId) || stafs[0];
  if(!staf){
    rowsEl.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf.')) + '</p>';
    return;
  }
  let mapHari = new Map();
  (Array.isArray(staf.jadwal) ? staf.jadwal : []).forEach(item => {
    mapHari.set(Number(item.hari), item);
  });
  rowsEl.innerHTML = JADWAL_HARI_ORDER.map(h => {
    let it = mapHari.get(h) || { hari: h, aktif: false, jam_masuk: '', jam_pulang: '' };
    let aktif = Boolean(it.aktif);
    let jm = aktif && /^\d{2}:\d{2}$/.test(String(it.jam_masuk || '')) ? String(it.jam_masuk) : (it.jam_masuk || '09:00');
    let jp = aktif && /^\d{2}:\d{2}$/.test(String(it.jam_pulang || '')) ? String(it.jam_pulang) : (it.jam_pulang || '17:00');
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px">
        <label style="display:flex;align-items:center;gap:8px;min-width:110px;margin:0;cursor:pointer;font-weight:700">
          <input type="checkbox" id="jdAktif_${h}" ${aktif ? 'checked' : ''} onchange="onToggleHariJadwal(${h})" style="width:auto;margin:0">
          <span>${esc(namaHariBos(h))}</span>
        </label>
        <div style="display:flex;align-items:center;gap:6px">
          <input type="time" id="jdMasuk_${h}" value="${esc(jm)}" ${aktif ? '' : 'disabled'} style="width:108px;min-height:34px;padding:4px 6px;margin:0">
          <span class="muted">–</span>
          <input type="time" id="jdPulang_${h}" value="${esc(jp)}" ${aktif ? '' : 'disabled'} style="width:108px;min-height:34px;padding:4px 6px;margin:0">
          <span id="jdLblLibur_${h}" class="muted" style="font-size:11.5px;min-width:34px;text-align:right">${aktif ? '' : esc(TT('jadwal_libur','Libur'))}</span>
        </div>
      </div>
    `;
  }).join('');
}
function onToggleHariJadwal(hari){
  let chk = document.getElementById('jdAktif_' + hari);
  let jm = document.getElementById('jdMasuk_' + hari);
  let jp = document.getElementById('jdPulang_' + hari);
  let lbl = document.getElementById('jdLblLibur_' + hari);
  let on = Boolean(chk && chk.checked);
  if(jm){ jm.disabled = !on; if(on && !jm.value) jm.value = '09:00'; }
  if(jp){ jp.disabled = !on; if(on && !jp.value) jp.value = '17:00'; }
  if(lbl) lbl.textContent = on ? '' : TT('jadwal_libur','Libur');
}
function onGantiStafJadwal(){
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  let okEl = document.getElementById('jadwalModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  renderJadwalFormBos(sel ? sel.value : '');
}
async function muatJadwalStafBos(selectedStafId){
  if(!KODE) return null;
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  if(errEl) errEl.innerText = '';
  try{
    let data = await apiPost('/api/jadwal/list', { kode_warung: KODE });
    jadwalDataBos = data || { stafs: [] };
    let stafs = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
    if(sel){
      if(!stafs.length){
        sel.innerHTML = '<option value="">' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf')) + '</option>';
      }else{
        sel.innerHTML = stafs.map(s => `<option value="${esc(s.staf_id)}">${esc(s.nama_staf)}${s.peran ? ' (' + esc(s.peran) + ')' : ''}</option>`).join('');
        let targetId = selectedStafId && stafs.some(s => s.staf_id === selectedStafId) ? selectedStafId : stafs[0].staf_id;
        sel.value = targetId;
        renderJadwalFormBos(targetId);
      }
    }
    if(!stafs.length) renderJadwalFormBos('');
    return data;
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('jadwal_gagal_muat','Gagal memuat jadwal staf.');
    return null;
  }
}
async function bukaModalJadwal(){
  let okEl = document.getElementById('jadwalModalOk');
  let errEl = document.getElementById('jadwalModalErr');
  if(okEl) okEl.innerText = '';
  if(errEl) errEl.innerText = '';
  let modal = document.getElementById('modalJadwalStaf');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  await muatJadwalStafBos();
}
function tutupModalJadwal(){
  let modal = document.getElementById('modalJadwalStaf');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanJadwalStaf(btnEl){
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  let okEl = document.getElementById('jadwalModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let stafId = sel ? String(sel.value || '').trim() : '';
  if(!stafId){ if(errEl) errEl.innerText = TT('jadwal_pilih_staf_dulu','Pilih staf terlebih dahulu.'); return; }

  let jadwal = [];
  for(const h of JADWAL_HARI_ORDER){
    let chk = document.getElementById('jdAktif_' + h);
    let jmEl = document.getElementById('jdMasuk_' + h);
    let jpEl = document.getElementById('jdPulang_' + h);
    let aktif = Boolean(chk && chk.checked);
    let jamMasuk = jmEl ? String(jmEl.value || '').trim() : '';
    let jamPulang = jpEl ? String(jpEl.value || '').trim() : '';
    if(aktif){
      if(!/^\d{2}:\d{2}$/.test(jamMasuk) || !/^\d{2}:\d{2}$/.test(jamPulang)){
        if(errEl) errEl.innerText = TT('jadwal_lengkapi_jam','Lengkapi jam masuk dan pulang untuk hari') + ' ' + namaHariBos(h) + '.';
        return;
      }
      if(jamPulang <= jamMasuk){
        if(errEl) errEl.innerText = TT('jadwal_pulang_lebih_besar','Jam pulang harus lebih besar dari jam masuk pada hari') + ' ' + namaHariBos(h) + '.';
        return;
      }
    }
    jadwal.push({
      hari: h,
      aktif: aktif ? 1 : 0,
      jam_masuk: aktif ? jamMasuk : '',
      jam_pulang: aktif ? jamPulang : ''
    });
  }

  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    let res = await apiPost('/api/jadwal/save', {
      kode_warung: KODE,
      staf_id: stafId,
      jadwal: jadwal
    });
    if(res && Array.isArray(res.stafs) && res.stafs.length){
      let updated = res.stafs[0];
      let arr = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
      let idx = arr.findIndex(s => s.staf_id === stafId);
      if(idx >= 0) arr[idx] = updated;
      else arr.push(updated);
      jadwalDataBos.stafs = arr;
    }
    if(okEl) okEl.innerText = TT('jadwal_tersimpan','Jadwal tersimpan.');
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('jadwal_gagal_simpan','Gagal menyimpan jadwal.');
  }finally{
    if(btn) btn.disabled = false;
  }
}
let komisiDataBos = { rekap: [], dari: '', sampai: '', total_omzet: 0, total_komisi: 0, total_order: 0 };
let komisiStafListBos = [];

function formatPersenKomisiBos(val){
  let n = Number(val);
  if(!Number.isFinite(n) || n <= 0) return '0%';
  return (Math.round(n * 100) / 100) + '%';
}
function renderKomisiBos(data){
  let d = data || komisiDataBos || { rekap: [] };
  let rekap = Array.isArray(d.rekap) ? d.rekap : [];
  let sumEl = document.getElementById('komisiBosSummary');
  if(sumEl){
    let lbl = (d.dari && d.sampai && d.dari !== d.sampai) ? (d.dari + ' – ' + d.sampai) : (d.dari || '-');
    sumEl.innerText = (Number(d.total_order) || 0) + ' ' + TT('komisi_order_lunas','order lunas') + ' • ' + TT('komisi_omzet_lbl','Omzet') + ' ' + FM(Number(d.total_omzet) || 0) + ' • ' + TT('komisi_total_lbl','Total komisi') + ' ' + FM(Number(d.total_komisi) || 0) + ' • ' + lbl;
  }
  let listEl = document.getElementById('komisiRekapList');
  if(!listEl) return;
  if(!rekap.length){
    listEl.innerHTML = '<p class="muted" style="margin:0">' + TT('belum_ada','Belum ada.') + '</p>';
    return;
  }
  listEl.innerHTML = rekap.map(x => {
    let persenTxt = x.persen_beragam && Array.isArray(x.rincian_persen)
      ? x.rincian_persen.map(rp => formatPersenKomisiBos(rp.persen) + ' (' + rp.jumlah_order + 'x)').join(', ')
      : formatPersenKomisiBos(x.persen);
    let bedaNote = (x.jumlah_order > 0 && Number(x.persen_saat_ini) !== Number(x.persen) && !x.persen_beragam)
      ? ' • ' + TT('komisi_kini_lbl','Kini:') + ' ' + formatPersenKomisiBos(x.persen_saat_ini)
      : '';
    return `
      <div class="item" style="align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <b>${esc(x.nama_staf)}</b> <small class="muted">(${esc(x.peran || '-')})</small><br>
          <small class="muted num">${Number(x.jumlah_order) || 0} order • ${esc(TT('komisi_omzet_lbl','Omzet'))} ${esc(FM(Number(x.omzet) || 0))} • ${esc(TT('komisi_lbl','Komisi'))} ${esc(persenTxt)}${esc(bedaNote)}</small>
        </div>
        <b class="num">${esc(FM(Number(x.komisi_nominal) || 0))}</b>
      </div>
    `;
  }).join('');
}
async function muatKomisiBos(){
  if(!KODE) return null;
  let r = getRentangAbsensiBos();
  try{
    let data = await apiPost('/api/komisi/rekap', {
      kode_warung: KODE,
      dari: r.dari,
      sampai: r.sampai
    });
    komisiDataBos = data;
    renderKomisiBos(data);
    return data;
  }catch(e){
    let sumEl = document.getElementById('komisiBosSummary');
    if(sumEl) sumEl.innerText = TT('komisi_gagal_muat','Gagal memuat komisi:') + ' ' + ((e && e.message) || e);
    return null;
  }
}
function renderKomisiModalRows(){
  let el = document.getElementById('komisiStafRows');
  if(!el) return;
  if(!komisiStafListBos.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf.')) + '</p>';
    return;
  }
  el.innerHTML = komisiStafListBos.map(s => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px">
      <div>
        <b>${esc(s.nama_staf)}</b><br>
        <small class="muted">${esc(s.peran || '-')}</small>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <input type="number" min="0" max="100" step="0.01" id="inKomisi_${esc(s.staf_id)}" value="${esc(String(Number(s.komisi_persen) || 0))}" style="width:84px;min-height:34px;padding:4px 8px;margin:0;text-align:right">
        <span class="muted" style="font-weight:700">%</span>
        <button type="button" class="btn-primary" style="min-height:34px;padding:4px 10px;font-size:12px" onclick="simpanKomisiStaf('${esc(s.staf_id)}', this)">${esc(TT('simpan','Simpan'))}</button>
      </div>
    </div>
  `).join('');
}
async function bukaModalKomisi(){
  let errEl = document.getElementById('komisiModalErr');
  let okEl = document.getElementById('komisiModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let modal = document.getElementById('modalKomisiStaf');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  try{
    let data = await apiPost('/api/komisi/list', { kode_warung: KODE });
    komisiStafListBos = Array.isArray(data && data.stafs) ? data.stafs : [];
    renderKomisiModalRows();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('komisi_gagal_daftar','Gagal memuat daftar komisi staf.');
  }
}
function tutupModalKomisi(){
  let modal = document.getElementById('modalKomisiStaf');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKomisiStaf(stafId, btnEl){
  let errEl = document.getElementById('komisiModalErr');
  let okEl = document.getElementById('komisiModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let inp = document.getElementById('inKomisi_' + stafId);
  let raw = inp ? String(inp.value || '').trim() : '0';
  let val = raw === '' ? 0 : Number(raw.replace(',', '.'));
  if(!Number.isFinite(val) || val < 0 || val > 100){
    if(errEl) errEl.innerText = TT('komisi_err_persen','Persen komisi harus antara 0 dan 100.');
    return;
  }
  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    let res = await apiPost('/api/komisi/save', {
      kode_warung: KODE,
      staf_id: stafId,
      komisi_persen: val
    });
    let updated = res && res.staf ? res.staf : null;
    if(updated){
      let item = komisiStafListBos.find(s => s.staf_id === stafId);
      if(item) item.komisi_persen = updated.komisi_persen;
      let dbItem = Array.isArray(db.stafs) ? db.stafs.find(s => s.id === stafId) : null;
      if(dbItem) dbItem.komisiPersen = updated.komisi_persen;
      if(inp) inp.value = String(updated.komisi_persen);
      if(okEl) okEl.innerText = TT('komisi_disimpan_a','Komisi ') + (updated.nama_staf || '') + TT('komisi_disimpan_b',' disimpan') + ' (' + formatPersenKomisiBos(updated.komisi_persen) + ').';
      renderRakit();
    }
    await muatKomisiBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('komisi_gagal_simpan','Gagal menyimpan komisi.');
  }finally{
    if(btn) btn.disabled = false;
  }
}
let sinkronPreviewBos = null;
function renderPreviewSinkronMenu(data){
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(!listEl || !sumEl) return;
  let baru = Array.isArray(data && data.baru) ? data.baru : [];
  let hargaBeda = Array.isArray(data && data.harga_beda) ? data.harga_beda : [];
  let samaCount = Number(data && data.sama_count) || 0;
  let hanyaTujuanCount = Number(data && data.hanya_tujuan_count) || 0;

  sumEl.innerText =
    baru.length + ' ' + TT('sinkron_sum_baru','menu baru') + ' • ' +
    hargaBeda.length + ' ' + TT('sinkron_sum_beda','perubahan harga') + ' • ' +
    samaCount + ' ' + TT('sinkron_sum_sama','harga sama') + ' • ' +
    hanyaTujuanCount + ' ' + TT('sinkron_sum_hanya_tujuan','hanya di cabang tujuan (tidak dihapus)');

  if(!baru.length && !hargaBeda.length){
    listEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('sinkron_tidak_ada_beda','Tidak ada perbedaan menu atau harga dengan cabang tujuan.')) + '</p>';
    if(applyBtn) applyBtn.disabled = true;
    return;
  }
  if(applyBtn) applyBtn.disabled = false;

  let parts = [];
  if(baru.length){
    let baruRows = baru.map(it => {
      let sid = esc(String(it.source_id || ''));
      let nama = esc(String(it.nama || '-'));
      let hargaTxt = esc(FM(Number(it.harga_asal) || 0));
      let modalTxt = it.ada_modal_manual
        ? ' • ' + esc(TT('sinkron_modal_txt','Modal')) + ' ' + esc(FM(Number(it.modal_asal) || 0))
        : ' • ' + esc(TT('sinkron_resep_tidak_salin','Resep tidak disalin (modal awal 0)'));
      let katTxt = esc(String(it.kategori || 'Makanan'));
      return `
        <label style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px;cursor:pointer;margin:0">
          <input type="checkbox" data-sinkron-source-id="${sid}" data-sinkron-jenis="baru" checked style="width:auto;min-height:auto;margin-top:3px">
          <span style="flex:1;min-width:0">
            <b>${nama}</b> <span class="tag" style="font-size:11px">${esc(TT('sinkron_badge_baru','Baru'))}</span><br>
            <small class="muted num">${katTxt} • ${esc(TT('sinkron_harga_lbl','Harga'))} ${hargaTxt}${modalTxt} • ${esc(TT('sinkron_stok_tujuan_awal','Stok tujuan awal: 0'))}</small>
          </span>
        </label>`;
    }).join('');
    parts.push(
      '<div style="display:flex;flex-direction:column;gap:6px">' +
      '<div style="font-size:13px;font-weight:700">' + esc(TT('sinkron_sec_baru','Menu Baru')) + ' (' + baru.length + ')</div>' +
      baruRows +
      '</div>'
    );
  }

  if(hargaBeda.length){
    let bedaRows = hargaBeda.map(it => {
      let sid = esc(String(it.source_id || ''));
      let nama = esc(String(it.nama || '-'));
      let oldHarga = esc(FM(Number(it.harga_tujuan) || 0));
      let newHarga = esc(FM(Number(it.harga_asal) || 0));
      let modalTxt = it.ada_modal_manual
        ? ' • ' + esc(TT('sinkron_modal_txt','Modal')) + ' ' + esc(FM(Number(it.modal_tujuan) || 0)) + ' → ' + esc(FM(Number(it.modal_asal) || 0))
        : ' • ' + esc(TT('sinkron_modal_tujuan_tetap','Modal tujuan tetap (sumber resep tidak disalin)'));
      return `
        <label style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px;cursor:pointer;margin:0">
          <input type="checkbox" data-sinkron-source-id="${sid}" data-sinkron-jenis="harga_beda" style="width:auto;min-height:auto;margin-top:3px">
          <span style="flex:1;min-width:0">
            <b>${nama}</b> <span class="tag" style="font-size:11px;background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-line)">${esc(TT('sinkron_badge_beda','Harga beda'))}</span><br>
            <small class="muted num">${oldHarga} → <b>${newHarga}</b>${modalTxt} • ${esc(TT('sinkron_stok_tujuan_tetap','Stok tujuan tetap'))} (${esc(String(Number(it.stok_tujuan) || 0))})</small>
          </span>
        </label>`;
    }).join('');
    parts.push(
      '<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">' +
      '<div style="font-size:13px;font-weight:700">' + esc(TT('sinkron_sec_beda','Perubahan Harga')) + ' (' + hargaBeda.length + ') <small class="muted" style="font-weight:500">' + esc(TT('sinkron_sec_beda_hint','— awalnya tidak tercentang')) + '</small></div>' +
      bedaRows +
      '</div>'
    );
  }

  listEl.innerHTML = parts.join('');
}
async function muatPreviewSinkronMenu(){
  let sel = document.getElementById('sinkronTujuanSelect');
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let kodeTujuan = sel ? String(sel.value || '').trim().toUpperCase() : '';
  if(!kodeTujuan){
    sinkronPreviewBos = null;
    if(sumEl) sumEl.innerText = '';
    if(listEl) listEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('sinkron_pilih_tujuan_dulu','Pilih cabang tujuan dulu.')) + '</p>';
    if(applyBtn) applyBtn.disabled = true;
    return;
  }
  if(sumEl) sumEl.innerText = TT('sinkron_membandingkan','Membandingkan menu dengan') + ' ' + kodeTujuan + '...';
  if(listEl) listEl.innerHTML = '';
  if(applyBtn) applyBtn.disabled = true;
  try{
    let data = await apiPost('/api/cabang/sinkron-menu/preview', {
      kode_warung: KODE,
      kode_tujuan: kodeTujuan
    });
    sinkronPreviewBos = data;
    renderPreviewSinkronMenu(data);
  }catch(e){
    sinkronPreviewBos = null;
    if(sumEl) sumEl.innerText = '';
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_preview','Gagal memuat perbandingan menu.');
  }
}
async function bukaModalSinkronMenu(){
  let modal = document.getElementById('modalSinkronMenuCabang');
  let sel = document.getElementById('sinkronTujuanSelect');
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  if(sumEl) sumEl.innerText = '';
  if(listEl) listEl.innerHTML = '';
  if(applyBtn) applyBtn.disabled = true;
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  try{
    let r = await apiPost('/api/cabang/list', { kode_warung: KODE });
    cabangRowsBos = (r && Array.isArray(r.rows)) ? r.rows : [];
    renderCabangBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_daftar','Gagal memuat daftar cabang.');
    return;
  }
  let curKode = String(KODE || '').trim().toUpperCase();
  let targets = cabangRowsBos.filter(c => String(c.kode_warung || '').trim().toUpperCase() !== curKode);
  if(!sel) return;
  if(!targets.length){
    sel.innerHTML = '<option value="">' + esc(TT('sinkron_belum_ada_lain','Belum ada cabang lain')) + '</option>';
    sel.disabled = true;
    if(listEl) listEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('sinkron_belum_ada_lain_desc','Anda belum memiliki cabang lain untuk disamakan menunya.')) + '</p>';
    return;
  }
  sel.disabled = false;
  sel.innerHTML = targets.map(c => {
    let kd = String(c.kode_warung || '').trim().toUpperCase();
    let nm = String(c.nama_warung || kd);
    return `<option value="${esc(kd)}">${esc(nm)} (${esc(kd)})</option>`;
  }).join('');
  await muatPreviewSinkronMenu();
}
function tutupModalSinkronMenu(){
  let modal = document.getElementById('modalSinkronMenuCabang');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function terapkanSinkronMenu(btnEl){
  let sel = document.getElementById('sinkronTujuanSelect');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let listEl = document.getElementById('sinkronMenuList');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let kodeTujuan = sel ? String(sel.value || '').trim().toUpperCase() : '';
  if(!kodeTujuan){
    if(errEl) errEl.innerText = TT('sinkron_pilih_tujuan_dulu','Pilih cabang tujuan dulu.');
    return;
  }
  let checkedBoxes = listEl ? Array.from(listEl.querySelectorAll('input[data-sinkron-source-id]:checked')) : [];
  let selectedIds = checkedBoxes.map(cb => String(cb.getAttribute('data-sinkron-source-id') || '').trim()).filter(Boolean);
  if(!selectedIds.length){
    if(errEl) errEl.innerText = TT('sinkron_centang_min1','Centang minimal satu menu yang ingin disamakan.');
    return;
  }
  let btn = resolveActionBtn(btnEl, 'btnTerapkanSinkronMenu');
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let res = await apiPost('/api/cabang/sinkron-menu/apply', {
      kode_warung: KODE,
      kode_tujuan: kodeTujuan,
      selected_source_ids: selectedIds
    });
    let msg = TT('sinkron_selesai_a','Sinkron selesai ke ') + kodeTujuan + ': ' + (res.ditambah || 0) + ' ' + TT('sinkron_selesai_b','menu ditambah, ') + (res.diperbarui || 0) + ' ' + TT('sinkron_selesai_c','harga/modal diperbarui. Stok dan resep tujuan tidak diubah.');
    await muatPreviewSinkronMenu();
    if(okEl) okEl.innerText = msg;
    tampilFeedbackBos('success', msg);
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_apply','Gagal menyamakan menu ke cabang tujuan.');
  }finally{
    setBtnBusy(btn, false);
  }
}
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
    { val: 'RM 29', nama: 'Starter', rm: 29, cb: 25 },
    { val: 'RM 59', nama: 'Business', rm: 59, cb: 45 },
    { val: 'RM 99', nama: 'Pro', rm: 99, cb: 75 }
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
  window.muatAbsensiBos = muatAbsensiBos;
  window.bukaKoreksiAbsen = bukaKoreksiAbsen;
  window.tutupKoreksiAbsen = tutupKoreksiAbsen;
  window.simpanKoreksiAbsen = simpanKoreksiAbsen;
  window.bukaModalJadwal = bukaModalJadwal;
  window.tutupModalJadwal = tutupModalJadwal;
  window.muatJadwalStafBos = muatJadwalStafBos;
  window.onGantiStafJadwal = onGantiStafJadwal;
  window.onToggleHariJadwal = onToggleHariJadwal;
  window.simpanJadwalStaf = simpanJadwalStaf;
  window.muatKomisiBos = muatKomisiBos;
  window.bukaModalKomisi = bukaModalKomisi;
  window.tutupModalKomisi = tutupModalKomisi;
  window.simpanKomisiStaf = simpanKomisiStaf;
  window.bukaModalSinkronMenu = bukaModalSinkronMenu;
  window.tutupModalSinkronMenu = tutupModalSinkronMenu;
  window.muatPreviewSinkronMenu = muatPreviewSinkronMenu;
  window.terapkanSinkronMenu = terapkanSinkronMenu;
  window.muatNegaraBos = muatNegaraBos;
  window.terapkanDindingNegaraBos = terapkanDindingNegaraBos;
  window.renderPajakOptionsBos = renderPajakOptionsBos;
  window.renderTimezoneOptionsBos = renderTimezoneOptionsBos;
}

// ---------- SUPPLIER & PEMBELIAN BAHAN (Paket 4 Nomor 6 Tahap 1) ----------
var supplierBosRows = [];
var pembelianBosRows = [];
var hutangSummaryBos = null;
var hutangSuppliersBos = [];
var _pmbBarisDraft = [];

function _labelMetodeBayar(m){
  let key = String(m || '').toLowerCase();
  if(key === 'transfer') return TT('pmb_metode_transfer', 'Transfer');
  if(key === 'qr') return TT('pmb_metode_qr', 'QR');
  return TT('pmb_metode_tunai', 'Tunai');
}
function _labelStatusBayar(s){
  let key = String(s || '').toLowerCase();
  if(key === 'hutang') return TT('pmb_status_bayar_hutang', 'Hutang');
  if(key === 'sebagian') return TT('pmb_status_bayar_sebagian', 'Sebagian');
  return TT('pmb_status_bayar_lunas', 'Lunas');
}
function _findNotaById(notaId){
  let found = pembelianBosRows.find(x => x.id === notaId);
  if(found) return found;
  for(let g of hutangSuppliersBos){
    if(Array.isArray(g.notas)){
      let nf = g.notas.find(x => x.id === notaId);
      if(nf) return nf;
    }
  }
  return null;
}

function renderFilterSupplierPembelian(){
  let sel = document.getElementById('filterPmbSupplier');
  if(!sel) return;
  let cur = sel.value || '';
  let opts = '<option value="">' + esc(TT('pmb_semua_supplier', 'Semua Supplier')) + '</option>';
  supplierBosRows.forEach(s => {
    let suffix = s.aktif ? '' : ' (' + TT('sup_nonaktif', 'Nonaktif') + ')';
    opts += `<option value="${esc(s.id)}">${esc(s.nama + suffix)}</option>`;
  });
  sel.innerHTML = opts;
  if(cur) sel.value = cur;
}
function renderSupplierBos(){
  let el = document.getElementById('listSupplierBos');
  if(!el) return;
  renderFilterSupplierPembelian();
  if(!supplierBosRows.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('sup_kosong', 'Belum ada supplier. Tambah dengan tombol + Supplier.')) + '</p>';
    return;
  }
  el.innerHTML = supplierBosRows.map(s => {
    let badge = s.aktif
      ? `<span class="tag siap" style="font-size:10.5px">${esc(TT('sup_aktif', 'Aktif'))}</span>`
      : `<span class="tag" style="font-size:10.5px">${esc(TT('sup_nonaktif', 'Nonaktif'))}</span>`;
    let infoParts = [];
    if(s.hp) infoParts.push(esc(s.hp));
    if(s.alamat) infoParts.push(esc(s.alamat));
    if(s.catatan) infoParts.push(esc(s.catatan));
    let toggleLabel = s.aktif ? TT('sup_nonaktifkan_btn', 'Nonaktifkan') : TT('sup_aktifkan_btn', 'Aktifkan');
    let toggleCls = s.aktif ? 'btn-danger' : 'btn-primary';
    return `<div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <b>${esc(s.nama)}</b> ${badge}
        </div>
        ${infoParts.length ? `<small class="muted">${infoParts.join(' • ')}</small>` : ''}
      </div>
      <div class="row" style="gap:6px;flex-shrink:0">
        <button type="button" class="btn-ghost" style="min-height:34px;padding:4px 10px;font-size:12px" onclick="bukaModalSupplier('${esc(s.id)}')">${esc(TT('edit', 'Edit'))}</button>
        <button type="button" class="${toggleCls}" style="min-height:34px;padding:4px 10px;font-size:12px" onclick="toggleSupplierBos('${esc(s.id)}', ${s.aktif ? 0 : 1}, this)">${esc(toggleLabel)}</button>
      </div>
    </div>`;
  }).join('');
}
async function muatSupplierBos(){
  if(!KODE) return;
  let el = document.getElementById('listSupplierBos');
  if(!supplierBosRows.length && el) el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  try{
    let r = await apiPost('/api/supplier/list', { kode_warung: KODE, include_nonaktif: true });
    supplierBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    renderSupplierBos();
  }catch(e){
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaModalSupplier(supplierId){
  let modal = document.getElementById('modalSupplierBos');
  if(!modal) return;
  let s = supplierId ? supplierBosRows.find(x => x.id === supplierId) : null;
  setVal('supEditId', s ? s.id : '');
  setVal('supNamaInput', s ? s.nama : '');
  setVal('supHpInput', s ? s.hp : '');
  setVal('supAlamatInput', s ? s.alamat : '');
  setVal('supCatatanInput', s ? s.catatan : '');
  document.getElementById('supModalErr').innerText = '';
  let titleEl = document.getElementById('modalSupplierTitle');
  if(titleEl) titleEl.innerText = s ? TT('sup_edit_judul', 'Ubah Supplier') : TT('sup_tambah_judul', 'Tambah Supplier');
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalSupplier(){
  let modal = document.getElementById('modalSupplierBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanSupplierBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanSupplier');
  let errEl = document.getElementById('supModalErr');
  let id = document.getElementById('supEditId').value.trim();
  let nama = document.getElementById('supNamaInput').value.trim();
  let hp = document.getElementById('supHpInput').value.trim();
  let alamat = document.getElementById('supAlamatInput').value.trim();
  let catatan = document.getElementById('supCatatanInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('sup_nama_wajib', 'Nama supplier wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/supplier/save', { kode_warung: KODE, supplier_id: id, nama, hp, alamat, catatan });
    tutupModalSupplier();
    await muatSupplierBos();
    tampilFeedbackBos('success', TT('sup_simpan_ok', 'Data supplier disimpan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function toggleSupplierBos(supplierId, nextAktif, btnEl){
  let konfirmMsg = nextAktif ? TT('sup_konfirm_aktifkan', 'Aktifkan kembali supplier ini?') : TT('sup_konfirm_nonaktif', 'Nyahaktifkan supplier ini?');
  if(!confirm(konfirmMsg)) return;
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/supplier/toggle', { kode_warung: KODE, supplier_id: supplierId, aktif: nextAktif });
    await muatSupplierBos();
    tampilFeedbackBos('success', TT('sup_status_ok', 'Status supplier diperbarui.'));
  }catch(e){
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}

function renderPembelianBos(){
  let el = document.getElementById('listPembelianBos');
  if(!el) return;
  if(!pembelianBosRows.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('pmb_kosong', 'Belum ada nota pembelian.')) + '</p>';
    return;
  }
  el.innerHTML = pembelianBosRows.map(n => {
    let isBatal = n.status === 'batal';
    let badge = isBatal
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('pmb_status_batal', 'Batal'))}</span>`
      : `<span class="tag siap" style="font-size:10.5px">${esc(TT('pmb_status_aktif', 'Aktif'))}</span>`;
    let stBayar = n.status_bayar || 'lunas';
    let bayarCls = stBayar === 'lunas' ? 'siap' : (n.lewat_jatuh_tempo ? 'status-badge-err' : '');
    let bayarBadge = isBatal ? '' : `<span class="tag ${bayarCls}" style="font-size:10.5px">${esc(_labelStatusBayar(stBayar))}</span>`;
    let dueBadge = (!isBatal && n.lewat_jatuh_tempo)
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
      : ((!isBatal && n.jatuh_tempo_minggu_ini) ? `<span class="tag" style="font-size:10.5px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
    let itemsHtml = (Array.isArray(n.items) ? n.items : []).map(it => {
      let satLbl = labelSatuanLayar(it.satuan || '');
      let sub = typeof FM === 'function' ? FM(it.subtotal) : it.subtotal;
      let hrg = typeof FM === 'function' ? FM(it.harga_satuan) : it.harga_satuan;
      return `<li>${esc(it.bahan_nama)}: ${esc(formatAngkaStok(it.qty))} ${esc(satLbl)} × ${esc(hrg)} = <b>${esc(sub)}</b></li>`;
    }).join('');
    let totalTxt = typeof FM === 'function' ? FM(n.total) : n.total;
    let dibayarTxt = typeof FM === 'function' ? FM(n.dibayar || 0) : (n.dibayar || 0);
    let sisaTxt = typeof FM === 'function' ? FM(n.sisa || 0) : (n.sisa || 0);
    let showPayMeta = !isBatal && (n.cara_bayar !== 'lunas' || (Number(n.sisa_sen) || 0) > 0 || (Number(n.jumlah_bayar_aktif) || 0) > 0);
    let payMetaHtml = showPayMeta
      ? `<div style="margin-top:4px;font-size:12px;display:flex;gap:10px;flex-wrap:wrap">
          <span>${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: <b class="mono">${esc(dibayarTxt)}</b></span>
          <span class="${(Number(n.sisa_sen) || 0) > 0 ? (n.lewat_jatuh_tempo ? 'text-danger' : '') : 'text-success'}">${esc(TT('pmb_sisa_lbl', 'Sisa'))}: <b class="mono">${esc(sisaTxt)}</b></span>
          ${n.jatuh_tempo ? `<span class="${n.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">${esc(TT('pmb_jatuh_tempo_lbl', 'Tanggal Jatuh Tempo'))}: <b class="mono">${esc(n.jatuh_tempo)}</b></span>` : ''}
        </div>`
      : '';
    let bayarList = Array.isArray(n.pembayaran) ? n.pembayaran : [];
    let riwayatHtml = bayarList.length
      ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--line-soft);font-size:12px">
          <small class="muted" style="font-weight:700">${esc(TT('pmb_riwayat_bayar_lbl', 'Riwayat Pembayaran'))}</small>
          <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px">${bayarList.map(b => {
            let bBatal = b.status === 'batal';
            let jTxt = typeof FM === 'function' ? FM(b.jumlah) : b.jumlah;
            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;${bBatal ? 'opacity:0.65;text-decoration:line-through;' : ''}">
              <span>${esc(b.tanggal || '')} • ${esc(_labelMetodeBayar(b.metode))} • <b class="mono">${esc(jTxt)}</b>${b.catatan ? ' • ' + esc(b.catatan) : ''}${bBatal ? ' (' + esc(TT('pmb_bayar_status_batal', 'Dibatalkan')) + (b.alasan_batal ? ': ' + esc(b.alasan_batal) : '') + ')' : ''}</span>
              ${bBatal ? '' : `<button type="button" class="btn-ghost" style="min-height:28px;padding:2px 8px;font-size:11px" onclick="bukaModalBatalBayar('${esc(b.id)}', '${esc(n.id)}')">${esc(TT('pmb_bayar_batal_btn', 'Batal Bayar'))}</button>`}
            </div>`;
          }).join('')}</div>
        </div>`
      : '';
    let batalHtml = isBatal
      ? `<small class="text-danger" style="display:block;margin-top:4px">${esc(TT('pmb_batal_alasan_lbl', 'Alasan Pembatalan'))}: ${esc(n.alasan_batal || '-')}${n.dibatalkan_oleh ? ' • ' + esc(TT('stok_oleh_label', 'Oleh')) + ': ' + esc(n.dibatalkan_oleh) : ''}</small>`
      : '';
    let hasActivePay = (Number(n.jumlah_bayar_aktif) || 0) > 0;
    let btnBayar = (!isBatal && (Number(n.sisa_sen) || 0) > 0)
      ? `<button type="button" class="btn-primary" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="bukaModalBayarHutang('${esc(n.id)}')">${esc(TT('htg_bayar_btn', 'Bayar'))}</button>`
      : '';
    let btnBatal = isBatal ? '' : (hasActivePay
      ? `<button type="button" class="btn-danger" disabled title="${esc(TT('pmb_err_batal_ada_bayar', 'Batalkan semua pembayaran dulu sebelum membatalkan nota ini.'))}" style="min-height:32px;padding:4px 10px;font-size:12px;opacity:0.5;cursor:not-allowed">${esc(TT('pmb_batal_btn', 'Batalkan'))}</button>`
      : `<button type="button" class="btn-danger" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="bukaModalBatalPembelian('${esc(n.id)}')">${esc(TT('pmb_batal_btn', 'Batalkan'))}</button>`);
    let borderStyle = (!isBatal && n.lewat_jatuh_tempo) ? 'border-left:3px solid var(--danger, #dc2626);' : '';
    return `<div class="list-item" style="display:block;${borderStyle}${isBatal ? 'opacity:0.75;' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b class="mono">${esc(n.nomor || n.id)}</b> ${badge} ${bayarBadge} ${dueBadge}
          </div>
          <small class="muted">${esc(n.tanggal || '')} • ${esc(n.supplier_nama || '-')}${n.catatan ? ' • ' + esc(n.catatan) : ''}</small>
          ${payMetaHtml}
        </div>
        <div style="text-align:right;flex-shrink:0">
          <b class="mono">${esc(totalTxt)}</b>
          <div class="row" style="gap:6px;justify-content:flex-end;margin-top:4px">${btnBayar}${btnBatal}</div>
        </div>
      </div>
      ${itemsHtml ? `<ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px">${itemsHtml}</ul>` : ''}
      ${(!isBatal && hasActivePay) ? `<small class="muted" style="display:block;margin-top:4px">${esc(TT('pmb_err_batal_ada_bayar', 'Batalkan semua pembayaran dulu sebelum membatalkan nota ini.'))}</small>` : ''}
      ${riwayatHtml}
      ${batalHtml}
    </div>`;
  }).join('');
}
async function muatPembelianBos(){
  if(!KODE) return;
  let el = document.getElementById('listPembelianBos');
  if(!pembelianBosRows.length && el) el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  let supId = (document.getElementById('filterPmbSupplier') || {}).value || '';
  let statusBayar = (document.getElementById('filterPmbStatusBayar') || {}).value || '';
  let dari = (document.getElementById('filterPmbDari') || {}).value || '';
  let sampai = (document.getElementById('filterPmbSampai') || {}).value || '';
  try{
    let r = await apiPost('/api/pembelian/list', { kode_warung: KODE, supplier_id: supId, status_bayar: statusBayar, dari, sampai, batas: 50 });
    pembelianBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    renderPembelianBos();
  }catch(e){
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function _buildBahanOptionHtml(selectedId){
  let opts = '<option value="">' + esc(TT('pmb_pilih_bahan', '-- Pilih bahan --')) + '</option>';
  stokBahanRows.forEach(b => {
    let satLbl = labelSatuanLayar(b.satuan || '');
    let sel = (b.id === selectedId) ? ' selected' : '';
    opts += `<option value="${esc(b.id)}"${sel}>${esc(b.nama)} (${esc(satLbl)})</option>`;
  });
  return opts;
}
function _hitungTotalDraftPembelian(){
  let total = 0;
  _pmbBarisDraft.forEach((row, idx) => {
    let q = Number(row.qty);
    let h = toAngka(row.harga_satuan);
    let sub = (Number.isFinite(q) && q > 0 && Number.isFinite(h) && h >= 0) ? (q * h) : 0;
    total += sub;
    let subEl = document.getElementById('pmbSub_' + idx);
    if(subEl) subEl.innerText = typeof FM === 'function' ? FM(sub) : sub.toFixed(2);
  });
  let totEl = document.getElementById('pmbTotalPreview');
  if(totEl) totEl.innerText = typeof FM === 'function' ? FM(total) : total.toFixed(2);
}
function renderBarisPembelian(){
  let wrap = document.getElementById('pmbItemsWrap');
  if(!wrap) return;
  wrap.innerHTML = _pmbBarisDraft.map((row, idx) => {
    return `<div style="border:1px solid var(--line-soft);border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px">
      <div class="row" style="gap:6px;align-items:center">
        <select onchange="onUbahBarisPembelian(${idx}, 'bahan_id', this.value)" style="flex:1">${_buildBahanOptionHtml(row.bahan_id)}</select>
        ${_pmbBarisDraft.length > 1 ? `<button type="button" class="btn-danger" style="min-height:36px;padding:4px 10px" onclick="hapusBarisPembelian(${idx})">×</button>` : ''}
      </div>
      <div class="row" style="gap:6px;align-items:center;flex-wrap:wrap">
        <div style="flex:1;min-width:95px">
          <small class="muted">${esc(TT('pmb_qty_lbl', 'Qty'))}</small>
          <input type="number" step="any" min="0" value="${esc(row.qty)}" oninput="onUbahBarisPembelian(${idx}, 'qty', this.value)" placeholder="0">
        </div>
        <div style="flex:1;min-width:115px">
          <small class="muted">${esc(TT('pmb_harga_lbl', 'Harga / satuan'))}</small>
          <input type="text" inputmode="decimal" value="${esc(row.harga_satuan)}" oninput="onUbahBarisPembelian(${idx}, 'harga_satuan', this.value)" placeholder="0">
        </div>
        <div style="min-width:95px;text-align:right">
          <small class="muted">${esc(TT('pmb_subtotal_lbl', 'Subtotal'))}</small><br>
          <b id="pmbSub_${idx}" class="mono">0</b>
        </div>
      </div>
    </div>`;
  }).join('');
  _hitungTotalDraftPembelian();
}
function tambahBarisPembelian(){
  _pmbBarisDraft.push({ bahan_id: '', qty: '', harga_satuan: '' });
  renderBarisPembelian();
}
function hapusBarisPembelian(idx){
  _pmbBarisDraft.splice(idx, 1);
  if(!_pmbBarisDraft.length) _pmbBarisDraft.push({ bahan_id: '', qty: '', harga_satuan: '' });
  renderBarisPembelian();
}
function onUbahBarisPembelian(idx, field, val){
  if(!_pmbBarisDraft[idx]) return;
  _pmbBarisDraft[idx][field] = val;
  if(field === 'bahan_id' && val){
    let b = stokBahanRows.find(x => x.id === val);
    if(b && b.harga_beli !== null && b.harga_beli !== undefined && _pmbBarisDraft[idx].harga_satuan === ''){
      _pmbBarisDraft[idx].harga_satuan = String(b.harga_beli);
      renderBarisPembelian();
      return;
    }
  }
  _hitungTotalDraftPembelian();
}
function onUbahCaraBayarPembelian(){
  let cara = (document.getElementById('pmbCaraBayarSelect') || {}).value || 'lunas';
  let jtWrap = document.getElementById('pmbJatuhTempoWrap');
  let byWrap = document.getElementById('pmbBayarWrap');
  let akunWrap = document.getElementById('pmbAkunWrap');
  if(jtWrap) jtWrap.classList.toggle('hidden', cara === 'lunas');
  if(byWrap) byWrap.classList.toggle('hidden', cara !== 'sebagian');
  if(akunWrap) akunWrap.classList.toggle('hidden', cara === 'hutang');
}
async function bukaModalPembelian(){
  let modal = document.getElementById('modalPembelianBos');
  if(!modal) return;
  if(!supplierBosRows.length) await muatSupplierBos();
  let activeSups = supplierBosRows.filter(s => s.aktif);
  if(!activeSups.length){ alert(TT('pmb_sup_belum_ada', 'Tambah supplier aktif dulu sebelum mencatat pembelian.')); return; }
  if(!stokBahanRows.length){ alert(TT('pmb_bahan_belum_ada', 'Tambah bahan dulu sebelum mencatat pembelian.')); return; }
  let sel = document.getElementById('pmbSupplierSelect');
  sel.innerHTML = '<option value="">' + esc(TT('pmb_pilih_supplier', '-- Pilih supplier --')) + '</option>' +
    activeSups.map(s => `<option value="${esc(s.id)}">${esc(s.nama)}</option>`).join('');
  let tglEl = document.getElementById('pmbTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  let caraEl = document.getElementById('pmbCaraBayarSelect');
  if(caraEl) caraEl.value = 'lunas';
  let jtEl = document.getElementById('pmbJatuhTempoInput');
  if(jtEl) jtEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(7) : '';
  let awalEl = document.getElementById('pmbBayarAwalInput');
  if(awalEl) awalEl.value = '';
  let metEl = document.getElementById('pmbMetodeAwalSelect');
  if(metEl) metEl.value = 'tunai';
  if(!akunUangBosRows.length && typeof muatAkunUangBos === 'function') await muatAkunUangBos().catch(function(){});
  let pmbAkunEl = document.getElementById('pmbAkunSelect');
  if(pmbAkunEl) pmbAkunEl.innerHTML = _buildAkunSelectHtml('', true);
  onUbahCaraBayarPembelian();
  setVal('pmbCatatanInput', '');
  document.getElementById('pmbModalErr').innerText = '';
  _pmbBarisDraft = [{ bahan_id: '', qty: '', harga_satuan: '' }];
  renderBarisPembelian();
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalPembelian(){
  let modal = document.getElementById('modalPembelianBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanPembelianBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanPembelian');
  let errEl = document.getElementById('pmbModalErr');
  let supplierId = (document.getElementById('pmbSupplierSelect') || {}).value || '';
  let tanggal = (document.getElementById('pmbTanggalInput') || {}).value || '';
  let catatan = (document.getElementById('pmbCatatanInput') || {}).value.trim() || '';
  let caraBayar = (document.getElementById('pmbCaraBayarSelect') || {}).value || 'lunas';
  let jatuhTempo = (document.getElementById('pmbJatuhTempoInput') || {}).value || '';
  let bayarAwalRaw = (document.getElementById('pmbBayarAwalInput') || {}).value;
  let metodeBayar = (document.getElementById('pmbMetodeAwalSelect') || {}).value || 'tunai';
  if(!supplierId){ if(errEl) errEl.innerText = TT('pmb_err_supplier', 'Pilih supplier dulu.'); return; }
  let seen = new Set();
  let items = [];
  let totalSen = 0;
  for(let row of _pmbBarisDraft){
    if(!row.bahan_id) continue;
    if(seen.has(row.bahan_id)){ if(errEl) errEl.innerText = TT('pmb_err_duplikat', 'Bahan yang sama tidak boleh dipilih dua kali dalam satu nota.'); return; }
    let q = Number(row.qty);
    let h = toAngka(row.harga_satuan);
    if(!Number.isFinite(q) || q <= 0){ if(errEl) errEl.innerText = TT('pmb_err_qty', 'Qty harus lebih dari 0.'); return; }
    if(String(row.harga_satuan).trim() === '' || !Number.isFinite(h) || h < 0){ if(errEl) errEl.innerText = TT('pmb_err_harga', 'Harga satuan tidak valid.'); return; }
    seen.add(row.bahan_id);
    items.push({ bahan_id: row.bahan_id, qty: q, harga_satuan: h });
    totalSen += Math.round(q * h * 100);
  }
  if(!items.length){ if(errEl) errEl.innerText = TT('pmb_err_item', 'Tambahkan minimal 1 bahan pembelian.'); return; }
  if(caraBayar !== 'lunas' && totalSen > 0 && !/^\d{4}-\d{2}-\d{2}$/.test(jatuhTempo)){
    if(errEl) errEl.innerText = TT('pmb_err_jatuh_tempo', 'Tanggal jatuh tempo wajib diisi untuk nota belum lunas.');
    return;
  }
  let payload = { kode_warung: KODE, supplier_id: supplierId, tanggal, catatan, items, cara_bayar: caraBayar };
  if(caraBayar !== 'lunas'){
    payload.jatuh_tempo = jatuhTempo;
  }
  if(caraBayar === 'sebagian'){
    let awal = Number(bayarAwalRaw);
    if(String(bayarAwalRaw || '').trim() === '' || !Number.isFinite(awal) || Math.round(awal * 100) <= 0){
      if(errEl) errEl.innerText = TT('pmb_err_bayar_awal', 'Jumlah bayar awal harus lebih dari 0.');
      return;
    }
    if(Math.round(awal * 100) >= totalSen){
      if(errEl) errEl.innerText = TT('pmb_err_bayar_awal_lebih', 'Jumlah bayar awal harus kurang dari total nota.');
      return;
    }
    payload.bayar_awal = awal;
    payload.metode_bayar = metodeBayar;
  }
  let akunId = (document.getElementById('pmbAkunSelect') || {}).value || '';
  if(caraBayar !== 'hutang' && akunId){
    payload.akun_id = akunId;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/pembelian/simpan', payload);
    tutupModalPembelian();
    await muatRuangStok();
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('pmb_simpan_ok', 'Nota pembelian disimpan. Stok & harga beli diperbarui.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalPembelian(notaId){
  let n = pembelianBosRows.find(x => x.id === notaId);
  if(!n) return;
  setVal('pmbBatalId', n.id);
  setVal('pmbBatalAlasanInput', '');
  document.getElementById('pmbBatalErr').innerText = '';
  let tot = typeof FM === 'function' ? FM(n.total) : n.total;
  document.getElementById('pmbBatalSummary').innerText = `${n.nomor || n.id} • ${n.supplier_nama || '-'} • ${tot}`;
  let modal = document.getElementById('modalBatalPembelianBos');
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalBatalPembelian(){
  let modal = document.getElementById('modalBatalPembelianBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalPembelianBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalPembelian');
  let errEl = document.getElementById('pmbBatalErr');
  let notaId = document.getElementById('pmbBatalId').value.trim();
  let alasan = document.getElementById('pmbBatalAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/pembelian/batal', { kode_warung: KODE, pembelian_id: notaId, alasan });
    tutupModalBatalPembelian();
    await muatRuangStok();
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('pmb_batal_ok', 'Nota pembelian dibatalkan. Stok & harga beli dikembalikan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function renderDashboardHutangCard(){
  let sum = hutangSummaryBos || {};
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let totEl = document.getElementById('dashHtgTotal');
  let mggEl = document.getElementById('dashHtgMingguIni');
  let lwtWrap = document.getElementById('dashHtgLewatWrap');
  let lwtEl = document.getElementById('dashHtgLewat');
  if(totEl) totEl.innerText = fmt(sum.total_hutang);
  if(mggEl) mggEl.innerText = fmt(sum.jatuh_tempo_minggu_ini);
  if(lwtEl) lwtEl.innerText = fmt(sum.lewat_jatuh_tempo);
  if(lwtWrap) lwtWrap.classList.toggle('hidden', !(Number(sum.lewat_jatuh_tempo_sen) > 0));
}
function renderHutangSupplierBos(){
  renderDashboardHutangCard();
  let sum = hutangSummaryBos || {};
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let notaLbl = TT('htg_nota_count', 'nota');
  let totEl = document.getElementById('htgTotalVal');
  let totSub = document.getElementById('htgTotalSub');
  let mggEl = document.getElementById('htgMingguVal');
  let mggSub = document.getElementById('htgMingguSub');
  let lwtEl = document.getElementById('htgLewatVal');
  let lwtSub = document.getElementById('htgLewatSub');
  if(totEl) totEl.innerText = fmt(sum.total_hutang);
  if(totSub) totSub.innerText = (Number(sum.jumlah_nota_belum_lunas) || 0) + ' ' + notaLbl;
  if(mggEl) mggEl.innerText = fmt(sum.jatuh_tempo_minggu_ini);
  if(mggSub) mggSub.innerText = (Number(sum.jumlah_nota_minggu_ini) || 0) + ' ' + notaLbl;
  if(lwtEl) lwtEl.innerText = fmt(sum.lewat_jatuh_tempo);
  if(lwtSub) lwtSub.innerText = (Number(sum.jumlah_nota_lewat) || 0) + ' ' + notaLbl;

  let el = document.getElementById('listHutangSupplierBos');
  if(!el) return;
  if(!hutangSuppliersBos.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('htg_kosong', 'Tidak ada hutang supplier yang belum lunas.')) + '</p>';
    return;
  }
  el.innerHTML = hutangSuppliersBos.map(g => {
    let overdueStyle = g.lewat_jatuh_tempo ? 'border-left:3px solid var(--danger, #dc2626);' : '';
    let badge = g.lewat_jatuh_tempo
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
      : (g.minggu_ini_count > 0 ? `<span class="tag" style="font-size:10.5px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
    let notasHtml = (Array.isArray(g.notas) ? g.notas : []).map(n => {
      let nBadge = n.lewat_jatuh_tempo
        ? `<span class="tag status-badge-err" style="font-size:10px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
        : (n.jatuh_tempo_minggu_ini ? `<span class="tag" style="font-size:10px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 0;border-top:1px dashed var(--line-soft);font-size:12.5px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b class="mono">${esc(n.nomor || n.id)}</b> ${nBadge}
          </div>
          <small class="${n.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">
            ${esc(TT('htg_total_nota_lbl', 'Total Nota'))}: ${esc(fmt(n.total))} •
            ${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: ${esc(fmt(n.dibayar))} •
            ${esc(TT('pmb_sisa_lbl', 'Sisa'))}: <b>${esc(fmt(n.sisa))}</b>
            ${n.jatuh_tempo ? ' • ' + esc(TT('htg_jatuh_tempo_terdekat_lbl', 'Jatuh Tempo')) + ': ' + esc(n.jatuh_tempo) : ''}
          </small>
        </div>
        <button type="button" class="btn-primary" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaModalBayarHutang('${esc(n.id)}')">${esc(TT('htg_bayar_btn', 'Bayar'))}</button>
      </div>`;
    }).join('');
    return `<div class="list-item" style="display:block;${overdueStyle}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b>${esc(g.supplier_nama)}</b> ${badge}
          </div>
          <small class="${g.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">
            ${g.jumlah_nota} ${esc(notaLbl)} •
            ${esc(TT('htg_total_nota_lbl', 'Total Nota'))}: ${esc(fmt(g.total_nota))} •
            ${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: ${esc(fmt(g.sudah_dibayar))}
            ${g.jatuh_tempo_terdekat ? ' • ' + esc(TT('htg_jatuh_tempo_terdekat_lbl', 'Jatuh Tempo')) + ': ' + esc(g.jatuh_tempo_terdekat) : ''}
          </small>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <small class="muted">${esc(TT('pmb_sisa_lbl', 'Sisa'))}</small><br>
          <b class="mono ${g.lewat_jatuh_tempo ? 'text-danger' : ''}" style="font-size:15px">${esc(fmt(g.sisa))}</b>
        </div>
      </div>
      ${notasHtml ? `<div style="margin-top:6px">${notasHtml}</div>` : ''}
    </div>`;
  }).join('');
}
async function muatHutangRingkasanBos(){
  if(!KODE) return;
  try{
    let r = await apiPost('/api/hutang/ringkasan', { kode_warung: KODE });
    hutangSummaryBos = (r && r.summary) ? r.summary : null;
    hutangSuppliersBos = Array.isArray(r && r.suppliers) ? r.suppliers : [];
    renderHutangSupplierBos();
  }catch(e){
    let el = document.getElementById('listHutangSupplierBos');
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaRuangHutangBos(){
  if(typeof gantiTabBos === 'function') gantiTabBos('stok');
  setTimeout(function(){
    let card = document.getElementById('hutangSupplierBosCard');
    if(card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 150);
}
function bukaModalBayarHutang(notaId){
  let n = _findNotaById(notaId);
  if(!n) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  setVal('htgBayarNotaId', n.id);
  document.getElementById('htgBayarSummary').innerText = `${n.nomor || n.id} • ${n.supplier_nama || '-'} • ${TT('pmb_sisa_lbl', 'Sisa')}: ${fmt(n.sisa)}`;
  let tglEl = document.getElementById('htgBayarTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  setVal('htgBayarJumlahInput', String(n.sisa || ''));
  setVal('htgBayarMetodeSelect', 'tunai');
  let htgAkunEl = document.getElementById('htgBayarAkunSelect');
  if(htgAkunEl){
    htgAkunEl.innerHTML = _buildAkunSelectHtml('', true);
    if(!akunUangBosRows.length && typeof muatAkunUangBos === 'function'){
      muatAkunUangBos().then(function(){
        let el2 = document.getElementById('htgBayarAkunSelect');
        if(el2) el2.innerHTML = _buildAkunSelectHtml(el2.value || '', true);
      }).catch(function(){});
    }
  }
  setVal('htgBayarCatatanInput', '');
  document.getElementById('htgBayarErr').innerText = '';
  let modal = document.getElementById('modalBayarHutangBos');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupModalBayarHutang(){
  let modal = document.getElementById('modalBayarHutangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanBayarHutangBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBayarHutang');
  let errEl = document.getElementById('htgBayarErr');
  let notaId = document.getElementById('htgBayarNotaId').value.trim();
  let tanggal = document.getElementById('htgBayarTanggalInput').value.trim();
  let metode = document.getElementById('htgBayarMetodeSelect').value || 'tunai';
  let jumlahRaw = document.getElementById('htgBayarJumlahInput').value;
  let catatan = document.getElementById('htgBayarCatatanInput').value.trim();
  let jumlah = Number(jumlahRaw);
  if(String(jumlahRaw || '').trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('htg_bayar_err_jumlah', 'Jumlah pembayaran harus lebih dari 0.');
    return;
  }
  let n = _findNotaById(notaId);
  if(n && Math.round(jumlah * 100) > (Number(n.sisa_sen) || Math.round(Number(n.sisa || 0) * 100))){
    if(errEl) errEl.innerText = TT('htg_bayar_err_lebih', 'Jumlah pembayaran melebihi sisa hutang.');
    return;
  }
  let akunId = (document.getElementById('htgBayarAkunSelect') || {}).value || '';
  let payBody = { kode_warung: KODE, pembelian_id: notaId, tanggal, jumlah, metode, catatan };
  if(akunId) payBody.akun_id = akunId;
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/pembelian/bayar', payBody);
    tutupModalBayarHutang();
    await Promise.all([muatPembelianBos(), muatHutangRingkasanBos()]);
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('htg_bayar_ok', 'Pembayaran hutang dicatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalBayar(bayarId, notaId){
  let n = _findNotaById(notaId);
  let bayar = (n && Array.isArray(n.pembayaran)) ? n.pembayaran.find(b => b.id === bayarId) : null;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  setVal('htgBatalBayarId', bayarId);
  setVal('htgBatalBayarAlasanInput', '');
  document.getElementById('htgBatalBayarErr').innerText = '';
  document.getElementById('htgBatalBayarSummary').innerText = bayar
    ? `${n.nomor || notaId} • ${bayar.tanggal || ''} • ${_labelMetodeBayar(bayar.metode)} • ${fmt(bayar.jumlah)}`
    : bayarId;
  let modal = document.getElementById('modalBatalBayarHutangBos');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupModalBatalBayar(){
  let modal = document.getElementById('modalBatalBayarHutangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalBayarBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalBayar');
  let errEl = document.getElementById('htgBatalBayarErr');
  let bayarId = document.getElementById('htgBatalBayarId').value.trim();
  let alasan = document.getElementById('htgBatalBayarAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/pembelian/bayar-batal', { kode_warung: KODE, bayar_id: bayarId, alasan });
    tutupModalBatalBayar();
    await Promise.all([muatPembelianBos(), muatHutangRingkasanBos()]);
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('htg_batal_bayar_ok', 'Pembayaran hutang dibatalkan. Sisa dikembalikan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

let akunUangBosRows = [];
let akunSummaryBos = null;

function _labelJenisAkun(jenis){
  if(jenis === 'bank') return TT('akun_jenis_bank', 'Bank');
  if(jenis === 'ewallet') return TT('akun_jenis_ewallet', 'E-wallet / QR');
  return TT('akun_jenis_kas', 'Kas Tunai');
}
function _labelJenisMutasi(jenis){
  if(jenis === 'penjualan') return TT('akun_mutasi_jenis_penjualan', 'Penjualan');
  if(jenis === 'pembelian_lunas') return TT('akun_mutasi_jenis_pembelian_lunas', 'Pembelian Lunas');
  if(jenis === 'pembelian_bayar') return TT('akun_mutasi_jenis_pembelian_bayar', 'Bayar Hutang');
  if(jenis === 'transfer') return TT('akun_mutasi_jenis_transfer', 'Transfer');
  if(jenis === 'biaya') return TT('akun_mutasi_jenis_biaya', 'Biaya');
  return String(jenis || '-');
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
function renderAkunUangBos(){
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let sum = akunSummaryBos || {};
  let totEl = document.getElementById('akunTotalSaldo');
  let mskEl = document.getElementById('akunTotalMasuk');
  let klrEl = document.getElementById('akunTotalKeluar');
  if(totEl) totEl.innerText = fmt(sum.total_saldo);
  if(mskEl) mskEl.innerText = fmt(sum.total_pemasukan);
  if(klrEl) klrEl.innerText = fmt(sum.total_pengeluaran);
  let el = document.getElementById('listAkunUangBos');
  if(!el) return;
  if(!akunUangBosRows.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('akun_kosong', 'Belum ada akun uang.')) + '</p>';
    return;
  }
  el.innerHTML = akunUangBosRows.map(a => {
    let badges = `<span class="tag" style="font-size:10.5px">${esc(_labelJenisAkun(a.jenis))}</span>`;
    if(a.is_default) badges += ` <span class="tag" style="font-size:10.5px;background:#eef2ff;color:#3730a3">${esc(TT('akun_default_badge', 'Utama'))}</span>`;
    if(!a.aktif) badges += ` <span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('akun_nonaktif_badge', 'Nonaktif'))}</span>`;
    let toggleLbl = a.aktif ? TT('sup_nonaktifkan', 'Nonaktifkan') : TT('sup_aktifkan', 'Aktifkan');
    let nextAktif = a.aktif ? 'false' : 'true';
    return `<div class="list-item" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap${a.aktif ? '' : ';opacity:0.68'}">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <b>${esc(a.nama)}</b> ${badges}
        </div>
        <small class="muted">
          ${esc(TT('akun_saldo_awal_lbl', 'Saldo Awal'))}: ${esc(fmt(a.saldo_awal))} •
          ${esc(TT('akun_pemasukan_lbl', 'Pemasukan'))}: ${esc(fmt(a.total_masuk))} •
          ${esc(TT('akun_pengeluaran_lbl', 'Pengeluaran'))}: ${esc(fmt(a.total_keluar))}
        </small>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <b class="mono" style="font-size:15px;margin-right:4px">${esc(fmt(a.saldo))}</b>
        <button type="button" class="btn-primary" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaModalMutasiAkun('${esc(a.id)}')">${esc(TT('akun_mutasi_btn', 'Mutasi'))}</button>
        <button type="button" class="btn-ghost" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaModalAkunUang('${esc(a.id)}')">${esc(TT('ubah', 'Ubah'))}</button>
        <button type="button" class="btn-ghost" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="toggleAkunUangBos('${esc(a.id)}', ${nextAktif}, this)">${esc(toggleLbl)}</button>
      </div>
    </div>`;
  }).join('');
}
async function muatAkunUangBos(){
  if(!KODE) return;
  try{
    let r = await apiPost('/api/akun/list', { kode_warung: KODE });
    akunUangBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    akunSummaryBos = (r && r.summary) ? r.summary : null;
    renderAkunUangBos();
  }catch(e){
    let el = document.getElementById('listAkunUangBos');
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaModalAkunUang(akunId){
  let modal = document.getElementById('modalAkunUangBos');
  if(!modal) return;
  let a = akunId ? akunUangBosRows.find(x => x.id === akunId) : null;
  document.getElementById('modalAkunTitle').innerText = a
    ? TT('akun_modal_edit_judul', 'Ubah Akun Uang')
    : TT('akun_modal_tambah_judul', 'Tambah Akun Uang');
  setVal('akunEditId', a ? a.id : '');
  setVal('akunNamaInput', a ? a.nama : '');
  let jenisEl = document.getElementById('akunJenisSelect');
  if(jenisEl){
    jenisEl.value = a ? a.jenis : 'bank';
    jenisEl.disabled = !!a;
  }
  setVal('akunSaldoAwalInput', a ? String(a.saldo_awal || 0) : '');
  let defEl = document.getElementById('akunDefaultCheck');
  if(defEl) defEl.checked = a ? !!a.is_default : false;
  setVal('akunCatatanInput', a ? (a.catatan || '') : '');
  document.getElementById('akunModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalAkunUang(){
  let modal = document.getElementById('modalAkunUangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanAkunUangBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanAkun');
  let errEl = document.getElementById('akunModalErr');
  let id = document.getElementById('akunEditId').value.trim();
  let nama = document.getElementById('akunNamaInput').value.trim();
  let jenis = document.getElementById('akunJenisSelect').value || 'kas';
  let saldoAwalRaw = document.getElementById('akunSaldoAwalInput').value;
  let isDefault = !!document.getElementById('akunDefaultCheck').checked;
  let catatan = document.getElementById('akunCatatanInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('akun_nama_wajib', 'Nama akun wajib diisi.'); return; }
  let saldoAwal = String(saldoAwalRaw).trim() === '' ? 0 : Number(saldoAwalRaw);
  if(!Number.isFinite(saldoAwal)){ if(errEl) errEl.innerText = TT('gagal', 'Gagal'); return; }
  let payload = { kode_warung: KODE, nama, jenis, saldo_awal: saldoAwal, is_default: isDefault, catatan };
  if(id) payload.id = id;
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/akun/save', payload);
    tutupModalAkunUang();
    await muatAkunUangBos();
    tampilFeedbackBos('success', TT('akun_simpan_ok', 'Akun uang disimpan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function toggleAkunUangBos(akunId, nextAktif, btnEl){
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/akun/toggle', { kode_warung: KODE, id: akunId, aktif: !!nextAktif });
    await muatAkunUangBos();
    tampilFeedbackBos('success', TT('akun_status_ok', 'Status akun diperbarui.'));
  }catch(e){
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function bukaModalTransferAkun(){
  let modal = document.getElementById('modalTransferAkunBos');
  if(!modal) return;
  if(!akunUangBosRows.length) await muatAkunUangBos();
  let active = akunUangBosRows.filter(a => a.aktif);
  let dariEl = document.getElementById('trfDariSelect');
  let keEl = document.getElementById('trfKeSelect');
  let html = _buildAkunSelectHtml('', false);
  if(dariEl) dariEl.innerHTML = html;
  if(keEl){
    keEl.innerHTML = html;
    if(active.length > 1) keEl.value = active[1].id;
  }
  let tglEl = document.getElementById('trfTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  setVal('trfJumlahInput', '');
  setVal('trfCatatanInput', '');
  document.getElementById('trfModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalTransferAkun(){
  let modal = document.getElementById('modalTransferAkunBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanTransferAkunBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanTransfer');
  let errEl = document.getElementById('trfModalErr');
  let dari = document.getElementById('trfDariSelect').value;
  let ke = document.getElementById('trfKeSelect').value;
  let tanggal = document.getElementById('trfTanggalInput').value;
  let jumlahRaw = document.getElementById('trfJumlahInput').value;
  let catatan = document.getElementById('trfCatatanInput').value.trim();
  let jumlah = Number(jumlahRaw);
  if(!dari || !ke || dari === ke){
    if(errEl) errEl.innerText = TT('akun_trf_err_sama', 'Akun asal dan tujuan tidak boleh sama.');
    return;
  }
  if(String(jumlahRaw).trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('akun_trf_err_jumlah', 'Jumlah transfer harus lebih dari 0.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/akun/transfer', { kode_warung: KODE, dari_akun_id: dari, ke_akun_id: ke, tanggal, jumlah, catatan });
    tutupModalTransferAkun();
    await muatAkunUangBos();
    if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){});
    tampilFeedbackBos('success', TT('akun_trf_ok', 'Transfer antar akun dicatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalMutasiAkun(akunId){
  let modal = document.getElementById('modalMutasiAkunBos');
  if(!modal) return;
  let a = akunUangBosRows.find(x => x.id === akunId);
  setVal('mutAkunId', akunId);
  document.getElementById('modalMutasiTitle').innerText = (a ? a.nama + ' — ' : '') + TT('akun_mutasi_judul', 'Daftar Mutasi Akun');
  setVal('filterMutDari', '');
  setVal('filterMutSampai', '');
  setVal('filterMutJenis', '');
  document.getElementById('mutSummaryBar').innerHTML = '';
  document.getElementById('listMutasiAkunBos').innerHTML = '<p class="muted" style="margin:0">' + esc(TT('memuat', 'Memuat...')) + '</p>';
  modal.style.display = 'flex';
  modal.classList.add('open');
  muatMutasiAkunBos();
}
function tutupModalMutasiAkun(){
  let modal = document.getElementById('modalMutasiAkunBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
function bukaBoxBatalTransfer(grupId){
  let box = document.getElementById('trfBatalBox_' + grupId);
  if(!box) return;
  box.style.display = (box.style.display === 'flex') ? 'none' : 'flex';
}
async function batalTransferAkunBos(grupId, btnEl){
  let inp = document.getElementById('trfBatalAlasan_' + grupId);
  let errEl = document.getElementById('trfBatalErr_' + grupId);
  let alasan = inp ? inp.value.trim() : '';
  if(!alasan){
    if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/akun/transfer-batal', { kode_warung: KODE, transfer_grup_id: grupId, alasan });
    await Promise.all([muatAkunUangBos(), muatMutasiAkunBos()]);
    if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){});
    tampilFeedbackBos('success', TT('akun_trf_batal_ok', 'Transfer dibatalkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function muatMutasiAkunBos(){
  let akunId = (document.getElementById('mutAkunId') || {}).value || '';
  if(!KODE || !akunId) return;
  let dari = (document.getElementById('filterMutDari') || {}).value || '';
  let sampai = (document.getElementById('filterMutSampai') || {}).value || '';
  let jenis = (document.getElementById('filterMutJenis') || {}).value || '';
  let sumEl = document.getElementById('mutSummaryBar');
  let listEl = document.getElementById('listMutasiAkunBos');
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  try{
    let r = await apiPost('/api/akun/mutasi', { kode_warung: KODE, akun_id: akunId, dari, sampai, jenis });
    let s = (r && r.summary) ? r.summary : {};
    if(sumEl){
      sumEl.innerHTML = `<span>${esc(TT('akun_mutasi_saldo_awal', 'Saldo Awal'))}: <b class="mono">${esc(fmt(s.saldo_sebelum))}</b></span>`
        + `<span>${esc(TT('akun_pemasukan_lbl', 'Pemasukan'))}: <b class="mono text-success">${esc(fmt(s.total_masuk))}</b></span>`
        + `<span>${esc(TT('akun_pengeluaran_lbl', 'Pengeluaran'))}: <b class="mono text-danger">${esc(fmt(s.total_keluar))}</b></span>`
        + `<span>${esc(TT('akun_mutasi_saldo_berjalan', 'Saldo'))}: <b class="mono">${esc(fmt(s.saldo_akhir))}</b></span>`;
    }
    let rows = Array.isArray(r && r.rows) ? r.rows : [];
    if(!listEl) return;
    if(!rows.length){
      listEl.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('akun_mutasi_kosong', 'Belum ada mutasi pada akun ini.')) + '</p>';
      return;
    }
    listEl.innerHTML = rows.map(m => {
      let isBatal = m.status === 'batal';
      let isMasuk = m.arah === 'masuk';
      let sign = isMasuk ? '+' : '-';
      let amtCls = isBatal ? 'muted' : (isMasuk ? 'text-success' : 'text-danger');
      let batalBadge = isBatal ? ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('akun_mutasi_batal_badge', 'Batal'))}</span>` : '';
      let trfBtn = (!isBatal && m.jenis === 'transfer' && m.transfer_grup_id)
        ? `<button type="button" class="btn-ghost" style="min-height:26px;padding:2px 8px;font-size:11.5px;margin-top:4px" onclick="bukaBoxBatalTransfer('${esc(m.transfer_grup_id)}')">${esc(TT('akun_trf_batal_btn', 'Batal Transfer'))}</button>
           <div id="trfBatalBox_${esc(m.transfer_grup_id)}" style="display:none;margin-top:6px;gap:6px;flex-wrap:wrap;align-items:center">
             <input id="trfBatalAlasan_${esc(m.transfer_grup_id)}" placeholder="${esc(TT('pmb_batal_alasan_ph', 'Tulis alasan pembatalan'))}" style="flex:1;min-width:140px;font-size:12px">
             <button type="button" class="btn-primary" style="min-height:28px;padding:3px 10px;font-size:11.5px" onclick="batalTransferAkunBos('${esc(m.transfer_grup_id)}', this)">${esc(TT('akun_trf_batal_btn', 'Batal Transfer'))}</button>
             <small id="trfBatalErr_${esc(m.transfer_grup_id)}" class="text-danger" style="width:100%"></small>
           </div>`
        : '';
      return `<div class="list-item" style="display:block${isBatal ? ';opacity:0.65' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <b style="font-size:13px">${esc(_labelJenisMutasi(m.jenis))}</b>
              <span class="tag" style="font-size:10px">${esc(isMasuk ? TT('akun_mutasi_masuk', 'Masuk') : TT('akun_mutasi_keluar', 'Keluar'))}</span>
              ${batalBadge}
            </div>
            <small class="muted">${esc(m.tanggal || '')}${m.keterangan ? ' • ' + esc(m.keterangan) : ''}${isBatal && m.alasan_batal ? ' • ' + esc(m.alasan_batal) : ''}</small>
          </div>
          <div style="text-align:right;flex-shrink:0">
            <b class="mono ${amtCls}" style="${isBatal ? 'text-decoration:line-through' : ''}">${sign}${esc(fmt(m.jumlah))}</b><br>
            <small class="muted mono">${esc(TT('akun_mutasi_saldo_berjalan', 'Saldo'))}: ${esc(fmt(m.saldo_berjalan))}</small>
          </div>
        </div>
        ${trfBtn}
      </div>`;
    }).join('');
  }catch(e){
    if(listEl) listEl.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}

if(typeof window !== 'undefined'){
  window.muatSupplierBos = muatSupplierBos;
  window.bukaModalSupplier = bukaModalSupplier;
  window.tutupModalSupplier = tutupModalSupplier;
  window.simpanSupplierBos = simpanSupplierBos;
  window.toggleSupplierBos = toggleSupplierBos;
  window.muatPembelianBos = muatPembelianBos;
  window.bukaModalPembelian = bukaModalPembelian;
  window.tutupModalPembelian = tutupModalPembelian;
  window.onUbahCaraBayarPembelian = onUbahCaraBayarPembelian;
  window.tambahBarisPembelian = tambahBarisPembelian;
  window.hapusBarisPembelian = hapusBarisPembelian;
  window.onUbahBarisPembelian = onUbahBarisPembelian;
  window.simpanPembelianBos = simpanPembelianBos;
  window.bukaModalBatalPembelian = bukaModalBatalPembelian;
  window.tutupModalBatalPembelian = tutupModalBatalPembelian;
  window.konfirmBatalPembelianBos = konfirmBatalPembelianBos;
  window.muatHutangRingkasanBos = muatHutangRingkasanBos;
  window.bukaRuangHutangBos = bukaRuangHutangBos;
  window.bukaModalBayarHutang = bukaModalBayarHutang;
  window.tutupModalBayarHutang = tutupModalBayarHutang;
  window.simpanBayarHutangBos = simpanBayarHutangBos;
  window.bukaModalBatalBayar = bukaModalBatalBayar;
  window.tutupModalBatalBayar = tutupModalBatalBayar;
  window.konfirmBatalBayarBos = konfirmBatalBayarBos;
  window.muatAkunUangBos = muatAkunUangBos;
  window.bukaModalAkunUang = bukaModalAkunUang;
  window.tutupModalAkunUang = tutupModalAkunUang;
  window.simpanAkunUangBos = simpanAkunUangBos;
  window.toggleAkunUangBos = toggleAkunUangBos;
  window.bukaModalTransferAkun = bukaModalTransferAkun;
  window.tutupModalTransferAkun = tutupModalTransferAkun;
  window.simpanTransferAkunBos = simpanTransferAkunBos;
  window.bukaModalMutasiAkun = bukaModalMutasiAkun;
  window.tutupModalMutasiAkun = tutupModalMutasiAkun;
  window.muatMutasiAkunBos = muatMutasiAkunBos;
  window.bukaBoxBatalTransfer = bukaBoxBatalTransfer;
  window.batalTransferAkunBos = batalTransferAkunBos;
}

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
function gantiTabLaporanKeu(tab){
  let isLr = tab !== 'ak';
  let pLr = document.getElementById('panelLabaRugi');
  let pAk = document.getElementById('panelArusKas');
  let bLr = document.getElementById('tabBtnLabaRugi');
  let bAk = document.getElementById('tabBtnArusKas');
  if(pLr) pLr.classList.toggle('hidden', !isLr);
  if(pAk) pAk.classList.toggle('hidden', isLr);
  if(bLr) bLr.className = isLr ? 'btn-primary' : 'btn-ghost';
  if(bAk) bAk.className = isLr ? 'btn-ghost' : 'btn-primary';
}
function renderBiayaListBos(){
  let el = document.getElementById('listBiayaBos');
  if(!el) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  if(!biayaBosRows.length){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('biaya_kosong', 'Belum ada catatan biaya pada periode ini.')) + '</p>';
    return;
  }
  el.innerHTML = biayaBosRows.map(b => {
    let isBatal = b.status === 'batal';
    let badgeBatal = isBatal ? ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('biaya_status_batal', 'Batal'))}</span>` : '';
    let btnBatal = !isBatal
      ? `<button type="button" class="btn-ghost no-print" style="min-height:26px;padding:2px 8px;font-size:11.5px" onclick="bukaModalBatalBiaya('${esc(b.id)}')">${esc(TT('biaya_batal_btn', 'Batalkan'))}</button>`
      : '';
    return `<div class="list-item" style="justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap${isBatal ? ';opacity:0.65' : ''}">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="tag" style="font-size:10.5px">${esc(_labelKategoriBiaya(b.kategori_kode, b.kategori_nama))}</span>
          <b style="font-size:12.5px">${esc(b.akun_nama || '-')}</b>
          ${badgeBatal}
        </div>
        <small class="muted">${esc(b.tanggal || '')}${b.catatan ? ' • ' + esc(b.catatan) : ''}${isBatal && b.alasan_batal ? ' • ' + esc(b.alasan_batal) : ''}</small>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
        <b class="mono ${isBatal ? 'muted' : 'text-danger'}" style="${isBatal ? 'text-decoration:line-through' : ''}">-${esc(fmt(b.jumlah))}</b>
        ${btnBatal}
      </div>
    </div>`;
  }).join('');
}
function renderLaporanLabaRugiBos(){
  let el = document.getElementById('laporanLabaRugiBody');
  if(!el) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let lr = laporanLabaRugiBos;
  if(!lr || !lr.ok){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  let katList = Array.isArray(lr.biaya_per_kategori) ? lr.biaya_per_kategori : [];
  let katHtml = katList.length
    ? katList.map(k => `<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(_labelKategoriBiaya(k.kode, k.nama))}</span><span class="mono">${esc(fmt(k.total))}</span></div>`).join('')
    : `<p class="muted" style="margin:2px 0 4px 10px;font-size:12px">${esc(TT('lap_lr_biaya_kosong', 'Tidak ada biaya pada periode ini.'))}</p>`;
  let bersihCls = Number(lr.laba_bersih) < 0 ? 'text-danger' : 'text-success';
  el.innerHTML = `
    <div style="font-size:13px">
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_penjualan', 'Penjualan'))}</span><b class="mono">${esc(fmt(lr.penjualan))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_modal', 'Modal (Snapshot)'))}</span><span class="mono">-${esc(fmt(lr.modal))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line-soft);font-weight:700"><span>${esc(TT('lap_lr_laba_kotor', 'Laba Kotor'))}</span><b class="mono">${esc(fmt(lr.laba_kotor))}</b></div>
      <div style="margin-top:6px;font-weight:700;font-size:12px" class="muted">${esc(TT('lap_lr_biaya_judul', 'Biaya per Kategori'))}</div>
      ${katHtml}
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_total_biaya', 'Total Biaya'))}</span><span class="mono text-danger">-${esc(fmt(lr.total_biaya))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:8px 0 2px;border-top:2px solid var(--line-soft);font-size:14.5px"><b>${esc(TT('lap_lr_laba_bersih', 'Laba Bersih'))}</b><b class="mono ${bersihCls}">${esc(fmt(lr.laba_bersih))}</b></div>
      <p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('lap_lr_nota_bahan', 'Beli bahan TIDAK masuk biaya di sini karena modal sudah dihitung dari snapshot saat menu terjual.'))}</p>
    </div>`;
}
function renderLaporanArusKasBos(){
  let el = document.getElementById('laporanArusKasBody');
  if(!el) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let ak = laporanArusKasBos;
  if(!ak || !ak.ok || !ak.summary){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  let s = ak.summary;
  let perAkun = Array.isArray(ak.per_akun) ? ak.per_akun : [];
  let akunHtml = perAkun.length
    ? perAkun.map(a => {
        let trfNote = (a.transfer_masuk > 0 || a.transfer_keluar > 0)
          ? `<br><small class="muted">${esc(TT('lap_ak_trf_info', 'Transfer periode ini'))}: +${esc(fmt(a.transfer_masuk))} / -${esc(fmt(a.transfer_keluar))}</small>`
          : '';
        return `<div class="list-item" style="display:block;padding:8px 10px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <b>${esc(a.nama)}</b>
            <b class="mono">${esc(fmt(a.saldo_akhir))}</b>
          </div>
          <small class="muted">
            ${esc(TT('lap_ak_saldo_awal', 'Saldo Awal'))}: ${esc(fmt(a.saldo_awal))} •
            ${esc(TT('lap_ak_masuk', 'Uang Masuk'))}: <span class="text-success">+${esc(fmt(a.uang_masuk))}</span> •
            ${esc(TT('lap_ak_keluar', 'Uang Keluar'))}: <span class="text-danger">-${esc(fmt(a.uang_keluar))}</span>
            (${esc(TT('lap_ak_keluar_supplier', 'Bayar Supplier'))}: ${esc(fmt(a.keluar_supplier))}, ${esc(TT('lap_ak_keluar_biaya', 'Biaya'))}: ${esc(fmt(a.keluar_biaya))})
          </small>${trfNote}
        </div>`;
      }).join('')
    : `<p class="muted" style="margin:0">${esc(TT('lap_ak_kosong', 'Belum ada akun uang.'))}</p>`;
  el.innerHTML = `
    <div style="font-size:13px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_saldo_awal', 'Saldo Awal'))}</span><b class="mono">${esc(fmt(s.saldo_awal))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_masuk', 'Uang Masuk'))}</span><b class="mono text-success">+${esc(fmt(s.uang_masuk))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_keluar', 'Uang Keluar'))}</span><b class="mono text-danger">-${esc(fmt(s.uang_keluar))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:2px 0 2px 10px;font-size:12px" class="muted"><span>• ${esc(TT('lap_ak_keluar_supplier', 'Bayar Supplier'))}</span><span class="mono">${esc(fmt(s.keluar_supplier))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:2px 0 2px 10px;font-size:12px" class="muted"><span>• ${esc(TT('lap_ak_keluar_biaya', 'Biaya'))}</span><span class="mono">${esc(fmt(s.keluar_biaya))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:6px 0 2px;border-top:2px solid var(--line-soft);font-size:14.5px"><b>${esc(TT('lap_ak_saldo_akhir', 'Saldo Akhir'))}</b><b class="mono">${esc(fmt(s.saldo_akhir))}</b></div>
    </div>
    ${akunHtml}
    <p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('lap_ak_nota_trf', 'Transfer antar akun TIDAK dihitung dalam uang masuk/keluar.'))}</p>`;
}
function renderKategoriBiayaListBos(){
  let el = document.getElementById('listKategoriBiayaBos');
  if(!el) return;
  el.innerHTML = biayaKategoriBosRows.map(k => {
    let badge = k.is_bawaan
      ? `<span class="tag" style="font-size:10px">${esc(TT('biaya_kat_bawaan', 'Bawaan'))}</span>`
      : `<span class="tag" style="font-size:10px;background:#eef2ff;color:#3730a3">${esc(TT('biaya_kat_custom', 'Tambahan'))}</span>`;
    return `<div class="list-item" style="justify-content:space-between;align-items:center;padding:6px 10px"><span>${esc(_labelKategoriBiaya(k.kode, k.nama))}</span>${badge}</div>`;
  }).join('');
}
async function muatKeuanganBos(){
  if(!KODE) return;
  let range = _getActiveKeuRange();
  try{
    let [katRes, bRes, lrRes, akRes] = await Promise.all([
      apiPost('/api/biaya/kategori-list', { kode_warung: KODE }),
      apiPost('/api/biaya/list', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
      apiPost('/api/laporan/laba-rugi', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
      apiPost('/api/laporan/arus-kas', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
    ]);
    biayaKategoriBosRows = Array.isArray(katRes && katRes.rows) ? katRes.rows : [];
    biayaBosRows = Array.isArray(bRes && bRes.rows) ? bRes.rows : [];
    biayaSummaryBos = (bRes && bRes.summary) ? bRes.summary : null;
    laporanLabaRugiBos = (lrRes && lrRes.ok) ? lrRes : null;
    laporanArusKasBos = (akRes && akRes.ok) ? akRes : null;
    renderBiayaListBos();
    renderLaporanLabaRugiBos();
    renderLaporanArusKasBos();
    renderKategoriBiayaListBos();
    if(typeof hitungOmset === 'function') hitungOmset();
  }catch(e){
    let msg = esc(e && e.message ? e.message : TT('gagal', 'Gagal'));
    let elB = document.getElementById('listBiayaBos');
    if(elB) elB.innerHTML = '<p class="muted text-danger" style="margin:0">' + msg + '</p>';
  }
}
async function bukaModalBiaya(){
  let modal = document.getElementById('modalBiayaBos');
  if(!modal) return;
  if(!biayaKategoriBosRows.length || !akunUangBosRows.length){
    await Promise.all([
      (!biayaKategoriBosRows.length ? apiPost('/api/biaya/kategori-list', { kode_warung: KODE }).then(r => { biayaKategoriBosRows = Array.isArray(r && r.rows) ? r.rows : []; }).catch(() => {}) : Promise.resolve()),
      (!akunUangBosRows.length && typeof muatAkunUangBos === 'function' ? muatAkunUangBos().catch(() => {}) : Promise.resolve()),
    ]);
  }
  let tglEl = document.getElementById('biayaTanggalInput');
  let range = _getActiveKeuRange();
  if(tglEl) tglEl.value = range.sampai || (typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback());
  let katEl = document.getElementById('biayaKategoriSelect');
  if(katEl){
    katEl.innerHTML = biayaKategoriBosRows.filter(k => k.aktif).map(k => `<option value="${esc(k.kode)}">${esc(_labelKategoriBiaya(k.kode, k.nama))}</option>`).join('');
  }
  let akEl = document.getElementById('biayaAkunSelect');
  if(akEl){
    akEl.innerHTML = _buildAkunSelectHtml('', false);
  }
  setVal('biayaJumlahInput', '');
  setVal('biayaCatatanInput', '');
  document.getElementById('biayaModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalBiaya(){
  let modal = document.getElementById('modalBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBiayaTransaksi');
  let errEl = document.getElementById('biayaModalErr');
  let tanggal = document.getElementById('biayaTanggalInput').value;
  let kategori_kode = document.getElementById('biayaKategoriSelect').value;
  let akun_id = document.getElementById('biayaAkunSelect').value;
  let jumlahRaw = document.getElementById('biayaJumlahInput').value;
  let catatan = document.getElementById('biayaCatatanInput').value.trim();
  let jumlah = toAngka(jumlahRaw);
  if(!kategori_kode){ if(errEl) errEl.innerText = TT('biaya_err_kat', 'Pilih kategori biaya.'); return; }
  if(!akun_id){ if(errEl) errEl.innerText = TT('biaya_err_akun', 'Pilih akun sumber.'); return; }
  if(String(jumlahRaw).trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('biaya_err_jumlah', 'Jumlah biaya harus lebih dari 0.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/biaya/simpan', { kode_warung: KODE, tanggal, kategori_kode, akun_id, jumlah, catatan });
    tutupModalBiaya();
    await Promise.all([muatKeuanganBos(), muatAkunUangBos()]);
    tampilFeedbackBos('success', TT('biaya_simpan_ok', 'Biaya disimpan & mutasi keluar tercatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalKategoriBiaya(){
  let modal = document.getElementById('modalKategoriBiayaBos');
  if(!modal) return;
  setVal('biayaKatNamaInput', '');
  document.getElementById('biayaKatModalErr').innerText = '';
  renderKategoriBiayaListBos();
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalKategoriBiaya(){
  let modal = document.getElementById('modalKategoriBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKategoriBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanKategoriBiaya');
  let errEl = document.getElementById('biayaKatModalErr');
  let nama = document.getElementById('biayaKatNamaInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('biaya_err_kat', 'Pilih kategori biaya.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/biaya/kategori-save', { kode_warung: KODE, nama });
    setVal('biayaKatNamaInput', '');
    let katRes = await apiPost('/api/biaya/kategori-list', { kode_warung: KODE });
    biayaKategoriBosRows = Array.isArray(katRes && katRes.rows) ? katRes.rows : [];
    renderKategoriBiayaListBos();
    tampilFeedbackBos('success', TT('biaya_kat_simpan_ok', 'Kategori biaya ditambahkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalBiaya(biayaId){
  let modal = document.getElementById('modalBatalBiayaBos');
  if(!modal) return;
  setVal('batalBiayaId', biayaId);
  setVal('batalBiayaAlasanInput', '');
  document.getElementById('batalBiayaErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalBatalBiaya(){
  let modal = document.getElementById('modalBatalBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalBiaya');
  let errEl = document.getElementById('batalBiayaErr');
  let id = document.getElementById('batalBiayaId').value.trim();
  let alasan = document.getElementById('batalBiayaAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/biaya/batal', { kode_warung: KODE, id, alasan });
    tutupModalBatalBiaya();
    await Promise.all([muatKeuanganBos(), muatAkunUangBos()]);
    tampilFeedbackBos('success', TT('biaya_batal_ok', 'Biaya dan mutasi dibatalkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.gantiTabLaporanKeu = gantiTabLaporanKeu;
  window.muatKeuanganBos = muatKeuanganBos;
  window.bukaModalBiaya = bukaModalBiaya;
  window.tutupModalBiaya = tutupModalBiaya;
  window.simpanBiayaBos = simpanBiayaBos;
  window.bukaModalKategoriBiaya = bukaModalKategoriBiaya;
  window.tutupModalKategoriBiaya = tutupModalKategoriBiaya;
  window.simpanKategoriBiayaBos = simpanKategoriBiayaBos;
  window.bukaModalBatalBiaya = bukaModalBatalBiaya;
  window.tutupModalBatalBiaya = tutupModalBatalBiaya;
  window.konfirmBatalBiayaBos = konfirmBatalBiayaBos;
}

// ==========================================================
// KESIAPAN E-INVOICE & ADAPTER MYINVOIS (Paket C)
// ==========================================================
let einvoiceConfigBos = null;
let einvoiceReminderBos = null;
let einvoiceRekapBos = null;
let myinvoisConfigBos = null;
let myinvoisSubmissionsBos = [];

function _defaultBulanEinvoice(){
  try{
    let today = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
    return today.slice(0, 7);
  }catch(_){
    return todayYmdTzFallback().slice(0, 7);
  }
}

function _defaultTanggalEinvoice(){
  try{
    let today = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
    return { awal: today.slice(0, 7) + '-01', akhir: today };
  }catch(_){
    let iso = todayYmdTzFallback();
    return { awal: iso.slice(0, 7) + '-01', akhir: iso };
  }
}

function _isSafeHttpUrl(url){
  let s = String(url || '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(s);
}

function _myinvoisStatusByStruk(){
  let map = new Map();
  if(Array.isArray(myinvoisSubmissionsBos)){
    for(let i = 0; i < myinvoisSubmissionsBos.length; i++){
      let row = myinvoisSubmissionsBos[i];
      if(row && row.no_struk) map.set(String(row.no_struk), row);
    }
  }
  return map;
}

function _getEinvoiceNegaraBos(){
  let raw = (einvoiceConfigBos && einvoiceConfigBos.negara)
    || (myinvoisConfigBos && myinvoisConfigBos.negara)
    || (typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(KODE) : '')
    || (typeof NEGARA !== 'undefined' ? NEGARA : '');
  let up = String(raw || '').trim().toUpperCase();
  return (up === 'ID' || up === 'MY') ? up : '';
}

function _isEinvoiceMalaysia(){
  return _getEinvoiceNegaraBos() === 'MY';
}

function _setLblPh(lblId, inputId, lblKey, lblFb, phKey, phFb){
  let lbl = document.getElementById(lblId);
  if(lbl && lblKey) lbl.textContent = TT(lblKey, lblFb || '');
  let inp = inputId ? document.getElementById(inputId) : null;
  if(inp && phKey) inp.placeholder = TT(phKey, phFb || '');
}

function _removeOrClearEl(el){
  if(!el) return;
  if(typeof el.remove === 'function') el.remove();
  else {
    el.innerHTML = '';
    el.classList.add('hidden');
  }
}

function toggleEinvoiceFieldsByNegara(negara){
  let up = String(negara || _getEinvoiceNegaraBos() || '').trim().toUpperCase();
  let isId = up === 'ID';
  let isMy = up === 'MY';
  let myEl = document.getElementById('einvoiceFieldsMY');
  let idEl = document.getElementById('einvoiceFieldsID');
  let myApiEl = document.getElementById('einvoiceMyInvoisSection');
  let idOnlyEl = document.getElementById('einvoiceIdCsvOnlyNote');
  let subWrap = document.getElementById('myinvoisSubmissionsWrap');
  let rekapHint = document.getElementById('einvoiceRekapHint');
  let tplInfo = document.getElementById('einvoiceTplInfo');
  let cardSub = document.getElementById('einvoiceCardSub');
  let helpWrap = document.getElementById('einvoiceHelpLinkWrap');
  let info = (typeof window.getEinvoiceInfoWarung === 'function')
    ? window.getEinvoiceInfoWarung(KODE)
    : (isId
      ? { negara: 'ID', jenis: 'coretax', nama: 'Coretax', helpTitle: 'Panduan Coretax', helpUrl: 'https://coretaxdjp.pajak.go.id' }
      : (isMy ? { negara: 'MY', jenis: 'myinvois', nama: 'MyInvois', helpTitle: 'Panduan MyInvois', helpUrl: 'https://myinvois.hasil.gov.my' } : { negara: '', jenis: '', nama: 'e-Invoice', helpTitle: '', helpUrl: '' }));

  if(isId){
    _removeOrClearEl(myEl);
    _removeOrClearEl(myApiEl);
    _removeOrClearEl(subWrap);
    if(idEl) idEl.classList.remove('hidden');
    if(idOnlyEl){
      idOnlyEl.classList.remove('hidden');
      idOnlyEl.textContent = TT('einv_id_csv_only', 'Indonesia hanya mendukung ekspor CSV templat Coretax (tidak ada kirim API otomatis).');
    }
    _setLblPh('lblEinvIdNpwp', 'einvIdNpwp', 'einv_id_npwp', 'NPWP Kedai', 'einv_id_npwp_ph', 'Contoh: 01.234.567.8-012.000');
    _setLblPh('lblEinvIdPkp', null, 'einv_id_pkp', 'Status PKP (Pengusaha Kena Pajak)');
    if(cardSub) cardSub.textContent = 'Siap untuk e-Invoice manual (Coretax).';
    if(rekapHint) rekapHint.textContent = 'CSV siap diunggah manual ke Coretax atau diberikan ke akuntan.';
    if(tplInfo) tplInfo.textContent = 'Templat CSV resmi Coretax. Kolom tanpa data dibiarkan kosong.';
    if(helpWrap && info.helpUrl){
      helpWrap.classList.remove('hidden');
      helpWrap.innerHTML = `<a href="${escAttr(info.helpUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(info.helpTitle || ('Panduan ' + info.nama))}</a>`;
    }
  } else if(isMy){
    _removeOrClearEl(idEl);
    _removeOrClearEl(idOnlyEl);
    if(myEl) myEl.classList.remove('hidden');
    if(myApiEl) myApiEl.classList.remove('hidden');
    if(subWrap) subWrap.classList.remove('hidden');
    _setLblPh('lblEinvMyTin', 'einvMyTin', 'einv_my_tin', 'TIN Kedai (LHDN)', 'einv_my_tin_ph', 'Contoh: C12345678900');
    _setLblPh('lblEinvMySsm', 'einvMySsm', 'einv_my_ssm', 'No. SSM / BRN', 'einv_my_ssm_ph', 'Contoh: 202001012345');
    _setLblPh('lblEinvMySst', 'einvMySst', 'einv_my_sst', 'No. SST', 'einv_my_sst_ph', 'Contoh: W10-2401-32000001 (opsional)');
    _setLblPh('lblEinvMyMsic', 'einvMyMsic', 'einv_my_msic', 'Kode MSIC', 'einv_my_msic_ph', 'Contoh: 56101 (opsional)');
    _setLblPh('lblEinvMyBidang', 'einvMyBidang', 'einv_my_bidang', 'Keterangan Usaha', 'einv_my_bidang_ph', 'Contoh: Restoran dan kafe (opsional)');
    _setLblPh('lblEinvMyAlamat', 'einvMyAlamat', 'einv_my_alamat', 'Alamat Toko', 'einv_my_alamat_ph', 'Alamat lengkap kedai untuk CSV (opsional)');
    let subTitle = document.getElementById('einvoiceSubmissionsTitle');
    if(subTitle) subTitle.textContent = TT('einv_myinvois_log_judul', 'Riwayat Pengiriman MyInvois');
    let apiHeading = document.getElementById('einvoiceApiHeading');
    if(apiHeading) apiHeading.textContent = TT('einv_myinvois_judul', 'API MyInvois (Malaysia)');
    let apiSub = document.getElementById('einvoiceApiSub');
    if(apiSub) apiSub.textContent = TT('einv_myinvois_sub', 'Kredensial disimpan terenkripsi dan tidak pernah ditampilkan kembali secara penuh.');
    _setLblPh('lblMyinvoisMode', null, 'einv_myinvois_mode', 'Mode Lingkungan');
    _setLblPh('lblMyinvoisTin', 'myinvoisTin', 'einv_my_tin', 'TIN Kedai (LHDN)', 'einv_my_tin_ph', 'Contoh: C12345678900');
    _setLblPh('lblMyinvoisClientId', 'myinvoisClientId', 'einv_myinvois_client_id', 'Client ID', 'einv_myinvois_client_id_ph', 'Masukkan Client ID MyInvois');
    _setLblPh('lblMyinvoisClientSecret', 'myinvoisClientSecret', 'einv_myinvois_client_secret', 'Client Secret', 'einv_myinvois_client_secret_ph', 'Masukkan Client Secret MyInvois');
    let btnMy = document.getElementById('btnSimpanMyInvois');
    if(btnMy) btnMy.textContent = TT('einv_myinvois_simpan_btn', 'Simpan Kredensial MyInvois');
    let sigNote = document.getElementById('myinvoisSigNote');
    if(sigNote && !sigNote.textContent.trim()){
      sigNote.textContent = TT('einv_myinvois_sig_note', 'Catatan v1.1: Tanda tangan digital dokumen X.509 (.p12/.pfx dari CA berlisensi Malaysia) belum tersedia di server ini. Pengiriman memakai struktur UBL 2.1 v1.0 tanpa tanda tangan palsu.');
    }
    if(cardSub) cardSub.textContent = 'Siap untuk e-Invoice manual (MyInvois).';
    if(rekapHint) rekapHint.textContent = 'CSV siap diunggah manual ke MyInvois atau diberikan ke akuntan.';
    if(tplInfo) tplInfo.textContent = 'Templat CSV resmi MyInvois. Kolom tanpa data dibiarkan kosong.';
    if(helpWrap && info.helpUrl){
      helpWrap.classList.remove('hidden');
      helpWrap.innerHTML = `<a href="${escAttr(info.helpUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(info.helpTitle || ('Panduan ' + info.nama))}</a>`;
    }
  } else {
    if(myEl) myEl.classList.add('hidden');
    if(idEl) idEl.classList.add('hidden');
    if(myApiEl) myApiEl.classList.add('hidden');
    if(idOnlyEl) idOnlyEl.classList.add('hidden');
    if(subWrap) subWrap.classList.add('hidden');
    if(helpWrap) helpWrap.classList.add('hidden');
  }
}

async function muatEinvoiceConfigBos(){
  if(!KODE) return null;
  try{
    let res = await apiPost('/api/einvoice/config-get', { kode_warung: KODE });
    if(res && res.ok){
      einvoiceConfigBos = res;
      toggleEinvoiceFieldsByNegara(res.negara);
      let pi = res.pajak_identitas || { my: {}, id: {} };
      let elMyTin = document.getElementById('einvMyTin'); if(elMyTin) elMyTin.value = (pi.my && pi.my.tin) || '';
      let elMySsm = document.getElementById('einvMySsm'); if(elMySsm) elMySsm.value = (pi.my && pi.my.ssm_brn) || '';
      let elMySst = document.getElementById('einvMySst'); if(elMySst) elMySst.value = (pi.my && pi.my.sst_no) || '';
      let elMyMsic = document.getElementById('einvMyMsic'); if(elMyMsic) elMyMsic.value = (pi.my && pi.my.msic_code) || '';
      let elMyBidang = document.getElementById('einvMyBidang'); if(elMyBidang) elMyBidang.value = (pi.my && pi.my.business_activity_desc) || '';
      let elMyAlamat = document.getElementById('einvMyAlamat'); if(elMyAlamat) elMyAlamat.value = (pi.my && pi.my.alamat) || '';
      let elIdNpwp = document.getElementById('einvIdNpwp'); if(elIdNpwp) elIdNpwp.value = (pi.id && pi.id.npwp) || '';
      let elIdPkp = document.getElementById('einvIdPkp'); if(elIdPkp) elIdPkp.value = (pi.id && pi.id.pkp) ? '1' : '0';
      let warnEl = document.getElementById('einvoiceTaxIdWarning');
      if(warnEl){
        let tw = res.tax_id_warning;
        if(tw && tw.message){
          warnEl.textContent = TT('einv_warn_format_lama', 'Peringatan format lama') + ': ' + tw.message + (tw.value ? (' (' + tw.value + ')') : '');
          warnEl.classList.remove('hidden');
        }else{
          warnEl.textContent = '';
          warnEl.classList.add('hidden');
        }
      }
      let infoEl = document.getElementById('einvoicePajakInfo');
      if(infoEl){
        if(res.negara === 'ID'){
          infoEl.textContent = (pi.id && pi.id.npwp ? ('NPWP: ' + pi.id.npwp + ' • ') : '') + ((pi.id && pi.id.pkp) ? TT('einv_pkp_ya', 'PKP') : TT('einv_pkp_tidak', 'Bukan PKP'));
        }else{
          let parts = [];
          if(pi.my && pi.my.tin) parts.push('TIN: ' + pi.my.tin);
          if(pi.my && pi.my.ssm_brn) parts.push('SSM/BRN: ' + pi.my.ssm_brn);
          if(pi.my && pi.my.sst_no) parts.push('SST: ' + pi.my.sst_no);
          if(pi.my && pi.my.msic_code) parts.push('MSIC: ' + pi.my.msic_code);
          infoEl.textContent = parts.length ? parts.join(' • ') : '-';
        }
      }
      return res;
    }
  }catch(e){
    let infoEl = document.getElementById('einvoicePajakInfo');
    if(infoEl) infoEl.textContent = (e && e.message) || TT('gagal', 'Gagal');
  }
  return null;
}

async function simpanEinvoicePajakBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanEinvoicePajak');
  let neg = _getEinvoiceNegaraBos();
  let payload = { kode_warung: KODE };
  if(neg === 'ID'){
    payload.jenis = 'coretax';
    payload.id = {
      npwp: ((document.getElementById('einvIdNpwp') || {}).value || '').trim(),
      pkp: ((document.getElementById('einvIdPkp') || {}).value || '0') === '1',
    };
  } else {
    payload.jenis = 'myinvois';
    payload.my = {
      tin: ((document.getElementById('einvMyTin') || {}).value || '').trim(),
      ssm_brn: ((document.getElementById('einvMySsm') || {}).value || '').trim(),
      sst_no: ((document.getElementById('einvMySst') || {}).value || '').trim(),
      msic_code: ((document.getElementById('einvMyMsic') || {}).value || '').trim(),
      business_activity_desc: ((document.getElementById('einvMyBidang') || {}).value || '').trim(),
      alamat: ((document.getElementById('einvMyAlamat') || {}).value || '').trim(),
    };
  }
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/einvoice/config-save', payload);
    if(!res || !res.ok) throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    await muatEinvoiceConfigBos();
    tampilFeedbackBos('success', TT('einv_simpan_ok', 'Data pajak kedai disimpan.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

async function muatMyInvoisConfigBos(){
  if(!KODE || !_isEinvoiceMalaysia()) return null;
  try{
    let res = await apiPost('/api/einvoice/myinvois-config-get', { kode_warung: KODE });
    if(res && res.ok){
      myinvoisConfigBos = res;
      toggleEinvoiceFieldsByNegara(res.negara);
      let cfg = res.config || {};
      let modeEl = document.getElementById('myinvoisMode');
      if(modeEl) modeEl.value = cfg.mode === 'production' ? 'production' : 'sandbox';
      let tinEl = document.getElementById('myinvoisTin');
      if(tinEl) tinEl.value = cfg.tin || '';
      let cidEl = document.getElementById('myinvoisClientId');
      if(cidEl) cidEl.value = '';
      let secEl = document.getElementById('myinvoisClientSecret');
      if(secEl) secEl.value = '';
      let cidHint = document.getElementById('myinvoisClientIdHint');
      if(cidHint) cidHint.textContent = cfg.has_client_id ? TT('einv_myinvois_tersimpan', 'Sudah tersimpan — kosongkan jika tidak diubah.') : TT('einv_myinvois_belum_simpan', 'Belum tersimpan.');
      let secHint = document.getElementById('myinvoisClientSecretHint');
      if(secHint) secHint.textContent = cfg.has_client_secret ? TT('einv_myinvois_tersimpan', 'Sudah tersimpan — kosongkan jika tidak diubah.') : TT('einv_myinvois_belum_simpan', 'Belum tersimpan.');
      let warnEl = document.getElementById('myinvoisTinWarning');
      if(warnEl){
        if(cfg.tin_warning){
          warnEl.textContent = TT('einv_warn_format_lama', 'Peringatan format lama') + ': ' + cfg.tin_warning;
          warnEl.classList.remove('hidden');
        }else{
          warnEl.textContent = '';
          warnEl.classList.add('hidden');
        }
      }
      let infoEl = document.getElementById('myinvoisConfigInfo');
      if(infoEl){
        let modeLbl = cfg.mode === 'production' ? 'Production' : 'Sandbox';
        let statusLbl = cfg.terkonfigurasi ? TT('einv_myinvois_siap', 'Siap digunakan') : TT('einv_myinvois_belum_lengkap', 'Belum lengkap');
        infoEl.textContent = modeLbl + ' • ' + statusLbl + (cfg.tin ? (' • TIN: ' + cfg.tin) : '');
      }
      let sigEl = document.getElementById('myinvoisSigNote');
      if(sigEl && cfg.signature_note){
        sigEl.textContent = cfg.signature_note;
      }
      return res;
    }
  }catch(e){
    let infoEl = document.getElementById('myinvoisConfigInfo');
    if(infoEl) infoEl.textContent = (e && e.message) || TT('gagal', 'Gagal');
  }
  return null;
}

async function simpanMyInvoisConfigBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanMyInvois');
  let mode = ((document.getElementById('myinvoisMode') || {}).value || 'sandbox').trim();
  let tin = ((document.getElementById('myinvoisTin') || {}).value || '').trim();
  let clientId = ((document.getElementById('myinvoisClientId') || {}).value || '').trim();
  let clientSecret = ((document.getElementById('myinvoisClientSecret') || {}).value || '').trim();
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    let payload = { kode_warung: KODE, mode, tin };
    if(clientId) payload.client_id = clientId;
    if(clientSecret) payload.client_secret = clientSecret;
    let res = await apiPost('/api/einvoice/myinvois-config-save', payload);
    if(!res || !res.ok) throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    await muatMyInvoisConfigBos();
    tampilFeedbackBos('success', TT('einv_myinvois_simpan_ok', 'Kredensial MyInvois disimpan.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

function renderMyInvoisSubmissionsBos(rows){
  let box = document.getElementById('myinvoisSubmissionsList');
  if(!box) return;
  if(!Array.isArray(rows) || !rows.length){
    box.innerHTML = `<p class="muted" style="margin:4px 0;font-size:12px">${esc(TT('einv_myinvois_log_kosong', 'Belum ada pengiriman MyInvois.'))}</p>`;
    return;
  }
  box.innerHTML = rows.map(s => {
    let st = String(s.status || '');
    let stLbl = TT('einv_myinvois_st_' + st, st || '-');
    let bg = st === 'valid' ? '#dcfce7' : (st === 'submitted' ? '#e0f2fe' : (st === 'failed' ? '#fee2e2' : '#f1f5f9'));
    let fg = st === 'valid' ? '#166534' : (st === 'submitted' ? '#075985' : (st === 'failed' ? '#991b1b' : '#475569'));
    let linkHtml = _isSafeHttpUrl(s.validation_url)
      ? ` <a href="${escAttr(s.validation_url)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;text-decoration:underline">${esc(TT('einv_myinvois_lihat_validasi', 'Tautan Validasi'))}</a>`
      : '';
    let uuidLine = s.uuid ? `<div class="muted num" style="font-size:11px">UUID: ${esc(s.uuid)}${s.submission_uid ? (' • UID: ' + esc(s.submission_uid)) : ''}${linkHtml}</div>` : '';
    let errLine = (st === 'failed' && s.error_message) ? `<div style="font-size:11px;color:#b91c1c;margin-top:2px">${esc(s.error_message)}</div>` : '';
    let retryBtn = st === 'failed'
      ? `<button type="button" class="btn-ghost no-print" style="min-height:26px;padding:2px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(s.no_struk || '')))}, this)">${esc(TT('einv_myinvois_kirim_ulang_btn', 'Kirim Ulang'))}</button>`
      : '';
    return `<div class="list-item" style="justify-content:space-between;align-items:flex-start;padding:6px 8px;gap:8px">
      <div style="min-width:0">
        <div><b class="num">${esc(s.no_struk || '-')}</b> <span class="tag" style="font-size:10px;background:${bg};color:${fg}">${esc(stLbl)}</span> <span class="muted" style="font-size:10.5px">${esc(s.mode || 'sandbox')}</span></div>
        ${uuidLine}
        ${errLine}
      </div>
      <div style="flex-shrink:0">${retryBtn}</div>
    </div>`;
  }).join('');
}

async function muatMyInvoisSubmissionsBos(){
  if(!KODE || !_isEinvoiceMalaysia()) return [];
  try{
    let res = await apiPost('/api/einvoice/myinvois-submissions', { kode_warung: KODE, limit: 50 });
    if(res && res.ok && Array.isArray(res.rows)){
      myinvoisSubmissionsBos = res.rows;
      renderMyInvoisSubmissionsBos(res.rows);
      if(einvoiceRekapBos && einvoiceRekapBos.ok) renderEinvoiceRekapBos(einvoiceRekapBos);
      return res.rows;
    }
  }catch(_){}
  return [];
}

async function kirimMyInvoisBos(noStruk, btnEl){
  let cleanStruk = String(noStruk || '').trim();
  if(!KODE || !cleanStruk) return;
  if(btnEl) setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/myinvois-send', { kode_warung: KODE, no_struk: cleanStruk });
    await muatMyInvoisSubmissionsBos();
    if(!res || !res.ok){
      throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    }
    tampilFeedbackBos('success', TT('einv_myinvois_kirim_ok', 'Dokumen berhasil dikirim ke MyInvois.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btnEl);
  }finally{
    if(btnEl) setBtnBusy(btnEl, false);
  }
}

async function muatEinvoiceReminderBos(){
  let banner = document.getElementById('bannerEinvoiceReminder');
  if(!KODE || !banner) return null;
  try{
    let res = await apiPost('/api/einvoice/reminder', { kode_warung: KODE });
    einvoiceReminderBos = res;
    if(res && res.ok && res.show){
      let txt = document.getElementById('bannerEinvoiceReminderText');
      if(txt){
        let tpl = TT('einv_ingat_desc', 'Rekap e-Invoice bulan lalu ({bulan}) belum diunduh. Silakan unduh CSV sebelum tanggal 7.');
        txt.textContent = tpl.replace('{bulan}', res.bulan_lalu || '-');
      }
      banner.classList.remove('hidden');
    }else{
      banner.classList.add('hidden');
    }
    return res;
  }catch(_){
    banner.classList.add('hidden');
    return null;
  }
}

function _renderEinvoiceReceiptListHtml(items, emptyText, isSeparated){
  if(!Array.isArray(items) || !items.length){
    return `<p class="muted" style="margin:4px 0;font-size:12.5px">${esc(emptyText)}</p>`;
  }
  let isMy = _isEinvoiceMalaysia();
  let subMap = isMy ? _myinvoisStatusByStruk() : new Map();
  return items.map(r => {
    let badges = '';
    if(isSeparated){
      if(isMy && r.einvoice_wajib){
        badges += ` <span class="tag" style="font-size:10px;background:#fef2f2;color:#b91c1c">${esc(TT('einv_rekap_alasan_wajib', 'Wajib > RM10.000'))}</span>`;
      }
      if(r.einvoice_minta){
        badges += ` <span class="tag" style="font-size:10px;background:#eef2ff;color:#3730a3">${esc(TT('einv_rekap_alasan_minta', 'Diminta'))}</span>`;
      }
    }
    let myinvoisHtml = '';
    if(isMy && r.no_struk && !r.is_legacy_no_struk){
      let sub = subMap.get(String(r.no_struk));
      if(sub){
        let st = String(sub.status || '');
        let stLbl = TT('einv_myinvois_st_' + st, st);
        let bg = st === 'valid' ? '#dcfce7' : (st === 'submitted' ? '#e0f2fe' : (st === 'failed' ? '#fee2e2' : '#f1f5f9'));
        let fg = st === 'valid' ? '#166534' : (st === 'submitted' ? '#075985' : (st === 'failed' ? '#991b1b' : '#475569'));
        badges += ` <span class="tag" style="font-size:10px;background:${bg};color:${fg}">${esc(stLbl)}</span>`;
        if(st === 'failed'){
          let errPart = sub.error_message ? `<span style="color:#b91c1c;font-size:11px"> • ${esc(sub.error_message)}</span>` : '';
          myinvoisHtml = `<div style="margin-top:3px"><button type="button" class="btn-ghost no-print" style="min-height:24px;padding:1px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(r.no_struk)))}, this)">${esc(TT('einv_myinvois_kirim_ulang_btn', 'Kirim Ulang'))}</button>${errPart}</div>`;
        }else if(sub.uuid){
          let linkPart = _isSafeHttpUrl(sub.validation_url)
            ? ` • <a href="${escAttr(sub.validation_url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(TT('einv_myinvois_lihat_validasi', 'Tautan Validasi'))}</a>`
            : '';
          myinvoisHtml = `<div class="muted num" style="font-size:10.5px;margin-top:2px">UUID: ${esc(sub.uuid)}${linkPart}</div>`;
        }
      }else{
        myinvoisHtml = `<div style="margin-top:3px"><button type="button" class="btn-ghost no-print" style="min-height:24px;padding:1px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(r.no_struk)))}, this)">${esc(TT('einv_myinvois_kirim_btn', 'Kirim MyInvois'))}</button></div>`;
      }
    }
    let pembeliLine = '';
    if(r.pembeli && (r.pembeli.nama || r.pembeli.tax_id || r.pembeli.hp)){
      let pParts = [];
      if(r.pembeli.nama) pParts.push(r.pembeli.nama);
      if(r.pembeli.tax_id) pParts.push(r.pembeli.tax_id);
      if(r.pembeli.hp) pParts.push(r.pembeli.hp);
      if(r.pembeli.alamat) pParts.push(r.pembeli.alamat);
      pembeliLine = `<div class="muted" style="font-size:11.5px;margin-top:2px">${esc(pParts.join(' • '))}</div>`;
    }
    let pajakTxt = r.pajak_sen > 0 ? (` • ${esc(r.pajak_label || 'Pajak')} ${esc(FM(r.pajak))}`) : '';
    return `<div class="list-item" style="justify-content:space-between;align-items:flex-start;padding:6px 8px;gap:8px">
      <div style="min-width:0">
        <div><b class="num">${esc(r.no_struk)}</b> <span class="muted" style="font-size:11.5px">${esc(r.tanggal)}</span>${badges}</div>
        ${pembeliLine}
        ${myinvoisHtml}
      </div>
      <div style="text-align:right;white-space:nowrap">
        <b class="num">${esc(FM(r.total))}</b>
        <div class="muted num" style="font-size:11px">${esc(r.bayar || '-')}${pajakTxt}</div>
      </div>
    </div>`;
  }).join('');
}

function renderEinvoiceRekapBos(data){
  let body = document.getElementById('einvoiceRekapBody');
  let stEl = document.getElementById('einvoiceRekapStatus');
  if(!body) return;
  if(!data || !data.ok){
    body.innerHTML = `<p class="muted" style="margin:0">${esc(TT('einv_rekap_kosong', 'Belum ada struk selesai pada bulan ini.'))}</p>`;
    return;
  }
  if(stEl){
    if(data.downloaded_at){
      stEl.textContent = TT('einv_rekap_sudah_dl', 'CSV diunduh pada') + ' ' + formatWaktuRiwayatStok(data.downloaded_at);
    }else{
      stEl.textContent = TT('einv_rekap_belum_dl', 'CSV bulan ini belum diunduh.');
    }
  }
  let con = data.consolidated || { jumlah_struk: 0, total_penjualan: 0, total_pajak: 0, items: [] };
  let ind = data.individual || { jumlah_struk: 0, total_penjualan: 0, total_pajak: 0, items: [] };
  body.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px">
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_total_jual', 'Total Penjualan'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_penjualan))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_total_pajak', 'Total Pajak'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_pajak))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_jml_struk', 'Jml Struk'))}</small><div class="num" style="font-weight:800">${esc(String(data.jumlah_struk || 0))}</div></div>
    </div>
    <div style="margin-top:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
        <b style="font-size:13px">${esc(TT('einv_rekap_terpisah', 'Permintaan / Wajib e-Invoice (Terpisah)'))}</b>
        <span class="tag num" style="font-size:11px">${esc(String(ind.jumlah_struk || 0))} • ${esc(FM(ind.total_penjualan || 0))}</span>
      </div>
      <div>${_renderEinvoiceReceiptListHtml(ind.items, TT('einv_rekap_terpisah_kosong', 'Tidak ada permintaan atau transaksi wajib e-Invoice pada bulan ini.'), true)}</div>
    </div>
    <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line-soft)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
        <b style="font-size:13px">${esc(TT('einv_rekap_gabungan', 'Rekap Gabungan'))}</b>
        <span class="tag num" style="font-size:11px">${esc(String(con.jumlah_struk || 0))} • ${esc(FM(con.total_penjualan || 0))}</span>
      </div>
      <div>${_renderEinvoiceReceiptListHtml(con.items, TT('einv_rekap_gabungan_kosong', 'Tidak ada struk gabungan pada bulan ini.'), false)}</div>
    </div>
  `;
}

async function muatEinvoiceRekapBos(bulanArg){
  if(!KODE) return null;
  let inp = document.getElementById('einvoiceBulanInput');
  let bulan = (bulanArg && /^\d{4}-\d{2}$/.test(bulanArg)) ? bulanArg : ((inp && inp.value) || _defaultBulanEinvoice());
  if(inp && !inp.value) inp.value = bulan;
  try{
    let res = await apiPost('/api/einvoice/rekap', { kode_warung: KODE, bulan });
    einvoiceRekapBos = res;
    renderEinvoiceRekapBos(res);
    return res;
  }catch(e){
    let body = document.getElementById('einvoiceRekapBody');
    if(body) body.innerHTML = `<p class="muted text-danger" style="margin:0">${esc((e && e.message) || TT('gagal', 'Gagal'))}</p>`;
    return null;
  }
}

async function unduhEinvoiceCsvBos(bulanArg, btnEl){
  let btn = resolveActionBtn(btnEl, 'btnEinvoiceCsv');
  let inp = document.getElementById('einvoiceBulanInput');
  let bulan = (bulanArg && /^\d{4}-\d{2}$/.test(bulanArg)) ? bulanArg : ((inp && inp.value) || _defaultBulanEinvoice());
  if(btn) setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/rekap-csv', { kode_warung: KODE, bulan });
    if(!res || !res.ok || typeof res.csv !== 'string') throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    let blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = res.filename || ('einvoice-' + bulan + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
    await Promise.all([muatEinvoiceRekapBos(bulan), muatEinvoiceReminderBos()]);
    tampilFeedbackBos('success', TT('einv_rekap_csv_ok', 'CSV rekap e-Invoice berhasil diunduh.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    if(btn) setBtnBusy(btn, false);
  }
}

async function unduhEinvoiceTemplateCsvBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnEinvoiceTplCsv');
  let def = _defaultTanggalEinvoice();
  let inpAwal = document.getElementById('einvoiceTglAwal');
  let inpAkhir = document.getElementById('einvoiceTglAkhir');
  let tglAwal = ((inpAwal && inpAwal.value) || def.awal).trim();
  let tglAkhir = ((inpAkhir && inpAkhir.value) || def.akhir).trim();
  if(inpAwal && !inpAwal.value) inpAwal.value = tglAwal;
  if(inpAkhir && !inpAkhir.value) inpAkhir.value = tglAkhir;
  if(btn) setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/export-template-csv', { kode_warung: KODE, tanggal_awal: tglAwal, tanggal_akhir: tglAkhir });
    if(!res || !res.ok || typeof res.csv !== 'string') throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    let blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = res.filename || ('einvoice-' + (res.template || 'official') + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
    tampilFeedbackBos('success', TT('einv_tpl_csv_ok', 'CSV templat resmi berhasil diunduh.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    if(btn) setBtnBusy(btn, false);
  }
}

async function unduhEinvoiceBulanLaluDariBanner(btnEl){
  let bl = einvoiceReminderBos && einvoiceReminderBos.bulan_lalu;
  if(!bl) return;
  let inp = document.getElementById('einvoiceBulanInput');
  if(inp) inp.value = bl;
  await unduhEinvoiceCsvBos(bl, btnEl);
}

async function muatEinvoiceBos(){
  let def = _defaultTanggalEinvoice();
  let inpAwal = document.getElementById('einvoiceTglAwal');
  let inpAkhir = document.getElementById('einvoiceTglAkhir');
  if(inpAwal && !inpAwal.value) inpAwal.value = def.awal;
  if(inpAkhir && !inpAkhir.value) inpAkhir.value = def.akhir;
  let initialNeg = _getEinvoiceNegaraBos();
  if(initialNeg) toggleEinvoiceFieldsByNegara(initialNeg);
  await Promise.all([
    muatEinvoiceConfigBos(),
    muatEinvoiceReminderBos(),
    muatEinvoiceRekapBos(),
  ]);
  if(_isEinvoiceMalaysia()){
    await Promise.all([muatMyInvoisConfigBos(), muatMyInvoisSubmissionsBos()]);
  }
}

if(typeof window !== 'undefined'){
  window.toggleEinvoiceFieldsByNegara = toggleEinvoiceFieldsByNegara;
  window.muatEinvoiceConfigBos = muatEinvoiceConfigBos;
  window.simpanEinvoicePajakBos = simpanEinvoicePajakBos;
  window.muatMyInvoisConfigBos = muatMyInvoisConfigBos;
  window.simpanMyInvoisConfigBos = simpanMyInvoisConfigBos;
  window.muatMyInvoisSubmissionsBos = muatMyInvoisSubmissionsBos;
  window.kirimMyInvoisBos = kirimMyInvoisBos;
  window.muatEinvoiceReminderBos = muatEinvoiceReminderBos;
  window.muatEinvoiceRekapBos = muatEinvoiceRekapBos;
  window.unduhEinvoiceCsvBos = unduhEinvoiceCsvBos;
  window.unduhEinvoiceTemplateCsvBos = unduhEinvoiceTemplateCsvBos;
  window.unduhEinvoiceBulanLaluDariBanner = unduhEinvoiceBulanLaluDariBanner;
  window.muatEinvoiceBos = muatEinvoiceBos;
}

// =========================================================
// SALURAN PENJUALAN MANUAL (GrabFood / foodpanda / ShopeeFood / GoFood / WhatsApp)
// =========================================================
let saluranConfigBos = null;
let saluranRekapModeBos = 'harian';

function renderSaluranConfigBos(channels){
  let box = document.getElementById('saluranConfigList');
  if(!box) return;
  if(!Array.isArray(channels) || !channels.length){
    box.innerHTML = `<p class="muted" style="margin:0">${esc(TT('sal_tidak_ada_aktif', 'Tidak ada saluran aktif saat ini.'))}</p>`;
    return;
  }
  box.innerHTML = channels.map(ch => {
    let isCustom = Boolean(ch.is_custom || String(ch.kode || '').startsWith('c_'));
    let headerLeft = isCustom
      ? `<div style="flex:1;min-width:140px;display:flex;align-items:center;gap:6px">
           <input type="text" class="sal-cfg-nama" data-kode="${escAttr(ch.kode)}" maxlength="40" value="${escAttr(ch.nama || '')}" aria-label="${escAttr(TT('sal_custom_nama_lbl', 'Nama Saluran'))}" style="flex:1;padding:6px 8px;font-size:13.5px;font-weight:700">
           <span class="tag" style="font-size:10.5px">${esc(TT('sal_custom_tag', 'Custom'))}</span>
         </div>`
      : `<b style="font-size:14px">${esc(ch.nama)}</b>`;
    return `
      <div style="border:1px solid var(--line-soft);border-radius:10px;padding:10px" data-sal-kode="${escAttr(ch.kode)}" data-sal-custom="${isCustom ? '1' : '0'}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
          ${headerLeft}
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12.5px">
            <input type="checkbox" class="sal-cfg-aktif" data-kode="${escAttr(ch.kode)}" ${ch.aktif ? 'checked' : ''}>
            <span>${esc(ch.aktif ? TT('sal_aktif', 'Aktif') : TT('sal_nonaktif', 'Dimatikan'))}</span>
          </label>
        </div>
        <div class="row" style="gap:8px">
          <div>
            <label style="font-size:12px">${esc(TT('sal_komisen_lbl', 'Komisen (%)'))}</label>
            <input type="number" class="sal-cfg-komisen" data-kode="${escAttr(ch.kode)}" min="0" max="100" step="0.1" value="${escAttr(String(ch.komisen_persen || 0))}">
          </div>
          <div>
            <label style="font-size:12px">${esc(TT('sal_markup_lbl', 'Naik Harga (%)'))}</label>
            <input type="number" class="sal-cfg-markup" data-kode="${escAttr(ch.kode)}" min="0" max="500" step="0.1" value="${escAttr(String(ch.markup_persen || 0))}">
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function muatSaluranConfigBos(){
  if(!KODE || typeof apiPost !== 'function') return null;
  try{
    let res = await apiPost('/api/saluran/config-get', { kode_warung: KODE });
    if(!res || !res.ok) return null;
    saluranConfigBos = res;
    renderSaluranConfigBos(res.channels || []);
    return res;
  }catch(_){
    return null;
  }
}

async function tambahSaluranCustomBos(btnEl){
  let btn = btnEl || document.getElementById('btnTambahSaluranCustom');
  let info = document.getElementById('saluranConfigInfo');
  let namaEl = document.getElementById('saluranCustomNama');
  let komEl = document.getElementById('saluranCustomKomisen');
  let mkEl = document.getElementById('saluranCustomMarkup');
  if(!KODE) return;
  let nama = String((namaEl && namaEl.value) || '').trim();
  if(!nama){
    let msg = TT('sal_custom_nama_wajib', 'Nama saluran custom wajib diisi.');
    if(info) info.textContent = msg;
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
    return;
  }
  let kom = komEl ? Number(komEl.value || 0) : 0;
  let mk = mkEl ? Number(mkEl.value || 0) : 0;
  if(btn) btn.disabled = true;
  if(info) info.textContent = '';
  try{
    let res = await apiPost('/api/saluran/config-save', {
      kode_warung: KODE,
      add_custom: { nama, aktif: true, komisen_persen: kom, markup_persen: mk },
    });
    if(res && res.ok){
      saluranConfigBos = res;
      renderSaluranConfigBos(res.channels || []);
      if(namaEl) namaEl.value = '';
      if(komEl) komEl.value = '0';
      if(mkEl) mkEl.value = '0';
      let msg = TT('sal_custom_tambah_ok', 'Saluran custom berhasil ditambahkan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', msg);
    }else{
      let msg = (res && res.error) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
    }
  }catch(e){
    let msg = (e && e.message) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
    if(info) info.textContent = msg;
  }finally{
    if(btn) btn.disabled = false;
  }
}

async function simpanSaluranConfigBos(btnEl){
  let btn = btnEl || document.getElementById('btnSimpanSaluranBos');
  let info = document.getElementById('saluranConfigInfo');
  if(!KODE || !saluranConfigBos) return;
  let channels = (saluranConfigBos.channels || []).map(ch => {
    let chk = document.querySelector(`.sal-cfg-aktif[data-kode="${ch.kode}"]`);
    let kom = document.querySelector(`.sal-cfg-komisen[data-kode="${ch.kode}"]`);
    let mk = document.querySelector(`.sal-cfg-markup[data-kode="${ch.kode}"]`);
    let nm = document.querySelector(`.sal-cfg-nama[data-kode="${ch.kode}"]`);
    let isCustom = Boolean(ch.is_custom || String(ch.kode || '').startsWith('c_'));
    let item = {
      kode: ch.kode,
      is_custom: isCustom,
      aktif: chk ? chk.checked : !!ch.aktif,
      komisen_persen: kom ? Number(kom.value || 0) : Number(ch.komisen_persen || 0),
      markup_persen: mk ? Number(mk.value || 0) : Number(ch.markup_persen || 0),
    };
    if(isCustom) item.nama = nm ? String(nm.value || '').trim() : String(ch.nama || '');
    return item;
  });
  if(btn) btn.disabled = true;
  if(info) info.textContent = '';
  try{
    let res = await apiPost('/api/saluran/config-save', { kode_warung: KODE, channels });
    if(res && res.ok){
      saluranConfigBos = res;
      renderSaluranConfigBos(res.channels || []);
      let msg = TT('sal_simpan_ok', 'Pengaturan saluran penjualan berhasil disimpan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', msg);
    }else{
      let msg = (res && res.error) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
      if(info) info.textContent = msg;
    }
  }catch(e){
    if(info) info.textContent = (e && e.message) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
  }finally{
    if(btn) btn.disabled = false;
  }
}

function gantiModeRekapSaluranBos(mode){
  saluranRekapModeBos = mode === 'bulanan' ? 'bulanan' : 'harian';
  let btnH = document.getElementById('btnSalModeHarian');
  let btnB = document.getElementById('btnSalModeBulanan');
  let inpT = document.getElementById('saluranTanggalInput');
  let inpB = document.getElementById('saluranBulanInput');
  if(btnH) btnH.classList.toggle('is-active', saluranRekapModeBos === 'harian');
  if(btnB) btnB.classList.toggle('is-active', saluranRekapModeBos === 'bulanan');
  if(inpT) inpT.classList.toggle('hidden', saluranRekapModeBos !== 'harian');
  if(inpB) inpB.classList.toggle('hidden', saluranRekapModeBos !== 'bulanan');
  muatSaluranRekapBos();
}

function renderSaluranRekapBos(data){
  let body = document.getElementById('saluranRekapBody');
  if(!body) return;
  if(!data || !data.ok){
    body.innerHTML = `<p class="muted" style="margin:0">${esc(TT('sal_rekap_kosong', 'Belum ada order saluran pada periode ini.'))}</p>`;
    return;
  }
  let list = Array.isArray(data.saluran) ? data.saluran : [];
  let summary = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px">
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_kotor', 'Total Kotor'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_kotor !== undefined ? data.total_kotor : (data.total_penjualan || 0)))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_komisen', 'Total Komisen'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_komisen || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_promo', 'Promo'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_promo || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_ongkir', 'Ongkir'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_ongkir || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_diskaun', 'Diskaun'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_diskaun || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_bersih', 'Bersih Diterima'))}</small><div class="num text-success" style="font-weight:800">${esc(FM(data.total_uang_bersih || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_pajak', 'Pajak (Sekali)'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_pajak || 0))}</div></div>
    </div>
  `;
  let cards = list.map(ch => `
    <div style="border:1px solid var(--line-soft);border-radius:10px;padding:10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
        <b style="font-size:14px">${esc(ch.nama)}</b>
        <span class="tag num" style="font-size:11px">${esc(String(ch.jumlah_order || 0))} ${esc(TT('sal_rekap_jml_order', 'Jml Order'))}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:6px;font-size:12.5px">
        <div><span class="muted">${esc(TT('sal_rekap_kotor', 'Total Kotor'))}:</span> <b class="num">${esc(FM(ch.total_kotor !== undefined ? ch.total_kotor : (ch.total_penjualan || 0)))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_komisen', 'Total Komisen'))}:</span> <b class="num text-danger">${esc(FM(ch.total_komisen || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_promo', 'Promo'))}:</span> <b class="num text-danger">${esc(FM(ch.total_promo || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_ongkir', 'Ongkir'))}:</span> <b class="num">${esc(FM(ch.total_ongkir || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_diskaun', 'Diskaun'))}:</span> <b class="num text-danger">${esc(FM(ch.total_diskaun || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_bersih', 'Bersih Diterima'))}:</span> <b class="num text-success">${esc(FM(ch.uang_bersih || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_pajak', 'Pajak (Sekali)'))}:</span> <b class="num">${esc(FM(ch.total_pajak || 0))}</b></div>
      </div>
    </div>
  `).join('');
  body.innerHTML = summary + (cards || `<p class="muted" style="margin:0">${esc(TT('sal_rekap_kosong', 'Belum ada order saluran pada periode ini.'))}</p>`);
}

async function muatSaluranRekapBos(){
  if(!KODE || typeof apiPost !== 'function') return null;
  let inpT = document.getElementById('saluranTanggalInput');
  let inpB = document.getElementById('saluranBulanInput');
  let todayStr = new Date().toLocaleDateString('en-CA', { timeZone: tzWarung() });
  if(inpT && !inpT.value) inpT.value = todayStr;
  if(inpB && !inpB.value) inpB.value = todayStr.slice(0, 7);
  let payload = { kode_warung: KODE, mode: saluranRekapModeBos };
  if(saluranRekapModeBos === 'bulanan') payload.bulan = inpB ? inpB.value : todayStr.slice(0, 7);
  else payload.tanggal = inpT ? inpT.value : todayStr;
  try{
    let res = await apiPost('/api/saluran/rekap', payload);
    renderSaluranRekapBos(res);
    return res;
  }catch(_){
    renderSaluranRekapBos(null);
    return null;
  }
}

async function muatSaluranBos(){
  await Promise.all([
    muatSaluranConfigBos(),
    muatSaluranRekapBos(),
  ]);
}

if(typeof window !== 'undefined'){
  window.muatSaluranConfigBos = muatSaluranConfigBos;
  window.tambahSaluranCustomBos = tambahSaluranCustomBos;
  window.simpanSaluranConfigBos = simpanSaluranConfigBos;
  window.gantiModeRekapSaluranBos = gantiModeRekapSaluranBos;
  window.muatSaluranRekapBos = muatSaluranRekapBos;
  window.muatSaluranBos = muatSaluranBos;
  window.__kmPageBusy = function(){
    return { busy: false };
  };
}
