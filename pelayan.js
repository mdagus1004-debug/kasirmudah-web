window.KM_PAGE_ROLE = 'pelayan';
function getShopToken(){
  try{
    if(window.kmGetShopToken) return window.kmGetShopToken(KODE, 'pelayan');
    return localStorage.getItem('km_token_pelayan_' + KODE) || '';
  }catch(_){ return ''; }
}
async function apiPost(path, body, opts){
  opts = opts || {};
  if(window.kmApiPost) return await window.kmApiPost(path, body, { role: 'pelayan', kode: KODE, ...opts });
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
function TT(k, fallback){ try{ if(typeof T === 'function'){ var v = T(k); if(v !== k) return v; } }catch(e){} return fallback || k; }
function tzWarung(){ return typeof window.getTimezoneWarung === 'function' ? window.getTimezoneWarung(KODE) : 'Asia/Kuala_Lumpur'; }
let KODE = window.getKodeWarung ? window.getKodeWarung() : '';
const _p = new URLSearchParams(location.search);
const QR_LOCK = _p.get('lock') === '1';
if(QR_LOCK && KODE){
  setTimeout(() => {
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('pelayan','Pelayan') + ' • ' + KODE; }
  }, 100);
}
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let stafPelayanDipilih = KODE ? (localStorage.getItem('staf_pelayan_' + KODE) || '') : '';
let mejaPilih = KODE ? (localStorage.getItem('km_meja_' + KODE) || '') : '';
let tipeOrderPelayan = KODE ? (localStorage.getItem('km_tipe_' + KODE) || 'dine') : 'dine';
let keranjang = [];
try{
  if(KODE) keranjang = JSON.parse(localStorage.getItem('km_keranjang_' + KODE) || '[]');
  if(!Array.isArray(keranjang)) keranjang = [];
}catch(e){ keranjang = []; }
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _sedangKirim = false;
let _pinOk = false;
let _prevTungguCount = -1;
let _prevSiapCount = -1;
let versiMenuLokal = KODE ? (Number(localStorage.getItem('km_versi_menu_' + KODE) || '0') || 0) : 0;
let snapshotAtPelayan = 0;
let _lastMenuVersiServer = 0;
let _menuReloadLock = false;
let MODE_RESTORAN_PELAYAN = 'tidak_layan_diri';
let TAMPILKAN_PELAYAN_AKTIF = true;
let PANGGIL_PELAYAN_LIST = [];
let tableGroupsPelayan = [];
let _mejaPindahAsalPelayan = '';
let _splitMejaPelayan = '';
let _sedangSplitPelayan = false;

