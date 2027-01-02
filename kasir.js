window.KM_PAGE_ROLE = 'kasir';
function getShopToken(){
  try{
    if(window.kmGetShopToken) return window.kmGetShopToken(KODE, 'kasir');
    return localStorage.getItem('km_token_kasir_' + KODE) || '';
  }catch(_){ return ''; }
}
async function apiPost(path, body, opts){
  opts = opts || {};
  if(window.kmApiPost) return await window.kmApiPost(path, body, { role: 'kasir', kode: KODE, ...opts });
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
function formatUangStruk(n, currencyCode){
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
  let loc = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function')
    ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '')
    : ((code === 'IDR' || code === 'RP') ? 'id-ID' : 'en-MY');
  if(code === 'MYR' || code === 'RM'){ simbol = 'RM'; decimals = 2; sep = ' '; loc = 'en-MY'; }
  else if(code === 'IDR' || code === 'RP'){ simbol = 'Rp'; decimals = 0; sep = ''; loc = 'id-ID'; }
  else if(code === 'JPY' || code === 'VND' || code === 'KRW'){ decimals = 0; }
  let val = decimals === 0 ? Math.round(abs) : (Math.round(abs * 100) / 100);
  let fmt = '';
  try{ fmt = new Intl.NumberFormat(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(val); }
  catch(_){ fmt = val.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); }
  return ((isNeg && val !== 0) ? '-' : '') + simbol + sep + fmt;
}
function TT(k, fallback){ try{ if(typeof T === 'function'){ var v = T(k); if(v !== k) return v; } }catch(e){} return fallback || k; }
function tzWarung(){ return typeof window.getTimezoneWarung === 'function' ? window.getTimezoneWarung(KODE) : 'UTC'; }
let KODE = window.getKodeWarung ? window.getKodeWarung() : '';
const _p = new URLSearchParams(location.search);
const QR_LOCK = _p.get('lock') === '1';
if(QR_LOCK && KODE){
  setTimeout(() => {
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('kasir','Kasir') + ' • ' + KODE; }
  }, 100);
}
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [], tableGroups: [] };
let unsubscribe = null;
let stafKasirDipilih = KODE ? (localStorage.getItem('staf_kasir_' + KODE) || '') : '';
let bayarDipilih = 'Tunai';
let kasirState = {};
let strukTerakhir = '';
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _sedangLunas = false;
function _bacaModeKasirSession(){
  if(!KODE) return 'bayar';
  try{ return sessionStorage.getItem('km_kasir_mode_' + KODE) === 'order' ? 'order' : 'bayar'; }catch(_){ return 'bayar'; }
}
function _simpanModeKasirSession(m){
  if(!KODE) return;
  try{ sessionStorage.setItem('km_kasir_mode_' + KODE, m === 'order' ? 'order' : 'bayar'); }catch(_){}
}
function _bacaMejaDetailKasirSession(){
  if(!KODE) return '';
  try{ return String(sessionStorage.getItem('km_kasir_detail_meja_' + KODE) || ''); }catch(_){ return ''; }
}
function _simpanMejaDetailKasirSession(meja){
  if(!KODE) return;
  try{
    let v = String(meja || '');
    if(v) sessionStorage.setItem('km_kasir_detail_meja_' + KODE, v);
    else sessionStorage.removeItem('km_kasir_detail_meja_' + KODE);
  }catch(_){}
}
function _kasirViewKey(){ return 'km_kasir_view_' + (KODE || ''); }
function _bacaKasirView(){
  if(!KODE) return {};
  try{
    let raw = sessionStorage.getItem(_kasirViewKey()) || '';
    let obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  }catch(_){ return {}; }
}
function _tulisKasirView(patch){
  if(!KODE || _kasirRestoringView) return;
  try{
    let cur = _bacaKasirView();
    Object.keys(patch || {}).forEach(k => { cur[k] = patch[k]; });
    sessionStorage.setItem(_kasirViewKey(), JSON.stringify(cur));
  }catch(_){}
}
let _kasirRestoringView = false;
if(typeof window !== 'undefined'){
  window._bacaKasirView = _bacaKasirView;
  window._tulisKasirView = _tulisKasirView;
}
let modeKasir = _bacaModeKasirSession();
let mejaOrderKasir = KODE ? (localStorage.getItem('km_kasir_meja_' + KODE) || '') : '';
let tipeOrderKasir = KODE ? (localStorage.getItem('km_kasir_tipe_' + KODE) || 'dine') : 'dine';
let keranjangKasir = [];
let _konfirmasiStokKurangKasir = new Set();
try{
  if(KODE) keranjangKasir = JSON.parse(localStorage.getItem('km_keranjang_kasir_' + KODE) || '[]');
  if(!Array.isArray(keranjangKasir)) keranjangKasir = [];
}catch(e){ keranjangKasir = []; }
let _sedangKirimKasir = false;
let versiMenuLokal = KODE ? (Number(localStorage.getItem('km_versi_menu_' + KODE) || '0') || 0) : 0;
let snapshotAtKasir = 0;
let _lastMenuVersiServer = 0;
let _menuReloadLock = false;

function simpanCartKasirLokal(){
  if(!KODE) return;
  try{
    localStorage.setItem('km_keranjang_kasir_' + KODE, JSON.stringify(keranjangKasir));
    localStorage.setItem('km_kasir_meja_' + KODE, mejaOrderKasir || '');
    localStorage.setItem('km_kasir_tipe_' + KODE, tipeOrderKasir || 'dine');
  }catch(e){}
}

let _kasirMsgTimer = null;
let _kasirOrderMsgTimer = null;
function setMsgKasir(txt, isErr){
  let el = document.getElementById('kasirMsg');
  if(!el) return;
  if(_kasirMsgTimer){ clearTimeout(_kasirMsgTimer); _kasirMsgTimer = null; }
  el.textContent = txt || '';
  el.className = 'toast-msg' + (isErr ? ' err' : '');
  if(typeof el.setAttribute === 'function'){
    el.setAttribute('role', isErr ? 'alert' : 'status');
    el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  }
  if(txt && !isErr){
    _kasirMsgTimer = setTimeout(() => { if(el && el.textContent === txt) el.textContent = ''; }, 4000);
  }
}
function setMsgOrderKasir(txt, isErr){
  let el = document.getElementById('kasirOrderMsg');
  if(!el) return;
  if(_kasirOrderMsgTimer){ clearTimeout(_kasirOrderMsgTimer); _kasirOrderMsgTimer = null; }
  el.textContent = txt || '';
  el.className = 'toast-msg' + (isErr ? ' err' : '');
  if(typeof el.setAttribute === 'function'){
    el.setAttribute('role', isErr ? 'alert' : 'status');
    el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  }
  if(txt && !isErr){
    _kasirOrderMsgTimer = setTimeout(() => { if(el && el.textContent === txt) el.textContent = ''; }, 4000);
  }
}
function formatErrJaringanKasir(e){
  let msg = String((e && e.data && e.data.error) || (e && e.message) || '').trim();
  let isNet = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(msg) || (e && Number(e.status) >= 500);
  if(isNet || !msg){
    return TT('err_jaringan_keranjang_aman', 'Gagal mengirim pesanan karena gangguan jaringan atau server. Pesanan Anda tetap aman di keranjang, silakan coba lagi.');
  }
  return TT('gagal', 'Gagal') + ': ' + msg;
}
function formatErrJaringanUmumKasir(e, fallback){
  let msg = String((e && e.data && e.data.error) || (e && e.message) || '').trim();
  let isNet = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(msg) || (e && Number(e.status) >= 500);
  if(isNet) return getPesanOfflineKasir('pay_net_err');
  return msg || fallback || TT('gagal', 'Gagal');
}

function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}

async function cekLisensiKasir(){
  LISENSI = await window.cekLisensi(KODE);
  if(LISENSI && (LISENSI._offlineDisplayOnly || LISENSI._displayOnly)){
    let infoToko = esc(LISENSI.nama_warung || LISENSI.kode_warung || KODE) + ' (' + esc(LISENSI.tier || '-') + ')';
    document.body.innerHTML = lisensiHTML(TT('mode_offline_saja','Mode Offline (Tampilan Saja)'), TT('toko_label','Toko') + ': <b>' + infoToko + '</b><br>' + TT('mode_offline_pelayan_desc','Sambungkan internet untuk verifikasi lisensi sebelum mulai jualan di Kasir.'), '<button class="btn-primary" onclick="location.reload()" style="width:100%;padding:13px;border-radius:11px">' + TT('coba_lagi','Coba Lagi') + '</button>');
    throw new Error('Offline display only');
  }
  if(!LISENSI || !window.isLisensiAktif(LISENSI)){
    if(LISENSI && LISENSI.sampai_tanggal && LISENSI.sampai_tanggal < window.tanggalLisensiHariIni(LISENSI.kode_warung)){
      let isTrialExp = (window.normalizeTierWarung ? window.normalizeTierWarung(LISENSI.tier, LISENSI.kode_warung) : String(LISENSI.tier || '').trim().toUpperCase()) === 'TRIAL';
      let tglExpTxt = window.formatTanggalManusia ? window.formatTanggalManusia(LISENSI.sampai_tanggal) : LISENSI.sampai_tanggal;
      let judulExp = isTrialExp ? TT('trial_habis_staf_judul', 'Trial Habis') : TT('lisensi_habis_judul', 'Lisensi Berakhir');
      let isiExp = (isTrialExp
        ? TT('trial_habis_staf_isi', 'Masa trial 14 hari berakhir pada {tgl}. Hubungi pemilik (bos) untuk memperpanjang.')
        : TT('lisensi_habis_staf_isi', 'Masa aktif lisensi toko sudah berakhir pada {tgl}. Hubungi pemilik (bos) untuk memperpanjang.')
      ).replace('{tgl}', esc(tglExpTxt));
      document.body.innerHTML = lisensiHTML(esc(judulExp), isiExp, '<a href="perpanjang.html' + (KODE ? ('?kode=' + encodeURIComponent(KODE)) : '') + '" style="display:block;width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;text-align:center;text-decoration:none;font-weight:650">' + esc(TT('perpanjang', 'Perpanjang')) + '</a>');
      throw new Error(isTrialExp ? 'Trial habis' : 'Lisensi berakhir');
    }
    document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode warung tidak ditemukan / tidak aktif.<br>Hubungi developer.', '<button class="btn-primary" onclick="localStorage.removeItem(\'km_kode_warung\');localStorage.removeItem(\'kode_warung\');location.href=\'index.html\'" style="width:100%;padding:13px;border-radius:11px">' + TT('ganti_akun','Ganti Akun') + '</button>');
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.kode_warung && LISENSI.kode_warung !== KODE){
    KODE = LISENSI.kode_warung;
    if(window.setKodeWarung) window.setKodeWarung(KODE);
  }
  versiMenuLokal = Number(localStorage.getItem('km_versi_menu_' + KODE) || '0') || 0;
  stafKasirDipilih = localStorage.getItem('staf_kasir_' + KODE) || '';
  mejaOrderKasir = localStorage.getItem('km_kasir_meja_' + KODE) || '';
  tipeOrderKasir = localStorage.getItem('km_kasir_tipe_' + KODE) || 'dine';
  modeKasir = _bacaModeKasirSession();
  mejaDetailAktifKasir = _bacaMejaDetailKasirSession();
  try{
    keranjangKasir = JSON.parse(localStorage.getItem('km_keranjang_kasir_' + KODE) || '[]');
    if(!Array.isArray(keranjangKasir)) keranjangKasir = [];
  }catch(e){ keranjangKasir = []; }
  if(QR_LOCK){
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('kasir','Kasir') + ' • ' + KODE; }
  }
  if(typeof syncTombolLayarPelangganKasir === 'function') syncTombolLayarPelangganKasir();
}

function bukaGateKasir(){
  localStorage.setItem('km_sesi_kasir_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'kasir');
  let gate = document.getElementById('pinGateKasir');
  let content = document.getElementById('kasirContent');
  if(gate) gate.classList.add('hidden');
  if(content) content.classList.remove('hidden');
  if(typeof setModeKasir === 'function') setModeKasir(modeKasir);
}

function tutupGateKasir(){
  localStorage.removeItem('km_sesi_kasir_' + KODE);
  if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'kasir');
  let gate = document.getElementById('pinGateKasir');
  let content = document.getElementById('kasirContent');
  if(gate) gate.classList.remove('hidden');
  if(content) content.classList.add('hidden');
  if(unsubscribe){ unsubscribe(); unsubscribe = null; }
}

function kunciPinKasirKey(){ return 'pin_kunci_kasir_' + KODE; }
function gagalPinKasirKey(){ return 'pin_gagal_kasir_' + KODE; }
function cekKunciPinKasir(){
  try{
    let sampai = parseInt(localStorage.getItem(kunciPinKasirKey()) || '0', 10);
    if(sampai > Date.now()){
      let sisa = Math.ceil((sampai - Date.now()) / 1000);
      let el = document.getElementById('pinErrorKasir');
      if(el) el.innerText = TT('terkunci_coba_lagi','Terkunci. Coba lagi') + ' ' + sisa + ' ' + TT('detik','detik') + '.';
      let btn = document.getElementById('btnBukaKasir');
      if(btn) btn.disabled = true;
      setTimeout(cekKunciPinKasir, 1000);
      return true;
    }
    let btn2 = document.getElementById('btnBukaKasir');
    if(btn2) btn2.disabled = false;
    if(sampai) localStorage.removeItem(kunciPinKasirKey());
  }catch(e){}
  return false;
}

async function cekPinKasir(){
  if(cekKunciPinKasir()) return;
  let inp = document.getElementById('inputPinKasir');
  let pin = (inp ? inp.value : '').trim();
  let errEl = document.getElementById('pinErrorKasir');
  let btn = document.getElementById('btnBukaKasir');
  if(!/^\d{4}$/.test(pin) && !/^\d{6}$/.test(pin)){
    if(errEl) errEl.innerText = getPesanOfflineKasir('pin_kasir_invalid');
    return;
  }
  if(btn) btn.disabled = true;
  if(errEl) errEl.innerText = '';
  try{
    let res = await apiPost('/api/auth/login-pin', { kode_warung: KODE, pin: pin, peran: 'kasir' }, { noAuth: true, noClearOn401: true });
    if(res.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(KODE, res.settings);
    if(typeof window.tampilKasir === 'function') window.tampilKasir();
    if(res.token && window.kmSetShopToken) window.kmSetShopToken(KODE, 'kasir', res.token);
    else if(res.token) localStorage.setItem('km_token_kasir_' + KODE, res.token);
    localStorage.removeItem(gagalPinKasirKey());
    if(res.nama){
      stafKasirDipilih = res.nama;
      localStorage.setItem('staf_kasir_' + KODE, res.nama);
    }
    if(inp) inp.value = '';
    bukaGateKasir();
    await syncSettingsKasir();
    if(typeof _terapkanLabelPajakPembeliKasir === 'function') _terapkanLabelPajakPembeliKasir();
    if(typeof muatEinvoiceConfigKasir === 'function') muatEinvoiceConfigKasir().catch(() => {});
    if(typeof muatSaluranConfigKasir === 'function') muatSaluranConfigKasir().catch(() => {});
    if(typeof muatPengaturanKasir === 'function') muatPengaturanKasir().catch(() => {});
    await loadAll(renderKasir);
    startPush(renderKasir);
    setTimeout(syncOfflineKasir, 1500);
  }catch(e){
    if(e && e.status === 429){
      let sec = (e.data && e.data.retryAfterSec) || 60;
      localStorage.setItem(kunciPinKasirKey(), String(Date.now() + sec * 1000));
      cekKunciPinKasir();
    }else if(errEl){
      errEl.innerText = formatErrJaringanUmumKasir(e, TT('pin_salah','PIN salah!'));
    }
    if(inp) inp.value = '';
  }finally{
    if(btn && !cekKunciPinKasir()) btn.disabled = false;
  }
}

function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function escAttr(s){ return esc(String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n')); }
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
  }else{
    s = s.replace(/,/g, '');
  }
  let n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}
function parseStok(v){ if(v === null || v === undefined || v === '') return 0; return Math.max(0, Math.floor(toAngka(v))); }

const API_PREFIX = { dapurs:'dapur', menus:'menu', mejas:'meja', stafs:'staf', orders:'order', logs:'log' };
async function getAll(c){
  let prefix = API_PREFIX[c] || c;
  let body = { kode_warung: KODE };
  if(c === 'orders') body.cutoffIso = new Date(Date.now() - 2 * 86400000).toISOString();
  let r = await apiPost('/api/' + prefix + '/list', body);
  if(c === 'menus' && r && r.versi_menu !== undefined){
    _lastMenuVersiServer = Number(r.versi_menu || 1) || 1;
  }
  return r.rows || [];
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
let _lastPriceNoticesKasir = [];
let _lastLoyaltyKasir = { earned: 0, redeemed: 0, potongan: 0, saldo: null, phone_norm: '' };
let _kasirLoyaltyState = {
  checked: false,
  aktif: false,
  found: false,
  phone_norm: '',
  nama: '',
  poin_saldo: 0,
  nilai_tukar_sen: 0,
  min_tukar_poin: 10,
  nominal_per_unit: 10,
  poin_per_nominal: 1,
  redeem_poin: 0,
};
function resetLoyaltyKasirResult(){
  _lastLoyaltyKasir = { earned: 0, redeemed: 0, potongan: 0, saldo: null, phone_norm: '' };
}
function catatLoyaltyKasir(r){
  if(!r || !r.loyalty) return;
  let l = r.loyalty;
  if(l.earned > 0){
    _lastLoyaltyKasir.earned += Number(l.earned) || 0;
  }
  if(l.redeemed > 0){
    _lastLoyaltyKasir.redeemed += Number(l.redeemed) || 0;
  }
  if(l.potongan > 0){
    _lastLoyaltyKasir.potongan = Math.round(((_lastLoyaltyKasir.potongan || 0) + Number(l.potongan)) * 100) / 100;
  }
  if(l.saldo !== undefined && l.saldo !== null){
    _lastLoyaltyKasir.saldo = Number(l.saldo) || 0;
  }
  if(l.phone_norm){
    _lastLoyaltyKasir.phone_norm = String(l.phone_norm);
  }
}
function bacaPhoneLoyaltyKasir(){
  let el = document.getElementById('kasirLoyaltyPhone');
  return el ? String(el.value || '').trim() : '';
}
function hitungRedeemKasir(totalSebelumPoin){
  let base = Math.max(0, Math.round((Number(totalSebelumPoin) || 0) * 100) / 100);
  let baseSen = Math.round(base * 100);
  let st = _kasirLoyaltyState;
  let poin = Math.max(0, Math.floor(Number(st && st.redeem_poin) || 0));
  if(!poin || !st || !st.checked){
    return { poin: 0, potongan: 0, potonganSen: 0, totalSebelumPoin: base, totalAkhir: base, error: '' };
  }
  if(!st.aktif){
    return { poin, potongan: 0, potonganSen: 0, totalSebelumPoin: base, totalAkhir: base, error: 'Loyalty sedang nonaktif.' };
  }
  if(!st.nilai_tukar_sen || st.nilai_tukar_sen <= 0){
    return { poin, potongan: 0, potonganSen: 0, totalSebelumPoin: base, totalAkhir: base, error: 'Nilai tukar poin belum diatur.' };
  }
  if(poin < (st.min_tukar_poin || 1)){
    return { poin, potongan: 0, potonganSen: 0, totalSebelumPoin: base, totalAkhir: base, error: 'Minimal tukar ' + (st.min_tukar_poin || 1) + ' poin.' };
  }
  if(poin > (st.poin_saldo || 0)){
    return { poin, potongan: 0, potonganSen: 0, totalSebelumPoin: base, totalAkhir: base, error: 'Saldo poin tidak cukup (saldo: ' + (st.poin_saldo || 0) + ').' };
  }
  let rawPotonganSen = poin * st.nilai_tukar_sen;
  let potonganSen = Math.min(rawPotonganSen, baseSen);
  let potongan = Math.round(potonganSen) / 100;
  let totalAkhir = Math.round(Math.max(0, baseSen - potonganSen)) / 100;
  return { poin, potongan, potonganSen, totalSebelumPoin: base, totalAkhir, error: '' };
}
function terapkanRedeemKeH(h){
  let r = hitungRedeemKasir(h.totalAkhir);
  return {
    ...h,
    totalSebelumPoin: r.totalSebelumPoin,
    redeemPoin: r.error ? 0 : r.poin,
    redeemPotongan: r.error ? 0 : r.potongan,
    redeemPotonganSen: r.error ? 0 : r.potonganSen,
    redeemError: r.error,
    totalAkhir: r.error ? r.totalSebelumPoin : r.totalAkhir,
  };
}
function refreshRedeemInfoKasir(){
  let wrap = document.getElementById('kasirLoyaltyRedeemWrap');
  let info = document.getElementById('kasirRedeemInfo');
  let inp = document.getElementById('kasirRedeemPoin');
  let st = _kasirLoyaltyState;
  let bisaTukar = Boolean(st && st.checked && st.aktif && st.found && st.nilai_tukar_sen > 0 && st.poin_saldo >= (st.min_tukar_poin || 1));
  if(wrap) wrap.classList.toggle('hidden', !bisaTukar);
  if(inp && bisaTukar){
    inp.max = String(st.poin_saldo || 0);
  }
  if(!info) return;
  if(!bisaTukar){
    info.textContent = '-';
    return;
  }
  let poin = Math.max(0, Math.floor(Number(st.redeem_poin) || 0));
  if(!poin){
    info.textContent = '1 ' + TT('loyalty_poin','poin') + ' = ' + FM(st.nilai_tukar_sen / 100) + ' • ' + TT('min_label','Min') + ' ' + st.min_tukar_poin + ' ' + TT('loyalty_poin','poin') + ' • Maks ' + st.poin_saldo + ' ' + TT('loyalty_poin','poin') + '.';
    info.className = 'muted num';
  } else if(poin < st.min_tukar_poin){
    info.textContent = TT('loyalty_min_tukar','Minimal tukar') + ' ' + st.min_tukar_poin + ' ' + TT('loyalty_poin','poin') + '.';
    info.className = 'text-danger num';
  } else if(poin > st.poin_saldo){
    info.textContent = TT('loyalty_saldo_kurang','Saldo poin tidak cukup') + ' (' + TT('loyalty_saldo','saldo') + ': ' + st.poin_saldo + ').';
    info.className = 'text-danger num';
  } else {
    info.textContent = TT('loyalty_tukar_btn','Tukar') + ' ' + poin + ' ' + TT('loyalty_poin','poin') + ' = ' + TT('loyalty_potongan','potongan') + ' ' + FM((poin * st.nilai_tukar_sen) / 100);
    info.className = 'text-success num';
  }
}
function onUbahRedeemPoinKasir(val){
  let raw = Math.floor(Number(val) || 0);
  _kasirLoyaltyState.redeem_poin = Math.max(0, raw);
  refreshRedeemInfoKasir();
  renderKasir();
  let mSplit = document.getElementById('modalSplit');
  if(mSplit && mSplit.classList.contains('open')) hitungSplitPreview();
}
function setRedeemMinKasir(){
  if(!_kasirLoyaltyState || !_kasirLoyaltyState.checked) return;
  let v = Math.max(1, Number(_kasirLoyaltyState.min_tukar_poin) || 1);
  let inp = document.getElementById('kasirRedeemPoin');
  if(inp) inp.value = String(v);
  onUbahRedeemPoinKasir(v);
}
function resetRedeemPoinKasir(){
  _kasirLoyaltyState.redeem_poin = 0;
  let inp = document.getElementById('kasirRedeemPoin');
  if(inp) inp.value = '';
  refreshRedeemInfoKasir();
  renderKasir();
  let mSplit = document.getElementById('modalSplit');
  if(mSplit && mSplit.classList.contains('open')) hitungSplitPreview();
}
function formatLoyaltyToastKasir(){
  let parts = [];
  if(_lastLoyaltyKasir && _lastLoyaltyKasir.redeemed > 0){
    parts.push('Tukar ' + _lastLoyaltyKasir.redeemed + ' poin (-' + FM(_lastLoyaltyKasir.potongan || 0) + ')');
  }
  if(_lastLoyaltyKasir && _lastLoyaltyKasir.earned > 0){
    parts.push('+' + _lastLoyaltyKasir.earned + ' poin masuk');
  }
  if(!parts.length) return '';
  let msg = parts.join(' • ');
  if(_lastLoyaltyKasir.saldo !== null) msg += ' (saldo: ' + _lastLoyaltyKasir.saldo + ')';
  return msg;
}
function sinkronSaldoLoyaltySetelahBayar(){
  if(!_lastLoyaltyKasir) return;
  if(_lastLoyaltyKasir.redeemed > 0){
    _kasirLoyaltyState.redeem_poin = 0;
    let inp = document.getElementById('kasirRedeemPoin');
    if(inp) inp.value = '';
  }
  if(_lastLoyaltyKasir.saldo !== null && _kasirLoyaltyState.checked && (!_lastLoyaltyKasir.phone_norm || _lastLoyaltyKasir.phone_norm === _kasirLoyaltyState.phone_norm)){
    _kasirLoyaltyState.poin_saldo = Math.max(0, Math.floor(Number(_lastLoyaltyKasir.saldo) || 0));
  }
  refreshRedeemInfoKasir();
}
async function cekSaldoLoyaltyKasir(){
  let info = document.getElementById('kasirLoyaltyInfo');
  let rawPhone = bacaPhoneLoyaltyKasir();
  if(!rawPhone){
    _kasirLoyaltyState = { ..._kasirLoyaltyState, checked: false, found: false, poin_saldo: 0, redeem_poin: 0, phone_norm: '' };
    refreshRedeemInfoKasir();
    if(info) info.textContent = TT('loyalty_isi_hp','Isi nomor HP pelanggan dulu.');
    renderKasir();
    return;
  }
  if(info) info.textContent = TT('loyalty_mengecek','Mengecek saldo poin...');
  try{
    let res = await apiPost('/api/loyalty/balance', { kode_warung: KODE, phone: rawPhone });
    if(!res || !res.ok) throw new Error((res && res.error) || 'Gagal cek saldo poin');
    _kasirLoyaltyState = {
      checked: true,
      aktif: Boolean(res.aktif),
      found: Boolean(res.found),
      phone_norm: String(res.phone_norm || ''),
      nama: String(res.nama || ''),
      poin_saldo: Math.max(0, Math.floor(Number(res.poin_saldo) || 0)),
      nilai_tukar_sen: Math.max(0, Math.round(Number(res.nilai_tukar_sen) || 0)),
      min_tukar_poin: Math.max(1, Math.floor(Number(res.min_tukar_poin) || 1)),
      nominal_per_unit: Math.max(1, Math.floor(Number(res.nominal_per_unit) || 10)),
      poin_per_nominal: Math.max(1, Math.floor(Number(res.poin_per_nominal) || 1)),
      redeem_poin: 0,
    };
    let inpRedeem = document.getElementById('kasirRedeemPoin');
    if(inpRedeem) inpRedeem.value = '';
    let statusTxt = res.aktif ? '' : ' • (Loyalty sedang nonaktif)';
    if(!res.found){
      if(info) info.textContent = TT('loyalty_pelanggan_baru','Pelanggan baru') + ' (' + res.phone_norm + ') • ' + TT('loyalty_saldo','Saldo') + ': 0 ' + TT('loyalty_poin','poin') + statusTxt;
    }else{
      let nm = res.nama ? (res.nama + ' • ') : '';
      let extraTukar = (res.aktif && res.nilai_tukar_sen > 0 && res.poin_saldo < (res.min_tukar_poin || 1))
        ? ' • (' + TT('loyalty_min_tukar','Min tukar') + ' ' + res.min_tukar_poin + ' ' + TT('loyalty_poin','poin') + ')'
        : '';
      if(info) info.textContent = nm + TT('loyalty_saldo','Saldo') + ': ' + res.poin_saldo + ' ' + TT('loyalty_poin','poin') + ' (' + res.total_kunjungan + ' ' + TT('loyalty_kunjungan','kunjungan') + ')' + extraTukar + statusTxt;
    }
    refreshRedeemInfoKasir();
    renderKasir();
    let mSplit = document.getElementById('modalSplit');
    if(mSplit && mSplit.classList.contains('open')) hitungSplitPreview();
  }catch(e){
    _kasirLoyaltyState = { ..._kasirLoyaltyState, checked: false, found: false, poin_saldo: 0, redeem_poin: 0 };
    refreshRedeemInfoKasir();
    if(info) info.textContent = formatErrJaringanUmumKasir(e, TT('gagal_cek_poin','Gagal cek saldo poin.'));
  }
}
function catatNoticeHargaServerKasir(r, label){
  if(!r || !r.priceAdjusted) return;
  let txt = r.priceNotice || ('Total ' + (label || 'pesanan') + ' disesuaikan oleh server.');
  if(_lastPriceNoticesKasir.indexOf(txt) === -1) _lastPriceNoticesKasir.push(txt);
}
function formatErrorHargaKasir(e, fallback){
  let data = e && e.data && typeof e.data === 'object' ? e.data : {};
  let msg = formatErrJaringanUmumKasir(e, fallback || 'Gagal memproses.');
  let extras = [];
  if(data.serverTotal !== undefined && data.serverTotal !== null) extras.push('Total server: ' + FM(data.serverTotal));
  if(data.serverSisaTotal !== undefined && data.serverSisaTotal !== null) extras.push('Sisa server: ' + FM(data.serverSisaTotal));
  return extras.length ? (msg + ' (' + extras.join(', ') + ')') : msg;
}
function hitungRincianItemDenganDiskonKasir(itemSub, itemDiscManual, tipeOrder){
  let sub = Math.max(0, Math.round((Number(itemSub) || 0) * 100) / 100);
  let dm = Math.max(0, Math.min(sub, Math.round((Number(itemDiscManual) || 0) * 100) / 100));
  let subAfter = Math.max(0, Math.round((sub - dm) * 100) / 100);
  let _pjkFbK1 = (typeof window.getNegaraConfig === 'function' && window.getNegaraConfig()?.pajak_label) || 'Pajak';
  let tx = typeof window.hitungPajakDanService === 'function'
    ? window.hitungPajakDanService(subAfter, null, tipeOrder)
    : { servicePersen: 0, serviceNilai: 0, pajakPersen: 0, pajakLabel: _pjkFbK1, pajakNilai: 0, termasukPajak: false, totalAkhir: subAfter };
  return { sub, diskonManual: dm, subAfter, ...tx };
}
async function updDoc(c, id, d, opts){
  if(isOrderSelesaiTerkunci(c, id, d)) throw new Error(TT('order_selesai_terkunci','Order selesai terkunci, tidak bisa diubah statusnya.'));
  let prefix = API_PREFIX[c] || c;
  let body = { kode_warung: KODE, id: id, data: d };
  if(c === 'orders'){
    let baseTs = (opts && opts.expected_updated_at) || getBaseUpdatedAt(c, id);
    if(baseTs) body.expected_updated_at = baseTs;
  }
  let r = await apiPost('/api/' + prefix + '/update', body);
  if(c === 'orders'){
    catatNoticeHargaServerKasir(r, id);
    catatLoyaltyKasir(r);
  }
  return r.row || { $id: id };
}
async function updDocAman(c, id, d){
  if(isOrderSelesaiTerkunci(c, id, d)) throw new Error(TT('order_selesai_terkunci','Order selesai terkunci, tidak bisa diubah statusnya.'));
  let baseUpdatedAt = getBaseUpdatedAt(c, id);
  if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', _col: c, id: id, data: d, baseUpdatedAt: baseUpdatedAt }); return { _offline: true }; }
  try{ return await updDoc(c, id, d); }
  catch(e){ if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', _col: c, id: id, data: d, baseUpdatedAt: baseUpdatedAt }); return { _offline: true }; } throw e; }
}
function makeRowId(){
  if(typeof window.buatOfflineOrderId === 'function') return window.buatOfflineOrderId();
  return typeof window.buatOrderRowId === 'function'
    ? window.buatOrderRowId()
    : ('OFFLINE-' + Date.now() + '-' + Math.random().toString(36).slice(2, 14)).slice(0, 34);
}
function isSudahAdaErr(err){
  if(typeof window.isAppwriteSudahAdaError === 'function') return window.isAppwriteSudahAdaError(err);
  if(!err) return false;
  return err.code === 409 || err.status === 409 || /already exists|duplicate|requested id/i.test(String(err.message || err || ''));
}
let _retryingOfflineIds = new Set();
function getLangTokoKasir(){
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
function getPesanOfflineKasir(kind, count){
  var lang = getLangTokoKasir();
  var n = Number(count) || 0;
  var table = {
    retry_btn: { id: 'Kirim Ulang', ms: 'Hantar Semula', en: 'Retry' },
    queue_missing: {
      id: 'Data antrian tidak tersedia — buat ulang manual',
      ms: 'Data giliran tidak tersedia — buat semula secara manual',
      en: 'Queue data not available — recreate manually'
    },
    beforeunload: {
      id: 'Ada ' + n + ' order belum terkirim ke server. Jangan tutup dulu, tunggu internet kembali atau tekan Kirim Ulang.',
      ms: 'Ada ' + n + ' pesanan belum dihantar ke server. Jangan tutup dulu, tunggu internet kembali atau tekan Hantar Semula.',
      en: 'There are ' + n + ' orders not sent to server yet. Do not close yet, wait for internet or press Retry.'
    },
    badge_gagal: { id: 'Gagal', ms: 'Gagal', en: 'Failed' },
    badge_wait: { id: 'Menunggu koneksi', ms: 'Menunggu sambungan', en: 'Waiting for connection' },
    badge_conflict: { id: 'Dilewati (server lebih baru)', ms: 'Dilangkau (pelayan lebih baharu)', en: 'Skipped (server is newer)' },
    sync_sent: {
      id: n + ' order offline terkirim.',
      ms: n + ' pesanan luar talian dihantar.',
      en: n + ' offline orders sent.'
    },
    retry_offline: {
      id: 'Tidak ada koneksi internet. Sambungkan internet lalu tekan Kirim Ulang.',
      ms: 'Tiada sambungan internet. Sambungkan internet lalu tekan Hantar Semula.',
      en: 'No internet connection. Reconnect and press Retry.'
    },
    retry_no_token: {
      id: 'Sesi kasir habis. Masuk ulang untuk mengirim order offline.',
      ms: 'Sesi juruwang tamat. Log masuk semula untuk menghantar pesanan luar talian.',
      en: 'Cashier session expired. Sign in again to send offline orders.'
    },
    retry_failed: {
      id: 'Gagal mengirim ulang. Coba lagi sebentar.',
      ms: 'Gagal menghantar semula. Cuba lagi sebentar.',
      en: 'Failed to retry. Please try again shortly.'
    },
    pay_net_err: {
      id: 'Gagal tersimpan karena gangguan jaringan atau server. Data kamu tetap aman, coba lagi. Kalau masih error, lapor di dashboard Bos.',
      ms: 'Gagal disimpan kerana gangguan rangkaian atau server. Data kamu tetap selamat, cuba lagi. Kalau masih error, lapor di dashboard Bos.',
      en: 'Failed to save due to network or server problem. Your data is still safe, try again. If still error, report in Bos dashboard.'
    },
    pin_kasir_invalid: {
      id: 'PIN Kasir harus 4 angka. Contoh: 1234.',
      ms: 'PIN Juruwang mesti 4 digit. Contoh: 1234.',
      en: 'Cashier PIN must be 4 digits. Example: 1234.'
    },
    mm_btn: { id: 'Mode Manual', ms: 'Mod Manual', en: 'Manual Mode' },
    mm_sub: {
      id: 'Kalkulator sementara — tidak menghapus antrian offline.',
      ms: 'Kalkulator sementara — tidak memadam giliran luar talian.',
      en: 'Temporary calculator — does not delete offline orders.'
    },
    mm_total: { id: 'Total', ms: 'Jumlah', en: 'Total' },
    mm_bayar: { id: 'Bayar', ms: 'Bayar', en: 'Paid' },
    mm_kembali: { id: 'Kembalian', ms: 'Baki', en: 'Change' },
    mm_kurang: { id: 'Kurang', ms: 'Kurang', en: 'Short' },
    mm_reset: { id: 'Reset', ms: 'Set Semula', en: 'Reset' },
    mm_tutup: { id: 'Tutup', ms: 'Tutup', en: 'Close' }
  };
  var entry = table[kind];
  if(!entry) return '';
  return entry[lang] || entry.ms;
}
async function syncOfflineKasir(ev){
  if(!window.syncOffline || !getShopToken()) return 0;
  var respectBackoff = !!(ev && ev.detail && ev.detail.respectBackoff);
  var onlyId = (ev && ev.detail && ev.detail.onlyId) ? String(ev.detail.onlyId).trim() : '';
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
          updateRowFn: updDoc,
          logKonflikFn: async (detail, dari, ke) => {
            await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: 'KONFLIK', detail: detail, oleh: 'KASIR ' + (stafKasirDipilih || 'SYNC'), dari: String(dari || ''), ke: String(ke || '') } });
          }
        });
        return true;
      }
      await updDoc(targetCol, item.id, item.data, { expected_updated_at: item._baseUpdatedAt || item.baseUpdatedAt || undefined });
      return true;
    }
    else if(item && item._type === 'del'){
      let prefix = API_PREFIX[targetCol] || targetCol;
      await apiPost('/api/' + prefix + '/delete', { kode_warung: KODE, id: item.id });
      return true;
    }
    else if(item && (item._type === 'create' || (item.meja && !item._type))){
      let copy = { ...item };
      let rid = copy._rowId || makeRowId();
      delete copy._type; delete copy._col; delete copy._kedai; delete copy.kedai; delete copy._rowId; delete copy._baseUpdatedAt; delete copy.baseUpdatedAt;
      let prefix = API_PREFIX[targetCol || 'orders'] || 'order';
      try{ await apiPost('/api/' + prefix + '/create', { kode_warung: KODE, rowId: rid, data: copy }); }
      catch(e){ if(!isSudahAdaErr(e)) throw e; }
      return true;
    }
    return false;
  }, { respectBackoff: respectBackoff, onlyId: onlyId });
  if(n > 0){ setMsgKasir(getPesanOfflineKasir('sync_sent', n), false); await loadAll(renderKasir); }
  return n;
}
async function kirimUlangOrderOffline(targetId, btnEl){
  var tid = String(targetId || '').trim();
  if(!tid || _retryingOfflineIds.has(tid)) return 0;
  if(btnEl && btnEl.disabled) return 0;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    setMsgKasir(getPesanOfflineKasir('retry_offline'), true);
    return 0;
  }
  if(!getShopToken()){
    setMsgKasir(getPesanOfflineKasir('retry_no_token'), true);
    return 0;
  }
  _retryingOfflineIds.add(tid);
  if(btnEl) btnEl.disabled = true;
  try{
    var resetOk = (typeof window.resetRetryOfflineItem === 'function')
      ? window.resetRetryOfflineItem(tid)
      : false;
    if(!resetOk){
      setMsgKasir(getPesanOfflineKasir('queue_missing'), true);
      if(_loadedOnceKasir) renderKasir();
      return 0;
    }
    var n = await syncOfflineKasir({ detail: { respectBackoff: false, onlyId: tid } });
    if(n === 0 && typeof window.getOfflineQueue === 'function'){
      var qLeft = window.getOfflineQueue(KODE).find(function(it){
        if(!it) return false;
        var qid = it._qid ? String(it._qid).trim() : '';
        var rid = it.rowId ? String(it.rowId).trim() : '';
        var ordRid = (it.order && it.order._rowId) ? String(it.order._rowId).trim() : '';
        return qid === tid || rid === tid || ordRid === tid;
      });
      if(qLeft && (Number(qLeft.retries) || 0) > 0){
        setMsgKasir(qLeft.lastError || getPesanOfflineKasir('retry_failed'), true);
      }
    }
    return n;
  }finally{
    _retryingOfflineIds.delete(tid);
    if(btnEl && btnEl.isConnected) btnEl.disabled = false;
    try{ if(_loadedOnceKasir) renderKasir(); }catch(_){}
  }
}
window.kirimUlangOrderOffline = kirimUlangOrderOffline;
function onBeforeUnloadOfflineKasir(e){
  try{
    var count = (typeof window.jumlahOffline === 'function') ? (Number(window.jumlahOffline()) || 0) : 0;
    if(count <= 0) return;
    var msg = getPesanOfflineKasir('beforeunload', count);
    if(e && typeof e.preventDefault === 'function') e.preventDefault();
    if(e) e.returnValue = msg;
    return msg;
  }catch(_){}
}
window.addEventListener('beforeunload', onBeforeUnloadOfflineKasir);
window.addEventListener('km-sync', syncOfflineKasir);
window.addEventListener('km-offline-updated', function(){ try{ if(_loadedOnceKasir) renderKasir(); }catch(_){} });
function terapkanTeksModeManualKasir(){
  var btnTxt = document.getElementById('txtModeManualBtnKasir');
  if(btnTxt) btnTxt.textContent = getPesanOfflineKasir('mm_btn');
  var j = document.getElementById('mmJudulKasir');
  if(j) j.textContent = getPesanOfflineKasir('mm_btn');
  var sub = document.getElementById('mmSubKasir');
  if(sub) sub.textContent = getPesanOfflineKasir('mm_sub');
  var lt = document.getElementById('mmLblTotalKasir');
  if(lt) lt.textContent = getPesanOfflineKasir('mm_total');
  var lb = document.getElementById('mmLblBayarKasir');
  if(lb) lb.textContent = getPesanOfflineKasir('mm_bayar');
  var lk = document.getElementById('mmLblKembaliKasir');
  if(lk) lk.textContent = getPesanOfflineKasir('mm_kembali');
  var br = document.getElementById('mmBtnResetKasir');
  if(br) br.textContent = getPesanOfflineKasir('mm_reset');
  var bt = document.getElementById('mmBtnTutupKasir');
  if(bt) bt.textContent = getPesanOfflineKasir('mm_tutup');
}
function hitungModeManualKasir(){
  var total = Number((document.getElementById('mmTotalKasir') || {}).value) || 0;
  var bayar = Number((document.getElementById('mmBayarKasir') || {}).value) || 0;
  var diff = Math.round((bayar - total) * 100) / 100;
  var lbl = document.getElementById('mmLblKembaliKasir');
  var out = document.getElementById('mmHasilKembaliKasir');
  if(lbl) lbl.textContent = diff < 0 ? getPesanOfflineKasir('mm_kurang') : getPesanOfflineKasir('mm_kembali');
  if(out){
    out.textContent = FM(Math.abs(diff));
    out.className = 'num ' + (diff < 0 ? 'text-danger' : 'text-success');
  }
}
function resetModeManualKasir(){
  var t = document.getElementById('mmTotalKasir');
  var b = document.getElementById('mmBayarKasir');
  if(t) t.value = '';
  if(b) b.value = '';
  hitungModeManualKasir();
}
function bukaModeManualKasir(){
  terapkanTeksModeManualKasir();
  hitungModeManualKasir();
  var m = document.getElementById('modalModeManualKasir');
  if(m){ m.style.display = 'flex'; if(m.classList) m.classList.add('open'); }
}
function tutupModeManualKasir(){
  var m = document.getElementById('modalModeManualKasir');
  if(m){ if(m.classList) m.classList.remove('open'); m.style.display = 'none'; }
}
window.bukaModeManualKasir = bukaModeManualKasir;
window.tutupModeManualKasir = tutupModeManualKasir;
window.hitungModeManualKasir = hitungModeManualKasir;
window.resetModeManualKasir = resetModeManualKasir;
if(typeof setTimeout === 'function') setTimeout(terapkanTeksModeManualKasir, 120);

