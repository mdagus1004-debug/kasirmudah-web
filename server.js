// otak.js - LENGKAP: PIN + STATUS PISAH + AUTOSAVE (di server)
// File ini jalan di semua HP: Pelayan, Dapur, Air, Kasir, Bos

let socket = null;
let peranSaya = localStorage.getItem('peran-warung') || '';
let pinSaya = localStorage.getItem('pin-warung') || '';
let ordersSaya = [];
let keranjang = [];

// --- MENU WARUNG ---
// Ganti harga / nama di sini aja
const MENU = [
  { nama: 'Nasi Goreng', harga: 15000, jenis: 'dapur' },
  { nama: 'Mie Goreng', harga: 13000, jenis: 'dapur' },
  { nama: 'Ayam Goreng + Nasi', harga: 18000, jenis: 'dapur' },
  { nama: 'Telur Dadar + Nasi', harga: 10000, jenis: 'dapur' },
  { nama: 'Es Teh Manis', harga: 5000, jenis: 'air' },
  { nama: 'Es Jeruk', harga: 7000, jenis: 'air' },
  { nama: 'Kopi Hitam', harga: 5000, jenis: 'air' },
  { nama: 'Air Mineral', harga: 3000, jenis: 'air' },
];

// --- SAAT PERTAMA BUKA ---
window.onload = function() {
  if (!peranSaya) {
    document.getElementById('pilih-peran').style.display = 'block';
    sembunyikanSemuaHalaman();
  } else {
    document.getElementById('pilih-peran').style.display = 'none';
    tampilkanHalamanSesuaiPeran();
    sambungKeServer();
  }
  tampilkanMenu();
  tampilkanKeranjang();
};