function _getLangPelayanTahap3(){
  try{
    let l = String((typeof window !== 'undefined' && typeof window.getBahasa === 'function' ? window.getBahasa() : '') || (typeof localStorage !== 'undefined' && localStorage.getItem('bahasa_hp')) || '').trim().toLowerCase();
    if(l === 'ms' || l === 'id' || l === 'en') return l;
    let neg = String((LISENSI && LISENSI.negara) || (typeof window !== 'undefined' && typeof window.getNegaraWarung === 'function' ? window.getNegaraWarung(KODE) : '') || '').trim().toUpperCase();
    return neg === 'MY' ? 'ms' : 'id';
  }catch(_){ return 'id'; }
}
function _copyPelayanTahap3(){
  let lang = _getLangPelayanTahap3();
  let map = {
    id: {
      banner_title: 'Mode Layan Diri aktif, pelanggan pesan sendiri.',
      banner_body: 'Tombol ambil pesanan dan daftar meja disembunyikan. Layar ini hanya menampilkan status pesanan yang sedang berjalan dan panggilan pelayan dari pelanggan.',
      call_title: '🔔 Panggilan Pelayan',
      call_empty: 'Belum ada panggilan pelayan.',
      call_btn_done: 'Sudah Ditangani',
      call_meja: 'Meja',
      hidden_title: 'Menu Pelayan Disembunyikan',
      hidden_body: 'Menu Pelayan sedang disembunyikan oleh Pemilik. Data dan riwayat pelayan tetap aman. Hubungi Pemilik jika perlu ditampilkan kembali.',
      hidden_back: 'Kembali ke Halaman Masuk'
    },
    ms: {
      banner_title: 'Mode Layan Diri aktif, pelanggan pesan sendiri.',
      banner_body: 'Butang ambil pesanan dan senarai meja disembunyikan. Skrin ini hanya memaparkan status pesanan yang sedang berjalan dan panggilan pelayan daripada pelanggan.',
      call_title: '🔔 Panggilan Pelayan',
      call_empty: 'Tiada panggilan pelayan buat masa ini.',
      call_btn_done: 'Sudah Diuruskan',
      call_meja: 'Meja',
      hidden_title: 'Menu Pelayan Disembunyikan',
      hidden_body: 'Menu Pelayan sedang disembunyikan oleh Pemilik. Data dan sejarah pelayan kekal selamat. Hubungi Pemilik jika perlu dipaparkan semula.',
      hidden_back: 'Kembali ke Halaman Masuk'
    },
    en: {
      banner_title: 'Self-Service mode is active, customers order themselves.',
      banner_body: 'Order-taking buttons and waiting table lists are hidden. This screen only shows active order status and waiter calls from customers.',
      call_title: '🔔 Waiter Calls',
      call_empty: 'No waiter calls right now.',
      call_btn_done: 'Mark Handled',
      call_meja: 'Table',
      hidden_title: 'Waiter Menu Hidden',
      hidden_body: 'The Waiter menu is currently hidden by the Owner. Waiter data and order history remain safe. Contact the Owner to show it again.',
      hidden_back: 'Back to Login'
    }
  };
  return map[lang] || map.id;
}
function _setHiddenEl(id, hide){
  let el = document.getElementById(id);
  if(el && el.classList) el.classList.toggle('hidden', !!hide);
}
function terapkanVisibilitasPelayan(){
  let cp = _copyPelayanTahap3();
  let tEl = document.getElementById('txtPelayanHiddenTitle');
  let bEl = document.getElementById('txtPelayanHiddenBody');
  let aEl = document.getElementById('btnPelayanHiddenBack');
  if(tEl) tEl.textContent = cp.hidden_title;
  if(bEl) bEl.textContent = cp.hidden_body;
  if(aEl) aEl.textContent = cp.hidden_back;

  let hidden = (TAMPILKAN_PELAYAN_AKTIF === false);
  _setHiddenEl('pelayanDisembunyikanGate', !hidden);
  if(hidden){
    _setHiddenEl('pinGatePelayan', true);
    _setHiddenEl('pelayanContent', true);
    _setHiddenEl('pelayanStickyCta', true);
    if(unsubscribe){ try{ unsubscribe(); }catch(_){} unsubscribe = null; }
  }else{
    _setHiddenEl('pinGatePelayan', !!_pinOk);
    _setHiddenEl('pelayanContent', !_pinOk);
  }
  return !hidden;
}
function renderPanggilPelayan(){
  let cp = _copyPelayanTahap3();
  let titleEl = document.getElementById('txtPanggilPelayanTitle');
  if(titleEl) titleEl.textContent = cp.call_title;
  let listEl = document.getElementById('listPanggilPelayan');
  let waiting = (Array.isArray(PANGGIL_PELAYAN_LIST) ? PANGGIL_PELAYAN_LIST : []).filter(c => c && c.status !== 'selesai');
  let isSelf = (MODE_RESTORAN_PELAYAN === 'layan_diri');
  _setHiddenEl('cardPanggilPelayan', !isSelf && !waiting.length);
  if(!listEl) return;
  if(!waiting.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted" id="txtPanggilPelayanKosong">' + esc(cp.call_empty) + '</div>';
    return;
  }
  listEl.innerHTML = waiting.map(c => {
    let jam = '';
    try{
      if(c.waktu){
        let dt = new Date(c.waktu);
        if(!isNaN(dt.getTime())){
          jam = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
      }
    }catch(_){}
    return `<div class="item"><div><b>${esc(cp.call_meja)}: ${esc(c.meja || '-')}</b>${jam ? ` <small class="muted">${esc(jam)}</small>` : ''}${c.catatan ? `<br><span class="note-badge">${esc(c.catatan)}</span>` : ''}</div><div class="aksi"><button type="button" class="btn-primary" onclick="tanganiPanggilPelayan('${escAttr(c.id || '')}')">${esc(cp.call_btn_done)}</button></div></div>`;
  }).join('');
}
function terapkanModeLayanDiriPelayan(){
  let cp = _copyPelayanTahap3();
  let isSelf = (MODE_RESTORAN_PELAYAN === 'layan_diri');
  let bt = document.getElementById('txtBannerLayanDiriTitle');
  let bb = document.getElementById('txtBannerLayanDiriBody');
  if(bt) bt.textContent = cp.banner_title;
  if(bb) bb.textContent = cp.banner_body;

  let waitingCalls = (Array.isArray(PANGGIL_PELAYAN_LIST) ? PANGGIL_PELAYAN_LIST : []).filter(c => c && c.status !== 'selesai');
  _setHiddenEl('bannerModeLayanDiriPelayan', !isSelf);
  _setHiddenEl('cardPanggilPelayan', !isSelf && !waitingCalls.length);
  _setHiddenEl('colPelayanMenu', isSelf);
  _setHiddenEl('cardKeranjangPelayan', isSelf);
  _setHiddenEl('pelayanStickyCta', isSelf || TAMPILKAN_PELAYAN_AKTIF === false);
  _setHiddenEl('pelayanMobileTabs', isSelf);
  _setHiddenEl('pelayanSideTabs', isSelf);
  _setHiddenEl('sideBtnPelayanMenu', isSelf);
  _setHiddenEl('navBotPelayanMenu', isSelf);
  _setHiddenEl('navBotPelayanCart', isSelf);
  if(isSelf){
    _setHiddenEl('cardPendingQr', true);
    let cardOrder = document.getElementById('cardStatusOrderPelayan');
    if(cardOrder && cardOrder.classList){
      cardOrder.classList.remove('pelayan-m-hidden');
      cardOrder.classList.remove('pelayan-d-hidden');
      cardOrder.classList.remove('hidden');
    }
    renderPanggilPelayan();
  }else if(waitingCalls.length){
    renderPanggilPelayan();
  }
  return isSelf;
}
async function tanganiPanggilPelayan(callId){
  if(!callId) return;
  try{
    let res = await apiPost('/api/setting/set', {
      kode_warung: KODE,
      keyPrefix: 'panggil_pelayan',
      data: { action: 'ack', ack_id: callId },
    });
    if(res && res.data && Array.isArray(res.data.calls)){
      PANGGIL_PELAYAN_LIST = res.data.calls;
    }else{
      PANGGIL_PELAYAN_LIST = PANGGIL_PELAYAN_LIST.map(c => c && c.id === callId ? { ...c, status: 'selesai' } : c);
    }
    renderPanggilPelayan();
  }catch(e){
    setMsgPelayan(formatErrJaringanUmumPelayan(e, 'Gagal memperbarui panggilan pelayan.'), true);
  }
}
async function muatPanggilPelayan(){
  if(!KODE || !getShopToken()) return PANGGIL_PELAYAN_LIST;
  try{
    let r = await apiPost('/api/setting/get', { kode_warung: KODE, keyPrefix: 'panggil_pelayan' });
    if(r && r.ok && r.data && Array.isArray(r.data.calls)){
      PANGGIL_PELAYAN_LIST = r.data.calls;
    }
  }catch(_){}
  renderPanggilPelayan();
  return PANGGIL_PELAYAN_LIST;
}
async function syncModeDanVisibilitasPelayan(){
  if(!KODE) return { tampilkan_pelayan: true, mode_restoran: 'tidak_layan_diri' };
  let tok = getShopToken();
  let reqOpts = tok ? {} : { noAuth: true, noClearOn401: true };
  let baseBody = tok ? { kode_warung: KODE } : { kode_warung: KODE, source: 'katalog' };
  try{
    let [rTp, rMr] = await Promise.all([
      apiPost('/api/setting/get', { ...baseBody, keyPrefix: 'tampilkan_pelayan' }, reqOpts).catch(() => null),
      apiPost('/api/setting/get', { ...baseBody, keyPrefix: 'mode_restoran' }, reqOpts).catch(() => null),
    ]);
    if(rTp && rTp.ok){
      let tpVal = rTp.tampilkan_pelayan !== undefined ? rTp.tampilkan_pelayan : (rTp.data && rTp.data.tampilkan_pelayan);
      TAMPILKAN_PELAYAN_AKTIF = (tpVal !== false);
      try{ localStorage.setItem('km_tampil_pelayan_' + KODE, TAMPILKAN_PELAYAN_AKTIF ? '1' : '0'); }catch(_){}
    }
    if(rMr && rMr.ok && rMr.data && typeof rMr.data === 'object'){
      let m = String(rMr.data.mode_restoran || '').trim().toLowerCase();
      MODE_RESTORAN_PELAYAN = (m === 'layan_diri' || m === 'campuran') ? m : 'tidak_layan_diri';
    }
  }catch(_){}
  terapkanVisibilitasPelayan();
  terapkanModeLayanDiriPelayan();
  return { tampilkan_pelayan: TAMPILKAN_PELAYAN_AKTIF, mode_restoran: MODE_RESTORAN_PELAYAN };
}

function simpanCartLokal(){
  if(!KODE) return;
  try{
    localStorage.setItem('km_keranjang_' + KODE, JSON.stringify(keranjang));
    localStorage.setItem('km_meja_' + KODE, mejaPilih || '');
    localStorage.setItem('km_tipe_' + KODE, tipeOrderPelayan || 'dine');
  }catch(e){}
}

let _pelayanMsgTimer = null;
function setMsgPelayan(txt, isErr){
  let el = document.getElementById('pelayanOrderMsg');
  if(!el) return;
  if(_pelayanMsgTimer){ clearTimeout(_pelayanMsgTimer); _pelayanMsgTimer = null; }
  el.textContent = txt || '';
  el.className = 'toast-msg' + (isErr ? ' err' : '');
  if(typeof el.setAttribute === 'function'){
    el.setAttribute('role', isErr ? 'alert' : 'status');
    el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  }
  if(txt && !isErr){
    _pelayanMsgTimer = setTimeout(() => { if(el && el.textContent === txt) el.textContent = ''; }, 4000);
  }
}
function formatErrJaringanPelayan(e){
  let msg = String((e && e.data && e.data.error) || (e && e.message) || '').trim();
  let isNet = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(msg) || (e && Number(e.status) >= 500);
  if(isNet || !msg){
    return TT('err_jaringan_keranjang_aman', 'Gagal mengirim pesanan karena gangguan jaringan atau server. Pesanan Anda tetap aman di keranjang, silakan coba lagi.');
  }
  return TT('gagal', 'Gagal') + ': ' + msg;
}
function formatErrJaringanUmumPelayan(e, fallback){
  let msg = String((e && e.data && e.data.error) || (e && e.message) || '').trim();
  let isNet = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(msg) || (e && Number(e.status) >= 500);
  if(isNet) return TT('err_jaringan_aman', 'Gagal tersimpan karena gangguan jaringan atau server. Data Anda tetap aman, silakan coba lagi.');
  return msg || fallback || TT('gagal', 'Gagal');
}

function defaultMenuSvg(nama){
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

function getMenuImg(nama){
  try{
    let m = db.menus.find(x => String(x.n || '').toLowerCase() === String(nama || '').toLowerCase());
    if(m && m.foto && typeof m.foto === 'string' && m.foto.trim()) return m.foto.trim();
    let map = JSON.parse(localStorage.getItem('km_menu_img_' + KODE) || '{}');
    let u = map[String(nama || '').toLowerCase()];
    if(u && typeof u === 'string' && u.trim()) return u.trim();
  }catch(e){}
  return defaultMenuSvg(nama);
}

function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}

async function cekLisensiPelayan(){
  LISENSI = await window.cekLisensi(KODE);
  if(LISENSI && (LISENSI._offlineDisplayOnly || LISENSI._displayOnly)){
    let infoToko = esc(LISENSI.nama_warung || LISENSI.kode_warung || KODE) + ' (' + esc(LISENSI.tier || '-') + ')';
    document.body.innerHTML = lisensiHTML(TT('mode_offline_saja','Mode Offline (Tampilan Saja)'), TT('toko_label','Toko') + ': <b>' + infoToko + '</b><br>' + TT('mode_offline_pelayan_desc','Sambungkan internet untuk verifikasi lisensi sebelum mulai melayani.'), '<button class="btn-primary" onclick="location.reload()" style="width:100%;padding:13px;border-radius:11px">' + TT('coba_lagi','Coba Lagi') + '</button>');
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
  stafPelayanDipilih = localStorage.getItem('staf_pelayan_' + KODE) || '';
  mejaPilih = localStorage.getItem('km_meja_' + KODE) || '';
  tipeOrderPelayan = localStorage.getItem('km_tipe_' + KODE) || 'dine';
  modePelayanMobile = _bacaModePelayanSession();
  try{
    let savedCart = JSON.parse(localStorage.getItem('km_keranjang_' + KODE) || '[]');
    if(Array.isArray(savedCart)) keranjang = savedCart;
  }catch(e){}
  if(QR_LOCK){
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('pelayan','Pelayan') + ' • ' + KODE; }
  }
}

function bukaGatePelayan(){
  if(TAMPILKAN_PELAYAN_AKTIF === false){
    terapkanVisibilitasPelayan();
    return;
  }
  _pinOk = true;
  localStorage.setItem('km_sesi_pelayan_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'pelayan');
  let gate = document.getElementById('pinGatePelayan');
  let content = document.getElementById('pelayanContent');
  if(gate) gate.classList.add('hidden');
  if(content) content.classList.remove('hidden');
  terapkanModeLayanDiriPelayan();
  if(typeof setModePelayanMobile === 'function') setModePelayanMobile(modePelayanMobile);
}

function tutupGatePelayan(){
  _pinOk = false;
  localStorage.removeItem('km_sesi_pelayan_' + KODE);
  if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'pelayan');
  let gate = document.getElementById('pinGatePelayan');
  let content = document.getElementById('pelayanContent');
  if(gate) gate.classList.remove('hidden');
  if(content) content.classList.add('hidden');
  if(unsubscribe){ unsubscribe(); unsubscribe = null; }
}

function kunciPinPelayanKey(){ return 'pin_kunci_pelayan_' + KODE; }
function gagalPinPelayanKey(){ return 'pin_gagal_pelayan_' + KODE; }
function cekKunciPinPelayan(){
  try{
    let sampai = parseInt(localStorage.getItem(kunciPinPelayanKey()) || '0', 10);
    if(sampai > Date.now()){
      let sisa = Math.ceil((sampai - Date.now()) / 1000);
      let el = document.getElementById('pinErrorPelayan');
      if(el) el.innerText = TT('terkunci_coba_lagi','Terkunci. Coba lagi') + ' ' + sisa + ' ' + TT('detik','detik') + '.';
      let btn = document.getElementById('btnBukaPelayan');
      if(btn) btn.disabled = true;
      setTimeout(cekKunciPinPelayan, 1000);
      return true;
    }
    let btn2 = document.getElementById('btnBukaPelayan');
    if(btn2) btn2.disabled = false;
    if(sampai) localStorage.removeItem(kunciPinPelayanKey());
  }catch(e){}
  return false;
}

async function cekPinPelayan(){
  if(cekKunciPinPelayan()) return;
  let inp = document.getElementById('inputPinPelayan');
  let pin = (inp ? inp.value : '').trim();
  let errEl = document.getElementById('pinErrorPelayan');
  let btn = document.getElementById('btnBukaPelayan');
  if(!/^\d{4}$/.test(pin)){
    if(errEl) errEl.innerText = TT('pin_wajib_4','PIN 4 angka!');
    return;
  }
  if(btn) btn.disabled = true;
  if(errEl) errEl.innerText = '';
  try{
    let res = await apiPost('/api/auth/login-pin', { kode_warung: KODE, pin: pin, peran: 'pelayan' }, { noAuth: true, noClearOn401: true });
    if(res.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(KODE, res.settings);
    if(typeof window.tampilPelayan === 'function') window.tampilPelayan();
    if(res.token && window.kmSetShopToken) window.kmSetShopToken(KODE, 'pelayan', res.token);
    else if(res.token) localStorage.setItem('km_token_pelayan_' + KODE, res.token);
    localStorage.removeItem(gagalPinPelayanKey());
    if(res.nama){
      stafPelayanDipilih = res.nama;
      localStorage.setItem('staf_pelayan_' + KODE, res.nama);
    }
    if(inp) inp.value = '';
    bukaGatePelayan();
    await syncSettingsPelayan();
    await loadAll(renderPelayan);
    startPush(renderPelayan);
    setTimeout(syncOfflinePelayan, 1500);
  }catch(e){
    if(e && e.status === 429){
      let sec = (e.data && e.data.retryAfterSec) || 60;
      localStorage.setItem(kunciPinPelayanKey(), String(Date.now() + sec * 1000));
      cekKunciPinPelayan();
    }else if(errEl){
      errEl.innerText = formatErrJaringanUmumPelayan(e, TT('pin_salah','PIN salah!'));
    }
    if(inp) inp.value = '';
  }finally{
    if(btn && !cekKunciPinPelayan()) btn.disabled = false;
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
async function addDoc(c, d, rowIdOverride){
  let clean = { ...d };
  let rid = rowIdOverride || clean._rowId || makeRowId();
  delete clean._rowId;
  let prefix = API_PREFIX[c] || c;
  try{
    let r = await apiPost('/api/' + prefix + '/create', { kode_warung: KODE, rowId: rid, data: clean });
    if(c === 'orders' && window.setStatusOrderLokal){
      window.setStatusOrderLokal(rid, 'terkirim', { duplicateIgnored: !!r.duplicateIgnored }, KODE);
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
async function addDocAman(c, d){
  let rid = (d && d._rowId) || makeRowId();
  let withId = { ...d, _rowId: rid };
  if(typeof navigator !== 'undefined' && navigator.onLine === false){ window.simpanOrderOffline({ ...withId, _type: 'create', _col: c }); return { $id: rid, _offline: true }; }
  try{ return await addDoc(c, withId, rid); }
  catch(e){
    if(isSudahAdaErr(e)) return { $id: rid, duplicateIgnored: true };
    if(typeof navigator !== 'undefined' && navigator.onLine === false){ window.simpanOrderOffline({ ...withId, _type: 'create', _col: c }); return { $id: rid, _offline: true }; }
    throw e;
  }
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
  if(isOrderSelesaiTerkunci(c, id, d)) throw new Error(TT('order_selesai_terkunci','Order selesai terkunci, tidak bisa diubah statusnya.'));
  let prefix = API_PREFIX[c] || c;
  let body = { kode_warung: KODE, id: id, data: d };
  if(c === 'orders'){
    let baseTs = (opts && opts.expected_updated_at) || getBaseUpdatedAt(c, id);
    if(baseTs) body.expected_updated_at = baseTs;
  }
  let r = await apiPost('/api/' + prefix + '/update', body);
  return r.row || { $id: id };
}
async function updDocAman(c, id, d){
  if(isOrderSelesaiTerkunci(c, id, d)) throw new Error(TT('order_selesai_terkunci','Order selesai terkunci, tidak bisa diubah statusnya.'));
  let baseUpdatedAt = getBaseUpdatedAt(c, id);
  if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', _col: c, id: id, data: d, baseUpdatedAt: baseUpdatedAt }); return { _offline: true }; }
  try{ return await updDoc(c, id, d); }
  catch(e){ if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', _col: c, id: id, data: d, baseUpdatedAt: baseUpdatedAt }); return { _offline: true }; } throw e; }
}

async function syncOfflinePelayan(ev){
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
          updateRowFn: updDoc,
          logKonflikFn: async (detail, dari, ke) => {
            await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: 'KONFLIK', detail: detail, oleh: 'PELAYAN ' + (stafPelayanDipilih || 'SYNC'), dari: String(dari || ''), ke: String(ke || '') } });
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
      try{ await addDoc(targetCol || 'orders', copy, rid); }
      catch(e){ if(!isSudahAdaErr(e)) throw e; }
      return true;
    }
    return false;
  }, { respectBackoff: respectBackoff });
  if(n > 0){ setMsgPelayan(n + ' order offline terkirim.', false); await loadAll(renderPelayan); }
}
window.addEventListener('km-sync', syncOfflinePelayan);

function hargaDiskonMenu(m){
  let disc = Math.min(100, Math.max(0, m.diskon || 0));
  let hAkhir = Math.round(((m.h || 0) * (100 - disc) / 100) * 100) / 100;
  return { disc: disc, hAsli: m.h || 0, hAkhir: hAkhir };
}
function stokSisa(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return 0;
  if(m.cara_stok === 'tidak') return Infinity;
  if(m.cara_stok === 'resep' && m.dari_bahan && (m.cukup_porsi === null || m.cukup_porsi === undefined)) return Infinity;
  let diKeranjang = keranjang.filter(x => (x.menuId && m.id) ? x.menuId === m.id : x.nama === nama).reduce((a, x) => a + (x.qty || 1), 0);
  return Math.max(0, (m.stok || 0) - diKeranjang);
}
function stokSisaTanpaKeranjang(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return 0;
  if(m.cara_stok === 'tidak') return Infinity;
  if(m.cara_stok === 'resep' && m.dari_bahan && (m.cukup_porsi === null || m.cukup_porsi === undefined)) return Infinity;
  return Math.max(0, (m.stok || 0));
}

let _loadedOncePelayan = false;
function formatWaktuPelayan(ts){
  return window.formatWaktuSnapshot ? window.formatWaktuSnapshot(ts, tzWarung()) : new Date(ts || Date.now()).toLocaleTimeString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() });
}
function bersihkanCacheLokal(){
  Promise.resolve(window.bersihkanSemuaCache ? window.bersihkanSemuaCache(KODE) : false).then(() => {
    try{ localStorage.removeItem('km_versi_menu_' + KODE); }catch(_){}
    versiMenuLokal = 0;
    snapshotAtPelayan = 0;
    setMsgPelayan('Cache lokal dibersihkan. Memuat data baru...', false);
    loadAll(renderPelayan, 'all');
  });
}
window.addEventListener('km-offline-updated', function(){ try{ if(_loadedOncePelayan) renderPelayan(); }catch(_){} });
function mapOrderRowPelayan(x){
  let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(x.items) : {};
  let id = x.$id || x.id || '';
  let created = x.$createdAt || x.created_at || x.created || '';
  let updatedAt = x.$updatedAt || x.updated_at || created || '';
  return { id: id, meja: x.meja, menu: x.menu, menu_id: x.menu_id || '', qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: created, updatedAt: updatedAt, harga: toAngka(x.harga), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', sebab: x.sebab || '', dibatalkan_oleh: x.dibatalkan_oleh || '', catatan: meta.c || '', varian: meta.v || '', tipe: meta.tip || 'dine', src: meta.src || '', payClaim: meta.pay || '', grup: meta.g || '', qr_mode: meta.qrm || '', qr_pay: meta.qrp || '', no_antrian: String(x.no_antrian || '').trim(), pending_cara_a: Boolean(x.pending_cara_a) };
}
function mergePartialOrderPelayan(existing, d){
  if(d.meja !== undefined && d.menu !== undefined) return mapOrderRowPelayan(d);
  let next = Object.assign({}, existing);
  if(d.meja !== undefined) next.meja = d.meja;
  if(d.menu !== undefined) next.menu = d.menu;
  if(d.menu_id !== undefined) next.menu_id = d.menu_id || '';
  if(d.qty !== undefined) next.qty = Math.max(1, toAngka(d.qty) || 1);
  if(d.status !== undefined) next.status = d.status;
  if(d.harga !== undefined) next.harga = toAngka(d.harga);
  if(d.total !== undefined) next.total = toAngka(d.total);
  if(d.pelayan !== undefined) next.pelayan = d.pelayan || '';
  if(d.kasir !== undefined) next.kasir = d.kasir || '';
  if(d.bayar !== undefined) next.bayar = d.bayar || '';
  if(d.sebab !== undefined) next.sebab = d.sebab || '';
  if(d.dibatalkan_oleh !== undefined) next.dibatalkan_oleh = d.dibatalkan_oleh || '';
  if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();
  if(d.$updatedAt !== undefined || d.updated_at !== undefined) next.updatedAt = d.$updatedAt || d.updated_at || next.updatedAt;
  if(d.items !== undefined){
    let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(d.items) : {};
    next.catatan = meta.c || '';
    next.varian = meta.v || '';
    next.tipe = meta.tip || 'dine';
    next.src = meta.src || '';
    next.payClaim = meta.pay || '';
    next.grup = meta.g || '';
    next.qr_mode = meta.qrm || '';
    next.qr_pay = meta.qrp || '';
  }
  if(d.pending_cara_a !== undefined) next.pending_cara_a = Boolean(d.pending_cara_a);
  return next;
}
function isSelfServiceBayarKasirOrderPelayan(o){
  return Boolean(o && o.status === 'tunggu' && o.qr_mode === 'self_service' && (o.qr_pay === 'kasir' || o.bayar === 'Bayar di Kasir'));
}
function cekBeepPelayan(){
  let menungguCount = db.orders.filter(x => x.status === 'tunggu' && !isSelfServiceBayarKasirOrderPelayan(x)).length;
  let siapCount = db.orders.filter(x => x.status === 'siap').length;
  if(_pinOk && _prevTungguCount >= 0 && menungguCount > _prevTungguCount && typeof window.playNotifBeep === 'function'){
    window.playNotifBeep(960);
  } else if(_pinOk && _prevSiapCount >= 0 && siapCount > _prevSiapCount && typeof window.playNotifBeep === 'function'){
    window.playNotifBeep(740);
  }
  _prevTungguCount = menungguCount;
  _prevSiapCount = siapCount;
}
async function loadAll(cb, scope){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  let mode = (_loadedOncePelayan && scope) ? scope : 'all';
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
      db.orders = o.map(mapOrderRowPelayan);
      try{
        let tgRes = await apiPost('/api/table-group/list', { kode_warung: KODE });
        tableGroupsPelayan = (tgRes && Array.isArray(tgRes.rows)) ? tgRes.rows : [];
      }catch(_){ tableGroupsPelayan = []; }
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
        db.orders = o.map(mapOrderRowPelayan);
        try{
          let tgRes = await apiPost('/api/table-group/list', { kode_warung: KODE });
          tableGroupsPelayan = (tgRes && Array.isArray(tgRes.rows)) ? tgRes.rows : [];
        }catch(_){}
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
        setMsgPelayan('Menu sudah diperbarui.', false);
      }else{
        versiMenuLokal = _lastMenuVersiServer;
        try{ localStorage.setItem('km_versi_menu_' + KODE, String(versiMenuLokal)); }catch(_){}
      }
    }
    _loadedOncePelayan = true;
    snapshotAtPelayan = Date.now();
    cekBeepPelayan();
    let pelayanAktif = db.stafs.filter(st => st.p === 'Pelayan' || st.p === 'Bos');
    if(stafPelayanDipilih && !pelayanAktif.some(st => st.n === stafPelayanDipilih)){ stafPelayanDipilih = ''; localStorage.removeItem('staf_pelayan_' + KODE); }
    if(mejaPilih && mejaPilih !== 'Takeaway' && !db.mejas.some(mjItem => mjItem.nama === mejaPilih)){ mejaPilih = ''; simpanCartLokal(); }
    let skEl = document.getElementById('statusKonek');
    if(skEl) skEl.innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    let luEl = document.getElementById('lastUpdate');
    if(luEl) luEl.innerText = TT('data_per','Data per') + ' ' + formatWaktuPelayan(snapshotAtPelayan);
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas, { kode: KODE, versi_menu: versiMenuLokal || 1 });
    try{ localStorage.setItem('km_cache_pelayan_' + KODE, JSON.stringify({ ...db, at: snapshotAtPelayan, versi_menu: versiMenuLokal || 1 })); }catch(e){}
    if(cb) cb();
  }catch(e){
    _menuReloadLock = false;
    if(e && e.status === 401){
      tutupGatePelayan();
      cekKunciPinPelayan();
      return;
    }
    let applied = false;
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_pelayan_' + KODE) || 'null');
      if(cache && cache.menus){
        db = Object.assign({ dapurs: [], menus: [], mejas: [], stafs: [], orders: [] }, cache);
        snapshotAtPelayan = Number(cache.at || snapshotAtPelayan || Date.now());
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
        snapshotAtPelayan = Number(cache.at || snapshotAtPelayan || Date.now());
        if(cache.versi_menu) versiMenuLokal = Number(cache.versi_menu) || versiMenuLokal;
        applied = true;
      }
    }
    if(applied){
      let skEl = document.getElementById('statusKonek');
      if(skEl) skEl.innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - data per ' + esc(formatWaktuPelayan(snapshotAtPelayan)) + ' • ' + esc(KODE);
      let luEl = document.getElementById('lastUpdate');
      if(luEl) luEl.innerText = TT('data_per','Data per') + ' ' + formatWaktuPelayan(snapshotAtPelayan) + ' ' + TT('offline_tag','(Offline)');
      if(cb) cb();
    }else{
      let skEl = document.getElementById('statusKonek');
      if(skEl) skEl.innerHTML = TT('gagal','Gagal') + ': ' + esc(formatErrJaringanUmumPelayan(e, TT('gagal','Gagal')));
    }
  }finally{
    _loading = false;
    if(_pendingCb){ let next = _pendingCb; _pendingCb = null; await loadAll(next); }
  }
}