async function tulisLogKasir(aksi, detail){
  let payload = { aksi: aksi, detail: detail, oleh: 'KASIR ' + (stafKasirDipilih || ''), dari: '', ke: '' };
  if(!navigator.onLine && typeof window.simpanOrderOffline === 'function'){
    window.simpanOrderOffline({ _type: 'create', _col: 'logs', _rowId: makeRowId(), ...payload });
    return { _offline: true };
  }
  try{ return await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: payload }); }
  catch(e){
    if(!navigator.onLine && typeof window.simpanOrderOffline === 'function'){
      window.simpanOrderOffline({ _type: 'create', _col: 'logs', _rowId: makeRowId(), ...payload });
      return { _offline: true };
    }
  }
}
function menuByNama(n){ return db.menus.find(m => m.n === n); }
function hargaDiskon(o){
  let m = menuByNama(o.menu); let hAsli = 0, discPersen = 0, hAkhir = 0;
  if(o.harga_asli > 0){ hAsli = o.harga_asli; discPersen = Math.min(100, Math.max(0, o.diskon || 0)); hAkhir = o.harga > 0 ? o.harga : Math.round((hAsli * (100 - discPersen) / 100) * 100) / 100; }
  else if(m && m.diskon > 0 && o.harga > 0 && o.harga === Math.round((m.h * (100 - m.diskon) / 100) * 100) / 100){ hAsli = m.h; discPersen = m.diskon; hAkhir = o.harga; }
  else { hAsli = o.harga > 0 ? o.harga : (m ? m.h : 0); discPersen = o.diskon > 0 ? o.diskon : (m ? (m.diskon || 0) : 0); discPersen = Math.min(100, Math.max(0, discPersen)); hAkhir = (o.diskon > 0 && o.harga > 0) ? o.harga : Math.round((hAsli * (100 - discPersen) / 100) * 100) / 100; }
  let total = Math.round(hAkhir * (o.qty || 1) * 100) / 100;
  return { hAsli: hAsli, disc: discPersen, hAkhir: hAkhir, total: total };
}

let _loadedOnceKasir = false;
function formatWaktuKasir(ts){
  return window.formatWaktuSnapshot ? window.formatWaktuSnapshot(ts, tzWarung()) : new Date(ts || Date.now()).toLocaleTimeString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() });
}
function bersihkanCacheLokal(){
  Promise.resolve(window.bersihkanSemuaCache ? window.bersihkanSemuaCache(KODE) : false).then(() => {
    try{ localStorage.removeItem('km_versi_menu_' + KODE); }catch(_){}
    versiMenuLokal = 0;
    snapshotAtKasir = 0;
    setMsgKasir('Cache lokal dibersihkan. Memuat data baru...', false);
    loadAll(renderKasir, 'all');
  });
}
function mapOrderRowKasir(x){
  let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(x.items) : {};
  let id = x.$id || x.id || '';
  let created = x.$createdAt || x.created_at || x.created || '';
  let updatedAt = x.$updatedAt || x.updated_at || created || '';
  return { id: id, meja: x.meja, menu: x.menu, menu_id: x.menu_id || '', qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: created, updatedAt: updatedAt, harga: toAngka(x.harga), harga_asli: toAngka(x.harga_asli), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', sebab: x.sebab || '', dibatalkan_oleh: x.dibatalkan_oleh || '', payment_parts: Array.isArray(x.payment_parts) ? x.payment_parts : [], diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), catatan: meta.c || '', varian: meta.v || '', tipe: meta.tip || 'dine', grup: meta.g || '', qr_mode: meta.qrm || '', qr_pay: meta.qrp || '', no_antrian: String(x.no_antrian || '').trim(), rawItems: x.items || '', no_struk: x.no_struk || '', einvoice_minta: Number(x.einvoice_minta) === 1 ? 1 : 0, einvoice_wajib: Number(x.einvoice_wajib) === 1 ? 1 : 0, saluran: x.saluran || '', saluran_nama: x.saluran_nama || '', saluran_order_no: x.saluran_order_no || '', saluran_komisen_sen: Number(x.saluran_komisen_sen) || 0, mata_uang: x.mata_uang || '' };
}
function mergePartialOrderKasir(existing, d){
  if(d.meja !== undefined && d.menu !== undefined) return mapOrderRowKasir(d);
  let next = Object.assign({}, existing);
  if(d.meja !== undefined) next.meja = d.meja;
  if(d.menu !== undefined) next.menu = d.menu;
  if(d.menu_id !== undefined) next.menu_id = d.menu_id || '';
  if(d.qty !== undefined) next.qty = Math.max(1, toAngka(d.qty) || 1);
  if(d.status !== undefined) next.status = d.status;
  if(d.harga !== undefined) next.harga = toAngka(d.harga);
  if(d.harga_asli !== undefined) next.harga_asli = toAngka(d.harga_asli);
  if(d.total !== undefined) next.total = toAngka(d.total);
  if(d.diskon !== undefined) next.diskon = Math.min(100, Math.max(0, toAngka(d.diskon)));
  if(d.pelayan !== undefined) next.pelayan = d.pelayan || '';
  if(d.kasir !== undefined) next.kasir = d.kasir || '';
  if(d.bayar !== undefined) next.bayar = d.bayar || '';
  if(d.sebab !== undefined) next.sebab = d.sebab || '';
  if(d.dibatalkan_oleh !== undefined) next.dibatalkan_oleh = d.dibatalkan_oleh || '';
  if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();
  if(d.saluran !== undefined) next.saluran = d.saluran || '';
  if(d.saluran_nama !== undefined) next.saluran_nama = d.saluran_nama || '';
  if(d.saluran_order_no !== undefined) next.saluran_order_no = d.saluran_order_no || '';
  if(d.saluran_komisen_sen !== undefined) next.saluran_komisen_sen = Number(d.saluran_komisen_sen) || 0;
  if(d.mata_uang !== undefined) next.mata_uang = d.mata_uang || '';
  if(Array.isArray(d.payment_parts)) next.payment_parts = d.payment_parts;
  if(d.$updatedAt !== undefined || d.updated_at !== undefined) next.updatedAt = d.$updatedAt || d.updated_at || next.updatedAt;
  if(d.items !== undefined){
    let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(d.items) : {};
    next.catatan = meta.c || '';
    next.varian = meta.v || '';
    next.tipe = meta.tip || 'dine';
    next.grup = meta.g || '';
    next.qr_mode = meta.qrm || '';
    next.qr_pay = meta.qrp || '';
    next.rawItems = d.items || '';
  }
  return next;
}
async function loadAll(cb, scope){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  let mode = (_loadedOnceKasir && scope) ? scope : 'all';
  try{
    if(mode === 'all'){
      let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
      db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
      db.menus = m.map(x => {
        let cara = (x.cara_stok === 'resep' || x.cara_stok === 'tidak') ? x.cara_stok : 'porsi';
        let base = { id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur || '', kategori: String(x.kategori || '').trim(), stok: (cara === 'porsi' || (cara === 'resep' && x.stok !== null && x.stok !== undefined)) ? parseStok(x.stok) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '', cara_stok: cara, ditandai_habis: Number(x.ditandai_habis) === 1, ditandai_habis_oleh: x.ditandai_habis_oleh || '', ditandai_habis_pada: x.ditandai_habis_pada || '' };
        if(base.cara_stok === 'resep'){
          base.dari_bahan = Boolean(x.dari_bahan);
          base.cukup_porsi = x.cukup_porsi !== undefined ? (x.cukup_porsi === null ? null : parseStok(x.cukup_porsi)) : null;
          base.pembatas = Array.isArray(x.pembatas) ? x.pembatas : [];
          base.berbagi = Boolean(x.berbagi);
          base.berbagi_bahan = Array.isArray(x.berbagi_bahan) ? x.berbagi_bahan : [];
        }
        return base;
      });
      db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
      db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '' }));
      db.orders = o.map(mapOrderRowKasir);
      db.tableGroups = await fetchTableGroupsKasir();
    }else{
      if(mode === 'menus' || mode === 'om'){
        let m = await getAll('menus');
        db.menus = m.map(x => {
          let cara = (x.cara_stok === 'resep' || x.cara_stok === 'tidak') ? x.cara_stok : 'porsi';
          let base = { id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur || '', kategori: String(x.kategori || '').trim(), stok: (cara === 'porsi' || (cara === 'resep' && x.stok !== null && x.stok !== undefined)) ? parseStok(x.stok) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '', cara_stok: cara, ditandai_habis: Number(x.ditandai_habis) === 1, ditandai_habis_oleh: x.ditandai_habis_oleh || '', ditandai_habis_pada: x.ditandai_habis_pada || '' };
          if(base.cara_stok === 'resep'){
            base.dari_bahan = Boolean(x.dari_bahan);
            base.cukup_porsi = x.cukup_porsi !== undefined ? (x.cukup_porsi === null ? null : parseStok(x.cukup_porsi)) : null;
            base.pembatas = Array.isArray(x.pembatas) ? x.pembatas : [];
            base.berbagi = Boolean(x.berbagi);
            base.berbagi_bahan = Array.isArray(x.berbagi_bahan) ? x.berbagi_bahan : [];
          }
          return base;
        });
      }
      if(mode === 'orders' || mode === 'om'){
        let o = await getAll('orders');
        db.orders = o.map(mapOrderRowKasir);
        db.tableGroups = await fetchTableGroupsKasir();
      }
    }
    if(_lastMenuVersiServer > 0){
      if(versiMenuLokal > 0 && _lastMenuVersiServer !== versiMenuLokal){
        let oldV = versiMenuLokal;
        _menuReloadLock = true;
        try{
          if(window.bersihkanSemuaCache) await window.bersihkanSemuaCache(KODE);
          if(mode !== 'all'){
            let mjFresh = await getAll('mejas');
            db.mejas = mjFresh.map(x => ({ id: x.$id, nama: x.nama }));
          }
        }catch(_){}
        versiMenuLokal = _lastMenuVersiServer;
        try{ localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuLokal)); }catch(_){}
        _menuReloadLock = false;
        setMsgOrderKasir('Menu diperbarui (v' + oldV + ' -> v' + versiMenuLokal + ').', false);
      }else{
        versiMenuLokal = _lastMenuVersiServer;
        try{ localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuLokal)); }catch(_){}
      }
    }
    _loadedOnceKasir = true;
    snapshotAtKasir = Date.now();
    let stafAktif = db.stafs.filter(st => st.p === 'Kasir' || st.p === 'Bos');
    if(stafKasirDipilih && !stafAktif.some(st => st.n === stafKasirDipilih)){ stafKasirDipilih = ''; localStorage.removeItem('staf_kasir_' + KODE); }
    if(!stafKasirDipilih && stafAktif.length === 1){ stafKasirDipilih = stafAktif[0].n; localStorage.setItem('staf_kasir_' + KODE, stafKasirDipilih); }
    if(mejaOrderKasir && mejaOrderKasir !== 'Takeaway' && db.mejas.length && !db.mejas.some(mjItem => mjItem.nama === mejaOrderKasir)){ mejaOrderKasir = ''; simpanCartKasirLokal(); }
    let skEl = document.getElementById('statusKonek');
    if(skEl) skEl.innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    let luEl = document.getElementById('lastUpdate');
    if(luEl) luEl.innerText = TT('data_per','Data per') + ' ' + formatWaktuKasir(snapshotAtKasir) + (versiMenuLokal ? ' • ' + TT('menu_v_label','Menu v') + versiMenuLokal : '');
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas, { kode: KODE, versi_menu: versiMenuLokal || 1 });
    try{ localStorage.setItem('km_cache_kasir_' + KODE, JSON.stringify({ ...db, at: snapshotAtKasir, versi_menu: versiMenuLokal || 1 })); }catch(e){}
    if(mode === 'all') muatJadwalHariIniKasir();
    if(cb) cb();
  }catch(e){
    _menuReloadLock = false;
    if(e && e.status === 401){
      tutupGateKasir();
      cekKunciPinKasir();
      return;
    }
    let applied = false;
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_kasir_' + KODE) || 'null');
      if(cache && cache.menus){
        db = Object.assign({ dapurs: [], menus: [], mejas: [], stafs: [], orders: [], tableGroups: [] }, cache);
        snapshotAtKasir = Number(cache.at || snapshotAtKasir || Date.now());
        if(cache.versi_menu) versiMenuLokal = Number(cache.versi_menu) || versiMenuLokal;
        applied = true;
      }
    }catch(_){}
    if(!applied){
      let cache = window.ambilCacheMenu ? window.ambilCacheMenu(KODE) : null;
      if(!cache && window.ambilCacheMenuAsync) cache = await window.ambilCacheMenuAsync(KODE);
      if(cache && cache.menus){
        db.menus = cache.menus;
        db.mejas = cache.mejas || [];
        snapshotAtKasir = Number(cache.at || snapshotAtKasir || Date.now());
        if(cache.versi_menu) versiMenuLokal = Number(cache.versi_menu) || versiMenuLokal;
        applied = true;
      }
    }
    if(applied){
      let skEl = document.getElementById('statusKonek');
      if(skEl) skEl.innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - data per ' + esc(formatWaktuKasir(snapshotAtKasir)) + ' • ' + esc(KODE);
      let luEl = document.getElementById('lastUpdate');
      if(luEl) luEl.innerText = TT('data_per','Data per') + ' ' + formatWaktuKasir(snapshotAtKasir) + ' ' + TT('offline_tag','(Offline)');
      if(cb) cb();
    }else{
      let skEl = document.getElementById('statusKonek');
      if(skEl) skEl.innerHTML = TT('gagal','Gagal') + ': ' + esc(formatErrJaringanUmumKasir(e, TT('gagal','Gagal')));
    }
  }finally{
    _loading = false;
    if(_pendingCb){ let next = _pendingCb; _pendingCb = null; await loadAll(next); }
  }
}

let _dirtyOrderRenderKasir = false;
function handlerKasir(ev, requestSync, meta, onRender){
  if(!ev || !ev.type) return;
  let renderFn = typeof onRender === 'function' ? onRender : renderKasir;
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
      db.orders[idx] = mergePartialOrderKasir(db.orders[idx], item);
      _dirtyOrderRenderKasir = true;
      return true;
    } else if(item.meja !== undefined && item.menu !== undefined){
      db.orders.push(mapOrderRowKasir(item));
      _dirtyOrderRenderKasir = true;
      return true;
    }
    return false;
  };
  if(ev.type === 'order_created'){
    if(!oid || d.meja === undefined || d.menu === undefined){ doSync('om'); return; }
    if(!db.orders.some(o => o.id === oid)){
      db.orders.push(mapOrderRowKasir(d));
    }
    _dirtyOrderRenderKasir = true;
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
      _dirtyOrderRenderKasir = true;
    }
  } else if(ev.type === 'menu_batch_updated'){
    if(!applyMenuPatchListKasir(d.menus, d.versi_menu)){ doSync('menus'); return; }
  } else if(ev.type === 'menu_updated'){
    if(!applyMenuPatchListKasir(d && (d.id || d.$id) ? [d] : [], d && d.versi_menu)){ doSync('menus'); return; }
  } else if(ev.type === 'menu_created' || ev.type === 'menu_deleted'){
    doSync('menus');
  } else if(ev.type === 'table_group_created' || ev.type === 'table_group_updated'){
    if(!Array.isArray(db.tableGroups)) db.tableGroups = [];
    if(d && d.id){
      if(Number(d.aktif) === 1){
        let gi = db.tableGroups.findIndex(g => g.id === d.id);
        if(gi >= 0) db.tableGroups[gi] = d;
        else db.tableGroups.push(d);
      } else {
        db.tableGroups = db.tableGroups.filter(g => g.id !== d.id);
      }
      _dirtyOrderRenderKasir = true;
    } else {
      doSync('orders');
      return;
    }
  } else if(ev.type === 'payment_issue'){
    if(d && d.type === 'create_failed'){
      let mejaInfo = d.meja ? (' (' + d.meja + ')') : '';
      setMsgKasir(TT('gw_issue_create_failed','Gagal Buat Tagihan') + mejaInfo + ': ' + (d.note || d.payment_ref || ''), true);
    } else if(d && d.type === 'paid_late'){
      let mejaInfo = d.meja ? (' (' + d.meja + ')') : '';
      setMsgKasir(TT('gw_issue_telat','Bayar Telat') + mejaInfo + ' • ' + (d.payment_ref || ''), true);
    }
  } else if(/^(meja|staf|dapur)_/.test(ev.type) || ev.type === 'setting_changed' || ev.type === 'pengaturan_changed'){
    if(ev.type === 'pengaturan_changed' && typeof muatPengaturanKasir === 'function') muatPengaturanKasir().catch(() => {});
    if(ev.type === 'setting_changed'){
      let kp = d && typeof d.keyPrefix === 'string' ? d.keyPrefix : '';
      if(!kp || kp === 'mata_uang' || kp === 'tz' || kp === 'negara' || kp === 'pajak') syncPengaturanLiveKasir(renderFn);
      if(kp === 'printer' && typeof syncPrinterDariServerKasir === 'function') syncPrinterDariServerKasir();
      if(!kp || kp === 'menu_kategori_per_dapur') syncKatPerDapurKasir().then(() => { if(typeof renderFn === 'function') renderFn(); });
    }
    doSync('all');
  }
  if((!meta || meta.isLast) && _dirtyOrderRenderKasir){
    _dirtyOrderRenderKasir = false;
    renderFn();
    snapshotAtKasir = Date.now();
    try{ localStorage.setItem('km_cache_kasir_' + KODE, JSON.stringify({ ...db, at: snapshotAtKasir, versi_menu: versiMenuLokal || 1 })); }catch(e){}
  }
}
let _syncSettingKasirPromise = null;
function syncPengaturanLiveKasir(renderFn){
  if(_syncSettingKasirPromise) return _syncSettingKasirPromise;
  _syncSettingKasirPromise = (async () => {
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
      let resB = null;
      if(negRes && negRes.ok && negRes.negara && typeof window !== 'undefined' && typeof window.syncBahasaDariNegara === 'function'){
        resB = await window.syncBahasaDariNegara(KODE, negRes.negara);
      }
      if(typeof window !== 'undefined' && typeof window.tampilKasir === 'function'){
        window.tampilKasir();
      }
      if(resB && resB.changed && typeof window !== 'undefined' && typeof window.terjemahKasir === 'function'){
        window.terjemahKasir();
      }
      if(typeof renderFn === 'function') renderFn();
    }catch(_){}
    finally{
      _syncSettingKasirPromise = null;
    }
  })();
  return _syncSettingKasirPromise;
}
function mapMenuRowKasir(x){
  let cara = (x.cara_stok === 'resep' || x.cara_stok === 'tidak') ? x.cara_stok : 'porsi';
  let base = { id: x.$id || x.id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur || '', kategori: String(x.kategori || '').trim(), stok: (cara === 'porsi' || (cara === 'resep' && x.stok !== null && x.stok !== undefined)) ? parseStok(x.stok) : null, diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '', cara_stok: cara, ditandai_habis: Number(x.ditandai_habis) === 1, ditandai_habis_oleh: x.ditandai_habis_oleh || '', ditandai_habis_pada: x.ditandai_habis_pada || '' };
  if(base.cara_stok === 'resep'){
    base.dari_bahan = Boolean(x.dari_bahan);
    base.cukup_porsi = x.cukup_porsi !== undefined ? (x.cukup_porsi === null ? null : parseStok(x.cukup_porsi)) : null;
    base.pembatas = Array.isArray(x.pembatas) ? x.pembatas : [];
    base.berbagi = Boolean(x.berbagi);
    base.berbagi_bahan = Array.isArray(x.berbagi_bahan) ? x.berbagi_bahan : [];
  }
  return base;
}
function applyMenuPatchListKasir(list, versiMenu){
  if(!Array.isArray(list) || !list.length) return false;
  for(let i = 0; i < list.length; i++){
    let x = list[i];
    let mid = x && (x.id || x.$id);
    if(!mid || x.nama === undefined) return false;
  }
  for(let i = 0; i < list.length; i++){
    let mapped = mapMenuRowKasir(list[i]);
    let idx = db.menus.findIndex(m => m.id === mapped.id);
    if(idx >= 0) db.menus[idx] = mapped;
    else db.menus.push(mapped);
  }
  let vNum = Number(versiMenu || (list[0] && list[0].versi_menu) || 0);
  if(vNum > 0 && vNum >= versiMenuLokal){
    versiMenuLokal = vNum;
    _lastMenuVersiServer = vNum;
    try{ if(KODE) localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuLokal)); }catch(_){}
  }
  _dirtyOrderRenderKasir = true;
  return true;
}
function startPush(cb){
  if(unsubscribe) unsubscribe();
  const onRender = typeof cb === 'function' ? cb : renderKasir;
  _dirtyOrderRenderKasir = false;
  if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.start === 'function'){
    window.KMSubscribe.start({
      kode: KODE,
      role: 'kasir',
      token: getShopToken,
      sync: (scope) => loadAll(onRender, scope || 'om'),
      applyEvent: (ev, requestSync, meta) => handlerKasir(ev, requestSync, meta, onRender),
      statusEl: 'statusRealtime'
    });
    unsubscribe = () => {
      _dirtyOrderRenderKasir = false;
      if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){
        window.KMSubscribe.stop();
      }
    };
  } else {
    unsubscribe = () => { _dirtyOrderRenderKasir = false; };
  }
}

