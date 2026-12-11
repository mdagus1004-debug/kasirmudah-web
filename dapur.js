const CFG = window.WARUNG_CONFIG;
const { Client, TablesDB, ID, Query } = Appwrite;
const client = new Client().setEndpoint(CFG.APPWRITE_ENDPOINT).setProject(CFG.APPWRITE_PROJECT);
const dbApp = new TablesDB(client);
const DB_ID = CFG.DB_ID;
const COL = CFG.COL;
function colId(k){ return COL[k] || k; }
// Helper Bahasa & Mata Uang - dari bahasa.js V10.2
// Fallback ke RM, karena jual di Malaysia
function FM(n){
  try{ if(typeof UANG === 'function') return UANG(n); }catch(e){}
  try{ return new Intl.NumberFormat('en-US', { style:'currency', currency:'MYR', minimumFractionDigits:2, maximumFractionDigits:2 }).format(Number(n)||0); }catch(e){ return 'RM ' + (Number(n)||0).toLocaleString('en-US'); }
}
function TT(k, fallback){ try{ if(typeof T === 'function'){ var v = T(k); if(v !== k) return v; } }catch(e){} return fallback || k; }
let KODE = window.getKodeWarung ? window.getKodeWarung() : '';
const _p = new URLSearchParams(location.search);
const QR_LOCK = _p.get('lock') === '1';
let QR_DAPUR = _p.get('dapur') || '';
if(QR_DAPUR){ localStorage.setItem('km_dapur', QR_DAPUR); }
else { QR_DAPUR = localStorage.getItem('km_dapur') || ''; }
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let dapurFilter = '';
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _loadedOnce = false;
function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}
async function cekLisensiDapur(){
  LISENSI = await window.cekLisensi(KODE);
  if(!LISENSI || !window.isLisensiAktif(LISENSI)){
    document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode warung tidak ditemukan / tidak aktif.<br>Hubungi developer.', '<button onclick="localStorage.removeItem(\'km_kode_warung\');localStorage.removeItem(\'kode_warung\');location.href=\'index.html\'" style="width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;border:0;font-weight:650">' + TT('ganti_akun','Ganti Akun') + '</button>');
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.sampai_tanggal){
    let today = window.tanggalLisensiHariIni();
    if(LISENSI.sampai_tanggal < today){
      document.body.innerHTML = lisensiHTML(TT('lisensi_kedaluwarsa','Lisensi Kedaluwarsa'), 'Sampai: ' + esc(LISENSI.sampai_tanggal) + '<br>Hubungi developer.', '');
      throw new Error('Kedaluarsa');
    }
  }
  if(LISENSI.kode_warung && LISENSI.kode_warung !== KODE){
    KODE = LISENSI.kode_warung;
    if(window.setKodeWarung) window.setKodeWarung(KODE);
  }
}
function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function toAngka(v){ if(v === null || v === undefined || v === '') return 0; let n = parseInt(String(v).replace(/[^0-9-]/g, ''), 10); return isNaN(n) ? 0 : n; }
async function getAll(c){
  let s = [], o = 0;
  while(true){
    try{
      const r = await dbApp.listRows(DB_ID, colId(c), [ Query.equal('kedai', KODE), Query.limit(100), Query.offset(o), Query.orderDesc('$createdAt') ]);
      let docs = r.rows || r.documents || []; s = s.concat(docs); if(docs.length < 100) break; o += 100; if(o > 10000) break;
    }catch(e){ break; }
  }
  return s;
}
async function updDoc(c, id, d){ return await dbApp.updateRow(DB_ID, colId(c), id, d); }
async function updDocAman(c, id, d){
  if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; }
  try{ return await updDoc(c, id, d); }
  catch(e){ if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; } throw e; }
}
async function syncOfflineDapur(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd') await updDoc(item.col, item.id, item.data);
    else if(item && item.meja) await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE });
  });
  if(n > 0) await loadAll(renderDapur);
}
window.addEventListener('online', syncOfflineDapur);
window.addEventListener('km-sync', syncOfflineDapur);
async function tulisLogDapur(aksi, detail, dari, ke){
  try{ await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), { kedai: KODE, aksi: aksi, detail: detail, oleh: 'DAPUR', dari: String(dari || ''), ke: String(ke || '') }); }catch(e){}
}
async function loadAll(cb){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  try{
    let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
    db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
    db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), d: x.dapur }));
    db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran }));
    db.orders = o.map(x => ({ id: x.$id, meja: x.meja, menu: x.menu, qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: x.$createdAt, harga: toAngka(x.harga), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '' }));
    _loadedOnce = true;
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    if(cb) cb();
  }catch(e){
    if(window.ambilCacheMenu){ let cache = window.ambilCacheMenu(); if(cache && cache.menus){ db.menus = cache.menus; db.mejas = cache.mejas || []; _loadedOnce = true; document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - pakai data terakhir • ' + esc(KODE); if(cb) cb(); } else { document.getElementById('statusKonek').innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); } }
    else { document.getElementById('statusKonek').innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); }
  }finally{
    _loading = false;
    if(_pendingCb){ let next = _pendingCb; _pendingCb = null; await loadAll(next); }
  }
}
function startPush(cb){
  if(unsubscribe) unsubscribe();
  unsubscribe = client.subscribe([ `tablesdb.${DB_ID}.tables.${COL.dapurs}.rows`, `tablesdb.${DB_ID}.tables.${COL.menus}.rows`, `tablesdb.${DB_ID}.tables.${COL.mejas}.rows`, `tablesdb.${DB_ID}.tables.${COL.stafs}.rows`, `tablesdb.${DB_ID}.tables.${COL.orders}.rows` ], async (res) => {
    if(res.payload && res.payload.kedai && res.payload.kedai !== KODE) return; await loadAll(cb);
  });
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
    else if(_loadedOnce){ document.getElementById('orderDapur').innerHTML = '<p class="muted">Dapur "' + esc(QR_DAPUR) + '" tidak ditemukan. Minta BOS cek nama dapur atau cetak ulang QR.</p>'; }
    else { document.getElementById('orderDapur').innerHTML = '<p class="muted">Menunggu data dapur...</p>'; }
    return;
  }
  document.getElementById('judulDapur').innerText = TT('pilih_dapurmu','Pilih Dapurmu');
  document.getElementById('listDapurBtn').innerHTML = db.dapurs.length ? db.dapurs.map(d => `<button class="btn-primary" onclick="filterDapur('${d.id}')">` + esc(d.nama) + `</button>`).join('') : '<p class="muted">Belum ada Dapur. Buat di BOS > Rakit.</p>';
  if(dapurFilter){
    if(db.dapurs.some(d => d.id === dapurFilter || d.nama === dapurFilter)){ filterDapur(dapurFilter); }
    else { dapurFilter = ''; document.getElementById('orderDapur').innerHTML = ''; }
  }
}
function filterDapur(id){
  if(QR_LOCK && QR_DAPUR){ let lockObj = db.dapurs.find(d => d.nama === QR_DAPUR); if(lockObj) id = lockObj.id; else return; }
  let dapurObj = db.dapurs.find(d => d.id === id) || db.dapurs.find(d => d.nama === id);
  if(!dapurObj){ dapurFilter = ''; document.getElementById('orderDapur').innerHTML = ''; return; }
  dapurFilter = dapurObj.id;
  let menuDapur = db.menus.filter(m => m.d === dapurObj.nama).map(m => m.n);
  let orders = db.orders.filter(o => menuDapur.includes(o.menu) && o.status !== 'siap' && o.status !== 'selesai' && o.status !== 'batal');
  document.getElementById('orderDapur').innerHTML = `<p class="muted">${TT('dapur','Dapur')}: <b>${esc(dapurObj.nama)}</b> • ${orders.length} order</p>` + (orders.length ? orders.map(o => `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b><br><small>${esc(o.status)} • Pelayan: ${esc(o.pelayan || '-')}</small></div><div class="aksi"><button class="btn-primary" onclick="selesaiDapur('${o.id}')">${TT('masak_selesai','Masak Selesai')}</button><button class="btn-danger" onclick="batalDapur('${o.id}')">${TT('batal','Batal')}</button></div></div>`).join('') : '<p class="muted">Belum ada order buat dapur ini.</p>');
}
async function selesaiDapur(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'siap' || o.status === 'selesai' || o.status === 'batal') return;
  await updDocAman('orders', id, { status: 'siap' });
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'siap' } : x); renderDapur(); } else { await loadAll(renderDapur); }
}
async function batalDapur(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'selesai' || o.status === 'batal') return; if(!confirm(TT('batal','Batalkan') + ' ' + o.meja + ' - ' + o.menu + '?')) return;
  await updDocAman('orders', id, { status: 'batal' });
  if(navigator.onLine) await tulisLogDapur('BATAL_DAPUR', o.meja + ' - ' + o.menu + ' x' + o.qty, o.status, 'batal');
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'batal' } : x); renderDapur(); } else { await loadAll(renderDapur); }
}
if(!KODE){ location.href = 'index.html'; }
else {
  cekLisensiDapur().then(() => {
    loadAll(renderDapur);
    startPush(renderDapur);
    setTimeout(syncOfflineDapur, 2000);
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = 'Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}