let _dirtyOrderRenderPelayan = false;
function handlerPelayan(ev, requestSync, meta, onRender){
  if(!ev || !ev.type) return;
  let renderFn = typeof onRender === 'function' ? onRender : renderPelayan;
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
      db.orders[idx] = mergePartialOrderPelayan(db.orders[idx], item);
      _dirtyOrderRenderPelayan = true;
      return true;
    } else if(item.meja !== undefined && item.menu !== undefined){
      db.orders.push(mapOrderRowPelayan(item));
      _dirtyOrderRenderPelayan = true;
      return true;
    }
    return false;
  };
  if(ev.type === 'order_created'){
    if(!oid || d.meja === undefined || d.menu === undefined){ doSync('om'); return; }
    if(!db.orders.some(o => o.id === oid)){
      db.orders.push(mapOrderRowPelayan(d));
    }
    _dirtyOrderRenderPelayan = true;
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
      _dirtyOrderRenderPelayan = true;
    }
  } else if(ev.type === 'menu_batch_updated'){
    if(!applyMenuPatchListPelayan(d.menus, d.versi_menu)){ doSync('menus'); return; }
  } else if(ev.type === 'menu_updated'){
    if(!applyMenuPatchListPelayan(d && (d.id || d.$id) ? [d] : [], d && d.versi_menu)){ doSync('menus'); return; }
  } else if(ev.type === 'menu_created' || ev.type === 'menu_deleted'){
    doSync('menus');
  } else if(ev.type === 'table_group_created' || ev.type === 'table_group_updated'){
    doSync('orders');
  } else if(/^(meja|staf|dapur)_/.test(ev.type) || ev.type === 'setting_changed' || ev.type === 'pengaturan_changed'){
    if(ev.type === 'setting_changed'){
      let kp = d && typeof d.keyPrefix === 'string' ? d.keyPrefix : '';
      if(!kp || kp === 'mata_uang' || kp === 'tz' || kp === 'negara' || kp === 'pajak') syncPengaturanLivePelayan(renderFn);
      if(!kp || kp === 'mode_restoran' || kp === 'kiosk_config' || kp === 'menu_qr_config' || kp === 'tampilkan_pelayan'){
        syncModeDanVisibilitasPelayan().then(() => { if(typeof renderFn === 'function' && TAMPILKAN_PELAYAN_AKTIF) renderFn(); });
      }
      if(kp === 'panggil_pelayan'){
        muatPanggilPelayan();
      }
      if(!kp || kp === 'menu_kategori_per_dapur'){
        syncKatPerDapurPelayan().then(() => { if(typeof renderFn === 'function') renderFn(); });
      }
    }
    doSync('all');
  }
  if((!meta || meta.isLast) && _dirtyOrderRenderPelayan){
    _dirtyOrderRenderPelayan = false;
    cekBeepPelayan();
    renderFn();
    snapshotAtPelayan = Date.now();
    try{ localStorage.setItem('km_cache_pelayan_' + KODE, JSON.stringify({ ...db, at: snapshotAtPelayan, versi_menu: versiMenuLokal || 1 })); }catch(e){}
  }
}
let _syncSettingPelayanPromise = null;
function syncPengaturanLivePelayan(renderFn){
  if(_syncSettingPelayanPromise) return _syncSettingPelayanPromise;
  _syncSettingPelayanPromise = (async () => {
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
      if(typeof window !== 'undefined' && typeof window.tampilPelayan === 'function'){
        window.tampilPelayan();
      }
      if(resB && resB.changed && typeof window !== 'undefined' && typeof window.terjemahPelayan === 'function'){
        window.terjemahPelayan();
      }
      if(typeof renderFn === 'function') renderFn();
    }catch(_){}
    finally{
      _syncSettingPelayanPromise = null;
    }
  })();
  return _syncSettingPelayanPromise;
}
function mapMenuRowPelayan(x){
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
function applyMenuPatchListPelayan(list, versiMenu){
  if(!Array.isArray(list) || !list.length) return false;
  for(let i = 0; i < list.length; i++){
    let x = list[i];
    let mid = x && (x.id || x.$id);
    if(!mid || x.nama === undefined) return false;
  }
  for(let i = 0; i < list.length; i++){
    let mapped = mapMenuRowPelayan(list[i]);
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
  _dirtyOrderRenderPelayan = true;
  return true;
}
function startPush(cb){
  if(unsubscribe) unsubscribe();
  const onRender = typeof cb === 'function' ? cb : renderPelayan;
  _dirtyOrderRenderPelayan = false;
  if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.start === 'function'){
    window.KMSubscribe.start({
      kode: KODE,
      role: 'pelayan',
      token: getShopToken,
      sync: (scope) => loadAll(onRender, scope || 'om'),
      applyEvent: (ev, requestSync, meta) => handlerPelayan(ev, requestSync, meta, onRender),
      statusEl: 'statusRealtime'
    });
    unsubscribe = () => {
      _dirtyOrderRenderPelayan = false;
      if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){
        window.KMSubscribe.stop();
      }
    };
  } else {
    unsubscribe = () => { _dirtyOrderRenderPelayan = false; };
  }
}

function pilihStafPelayan(n){ stafPelayanDipilih = n; localStorage.setItem('staf_pelayan_' + KODE, n); if(typeof tutupSheetSetupPelayan === 'function' && typeof window !== 'undefined' && Number(window.innerWidth || 0) <= 719) tutupSheetSetupPelayan(); renderPelayan(); }
function pilihMeja(n){ mejaPilih = n; simpanCartLokal(); if(typeof tutupSheetSetupPelayan === 'function' && typeof window !== 'undefined' && Number(window.innerWidth || 0) <= 719) tutupSheetSetupPelayan(); renderPelayan(); }
function pilihTipeOrder(t){
  tipeOrderPelayan = t === 'takeaway' ? 'takeaway' : 'dine';
  if(tipeOrderPelayan === 'takeaway' && !mejaPilih) mejaPilih = 'Takeaway';
  if(tipeOrderPelayan === 'dine' && mejaPilih === 'Takeaway') mejaPilih = '';
  simpanCartLokal();
  renderPelayan();
}
let _varianPelayanState = { menuId: '', vars: [], selected: new Set(), baseHarga: 0, baseAsli: 0, pendingMatches: [] };
function getVarianForMenuPelayan(menuId){
  return typeof window.getMenuVarianList === 'function' ? window.getMenuVarianList(menuId, KODE) : [];
}
function sembunyiWarnVarianPelayan(){
  _varianPelayanState.pendingMatches = [];
  let box = document.getElementById('varianPelayanWarnBox');
  if(box){ box.style.display = 'none'; box.innerHTML = ''; }
}
function _updateTotalVarianPelayan(){
  let sumExtra = 0;
  _varianPelayanState.vars.forEach(function(v, vi){
    if(_varianPelayanState.selected.has(vi)) sumExtra += (Number(v && v.tambah) || 0);
  });
  let hMenu = Math.round(_varianPelayanState.baseHarga * 100) / 100;
  let hExtra = Math.round(sumExtra * 100) / 100;
  let hTotal = Math.round((_varianPelayanState.baseHarga + sumExtra) * 100) / 100;
  let elM = document.getElementById('varianPelayanValHargaMenu');
  let elE = document.getElementById('varianPelayanValTambahan');
  let elT = document.getElementById('varianPelayanValTotal');
  if(elM) elM.textContent = FM(hMenu);
  if(elE) elE.textContent = FM(hExtra);
  if(elT) elT.textContent = FM(hTotal);
}
function toggleVarianPelayanCheck(vi, checked){
  if(checked) _varianPelayanState.selected.add(vi);
  else _varianPelayanState.selected.delete(vi);
  sembunyiWarnVarianPelayan();
  _updateTotalVarianPelayan();
}
function bukaVarianPelayan(m, vars){
  let hd = hargaDiskonMenu(m);
  _varianPelayanState = {
    menuId: m.id,
    vars: Array.isArray(vars) ? vars : [],
    selected: new Set(),
    baseHarga: Number(hd.hAkhir) || 0,
    baseAsli: Number(m.h) || 0,
    pendingMatches: []
  };
  let title = document.getElementById('varianModalTitle');
  if(title) title.innerText = m.n + ' • ' + TT('pilih_varian_berbayar','Pilih Varian Berbayar');
  let lblC = document.getElementById('varianPelayanCatatanLbl');
  if(lblC) lblC.textContent = TT('catatan_pesanan_lbl','Catatan Pesanan');
  let inpC = document.getElementById('varianPelayanCatatan');
  if(inpC){
    inpC.value = '';
    inpC.placeholder = TT('catatan_pesanan_ph','Catatan Pesanan (tulis bebas)');
  }
  sembunyiWarnVarianPelayan();
  let lblM = document.getElementById('varianPelayanLblHargaMenu');
  let lblE = document.getElementById('varianPelayanLblTambahan');
  let lblT = document.getElementById('varianPelayanLblTotal');
  let btnB = document.getElementById('btnBatalVarianPelayan');
  let btnA = document.getElementById('btnTambahVarianPelayan');
  if(lblM) lblM.textContent = TT('harga_menu_lbl','Harga menu');
  if(lblE) lblE.textContent = TT('tambahan_varian_lbl','Tambahan Varian');
  if(lblT) lblT.textContent = TT('total','Total');
  if(btnB) btnB.textContent = TT('batal','Batal');
  if(btnA) btnA.textContent = TT('tambah_ke_order_btn','Tambah ke Order');
  let list = document.getElementById('varianModalList');
  if(list){
    list.innerHTML = _varianPelayanState.vars.map((v, vi) => `<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px;cursor:pointer;background:var(--surface,#fff)"><span style="display:flex;align-items:center;gap:10px;min-width:0"><input type="checkbox" data-varian-idx="${vi}" style="width:18px;height:18px;min-height:18px;margin:0;flex-shrink:0" onchange="toggleVarianPelayanCheck(${vi},this.checked)"><span style="font-weight:600;word-break:break-word">${esc(v.nama)}</span></span><b class="num" style="white-space:nowrap">+${FM(Number(v.tambah)||0)}</b></label>`).join('');
  }
  _updateTotalVarianPelayan();
  let mod = document.getElementById('modalVarianPelayan');
  if(mod) mod.classList.add('open');
  _tulisPelayanView({ modal: { type: 'varian', menuId: m.id } });
}
function tutupVarianPelayan(){
  _varianPelayanState = { menuId: '', vars: [], selected: new Set(), baseHarga: 0, baseAsli: 0, pendingMatches: [] };
  let box = document.getElementById('varianPelayanWarnBox');
  if(box){ box.style.display = 'none'; box.innerHTML = ''; }
  let mod = document.getElementById('modalVarianPelayan');
  if(mod) mod.classList.remove('open');
  _tulisPelayanView({ modal: null });
}
function _commitVarianPelayan(){
  let id = _varianPelayanState.menuId;
  if(!id){ tutupVarianPelayan(); return; }
  let chosenList = [];
  let sumExtra = 0;
  _varianPelayanState.vars.forEach(function(v, vi){
    if(_varianPelayanState.selected.has(vi)){
      chosenList.push(v.nama);
      sumExtra += (Number(v.tambah) || 0);
    }
  });
  let inpC = document.getElementById('varianPelayanCatatan');
  let catatan = inpC ? String(inpC.value || '').trim().slice(0, 120) : '';
  let vObj = {
    nama: chosenList.join(', '),
    tambah: Math.round(sumExtra * 100) / 100,
    catatan: catatan
  };
  tutupVarianPelayan();
  tambahKeranjang(id, vObj);
}
function terimaVarianDariCatatanPelayan(){
  let matches = Array.isArray(_varianPelayanState.pendingMatches) ? _varianPelayanState.pendingMatches : [];
  if(!matches.length){ sembunyiWarnVarianPelayan(); return; }
  let matchedNames = [];
  matches.forEach(function(m){
    if(typeof m.index === 'number' && m.index >= 0 && m.index < _varianPelayanState.vars.length){
      _varianPelayanState.selected.add(m.index);
      let cb = document.querySelector('#varianModalList input[data-varian-idx="' + m.index + '"]');
      if(cb) cb.checked = true;
    }
    if(m.matchedText) matchedNames.push(m.matchedText);
    else if(m.nama) matchedNames.push(m.nama);
  });
  let inpC = document.getElementById('varianPelayanCatatan');
  if(inpC && typeof window.hapusNamaVarianDariCatatan === 'function'){
    inpC.value = window.hapusNamaVarianDariCatatan(inpC.value, matchedNames);
  }
  sembunyiWarnVarianPelayan();
  _updateTotalVarianPelayan();
}
function lanjutTanpaVarianCatatanPelayan(){
  _commitVarianPelayan();
}
function konfirmasiVarianPelayan(){
  let id = _varianPelayanState.menuId;
  if(!id){ tutupVarianPelayan(); return; }
  let chosenList = [];
  _varianPelayanState.vars.forEach(function(v, vi){
    if(_varianPelayanState.selected.has(vi)) chosenList.push(v.nama);
  });
  let inpC = document.getElementById('varianPelayanCatatan');
  let catatan = inpC ? String(inpC.value || '').trim().slice(0, 120) : '';
  if(catatan && typeof window.cariVarianDiCatatan === 'function'){
    let matches = window.cariVarianDiCatatan(catatan, _varianPelayanState.vars, chosenList);
    if(matches.length){
      _varianPelayanState.pendingMatches = matches;
      let nmTxt = matches.map(function(m){ return m.nama; }).join(', ');
      let sumMatchExtra = Math.round(matches.reduce(function(a, m){ return a + (Number(m.tambah) || 0); }, 0) * 100) / 100;
      let msg = TT('varian_catatan_warn_tpl', 'Kamu tulis {nama} di catatan, tapi varian berbayar {nama} belum dicentang. Harga belum tambah +{harga}. Mau centang varian berbayar sekarang?')
        .replace(/\{nama\}/g, nmTxt)
        .replace(/\{harga\}/g, FM(sumMatchExtra));
      let box = document.getElementById('varianPelayanWarnBox');
      if(box){
        box.innerHTML = `<div style="font-weight:700;margin-bottom:8px">⚠ ${esc(msg)}</div>`
          + `<div class="row" style="gap:6px;flex-wrap:wrap">`
          + `<button type="button" id="btnYaVarianCatatanPelayan" class="btn-primary" style="flex:1;min-height:36px;font-size:12px" onclick="terimaVarianDariCatatanPelayan()">${esc(TT('varian_catatan_ya_btn', 'Ya, Centang Varian + Harga'))}</button>`
          + `<button type="button" id="btnTidakVarianCatatanPelayan" class="btn-ghost" style="flex:1;min-height:36px;font-size:12px;background:#fff" onclick="lanjutTanpaVarianCatatanPelayan()">${esc(TT('varian_catatan_tidak_btn', 'Tidak, Tetap Catatan Saja'))}</button>`
          + `</div>`;
        box.style.display = 'block';
        return;
      }
    }
  }
  _commitVarianPelayan();
}
function tambahVarianPelayan(id, vi){
  let m = db.menus.find(x => x.id === id); if(!m) return;
  let vars = getVarianForMenuPelayan(m.id);
  let vObj = vars[vi] || { nama: '', tambah: 0 };
  tutupVarianPelayan();
  tambahKeranjang(id, vObj);
}

