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
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let tanggalDipilih = '', tanggalDari = '', tanggalSampai = '', kataCari = '';
let laporanTerakhir = { omset:0, order:0, modal:0, untung:0, untungBersih:0, biaya:0, tunai:0, qris:0, transfer:0, top:'-', tanggal:'', batal:0, untungMenuText:'' };
let JATAH = { maxDapur:2, maxPelayan:1, maxKasir:1, maxStafDapur:2, maxMeja:15, maxMenu:9999 };
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
function lisensiHTML(judul, isi, btn){
  return '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">' + judul + '</h2><p style="color:#6b6b6b">' + isi + '</p>' + (btn || '') + '</div></div>';
}
async function cekLisensiBos(){
  LISENSI = await window.cekLisensi(KODE);
  if(!LISENSI){
    document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode warung tidak ditemukan: ' + KODE + '. Daftar pakai Gmail dulu.', '<button id="btnGantiKode" style="width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;border:0;font-weight:650">Ke Daftar</button>');
    document.getElementById('btnGantiKode').onclick = function(){ location.href = 'masuk.html'; };
    throw new Error('Lisensi tidak aktif');
  }
  if(!window.isLisensiAktif(LISENSI)){
    document.body.innerHTML = lisensiHTML(TT('lisensi_tidak_aktif','Lisensi Tidak Aktif'), 'Kode ' + esc(LISENSI.kode_warung) + ' sudah dimatikan.', '');
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.sampai_tanggal){
    let today = window.tanggalLisensiHariIni();
    if(LISENSI.sampai_tanggal < today){
      document.body.innerHTML = lisensiHTML(TT('lisensi_kedaluwarsa','Lisensi Kedaluwarsa'), 'Sampai: ' + esc(LISENSI.sampai_tanggal), '');
      throw new Error('Kedaluarsa');
    }
  }
  function ambilMax(underscore, noUnderscore, def){
    var v = LISENSI[underscore];
    if(v === undefined || v === null || v === '') v = LISENSI[noUnderscore];
    if(v === undefined || v === null || v === '') return def;
    return Number(v) || def;
  }
  JATAH = { maxDapur: ambilMax('max_dapur','maxdapur',2), maxPelayan: ambilMax('max_pelayan','maxpelayan',1), maxKasir: ambilMax('max_kasir','maxkasir',1), maxStafDapur: ambilMax('max_stafdapur','maxstafdapur',2), maxMeja: ambilMax('max_meja','maxmeja',15), maxMenu: ambilMax('max_menu','maxmenu',9999) };
  if(LISENSI.kode_warung && LISENSI.kode_warung !== KODE){
    KODE = LISENSI.kode_warung;
    if(window.setKodeWarung) window.setKodeWarung(KODE);
  }
}
async function ajukanAddon(jenis, jumlahLama, jumlahBaru){
  var labelMap = { pelayan:'Pelayan', kasir:'Kasir', dapur:'Dapur', meja:'Meja' };
  var label = labelMap[jenis] || jenis;
  var paket = 'Tambah ' + label + ' ' + jumlahLama + ' ke ' + jumlahBaru;
  var email = localStorage.getItem('km_email') || '';
  try{
    await dbApp.createRow(DB_ID, colId('addon_requests'), ID.unique(), { kode_warung: KODE, email_pembeli: email, jenis_addon: jenis, paket: paket, jumlah_lama: Number(jumlahLama), jumlah_baru: Number(jumlahBaru), status: 'menunggu', tanggal_bayar: new Date().toISOString() });
  }catch(e){ console.log('Gagal simpan addon', e.message); }
  var pesan = 'Halo, mau tambah ' + label + '\nKode: ' + KODE + '\nPaket: ' + paket + '\nSudah transfer ya';
  window.open('https://wa.me/6287749140953?text=' + encodeURIComponent(pesan), '_blank');
  alert('Pengajuan dikirim, tunggu approve, lalu refresh.');
}
function beliTambah(jenis){
  if(jenis === 'pelayan') return ajukanAddon('pelayan', JATAH.maxPelayan, JATAH.maxPelayan + 1);
  if(jenis === 'kasir') return ajukanAddon('kasir', JATAH.maxKasir, JATAH.maxKasir + 1);
  if(jenis === 'dapur') return ajukanAddon('dapur', JATAH.maxDapur, JATAH.maxDapur + 1);
  if(jenis === 'meja') return ajukanAddon('meja', JATAH.maxMeja, JATAH.maxMeja + 15);
}
function esc(s){ return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function defaultMenuSvg(nama){
  let clean = String(nama || 'M').trim(); let parts = clean.split(/\s+/);
  let init = ((parts[0][0] || 'M') + (parts[1] ? parts[1][0] : (parts[0][1] || ''))).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'MK';
  let isDrink = /teh|kopi|air|jus|sirup|minum|milk|latte|milo|ice|es /i.test(clean);
  let bg = isDrink ? '#e0f2fe' : '#fdfaf3', fg = isDrink ? '#0369a1' : '#8a6d2b', border = isDrink ? '#bae6fd' : '#e8d8b5';
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80" rx="14" fill="${bg}" stroke="${border}" stroke-width="2"/><text x="40" y="47" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="700" fill="${fg}">${init}</text></svg>`;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}
function getMenuImg(nama){
  try{ let map = JSON.parse(localStorage.getItem('km_menu_img_' + KODE) || '{}'); let u = map[String(nama || '').toLowerCase()]; if(u && typeof u === 'string' && u.trim()) return u.trim(); }catch(e){}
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
function parseStok(v){ if(v === null || v === undefined || v === '') return 999; return Math.max(0, Math.floor(toAngka(v))); }
function tanggalJakarta(d){ try{ return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }); }catch(e){ return new Date(d).toISOString().slice(0, 10); } }
function tanggalJakartaHariIni(o){ let d = new Date(); d.setDate(d.getDate() + (o || 0)); return tanggalJakarta(d); }
function tambahHariJakarta(ymd, delta){ let d = new Date(ymd + 'T12:00:00+07:00'); d.setDate(d.getDate() + delta); return tanggalJakarta(d); }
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
async function addDoc(c, d){
  if(!navigator.onLine){ if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'create', _col: c, ...d }); return { $id: 'offline-' + Date.now(), _offline: true }; }
  try{ return await dbApp.createRow(DB_ID, colId(c), ID.unique(), { ...d, kedai: KODE }); }
  catch(e){ if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'create', _col: c, ...d }); return { $id: 'offline-' + Date.now(), _offline: true }; } throw e; }
}
async function delDoc(c, id){
  if(!navigator.onLine){ if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'del', col: c, id: id }); return { _offline: true }; }
  try{ return await dbApp.deleteRow(DB_ID, colId(c), id); }
  catch(e){ if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'del', col: c, id: id }); return { _offline: true }; } throw e; }
}
async function updDoc(c, id, d){
  if(!navigator.onLine){ if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; }
  try{ return await dbApp.updateRow(DB_ID, colId(c), id, d); }
  catch(e){ if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; } throw e; }
}
async function syncOfflineBos(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd') await dbApp.updateRow(DB_ID, colId(item.col), item.id, item.data);
    else if(item && item._type === 'del') await dbApp.deleteRow(DB_ID, colId(item.col), item.id);
    else if(item && item._type === 'create'){ let copy = { ...item }; delete copy._type; delete copy._col; await dbApp.createRow(DB_ID, colId(item._col || 'orders'), ID.unique(), { ...copy, kedai: KODE }); }
    else if(item && item.meja){ await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE }); }
  });
  if(n > 0){ alert(n + ' data offline terkirim.'); await loadAll(() => { renderRakit(); hitungOmset(); }); }
}
window.addEventListener('km-sync', syncOfflineBos);
async function tulisLog(aksi, detail, dari, ke){
  try{ await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), { kedai: KODE, aksi: aksi, detail: detail, oleh: 'BOS', dari: String(dari || ''), ke: String(ke || '') }); }catch(e){ console.log('Log gagal', e.message); }
}
async function loadLogs(){
  let el = document.getElementById('listLog'); if(!el) return; el.innerHTML = TT('loading','Memuat...');
  try{
    let r = await dbApp.listRows(DB_ID, colId('logs'), [ Query.equal('kedai', KODE), Query.limit(100), Query.orderDesc('$createdAt') ]);
    let d = r.rows || r.documents || []; if(!d.length){ el.innerHTML = '<p class="muted">'+TT('belum_ada','Belum ada')+' log.</p>'; return; }
    el.innerHTML = d.map(x => `<div class="item"><div><b>${esc(x.aksi)}</b><br><small>${esc(x.detail)}</small><br><small>${new Date(x.$createdAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} • ${esc(x.oleh)}</small></div></div>`).join('');
  }catch(e){ el.innerHTML = 'Gagal load log: ' + esc(e.message); }
}
function toggleDapurStaf(){
  let p = document.getElementById('inStafPeran').value; let isDapur = p === 'Dapur';
  document.getElementById('rowDapurStaf').style.display = isDapur ? 'flex' : 'none';
  document.getElementById('rowPinStaf').style.display = isDapur ? 'none' : 'flex';
  if(isDapur){ document.getElementById('inStafDapur').innerHTML = db.dapurs.length ? db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') : '<option value="">Buat Dapur Dulu</option>'; }
}
async function loadAll(cb){
  if(_loading){ _pendingCb = cb || _pendingCb; return; }
  _loading = true;
  try{
    let d = await getAll('dapurs'), m = await getAll('menus'), mj = await getAll('mejas'), s = await getAll('stafs'), o = await getAll('orders');
    db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
    db.menus = m.map(x => ({ id: x.$id, n: x.nama, h: toAngka(x.harga), modal: toAngka(x.modal), d: x.dapur, stok: parseStok(x.stok), diskon: Math.min(100, Math.max(0, toAngka(x.diskon))) }));
    db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '', dapur: x.dapur || '' }));
    db.orders = o.map(x => ({ id: x.$id, meja: x.meja, menu: x.menu, qty: Math.max(1, toAngka(x.qty) || 1), status: x.status, created: x.$createdAt, harga: toAngka(x.harga), total: toAngka(x.total), pelayan: x.pelayan || '', kasir: x.kasir || '', bayar: x.bayar || '' }));
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> ' + TT('tersambung','Tersambung') + ' • ' + esc(KODE) + ' • Order: ' + db.orders.length + (navigator.onLine ? '' : ' • ' + TT('offline','OFFLINE'));
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    try{ localStorage.setItem('km_cache_bos_' + KODE, JSON.stringify(db)); }catch(e){}
    updateCekOtomatis();
    if(cb) cb();
  }catch(e){
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_bos_' + KODE) || 'null');
      if(cache && cache.menus){ db = cache; document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> ' + TT('offline','OFFLINE') + ' - pakai data terakhir • ' + esc(KODE); updateCekOtomatis(); if(cb) cb(); }
      else { document.getElementById('statusKonek').innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); }
    }catch(_){ document.getElementById('statusKonek').innerHTML = TT('gagal','Gagal') + ': ' + esc(e.message); }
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
function ambilPin(){
  if(LISENSI && LISENSI.pin_bos) return String(LISENSI.pin_bos);
  let s = localStorage.getItem('pin_bos_' + KODE);
  if(s) return s;
  return '';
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
function tambahGagalPin(){
  let g = parseInt(localStorage.getItem(gagalPinKey()) || '0', 10) + 1;
  localStorage.setItem(gagalPinKey(), String(g));
  if(g >= 5){
    localStorage.setItem(kunciPinKey(), String(Date.now() + 60 * 1000));
    localStorage.setItem(gagalPinKey(), '0');
    cekKunciPin();
    return 0;
  }
  return 5 - g;
}
function bukaGateBos(){
  localStorage.setItem('bos_pin_ok_' + KODE, '1');
  localStorage.setItem('km_sesi_bos_' + KODE, '1');
  localStorage.setItem('peran_dipilih', 'bos');
  document.getElementById('pinGate').classList.add('hidden');
  document.getElementById('bosContent').classList.remove('hidden');
  hitungOmset();
}
async function cekPin(){
  if(cekKunciPin()) return;
  let input = document.getElementById('inputPin').value.trim();
  let pinBetul = ambilPin();
  let bosStafMatch = db.stafs.some(s => s.p === 'Bos' && String(s.pin || '') === input);
  if(!pinBetul && !bosStafMatch){
    if(!input){ document.getElementById('pinError').innerText = 'Buat PIN BOS baru 4 angka dulu, isi di atas.'; return; }
    if(!/^\d{4}$/.test(input)){ document.getElementById('pinError').innerText = 'PIN 4 angka!'; return; }
    try{
      await window.updatePinBos(KODE, input);
      LISENSI.pin_bos = input;
      localStorage.removeItem('pin_bos_' + KODE);
      localStorage.removeItem(gagalPinKey());
      await tulisLog('PIN_BOS_BARU', 'PIN BOS dibuat pertama kali di Appwrite', '', '');
    }catch(e){ document.getElementById('pinError').innerText = 'Gagal simpan PIN: ' + e.message; return; }
    bukaGateBos();
    return;
  }
  if((pinBetul && input === pinBetul) || bosStafMatch){
    localStorage.removeItem(gagalPinKey());
    document.getElementById('pinError').innerText = '';
    bukaGateBos();
  } else {
    let sisa = tambahGagalPin();
    if(sisa === 0) document.getElementById('pinError').innerText = 'Salah 5 kali. Terkunci 1 menit.';
    else document.getElementById('pinError').innerText = 'PIN salah! Sisa ' + sisa + 'x.';
    document.getElementById('inputPin').value = '';
  }
}
async function gantiPin(){
  let b = document.getElementById('pinBaru').value.trim();
  if(!/^\d{4}$/.test(b)) return alert('PIN 4 angka!');
  if(!confirm('Tukar PIN BOS jadi "'+b+'"? Semua HP ikut PIN baru ini.')) return;
  try{
    await window.updatePinBos(KODE, b);
    LISENSI.pin_bos = b;
    localStorage.removeItem('pin_bos_' + KODE);
    localStorage.removeItem(gagalPinKey());
    await tulisLog('GANTI_PIN_BOS', 'PIN BOS ditukar', '', '');
    document.getElementById('pinInfo').innerText = 'PIN baru disimpan di Appwrite.';
    document.getElementById('pinBaru').value = '';
  }catch(e){ alert('Gagal ganti PIN: ' + e.message); }
}
function tampilLupaPin(){
  let box = document.getElementById('boxLupaPin');
  box.classList.toggle('hidden');
  let emailSimpan = localStorage.getItem('km_email') || '';
  if(emailSimpan && !document.getElementById('emailLupaPin').value) document.getElementById('emailLupaPin').value = emailSimpan;
}
async function kirimOtpLupaPin(){
  let email = document.getElementById('emailLupaPin').value.trim().toLowerCase();
  if(!email){ alert('Isi Email dulu'); return; }
  try{
    let lis = await window.cekLisensiByEmail(email);
    if(!lis || lis.kode_warung !== KODE){ alert('Email ini bukan pemilik warung ini.'); return; }
    await window.OTP.kirimOTP(email);
    document.getElementById('lupaPinInfo').innerText = 'OTP dikirim ke ' + email;
  }catch(e){ alert(e.message); }
}
async function resetPinLupa(){
  let otp = document.getElementById('otpLupaPin').value.trim();
  let pinBaru = document.getElementById('pinBaruLupa').value.trim();
  let email = document.getElementById('emailLupaPin').value.trim().toLowerCase();
  if(!/^\d{4}$/.test(pinBaru)){ alert('PIN Baru 4 angka!'); return; }
  if(!otp){ alert('Isi OTP dulu'); return; }
  try{
    let userId = localStorage.getItem('km_otp_userid');
    let res = await fetch(window.WARUNG_CONFIG.APPWRITE_ENDPOINT + '/account/sessions/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': window.WARUNG_CONFIG.APPWRITE_PROJECT },
      body: JSON.stringify({ userId: userId, secret: otp })
    });
    if(!res.ok) throw new Error('OTP salah / kedaluarsa');
    let lis = await window.cekLisensiByEmail(email);
    if(!lis || lis.kode_warung !== KODE) throw new Error('Email bukan pemilik warung ini.');
    await window.updatePinBos(KODE, pinBaru);
    LISENSI.pin_bos = pinBaru;
    localStorage.removeItem(gagalPinKey());
    localStorage.removeItem(kunciPinKey());
    await tulisLog('RESET_PIN_LUPA', 'PIN BOS direset via OTP Email', '', '');
    alert('PIN baru disimpan. Silakan masuk pakai PIN baru.');
    document.getElementById('boxLupaPin').classList.add('hidden');
    document.getElementById('inputPin').value = '';
  }catch(e){ alert(e.message); }
}
setTimeout(cekKunciPin, 500);
function gantiTabBos(t){
  var map={dashboard:'bosDashboard',rakit:'bosRakit',pengaturan:'bosPengaturan',log:'bosLog'};
  Object.keys(map).forEach(function(k){ var el=document.getElementById(map[k]); if(el) el.classList.toggle('hidden', k!==t); });
  ['sideDashboard','sideRakit','sidePengaturan','sideLog','barDashboard','barRakit','barPengaturan'].forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.remove('active'); });
  var act={dashboard:['sideDashboard','barDashboard'],rakit:['sideRakit','barRakit'],pengaturan:['sidePengaturan','barPengaturan'],log:['sideLog']};
  (act[t]||[]).forEach(function(id){ var e=document.getElementById(id); if(e) e.classList.add('active'); });
  if(typeof tutupStart === 'function') tutupStart();
  if(t === 'dashboard') hitungOmset(); if(t === 'rakit') renderRakit(); if(t === 'pengaturan') renderQR(); if(t === 'log') loadLogs();
}
function terapkanTanggal(){ let v = document.getElementById('filterTanggal').value; if(!v) return alert(TT('pilih','Pilih') + ' tanggal!'); tanggalDipilih = v; tanggalDari = ''; tanggalSampai = ''; hitungOmset(); }
function terapkanRentang(){ let d = document.getElementById('filterDari').value, s = document.getElementById('filterSampai').value; if(!d || !s) return alert('Isi Dari & Sampai!'); if(d > s) return alert('Tanggal Dari tidak boleh lebih besar dari Sampai!'); tanggalDari = d; tanggalSampai = s; tanggalDipilih = ''; hitungOmset(); }
function resetTanggal(){ tanggalDipilih = ''; tanggalDari = ''; tanggalSampai = ''; kataCari = ''; document.getElementById('filterTanggal').value = ''; document.getElementById('filterDari').value = ''; document.getElementById('filterSampai').value = ''; document.getElementById('inputCari').value = ''; hitungOmset(); }
function ambilBiaya(t){ try{ let j = JSON.parse(localStorage.getItem('biaya_' + KODE + '_' + t) || '{}'); return { gaji: Math.max(0, toAngka(j.gaji)), listrik: Math.max(0, toAngka(j.listrik)), sewa: Math.max(0, toAngka(j.sewa)), lain: Math.max(0, toAngka(j.lain)) }; }catch(e){ return { gaji: 0, listrik: 0, sewa: 0, lain: 0 }; } }
function simpanBiaya(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let t = tanggalDipilih || tanggalJakartaHariIni(0);
  let d = { gaji: Math.max(0, toAngka(document.getElementById('biayaGaji').value)), listrik: Math.max(0, toAngka(document.getElementById('biayaListrik').value)), sewa: Math.max(0, toAngka(document.getElementById('biayaSewa').value)), lain: Math.max(0, toAngka(document.getElementById('biayaLain').value)) };
  localStorage.setItem('biaya_' + KODE + '_' + t, JSON.stringify(d)); hitungOmset();
}
function simpanTarget(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let v = toAngka(document.getElementById('inputTarget').value); if(v <= 0) return alert('Isi target lebih dari 0!'); localStorage.setItem('target_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0)), v); hitungOmset();
}
function simpanKas(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let k = 'harian_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0));
  let aRaw = document.getElementById('inputKasAwal').value; let fRaw = document.getElementById('inputKasFisik').value;
  if(aRaw !== '') localStorage.setItem('kasAwal_' + k, Math.max(0, toAngka(aRaw)));
  if(fRaw !== '') localStorage.setItem('kasFisik_' + k, Math.max(0, toAngka(fRaw)));
  hitungOmset();
}
function cariOrder(){ kataCari = document.getElementById('inputCari').value.trim().toLowerCase(); hitungOmset(); }
function resetCari(){ kataCari = ''; document.getElementById('inputCari').value = ''; hitungOmset(); }
function teksLaporan(){
  let l = laporanTerakhir;
  return 'LAPORAN ' + KODE + '\nTanggal: ' + l.tanggal + '\nOmset: ' + FM(l.omset) + '\nOrder: ' + l.order + '\nModal: ' + FM(l.modal) + '\nUntung Kotor: ' + FM(l.untung) + '\nBiaya: ' + FM(l.biaya) + '\nUntung Bersih: ' + FM(l.untungBersih) + '\nTunai: ' + FM(l.tunai) + '\nQRIS: ' + FM(l.qris) + '\nTransfer: ' + FM(l.transfer) + '\nMenu Laku: ' + l.top + '\n' + l.untungMenuText + 'Batal: ' + l.batal;
}
function kirimWaBos(){ let no = document.getElementById('inputWaBos').value.trim().replace(/[^0-9]/g, ''); if(!no) return alert('Isi nomor WA!'); localStorage.setItem('wa_bos_' + KODE, no); window.open('https://wa.me/' + no + '?text=' + encodeURIComponent(teksLaporan()), '_blank'); }
async function salinLaporan(){
  let teks = teksLaporan(); let info = document.getElementById('salinInfo');
  try{ if(navigator.clipboard && navigator.clipboard.writeText){ await navigator.clipboard.writeText(teks); if(info) info.innerText = 'Tersalin!'; return; } }catch(e){}
  try{
    let ta = document.createElement('textarea'); ta.value = teks; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = document.execCommand('copy'); document.body.removeChild(ta);
    if(ok){ if(info) info.innerText = 'Tersalin!'; }else{ alert('Gagal menyalin otomatis. Gunakan tombol Print atau WhatsApp.'); }
  }catch(e){ alert('Gagal menyalin: ' + e.message); }
}
async function arsipLama(){
  let b = new Date(); b.setDate(b.getDate() - 30); let lama = db.orders.filter(o => o.status === 'batal' && new Date(o.created) < b);
  if(!lama.length) return alert('Tidak ada order BATAL >30 hari. Order SELESAI tidak bisa dihapus, itu arsip omset.');
  if(!confirm('Hapus ' + lama.length + ' order BATAL?')) return;
  for(let o of lama) await delDoc('orders', o.id); await tulisLog('ARSIP_BATAL', 'Hapus ' + lama.length + ' order batal >30 hari', '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function loadTemplate(t){
  if(!confirm('Timpa semua data?')) return;
  for(let x of db.dapurs) await delDoc('dapurs', x.id); for(let x of db.menus) await delDoc('menus', x.id); for(let x of db.mejas) await delDoc('mejas', x.id); for(let x of db.stafs) await delDoc('stafs', x.id); for(let x of db.orders) await delDoc('orders', x.id);
  let pinBosTemplate = (LISENSI && LISENSI.pin_bos) ? String(LISENSI.pin_bos) : '';
  let data = t === 'kopi' ? { dapurs: ['Bar Kopi', 'Dapur Snack'], menus: [ { n: 'Kopi Hitam', h: 8000, modal: 4000, d: 'Bar Kopi' }, { n: 'Es Kopi Susu', h: 15000, modal: 7000, d: 'Bar Kopi' }, { n: 'Roti Bakar', h: 10000, modal: 5000, d: 'Dapur Snack' } ], mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Take Away'], stafs: [ { n: 'Bos', p: 'Bos', pin: pinBosTemplate, dapur: '' }, { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' } ] } : { dapurs: ['Dapur Gorengan', 'Dapur Minuman'], menus: [ { n: 'Ayam Geprek', h: 18000, modal: 10000, d: 'Dapur Gorengan' }, { n: 'Nasi Goreng', h: 15000, modal: 8000, d: 'Dapur Gorengan' }, { n: 'Es Teh', h: 5000, modal: 2000, d: 'Dapur Minuman' } ], mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Meja 4', 'Meja 5', 'Take Away'], stafs: [ { n: 'Bos', p: 'Bos', pin: pinBosTemplate, dapur: '' }, { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' }, { n: 'Ani', p: 'Pelayan', pin: '2222', dapur: '' }, { n: 'Kasir', p: 'Kasir', pin: '3333', dapur: '' }, { n: 'Dedi', p: 'Dapur', pin: '4444', dapur: 'Dapur Gorengan' } ] };
  if(t === 'kosong') data = { dapurs: [], menus: [], mejas: [], stafs: [] };
  for(let v of data.dapurs) await addDoc('dapurs', { nama: v }); for(let m of data.menus) await addDoc('menus', { nama: m.n, harga: m.h, modal: m.modal, dapur: m.d, kategori: 'Makanan', stok: 999, diskon: 0 }); for(let v of data.mejas) await addDoc('mejas', { nama: v }); for(let s of data.stafs) await addDoc('stafs', { nama: s.n, peran: s.p, pin: s.pin || '1111', dapur: s.dapur || '' });
  await tulisLog('LOAD_TEMPLATE', 'Template ' + t, '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function tambah(k){
  if(k === 'dapurs'){
    if(db.dapurs.length >= JATAH.maxDapur){ if(confirm('Jatah Dapur habis (' + db.dapurs.length + '/' + JATAH.maxDapur + '). Beli tambah?')) beliTambah('dapur'); return; }
    let v = document.getElementById('inDapur').value.trim(); if(!v) return; if(db.dapurs.some(d => d.nama.toLowerCase() === v.toLowerCase())) return alert('Nama dapur "' + v + '" sudah ada!'); await addDoc('dapurs', { nama: v }); await tulisLog('TAMBAH_DAPUR', v, '', ''); document.getElementById('inDapur').value = '';
  }
  if(k === 'mejas'){
    if(db.mejas.length >= JATAH.maxMeja){ if(confirm('Jatah Meja habis (' + db.mejas.length + '/' + JATAH.maxMeja + '). Beli tambah?')) beliTambah('meja'); return; }
    let v = document.getElementById('inMeja').value.trim(); if(!v) return; if(db.mejas.some(m => m.nama.toLowerCase() === v.toLowerCase())) return alert('Nama meja "' + v + '" sudah ada!'); await addDoc('mejas', { nama: v }); await tulisLog('TAMBAH_MEJA', v, '', ''); document.getElementById('inMeja').value = '';
  }
  if(k === 'stafs'){
    let v = document.getElementById('inStaf').value.trim(); let p = document.getElementById('inStafPeran').value; if(!v) return;
    let pin = p === 'Dapur' ? document.getElementById('inStafPinDapur').value.trim() : document.getElementById('inStafPin').value.trim();
    let dapurStaf = p === 'Dapur' ? document.getElementById('inStafDapur').value : '';
    if(!/^\d{4}$/.test(pin)) return alert(TT('pin_wajib_4','PIN Staf wajib 4 angka!')); if(p === 'Dapur' && !dapurStaf) return alert('Pilih Dapur untuk staf ini!');
    let hitung = db.stafs.filter(s => s.p === p).length; let max = p === 'Pelayan' ? JATAH.maxPelayan : p === 'Kasir' ? JATAH.maxKasir : p === 'Dapur' ? JATAH.maxStafDapur : 99;
    if(hitung >= max){ if(p === 'Pelayan' || p === 'Kasir'){ if(confirm('Jatah ' + p + ' habis (' + hitung + '/' + max + '). Beli tambah?')) beliTambah(p.toLowerCase()); } else { alert('Jatah ' + p + ' habis (' + hitung + '/' + max + '). Hubungi Developer.'); } return; }
    if(db.stafs.some(s => s.p === p && s.pin === pin)) return alert('PIN ' + pin + ' sudah dipakai staf ' + p + ' lain.');
    await addDoc('stafs', { nama: v, peran: p, pin: pin, dapur: dapurStaf }); document.getElementById('inStaf').value = '';
    if(p === 'Dapur') document.getElementById('inStafPinDapur').value = ''; else document.getElementById('inStafPin').value = '';
    await tulisLog('TAMBAH_STAF', v + ' - ' + p + (dapurStaf ? ' - ' + dapurStaf : ''), '', '');
  }
  if(k === 'menus'){
    if(db.menus.length >= JATAH.maxMenu) return alert('Jatah Menu habis (' + JATAH.maxMenu + '). Hubungi Developer.');
    let n = document.getElementById('inMenuNama').value.trim();
    let h = toAngka(document.getElementById('inMenuHarga').value);
    let mo = Math.max(0, toAngka(document.getElementById('inMenuModal').value));
    let d = document.getElementById('inMenuDapur').value;
    if(!n || h <= 0) return alert('Isi nama & harga jual (> 0)!'); if(!d) return alert('Buat Dapur dulu!'); if(db.menus.some(m => m.n.toLowerCase() === n.toLowerCase())) return alert('Nama menu "' + n + '" sudah ada!');
    let stokEl = document.getElementById('inMenuStok');
    let discEl = document.getElementById('inMenuDiskon');
    let imgEl = document.getElementById('inMenuGambar');
    let stok = stokEl && stokEl.value !== '' ? parseInt(stokEl.value, 10) : 50;
    if(isNaN(stok) || stok < 0) return alert('Stok awal tidak valid!');
    let disc = discEl && discEl.value !== '' ? parseInt(discEl.value, 10) : 0;
    if(isNaN(disc) || disc < 0 || disc > 100) return alert('Diskon harus 0 - 100%!');
    if(imgEl && imgEl.value.trim()) setMenuImg(n, imgEl.value.trim());
    await addDoc('menus', { nama: n, harga: Math.round(h), modal: Math.round(mo), dapur: d, kategori: 'Makanan', stok: stok, diskon: disc }); await tulisLog('TAMBAH_MENU', n + ' harga ' + FM(h) + ' stok ' + stok + ' diskon ' + disc + '%', '', '');
    document.getElementById('inMenuNama').value = ''; document.getElementById('inMenuHarga').value = ''; document.getElementById('inMenuModal').value = '';
    if(stokEl) stokEl.value = ''; if(discEl) discEl.value = ''; if(imgEl) imgEl.value = '';
  }
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function hapus(k, id){
  if(!confirm(TT('hapus','Hapus') + '?')) return; let nama = '', lama = '';
  if(k === 'menus'){ let m = db.menus.find(x => x.id === id); if(m){ nama = m.n; lama = FM(m.h); } }
  if(k === 'dapurs'){ let m = db.dapurs.find(x => x.id === id); if(m) nama = m.nama; }
  if(k === 'mejas'){ let m = db.mejas.find(x => x.id === id); if(m) nama = m.nama; }
  if(k === 'stafs'){ let m = db.stafs.find(x => x.id === id); if(m) nama = m.n; }
  await delDoc(k, id); await tulisLog('HAPUS_' + k.toUpperCase(), nama + ' ' + lama, '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function editMenu(id){
  let l = db.menus.find(x => x.id === id); if(!l) return;
  let nama = prompt('Nama:', l.n); if(nama === null || !nama.trim()) return;
  let hRaw = prompt('Harga:', l.h); if(hRaw === null) return; let h = toAngka(hRaw); if(isNaN(h) || h <= 0) return alert('Harga harus lebih dari 0!');
  let moRaw = prompt('Modal:', l.modal || 0); if(moRaw === null) return; let mo = Math.max(0, toAngka(moRaw));
  let stokRaw = prompt('Stok:', l.stok); if(stokRaw === null) return; let stok = parseInt(stokRaw, 10); if(isNaN(stok) || stok < 0) return alert('Stok tidak valid!');
  let discRaw = prompt('Diskon %:', l.diskon || 0); if(discRaw === null) return; let disc = parseInt(discRaw, 10); if(isNaN(disc) || disc < 0 || disc > 100) return alert('Diskon harus 0 - 100%!');
  let d = prompt('Dapur:', l.d); if(d === null || !d.trim()) return;
  await updDoc('menus', id, { nama: nama.trim(), harga: Math.round(h), modal: Math.round(mo), dapur: d.trim(), stok: stok, diskon: disc });
  await tulisLog('EDIT_MENU', l.n + ' harga ' + l.h + ' -> ' + h + ' modal ' + l.modal + ' -> ' + mo + ' stok ' + l.stok + ' -> ' + stok + ' diskon ' + l.diskon + '% -> ' + disc + '% dapur ' + l.d + ' -> ' + d.trim(), String(l.h), String(h));
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function tambahStok(id){
  let l = db.menus.find(x => x.id === id); if(!l) return; let raw = prompt('Tambah stok ' + l.n + ' sebanyak?', '20'); if(raw === null) return; let t = parseInt(raw, 10); if(isNaN(t) || t <= 0) return alert('Jumlah stok harus lebih dari 0!');
  let baru = (l.stok || 0) + t; await updDoc('menus', id, { stok: baru }); await tulisLog('TAMBAH_STOK', l.n + ' stok ' + l.stok + ' -> ' + baru + ' (+' + t + ')', '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function editStaf(id){
  let s = db.stafs.find(x => x.id === id); if(!s) return; let pin = prompt('PIN baru untuk ' + s.n + ' (' + s.p + '):', s.pin || ''); if(pin === null) return; pin = pin.trim(); if(!/^\d{4}$/.test(pin)) return alert(TT('pin_wajib_4','PIN 4 angka!'));
  if(db.stafs.some(x => x.id !== id && x.p === s.p && x.pin === pin)) return alert('PIN ' + pin + ' sudah dipakai staf ' + s.p + ' lain.');
  let dapur = s.dapur || ''; if(s.p === 'Dapur'){ dapur = prompt('Dapur untuk ' + s.n + ':', s.dapur || ''); if(dapur === null || !dapur.trim()) return alert('Dapur wajib diisi untuk staf Dapur!'); dapur = dapur.trim(); }
  await updDoc('stafs', id, { pin: pin, dapur: dapur }); await tulisLog('EDIT_STAF', s.n + ' PIN diubah' + (dapur ? ', dapur -> ' + dapur : ''), '', ''); await loadAll(() => { renderRakit(); hitungOmset(); });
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
  let c1 = document.getElementById('cek'); let c2 = document.getElementById('cek2'); if(c1) c1.innerText = msg; if(c2) c2.innerText = msg;
}
function renderRakit(){
  if(!document.getElementById('countDapur')) return;
  document.getElementById('countDapur').innerText = db.dapurs.length + ' / ' + JATAH.maxDapur + ' Dapur';
  document.getElementById('countMenu').innerText = db.menus.length + ' Menu';
  document.getElementById('countMeja').innerText = db.mejas.length + ' Meja';
  document.getElementById('countStaf').innerText = db.stafs.length + ' Staf';
  let jD = document.getElementById('infoJatahDapur'); if(jD) jD.innerHTML = 'Jatah: ' + db.dapurs.length + '/' + JATAH.maxDapur + ' Dapur. ' + (db.dapurs.length >= JATAH.maxDapur ? '<button class="btn-ghost" onclick="beliTambah(\'dapur\')">🔒 Beli Tambah</button>' : '');
  let jS = document.getElementById('infoJatahStaf');
  if(jS){ let p = db.stafs.filter(s => s.p === 'Pelayan').length, k = db.stafs.filter(s => s.p === 'Kasir').length, d = db.stafs.filter(s => s.p === 'Dapur').length; jS.innerHTML = 'Jatah: Pelayan ' + p + '/' + JATAH.maxPelayan + ' ' + (p >= JATAH.maxPelayan ? '<button class="btn-ghost" onclick="beliTambah(\'pelayan\')">🔒 Beli Tambah</button>' : '') + ' • Kasir ' + k + '/' + JATAH.maxKasir + ' ' + (k >= JATAH.maxKasir ? '<button class="btn-ghost" onclick="beliTambah(\'kasir\')">🔒 Beli Tambah</button>' : '') + ' • Dapur ' + d + '/' + JATAH.maxStafDapur; }
  let jM = document.getElementById('infoJatahMeja'); if(jM) jM.innerHTML = 'Jatah: ' + db.mejas.length + '/' + JATAH.maxMeja + ' Meja. ' + (db.mejas.length >= JATAH.maxMeja ? '<button class="btn-ghost" onclick="beliTambah(\'meja\')">🔒 Beli Tambah</button>' : '');
  document.getElementById('listDapur').innerHTML = db.dapurs.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('dapurs','${x.id}')">${TT('hapus','Hapus')}</button></div>`).join('');
  document.getElementById('listMenu').innerHTML = db.menus.map(x => `<div class="item"><div style="display:flex;align-items:center;gap:10px"><img src="${esc(getMenuImg(x.n))}" alt="${esc(x.n)}" style="width:42px;height:42px;border-radius:8px;object-fit:cover;border:1px solid #e8e2d9" onerror="this.onerror=null;this.src='${esc(defaultMenuSvg(x.n))}'"><div><b>${esc(x.n)} ${x.diskon > 0 ? '<span class="text-danger">- ' + x.diskon + '%</span>' : ''}</b><br><small>${FM(x.h)} • Modal ${FM(x.modal || 0)} • ${esc(x.d)} • Stok: <b class="${x.stok <= 5 ? 'text-danger' : 'text-success'}">${x.stok}</b>${x.stok === 0 ? ' ' + TT('stok_habis','HABIS') : x.stok <= 5 ? ' ' + TT('stok_mau_habis','MAU HABIS') : ''}</small></div></div><div class="aksi"><button class="btn-primary" onclick="tambahStok('${x.id}')">${TT('tambah_stok','+Stok')}</button><button class="btn-ghost" onclick="editMenu('${x.id}')">${TT('edit','Edit')}</button><button class="btn-ghost" onclick="hapus('menus','${x.id}')">${TT('hapus','Hapus')}</button></div></div>`).join('');
  document.getElementById('listMeja').innerHTML = db.mejas.map(x => `<div class="item"><b>${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('mejas','${x.id}')">${TT('hapus','Hapus')}</button></div>`).join('');
  document.getElementById('listStaf').innerHTML = db.stafs.map(x => `<div class="item"><div><b>${esc(x.n)}</b><br><small>${esc(x.p)} ${x.dapur ? '• ' + esc(x.dapur) : ''} • PIN: <b>${esc(x.pin || '-')}</b></small></div><div class="aksi"><button class="btn-ghost" onclick="editStaf('${x.id}')">Edit PIN/Dapur</button><button class="btn-ghost" onclick="hapus('stafs','${x.id}')">${TT('hapus','Hapus')}</button></div></div>`).join('');
  document.getElementById('inMenuDapur').innerHTML = db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') || '<option value="">Buat Dapur Dulu</option>';
  toggleDapurStaf(); updateCekOtomatis();
}
function baseUrl(){ let u = location.href; return u.substring(0, u.lastIndexOf('/') + 1); }
function qrItems(){
  let items = [];
  db.dapurs.forEach(d => { items.push({ judul: d.nama, sub: 'DAPUR • ' + d.nama, url: baseUrl() + 'dapur.html?kode=' + encodeURIComponent(KODE) + '&dapur=' + encodeURIComponent(d.nama) + '&lock=1' }); });
  items.push({ judul: 'KASIR', sub: 'KASIR • ' + KODE, url: baseUrl() + 'kasir.html?kode=' + encodeURIComponent(KODE) + '&lock=1' });
  items.push({ judul: 'PELAYAN', sub: 'PELAYAN • ' + KODE, url: baseUrl() + 'pelayan.html?kode=' + encodeURIComponent(KODE) + '&lock=1' });
  return items;
}
function renderQR(){
  let el = document.getElementById('qrList'); if(!el) return; let items = qrItems();
  el.innerHTML = items.map((it, i) => `<div class="qr-card" id="qrCard${i}"><h3 style="margin:0">${esc(it.judul)}</h3><p class="muted" style="margin:4px 0">${esc(it.sub)}<br><small>${esc(KODE)}</small></p><div class="qr-box" id="qrBox${i}"></div><p class="muted" style="font-size:11px;word-break:break-all">${esc(it.url)}</p><button class="btn-primary no-print" onclick="printSatuQR(${i})">${TT('print_ini','Print Ini')}</button></div>`).join('');
  items.forEach((it, i) => { let box = document.getElementById('qrBox' + i); if(box){ box.innerHTML = ''; if(typeof QR