function sembunyikanSemuaHalaman() {
  ['halaman-pelayan', 'halaman-dapur', 'halaman-air', 'halaman-kasir', 'halaman-bos'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

function tampilkanHalamanSesuaiPeran() {
  sembunyikanSemuaHalaman();
  const map = {
    'pelayan': 'halaman-pelayan',
    'dapur': 'halaman-dapur',
    'air': 'halaman-air',
    'kasir': 'halaman-kasir',
    'bos': 'halaman-bos'
  };
  const target = document.getElementById(map[peranSaya]);
  if (target) target.style.display = 'block';
  const info = document.getElementById('info-peran');
  if (info) info.innerText = 'Kamu: ' + peranSaya.toUpperCase();
  if (peranSaya === 'bos') tampilkanLinkBos();
}

// --- PILIH PERAN + PIN (PERBAIKAN NO.3) ---
function pilihPeran(peranBaru) {
  if (peranBaru === 'kasir' || peranBaru === 'bos') {
    const pin = prompt('Masukkan PIN ' + peranBaru.toUpperCase() + ':');
    if (!pin) return alert('Batal, PIN wajib diisi');
    pinSaya = pin;
    localStorage.setItem('pin-warung', pinSaya);
  } else {
    pinSaya = '';
    localStorage.removeItem('pin-warung');
  }
  peranSaya = peranBaru;
  localStorage.setItem('peran-warung', peranBaru);
  document.getElementById('pilih-peran').style.display = 'none';
  tampilkanHalamanSesuaiPeran();
  sambungKeServer();
}

function gantiPeran() {
  localStorage.removeItem('peran-warung');
  localStorage.removeItem('pin-warung');
  location.reload();
}

// --- SAMBUNG KE SERVER ---
function sambungKeServer() {
  if (typeof io === 'undefined') {
    const el = document.getElementById('info-koneksi');
    if (el) el.innerText = 'Gagal: Server belum jalan. Cek HP Kasir!';
    return;
  }
  socket = io();

  socket.on('connect', () => {
    const el = document.getElementById('info-koneksi');
    if (el) el.innerText = 'Router: Nyambung ✅';
    pinSaya = localStorage.getItem('pin-warung') || pinSaya;
    socket.emit('join', { peran: peranSaya, pin: pinSaya });
  });

  socket.on('join-ditolak', (pesan) => {
    alert(pesan + '\nBalik ke pilih peran.');
    localStorage.removeItem('peran-warung');
    localStorage.removeItem('pin-warung');
    location.reload();
  });

  socket.on('join-ok', () => {
    const el = document.getElementById('info-koneksi');
    if (el) el.innerText = 'Router: Nyambung ✅ - ' + peranSaya;
  });

  socket.on('disconnect', () => {
    const el = document.getElementById('info-koneksi');
    if (el) el.innerText = 'Router: Putus ❌ Cek WiFi';
  });

  socket.on('semua-order', (data) => {
    ordersSaya = data;
    tampilkanOrder();
    hitungTotal();
  });

  socket.on('order-baru', (order) => {
    ordersSaya.push(order);
    tampilkanOrder();
    hitungTotal();
    if (peranSaya === 'dapur' || peranSaya === 'air') bunyiTing();
  });

  socket.on('status-berubah', (orderUpdate) => {
    const i = ordersSaya.findIndex(o => o.id === orderUpdate.id);
    if (i !== -1) ordersSaya[i] = orderUpdate;
    tampilkanOrder();
    hitungTotal();
  });
}

// --- MENU & KERANJANG (PELAYAN) ---
function tampilkanMenu() {
  const el = document.getElementById('list-menu');
  if (!el) return;
  el.innerHTML = '';
  MENU.forEach((m, idx) => {
    const btn = document.createElement('button');
    btn.style.margin = '3px';
    btn.style.padding = '8px';
    btn.innerText = `${m.nama} - Rp ${m.harga} ${m.jenis === 'dapur' ? '🍳' : '🥤'}`;
    btn.onclick = () => tambahKeKeranjang(idx);
    el.appendChild(btn);
  });
}

function tambahKeKeranjang(idx) {
  const menu = MENU[idx];
  const ada = keranjang.find(k => k.nama === menu.nama);
  if (ada) ada.qty++;
  else keranjang.push({ nama: menu.nama, harga: menu.harga, jenis: menu.jenis, qty: 1 });
  tampilkanKeranjang();
}

function kurangDariKeranjang(nama) {
  const ada = keranjang.find(k => k.nama === nama);
  if (!ada) return;
  ada.qty--;
  if (ada.qty <= 0) keranjang = keranjang.filter(k => k.nama !== nama);
  tampilkanKeranjang();
}

function hapusDariKeranjang(nama) {
  keranjang = keranjang.filter(k => k.nama !== nama);
  tampilkanKeranjang();
}

function tampilkanKeranjang() {
  const el = document.getElementById('isi-keranjang');
  if (!el) return;
  if (keranjang.length === 0) { el.innerHTML = '<p>Keranjang kosong.</p>'; return; }
  let html = '';
  let total = 0;
  keranjang.forEach(k => {
    total += k.harga * k.qty;
    html += `<div style="display:flex;justify-content:space-between;margin:4px 0">
      <span>${k.qty}x ${k.nama} - Rp ${k.harga * k.qty}</span>
      <span>
        <button onclick="kurangDariKeranjang('${k.nama}')">-</button>
        <button onclick="tambahKeKeranjang(MENU.findIndex(m=>m.nama==='${k.nama}'))">+</button>
        <button onclick="hapusDariKeranjang('${k.nama}')">Hapus</button>
      </span>
    </div>`;
  });
  html += `<hr><b>Total: Rp ${total}</b>`;
  el.innerHTML = html;
}

function kirimOrder() {
  if (keranjang.length === 0) return alert('Keranjang masih kosong!');
  const meja = document.getElementById('input-meja')?.value;
  if (!meja) return alert('Isi dulu nomor meja!');
  const catatan = document.getElementById('input-catatan')?.value || '';
  socket.emit('order-baru', { meja, items: keranjang, catatan });
  keranjang = [];
  tampilkanKeranjang();
  if (document.getElementById('input-catatan')) document.getElementById('input-catatan').value = '';
  alert('Order Meja ' + meja + ' terkirim!');
}

// --- TAMPIL ORDER (PERBAIKAN NO.2: STATUS PISAH) ---
function tampilkanOrder() {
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

    const itemDapur = o.items.filter(it => it.jenis === 'dapur');
    const itemAir = o.items.filter(it => it.jenis === 'air');
    let isi = '';
    if (itemDapur.length > 0) isi += `<b>🍳 Dapur [${(o.statusDapur || o.status || 'baru').toUpperCase()}]:</b><br>${itemDapur.map(it => `${it.qty}x ${it.nama}`).join('<br>')}<br>`;
    if (itemAir.length > 0) isi += `<b>🥤 Air [${(o.statusAir || o.status || 'baru').toUpperCase()}]:</b><br>${itemAir.map(it => `${it.qty}x ${it.nama}`).join('<br>')}<br>`;

    let tombol = '';
    if (peranSaya === 'dapur') {
      if (o.statusDapur === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'dapur')">MULAI MASAK</button>`;
      else if (o.statusDapur === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'dapur')">MAKANAN SIAP</button>`;
      else if (o.statusDapur === 'siap') tombol = `<small>✅ Makanan sudah siap, tunggu minuman</small>`;
      else if (o.statusDapur === 'tidak-ada') tombol = `<small>Tidak ada makanan di order ini</small>`;
    }
    if (peranSaya === 'air') {
      if (o.statusAir === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'air')">MULAI BUAT</button>`;
      else if (o.statusAir === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'air')">MINUMAN SIAP</button>`;
      else if (o.statusAir === 'siap') tombol = `<small>✅ Minuman sudah siap, tunggu makanan</small>`;
      else if (o.statusAir === 'tidak-ada') tombol = `<small>Tidak ada minuman di order ini</small>`;
    }
    if (peranSaya === 'kasir') {
      if (o.status !== 'selesai') tombol = `<button onclick="ubahStatus(${o.id}, 'selesai', 'kasir')">SELESAI / BAYAR</button>`;
      else tombol = `<small>✅ Sudah dibayar</small>`;
    }
    if (peranSaya === 'pelayan') {
      tombol = `<small>Status: ${(o.status || 'baru').toUpperCase()} | Dapur: ${(o.statusDapur || '-').toUpperCase()} | Air: ${(o.statusAir || '-').toUpperCase()}</small>`;
    }

    div.innerHTML = `<b>Meja ${o.meja} - TOTAL: ${(o.status || 'baru').toUpperCase()}</b> (${o.waktu || ''})<br>${isi}Catatan: ${o.catatan || '-'}<br><b>Total: Rp ${total}</b><br>${tombol}`;
    el.appendChild(div);
  });
}

