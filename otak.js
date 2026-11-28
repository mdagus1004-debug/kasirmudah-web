// otak.js - OTAK DI SEMUA HP
// Dulu: simpan di localStorage HP masing-masing (makanya tidak nyambung)
// Sekarang: semua ngomong ke Server di HP Kasir pakai Socket.io

let socket;
let peranSaya = 'pelayan'; // default, nanti diubah dari tombol pilih peran
let ordersSaya = []; // ini cuma salinan, aslinya ada di Server
let keranjang = []; // buat pelayan milih menu

// 1. SAMBUNG KE SERVER SAAT APLIKASI DIBUKA
function sambungKeServer() {
  // io() ini otomatis nyambung ke HP Kasir, karena kita buka web dari IP Kasir
  // Misal buka http://192.168.1.5:3000, otomatis nyambung ke situ
  socket = io();

  socket.on('connect', () => {
    console.log('Nyambung ke Server Kasir!');
    // Kasih tau Server: saya ini siapa
    socket.emit('join', peranSaya);
    updateStatusKoneksi('Nyambung ✅');
  });

  socket.on('disconnect', () => {
    updateStatusKoneksi('Putus ❌ Cek WiFi');
  });

  // 2. SERVER KIRIM SEMUA ORDER YANG ADA (pas baru buka aplikasi)
  socket.on('semua-order', (semuaOrderDariServer) => {
    ordersSaya = semuaOrderDariServer;
    tampilkanOrder();
  });

  // 3. ADA ORDER BARU DARI PELAYAN LAIN
  socket.on('order-baru', (orderBaru) => {
    ordersSaya.push(orderBaru);
    tampilkanOrder();
    // Kalau kamu di Dapur, kasih bunyi "ting!" biar kedengeran
    if (peranSaya === 'dapur' || peranSaya === 'air') {
      bunyiTing();
    }
  });

  // 4. STATUS BERUBAH (Dapur pencet Masak / Siap)
  socket.on('status-berubah', (orderUpdate) => {
    const i = ordersSaya.findIndex(o => o.id === orderUpdate.id);
    if (i !== -1) ordersSaya[i] = orderUpdate;
    tampilkanOrder();
  });
}

// 5. PILIH PERAN - Ini tombol di awal: Saya Pelayan / Dapur / Kasir / Bos
function pilihPeran(peranBaru) {
  peranSaya = peranBaru;
  // Simpan peran saja di HP, data order JANGAN disimpan di sini lagi
  localStorage.setItem('peran-warung', peranBaru);
  sambungKeServer();
  tampilkanHalamanSesuaiPeran();
}

// 6. PELAYAN KIRIM ORDER - Ini gantiin localStorage.setItem yang lama
function kirimOrder(meja, catatan) {
  if (keranjang.length === 0) {
    alert('Keranjang masih kosong!');
    return;
  }

  // Kirim ke Server, bukan simpan di HP sendiri
  socket.emit('order-baru', {
    meja: meja,
    items: keranjang,
    catatan: catatan
  });

  keranjang = []; // kosongkan keranjang
  tampilkanKeranjang();
  alert('Order terkirim ke Dapur!');
}

// 7. DAPUR / AIR UBAH STATUS
function ubahStatus(idOrder, statusBaru) {
  // Bos tidak boleh, Server akan tolak juga
  if (peranSaya === 'bos') {
    alert('Bos cuma bisa lihat!');
    return;
  }
  socket.emit('ubah-status', { id: idOrder, statusBaru: statusBaru });
}

// 8. KASIR RESET HARIAN (Tutup Warung)
function resetHarian() {
  if (peranSaya !== 'kasir') return;
  if (!confirm('Yakin reset semua order hari ini?')) return;
  socket.emit('reset-harian');
}

// --- FUNGSI TAMPILAN - Kamu sesuaikan sama index.html kamu ---
function tampilkanOrder() {
  const tempat = document.getElementById('daftar-order');
  if (!tempat) return;

  tempat.innerHTML = '';
  ordersSaya.forEach(order => {
    const div = document.createElement('div');
    div.className = 'card-order status-' + order.status;
    div.innerHTML = `
      <b>Meja ${order.meja} - ${order.status.toUpperCase()}</b> - ${order.waktu}<br>
      ${order.items.map(it => `${it.qty}x ${it.nama} - Rp ${it.harga * it.qty}`).join('<br>')}
      <br><small>${order.catatan || ''}</small><br>
      <div class="tombol">
        ${peranSaya === 'dapur' ? `<button onclick="ubahStatus(${order.id}, 'masak')">Masak</button> <button onclick="ubahStatus(${order.id}, 'siap')">Siap</button>` : ''}
        ${peranSaya === 'kasir' ? `<button onclick="ubahStatus(${order.id}, 'selesai')">Selesai / Bayar</button>` : ''}
      </div>
    `;
    tempat.appendChild(div);
  });
}

function tampilkanKeranjang() { /* fungsi kamu yang lama, biarkan */ }
function tampilkanHalamanSesuaiPeran() { /* fungsi kamu yang lama, biarkan */ }
function updateStatusKoneksi(teks) {
  const el = document.getElementById('status-koneksi');
  if (el) el.innerText = teks;
}
function bunyiTing() {
  try { new Audio('https://actions.google.com/sounds/v1/alarms/beep_short.ogg').play(); } catch(e){}
}

// JALAN PERTAMA KALI SAAT BUKA WEB
document.addEventListener('DOMContentLoaded', () => {
  const peranTersimpan = localStorage.getItem('peran-warung');
  if (peranTersimpan) {
    peranSaya = peranTersimpan;
    sambungKeServer();
  }
});
