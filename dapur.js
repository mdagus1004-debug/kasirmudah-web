window.KM_PAGE_ROLE = 'dapur';
function getShopToken(){
  try{
    if(window.kmGetShopToken) return window.kmGetShopToken(KODE, 'dapur');
    return localStorage.getItem('km_token_dapur_' + KODE) || '';
  }catch(_){ return ''; }
}
async function apiPost(path, body, opts){
  opts = opts || {};
  if(window.kmApiPost) return await window.kmApiPost(path, body, { role: 'dapur', kode: KODE, ...opts });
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
let QR_DAPUR = _p.get('dapur') || '';
if(QR_LOCK){
  if(QR_DAPUR && KODE){ localStorage.setItem('km_dapur_' + KODE, QR_DAPUR); }
  else if(KODE){ QR_DAPUR = localStorage.getItem('km_dapur_' + KODE) || ''; }
}
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let dapurFilter = KODE ? (localStorage.getItem('km_dapur_filter_' + KODE) || '') : '';
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _loadedOnce = false;
let _prevBaruCount = -1;
function _bacaDismissedBatalDapur(){
  if(!KODE) return {};
  try{
    let raw = sessionStorage.getItem('km_dapur_dismissed_batal_' + KODE) || '';
    let obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  }catch(_){ return {}; }
}
function _simpanDismissedBatalDapur(){
  if(!KODE) return;
  try{
    sessionStorage.setItem('km_dapur_dismissed_batal_' + KODE, JSON.stringify(_dismissedBatalIds || {}));
  }catch(_){}
}
let _dismissedBatalIds = _bacaDismissedBatalDapur();
function _dapurViewKey(){ return 'km_dapur_view_' + (KODE || ''); }
function _bacaDapurView(){
  if(!KODE) return {};
  try{
    let raw = sessionStorage.getItem(_dapurViewKey()) || '';
    let obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  }catch(_){ return {}; }
}
function _tulisDapurView(patch){
  if(!KODE || _dapurRestoringView) return;
  try{
    let cur = _bacaDapurView();
    Object.keys(patch || {}).forEach(k => { cur[k] = patch[k]; });
    sessionStorage.setItem(_dapurViewKey(), JSON.stringify(cur));
  }catch(_){}
}
let _dapurRestoringView = false;
let _sembunyiBatalDapur = !!_bacaDapurView().hideBatal;
if(typeof window !== 'undefined'){
  window._bacaDapurView = _bacaDapurView;
  window._tulisDapurView = _tulisDapurView;
  window.setSembunyiBatalDapur = function(v){
    _sembunyiBatalDapur = !!v;
    _tulisDapurView({ hideBatal: _sembunyiBatalDapur });
    if(typeof renderDapur === 'function') renderDapur();
  };
}
let _snapshotAtDapur = 0;
let TAMPILKAN_PELAYAN_DAPUR = true;
let MODE_RESTORAN_DAPUR = 'tidak_layan_diri';

async function syncVisibilitasPelayanDapur(){
  if(!KODE) return;
  try{
    let [rTp, rMr] = await Promise.all([
      apiPost('/api/setting/get', { kode_warung: KODE, keyPrefix: 'tampilkan_pelayan' }).catch(() => null),
      apiPost('/api/setting/get', { kode_warung: KODE, keyPrefix: 'mode_restoran' }).catch(() => null),
    ]);
    if(rTp && rTp.ok){
      let tpVal = rTp.tampilkan_pelayan !== undefined ? rTp.tampilkan_pelayan : (rTp.data && rTp.data.tampilkan_pelayan);
      TAMPILKAN_PELAYAN_DAPUR = (tpVal !== false);
    }
    if(rMr && rMr.ok && rMr.data && typeof rMr.data === 'object'){
      let m = String(rMr.data.mode_restoran || '').trim().toLowerCase();
      MODE_RESTORAN_DAPUR = (m === 'layan_diri' || m === 'campuran') ? m : 'tidak_layan_diri';
    }
  }catch(_){}
}

function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}

