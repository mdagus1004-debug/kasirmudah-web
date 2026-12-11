const CFG = window.WARUNG_CONFIG;
const { Client, TablesDB, ID, Query } = Appwrite;
const client = new Client().setEndpoint(CFG.APPWRITE_ENDPOINT).setProject(CFG.APPWRITE_PROJECT);
const dbApp = new TablesDB(client);
const DB_ID = CFG.DB_ID;
const COL = CFG.COL;
function colId(k){ return COL[k] || k; }
let KODE = '';
if (window.getKodeWarung) {
  KODE = window.getKodeWarung();
} else {
  let params = new URLSearchParams(location.search);
  KODE = (params.get('kode') || localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '').trim().toUpperCase().replace(/["\\]/g, '');
  if (KODE && KODE.indexOf('KM-') !== 0 && KODE !== 'BOS-MASTER-1') KODE = '';
}
if(KODE){
  localStorage.setItem('km_kode_warung', KODE);
  localStorage.setItem('kode_warung', KODE);
}
let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let tanggalDipilih = '', tanggalDari = '', tanggalSampai = '', kataCari = '';
let laporanTerakhir = { omset:0, order:0, modal:0, untung:0, untungBersih:0, biaya:0, tunai:0, qris:0, transfer:0, top:'-', tanggal:'', batal:0, untungMenuText:'' };
let JATAH = { maxDapur:1, maxPelayan:2, maxKasir:1, maxStafDapur:2, maxMeja:10, maxMenu:50 };
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
async function cekLisensiBos(){
  LISENSI = await window.cekLisensi(KODE);
  if(!LISENSI){
    document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif"><h2>Lisensi Tidak Aktif</h2><p>Kode warung tidak ditemukan: ' + KODE + '. Daftar pakai Gmail dulu.</p><button id="btnGantiKode" style="padding:12px;border-radius:10px">Ke Daftar</button></div>';
    document.getElementById('btnGantiKode').onclick = function(){ location.href = 'masuk.html'; };
    throw new Error('Lisensi tidak aktif');
  }
  if(!window.isLisensiAktif(LISENSI)){
    document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif"><h2>Lisensi Tidak Aktif</h2><p>Kode ' + esc(LISENSI.kode_warung) + ' sudah dimatikan.</p></div>';
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.sampai_tanggal){
    let today = window.tanggalLisensiHariIni();
    if(LISENSI.sampai_tanggal < today){
      document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif"><h2>Lisensi Kedaluarsa</h2><p>Sampai: ' + esc(LISENSI.sampai_tanggal) + '</p></div>';
      throw new Error('Kedaluarsa');
    }
  }
  JATAH = {
    maxDapur: Number(LISENSI.maxdapur || 1),
    maxPelayan: Number(LISENSI.maxpelayan || 2),
    maxKasir: Number(LISENSI.maxkasir || 1),
    maxStafDapur: Number(LISENSI.maxstafdapur || 2),
    maxMeja: Number(LISENSI.maxmeja || 10),
    maxMenu: Number(LISENSI.maxmenu || 50)
  };
  KODE = LISENSI.kode_warung;
  localStorage.setItem('km_kode_warung', KODE);
  localStorage.setItem('kode_warung', KODE);
}
function esc(s){
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function toAngka(v){
  if(v === null || v === undefined || v === '') return 0;
  let n = parseInt(String(v).replace(/[^0-9-]/g, ''), 10);
  return isNaN(n) ? 0 : n;
}
function parseStok(v){
  if(v === null || v === undefined || v === '') return 999;
  return Math.max(0, toAngka(v));
}
function tanggalJakarta(d){
  try{
    return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  }catch(e){
    return new Date(d).toISOString().slice(0, 10);
  }
}
function tanggalJakartaHariIni(o){
  let d = new Date();
  d.setDate(d.getDate() + (o || 0));
  return tanggalJakarta(d);
}
function tambahHariJakarta(ymd, delta){
  let d = new Date(ymd + 'T12:00:00+07:00');
  d.setDate(d.getDate() + delta);
  return tanggalJakarta(d);
}
async function getAll(c){
  let s = [], o = 0;
  while(true){
    try{
      const r = await dbApp.listRows(DB_ID, colId(c), [
        Query.equal('kedai', KODE),
        Query.limit(100),
        Query.offset(o),
        Query.orderDesc('$createdAt')
      ]);
      let docs = r.rows || r.documents || [];
      s = s.concat(docs);
      if(docs.length < 100) break;
      o += 100;
      if(o > 10000) break;
    }catch(e){
      break;
    }
  }
  return s;
}
async function addDoc(c, d){
  if(!navigator.onLine){
    if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'create', _col: c, ...d });
    return { $id: 'offline-' + Date.now(), _offline: true };
  }
  try{ return await dbApp.createRow(DB_ID, colId(c), ID.unique(), { ...d, kedai: KODE }); }
  catch(e){
    if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'create', _col: c, ...d }); return { $id: 'offline-' + Date.now(), _offline: true }; }
    throw e;
  }
}
async function delDoc(c, id){
  if(!navigator.onLine){
    if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'del', col: c, id: id });
    return { _offline: true };
  }
  try{ return await dbApp.deleteRow(DB_ID, colId(c), id); }
  catch(e){
    if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'del', col: c, id: id }); return { _offline: true }; }
    throw e;
  }
}
async function updDoc(c, id, d){
  if(!navigator.onLine){
    if(window.simpanOrderOffline) window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d });
    return { _offline: true };
  }
  try{ return await dbApp.updateRow(DB_ID, colId(c), id, d); }
  catch(e){
    if(!navigator.onLine && window.simpanOrderOffline){ window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d }); return { _offline: true }; }
    throw e;
  }
}
async function syncOfflineBos(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd') await dbApp.updateRow(DB_ID, colId(item.col), item.id, item.data);
    else if(item && item._type === 'del') await dbApp.deleteRow(DB_ID, colId(item.col), item.id);
    else if(item && item._type === 'create'){
      let copy = { ...item }; delete copy._type; delete copy._col;
      await dbApp.createRow(DB_ID, colId(item._col || 'orders'), ID.unique(), { ...copy, kedai: KODE });
    } else if(item && item.meja){
      await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE });
    }
  });
  if(n > 0){ alert('✅ ' + n + ' data offline terkirim.'); await loadAll(() => { renderRakit(); hitungOmset(); }); }
}
window.addEventListener('online', syncOfflineBos);
window.addEventListener('km-sync', syncOfflineBos);
async function tulisLog(aksi, detail, dari, ke){
  try{
    await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), {
      kedai: KODE,
      aksi: aksi,
      detail: detail,
      oleh: 'BOS',
      dari: String(dari || ''),
      ke: String(ke || '')
    });
  }catch(e){
    console.log('Log gagal', e.message);
  }
}
async function loadLogs(){
  let el = document.getElementById('listLog');
  if(!el) return;
  el.innerHTML = 'Memuat...';
  try{
    let r = await dbApp.listRows(DB_ID, colId('logs'), [
      Query.equal('kedai', KODE),
      Query.limit(100),
      Query.orderDesc('$createdAt')
    ]);
    let d = r.rows || r.documents || [];
    if(!d.length){
      el.innerHTML = '<p class="muted">Belum ada log.</p>';
      return;
    }
    el.innerHTML = d.map(x => `<div class="item"><div><b>${esc(x.aksi)}</b><br><small>${esc(x.detail)}</small><br><small>${new Date(x.$createdAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} • ${esc(x.oleh)}</small></div></div>`).join('');
  }catch(e){
    el.innerHTML = 'Gagal load log: ' + esc(e.message);
  }
}
function toggleDapurStaf(){
  let p = document.getElementById('inStafPeran').value;
  let isDapur = p === 'Dapur';
  document.getElementById('rowDapurStaf').style.display = isDapur ? 'flex' : 'none';
  document.getElementById('rowPinStaf').style.display = isDapur ? 'none' : 'flex';
  if(isDapur){
    document.getElementById('inStafDapur').innerHTML = db.dapurs.length
      ? db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('')
      : '<option value="">Buat Dapur Dulu</option>';
  }
}
async function loadAll(cb){
  if(_loading){
    _pendingCb = cb || _pendingCb;
    return;
  }
  _loading = true;
  try{
    let d = await getAll('dapurs'),
        m = await getAll('menus'),
        mj = await getAll('mejas'),
        s = await getAll('stafs'),
        o = await getAll('orders');
    db.dapurs = d.map(x => ({ id: x.$id, nama: x.nama }));
    db.menus = m.map(x => ({
      id: x.$id,
      n: x.nama,
      h: toAngka(x.harga),
      modal: toAngka(x.modal),
      d: x.dapur,
      stok: parseStok(x.stok),
      diskon: Math.min(100, Math.max(0, toAngka(x.diskon)))
    }));
    db.mejas = mj.map(x => ({ id: x.$id, nama: x.nama }));
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran, pin: x.pin || '', dapur: x.dapur || '' }));
    db.orders = o.map(x => ({
      id: x.$id,
      meja: x.meja,
      menu: x.menu,
      qty: Math.max(1, toAngka(x.qty) || 1),
      status: x.status,
      created: x.$createdAt,
      harga: toAngka(x.harga),
      total: toAngka(x.total),
      pelayan: x.pelayan || '',
      kasir: x.kasir || '',
      bayar: x.bayar || ''
    }));
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> Tersambung • ' + esc(KODE) + ' • Order: ' + db.orders.length + (navigator.onLine ? '' : ' • OFFLINE');
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    try{ localStorage.setItem('km_cache_bos_' + KODE, JSON.stringify(db)); }catch(e){}
    updateCekOtomatis();
    if(cb) cb();
  }catch(e){
    try{
      let cache = JSON.parse(localStorage.getItem('km_cache_bos_' + KODE) || 'null');
      if(cache && cache.menus){
        db = cache;
        document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> OFFLINE - pakai data terakhir • ' + esc(KODE);
        updateCekOtomatis();
        if(cb) cb();
      } else {
        document.getElementById('statusKonek').innerHTML = 'Gagal: ' + esc(e.message);
      }
    }catch(_){ document.getElementById('statusKonek').innerHTML = 'Gagal: ' + esc(e.message); }
  }finally{
    _loading = false;
    if(_pendingCb){
      let next = _pendingCb;
      _pendingCb = null;
      await loadAll(next);
    }
  }
}
function startPush(cb){
  if(unsubscribe) unsubscribe();
  unsubscribe = client.subscribe([
    `tablesdb.${DB_ID}.tables.${COL.dapurs}.rows`,
    `tablesdb.${DB_ID}.tables.${COL.menus}.rows`,
    `tablesdb.${DB_ID}.tables.${COL.mejas}.rows`,
    `tablesdb.${DB_ID}.tables.${COL.stafs}.rows`,
    `tablesdb.${DB_ID}.tables.${COL.orders}.rows`
  ], async (res) => {
    if(res.payload && res.payload.kedai && res.payload.kedai !== KODE) return;
    await loadAll(cb);
  });
}
function ambilPin(){
  let s = localStorage.getItem('pin_bos_' + KODE);
  if(s) return s;
  let m = KODE.match(/(\d{4})$/);
  return m ? m[1] : '8821';
}
function cekPin(){
  if(document.getElementById('inputPin').value.trim() === ambilPin()){
    document.getElementById('pinGate').classList.add('hidden');
    document.getElementById('bosContent').classList.remove('hidden');
    hitungOmset();
  }else{
    document.getElementById('pinError').innerText = 'PIN salah!';
  }
}
function gantiPin(){
  let b = document.getElementById('pinBaru').value.trim();
  if(!/^\d{4}$/.test(b)) return alert('PIN 4 angka!');
  localStorage.setItem('pin_bos_' + KODE, b);
  document.getElementById('pinInfo').innerText = 'PIN baru: ' + b;
}
function gantiPin2(){
  let b = document.getElementById('pinBaru2').value.trim();
  if(!/^\d{4}$/.test(b)) return alert('PIN 4 angka!');
  localStorage.setItem('pin_bos_' + KODE, b);
  document.getElementById('pinInfo2').innerText = 'PIN baru: ' + b;
}
function gantiTabBos(t){
  document.getElementById('tabBtnDashboard').classList.toggle('active', t === 'dashboard');
  document.getElementById('tabBtnRakit').classList.toggle('active', t === 'rakit');
  document.getElementById('tabBtnPengaturan').classList.toggle('active', t === 'pengaturan');
  document.getElementById('tabBtnLog').classList.toggle('active', t === 'log');
  document.getElementById('bosDashboard').classList.toggle('hidden', t !== 'dashboard');
  document.getElementById('bosRakit').classList.toggle('hidden', t !== 'rakit');
  document.getElementById('bosPengaturan').classList.toggle('hidden', t !== 'pengaturan');
  document.getElementById('bosLog').classList.toggle('hidden', t !== 'log');
  if(t === 'dashboard') hitungOmset();
  if(t === 'rakit') renderRakit();
  if(t === 'pengaturan') renderQR();
  if(t === 'log') loadLogs();
}
function terapkanTanggal(){
  let v = document.getElementById('filterTanggal').value;
  if(!v) return alert('Pilih tanggal!');
  tanggalDipilih = v;
  tanggalDari = '';
  tanggalSampai = '';
  hitungOmset();
}
function terapkanRentang(){
  let d = document.getElementById('filterDari').value,
      s = document.getElementById('filterSampai').value;
  if(!d || !s) return alert('Isi Dari & Sampai!');
  if(d > s) return alert('Tanggal Dari tidak boleh lebih besar dari Sampai!');
  tanggalDari = d;
  tanggalSampai = s;
  tanggalDipilih = '';
  hitungOmset();
}
function resetTanggal(){
  tanggalDipilih = '';
  tanggalDari = '';
  tanggalSampai = '';
  kataCari = '';
  document.getElementById('filterTanggal').value = '';
  document.getElementById('filterDari').value = '';
  document.getElementById('filterSampai').value = '';
  document.getElementById('inputCari').value = '';
  hitungOmset();
}
function ambilBiaya(t){
  try{
    let j = JSON.parse(localStorage.getItem('biaya_' + KODE + '_' + t) || '{}');
    return {
      gaji: Math.max(0, toAngka(j.gaji)),
      listrik: Math.max(0, toAngka(j.listrik)),
      sewa: Math.max(0, toAngka(j.sewa)),
      lain: Math.max(0, toAngka(j.lain))
    };
  }catch(e){
    return { gaji: 0, listrik: 0, sewa: 0, lain: 0 };
  }
}
function simpanBiaya(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let t = tanggalDipilih || tanggalJakartaHariIni(0);
  let d = {
    gaji: Math.max(0, parseInt(document.getElementById('biayaGaji').value, 10) || 0),
    listrik: Math.max(0, parseInt(document.getElementById('biayaListrik').value, 10) || 0),
    sewa: Math.max(0, parseInt(document.getElementById('biayaSewa').value, 10) || 0),
    lain: Math.max(0, parseInt(document.getElementById('biayaLain').value, 10) || 0)
  };
  localStorage.setItem('biaya_' + KODE + '_' + t, JSON.stringify(d));
  hitungOmset();
  alert('Biaya disimpan!');
}
function simpanTarget(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let v = parseInt(document.getElementById('inputTarget').value, 10) || 0;
  if(v <= 0) return alert('Isi target lebih dari 0!');
  localStorage.setItem('target_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0)), v);
  hitungOmset();
}
function simpanKas(){
  if(tanggalDari && tanggalSampai) return alert('Pilih 1 tanggal dulu!');
  let k = 'harian_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0));
  let a = parseInt(document.getElementById('inputKasAwal').value, 10);
  let f = parseInt(document.getElementById('inputKasFisik').value, 10);
  if(!isNaN(a)) localStorage.setItem('kasAwal_' + k, Math.max(0, a));
  if(!isNaN(f)) localStorage.setItem('kasFisik_' + k, Math.max(0, f));
  hitungOmset();
}
function cariOrder(){
  kataCari = document.getElementById('inputCari').value.trim().toLowerCase();
  hitungOmset();
}
function resetCari(){
  kataCari = '';
  document.getElementById('inputCari').value = '';
  hitungOmset();
}
function teksLaporan(){
  let l = laporanTerakhir;
  return 'LAPORAN ' + KODE + '\nTanggal: ' + l.tanggal + '\nOmset: Rp ' + l.omset.toLocaleString('id-ID') + '\nOrder: ' + l.order + '\nModal: Rp ' + l.modal.toLocaleString('id-ID') + '\nUntung Kotor: Rp ' + l.untung.toLocaleString('id-ID') + '\nBiaya: Rp ' + l.biaya.toLocaleString('id-ID') + '\nUntung Bersih: Rp ' + l.untungBersih.toLocaleString('id-ID') + '\nTunai: Rp ' + l.tunai.toLocaleString('id-ID') + '\nQRIS: Rp ' + l.qris.toLocaleString('id-ID') + '\nTransfer: Rp ' + l.transfer.toLocaleString('id-ID') + '\nMenu Laku: ' + l.top + '\n' + l.untungMenuText + 'Batal: ' + l.batal;
}
function kirimWaBos(){
  let no = document.getElementById('inputWaBos').value.trim().replace(/[^0-9]/g, '');
  if(!no) return alert('Isi nomor WA!');
  localStorage.setItem('wa_bos_' + KODE, no);
  window.open('https://wa.me/' + no + '?text=' + encodeURIComponent(teksLaporan()), '_blank');
}
async function salinLaporan(){
  let teks = teksLaporan();
  let info = document.getElementById('salinInfo');
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(teks);
      if(info) info.innerText = '✅ Tersalin!';
      return;
    }
  }catch(e){}
  try{
    let ta = document.createElement('textarea');
    ta.value = teks;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if(ok){
      if(info) info.innerText = '✅ Tersalin!';
    }else{
      alert('Gagal menyalin otomatis. Gunakan tombol Print atau WhatsApp.');
    }
  }catch(e){
    alert('Gagal menyalin: ' + e.message);
  }
}
async function arsipLama(){
  let b = new Date();
  b.setDate(b.getDate() - 30);
  let lama = db.orders.filter(o => o.status === 'batal' && new Date(o.created) < b);
  if(!lama.length) return alert('Tidak ada order BATAL >30 hari. Order SELESAI tidak bisa dihapus, itu arsip omset.');
  if(!confirm('Hapus ' + lama.length + ' order BATAL?')) return;
  for(let o of lama) await delDoc('orders', o.id);
  await tulisLog('ARSIP_BATAL', 'Hapus ' + lama.length + ' order batal >30 hari', '', '');
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function loadTemplate(t){
  if(!confirm('Timpa semua data?')) return;
  for(let x of db.dapurs) await delDoc('dapurs', x.id);
  for(let x of db.menus) await delDoc('menus', x.id);
  for(let x of db.mejas) await delDoc('mejas', x.id);
  for(let x of db.stafs) await delDoc('stafs', x.id);
  for(let x of db.orders) await delDoc('orders', x.id);
  let data = t === 'kopi'
    ? {
        dapurs: ['Bar Kopi', 'Dapur Snack'],
        menus: [
          { n: 'Kopi Hitam', h: 8000, modal: 4000, d: 'Bar Kopi' },
          { n: 'Es Kopi Susu', h: 15000, modal: 7000, d: 'Bar Kopi' },
          { n: 'Roti Bakar', h: 10000, modal: 5000, d: 'Dapur Snack' }
        ],
        mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Take Away'],
        stafs: [
          { n: 'Bos', p: 'Bos', pin: '8821', dapur: '' },
          { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' }
        ]
      }
    : {
        dapurs: ['Dapur Gorengan', 'Dapur Minuman'],
        menus: [
          { n: 'Ayam Geprek', h: 18000, modal: 10000, d: 'Dapur Gorengan' },
          { n: 'Nasi Goreng', h: 15000, modal: 8000, d: 'Dapur Gorengan' },
          { n: 'Es Teh', h: 5000, modal: 2000, d: 'Dapur Minuman' }
        ],
        mejas: ['Meja 1', 'Meja 2', 'Meja 3', 'Meja 4', 'Meja 5', 'Take Away'],
        stafs: [
          { n: 'Bos', p: 'Bos', pin: '8821', dapur: '' },
          { n: 'Budi', p: 'Pelayan', pin: '1111', dapur: '' },
          { n: 'Ani', p: 'Pelayan', pin: '2222', dapur: '' },
          { n: 'Kasir', p: 'Kasir', pin: '3333', dapur: '' },
          { n: 'Dedi', p: 'Dapur', pin: '4444', dapur: 'Dapur Gorengan' }
        ]
      };
  if(t === 'kosong') data = { dapurs: [], menus: [], mejas: [], stafs: [] };
  for(let v of data.dapurs) await addDoc('dapurs', { nama: v });
  for(let m of data.menus) await addDoc('menus', { nama: m.n, harga: m.h, modal: m.modal, dapur: m.d, kategori: 'Makanan', stok: 999, diskon: 0 });
  for(let v of data.mejas) await addDoc('mejas', { nama: v });
  for(let s of data.stafs) await addDoc('stafs', { nama: s.n, peran: s.p, pin: s.pin || '1111', dapur: s.dapur || '' });
  await tulisLog('LOAD_TEMPLATE', 'Template ' + t, '', '');
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function tambah(k){
  if(k === 'dapurs'){
    if(db.dapurs.length >= JATAH.maxDapur) return alert('Jatah Dapur habis (' + db.dapurs.length + '/' + JATAH.maxDapur + '). Hubungi Developer.');
    let v = document.getElementById('inDapur').value.trim();
    if(!v) return;
    if(db.dapurs.some(d => d.nama.toLowerCase() === v.toLowerCase())) return alert('Nama dapur "' + v + '" sudah ada!');
    await addDoc('dapurs', { nama: v });
    await tulisLog('TAMBAH_DAPUR', v, '', '');
    document.getElementById('inDapur').value = '';
  }
  if(k === 'mejas'){
    if(db.mejas.length >= JATAH.maxMeja) return alert('Jatah Meja habis (' + JATAH.maxMeja + '). Hubungi Developer.');
    let v = document.getElementById('inMeja').value.trim();
    if(!v) return;
    if(db.mejas.some(m => m.nama.toLowerCase() === v.toLowerCase())) return alert('Nama meja "' + v + '" sudah ada!');
    await addDoc('mejas', { nama: v });
    await tulisLog('TAMBAH_MEJA', v, '', '');
    document.getElementById('inMeja').value = '';
  }
  if(k === 'stafs'){
    let v = document.getElementById('inStaf').value.trim();
    let p = document.getElementById('inStafPeran').value;
    if(!v) return;
    let pin = p === 'Dapur' ? document.getElementById('inStafPinDapur').value.trim() : document.getElementById('inStafPin').value.trim();
    let dapurStaf = p === 'Dapur' ? document.getElementById('inStafDapur').value : '';
    if(!/^\d{4}$/.test(pin)) return alert('PIN Staf wajib 4 angka!');
    if(p === 'Dapur' && !dapurStaf) return alert('Pilih Dapur untuk staf ini!');
    let hitung = db.stafs.filter(s => s.p === p).length;
    let max = p === 'Pelayan' ? JATAH.maxPelayan : p === 'Kasir' ? JATAH.maxKasir : p === 'Dapur' ? JATAH.maxStafDapur : 99;
    if(hitung >= max) return alert('Jatah ' + p + ' habis (' + hitung + '/' + max + '). Hubungi Developer.');
    if(db.stafs.some(s => s.p === p && s.pin === pin)) return alert('PIN ' + pin + ' sudah dipakai staf ' + p + ' lain.');
    await addDoc('stafs', { nama: v, peran: p, pin: pin, dapur: dapurStaf });
    document.getElementById('inStaf').value = '';
    if(p === 'Dapur') document.getElementById('inStafPinDapur').value = '';
    else document.getElementById('inStafPin').value = '';
    await tulisLog('TAMBAH_STAF', v + ' - ' + p + (dapurStaf ? ' - ' + dapurStaf : ''), '', '');
  }
  if(k === 'menus'){
    if(db.menus.length >= JATAH.maxMenu) return alert('Jatah Menu habis (' + JATAH.maxMenu + '). Hubungi Developer.');
    let n = document.getElementById('inMenuNama').value.trim();
    let h = parseInt(document.getElementById('inMenuHarga').value, 10);
    let mo = Math.max(0, parseInt(document.getElementById('inMenuModal').value, 10) || 0);
    let d = document.getElementById('inMenuDapur').value;
    if(!n || isNaN(h) || h <= 0) return alert('Isi nama & harga jual (> 0)!');
    if(!d) return alert('Buat Dapur dulu!');
    if(db.menus.some(m => m.n.toLowerCase() === n.toLowerCase())) return alert('Nama menu "' + n + '" sudah ada!');
    let stokRaw = prompt('Stok awal:', '50');
    if(stokRaw === null) return;
    let stok = parseInt(stokRaw, 10);
    if(isNaN(stok) || stok < 0) return alert('Stok awal tidak valid!');
    let discRaw = prompt('Diskon % (0 kalau tidak diskon):', '0');
    if(discRaw === null) return;
    let disc = parseInt(discRaw, 10);
    if(isNaN(disc) || disc < 0 || disc > 100) return alert('Diskon harus 0 - 100%!');
    await addDoc('menus', { nama: n, harga: h, modal: mo, dapur: d, kategori: 'Makanan', stok: stok, diskon: disc });
    await tulisLog('TAMBAH_MENU', n + ' harga Rp ' + h + ' stok ' + stok + ' diskon ' + disc + '%', '', '');
    document.getElementById('inMenuNama').value = '';
    document.getElementById('inMenuHarga').value = '';
    document.getElementById('inMenuModal').value = '';
  }
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function hapus(k, id){
  if(!confirm('Hapus?')) return;
  let nama = '', lama = '';
  if(k === 'menus'){ let m = db.menus.find(x => x.id === id); if(m){ nama = m.n; lama = 'Rp ' + m.h; } }
  if(k === 'dapurs'){ let m = db.dapurs.find(x => x.id === id); if(m) nama = m.nama; }
  if(k === 'mejas'){ let m = db.mejas.find(x => x.id === id); if(m) nama = m.nama; }
  if(k === 'stafs'){ let m = db.stafs.find(x => x.id === id); if(m) nama = m.n; }
  await delDoc(k, id);
  await tulisLog('HAPUS_' + k.toUpperCase(), nama + ' ' + lama, '', '');
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function editMenu(id){
  let l = db.menus.find(x => x.id === id);
  if(!l) return;
  let nama = prompt('Nama:', l.n);
  if(nama === null || !nama.trim()) return;
  let hRaw = prompt('Harga:', l.h);
  if(hRaw === null) return;
  let h = parseInt(hRaw, 10);
  if(isNaN(h) || h <= 0) return alert('Harga harus lebih dari 0!');
  let moRaw = prompt('Modal:', l.modal || 0);
  if(moRaw === null) return;
  let mo = Math.max(0, parseInt(moRaw, 10) || 0);
  let stokRaw = prompt('Stok:', l.stok);
  if(stokRaw === null) return;
  let stok = parseInt(stokRaw, 10);
  if(isNaN(stok) || stok < 0) return alert('Stok tidak valid!');
  let discRaw = prompt('Diskon %:', l.diskon || 0);
  if(discRaw === null) return;
  let disc = parseInt(discRaw, 10);
  if(isNaN(disc) || disc < 0 || disc > 100) return alert('Diskon harus 0 - 100%!');
  let d = prompt('Dapur:', l.d);
  if(d === null || !d.trim()) return;
  await updDoc('menus', id, { nama: nama.trim(), harga: h, modal: mo, dapur: d.trim(), stok: stok, diskon: disc });
  await tulisLog('EDIT_MENU', l.n + ' harga ' + l.h + ' -> ' + h + ' modal ' + l.modal + ' -> ' + mo + ' stok ' + l.stok + ' -> ' + stok + ' diskon ' + l.diskon + '% -> ' + disc + '% dapur ' + l.d + ' -> ' + d.trim(), String(l.h), String(h));
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function tambahStok(id){
  let l = db.menus.find(x => x.id === id);
  if(!l) return;
  let raw = prompt('Tambah stok ' + l.n + ' sebanyak?', '20');
  if(raw === null) return;
  let t = parseInt(raw, 10);
  if(isNaN(t) || t <= 0) return alert('Jumlah stok harus lebih dari 0!');
  let baru = (l.stok || 0) + t;
  await updDoc('menus', id, { stok: baru });
  await tulisLog('TAMBAH_STOK', l.n + ' stok ' + l.stok + ' -> ' + baru + ' (+' + t + ')', '', '');
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
async function editStaf(id){
  let s = db.stafs.find(x => x.id === id);
  if(!s) return;
  let pin = prompt('PIN baru untuk ' + s.n + ' (' + s.p + '):', s.pin || '');
  if(pin === null) return;
  pin = pin.trim();
  if(!/^\d{4}$/.test(pin)) return alert('PIN 4 angka!');
  if(db.stafs.some(x => x.id !== id && x.p === s.p && x.pin === pin)) return alert('PIN ' + pin + ' sudah dipakai staf ' + s.p + ' lain.');
  let dapur = s.dapur || '';
  if(s.p === 'Dapur'){
    dapur = prompt('Dapur untuk ' + s.n + ':', s.dapur || '');
    if(dapur === null || !dapur.trim()) return alert('Dapur wajib diisi untuk staf Dapur!');
    dapur = dapur.trim();
  }
  await updDoc('stafs', id, { pin: pin, dapur: dapur });
  await tulisLog('EDIT_STAF', s.n + ' PIN diubah' + (dapur ? ', dapur -> ' + dapur : ''), '', '');
  await loadAll(() => { renderRakit(); hitungOmset(); });
}
function updateCekOtomatis(){
  let warnings = [];
  if(!db.dapurs.length) warnings.push('⚠️ Belum ada Dapur.');
  if(!db.menus.length) warnings.push('⚠️ Belum ada Menu.');
  if(!db.mejas.length) warnings.push('⚠️ Belum ada Meja.');
  if(!db.stafs.some(s => s.p === 'Pelayan' || s.p === 'Bos')) warnings.push('⚠️ Belum ada Pelayan.');
  if(!db.stafs.some(s => s.p === 'Kasir' || s.p === 'Bos')) warnings.push('⚠️ Belum ada Kasir.');
  let dapurNames = new Set(db.dapurs.map(d => d.nama));
  let orphanMenus = db.menus.filter(m => !dapurNames.has(m.d)).map(m => m.n + ' (' + m.d + ')');
  if(orphanMenus.length) warnings.push('⚠️ Menu tanpa dapur valid: ' + orphanMenus.join(', '));
  let orphanStaf = db.stafs.filter(s => s.p === 'Dapur' && !dapurNames.has(s.dapur)).map(s => s.n + ' (' + s.dapur + ')');
  if(orphanStaf.length) warnings.push('⚠️ Staf Dapur tanpa dapur valid: ' + orphanStaf.join(', '));
  let msg = warnings.length
    ? warnings.join(' • ')
    : '✅ Semua siap dipakai! (' + db.dapurs.length + ' dapur, ' + db.menus.length + ' menu, ' + db.mejas.length + ' meja, ' + db.stafs.length + ' staf)';
  let c1 = document.getElementById('cek');
  let c2 = document.getElementById('cek2');
  if(c1) c1.innerText = msg;
  if(c2) c2.innerText = msg;
}
function renderRakit(){
  if(!document.getElementById('countDapur')) return;
  document.getElementById('countDapur').innerText = db.dapurs.length + ' / ' + JATAH.maxDapur + ' Dapur';
  document.getElementById('countMenu').innerText = db.menus.length + ' Menu';
  document.getElementById('countMeja').innerText = db.mejas.length + ' Meja';
  document.getElementById('countStaf').innerText = db.stafs.length + ' Staf';
  let jD = document.getElementById('infoJatahDapur');
  if(jD) jD.innerText = 'Jatah: ' + db.dapurs.length + '/' + JATAH.maxDapur + ' Dapur.';
  let jS = document.getElementById('infoJatahStaf');
  if(jS){
    let p = db.stafs.filter(s => s.p === 'Pelayan').length,
        k = db.stafs.filter(s => s.p === 'Kasir').length,
        d = db.stafs.filter(s => s.p === 'Dapur').length;
    jS.innerText = 'Jatah: Pelayan ' + p + '/' + JATAH.maxPelayan + ' • Kasir ' + k + '/' + JATAH.maxKasir + ' • Dapur ' + d + '/' + JATAH.maxStafDapur;
  }
  document.getElementById('listDapur').innerHTML = db.dapurs.map(x => `<div class="item"><b>🍳 ${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('dapurs','${x.id}')">Hapus</button></div>`).join('');
  document.getElementById('listMenu').innerHTML = db.menus.map(x => `<div class="item"><div><b>${esc(x.n)} ${x.diskon > 0 ? '<span style="color:#dc2626">- ' + x.diskon + '%</span>' : ''}</b><br><small>Rp ${x.h.toLocaleString('id-ID')} • Modal Rp ${(x.modal || 0).toLocaleString('id-ID')} • 🍳 ${esc(x.d)} • Stok: <b style="color:${x.stok <= 5 ? '#dc2626' : '#16a34a'}">${x.stok}</b>${x.stok <= 5 ? ' ⚠️ MAU HABIS' : ''}</small></div><div class="aksi"><button class="btn-green" onclick="tambahStok('${x.id}')">+Stok</button><button class="btn-blue" onclick="editMenu('${x.id}')">Edit</button><button class="btn-ghost" onclick="hapus('menus','${x.id}')">Hapus</button></div></div>`).join('');
  document.getElementById('listMeja').innerHTML = db.mejas.map(x => `<div class="item"><b>🪑 ${esc(x.nama)}</b><button class="btn-ghost" onclick="hapus('mejas','${x.id}')">Hapus</button></div>`).join('');
  document.getElementById('listStaf').innerHTML = db.stafs.map(x => `<div class="item"><div><b>${esc(x.n)}</b><br><small>${esc(x.p)} ${x.dapur ? '• 🍳 ' + esc(x.dapur) : ''} • PIN: <b>${esc(x.pin || '-')}</b></small></div><div class="aksi"><button class="btn-blue" onclick="editStaf('${x.id}')">Edit PIN/Dapur</button><button class="btn-ghost" onclick="hapus('stafs','${x.id}')">Hapus</button></div></div>`).join('');
  document.getElementById('inMenuDapur').innerHTML = db.dapurs.map(d => `<option>${esc(d.nama)}</option>`).join('') || '<option value="">Buat Dapur Dulu</option>';
  toggleDapurStaf();
  updateCekOtomatis();
}
function baseUrl(){
  let u = location.href;
  return u.substring(0, u.lastIndexOf('/') + 1);
}
function qrItems(){
  let items = [];
  db.dapurs.forEach(d => {
    items.push({
      judul: '🍳 ' + d.nama,
      sub: 'DAPUR • ' + d.nama,
      url: baseUrl() + 'dapur.html?kode=' + encodeURIComponent(KODE) + '&dapur=' + encodeURIComponent(d.nama) + '&lock=1'
    });
  });
  items.push({ judul: '🧾 KASIR', sub: 'KASIR • ' + KODE, url: baseUrl() + 'kasir.html?kode=' + encodeURIComponent(KODE) + '&lock=1' });
  items.push({ judul: '🧑‍🍳 PELAYAN', sub: 'PELAYAN • ' + KODE, url: baseUrl() + 'pelayan.html?kode=' + encodeURIComponent(KODE) + '&lock=1' });
  return items;
}
function renderQR(){
  let el = document.getElementById('qrList');
  if(!el) return;
  let items = qrItems();
  el.innerHTML = items.map((it, i) => `<div class="qr-card" id="qrCard${i}"><h3 style="margin:0">${esc(it.judul)}</h3><p class="muted" style="margin:4px 0">${esc(it.sub)}<br><small>${esc(KODE)}</small></p><div class="qr-box" id="qrBox${i}"></div><p class="muted" style="font-size:11px;word-break:break-all">${esc(it.url)}</p><button class="btn-blue no-print" onclick="printSatuQR(${i})">🖨️ PRINT INI</button></div>`).join('');
  items.forEach((it, i) => {
    let box = document.getElementById('qrBox' + i);
    if(box){
      box.innerHTML = '';
      new QRCode(box, { text: it.url, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M });
    }
  });
  updateCekOtomatis();
}
function getQrSrc(i){
  let img = document.querySelector('#qrBox' + i + ' img');
  if(img && img.src) return img.src;
  let canvas = document.querySelector('#qrBox' + i + ' canvas');
  return canvas ? canvas.toDataURL('image/png') : '';
}
function printSatuQR(i){
  let it = qrItems()[i];
  if(!it) return;
  let src = getQrSrc(i);
  let w = window.open('', '_blank');
  if(!w) return alert('Popup diblokir browser. Izinkan popup untuk mencetak QR.');
  w.document.write('<html><head><title>' + esc(it.judul) + '</title></head><body style="text-align:center;font-family:sans-serif"><h1>' + esc(it.judul) + '</h1><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + src + '" style="width:300px;height:300px"><p>Scan untuk buka ' + esc(it.judul) + '</p></body></html>');
  w.document.close();
  setTimeout(function(){ w.print(); }, 500);
}
function printSemuaQR(){
  let items = qrItems();
  let html = items.map((it, i) => {
    let src = getQrSrc(i);
    return '<div style="display:inline-block;width:45%;border:2px dashed #999;margin:10px;padding:14px;text-align:center"><h2>' + esc(it.judul) + '</h2><p>' + esc(it.sub) + ' • ' + esc(KODE) + '</p><img src="' + src + '" style="width:220px;height:220px"><p>Scan untuk buka ' + esc(it.judul) + '</p></div>';
  }).join('');
  let w = window.open('', '_blank');
  if(!w) return alert('Popup diblokir browser. Izinkan popup untuk mencetak QR.');
  w.document.write('<html><head><title>QR ' + esc(KODE) + '</title></head><body style="text-align:center;font-family:sans-serif">' + html + '</body></html>');
  w.document.close();
  setTimeout(function(){ w.print(); }, 500);
}
function hitungOmset(){
  let harga = {}, modal = {};
  db.menus.forEach(m => { harga[m.n] = m.h || 0; modal[m.n] = m.modal || 0; });
  let isRentang = !!(tanggalDari && tanggalSampai);
  let hariIni = isRentang ? tanggalDari : (tanggalDipilih || tanggalJakartaHariIni(0));
  let label = isRentang ? (tanggalDari + ' s/d ' + tanggalSampai) : hariIni;
  let kemarin = (!tanggalDipilih && !isRentang) ? tanggalJakartaHariIni(-1) : tambahHariJakarta(hariIni, -1);
  let bulanIni = hariIni.slice(0, 7);
  let y = parseInt(bulanIni.slice(0, 4), 10), mm = parseInt(bulanIni.slice(5, 7), 10);
  mm--;
  if(mm === 0){ mm = 12; y--; }
  let bulanLalu = y + '-' + String(mm).padStart(2, '0');
  function masuk(t){
    if(isRentang) return t >= tanggalDari && t <= tanggalSampai;
    return t === hariIni;
  }
  document.getElementById('labelTanggal').innerText = 'Menampilkan: ' + label;
  document.getElementById('labelOmsetHari').innerText = isRentang ? 'Omset Rentang' : 'Omset Dipilih';
  let omsetHari = 0, orderHari = 0, omsetKem = 0, orderKem = 0, omsetBulan = 0, omsetBulanLalu = 0, omsetTotal = 0, batalHari = 0, modalHari = 0, totalPorsi = 0;
  let hitungMenu = {}, hitungMeja = {}, hitungStaf = {}, hitungBayar = {}, hitungJam = {}, belum = [], hariList = [], omset7 = {};
  let untungPerMenu = {};
  for(let i = 6; i >= 0; i--){
    omset7[tambahHariJakarta(hariIni, -i)] = 0;
  }
  db.orders.forEach(o => {
    let tgl = tanggalJakarta(o.created);
    let total = o.total > 0 ? o.total : (harga[o.menu] || 0) * (o.qty || 1);
    let mdl = (modal[o.menu] || 0) * (o.qty || 1);
    if(o.status === 'batal'){
      if(masuk(tgl)) batalHari++;
      return;
    }
    if(o.status !== 'selesai'){
      if(masuk(tgl)) belum.push({ ...o, total });
      return;
    }
    omsetTotal += total;
    if(tgl.slice(0, 7) === bulanIni) omsetBulan += total;
    if(tgl.slice(0, 7) === bulanLalu) omsetBulanLalu += total;
    if(omset7[tgl] !== undefined) omset7[tgl] += total;
    if(masuk(tgl)){
      omsetHari += total;
      orderHari++;
      modalHari += mdl;
      totalPorsi += (o.qty || 1);
      hariList.push({ ...o, total });
      hitungMenu[o.menu] = (hitungMenu[o.menu] || 0) + (o.qty || 1);
      hitungMeja[o.meja] = (hitungMeja[o.meja] || 0) + 1;
      let ns = o.pelayan || 'Tidak pilih';
      hitungStaf[ns] = (hitungStaf[ns] || 0) + 1;
      if(o.kasir && o.kasir !== o.pelayan) hitungStaf['Kasir: ' + o.kasir] = (hitungStaf['Kasir: ' + o.kasir] || 0) + 1;
      let b = o.bayar || 'Tunai';
      hitungBayar[b] = (hitungBayar[b] || 0) + total;
      let jam = '';
      try{
        jam = new Date(o.created).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', hour12: false }) + ':00';
      }catch(e){
        jam = '-';
      }
      hitungJam[jam] = (hitungJam[jam] || 0) + 1;
      let hrg = harga[o.menu] || (o.qty ? Math.round(total / o.qty) : total),
          mdlS = modal[o.menu] || 0;
      if(!untungPerMenu[o.menu]) untungPerMenu[o.menu] = { qty: 0, omset: 0, modal: 0, untung: 0, harga: hrg, modalSatuan: mdlS };
      untungPerMenu[o.menu].qty += (o.qty || 1);
      untungPerMenu[o.menu].omset += total;
      untungPerMenu[o.menu].modal += mdl;
      untungPerMenu[o.menu].untung += (total - mdl);
    }else if(tgl === kemarin){
      omsetKem += total;
      orderKem++;
    }
  });
  let untungHari = omsetHari - modalHari;
  let rincian = { gaji: 0, listrik: 0, sewa: 0, lain: 0 };
  if(isRentang){
    let curStr = tanggalDari;
    let guard = 0;
    while(curStr <= tanggalSampai && guard < 3660){
      let b = ambilBiaya(curStr);
      rincian.gaji += b.gaji;
      rincian.listrik += b.listrik;
      rincian.sewa += b.sewa;
      rincian.lain += b.lain;
      curStr = tambahHariJakarta(curStr, 1);
      guard++;
    }
  }else{
    rincian = ambilBiaya(hariIni);
    document.getElementById('biayaGaji').value = rincian.gaji || '';
    document.getElementById('biayaListrik').value = rincian.listrik || '';
    document.getElementById('biayaSewa').value = rincian.sewa || '';
    document.getElementById('biayaLain').value = rincian.lain || '';
  }
  let totalBiaya = rincian.gaji + rincian.listrik + rincian.sewa + rincian.lain;
  let untungBersih = untungHari - totalBiaya;
  let rata = orderHari > 0 ? Math.round(omsetHari / orderHari) : 0;
  let persen = omsetHari > 0 ? Math.round((untungHari / omsetHari) * 100) : 0;
  document.getElementById('omsetHariIni').innerText = 'Rp ' + omsetHari.toLocaleString('id-ID');
  document.getElementById('orderHariIni').innerText = orderHari + ' Order';
  document.getElementById('omsetSemalam').innerText = 'Rp ' + omsetKem.toLocaleString('id-ID');
  document.getElementById('orderSemalam').innerText = orderKem + ' Order';
  document.getElementById('omsetBulanIni').innerText = 'Rp ' + omsetBulan.toLocaleString('id-ID');
  document.getElementById('omsetBulanLalu').innerText = 'Rp ' + omsetBulanLalu.toLocaleString('id-ID');
  let diffB = omsetBulan - omsetBulanLalu;
  document.getElementById('bandingBulan').innerText = omsetBulanLalu === 0 ? 'Bulan lalu Rp 0' : (diffB >= 0 ? '📈 Naik Rp ' + diffB.toLocaleString('id-ID') : '📉 Turun Rp ' + Math.abs(diffB).toLocaleString('id-ID'));
  document.getElementById('omsetTotal').innerText = 'Total semua: Rp ' + omsetTotal.toLocaleString('id-ID');
  document.getElementById('infoBatal').innerText = 'Batal: ' + batalHari;
  document.getElementById('orderBelum').innerText = belum.length;
  document.getElementById('modalHariIni').innerText = 'Rp ' + modalHari.toLocaleString('id-ID');
  document.getElementById('untungHariIni').innerText = 'Rp ' + untungHari.toLocaleString('id-ID');
  document.getElementById('persenUntung').innerText = 'Untung ' + persen + '%';
  document.getElementById('totalPorsi').innerText = totalPorsi;
  document.getElementById('rataOrder').innerText = 'Rp ' + rata.toLocaleString('id-ID');
  document.getElementById('totalItemInfo').innerText = totalPorsi + ' porsi / ' + orderHari + ' order';
  document.getElementById('biayaInfo').innerText = 'Total Biaya: Rp ' + totalBiaya.toLocaleString('id-ID');
  document.getElementById('untungBersihInfo').innerText = 'Untung Bersih: Rp ' + untungBersih.toLocaleString('id-ID') + (untungBersih < 0 ? ' ❌ RUGI' : ' ✅ UNTUNG');
  document.getElementById('untungBersihBox').innerText = 'Rp ' + untungBersih.toLocaleString('id-ID');
  document.getElementById('biayaBox').innerText = 'Biaya Rp ' + totalBiaya.toLocaleString('id-ID');
  let mejaTop = Object.entries(hitungMeja).sort((a, b) => b[1] - a[1])[0];
  document.getElementById('mejaRamai').innerText = 'Meja ramai: ' + (mejaTop ? mejaTop[0] : '-');
  let diff = omsetHari - omsetKem;
  document.getElementById('bandingHari').innerText = omsetKem === 0 ? 'Banding: Sehari sebelumnya Rp 0' : (diff >= 0 ? '📈 Naik Rp ' + diff.toLocaleString('id-ID') : '📉 Turun Rp ' + Math.abs(diff).toLocaleString('id-ID'));
  let target = parseInt(localStorage.getItem('target_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0))) || '0', 10) || 0;
  document.getElementById('inputTarget').value = target || '';
  let pctT = target > 0 ? Math.min(100, Math.round((omsetHari / target) * 100)) : 0;
  document.getElementById('targetInfo').innerText = target > 0 ? 'Target: Rp ' + target.toLocaleString('id-ID') + ' • ' + pctT + '%' : 'Target: Belum diisi';
  document.getElementById('targetBar').style.width = pctT + '%';
  document.getElementById('targetSisa').innerText = target > 0 ? (omsetHari >= target ? '🎉 Tercapai!' : 'Kurang Rp ' + (target - omsetHari).toLocaleString('id-ID')) : 'Isi target dulu.';
  let kKey = 'harian_' + KODE + '_' + (tanggalDipilih || tanggalJakartaHariIni(0));
  let kasAwal = parseInt(localStorage.getItem('kasAwal_' + kKey) || '0', 10) || 0;
  let kasFisikRaw = localStorage.getItem('kasFisik_' + kKey);
  let kasFisik = kasFisikRaw === null ? '' : (parseInt(kasFisikRaw, 10) || 0);
  document.getElementById('inputKasAwal').value = kasAwal || '';
  document.getElementById('inputKasFisik').value = kasFisikRaw === null ? '' : kasFisik;
  let tunaiHari = hitungBayar['Tunai'] || 0;
  let harusnya = kasAwal + tunaiHari;
  document.getElementById('kasInfo').innerText = 'Kas Awal Rp ' + kasAwal.toLocaleString('id-ID') + ' • Tunai Rp ' + tunaiHari.toLocaleString('id-ID') + ' • Harusnya Rp ' + harusnya.toLocaleString('id-ID') + ' • Selisih: ' + (kasFisikRaw === null ? '-' : 'Rp ' + (kasFisik - harusnya).toLocaleString('id-ID'));
  let waSaved = localStorage.getItem('wa_bos_' + KODE) || '';
  if(waSaved) document.getElementById('inputWaBos').value = waSaved;
  let bayarEntries = Object.entries(hitungBayar).sort((a, b) => b[1] - a[1]);
  let maxBayar = bayarEntries.length ? Math.max(bayarEntries[0][1], 1) : 1;
  document.getElementById('bayarList').innerHTML = bayarEntries.length
    ? bayarEntries.map(([n, v]) => {
        let p = Math.max(0, Math.min(100, Math.round((v / maxBayar) * 100)));
        return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>Rp ${v.toLocaleString('id-ID')}</b></div>`;
      }).join('')
    : '<p class="muted">Belum ada.</p>';
  let max7 = Math.max(...Object.values(omset7), 1);
  document.getElementById('grafik7Hari').innerHTML = Object.entries(omset7).map(([tgl, v]) => {
    let p = Math.max(0, Math.min(100, Math.round((v / max7) * 100)));
    return `<div class="bar-row"><span>${tgl}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>Rp ${v.toLocaleString('id-ID')}</b></div>`;
  }).join('');
  let jamEntries = Object.entries(hitungJam).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let maxJam = jamEntries.length ? Math.max(jamEntries[0][1], 1) : 1;
  document.getElementById('jamRamaiList').innerHTML = jamEntries.length
    ? jamEntries.map(([j, q]) => {
        let p = Math.max(0, Math.min(100, Math.round((q / maxJam) * 100)));
        return `<div class="bar-row"><span>${esc(j)} WIB</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q} order</b></div>`;
      }).join('')
    : '<p class="muted">Belum ada.</p>';
  let top = Object.entries(hitungMenu).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let max = top.length ? Math.max(top[0][1], 1) : 1;
  document.getElementById('topMenuList').innerHTML = top.length
    ? top.map(([n, q]) => {
        let p = Math.max(0, Math.min(100, Math.round((q / max) * 100)));
        return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`;
      }).join('')
    : '<p class="muted">Belum ada.</p>';
  let untungArr = Object.entries(untungPerMenu).sort((a, b) => b[1].untung - a[1].untung);
  let maxU = untungArr.length ? Math.max(...untungArr.map(x => x[1].untung), 1) : 1;
  document.getElementById('untungMenuList').innerHTML = untungArr.length
    ? untungArr.map(([n, d]) => {
        let p = Math.max(0, Math.min(100, Math.round((d.untung / maxU) * 100)));
        return `<div class="item"><div style="flex:1"><b>💰 ${esc(n)}</b><br><small>${d.qty}x • Omset Rp ${d.omset.toLocaleString('id-ID')} • Modal Rp ${d.modal.toLocaleString('id-ID')}</small><div class="bar-bg" style="margin-top:6px"><div class="bar-fill" style="width:${p}%"></div></div></div><b>Rp ${d.untung.toLocaleString('id-ID')}</b></div>`;
      }).join('')
    : '<p class="muted">Belum ada.</p>';
  let untungText = untungArr.length
    ? 'Untung Per Menu:\n' + untungArr.slice(0, 5).map(([n, d]) => '- ' + n + ': ' + d.qty + 'x, Rp ' + d.untung.toLocaleString('id-ID')).join('\n') + '\n'
    : '';
  let sepi = db.menus.filter(m => !hitungMenu[m.n]).map(m => m.n);
  document.getElementById('menuSepiList').innerHTML = sepi.length
    ? sepi.map(n => `<div class="item"><b>😴 ${esc(n)}</b><span class="muted">0 terjual</span></div>`).join('')
    : '<p class="muted">Semua laku!</p>';
  let topStaf = Object.entries(hitungStaf).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let maxS = topStaf.length ? Math.max(topStaf[0][1], 1) : 1;
  document.getElementById('topStafList').innerHTML = topStaf.length
    ? topStaf.map(([n, q]) => {
        let p = Math.max(0, Math.min(100, Math.round((q / maxS) * 100)));
        return `<div class="bar-row"><span>${esc(n)}</span><div class="bar-bg"><div class="bar-fill" style="width:${p}%"></div></div><b>${q}x</b></div>`;
      }).join('')
    : '<p class="muted">Belum ada.</p>';
  let terbaru = [...hariList].sort((a, b) => new Date(b.created) - new Date(a.created)).slice(0, 10);
  document.getElementById('orderTerbaru').innerHTML = terbaru.length
    ? terbaru.map(o => `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b><br><small>${esc(o.status)} • Rp ${o.total.toLocaleString('id-ID')} • ${tanggalJakarta(o.created)}</small></div><span class="tag">${esc(o.status)}</span></div>`).join('')
    : '<p class="muted">Belum ada.</p>';
  document.getElementById('orderBelumList').innerHTML = belum.length
    ? belum.map(o => `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b><br><small>${esc(o.status)} • Rp ${o.total.toLocaleString('id-ID')}</small></div><div class="aksi"><button class="btn-orange" onclick="selesaiBos('${o.id}')">Selesai</button><button class="btn-batal" onclick="batalBos('${o.id}')">Batal</button></div></div>`).join('')
    : '<p class="muted">Tidak ada yang belum selesai.</p>';
  if(kataCari){
    let hasil = db.orders
      .filter(o => (o.meja + ' ' + o.menu + ' ' + o.pelayan + ' ' + o.kasir + ' ' + o.status + ' ' + o.bayar + ' ' + tanggalJakarta(o.created)).toLowerCase().includes(kataCari))
      .sort((a, b) => new Date(b.created) - new Date(a.created))
      .slice(0, 30);
    document.getElementById('hasilCari').innerHTML = '<p><b>Hasil "' + esc(kataCari) + '": ' + hasil.length + '</b></p>' + (hasil.length
      ? hasil.map(o => `<div class="item"><div><b>${esc(o.meja)} - ${esc(o.menu)} x${o.qty}</b><br><small>${tanggalJakarta(o.created)} • ${esc(o.status)} • Rp ${o.total.toLocaleString('id-ID')}</small></div><span class="tag">${esc(o.status)}</span></div>`).join('')
      : '<p class="muted">Tidak ketemu.</p>');
  }else{
    document.getElementById('hasilCari').innerHTML = '';
  }
  laporanTerakhir = {
    omset: omsetHari,
    order: orderHari,
    modal: modalHari,
    untung: untungHari,
    untungBersih: untungBersih,
    biaya: totalBiaya,
    tunai: hitungBayar['Tunai'] || 0,
    qris: hitungBayar['QRIS'] || 0,
    transfer: hitungBayar['Transfer'] || 0,
    top: top.length ? top[0][0] + ' (' + top[0][1] + 'x)' : '-',
    tanggal: label,
    batal: batalHari,
    untungMenuText: untungText
  };
}
async function selesaiBos(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status === 'selesai' || o.status === 'batal') return;
  if(!confirm('Tandai selesai & lunas: ' + o.meja + ' - ' + o.menu + '?')) return;
  let m = db.menus.find(x => x.n === o.menu);
  let totalFinal = o.total > 0 ? o.total : (m ? Math.round(m.h * (100 - (m.diskon || 0)) / 100) * (o.qty || 1) : 0);
  await updDoc('orders', id, {
    status: 'selesai',
    kasir: o.kasir || 'BOS',
    bayar: o.bayar || 'Tunai',
    total: String(totalFinal)
  });
  if(m){
    let stokBaru = Math.max(0, (m.stok || 0) - (o.qty || 1));
    m.stok = stokBaru;
    await updDoc('menus', m.id, { stok: stokBaru });
  }
  await tulisLog('SELESAI_BOS', o.meja + ' - ' + o.menu + ' x' + o.qty + ' Rp ' + totalFinal, o.status, 'selesai');
  await loadAll(hitungOmset);
}
async function batalBos(id){
  let o = db.orders.find(x => x.id === id);
  if(!o) return;
  if(o.status === 'selesai') return alert('Order SELESAI terkunci, tidak bisa dibatalkan!');
  if(o.status === 'batal') return;
  if(!confirm('Batalkan?')) return;
  await updDoc('orders', id, { status: 'batal' });
  await tulisLog('BATAL_ORDER', o.meja + ' - ' + o.menu + ' x' + o.qty + ' Rp ' + o.total, o.status, 'batal');
  await loadAll(hitungOmset);
}
cekLisensiBos().then(() => {
  loadAll(() => {
    renderRakit();
    if(!document.getElementById('bosContent').classList.contains('hidden')) hitungOmset();
  });
  startPush(() => {
    renderRakit();
    if(!document.getElementById('bosContent').classList.contains('hidden')) hitungOmset();
  });
  setTimeout(syncOfflineBos, 2000);
}).catch(e => {
  console.log('Lisensi gagal:', e.message);
  let sk = document.getElementById('statusKonek');
  if(sk) sk.innerHTML = '❌ Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">Coba Lagi</button>';
});