function metodeNonTunaiKasir(negaraOverride){
  try{
    if(typeof window !== 'undefined' && typeof window.getNegaraConfig === 'function' && negaraOverride){
      let c = window.getNegaraConfig(negaraOverride);
      return (c && c.metode_non_tunai) ? c.metode_non_tunai : '';
    }
    if(typeof window !== 'undefined' && typeof window.getMetodeNonTunaiWarung === 'function'){
      return window.getMetodeNonTunaiWarung(typeof KODE !== 'undefined' ? KODE : '') || '';
    }
  }catch(_){}
  return '';
}
function daftarMetodeCampurKasir(negaraOverride){
  let nt = metodeNonTunaiKasir(negaraOverride);
  return nt ? ['Tunai', nt, 'Transfer'] : ['Tunai', 'Transfer'];
}
function daftarMetodeBayarKasir(negaraOverride){
  return daftarMetodeCampurKasir(negaraOverride).concat(['Campur']);
}
function normMetodeBayarCampurKasir(raw, negaraOverride){
  let s = String(raw || '').trim();
  let allowed = daftarMetodeCampurKasir(negaraOverride);
  if(allowed.indexOf(s) !== -1) return s;
  return 'Tunai';
}
function defaultCampurRows(){
  let nt = metodeNonTunaiKasir();
  return nt ? [{ metode: 'Tunai', amount: '' }, { metode: nt, amount: '' }] : [{ metode: 'Tunai', amount: '' }, { metode: 'Transfer', amount: '' }];
}
function getKasirMeja(m){
  if(!kasirState[m]) kasirState[m] = { diskon: 0, bayar: 0, campurRows: defaultCampurRows() };
  if(!Array.isArray(kasirState[m].campurRows) || !kasirState[m].campurRows.length) kasirState[m].campurRows = defaultCampurRows();
  return kasirState[m];
}
function hitungCampurState(rows, totalAkhir){
  let totalSen = Math.round((Number(totalAkhir) || 0) * 100);
  let sumSen = 0;
  let validRows = [];
  let hasInvalid = false;
  (Array.isArray(rows) ? rows : []).forEach(r => {
    let m = normMetodeBayarCampurKasir(r && r.metode);
    let raw = r && r.amount !== undefined && r.amount !== null ? String(r.amount).trim() : '';
    if(raw === '') return;
    let val = toAngka(raw);
    let sen = Math.round(val * 100);
    if(!isFinite(val) || sen <= 0){ hasInvalid = true; return; }
    sumSen += sen;
    validRows.push({ metode: m, amount_sen: sen, amount: Math.round((sen / 100) * 100) / 100 });
  });
  let sisaSen = totalSen - sumSen;
  let isPas = totalSen > 0 && validRows.length > 0 && !hasInvalid && sisaSen === 0;
  return { validRows, totalSen, sumSen, sisaSen, sisa: Math.round((sisaSen / 100) * 100) / 100, hasInvalid, isPas };
}
function formatCampurSisaHtml(cs){
  if(cs.totalSen <= 0) return '<span class="muted">Isi item dulu.</span>';
  if(cs.hasInvalid) return '<span class="text-danger">Nominal tiap baris harus lebih dari 0.</span>';
  if(cs.isPas) return '<span class="text-success">Pas ✓ Sisa ' + FM(0) + '</span>';
  if(cs.sisaSen > 0) return '<span class="text-danger">Sisa: ' + FM(cs.sisa) + '</span>';
  return '<span class="text-danger">Kelebihan: ' + FM(Math.abs(cs.sisa)) + '</span>';
}
function renderCampurBlockHtml(scope, key, rows, totalAkhir, idx){
  let safeRows = (Array.isArray(rows) && rows.length) ? rows : defaultCampurRows();
  let cs = hitungCampurState(safeRows, totalAkhir);
  let infoId = scope === 'split' ? 'splitCampurSisaInfo' : ('mejaCampurInfo_' + idx);
  let keyArg = scope === 'split' ? '' : escAttr(key);
  let idxArg = scope === 'split' ? -1 : idx;
  let campurList = daftarMetodeCampurKasir();
  let rowsHtml = safeRows.map((r, ri) => {
    let curM = normMetodeBayarCampurKasir(r && r.metode);
    let mOpts = campurList.map(m => `<option value="${m}" ${curM === m ? 'selected' : ''}>${m}</option>`).join('');
    let valAttr = (r.amount !== undefined && r.amount !== null && r.amount !== '') ? esc(String(r.amount)) : '';
    let delBtn = safeRows.length > 1 ? `<button type="button" class="btn-danger" style="min-height:36px;padding:4px 9px;font-size:12px" onclick="hapusCampurRow('${scope}','${keyArg}',${ri},${idxArg})">✕</button>` : '';
    return `<div data-campur-row="${scope}_${idxArg}_${ri}" style="display:flex;gap:6px;align-items:center;margin-top:6px">`
      + `<select style="width:110px;min-height:36px;padding:4px 6px" onchange="setCampurRowMetode('${scope}','${keyArg}',${ri},this.value,${idxArg})">${mOpts}</select>`
      + `<input type="number" min="0" step="any" placeholder="0" value="${valAttr}" style="flex:1;min-height:36px;padding:4px 8px" oninput="setCampurRowAmount('${scope}','${keyArg}',${ri},this.value,${idxArg})">`
      + `<button type="button" class="btn-ghost" style="min-height:36px;padding:4px 8px;font-size:11px;white-space:nowrap" onclick="isiSisaCampurRow('${scope}','${keyArg}',${ri},${idxArg})">${esc(TT('kasir_sisa_btn','Sisa'))}</button>`
      + delBtn
      + `</div>`;
  }).join('');
  return `<div style="margin-top:8px;padding:8px;border:1px solid var(--border,#e5e7eb);border-radius:10px">`
    + `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><label style="margin:0;font-weight:700">${esc(TT('kasir_bayar_campur_lbl','Bayar Campur'))}</label><button type="button" class="btn-ghost resep-add-btn" onclick="tambahCampurRow('${scope}','${keyArg}',${idxArg})">${esc(TT('kasir_tambah_baris_btn','+ Baris'))}</button></div>`
    + rowsHtml
    + `<button type="button" class="btn-ghost resep-add-btn resep-add-btn-bottom" style="margin-top:6px" onclick="tambahCampurRow('${scope}','${keyArg}',${idxArg})">${esc(TT('kasir_tambah_baris_btn','+ Baris'))}</button>`
    + `<p id="${infoId}" class="num" style="font-weight:800;margin:8px 0 0">${formatCampurSisaHtml(cs)}</p>`
    + `</div>`;
}
function getCampurRowsByScope(scope, key){
  if(scope === 'split'){
    if(!Array.isArray(_splitCampurRows) || !_splitCampurRows.length) _splitCampurRows = defaultCampurRows();
    return _splitCampurRows;
  }
  return getKasirMeja(key).campurRows;
}
function getCampurTotalByScope(scope, key){
  if(scope === 'split'){
    let chosen = ambilPilihanSplit();
    let virtualList = chosen.map(c => ({ ...c.orig, qty: c.qtyBayar }));
    let disc = Math.max(0, toAngka((document.getElementById('splitDiskon') || {}).value || 0));
    return hitungMeja(virtualList, disc).totalAkhir;
  }
  let list = orderAktifMeja(key);
  let s = getKasirMeja(key);
  return hitungMeja(list, s.diskon).totalAkhir;
}
function refreshCampurStatusOnly(scope, key, idx){
  if(scope === 'split'){
    let totalAkhir = getCampurTotalByScope('split', '');
    let cs = hitungCampurState(getCampurRowsByScope('split', ''), totalAkhir);
    let infoEl = document.getElementById('splitCampurSisaInfo');
    if(infoEl) infoEl.innerHTML = formatCampurSisaHtml(cs);
    let btn = document.getElementById('btnProsesSplit');
    if(btn && bayarDipilih === 'Campur' && !_sedangLunas) btn.disabled = !cs.isPas;
    return cs;
  }
  let totalAkhir = getCampurTotalByScope('meja', key);
  let cs = hitungCampurState(getCampurRowsByScope('meja', key), totalAkhir);
  let infoEl = document.getElementById('mejaCampurInfo_' + idx);
  if(infoEl) infoEl.innerHTML = formatCampurSisaHtml(cs);
  let btn = document.getElementById('btnLunas_' + idx);
  if(btn && bayarDipilih === 'Campur' && !_sedangLunas) btn.disabled = !cs.isPas;
  return cs;
}
function setCampurRowMetode(scope, key, ri, val, idx){
  let rows = getCampurRowsByScope(scope, key);
  if(rows[ri]) rows[ri].metode = val;
  refreshCampurStatusOnly(scope, key, idx);
}
function setCampurRowAmount(scope, key, ri, val, idx){
  let rows = getCampurRowsByScope(scope, key);
  if(rows[ri]) rows[ri].amount = val;
  refreshCampurStatusOnly(scope, key, idx);
}
function tambahCampurRow(scope, key, idx){
  let rows = getCampurRowsByScope(scope, key);
  let used = new Set(rows.map(r => r.metode));
  let nextM = daftarMetodeCampurKasir().find(m => !used.has(m)) || 'Tunai';
  let newIdx = rows.length;
  rows.push({ metode: nextM, amount: '' });
  if(scope === 'split') hitungSplitPreview();
  else renderKasir();
  let idxArg = scope === 'split' ? -1 : idx;
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('[data-campur-row="' + scope + '_' + idxArg + '_' + newIdx + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let inp = rowEl.querySelector ? rowEl.querySelector('input[type="number"]') : null;
    if(inp && typeof inp.focus === 'function'){
      try { inp.focus({ preventScroll: true }); } catch(_) { inp.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}
function hapusCampurRow(scope, key, ri, idx){
  let rows = getCampurRowsByScope(scope, key);
  if(rows.length <= 1) return;
  rows.splice(ri, 1);
  if(scope === 'split') hitungSplitPreview();
  else renderKasir();
}
function isiSisaCampurRow(scope, key, ri, idx){
  let rows = getCampurRowsByScope(scope, key);
  if(!rows[ri]) return;
  let totalAkhir = getCampurTotalByScope(scope, key);
  let totalSen = Math.round((Number(totalAkhir) || 0) * 100);
  let otherSen = 0;
  rows.forEach((r, i) => {
    if(i === ri) return;
    let raw = r && r.amount !== undefined && r.amount !== null ? String(r.amount).trim() : '';
    if(!raw) return;
    let v = toAngka(raw);
    if(isFinite(v) && v > 0) otherSen += Math.round(v * 100);
  });
  let sisaSen = Math.max(0, totalSen - otherSen);
  rows[ri].amount = sisaSen > 0 ? String(Math.round((sisaSen / 100) * 100) / 100) : '';
  if(scope === 'split') hitungSplitPreview();
  else renderKasir();
}
function allocatePartsLocalSen(orderTargets, parts){
  let pool = (Array.isArray(parts) ? parts : []).map(p => ({ metode: p.metode, rem: Math.round(Number(p.amount_sen) || 0) }));
  let pIdx = 0;
  let out = [];
  for(let oi = 0; oi < orderTargets.length; oi++){
    let need = Math.round(Number(orderTargets[oi].totalSen) || 0);
    let oParts = [];
    while(need > 0 && pIdx < pool.length){
      if(pool[pIdx].rem <= 0){ pIdx++; continue; }
      let take = Math.min(need, pool[pIdx].rem);
      if(take > 0){
        oParts.push({ metode: pool[pIdx].metode, amount_sen: take, amount: Math.round((take / 100) * 100) / 100 });
        pool[pIdx].rem -= take;
        need -= take;
      }
      if(pool[pIdx].rem <= 0) pIdx++;
    }
    out.push(oParts);
  }
  return out;
}
function pilihStafKasir(n){ stafKasirDipilih = n; localStorage.setItem('staf_kasir_' + KODE, n); setMsgKasir('', false); renderKasir(); }
function pilihBayar(b){ bayarDipilih = b; setMsgKasir('', false); renderKasir(); }
async function fetchTableGroupsKasir(){
  try{
    let res = await apiPost('/api/table-group/list', { kode_warung: KODE });
    return Array.isArray(res && res.rows) ? res.rows.filter(g => g && Number(g.aktif) === 1) : [];
  }catch(_){
    return Array.isArray(db.tableGroups) ? db.tableGroups : [];
  }
}
function getActiveGroupByMeja(meja){
  let list = Array.isArray(db.tableGroups) ? db.tableGroups : [];
  for(let i = 0; i < list.length; i++){
    let g = list[i];
    if(!g || Number(g.aktif) !== 1) continue;
    let members = Array.isArray(g.meja_list) ? g.meja_list : [];
    if(g.meja_utama === meja || members.indexOf(meja) !== -1) return g;
  }
  return null;
}
function getGroupDisplayName(meja){
  let g = getActiveGroupByMeja(meja);
  if(g && g.meja_utama === meja) return g.nama_grup || (Array.isArray(g.meja_list) ? g.meja_list.join(' + ') : meja);
  return meja;
}
function orderAktifMeja(meja){
  let g = getActiveGroupByMeja(meja);
  if(g && g.meja_utama === meja && Array.isArray(g.meja_list) && g.meja_list.length){
    return db.orders.filter(o => g.meja_list.indexOf(o.meja) !== -1 && o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
  }
  return db.orders.filter(o => o.meja === meja && o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
}
function updateRingkasanMeja(meja, idx){
  if(idx === undefined || idx === null){
    idx = Array.isArray(_kasirStickyMejaNames) ? _kasirStickyMejaNames.indexOf(meja) : -1;
  }
  let list = orderAktifMeja(meja); let s = getKasirMeja(meja); let h = terapkanRedeemKeH(hitungMeja(list, s.diskon));
  let rEl = document.getElementById('mejaRincian_' + idx);
  if(rEl){
    let lines = [];
    if(h.serviceNilai > 0) lines.push(TT('service_charge','Service Charge') + ' (' + h.servicePersen + '%): ' + FM(h.serviceNilai));
    if(h.pajakNilai > 0) lines.push(h.pajakLabel + ' (' + h.pajakPersen + '%' + (h.termasukPajak ? ' ink' : '') + '): ' + FM(h.pajakNilai));
    if(h.redeemPotongan > 0) lines.push('Tukar ' + h.redeemPoin + ' poin: -' + FM(h.redeemPotongan));
    rEl.innerText = lines.join(' • ');
  }
  let totalEl = document.getElementById('mejaTotal_' + idx); if(totalEl) totalEl.innerText = TT('total','TOTAL') + ': ' + FM(h.totalAkhir);
  let cTotalEl = document.getElementById('mejaCompactTotal_' + idx); if(cTotalEl) cTotalEl.innerText = FM(h.totalAkhir);
  let cStatusEl = document.getElementById('mejaCompactStatus_' + idx);
  let infoEl = document.getElementById('mejaBayarInfo_' + idx);
  if(infoEl && bayarDipilih === 'Tunai'){
    let kem = Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100);
    let kurang = Math.max(0, Math.round((h.totalAkhir - s.bayar) * 100) / 100);
    infoEl.className = kurang > 0 ? 'text-danger' : 'text-success'; infoEl.style.fontWeight = '800';
    infoEl.innerText = s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') + ' ' + FM(kurang) : TT('kembalian','Kembalian') + ' ' + FM(kem)) : TT('isi_uang_bayar','Isi uang bayar dulu');
    if(cStatusEl){
      cStatusEl.textContent = s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') : TT('siap_bayar','Siap bayar')) : TT('belum_bayar','Belum bayar');
      cStatusEl.className = 'tag ' + (s.bayar > 0 ? (kurang > 0 ? 'status-badge-err' : 'status-badge-ok') : 'status-badge-wait');
    }
  } else if(cStatusEl){
    cStatusEl.textContent = bayarDipilih === 'Campur'
      ? (hitungCampurState(s.campurRows, h.totalAkhir).isPas ? TT('siap_bayar','Siap bayar') : TT('kurang','Kurang'))
      : TT('siap_bayar','Siap bayar');
    cStatusEl.className = 'tag ' + (bayarDipilih === 'Campur' && !hitungCampurState(s.campurRows, h.totalAkhir).isPas ? 'status-badge-err' : 'status-badge-wait');
  }
  if(bayarDipilih === 'Campur'){
    refreshCampurStatusOnly('meja', meja, idx);
  }
  if(typeof recalcKasirStickyTotal === 'function') recalcKasirStickyTotal();
}
function setDiskonMeja(m, v, idx){ getKasirMeja(m).diskon = Math.max(0, toAngka(v)); updateRingkasanMeja(m, idx); }
function setBayarMeja(m, v, idx){ getKasirMeja(m).bayar = Math.max(0, toAngka(v)); updateRingkasanMeja(m, idx); }
function setBayarCepat(m, v, idx){
  let val = Math.max(0, toAngka(v));
  getKasirMeja(m).bayar = val;
  let inp = document.getElementById('mejaBayarInput_' + idx);
  if(inp) inp.value = val || '';
  updateRingkasanMeja(m, idx);
  if(typeof kirimCustomerDisplayBayarKasir === 'function'){
    let listCd = orderAktifMeja(m);
    let sCd = getKasirMeja(m);
    let hCd = terapkanRedeemKeH(hitungMeja(listCd, sCd.diskon));
    let kemCd = Math.max(0, Math.round((val - hCd.totalAkhir) * 100) / 100);
    kirimCustomerDisplayBayarKasir('bayar', listCd, hCd, val, kemCd);
  }
}
function setBayarPas(m, idx){ let list = orderAktifMeja(m); let s = getKasirMeja(m); let h = terapkanRedeemKeH(hitungMeja(list, s.diskon)); setBayarCepat(m, h.totalAkhir, idx); }

const KM_RAWBT_PLAYSTORE_URL = 'https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter';
const KM_RAWBT_FALLBACK_MSG = 'Aplikasi RawBT belum terpasang. Install dulu dari Play Store, pairing printer Bluetooth sekali, baru bisa cetak.';
let _rawbtFallbackTimerKasir = null;
let _rawbtCleanupKasir = null;
let _riwayatStrukKasirMap = new Map();
let _riwayatStrukKasirOpen = false;

function normalizePrinterConfigKasir(raw){
  return {
    autoRawBT: Boolean(raw && (raw.autoRawBT === true || raw.autoRawBT === 1 || raw.autoRawBT === '1' || raw.autoRawBT === 'true')),
    paperWidth: Number(raw && raw.paperWidth) === 80 ? 80 : 58
  };
}
function getPrinterConfigKasir(){
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(!kode) return { autoRawBT: false, paperWidth: 58 };
    let raw = localStorage.getItem('km_printer_' + kode);
    if(!raw) return { autoRawBT: false, paperWidth: 58 };
    return normalizePrinterConfigKasir(JSON.parse(raw));
  }catch(_){
    return { autoRawBT: false, paperWidth: 58 };
  }
}
function setPrinterConfigKasir(cfg){
  let norm = normalizePrinterConfigKasir(cfg);
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(kode) localStorage.setItem('km_printer_' + kode, JSON.stringify(norm));
  }catch(_){}
  let m = document.getElementById('modalStruk');
  if(m) applyPaperWidthModalKasir(m, norm.paperWidth);
  return norm;
}
async function syncPrinterDariServerKasir(){
  try{
    let kode = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(!kode || typeof window === 'undefined' || typeof window.bacaSettingServer !== 'function') return getPrinterConfigKasir();
    let d = await window.bacaSettingServer('printer', kode);
    if(d && typeof d === 'object'){
      return setPrinterConfigKasir(d);
    }
  }catch(_){}
  return getPrinterConfigKasir();
}
function applyPaperWidthModalKasir(modalEl, width){
  if(!modalEl || !modalEl.classList) return;
  if(Number(width) === 80){
    if(typeof modalEl.classList.add === 'function') modalEl.classList.add('paper-80');
  }else{
    if(typeof modalEl.classList.remove === 'function') modalEl.classList.remove('paper-80');
  }
}
function setRawbtFallbackVisibleKasir(show){
  let el = document.getElementById('rawbtFallbackKasir');
  if(!el || !el.classList) return;
  if(show){
    if(typeof el.classList.remove === 'function') el.classList.remove('hidden');
  }else{
    if(typeof el.classList.add === 'function') el.classList.add('hidden');
  }
}
function clearRawbtWatchKasir(){
  if(_rawbtFallbackTimerKasir){ clearTimeout(_rawbtFallbackTimerKasir); _rawbtFallbackTimerKasir = null; }
  if(typeof _rawbtCleanupKasir === 'function'){
    try{ _rawbtCleanupKasir(); }catch(_){}
    _rawbtCleanupKasir = null;
  }
}
function formatStrukBaris(kiri, kanan, totalWidth){
  let sKiri = String(kiri || '');
  let sKanan = String(kanan || '');
  let maxKiri = Math.max(1, totalWidth - sKanan.length - 1);
  if(sKiri.length > maxKiri) sKiri = sKiri.slice(0, maxKiri);
  return sKiri.padEnd(totalWidth - sKanan.length, ' ') + sKanan;
}
function centerStrukTeks(teks, totalWidth){
  let s = String(teks || '');
  if(s.length >= totalWidth) return s;
  let pad = Math.floor((totalWidth - s.length) / 2);
  return ' '.repeat(pad) + s;
}

function buatStruk(meja, list, h, bayar, kem, labelExtra, opts){
  let strukCurrency = (opts && opts.mataUang) || (Array.isArray(list) && list.find(x => x && x.mata_uang)?.mata_uang) || '';
  let fmt = function(n){ return strukCurrency ? formatUangStruk(n, strukCurrency) : FM(n); };
  let paperWidth = 58;
  if(opts && Number(opts.paperWidth) === 80){ paperWidth = 80; }
  else if(opts && Number(opts.paperWidth) === 58){ paperWidth = 58; }
  else if(typeof getPrinterConfigKasir === 'function'){ paperWidth = getPrinterConfigKasir().paperWidth; }
  let is80 = paperWidth === 80;
  let W = is80 ? 46 : 28;
  let eqLine = '='.repeat(W) + '\n';
  let dashLine = '-'.repeat(W) + '\n';
  let lineKV = function(k, v){
    if(is80) return formatStrukBaris(k, v, W) + '\n';
    return String(k || '').padEnd(20, ' ') + String(v || '') + '\n';
  };
  let nowDate = (opts && opts.tanggal) ? new Date(opts.tanggal) : new Date();
  if(isNaN(nowDate.getTime())) nowDate = new Date();
  let now = nowDate.toLocaleString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() });
  let tipeLbl = h.tipeOrder === 'takeaway' ? TT('takeaway','Takeaway') : TT('dine_in','Dine-In');
  let uniqGrups = [...new Set(list.map(x => x.grup).filter(Boolean))];
  let offlineWarn = Boolean((opts && opts.offlineWarning) || (typeof navigator !== 'undefined' && navigator.onLine === false));
  let headTitle = is80 ? centerStrukTeks('KASIRMUDAH', W) : '        KASIRMUDAH';
  let headSubTxt = KODE + (labelExtra ? ' (' + labelExtra + ')' : '');
  let headSub = is80 ? centerStrukTeks(headSubTxt, W) : ('      ' + headSubTxt);
  let t = headTitle + '\n'; t += headSub + '\n'; t += eqLine;
  let noStrukVal = (opts && opts.noStruk) ? String(opts.noStruk) : '';
  if(noStrukVal) t += TT('einv_no_struk_lbl','No. Struk') + ' : ' + noStrukVal + '\n';
  let listBayars = Array.isArray(list) ? list.map(x => String((x && x.bayar) || '').trim()).filter(Boolean) : [];
  let uniqListBayars = [...new Set(listBayars)];
  let bayarStruk = (opts && opts.bayar) ? String(opts.bayar).trim() : (uniqListBayars.length === 1 ? uniqListBayars[0] : bayarDipilih);
  let kasirLbl = (opts && opts.kasir !== undefined) ? (opts.kasir || '-') : (stafKasirDipilih || '-');
  t += TT('meja','Meja') + '  : ' + getGroupDisplayName(meja) + ' (' + tipeLbl + ')\n' + (uniqGrups.length === 1 ? TT('nota_grup','Nota') + '  : ' + uniqGrups[0] + '\n' : '') + TT('kasir','Kasir') + ' : ' + kasirLbl + '\n' + TT('bayar','Bayar') + ' : ' + bayarStruk + '\n' + TT('tanggal','Tgl') + '   : ' + now + '\n'; t += dashLine;
  list.forEach(o => {
    let hd = hargaDiskon(o);
    let itemTotal = (opts && opts.useHistoricalTotal && o && o.total !== undefined && o.total !== null) ? (Number(o.total) || 0) : hd.total;
    let itemFmt = o && o.mata_uang ? function(n){ return formatUangStruk(n, o.mata_uang); } : fmt;
    let itemTitle = o.menu + (o.varian ? ' [' + o.varian + ']' : '') + ' x' + o.qty;
    if(is80){
      t += formatStrukBaris(itemTitle, itemFmt(itemTotal), W) + '\n';
      if(o.catatan) t += '  * ' + o.catatan + '\n';
      if(!(opts && opts.useHistoricalTotal) && hd.disc > 0){ t += '  ' + itemFmt(hd.hAsli) + ' -' + hd.disc + '% = ' + itemFmt(hd.hAkhir) + '\n'; }
    }else{
      t += itemTitle + '\n';
      if(o.catatan) t += '  * ' + o.catatan + '\n';
      if(!(opts && opts.useHistoricalTotal) && hd.disc > 0){ t += '  ' + itemFmt(hd.hAsli) + ' -' + hd.disc + '% = ' + itemFmt(hd.hAkhir) + '\n'; }
      t += '  '.padEnd(18, ' ') + itemFmt(itemTotal) + '\n';
    }
  });
  t += dashLine;
  t += lineKV(TT('subtotal','Subtotal'), fmt(h.subDiskon));
  if(h.diskonMenu > 0) t += lineKV(TT('diskon_menu','Diskon Menu'), '-' + fmt(h.diskonMenu));
  if(h.diskonTambahan > 0) t += lineKV(TT('diskon_tambahan','Diskon Tambahan').slice(0, is80 ? 30 : 18), '-' + fmt(h.diskonTambahan));
  if(h.serviceNilai > 0) t += lineKV('Service (' + h.servicePersen + '%)', fmt(h.serviceNilai));
  if(h.pajakNilai > 0) t += lineKV(h.pajakLabel + ' (' + h.pajakPersen + '%)', (h.termasukPajak ? '(ink) ' : '') + fmt(h.pajakNilai));
  if(h.redeemPotongan > 0) t += lineKV(('Tukar Poin (' + h.redeemPoin + 'p)').slice(0, is80 ? 30 : 19), '-' + fmt(h.redeemPotongan));
  t += lineKV(TT('total','TOTAL').toUpperCase(), fmt(h.totalAkhir));
  if(bayarStruk === 'Tunai'){
    t += lineKV(TT('bayar','Bayar'), fmt(bayar || 0));
    t += lineKV(TT('kembalian','Kembali'), fmt(kem || 0));
  }
  if(String(bayarStruk).toLowerCase() === 'campur' && opts && Array.isArray(opts.paymentParts) && opts.paymentParts.length){
    opts.paymentParts.forEach(pp => {
      let pv = pp.amount_sen !== undefined ? (pp.amount_sen / 100) : (Number(pp.amount) || 0);
      let ppFmt = pp && pp.mata_uang ? function(n){ return formatUangStruk(n, pp.mata_uang); } : fmt;
      t += lineKV('  - ' + (pp.metode || 'Tunai'), ppFmt(pv));
    });
  }
  if(opts && opts.loyalty && (opts.loyalty.earned > 0 || opts.loyalty.redeemed > 0)){
    t += dashLine;
    if(opts.loyalty.redeemed > 0) t += lineKV('Poin Ditukar', '-' + opts.loyalty.redeemed + ' poin');
    if(opts.loyalty.earned > 0) t += lineKV('Poin Masuk', '+' + opts.loyalty.earned + ' poin');
    if(opts.loyalty.saldo !== null && opts.loyalty.saldo !== undefined) t += lineKV('Saldo Poin', opts.loyalty.saldo + ' poin');
  }
  if(offlineWarn){
    let snapLbl = formatWaktuKasir(snapshotAtKasir || Date.now());
    t += dashLine;
    t += '! PERINGATAN OFFLINE:\n';
    t += '  Harga per ' + snapLbl + '\n';
  }
  let einvNegaraKasir = (_einvoiceConfigKasir && _einvoiceConfigKasir.negara)
    || (typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '') : '');
  let isMyWajibLocal = Boolean((opts && opts.einvoiceWajib) || (einvNegaraKasir === 'MY' && Number(h.totalAkhir) > 10000));
  if(isMyWajibLocal || (opts && opts.einvoiceMinta)){
    t += dashLine;
    if(isMyWajibLocal) t += '! ' + TT('einv_wajib_badge','WAJIB e-INVOICE (> RM10.000)') + '\n';
    if(opts && opts.einvoiceMinta){
      t += '* ' + TT('einv_minta_badge','Diminta') + ': e-Invoice\n';
      if(opts.einvoicePembeli && opts.einvoicePembeli.nama) t += '  ' + opts.einvoicePembeli.nama + '\n';
      if(opts.einvoicePembeli && opts.einvoicePembeli.tax_id){
        let einvInfoStruk = (typeof window.getEinvoiceInfoWarung === 'function')
          ? window.getEinvoiceInfoWarung(typeof KODE !== 'undefined' ? KODE : '')
          : null;
        let taxLblStruk = einvNegaraKasir === 'ID' ? 'NPWP' : (einvNegaraKasir === 'MY' ? 'TIN' : ((einvInfoStruk && einvInfoStruk.taxLabel) || 'ID Pajak'));
        t += '  ' + taxLblStruk + ': ' + opts.einvoicePembeli.tax_id + '\n';
      }
    }
  }
  let thankTxt = TT('terima_kasih','Terima kasih atas kunjungan Anda.');
  t += eqLine; t += (is80 ? centerStrukTeks(thankTxt, W) : ('  ' + thankTxt)) + '\n'; return t;
}
function hitungMeja(list, diskonTambahan){
  let subAsli = 0, subDiskon = 0;
  list.forEach(o => { let hd = hargaDiskon(o); subAsli += hd.hAsli * (o.qty || 1); subDiskon += hd.total; });
  subAsli = Math.round(subAsli * 100) / 100;
  subDiskon = Math.round(subDiskon * 100) / 100;
  let diskonMenu = Math.max(0, Math.round((subAsli - subDiskon) * 100) / 100);
  let discExtra = Math.max(0, Math.min(subDiskon, diskonTambahan || 0));
  let subSetelahDiskon = Math.max(0, Math.round((subDiskon - discExtra) * 100) / 100);
  let isTakeaway = list.length > 0 && list.every(o => o.tipe === 'takeaway' || /^(take\s*away|bungkus)$/i.test(String(o.meja || '').trim()));
  let tipeOrder = isTakeaway ? 'takeaway' : 'dine';
  let _pjkFbK2 = (typeof window.getNegaraConfig === 'function' && window.getNegaraConfig()?.pajak_label) || 'Pajak';
  let tx = typeof window.hitungPajakDanService === 'function'
    ? window.hitungPajakDanService(subSetelahDiskon, null, tipeOrder)
    : { servicePersen: 0, serviceNilai: 0, pajakPersen: 0, pajakLabel: _pjkFbK2, pajakNilai: 0, termasukPajak: false, totalAkhir: subSetelahDiskon };
  return { subAsli, subDiskon, diskonMenu, diskonTambahan: discExtra, subSetelahDiskon, tipeOrder, ...tx };
}
function lihatStruk(meja){
  let list = orderAktifMeja(meja); if(!list.length) return; let s = getKasirMeja(meja); let h = terapkanRedeemKeH(hitungMeja(list, s.diskon)); let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
  let isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let pCfg = getPrinterConfigKasir();
  strukTerakhir = buatStruk(meja, list, h, s.bayar, kem, undefined, { offlineWarning: isOffline, paperWidth: pCfg.paperWidth });
  document.getElementById('strukPrint').innerText = strukTerakhir;
  document.getElementById('strukInfo').innerText = isOffline ? (TT('struk_offline_warn','Peringatan: Mode offline — harga per') + ' ' + formatWaktuKasir(snapshotAtKasir || Date.now())) : '';
  setRawbtFallbackVisibleKasir(false);
  clearRawbtWatchKasir();
  let m = document.getElementById('modalStruk');
  applyPaperWidthModalKasir(m, pCfg.paperWidth);
  m.style.display = 'flex'; m.classList.add('open');
  _tulisKasirView({ modal: { type: 'struk', text: String(strukTerakhir || '') } });
}
function tutupStruk(){
  clearRawbtWatchKasir();
  setRawbtFallbackVisibleKasir(false);
  let m = document.getElementById('modalStruk');
  m.style.display = 'none'; m.classList.remove('open');
  _tulisKasirView({ modal: null });
}
async function salinStruk(){
  let info = document.getElementById('strukInfo');
  try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(strukTerakhir); info.innerText = TT('struk_tersalin','Struk tersalin!'); return; } }catch(e){}
  try{
    let ta = document.createElement('textarea'); ta.value = strukTerakhir; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = document.execCommand('copy'); document.body.removeChild(ta); info.innerText = ok ? TT('struk_tersalin','Struk tersalin!') : TT('struk_gagal_salin','Gagal menyalin struk.');
  }catch(e){ info.innerText = TT('struk_gagal_salin','Gagal menyalin struk.'); }
}
function kirimRawBT(opts){
  if(!strukTerakhir) return;
  clearRawbtWatchKasir();
  setRawbtFallbackVisibleKasir(false);
  let info = document.getElementById('strukInfo');
  let leftApp = false;
  let markLeft = function(){
    leftApp = true;
    clearRawbtWatchKasir();
  };
  let onVis = function(){
    if(typeof document !== 'undefined' && document.hidden) markLeft();
  };
  try{
    if(typeof document !== 'undefined' && typeof document.addEventListener === 'function'){
      document.addEventListener('visibilitychange', onVis);
    }
    if(typeof window !== 'undefined' && typeof window.addEventListener === 'function'){
      window.addEventListener('pagehide', markLeft);
      window.addEventListener('blur', markLeft);
    }
    _rawbtCleanupKasir = function(){
      if(typeof document !== 'undefined' && typeof document.removeEventListener === 'function'){
        document.removeEventListener('visibilitychange', onVis);
      }
      if(typeof window !== 'undefined' && typeof window.removeEventListener === 'function'){
        window.removeEventListener('pagehide', markLeft);
        window.removeEventListener('blur', markLeft);
      }
    };
    let b64 = btoa(unescape(encodeURIComponent(strukTerakhir + '\n\n\n')));
    location.href = 'rawbt:base64,' + b64;
    if(info){
      info.innerText = (opts && opts.auto)
        ? 'Otomatis membuka aplikasi RawBT...'
        : TT('kirim_rawbt_info','Membuka aplikasi RawBT (Printer Thermal Bluetooth)...');
    }
    _rawbtFallbackTimerKasir = setTimeout(function(){
      _rawbtFallbackTimerKasir = null;
      if(leftApp){ clearRawbtWatchKasir(); return; }
      clearRawbtWatchKasir();
      setRawbtFallbackVisibleKasir(true);
      if(info) info.innerText = KM_RAWBT_FALLBACK_MSG;
    }, 1400);
  }catch(e){
    clearRawbtWatchKasir();
    setRawbtFallbackVisibleKasir(true);
    if(info) info.innerText = KM_RAWBT_FALLBACK_MSG;
  }
}
function tutupRiwayatStrukKasir(){
  _riwayatStrukKasirOpen = false;
  let box = document.getElementById('boxRiwayatStrukKasir');
  let btn = document.getElementById('btnToggleRiwayatStrukKasir');
  if(box && box.classList){ box.classList.add('hidden'); box.classList.remove('is-open-mobile'); }
  if(btn) btn.textContent = 'Lihat ›';
  if(typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.remove('km-focus-open');
  _tulisKasirView({ riwayatOpen: false });
}
function toggleRiwayatStrukKasir(forceState){
  _riwayatStrukKasirOpen = (typeof forceState === 'boolean') ? forceState : !_riwayatStrukKasirOpen;
  let box = document.getElementById('boxRiwayatStrukKasir');
  let btn = document.getElementById('btnToggleRiwayatStrukKasir');
  let isHp = typeof window !== 'undefined' && Number(window.innerWidth || 0) > 0 && Number(window.innerWidth) <= 719;
  if(box && box.classList){
    if(_riwayatStrukKasirOpen){
      box.classList.remove('hidden');
      if(isHp){
        box.classList.add('is-open-mobile');
        if(document.body && document.body.classList) document.body.classList.add('km-focus-open');
      }
    } else {
      box.classList.add('hidden');
      box.classList.remove('is-open-mobile');
      if(document.body && document.body.classList) document.body.classList.remove('km-focus-open');
    }
  }
  if(btn) btn.textContent = _riwayatStrukKasirOpen ? 'Tutup' : 'Lihat ›';
  _tulisKasirView({ riwayatOpen: !!_riwayatStrukKasirOpen });
}
if(typeof window !== 'undefined'){ window.tutupRiwayatStrukKasir = tutupRiwayatStrukKasir; }
function renderRiwayatStrukKasir(){
  let badge = document.getElementById('badgeRiwayatStrukKasir');
  let listEl = document.getElementById('listRiwayatStrukKasir');
  let selesai = (db.orders || []).filter(o => o && o.status === 'selesai');
  let sorted = [...selesai].sort((a, b) => new Date(b.updatedAt || b.created || 0) - new Date(a.updatedAt || a.created || 0));
  let groups = [];
  let gMap = new Map();
  sorted.forEach(o => {
    let key = '';
    if(o.grup) key = 'g:' + o.grup;
    else if(o.no_struk) key = 'ns:' + o.no_struk;
    else key = 'id:' + (o.id || (o.meja + '_' + (o.created || '')));
    if(!gMap.has(key)){
      let g = { key: key, items: [] };
      gMap.set(key, g);
      groups.push(g);
    }
    gMap.get(key).items.push(o);
  });
  if(badge) badge.textContent = String(groups.length);
  _riwayatStrukKasirMap = new Map();
  if(!listEl) return;
  if(!groups.length){
    listEl.innerHTML = '<p class="muted" style="margin:0">Belum ada transaksi selesai untuk dicetak ulang.</p>';
    return;
  }
  let top = groups.slice(0, 20);
  listEl.innerHTML = top.map((grp, idx) => {
    let shortKey = 'rk_' + idx;
    _riwayatStrukKasirMap.set(shortKey, grp.items);
    let first = grp.items[0];
    let tot = Math.round(grp.items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
    let cur = grp.items.find(x => x && x.mata_uang)?.mata_uang || '';
    let totTxt = cur ? formatUangStruk(tot, cur) : FM(tot);
    let waktu = '';
    try{
      let dt = new Date(first.updatedAt || first.created || Date.now());
      if(!isNaN(dt.getTime())){
        waktu = dt.toLocaleString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() });
      }
    }catch(_){}
    let metaParts = [waktu, first.bayar || ''].filter(Boolean);
    if(first.no_struk) metaParts.unshift(first.no_struk);
    else if(first.grup) metaParts.unshift('Nota ' + first.grup);
    let ringkasItem = grp.items.map(x => `${x.menu} x${x.qty}`).join(', ');
    return `<div class="item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <div style="min-width:0;flex:1">
        <b>${esc(getGroupDisplayName(first.meja || '-'))}</b> • <b class="num">${esc(totTxt)}</b>
        <div class="muted" style="font-size:12px;margin-top:2px">${esc(metaParts.join(' • '))}</div>
        <div class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ringkasItem)}</div>
      </div>
      <button type="button" class="btn-ghost btn-sm" onclick="cetakUlangStrukKasir('${escAttr(shortKey)}')">Cetak Ulang</button>
    </div>`;
  }).join('');
}
function cetakUlangStrukKasir(shortKey){
  let items = _riwayatStrukKasirMap.get(shortKey);
  if(!items || !items.length) return;
  let first = items[0];
  let meja = first.meja || '-';
  let subDiskon = Math.round(items.reduce((a, x) => a + (Number(x.total) || 0), 0) * 100) / 100;
  let isTakeaway = items.every(o => o.tipe === 'takeaway' || /^(take\s*away|bungkus)$/i.test(String(o.meja || '').trim()));
  let h = {
    subAsli: subDiskon,
    subDiskon: subDiskon,
    diskonMenu: 0,
    diskonTambahan: 0,
    servicePersen: 0,
    serviceNilai: 0,
    pajakPersen: 0,
    pajakLabel: '',
    pajakNilai: 0,
    termasukPajak: false,
    redeemPotongan: 0,
    redeemPoin: 0,
    totalAkhir: subDiskon,
    tipeOrder: isTakeaway ? 'takeaway' : 'dine'
  };
  let cur = items.find(x => x && x.mata_uang)?.mata_uang || '';
  let noStruk = items.find(x => x && x.no_struk)?.no_struk || '';
  let uniqBayar = [...new Set(items.map(x => String((x && x.bayar) || '').trim()).filter(Boolean))];
  let bayarLbl = uniqBayar.length === 1 ? uniqBayar[0] : (first.bayar || bayarDipilih);
  let allParts = [];
  items.forEach(x => { if(Array.isArray(x.payment_parts) && x.payment_parts.length) allParts = allParts.concat(x.payment_parts); });
  let pCfg = getPrinterConfigKasir();
  strukTerakhir = buatStruk(meja, items, h, subDiskon, 0, 'CETAK ULANG', {
    mataUang: cur,
    bayar: bayarLbl,
    kasir: first.kasir || '-',
    noStruk: noStruk,
    paymentParts: allParts,
    einvoiceMinta: items.some(x => Number(x.einvoice_minta) === 1),
    einvoiceWajib: items.some(x => Number(x.einvoice_wajib) === 1),
    tanggal: first.updatedAt || first.created || '',
    paperWidth: pCfg.paperWidth,
    useHistoricalTotal: true
  });
  let pEl = document.getElementById('strukPrint');
  if(pEl) pEl.innerText = strukTerakhir;
  let infoEl = document.getElementById('strukInfo');
  if(infoEl) infoEl.innerText = 'Cetak ulang struk ' + getGroupDisplayName(meja) + (noStruk ? ' (' + noStruk + ')' : '') + '. Pilih RawBT, Print, atau Salin.';
  setRawbtFallbackVisibleKasir(false);
  clearRawbtWatchKasir();
  let m = document.getElementById('modalStruk');
  if(m){
    applyPaperWidthModalKasir(m, pCfg.paperWidth);
    m.style.display = 'flex';
    m.classList.add('open');
  }
}