async function cekLisensiDapur(){
  LISENSI = await window.cekLisensi(KODE);
  if(LISENSI && (LISENSI._offlineDisplayOnly || LISENSI._displayOnly)){
    let infoToko = esc(LISENSI.nama_warung || LISENSI.kode_warung || KODE) + ' (' + esc(LISENSI.tier || '-') + ')';
    document.body.innerHTML = lisensiHTML(TT('mode_offline_saja','Mode Offline (Tampilan Saja)'), TT('toko_label','Toko') + ': <b>' + infoToko + '</b><br>' + TT('mode_offline_dapur_desc','Sambungkan internet untuk verifikasi lisensi sebelum membuka dapur.'), '<button class="btn-primary" onclick="location.reload()" style="width:100%;padding:13px;border-radius:11px">' + TT('coba_lagi','Coba Lagi') + '</button>');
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
  dapurFilter = localStorage.getItem('km_dapur_filter_' + KODE) || '';
  _dismissedBatalIds = _bacaDismissedBatalDapur();
  _sembunyiBatalDapur = !!_bacaDapurView().hideBatal;
}

function bukaGateDapur(){
  localStorage.setItem('km_sesi_dapur_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'dapur');
  let gate = document.getElementById('pinGateDapur');
  let content = document.getElementById('dapurContent');
  if(gate) gate.classList.add('hidden');
  if(content) content.classList.remove('hidden');
}

function tutupGateDapur(){
  localStorage.removeItem('km_sesi_dapur_' + KODE);
  if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'dapur');
  let gate = document.getElementById('pinGateDapur');
  let content = document.getElementById('dapurContent');
  if(gate) gate.classList.remove('hidden');
  if(content) content.classList.add('hidden');
  if(unsubscribe){ unsubscribe(); unsubscribe = null; }
}

function kunciPinDapurKey(){ return 'pin_kunci_dapur_' + KODE; }
function gagalPinDapurKey(){ return 'pin_gagal_dapur_' + KODE; }
function cekKunciPinDapur(){
  try{
    let sampai = parseInt(localStorage.getItem(kunciPinDapurKey()) || '0', 10);
    if(sampai > Date.now()){
      let sisa = Math.ceil((sampai - Date.now()) / 1000);
      let el = document.getElementById('pinErrorDapur');
      if(el) el.innerText = TT('terkunci_coba_lagi','Terkunci. Coba lagi') + ' ' + sisa + ' ' + TT('detik','detik') + '.';
      let btn = document.getElementById('btnBukaDapur');
      if(btn) btn.disabled = true;
      setTimeout(cekKunciPinDapur, 1000);
      return true;
    }
    let btn2 = document.getElementById('btnBukaDapur');
    if(btn2) btn2.disabled = false;
    if(sampai) localStorage.removeItem(kunciPinDapurKey());
  }catch(e){}
  return false;
}

async function cekPinDapur(){
  if(cekKunciPinDapur()) return;
  let inp = document.getElementById('inputPinDapur');
  let pin = (inp ? inp.value : '').trim();
  let errEl = document.getElementById('pinErrorDapur');
  let btn = document.getElementById('btnBukaDapur');
  if(!/^\d{4}$/.test(pin)){
    if(errEl) errEl.innerText = TT('pin_wajib_4','PIN 4 angka!');
    return;
  }
  if(btn) btn.disabled = true;
  if(errEl) errEl.innerText = '';
  try{
    let res = await apiPost('/api/auth/login-pin', { kode_warung: KODE, pin: pin, peran: 'dapur' }, { noAuth: true, noClearOn401: true });
    if(res.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(KODE, res.settings);
    if(typeof window.tampilDapur === 'function') window.tampilDapur();
    if(res.token && window.kmSetShopToken) window.kmSetShopToken(KODE, 'dapur', res.token);
    else if(res.token) localStorage.setItem('km_token_dapur_' + KODE, res.token);
    localStorage.removeItem(gagalPinDapurKey());
    if(res.dapur && !dapurFilter){
      dapurFilter = res.dapur;
      localStorage.setItem('km_dapur_filter_' + KODE, dapurFilter);
    }
    if(inp) inp.value = '';
    bukaGateDapur();
    await syncSettingsDapur();
    await loadAll(renderDapur);
    startPush(renderDapur);
    setTimeout(syncOfflineDapur, 1500);
  }catch(e){
    if(e && e.status === 429){
      let sec = (e.data && e.data.retryAfterSec) || 60;
      localStorage.setItem(kunciPinDapurKey(), String(Date.now() + sec * 1000));
      cekKunciPinDapur();
    }else if(errEl){
      errEl.innerText = formatErrJaringanDapur(e, TT('pin_salah','PIN salah!'));
    }
    if(inp) inp.value = '';
  }finally{
    if(btn && !cekKunciPinDapur()) btn.disabled = false;
  }
}

function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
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

const API_PREFIX = { dapurs:'dapur', menus:'menu', mejas:'meja', stafs:'staf', orders:'order', logs:'log' };
async function getAll(c){
  let prefix = API_PREFIX[c] || c;
  let body = { kode_warung: KODE };
  if(c === 'orders') body.cutoffIso = new Date(Date.now() - 2 * 86400000).toISOString();
  let r = await apiPost('/api/' + prefix + '/list', body);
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
async function syncOfflineDapur(ev){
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
            await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: 'KONFLIK', detail: detail, oleh: 'DAPUR SYNC', dari: String(dari || ''), ke: String(ke || '') } });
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
  }, { respectBackoff: respectBackoff });
  if(n > 0) await loadAll(renderDapur);
}
window.addEventListener('km-sync', syncOfflineDapur);
window.addEventListener('km-offline-updated', function(){ try{ if(_loadedOnce) renderDapur(); }catch(_){} });

async function tulisLogDapur(aksi, detail, dari, ke){
  try{ await apiPost('/api/log/create', { kode_warung: KODE, rowId: makeRowId(), data: { aksi: aksi, detail: detail, oleh: 'DAPUR', dari: String(dari || ''), ke: String(ke || '') } }); }catch(e){}
}

function simpanRiwayatDapurMenu(menus){
  if(!KODE || !Array.isArray(menus) || !menus.length) return;
  try{
    let key = 'km_menu_dapur_hist_' + KODE;
    let map = JSON.parse(localStorage.getItem(key) || '{}') || {};
    menus.forEach(m => { if(m && m.n && (m.dapur_id || m.d)) map[m.n] = m.dapur_id || m.d; });
    localStorage.setItem(key, JSON.stringify(map));
  }catch(_){}
}
function bacaRiwayatDapurMenu(){
  if(!KODE) return {};
  try{ return JSON.parse(localStorage.getItem('km_menu_dapur_hist_' + KODE) || '{}') || {}; }catch(_){ return {}; }
}
function bersihkanCacheLokal(){
  Promise.resolve(window.bersihkanSemuaCache ? window.bersihkanSemuaCache(KODE) : false).then(() => {
    try{ localStorage.removeItem('km_cache_dapur_' + KODE); }catch(_){}
    loadAll(renderDapur);
  });
}