function ubahStatus(id, statusBaru, bagian) {
  if (peranSaya === 'bos') return alert('Bos cuma bisa lihat!');
  if (!socket) return alert('Belum nyambung ke server!');
  socket.emit('ubah-status', { id, statusBaru, bagian });
}

// --- KASIR ---
function hitungTotal() {
  const el = document.getElementById('total-hari-ini');
  if (!el) return;
  const total = ordersSaya
    .filter(o => o.status === 'selesai')
    .reduce((s, o) => s + o.items.reduce((a, it) => a + it.harga * it.qty, 0), 0);
  el.innerText = 'Total Hari Ini: Rp ' + total;
}

function resetHarian() {
  if (peranSaya !== 'kasir') return alert('Cuma kasir yang bisa reset!');
  if (!confirm('Yakin reset semua order hari ini? Total akan jadi 0.')) return;
  socket.emit('reset-harian');
}

// --- BOS ---
function tampilkanLinkBos() {
  const pinBos = localStorage.getItem('pin-warung') || '9999';
  const link = location.origin + '/api/bos?pin=' + pinBos;
  const el = document.getElementById('link-bos-text');
  if (el) el.innerText = link;
}

function salinLinkBos() {
  const pinBos = localStorage.getItem('pin-warung') || '9999';
  const link = location.origin + '/api/bos?pin=' + pinBos;
  const el = document.getElementById('link-bos-text');
  if (el) el.innerText = link;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(link).then(() => alert('Link Bos tersalin! Kirim ke WA Bos.'));
  } else {
    alert(link);
  }
}

// --- BUNYI ---
function bunyiTing() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.2;
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 500);
  } catch (e) { console.log('Bunyi gagal:', e.message); }
}
