const CFG = window.WARUNG_CONFIG;
const { Client, TablesDB, ID, Query } = Appwrite;
const client = new Client().setEndpoint(CFG.APPWRITE_ENDPOINT).setProject(CFG.APPWRITE_PROJECT);
const dbApp = new TablesDB(client);
const DB_ID = CFG.DB_ID;
const COL = CFG.COL;
function colId(k){ return COL[k] || k; }

const _p = new URLSearchParams(location.search);
const QR_LOCK = _p.get('lock') === '1';
if(_p.get('kode')){
  let kUrl = _p.get('kode').trim().toUpperCase().replace(/["\\]/g, '');
  if(kUrl){
    localStorage.setItem('km_kode_warung', kUrl);
    localStorage.setItem('kode_warung', kUrl);
  }
}
let KODE = (localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '').trim().toUpperCase().replace(/["\\]/g, '');
if(KODE){
  localStorage.setItem('km_kode_warung', KODE);
  localStorage.setItem('kode_warung', KODE);
}
if(QR_LOCK && KODE){
  setTimeout(() => {
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = 'Terkunci QR • Pelayan • ' + KODE; }
  }, 100);
}

let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let stafPelayanDipilih = localStorage.getItem('staf_pelayan_' + KODE) || '';
let mejaPilih = '';
let keranjang = [];
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _sedangKirim = false;

async function cekLisensiPelayan(){
  LISENSI = await window.cekLisensi(KODE);
  if(!LISENSI || !window.isLisensiAktif(LISENSI)){
    document.body.innerHTML = '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">Lisensi Tidak Aktif</h2><p style="color:#6b6b6b">Kode warung tidak ditemukan / tidak aktif.<br>Hubungi developer.</p><button onclick="localStorage.removeItem(\'km_kode_warung\');localStorage.removeItem(\'kode_warung\');location.href=\'index.html\'" style="width:100%;padding:13px;border-radius:11px;background:#111;color:#fff;border:0;font-weight:650">Ganti Akun</button></div></div>';
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.sampai_tanggal){
    let today = window.tanggalLisensiHariIni();
    if(LISENSI.sampai_tanggal < today){
      document.body.innerHTML = '<div style="margin:0;background:#faf8f5;color:#111;font-family:Inter,system-ui,Arial,sans-serif;padding:16px"><div style="max-width:440px;margin:28px auto;background:#fff;border:1px solid #e8e2d9;border-radius:18px;padding:20px"><div style="font-size:11px;letter-spacing:2px;color:#c9a96a;font-weight:700">KASIR RESTORAN</div><h2 style="margin:8px 0 0">Lisensi Kedaluwarsa</h2><p style="color:#6b6b6b">Sampai: ' + esc(LISENSI.sampai_tanggal) + '<br>Hubungi developer.</p></div></div>';
      throw new Error('Kedaluarsa');
    }
  }
  KODE = LISENSI.kode_warung;
  localStorage.setItem('km_kode_warung', KODE);
  localStorage.setItem('kode_warung', KODE);
  stafPelayanDipilih = localStorage.getItem('staf_pelayan_' + KODE) || '';
  if(QR_LOCK){
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = 'Terkunci QR • Pelayan • ' + KODE; }
  }
}

function esc(s){
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function escAttr(s){
  return esc(String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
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

async function addDoc(c, d){ return await dbApp.createRow(DB_ID, colId(c), ID.unique(), { ...d, kedai: KODE }); }

async function addDocAman(c, d){
  if(!navigator.onLine){
    window.simpanOrderOffline({ ...d, _type: 'create', _col: c });
    return { _offline: true };
  }
  try{ return await addDoc(c, d); }
  catch(e){
    if(!navigator.onLine){
      window.simpanOrderOffline({ ...d, _type: 'create', _col: c });
      return { _offline: true };
    }
    throw e;
  }
}

async function syncOfflinePelayan(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd') await dbApp.updateRow(DB_ID, colId(item.col), item.id, item.data);
    else if(item && item._type === 'create'){
      let copy = { ...item }; delete copy._type; delete copy._col;
      await dbApp.createRow(DB_ID, colId(item._col || 'orders'), ID.unique(), { ...copy, kedai: KODE });
    } else if(item && item.meja){
      await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE });
    }
  });
  if(n > 0){
    alert(n + ' order offline terkirim.');
    await loadAll(renderPelayan);
  }
}
window.addEventListener('online', syncOfflinePelayan);
window.addEventListener('km-sync', syncOfflinePelayan);

function hargaDiskonMenu(m){
  let disc = Math.min(100, Math.max(0, m.diskon || 0));
  let hAkhir = Math.round((m.h || 0) * (100 - disc) / 100);
  return { disc: disc, hAsli: m.h || 0, hAkhir: hAkhir };
}

function stokSisa(nama){
  let m = db.menus.find(x => x.n === nama);
  if(!m) return 0;
  let terpakai = db.orders.filter(o => o.menu === nama && o.status !== 'selesai' && o.status !== 'batal').reduce((a, o) => a + (o.qty || 1), 0);
  let diKeranjang = (keranjang.find(x => x.nama === nama) || { qty: 0 }).qty;
  return Math.max(0, (m.stok || 0) - terpakai - diKeranjang);
}

function stokSisaTanpaKeranjang(nama){
  let m = db.menus.find(x => x.n === nama);
  if(!m) return 0;
  let terpakai = db.orders.filter(o => o.menu === nama && o.status !== 'selesai' && o.status !== 'batal').reduce((a, o) => a + (o.qty || 1), 0);
  return Math.max(0, (m.stok || 0) - terpakai);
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
    db.stafs = s.map(x => ({ id: x.$id, n: x.nama, p: x.peran }));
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
    let pelayanAktif = db.stafs.filter(st => st.p === 'Pelayan' || st.p === 'Bos');
    if(stafPelayanDipilih && !pelayanAktif.some(st => st.n === stafPelayanDipilih)){
      stafPelayanDipilih = '';
      localStorage.removeItem('staf_pelayan_' + KODE);
    }
    if(mejaPilih && !db.mejas.some(mjItem => mjItem.nama === mejaPilih)){
      mejaPilih = '';
    }
    document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot on"></span> Tersambung • ' + esc(KODE) + (navigator.onLine ? '' : ' • OFFLINE');
    document.getElementById('lastUpdate').innerText = 'Update: ' + new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' });
    if(window.simpanCacheMenu) window.simpanCacheMenu(db.menus, db.mejas);
    if(cb) cb();
  }catch(e){
    if(window.ambilCacheMenu){
      let cache = window.ambilCacheMenu();
      if(cache && cache.menus){
        db.menus = cache.menus; db.mejas = cache.mejas || [];
        document.getElementById('statusKonek').innerHTML = 'Status: <span class="dot"></span> OFFLINE - pakai data terakhir • ' + esc(KODE);
        if(cb) cb();
      } else {
        document.getElementById('statusKonek').innerHTML = 'Gagal: ' + esc(e.message);
      }
    } else {
      document.getElementById('statusKonek').innerHTML = 'Gagal: ' + esc(e.message);
    }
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

function pilihStafPelayan(n){
  stafPelayanDipilih = n;
  localStorage.setItem('staf_pelayan_' + KODE, n);
  renderPelayan();
}
function pilihMeja(n){ mejaPilih = n; renderPelayan(); }

function tambahKeranjang(id){
  let m = db.menus.find(x => x.id === id);
  if(!m) return;
  if(stokSisa(m.n) <= 0) return alert(m.n + ' HABIS! Stok 0. Minta BOS tambah stok.');
  let hd = hargaDiskonMenu(m);
  let ada = keranjang.find(x => x.nama === m.n);
  if(ada) ada.qty++;
  else keranjang.push({ nama: m.n, harga: hd.hAkhir, hAsli: m.h, diskon: hd.disc, qty: 1 });
  renderKeranjang();
  renderPelayan();
}

function tambahByNama(nama){
  let m = db.menus.find(x => x.n === nama);
  if(!m) return;
  if(stokSisa(nama) <= 0) return alert(nama + ' HABIS! Stok 0.');
  let ada = keranjang.find(x => x.nama === nama);
  if(ada) ada.qty++;
  renderKeranjang();
  renderPelayan();
}

function kurangKeranjang(nama){
  let i = keranjang.findIndex(x => x.nama === nama);
  if(i >= 0){
    keranjang[i].qty--;
    if(keranjang[i].qty <= 0) keranjang.splice(i, 1);
  }
  renderKeranjang();
  renderPelayan();
}

function hapusKeranjang(nama){
  keranjang = keranjang.filter(x => x.nama !== nama);
  renderKeranjang();
  renderPelayan();
}

function renderKeranjang(){
  let el = document.getElementById('isiKeranjang');
  if(!el) return;
  el.innerHTML = keranjang.length
    ? keranjang.map(x => `<div class="item"><div><b>${esc(x.nama)} x${x.qty}</b><br><small>Rp ${(x.harga * x.qty).toLocaleString('id-ID')}${x.diskon > 0 ? ' <span class="text-danger">- ' + x.diskon + '%</span> <s class="muted">Rp ' + ((x.hAsli || x.harga) * x.qty).toLocaleString('id-ID') + '</s>' : ''}</small></div><div class="aksi"><button class="btn-ghost" onclick="kurangKeranjang('${escAttr(x.nama)}')">-</button><button class="btn-ghost" onclick="tambahByNama('${escAttr(x.nama)}')">+</button><button class="btn-danger" onclick="hapusKeranjang('${escAttr(x.nama)}')">Hapus</button></div></div>`).join('')
    : 'Keranjang kosong';
  let total = keranjang.reduce((a, x) => a + x.harga * x.qty, 0);
  let asli = keranjang.reduce((a, x) => a + (x.hAsli || x.harga) * x.qty, 0);
  document.getElementById('totalKeranjang').innerText = 'Total: Rp ' + total.toLocaleString('id-ID');
  let hematEl = document.getElementById('hematKeranjang');
  if(hematEl) hematEl.innerText = (asli - total) > 0 ? 'Hemat Rp ' + (asli - total).toLocaleString('id-ID') + ' dari diskon menu' : '';
}

function renderPelayan(){
  let list = db.stafs.filter(s => s.p === 'Pelayan' || s.p === 'Bos');
  document.getElementById('pilihPelayanArea').innerHTML = list.length
    ? list.map(s => `<button class="btn-ghost ${stafPelayanDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafPelayan('${escAttr(s.n)}')">${esc(s.n)} ${stafPelayanDipilih === s.n ? '•' : ''}</button>`).join('')
    : '<span class="muted">Belum ada Pelayan. Buat di BOS > Rakit.</span>';
  document.getElementById('listMejaBtn').innerHTML = db.mejas.map(m => `<button class="btn-ghost ${mejaPilih === m.nama ? 'is-active' : ''}" onclick="pilihMeja('${escAttr(m.nama)}')">${esc(m.nama)}</button>`).join('');
  document.getElementById('mejaDipilih').innerText = mejaPilih || 'Belum pilih';
  document.getElementById('listMenuPelayan').innerHTML = db.menus.map(m => {
    let hd = hargaDiskonMenu(m);
    let sisa = stokSisaTanpaKeranjang(m.n);
    let habis = sisa <= 0;
    return `<div class="item ${habis ? 'is-dim' : ''}"><div><b>${esc(m.n)} ${hd.disc > 0 ? '<span class="text-danger">- ' + hd.disc + '%</span>' : ''}</b><br><small>${hd.disc > 0 ? '<s class="muted">Rp ' + hd.hAsli.toLocaleString('id-ID') + '</s> ' : ''}Rp ${hd.hAkhir.toLocaleString('id-ID')} • ${esc(m.d)} • Stok: <b class="${sisa <= 5 ? 'text-danger' : 'text-success'}">${sisa}</b>${habis ? ' • HABIS' : sisa <= 5 ? ' • MAU HABIS' : ''}</small></div>${habis ? `<button class="btn-danger" disabled>HABIS</button>` : `<button class="btn-primary" onclick="tambahKeranjang('${m.id}')">+ Tambah</button>`}</div>`;
  }).join('');
  renderKeranjang();
}

async function kirimOrder(){
  if(_sedangKirim) return;
  if(!stafPelayanDipilih) return alert('Pilih nama pelayan dulu!');
  if(!mejaPilih) return alert('Pilih meja dulu!');
  if(!keranjang.length) return alert('Keranjang kosong!');
  for(let item of keranjang){
    let m = db.menus.find(x => x.n === item.nama);
    if(!m) return alert(item.nama + ' sudah dihapus dari menu. Hapus dari keranjang dulu.');
    let sisa = stokSisaTanpaKeranjang(item.nama);
    if(item.qty > sisa) return alert(item.nama + ' stok tinggal ' + sisa + ', keranjang ' + item.qty + '. Kurangi dulu.');
  }
  _sedangKirim = true;
  let btn = document.getElementById('btnKirimOrder');
  if(btn) btn.disabled = true;
  try{
    let isOffline = !navigator.onLine;
    while(keranjang.length){
      let item = keranjang[0];
      while(item.qty > 0){
        await addDocAman('orders', {
          meja: mejaPilih,
          menu: item.nama,
          qty: 1,
          status: 'baru',
          harga: String(item.harga),
          total: String(item.harga),
          harga_asli: item.hAsli || item.harga,
          diskon: item.diskon || 0,
          pelayan: stafPelayanDipilih,
          kasir: '',
          bayar: ''
        });
        item.qty--;
      }
      keranjang.shift();
    }
    alert(isOffline ? 'Order disimpan OFFLINE! Akan terkirim pas online.' : 'Order terkirim ke Dapur & Kasir.');
    await loadAll(renderPelayan);
  }catch(e){
    alert('Sebagian/semua order gagal terkirim: ' + e.message);
    renderPelayan();
  }finally{
    _sedangKirim = false;
    if(btn) btn.disabled = false;
  }
}

cekLisensiPelayan().then(() => {
  loadAll(renderPelayan);
  startPush(renderPelayan);
  setTimeout(syncOfflinePelayan, 2000);
}).catch(e => {
  console.log('Lisensi gagal:', e.message);
  let sk = document.getElementById('statusKonek');
  if(sk) sk.innerHTML = 'Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">Coba Lagi</button>';
});