function mapOrderRowDapur(x){
  let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(x.items) : {};
  let id = x.$id || x.id || '';
  let created = x.$createdAt || x.created_at || x.created || '';
  let updatedAt = x.$updatedAt || x.updated_at || created || '';
  return { id: id, meja: x.meja, menu: x.menu, menu_id: x.menu_id || '', qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: created, updatedAt: updatedAt, harga: toAngka(x.harga), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', sebab: x.sebab || '', dibatalkan_oleh: x.dibatalkan_oleh || '', catatan: meta.c || '', varian: meta.v || '', tipe: meta.tip || 'dine', grup: meta.g || '', src: String(meta.src || '').trim(), slot: String(meta.slot || '').trim(), no_antrian: String(x.no_antrian || '').trim(), saluran: x.saluran || '', saluran_nama: x.saluran_nama || '', saluran_order_no: x.saluran_order_no || '' };
}
function mergePartialOrderDapur(existing, d){
  if(d.meja !== undefined && d.menu !== undefined) return mapOrderRowDapur(d);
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
  if(d.saluran !== undefined) next.saluran = d.saluran || '';
  if(d.saluran_nama !== undefined) next.saluran_nama = d.saluran_nama || '';
  if(d.saluran_order_no !== undefined) next.saluran_order_no = d.saluran_order_no || '';
  if(d.no_antrian !== undefined) next.no_antrian = String(d.no_antrian || '').trim();
  if(d.$updatedAt !== undefined || d.updated_at !== undefined) next.updatedAt = d.$updatedAt || d.updated_at || next.updatedAt;
  if(d.items !== undefined){
    let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(d.items) : {};
    next.catatan = meta.c || '';
    next.varian = meta.v || '';
    next.tipe = meta.tip || 'dine';
    next.grup = meta.g || '';
    next.src = String(meta.src || '').trim();
    next.slot = String(meta.slot || '').trim();
  }
  return next;
}
function cekBeepDapur(){
  let baruCount = db.orders.filter(x => x.status === 'baru').length;
  if(_loadedOnce && _prevBaruCount >= 0 && baruCount > _prevBaruCount && typeof window.playNotifBeep === 'function'){
    window.playNotifBeep(660);
  }
  _prevBaruCount = baruCount;
}
async function loadAll(cb, scope){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  let mode = (_loadedOnce && scope) ? scope : 'all';
  try{
    if(mode === 'all'){
      let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
      db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
      db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur, ditandai_habis: Number(x.ditandai_habis) === 1 }));
      db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
      db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '', dapur: x.dapur || '' }));
      db.orders = o.map(mapOrderRowDapur);
      simpanRiwayatDapurMenu(db.menus);
    }else{
      if(mode === 'menus' || mode === 'om'){
        let m = await getAll('menus');
        db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), dapur_id: String(x.dapur_id || ''), d: x.dapur, ditandai_habis: Number(x.ditandai_habis) === 1 }));
        simpanRiwayatDapurMenu(db.menus);
      }
      if(mode === 'orders' || mode === 'om'){
        let o = await getAll('orders');
        db.orders = o.map(mapOrderRowDapur);
      }
    }
    if((mode === 'all' || mode === 'menus' || mode === 'om') && typeof window.syncMenuVarianDariServer === 'function'){
      try{ await window.syncMenuVarianDariServer(KODE); }catch(_){}
    }
    cekBeepDapur();
    _loadedOnce = true;
    _snapshotAtDapur = Date.now();
    // ATURAN AUDIT: Dapur TIDAK BOLEH pakai cache pesanan (selalu hapus sisa cache dapur)
    try{ localStorage.removeItem('km_cache_dapur_' + KODE); }catch(_){}
    let skEl = document.getElementById('statusKonek');
    if(skEl) skEl.innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    let luEl = document.getElementById('lastUpdate');
    if(luEl) luEl.innerText = TT('data_per','Data per') + ' ' + (window.formatWaktuSnapshot ? window.formatWaktuSnapshot(_snapshotAtDapur, tzWarung()) : new Date(_snapshotAtDapur).toLocaleTimeString(typeof window.getLocaleTanggalBahasa === 'function' ? window.getLocaleTanggalBahasa() : 'ms-MY', { timeZone: tzWarung() }));
    if(cb) cb();
  }catch(e){
    if(e && e.status === 401){
      tutupGateDapur();
      cekKunciPinDapur();
      return;
    }
    // Dapur dilarang membaca pesanan dari cache saat offline/error
    db.orders = [];
    let skEl = document.getElementById('statusKonek');
    if(skEl) skEl.innerHTML = '<span class="dot"></span> ' + esc(formatErrJaringanDapur(e, TT('gagal_muat_server','Offline / Gagal muat pesanan server')));
    if(cb) cb();
  }finally{
    _loading = false;
    if(_pendingCb){ let next = _pendingCb; _pendingCb = null; await loadAll(next); }
  }
}

let _dirtyOrderRenderDapur = false;
function handlerDapur(ev, requestSync, meta, onRender){
  if(!ev || !ev.type) return;
  let renderFn = typeof onRender === 'function' ? onRender : renderDapur;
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
      db.orders[idx] = mergePartialOrderDapur(db.orders[idx], item);
      _dirtyOrderRenderDapur = true;
      return true;
    } else if(item.meja !== undefined && item.menu !== undefined){
      db.orders.push(mapOrderRowDapur(item));
      _dirtyOrderRenderDapur = true;
      return true;
    }
    return false;
  };
  if(ev.type === 'order_created'){
    if(!oid || d.meja === undefined || d.menu === undefined){ doSync('om'); return; }
    if(!db.orders.some(o => o.id === oid)){
      db.orders.push(mapOrderRowDapur(d));
    }
    _dirtyOrderRenderDapur = true;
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
      _dirtyOrderRenderDapur = true;
    }
  } else if(ev.type === 'menu_batch_updated'){
    if(!applyMenuPatchListDapur(d.menus)){ doSync('menus'); return; }
  } else if(ev.type === 'menu_updated'){
    if(!applyMenuPatchListDapur(d && (d.id || d.$id) ? [d] : [])){ doSync('menus'); return; }
  } else if(ev.type === 'menu_created' || ev.type === 'menu_deleted'){
    doSync('menus');
  } else if(/^(meja|staf|dapur)_/.test(ev.type) || ev.type === 'setting_changed' || ev.type === 'pengaturan_changed'){
    if(ev.type === 'setting_changed'){
      let kp = d && typeof d.keyPrefix === 'string' ? d.keyPrefix : '';
      if(!kp || kp === 'mata_uang' || kp === 'tz' || kp === 'negara' || kp === 'pajak' || kp === 'tampilkan_pelayan' || kp === 'mode_restoran' || kp === 'kiosk_config' || kp === 'menu_qr_config') syncPengaturanLiveDapur(renderFn);
    }
    doSync('all');
  }
  if((!meta || meta.isLast) && _dirtyOrderRenderDapur){
    _dirtyOrderRenderDapur = false;
    cekBeepDapur();
    renderFn();
  }
}
let _syncSettingDapurPromise = null;
function syncPengaturanLiveDapur(renderFn){
  if(_syncSettingDapurPromise) return _syncSettingDapurPromise;
  _syncSettingDapurPromise = (async () => {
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
      if(typeof syncVisibilitasPelayanDapur === 'function'){
        tasks.push(syncVisibilitasPelayanDapur());
      }
      if(tasks.length) await Promise.all(tasks);
      let resB = null;
      if(negRes && negRes.ok && negRes.negara && typeof window !== 'undefined' && typeof window.syncBahasaDariNegara === 'function'){
        resB = await window.syncBahasaDariNegara(KODE, negRes.negara);
      }
      if(typeof window !== 'undefined' && typeof window.tampilDapur === 'function'){
        window.tampilDapur();
      }
      if(resB && resB.changed && typeof window !== 'undefined' && typeof window.terjemahDapur === 'function'){
        window.terjemahDapur();
      }
      if(typeof renderFn === 'function') renderFn();
    }catch(_){}
    finally{
      _syncSettingDapurPromise = null;
    }
  })();
  return _syncSettingDapurPromise;
}
function applyMenuPatchListDapur(list){
  if(!Array.isArray(list) || !list.length) return false;
  for(let i = 0; i < list.length; i++){
    let x = list[i];
    let mid = x && (x.id || x.$id);
    if(!mid || x.nama === undefined) return false;
  }
  for(let i = 0; i < list.length; i++){
    let x = list[i];
    let mid = x.id || x.$id;
    let idx = db.menus.findIndex(m => m.id === mid);
    let prev = idx >= 0 ? db.menus[idx] : null;
    let mapped = {
      id: mid,
      n: x.nama,
      h: prev ? prev.h : toAngka(x.harga),
      modal: prev ? prev.modal : toAngka(x.modal),
      dapur_id: x.dapur_id !== undefined ? String(x.dapur_id || '') : (prev ? (prev.dapur_id || '') : ''),
      d: x.dapur !== undefined ? x.dapur : (prev ? prev.d : ''),
      ditandai_habis: Number(x.ditandai_habis) === 1
    };
    if(idx >= 0) db.menus[idx] = mapped;
    else db.menus.push(mapped);
  }
  if(typeof simpanRiwayatDapurMenu === 'function') simpanRiwayatDapurMenu(db.menus);
  _dirtyOrderRenderDapur = true;
  return true;
}
function startPush(cb){
  if(unsubscribe) unsubscribe();
  const onRender = typeof cb === 'function' ? cb : renderDapur;
  _dirtyOrderRenderDapur = false;
  if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.start === 'function'){
    window.KMSubscribe.start({
      kode: KODE,
      role: 'dapur',
      token: getShopToken,
      sync: (scope) => loadAll(onRender, scope || 'om'),
      applyEvent: (ev, requestSync, meta) => handlerDapur(ev, requestSync, meta, onRender),
      statusEl: 'statusRealtime'
    });
    unsubscribe = () => {
      _dirtyOrderRenderDapur = false;
      if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){
        window.KMSubscribe.stop();
      }
    };
  } else {
    unsubscribe = () => { _dirtyOrderRenderDapur = false; };
  }
}