function tambahKeranjang(id, chosenVarian){
  let m = db.menus.find(x => x.id === id); if(!m) return;
  if(m.ditandai_habis){ setMsgPelayan(m.n + ' — ' + TT('pesan_habis_pelayan', 'Menu ini sedang ditandai habis dan tidak bisa dipesan.'), true); return; }
  let isResep = m.cara_stok === 'resep';
  let sisaAwal = stokSisa(m.n);
  if(!isResep && sisaAwal <= 0){ setMsgPelayan(m.n + ' ' + TT('stok_habis','HABIS!') + ' 0.', true); return; }
  let vars = getVarianForMenuPelayan(m.id);
  if(vars.length && !chosenVarian){
    bukaVarianPelayan(m, vars);
    return;
  }
  let vNama = chosenVarian ? String(chosenVarian.nama || '').trim() : '';
  let vCatatan = chosenVarian ? String(chosenVarian.catatan || '').trim().slice(0, 120) : '';
  let extra = chosenVarian ? (Number(chosenVarian.tambah) || 0) : 0;
  let hd = hargaDiskonMenu(m);
  let hUnit = Math.round((hd.hAkhir + extra) * 100) / 100;
  let hAsliUnit = Math.round(((Number(m.h) || 0) + extra) * 100) / 100;
  let ada = keranjang.find(x => (x.menuId ? x.menuId === m.id : x.nama === m.n) && (x.varian || '') === vNama && (x.catatan || '').trim() === vCatatan);
  if(ada){ ada.menuId = m.id; ada.qty++; }
  else keranjang.push({ menuId: m.id, nama: m.n, varian: vNama, extraHarga: extra, harga: hUnit, hAsli: hAsliUnit, diskon: hd.disc, qty: 1, catatan: vCatatan });
  if(isResep && Number.isFinite(sisaAwal) && sisaAwal <= 0){
    setMsgPelayan(m.n + ' — ' + TT('peringatan_bahan_kurang_lanjut', 'Stok bahan kurang, namun pesanan resep tetap diterima. Harap perbarui stok bahan.'), true);
  } else {
    setMsgPelayan('', false);
  }
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function tambahByIdx(idx){
  let item = keranjang[idx]; if(!item) return;
  let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama));
  if(m && m.ditandai_habis){ setMsgPelayan(item.nama + ' — ' + TT('pesan_habis_pelayan', 'Menu ini sedang ditandai habis dan tidak bisa dipesan.'), true); return; }
  let isResep = Boolean(m && m.cara_stok === 'resep');
  let sisa = stokSisa(item.nama);
  if(!isResep && sisa <= 0){ setMsgPelayan(item.nama + ' ' + TT('stok_habis','HABIS!'), true); return; }
  item.qty++;
  if(isResep && Number.isFinite(sisa) && sisa <= 0){
    setMsgPelayan(item.nama + ' — ' + TT('peringatan_bahan_kurang_lanjut', 'Stok bahan kurang, namun pesanan resep tetap diterima. Harap perbarui stok bahan.'), true);
  }
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function kurangKeranjangIdx(idx){
  let item = keranjang[idx]; if(!item) return;
  item.qty--;
  if(item.qty <= 0) keranjang.splice(idx, 1);
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function hapusKeranjangIdx(idx){
  keranjang.splice(idx, 1);
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function setCatatanKeranjangIdx(idx, val){
  if(keranjang[idx]){ keranjang[idx].catatan = String(val || '').slice(0, 120); simpanCartLokal(); }
}
function renderKeranjang(){
  let el = document.getElementById('isiKeranjang'); if(!el) return;
  let lblCatatan = TT('catatan_pesanan_lbl','Catatan Pesanan');
  let ph = TT('catatan_pesanan_ph','Catatan Pesanan (tulis bebas)');
  el.innerHTML = keranjang.length ? keranjang.map((x, idx) => `<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>${esc(x.nama)} x${x.qty}</b>${x.varian ? ` <span class="tag">${esc(x.varian)}</span>` : ''}<br><small>${FM(x.harga * x.qty)}${x.diskon > 0 ? ' <span class="text-danger">- ' + x.diskon + '%</span> <s class="muted">' + FM((x.hAsli || x.harga) * x.qty) + '</s>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="kurangKeranjangIdx(${idx})">-</button><button class="btn-ghost" onclick="tambahByIdx(${idx})">+</button><button class="btn-danger" onclick="hapusKeranjangIdx(${idx})">${TT('hapus','Hapus')}</button></div></div><input class="catatan-inp" aria-label="${escAttr(lblCatatan)}" placeholder="${esc(ph)}" value="${esc(x.catatan || '')}" oninput="setCatatanKeranjangIdx(${idx},this.value)"></div>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('keranjang_kosong','Keranjang kosong')) + '. ' + esc(TT('kosong_keranjang_pelayan_hint','Pilih menu untuk mulai mencatat pesanan.')) + '</div>';
  let total = keranjang.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
  let asli = keranjang.reduce((a, x) => a + (Number(x.hAsli || x.harga) || 0) * (x.qty || 1), 0);
  document.getElementById('totalKeranjang').innerText = TT('total','Total') + ': ' + FM(total);
  let hematEl = document.getElementById('hematKeranjang');
  if(hematEl) hematEl.innerText = (asli - total) > 0 ? TT('hemat_diskon','Hemat dari diskon menu') + ' ' + FM(asli - total) : '';
  updatePelayanMenuCartBadges();
  updatePelayanStickyCta();
}

function _pelayanViewKey(){ return 'km_pelayan_view_' + (KODE || ''); }
function _bacaPelayanView(){
  if(!KODE) return {};
  try{
    let raw = sessionStorage.getItem(_pelayanViewKey()) || '';
    let obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  }catch(_){ return {}; }
}
function _tulisPelayanView(patch){
  if(!KODE || _pelayanRestoringView) return;
  try{
    let cur = _bacaPelayanView();
    Object.keys(patch || {}).forEach(k => { cur[k] = patch[k]; });
    sessionStorage.setItem(_pelayanViewKey(), JSON.stringify(cur));
  }catch(_){}
}
let _pelayanRestoringView = false;
if(typeof window !== 'undefined'){
  window._bacaPelayanView = _bacaPelayanView;
  window._tulisPelayanView = _tulisPelayanView;
}
function _bacaModePelayanSession(){
  if(!KODE) return 'menu';
  try{ return sessionStorage.getItem('km_pelayan_mode_' + KODE) === 'order' ? 'order' : 'menu'; }catch(_){ return 'menu'; }
}
function _simpanModePelayanSession(m){
  if(!KODE) return;
  try{ sessionStorage.setItem('km_pelayan_mode_' + KODE, m === 'order' ? 'order' : 'menu'); }catch(_){}
}
let dapurMenuPelayanAktif = String(_bacaPelayanView().dapurMenu || '__ALL__');
let katMenuPelayanAktif = String(_bacaPelayanView().katMenu || '__ALL__');
let modePelayanMobile = _bacaModePelayanSession();
function setModePelayanMobile(m){
  modePelayanMobile = m === 'order' ? 'order' : 'menu';
  _simpanModePelayanSession(modePelayanMobile);
  _tulisPelayanView({ mode: modePelayanMobile });
  let tMenu = document.getElementById('tabPelayanMenu');
  let tOrder = document.getElementById('tabPelayanOrder');
  let bMenu = document.getElementById('navBotPelayanMenu');
  let bOrder = document.getElementById('navBotPelayanOrder');
  let colMenu = document.getElementById('colPelayanMenu');
  let cardOrder = document.getElementById('cardStatusOrderPelayan');
  let cardQr = document.getElementById('cardPendingQr');
  if(tMenu) tMenu.className = modePelayanMobile === 'menu' ? 'btn-primary' : 'btn-ghost';
  if(tOrder) tOrder.className = modePelayanMobile === 'order' ? 'btn-primary' : 'btn-ghost';
  if(bMenu) bMenu.classList.toggle('active', modePelayanMobile === 'menu');
  if(bOrder) bOrder.classList.toggle('active', modePelayanMobile === 'order');
  if(MODE_RESTORAN_PELAYAN === 'layan_diri'){
    terapkanModeLayanDiriPelayan();
    return;
  }
  if(colMenu) colMenu.classList.toggle('pelayan-m-hidden', modePelayanMobile === 'order');
  if(cardOrder) cardOrder.classList.toggle('pelayan-m-hidden', modePelayanMobile !== 'order');
  if(cardQr) cardQr.classList.toggle('pelayan-m-hidden', modePelayanMobile !== 'order' && !db.orders.some(o => o.status === 'tunggu'));
}
function pilihDapurMenuPelayan(dapurId){
  dapurMenuPelayanAktif = dapurId || '__ALL__';
  katMenuPelayanAktif = '__ALL__';
  _tulisPelayanView({ dapurMenu: dapurMenuPelayanAktif, katMenu: katMenuPelayanAktif });
  renderPelayan();
}
function pilihKatMenuPelayan(kat){
  katMenuPelayanAktif = kat || '__ALL__';
  _tulisPelayanView({ dapurMenu: dapurMenuPelayanAktif, katMenu: katMenuPelayanAktif });
  renderPelayan();
}
function resetFilterMenuPelayan(){
  let e = document.getElementById('cariMenuPelayan');
  if(e) e.value = '';
  dapurMenuPelayanAktif = '__ALL__';
  katMenuPelayanAktif = '__ALL__';
  _tulisPelayanView({ cari: '', dapurMenu: '__ALL__', katMenu: '__ALL__' });
  renderPelayan();
}
function updatePelayanStickyCta(){
  let tEl = document.getElementById('pelayanStickyTitle');
  let sEl = document.getElementById('pelayanStickySub');
  if(!tEl || !sEl) return;
  let qty = keranjang.reduce((a, x) => a + (x.qty || 1), 0);
  let tot = keranjang.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
  tEl.textContent = qty + ' item' + (mejaPilih ? ' · ' + mejaPilih : '');
  sEl.textContent = typeof FM === 'function' ? FM(tot) : String(tot);
}
function pilihTabSidebarPelayan(tab){
  let aktif = String(tab || 'cart');
  document.querySelectorAll('[data-ps-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-ps-tab') === aktif);
  });
  document.querySelectorAll('[data-ps-panel]').forEach(el => {
    el.classList.toggle('pelayan-d-hidden', el.getAttribute('data-ps-panel') !== aktif);
  });
  _tulisPelayanView({ sideTab: aktif });
}
function getQtyMenuPelayanDiKeranjang(menuId, menuNama){
  return keranjang.reduce((sum, x) => {
    if((menuId && x.id === menuId) || (!menuId && x.nama === menuNama) || x.nama === menuNama){
      return sum + (Number(x.qty) || 1);
    }
    return sum;
  }, 0);
}
function updatePelayanMenuCartBadges(){
  document.querySelectorAll('#listMenuPelayan [data-menu-qty-id]').forEach(el => {
    let mid = el.getAttribute('data-menu-qty-id') || '';
    let mn = el.getAttribute('data-menu-qty-nama') || '';
    let q = getQtyMenuPelayanDiKeranjang(mid, mn);
    el.textContent = q > 0 ? String(q) : '';
    el.classList.toggle('hidden', q <= 0);
  });
}
function kirimOrderStickyPelayan(){
  if(!keranjang.length){
    setModePelayanMobile('menu');
    let m = document.getElementById('listMenuPelayan');
    if(m) m.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  kirimOrder();
}
window.setModePelayanMobile = setModePelayanMobile;
window.pilihKatMenuPelayan = pilihKatMenuPelayan;
window.pilihTabSidebarPelayan = pilihTabSidebarPelayan;
window.kirimOrderStickyPelayan = kirimOrderStickyPelayan;

async function tulisLogPelayan(aksi, detail){
  try{ await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: aksi, detail: detail, oleh: 'PELAYAN ' + (stafPelayanDipilih || ''), dari: 'tunggu', ke: aksi === 'APPROVE_QR' ? 'baru' : 'batal' } }); }catch(e){}
}

function formatMasalahVerifClient(err){
  if(!err) return 'Stok tidak cukup saat konfirmasi. Pesanan tetap menunggu.';
  if(err.data && err.data.error) return err.data.error;
  return err.message || 'Stok tidak cukup saat konfirmasi. Pesanan tetap menunggu.';
}

function getPendingQrGroupRows(meja, grup){
  return db.orders.filter(o => o.status === 'tunggu' && o.meja === meja && (grup ? (o.grup || '') === grup : true));
}

async function terimaQrOrder(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  let updRes = null;
  try{
    updRes = await updDocAman('orders', id, { status: 'baru', pelayan: stafPelayanDipilih });
  }catch(e){
    setMsgPelayan(formatMasalahVerifClient(e), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderPelayan).catch(() => {});
    return;
  }
  let noAnt = String((updRes && (updRes.no_antrian || (updRes.row && updRes.row.no_antrian))) || '').trim();
  if(updRes && !updRes._offline){
    db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'baru', pelayan: stafPelayanDipilih, no_antrian: noAnt || x.no_antrian || '' } : x);
    renderPelayan();
  }
  let hemat = typeof window.isHematWritesAktif === 'function' ? window.isHematWritesAktif(KODE) : true;
  if(navigator.onLine && !hemat) await tulisLogPelayan('APPROVE_QR', o.meja + ' - ' + o.menu + ' x' + o.qty + (o.catatan ? ' (' + o.catatan + ')' : ''));
  setMsgPelayan('Order QR ' + (noAnt ? (noAnt + ' - ') : '') + o.meja + ' diterima → dikirim ke Dapur!', false);
  await loadAll(renderPelayan);
}
async function tolakQrOrder(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  let sebab = typeof window.pilihAlasanBatal === 'function'
    ? await window.pilihAlasanBatal({ judul: TT('alasan_tolak_qr', 'Alasan Tolak Order QR'), deskripsi: o.meja + ' - ' + o.menu + ' x' + o.qty, tombolOk: TT('tolak', 'Tolak') })
    : '';
  if(!sebab) return;
  try{
    await updDocAman('orders', id, { status: 'batal', sebab: sebab });
  }catch(e){
    setMsgPelayan(formatErrJaringanUmumPelayan(e, TT('gagal_tolak_order','Gagal menolak pesanan.')), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderPelayan).catch(() => {});
    return;
  }
  if(navigator.onLine) await tulisLogPelayan('TOLAK_QR', o.meja + ' - ' + o.menu + ' x' + o.qty + ' (' + sebab + ')');
  setMsgPelayan('Order QR ' + o.meja + ' ditolak.', false);
  await loadAll(renderPelayan);
}
async function terimaQrMeja(meja, grup){
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  let list = getPendingQrGroupRows(meja, grup || '');
  if(!list.length) return;
  let res = null;
  try{
    res = await apiPost('/api/order/verifikasi-grup', {
      kode_warung: KODE,
      meja: meja,
      grup: grup || '',
      order_ids: list.map(o => o.id),
      pelayan: stafPelayanDipilih
    });
  }catch(e){
    setMsgPelayan(formatMasalahVerifClient(e), true);
    return;
  }
  let updatedMap = new Map();
  if(res && Array.isArray(res.rows)){
    res.rows.forEach(r => { if(r && (r.id || r.$id)) updatedMap.set(r.id || r.$id, r); });
  }
  let noAnt = String((res && (res.no_antrian || (Array.isArray(res.rows) && res.rows[0] && res.rows[0].no_antrian))) || '').trim();
  if(updatedMap.size){
    db.orders = db.orders.map(x => {
      let u = updatedMap.get(x.id);
      return u ? mergePartialOrderPelayan(x, u) : x;
    });
    renderPelayan();
  }
  setMsgPelayan('Semua order QR ' + (noAnt ? (noAnt + ' - ') : '') + meja + (grup ? ' (' + grup + ')' : '') + ' dikirim ke Dapur!', false);
  await loadAll(renderPelayan);
}
async function tolakQrMeja(meja, grup){
  let list = getPendingQrGroupRows(meja, grup || '');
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
      pelayan: stafPelayanDipilih,
      sebab: sebab
    });
  }catch(e){
    setMsgPelayan(formatMasalahVerifClient(e), true);
    return;
  }
  setMsgPelayan('Pesanan QR ' + meja + (grup ? ' (' + grup + ')' : '') + ' ditolak.', false);
  await loadAll(renderPelayan);
}

async function ubahStatusPelayan(id, statusBaru){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status === 'selesai' || o.status === 'batal') return;
  try{
    await updDocAman('orders', id, { status: statusBaru });
  }catch(e){
    setMsgPelayan(formatErrJaringanUmumPelayan(e, TT('gagal','Gagal memperbarui status pesanan.')), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderPelayan).catch(() => {});
    return;
  }
  if(!navigator.onLine){
    db.orders = db.orders.map(x => x.id === id ? { ...x, status: statusBaru } : x);
    renderPelayan();
  }else{
    await loadAll(renderPelayan);
  }
}

async function kosongkanMejaPelayan(meja){
  let namaMeja = String(meja || '').trim();
  if(!namaMeja) return;
  if(!navigator.onLine){ setMsgPelayan('Tidak ada koneksi internet untuk mengosongkan meja.', true); return; }
  try{
    let res = await apiPost('/api/meja/kosongkan', { kode_warung: KODE, meja: namaMeja, konfirmasi: false });
    if(res && res.ok){
      setMsgPelayan(namaMeja + ' sudah dikosongkan.', false);
      await loadAll(renderPelayan);
    }
  }catch(e){
    if(e && e.status === 409 && e.data && e.data.needsConfirm){
      let pesan = e.data.message || (namaMeja + ' masih ada order yang belum diantar. Yakin kosongkan?');
      if(!confirm(pesan)) return;
      try{
        let res2 = await apiPost('/api/meja/kosongkan', { kode_warung: KODE, meja: namaMeja, konfirmasi: true });
        if(res2 && res2.ok){
          setMsgPelayan(namaMeja + ' berhasil dikosongkan (' + (res2.closedCount || 0) + ' order ditutup).', false);
          await loadAll(renderPelayan);
        }
      }catch(e2){
        setMsgPelayan(formatErrJaringanUmumPelayan(e2, 'Gagal mengosongkan ' + namaMeja + '.'), true);
      }
      return;
    }
    setMsgPelayan(formatErrJaringanUmumPelayan(e, 'Gagal mengosongkan ' + namaMeja + '.'), true);
  }
}

function orderAktifMejaPelayan(meja){
  let clean = String(meja || '').trim();
  return db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu' && String(o.meja || '').trim() === clean);
}
function getActiveGroupByMejaPelayan(meja){
  let clean = String(meja || '').trim();
  if(!clean || !Array.isArray(tableGroupsPelayan)) return null;
  return tableGroupsPelayan.find(g => g && Number(g.aktif) !== 0 && Array.isArray(g.meja_list) && g.meja_list.includes(clean)) || null;
}
function daftarMetodeBayarPelayan(){
  let neg = String((LISENSI && LISENSI.negara) || (typeof window !== 'undefined' && typeof window.getNegaraWarung === 'function' ? window.getNegaraWarung(KODE) : '') || '').trim().toUpperCase();
  if(neg === 'MY') return ['Tunai', 'DuitNow', 'Transfer'];
  if(neg === 'ID') return ['Tunai', 'QRIS', 'Transfer'];
  return ['Tunai', 'Transfer'];
}
function bukaPindahMejaPelayan(mejaAsal){
  _mejaPindahAsalPelayan = String(mejaAsal || '').trim();
  if(!_mejaPindahAsalPelayan) return;
  let title = document.getElementById('pindahTitlePelayan');
  if(title) title.textContent = 'Pindah Meja • ' + _mejaPindahAsalPelayan;
  let sel = document.getElementById('pindahTujuanPelayan');
  if(sel){
    let opts = db.mejas.map(m => String(m.nama || '').trim()).filter(n => n && n !== _mejaPindahAsalPelayan);
    if(!opts.includes('Takeaway') && _mejaPindahAsalPelayan !== 'Takeaway') opts.push('Takeaway');
    sel.innerHTML = opts.map(n => `<option value="${escAttr(n)}">${esc(n)}</option>`).join('');
  }
  let m = document.getElementById('modalPindahPelayan');
  if(m){ m.style.display = 'flex'; m.classList.add('open'); }
  _tulisPelayanView({ modal: { type: 'pindah', meja: _mejaPindahAsalPelayan } });
}
function tutupPindahMejaPelayan(){
  let m = document.getElementById('modalPindahPelayan');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
  _tulisPelayanView({ modal: null });
}
async function konfirmasiPindahMejaPelayan(){
  let tujuan = String((document.getElementById('pindahTujuanPelayan') || {}).value || '').trim();
  if(!_mejaPindahAsalPelayan || !tujuan) return;
  let list = orderAktifMejaPelayan(_mejaPindahAsalPelayan);
  if(!list.length){ tutupPindahMejaPelayan(); return; }
  try{
    for(let o of list){
      await updDocAman('orders', o.id, { meja: tujuan });
    }
    tutupPindahMejaPelayan();
    setMsgPelayan(_mejaPindahAsalPelayan + ' dipindahkan ke ' + tujuan + '.', false);
    if(!navigator.onLine){
      db.orders = db.orders.map(x => list.some(l => l.id === x.id) ? { ...x, meja: tujuan } : x);
      renderPelayan();
    }else{
      await loadAll(renderPelayan);
    }
  }catch(e){
    tutupPindahMejaPelayan();
    setMsgPelayan(formatErrJaringanUmumPelayan(e, 'Gagal memindahkan meja.'), true);
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderPelayan).catch(() => {});
  }
}
function bukaGabungMejaPelayan(){
  let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
  let perMeja = {};
  aktif.forEach(o => {
    let mj = String(o.meja || '').trim();
    if(!mj || getActiveGroupByMejaPelayan(mj)) return;
    if(!perMeja[mj]) perMeja[mj] = 0;
    perMeja[mj] += (Number(o.total) || Number(o.harga) * (o.qty || 1) || 0);
  });
  let mejaTersedia = Object.keys(perMeja);
  let errEl = document.getElementById('gabungErrorMsgPelayan');
  if(errEl) errEl.textContent = '';
  let namaEl = document.getElementById('gabungNamaInputPelayan');
  if(namaEl) namaEl.value = '';
  let listEl = document.getElementById('gabungMejaListPelayan');
  if(listEl){
    if(mejaTersedia.length < 2){
      listEl.innerHTML = '<p class="muted" style="margin:4px 0">Minimal butuh 2 meja aktif yang belum digabung.</p>';
    }else{
      listEl.innerHTML = mejaTersedia.map(mj => `<div class="item" style="align-items:center"><label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer"><input type="checkbox" class="gabung-chk-pelayan" value="${escAttr(mj)}" style="width:auto"> <span><b>${esc(mj)}</b></span></label><span class="num muted">${FM(perMeja[mj])}</span></div>`).join('');
    }
  }
  let btn = document.getElementById('btnKonfirmasiGabungPelayan');
  if(btn) btn.disabled = mejaTersedia.length < 2;
  let m = document.getElementById('modalGabungPelayan');
  if(m){ m.style.display = 'flex'; m.classList.add('open'); }
  _tulisPelayanView({ modal: { type: 'gabung' } });
}
function tutupGabungMejaPelayan(){
  let m = document.getElementById('modalGabungPelayan');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
  _tulisPelayanView({ modal: null });
}
async function konfirmasiGabungMejaPelayan(){
  let errEl = document.getElementById('gabungErrorMsgPelayan');
  if(errEl) errEl.textContent = '';
  let selected = [];
  if(typeof document !== 'undefined' && document.querySelectorAll){
    document.querySelectorAll('.gabung-chk-pelayan:checked').forEach(el => {
      let val = String(el.value || '').trim();
      if(val) selected.push(val);
    });
  }
  if(selected.length < 2){
    if(errEl) errEl.textContent = 'Pilih minimal 2 meja untuk digabung.';
    return;
  }
  let namaGrup = String((document.getElementById('gabungNamaInputPelayan') || {}).value || '').trim();
  let btn = document.getElementById('btnKonfirmasiGabungPelayan');
  if(btn){ btn.disabled = true; btn.textContent = 'Menggabung...'; }
  try{
    let res = await apiPost('/api/table-group/create', {
      kode_warung: KODE,
      meja_list: selected,
      nama_grup: namaGrup,
    });
    tutupGabungMejaPelayan();
    setMsgPelayan('Gabung Meja: ' + (res && res.row ? res.row.nama_grup : selected.join(' + ')), false);
    await loadAll(renderPelayan, 'orders');
  }catch(e){
    let msg = formatErrJaringanUmumPelayan(e, 'Gagal menggabung meja.');
    if(errEl) errEl.textContent = msg;
    setMsgPelayan(msg, true);
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = 'Gabungkan'; }
  }
}
async function pisahMejaGrupPelayan(groupId, namaGrup){
  if(!groupId) return;
  try{
    await apiPost('/api/table-group/dissolve', { kode_warung: KODE, id: groupId });
    setMsgPelayan('Gabungan "' + (namaGrup || '') + '" dipisahkan.', false);
    await loadAll(renderPelayan, 'orders');
  }catch(e){
    setMsgPelayan(formatErrJaringanUmumPelayan(e, 'Gagal memisahkan meja.'), true);
  }
}
function bukaSplitBillPelayan(meja){
  _splitMejaPelayan = String(meja || '').trim();
  let list = orderAktifMejaPelayan(_splitMejaPelayan);
  if(!list.length) return;
  let title = document.getElementById('splitTitlePelayan');
  if(title) title.textContent = 'Pisah Bayar • ' + _splitMejaPelayan;
  let msg = document.getElementById('splitMsgPelayan');
  if(msg) msg.textContent = '';
  let bayarInp = document.getElementById('splitBayarInpPelayan');
  if(bayarInp) bayarInp.value = '';
  let selBayar = document.getElementById('splitBayarMetodePelayan');
  if(selBayar){
    let methods = daftarMetodeBayarPelayan();
    selBayar.innerHTML = methods.map(mt => `<option value="${escAttr(mt)}">${esc(mt)}</option>`).join('');
  }
  let area = document.getElementById('splitItemsAreaPelayan');
  if(area){
    area.innerHTML = list.map(o => {
      let unit = (Number(o.qty) > 0 && Number(o.total) > 0) ? (Number(o.total) / Number(o.qty)) : (Number(o.harga) || 0);
      let canPartial = Number(o.qty) > 1;
      return `<div class="item" style="align-items:center"><label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer"><input type="checkbox" class="split-chk-pelayan" data-id="${escAttr(o.id)}" onchange="hitungSplitPreviewPelayan()" style="width:auto"${canPartial ? ' checked' : ''}> <span><b>${esc(o.menu)}</b>${o.varian ? ' [' + esc(o.varian) + ']' : ''} (${FM(unit)})</span></label>${canPartial ? `<input type="number" class="split-qty-pelayan" data-id="${escAttr(o.id)}" min="1" max="${o.qty - 1}" value="1" oninput="hitungSplitPreviewPelayan()" style="width:68px;text-align:center">` : `<span class="muted">x1 (Kasir)</span><input type="hidden" class="split-qty-pelayan" data-id="${escAttr(o.id)}" value="1">`}</div>`;
    }).join('');
  }
  hitungSplitPreviewPelayan();
  let m = document.getElementById('modalSplitPelayan');
  if(m){ m.style.display = 'flex'; m.classList.add('open'); }
  _tulisPelayanView({ modal: { type: 'split', meja: _splitMejaPelayan } });
}
function tutupSplitBillPelayan(){
  let m = document.getElementById('modalSplitPelayan');
  if(m){ m.style.display = 'none'; m.classList.remove('open'); }
  _tulisPelayanView({ modal: null });
}
function ambilPilihanSplitPelayan(){
  let list = orderAktifMejaPelayan(_splitMejaPelayan);
  let chosen = [];
  if(typeof document === 'undefined' || !document.querySelectorAll) return chosen;
  document.querySelectorAll('.split-chk-pelayan').forEach(chk => {
    if(!chk.checked) return;
    let id = chk.getAttribute('data-id');
    let orig = list.find(x => x.id === id);
    if(!orig) return;
    let qEl = document.querySelector(`.split-qty-pelayan[data-id="${id}"]`);
    let qVal = Math.max(1, Math.min(orig.qty, parseInt(qEl ? qEl.value : '1', 10) || 1));
    chosen.push({ orig, qtyBayar: qVal });
  });
  return chosen;
}
function hitungSplitPreviewPelayan(){
  let chosen = ambilPilihanSplitPelayan();
  let total = 0;
  chosen.forEach(c => {
    let unit = (Number(c.orig.qty) > 0 && Number(c.orig.total) > 0) ? (Number(c.orig.total) / Number(c.orig.qty)) : (Number(c.orig.harga) || 0);
    total += unit * c.qtyBayar;
  });
  total = Math.round(total * 100) / 100;
  let info = document.getElementById('splitTotalInfoPelayan');
  if(info) info.textContent = 'Total Pisah Bayar: ' + FM(total);
  let selBayar = document.getElementById('splitBayarMetodePelayan');
  let metode = selBayar ? String(selBayar.value || 'Tunai') : 'Tunai';
  let bayarArea = document.getElementById('splitBayarAreaPelayan');
  if(bayarArea) bayarArea.style.display = metode === 'Tunai' ? 'block' : 'none';
  let bayarVal = toAngka((document.getElementById('splitBayarInpPelayan') || {}).value || 0);
  let kemInfo = document.getElementById('splitKembalianInfoPelayan');
  if(kemInfo && metode === 'Tunai'){
    if(!bayarVal) kemInfo.textContent = 'Isi uang diterima dulu';
    else if(bayarVal < total) kemInfo.textContent = 'Kurang ' + FM(total - bayarVal);
    else kemInfo.textContent = 'Kembalian ' + FM(bayarVal - total);
  }
  return { chosen, total, metode, bayarVal };
}
async function prosesSplitBillPelayan(){
  if(_sedangSplitPelayan) return;
  let msg = document.getElementById('splitMsgPelayan');
  if(msg) msg.textContent = '';
  let { chosen, total, metode, bayarVal } = hitungSplitPreviewPelayan();
  if(!chosen.length){
    if(msg) msg.textContent = 'Pilih minimal 1 item untuk pisah bayar.';
    return;
  }
  let fullItems = chosen.filter(c => c.qtyBayar >= c.orig.qty);
  if(fullItems.length){
    if(msg) msg.textContent = 'Untuk melunasi seluruh qty item, silakan selesaikan pembayaran di layar Kasir.';
    return;
  }
  if(metode === 'Tunai' && bayarVal < total){
    if(msg) msg.textContent = 'Uang kurang. Total ' + FM(total);
    return;
  }
  let btn = document.getElementById('btnProsesSplitPelayan');
  _sedangSplitPelayan = true;
  if(btn){ btn.disabled = true; btn.textContent = 'Memproses...'; }
  try{
    let namaActor = stafPelayanDipilih || 'Pelayan';
    for(let c of chosen){
      let unit = (Number(c.orig.qty) > 0 && Number(c.orig.total) > 0) ? (Number(c.orig.total) / Number(c.orig.qty)) : (Number(c.orig.harga) || 0);
      let partTotal = Math.round(unit * c.qtyBayar * 100) / 100;
      await apiPost('/api/order/split', {
        kode_warung: KODE,
        id: c.orig.id,
        qtyBayar: c.qtyBayar,
        rowId: makeRowId(),
        kasir: namaActor,
        bayar: metode,
        total: String(partTotal),
      });
    }
    tutupSplitBillPelayan();
    setMsgPelayan('Pisah bayar ' + _splitMejaPelayan + ' berhasil (' + metode + ' ' + FM(total) + ').', false);
    await loadAll(renderPelayan, 'orders');
  }catch(e){
    if(msg) msg.textContent = formatErrJaringanUmumPelayan(e, 'Gagal memproses pisah bayar.');
    setMsgPelayan(formatErrJaringanUmumPelayan(e, 'Gagal memproses pisah bayar.'), true);
  }finally{
    _sedangSplitPelayan = false;
    if(btn){ btn.disabled = false; btn.textContent = 'Bayar Item Terpilih'; }
  }
}

