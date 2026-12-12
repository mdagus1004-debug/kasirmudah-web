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
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('kasir','Kasir') + ' • ' + KODE; }
  }, 100);
}
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let stafKasirDipilih = KODE ? (localStorage.getItem('staf_kasir_' + KODE) || '') : '';
let bayarDipilih = 'Tunai';
let kasirState = {};
let strukTerakhir = '';
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _sedangLunas = false;

function setMsgKasir(txt, isErr){
  let el = document.getElementById('kasirMsg');
  if(!el) return;
  el.textContent = txt || '';
  el.className = 'toast-msg' + (isErr ? ' err' : '');
}

function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}

async function cekLisensiKasir(){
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
  stafKasirDipilih = localStorage.getItem('staf_kasir_' + KODE) || '';
  if(QR_LOCK){
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = TT('terkunci_qr','Terkunci QR') + ' • ' + TT('kasir','Kasir') + ' • ' + KODE; }
  }
}

function bukaGateKasir(){
  localStorage.setItem('km_sesi_kasir_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'kasir');
  let gate = document.getElementById('pinGateKasir');
  let content = document.getElementById('kasirContent');
  if(gate) gate.classList.add('hidden');
  if(content) content.classList.remove('hidden');
}

function kunciPinKasirKey(){ return 'pin_kunci_kasir_' + KODE; }
function gagalPinKasirKey(){ return 'pin_gagal_kasir_' + KODE; }
function cekKunciPinKasir(){
  try{
    let sampai = parseInt(localStorage.getItem(kunciPinKasirKey()) || '0', 10);
    if(sampai > Date.now()){
      let sisa = Math.ceil((sampai - Date.now()) / 1000);
      let el = document.getElementById('pinErrorKasir');
      if(el) el.innerText = 'Terkunci. Coba lagi ' + sisa + ' detik.';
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

function cekPinKasir(){
  if(cekKunciPinKasir()) return;
  let inp = document.getElementById('inputPinKasir');
  let pin = (inp ? inp.value : '').trim();
  let errEl = document.getElementById('pinErrorKasir');
  if(!/^\d{4}$/.test(pin)){
    if(errEl) errEl.innerText = TT('pin_wajib_4','PIN 4 angka!');
    return;
  }
  let kasirs = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
  let matched = kasirs.find(s => String(s.pin || '') === pin);
  let pinBos = (LISENSI && LISENSI.pin_bos) ? String(LISENSI.pin_bos) : '';
  if(matched || (pinBos && pin === pinBos)){
    localStorage.removeItem(gagalPinKasirKey());
    if(matched && matched.n){
      stafKasirDipilih = matched.n;
      localStorage.setItem('staf_kasir_' + KODE, matched.n);
    }else if(!stafKasirDipilih && kasirs.length === 1){
      stafKasirDipilih = kasirs[0].n;
      localStorage.setItem('staf_kasir_' + KODE, kasirs[0].n);
    }
    if(errEl) errEl.innerText = '';
    bukaGateKasir();
    renderKasir();
  }else{
    let g = parseInt(localStorage.getItem(gagalPinKasirKey()) || '0', 10) + 1;
    localStorage.setItem(gagalPinKasirKey(), String(g));
    if(g >= 5){
      localStorage.setItem(kunciPinKasirKey(), String(Date.now() + 60 * 1000));
      localStorage.setItem(gagalPinKasirKey(), '0');
      cekKunciPinKasir();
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
async function syncOfflineKasir(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd'){ await updDoc(item.col, item.id, item.data); }
    else if(item && item._type !== 'upd' && item.meja){ await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE }); }
  });
  if(n > 0){ setMsgKasir(n + ' order offline terkirim.', false); await loadAll(renderKasir); }
}
window.addEventListener('km-sync', syncOfflineKasir);

async function tulisLogKasir(aksi, detail){
  try{ await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), { kedai: KODE, aksi: aksi, detail: detail, oleh: 'KASIR ' + (stafKasirDipilih || ''), dari: '', ke: '' }); }catch(e){}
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

async function loadAll(cb){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  try{
    let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
    db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
    db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), d: x.dapur, stok: parseStok(x.stok), diskon: Math.min(100, Math.max(0, toAngka(x.diskon))) }));
    db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '' }));
    db.orders = o.map(x => ({ id: x.$id, meja: x.meja, menu: x.menu, qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: x.$createdAt, harga: toAngka(x.harga), harga_asli: toAngka(x.harga_asli), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '', diskon: Math.min(100, Math.max(0, toAngka(x.diskon))) }));
    let stafAktif = db.stafs.filter(st => st.p === 'Kasir' || st.p === 'Bos');
    if(stafKasirDipilih && !stafAktif.some(st => st.n === stafKasirDipilih)){ stafKasirDipilih = ''; localStorage.removeItem('staf_kasir_' + KODE); }
    if(!stafKasirDipilih && stafAktif.length === 1){ stafKasirDipilih = stafAktif[0].n; localStorage.setItem('staf_kasir_' + KODE, stafKasirDipilih); }
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    try{ localStorage.setItem('km_cache_kasir_' + KODE, JSON.stringify(db)); }catch(e){}
    if(cb) cb();
  }catch(e){
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_kasir_' + KODE) || 'null');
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

function getKasirMeja(m){ if(!kasirState[m]) kasirState[m] = { diskon: 0, bayar: 0 }; return kasirState[m]; }
function pilihStafKasir(n){ stafKasirDipilih = n; localStorage.setItem('staf_kasir_' + KODE, n); setMsgKasir('', false); renderKasir(); }
function pilihBayar(b){ bayarDipilih = b; setMsgKasir('', false); renderKasir(); }
function orderAktifMeja(meja){ return db.orders.filter(o => o.meja === meja && o.status !== 'selesai' && o.status !== 'batal'); }
function updateRingkasanMeja(meja, idx){
  let list = orderAktifMeja(meja); let s = getKasirMeja(meja); let h = hitungMeja(list, s.diskon);
  let totalEl = document.getElementById('mejaTotal_' + idx); if(totalEl) totalEl.innerText = TT('total','TOTAL') + ': ' + FM(h.totalAkhir);
  let infoEl = document.getElementById('mejaBayarInfo_' + idx);
  if(infoEl && bayarDipilih === 'Tunai'){
    let kem = Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100);
    let kurang = Math.max(0, Math.round((h.totalAkhir - s.bayar) * 100) / 100);
    infoEl.className = kurang > 0 ? 'text-danger' : 'text-success'; infoEl.style.fontWeight = '800';
    infoEl.innerText = s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') + ' ' + FM(kurang) : TT('kembalian','Kembalian') + ' ' + FM(kem)) : 'Isi uang bayar dulu';
  }
}
function setDiskonMeja(m, v, idx){ getKasirMeja(m).diskon = Math.max(0, toAngka(v)); updateRingkasanMeja(m, idx); }
function setBayarMeja(m, v, idx){ getKasirMeja(m).bayar = Math.max(0, toAngka(v)); updateRingkasanMeja(m, idx); }
function setBayarCepat(m, v, idx){ let val = Math.max(0, toAngka(v)); getKasirMeja(m).bayar = val; let inp = document.getElementById('mejaBayarInput_' + idx); if(inp) inp.value = val || ''; updateRingkasanMeja(m, idx); }
function setBayarPas(m, idx){ let list = orderAktifMeja(m); let s = getKasirMeja(m); let h = hitungMeja(list, s.diskon); setBayarCepat(m, h.totalAkhir, idx); }

