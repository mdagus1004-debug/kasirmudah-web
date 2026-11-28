// === DATA MENU ===
const MENU = [
  {id:1, nama:'Nasi Goreng', harga:15000, ke:'dapur'},
  {id:2, nama:'Mie Goreng', harga:13000, ke:'dapur'},
  {id:3, nama:'Es Teh', harga:5000, ke:'air'},
  {id:4, nama:'Kopi', harga:8000, ke:'air'},
];

let peran = localStorage.getItem('warung_peran') || '';
let keranjang = [];
let orders = JSON.parse(localStorage.getItem('warung_orders') || '[]');

// === PILIH PERAN ===
function pilihPeran(p){
  peran = p;
  localStorage.setItem('warung_peran', p);
  tampilkanLayar();
}

// === GANTI PERAN / LOGOUT - BARU ===
function gantiPeran(){
  localStorage.removeItem('warung_peran');
  // Orders TIDAK dihapus, biar tidak hilang pas ganti peran
  location.href = location.href.split('?')[0];
}

// === TAMPILKAN LAYAR - 1 SCRIPT UNTUK SEMUA, BOS CUMA LIHAT ===
function tampilkanLayar(){
  document.getElementById('pilih-peran').style.display = 'none';
  document.getElementById('info-peran').innerText = 'Peran: ' + peran.toUpperCase();

  if(peran === 'pelayan'){
    document.getElementById('layar-pelayan').style.display = 'block';
    gambarMenu();
  } else {
    document.getElementById('layar-order').style.display = 'block';
    document.getElementById('judul-order').innerText =
      peran === 'bos' ? 'KACA KASIR - Bos Cuma Lihat' :
      peran === 'kasir' ? 'KASIR - Bisa Pencet' : 'ORDER - ' + peran.toUpperCase();
    if(peran === 'kasir') document.getElementById('area-kurir').style.display = 'block';
  }
  gambarOrder();
}

function gambarMenu(){
  document.getElementById('daftar-menu').innerHTML = MENU.map(m =>
    `<button onclick="tambahKeranjang(${m.id})">${m.nama} - Rp ${m.harga} (${m.ke})</button>`
  ).join('');
}

function tambahKeranjang(id){
  const item = MENU.find(m=>m.id===id);
  keranjang.push(item);
  document.getElementById('keranjang-text').innerText = keranjang.map(k=>k.nama).join(', ');
}

function kirimOrder(){
  if(keranjang.length===0) return alert('Keranjang kosong');
  const meja = document.getElementById('input-meja').value;
  const baru = {
    id: Date.now(),
    meja: meja,
    items: keranjang,
    total: keranjang.reduce((a,b)=>a+b.harga,0),
    sudahBayar: false,
    waktu: new Date().toLocaleTimeString('id-ID')
  };
  orders.push(baru);
  simpan();
  keranjang = [];
  document.getElementById('keranjang-text').innerText = 'Kosong';
  alert('Terkirim ke Dapur & Air & Kasir!');
}

// === GAMBAR ORDER - KASIR DAN BOS PAKAI FUNGSI YANG SAMA, JADI PASTI SAMA ===
function gambarOrder(){
  const list = document.getElementById('list-order');
  if(!list) return;
  // Filter: Dapur cuma lihat makanan, Air cuma lihat minuman, Kasir & Bos lihat semua
  let tampil = orders;
  if(peran==='dapur') tampil = orders.filter(o=>o.items.some(i=>i.ke==='dapur'));
  if(peran==='air') tampil = orders.filter(o=>o.items.some(i=>i.ke==='air'));

  list.innerHTML = tampil.map(o=>`
    <div class="kartu-order ${o.sudahBayar?'bayar':''}">
      <b>Meja ${o.meja}</b> - ${o.waktu}<br>
      ${o.items.map(i=>i.nama).join(', ')}<br>
      Total: Rp ${o.total} - ${o.sudahBayar?'SUDAH BAYAR':'BELUM BAYAR'}
      ${peran==='kasir' ? `<br><button onclick="tandaiBayar(${o.id})">SUDAH BAYAR</button><button onclick="hapusOrder(${o.id})" style="background:#f44336">BATAL</button>` : ''}
      ${peran==='bos' ? `<br><i>Bos cuma lihat, tidak bisa pencet</i>` : ''}
    </div>
  `).join('') || '<p>Belum ada order</p>';

  const total = orders.filter(o=>o.sudahBayar).reduce((a,b)=>a+b.total,0);
  document.getElementById('total-hari').innerText = 'Rp ' + total.toLocaleString('id-ID');
}

function tandaiBayar(id){
  if(peran!=='kasir') return; // Bos tidak bisa
  orders = orders.map(o=>o.id===id?{...o,sudahBayar:true}:o);
  simpan();
}
function hapusOrder(id){
  if(peran!=='kasir') return;
  orders = orders.filter(o=>o.id!==id);
  simpan();
}

function simpan(){
  localStorage.setItem('warung_orders', JSON.stringify(orders));
  gambarOrder();
  // Kalau Kasir, otomatis jadi kurir: simpan kaca untuk Bos
  if(peran==='kasir'){
    localStorage.setItem('warung_kaca_bos', JSON.stringify({orders, waktu:new Date().toLocaleTimeString('id-ID')}));
  }
}

// === KURIR: Kasir kirim kaca ke Bos ===
function salinLinkBos(){
  const data = btoa(JSON.stringify(orders));
  const link = location.href.split('?')[0] + '?bos=' + data;
  document.getElementById('link-bos-text').innerText = link;
  navigator.clipboard.writeText(link);
  alert('Link Bos tersalin! Kirim via WA ke Bos');
}
function kirimKeBos(){
  salinLinkBos();
}

// Kalau buka link Bos, langsung tampil kaca Kasir
const params = new URLSearchParams(location.search);
if(params.get('bos')){
  try{
    orders = JSON.parse(atob(params.get('bos')));
    peran = 'bos';
    localStorage.setItem('warung_peran','bos');
  }catch(e){}
}

// Jalan pertama kali
if(peran) tampilkanLayar();

// Biar kalau ada HP lain ubah, layar ikut update (di Router yang sama)
window.addEventListener('storage', (e)=>{
  if(e.key==='warung_orders'){
    orders = JSON.parse(e.newValue||'[]');
    gambarOrder();
  }
}); 