async function selesaiMeja(meja, idx){
  if(_sedangLunas) return;
  if(!stafKasirDipilih){
    let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
    if(stafList.length){ stafKasirDipilih = stafList[0].n; }
    else { stafKasirDipilih = 'Kasir'; }
  }
  let list = orderAktifMeja(meja); if(!list.length) return;
  let s = getKasirMeja(meja); let h = terapkanRedeemKeH(hitungMeja(list, s.diskon));
  if(h.redeemError){
    setMsgKasir(h.redeemError, true);
    return;
  }
  if(bayarDipilih === 'Tunai' && s.bayar < h.totalAkhir){
    setMsgKasir(TT('uang_kurang','Uang kurang!') + ' Total ' + FM(h.totalAkhir), true);
    return;
  }
  let campurState = null;
  if(bayarDipilih === 'Campur'){
    campurState = hitungCampurState(s.campurRows, h.totalAkhir);
    if(!campurState.isPas){
      setMsgKasir(TT('bayar_campur_belum_pas','Total bayar campur belum pas dengan') + ' ' + FM(h.totalAkhir) + '. ' + TT('bayar_campur_sisa','Sisa') + ': ' + FM(campurState.sisa), true);
      return;
    }
    if(!navigator.onLine){
      setMsgKasir(TT('bayar_campur_online_err','Bayar Campur butuh koneksi online agar rincian tersimpan.'), true);
      return;
    }
  }
  _sedangLunas = true;
  let btnLunas = idx !== undefined ? document.getElementById('btnLunas_' + idx) : null;
  if(btnLunas){ btnLunas.disabled = true; btnLunas.textContent = TT('memproses','Memproses...'); }
  try{
    _lastPriceNoticesKasir = [];
    resetLoyaltyKasirResult();
    let custPhoneKasir = bacaPhoneLoyaltyKasir();
    let einvInfo = bacaEinvoiceInputKasir();
    if(einvInfo.error){
      setMsgKasir(einvInfo.error, true);
      return;
    }
    let checkoutKeyKasir = 'CHK_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 7).toUpperCase();
    let assignedNoStruk = '';
    let assignedEinvoiceWajib = 0;
    let redeemPoinKasir = h.redeemPoin || 0;
    let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
    let sisaDiskonManual = h.diskonTambahan || 0;
    let isOffline = !navigator.onLine;
    let serverTotalAktual = 0;
    let usedParts = [];
    let itemPlans = [];
    for(let i = 0; i < list.length; i++){
      let o = list[i]; let hd = hargaDiskon(o);
      let itemDiscManual = 0;
      if(sisaDiskonManual > 0){
        if(i === list.length - 1){
          itemDiscManual = Math.max(0, Math.min(hd.total, Math.round(sisaDiskonManual * 100) / 100));
        } else {
          let share = h.subDiskon > 0 ? (hd.total / h.subDiskon) : (1 / list.length);
          itemDiscManual = Math.max(0, Math.min(hd.total, Math.round((h.diskonTambahan || 0) * share * 100) / 100));
          sisaDiskonManual = Math.max(0, Math.round((sisaDiskonManual - itemDiscManual) * 100) / 100);
        }
      }
      let itemCalc = hitungRincianItemDenganDiskonKasir(hd.total, itemDiscManual, h.tipeOrder);
      itemPlans.push({ o, hd, itemDiscManual, totalFinal: itemCalc.totalAkhir });
    }
    let largestIdx = 0;
    for(let i = 1; i < itemPlans.length; i++){
      if(itemPlans[i].totalFinal > itemPlans[largestIdx].totalFinal) largestIdx = i;
    }
    let useMultiRedeemViaMixed = bayarDipilih !== 'Campur'
      && redeemPoinKasir > 0
      && itemPlans.length > 1
      && itemPlans[largestIdx].totalFinal + 0.001 < h.redeemPotongan
      && h.totalAkhir > 0
      && daftarMetodeCampurKasir().indexOf(bayarDipilih) !== -1;

    if(bayarDipilih === 'Campur' || useMultiRedeemViaMixed){
      let mixItems = itemPlans.map(p => {
        let itPayload = { id: p.o.id };
        if(p.itemDiscManual > 0) itPayload.diskon_manual = String(p.itemDiscManual);
        return itPayload;
      });
      let partsToSend = bayarDipilih === 'Campur'
        ? campurState.validRows.map(r => ({ metode: r.metode, amount_sen: r.amount_sen }))
        : [{ metode: bayarDipilih, amount_sen: Math.round(h.totalAkhir * 100) }];
      let mixPayload = {
        kode_warung: KODE,
        kasir: stafKasirDipilih,
        checkout_key: checkoutKeyKasir,
        items: mixItems,
        payment_parts: partsToSend,
      };
      if(einvInfo.minta){ mixPayload.einvoice_minta = true; mixPayload.einvoice_pembeli = einvInfo.pembeli; }
      if(custPhoneKasir) mixPayload.customer_phone = custPhoneKasir;
      if(redeemPoinKasir > 0) mixPayload.redeem_poin = redeemPoinKasir;
      let mixRes = await apiPost('/api/order/pay-mixed', mixPayload);
      if(mixRes && mixRes.no_struk) assignedNoStruk = String(mixRes.no_struk);
      if(mixRes && Number(mixRes.einvoice_wajib) === 1) assignedEinvoiceWajib = 1;
      catatLoyaltyKasir(mixRes);
      usedParts = Array.isArray(mixRes && mixRes.payment_parts) ? mixRes.payment_parts : partsToSend;
      serverTotalAktual = (mixRes && mixRes.total !== undefined) ? toAngka(mixRes.total) : h.totalAkhir;
      if(Math.abs(serverTotalAktual - h.totalAkhir) > 0.01){
        h = { ...h, totalAkhir: serverTotalAktual };
      }
    } else if (!isOffline && typeof apiPost === 'function') {
      let batchItems = itemPlans.map(function(p, i){
        let isRedeemTarget = redeemPoinKasir > 0 && i === largestIdx;
        let expectedSendTotal = isRedeemTarget ? Math.max(0, Math.round((p.totalFinal - h.redeemPotongan) * 100) / 100) : p.totalFinal;
        let itPayload = { id: p.o.id, expected_total: String(expectedSendTotal) };
        if(p.itemDiscManual > 0) itPayload.diskon_manual = String(p.itemDiscManual);
        return itPayload;
      });
      let batchPayload = {
        kode_warung: KODE,
        status: 'selesai',
        kasir: stafKasirDipilih,
        bayar: bayarDipilih,
        checkout_key: checkoutKeyKasir,
        items: batchItems,
      };
      if(einvInfo.minta){ batchPayload.einvoice_minta = true; batchPayload.einvoice_pembeli = einvInfo.pembeli; }
      if(custPhoneKasir) batchPayload.customer_phone = custPhoneKasir;
      if(redeemPoinKasir > 0) batchPayload.redeem_poin = redeemPoinKasir;
      let batchRes = await apiPost('/api/order/update-batch', batchPayload);
      if(batchRes && batchRes.no_struk) assignedNoStruk = String(batchRes.no_struk);
      if(batchRes && Number(batchRes.einvoice_wajib) === 1) assignedEinvoiceWajib = 1;
      if(batchRes && batchRes.loyalty) catatLoyaltyKasir(batchRes);
      let returnedRows = Array.isArray(batchRes && batchRes.rows) ? batchRes.rows : [];
      let returnedMap = new Map(returnedRows.map(function(r){ return [String((r && (r.id || r.$id)) || ''), r]; }));
      for(let i = 0; i < itemPlans.length; i++){
        let { o, totalFinal } = itemPlans[i];
        let isRedeemTarget = redeemPoinKasir > 0 && i === largestIdx;
        let expectedSendTotal = isRedeemTarget ? Math.max(0, Math.round((totalFinal - h.redeemPotongan) * 100) / 100) : totalFinal;
        let updatedRow = returnedMap.get(String(o.id));
        let savedTotal = (updatedRow && updatedRow.total !== undefined) ? toAngka(updatedRow.total) : expectedSendTotal;
        if(redeemPoinKasir <= 0 && updatedRow && Math.abs(savedTotal - expectedSendTotal) > 0.01){
          let diffTxt = 'Total ' + o.menu + ' diperbarui server: ' + FM(savedTotal) + ' (sebelumnya ' + FM(expectedSendTotal) + ').';
          if(_lastPriceNoticesKasir.indexOf(diffTxt) === -1) _lastPriceNoticesKasir.push(diffTxt);
        }
        serverTotalAktual = Math.round((serverTotalAktual + savedTotal) * 100) / 100;
      }
      if(batchRes && batchRes.total !== undefined){
        serverTotalAktual = toAngka(batchRes.total);
      }
      if(redeemPoinKasir > 0 && Math.abs(serverTotalAktual - h.totalAkhir) > 0.01){
        let diffTxt = 'Total pesanan diperbarui server: ' + FM(serverTotalAktual) + ' (sebelumnya ' + FM(h.totalAkhir) + ').';
        if(_lastPriceNoticesKasir.indexOf(diffTxt) === -1) _lastPriceNoticesKasir.push(diffTxt);
      }
    } else {
      for(let i = 0; i < itemPlans.length; i++){
        let { o, hd, itemDiscManual, totalFinal } = itemPlans[i];
        let isRedeemTarget = redeemPoinKasir > 0 && i === largestIdx;
        let expectedSendTotal = isRedeemTarget ? Math.max(0, Math.round((totalFinal - h.redeemPotongan) * 100) / 100) : totalFinal;
        let updPayload = { status: 'selesai', kasir: stafKasirDipilih, bayar: bayarDipilih, checkout_key: checkoutKeyKasir, total: String(expectedSendTotal), harga_asli: Math.round(hd.hAsli * 100) / 100, diskon: hd.disc };
        if(einvInfo.minta){ updPayload.einvoice_minta = true; updPayload.einvoice_pembeli = einvInfo.pembeli; }
        if(itemDiscManual > 0) updPayload.diskon_manual = String(itemDiscManual);
        if(custPhoneKasir) updPayload.customer_phone = custPhoneKasir;
        if(isRedeemTarget) updPayload.redeem_poin = redeemPoinKasir;
        let updatedRow = await updDocAman('orders', o.id, updPayload);
        if(updatedRow && updatedRow.no_struk) assignedNoStruk = String(updatedRow.no_struk);
        if(updatedRow && Number(updatedRow.einvoice_wajib) === 1) assignedEinvoiceWajib = 1;
        let savedTotal = (updatedRow && !updatedRow._offline && updatedRow.total !== undefined) ? toAngka(updatedRow.total) : expectedSendTotal;
        if(updatedRow && !updatedRow._offline && Math.abs(savedTotal - expectedSendTotal) > 0.01){
          let diffTxt = 'Total ' + o.menu + ' diperbarui server: ' + FM(savedTotal) + ' (sebelumnya ' + FM(expectedSendTotal) + ').';
          if(_lastPriceNoticesKasir.indexOf(diffTxt) === -1) _lastPriceNoticesKasir.push(diffTxt);
        }
        serverTotalAktual = Math.round((serverTotalAktual + savedTotal) * 100) / 100;
      }
    }
    let noticeStr = _lastPriceNoticesKasir.join(' ');
    let loyaltyToast = formatLoyaltyToastKasir();
    sinkronSaldoLoyaltySetelahBayar();
    if(noticeStr && Math.abs(serverTotalAktual - h.totalAkhir) > 0.01){
      h = { ...h, totalAkhir: serverTotalAktual };
      kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
    }
    let bayarLogLabel = bayarDipilih === 'Campur'
      ? ('Campur (' + usedParts.map(p => p.metode + ' ' + FM(p.amount_sen !== undefined ? p.amount_sen / 100 : p.amount)).join(', ') + ')')
      : bayarDipilih;
    await tulisLogKasir('LUNAS_MEJA', meja + ' total ' + FM(h.totalAkhir) + (h.pajakNilai > 0 ? ' (' + h.pajakLabel + ' ' + FM(h.pajakNilai) + ')' : '') + (h.redeemPotongan > 0 ? ' tukar ' + h.redeemPoin + 'p (-' + FM(h.redeemPotongan) + ')' : '') + ' bayar ' + bayarLogLabel);
    if(typeof kirimCustomerDisplayBayarKasir === 'function'){
      kirimCustomerDisplayBayarKasir('lunas', list, h, bayarDipilih === 'Tunai' ? s.bayar : h.totalAkhir, kem);
    }
    let pCfgLunas = getPrinterConfigKasir();
    strukTerakhir = buatStruk(meja, list, h, s.bayar, kem, undefined, { paymentParts: usedParts, loyalty: _lastLoyaltyKasir, noStruk: assignedNoStruk, einvoiceMinta: einvInfo.minta, einvoicePembeli: einvInfo.pembeli, einvoiceWajib: assignedEinvoiceWajib, paperWidth: pCfgLunas.paperWidth });
    resetEinvoiceInputKasir();
    delete kasirState[meja];
    if(isOffline){ db.orders = db.orders.map(x => list.some(l => l.id === x.id) ? { ...x, status: 'selesai', total: h.totalAkhir / list.length, bayar: bayarDipilih, kasir: stafKasirDipilih } : x); renderKasir(); }
    else { await loadAll(renderKasir, 'orders'); }
    document.getElementById('strukPrint').innerText = strukTerakhir;
    setRawbtFallbackVisibleKasir(false);
    clearRawbtWatchKasir();
    let m = document.getElementById('modalStruk'); applyPaperWidthModalKasir(m, pCfgLunas.paperWidth); m.style.display = 'flex'; m.classList.add('open');
    document.getElementById('strukInfo').innerText = (isOffline ? meja + ' ' + TT('lunas_offline_msg','lunas OFFLINE! Akan terkirim pas online.') : meja + ' ' + TT('lunas','lunas') + '! ' + (bayarDipilih === 'Tunai' ? TT('kembalian','Kembalian') + ' ' + FM(kem) : '(' + bayarLogLabel + ')')) + (loyaltyToast ? ' • ' + loyaltyToast : '') + (noticeStr ? ' • ' + noticeStr : '');
    setMsgKasir((noticeStr ? (meja + ' ' + TT('lunas','lunas') + '. ' + noticeStr) : (meja + ' ' + TT('lunas','lunas') + ' (' + bayarLogLabel + ').')) + (loyaltyToast ? ' ' + loyaltyToast : ''), !!noticeStr);
    if(loyaltyToast){
      let loyInfoEl = document.getElementById('kasirLoyaltyInfo');
      if(loyInfoEl) loyInfoEl.textContent = loyaltyToast;
    }
    if(pCfgLunas.autoRawBT){
      setTimeout(function(){ kirimRawBT({ auto: true }); }, 150);
    }
  }catch(e){
    let isNetPayErr = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(String((e && e.data && e.data.error) || (e && e.message) || '')) || (e && Number(e.status) >= 500);
    if(isNetPayErr){
      setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_bayar','Gagal memproses pembayaran.')), true);
    }else{
      let errMsg = formatErrorHargaKasir(e, TT('gagal_bayar','Gagal memproses pembayaran.'));
      setMsgKasir(TT('gagal_bayar','Gagal memproses pembayaran.') + ' ' + errMsg, true);
    }
    if(navigator.onLine) await loadAll(renderKasir).catch(() => {});
  }finally{
    _sedangLunas = false;
    if(btnLunas){
      let curH = terapkanRedeemKeH(hitungMeja(list, s.diskon));
      btnLunas.disabled = (bayarDipilih === 'Campur' && !hitungCampurState(getKasirMeja(meja).campurRows, curH.totalAkhir).isPas);
      btnLunas.textContent = TT('lunas','Lunas');
    }
  }
}

async function batalOrder(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'selesai' || o.status === 'batal') return;
  let sebab = typeof window.pilihAlasanBatal === 'function'
    ? await window.pilihAlasanBatal({ judul: TT('alasan_batal_order', 'Alasan Batal Order'), deskripsi: o.meja + ' - ' + o.menu + ' x' + o.qty })
    : '';
  if(!sebab) return;
  try{
    await updDocAman('orders', id, { status: 'batal', sebab: sebab });
  }catch(e){
    setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_batal_order','Gagal membatalkan pesanan.')), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderKasir).catch(() => {});
    return;
  }
  if(navigator.onLine) await tulisLogKasir('BATAL_ORDER', o.meja + ' - ' + o.menu + ' x' + o.qty + ' (' + sebab + ')');
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'batal', sebab: sebab, dibatalkan_oleh: (stafKasirDipilih || 'Kasir') + ' (kasir)' } : x); renderKasir(); } else { await loadAll(renderKasir); }
}

// ---------- PINDAH MEJA ----------
let _mejaPindahAsal = '';
function bukaPindahMeja(mejaAsal){
  _mejaPindahAsal = mejaAsal;
  let sel = document.getElementById('pindahTujuan');
  let title = document.getElementById('pindahTitle');
  if(title) title.innerText = TT('pindah_meja','Pindah Meja') + ': ' + mejaAsal;
  let listMeja = db.mejas.map(m => m.nama).filter(n => n !== mejaAsal);
  if(!listMeja.length){ alert(TT('tidak_ada_meja_lain','Tidak ada meja lain tersedia.')); return; }
  sel.innerHTML = listMeja.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  let m = document.getElementById('modalPindah'); m.style.display = 'flex'; m.classList.add('open');
}
function tutupPindahMeja(){
  let m = document.getElementById('modalPindah'); m.style.display = 'none'; m.classList.remove('open');
}
async function kosongkanMejaKasir(meja){
  let namaMeja = String(meja || '').trim();
  if(!namaMeja) return;
  if(!navigator.onLine){ setMsgKasir('Tidak ada koneksi internet untuk mengosongkan meja.', true); return; }
  try{
    let res = await apiPost('/api/meja/kosongkan', { kode_warung: KODE, meja: namaMeja, konfirmasi: false });
    if(res && res.ok){
      setMsgKasir(namaMeja + ' sudah dikosongkan.', false);
      await loadAll(renderKasir);
    }
  }catch(e){
    if(e && e.status === 409 && e.data && e.data.needsConfirm){
      let pesan = e.data.message || (namaMeja + ' masih ada order yang belum diantar. Yakin kosongkan?');
      if(!confirm(pesan)) return;
      try{
        let res2 = await apiPost('/api/meja/kosongkan', { kode_warung: KODE, meja: namaMeja, konfirmasi: true });
        if(res2 && res2.ok){
          setMsgKasir(namaMeja + ' berhasil dikosongkan (' + (res2.closedCount || 0) + ' order ditutup).', false);
          await loadAll(renderKasir);
        }
      }catch(e2){
        setMsgKasir(formatErrJaringanUmumKasir(e2, 'Gagal mengosongkan ' + namaMeja + '.'), true);
      }
      return;
    }
    setMsgKasir(formatErrJaringanUmumKasir(e, 'Gagal mengosongkan ' + namaMeja + '.'), true);
  }
}

async function konfirmasiPindahMeja(){
  let tujuan = (document.getElementById('pindahTujuan') || {}).value;
  if(!_mejaPindahAsal || !tujuan) return;
  let list = orderAktifMeja(_mejaPindahAsal);
  if(!list.length){ tutupPindahMeja(); return; }
  try{
    for(let o of list){
      await updDocAman('orders', o.id, { meja: tujuan });
    }
  }catch(e){
    tutupPindahMeja();
    setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_pindah_meja','Gagal memindahkan meja.')), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderKasir).catch(() => {});
    return;
  }
  if(kasirState[_mejaPindahAsal]){ delete kasirState[_mejaPindahAsal]; }
  if(navigator.onLine) await tulisLogKasir('PINDAH_MEJA', _mejaPindahAsal + ' -> ' + tujuan + ' (' + list.length + ' item)');
  tutupPindahMeja();
  setMsgKasir(_mejaPindahAsal + ' dipindahkan ke ' + tujuan + '.', false);
  if(!navigator.onLine){
    db.orders = db.orders.map(x => list.some(l => l.id === x.id) ? { ...x, meja: tujuan } : x);
    renderKasir();
  } else {
    await loadAll(renderKasir);
  }
}

// ---------- GABUNG / PISAH MEJA ----------
function bukaGabungMeja(){
  let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
  let perMeja = {};
  aktif.forEach(o => {
    if(getActiveGroupByMeja(o.meja)) return;
    if(!perMeja[o.meja]) perMeja[o.meja] = 0;
    perMeja[o.meja] += hargaDiskon(o).total;
  });
  let mejaTersedia = Object.keys(perMeja);
  let errEl = document.getElementById('gabungErrorMsg');
  if(errEl) errEl.textContent = '';
  let namaEl = document.getElementById('gabungNamaInput');
  if(namaEl) namaEl.value = '';
  let listEl = document.getElementById('gabungMejaList');
  if(listEl){
    if(mejaTersedia.length < 2){
      listEl.innerHTML = '<p class="muted" style="margin:4px 0">Minimal butuh 2 meja aktif yang belum digabung.</p>';
    } else {
      listEl.innerHTML = mejaTersedia.map(m => `<div class="item" style="align-items:center"><label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer"><input type="checkbox" class="gabung-chk" value="${escAttr(m)}" style="width:auto"> <span><b>${esc(m)}</b></span></label><span class="num muted">${FM(perMeja[m])}</span></div>`).join('');
    }
  }
  let btn = document.getElementById('btnKonfirmasiGabung');
  if(btn) btn.disabled = mejaTersedia.length < 2;
  let modal = document.getElementById('modalGabung');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupGabungMeja(){
  let modal = document.getElementById('modalGabung');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmasiGabungMeja(){
  let errEl = document.getElementById('gabungErrorMsg');
  if(errEl) errEl.textContent = '';
  let selected = [];
  document.querySelectorAll('.gabung-chk:checked').forEach(el => {
    let val = String(el.value || '').trim();
    if(val) selected.push(val);
  });
  if(selected.length < 2){
    if(errEl) errEl.textContent = TT('gabung_min_2_err','Pilih minimal 2 meja untuk digabung.');
    return;
  }
  let namaGrup = String((document.getElementById('gabungNamaInput') || {}).value || '').trim();
  let btn = document.getElementById('btnKonfirmasiGabung');
  if(btn){ btn.disabled = true; btn.textContent = TT('menggabung','Menggabung...'); }
  try{
    let res = await apiPost('/api/table-group/create', {
      kode_warung: KODE,
      meja_list: selected,
      nama_grup: namaGrup,
    });
    await tulisLogKasir('GABUNG_MEJA', (res && res.row ? res.row.nama_grup : selected.join(' + ')) + ' (' + selected.join(', ') + ')');
    tutupGabungMeja();
    setMsgKasir(TT('gabung_meja','Gabung Meja') + ': ' + (res && res.row ? res.row.nama_grup : selected.join(' + ')), false);
    await loadAll(renderKasir, 'orders');
  }catch(e){
    let msg = formatErrJaringanUmumKasir(e, TT('gagal_gabung','Gagal menggabung meja.'));
    if(errEl) errEl.textContent = msg;
    setMsgKasir(msg, true);
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = TT('gabungkan','Gabungkan'); }
  }
}
async function pisahMejaGrup(groupId, namaGrup){
  if(!groupId) return;
  try{
    await apiPost('/api/table-group/dissolve', { kode_warung: KODE, id: groupId });
    await tulisLogKasir('PISAH_MEJA', namaGrup || groupId);
    setMsgKasir(TT('gabung_meja','Gabung Meja') + ' "' + (namaGrup || '') + '" — ' + TT('berhasil','berhasil'), false);
    await loadAll(renderKasir, 'orders');
  }catch(e){
    setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_pisah','Gagal memisahkan meja.')), true);
  }
}

// ---------- SPLIT BILL (PISAH NOTA) ----------
let _splitMeja = '';
let _splitCampurRows = defaultCampurRows();
function bukaSplitBill(meja){
  _splitMeja = meja;
  _splitCampurRows = defaultCampurRows();
  let list = orderAktifMeja(meja);
  if(!list.length) return;
  document.getElementById('splitTitle').innerText = TT('split_bill','Split Bill') + ' • ' + meja;
  document.getElementById('splitDiskon').value = '';
  document.getElementById('splitBayarInp').value = '';
  document.getElementById('splitItemsArea').innerHTML = list.map((o, i) => {
    let hd = hargaDiskon(o);
    return `<div class="item" style="align-items:center"><label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer"><input type="checkbox" class="split-chk" data-id="${o.id}" onchange="hitungSplitPreview()" style="width:auto" checked> <span><b>${esc(o.menu)}</b>${o.varian ? ' [' + esc(o.varian) + ']' : ''} (${FM(hd.hAkhir)})</span></label>${o.qty > 1 ? `<input type="number" class="split-qty" data-id="${o.id}" min="1" max="${o.qty}" value="${o.qty}" oninput="hitungSplitPreview()" style="width:68px;text-align:center">` : `<span class="muted">x1</span><input type="hidden" class="split-qty" data-id="${o.id}" value="1">`}</div>`;
  }).join('');
  hitungSplitPreview();
  let m = document.getElementById('modalSplit'); m.style.display = 'flex'; m.classList.add('open');
}
function tutupSplitBill(){
  let m = document.getElementById('modalSplit'); m.style.display = 'none'; m.classList.remove('open');
}
function ambilPilihanSplit(){
  let list = orderAktifMeja(_splitMeja);
  let chosen = [];
  document.querySelectorAll('.split-chk').forEach(chk => {
    if(!chk.checked) return;
    let id = chk.getAttribute('data-id');
    let orig = list.find(x => x.id === id);
    if(!orig) return;
    let qEl = document.querySelector(`.split-qty[data-id="${id}"]`);
    let qVal = Math.max(1, Math.min(orig.qty, parseInt(qEl ? qEl.value : orig.qty, 10) || 1));
    chosen.push({ orig: orig, qtyBayar: qVal });
  });
  return chosen;
}
function hitungSplitPreview(){
  let chosen = ambilPilihanSplit();
  let virtualList = chosen.map(c => ({ ...c.orig, qty: c.qtyBayar }));
  let disc = Math.max(0, toAngka((document.getElementById('splitDiskon') || {}).value || 0));
  let h = terapkanRedeemKeH(hitungMeja(virtualList, disc));
  let info = document.getElementById('splitTotalInfo');
  let rincian = [];
  if(h.serviceNilai > 0) rincian.push('Service ' + FM(h.serviceNilai));
  if(h.pajakNilai > 0) rincian.push(h.pajakLabel + ' ' + FM(h.pajakNilai));
  if(h.redeemPotongan > 0) rincian.push('Tukar ' + h.redeemPoin + ' poin: -' + FM(h.redeemPotongan));
  info.innerText = TT('total','TOTAL') + ' Split: ' + FM(h.totalAkhir) + (rincian.length ? ' (' + rincian.join(', ') + ')' : '');
  let bayarArea = document.getElementById('splitBayarArea');
  if(bayarArea) bayarArea.style.display = bayarDipilih === 'Tunai' ? 'block' : 'none';
  let campurArea = document.getElementById('splitCampurArea');
  let campurState = null;
  if(campurArea){
    if(bayarDipilih === 'Campur'){
      campurArea.classList.remove('hidden');
      campurArea.innerHTML = renderCampurBlockHtml('split', '', _splitCampurRows, h.totalAkhir, -1);
      campurState = hitungCampurState(_splitCampurRows, h.totalAkhir);
    } else {
      campurArea.classList.add('hidden');
      campurArea.innerHTML = '';
    }
  }
  let btnSplit = document.getElementById('btnProsesSplit');
  if(btnSplit && !_sedangLunas){
    btnSplit.disabled = (bayarDipilih === 'Campur' && (!campurState || !campurState.isPas));
  }
  let bayarVal = toAngka((document.getElementById('splitBayarInp') || {}).value || 0);
  let kemInfo = document.getElementById('splitKembalianInfo');
  if(kemInfo && bayarDipilih === 'Tunai'){
    if(!bayarVal) kemInfo.innerText = TT('isi_uang_bayar','Isi uang bayar dulu');
    else if(bayarVal < h.totalAkhir) kemInfo.innerText = TT('kurang','Kurang') + ' ' + FM(h.totalAkhir - bayarVal);
    else kemInfo.innerText = TT('kembalian','Kembalian') + ' ' + FM(bayarVal - h.totalAkhir);
  }
  return { chosen, virtualList, h, bayarVal, campurState };
}
async function prosesSplitBill(){
  if(_sedangLunas) return;
  let { chosen, virtualList, h, bayarVal, campurState } = hitungSplitPreview();
  if(!chosen.length){ alert(TT('pilih','Pilih') + ' item!'); return; }
  if(h.redeemError){ alert(h.redeemError); return; }
  if(bayarDipilih === 'Tunai' && bayarVal < h.totalAkhir){ alert(TT('uang_kurang','Uang kurang!') + ' Total ' + FM(h.totalAkhir)); return; }
  if(bayarDipilih === 'Campur'){
    if(!campurState || !campurState.isPas){
      alert(TT('bayar_campur_harus_pas','Total bayar campur harus pas dengan') + ' ' + FM(h.totalAkhir) + '. ' + TT('bayar_campur_sisa','Sisa') + ': ' + FM(campurState ? campurState.sisa : h.totalAkhir));
      return;
    }
    if(!navigator.onLine){
      alert(TT('bayar_campur_online_err','Bayar Campur butuh koneksi online agar rincian tersimpan.'));
      return;
    }
  }
  if(!stafKasirDipilih){
    let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
    stafKasirDipilih = stafList.length ? stafList[0].n : 'Kasir';
  }
  _sedangLunas = true;
  let btn = document.getElementById('btnProsesSplit');
  if(btn){ btn.disabled = true; btn.textContent = TT('memproses','Memproses...'); }
  try{
    _lastPriceNoticesKasir = [];
    let einvSplitInfo = bacaEinvoiceInputKasir();
    if(einvSplitInfo.error){
      setMsgKasir(einvSplitInfo.error, true);
      return;
    }
    let splitCheckoutKey = 'SPL_' + Date.now().toString(36).toUpperCase() + '_' + Math.random().toString(36).slice(2, 7).toUpperCase();
    let splitAssignedNoStruk = '';
    let splitAssignedEinvoiceWajib = 0;
    let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((bayarVal - h.totalAkhir) * 100) / 100) : 0;
    let sisaDiskonManual = h.diskonTambahan || 0;
    let serverSplitTotal = 0;
    let usedSplitParts = bayarDipilih === 'Campur' ? campurState.validRows : [];
    let splitRedeemPoin = h.redeemPoin || 0;
    let planned = [];
    for(let i = 0; i < chosen.length; i++){
      let c = chosen[i];
      let o = c.orig;
      let hd = hargaDiskon(o);
      let partTotalBeforeTax = Math.round(hd.hAkhir * c.qtyBayar * 100) / 100;
      let itemDiscManual = 0;
      if(sisaDiskonManual > 0){
        if(i === chosen.length - 1){
          itemDiscManual = Math.max(0, Math.min(partTotalBeforeTax, Math.round(sisaDiskonManual * 100) / 100));
        } else {
          let share = h.subDiskon > 0 ? (partTotalBeforeTax / h.subDiskon) : (1 / chosen.length);
          itemDiscManual = Math.max(0, Math.min(partTotalBeforeTax, Math.round((h.diskonTambahan || 0) * share * 100) / 100));
          sisaDiskonManual = Math.max(0, Math.round((sisaDiskonManual - itemDiscManual) * 100) / 100);
        }
      }
      let itemCalc = hitungRincianItemDenganDiskonKasir(partTotalBeforeTax, itemDiscManual, h.tipeOrder);
      planned.push({ c, o, hd, itemDiscManual, paidTotal: itemCalc.totalAkhir, totalSen: Math.round(itemCalc.totalAkhir * 100) });
    }
    let splitLargestIdx = 0;
    for(let i = 1; i < planned.length; i++){
      if(planned[i].totalSen > planned[splitLargestIdx].totalSen) splitLargestIdx = i;
    }
    let splitRedeemUsed = false;
    resetLoyaltyKasirResult();
    let splitPhoneKasir = bacaPhoneLoyaltyKasir();
    if(bayarDipilih === 'Campur'){
      let adjustedPlanned = planned.map(pl => ({ ...pl }));
      let fullRedeemSen = h.redeemPotonganSen || 0;
      if(fullRedeemSen > 0 && adjustedPlanned.length){
        adjustedPlanned[splitLargestIdx].totalSen = Math.max(0, adjustedPlanned[splitLargestIdx].totalSen - fullRedeemSen);
        adjustedPlanned[splitLargestIdx].paidTotal = Math.round(adjustedPlanned[splitLargestIdx].totalSen) / 100;
      }
      let allocs = allocatePartsLocalSen(adjustedPlanned, usedSplitParts);
      let fullPlanned = [];
      for(let i = 0; i < adjustedPlanned.length; i++){
        let pl = adjustedPlanned[i];
        let oParts = allocs[i] || [];
        let applyHere = splitRedeemPoin > 0 && !splitRedeemUsed && i === splitLargestIdx;
        if(pl.c.qtyBayar < pl.o.qty){
          let sisaQty = pl.o.qty - pl.c.qtyBayar;
          let sisaTotal = Math.round(pl.hd.hAkhir * sisaQty * 100) / 100;
          let origMeta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(pl.o.rawItems) : {};
          if(pl.o.grup && !origMeta.g) origMeta.g = pl.o.grup;
          let splitItems = (typeof window.buildOrderMeta === 'function' && Object.keys(origMeta).length)
            ? window.buildOrderMeta(origMeta)
            : (pl.o.rawItems || '');
          let splitRid = makeRowId();
          let spPayload = {
            kode_warung: KODE,
            id: pl.o.id,
            qtyBayar: pl.c.qtyBayar,
            rowId: splitRid,
            kasir: stafKasirDipilih,
            bayar: 'Campur',
            payment_parts: oParts.map(p => ({ metode: p.metode, amount_sen: p.amount_sen })),
            total: String(pl.paidTotal),
            sisaTotal: String(sisaTotal),
            harga_asli: Math.round((Number(pl.hd.hAsli) || 0) * 100) / 100,
            diskon: pl.hd.disc,
            items: splitItems,
            checkout_key: splitCheckoutKey
          };
          if(einvSplitInfo.minta){ spPayload.einvoice_minta = true; spPayload.einvoice_pembeli = einvSplitInfo.pembeli; }
          if(pl.itemDiscManual > 0) spPayload.diskon_manual = String(pl.itemDiscManual);
          if(splitPhoneKasir) spPayload.customer_phone = splitPhoneKasir;
          if(applyHere){ spPayload.redeem_poin = splitRedeemPoin; splitRedeemUsed = true; }
          let spRes = await apiPost('/api/order/split', spPayload);
          if(spRes && spRes.no_struk) splitAssignedNoStruk = String(spRes.no_struk);
          if(spRes && spRes.einvoice_wajib) splitAssignedEinvoiceWajib = 1;
          catatNoticeHargaServerKasir(spRes, pl.o.menu);
          catatLoyaltyKasir(spRes);
          let savedSplitTotal = (spRes && spRes.row && spRes.row.total !== undefined) ? toAngka(spRes.row.total) : pl.paidTotal;
          serverSplitTotal = Math.round((serverSplitTotal + savedSplitTotal) * 100) / 100;
          pl.o.qty = spRes && spRes.originalRow ? toAngka(spRes.originalRow.qty) : sisaQty;
          pl.o.total = spRes && spRes.originalRow ? toAngka(spRes.originalRow.total) : sisaTotal;
        } else {
          fullPlanned.push({ pl, oParts, applyHere });
        }
      }
      if(fullPlanned.length){
        let mergedFullMap = new Map();
        let fullItems = [];
        let applyFullRedeem = false;
        fullPlanned.forEach(({ pl, oParts, applyHere }) => {
          let itP = { id: pl.o.id };
          if(pl.itemDiscManual > 0) itP.diskon_manual = String(pl.itemDiscManual);
          fullItems.push(itP);
          if(applyHere) applyFullRedeem = true;
          oParts.forEach(p => {
            mergedFullMap.set(p.metode, (mergedFullMap.get(p.metode) || 0) + p.amount_sen);
          });
        });
        let fullParts = Array.from(mergedFullMap.entries()).map(([metode, amount_sen]) => ({ metode, amount_sen }));
        let fullMixPayload = {
          kode_warung: KODE,
          kasir: stafKasirDipilih,
          items: fullItems,
          payment_parts: fullParts,
          checkout_key: splitCheckoutKey,
        };
        if(einvSplitInfo.minta){ fullMixPayload.einvoice_minta = true; fullMixPayload.einvoice_pembeli = einvSplitInfo.pembeli; }
        if(splitPhoneKasir) fullMixPayload.customer_phone = splitPhoneKasir;
        if(applyFullRedeem && !splitRedeemUsed){ fullMixPayload.redeem_poin = splitRedeemPoin; splitRedeemUsed = true; }
        let mixRes = await apiPost('/api/order/pay-mixed', fullMixPayload);
        if(mixRes && mixRes.no_struk) splitAssignedNoStruk = String(mixRes.no_struk);
        if(mixRes && mixRes.einvoice_wajib) splitAssignedEinvoiceWajib = 1;
        catatLoyaltyKasir(mixRes);
        let savedFullTot = (mixRes && mixRes.total !== undefined) ? toAngka(mixRes.total) : 0;
        serverSplitTotal = Math.round((serverSplitTotal + savedFullTot) * 100) / 100;
      }
    } else {
      for(let i = 0; i < planned.length; i++){
        let { c, o, hd, itemDiscManual, paidTotal } = planned[i];
        let applyHere = splitRedeemPoin > 0 && !splitRedeemUsed && i === splitLargestIdx;
        let expectedPaid = applyHere ? Math.max(0, Math.round((paidTotal - (h.redeemPotongan || 0)) * 100) / 100) : paidTotal;
        if(c.qtyBayar < o.qty){
          let sisaQty = o.qty - c.qtyBayar;
          let sisaTotal = Math.round(hd.hAkhir * sisaQty * 100) / 100;
          let origMeta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(o.rawItems) : {};
          if(o.grup && !origMeta.g) origMeta.g = o.grup;
          let splitItems = (typeof window.buildOrderMeta === 'function' && Object.keys(origMeta).length)
            ? window.buildOrderMeta(origMeta)
            : (o.rawItems || '');
          let splitRid = makeRowId();
          let spPayload = {
            kode_warung: KODE,
            id: o.id,
            qtyBayar: c.qtyBayar,
            rowId: splitRid,
            kasir: stafKasirDipilih,
            bayar: bayarDipilih,
            total: String(expectedPaid),
            sisaTotal: String(sisaTotal),
            harga_asli: Math.round((Number(hd.hAsli) || 0) * 100) / 100,
            diskon: hd.disc,
            items: splitItems,
            checkout_key: splitCheckoutKey
          };
          if(einvSplitInfo.minta){ spPayload.einvoice_minta = true; spPayload.einvoice_pembeli = einvSplitInfo.pembeli; }
          if(itemDiscManual > 0) spPayload.diskon_manual = String(itemDiscManual);
          if(splitPhoneKasir) spPayload.customer_phone = splitPhoneKasir;
          if(applyHere){ spPayload.redeem_poin = splitRedeemPoin; splitRedeemUsed = true; }
          let spRes = await apiPost('/api/order/split', spPayload);
          if(spRes && spRes.no_struk) splitAssignedNoStruk = String(spRes.no_struk);
          if(spRes && spRes.einvoice_wajib) splitAssignedEinvoiceWajib = 1;
          catatNoticeHargaServerKasir(spRes, o.menu);
          catatLoyaltyKasir(spRes);
          let savedSplitTotal = (spRes && spRes.row && spRes.row.total !== undefined) ? toAngka(spRes.row.total) : expectedPaid;
          serverSplitTotal = Math.round((serverSplitTotal + savedSplitTotal) * 100) / 100;
          o.qty = spRes && spRes.originalRow ? toAngka(spRes.originalRow.qty) : sisaQty;
          o.total = spRes && spRes.originalRow ? toAngka(spRes.originalRow.total) : sisaTotal;
        } else {
          let updPayload = { status: 'selesai', kasir: stafKasirDipilih, bayar: bayarDipilih, checkout_key: splitCheckoutKey, total: String(expectedPaid), harga_asli: Math.round(hd.hAsli * 100) / 100, diskon: hd.disc };
          if(einvSplitInfo.minta){ updPayload.einvoice_minta = true; updPayload.einvoice_pembeli = einvSplitInfo.pembeli; }
          if(itemDiscManual > 0) updPayload.diskon_manual = String(itemDiscManual);
          if(splitPhoneKasir) updPayload.customer_phone = splitPhoneKasir;
          if(applyHere){ updPayload.redeem_poin = splitRedeemPoin; splitRedeemUsed = true; }
          let updatedRow = await updDocAman('orders', o.id, updPayload);
          if(updatedRow && updatedRow.no_struk) splitAssignedNoStruk = String(updatedRow.no_struk);
          if(updatedRow && updatedRow.einvoice_wajib) splitAssignedEinvoiceWajib = 1;
          let savedTotal = (updatedRow && !updatedRow._offline && updatedRow.total !== undefined) ? toAngka(updatedRow.total) : expectedPaid;
          serverSplitTotal = Math.round((serverSplitTotal + savedTotal) * 100) / 100;
          o.status = 'selesai';
          o.kasir = stafKasirDipilih;
          o.bayar = bayarDipilih;
          o.total = savedTotal;
          o.harga_asli = Math.round(hd.hAsli * 100) / 100;
          o.diskon = hd.disc;
        }
      }
    }
    let noticeStr = _lastPriceNoticesKasir.join(' ');
    let loyaltyToast = formatLoyaltyToastKasir();
    sinkronSaldoLoyaltySetelahBayar();
    if(Math.abs(serverSplitTotal - h.totalAkhir) > 0.01){
      let diffMsg = 'Total split diperbarui server: ' + FM(serverSplitTotal) + ' (sebelumnya ' + FM(h.totalAkhir) + ').';
      noticeStr = noticeStr ? (noticeStr + ' ' + diffMsg) : diffMsg;
      h = { ...h, totalAkhir: serverSplitTotal };
      kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((bayarVal - h.totalAkhir) * 100) / 100) : 0;
    }
    let splitBayarLog = bayarDipilih === 'Campur'
      ? ('Campur (' + usedSplitParts.map(p => p.metode + ' ' + FM(p.amount_sen / 100)).join(', ') + ')')
      : bayarDipilih;
    await tulisLogKasir('SPLIT_BILL', _splitMeja + ' split total ' + FM(h.totalAkhir) + (h.redeemPotongan > 0 ? ' tukar ' + h.redeemPoin + 'p (-' + FM(h.redeemPotongan) + ')' : '') + ' bayar ' + splitBayarLog);
    if(typeof kirimCustomerDisplayBayarKasir === 'function'){
      kirimCustomerDisplayBayarKasir('lunas', virtualList, h, bayarDipilih === 'Tunai' ? bayarVal : h.totalAkhir, kem);
    }
    let pCfgSplit = getPrinterConfigKasir();
    strukTerakhir = buatStruk(_splitMeja, virtualList, h, bayarVal, kem, 'SPLIT', { paymentParts: usedSplitParts, loyalty: _lastLoyaltyKasir, noStruk: splitAssignedNoStruk, einvoiceMinta: einvSplitInfo.minta, einvoicePembeli: einvSplitInfo.pembeli, einvoiceWajib: splitAssignedEinvoiceWajib, paperWidth: pCfgSplit.paperWidth });
    resetEinvoiceInputKasir();
    tutupSplitBill();
    if(!navigator.onLine){
      try{ localStorage.setItem('km_cache_kasir_' + KODE, JSON.stringify(db)); }catch(e){}
      renderKasir();
    } else {
      await loadAll(renderKasir);
    }
    document.getElementById('strukPrint').innerText = strukTerakhir;
    setRawbtFallbackVisibleKasir(false);
    clearRawbtWatchKasir();
    let m = document.getElementById('modalStruk'); applyPaperWidthModalKasir(m, pCfgSplit.paperWidth); m.style.display = 'flex'; m.classList.add('open');
    document.getElementById('strukInfo').innerText = 'Split Bill ' + _splitMeja + ' ' + TT('lunas','lunas') + '!' + (loyaltyToast ? ' • ' + loyaltyToast : '') + (noticeStr ? ' • ' + noticeStr : '');
    setMsgKasir((noticeStr ? ('Split Bill ' + _splitMeja + ' berhasil. PERHATIAN: ' + noticeStr) : ('Split Bill ' + _splitMeja + ' ' + TT('berhasil','berhasil') + '.')) + (loyaltyToast ? ' ' + loyaltyToast : ''), !!noticeStr);
    if(loyaltyToast){
      let loyInfoEl = document.getElementById('kasirLoyaltyInfo');
      if(loyInfoEl) loyInfoEl.textContent = loyaltyToast;
    }
    if(pCfgSplit.autoRawBT){
      setTimeout(function(){ kirimRawBT({ auto: true }); }, 150);
    }
  }catch(e){
    let errMsg = formatErrorHargaKasir(e, TT('gagal_split','Gagal memproses Split Bill.'));
    setMsgKasir(TT('gagal_split','Gagal memproses Split Bill.') + ' ' + errMsg, true);
    alert(TT('gagal','Gagal') + ': ' + errMsg);
    if(navigator.onLine){
      await loadAll(renderKasir).catch(() => {});
      if(e && e.data && (e.data.code === 'SPLIT_TOTAL_MISMATCH' || e.data.code === 'PAYMENT_PARTS_MISMATCH' || e.data.code === 'ORDER_CHANGED' || e.data.code === 'ORDER_LOCKED')){
        bukaSplitBill(_splitMeja);
      }
    }
  }finally{
    _sedangLunas = false;
    if(btn){ btn.disabled = false; btn.textContent = TT('bayar_split','Bayar Split'); }
  }
}