function buatStruk(meja, list, sub, diskonMenu, diskonTambahan, totalAkhir, bayar, kem){
  let now = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  let t = '        WARUNGKU\n'; t += '      ' + KODE + '\n'; t += '============================\n';
  t += 'Meja  : ' + meja + '\nKasir : ' + (stafKasirDipilih || '-') + '\nBayar : ' + bayarDipilih + '\nTgl   : ' + now + '\n'; t += '----------------------------\n';
  list.forEach(o => { let hd = hargaDiskon(o); t += o.menu + ' x' + o.qty + '\n'; if(hd.disc > 0){ t += '  ' + FM(hd.hAsli) + ' -' + hd.disc + '% = ' + FM(hd.hAkhir) + '\n'; } t += '  '.padEnd(18, ' ') + FM(hd.total) + '\n'; });
  t += '----------------------------\n'; t += 'Subtotal'.padEnd(20, ' ') + FM(sub) + '\n';
  if(diskonMenu > 0) t += 'Diskon Menu'.padEnd(20, ' ') + '-' + FM(diskonMenu) + '\n';
  if(diskonTambahan > 0) t += 'Diskon Tambahan'.padEnd(20, ' ') + '-' + FM(diskonTambahan) + '\n';
  t += 'TOTAL'.padEnd(20, ' ') + FM(totalAkhir) + '\n';
  if(bayarDipilih === 'Tunai'){ t += 'Bayar'.padEnd(20, ' ') + FM(bayar || 0) + '\n'; t += 'Kembali'.padEnd(20, ' ') + FM(kem || 0) + '\n'; }
  t += '============================\n'; t += '  ' + TT('terima_kasih','Terima kasih! Datang lagi ya!') + '\n'; t += '  Harga sudah termasuk diskon\n'; return t;
}
function hitungMeja(list, diskonTambahan){
  let subAsli = 0, subDiskon = 0;
  list.forEach(o => { let hd = hargaDiskon(o); subAsli += hd.hAsli * (o.qty || 1); subDiskon += hd.total; });
  subAsli = Math.round(subAsli * 100) / 100;
  subDiskon = Math.round(subDiskon * 100) / 100;
  let diskonMenu = Math.max(0, Math.round((subAsli - subDiskon) * 100) / 100);
  let discExtra = Math.max(0, Math.min(subDiskon, diskonTambahan || 0));
  let totalAkhir = Math.max(0, Math.round((subDiskon - discExtra) * 100) / 100);
  return { subAsli, subDiskon, diskonMenu, diskonTambahan: discExtra, totalAkhir };
}
function lihatStruk(meja){
  let list = orderAktifMeja(meja); if(!list.length) return; let s = getKasirMeja(meja); let h = hitungMeja(list, s.diskon); let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
  strukTerakhir = buatStruk(meja, list, h.subDiskon, h.diskonMenu, h.diskonTambahan, h.totalAkhir, s.bayar, kem);
  document.getElementById('strukPrint').innerText = strukTerakhir;
  document.getElementById('strukInfo').innerText = '';
  let m = document.getElementById('modalStruk');
  m.style.display = 'flex'; m.classList.add('open');
}
function tutupStruk(){
  let m = document.getElementById('modalStruk');
  m.style.display = 'none'; m.classList.remove('open');
}
async function salinStruk(){
  let info = document.getElementById('strukInfo');
  try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(strukTerakhir); info.innerText = 'Struk tersalin!'; return; } }catch(e){}
  try{
    let ta = document.createElement('textarea'); ta.value = strukTerakhir; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = document.execCommand('copy'); document.body.removeChild(ta); info.innerText = ok ? 'Struk tersalin!' : 'Gagal menyalin struk.';
  }catch(e){ info.innerText = 'Gagal menyalin struk.'; }
}