function tutupBatalDapur(id){
  if(!id) return;
  _dismissedBatalIds[id] = true;
  _simpanDismissedBatalDapur();
  renderDapur();
}

function renderDapur(){
  if(QR_LOCK && QR_DAPUR){
    document.getElementById('judulDapur').innerText = QR_DAPUR;
    document.getElementById('listDapurBtn').innerHTML = '';
    let li = document.getElementById('lockInfo');
    li.style.display = 'block';
    li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + QR_DAPUR + ' • ' + KODE;
    let found = db.dapurs.find(d => d.nama === QR_DAPUR);
    if(found){ filterDapur(found.id); }
    else if(_loadedOnce){ document.getElementById('orderDapur').innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_dapur_qr_tidak_ketemu', 'Dapur "{nama}" tidak ditemukan. Minta Pemilik cek nama dapur atau cetak ulang QR.').replace('{nama}', QR_DAPUR)) + '</div>'; }
    else { document.getElementById('orderDapur').innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('menunggu_data_dapur','Menunggu data dapur...')) + '</div>'; }
    return;
  }
  document.getElementById('judulDapur').innerText = TT('pilih_dapurmu','Pilih Dapurmu');
  document.getElementById('listDapurBtn').innerHTML = db.dapurs.length ? db.dapurs.map(d => {
    let act = (dapurFilter === d.id || dapurFilter === d.nama);
    return `<button class="btn-ghost ${act ? 'is-active' : ''}" onclick="filterDapur('${d.id}')">${esc(d.nama)}</button>`;
  }).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada','Belum ada') + ' ' + TT('dapur','stasiun dapur')) + '.</div>';
  if(dapurFilter){
    if(db.dapurs.some(d => d.id === dapurFilter || d.nama === dapurFilter)){ filterDapur(dapurFilter); }
    else {
      dapurFilter = '';
      localStorage.removeItem('km_dapur_filter_' + KODE);
      document.getElementById('orderDapur').innerHTML = buildDapurOfflineBarHtml() + buildDapurEmptyStationHtml();
      renderMenuDapur(null);
    }
  }else if(db.dapurs.length === 1){
    filterDapur(db.dapurs[0].id);
  }else{
    let odEl = document.getElementById('orderDapur');
    if(odEl) odEl.innerHTML = buildDapurOfflineBarHtml() + buildDapurEmptyStationHtml();
    renderMenuDapur(null);
  }
}

function buildDapurEmptyStationHtml(){
  if(!db.dapurs.length){
    return `<div class="kds-empty-box riwayat-lipat-kosong"><b>${esc(TT('belum_ada','Belum ada'))} ${esc(TT('dapur','stasiun dapur'))}</b><p class="muted" style="margin:4px 0 0">${esc(TT('dapur_kosong_hint','Minta Pemilik menambahkan stasiun dapur di Pengaturan terlebih dahulu.'))}</p></div>`;
  }
  return `<div class="kds-empty-box riwayat-lipat-kosong"><b>${esc(TT('pilih_dapurmu','Pilih stasiun dapur'))}</b><p class="muted" style="margin:4px 0 0">${esc(TT('dapur_pilih_hint','Ketuk salah satu stasiun dapur di atas untuk melihat daftar pesanan.'))}</p></div>`;
}

function buildDapurOfflineBarHtml(){
  let qItems = typeof window.getOfflineQueue === 'function'
    ? window.getOfflineQueue(KODE).filter(it => it && it.order && (it.order._type === 'upd' || it.order._type === 'del'))
    : [];
  let maxRetries = window.MAX_OFFLINE_RETRIES || 5;
  let statusMap = typeof window.getStatusOrderMap === 'function' ? window.getStatusOrderMap(KODE) : {};
  let qIds = {};
  let gagalCount = 0;
  qItems.forEach(it => {
    let oid = it.rowId || (it.order && (it.order._rowId || it.order.id)) || '';
    if(oid) qIds[oid] = true;
    if((Number(it.retries) || 0) >= maxRetries) gagalCount++;
  });
  let statusGagalExtra = 0;
  Object.keys(statusMap).forEach(rid => {
    if(statusMap[rid] && statusMap[rid].status === 'gagal' && !qIds[rid]){
      statusGagalExtra++;
      gagalCount++;
    }
  });
  let pendingTotal = qItems.length + statusGagalExtra;
  if(pendingTotal <= 0 && gagalCount <= 0) return '';
  return `<div class="offline-dapur-indikator" style="padding:8px 12px;margin-bottom:8px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:12.5px;font-weight:600">${pendingTotal} perubahan offline menunggu koneksi (${gagalCount} gagal)</div>`;
}