// ---------- TUTUP SHIFT KASIR ----------
function toggleShiftCard(){
  let box = document.getElementById('boxShiftKasir');
  if(!box) return;
  box.classList.toggle('hidden');
  let isOpen = !box.classList.contains('hidden');
  if(isOpen) renderShiftKasir();
  _tulisKasirView({ shiftOpen: isOpen });
}
function tanggalHariIniJkt(){ try{ return new Date().toLocaleDateString('en-CA', { timeZone: tzWarung() }); }catch(e){ return new Date().toISOString().slice(0, 10); } }
function hitungShiftHariIni(){
  let today = tanggalHariIniJkt();
  let tunai = 0, qris = 0, duitnow = 0, transfer = 0, saluran = 0, total = 0, count = 0;
  db.orders.forEach(o => {
    if(o.status !== 'selesai') return;
    let tgl = '';
    try{ tgl = new Date(o.created).toLocaleDateString('en-CA', { timeZone: tzWarung() }); }catch(e){}
    if(tgl !== today) return;
    count++;
    total = Math.round((total + (o.total || 0)) * 100) / 100;
    let byr = o.bayar || 'Tunai';
    let byrLow = String(byr).trim().toLowerCase();
    let isSaluranOrder = Boolean(o.saluran) || ['grabfood', 'foodpanda', 'shopeefood', 'gofood', 'whatsapp'].includes(byrLow);
    if(isSaluranOrder){
      saluran = Math.round((saluran + (o.total || 0)) * 100) / 100;
    } else if(byrLow === 'campur' && Array.isArray(o.payment_parts) && o.payment_parts.length){
      o.payment_parts.forEach(pp => {
        let pm = String(pp.metode || 'Tunai');
        let pmLow = pm.toLowerCase();
        let pv = Math.round(((pp.amount_sen !== undefined ? Number(pp.amount_sen) / 100 : Number(pp.amount) || 0)) * 100) / 100;
        if(pv <= 0) return;
        if(pmLow === 'qris') qris = Math.round((qris + pv) * 100) / 100;
        else if(pmLow === 'duitnow') duitnow = Math.round((duitnow + pv) * 100) / 100;
        else if(pmLow === 'transfer') transfer = Math.round((transfer + pv) * 100) / 100;
        else tunai = Math.round((tunai + pv) * 100) / 100;
      });
    } else if(byrLow === 'qris') qris = Math.round((qris + (o.total || 0)) * 100) / 100;
    else if(byrLow === 'duitnow') duitnow = Math.round((duitnow + (o.total || 0)) * 100) / 100;
    else if(byrLow === 'transfer') transfer = Math.round((transfer + (o.total || 0)) * 100) / 100;
    else tunai = Math.round((tunai + (o.total || 0)) * 100) / 100;
  });
  return { today, tunai, qris, duitnow, transfer, saluran, total, count };
}
function shiftNonTunaiPartsKasir(s){
  let own = metodeNonTunaiKasir();
  let parts = [];
  if(own === 'DuitNow'){
    parts.push({ label: 'DuitNow', val: s.duitnow || 0 });
    if((s.qris || 0) > 0) parts.push({ label: 'QRIS', val: s.qris });
  } else if(own === 'QRIS'){
    parts.push({ label: 'QRIS', val: s.qris || 0 });
    if((s.duitnow || 0) > 0) parts.push({ label: 'DuitNow', val: s.duitnow });
  } else {
    if((s.duitnow || 0) > 0) parts.push({ label: 'DuitNow', val: s.duitnow });
    if((s.qris || 0) > 0) parts.push({ label: 'QRIS', val: s.qris });
  }
  return parts;
}
function renderShiftKasir(){
  let s = hitungShiftHariIni();
  let saved = {};
  try{ saved = JSON.parse(localStorage.getItem('km_shift_' + KODE + '_' + s.today) || '{}'); }catch(e){}
  let awalEl = document.getElementById('shiftKasAwal');
  let fisikEl = document.getElementById('shiftKasFisik');
  if(awalEl && !awalEl.value && saved.kasAwal) awalEl.value = saved.kasAwal;
  if(fisikEl && !fisikEl.value && saved.kasFisik) fisikEl.value = saved.kasFisik;
  let kasAwal = awalEl ? toAngka(awalEl.value) : (saved.kasAwal || 0);
  let kasFisik = fisikEl ? toAngka(fisikEl.value) : (saved.kasFisik || 0);
  let harusnya = kasAwal + s.tunai;
  let selisih = kasFisik - harusnya;
  let sumEl = document.getElementById('shiftSummary');
  if(sumEl){
    let salLine = s.saluran > 0 ? ` • ${esc(TT('sal_shift_label','Saluran (non-laci)'))}: <b>${FM(s.saluran)}</b>` : '';
    let ntLine = shiftNonTunaiPartsKasir(s).map(p => ` • ${esc(p.label)}: <b>${FM(p.val)}</b>`).join('');
    sumEl.innerHTML = `${TT('tanggal','Tanggal')}: <b>${s.today}</b> • ${TT('lunas','Lunas')}: <b>${s.count}</b><br>${TT('tunai','Tunai')}: <b>${FM(s.tunai)}</b>${ntLine} • ${TT('transfer','Transfer')}: <b>${FM(s.transfer)}</b>${salLine}<br>${TT('total','Total')}: <b>${FM(s.total)}</b><br>${TT('kas_awal','Kas Awal')} + ${TT('tunai','Tunai')}: <b>${FM(harusnya)}</b> • +/-: <b class="${selisih < 0 ? 'text-danger' : 'text-success'}">${fisikEl && fisikEl.value !== '' ? FM(selisih) : '-'}</b>`;
  }
}
async function simpanShiftKasir(){
  let s = hitungShiftHariIni();
  let kasAwal = toAngka((document.getElementById('shiftKasAwal') || {}).value || 0);
  let kasFisik = toAngka((document.getElementById('shiftKasFisik') || {}).value || 0);
  let payload = { tanggal: s.today, kasir: stafKasirDipilih || 'Kasir', kasAwal: kasAwal, kasFisik: kasFisik, tunai: s.tunai, qris: s.qris, duitnow: s.duitnow, transfer: s.transfer, total: s.total, count: s.count, updatedAt: new Date().toISOString() };
  try{ localStorage.setItem('km_shift_' + KODE + '_' + s.today, JSON.stringify(payload)); }catch(e){}
  if(typeof window.simpanSettingServer === 'function'){
    await window.simpanSettingServer('shift_' + s.today, payload, KODE);
  }
  await tulisLogKasir('TUTUP_SHIFT', 'Awal ' + FM(kasAwal) + ', Tunai ' + FM(s.tunai) + ', Fisik ' + FM(kasFisik));
  renderShiftKasir();
  setMsgKasir(TT('berhasil','Berhasil') + ' • ' + TT('tutup_shift','Tutup Shift Kasir'), false);
}
async function salinShiftKasir(){
  let s = hitungShiftHariIni();
  let kasAwal = toAngka((document.getElementById('shiftKasAwal') || {}).value || 0);
  let kasFisik = toAngka((document.getElementById('shiftKasFisik') || {}).value || 0);
  let harusnya = kasAwal + s.tunai;
  let ntLines = shiftNonTunaiPartsKasir(s).map(p => '\n' + p.label + ': ' + FM(p.val)).join('');
  let teks = 'LAPORAN SHIFT KASIR ' + KODE + '\nTanggal: ' + s.today + '\nKasir: ' + (stafKasirDipilih || '-') + '\nPesanan Lunas: ' + s.count + '\nKas Awal: ' + FM(kasAwal) + '\nTunai: ' + FM(s.tunai) + ntLines + '\nTransfer: ' + FM(s.transfer) + '\nTotal Omzet: ' + FM(s.total) + '\nHarusnya Laci: ' + FM(harusnya) + '\nKas Fisik: ' + FM(kasFisik) + '\nSelisih: ' + FM(kasFisik - harusnya);
  try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(teks); setMsgKasir(TT('berhasil','Tersalin!'), false); return; } }catch(e){}
  alert(teks);
}

function tampilInfoPajakKasir(){
  let el = document.getElementById('pajakKasirInfo');
  if(!el || typeof window.getPajakConfig !== 'function') return;
  let c = window.getPajakConfig(KODE);
  let lbl = typeof window.getLabelPajak === 'function' ? window.getLabelPajak(c) : 'Pajak';
  el.textContent = (c.pajakPersen > 0 || c.servicePersen > 0)
    ? (lbl + ' ' + c.pajakPersen + '% • ' + TT('service_charge','Service') + ' ' + c.servicePersen + '%' + (c.termasukPajak ? ' (ink)' : ''))
    : TT('pajak_nonaktif','Pajak: Nonaktif (0%)');
}