async function selesaiMeja(meja, idx){
  if(_sedangLunas) return;
  if(!stafKasirDipilih){
    let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
    if(stafList.length){ stafKasirDipilih = stafList[0].n; }
    else { stafKasirDipilih = 'Kasir'; }
  }
  let list = orderAktifMeja(meja); if(!list.length) return;
  let s = getKasirMeja(meja); let h = hitungMeja(list, s.diskon);
  if(bayarDipilih === 'Tunai' && s.bayar < h.totalAkhir){
    setMsgKasir(TT('uang_kurang','Uang kurang!') + ' Total ' + FM(h.totalAkhir), true);
    return;
  }
  _sedangLunas = true;
  let btnLunas = idx !== undefined ? document.getElementById('btnLunas_' + idx) : null;
  if(btnLunas){ btnLunas.disabled = true; btnLunas.textContent = 'Memproses...'; }
  try{
    let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
    let sisaPotong = h.diskonTambahan; let stokKurang = {}; let isOffline = !navigator.onLine;
    for(let i = 0; i < list.length; i++){
      let o = list[i]; let hd = hargaDiskon(o); let potongTambahan = 0;
      if(i === list.length - 1){ potongTambahan = Math.min(hd.total, sisaPotong); }
      else { let share = h.subDiskon > 0 ? hd.total / h.subDiskon : 0; potongTambahan = Math.min(hd.total, sisaPotong, Math.round(h.diskonTambahan * share * 100) / 100); }
      sisaPotong -= potongTambahan; let totalFinal = Math.max(0, Math.round((hd.total - potongTambahan) * 100) / 100);
      await updDocAman('orders', o.id, { status: 'selesai', kasir: stafKasirDipilih, bayar: bayarDipilih, total: String(totalFinal), harga_asli: Math.round(hd.hAsli), diskon: hd.disc });
      let m = menuByNama(o.menu); if(m){ stokKurang[m.id] = (stokKurang[m.id] || 0) + (o.qty || 1); }
    }
    for(let mid of Object.keys(stokKurang)){
      let m = db.menus.find(x => x.id === mid);
      if(m){ let stokBaru = Math.max(0, (m.stok || 0) - stokKurang[mid]); m.stok = stokBaru; await updDocAman('menus', m.id, { stok: stokBaru }); }
    }
    if(!isOffline) await tulisLogKasir('LUNAS_MEJA', meja + ' total ' + FM(h.totalAkhir) + ' bayar ' + bayarDipilih);
    strukTerakhir = buatStruk(meja, list, h.subDiskon, h.diskonMenu, h.diskonTambahan, h.totalAkhir, s.bayar, kem);
    delete kasirState[meja];
    if(isOffline){ db.orders = db.orders.map(x => list.some(l => l.id === x.id) ? { ...x, status: 'selesai' } : x); renderKasir(); }
    else { await loadAll(renderKasir); }
    document.getElementById('strukPrint').innerText = strukTerakhir;
    let m = document.getElementById('modalStruk'); m.style.display = 'flex'; m.classList.add('open');
    document.getElementById('strukInfo').innerText = isOffline ? meja + ' lunas OFFLINE! Akan terkirim pas online.' : meja + ' ' + TT('lunas','lunas') + '! ' + (bayarDipilih === 'Tunai' ? TT('kembalian','Kembalian') + ' ' + FM(kem) : '(' + bayarDipilih + ')');
    setMsgKasir(meja + ' lunas (' + bayarDipilih + ').', false);
  }catch(e){
    setMsgKasir('Gagal memproses pembayaran: ' + e.message, true);
  }finally{
    _sedangLunas = false;
    if(btnLunas){ btnLunas.disabled = false; btnLunas.textContent = TT('lunas','Lunas'); }
  }
}