function renderPelayan(){
  let isSelfServiceMode = (typeof terapkanModeLayanDiriPelayan === 'function')
    ? terapkanModeLayanDiriPelayan()
    : (typeof MODE_RESTORAN_PELAYAN !== 'undefined' && MODE_RESTORAN_PELAYAN === 'layan_diri');
  if(!isSelfServiceMode){
  let btnDine = document.getElementById('btnTipeDine');
  let btnTake = document.getElementById('btnTipeTake');
  if(btnDine) btnDine.classList.toggle('is-active', tipeOrderPelayan !== 'takeaway');
  if(btnTake) btnTake.classList.toggle('is-active', tipeOrderPelayan === 'takeaway');
  let list = db.stafs.filter(s => s.p === 'Pelayan' || s.p === 'Bos');
  document.getElementById('pilihPelayanArea').innerHTML = list.length ? list.map(s => `<button class="btn-ghost ${stafPelayanDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafPelayan('${escAttr(s.n)}')">${esc(s.n)} ${stafPelayanDipilih === s.n ? '•' : ''}</button>`).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada','Belum ada') + ' ' + TT('pelayan','Pelayan')) + '. ' + esc(TT('kosong_pelayan_hint','Minta Pemilik menambahkan staf pelayan di layar Pemilik.')) + '</div>';
  let aktifMejaSetPel = new Set(
    db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.meja).map(o => String(o.meja).trim().toLowerCase())
  );
  let mejaBtns = db.mejas.map(m => {
    let isPenuh = aktifMejaSetPel.has(String(m.nama || '').trim().toLowerCase());
    let clearBtn = isPenuh
      ? ` <button type="button" class="btn-danger" style="min-height:28px;padding:2px 7px;font-size:11px;margin-left:2px" title="Kosongkan ${escAttr(m.nama)}" onclick="event.stopPropagation();kosongkanMejaPelayan('${escAttr(m.nama)}')">Kosongkan</button>`
      : '';
    return `<span style="display:inline-flex;align-items:center;gap:2px"><button class="btn-ghost ${mejaPilih === m.nama ? 'is-active' : ''}" onclick="pilihMeja('${escAttr(m.nama)}')">${esc(m.nama)}${isPenuh ? ' <span class="tag batal" style="font-size:10px;margin-left:4px">Penuh</span>' : ''}</button>${clearBtn}</span>`;
  }).join('');
  if(!db.mejas.some(m => m.nama.toLowerCase() === 'takeaway')){
    mejaBtns += `<button class="btn-ghost ${mejaPilih === 'Takeaway' ? 'is-active' : ''}" onclick="pilihMeja('Takeaway');pilihTipeOrder('takeaway')">🥡 ${TT('takeaway','Bungkus')}</button>`;
  }
  if(!db.mejas.length){
    mejaBtns += '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_meja_pelayan_bungkus','Belum ada meja terdaftar. Pesanan bungkus tetap bisa dibuat.')) + '</div>';
  }
  document.getElementById('listMejaBtn').innerHTML = mejaBtns;
  document.getElementById('mejaDipilih').innerText = (mejaPilih || TT('belum_pilih','Belum pilih')) + (tipeOrderPelayan === 'takeaway' ? ' (🥡 ' + TT('takeaway','Bungkus') + ')' : '');
  let sumNama = document.getElementById('sumPelayanNama');
  if(sumNama) sumNama.textContent = stafPelayanDipilih || TT('belum_pilih','Belum pilih');
  let sumMeja = document.getElementById('sumPelayanMeja');
  if(sumMeja) sumMeja.textContent = mejaPilih || TT('belum_pilih','Belum pilih');
  let sumTipe = document.getElementById('sumPelayanTipeTxt');
  if(sumTipe) sumTipe.textContent = tipeOrderPelayan === 'takeaway' ? ('🥡 ' + TT('takeaway','Bungkus')) : ('🍽️ ' + TT('dine_in','Dine-In'));
  }

  // Tampilkan antrean persetujuan pesanan QR (hanya Mode Ada Pelayan; Mode Layan Diri Bayar di Kasir masuk antrean Kasir)
  let pendingQr = isSelfServiceMode ? [] : db.orders.filter(o => o.status === 'tunggu' && !isSelfServiceBayarKasirOrderPelayan(o));
  let cardQr = document.getElementById('cardPendingQr');
  let listQrEl = document.getElementById('listPendingQr');
  if(cardQr && listQrEl){
    if(pendingQr.length){
      cardQr.classList.remove('hidden');
      let groups = new Map();
      pendingQr.forEach(o => {
        let gId = o.grup || '';
        let key = o.meja + '||' + gId;
        if(!groups.has(key)) groups.set(key, { meja: o.meja, grup: gId, items: [] });
        groups.get(key).items.push(o);
      });
      listQrEl.innerHTML = Array.from(groups.values()).map(({ meja, grup, items }) => {
        let totalMeja = items.reduce((a, x) => a + (Number(x.total) || Number(x.harga) * (x.qty || 1) || 0), 0);
        let tamu = items[0] ? (items[0].pelayan || 'QR') : 'QR';
        let payClaim = items[0] ? (items[0].payClaim || '') : '';
        let isCaraAPending = items.some(x => x.pending_cara_a || String(x.payClaim || '').toLowerCase() === 'bayar online');
        let caraABadge = isCaraAPending ? ' <span class="tag masak">⏳ Menunggu Bayar</span>' : '';
        let grupBadge = grup ? ` <span class="tag">🧾 ${esc(TT('nota_grup_tunggu','Nota Grup'))} ${esc(grup)}</span>` : '';
        let claimBadge = (!isCaraAPending && payClaim) ? ` <span class="tag">${esc(payClaim)}</span>` : '';
        return `<div class="qr-pending-group"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(meja)}</b>${grupBadge}${caraABadge} • <small>${esc(tamu)}</small>${claimBadge}<br><small class="muted num">${TT('estimasi_total','Total')}: <b>${FM(totalMeja)}</b></small></div><div class="aksi"><button class="btn-primary" onclick="terimaQrMeja('${escAttr(meja)}','${escAttr(grup)}')">${esc(TT('terima_pesanan','Terima Pesanan'))}</button><button class="btn-danger" onclick="tolakQrMeja('${escAttr(meja)}','${escAttr(grup)}')">${TT('tolak_grup','Tolak Grup')}</button></div></div>` + items.map(o => `<div class="item" style="margin-top:6px;padding:8px 0"><div><b>${esc(o.menu)} <span class="num">x${o.qty}</span></b>${o.varian ? ` <span class="tag varian">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : ''} <small class="num">(${FM(o.total || o.harga * o.qty)})</small>${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}</div><div class="aksi"><button class="btn-ghost" onclick="terimaQrOrder('${o.id}')">${esc(TT('terima_pesanan','Terima Pesanan'))}</button><button class="btn-danger" onclick="tolakQrOrder('${o.id}')">${esc(TT('tolak','Tolak'))}</button></div></div>`).join('') + `</div>`;
      }).join('');
    } else {
      cardQr.classList.add('hidden');
      listQrEl.innerHTML = '';
    }
  }

  let lblDapurFilter = document.getElementById('lblDapurMenuPelayan');
  if(lblDapurFilter) lblDapurFilter.textContent = TT('kp_label_dapur', 'Dapur');
  let lblKatFilter = document.getElementById('lblKatMenuPelayan');
  if(lblKatFilter) lblKatFilter.textContent = TT('kp_label_kategori', 'Kategori');

  let groupedAll = kelompokkanMenuPelayan(db.menus);
  let dapurGroupsAll = groupedAll.groups;
  let showDapurFilter = groupedAll.totalDapurToko >= 2 && dapurGroupsAll.length >= 2;
  if(!showDapurFilter){
    dapurMenuPelayanAktif = '__ALL__';
  } else if(dapurMenuPelayanAktif !== '__ALL__' && !dapurGroupsAll.some(g => g.id === dapurMenuPelayanAktif)){
    dapurMenuPelayanAktif = '__ALL__';
  }
  let wrapDapur = document.getElementById('wrapDapurMenuPelayan');
  let dapurWrap = document.getElementById('dapurMenuPelayan');
  if(wrapDapur) wrapDapur.classList.toggle('hidden', !showDapurFilter);
  if(dapurWrap && showDapurFilter){
    dapurWrap.innerHTML = `<button type="button" class="store-chip ${dapurMenuPelayanAktif === '__ALL__' ? 'active' : ''}" onclick="pilihDapurMenuPelayan('__ALL__')">${esc(TT('kp_semua_dapur','Semua Dapur'))}</button>` +
      dapurGroupsAll.map(dg => `<button type="button" class="store-chip ${dapurMenuPelayanAktif === dg.id ? 'active' : ''}" onclick="pilihDapurMenuPelayan('${escAttr(dg.id)}')">${esc(dg.nama)}</button>`).join('');
  }

  let katOptions = [];
  let seenKatOpt = new Set();
  dapurGroupsAll.forEach(dg => {
    if(dapurMenuPelayanAktif !== '__ALL__' && dg.id !== dapurMenuPelayanAktif) return;
    dg.categories.forEach(cg => {
      let ck = cg.nama.toLowerCase();
      if(!seenKatOpt.has(ck)){
        seenKatOpt.add(ck);
        katOptions.push(cg.nama);
      }
    });
  });
  if(katMenuPelayanAktif !== '__ALL__' && !katOptions.some(k => k.toLowerCase() === katMenuPelayanAktif.toLowerCase())){
    katMenuPelayanAktif = '__ALL__';
  }
  let katWrap = document.getElementById('katMenuPelayan');
  if(katWrap){
    katWrap.innerHTML = `<button type="button" class="store-chip ${katMenuPelayanAktif === '__ALL__' ? 'active' : ''}" onclick="pilihKatMenuPelayan('__ALL__')">${esc(TT('kp_semua_kategori','Semua Kategori'))}</button>` +
      katOptions.map(k => `<button type="button" class="store-chip ${katMenuPelayanAktif.toLowerCase() === k.toLowerCase() ? 'active' : ''}" onclick="pilihKatMenuPelayan('${escAttr(k)}')">${esc(k)}</button>`).join('');
  }
  let qCari = String((document.getElementById('cariMenuPelayan') && document.getElementById('cariMenuPelayan').value) || '').trim().toLowerCase();
  if(_loadedOncePelayan) _tulisPelayanView({ cari: qCari, dapurMenu: dapurMenuPelayanAktif, katMenu: katMenuPelayanAktif });
  let menusTampil = db.menus.filter(m => {
    let dInfo = resolveDapurMenuPelayan(m);
    let katTxt = kategoriMenuPelayan(m);
    if(dapurMenuPelayanAktif !== '__ALL__' && dInfo.id !== dapurMenuPelayanAktif) return false;
    if(katMenuPelayanAktif !== '__ALL__' && katTxt.toLowerCase() !== katMenuPelayanAktif.toLowerCase()) return false;
    if(qCari && !String(m.n || '').toLowerCase().includes(qCari) && !String(dInfo.nama || '').toLowerCase().includes(qCari) && !String(katTxt || '').toLowerCase().includes(qCari)) return false;
    return true;
  });
  let renderKartuMenuPelayan = (m, dNamaLive) => {
    let hd = hargaDiskonMenu(m);
    let sisa = stokSisa(m.n);
    let isUnlimited = !Number.isFinite(sisa);
    let isResep = m.cara_stok === 'resep';
    let isTidak = m.cara_stok === 'tidak';
    let habis = (!isResep && !isUnlimited && sisa <= 0) || !!m.ditandai_habis;
    let bahanKurang = isResep && !isUnlimited && (Boolean(m.bahan_kurang) || sisa <= 0) && !m.ditandai_habis;
    let vars = getVarianForMenuPelayan(m.id);
    let imgSrc = getMenuImg(m.n);
    let fallbackSrc = defaultMenuSvg(m.n);
    let habisManualBadge = m.ditandai_habis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis','Ditandai habis'))}</span>` : '';
    let berbagiBadge = isResep && m.berbagi ? ` <span class="tag" style="font-size:10px">${esc(TT('berbagi','Berbagi'))}</span>` : '';
    let bahanKurangBadge = bahanKurang ? ` <span class="tag status-badge-wait" style="font-size:10px">${esc(TT('menu_bahan_kurang_badge','BAHAN KURANG'))}</span>` : '';
    let stokLine = isTidak
      ? `${esc(dNamaLive)} · ${esc(TT('cara_stok_tidak_desc','Selalu bisa dipesan'))}`
      : (isResep
        ? (isUnlimited
          ? `${esc(dNamaLive)} · ${esc(TT('stok_ada','Ada'))}`
          : `${esc(dNamaLive)} · ${esc(TT('cukup_porsi','Cukup'))}: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${bahanKurang ? ' · ' + esc(TT('bahan_kurang_tetap_pesan','Bahan kurang (tetap bisa dipesan)')) : sisa <= 5 ? ' · ' + TT('stok_mau_habis','MAU HABIS') : ''}${Array.isArray(m.pembatas) && m.pembatas.length ? ' · ' + esc(TT('menu_pembatas_label','Pembatas')) + ': <b>' + esc(m.pembatas.join(', ')) + '</b>' : ''}`)
        : `${esc(dNamaLive)} · ${TT('stok','Stok')}: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${habis ? ' · ' + TT('stok_habis','Habis') : sisa <= 5 ? ' · ' + TT('stok_mau_habis','MAU HABIS') : ''}`);
    let qCart = getQtyMenuPelayanDiKeranjang(m.id, m.n);
    return `<div class="pelayan-menu-card ${habis ? 'is-dim' : ''}"><div class="menu-left"><img class="menu-thumb" src="${esc(imgSrc)}" alt="${esc(m.n)}" onerror="this.onerror=null;this.src='${escAttr(fallbackSrc)}'"><div class="menu-info"><b class="menu-name">${esc(m.n)} ${hd.disc > 0 ? '<span class="text-danger">-' + hd.disc + '%</span>' : ''}${habisManualBadge}${bahanKurangBadge}${berbagiBadge}</b><small class="num menu-price">${hd.disc > 0 ? '<s class="muted">' + FM(hd.hAsli) + '</s> ' : ''}<b>${FM(hd.hAkhir)}</b>${vars.length ? ` · <span class="tag varian">${vars.length} ${esc(TT('opt_label','opt'))}</span>` : ''}</small><small class="muted menu-stok-meta">${stokLine}</small></div></div><div class="menu-action-wrap"><span class="menu-cart-qty num${qCart > 0 ? '' : ' hidden'}" data-menu-qty-id="${escAttr(m.id)}" data-menu-qty-nama="${escAttr(m.n)}">${qCart > 0 ? qCart : ''}</span>${habis ? `<button class="btn-danger" disabled>${TT('stok_habis','Habis')}</button>` : `<button class="btn-primary" onclick="tambahKeranjang('${m.id}')">${vars.length ? TT('pilih','Pilih') : TT('tambah_menu','+ Tambah')}</button>`}</div></div>`;
  };
  let listMenuEl = document.getElementById('listMenuPelayan');
  if(listMenuEl){
    if(!menusTampil.length){
      listMenuEl.innerHTML = !db.menus.length
        ? '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_menu_pelayan','Belum ada menu tersedia. Minta Pemilik menambahkan menu terlebih dahulu.')) + '</div>'
        : '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('menu_tidak_ketemu','Menu tidak ditemukan.')) + ' ' + esc(TT('kp_kosong_filter_pelayan_hint','Coba ubah kata kunci atau pilih Semua Dapur dan Semua Kategori.')) + '</span>' + ((qCari || dapurMenuPelayanAktif !== '__ALL__' || katMenuPelayanAktif !== '__ALL__') ? '<button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="resetFilterMenuPelayan();">' + esc(TT('tampilkan_semua_btn','Tampilkan Semua')) + '</button>' : '') + '</div>';
    } else {
      let groupedTampil = kelompokkanMenuPelayan(menusTampil);
      let showDapurHeadingPel = groupedAll.totalDapurToko >= 2;
      let lblDapurPel = TT('kp_label_dapur', 'Dapur');
      listMenuEl.innerHTML = groupedTampil.groups.map(dg => {
        let katHtml = dg.categories.map(kg => {
          return `<div class="menu-group-kat"><div class="menu-group-kat-title"><span>${esc(kg.nama)}</span></div><div class="pelayan-menu-grid">${kg.items.map(m => renderKartuMenuPelayan(m, dg.nama)).join('')}</div></div>`;
        }).join('');
        if(showDapurHeadingPel){
          return `<section class="menu-group-dapur"><h3 class="menu-group-dapur-title"><span>${esc(lblDapurPel)}: ${esc(dg.nama)}</span></h3>${katHtml}</section>`;
        }
        return `<section class="menu-group-dapur">${katHtml}</section>`;
      }).join('');
    }
  }
  let badgeSide = document.getElementById('badgeOrderSidePelayan');
  if(badgeSide){
    let pendingCnt = db.orders.filter(o => o.status === 'tunggu').length;
    let aktifCnt = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu').length;
    badgeSide.textContent = String(pendingCnt + aktifCnt);
  }

  let orderEl = document.getElementById('listOrderPelayan');
  if(orderEl){
    let hemat = typeof window.isHematWritesAktif === 'function' ? window.isHematWritesAktif(KODE) : true;
    let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
    let serverIds = {};
    aktif.forEach(o => { if(o.id) serverIds[o.id] = true; });
    let statusMap = window.getStatusOrderMap ? window.getStatusOrderMap(KODE) : {};
    let qCreates = window.getOfflineQueue ? window.getOfflineQueue(KODE).filter(it => it && it.order && (it.order._type === 'create' || (!it.order._type && it.order.meja)) && (!it.order._col || it.order._col === 'orders')) : [];
    let maxRetries = window.MAX_OFFLINE_RETRIES || 5;
    let offlineItems = [];
    qCreates.forEach(it => {
      let ord = it.order || {};
      let rid = it.rowId || ord._rowId || '';
      if(rid && serverIds[rid]) return;
      let retries = Number(it.retries) || 0;
      let badgeSt = retries >= maxRetries ? 'gagal' : 'menunggu';
      offlineItems.push({
        id: rid,
        meja: ord.meja || '-',
        menu: ord.menu || '-',
        qty: ord.qty || 1,
        pelayan: ord.pelayan || stafPelayanDipilih || '-',
        delivery: badgeSt,
        lastError: it.lastError || ''
      });
    });
    let serverHtml = aktif.map(o => {
      let st = (o.status || 'baru').toLowerCase();
      let stInfo = o.id ? statusMap[o.id] : null;
      let statusBadge = '<span class="tag status-badge-ok">Terkirim</span>';
      if(stInfo && stInfo.status === 'konflik'){
        statusBadge = '<span class="tag status-badge-err">Dilewati (server lebih baru)</span>';
      }else if(stInfo && stInfo.status === 'gagal'){
        statusBadge = '<span class="tag status-badge-err">Gagal</span>';
      }
      let antrianText = o.no_antrian ? esc(o.no_antrian) : '-';
      let antrianPrefix = o.no_antrian
        ? `<span class="tag" style="background:#0f172a;color:#fff;font-family:var(--font-mono);font-weight:800;margin-right:4px">${antrianText}</span> - `
        : `<span class="muted">-</span> - `;
      return `<div class="item${st === 'siap' ? ' is-siap' : ''}"><div><b>${antrianPrefix}${esc(o.meja)} - ${esc(o.menu)} <span class="num">x${o.qty}</span></b>${o.varian ? ` <span class="tag varian">${esc(o.varian)}</span>` : ''}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : ''}${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}<br><small>${TT('pelayan','Pelayan')}: ${esc(o.pelayan || '-')} • <span class="tag ${esc(st)}">${esc(st)}</span> ${statusBadge}</small></div><div class="aksi">${(!isSelfServiceMode && !hemat && st === 'siap') ? `<button class="btn-primary" onclick="ubahStatusPelayan('${o.id}','antar')">${TT('antar','Antar')}</button>` : ''}</div></div>`;
    }).join('');
    let offlineHtml = offlineItems.map(it => {
      let isErr = it.delivery === 'gagal';
      let badge = isErr
        ? '<span class="tag status-badge-err">Gagal</span>'
        : '<span class="tag status-badge-wait">Menunggu koneksi</span>';
      return `<div class="item"><div><b>${esc(it.meja)} - ${esc(it.menu)} <span class="num">x${it.qty}</span></b><br><small>${TT('pelayan','Pelayan')}: ${esc(it.pelayan || '-')} • ${badge}${it.lastError ? ' <span class="muted">(' + esc(it.lastError) + ')</span>' : ''}</small></div></div>`;
    }).join('');
    let gagalExtraHtml = Object.keys(statusMap).filter(rid => statusMap[rid] && (statusMap[rid].status === 'gagal' || statusMap[rid].status === 'konflik') && !serverIds[rid] && !offlineItems.some(x => x.id === rid)).map(rid => {
      let info = statusMap[rid];
      let isKonflik = info.status === 'konflik';
      let badge = isKonflik
        ? '<span class="tag status-badge-err">Dilewati (server lebih baru)</span>'
        : '<span class="tag status-badge-err">Gagal</span>';
      return `<div class="item"><div><b>${esc(info.meja || '-')} - ${esc(info.menu || ('Order ' + rid))} <span class="num">x${info.qty || 1}</span></b><br><small>${badge} ${info.error ? esc(info.error) : ''}</small></div></div>`;
    }).join('');
    let mejaToolbarHtml = '';
    if(!isSelfServiceMode && aktif.length){
      let activeGroupsHtml = (Array.isArray(tableGroupsPelayan) ? tableGroupsPelayan : []).filter(g => g && Number(g.aktif) !== 0).map(g => `<span class="tag" style="display:inline-flex;align-items:center;gap:6px">🔗 ${esc(g.nama_grup || (Array.isArray(g.meja_list) ? g.meja_list.join(' + ') : 'Grup'))} <button type="button" class="btn-ghost" style="min-height:24px;padding:2px 6px;font-size:11px" onclick="pisahMejaGrupPelayan('${escAttr(g.id)}','${escAttr(g.nama_grup || '')}')">Pisah</button></span>`).join(' ');
      let mejaAktifNames = Array.from(new Set(aktif.map(o => String(o.meja || '').trim()).filter(Boolean)));
      let perMejaActionsHtml = mejaAktifNames.map(mj => `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 0;border-bottom:1px dashed var(--line-soft)"><b>${esc(mj)}</b><button type="button" class="btn-ghost" style="min-height:30px;padding:4px 8px;font-size:12px" onclick="bukaPindahMejaPelayan('${escAttr(mj)}')">Pindah Meja</button><button type="button" class="btn-ghost" style="min-height:30px;padding:4px 8px;font-size:12px" onclick="bukaSplitBillPelayan('${escAttr(mj)}')">Pisah Bayar</button></div>`).join('');
      mejaToolbarHtml = `<div style="margin-bottom:10px;padding:8px;border-radius:10px;background:var(--surface-subtle,#f8fafc);border:1px solid var(--line-soft)"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px"><button type="button" class="btn-ghost" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="bukaGabungMejaPelayan()">🔗 Gabung Meja</button><div>${activeGroupsHtml}</div></div>${perMejaActionsHtml}</div>`;
    }
    let combined = mejaToolbarHtml + offlineHtml + gagalExtraHtml + serverHtml;
    orderEl.innerHTML = (offlineHtml + gagalExtraHtml + serverHtml) ? combined : ('<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada_order_aktif','Belum ada pesanan aktif.')) + '</div>');
    let badgeOrd = document.getElementById('badgeOrderAktifPelayan');
    if(badgeOrd) badgeOrd.textContent = String(pendingQr.length + aktif.length);
  }
  if(isSelfServiceMode){
    if(typeof renderPanggilPelayan === 'function') renderPanggilPelayan();
  }else{
    renderKeranjang();
  }
}