// ---------- MODUL ORDER KASIR (MODE PELAYAN) ----------
async function addDocOrder(c, d, rowIdOverride){
  let clean = { ...d };
  let rid = rowIdOverride || clean._rowId || makeRowId();
  delete clean._rowId;
  let prefix = API_PREFIX[c] || c;
  try{
    let r = await apiPost('/api/' + prefix + '/create', { kode_warung: KODE, rowId: rid, data: clean });
    if(c === 'orders'){
      catatNoticeHargaServerKasir(r, clean.menu || rid);
      if(window.setStatusOrderLokal){
        window.setStatusOrderLokal(rid, 'terkirim', { duplicateIgnored: !!r.duplicateIgnored }, KODE);
      }
    }
    return r.duplicateIgnored ? { $id: rid, duplicateIgnored: true } : (r.row || { $id: rid });
  }catch(e){
    if(isSudahAdaErr(e)){
      if(c === 'orders' && window.setStatusOrderLokal){
        window.setStatusOrderLokal(rid, 'terkirim', { duplicateIgnored: true }, KODE);
      }
      return { $id: rid, duplicateIgnored: true };
    }
    throw e;
  }
}
async function addDocOrderAman(c, d){
  let rid = (d && d._rowId) || makeRowId();
  let withId = { ...d, _rowId: rid };
  if(typeof navigator !== 'undefined' && navigator.onLine === false){ window.simpanOrderOffline({ ...withId, _type: 'create', _col: c }); return { $id: rid, _offline: true }; }
  try{ return await addDocOrder(c, withId, rid); }
  catch(e){
    if(isSudahAdaErr(e)) return { $id: rid, duplicateIgnored: true };
    if(typeof navigator !== 'undefined' && navigator.onLine === false){ window.simpanOrderOffline({ ...withId, _type: 'create', _col: c }); return { $id: rid, _offline: true }; }
    throw e;
  }
}
function defaultMenuSvgKasir(nama){
  let clean = String(nama || 'M').trim();
  let parts = clean.split(/\s+/);
  let init = (parts[0][0] || 'M') + (parts[1] ? parts[1][0] : (parts[0][1] || ''));
  init = init.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MK';
  let isDrink = /teh|kopi|air|jus|sirup|minum|milk|latte|milo|ice|es /i.test(clean);
  let bg = isDrink ? '#e0f2fe' : '#fdfaf3';
  let fg = isDrink ? '#0369a1' : '#8a6d2b';
  let border = isDrink ? '#bae6fd' : '#e8d8b5';
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="14" fill="${bg}" stroke="${border}" stroke-width="2"/><text x="40" y="47" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="${fg}">${init}</text></svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}
function getMenuImgKasir(nama){
  try{
    let m = db.menus.find(x => String(x.n || '').toLowerCase() === String(nama || '').toLowerCase());
    if(m && m.foto && typeof m.foto === 'string' && m.foto.trim()) return m.foto.trim();
    let map = JSON.parse(localStorage.getItem('km_menu_img_' + KODE) || '{}');
    let u = map[String(nama || '').toLowerCase()];
    if(u && typeof u === 'string' && u.trim()) return u.trim();
  }catch(e){}
  return defaultMenuSvgKasir(nama);
}
function hargaDiskonMenuKasir(m){
  let disc = Math.min(100, Math.max(0, m.diskon || 0));
  let hAkhir = Math.round(((m.h || 0) * (100 - disc) / 100) * 100) / 100;
  return { disc: disc, hAsli: m.h || 0, hAkhir: hAkhir };
}
function stokSisaKasir(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return 0;
  if(m.cara_stok === 'tidak') return Infinity;
  if(m.cara_stok === 'resep' && m.dari_bahan && (m.cukup_porsi === null || m.cukup_porsi === undefined)) return Infinity;
  let diKeranjang = keranjangKasir.filter(x => (x.menuId && m.id) ? x.menuId === m.id : x.nama === nama).reduce((a, x) => a + (x.qty || 1), 0);
  return Math.max(0, (m.stok || 0) - diKeranjang);
}
function stokSisaKasirTanpaKeranjang(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return 0;
  if(m.cara_stok === 'tidak') return Infinity;
  if(m.cara_stok === 'resep' && m.dari_bahan && (m.cukup_porsi === null || m.cukup_porsi === undefined)) return Infinity;
  return Math.max(0, (m.stok || 0));
}
function setModeKasir(m){
  modeKasir = (m === 'order') ? 'order' : 'bayar';
  _simpanModeKasirSession(modeKasir);
  let pBayar = document.getElementById('panelKasirBayar');
  let pOrder = document.getElementById('panelKasirOrder');
  let tBayar = document.getElementById('tabKasirBayar');
  let tOrder = document.getElementById('tabKasirOrder');
  let sBayar = document.getElementById('navSideKasirBayar');
  let sOrder = document.getElementById('navSideKasirOrder');
  let bBayar = document.getElementById('navBotKasirBayar');
  let bOrder = document.getElementById('navBotKasirOrder');
  if(pBayar) pBayar.classList.toggle('hidden', modeKasir !== 'bayar');
  if(pOrder) pOrder.classList.toggle('hidden', modeKasir !== 'order');
  if(tBayar){ tBayar.className = modeKasir === 'bayar' ? 'btn-primary' : 'btn-ghost'; }
  if(tOrder){ tOrder.className = modeKasir === 'order' ? 'btn-primary' : 'btn-ghost'; }
  if(sBayar) sBayar.classList.toggle('active', modeKasir === 'bayar');
  if(sOrder) sOrder.classList.toggle('active', modeKasir === 'order');
  if(bBayar) bBayar.classList.toggle('active', modeKasir === 'bayar');
  if(bOrder) bOrder.classList.toggle('active', modeKasir === 'order');
  if(modeKasir === 'order') renderOrderKasir();
  updateKasirStickyCta();
}
let _kasirStickyMejaCount = 0;
let _kasirStickyTotalBayar = 0;
let _kasirStickyMejaNames = [];
let mejaDetailAktifKasir = _bacaMejaDetailKasirSession();
function formatLamaTungguKasir(list){
  try{
    let minMs = Infinity;
    (list || []).forEach(o => {
      let ts = Date.parse(o.created_at || o.created || '');
      if(isFinite(ts) && ts < minMs) minMs = ts;
    });
    if(!isFinite(minMs)) return (list && list[0] && list[0].jam) ? String(list[0].jam).slice(0,5) : '-';
    let mins = Math.max(0, Math.floor((Date.now() - minMs) / 60000));
    if(mins < 1) return '<1m';
    if(mins < 60) return mins + 'm';
    return Math.floor(mins / 60) + 'j ' + (mins % 60) + 'm';
  }catch(_){ return '-'; }
}
function bukaDetailMejaKasir(meja){
  mejaDetailAktifKasir = String(meja || '');
  _simpanMejaDetailKasirSession(mejaDetailAktifKasir);
  document.querySelectorAll('#listKasir .meja-kasir[data-meja]').forEach(el => {
    el.classList.toggle('is-detail-open', el.getAttribute('data-meja') === mejaDetailAktifKasir);
  });
  let bd = document.getElementById('kasirDetailBackdrop');
  if(bd) bd.classList.toggle('open', Boolean(mejaDetailAktifKasir));
  document.body.classList.toggle('kasir-detail-open', Boolean(mejaDetailAktifKasir));
}
function tutupDetailMejaKasir(){
  mejaDetailAktifKasir = '';
  _simpanMejaDetailKasirSession('');
  document.querySelectorAll('#listKasir .meja-kasir.is-detail-open').forEach(el => el.classList.remove('is-detail-open'));
  let bd = document.getElementById('kasirDetailBackdrop');
  if(bd) bd.classList.remove('open');
  document.body.classList.remove('kasir-detail-open');
}
function pilihTabSidebarKasir(tab){
  let aktif = String(tab || 'kasir');
  document.querySelectorAll('[data-ks-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-ks-tab') === aktif);
  });
  document.querySelectorAll('[data-ks-panel]').forEach(p => {
    p.classList.toggle('hidden', p.getAttribute('data-ks-panel') !== aktif);
  });
  _tulisKasirView({ sideTab: aktif });
}
function bukaMenuKasir(focus){
  let m = document.getElementById('modalMenuKasir');
  if(m) m.classList.add('open');
  _tulisKasirView({ sheet: 'menu' });
  if(focus === 'shift'){
    let box = document.getElementById('boxShiftKasir');
    if(box && box.classList.contains('hidden')) toggleShiftCard();
    else if(box && !box.classList.contains('hidden')) renderShiftKasir();
  }
}
function tutupMenuKasir(){
  let m = document.getElementById('modalMenuKasir');
  if(m) m.classList.remove('open');
  _tulisKasirView({ sheet: '' });
}
function recalcKasirStickyTotal(){
  if(!Array.isArray(_kasirStickyMejaNames) || !_kasirStickyMejaNames.length){
    _kasirStickyMejaCount = 0;
    _kasirStickyTotalBayar = 0;
    updateKasirStickyCta();
    return;
  }
  _kasirStickyMejaCount = _kasirStickyMejaNames.length;
  _kasirStickyTotalBayar = _kasirStickyMejaNames.reduce((sum, meja) => {
    let list = orderAktifMeja(meja);
    let s = getKasirMeja(meja);
    let h = terapkanRedeemKeH(hitungMeja(list, s.diskon));
    return sum + Math.max(0, Number(h.totalAkhir) || 0);
  }, 0);
  updateKasirStickyCta();
}
function bukaSheetBayarKasir(){
  let card = document.getElementById('kasirBayarControlsCard');
  let bd = document.getElementById('kasirSheetBackdrop');
  if(card) card.classList.add('is-mobile-sheet');
  if(bd) bd.classList.add('open');
  _tulisKasirView({ sheet: 'opsi' });
}
function tutupSheetBayarKasir(){
  let card = document.getElementById('kasirBayarControlsCard');
  let bd = document.getElementById('kasirSheetBackdrop');
  if(card) card.classList.remove('is-mobile-sheet');
  if(bd) bd.classList.remove('open');
  _tulisKasirView({ sheet: '' });
}
function aksiUtamaStickyKasir(){
  if(mejaDetailAktifKasir){
    let idxOpen = _kasirStickyMejaNames.indexOf(mejaDetailAktifKasir);
    let btnOpen = idxOpen >= 0 ? document.getElementById('btnLunas_' + idxOpen) : null;
    if(btnOpen){
      btnOpen.scrollIntoView({ behavior: 'smooth', block: 'center' });
      btnOpen.focus({ preventScroll: true });
      return;
    }
  }
  if(_kasirStickyMejaNames.length){
    bukaDetailMejaKasir(_kasirStickyMejaNames[0]);
    return;
  }
  bukaSheetBayarKasir();
}
function updateKasirStickyCta(){
  let titleEl = document.getElementById('kasirStickyTitle');
  let subEl = document.getElementById('kasirStickySub');
  let opsiBtn = document.getElementById('btnKasirStickyOpsi');
  let lunasBtn = document.getElementById('btnKasirStickyLunas');
  let kirimBtn = document.getElementById('btnKasirStickyKirim');
  if(!titleEl || !subEl) return;
  if(modeKasir === 'order'){
    let qty = keranjangKasir.reduce((a, x) => a + (x.qty || 1), 0);
    let tot = keranjangKasir.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
    titleEl.textContent = qty + ' item' + (mejaOrderKasir ? ' · ' + mejaOrderKasir : '');
    subEl.textContent = (typeof FM === 'function' ? FM(tot) : String(tot));
    if(opsiBtn) opsiBtn.classList.add('hidden');
    if(lunasBtn) lunasBtn.classList.add('hidden');
    if(kirimBtn) kirimBtn.classList.remove('hidden');
  } else {
    titleEl.textContent = _kasirStickyMejaCount + ' meja';
    subEl.textContent = TT('total','Total') + ': ' + (typeof FM === 'function' ? FM(_kasirStickyTotalBayar) : String(_kasirStickyTotalBayar));
    if(opsiBtn) opsiBtn.classList.remove('hidden');
    if(lunasBtn) lunasBtn.classList.remove('hidden');
    if(kirimBtn) kirimBtn.classList.add('hidden');
  }
}
window.bukaDetailMejaKasir = bukaDetailMejaKasir;
window.tutupDetailMejaKasir = tutupDetailMejaKasir;
window.pilihTabSidebarKasir = pilihTabSidebarKasir;
window.bukaMenuKasir = bukaMenuKasir;
window.tutupMenuKasir = tutupMenuKasir;
window.bukaSheetBayarKasir = bukaSheetBayarKasir;
window.tutupSheetBayarKasir = tutupSheetBayarKasir;
window.aksiUtamaStickyKasir = aksiUtamaStickyKasir;
function pilihMejaKasir(n){ mejaOrderKasir = n; simpanCartKasirLokal(); setMsgOrderKasir('', false); if(typeof tutupSheetOrderKasir === 'function' && typeof window !== 'undefined' && Number(window.innerWidth || 0) <= 719) tutupSheetOrderKasir(); renderOrderKasir(); }
function pilihTipeOrderKasir(t){
  tipeOrderKasir = t === 'takeaway' ? 'takeaway' : 'dine';
  if(tipeOrderKasir === 'takeaway' && !mejaOrderKasir) mejaOrderKasir = 'Takeaway';
  if(tipeOrderKasir === 'dine' && mejaOrderKasir === 'Takeaway') mejaOrderKasir = '';
  simpanCartKasirLokal();
  renderOrderKasir();
}
let _varianKasirState = { menuId: '', vars: [], selected: new Set(), baseHarga: 0, baseAsli: 0, factor: 1, pendingMatches: [] };
function getVarianForMenuKasir(menuId){
  return typeof window.getMenuVarianList === 'function' ? window.getMenuVarianList(menuId, KODE) : [];
}
function sembunyiWarnVarianKasir(){
  _varianKasirState.pendingMatches = [];
  let box = document.getElementById('varianKasirWarnBox');
  if(box){ box.style.display = 'none'; box.innerHTML = ''; }
}
function _updateTotalVarianKasir(){
  let sumExtra = 0;
  _varianKasirState.vars.forEach(function(v, vi){
    if(_varianKasirState.selected.has(vi)) sumExtra += (Number(v && v.tambah) || 0);
  });
  let f = _varianKasirState.factor || 1;
  let hMenu = Math.round((_varianKasirState.baseHarga * f) * 100) / 100;
  let hExtra = Math.round((sumExtra * f) * 100) / 100;
  let hTotal = Math.round(((_varianKasirState.baseHarga + sumExtra) * f) * 100) / 100;
  let elM = document.getElementById('varianKasirValHargaMenu');
  let elE = document.getElementById('varianKasirValTambahan');
  let elT = document.getElementById('varianKasirValTotal');
  if(elM) elM.textContent = FM(hMenu);
  if(elE) elE.textContent = FM(hExtra);
  if(elT) elT.textContent = FM(hTotal);
}
function toggleVarianKasirCheck(vi, checked){
  if(checked) _varianKasirState.selected.add(vi);
  else _varianKasirState.selected.delete(vi);
  sembunyiWarnVarianKasir();
  _updateTotalVarianKasir();
}
function bukaVarianKasir(m, vars){
  let hd = hargaDiskonMenuKasir(m);
  let chActive = getActiveSaluranObjKasir();
  let factor = chActive ? (1 + (Number(chActive.markup_persen) || 0) / 100) : 1;
  _varianKasirState = {
    menuId: m.id,
    vars: Array.isArray(vars) ? vars : [],
    selected: new Set(),
    baseHarga: Number(hd.hAkhir) || 0,
    baseAsli: Number(m.h) || 0,
    factor: factor,
    pendingMatches: []
  };
  let title = document.getElementById('varianKasirTitle');
  if(title) title.innerText = m.n + ' • ' + TT('pilih_varian_berbayar','Pilih Varian Berbayar');
  let lblC = document.getElementById('varianKasirCatatanLbl');
  if(lblC) lblC.textContent = TT('catatan_pesanan_lbl','Catatan Pesanan');
  let inpC = document.getElementById('varianKasirCatatan');
  if(inpC){
    inpC.value = '';
    inpC.placeholder = TT('catatan_pesanan_ph','Catatan Pesanan (tulis bebas)');
  }
  sembunyiWarnVarianKasir();
  let lblM = document.getElementById('varianKasirLblHargaMenu');
  let lblE = document.getElementById('varianKasirLblTambahan');
  let lblT = document.getElementById('varianKasirLblTotal');
  let btnB = document.getElementById('btnBatalVarianKasir');
  let btnA = document.getElementById('btnTambahVarianKasir');
  if(lblM) lblM.textContent = TT('harga_menu_lbl','Harga menu');
  if(lblE) lblE.textContent = TT('tambahan_varian_lbl','Tambahan Varian');
  if(lblT) lblT.textContent = TT('total','Total');
  if(btnB) btnB.textContent = TT('batal','Batal');
  if(btnA) btnA.textContent = TT('tambah_ke_order_btn','Tambah ke Order');
  let list = document.getElementById('varianKasirList');
  if(list){
    list.innerHTML = _varianKasirState.vars.map((v, vi) => {
      let extraDisp = Math.round(((Number(v.tambah) || 0) * factor) * 100) / 100;
      return `<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px;cursor:pointer;background:var(--surface,#fff)"><span style="display:flex;align-items:center;gap:10px;min-width:0"><input type="checkbox" data-varian-idx="${vi}" style="width:18px;height:18px;min-height:18px;margin:0;flex-shrink:0" onchange="toggleVarianKasirCheck(${vi},this.checked)"><span style="font-weight:600;word-break:break-word">${esc(v.nama)}</span></span><b class="num" style="white-space:nowrap">+${FM(extraDisp)}</b></label>`;
    }).join('');
  }
  _updateTotalVarianKasir();
  let mod = document.getElementById('modalVarianKasir');
  if(mod){ mod.style.display = 'flex'; mod.classList.add('open'); }
}
function tutupVarianKasir(){
  _varianKasirState = { menuId: '', vars: [], selected: new Set(), baseHarga: 0, baseAsli: 0, factor: 1, pendingMatches: [] };
  let box = document.getElementById('varianKasirWarnBox');
  if(box){ box.style.display = 'none'; box.innerHTML = ''; }
  let mod = document.getElementById('modalVarianKasir');
  if(mod){ mod.style.display = 'none'; mod.classList.remove('open'); }
}
function _commitVarianKasir(){
  let id = _varianKasirState.menuId;
  if(!id){ tutupVarianKasir(); return; }
  let chosenList = [];
  let sumExtra = 0;
  _varianKasirState.vars.forEach(function(v, vi){
    if(_varianKasirState.selected.has(vi)){
      chosenList.push(v.nama);
      sumExtra += (Number(v.tambah) || 0);
    }
  });
  let inpC = document.getElementById('varianKasirCatatan');
  let catatan = inpC ? String(inpC.value || '').trim().slice(0, 120) : '';
  let vObj = {
    nama: chosenList.join(', '),
    tambah: Math.round(sumExtra * 100) / 100,
    catatan: catatan
  };
  tutupVarianKasir();
  tambahKeranjangKasir(id, vObj);
}
function terimaVarianDariCatatanKasir(){
  let matches = Array.isArray(_varianKasirState.pendingMatches) ? _varianKasirState.pendingMatches : [];
  if(!matches.length){ sembunyiWarnVarianKasir(); return; }
  let matchedNames = [];
  matches.forEach(function(m){
    if(typeof m.index === 'number' && m.index >= 0 && m.index < _varianKasirState.vars.length){
      _varianKasirState.selected.add(m.index);
      let cb = document.querySelector('#varianKasirList input[data-varian-idx="' + m.index + '"]');
      if(cb) cb.checked = true;
    }
    if(m.matchedText) matchedNames.push(m.matchedText);
    else if(m.nama) matchedNames.push(m.nama);
  });
  let inpC = document.getElementById('varianKasirCatatan');
  if(inpC && typeof window.hapusNamaVarianDariCatatan === 'function'){
    inpC.value = window.hapusNamaVarianDariCatatan(inpC.value, matchedNames);
  }
  sembunyiWarnVarianKasir();
  _updateTotalVarianKasir();
}
function lanjutTanpaVarianCatatanKasir(){
  _commitVarianKasir();
}
function konfirmasiVarianKasir(){
  let id = _varianKasirState.menuId;
  if(!id){ tutupVarianKasir(); return; }
  let chosenList = [];
  _varianKasirState.vars.forEach(function(v, vi){
    if(_varianKasirState.selected.has(vi)) chosenList.push(v.nama);
  });
  let inpC = document.getElementById('varianKasirCatatan');
  let catatan = inpC ? String(inpC.value || '').trim().slice(0, 120) : '';
  if(catatan && typeof window.cariVarianDiCatatan === 'function'){
    let matches = window.cariVarianDiCatatan(catatan, _varianKasirState.vars, chosenList);
    if(matches.length){
      _varianKasirState.pendingMatches = matches;
      let f = _varianKasirState.factor || 1;
      let nmTxt = matches.map(function(m){ return m.nama; }).join(', ');
      let sumMatchExtra = Math.round(matches.reduce(function(a, m){ return a + ((Number(m.tambah) || 0) * f); }, 0) * 100) / 100;
      let msg = TT('varian_catatan_warn_tpl', 'Kamu tulis {nama} di catatan, tapi varian berbayar {nama} belum dicentang. Harga belum tambah +{harga}. Mau centang varian berbayar sekarang?')
        .replace(/\{nama\}/g, nmTxt)
        .replace(/\{harga\}/g, FM(sumMatchExtra));
      let box = document.getElementById('varianKasirWarnBox');
      if(box){
        box.innerHTML = `<div style="font-weight:700;margin-bottom:8px">⚠ ${esc(msg)}</div>`
          + `<div class="row" style="gap:6px;flex-wrap:wrap">`
          + `<button type="button" id="btnYaVarianCatatanKasir" class="btn-primary" style="flex:1;min-height:36px;font-size:12px" onclick="terimaVarianDariCatatanKasir()">${esc(TT('varian_catatan_ya_btn', 'Ya, Centang Varian + Harga'))}</button>`
          + `<button type="button" id="btnTidakVarianCatatanKasir" class="btn-ghost" style="flex:1;min-height:36px;font-size:12px;background:#fff" onclick="lanjutTanpaVarianCatatanKasir()">${esc(TT('varian_catatan_tidak_btn', 'Tidak, Tetap Catatan Saja'))}</button>`
          + `</div>`;
        box.style.display = 'block';
        return;
      }
    }
  }
  _commitVarianKasir();
}
function tambahVarianKasir(id, vi){
  let m = db.menus.find(x => x.id === id); if(!m) return;
  let vars = getVarianForMenuKasir(m.id);
  let vObj = vars[vi] || { nama: '', tambah: 0 };
  tutupVarianKasir();
  tambahKeranjangKasir(id, vObj);
}
function konfirmasiStokKurangKasirSekali(m){
  if(!m) return true;
  if(_konfirmasiStokKurangKasir.has(m.id)) return true;
  let ok = confirm(m.n + ' — ' + TT('peringatan_stok_kurang_lanjut', 'Stok tidak cukup. Tetap lanjutkan pesanan?'));
  if(ok) _konfirmasiStokKurangKasir.add(m.id);
  return ok;
}
function tambahKeranjangKasir(id, chosenVarian){
  let m = db.menus.find(x => x.id === id); if(!m) return;
  if(m.ditandai_habis){
    setMsgOrderKasir(m.n + ' — ' + TT('menu_ditandai_habis', 'Ditandai habis'), true);
    return;
  }
  let isResep = m.cara_stok === 'resep';
  let sisaAwal = stokSisaKasir(m.n);
  if(!isResep && sisaAwal <= 0){
    if(!konfirmasiStokKurangKasirSekali(m)) return;
  }
  let vars = getVarianForMenuKasir(m.id);
  if(vars.length && !chosenVarian){
    bukaVarianKasir(m, vars);
    return;
  }
  let vNama = chosenVarian ? String(chosenVarian.nama || '').trim() : '';
  let vCatatan = chosenVarian ? String(chosenVarian.catatan || '').trim().slice(0, 120) : '';
  let extra = chosenVarian ? (Number(chosenVarian.tambah) || 0) : 0;
  let hd = hargaDiskonMenuKasir(m);
  let chActive = getActiveSaluranObjKasir();
  let factor = chActive ? (1 + (Number(chActive.markup_persen) || 0) / 100) : 1;
  let hUnit = Math.round(((hd.hAkhir + extra) * factor) * 100) / 100;
  let hAsliUnit = Math.round((((Number(m.h) || 0) + extra) * factor) * 100) / 100;
  let ada = keranjangKasir.find(x => (x.menuId ? x.menuId === m.id : x.nama === m.n) && (x.varian || '') === vNama && (x.catatan || '').trim() === vCatatan && !x.hargaManual);
  if(ada){ ada.menuId = m.id; ada.qty++; }
  else keranjangKasir.push({ menuId: m.id, nama: m.n, varian: vNama, extraHarga: extra, harga: hUnit, hAsli: hAsliUnit, diskon: hd.disc, qty: 1, catatan: vCatatan, hargaManual: false });
  if(isResep && Number.isFinite(sisaAwal) && sisaAwal <= 0){
    setMsgOrderKasir(m.n + ' — ' + TT('peringatan_bahan_kurang_lanjut', 'Stok bahan kurang, namun pesanan resep tetap diterima. Harap perbarui stok bahan.'), true);
  } else {
    setMsgOrderKasir('', false);
  }
  simpanCartKasirLokal();
  renderOrderKasir();
}
function tambahKasirCartIdx(idx){
  let item = keranjangKasir[idx]; if(!item) return;
  let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama));
  if(m && m.ditandai_habis){
    setMsgOrderKasir(m.n + ' — ' + TT('menu_ditandai_habis', 'Ditandai habis'), true);
    return;
  }
  let isResep = Boolean(m && m.cara_stok === 'resep');
  let sisa = stokSisaKasir(item.nama);
  if(!isResep && sisa <= 0){
    if(m && !konfirmasiStokKurangKasirSekali(m)) return;
  }
  item.qty++;
  if(isResep && Number.isFinite(sisa) && sisa <= 0){
    setMsgOrderKasir(item.nama + ' — ' + TT('peringatan_bahan_kurang_lanjut', 'Stok bahan kurang, namun pesanan resep tetap diterima. Harap perbarui stok bahan.'), true);
  }
  simpanCartKasirLokal();
  renderOrderKasir();
}
function kurangKasirCartIdx(idx){
  let item = keranjangKasir[idx]; if(!item) return;
  item.qty--;
  if(item.qty <= 0){
    let removedId = item.menuId;
    keranjangKasir.splice(idx, 1);
    if(removedId && !keranjangKasir.some(x => x.menuId === removedId)){
      _konfirmasiStokKurangKasir.delete(removedId);
    }
  }
  simpanCartKasirLokal();
  renderOrderKasir();
}
function hapusKasirCartIdx(idx){
  let item = keranjangKasir[idx];
  let removedId = item ? item.menuId : '';
  keranjangKasir.splice(idx, 1);
  if(removedId && !keranjangKasir.some(x => x.menuId === removedId)){
    _konfirmasiStokKurangKasir.delete(removedId);
  }
  simpanCartKasirLokal();
  renderOrderKasir();
}
function setCatatanKasirCartIdx(idx, val){
  if(keranjangKasir[idx]){ keranjangKasir[idx].catatan = String(val || '').slice(0, 120); simpanCartKasirLokal(); }
}
function updateBadgeKeranjangKasir(){
  let el = document.getElementById('badgeKeranjangKasir');
  if(el) el.textContent = String(keranjangKasir.reduce((a, x) => a + (x.qty || 1), 0));
}
function renderKeranjangKasir(){
  updateBadgeKeranjangKasir();
  let el = document.getElementById('isiKeranjangKasir'); if(!el) return;
  let lblCatatan = TT('catatan_pesanan_lbl','Catatan Pesanan');
  let ph = TT('catatan_pesanan_ph','Catatan Pesanan (tulis bebas)');
  let chActive = getActiveSaluranObjKasir();
  el.innerHTML = keranjangKasir.length ? keranjangKasir.map((x, idx) => {
    let manualInpHtml = chActive
      ? `<div style="display:flex;align-items:center;gap:6px;margin-top:6px"><small class="muted" style="white-space:nowrap">${esc(TT('sal_harga_manual_lbl','Harga manual'))}:</small><input type="number" min="0" step="any" value="${escAttr(String(x.harga))}" style="max-width:120px;min-height:30px;padding:3px 8px;font-size:12.5px" oninput="setHargaManualKasirCartIdx(${idx},this.value)">${x.hargaManual ? `<span class="tag" style="font-size:10px">${esc(TT('sal_harga_manual_tag','Manual'))}</span>` : ''}</div>`
      : '';
    return `<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>${esc(x.nama)} x${x.qty}</b>${x.varian ? ` <span class="tag">${esc(x.varian)}</span>` : ''}<br><small>${FM(x.harga * x.qty)}${x.diskon > 0 ? ' <span class="text-danger">- ' + x.diskon + '%</span> <s class="muted">' + FM((x.hAsli || x.harga) * x.qty) + '</s>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="kurangKasirCartIdx(${idx})">-</button><button class="btn-ghost" onclick="tambahKasirCartIdx(${idx})">+</button><button class="btn-danger" onclick="hapusKasirCartIdx(${idx})">${TT('hapus','Hapus')}</button></div></div>${manualInpHtml}<input class="catatan-inp" aria-label="${escAttr(lblCatatan)}" placeholder="${esc(ph)}" value="${esc(x.catatan || '')}" oninput="setCatatanKasirCartIdx(${idx},this.value)"></div>`;
  }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('keranjang_kosong','Keranjang kosong')) + '</div>';
  let total = keranjangKasir.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
  let asli = keranjangKasir.reduce((a, x) => a + (Number(x.hAsli || x.harga) || 0) * (x.qty || 1), 0);
  let totEl = document.getElementById('totalKeranjangKasir');
  if(totEl) totEl.innerText = TT('total','Total') + ': ' + FM(total);
  let hematEl = document.getElementById('hematKeranjangKasir');
  if(hematEl) hematEl.innerText = (asli - total) > 0 ? TT('hemat_diskon','Hemat dari diskon menu') + ' ' + FM(asli - total) : '';
  updateKasirStickyCta();
}
function renderOrderKasir(){
  updateBadgeKeranjangKasir();
  renderSaluranSelectorKasir();
  let chActive = getActiveSaluranObjKasir();
  let mejaCard = document.getElementById('kasirMejaTipeCard');
  if(mejaCard) mejaCard.classList.toggle('hidden', Boolean(chActive));
  let btnDine = document.getElementById('btnKasirTipeDine');
  let btnTake = document.getElementById('btnKasirTipeTake');
  if(btnDine) btnDine.classList.toggle('is-active', tipeOrderKasir !== 'takeaway');
  if(btnTake) btnTake.classList.toggle('is-active', tipeOrderKasir === 'takeaway');
  let mejaEl = document.getElementById('listMejaKasirOrder');
  if(mejaEl){
    let aktifMejaSetOrder = new Set(
      db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.meja).map(o => String(o.meja).trim().toLowerCase())
    );
    let mejaBtns = db.mejas.map(m => {
      let isPenuh = aktifMejaSetOrder.has(String(m.nama || '').trim().toLowerCase());
      let clearBtn = isPenuh
        ? ` <button type="button" class="btn-danger" style="min-height:28px;padding:2px 7px;font-size:11px;margin-left:2px" title="Kosongkan ${escAttr(m.nama)}" onclick="event.stopPropagation();kosongkanMejaKasir('${escAttr(m.nama)}')">Kosongkan</button>`
        : '';
      return `<span style="display:inline-flex;align-items:center;gap:2px"><button class="btn-ghost ${mejaOrderKasir === m.nama ? 'is-active' : ''}" onclick="pilihMejaKasir('${escAttr(m.nama)}')">${esc(m.nama)}${isPenuh ? ' <span class="tag batal" style="font-size:10px;margin-left:4px">Penuh</span>' : ''}</button>${clearBtn}</span>`;
    }).join('');
    if(!db.mejas.some(m => m.nama.toLowerCase() === 'takeaway')){
      mejaBtns += `<button class="btn-ghost ${mejaOrderKasir === 'Takeaway' ? 'is-active' : ''}" onclick="pilihMejaKasir('Takeaway');pilihTipeOrderKasir('takeaway')">🥡 ${TT('takeaway','Takeaway')}</button>`;
    }
    mejaEl.innerHTML = mejaBtns || '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_meja_kasir', 'Belum ada meja.')) + '</div>';
  }
  let mejaLbl = document.getElementById('mejaKasirOrderDipilih');
  if(mejaLbl) mejaLbl.innerText = (mejaOrderKasir || TT('belum_pilih','Belum pilih')) + (tipeOrderKasir === 'takeaway' ? ' (🥡 ' + TT('takeaway','Takeaway') + ')' : '');
  let sumSal = document.getElementById('sumKasirSaluran');
  if(sumSal) sumSal.textContent = chActive ? String(chActive.nama || chActive.kode || 'Saluran') : 'Reguler';
  let sumMejaK = document.getElementById('sumKasirMeja');
  if(sumMejaK) sumMejaK.textContent = mejaOrderKasir || TT('belum_pilih','Belum pilih');
  let sumTipeK = document.getElementById('sumKasirTipeTxt');
  if(sumTipeK) sumTipeK.textContent = tipeOrderKasir === 'takeaway' ? ('🥡 ' + TT('takeaway','Takeaway')) : ('🍽️ ' + TT('dine_in','Dine-In'));

  let menuGrid = document.getElementById('listMenuKasirOrder');
  if(menuGrid){
    let q = ((document.getElementById('cariMenuKasir') || {}).value || '').trim().toLowerCase();
    if(_loadedOnceKasir) _tulisKasirView({ cariMenu: q });
    let list = q ? db.menus.filter(m => {
      let dInfo = resolveDapurMenuKasir(m);
      let katTxt = kategoriMenuKasir(m);
      return String(m.n || '').toLowerCase().includes(q)
        || String(dInfo.nama || '').toLowerCase().includes(q)
        || String(katTxt || '').toLowerCase().includes(q);
    }) : db.menus;
    let factor = chActive ? (1 + (Number(chActive.markup_persen) || 0) / 100) : 1;
    let emptyMenuHtml = !db.menus.length
      ? '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_menu_kasir', 'Belum ada menu tersedia. Pemilik dapat menambahkan menu di layar Pemilik.')) + '</div>'
      : '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('kosong_menu_cari_kasir', 'Menu tidak ditemukan. Coba ubah kata kunci pencarian.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="var e=document.getElementById(\'cariMenuKasir\');if(e){e.value=\'\';}renderOrderKasir();">' + esc(TT('hapus_pencarian_btn', 'Hapus Pencarian')) + '</button></div>';
    let renderKartuMenuKasir = (m, dNamaLive) => {
      let hd = hargaDiskonMenuKasir(m);
      let hDisp = Math.round(hd.hAkhir * factor * 100) / 100;
      let hAsliDisp = Math.round(hd.hAsli * factor * 100) / 100;
      let sisa = stokSisaKasir(m.n);
      let isUnlimited = !Number.isFinite(sisa);
      let isResep = m.cara_stok === 'resep';
      let isTidak = m.cara_stok === 'tidak';
      let habis = !isResep && !isUnlimited && sisa <= 0;
      let bahanKurang = isResep && !isUnlimited && (Boolean(m.bahan_kurang) || sisa <= 0);
      let vars = getVarianForMenuKasir(m.id);
      let imgSrc = getMenuImgKasir(m.n);
      let fallbackSrc = defaultMenuSvgKasir(m.n);
      let habisManualBadge = m.ditandai_habis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis','Ditandai habis'))}</span>` : '';
      let berbagiBadge = isResep && m.berbagi ? ` <span class="tag" style="font-size:10px">${esc(TT('berbagi','Berbagi'))}</span>` : '';
      let bahanKurangBadge = bahanKurang && !m.ditandai_habis ? ` <span class="tag status-badge-wait" style="font-size:10px">${esc(TT('menu_bahan_kurang_badge','BAHAN KURANG'))}</span>` : '';
      let stokLine = isTidak
        ? `${esc(dNamaLive)} · ${esc(TT('cara_stok_tidak_desc','Selalu bisa dipesan'))}`
        : (isResep
          ? (isUnlimited
            ? `${esc(dNamaLive)} · ${esc(TT('stok_ada','Ada'))}`
            : `${esc(dNamaLive)} · ${esc(TT('cukup_porsi','Cukup'))}: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${bahanKurang ? ' · ' + esc(TT('bahan_kurang_tetap_pesan','Bahan kurang (tetap bisa dipesan)')) : sisa <= 5 ? ' · ' + TT('stok_mau_habis','MAU HABIS') : ''}${Array.isArray(m.pembatas) && m.pembatas.length ? ' · ' + esc(TT('menu_pembatas_label','Pembatas')) + ': <b>' + esc(m.pembatas.join(', ')) + '</b>' : ''}`)
          : `${esc(dNamaLive)} · ${TT('stok','Stok')}: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${habis ? ' · ' + TT('stok_habis','Habis') : sisa <= 5 ? ' · ' + TT('stok_mau_habis','MAU HABIS') : ''}`);
      let isHabisManual = Boolean(m.ditandai_habis);
      let btnHabisKasir = `<button type="button" class="${isHabisManual ? 'btn-primary' : 'btn-danger'}" style="min-height:38px;padding:6px 10px;font-size:12px;flex-shrink:0" onclick="toggleMenuHabisKasir('${escAttr(m.id)}',${isHabisManual ? 'false' : 'true'},this)">${esc(isHabisManual ? TT('buka_lagi','Buka lagi') : TT('tandai_habis','Tandai habis'))}</button>`;
      let btnPesanKasir = isHabisManual
        ? `<button type="button" class="btn-ghost" disabled style="min-height:38px;padding:6px 10px;font-size:12px;flex-shrink:0;opacity:.6;cursor:not-allowed">${esc(TT('menu_ditandai_habis','Ditandai habis'))}</button>`
        : (habis
          ? `<button class="btn-danger" style="min-height:38px;padding:6px 10px;font-size:12px;flex-shrink:0" onclick="tambahKeranjangKasir('${m.id}')">${TT('stok_habis','Habis')}</button>`
          : `<button class="btn-primary" style="min-height:38px;padding:6px 12px;font-size:12.5px;flex-shrink:0" onclick="tambahKeranjangKasir('${m.id}')">${vars.length ? TT('pilih','Pilih') : TT('tambah_menu','+ Pesan')}</button>`);
      return `<div class="pelayan-menu-card ${habis || isHabisManual ? 'is-dim' : ''}"><div class="menu-left"><img class="menu-thumb" src="${esc(imgSrc)}" alt="${esc(m.n)}" onerror="this.onerror=null;this.src='${escAttr(fallbackSrc)}'"><div style="min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.n)} ${hd.disc > 0 ? '<span class="text-danger">-' + hd.disc + '%</span>' : ''}${habisManualBadge}${bahanKurangBadge}${berbagiBadge}</b><small class="num" style="display:block">${hd.disc > 0 ? '<s class="muted">' + FM(hAsliDisp) + '</s> ' : ''}<b>${FM(hDisp)}</b>${chActive && Number(chActive.markup_persen) > 0 ? ` <span class="tag" style="font-size:10px">+${Number(chActive.markup_persen)}%</span>` : ''}${vars.length ? ` · <span class="tag varian">${vars.length} ${esc(TT('opt_label','opt'))}</span>` : ''}</small><small class="muted">${stokLine}</small></div></div><div style="display:flex;gap:6px;align-items:center;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">${btnHabisKasir}${btnPesanKasir}</div></div>`;
    };
    if(!list.length){
      menuGrid.innerHTML = emptyMenuHtml;
    } else {
      let grouped = kelompokkanMenuKasir(list);
      let showDapurHeading = grouped.totalDapurToko >= 2;
      let lblDapur = TT('kp_label_dapur', 'Dapur');
      menuGrid.innerHTML = grouped.groups.map(dg => {
        let katHtml = dg.categories.map(kg => {
          return `<div class="menu-group-kat"><div class="menu-group-kat-title"><span>${esc(kg.nama)}</span></div><div class="pelayan-menu-grid">${kg.items.map(m => renderKartuMenuKasir(m, dg.nama)).join('')}</div></div>`;
        }).join('');
        if(showDapurHeading){
          return `<section class="menu-group-dapur"><h3 class="menu-group-dapur-title"><span>${esc(lblDapur)}: ${esc(dg.nama)}</span></h3>${katHtml}</section>`;
        }
        return `<section class="menu-group-dapur">${katHtml}</section>`;
      }).join('');
    }
  }
  renderKeranjangKasir();
}
async function toggleMenuHabisKasir(menuId, habis, btnEl){
  let m = db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(btnEl) btnEl.disabled = true;
  try{
    let res = await apiPost('/api/menu/habis', { kode_warung: KODE, menu_id: menuId, habis: !!habis });
    let row = res && res.row ? res.row : null;
    m.ditandai_habis = row ? Number(row.ditandai_habis) === 1 : !!habis;
    m.ditandai_habis_oleh = row ? String(row.ditandai_habis_oleh || '') : m.ditandai_habis_oleh;
    m.ditandai_habis_pada = row ? String(row.ditandai_habis_pada || '') : m.ditandai_habis_pada;
    if(res && Number(res.versi_menu) > 0){
      versiMenuLokal = Number(res.versi_menu);
      try{ if(KODE) localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuLokal)); }catch(_){}
    }
    renderOrderKasir();
    setMsgOrderKasir(m.n + ' • ' + (m.ditandai_habis ? TT('menu_ditandai_habis', 'Ditandai habis') : TT('buka_lagi', 'Buka lagi')), false);
  }catch(e){
    setMsgOrderKasir(formatErrJaringanKasir(e) || TT('bos_gagal_ubah_habis', 'Gagal ubah status habis menu'), true);
  }finally{
    if(btnEl) btnEl.disabled = false;
  }
}
if(typeof window !== 'undefined') window.toggleMenuHabisKasir = toggleMenuHabisKasir;
async function kirimOrderKasir(){
  if(_sedangKirimKasir) return;
  if(_menuReloadLock){ setMsgOrderKasir('Sedang memperbarui menu terbaru, tunggu sebentar...', true); return; }
  if(LISENSI && !window.isLisensiAktif(LISENSI)){ alert(TT('trial_habis_order','Trial habis, tidak bisa kirim order')); return; }
  let btn = document.getElementById('btnKirimOrderKasir');
  if(!stafKasirDipilih){
    let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
    if(stafList.length === 1) stafKasirDipilih = stafList[0].n;
    else if(!stafList.length) stafKasirDipilih = 'Kasir';
    else { setMsgOrderKasir(TT('pilih_kasir','Pilih Kasir bertugas dulu!'), true); return; }
  }
  let chActive = getActiveSaluranObjKasir();
  let orderNoSaluran = chActive ? String(saluranOrderNoKasir || '').trim() : '';
  if(chActive && !orderNoSaluran){
    setMsgOrderKasir(TT('sal_order_no_wajib','Nomor order dari aplikasi saluran wajib diisi.'), true);
    let inpNo = document.getElementById('kasirSaluranOrderNo');
    if(inpNo && typeof inpNo.focus === 'function') inpNo.focus();
    return;
  }
  let mejaTarget = chActive ? (chActive.nama + ' #' + orderNoSaluran) : mejaOrderKasir;
  if(!mejaTarget){ setMsgOrderKasir(TT('pilih_meja_dulu','Pilih meja dulu!'), true); return; }
  if(!keranjangKasir.length){ setMsgOrderKasir(TT('keranjang_kosong','Keranjang kosong!'), true); return; }
  for(let item of keranjangKasir){
    let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama)) || db.menus.find(x => x.n === item.nama);
    if(!m){ setMsgOrderKasir(item.nama + ' sudah dihapus dari menu. Hapus dari keranjang dulu.', true); return; }
    if(m.ditandai_habis){ setMsgOrderKasir(m.n + ' — ' + TT('menu_ditandai_habis', 'Ditandai habis'), true); return; }
    if(!item.menuId) item.menuId = m.id;
    let sisa = stokSisaKasirTanpaKeranjang(m.n);
    if(Number.isFinite(sisa) && item.qty > sisa){
      if(!konfirmasiStokKurangKasirSekali(m)) return;
    }
  }
  _sedangKirimKasir = true;
  if(btn){ btn.disabled = true; btn.textContent = TT('mengirim','Mengirim...'); }
  let snapshot = keranjangKasir.map(x => ({ ...x }));
  let batchGrupId = (snapshot.find(x => x._grupId) || {})._grupId || (typeof window.buatNotaGrupId === 'function' ? window.buatNotaGrupId() : ('N-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()));
  snapshot.forEach(x => { x._grupId = batchGrupId; });
  keranjangKasir = [];
  _konfirmasiStokKurangKasir.clear();
  simpanCartKasirLokal();
  renderKeranjangKasir();
  let sisaGagal = [];
  try{
    _lastPriceNoticesKasir = [];
    let isOffline = !navigator.onLine;
    if(!isOffline && typeof apiPost === 'function'){
      let tipSend = chActive ? 'takeaway' : tipeOrderKasir;
      let batchRowId = (snapshot[0] && snapshot[0]._rowId) || makeRowId();
      snapshot.forEach(function(it, idx){
        if(idx === 0) it._rowId = batchRowId;
        else if(!it._rowId) it._rowId = makeRowId();
      });
      let batchItems = snapshot.map(function(item){
        let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama)) || db.menus.find(x => x.n === item.nama);
        let menuId = item.menuId || (m ? m.id : '');
        let totalItem = Math.round(item.harga * item.qty * 100) / 100;
        let obj = {
          menu_id: menuId,
          qty: item.qty,
          varian: item.varian || '',
          catatan: item.catatan || '',
          expected_total: String(totalItem),
        };
        if(chActive && item.hargaManual) obj.harga_manual = Number(item.harga);
        return obj;
      });
      let batchPayload = {
        kode_warung: KODE,
        rowId: batchRowId,
        grup: batchGrupId,
        meja: mejaTarget,
        tip: tipSend,
        pelayan: stafKasirDipilih,
        src: 'kasir',
        items: batchItems,
      };
      if(chActive){
        batchPayload.saluran = chActive.kode;
        batchPayload.saluran_order_no = orderNoSaluran;
        let promoVal = Math.max(0, Number(saluranPromoKasir) || 0);
        let ongkirVal = Math.max(0, Number(saluranOngkirKasir) || 0);
        let diskaunVal = Math.max(0, Number(saluranDiskaunKasir) || 0);
        if(promoVal > 0) batchPayload.promo_platform = promoVal;
        if(ongkirVal > 0) batchPayload.ongkir_platform = ongkirVal;
        if(diskaunVal > 0) batchPayload.diskaun_platform = diskaunVal;
      }
      let batchRes;
      try{
        batchRes = await apiPost('/api/order/create-batch', batchPayload);
      }catch(errBatch){
        sisaGagal = snapshot;
        throw errBatch;
      }
      if(Array.isArray(batchRes && batchRes.price_notices)){
        batchRes.price_notices.forEach(function(n){
          if(n && _lastPriceNoticesKasir.indexOf(n) === -1) _lastPriceNoticesKasir.push(String(n));
        });
      }
      let createdRows = Array.isArray(batchRes && batchRes.rows) ? batchRes.rows : [];
      createdRows.forEach(function(row){
        let rid = row && (row.id || row.$id);
        if(!rid) return;
        let mapped = mapOrderRowKasir(row);
        let existIdx = db.orders.findIndex(o => o.id === rid);
        if(existIdx >= 0) db.orders[existIdx] = mapped;
        else db.orders.push(mapped);
      });
    } else {
      for(let i = 0; i < snapshot.length; i++){
        let item = snapshot[i];
        if(!item._rowId) item._rowId = makeRowId();
        let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama)) || db.menus.find(x => x.n === item.nama);
        let menuId = item.menuId || (m ? m.id : '');
        try{
          let totalItem = Math.round(item.harga * item.qty * 100) / 100;
          let tipSend = chActive ? 'takeaway' : tipeOrderKasir;
          let metaStr = typeof window.buildOrderMeta === 'function' ? window.buildOrderMeta({ c: item.catatan || '', v: item.varian || '', tip: tipSend, src: 'kasir', g: item._grupId || batchGrupId }) : '';
          let payload = {
            _rowId: item._rowId,
            meja: mejaTarget,
            menu: item.nama,
            menu_id: menuId,
            qty: item.qty,
            status: 'baru',
            harga: String(item.harga),
            total: String(totalItem),
            harga_asli: Math.round((Number(item.hAsli || item.harga) || 0) * 100) / 100,
            diskon: Math.round(Number(item.diskon) || 0),
            pelayan: stafKasirDipilih,
            kasir: chActive ? stafKasirDipilih : '',
            bayar: chActive ? chActive.nama : ''
          };
          if(chActive){
            payload.saluran = chActive.kode;
            payload.saluran_order_no = orderNoSaluran;
            if(item.hargaManual) payload.harga_manual = Number(item.harga);
            if(i === 0){
              let promoVal = Math.max(0, Number(saluranPromoKasir) || 0);
              let ongkirVal = Math.max(0, Number(saluranOngkirKasir) || 0);
              let diskaunVal = Math.max(0, Number(saluranDiskaunKasir) || 0);
              if(promoVal > 0) payload.promo_platform = promoVal;
              if(ongkirVal > 0) payload.ongkir_platform = ongkirVal;
              if(diskaunVal > 0) payload.diskaun_platform = diskaunVal;
            }
          }
          let noItemsCol = false;
          try{ noItemsCol = sessionStorage.getItem('km_no_items_col_' + KODE) === '1'; }catch(_){}
          if(metaStr && !noItemsCol) payload.items = metaStr;
          try{
            await addDocOrderAman('orders', payload);
          }catch(errMeta){
            if(payload.items && navigator.onLine){
              try{ sessionStorage.setItem('km_no_items_col_' + KODE, '1'); }catch(_){}
              delete payload.items;
              await addDocOrderAman('orders', payload);
            } else {
              throw errMeta;
            }
          }
          if(isOffline){
            db.orders.push({ id: item._rowId, meja: mejaTarget, menu: item.nama, menu_id: menuId, qty: item.qty, status: 'baru', created: new Date().toISOString(), updatedAt: new Date().toISOString(), harga: item.harga, harga_asli: payload.harga_asli, total: totalItem, pelayan: stafKasirDipilih, kasir: payload.kasir, bayar: payload.bayar, diskon: payload.diskon, catatan: item.catatan || '', varian: item.varian || '', tipe: tipSend, grup: item._grupId || batchGrupId, rawItems: payload.items || '', saluran: chActive ? chActive.kode : '', saluran_nama: chActive ? chActive.nama : '', saluran_order_no: orderNoSaluran, promo_platform: chActive && i === 0 ? Math.round((Number(saluranPromoKasir) || 0) * 100) : 0, ongkir_platform: chActive && i === 0 ? Math.round((Number(saluranOngkirKasir) || 0) * 100) : 0, diskaun_platform: chActive && i === 0 ? Math.round((Number(saluranDiskaunKasir) || 0) * 100) : 0 });
          }
        }catch(errItem){
          sisaGagal = snapshot.slice(i);
          throw errItem;
        }
      }
    }
    let noticeOrder = _lastPriceNoticesKasir.join(' ');
    if(chActive){
      tampilkanStrukDapurSaluranKasir(chActive, orderNoSaluran, snapshot);
      saluranOrderNoKasir = '';
      saluranPromoKasir = '';
      saluranOngkirKasir = '';
      saluranDiskaunKasir = '';
      let ordInp = document.getElementById('kasirSaluranOrderNo');
      if(ordInp) ordInp.value = '';
      let pInp = document.getElementById('kasirSaluranPromo');
      if(pInp) pInp.value = '';
      let oInp = document.getElementById('kasirSaluranOngkir');
      if(oInp) oInp.value = '';
      let dInp = document.getElementById('kasirSaluranDiskaun');
      if(dInp) dInp.value = '';
    }
    if(isOffline){
      setMsgOrderKasir(TT('order_offline','Order disimpan OFFLINE! Akan terkirim pas online.'), false);
      renderKasir();
    } else {
      let okMsg = chActive ? TT('sal_order_terkirim','Order saluran dikirim ke Dapur & Struk Dapur siap dicetak!') : TT('order_terkirim','Order terkirim ke Dapur & Bayar Meja!');
      setMsgOrderKasir(noticeOrder ? (okMsg + ' PERHATIAN: ' + noticeOrder) : okMsg, !!noticeOrder);
      renderKasir();
    }
  }catch(e){
    if(sisaGagal.length){
      keranjangKasir = sisaGagal;
      simpanCartKasirLokal();
    }
    setMsgOrderKasir(formatErrJaringanKasir(e), true);
    renderOrderKasir();
  }finally{
    _sedangKirimKasir = false;
    if(btn){ btn.disabled = false; btn.textContent = TT('kirim_order','Kirim ke Dapur'); }
  }
}

