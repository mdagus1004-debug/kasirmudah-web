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
    if(li){ li.style.display = 'block'; li.innerText = '🔒 Terkunci lewat QR • KASIR • ' + KODE; }
  }, 100);
}

let db = { dapurs: [], menus: [], mejas: [], stafs: [], orders: [] };
let unsubscribe = null;
let stafKasirDipilih = localStorage.getItem('staf_kasir_' + KODE) || '';
let bayarDipilih = 'Tunai';
let kasirState = {};
let strukTerakhir = '';
let LISENSI = null;
let _loading = false;
let _pendingCb = null;
let _sedangLunas = false;

async function cekLisensiKasir(){
  LISENSI = await window.cekLisensi(KODE);
  if(!LISENSI || !window.isLisensiAktif(LISENSI)){
    document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif"><h2>⛔ Lisensi Tidak Aktif</h2><p>Kode warung tidak ditemukan / tidak aktif.<br>Hubungi developer.</p><button onclick="localStorage.removeItem(\'km_kode_warung\');localStorage.removeItem(\'kode_warung\');location.href=\'index.html\'" style="padding:12px;border-radius:10px">Ganti Akun</button></div>';
    throw new Error('Lisensi tidak aktif');
  }
  if(LISENSI.sampai_tanggal){
    let today = window.tanggalLisensiHariIni();
    if(LISENSI.sampai_tanggal < today){
      document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif"><h2>⛔ Lisensi Kedaluwarsa</h2><p>Sampai: ' + esc(LISENSI.sampai_tanggal) + '<br>Hubungi developer.</p></div>';
      throw new Error('Kedaluarsa');
    }
  }
  KODE = LISENSI.kode_warung;
  localStorage.setItem('km_kode_warung', KODE);
  localStorage.setItem('kode_warung', KODE);
  stafKasirDipilih = localStorage.getItem('staf_kasir_' + KODE) || '';
  if(QR_LOCK){
    let li = document.getElementById('lockInfo');
    if(li){ li.style.display = 'block'; li.innerText = '🔒 Terkunci lewat QR • KASIR • ' + KODE; }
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

async function updDoc(c, id, d){ return await dbApp.updateRow(DB_ID, colId(c), id, d); }

async function updDocAman(c, id, d){
  if(!navigator.onLine){
    window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d });
    return { _offline: true };
  }
  try{
    return await updDoc(c, id, d);
  }catch(e){
    if(!navigator.onLine){
      window.simpanOrderOffline({ _type: 'upd', col: c, id: id, data: d });
      return { _offline: true };
    }
    throw e;
  }
}

async function syncOfflineKasir(){
  if(!window.syncOffline) return;
  var n = await window.syncOffline(async function(item){
    if(item && item._type === 'upd'){
      await updDoc(item.col, item.id, item.data);
    } else if(item && item._type !== 'upd' && item.meja){
      await dbApp.createRow(DB_ID, colId('orders'), ID.unique(), { ...item, kedai: KODE });
    }
  });
  if(n > 0){
    alert('✅ ' + n + ' order offline terkirim.');
    await loadAll(renderKasir);
  }
}
window.addEventListener('online', syncOfflineKasir);
window.addEventListener('km-sync', syncOfflineKasir);

async function tulisLogKasir(aksi, detail){
  try{
    await dbApp.createRow(DB_ID, colId('logs'), ID.unique(), {
      kedai: KODE,
      aksi: aksi,
      detail: detail,
      oleh: 'KASIR ' + (stafKasirDipilih || ''),
      dari: '',
      ke: ''
    });
  }catch(e){}
}

function menuByNama(n){ return db.menus.find(m => m.n === n); }

function hargaDiskon(o){
  let m = menuByNama(o.menu);
  let hAsli = 0, discPersen = 0, hAkhir = 0;
  if(o.harga_asli > 0){
    hAsli = o.harga_asli;
    discPersen = Math.min(100, Math.max(0, o.diskon || 0));
    hAkhir = o.harga > 0 ? o.harga : Math.round(hAsli * (100 - discPersen) / 100);
  }else if(m && m.diskon > 0 && o.harga > 0 && o.harga === Math.round(m.h * (100 - m.diskon) / 100)){
    hAsli = m.h;
    discPersen = m.diskon;
    hAkhir = o.harga;
  }else{
    hAsli = o.harga > 0 ? o.harga : (m ? m.h : 0);
    discPersen = o.diskon > 0 ? o.diskon : (m ? (m.diskon || 0) : 0);
    discPersen = Math.min(100, Math.max(0, discPersen));
    hAkhir = (o.diskon > 0 && o.harga > 0) ? o.harga : Math.round(hAsli * (100 - discPersen) / 100);
  }
  return { hAsli: hAsli, disc: discPersen, hAkhir: hAkhir, total: hAkhir * (o.qty || 1) };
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
      harga_asli: toAngka(x.harga_asli),
      total: toAngka(x.total),
      pelayan: x.pelayan || '',
      kasir: x.kasir || '',
      bayar: x.bayar || '',
      diskon: Math.min(100, Math.max(0, toAngka(x.diskon)))
    }));
    let stafAktif = db.stafs.filter(st => st.p === 'Kasir' || st.p === 'Bos');
    if(stafKasirDipilih && !stafAktif.some(st => st.n === stafKasirDipilih)){
      stafKasirDipilih = '';
      localStorage.removeItem('staf_kasir_' + KODE);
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

function getKasirMeja(m){
  if(!kasirState[m]) kasirState[m] = { diskon: 0, bayar: 0 };
  return kasirState[m];
}
function pilihStafKasir(n){
  stafKasirDipilih = n;
  localStorage.setItem('staf_kasir_' + KODE, n);
  renderKasir();
}
function pilihBayar(b){
  bayarDipilih = b;
  renderKasir();
}

function orderAktifMeja(meja){
  return db.orders.filter(o => o.meja === meja && o.status !== 'selesai' && o.status !== 'batal');
}

function updateRingkasanMeja(meja, idx){
  let list = orderAktifMeja(meja);
  let s = getKasirMeja(meja);
  let h = hitungMeja(list, s.diskon);
  let totalEl = document.getElementById('mejaTotal_' + idx);
  if(totalEl) totalEl.innerText = 'TOTAL: Rp ' + h.totalAkhir.toLocaleString('id-ID');
  let infoEl = document.getElementById('mejaBayarInfo_' + idx);
  if(infoEl && bayarDipilih === 'Tunai'){
    let kem = Math.max(0, s.bayar - h.totalAkhir);
    let kurang = Math.max(0, h.totalAkhir - s.bayar);
    infoEl.className = kurang > 0 ? 'text-danger' : 'text-success';
    infoEl.style.fontWeight = '800';
    infoEl.innerText = s.bayar > 0
      ? (kurang > 0 ? '❌ Kurang Rp ' + kurang.toLocaleString('id-ID') : '✅ Kembalian Rp ' + kem.toLocaleString('id-ID'))
      : 'Isi uang bayar dulu';
  }
}

function setDiskonMeja(m, v, idx){
  getKasirMeja(m).diskon = Math.max(0, toAngka(v));
  updateRingkasanMeja(m, idx);
}
function setBayarMeja(m, v, idx){
  getKasirMeja(m).bayar = Math.max(0, toAngka(v));
  updateRingkasanMeja(m, idx);
}
function setBayarCepat(m, v, idx){
  let val = Math.max(0, toAngka(v));
  getKasirMeja(m).bayar = val;
  let inp = document.getElementById('mejaBayarInput_' + idx);
  if(inp) inp.value = val || '';
  updateRingkasanMeja(m, idx);
}
function setBayarPas(m, idx){
  let list = orderAktifMeja(m);
  let s = getKasirMeja(m);
  let h = hitungMeja(list, s.diskon);
  setBayarCepat(m, h.totalAkhir, idx);
}

function buatStruk(meja, list, sub, diskonMenu, diskonTambahan, totalAkhir, bayar, kem){
  let now = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  let t = '        WARUNGKU\n';
  t += '      ' + KODE + '\n';
  t += '============================\n';
  t += 'Meja  : ' + meja + '\nKasir : ' + (stafKasirDipilih || '-') + '\nBayar : ' + bayarDipilih + '\nTgl   : ' + now + '\n';
  t += '----------------------------\n';
  list.forEach(o => {
    let hd = hargaDiskon(o);
    t += o.menu + ' x' + o.qty + '\n';
    if(hd.disc > 0){
      t += '  Rp ' + hd.hAsli.toLocaleString('id-ID') + ' -' + hd.disc + '% = Rp ' + hd.hAkhir.toLocaleString('id-ID') + '\n';
    }
    t += '  '.padEnd(18, ' ') + 'Rp ' + hd.total.toLocaleString('id-ID') + '\n';
  });
  t += '----------------------------\n';
  t += 'Subtotal'.padEnd(20, ' ') + 'Rp ' + sub.toLocaleString('id-ID') + '\n';
  if(diskonMenu > 0) t += 'Diskon Menu'.padEnd(20, ' ') + '-Rp ' + diskonMenu.toLocaleString('id-ID') + '\n';
  if(diskonTambahan > 0) t += 'Diskon Tambahan'.padEnd(20, ' ') + '-Rp ' + diskonTambahan.toLocaleString('id-ID') + '\n';
  t += 'TOTAL'.padEnd(20, ' ') + 'Rp ' + totalAkhir.toLocaleString('id-ID') + '\n';
  if(bayarDipilih === 'Tunai'){
    t += 'Bayar'.padEnd(20, ' ') + 'Rp ' + (bayar || 0).toLocaleString('id-ID') + '\n';
    t += 'Kembali'.padEnd(20, ' ') + 'Rp ' + (kem || 0).toLocaleString('id-ID') + '\n';
  }
  t += '============================\n';
  t += '  Terima kasih! Datang lagi ya!\n';
  t += '  Harga sudah termasuk diskon\n';
  return t;
}

function hitungMeja(list, diskonTambahan){
  let subAsli = 0, subDiskon = 0;
  list.forEach(o => {
    let hd = hargaDiskon(o);
    subAsli += hd.hAsli * (o.qty || 1);
    subDiskon += hd.total;
  });
  let diskonMenu = Math.max(0, subAsli - subDiskon);
  let discExtra = Math.max(0, Math.min(subDiskon, diskonTambahan || 0));
  let totalAkhir = Math.max(0, subDiskon - discExtra);
  return { subAsli, subDiskon, diskonMenu, diskonTambahan: discExtra, totalAkhir };
}

function lihatStruk(meja){
  let list = orderAktifMeja(meja);
  if(!list.length) return;
  let s = getKasirMeja(meja);
  let h = hitungMeja(list, s.diskon);
  let kem = bayarDipilih === 'Tunai' ? Math.max(0, s.bayar - h.totalAkhir) : 0;
  strukTerakhir = buatStruk(meja, list, h.subDiskon, h.diskonMenu, h.diskonTambahan, h.totalAkhir, s.bayar, kem);
  document.getElementById('strukPrint').innerText = strukTerakhir;
  document.getElementById('strukInfo').innerText = '';
  document.getElementById('modalStruk').style.display = 'flex';
}

function tutupStruk(){ document.getElementById('modalStruk').style.display = 'none'; }

async function salinStruk(){
  let info = document.getElementById('strukInfo');
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(strukTerakhir);
      info.innerText = '✅ Struk tersalin!';
      return;
    }
  }catch(e){}
  try{
    let ta = document.createElement('textarea');
    ta.value = strukTerakhir;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = document.execCommand('copy');
    document.body.removeChild(ta);
    info.innerText = ok ? '✅ Struk tersalin!' : '❌ Gagal menyalin struk.';
  }catch(e){
    info.innerText = '❌ Gagal menyalin struk.';
  }
}

