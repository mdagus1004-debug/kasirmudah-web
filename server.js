// server.js - SERVER WARUNG
// Tinggal di HP Kasir. Jalan pakai WiFi warung, tanpa internet pun jalan.

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" } // biar semua HP di warung boleh nyambung
});

const PORT = 3000;

// 1. PUSAT DATA - Ini papan tulisnya. Semua order disimpan di sini, bukan di HP masing-masing
let orders = []; // { id, meja, items, status: 'baru' | 'masak' | 'siap' | 'selesai', waktu }
let totalHariIni = 0;
let idCounter = 1;

// 2. KASIH FILE WEB KE HP LAIN
// HP Pelayan / Dapur tinggal buka http://IP-KASIR:3000
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// 3. JENDELA BOS - Cuma bisa LIHAT, tidak bisa ubah
// Bos di luar negeri buka: http://IP-KASIR:3000/api/bos
// Kalau HP Kasir ada internet + pakai Ngrok/Tailscale, link ini yang dikasih ke Bos
app.get('/api/bos', (req, res) => {
  res.json({
    status: 'ok',
    waktuServer: new Date().toISOString(),
    totalHariIni,
    jumlahOrder: orders.length,
    orderAktif: orders.filter(o => o.status !== 'selesai'),
    orderSelesai: orders.filter(o => o.status === 'selesai').slice(-20)
  });
});

app.get('/api/status', (req, res) => {
  res.json({ status: 'Server Warung Jalan', hpKasir: 'ON', jumlahOrder: orders.length });
});

// 4. SOCKET - Ini yang bikin HP saling ngobrol langsung, tanpa refresh
io.on('connection', (socket) => {
  console.log('HP nyambung:', socket.id);

  // HP kasih tau dia siapa: pelayan / dapur / air / kasir / bos
  socket.on('join', (peran) => {
    socket.data.peran = peran;
    socket.join(peran); // masuk ke ruangan sesuai peran
    console.log(`HP ${socket.id} jadi ${peran}`);
    // Langsung kirim semua order yang ada sekarang ke HP yang baru nyambung
    socket.emit('semua-order', orders);
  });

  // PELAYAN KIRIM ORDER BARU
  socket.on('order-baru', (data) => {
    // Bos tidak boleh kirim order, cuma ngintip
    if (socket.data.peran === 'bos') return;

    const orderBaru = {
      id: idCounter++,
      meja: data.meja,
      items: data.items,
      catatan: data.catatan || '',
      status: 'baru',
      waktu: new Date().toLocaleTimeString('id-ID')
    };
    orders.push(orderBaru);
    console.log('Order baru Meja', orderBaru.meja);

    // Teriak ke SEMUA HP: ada order baru!
    io.emit('order-baru', orderBaru);
  });

  // DAPUR / AIR UBAH STATUS: baru -> masak -> siap
  socket.on('ubah-status', ({ id, statusBaru }) => {
    if (socket.data.peran === 'bos') return; // Bos tidak boleh ubah

    const order = orders.find(o => o.id === id);
    if (!order) return;
    order.status = statusBaru;

    // Kalau selesai, tambah ke total
    if (statusBaru === 'selesai') {
      const totalOrder = order.items.reduce((sum, it) => sum + (it.harga * it.qty), 0);
      totalHariIni += totalOrder;
    }
    io.emit('status-berubah', order);
  });

  // KASIR RESET HARIAN (tutup warung)
  socket.on('reset-harian', () => {
    if (socket.data.peran !== 'kasir') return;
    orders = [];
    totalHariIni = 0;
    idCounter = 1;
    io.emit('semua-order', orders);
    console.log('Reset harian oleh Kasir');
  });

  socket.on('disconnect', () => {
    console.log('HP putus:', socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================`);
  console.log(`SERVER WARUNG JALAN di port ${PORT}`);
  console.log(`HP lain buka: http://IP-HP-KASIR:${PORT}`);
  console.log(`Bos ngintip: http://IP-HP-KASIR:${PORT}/api/bos`);
  console.log(`====================================`);
});