function ensurePendingQrCardKasir(){
  let card = document.getElementById('cardPendingQrKasir');
  if(card) return card;
  let panel = document.getElementById('panelKasirBayar');
  if(!panel || typeof document === 'undefined' || !document.createElement) return null;
  card = document.createElement('div');
  card.id = 'cardPendingQrKasir';
  card.className = 'card hidden';
  card.style.marginBottom = '14px';
  card.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">⏳ <span id="titlePendingQrKasir">Pesanan Menunggu Kirim ke Dapur</span> (<span id="badgePendingQrKasir">0</span>)</h2></div><p class="muted" style="margin:4px 0 10px">Bayar belakangan — cek pesanan lalu tekan Kirim ke Dapur agar dimasak dan diantar.</p><div id="listPendingQrKasir"></div>`;
  if(panel.firstChild) panel.insertBefore(card, panel.firstChild);
  else panel.appendChild(card);
  return card;
}
function isSelfServiceBayarKasirOrder(o){
  return Boolean(o && o.status === 'tunggu' && o.qr_mode === 'self_service' && (o.qr_pay === 'kasir' || o.bayar === 'Bayar di Kasir'));
}
function ensurePendingBayarKasirCard(){
  let card = document.getElementById('cardPendingBayarKasir');
  if(card) return card;
  let panel = document.getElementById('panelKasirBayar');
  if(!panel || typeof document === 'undefined' || !document.createElement) return null;
  card = document.createElement('div');
  card.id = 'cardPendingBayarKasir';
  card.className = 'card hidden';
  card.style.marginBottom = '14px';
  card.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">💳 <span id="titlePendingBayarKasir">Konfirmasi Pembayaran</span> (<span id="badgePendingBayarKasir">0</span>)</h2></div><p class="muted" style="margin:4px 0 10px">Menunggu Pembayaran — Pesanan Self-Service belum masuk dapur sampai diklik Sudah Bayar.</p><div id="listPendingBayarKasir"></div>`;
  if(panel.firstChild) panel.insertBefore(card, panel.firstChild);
  else panel.appendChild(card);
  return card;
}
function getPendingQrGroupRowsKasir(meja, grup){
  return db.orders.filter(o => o.status === 'tunggu' && o.meja === meja && (grup ? (o.grup || '') === grup : true));
}
function formatMasalahVerifKasir(err){
  if(!err) return 'Stok tidak cukup atau menu ditandai habis. Lanjutkan konfirmasi pembayaran dan kirim ke Dapur?';
  let serverMsg = (err.data && err.data.error) || err.message || '';
  return serverMsg || 'Stok tidak cukup atau menu ditandai habis. Lanjutkan konfirmasi pembayaran dan kirim ke Dapur?';
}
async function terimaQrOrderKasir(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  let namaKasir = stafKasirDipilih || 'Kasir';
  try{
    let res = await apiPost('/api/order/update', { kode_warung: KODE, id: id, expected_updated_at: o.updatedAt || undefined, data: { status: 'baru', kasir: namaKasir } });
    let noAnt = String((res && (res.no_antrian || (res.row && res.row.no_antrian))) || '').trim();
    if(res && res.row){
      db.orders = db.orders.map(x => x.id === id ? mergePartialOrderKasir(x, res.row) : x);
      renderKasir();
    }
    setMsgKasir('Order QR ' + (noAnt ? (noAnt + ' - ') : '') + o.meja + ' (' + o.menu + ') diterima → dikirim ke Dapur!', false);
    await loadAll(renderKasir);
  }catch(e){
    if(e && e.status === 409 && e.data && e.data.needConfirm){
      if(!confirm(formatMasalahVerifKasir(e))){
        setMsgKasir('Konfirmasi pembayaran dibatalkan. Pesanan tetap menunggu.', true);
        return;
      }
      try{
        let res2 = await apiPost('/api/order/update', { kode_warung: KODE, id: id, paksa: true, expected_updated_at: o.updatedAt || undefined, data: { status: 'baru', kasir: namaKasir } });
        let noAnt2 = String((res2 && (res2.no_antrian || (res2.row && res2.row.no_antrian))) || '').trim();
        if(res2 && res2.row){
          db.orders = db.orders.map(x => x.id === id ? mergePartialOrderKasir(x, res2.row) : x);
          renderKasir();
        }
        setMsgKasir('Order QR ' + (noAnt2 ? (noAnt2 + ' - ') : '') + o.meja + ' (' + o.menu + ') dipaksa kirim ke Dapur!', false);
        await loadAll(renderKasir);
      }catch(e2){
        setMsgKasir(formatErrJaringanUmumKasir(e2, 'Gagal konfirmasi pembayaran paksa.'), true);
      }
      return;
    }
    setMsgKasir(formatErrJaringanUmumKasir(e, 'Gagal konfirmasi pembayaran.'), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderKasir).catch(() => {});
  }
}
async function tolakQrOrderKasir(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  let sebab = typeof window.pilihAlasanBatal === 'function'
    ? await window.pilihAlasanBatal({ judul: TT('alasan_tolak_qr', 'Alasan Tolak Order QR'), deskripsi: o.meja + ' - ' + o.menu + ' x' + o.qty, tombolOk: TT('tolak', 'Tolak') })
    : '';
  if(!sebab) return;
  try{
    await apiPost('/api/order/update', { kode_warung: KODE, id: id, expected_updated_at: o.updatedAt || undefined, data: { status: 'batal', sebab: sebab } });
    if(navigator.onLine) await tulisLogKasir('TOLAK_QR', o.meja + ' - ' + o.menu + ' x' + o.qty + ' (' + sebab + ')');
    setMsgKasir('Order QR ' + o.meja + ' ditolak.', false);
    await loadAll(renderKasir);
  }catch(e){
    setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_tolak_order','Gagal menolak pesanan.')), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderKasir).catch(() => {});
  }
}
async function terimaQrGrupKasir(meja, grup){
  let list = getPendingQrGroupRowsKasir(meja, grup || '');
  if(!list.length) return;
  let namaKasir = stafKasirDipilih || 'Kasir';
  let payload = {
    kode_warung: KODE,
    meja: meja,
    grup: grup || '',
    order_ids: list.map(o => o.id),
    kasir: namaKasir
  };
  let applyGroupRows = (resObj) => {
    if(resObj && Array.isArray(resObj.rows) && resObj.rows.length){
      let uMap = new Map();
      resObj.rows.forEach(r => { if(r && (r.id || r.$id)) uMap.set(r.id || r.$id, r); });
      db.orders = db.orders.map(x => uMap.has(x.id) ? mergePartialOrderKasir(x, uMap.get(x.id)) : x);
      renderKasir();
    }
    return String((resObj && (resObj.no_antrian || (Array.isArray(resObj.rows) && resObj.rows[0] && resObj.rows[0].no_antrian))) || '').trim();
  };
  try{
    let res = await apiPost('/api/order/verifikasi-grup', payload);
    let noAnt = applyGroupRows(res);
    setMsgKasir('Semua order QR ' + (noAnt ? (noAnt + ' - ') : '') + meja + (grup ? ' (' + grup + ')' : '') + ' dikirim ke Dapur!', false);
    await loadAll(renderKasir);
  }catch(e){
    if(e && e.status === 409 && e.data && e.data.needConfirm){
      if(!confirm(formatMasalahVerifKasir(e))){
        setMsgKasir('Konfirmasi pembayaran dibatalkan. Pesanan tetap menunggu.', true);
        return;
      }
      try{
        let res2 = await apiPost('/api/order/verifikasi-grup', { ...payload, paksa: true });
        let noAnt2 = applyGroupRows(res2);
        setMsgKasir('Semua order QR ' + (noAnt2 ? (noAnt2 + ' - ') : '') + meja + (grup ? ' (' + grup + ')' : '') + ' dipaksa kirim ke Dapur!', false);
        await loadAll(renderKasir);
      }catch(e2){
        setMsgKasir(formatErrJaringanUmumKasir(e2, 'Gagal konfirmasi pembayaran paksa grup.'), true);
      }
      return;
    }
    setMsgKasir(formatErrJaringanUmumKasir(e, 'Gagal konfirmasi pembayaran grup.'), true);
  }
}
async function tolakQrGrupKasir(meja, grup){
  let list = getPendingQrGroupRowsKasir(meja, grup || '');
  if(!list.length) return;
  let sebab = typeof window.pilihAlasanBatal === 'function'
    ? await window.pilihAlasanBatal({ judul: TT('alasan_tolak_qr_grup', 'Alasan Tolak Grup QR'), deskripsi: 'Tolak semua ' + list.length + ' pesanan QR untuk ' + meja + (grup ? ' (' + grup + ')' : ''), tombolOk: TT('tolak_grup', 'Tolak Grup') })
    : '';
  if(!sebab) return;
  try{
    await apiPost('/api/order/tolak-grup', {
      kode_warung: KODE,
      meja: meja,
      grup: grup || '',
      order_ids: list.map(o => o.id),
      kasir: stafKasirDipilih || 'Kasir',
      sebab: sebab
    });
    setMsgKasir('Pesanan QR ' + meja + (grup ? ' (' + grup + ')' : '') + ' ditolak.', false);
    await loadAll(renderKasir);
  }catch(e){
    setMsgKasir(formatErrJaringanUmumKasir(e, TT('gagal_tolak_grup','Gagal menolak grup pesanan.')), true);
  }
}
function renderPendingQrKasir(){
  let allTunggu = db.orders.filter(o => o.status === 'tunggu');
  let pendingBayarKasir = allTunggu.filter(o => isSelfServiceBayarKasirOrder(o));
  let pendingQr = allTunggu.filter(o => !isSelfServiceBayarKasirOrder(o));

  let cardBayar = ensurePendingBayarKasirCard();
  let listBayarEl = document.getElementById('listPendingBayarKasir');
  let badgeBayarEl = document.getElementById('badgePendingBayarKasir');
  if(cardBayar && listBayarEl){
    if(badgeBayarEl) badgeBayarEl.textContent = String(pendingBayarKasir.length);
    if(!pendingBayarKasir.length){
      cardBayar.classList.add('hidden');
      listBayarEl.innerHTML = '';
    }else{
      cardBayar.classList.remove('hidden');
      let bGroups = new Map();
      pendingBayarKasir.forEach(o => {
        let gId = o.grup || '';
        let key = o.meja + '||' + gId;
        if(!bGroups.has(key)) bGroups.set(key, { meja: o.meja, grup: gId, items: [] });
        bGroups.get(key).items.push(o);
      });
      listBayarEl.innerHTML = Array.from(bGroups.values()).map(({ meja, grup, items }) => {
        let totalGrup = items.reduce((a, x) => a + (Number(x.total) || Number(x.harga) * (x.qty || 1) || 0), 0);
        let tamu = items[0] ? (items[0].pelayan || 'QR') : 'QR';
        let noAnt = '';
        for(let it of items){
          if(it && it.no_antrian){ noAnt = String(it.no_antrian).trim(); break; }
        }
        let headerParts = [];
        if(noAnt) headerParts.push(noAnt);
        if(meja) headerParts.push(meja);
        headerParts.push('Silakan Bayar di Kasir');
        let headerLabel = headerParts.join(' - ');
        let grupBadge = grup ? ` <span class="tag">🧾 ${esc(TT('nota_grup_tunggu','Nota Grup'))} ${esc(grup)}</span>` : '';
        return `<div class="qr-pending-group" style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border,#e5e7eb)"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(headerLabel)}</b>${grupBadge} • <small>${esc(tamu)}</small><br><small class="muted num">${TT('estimasi_total','Total')}: <b>${FM(totalGrup)}</b></small></div><div class="aksi"><button class="btn-primary" onclick="terimaQrGrupKasir('${escAttr(meja)}','${escAttr(grup)}')">${esc(TT('sudah_bayar','Sudah Bayar'))}</button><button class="btn-danger" onclick="tolakQrGrupKasir('${escAttr(meja)}','${escAttr(grup)}')">${esc(TT('tolak_grup','Tolak Grup'))}</button></div></div>` + items.map(o => `<div class="item" style="margin-top:6px;padding:6px 0"><div><b>${esc(o.menu)} <span class="num">x${o.qty}</span></b>${o.varian ? ` <span class="tag varian">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : ''} <small class="num">(${FM(o.total || o.harga * o.qty)})</small>${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}</div><div class="aksi"><button class="btn-ghost" onclick="terimaQrOrderKasir('${o.id}')">${esc(TT('sudah_bayar','Sudah Bayar'))}</button><button class="btn-danger" onclick="tolakQrOrderKasir('${o.id}')">${esc(TT('tolak','Tolak'))}</button></div></div>`).join('') + `</div>`;
      }).join('');
    }
  }

  let card = ensurePendingQrCardKasir();
  let listEl = document.getElementById('listPendingQrKasir');
  let badgeEl = document.getElementById('badgePendingQrKasir');
  if(!card || !listEl) return;
  if(badgeEl) badgeEl.textContent = String(pendingQr.length);
  if(!pendingQr.length){
    card.classList.add('hidden');
    listEl.innerHTML = '';
    return;
  }
  card.classList.remove('hidden');
  let groups = new Map();
  pendingQr.forEach(o => {
    let gId = o.grup || '';
    let key = o.meja + '||' + gId;
    if(!groups.has(key)) groups.set(key, { meja: o.meja, grup: gId, items: [] });
    groups.get(key).items.push(o);
  });
  listEl.innerHTML = Array.from(groups.values()).map(({ meja, grup, items }) => {
    let totalGrup = items.reduce((a, x) => a + (Number(x.total) || Number(x.harga) * (x.qty || 1) || 0), 0);
    let tamu = items[0] ? (items[0].pelayan || 'QR') : 'QR';
    let grupBadge = grup ? ` <span class="tag">🧾 ${esc(TT('nota_grup_tunggu','Nota Grup'))} ${esc(grup)}</span>` : '';
    return `<div class="qr-pending-group" style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border,#e5e7eb)"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(meja)}</b>${grupBadge} • <small>${esc(tamu)}</small><br><small class="muted num">${TT('estimasi_total','Total')}: <b>${FM(totalGrup)}</b></small></div><div class="aksi"><button class="btn-primary" onclick="terimaQrGrupKasir('${escAttr(meja)}','${escAttr(grup)}')">${esc(TT('kirim_dapur','Kirim ke Dapur'))}</button><button class="btn-danger" onclick="tolakQrGrupKasir('${escAttr(meja)}','${escAttr(grup)}')">${esc(TT('tolak_grup','Tolak Grup'))}</button></div></div>` + items.map(o => `<div class="item" style="margin-top:6px;padding:6px 0"><div><b>${esc(o.menu)} <span class="num">x${o.qty}</span></b>${o.varian ? ` <span class="tag varian">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : ''} <small class="num">(${FM(o.total || o.harga * o.qty)})</small>${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}</div><div class="aksi"><button class="btn-ghost" onclick="terimaQrOrderKasir('${o.id}')">${esc(TT('kirim_dapur','Kirim ke Dapur'))}</button><button class="btn-danger" onclick="tolakQrOrderKasir('${o.id}')">${esc(TT('tolak','Tolak'))}</button></div></div>`).join('') + `</div>`;
  }).join('');
}

function renderKasir(){
  renderPendingQrKasir();
  tampilInfoPajakKasir();
  let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
  document.getElementById('pilihKasirArea').innerHTML = stafList.length ? stafList.map(s => `<button class="btn-ghost ${stafKasirDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafKasir('${escAttr(s.n)}')">${esc(s.n)} ${stafKasirDipilih === s.n ? '•' : ''}</button>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada','Belum ada') + ' ' + TT('kasir','Kasir')) + '.</div>';
  let allowedBayar = daftarMetodeBayarKasir();
  if(allowedBayar.indexOf(bayarDipilih) === -1) bayarDipilih = 'Tunai';
  let bayarMap = { Tunai: TT('tunai','Tunai'), QRIS: TT('qris','QRIS'), DuitNow: 'DuitNow', Transfer: TT('transfer','Transfer'), Campur: TT('campur','Campur') };
  document.getElementById('pilihBayarArea').innerHTML = allowedBayar.map(b => `<button class="btn-ghost ${bayarDipilih === b ? 'is-active' : ''}" onclick="pilihBayar('${b}')">${esc(bayarMap[b] || b)} ${bayarDipilih === b ? '•' : ''}</button>`).join('');
  let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
  let serverIds = {};
  aktif.forEach(o => { if(o.id) serverIds[o.id] = true; });
  let statusMap = window.getStatusOrderMap ? window.getStatusOrderMap(KODE) : {};
  let qCreates = window.getOfflineQueue ? window.getOfflineQueue(KODE).filter(it => it && it.order && (it.order._type === 'create' || (!it.order._type && it.order.meja)) && (!it.order._col || it.order._col === 'orders')) : [];
  let maxRetries = window.MAX_OFFLINE_RETRIES || 5;
  let offlineItems = [];
  let offlineById = {};
  qCreates.forEach(it => {
    let ord = it.order || {};
    let rid = it.rowId || ord._rowId || '';
    if(rid) offlineById[rid] = it;
    if(rid && serverIds[rid]) return;
    let retries = Number(it.retries) || 0;
    let badgeSt = retries >= maxRetries ? 'gagal' : 'menunggu';
    offlineItems.push({
      id: rid,
      qid: it._qid || '',
      retries: retries,
      meja: ord.meja || '-',
      menu: ord.menu || '-',
      qty: ord.qty || 1,
      total: Number(ord.total || (Number(ord.harga || 0) * (Number(ord.qty) || 1))) || 0,
      pelayan: ord.pelayan || stafKasirDipilih || '-',
      delivery: badgeSt,
      lastError: it.lastError || ''
    });
  });
  let perMeja = {};
  aktif.forEach(o => {
    let g = getActiveGroupByMeja(o.meja);
    let key = g ? g.meja_utama : o.meja;
    if(!perMeja[key]) perMeja[key] = [];
    perMeja[key].push(o);
  });
  let entries = Object.entries(perMeja);
  let bMeja = document.getElementById('badgeMejaBelumLunas');
  if(bMeja) bMeja.textContent = String(entries.length);
  let prevActiveEl = document.activeElement;
  let prevFocusId = (prevActiveEl && prevActiveEl.id && document.getElementById('listKasir') && document.getElementById('listKasir').contains(prevActiveEl)) ? prevActiveEl.id : '';
  let prevFocusDiskonMeja = (prevActiveEl && prevActiveEl.getAttribute) ? (prevActiveEl.getAttribute('data-meja-diskon') || '') : '';
  let prevOpenBody = document.querySelector('#listKasir .meja-kasir.is-detail-open .meja-detail-body');
  let prevScrollTop = prevOpenBody ? prevOpenBody.scrollTop : 0;

  let activeNamesSet = new Set(entries.map(([m]) => m));
  if(mejaDetailAktifKasir && _loadedOnceKasir && !activeNamesSet.has(mejaDetailAktifKasir)){
    mejaDetailAktifKasir = '';
    _simpanMejaDetailKasirSession('');
  }

  let serverHtml = entries.map(([meja, list], idx) => {
    let s = getKasirMeja(meja); let h = terapkanRedeemKeH(hitungMeja(list, s.diskon));
    let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
    let kurang = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((h.totalAkhir - s.bayar) * 100) / 100) : 0;
    let sim = (typeof window.getMataUangSimbol === 'function') ? window.getMataUangSimbol() : '';
    let q1 = sim === 'Rp' ? 50000 : 50; let q2 = sim === 'Rp' ? 100000 : 100;
    let q1Lbl = sim === 'Rp' ? '50rb' : '50'; let q2Lbl = sim === 'Rp' ? '100rb' : '100';
    let rincianLines = [];
    if(h.serviceNilai > 0) rincianLines.push(TT('service_charge','Service Charge') + ' (' + h.servicePersen + '%): ' + FM(h.serviceNilai));
    if(h.pajakNilai > 0) rincianLines.push(h.pajakLabel + ' (' + h.pajakPersen + '%' + (h.termasukPajak ? ' ink' : '') + '): ' + FM(h.pajakNilai));
    if(h.redeemPotongan > 0) rincianLines.push('Tukar ' + h.redeemPoin + ' poin: -' + FM(h.redeemPotongan));
    let tipeTag = h.tipeOrder === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : '';
    let renderItemRow = (o) => {
      let hd = hargaDiskon(o);
      let stInfo = o.id ? statusMap[o.id] : null;
      let qIt = o.id ? offlineById[o.id] : null;
      let statusBadge = '';
      if(stInfo && stInfo.status === 'konflik'){
        statusBadge = ' <span class="tag status-badge-err">' + esc(getPesanOfflineKasir('badge_conflict')) + '</span>';
      }else if(qIt){
        let qRetries = Number(qIt.retries) || 0;
        let qTid = String(qIt._qid || qIt.rowId || o.id || '').trim();
        let retryDisabled = _retryingOfflineIds.has(qTid) ? ' disabled' : '';
        statusBadge = qRetries >= maxRetries
          ? ` <span class="tag status-badge-err">${esc(getPesanOfflineKasir('badge_gagal'))}</span>${qIt.lastError ? ' <span class="muted">(' + esc(qIt.lastError) + ')</span>' : ''}${qTid ? ` <button type="button" class="btn-ghost" style="min-height:28px;padding:2px 8px;font-size:11.5px;margin-left:4px"${retryDisabled} onclick="event.stopPropagation();kirimUlangOrderOffline('${escAttr(qTid)}',this)">${esc(getPesanOfflineKasir('retry_btn'))}</button>` : ''}`
          : ` <span class="tag status-badge-wait">${esc(getPesanOfflineKasir('badge_wait'))}</span>`;
      }else if(stInfo && stInfo.status === 'gagal'){
        statusBadge = ` <span class="tag status-badge-err">${esc(getPesanOfflineKasir('badge_gagal'))}</span>${stInfo.error ? ' <span class="muted">(' + esc(stInfo.error) + ')</span>' : ''} <span class="muted">${esc(getPesanOfflineKasir('queue_missing'))}</span>`;
      }
      let grpForCard = getActiveGroupByMeja(meja);
      let asalMejaBadge = (grpForCard && grpForCard.meja_utama === meja && o.meja) ? ` <span class="tag">${esc(o.meja)}</span>` : '';
      let itemAntrianBadge = o.no_antrian
        ? `<span class="tag" style="background:#0f172a;color:#fff;font-family:var(--font-mono);font-weight:800;margin-right:4px">${esc(o.no_antrian)}</span>`
        : `<span class="muted" style="margin-right:4px">-</span>`;
      return `<div class="item"><div><b>${itemAntrianBadge}${esc(o.menu)} <span class="num">x${o.qty}</span></b>${asalMejaBadge}${o.varian ? ` <span class="tag varian">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡</span>` : ''}${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}<br><small>${TT('pelayan','Pelayan')}: ${esc(o.pelayan || '-')} • ${esc(o.status)}${statusBadge}${hd.disc > 0 ? ' • <b class="text-danger">-' + hd.disc + '%</b>' : ''}</small></div><div style="text-align:right;flex-shrink:0"><b class="num">${FM(hd.total)}</b>${hd.disc > 0 ? `<br><small class="num"><s>${FM(hd.hAsli * (o.qty || 1))}</s></small>` : ''}<br><button class="btn-danger" style="min-height:32px;padding:4px 9px;font-size:11.5px;margin-top:4px" onclick="batalOrder('${o.id}')">${TT('batal','Batal')}</button></div></div>`;
    };
    let hasGrup = list.some(o => !!o.grup);
    let itemsHtml = '';
    if(hasGrup){
      let buckets = new Map();
      list.forEach(o => {
        let k = o.grup ? ('G:' + o.grup) : 'NO_GRUP';
        if(!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(o);
      });
      buckets.forEach((gItems, k) => {
        if(k !== 'NO_GRUP'){
          let gId = k.slice(2);
          let gSub = Math.round(gItems.reduce((a, x) => a + hargaDiskon(x).total, 0) * 100) / 100;
          let gAnt = gItems.map(x => String(x.no_antrian || '').trim()).find(Boolean) || '';
          let gAntBadge = gAnt ? `<span class="tag" style="background:#0f172a;color:#fff;font-family:var(--font-mono);font-weight:800;margin-right:4px">${esc(gAnt)}</span>` : '';
          itemsHtml += `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;margin-top:6px;background:var(--surface-subtle,#f8fafc);border-radius:8px;font-size:12px"><span>${gAntBadge}🧾 <b>${esc(TT('nota_grup','Nota'))} ${esc(gId)}</b> • ${gItems.length} item</span><b class="num">${FM(gSub)}</b></div>`;
        }
        itemsHtml += gItems.map(renderItemRow).join('');
      });
    }else{
      itemsHtml = list.map(renderItemRow).join('');
    }
    let campurStateMeja = bayarDipilih === 'Campur' ? hitungCampurState(s.campurRows, h.totalAkhir) : null;
    let lunasDisabled = (bayarDipilih === 'Campur' && (!campurStateMeja || !campurStateMeja.isPas)) ? ' disabled' : '';
    let bayarAreaHtml = bayarDipilih === 'Tunai'
      ? `<label>${TT('uang_bayar','Uang Bayar')}</label><input id="mejaBayarInput_${idx}" type="text" inputmode="decimal" placeholder="0" value="${s.bayar || ''}" oninput="setBayarMeja('${escAttr(meja)}',this.value,${idx})"><div class="row" style="margin-top:6px"><button class="btn-ghost" onclick="setBayarPas('${escAttr(meja)}',${idx})">${TT('pas','Pas')}</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',${q1},${idx})">${q1Lbl}</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',${q2},${idx})">${q2Lbl}</button></div><p id="mejaBayarInfo_${idx}" class="${kurang > 0 ? 'text-danger' : 'text-success'} num" style="font-weight:800;margin:8px 0 0">${s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') + ' ' + FM(kurang) : TT('kembalian','Kembalian') + ' ' + FM(kem)) : TT('isi_uang_bayar','Isi uang bayar dulu')}</p>`
      : (bayarDipilih === 'Campur'
        ? renderCampurBlockHtml('meja', meja, s.campurRows, h.totalAkhir, idx)
        : `<p class="muted" style="margin:8px 0 0">${esc(bayarMap[bayarDipilih] || bayarDipilih)} - ${TT('tidak_perlu_kembalian','tidak perlu kembalian.')}</p>`);
    let grpCard = getActiveGroupByMeja(meja);
    let isGroupedCard = Boolean(grpCard && grpCard.meja_utama === meja);
    let cardTitle = isGroupedCard ? (grpCard.nama_grup || grpCard.meja_list.join(' + ')) : meja;
    let cardAntrianList = Array.from(new Set(list.map(o => String(o.no_antrian || '').trim()).filter(Boolean)));
    let cardAntrianHtml = cardAntrianList.length
      ? `<span class="tag" style="background:#0f172a;color:#fff;font-family:var(--font-mono);font-weight:800;margin-right:4px">${esc(cardAntrianList.join(', '))}</span> - `
      : `<span class="muted">-</span> - `;
    let groupSubBadge = isGroupedCard ? ` <span class="tag">🔗 ${esc((grpCard.meja_list || []).join(', '))}</span>` : '';
    let leftActionBtn = isGroupedCard
      ? `<button class="btn-ghost" style="min-height:36px;padding:6px 10px;font-size:12px" onclick="pisahMejaGrup('${escAttr(grpCard.id)}','${escAttr(cardTitle)}')">${TT('pisah_meja','Pisah Meja')}</button>`
      : `<button class="btn-ghost" style="min-height:36px;padding:6px 10px;font-size:12px" onclick="bukaPindahMeja('${escAttr(meja)}')">${TT('pindah_meja','Pindah Meja')}</button>`;
    let kosongkanBtnHtml = `<button type="button" class="btn-danger" style="min-height:32px;padding:4px 9px;font-size:11.5px" onclick="event.stopPropagation();kosongkanMejaKasir('${escAttr(meja)}')">Kosongkan</button>`;
    let lamaTunggu = formatLamaTungguKasir(list);
    let isOpenDetail = mejaDetailAktifKasir === meja;
    let statusLbl = bayarDipilih === 'Tunai'
      ? (s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') : TT('siap_bayar','Siap bayar')) : TT('belum_bayar','Belum bayar'))
      : (bayarDipilih === 'Campur' ? (campurStateMeja && campurStateMeja.isPas ? TT('siap_bayar','Siap bayar') : TT('kurang','Kurang')) : TT('siap_bayar','Siap bayar'));
    let statusCls = (bayarDipilih === 'Tunai' && s.bayar > 0 && kurang === 0) ? 'status-badge-ok' : (((bayarDipilih === 'Tunai' && s.bayar > 0 && kurang > 0) || (bayarDipilih === 'Campur' && campurStateMeja && !campurStateMeja.isPas)) ? 'status-badge-err' : 'status-badge-wait');
    let qtyTotal = list.reduce((a, o) => a + (Number(o.qty) || 1), 0);
    return `<div class="meja-kasir${isOpenDetail ? ' is-detail-open' : ''}" data-meja="${escAttr(meja)}">` +
      `<div class="meja-compact-head" onclick="bukaDetailMejaKasir('${escAttr(meja)}')">` +
        `<div class="meja-compact-top"><h3>${cardAntrianHtml}${esc(cardTitle)}${tipeTag}${groupSubBadge}</h3><span class="meja-compact-time num">⏱ ${esc(lamaTunggu)}</span></div>` +
        `<div class="meja-compact-mid"><span class="muted num">${qtyTotal} item</span><span id="mejaCompactStatus_${idx}" class="tag ${statusCls}">${esc(statusLbl)}</span></div>` +
        `<div class="meja-compact-bot"><b id="mejaCompactTotal_${idx}" class="num meja-compact-total">${FM(h.totalAkhir)}</b><div style="display:flex;gap:6px;align-items:center">${kosongkanBtnHtml}<button type="button" class="btn-green meja-compact-pay" onclick="event.stopPropagation();bukaDetailMejaKasir('${escAttr(meja)}')">${TT('bayar','Bayar')}</button></div></div>` +
      `</div>` +
      `<div class="meja-detail-body">` +
        `<div class="meja-detail-topbar no-print"><b>${cardAntrianHtml}${esc(cardTitle)}${tipeTag}</b><button type="button" class="btn-ghost" style="min-height:36px;padding:5px 12px;font-size:12.5px" onclick="tutupDetailMejaKasir()">← ${TT('tutup','Tutup')}</button></div>` +
        `<div class="meja-kasir-head"><div><h3>${cardAntrianHtml}${esc(cardTitle)}${tipeTag}${groupSubBadge}</h3><span class="muted num">${list.length} item · ⏱ ${esc(lamaTunggu)}</span></div><div style="display:flex;gap:6px;flex-wrap:wrap">${leftActionBtn}<button class="btn-ghost" style="min-height:36px;padding:6px 10px;font-size:12px" onclick="bukaSplitBill('${escAttr(meja)}')">${TT('split_bill','Split Bill')}</button>${kosongkanBtnHtml}</div></div>` +
        itemsHtml +
        `<p class="num" style="margin:10px 0 2px"><b>${TT('subtotal','Subtotal')}: ${FM(h.subDiskon)}</b>${h.diskonMenu > 0 ? ` <span class="text-danger">(${TT('hemat_diskon','Hemat dari diskon menu')} ${FM(h.diskonMenu)})</span>` : ''}</p>` +
        `<p id="mejaRincian_${idx}" class="muted num" style="margin:2px 0">${esc(rincianLines.join(' • '))}</p>` +
        `<label>${TT('diskon_tambahan','Diskon Tambahan - misal voucher')}</label><input data-meja-diskon="${escAttr(meja)}" type="text" inputmode="decimal" placeholder="0" value="${s.diskon || ''}" oninput="setDiskonMeja('${escAttr(meja)}',this.value,${idx})">` +
        `<div class="meja-kasir-total-row"><span>${TT('total','TOTAL')}</span><span id="mejaTotal_${idx}">${FM(h.totalAkhir)}</span></div>` +
        bayarAreaHtml +
        `<div class="row" style="margin-top:12px"><button id="btnLunas_${idx}" class="btn-green"${lunasDisabled} onclick="selesaiMeja('${escAttr(meja)}',${idx})">${TT('lunas','Lunas')}</button><button class="btn-ghost" onclick="lihatStruk('${escAttr(meja)}')">${TT('struk','Struk')}</button></div>` +
        `<div class="meja-detail-extra-hint no-print"><button type="button" class="btn-ghost" style="width:100%;margin-top:8px;min-height:36px;font-size:12px" onclick="bukaSheetBayarKasir()">${TT('cara_bayar','Cara Bayar')} / QR / Loyalty / e-Invoice</button></div>` +
      `</div>` +
    `</div>`;
  }).join('');
  let offlineHtml = offlineItems.map(it => {
    let isErr = it.delivery === 'gagal' && (Number(it.retries) || 0) >= maxRetries;
    let qTid = String(it.qid || it.id || '').trim();
    let retryDisabled = _retryingOfflineIds.has(qTid) ? ' disabled' : '';
    let badge = isErr
      ? `<span class="tag status-badge-err">${esc(getPesanOfflineKasir('badge_gagal'))}</span>`
      : `<span class="tag status-badge-wait">${esc(getPesanOfflineKasir('badge_wait'))}</span>`;
    let retryBtnHtml = (isErr && qTid)
      ? `<button type="button" class="btn-ghost" style="min-height:32px;padding:4px 10px;font-size:12px"${retryDisabled} onclick="event.stopPropagation();kirimUlangOrderOffline('${escAttr(qTid)}',this)">${esc(getPesanOfflineKasir('retry_btn'))}</button>`
      : '';
    let errDetailHtml = (isErr && it.lastError)
      ? `<div class="muted" style="font-size:11.5px;margin-top:4px">${esc(it.lastError)}</div>`
      : '';
    let footerHtml = (retryBtnHtml || errDetailHtml)
      ? `<div class="meja-compact-bot" style="margin-top:6px;gap:8px;flex-wrap:wrap">${errDetailHtml || '<span></span>'}${retryBtnHtml}</div>`
      : '';
    return `<div class="meja-kasir"><div class="meja-compact-head"><div class="meja-compact-top"><h3>${esc(it.meja)}</h3>${badge}</div><div class="meja-compact-mid"><span class="muted">${esc(it.menu)} x${it.qty}</span><b class="num">${FM(it.total)}</b></div>${footerHtml}</div></div>`;
  }).join('');
  let extraStatusHtml = Object.keys(statusMap).filter(rid => statusMap[rid] && (statusMap[rid].status === 'gagal' || statusMap[rid].status === 'konflik') && !serverIds[rid] && !offlineItems.some(x => x.id === rid)).map(rid => {
    let info = statusMap[rid];
    let isKonflik = info.status === 'konflik';
    let badge = isKonflik
      ? `<span class="tag status-badge-err">${esc(getPesanOfflineKasir('badge_conflict'))}</span>`
      : `<span class="tag status-badge-err">${esc(getPesanOfflineKasir('badge_gagal'))}</span>`;
    let missingHint = isKonflik
      ? ''
      : `<div class="muted" style="font-size:11.5px;margin-top:4px">${esc(getPesanOfflineKasir('queue_missing'))}</div>`;
    return `<div class="meja-kasir"><div class="meja-compact-head"><div class="meja-compact-top"><h3>${esc(info.meja || '-')}</h3>${badge}</div><div class="meja-compact-mid"><span class="muted">${esc(info.menu || ('Order ' + rid))} x${info.qty || 1}</span></div>${missingHint}</div></div>`;
  }).join('');
  let combinedKasir = offlineHtml + extraStatusHtml + serverHtml;
  document.getElementById('listKasir').innerHTML = combinedKasir || ('<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('belum_ada_order_meja','Belum ada order. Menunggu Pelayan.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="setModeKasir(\'order\')">+ Buat Pesanan</button></div>');
  let bdDetail = document.getElementById('kasirDetailBackdrop');
  if(bdDetail && bdDetail.classList) bdDetail.classList.toggle('open', Boolean(mejaDetailAktifKasir));
  if(document.body && document.body.classList) document.body.classList.toggle('kasir-detail-open', Boolean(mejaDetailAktifKasir));
  if(prevScrollTop){
    let newOpenBody = document.querySelector('#listKasir .meja-kasir.is-detail-open .meja-detail-body');
    if(newOpenBody) newOpenBody.scrollTop = prevScrollTop;
  }
  if(prevFocusId){
    let fEl = document.getElementById(prevFocusId);
    if(fEl && typeof fEl.focus === 'function'){ try{ fEl.focus({ preventScroll: true }); }catch(_){} }
  } else if(prevFocusDiskonMeja){
    let fEl = Array.from(document.querySelectorAll('#listKasir input[data-meja-diskon]')).find(i => i.getAttribute('data-meja-diskon') === prevFocusDiskonMeja);
    if(fEl && typeof fEl.focus === 'function'){ try{ fEl.focus({ preventScroll: true }); }catch(_){} }
  }
  let boxShift = document.getElementById('boxShiftKasir');
  if(boxShift && !boxShift.classList.contains('hidden')) renderShiftKasir();
  _kasirStickyMejaNames = entries.map(([meja]) => meja);
  recalcKasirStickyTotal();
  renderOrderKasir();
  if(typeof renderRiwayatStrukKasir === 'function') renderRiwayatStrukKasir();
}

async function syncSettingsKasir(){
  let negRes = null;
  if(typeof window.syncNegaraDariServer === 'function'){
    negRes = await window.syncNegaraDariServer(KODE);
  }
  if(typeof window.syncBahasaDariNegara === 'function'){
    const resB = await window.syncBahasaDariNegara(KODE, negRes && negRes.ok ? negRes.negara : undefined);
    if(resB && resB.changed){
      if(typeof window.tampilKasir === 'function') window.tampilKasir();
      if(typeof window.terjemahKasir === 'function') window.terjemahKasir();
    }
  }
  if(typeof window.syncMataUangDariServer === 'function'){
    await window.syncMataUangDariServer(KODE);
    if(typeof window.tampilKasir === 'function') window.tampilKasir();
  }
  if(typeof window.syncTimezoneDariServer === 'function'){
    await window.syncTimezoneDariServer(KODE);
  }
  if(typeof window.syncPajakDariServer === 'function'){
    await window.syncPajakDariServer(KODE);
  }
  if(typeof window.syncMenuVarianDariServer === 'function'){
    await window.syncMenuVarianDariServer(KODE);
  }
  if(typeof window.syncHematWritesDariServer === 'function'){
    await window.syncHematWritesDariServer(KODE);
  }
  if(typeof syncPrinterDariServerKasir === 'function'){
    await syncPrinterDariServerKasir();
  }
  if(typeof window.bacaSettingServer === 'function'){
    let shToday = await window.bacaSettingServer('shift_' + tanggalHariIniJkt(), KODE);
    if(shToday) try{ localStorage.setItem('km_shift_' + KODE + '_' + tanggalHariIniJkt(), JSON.stringify(shToday)); }catch(e){}
  }
  await syncKatPerDapurKasir();
}

let _katPerDapurKasir = null;
function _bacaKatPerDapurKasir(){
  if(_katPerDapurKasir && typeof _katPerDapurKasir === 'object') return _katPerDapurKasir;
  if(KODE && typeof localStorage !== 'undefined'){
    try{
      let raw = localStorage.getItem('km_menu_kategori_per_dapur_' + KODE);
      if(raw){
        let p = JSON.parse(raw);
        if(p && typeof p === 'object' && !Array.isArray(p)){ _katPerDapurKasir = p; return _katPerDapurKasir; }
      }
    }catch(_){}
  }
  return {};
}
async function syncKatPerDapurKasir(){
  if(!KODE || typeof window === 'undefined' || typeof window.bacaSettingServer !== 'function') return _bacaKatPerDapurKasir();
  try{
    let srv = await window.bacaSettingServer('menu_kategori_per_dapur', KODE);
    if(srv && typeof srv === 'object' && !Array.isArray(srv)){
      _katPerDapurKasir = srv;
      try{ localStorage.setItem('km_menu_kategori_per_dapur_' + KODE, JSON.stringify(srv)); }catch(_){}
    }
  }catch(_){}
  return _bacaKatPerDapurKasir();
}
function kategoriMenuKasir(m){
  let k = String((m && (m.kategori || m.kat)) || '').trim();
  return k || TT('kp_kategori_lainnya', 'Lainnya');
}
function resolveDapurMenuKasir(m){
  let list = Array.isArray(db.dapurs) ? db.dapurs : [];
  let did = String((m && m.dapur_id) || '').trim();
  if(did){
    let foundById = list.find(d => String(d.id || '') === did);
    if(foundById) return { id: String(foundById.id), nama: String(foundById.nama || '') };
  }
  let mDNama = String((m && m.d) || '').trim();
  if(!did && mDNama){
    let foundByNama = list.find(d => String(d.nama || '').trim().toLowerCase() === mDNama.toLowerCase());
    if(foundByNama) return { id: String(foundByNama.id), nama: String(foundByNama.nama || '') };
  }
  if(did) return { id: did, nama: mDNama || TT('td_dapur_utama_nama', 'Dapur Utama') };
  if(list.length === 1) return { id: String(list[0].id || ''), nama: String(list[0].nama || '') };
  return { id: mDNama ? ('legacy:' + mDNama.toLowerCase()) : '__none__', nama: mDNama || TT('td_dapur_utama_nama', 'Dapur Utama') };
}
function kelompokkanMenuKasir(menusList){
  let dapurs = Array.isArray(db.dapurs) ? db.dapurs : [];
  let katMap = _bacaKatPerDapurKasir();
  let seenMenuIds = new Set();
  let dapurBuckets = new Map();
  let dapurOrder = [];
  dapurs.forEach(d => {
    let id = String(d.id || '');
    if(!id || dapurBuckets.has(id)) return;
    dapurBuckets.set(id, { id, nama: String(d.nama || ''), byKat: new Map(), katOrder: [] });
    dapurOrder.push(id);
  });
  (menusList || []).forEach(m => {
    if(!m) return;
    let mid = String(m.id || '').trim();
    if(mid){
      if(seenMenuIds.has(mid)) return;
      seenMenuIds.add(mid);
    }
    let dInfo = resolveDapurMenuKasir(m);
    if(!dapurBuckets.has(dInfo.id)){
      dapurBuckets.set(dInfo.id, { id: dInfo.id, nama: dInfo.nama, byKat: new Map(), katOrder: [] });
      dapurOrder.push(dInfo.id);
    }
    let bucket = dapurBuckets.get(dInfo.id);
    let katNama = kategoriMenuKasir(m);
    let katKey = katNama.toLowerCase();
    if(!bucket.byKat.has(katKey)){
      bucket.byKat.set(katKey, { nama: katNama, items: [] });
      bucket.katOrder.push(katKey);
    }
    bucket.byKat.get(katKey).items.push(m);
  });
  let groups = [];
  dapurOrder.forEach(did => {
    let bucket = dapurBuckets.get(did);
    if(!bucket || !bucket.katOrder.length) return;
    let cfgList = Array.isArray(katMap[did]) ? katMap[did] : [];
    let orderedKatKeys = [];
    let seenKat = new Set();
    cfgList.forEach(cn => {
      let ck = String(cn || '').trim().toLowerCase();
      if(ck && bucket.byKat.has(ck) && !seenKat.has(ck)){
        seenKat.add(ck);
        orderedKatKeys.push(ck);
      }
    });
    bucket.katOrder.forEach(ck => {
      if(!seenKat.has(ck)){ seenKat.add(ck); orderedKatKeys.push(ck); }
    });
    let categories = orderedKatKeys.map(ck => bucket.byKat.get(ck)).filter(c => c && c.items.length > 0);
    if(categories.length > 0){
      groups.push({ id: bucket.id, nama: bucket.nama, categories });
    }
  });
  let totalDapurToko = Math.max(dapurs.length, groups.length);
  return { totalDapurToko, groups };
}