async function batalOrder(id){
  let o = db.orders.find(x => x.id === id); if(!o || o.status === 'selesai' || o.status === 'batal') return;
  await updDocAman('orders', id, { status: 'batal' });
  if(navigator.onLine) await tulisLogKasir('BATAL_ORDER', o.meja + ' - ' + o.menu + ' x' + o.qty);
  if(!navigator.onLine){ db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'batal' } : x); renderKasir(); } else { await loadAll(renderKasir); }
}

function renderKasir(){
  let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
  document.getElementById('pilihKasirArea').innerHTML = stafList.length ? stafList.map(s => `<button class="btn-ghost ${stafKasirDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafKasir('${escAttr(s.n)}')">${esc(s.n)} ${stafKasirDipilih === s.n ? '•' : ''}</button>`).join('') : '<span class="muted">Belum ada Kasir. Buat di BOS > Rakit.</span>';
  document.getElementById('pilihBayarArea').innerHTML = ['Tunai', 'QRIS', 'Transfer'].map(b => `<button class="btn-ghost ${bayarDipilih === b ? 'is-active' : ''}" onclick="pilihBayar('${b}')">${b} ${bayarDipilih === b ? '•' : ''}</button>`).join('');
  let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal');
  let perMeja = {}; aktif.forEach(o => { if(!perMeja[o.meja]) perMeja[o.meja] = []; perMeja[o.meja].push(o); });
  let entries = Object.entries(perMeja);
  document.getElementById('listKasir').innerHTML = entries.length ? entries.map(([meja, list], idx) => {
    let s = getKasirMeja(meja); let h = hitungMeja(list, s.diskon);
    let kem = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((s.bayar - h.totalAkhir) * 100) / 100) : 0;
    let kurang = bayarDipilih === 'Tunai' ? Math.max(0, Math.round((h.totalAkhir - s.bayar) * 100) / 100) : 0;
    return `<div class="meja-kasir"><h3>${esc(meja)} - ${list.length} item</h3>` + list.map(o => {
      let hd = hargaDiskon(o);
      return `<div class="item"><div><b>${esc(o.menu)} x${o.qty}</b><br><small>Pelayan: ${esc(o.pelayan || '-')} • ${esc(o.status)}${hd.disc > 0 ? ' • <b class="text-danger">Diskon ' + hd.disc + '%</b>' : ''}</small></div><div><b>${FM(hd.total)}</b>${hd.disc > 0 ? `<br><small><s>${FM(hd.hAsli * (o.qty || 1))}</s></small>` : ''}<br><button class="btn-danger" onclick="batalOrder('${o.id}')">${TT('batal','Batal')}</button></div></div>`;
    }).join('') + `<p><b>${TT('subtotal','Subtotal')}: ${FM(h.subDiskon)}</b>${h.diskonMenu > 0 ? ` <span class="text-danger">(${TT('hemat_diskon','Hemat dari diskon menu')} ${FM(h.diskonMenu)})</span>` : ''}</p>` + `<label>${TT('diskon_tambahan','Diskon Tambahan - misal voucher')}</label><input type="number" min="0" step="any" placeholder="0" value="${s.diskon || ''}" oninput="setDiskonMeja('${escAttr(meja)}',this.value,${idx})">` + `<p id="mejaTotal_${idx}" style="font-weight:800">${TT('total','TOTAL')}: ${FM(h.totalAkhir)}</p>` + (bayarDipilih === 'Tunai' ? `<label>${TT('uang_bayar','Uang Bayar')}</label><input id="mejaBayarInput_${idx}" type="number" min="0" step="any" placeholder="0" value="${s.bayar || ''}" oninput="setBayarMeja('${escAttr(meja)}',this.value,${idx})"><div class="row" style="margin-top:6px"><button class="btn-ghost" onclick="setBayarPas('${escAttr(meja)}',${idx})">${TT('pas','Pas')}</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',50,${idx})">50</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',100,${idx})">100</button></div><p id="mejaBayarInfo_${idx}" class="${kurang > 0 ? 'text-danger' : 'text-success'}" style="font-weight:800">${s.bayar > 0 ? (kurang > 0 ? TT('kurang','Kurang') + ' ' + FM(kurang) : TT('kembalian','Kembalian') + ' ' + FM(kem)) : 'Isi uang bayar dulu'}</p>` : `<p class="muted">${bayarDipilih} - tidak perlu kembalian. Tekan Lunas setelah pembayaran diterima.</p>`) + `<div class="row" style="margin-top:8px"><button id="btnLunas_${idx}" class="btn-primary" onclick="selesaiMeja('${escAttr(meja)}',${idx})">${TT('lunas','Lunas')}</button><button class="btn-ghost" onclick="lihatStruk('${escAttr(meja)}')">${TT('struk','Struk')}</button></div></div>`;
  }).join('') : '<p class="muted">Belum ada order. Menunggu Pelayan.</p>';
}

if(!KODE){ location.href = 'masuk.html'; }
else {
  cekLisensiKasir().then(async () => {
    await loadAll(() => {
      if(localStorage.getItem('km_sesi_kasir_' + KODE) === '1'){
        bukaGateKasir();
      }else{
        cekKunciPinKasir();
      }
      renderKasir();
    });
    startPush(renderKasir);
    setTimeout(syncOfflineKasir, 2000);
  }).catch(e => {
    console.log('Lisensi gagal:', e.message);
    let sk = document.getElementById('statusKonek');
    if(sk) sk.innerHTML = 'Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">' + TT('coba_lagi','Coba Lagi') + '</button>';
  });
}