async function selesaiMeja(meja){
  if(_sedangLunas) return;
  if(!stafKasirDipilih) return alert('Pilih nama kasir dulu!');
  let list = orderAktifMeja(meja);
  if(!list.length) return;
  let s = getKasirMeja(meja);
  let h = hitungMeja(list, s.diskon);
  if(bayarDipilih === 'Tunai' && s.bayar < h.totalAkhir){
    return alert('Uang kurang! Total Rp ' + h.totalAkhir.toLocaleString('id-ID'));
  }
  if(!confirm('Lunaskan ' + meja + '? Total Rp ' + h.totalAkhir.toLocaleString('id-ID'))) return;
  _sedangLunas = true;
  try{
    let kem = bayarDipilih === 'Tunai' ? s.bayar - h.totalAkhir : 0;
    let sisaPotong = h.diskonTambahan;
    let stokKurang = {};
    let isOffline = !navigator.onLine;
    for(let i = 0; i < list.length; i++){
      let o = list[i];
      let hd = hargaDiskon(o);
      let potongTambahan = 0;
      if(i === list.length - 1){
        potongTambahan = Math.min(hd.total, sisaPotong);
      }else{
        let share = h.subDiskon > 0 ? hd.total / h.subDiskon : 0;
        potongTambahan = Math.min(hd.total, sisaPotong, Math.round(h.diskonTambahan * share));
      }
      sisaPotong -= potongTambahan;
      let totalFinal = Math.max(0, hd.total - potongTambahan);
      await updDocAman('orders', o.id, {
        status: 'selesai',
        kasir: stafKasirDipilih,
        bayar: bayarDipilih,
        total: String(totalFinal),
        harga_asli: hd.hAsli,
        diskon: hd.disc
      });
      let m = menuByNama(o.menu);
      if(m){
        stokKurang[m.id] = (stokKurang[m.id] || 0) + (o.qty || 1);
      }
    }
    for(let mid of Object.keys(stokKurang)){
      let m = db.menus.find(x => x.id === mid);
      if(m){
        let stokBaru = Math.max(0, (m.stok || 0) - stokKurang[mid]);
        m.stok = stokBaru;
        await updDocAman('menus', m.id, { stok: stokBaru });
      }
    }
    if(!isOffline) await tulisLogKasir('LUNAS_MEJA', meja + ' total Rp ' + h.totalAkhir + ' diskon Rp ' + (h.diskonMenu + h.diskonTambahan));
    strukTerakhir = buatStruk(meja, list, h.subDiskon, h.diskonMenu, h.diskonTambahan, h.totalAkhir, s.bayar, kem);
    delete kasirState[meja];
    if(isOffline){
      db.orders = db.orders.map(x => list.some(l => l.id === x.id) ? { ...x, status: 'selesai' } : x);
      renderKasir();
    } else {
      await loadAll(renderKasir);
    }
    document.getElementById('strukPrint').innerText = strukTerakhir;
    document.getElementById('modalStruk').style.display = 'flex';
    document.getElementById('strukInfo').innerText = isOffline ? '✅ ' + meja + ' lunas OFFLINE! Akan terkirim pas online.' : '✅ ' + meja + ' lunas! Kembalian Rp ' + kem.toLocaleString('id-ID');
  }catch(e){
    alert('Gagal memproses pembayaran: ' + e.message);
  }finally{
    _sedangLunas = false;
  }
}