if(!KODE){ location.href = 'masuk.html'; }
else {
  cekLisensiKasir().then(async () => {
    if(getShopToken() && localStorage.getItem('km_sesi_kasir_' + KODE) === '1'){
      await syncSettingsKasir();
      if(typeof _terapkanLabelPajakPembeliKasir === 'function') _terapkanLabelPajakPembeliKasir();
      if(typeof muatEinvoiceConfigKasir === 'function') muatEinvoiceConfigKasir().catch(() => {});
      if(typeof muatSaluranConfigKasir === 'function') muatSaluranConfigKasir().catch(() => {});
      if(typeof muatPengaturanKasir === 'function') muatPengaturanKasir().catch(() => {});
      let _kv = _bacaKasirView();
      _kasirRestoringView = true;
      let _cariKasirEl = document.getElementById('cariMenuKasir');
      if(_cariKasirEl && _kv.cariMenu) _cariKasirEl.value = String(_kv.cariMenu);
      bukaGateKasir();
      await loadAll(renderKasir);
      if(_kv.sideTab) pilihTabSidebarKasir(String(_kv.sideTab));
      if(_kv.riwayatOpen) toggleRiwayatStrukKasir(true);
      if(_kv.sheet === 'saluran' && typeof window.bukaSheetOrderKasir === 'function') window.bukaSheetOrderKasir('saluran');
      else if(_kv.sheet === 'meja' && typeof window.bukaSheetOrderKasir === 'function') window.bukaSheetOrderKasir('meja');
      else if(_kv.sheet === 'opsi') bukaSheetBayarKasir();
      else if(_kv.sheet === 'menu') bukaMenuKasir();
      if(_kv.shiftOpen){
        let boxSh = document.getElementById('boxShiftKasir');
        if(boxSh && boxSh.classList.contains('hidden')){
          boxSh.classList.remove('hidden');
          renderShiftKasir();
        }
      }
      if(_kv.modal && _kv.modal.type){
        try{
          if(_kv.modal.type === 'absen'){
            bukaModalAbsen();
          } else if(_kv.modal.type === 'qrBayar'){
            if(typeof muatPengaturanKasir === 'function') await muatPengaturanKasir().catch(() => {});
            bukaModalQrBayarKasir();
          } else if(_kv.modal.type === 'struk' && _kv.modal.text){
            strukTerakhir = String(_kv.modal.text);
            let sp = document.getElementById('strukPrint');
            if(sp) sp.innerText = strukTerakhir;
            let ms = document.getElementById('modalStruk');
            if(ms){ ms.style.display = 'flex'; ms.classList.add('open'); }
          }
        }catch(_){}
      }
      _kasirRestoringView = false;
      startPush(renderKasir);
      setTimeout(syncOfflineKasir, 2000);
    }else{
      localStorage.removeItem('km_sesi_kasir_' + KODE);
      cekKunciPinKasir();
    }
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = esc(formatErrJaringanUmumKasir(e, TT('gagal_cek_lisensi','Gagal cek lisensi'))) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}

function logoutKasir(){
  try{
    if(unsubscribe){ unsubscribe(); unsubscribe = null; }
    else if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){ window.KMSubscribe.stop(); }
    var token = getShopToken() || (KODE ? (localStorage.getItem('km_token_kasir_' + KODE) || '') : '');
    if(token){ try{ fetch('/api/auth/logout', { method:'POST', headers:{'X-Shop-Token': token}, keepalive:true }).catch(function(){}); }catch(_){} }
    if(KODE){
      localStorage.removeItem('km_sesi_kasir_' + KODE);
      localStorage.removeItem('staf_kasir_' + KODE);
      localStorage.removeItem('km_token_kasir_' + KODE);
      if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'kasir');
    }
    localStorage.removeItem('km_pin'); localStorage.removeItem('km_sesi'); sessionStorage.clear();
  }catch(_){}
  location.href = 'masuk.html';
}
if(typeof window !== 'undefined') window.logoutKasir = logoutKasir;

let _sedangAbsen = false;
function formatJamAbsenKasir(iso){
  if(!iso) return '-';
  try{
    let loc = typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY';
    let locNeg = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function')
      ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '')
      : '';
    let opts = { timeZone: tzWarung(), hour: '2-digit', minute: '2-digit' };
    if(locNeg === 'id-ID') opts.hour12 = false;
    return new Date(iso).toLocaleTimeString(loc, opts);
  }catch(_){
    return String(iso).slice(11, 16) || '-';
  }
}
function formatDurasiAbsenKasir(menit){
  let m = Math.max(0, Math.round(Number(menit) || 0));
  let j = Math.floor(m / 60);
  let s = m % 60;
  return j > 0 ? (j + ' ' + TT('jam_singkat','jam') + ' ' + s + ' ' + TT('mnt_singkat','mnt')) : (s + ' ' + TT('mnt_singkat','mnt'));
}
function setAbsenMsg(txt, isErr){
  let el = document.getElementById('absenMsg');
  if(!el) return;
  el.textContent = txt || '';
  el.className = isErr ? 'toast-msg text-danger' : 'toast-msg text-success';
}
function bukaModalAbsen(){
  let sel = document.getElementById('absenStafSelect');
  if(sel){
    let list = Array.isArray(db.stafs) ? db.stafs : [];
    if(!list.length){
      sel.innerHTML = '<option value="">' + esc(TT('belum_ada_staf','Belum ada data staf')) + '</option>';
    }else{
      sel.innerHTML = list.map(s => `<option value="${escAttr(s.id)}">${esc(s.n)}${s.p ? ' (' + esc(s.p) + ')' : ''}</option>`).join('');
      let found = list.find(s => s.n === stafKasirDipilih);
      if(found) sel.value = found.id;
    }
  }
  let pinEl = document.getElementById('absenPinInput');
  if(pinEl) pinEl.value = '';
  setAbsenMsg('', false);
  let modal = document.getElementById('modalAbsen');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  _tulisKasirView({ modal: { type: 'absen' } });
}
function tutupModalAbsen(){
  let pinEl = document.getElementById('absenPinInput');
  if(pinEl) pinEl.value = '';
  let modal = document.getElementById('modalAbsen');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
  _tulisKasirView({ modal: null });
}
async function absenKirim(jenis){
  if(_sedangAbsen) return;
  let tipe = jenis === 'pulang' ? 'pulang' : 'masuk';
  let sel = document.getElementById('absenStafSelect');
  let pinEl = document.getElementById('absenPinInput');
  let stafId = sel ? String(sel.value || '').trim() : '';
  let pin = pinEl ? String(pinEl.value || '').trim() : '';
  if(!stafId){ setAbsenMsg(TT('absen_pilih_staf_dulu','Pilih nama staf terlebih dahulu.'), true); return; }
  if(!/^\d{4}$/.test(pin)){ setAbsenMsg(TT('pin_wajib_4','PIN wajib 4 angka.'), true); return; }

  _sedangAbsen = true;
  let btnM = document.getElementById('btnAbsenMasuk');
  let btnP = document.getElementById('btnAbsenPulang');
  if(btnM) btnM.disabled = true;
  if(btnP) btnP.disabled = true;
  setAbsenMsg(TT('memproses','Memproses...'), false);
  try{
    let data = await apiPost('/api/absen/' + tipe, {
      kode_warung: KODE,
      staf_id: stafId,
      pin: pin
    }, { noClearOn401: true });
    let row = data && data.row ? data.row : {};
    if(tipe === 'masuk'){
      setAbsenMsg(TT('absen_masuk_ok','Absen masuk tercatat') + ': ' + (row.nama_staf || '') + ' ' + TT('absen_pukul','pukul') + ' ' + formatJamAbsenKasir(row.jam_masuk) + '.', false);
    }else{
      setAbsenMsg(TT('absen_pulang_ok','Absen pulang tercatat') + ': ' + (row.nama_staf || '') + ' ' + TT('absen_pukul','pukul') + ' ' + formatJamAbsenKasir(row.jam_pulang) + ' (' + formatDurasiAbsenKasir(row.durasi_menit) + ').', false);
    }
  }catch(e){
    setAbsenMsg(formatErrJaringanUmumKasir(e, TT('gagal_absen','Gagal memproses absensi.')), true);
  }finally{
    if(pinEl) pinEl.value = '';
    if(btnM) btnM.disabled = false;
    if(btnP) btnP.disabled = false;
    _sedangAbsen = false;
  }
}
function renderJadwalHariIniKasir(data){
  let metaEl = document.getElementById('jadwalHariIniMeta');
  let listEl = document.getElementById('jadwalHariIniList');
  if(!listEl) return;
  let d = data || {};
  let rows = Array.isArray(d.rows) ? d.rows : [];
  if(metaEl){
    let labelHari = (d.nama_hari ? d.nama_hari + ', ' : '') + (d.tanggal || '');
    metaEl.textContent = labelHari ? (labelHari + ' • ' + rows.length + ' ' + TT('staf_dijadwalkan','staf dijadwalkan')) : (rows.length + ' ' + TT('staf_dijadwalkan','staf dijadwalkan'));
  }
  if(!rows.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('tidak_ada_jadwal','Tidak ada jadwal kerja hari ini.')) + '</div>';
    return;
  }
  listEl.innerHTML = rows.map(r => `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line-soft)">
      <div>
        <b>${esc(r.nama_staf)}</b>${r.peran ? ' <small class="muted">(' + esc(r.peran) + ')</small>' : ''}
      </div>
      <span class="num" style="font-weight:700;white-space:nowrap">${esc(r.jam_masuk)} – ${esc(r.jam_pulang)}</span>
    </div>
  `).join('');
}
async function muatJadwalHariIniKasir(){
  if(!KODE) return null;
  try{
    let data = await apiPost('/api/jadwal/hari-ini', { kode_warung: KODE }, { noClearOn401: true });
    renderJadwalHariIniKasir(data);
    return data;
  }catch(e){
    let listEl = document.getElementById('jadwalHariIniList');
    if(listEl) listEl.innerHTML = '<span class="muted">' + esc(TT('gagal_muat_jadwal','Gagal memuat jadwal hari ini.')) + '</span>';
    return null;
  }
}
if(typeof window !== 'undefined'){
  window.bukaModalAbsen = bukaModalAbsen;
  window.tutupModalAbsen = tutupModalAbsen;
  window.absenKirim = absenKirim;
  window.muatJadwalHariIniKasir = muatJadwalHariIniKasir;
}

// ==========================================================
// KESIAPAN E-INVOICE (Nomor 2 — tanpa sambung API LHDN/Coretax)
// ==========================================================
let _einvoiceConfigKasir = null;

function _terapkanLabelPajakPembeliKasir(){
  let taxEl = document.getElementById('kasirEinvoiceTaxId');
  let neg = (_einvoiceConfigKasir && _einvoiceConfigKasir.negara)
    || (typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(typeof KODE !== 'undefined' ? KODE : '') : '');
  let up = String(neg || '').toUpperCase();
  if(taxEl){
    if(up === 'ID'){
      taxEl.placeholder = TT('einv_pembeli_tax_id','NPWP Pembeli (opsional)');
    }else if(up === 'MY'){
      taxEl.placeholder = TT('einv_pembeli_tax_my','TIN Pembeli (opsional)');
    }else{
      taxEl.placeholder = 'ID Pajak Pembeli (opsional)';
    }
  }
  let cfg = (typeof window.getNegaraConfig === 'function') ? window.getNegaraConfig(up) : null;
  if(cfg && cfg.contoh_hp){
    let ph = TT('contoh_prefix','Contoh:') + ' ' + cfg.contoh_hp;
    let loyHp = document.getElementById('kasirLoyaltyPhone');
    if(loyHp) loyHp.placeholder = ph;
    let einvHp = document.getElementById('kasirEinvoiceHp');
    if(einvHp) einvHp.placeholder = ph;
  }
}

async function muatEinvoiceConfigKasir(){
  if(!KODE) return null;
  try{
    let res = await apiPost('/api/einvoice/config-get', { kode_warung: KODE }, { noClearOn401: true });
    if(res && res.ok){
      _einvoiceConfigKasir = res;
      _terapkanLabelPajakPembeliKasir();
      return res;
    }
  }catch(_){}
  return null;
}

function toggleEinvoiceKasir(){
  let chk = document.getElementById('kasirEinvoiceMinta');
  let box = document.getElementById('kasirEinvoiceFields');
  if(!box) return;
  let show = Boolean(chk && chk.checked);
  box.classList.toggle('hidden', !show);
  box.style.display = show ? 'flex' : 'none';
  if(show) _terapkanLabelPajakPembeliKasir();
}

function bacaEinvoiceInputKasir(){
  let chk = document.getElementById('kasirEinvoiceMinta');
  if(!chk || !chk.checked) return { minta: false, pembeli: null, error: '' };
  let nama = ((document.getElementById('kasirEinvoiceNama') || {}).value || '').trim();
  let tax_id = ((document.getElementById('kasirEinvoiceTaxId') || {}).value || '').trim();
  let alamat = ((document.getElementById('kasirEinvoiceAlamat') || {}).value || '').trim();
  let hp = ((document.getElementById('kasirEinvoiceHp') || {}).value || '').trim();
  if(!nama){
    return { minta: true, pembeli: null, error: TT('einv_pembeli_nama_wajib','Nama pembeli wajib diisi jika minta e-Invoice.') };
  }
  return { minta: true, pembeli: { nama, tax_id, alamat, hp }, error: '' };
}

function resetEinvoiceInputKasir(){
  let chk = document.getElementById('kasirEinvoiceMinta');
  if(chk) chk.checked = false;
  ['kasirEinvoiceNama', 'kasirEinvoiceTaxId', 'kasirEinvoiceAlamat', 'kasirEinvoiceHp'].forEach(id => {
    let el = document.getElementById(id);
    if(el) el.value = '';
  });
  toggleEinvoiceKasir();
}

if(typeof window !== 'undefined'){
  window.muatEinvoiceConfigKasir = muatEinvoiceConfigKasir;
  window.toggleEinvoiceKasir = toggleEinvoiceKasir;
  window.bacaEinvoiceInputKasir = bacaEinvoiceInputKasir;
  window.resetEinvoiceInputKasir = resetEinvoiceInputKasir;
}

// =========================================================
// SALURAN PENJUALAN MANUAL (GrabFood / foodpanda / ShopeeFood / GoFood / WhatsApp)
// =========================================================
let _saluranConfigKasir = null;
let saluranDipilihKasir = '';
let saluranOrderNoKasir = '';
let saluranPromoKasir = '';
let saluranOngkirKasir = '';
let saluranDiskaunKasir = '';

function getActiveSaluranObjKasir(){
  if(!saluranDipilihKasir || !_saluranConfigKasir || !Array.isArray(_saluranConfigKasir.channels)) return null;
  return _saluranConfigKasir.channels.find(c => c.kode === saluranDipilihKasir && c.aktif) || null;
}

async function muatSaluranConfigKasir(){
  if(!KODE || typeof apiPost !== 'function') return null;
  try{
    let res = await apiPost('/api/saluran/config-get', { kode_warung: KODE });
    if(res && res.ok){
      _saluranConfigKasir = res;
      if(saluranDipilihKasir && !getActiveSaluranObjKasir()) saluranDipilihKasir = '';
      renderSaluranSelectorKasir();
      renderOrderKasir();
    }
    return res;
  }catch(_){
    return null;
  }
}

function renderSaluranSelectorKasir(){
  let box = document.getElementById('listSaluranKasir');
  let wrap = document.getElementById('kasirSaluranOrderNoWrap');
  if(!box) return;
  let activeChannels = (_saluranConfigKasir && Array.isArray(_saluranConfigKasir.channels))
    ? _saluranConfigKasir.channels.filter(c => c.aktif)
    : [];
  let btns = `<button type="button" class="btn-ghost ${!saluranDipilihKasir ? 'is-active' : ''}" onclick="pilihSaluranKasir('')">${esc(TT('sal_normal_lbl','Biasa (Meja / Bungkus)'))}</button>`;
  btns += activeChannels.map(ch => {
    let pctTxt = Number(ch.markup_persen) > 0 ? ` (+${Number(ch.markup_persen)}%)` : '';
    return `<button type="button" class="btn-ghost ${saluranDipilihKasir === ch.kode ? 'is-active' : ''}" onclick="pilihSaluranKasir('${escAttr(ch.kode)}')">${esc(ch.nama)}${esc(pctTxt)}</button>`;
  }).join('');
  box.innerHTML = btns;
  let chActive = getActiveSaluranObjKasir();
  if(wrap) wrap.classList.toggle('hidden', !chActive);
}

function pilihSaluranKasir(kode){
  saluranDipilihKasir = String(kode || '');
  let chActive = getActiveSaluranObjKasir();
  let factor = chActive ? (1 + (Number(chActive.markup_persen) || 0) / 100) : 1;
  keranjangKasir.forEach(item => {
    if(item.hargaManual) return;
    let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama));
    if(!m) return;
    let hd = hargaDiskonMenuKasir(m);
    let extra = Number(item.extraHarga) || 0;
    item.harga = Math.round(((hd.hAkhir + extra) * factor) * 100) / 100;
    item.hAsli = Math.round((((Number(m.h) || 0) + extra) * factor) * 100) / 100;
  });
  simpanCartKasirLokal();
  renderOrderKasir();
}

function setSaluranOrderNoKasir(val){
  saluranOrderNoKasir = String(val || '').slice(0, 60);
}
function setSaluranPromoKasir(val){
  saluranPromoKasir = String(val || '').trim();
}
function setSaluranOngkirKasir(val){
  saluranOngkirKasir = String(val || '').trim();
}
function setSaluranDiskaunKasir(val){
  saluranDiskaunKasir = String(val || '').trim();
}

function setHargaManualKasirCartIdx(idx, val){
  let item = keranjangKasir[idx];
  if(!item) return;
  let num = Number(val);
  if(val === '' || !Number.isFinite(num) || num < 0) return;
  item.harga = Math.round(num * 100) / 100;
  item.hargaManual = true;
  simpanCartKasirLokal();
  let total = keranjangKasir.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
  let totEl = document.getElementById('totalKeranjangKasir');
  if(totEl) totEl.innerText = TT('total','Total') + ': ' + FM(total);
}

function tampilkanStrukDapurSaluranKasir(ch, orderNo, items){
  let lines = [];
  lines.push('================================');
  lines.push('  ' + TT('sal_dapur_badge', 'ORDER SALURAN'));
  lines.push('  >>> ' + String(ch.nama || '').toUpperCase() + ' <<<');
  lines.push('  ### #' + String(orderNo || '') + ' ###');
  lines.push('================================');
  lines.push(TT('waktu','Waktu') + ': ' + new Date().toLocaleString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() }));
  lines.push(TT('sal_bayar_via','Sudah dibayar lewat') + ': ' + ch.nama);
  lines.push('(' + TT('sal_tidak_masuk_laci','Tidak masuk laci kasir') + ')');
  lines.push('--------------------------------');
  (items || []).forEach(it => {
    lines.push(String(it.qty || 1) + 'x ' + String(it.nama || '') + (it.varian ? ' [' + it.varian + ']' : ''));
    if(it.catatan) lines.push('   > ' + it.catatan);
  });
  lines.push('================================');
  strukTerakhir = lines.join('\n');
  let pEl = document.getElementById('strukPrint');
  if(pEl) pEl.innerText = strukTerakhir;
  let infoEl = document.getElementById('strukInfo');
  if(infoEl) infoEl.innerText = TT('sal_struk_dapur','Struk Dapur Saluran') + ': ' + ch.nama + ' #' + orderNo;
  if(typeof setRawbtFallbackVisibleKasir === 'function') setRawbtFallbackVisibleKasir(false);
  if(typeof clearRawbtWatchKasir === 'function') clearRawbtWatchKasir();
  let m = document.getElementById('modalStruk');
  if(m){
    if(typeof applyPaperWidthModalKasir === 'function' && typeof getPrinterConfigKasir === 'function'){
      applyPaperWidthModalKasir(m, getPrinterConfigKasir().paperWidth);
    }
    m.style.display = 'flex'; m.classList.add('open');
  }
}

if(typeof window !== 'undefined'){
  window.muatSaluranConfigKasir = muatSaluranConfigKasir;
  window.pilihSaluranKasir = pilihSaluranKasir;
  window.setSaluranOrderNoKasir = setSaluranOrderNoKasir;
  window.setSaluranPromoKasir = setSaluranPromoKasir;
  window.setSaluranOngkirKasir = setSaluranOngkirKasir;
  window.setSaluranDiskaunKasir = setSaluranDiskaunKasir;
  window.setHargaManualKasirCartIdx = setHargaManualKasirCartIdx;
  window.tampilkanStrukDapurSaluranKasir = tampilkanStrukDapurSaluranKasir;
}

// =========================================================
// QR BAYAR TOKO DI LAYAR KASIR (Item 4)
// =========================================================
let _pengaturanKasir = null;

function isSafeQrSrcKasir(raw){
  let s = String(raw || '').trim();
  if(!s) return false;
  if(/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return true;
  if(/^https?:\/\//i.test(s)) return true;
  return false;
}

function renderQrBayarTokoKasir(rowOverride){
  let row = rowOverride !== undefined ? rowOverride : _pengaturanKasir;
  let qrUrl = row && row.qr_bayar_url ? String(row.qr_bayar_url).trim() : '';
  let valid = isSafeQrSrcKasir(qrUrl);
  let imgWrap = document.getElementById('kasirQrBayarImgWrap');
  let imgEl = document.getElementById('kasirQrBayarImg');
  let emptyEl = document.getElementById('kasirQrBayarEmpty');
  let btnZoom = document.getElementById('btnPerbesarQrKasir');
  let rekEl = document.getElementById('kasirQrBayarRek');
  let modalImg = document.getElementById('modalQrBayarKasirImg');
  let modalRek = document.getElementById('modalQrBayarKasirRek');

  let bank = row && row.nama_bank ? String(row.nama_bank).trim() : '';
  let noRek = row && row.no_rekening ? String(row.no_rekening).trim() : '';
  let pemilik = row && row.nama_pemilik ? String(row.nama_pemilik).trim() : '';
  let rekParts = [bank, noRek, pemilik].filter(Boolean);
  let rekText = rekParts.join(' · ');

  if(valid){
    if(imgEl) imgEl.setAttribute('src', qrUrl);
    if(modalImg) modalImg.setAttribute('src', qrUrl);
    if(imgWrap) imgWrap.classList.remove('hidden');
    if(emptyEl) emptyEl.classList.add('hidden');
    if(btnZoom) btnZoom.classList.remove('hidden');
    if(rekEl){ rekEl.textContent = rekText; rekEl.style.display = rekText ? 'block' : 'none'; }
    if(modalRek){ modalRek.textContent = rekText; modalRek.style.display = rekText ? 'block' : 'none'; }
  }else{
    if(imgEl) imgEl.removeAttribute('src');
    if(modalImg) modalImg.removeAttribute('src');
    if(imgWrap) imgWrap.classList.add('hidden');
    if(emptyEl) emptyEl.classList.remove('hidden');
    if(btnZoom) btnZoom.classList.add('hidden');
    if(rekEl){ rekEl.textContent = ''; rekEl.style.display = 'none'; }
    if(modalRek){ modalRek.textContent = ''; modalRek.style.display = 'none'; }
  }
}

async function muatPengaturanKasir(){
  if(!KODE || typeof apiPost !== 'function') return null;
  try{
    let res = await apiPost('/api/pengaturan/get', { kode_warung: KODE }, { noClearOn401: true });
    _pengaturanKasir = (res && res.row) ? res.row : null;
  }catch(_){
    _pengaturanKasir = null;
  }
  renderQrBayarTokoKasir(_pengaturanKasir);
  return _pengaturanKasir;
}

function bukaModalQrBayarKasir(){
  let qrUrl = _pengaturanKasir && _pengaturanKasir.qr_bayar_url ? String(_pengaturanKasir.qr_bayar_url).trim() : '';
  if(!isSafeQrSrcKasir(qrUrl)) return;
  let m = document.getElementById('modalQrBayarKasir');
  if(m){ m.style.display = 'flex'; m.classList.add('open'); }
  _tulisKasirView({ modal: { type: 'qrBayar' } });
}

function tutupModalQrBayarKasir(){
  let m = document.getElementById('modalQrBayarKasir');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
  _tulisKasirView({ modal: null });
}

if(typeof window !== 'undefined'){
  window.isSafeQrSrcKasir = isSafeQrSrcKasir;
  window.muatPengaturanKasir = muatPengaturanKasir;
  window.renderQrBayarTokoKasir = renderQrBayarTokoKasir;
  window.bukaModalQrBayarKasir = bukaModalQrBayarKasir;
  window.tutupModalQrBayarKasir = tutupModalQrBayarKasir;
  window.__kmPageBusy = function(){
    if(_sedangLunas) return { busy: true, reason: 'sedang_bayar_lunas' };
    if(_sedangKirimKasir) return { busy: true, reason: 'sedang_kirim_order' };
    if(_sedangAbsen) return { busy: true, reason: 'sedang_absen' };
    if(Array.isArray(keranjangKasir) && keranjangKasir.length > 0) return { busy: true, reason: 'keranjang_kasir_berisi' };
    if(mejaDetailAktifKasir) return { busy: true, reason: 'detail_meja_terbuka' };
    if(_splitMeja) return { busy: true, reason: 'split_bill_aktif' };
    if(kasirState && typeof kasirState === 'object'){
      let ksKeys = Object.keys(kasirState);
      for(let i = 0; i < ksKeys.length; i++){
        let st = kasirState[ksKeys[i]];
        if(!st) continue;
        if((Number(st.bayar) || 0) > 0 || (Number(st.diskon) || 0) > 0) return { busy: true, reason: 'nominal_bayar_terisi' };
        if(Array.isArray(st.campurRows) && st.campurRows.some(r => r && (Number(r.nominal) || 0) > 0)){
          return { busy: true, reason: 'bayar_campur_terisi' };
        }
      }
    }
    return { busy: false };
  };
}

// =========================================================
// CUSTOMER DISPLAY / LAYAR PELANGGAN (Pairing 1x + Push hanya saat bayar/lunas)
// =========================================================
let _cdPairCountdownTimer = null;
let _cdPairExpireAt = 0;

function isCustomerDisplayAktifKasir(){
  if(typeof LISENSI === 'undefined' || !LISENSI) return false;
  return LISENSI.customer_display_aktif === true || LISENSI.customer_display_aktif === 1;
}

function isCustomerDisplayPairedKasir(){
  if(!isCustomerDisplayAktifKasir()) return false;
  try{
    let k = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    return Boolean(k && localStorage.getItem('km_cd_paired_' + k) === '1');
  }catch(_){ return false; }
}

function setCustomerDisplayPairedKasir(flag){
  try{
    let k = String(typeof KODE !== 'undefined' ? KODE : '').trim().toUpperCase();
    if(!k) return;
    if(flag) localStorage.setItem('km_cd_paired_' + k, '1');
    else localStorage.removeItem('km_cd_paired_' + k);
  }catch(_){}
}

function syncTombolLayarPelangganKasir(){
  let btn = document.getElementById('btnBukaLayarPelanggan');
  if(!btn || !btn.classList) return;
  if(isCustomerDisplayAktifKasir()){
    btn.classList.remove('hidden');
  }else{
    btn.classList.add('hidden');
  }
}

function muatQrLibKasir(){
  if(typeof QRCode !== 'undefined') return Promise.resolve(true);
  if(typeof document === 'undefined') return Promise.resolve(false);
  return new Promise(function(resolve){
    let s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload = function(){ resolve(typeof QRCode !== 'undefined'); };
    s.onerror = function(){ resolve(false); };
    document.head.appendChild(s);
  });
}

function clearCdPairCountdownKasir(){
  if(_cdPairCountdownTimer){
    clearInterval(_cdPairCountdownTimer);
    _cdPairCountdownTimer = null;
  }
}

function updateCdPairCountdownKasir(){
  let el = document.getElementById('cdPairCountdown');
  if(!el) return;
  let sisa = Math.max(0, Math.ceil((_cdPairExpireAt - Date.now()) / 1000));
  if(sisa <= 0){
    el.textContent = 'Kode sudah habis. Klik Buat Kode Baru.';
    clearCdPairCountdownKasir();
  }else{
    el.textContent = 'Sisa waktu: ' + sisa + ' detik';
  }
}

async function buatKodePairingCustomerDisplayKasir(){
  if(!isCustomerDisplayAktifKasir()) return null;
  let qrBox = document.getElementById('cdPairQrBox');
  let codeEl = document.getElementById('cdPairCodeTxt');
  let msgEl = document.getElementById('cdPairMsg');
  let btnRef = document.getElementById('btnCdPairRefresh');
  clearCdPairCountdownKasir();
  if(msgEl) msgEl.textContent = '';
  if(codeEl) codeEl.textContent = '------';
  if(qrBox) qrBox.textContent = 'Memuat...';
  if(btnRef) btnRef.disabled = true;
  try{
    let res = await apiPost('/api/customer-display-pair-start', { kode_warung: KODE, channel: '1' }, { noClearOn401: true });
    if(!res || !res.ok || !res.pair_code){
      if(msgEl) msgEl.textContent = (res && res.error) || 'Gagal membuat kode pairing.';
      if(qrBox) qrBox.textContent = '-';
      return null;
    }
    setCustomerDisplayPairedKasir(true);
    let pairCode = String(res.pair_code);
    if(codeEl) codeEl.textContent = pairCode;
    let pairUrl = (typeof location !== 'undefined' && location.origin ? location.origin : '') + String(res.pair_path || ('/customer-display?pair=' + encodeURIComponent(res.pair_token || '')));
    let ttlSec = Number(res.expires_in) || 60;
    _cdPairExpireAt = Date.now() + ttlSec * 1000;
    updateCdPairCountdownKasir();
    _cdPairCountdownTimer = setInterval(updateCdPairCountdownKasir, 1000);

    if(qrBox){
      qrBox.textContent = '';
      let okLib = await muatQrLibKasir();
      if(okLib && typeof QRCode !== 'undefined'){
        new QRCode(qrBox, { text: pairUrl, width: 196, height: 196, correctLevel: QRCode.CorrectLevel.M });
      }else{
        qrBox.textContent = pairUrl;
      }
    }
    return res;
  }catch(e){
    if(msgEl) msgEl.textContent = formatErrJaringanUmumKasir(e, 'Gagal membuat kode pairing.');
    if(qrBox) qrBox.textContent = '-';
    return null;
  }finally{
    if(btnRef) btnRef.disabled = false;
  }
}

function bukaModalCustomerDisplayKasir(){
  if(!isCustomerDisplayAktifKasir()) return;
  let m = document.getElementById('modalCustomerDisplayPair');
  if(m){ m.style.display = 'flex'; m.classList.add('open'); }
  buatKodePairingCustomerDisplayKasir();
}

function tutupModalCustomerDisplayKasir(){
  clearCdPairCountdownKasir();
  let m = document.getElementById('modalCustomerDisplayPair');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
}

function buildCustomerDisplayPayloadKasir(status, list, h, bayarVal, kemVal){
  let st = String(status || '').toLowerCase() === 'lunas' ? 'lunas' : 'bayar';
  let rows = Array.isArray(list) ? list : [];
  let items = rows.map(function(o){
    let hd = (typeof hargaDiskon === 'function') ? hargaDiskon(o) : { hUnit: Number(o && o.harga) || 0, total: (Number(o && o.harga) || 0) * (Number(o && o.qty) || 1) };
    return {
      nama: String((o && (o.menu || o.nama)) || '').slice(0, 80),
      qty: Number(o && o.qty) || 1,
      harga: Math.round((Number(hd.hUnit) || 0) * 100) / 100,
      subtotal: Math.round((Number(hd.total) || 0) * 100) / 100
    };
  }).filter(function(it){ return Boolean(it.nama); });
  let discNominal = Math.round(((Number(h && h.diskonMenu) || 0) + (Number(h && h.diskonTambahan) || 0) + (Number(h && h.redeemPotongan) || 0)) * 100) / 100;
  let payload = {
    kode_warung: KODE,
    channel: '1',
    status: st,
    items: items,
    diskon: discNominal,
    pajak: Math.round((Number(h && h.pajakNilai) || 0) * 100) / 100,
    service: Math.round((Number(h && h.serviceNilai) || 0) * 100) / 100,
    total: Math.round((Number(h && h.totalAkhir) || 0) * 100) / 100,
    bayar: Math.round((Number(bayarVal) || 0) * 100) / 100,
    kembali: Math.round((Number(kemVal) || 0) * 100) / 100
  };
  if(st === 'bayar' && _pengaturanKasir && _pengaturanKasir.qr_bayar_url && isSafeQrSrcKasir(_pengaturanKasir.qr_bayar_url)){
    payload.qr_url = String(_pengaturanKasir.qr_bayar_url).trim();
    if(_pengaturanKasir.nama_bank) payload.nama_bank = String(_pengaturanKasir.nama_bank).trim();
    if(_pengaturanKasir.no_rekening) payload.no_rekening = String(_pengaturanKasir.no_rekening).trim();
    if(_pengaturanKasir.nama_pemilik) payload.nama_pemilik = String(_pengaturanKasir.nama_pemilik).trim();
  }
  return payload;
}

function kirimCustomerDisplayBayarKasir(status, list, h, bayarVal, kemVal){
  // Prinsip hemat: add-on tidak aktif atau layar belum pernah dibuka/dipairing -> nol request.
  if(!isCustomerDisplayAktifKasir() || !isCustomerDisplayPairedKasir()) return Promise.resolve(false);
  if(typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
  if(typeof apiPost !== 'function' || !KODE) return Promise.resolve(false);
  try{
    let payload = buildCustomerDisplayPayloadKasir(status, list, h, bayarVal, kemVal);
    return apiPost('/api/customer-display-push', payload, { noClearOn401: true })
      .then(function(){ return true; })
      .catch(function(){ return false; });
  }catch(_){
    return Promise.resolve(false);
  }
}

if(typeof window !== 'undefined'){
  window.isCustomerDisplayAktifKasir = isCustomerDisplayAktifKasir;
  window.syncTombolLayarPelangganKasir = syncTombolLayarPelangganKasir;
  window.bukaModalCustomerDisplayKasir = bukaModalCustomerDisplayKasir;
  window.tutupModalCustomerDisplayKasir = tutupModalCustomerDisplayKasir;
  window.buatKodePairingCustomerDisplayKasir = buatKodePairingCustomerDisplayKasir;
  window.buildCustomerDisplayPayloadKasir = buildCustomerDisplayPayloadKasir;
  window.kirimCustomerDisplayBayarKasir = kirimCustomerDisplayBayarKasir;
}
