const CFG = window.WARUNG_CONFIG;
const { Client, TablesDB, ID, Query } = Appwrite;
const client = new Client().setEndpoint(CFG.APPWRITE_ENDPOINT).setProject(CFG.APPWRITE_PROJECT);
const dbApp = new TablesDB(client);
const DB_ID = CFG.DB_ID;
const COL = CFG.COL;
function colId(k){ return COL[k] || k; }
function FM(n){
  try{ if(typeof UANG === 'function') return UANG(n); }catch(e){}
  try{ return new Intl.NumberFormat('en-US', { style:'currency', currency:'MYR', minimumFractionDigits:2, maximumFractionDigits:2 }).format(Number(n)||0); }catch(e){ return 'RM ' + (Number(n)||0).toLocaleString('en-US', { minimumFractionDigits:2 }); }
}
function TT(k, fallback){ try{ if(typeof T === 'function'){ var v = T(k); if(v !== k) return v; } }catch(e){} return fallback || k; }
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

function simpanCartLokal(){
  if(!KODE) return;
  try{
    localStorage.setItem('km_keranjang_' + KODE, JSON.stringify(keranjang));
    localStorage.setItem('km_meja_' + KODE, mejaPilih || '');
  }catch(e){}
}

function setMsgPelayan(txt, isErr){
  let el = document.getElementById('pelayanOrderMsg');
  if(!el) return;
  el.textContent = txt || '';
  el.className = 'toast-msg' + (isErr ? ' err' : '');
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
  stafPelayanDipilih = localStorage.getItem('staf_pelayan_' + KODE) || '';
  mejaPilih = localStorage.getItem('km_meja_' + KODE) || '';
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
  _pinOk = true;
  localStorage.setItem('km_sesi_pelayan_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'pelayan');
  let gate = document.getElementById('pinGatePelayan');
  let content = document.getElementById('pelayanContent');
  if(gate) gate.classList.add('hidden');
  if(content) content.classList.remove('hidden');
}

function kunciPinPelayanKey(){ return 'pin_kunci_pelayan_' + KODE; }
function gagalPinPelayanKey(){ return 'pin_gagal_pelayan_' + KODE; }
function cekKunciPinPelayan(){
  try{
    let sampai = parseInt(localStorage.getItem(kunciPinPelayanKey()) || '0', 10);
    if(sampai > Date.now()){
      let sisa = Math.ceil((sampai - Date.now()) / 1000);
      let el = document.getElementById('pinErrorPelayan');
      if(el) el.innerText = 'Terkunci. Coba lagi ' + sisa + ' detik.';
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

function cekPinPelayan(){
  if(cekKunciPinPelayan()) return;
  let inp = document.getElementById('inputPinPelayan');
  let pin = (inp ? inp.value : '').trim();
  let errEl = document.getElementById('pinErrorPelayan');
  if(!/^\d{4}$/.test(pin)){
    if(errEl) errEl.innerText = TT('pin_wajib_4','PIN 4 angka!');
    return;
  }
  let pelayans = db.stafs.filter(s => s.p === 'Pelayan' || s.p === 'Bos');
  let matched = pelayans.find(s => String(s.pin || '') === pin);
  let pinBos = (LISENSI && LISENSI.pin_bos) ? String(LISENSI.pin_bos) : '';
  if(!pelayans.some(s => /^\d{4}$/.test(String(s.pin || ''))) && !pinBos){
    if(errEl) errEl.innerText = 'Belum ada PIN Pelayan atau PIN BOS. Minta BOS buat di BOS > Rakit.';
    return;
  }
  if(matched || (pinBos && pin === pinBos)){
    localStorage.removeItem(gagalPinPelayanKey());
    if(matched && matched.n){
      stafPelayanDipilih = matched.n;
      localStorage.setItem('staf_pelayan_' + KODE, matched.n);
    }
    if(errEl) errEl.innerText = '';
    bukaGatePelayan();
    renderPelayan();
  }else{
    let g = parseInt(localStorage.getItem(gagalPinPelayanKey()) || '0', 10) + 1;
    localStorage.setItem(gagalPinPelayanKey(), String(g));
    if(g >= 5){
      localStorage.setItem(kunciPinPelayanKey(), String(Date.now() + 60 * 1000));
      localStorage.setItem(gagalPinPelayanKey(), '0');
      cekKunciPinPelayan();
      if(errEl) errEl.innerText = 'Salah 5 kali. Terkunci 1 menit.';
    }else{
      if(errEl) errEl.innerText = TT('pin_salah','PIN salah!') + ' Sisa ' + (5 - g) + 'x.';
    }
    if(inp) inp.value = '';
  }
}

function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function escAttr(s){ return esc(String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n')); }
function toAngka(v){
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
function parseStok(v){ if(v === null || v === undefined || v === '') return 999; return Math.max(0, Math.floor(toAngka(v))); }

async function getAll(c){
  let s = [], o = 0;
  while(true){
    try{
      const r = await dbApp.listRows(DB_ID, colId(c), [ Query.equal('kedai', KODE), Query.limit(100), Query.offset(o), Query.orderDesc('$createdAt') ]);
      let docs = r.rows || r.documents || []; s = s.concat(docs); if(docs.length < 100) break; o += 100; if(o > 10000) break;
    }catch(e){
      if(o === 0) throw e;
      break;
    }
  }
  return s;
}
async function addDoc(c, d){ return await dbApp.createRow(DB_ID, colId(c), ID.unique(), { ...d, kedai: KODE }); }
async function addDocAman(c, d){
  if(!navigator.onLine){ window.simpanOrderOffline({ ...d, _type: 'create', _col: c }); return { _offline: true }; }
  try{ return await addDoc(c, d); }
  catch(e){ if(!navigator.onLine){ window.simpanOrderOffline({ ...d, _type: 'create', _col: c }); return { _offline: true }; } throw e; }
}
async function updDocAman(c, id, d){
  if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; }
  try{ return await dbApp.updateRow(DB_ID, colId(c), id, d); }
  catch(e){ if(!navigator.onLine){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; } throw e; }
}

async function syncOfflinePelayan(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd') await dbApp.updateRow(DB_ID, colId(item.col), item.id, item.data);
    else if(item && item._type === 'del') await dbApp.deleteRow(DB_ID, colId(item.col), item.id);
    else if(item && item._type === 'create'){ let copy = { ...item }; delete copy._type; delete copy._col; delete copy._kedai; await dbApp.createRow(DB_ID, colId(item._col || 'orders'), ID.unique(), { ...copy, kedai: KODE }); }
    else if(item && item.meja){ let copy = { ...item }; delete copy._type; delete copy._col; delete copy._kedai; await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...copy, kedai: KODE }); }
  });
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
  let terpakai = db.orders.filter(o => o.menu === nama && o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu').reduce((a, o) => a + (o.qty || 1), 0);
  let diKeranjang = (keranjang.find(x => x.nama === nama) || { qty: 0 }).qty;
  return Math.max(0, (m.stok || 0) - terpakai - diKeranjang);
}
function stokSisaTanpaKeranjang(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return 0;
  let terpakai = db.orders.filter(o => o.menu === nama && o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu').reduce((a, o) => a + (o.qty || 1), 0);
  return Math.max(0, (m.stok || 0) - terpakai);
}

async function loadAll(cb){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  try{
    let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
    db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
    db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), d: x.dapur, stok: parseStok(x.stok), diskon: Math.min(100, Math.max(0, toAngka(x.diskon))), foto: x.foto_url || x.foto || '' }));
    db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '' }));
    db.orders = o.map(x => {
      let meta = typeof window.parseOrderMeta === 'function' ? window.parseOrderMeta(x.items) : {};
      return { id: x.$id, meja: x.meja, menu: x.menu, qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: x.$createdAt, harga: toAngka(x.harga), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', catatan: meta.c || '', src: meta.src || '', payClaim: meta.pay || '' };
    });
    let menungguCount = db.orders.filter(x => x.status === 'tunggu').length;
    let siapCount = db.orders.filter(x => x.status === 'siap').length;
    if(_pinOk && _prevTungguCount >= 0 && menungguCount > _prevTungguCount && typeof window.playNotifBeep === 'function'){
      window.playNotifBeep(960);
    } else if(_pinOk && _prevSiapCount >= 0 && siapCount > _prevSiapCount && typeof window.playNotifBeep === 'function'){
      window.playNotifBeep(740);
    }
    _prevTungguCount = menungguCount;
    _prevSiapCount = siapCount;
    let pelayanAktif = db.stafs.filter(st => st.p === 'Pelayan' || st.p === 'Bos');
    if(stafPelayanDipilih && !pelayanAktif.some(st => st.n === stafPelayanDipilih)){ stafPelayanDipilih = ''; localStorage.removeItem('staf_pelayan_' + KODE); }
    if(mejaPilih && !db.mejas.some(mjItem => mjItem.nama === mejaPilih)){ mejaPilih = ''; simpanCartLokal(); }
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    try{ localStorage.setItem('km_cache_pelayan_' + KODE, JSON.stringify(db)); }catch(e){}
    if(cb) cb();
  }catch(e){
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_pelayan_' + KODE) || 'null');
      if(cache && cache.menus){
        db = cache;
        document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - pakai data terakhir • ' + esc(KODE);
        if(cb) cb();
        return;
      }
    }catch(_){}
    if(window.ambilCacheMenu){ let cache = window.ambilCacheMenu(); if(cache && cache.menus){ db.menus = cache.menus; db.mejas = cache.mejas || []; document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - pakai data terakhir • ' + esc(KODE); if(cb) cb(); } else { document.getElementById('statusKonek').innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); } }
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

function pilihStafPelayan(n){ stafPelayanDipilih = n; localStorage.setItem('staf_pelayan_' + KODE, n); renderPelayan(); }
function pilihMeja(n){ mejaPilih = n; simpanCartLokal(); renderPelayan(); }

function tambahKeranjang(id){
  let m = db.menus.find(x => x.id === id); if(!m) return;
  if(stokSisa(m.n) <= 0){ setMsgPelayan(m.n + ' ' + TT('stok_habis','HABIS!') + ' Stok 0.', true); return; }
  let hd = hargaDiskonMenu(m);
  let ada = keranjang.find(x => x.nama === m.n);
  if(ada) ada.qty++;
  else keranjang.push({ nama: m.n, harga: hd.hAkhir, hAsli: m.h, diskon: hd.disc, qty: 1, catatan: '' });
  setMsgPelayan('', false);
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function tambahByNama(nama){
  let m = db.menus.find(x => x.n === nama); if(!m) return;
  if(stokSisa(nama) <= 0){ setMsgPelayan(nama + ' ' + TT('stok_habis','HABIS!') + ' Stok 0.', true); return; }
  let ada = keranjang.find(x => x.nama === nama);
  if(ada) ada.qty++;
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function kurangKeranjang(nama){
  let i = keranjang.findIndex(x => x.nama === nama);
  if(i >= 0){ keranjang[i].qty--; if(keranjang[i].qty <= 0) keranjang.splice(i, 1); }
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function hapusKeranjang(nama){
  keranjang = keranjang.filter(x => x.nama !== nama);
  simpanCartLokal();
  renderKeranjang(); renderPelayan();
}
function setCatatanKeranjang(nama, val){
  let ada = keranjang.find(x => x.nama === nama);
  if(ada){ ada.catatan = String(val || '').slice(0, 120); simpanCartLokal(); }
}
function renderKeranjang(){
  let el = document.getElementById('isiKeranjang'); if(!el) return;
  let ph = TT('catatan_placeholder','Catatan dapur (mis: pedas, es sedikit)');
  el.innerHTML = keranjang.length ? keranjang.map(x => `<div class="item" style="display:block"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><b>${esc(x.nama)} x${x.qty}</b><br><small>${FM(x.harga * x.qty)}${x.diskon > 0 ? ' <span class="text-danger">- ' + x.diskon + '%</span> <s class="muted">' + FM((x.hAsli || x.harga) * x.qty) + '</s>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="kurangKeranjang('${escAttr(x.nama)}')">-</button><button class="btn-ghost" onclick="tambahByNama('${escAttr(x.nama)}')">+</button><button class="btn-danger" onclick="hapusKeranjang('${escAttr(x.nama)}')">${TT('hapus','Hapus')}</button></div></div><input class="catatan-inp" placeholder="${esc(ph)}" value="${esc(x.catatan || '')}" oninput="setCatatanKeranjang('${escAttr(x.nama)}',this.value)"></div>`).join('') : TT('keranjang_kosong','Keranjang kosong');
  let total = keranjang.reduce((a, x) => a + (Number(x.harga) || 0) * (x.qty || 1), 0);
  let asli = keranjang.reduce((a, x) => a + (Number(x.hAsli || x.harga) || 0) * (x.qty || 1), 0);
  document.getElementById('totalKeranjang').innerText = TT('total','Total') + ': ' + FM(total);
  let hematEl = document.getElementById('hematKeranjang');
  if(hematEl) hematEl.innerText = (asli - total) > 0 ? TT('hemat_diskon','Hemat dari diskon menu') + ' ' + FM(asli - total) : '';
}

async function tulisLogPelayan(aksi, detail){
  try{ await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), { kedai: KODE, aksi: aksi, detail: detail, oleh: 'PELAYAN ' + (stafPelayanDipilih || ''), dari: 'tunggu', ke: aksi === 'APPROVE_QR' ? 'baru' : 'batal' }); }catch(e){}
}

async function terimaQrOrder(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  await updDocAman('orders', id, { status: 'baru', pelayan: stafPelayanDipilih });
  if(navigator.onLine) await tulisLogPelayan('APPROVE_QR', o.meja + ' - ' + o.menu + ' x' + o.qty + (o.catatan ? ' (' + o.catatan + ')' : ''));
  setMsgPelayan('Order QR ' + o.meja + ' diterima → dikirim ke Dapur!', false);
  await loadAll(renderPelayan);
}
async function tolakQrOrder(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status !== 'tunggu') return;
  await updDocAman('orders', id, { status: 'batal' });
  if(navigator.onLine) await tulisLogPelayan('TOLAK_QR', o.meja + ' - ' + o.menu + ' x' + o.qty);
  setMsgPelayan('Order QR ' + o.meja + ' ditolak.', false);
  await loadAll(renderPelayan);
}
async function terimaQrMeja(meja){
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  let list = db.orders.filter(o => o.meja === meja && o.status === 'tunggu');
  if(!list.length) return;
  for(let o of list){
    await updDocAman('orders', o.id, { status: 'baru', pelayan: stafPelayanDipilih });
  }
  if(navigator.onLine) await tulisLogPelayan('APPROVE_QR', meja + ' (' + list.length + ' item QR diterima)');
  setMsgPelayan('Semua order QR ' + meja + ' dikirim ke Dapur!', false);
  await loadAll(renderPelayan);
}
async function tolakQrMeja(meja){
  let list = db.orders.filter(o => o.meja === meja && o.status === 'tunggu');
  if(!list.length) return;
  if(!confirm('Tolak semua ' + list.length + ' pesanan QR untuk ' + meja + '?')) return;
  for(let o of list){
    await updDocAman('orders', o.id, { status: 'batal' });
  }
  if(navigator.onLine) await tulisLogPelayan('TOLAK_QR', meja + ' (' + list.length + ' item QR ditolak)');
  setMsgPelayan('Pesanan QR ' + meja + ' ditolak.', false);
  await loadAll(renderPelayan);
}

async function ubahStatusPelayan(id, statusBaru){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status === 'selesai' || o.status === 'batal') return;
  await updDocAman('orders', id, { status: statusBaru });
  if(!navigator.onLine){
    db.orders = db.orders.map(x => x.id === id ? { ...x, status: statusBaru } : x);
    renderPelayan();
  }else{
    await loadAll(renderPelayan);
  }
}

function renderPelayan(){
  let list = db.stafs.filter(s => s.p === 'Pelayan' || s.p === 'Bos');
  document.getElementById('pilihPelayanArea').innerHTML = list.length ? list.map(s => `<button class="btn-ghost ${stafPelayanDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafPelayan('${escAttr(s.n)}')">${esc(s.n)} ${stafPelayanDipilih === s.n ? '•' : ''}</button>`).join('') : '<span class="muted">Belum ada Pelayan. Buat di BOS > Rakit.</span>';
  document.getElementById('listMejaBtn').innerHTML = db.mejas.map(m => `<button class="btn-ghost ${mejaPilih === m.nama ? 'is-active' : ''}" onclick="pilihMeja('${escAttr(m.nama)}')">${esc(m.nama)}</button>`).join('');
  document.getElementById('mejaDipilih').innerText = mejaPilih || TT('belum_pilih','Belum pilih');

  // Render QR Pending Approval Queue
  let pendingQr = db.orders.filter(o => o.status === 'tunggu');
  let cardQr = document.getElementById('cardPendingQr');
  let listQrEl = document.getElementById('listPendingQr');
  if(cardQr && listQrEl){
    if(pendingQr.length){
      cardQr.classList.remove('hidden');
      let perMeja = {};
      pendingQr.forEach(o => { if(!perMeja[o.meja]) perMeja[o.meja] = []; perMeja[o.meja].push(o); });
      listQrEl.innerHTML = Object.entries(perMeja).map(([meja, items]) => {
        let totalMeja = items.reduce((a, x) => a + (Number(x.total) || Number(x.harga) * (x.qty || 1) || 0), 0);
        let tamu = items[0] ? (items[0].pelayan || 'Tamu QR') : 'Tamu QR';
        let payClaim = items[0] ? (items[0].payClaim || '') : '';
        return `<div style="border:1px solid #e8d8b5;border-radius:12px;padding:10px;margin-top:8px;background:#fff"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(meja)}</b> • <small>${esc(tamu)}</small>${payClaim ? ` <span class="tag">${esc(payClaim)}</span>` : ''}<br><small class="muted">Total estimasi: <b>${FM(totalMeja)}</b></small></div><div class="aksi"><button class="btn-primary" onclick="terimaQrMeja('${escAttr(meja)}')">✅ ${TT('terima_ke_dapur','Terima → Dapur')}</button><button class="btn-danger" onclick="tolakQrMeja('${escAttr(meja)}')">❌ ${TT('tolak','Tolak')}</button></div></div>` + items.map(o => `<div class="item" style="margin-top:6px;padding:8px"><div><b>${esc(o.menu)} x${o.qty}</b> <small>(${FM(o.total || o.harga * o.qty)})</small>${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}</div><div class="aksi"><button class="btn-ghost" onclick="terimaQrOrder('${o.id}')">✅</button><button class="btn-danger" onclick="tolakQrOrder('${o.id}')">❌</button></div></div>`).join('') + `</div>`;
      }).join('');
    } else {
      cardQr.classList.add('hidden');
      listQrEl.innerHTML = '';
    }
  }

  document.getElementById('listMenuPelayan').innerHTML = db.menus.map(m => {
    let hd = hargaDiskonMenu(m);
    let sisa = stokSisa(m.n);
    let habis = sisa <= 0;
    let imgSrc = getMenuImg(m.n);
    let fallbackSrc = defaultMenuSvg(m.n);
    return `<div class="item ${habis ? 'is-dim' : ''}"><div class="menu-left"><img class="menu-thumb" src="${esc(imgSrc)}" alt="${esc(m.n)}" onerror="this.onerror=null;this.src='${escAttr(fallbackSrc)}'"><div><b>${esc(m.n)} ${hd.disc > 0 ? '<span class="text-danger">- ' + hd.disc + '%</span>' : ''}</b><br><small>${hd.disc > 0 ? '<s class="muted">' + FM(hd.hAsli) + '</s> ' : ''}${FM(hd.hAkhir)} • ${esc(m.d)} • ${TT('stok','Stok')}: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${habis ? ' • ' + TT('stok_habis','Habis') : sisa <= 5 ? ' • ' + TT('stok_mau_habis','MAU HABIS') : ''}</small></div></div>${habis ? `<button class="btn-danger" disabled>${TT('stok_habis','Habis')}</button>` : `<button class="btn-primary" onclick="tambahKeranjang('${m.id}')">${TT('tambah_menu','+ Order')}</button>`}</div>`;
  }).join('');

  let orderEl = document.getElementById('listOrderPelayan');
  if(orderEl){
    let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal' && o.status !== 'tunggu');
    orderEl.innerHTML = aktif.length ? aktif.map(o => {
      let st = (o.status || 'baru').toLowerCase();
      return `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b>${o.catatan ? `<br><span class="note-badge">📝 ${esc(o.catatan)}</span>` : ''}<br><small>Pelayan: ${esc(o.pelayan || '-')} • <span class="tag ${esc(st)}">${esc(st)}</span></small></div><div class="aksi">${st === 'siap' ? `<button class="btn-primary" onclick="ubahStatusPelayan('${o.id}','antar')">Antar</button>` : ''}</div></div>`;
    }).join('') : '<p class="muted">Belum ada order aktif.</p>';
  }
  renderKeranjang();
}

async function kirimOrder(){
  if(_sedangKirim) return;
  let btn = document.getElementById('btnKirimOrder');
  if(!stafPelayanDipilih){ setMsgPelayan(TT('pilih_nama_dulu','Pilih nama pelayan dulu!'), true); return; }
  if(!mejaPilih){ setMsgPelayan(TT('pilih_meja_dulu','Pilih meja dulu!'), true); return; }
  if(!keranjang.length){ setMsgPelayan(TT('keranjang_kosong','Keranjang kosong!'), true); return; }
  for(let item of keranjang){
    let m = db.menus.find(x => x.n === item.nama);
    if(!m){ setMsgPelayan(item.nama + ' sudah dihapus dari menu. Hapus dari keranjang dulu.', true); return; }
    let sisa = stokSisaTanpaKeranjang(item.nama);
    if(item.qty > sisa){ setMsgPelayan(item.nama + ' stok tinggal ' + sisa + ', keranjang ' + item.qty + '. Kurangi dulu.', true); return; }
  }
  _sedangKirim = true;
  if(btn){ btn.disabled = true; btn.textContent = 'Mengirim...'; }
  let snapshot = keranjang.map(x => ({ ...x }));
  keranjang = [];
  simpanCartLokal();
  renderKeranjang();
  let sisaGagal = [];
  try{
    let isOffline = !navigator.onLine;
    for(let i = 0; i < snapshot.length; i++){
      let item = snapshot[i];
      try{
        let totalItem = Math.round(item.harga * item.qty * 100) / 100;
        let metaStr = typeof window.buildOrderMeta === 'function' ? window.buildOrderMeta({ c: item.catatan || '', src: 'pos' }) : '';
        let payload = {
          meja: mejaPilih,
          menu: item.nama,
          qty: item.qty,
          status: 'baru',
          harga: String(item.harga),
          total: String(totalItem),
          harga_asli: Math.round(Number(item.hAsli || item.harga) || 0),
          diskon: Math.round(Number(item.diskon) || 0),
          pelayan: stafPelayanDipilih,
          kasir: '',
          bayar: ''
        };
        if(metaStr) payload.items = metaStr;
        try{
          await addDocAman('orders', payload);
        }catch(errMeta){
          if(payload.items && navigator.onLine){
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
    setMsgPelayan('Sebagian/semua order gagal terkirim: ' + e.message, true);
    renderPelayan();
  }finally{
    _sedangKirim = false;
    if(btn){ btn.disabled = false; btn.textContent = TT('kirim_order','Kirim ke Dapur'); }
  }
}

if(!KODE){ location.href = 'masuk.html'; }
else {
  cekLisensiPelayan().then(async () => {
    if(typeof window.syncMataUangDariServer === 'function'){
      await window.syncMataUangDariServer();
      if(typeof window.tampilPelayan === 'function') window.tampilPelayan();
    }
    await loadAll(() => {
      if(localStorage.getItem('km_sesi_pelayan_' + KODE) === '1'){
        bukaGatePelayan();
      }else{
        cekKunciPinPelayan();
      }
      renderPelayan();
    });
    startPush(renderPelayan);
    setTimeout(syncOfflinePelayan, 2000);
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = 'Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}
