// otak.js - VERSI SERVER (bukan localStorage lagi)
let socket;
let peranSaya = localStorage.getItem('peran-warung') || '';
let ordersSaya = [];
let keranjang = [];
let totalHariIni = 0;

const MENU = [
  { nama: 'Nasi Goreng', harga: 15000, jenis: 'dapur' },
  { nama: 'Mie Goreng', harga: 13000, jenis: 'dapur' },
  { nama: 'Ayam Goreng', harga: 18000, jenis: 'dapur' },
  { nama: 'Es Teh', harga: 5000, jenis: 'air' },
  { nama: 'Es Jeruk', harga: 7000, jenis: 'air' },
  { nama: 'Kopi', harga: 6000, jenis: 'air' },
  { nama: 'Air Putih', harga: 3000, jenis: 'air' },
];

// --- SAMBUNG KE SERVER ---
function sambungKeServer() {
  if (typeof io === 'undefined') {
    document.getElementById('info-koneksi').innerText = 'Gagal: Server belum jalan. Cek HP Kasir!';
    return;
  }
  socket = io();
  socket.on('connect', () => {
    document.getElementById('info-koneksi').innerText = 'Router: Nyambung ✅';
    socket.emit('join', peranSaya);
  });
  socket.on('disconnect', () => {
    document.getElementById('info-koneksi').innerText = 'Router: Putus ❌ Cek WiFi';
  });
  socket.on('semua-order', (data) => { ordersSaya = data; tampilkanOrder(); hitungTotal(); });
  socket.on('order-baru', (order) => {
    ordersSaya.push(order);
    tampilkanOrder(); hitungTotal();
    if (peranSaya === 'dapur' || peranSaya === 'air') bunyiTing();
  });
  socket.on('status-berubah', (orderUpdate) => {
    const i = ordersSaya.findIndex(o => o.id === orderUpdate.id);
    if (i !== -1) ordersSaya[i] = orderUpdate;
    tampilkanOrder(); hitungTotal();
  });
}

// --- PILIH PERAN ---
function pilihPeran(peranBaru) {
  peranSaya = peranBaru;
  localStorage.setItem('peran-warung', peranBaru);
  document.getElementById('pilih-peran').style.display = 'none';
  tampilkanHalamanSesuaiPeran();
  sambungKeServer();
}

function gantiPeran() {
  localStorage.removeItem('peran-warung');
  location.reload();
}

function tampilkanHalamanSesuaiPeran() {
  document.getElementById('info-peran').innerText = 'Saya: ' + peranSaya.toUpperCase();
  document.getElementById('judul').innerText = 'WARUNG - ' + peranSaya.toUpperCase();
  document.getElementById('pilih-peran').style.display = 'none';

  if (peranSaya === 'pelayan') {
    document.getElementById('layar-pelayan').style.display = 'block';
    tampilkanMenu();
  } else {
    document.getElementById('layar-order').style.display = 'block';
    document.getElementById('judul-order').innerText =
      peranSaya === 'bos' ? 'BOS - Ngintip Saja (Tidak Bisa Pencet)' :
      peranSaya === 'dapur' ? 'DAPUR - Order Makanan' :
      peranSaya === 'air' ? 'AIR - Order Minuman' : 'KASIR - Semua Order';
    if (peranSaya === 'kasir') {
      document.getElementById('area-kurir').style.display = 'block';
      document.getElementById('area-kasir').style.display = 'block';
    }
  }
  tampilkanOrder();
}

// --- PELAYAN ---
function tampilkanMenu() {
  const el = document.getElementById('daftar-menu');
  if (!el) return;
  el.innerHTML = '';
  MENU.forEach((m, idx) => {
    const btn = document.createElement('button');
    btn.innerText = `${m.nama} - Rp ${m.harga}`;
    btn.onclick = () => tambahKeranjang(idx);
    el.appendChild(btn);
  });
  updateKeranjangText();
}

function tambahKeranjang(idx) {
  const item = MENU[idx];
  const ada = keranjang.find(k => k.nama === item.nama);
  if (ada) ada.qty++;
  else keranjang.push({ ...item, qty: 1 });
  updateKeranjangText();
}