function formatKdsElapsed(created){
  try{
    let diffMs = Math.max(0, Date.now() - new Date(created).getTime());
    let mins = Math.floor(diffMs / 60000);
    if(mins < 1) return { text: '<1m', urgent: false };
    return { text: mins + 'm', urgent: mins >= 10 };
  }catch(e){ return { text: '-', urgent: false }; }
}

function filterDapur(id){
  if(QR_LOCK && QR_DAPUR){ let lockObj = db.dapurs.find(d => d.nama === QR_DAPUR); if(lockObj) id = lockObj.id; else return; }
  let dapurObj = db.dapurs.find(d => d.id === id) || db.dapurs.find(d => d.nama === id);
  if(!dapurObj){ dapurFilter = ''; localStorage.removeItem('km_dapur_filter_' + KODE); document.getElementById('orderDapur').innerHTML = buildDapurOfflineBarHtml() + buildDapurEmptyStationHtml(); return; }
  dapurFilter = dapurObj.id;
  localStorage.setItem('km_dapur_filter_' + KODE, dapurFilter);
  if(!QR_LOCK && db.dapurs.length){
    document.getElementById('listDapurBtn').innerHTML = db.dapurs.map(d => `<button class="btn-ghost ${d.id === dapurFilter ? 'is-active' : ''}" onclick="filterDapur('${d.id}')">${esc(d.nama)}</button>`).join('');
  }
  let histMap = bacaRiwayatDapurMenu();
  let menuAktifByName = {};
  db.menus.forEach(m => { menuAktifByName[m.n] = { dapur_id: String(m.dapur_id || ''), d: m.d || '' }; });
  let firstDapurId = db.dapurs[0] ? db.dapurs[0].id : dapurObj.id;
  let firstDapurNama = db.dapurs[0] ? db.dapurs[0].nama : dapurObj.nama;
  let belongsToStation = (menuName) => {
    if(Object.prototype.hasOwnProperty.call(menuAktifByName, menuName)){
      let info = menuAktifByName[menuName];
      if(info.dapur_id) return info.dapur_id === dapurObj.id;
      return info.d === dapurObj.nama;
    }
    // Menu sudah dihapus dari master menus: tetap tampilkan order aktif/batal di dapur riwayatnya (atau dapur utama)
    if(histMap[menuName]) return histMap[menuName] === dapurObj.id || histMap[menuName] === dapurObj.nama;
    return dapurObj.id === firstDapurId || dapurObj.nama === firstDapurNama;
  };
  let cutoffBatalMs = Date.now() - 12 * 3600 * 1000;
  let activeOrders = db.orders.filter(o => belongsToStation(o.menu) && (o.status === 'baru' || o.status === 'masak')).sort((a, b) => new Date(a.created) - new Date(b.created));
  let batalOrders = db.orders.filter(o => {
    if(_sembunyiBatalDapur) return false;
    if(o.status !== 'batal' || _dismissedBatalIds[o.id]) return false;
    if(!belongsToStation(o.menu)) return false;
    let ts = Date.parse(o.updatedAt || o.created || '');
    return !ts || ts >= cutoffBatalMs;
  }).sort((a, b) => new Date(b.updatedAt || b.created) - new Date(a.updatedAt || a.created)).slice(0, 12);
  let orders = activeOrders.concat(batalOrders);
  let hematMode = typeof window.isHematWritesAktif === 'function' ? window.isHematWritesAktif(KODE) : true;
  document.getElementById('orderDapur').innerHTML = buildDapurOfflineBarHtml() + `<div class="kds-summary"><span>${TT('dapur','Dapur')}: <b>${esc(dapurObj.nama)}</b></span><b class="num">${activeOrders.length} ${TT('aktif_label','aktif')}${batalOrders.length ? ' · <span class="text-danger">' + batalOrders.length + ' ' + TT('batal_label','batal') + '</span>' : ''}</b></div>` + (orders.length ? `<div class="kds-grid">` + orders.map(o => {
    let elp = formatKdsElapsed(o.created);
    let isMasak = o.status === 'masak';
    let isBatal = o.status === 'batal';
    let deletedNotice = !Object.prototype.hasOwnProperty.call(menuAktifByName, o.menu) ? ` <span class="tag">${esc(TT('dapur_menu_dihapus','Menu dihapus'))}</span>` : '';
    let actionHtml = isBatal
      ? `<button class="btn-ghost" onclick="tutupBatalDapur('${o.id}')">${TT('tutup','Tutup')}</button>`
      : `${(!hematMode && o.status === 'baru') ? `<button class="btn-orange" onclick="mulaiMasakDapur('${o.id}')">${TT('masak','Masak')}</button>` : ''}<button class="btn-primary" onclick="selesaiDapur('${o.id}')">${TT('masak_selesai','Masak Selesai')}</button><button class="btn-danger" style="flex:0 0 auto" onclick="batalDapur('${o.id}')">${TT('batal','Batal')}</button>`;
    let saluranBannerHtml = o.saluran
      ? `<div style="background:#111827;color:#fff;padding:8px 10px;border-radius:8px;margin-bottom:8px;text-align:center;letter-spacing:.3px"><div style="font-size:10px;font-weight:700;opacity:.85">${esc(TT('sal_dapur_badge', 'ORDER SALURAN'))}</div><div style="font-size:18px;font-weight:900;line-height:1.2">${esc((o.saluran_nama || o.saluran).toUpperCase())}</div>${o.saluran_order_no ? `<div style="font-size:20px;font-weight:900;color:#fde047;margin-top:2px">#${esc(o.saluran_order_no)}</div>` : ''}</div>`
      : '';
    let isKioskOrder = o.src === 'kiosk' && !!o.slot;
    let isKioskWithMeja = isKioskOrder && String(o.meja || '').trim().toLowerCase() !== String(o.slot || '').trim().toLowerCase();
    let tableDisplayText = isKioskOrder
      ? (isKioskWithMeja ? (o.meja + ' - ' + o.slot) : (o.meja + ' - ' + (o.tipe === 'takeaway' ? TT('takeaway','Bungkus') : TT('dine_in','Makan di Sini'))))
      : o.meja;
    let sembunyiPelayanTiket = (TAMPILKAN_PELAYAN_DAPUR === false || MODE_RESTORAN_DAPUR === 'layan_diri');
    let pelayanMetaHtml = sembunyiPelayanTiket ? '' : `${TT('pelayan','Pelayan')}: ${esc(o.pelayan || '-')} · `;
    let menuIdTicket = o.menu_id || ((db.menus.find(mm => mm.n === o.menu) || {}).id || '');
    let varsListTicket = (menuIdTicket && typeof window.getMenuVarianList === 'function') ? window.getMenuVarianList(menuIdTicket, KODE) : [];
    let _normVKey = function(s){
      return typeof window.normNamaVarian === 'function' ? window.normNamaVarian(s) : String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    };
    let fmtUangDapur = function(n){
      let num = Number(n) || 0;
      try{ if(typeof window.formatUang === 'function') return window.formatUang(num, KODE); }catch(_){}
      try{ if(typeof FM === 'function') return FM(num); }catch(_){}
      return String(num);
    };
    let varianBadgesHtml = '';
    if(o.varian){
      let vParts = String(o.varian).split(',').map(s => s.trim()).filter(Boolean);
      varianBadgesHtml = `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:5px">` + vParts.map(vn => {
        let matchedV = varsListTicket.find(vv => _normVKey(vv.nama) === _normVKey(vn));
        let priceTxt = (matchedV && Number(matchedV.tambah) > 0) ? (' +' + fmtUangDapur(matchedV.tambah)) : '';
        return `<span class="tag varian kds-varian-badge" style="background:#facc15;color:#111827;border:1.5px solid #ca8a04;font-weight:800;font-size:13px;padding:3px 9px;border-radius:8px;letter-spacing:.1px">${esc(vn + priceTxt)}</span>`;
      }).join('') + `</div>`;
    }
    let catatanWarnMatches = (o.catatan && typeof window.cariVarianDiCatatan === 'function')
      ? window.cariVarianDiCatatan(o.catatan, varsListTicket, o.varian || '')
      : [];
    let catatanHtml = '';
    if(o.catatan){
      if(catatanWarnMatches.length){
        catatanHtml = `<div class="note-badge kds-note-warn" style="margin-top:6px;display:block;font-size:12px;background:#fef3c7;color:#78350f;border:1.5px solid #f59e0b;border-radius:8px;padding:5px 8px"><div><b style="color:#b45309">!</b> ${esc(TT('catatan_lbl','Catatan'))}: ${esc(o.catatan)}</div><div style="font-weight:800;color:#92400e;margin-top:2px">! ${esc(TT('dapur_cek_varian_belum_centang','Cek, varian berbayar belum dicentang'))}</div></div>`;
      }else{
        catatanHtml = `<div class="note-badge kds-note-plain" style="margin-top:6px;display:block;font-size:12px;color:var(--muted,#4b5563)">${esc(TT('catatan_lbl','Catatan'))}: ${esc(o.catatan)}</div>`;
      }
    }
    return `<div class="kds-ticket ${isBatal ? 'is-batal' : (isMasak ? 'is-masak' : '')}"><div>${saluranBannerHtml}<div class="kds-ticket-head"><div><div class="kds-table">${o.no_antrian ? `<span class="tag" style="background:#0f172a;color:#fff;font-family:var(--font-mono);font-weight:800;margin-right:6px">${esc(o.no_antrian)}</span>` : ''}${esc(tableDisplayText)}${o.tipe === 'takeaway' ? ` <span class="tag takeaway">🥡 ${TT('takeaway','Bungkus')}</span>` : ''}</div><small class="muted">${pelayanMetaHtml}<span class="tag ${isBatal ? 'batal' : (isMasak ? 'masak' : '')}">${isBatal ? esc(TT('batal_upper','BATAL')) : esc(o.status)}</span>${deletedNotice}</small></div><span class="kds-timer ${elp.urgent && !isBatal ? 'urgent' : ''}">⏱ ${elp.text}</span></div><div style="margin-top:10px"><div class="kds-dish">${esc(o.menu)}<span class="kds-qty">x${o.qty}</span></div>${varianBadgesHtml}${catatanHtml}</div></div><div class="kds-actions">${actionHtml}</div></div>`;
  }).join('') + `</div>` : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_dapur_antrean_tenang', 'Semua beres! Tidak ada pesanan yang menunggu dimasak saat ini.')) + '</div>');
  renderMenuDapur(dapurObj);
}

let _lastDapurObjMenu = null;
function renderMenuDapurCari(){
  renderMenuDapur(_lastDapurObjMenu);
}
function renderMenuDapur(dapurObj){
  _lastDapurObjMenu = dapurObj || null;
  let el = document.getElementById('listMenuDapur');
  if(!el) return;
  if(!dapurObj){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_menu_dapur_pilih_hint', 'Pilih stasiun dapur di atas untuk melihat daftar menu.')) + '</div>';
    return;
  }
  let q = String((document.getElementById('cariMenuDapur') && document.getElementById('cariMenuDapur').value) || '').trim().toLowerCase();
  _tulisDapurView({ cariMenu: q });
  let stationMenus = db.menus.filter(m => m.d === dapurObj.nama && (!q || String(m.n || '').toLowerCase().includes(q)));
  if(!stationMenus.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(q ? TT('menu_tidak_ketemu', 'Menu tidak ditemukan.') : TT('kosong_menu_dapur_stasiun', 'Belum ada menu untuk stasiun dapur ini.')) + '</div>';
    return;
  }
  el.innerHTML = stationMenus.map(m => {
    let habis = !!m.ditandai_habis;
    let badge = habis ? ` <span class="tag batal" style="font-size:11px">${esc(TT('menu_ditandai_habis','Ditandai habis'))}</span>` : '';
    let btnCls = habis ? 'btn-primary' : 'btn-danger';
    let btnTxt = habis ? TT('buka_lagi','Buka lagi') : TT('tandai_habis','Tandai habis');
    return `<div class="item" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>${esc(m.n)}</b>${badge}</div><button type="button" class="${btnCls}" style="min-height:36px;padding:6px 12px;font-size:12.5px;flex-shrink:0" onclick="toggleMenuHabisDapur('${esc(m.id)}',${habis ? 'false' : 'true'},this)">${esc(btnTxt)}</button></div>`;
  }).join('');
}

let _dapurToastTimer = null;
function tampilFeedbackDapur(tipe, pesan){
  try{
    if(typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
    let el = document.getElementById('kmToastDapur');
    if(!el){
      el = document.createElement('div');
      el.id = 'kmToastDapur';
      el.onclick = function(){ el.style.display = 'none'; };
      document.body.appendChild(el);
    }
    if(_dapurToastTimer){ clearTimeout(_dapurToastTimer); _dapurToastTimer = null; }
    let ikon = tipe === 'error' ? '❌ ' : (tipe === 'success' ? '✅ ' : 'ℹ️ ');
    el.className = 'km-toast' + (tipe === 'error' ? ' is-error' : (tipe === 'success' ? ' is-success' : ''));
    el.setAttribute('role', tipe === 'error' ? 'alert' : 'status');
    el.setAttribute('aria-live', tipe === 'error' ? 'assertive' : 'polite');
    el.textContent = ikon + String(pesan || '');
    el.style.display = 'block';
    _dapurToastTimer = setTimeout(() => { if(el) el.style.display = 'none'; }, tipe === 'error' ? 6000 : 4000);
  }catch(_){}
}
function formatErrJaringanDapur(e, fallback){
  let msg = String((e && e.data && e.data.error) || (e && e.message) || '').trim();
  let isNet = !navigator.onLine || /failed to fetch|networkerror|load failed|timeout|abort|http 5\d\d/i.test(msg) || (e && Number(e.status) >= 500);
  if(isNet || (!msg && !fallback)){
    return TT('err_jaringan_aman', 'Gagal tersimpan karena gangguan jaringan atau server. Data Anda tetap aman, silakan coba lagi.');
  }
  return msg || fallback || TT('gagal', 'Gagal');
}
async function toggleMenuHabisDapur(menuId, habis, btnEl){
  if(!menuId) return;
  if(btnEl){ btnEl.disabled = true; }
  try{
    await apiPost('/api/menu/habis', { kode_warung: KODE, menu_id: menuId, habis: !!habis });
    await loadAll(renderDapur, 'menus');
    tampilFeedbackDapur('success', habis ? TT('menu_ditandai_habis', 'Ditandai habis') : TT('buka_lagi', 'Buka lagi'));
  }catch(e){
    tampilFeedbackDapur('error', formatErrJaringanDapur(e, TT('gagal', 'Gagal')));
  }finally{
    if(btnEl){ btnEl.disabled = false; }
  }
}

let _bahanDapurList = [];
async function bukaModalKurangBahanDapur(){
  let modal = document.getElementById('modalKurangBahanDapur');
  let sel = document.getElementById('selKurangBahanDapur');
  let errEl = document.getElementById('kurangBahanDapurErr');
  let jInp = document.getElementById('inKurangBahanDapurJumlah');
  let cInp = document.getElementById('inKurangBahanDapurCatatan');
  let aSel = document.getElementById('selKurangBahanDapurAlasan');
  if(errEl) errEl.textContent = '';
  if(jInp) jInp.value = '';
  if(cInp) cInp.value = '';
  if(aSel) aSel.value = 'rusak';
  if(sel) sel.innerHTML = '<option value="">' + esc(TT('loading','Memuat...')) + '</option>';
  if(modal) modal.classList.add('open');
  _tulisDapurView({ modal: 'kurangBahan' });
  try{
    let r = await apiPost('/api/bahan/list', { kode_warung: KODE });
    _bahanDapurList = Array.isArray(r && r.rows) ? r.rows : [];
    if(sel){
      if(!_bahanDapurList.length){
        sel.innerHTML = '<option value="">' + esc(TT('belum_ada_bahan','Belum ada bahan')) + '</option>';
      }else{
        sel.innerHTML = _bahanDapurList.map(b => '<option value="' + esc(b.id) + '">' + esc(b.nama) + (b.satuan ? ' (' + esc(b.satuan) + ')' : '') + '</option>').join('');
      }
    }
  }catch(e){
    if(errEl) errEl.textContent = formatErrJaringanDapur(e, TT('gagal','Gagal'));
    if(sel) sel.innerHTML = '';
  }
}
function tutupModalKurangBahanDapur(){
  let modal = document.getElementById('modalKurangBahanDapur');
  if(modal) modal.classList.remove('open');
  _tulisDapurView({ modal: '' });
}
async function simpanKurangBahanDapur(btnEl){
  let errEl = document.getElementById('kurangBahanDapurErr');
  if(errEl) errEl.textContent = '';
  let bahanId = (document.getElementById('selKurangBahanDapur') || {}).value || '';
  if(!bahanId){ if(errEl) errEl.textContent = TT('belum_ada_bahan','Belum ada bahan'); return; }
  let rawJ = ((document.getElementById('inKurangBahanDapurJumlah') || {}).value || '').trim();
  let jNum = Number(rawJ);
  if(!rawJ || !Number.isFinite(jNum) || jNum <= 0){
    if(errEl) errEl.textContent = TT('kurang_bahan_wajib_pos','Jumlah kurang bahan harus lebih dari 0.');
    let jInpEl = document.getElementById('inKurangBahanDapurJumlah');
    if(jInpEl && typeof jInpEl.focus === 'function') jInpEl.focus();
    return;
  }
  let alasan = (document.getElementById('selKurangBahanDapurAlasan') || {}).value || 'rusak';
  let catatan = ((document.getElementById('inKurangBahanDapurCatatan') || {}).value || '').trim();
  if(btnEl) btnEl.disabled = true;
  try{
    await apiPost('/api/bahan/kurang', {
      kode_warung: KODE,
      bahan_id: bahanId,
      jumlah: jNum,
      alasan,
      catatan,
    });
    tutupModalKurangBahanDapur();
    tampilFeedbackDapur('success', TT('kurang_bahan_berhasil','Pengurangan bahan berhasil dicatat.'));
    await loadAll(renderDapur, 'menus');
  }catch(e){
    if(errEl) errEl.textContent = formatErrJaringanDapur(e, TT('gagal','Gagal'));
  }finally{
    if(btnEl) btnEl.disabled = false;
  }
}

async function mulaiMasakDapur(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status !== 'baru') return;
  try{
    await updDocAman('orders', id, { status: 'masak' });
  }catch(e){
    tampilFeedbackDapur('error', formatErrJaringanDapur(e, TT('gagal','Gagal memperbarui status pesanan.')));
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderDapur).catch(() => {});
    return;
  }
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'masak' } : x); renderDapur(); } else { await loadAll(renderDapur, 'orders'); }
}