async function kirimOrder(){
  if(_sedangKirim) return;
  if(_menuReloadLock){ setMsgPelayan('Sedang memperbarui menu terbaru, tunggu sebentar...', true); return; }
  if(LISENSI && !window.isLisensiAktif(LISENSI)){ alert(TT('trial_habis_order','Trial habis, tidak bisa kirim order')); return; }
  let btn = document.getElementById('btnKirimOrder');
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  if(!mejaPilih){ setMsgPelayan(TT('pilih_meja_dulu','Pilih meja dulu!'), true); return; }
  if(!keranjang.length){ setMsgPelayan(TT('keranjang_kosong','Keranjang kosong!'), true); return; }
  for(let item of keranjang){
    let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama)) || db.menus.find(x => x.n === item.nama);
    if(!m){ setMsgPelayan(item.nama + ' sudah dihapus dari menu. Hapus dari keranjang dulu.', true); return; }
    if(!item.menuId) item.menuId = m.id;
    let sisa = stokSisaTanpaKeranjang(m.n);
    if(item.qty > sisa){ setMsgPelayan(item.nama + ' stok tinggal ' + sisa + ', keranjang ' + item.qty + '. Kurangi dulu.', true); return; }
  }
  _sedangKirim = true;
  if(btn){ btn.disabled = true; btn.textContent = TT('mengirim','Mengirim...'); }
  let snapshot = keranjang.map(x => ({ ...x }));
  let batchGrupId = (snapshot.find(x => x._grupId) || {})._grupId || (typeof window.buatNotaGrupId === 'function' ? window.buatNotaGrupId() : ('N-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()));
  snapshot.forEach(x => { x._grupId = batchGrupId; });
  keranjang = [];
  simpanCartLokal();
  renderKeranjang();
  let sisaGagal = [];
  try{
    let isOffline = !navigator.onLine;
    for(let i = 0; i < snapshot.length; i++){
      let item = snapshot[i];
      if(!item._rowId) item._rowId = makeRowId();
      let m = db.menus.find(x => (item.menuId ? x.id === item.menuId : x.n === item.nama)) || db.menus.find(x => x.n === item.nama);
      let menuId = item.menuId || (m ? m.id : '');
      try{
        let totalItem = Math.round(item.harga * item.qty * 100) / 100;
        let metaStr = typeof window.buildOrderMeta === 'function' ? window.buildOrderMeta({ c: item.catatan || '', v: item.varian || '', tip: tipeOrderPelayan, src: 'pos', g: item._grupId || batchGrupId }) : '';
        let payload = {
          _rowId: item._rowId,
          meja: mejaPilih,
          menu: item.nama,
          menu_id: menuId,
          qty: item.qty,
          status: 'baru',
          harga: String(item.harga),
          total: String(totalItem),
          harga_asli: Math.round((Number(item.hAsli || item.harga) || 0) * 100) / 100,
          diskon: Math.round(Number(item.diskon) || 0),
          pelayan: stafPelayanDipilih,
          kasir: '',
          bayar: ''
        };
        let noItemsCol = false;
        try{ noItemsCol = sessionStorage.getItem('km_no_items_col_' + KODE) === '1'; }catch(_){}
        if(metaStr && !noItemsCol) payload.items = metaStr;
        try{
          await addDocAman('orders', payload);
        }catch(errMeta){
          if(payload.items && navigator.onLine){
            try{ sessionStorage.setItem('km_no_items_col_' + KODE, '1'); }catch(_){}
            delete payload.items;
            await addDocAman('orders', payload);
          } else {
            throw errMeta;
          }
        }
      }catch(errItem){
        sisaGagal = snapshot.slice(i);
        throw errItem;
      }
    }
    setMsgPelayan(isOffline ? TT('order_offline','Order disimpan OFFLINE! Akan terkirim pas online.') : TT('order_terkirim','Order terkirim ke Dapur & Kasir.'), false);
    await loadAll(renderPelayan);
  }catch(e){
    if(sisaGagal.length){
      keranjang = sisaGagal;
      simpanCartLokal();
    }
    setMsgPelayan(formatErrJaringanPelayan(e), true);
    renderPelayan();
  }finally{
    _sedangKirim = false;
    if(btn){ btn.disabled = false; btn.textContent = TT('kirim_order','Kirim ke Dapur'); }
  }
}

async function syncSettingsPelayan(){
  let negRes = null;
  if(typeof window.syncNegaraDariServer === 'function'){
    negRes = await window.syncNegaraDariServer(KODE);
  }
  if(typeof window.syncBahasaDariNegara === 'function'){
    const resB = await window.syncBahasaDariNegara(KODE, negRes && negRes.ok ? negRes.negara : undefined);
    if(resB && resB.changed){
      if(typeof window.tampilPelayan === 'function') window.tampilPelayan();
      if(typeof window.terjemahPelayan === 'function') window.terjemahPelayan();
    }
  }
  if(typeof window.syncMataUangDariServer === 'function'){
    await window.syncMataUangDariServer(KODE);
    if(typeof window.tampilPelayan === 'function') window.tampilPelayan();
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
  await syncKatPerDapurPelayan();
  await syncModeDanVisibilitasPelayan();
  if(TAMPILKAN_PELAYAN_AKTIF !== false){
    await muatPanggilPelayan();
  }
}

let _katPerDapurPelayan = null;
function _bacaKatPerDapurPelayan(){
  if(_katPerDapurPelayan && typeof _katPerDapurPelayan === 'object') return _katPerDapurPelayan;
  if(KODE && typeof localStorage !== 'undefined'){
    try{
      let raw = localStorage.getItem('km_menu_kategori_per_dapur_' + KODE);
      if(raw){
        let p = JSON.parse(raw);
        if(p && typeof p === 'object' && !Array.isArray(p)){ _katPerDapurPelayan = p; return _katPerDapurPelayan; }
      }
    }catch(_){}
  }
  return {};
}
async function syncKatPerDapurPelayan(){
  if(!KODE || typeof window === 'undefined' || typeof window.bacaSettingServer !== 'function') return _bacaKatPerDapurPelayan();
  try{
    let srv = await window.bacaSettingServer('menu_kategori_per_dapur', KODE);
    if(srv && typeof srv === 'object' && !Array.isArray(srv)){
      _katPerDapurPelayan = srv;
      try{ localStorage.setItem('km_menu_kategori_per_dapur_' + KODE, JSON.stringify(srv)); }catch(_){}
    }
  }catch(_){}
  return _bacaKatPerDapurPelayan();
}
function kategoriMenuPelayan(m){
  let k = String((m && (m.kategori || m.kat)) || '').trim();
  return k || TT('kp_kategori_lainnya', 'Lainnya');
}
function resolveDapurMenuPelayan(m){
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
function kelompokkanMenuPelayan(menusList){
  let dapurs = Array.isArray(db.dapurs) ? db.dapurs : [];
  let katMap = _bacaKatPerDapurPelayan();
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
    let dInfo = resolveDapurMenuPelayan(m);
    if(!dapurBuckets.has(dInfo.id)){
      dapurBuckets.set(dInfo.id, { id: dInfo.id, nama: dInfo.nama, byKat: new Map(), katOrder: [] });
      dapurOrder.push(dInfo.id);
    }
    let bucket = dapurBuckets.get(dInfo.id);
    let katNama = kategoriMenuPelayan(m);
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
  cekLisensiPelayan().then(async () => {
    await syncModeDanVisibilitasPelayan();
    if(TAMPILKAN_PELAYAN_AKTIF === false){
      terapkanVisibilitasPelayan();
      return;
    }
    if(getShopToken() && localStorage.getItem('km_sesi_pelayan_' + KODE) === '1'){
      await syncSettingsPelayan();
      if(TAMPILKAN_PELAYAN_AKTIF === false){
        terapkanVisibilitasPelayan();
        return;
      }
      bukaGatePelayan();
      let _pv = _bacaPelayanView();
      _pelayanRestoringView = true;
      if(_pv.dapurMenu) dapurMenuPelayanAktif = String(_pv.dapurMenu);
      if(_pv.katMenu) katMenuPelayanAktif = String(_pv.katMenu);
      let _cariPelEl = document.getElementById('cariMenuPelayan');
      if(_cariPelEl && _pv.cari) _cariPelEl.value = String(_pv.cari);
      await loadAll(renderPelayan);
      if(_pv.sheet === 'staf' && typeof window.bukaSheetSetupPelayan === 'function') window.bukaSheetSetupPelayan('staf');
      else if(_pv.sheet === 'meja' && typeof window.bukaSheetSetupPelayan === 'function') window.bukaSheetSetupPelayan('meja');
      else if(_pv.sheet === 'cart' && typeof window.bukaSheetKeranjangPelayan === 'function') window.bukaSheetKeranjangPelayan();
      else if(_pv.sheet === 'lang' && typeof window.bukaBahasaPelayanSheet === 'function') window.bukaBahasaPelayanSheet();
      if(_pv.sideTab) pilihTabSidebarPelayan(String(_pv.sideTab));
      if(_pv.modal && _pv.modal.type){
        try{
          if(_pv.modal.type === 'varian' && _pv.modal.menuId){
            let vm = db.menus.find(x => x.id === _pv.modal.menuId);
            let vv = vm ? getVarianForMenuPelayan(vm.id) : [];
            if(vm && vv.length) bukaVarianPelayan(vm, vv);
          } else if(_pv.modal.type === 'pindah' && _pv.modal.meja){
            bukaPindahMejaPelayan(_pv.modal.meja);
          } else if(_pv.modal.type === 'gabung'){
            bukaGabungMejaPelayan();
          } else if(_pv.modal.type === 'split' && _pv.modal.meja){
            bukaSplitBillPelayan(_pv.modal.meja);
          }
        }catch(_){}
      }
      _pelayanRestoringView = false;
      startPush(renderPelayan);
      setTimeout(syncOfflinePelayan, 2000);
    }else{
      localStorage.removeItem('km_sesi_pelayan_' + KODE);
      cekKunciPinPelayan();
    }
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = esc(formatErrJaringanUmumPelayan(e, TT('gagal_cek_lisensi','Gagal cek lisensi'))) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}

function logoutPelayan(){
  try{
    if(unsubscribe){ unsubscribe(); unsubscribe = null; }
    else if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){ window.KMSubscribe.stop(); }
    var token = getShopToken() || (KODE ? (localStorage.getItem('km_token_pelayan_' + KODE) || '') : '');
    if(token){ try{ fetch('/api/auth/logout', { method:'POST', headers:{'X-Shop-Token': token}, keepalive:true }).catch(function(){}); }catch(_){} }
    if(KODE){
      localStorage.removeItem('km_sesi_pelayan_' + KODE);
      localStorage.removeItem('staf_pelayan_' + KODE);
      localStorage.removeItem('km_token_pelayan_' + KODE);
      if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'pelayan');
    }
    localStorage.removeItem('km_pin'); localStorage.removeItem('km_sesi'); sessionStorage.clear();
  }catch(_){}
  location.href = 'masuk.html';
}
if(typeof window !== 'undefined'){
  window.logoutPelayan = logoutPelayan;
  window.terapkanVisibilitasPelayan = terapkanVisibilitasPelayan;
  window.terapkanModeLayanDiriPelayan = terapkanModeLayanDiriPelayan;
  window.renderPanggilPelayan = renderPanggilPelayan;
  window.tanganiPanggilPelayan = tanganiPanggilPelayan;
  window.syncModeDanVisibilitasPelayan = syncModeDanVisibilitasPelayan;
  window.bukaPindahMejaPelayan = bukaPindahMejaPelayan;
  window.tutupPindahMejaPelayan = tutupPindahMejaPelayan;
  window.konfirmasiPindahMejaPelayan = konfirmasiPindahMejaPelayan;
  window.bukaGabungMejaPelayan = bukaGabungMejaPelayan;
  window.tutupGabungMejaPelayan = tutupGabungMejaPelayan;
  window.konfirmasiGabungMejaPelayan = konfirmasiGabungMejaPelayan;
  window.pisahMejaGrupPelayan = pisahMejaGrupPelayan;
  window.bukaSplitBillPelayan = bukaSplitBillPelayan;
  window.tutupSplitBillPelayan = tutupSplitBillPelayan;
  window.hitungSplitPreviewPelayan = hitungSplitPreviewPelayan;
  window.prosesSplitBillPelayan = prosesSplitBillPelayan;
  window.__kmPageBusy = function(){
    if(_sedangKirim || _sedangSplitPelayan) return { busy: true, reason: 'sedang_kirim_order' };
    if(Array.isArray(keranjang) && keranjang.length > 0) return { busy: true, reason: 'keranjang_pelayan_berisi' };
    return { busy: false };
  };
}