function updateKeranjangText() {
  const el = document.getElementById('keranjang-text');
  if (!el) return;
  el.innerText = keranjang.length === 0 ? 'Kosong' : keranjang.map(k => `${k.qty}x ${k.nama}`).join(', ');
}

function kirimOrder() {
  if (keranjang.length === 0) return alert('Keranjang kosong!');
  const meja = document.getElementById('input-meja').value || '1';
  const catatan = document.getElementById('input-catatan')?.value || '';
  socket.emit('order-baru', { meja, items: keranjang, catatan });
  keranjang = [];
  updateKeranjangText();
  if (document.getElementById('input-catatan')) document.getElementById('input-catatan').value = '';
  alert('Terkirim ke Dapur & Air!');
}

// --- DAPUR / AIR / KASIR ---
function tampilkanOrder() {
  // Filter biar Dapur cuma lihat makanan, Air cuma lihat minuman
  let list = ordersSaya;
  if (peranSaya === 'dapur') list = ordersSaya.filter(o => o.items.some(it => it.jenis === 'dapur'));
  if (peranSaya === 'air') list = ordersSaya.filter(o => o.items.some(it => it.jenis === 'air'));

  const targetId = peranSaya === 'pelayan' ? 'list-order-pelayan' : 'list-order';
  const el = document.getElementById(targetId);
  if (!el) return;
  el.innerHTML = list.length === 0 ? '<p>Belum ada order.</p>' : '';

  [...list].reverse().forEach(o => {
    const total = o.items.reduce((s, it) => s + it.harga * it.qty, 0);
    const div = document.createElement('div');
    div.style.border = '1px solid #ccc'; div.style.padding = '10px'; div.style.margin = '5px 0';
    let tombol = '';
    if (peranSaya === 'dapur' || peranSaya === 'air') {
      if (o.status === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak')">MULAI MASAK</button>`;
      if (o.status === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap')">SUDAH SIAP</button>`;
    }
    if (peranSaya === 'kasir') {
      if (o.status !== 'selesai') tombol = `<button onclick="ubahStatus(${o.id}, 'selesai')">SELESAI / BAYAR</button>`;
    }
    // Bos: tombol kosong, cuma lihat
    div.innerHTML = `<b>Meja ${o.meja} - ${o.status.toUpperCase()}</b> (${o.waktu})<br>${o.items.map(it => `${it.qty}x ${it.nama}`).join('<br>')}<br>Catatan: ${o.catatan || '-'}<br><b>Total: Rp ${total}</b><br>${tombol}`;
    el.appendChild(div);
  });
}

function ubahStatus(id, statusBaru) {
  if (peranSaya === 'bos') return alert('Bos cuma bisa lihat!');
  socket.emit('ubah-status', { id, statusBaru });
}

function hitungTotal() {
  totalHariIni = ordersSaya.filter(o => o.status === 'selesai').reduce((s, o) => s + o.items.reduce((a, it) => a + it.harga * it.qty, 0), 0);
  const el = document.getElementById('total-hari');
  if (el) el.innerText = 'Rp ' + totalHariIni.toLocaleString('id-ID');
}

function resetHarian() {
  if (peranSaya !== 'kasir') return;
  if (!confirm('Reset semua?')) return;
  socket.emit('reset-harian');
}

// --- BOS / KURIR ---
function salinLinkBos() {
  const link = location.origin + '/api/bos';
  document.getElementById('link-bos-text').innerText = link;
  navigator.clipboard?.writeText(link).then(() => alert('Link Bos tersalin! Kirim ke WA Bos.'));
}
function kirimKeBos() {
  // Nanti di Langkah 3 ini yang kirim kaca ke Bos lewat internet
  alert('Ini Langkah 3: Nanti HP Kasir kirim data ini ke Bos lewat internet.\nTotal sekarang: Rp ' + totalHariIni);
}
function bunyiTing() {
  try { new Audio('https://actions.google.com/sounds/v1/alarms/beep_short.ogg').play(); } catch(e) {}
}

// --- JALAN PERTAMA KALI ---
document.addEventListener('DOMContentLoaded', () => {
  if (peranSaya) {
    tampilkanHalamanSesuaiPeran();
    sambungKeServer();
  } else {
    document.getElementById('info-peran').innerText = 'Pilih peran dulu di bawah';
  }
  tampilkanMenu();
});
