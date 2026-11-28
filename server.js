// server.js - SERVER WARUNG + AUTOSAVE
// Tinggal di HP Kasir. Jalan pakai WiFi warung, tanpa internet pun jalan.

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

const PORT = 3000;
const FILE_DATA = path.join(__dirname, 'data-warung.json');

// 1. PUSAT DATA
let orders = [];
let totalHariIni = 0;
let idCounter = 1;

// --- FUNGSI SIMPAN & BACA ---
// Simpan semua data ke file, biar tidak hilang kalau HP restart
function simpanKeFile() {
  try {
    const data = {
      orders,
      totalHariIni,
      idCounter
    };
    fs.writeFileSync(FILE_DATA, JSON.stringify(data, null, 2));
  } catch (e) {
    console.log('Gagal simpan:', e.message);
  }
}

// Baca file pas server baru nyala
function bacaDariFile() {
  try {
    if (fs.existsSync(FILE_DATA)) {
      const isi = fs.readFileSync(FILE_DATA, 'utf-8');
      const data = JSON.parse(isi);
      orders = data.orders || [];
      totalHariIni = data.totalHariIni || 0;
      idCounter = data.idCounter || 1;
      console.log(`Data lama ketemu! ${orders.length} order balik lagi.`);
    } else {
      console.log('Belum ada data lama, mulai dari 0.');
    }
  } catch (e) {
    console.log('File rusak / tidak bisa dibaca, mulai dari 0:', e.message);
    orders = [];
    totalHariIni = 0;
    idCounter = 1;
  }
}

// Baca dulu sebelum server jalan
bacaDariFile();

// 2. KASIH FILE WEB KE HP LAIN
app.use(express.static(__dirname));
app.use(express.json());

// 3. JENDELA BOS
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

// 4. SOCKET
io.on('connection', (socket) => {
  console.log('HP nyambung:', socket.id);

  socket.on('join', (peran) => {
    socket.data.peran = peran;
    socket.join(peran);
    console.log(`HP ${socket.id} jadi ${peran}`);
    socket.emit('semua-order', orders);
  });

  // PELAYAN KIRIM ORDER BARU
  socket.on('order-baru', (data) => {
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
    simpanKeFile(); // <-- BARU: langsung simpan
    console.log('Order baru Meja', orderBaru.meja);
    io.emit('order-baru', orderBaru);
  });

  // DAPUR / AIR UBAH STATUS
  socket.on('ubah-status', ({ id, statusBaru }) => {
    if (socket.data.peran === 'bos') return;

    const order = orders.find(o => o.id === id);
    if (!order) return;
    order.status = statusBaru;

    if (statusBaru === 'selesai') {
      const totalOrder = order.items.reduce((sum, it) => sum + (it.harga * it.qty), 0);
      totalHariIni += totalOrder;
    }
    simpanKeFile(); // <-- BARU: langsung simpan
    io.emit('status-berubah', order);
  });

  // KASIR RESET HARIAN
  socket.on('reset-harian', () => {
    if (socket.data.peran !== 'kasir') return;
    orders = [];
    totalHariIni = 0;
    idCounter = 1;
    simpanKeFile(); // <-- BARU: simpan yang sudah kosong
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
  console.log(`Data disimpan di: ${FILE_DATA}`);
  console.log(`====================================`);
});