async function selesaiDapur(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'siap' || o.status === 'antar' || o.status === 'selesai' || o.status === 'batal') return;
  try{
    await updDocAman('orders', id, { status: 'siap' });
  }catch(e){
    tampilFeedbackDapur('error', formatErrJaringanDapur(e, TT('gagal','Gagal memperbarui status pesanan.')));
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderDapur, 'orders').catch(() => {});
    return;
  }
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'siap' } : x); renderDapur(); } else { await loadAll(renderDapur, 'orders'); }
}

async function batalDapur(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'selesai' || o.status === 'batal') return;
  let sebab = typeof window.pilihAlasanBatal === 'function'
    ? await window.pilihAlasanBatal({ judul: TT('alasan_batal_dapur', 'Alasan Batal Dapur'), deskripsi: o.meja + ' - ' + o.menu + ' x' + o.qty })
    : '';
  if(!sebab) return;
  try{
    await updDocAman('orders', id, { status: 'batal', sebab: sebab });
  }catch(e){
    tampilFeedbackDapur('error', formatErrJaringanDapur(e, TT('gagal','Gagal membatalkan pesanan.')));
    if(e && e.status === 409 && navigator.onLine) await loadAll(renderDapur).catch(() => {});
    return;
  }
  if(navigator.onLine) await tulisLogDapur('BATAL_DAPUR', o.meja + ' - ' + o.menu + ' x' + o.qty + ' (' + sebab + ')', o.status, 'batal');
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'batal', sebab: sebab } : x); renderDapur(); } else { await loadAll(renderDapur); }
}