async function batalOrder(id){
  let o = db.orders.find(x => x.id === id);
  if(!o || o.status === 'selesai' || o.status === 'batal') return;
  if(!confirm('Batalkan ' + o.meja + ' - ' + o.menu + '?')) return;
  await updDocAman('orders', id, { status: 'batal' });
  if(navigator.onLine) await tulisLogKasir('BATAL_ORDER', o.meja + ' - ' + o.menu + ' x' + o.qty);
  if(!navigator.onLine){
    db.orders = db.orders.map(x => x.id === id ? { ...x, status: 'batal' } : x);
    renderKasir();
  } else {
    await loadAll(renderKasir);
  }
}

function renderKasir(){
  let stafList = db.stafs.filter(s => s.p === 'Kasir' || s.p === 'Bos');
  document.getElementById('pilihKasirArea').innerHTML = stafList.length
    ? stafList.map(s => `<button class="btn-ghost ${stafKasirDipilih === s.n ? 'is-active' : ''}" onclick="pilihStafKasir('${escAttr(s.n)}')">🧾 ${esc(s.n)} ${stafKasirDipilih === s.n ? '✓' : ''}</button>`).join('')
    : '<span class="muted">Belum ada Kasir. Buat di BOS > Rakit.</span>';
  document.getElementById('pilihBayarArea').innerHTML = ['Tunai', 'QRIS', 'Transfer'].map(b => `<button class="btn-ghost ${bayarDipilih === b ? 'is-active' : ''}" onclick="pilihBayar('${b}')">${b} ${bayarDipilih === b ? '✓' : ''}</button>`).join('');
  let aktif = db.orders.filter(o => o.status !== 'selesai' && o.status !== 'batal');
  let perMeja = {};
  aktif.forEach(o => {
    if(!perMeja[o.meja]) perMeja[o.meja] = [];
    perMeja[o.meja].push(o);
  });
  let entries = Object.entries(perMeja);
  document.getElementById('listKasir').innerHTML = entries.length
    ? entries.map(([meja, list], idx) => {
        let s = getKasirMeja(meja);
        let h = hitungMeja(list, s.diskon);
        let kem = bayarDipilih === 'Tunai' ? Math.max(0, s.bayar - h.totalAkhir) : 0;
        let kurang = bayarDipilih === 'Tunai' ? Math.max(0, h.totalAkhir - s.bayar) : 0;
        return `<div class="meja-kasir"><h3>🪑 ${esc(meja)} - ${list.length} item</h3>`
          + list.map(o => {
              let hd = hargaDiskon(o);
              return `<div class="item"><div><b>${esc(o.menu)} x${o.qty}</b><br><small>Pelayan: ${esc(o.pelayan || '-')} • ${esc(o.status)}${hd.disc > 0 ? ' • <b class="text-danger">Diskon ' + hd.disc + '%</b>' : ''}</small></div><div><b>Rp ${hd.total.toLocaleString('id-ID')}</b>${hd.disc > 0 ? `<br><small><s>Rp ${(hd.hAsli * (o.qty || 1)).toLocaleString('id-ID')}</s></small>` : ''}<br><button class="btn-batal" onclick="batalOrder('${o.id}')">Batal</button></div></div>`;
            }).join('')
          + `<p><b>Subtotal: Rp ${h.subDiskon.toLocaleString('id-ID')}</b>${h.diskonMenu > 0 ? ` <span class="text-danger">(Hemat Rp ${h.diskonMenu.toLocaleString('id-ID')} dari diskon menu)</span>` : ''}</p>`
          + `<label>Diskon Tambahan (Rp) - misal voucher</label><input type="number" min="0" placeholder="0" value="${s.diskon || ''}" oninput="setDiskonMeja('${escAttr(meja)}',this.value,${idx})">`
          + `<p id="mejaTotal_${idx}" style="font-weight:800">TOTAL: Rp ${h.totalAkhir.toLocaleString('id-ID')}</p>`
          + (bayarDipilih === 'Tunai'
              ? `<label>Uang Bayar (Rp)</label><input id="mejaBayarInput_${idx}" type="number" min="0" placeholder="50000" value="${s.bayar || ''}" oninput="setBayarMeja('${escAttr(meja)}',this.value,${idx})"><div class="row"><button class="btn-ghost" onclick="setBayarPas('${escAttr(meja)}',${idx})">Pas</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',50000,${idx})">50rb</button><button class="btn-ghost" onclick="setBayarCepat('${escAttr(meja)}',100000,${idx})">100rb</button></div><p id="mejaBayarInfo_${idx}" class="${kurang > 0 ? 'text-danger' : 'text-success'}" style="font-weight:800">${s.bayar > 0 ? (kurang > 0 ? '❌ Kurang Rp ' + kurang.toLocaleString('id-ID') : '✅ Kembalian Rp ' + kem.toLocaleString('id-ID')) : 'Isi uang bayar dulu'}</p>`
              : `<p class="muted">${bayarDipilih} - tidak perlu kembalian.</p>`)
          + `<div class="row"><button class="btn-green" onclick="selesaiMeja('${escAttr(meja)}')">✅ LUNAS</button><button class="btn-blue" onclick="lihatStruk('${escAttr(meja)}')">🧾 STRUK</button></div></div>`;
      }).join('')
    : '<p class="muted">Belum ada order. Menunggu Pelayan.</p>';
}

cekLisensiKasir().then(() => {
  loadAll(renderKasir);
  startPush(renderKasir);
  setTimeout(syncOfflineKasir, 2000);
}).catch(e => {
  console.log('Lisensi gagal:', e.message);
  let sk = document.getElementById('statusKonek');
  if(sk) sk.innerHTML = '❌ Gagal cek lisensi: ' + esc(e.message) + ' <button class="btn-ghost" onclick="location.reload()">Coba Lagi</button>';
});