async function syncSettingsDapur(){
  let negRes = null;
  if(typeof window.syncNegaraDariServer === 'function'){
    negRes = await window.syncNegaraDariServer(KODE);
  }
  if(typeof window.syncBahasaDariNegara === 'function'){
    const resB = await window.syncBahasaDariNegara(KODE, negRes && negRes.ok ? negRes.negara : undefined);
    if(resB && resB.changed){
      if(typeof window.tampilDapur === 'function') window.tampilDapur();
      if(typeof window.terjemahDapur === 'function') window.terjemahDapur();
    }
  }
  if(typeof window.syncMataUangDariServer === 'function'){
    await window.syncMataUangDariServer(KODE);
    if(typeof window.tampilDapur === 'function') window.tampilDapur();
  }
  if(typeof window.syncTimezoneDariServer === 'function'){
    await window.syncTimezoneDariServer(KODE);
  }
  if(typeof window.syncPajakDariServer === 'function'){
    await window.syncPajakDariServer(KODE);
  }
  if(typeof window.syncHematWritesDariServer === 'function'){
    await window.syncHematWritesDariServer(KODE);
  }
  await syncVisibilitasPelayanDapur();
}

if(!KODE){ location.href = 'masuk.html'; }
else {
  cekLisensiDapur().then(async () => {
    if(getShopToken() && localStorage.getItem('km_sesi_dapur_' + KODE) === '1'){
      await syncSettingsDapur();
      bukaGateDapur();
      let _dv = _bacaDapurView();
      _dapurRestoringView = true;
      let _cariDapurEl = document.getElementById('cariMenuDapur');
      if(_cariDapurEl && _dv.cariMenu) _cariDapurEl.value = String(_dv.cariMenu);
      _sembunyiBatalDapur = !!_dv.hideBatal;
      await loadAll(renderDapur);
      if(_dv.sheet === 'menu' && typeof window.bukaMenuDapurSheet === 'function') window.bukaMenuDapurSheet();
      else if(_dv.sheet === 'bahasa' && typeof window.bukaBahasaDapurSheet === 'function') window.bukaBahasaDapurSheet();
      if(_dv.modal === 'kurangBahan') await bukaModalKurangBahanDapur().catch(() => {});
      _dapurRestoringView = false;
      if(typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !window._dapurScrollListenerAttached){
        window._dapurScrollListenerAttached = true;
        let _dapurScrollTimer = null;
        window.addEventListener('scroll', function(){
          if(_dapurRestoringView) return;
          if(_dapurScrollTimer) clearTimeout(_dapurScrollTimer);
          _dapurScrollTimer = setTimeout(function(){
            _tulisDapurView({ scrollY: Math.max(0, Math.round(window.scrollY || 0)) });
          }, 150);
        }, { passive: true });
      }
      if(_dv.scrollY && Number(_dv.scrollY) > 0 && typeof window.scrollTo === 'function'){
        setTimeout(function(){ try{ window.scrollTo(0, Number(_dv.scrollY)); }catch(_){} }, 80);
      }
      startPush(renderDapur);
      setTimeout(syncOfflineDapur, 2000);
    }else{
      localStorage.removeItem('km_sesi_dapur_' + KODE);
      cekKunciPinDapur();
    }
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = esc(formatErrJaringanDapur(e, TT('gagal_cek_lisensi','Gagal cek lisensi'))) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}

function logoutDapur(){
  try{
    if(unsubscribe){ unsubscribe(); unsubscribe = null; }
    else if(typeof window !== 'undefined' && window.KMSubscribe && typeof window.KMSubscribe.stop === 'function'){ window.KMSubscribe.stop(); }
    var token = getShopToken() || (KODE ? (localStorage.getItem('km_token_dapur_' + KODE) || '') : '');
    if(token){ try{ fetch('/api/auth/logout', { method:'POST', headers:{'X-Shop-Token': token}, keepalive:true }).catch(function(){}); }catch(_){} }
    if(KODE){
      localStorage.removeItem('km_sesi_dapur_' + KODE);
      localStorage.removeItem('km_dapur_filter_' + KODE);
      localStorage.removeItem('km_token_dapur_' + KODE);
      if(window.kmClearShopToken) window.kmClearShopToken(KODE, 'dapur');
    }
    localStorage.removeItem('km_pin'); localStorage.removeItem('km_sesi'); sessionStorage.clear();
  }catch(_){}
  location.href = 'masuk.html';
}
if(typeof window !== 'undefined'){
  window.logoutDapur = logoutDapur;
  window.__kmPageBusy = function(){
    return { busy: false };
  };
}

