// server.js - LENGKAP: AUTOSAVE + STATUS PISAH + PIN
// Jalan di HP Kasir. HP lain buka lewat WiFi warung.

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

// --- PIN PERAN, GANTI DI SINI AJA ---
const PIN_PERAN = {
  kasir: '1234',
  bos: '9999',
  // pelayan, dapur, air tidak pakai PIN biar cepat
};

// --- PUSAT DATA ---
let orders = [];
let totalHariIni = 0;
let idCounter = 1;

// --- PERBAIKAN NO.1: SIMPAN & BACA FILE ---
// Biar data tidak hilang kalau HP kasir restart / Termux ke-close
function simpanKeFile() {
  try {
    const data = { orders, totalHariIni, idCounter };
    fs.writeFileSync(FILE_DATA, JSON.stringify(data, null, 2));
  } catch (e) {
    console.log('Gagal simpan:', e.message);
  }
}

function bacaDariFile() {
  try {
    if (fs.existsSync(FILE_DATA)) {
      const isi = fs.readFileSync(FILE_DATA, 'utf-8');
      const data = JSON.parse(isi);
      orders = data.orders || [];
      totalHariIni = data.totalHariIni || 0;
      idCounter = data.idCounter || 1;
      // Perbaiki order lama yang belum punya status pisah (dari versi lama)
      orders.forEach(o => {
        if (!o.statusDapur) {
          const adaDapur = o.items.some(it => it.jenis === 'dapur');
          const adaAir = o.items.some(it => it.jenis === 'air');
          o.statusDapur = adaDapur ? (o.status || 'baru') : 'tidak-ada';
          o.statusAir = adaAir ? (o.status || 'baru') : 'tidak-ada';
        }
      });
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

// --- PERBAIKAN NO.2: HITUNG STATUS TOTAL DARI 2 STATUS PISAH ---
function hitungStatusTotal(order) {
  if (order.status === 'selesai') return 'selesai';
  const sD = order.statusDapur;
  const sA = order.statusAir;
  // Dua-duanya siap / tidak-ada -> total siap
  if ((sD === 'siap' || sD === 'tidak-ada') && (sA === 'siap' || sA === 'tidak-ada')) return 'siap';
  // Ada yang lagi masak -> total masak
  if (sD === 'masak' || sA === 'masak') return 'masak';
  return 'baru';
}

// --- KASIH FILE WEB KE HP LAIN ---
app.use(express.static(__dirname));
app.use(express.json());

// --- JENDELA BOS (PERBAIKAN NO.3: WAJIB PIN) ---
app.get('/api/bos', (req, res) => {
  if (req.query.pin !== PIN_PERAN.bos) {
    return res.status(401).json({ status: 'ditolak', pesan: 'PIN Bos salah' });
  }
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

// --- SOCKET ---
io.on('connection', (socket) => {
  console.log('HP nyambung:', socket.id);
  // Awalnya belum punya peran, belum boleh apa-apa
  socket.data.peran = null;

  // JOIN + CEK PIN (PERBAIKAN NO.3)
  socket.on('join', (data) => {
    const peran = typeof data === 'string' ? data : data.peran;
    const pin = typeof data === 'string' ? '' : (data.pin || '');

    // Kalau peran ini butuh PIN, cek dulu
    if (PIN_PERAN[peran] && pin !== PIN_PERAN[peran]) {
      socket.emit('join-ditolak', 'PIN salah untuk peran ' + peran);
      console.log(`Gagal join ${peran}: PIN salah`);
      return;
    }

    socket.data.peran = peran;
    socket.join(peran);
    console.log(`HP ${socket.id} jadi ${peran}`);
    socket.emit('join-ok', peran);
    socket.emit('semua-order', orders);
  });

  // PELAYAN KIRIM ORDER BARU
  socket.on('order-baru', (data) => {
    if (!socket.data.peran || socket.data.peran === 'bos') return;

    const adaDapur = data.items.some(it => it.jenis === 'dapur');
    const adaAir = data.items.some(it => it.jenis === 'air');

    const orderBaru = {
      id: idCounter++,
      meja: data.meja,
      items: data.items,
      catatan: data.catatan || '',
      status: 'baru',
      // PERBAIKAN NO.2: status pisah
      statusDapur: adaDapur ? 'baru' : 'tidak-ada',
      statusAir: adaAir ? 'baru' : 'tidak-ada',
      waktu: new Date().toLocaleTimeString('id-ID')
    };
    orders.push(orderBaru);
    simpanKeFile(); // PERBAIKAN NO.1
    console.log('Order baru Meja', orderBaru.meja);
    io.emit('order-baru', orderBaru);
  });

  // DAPUR / AIR / KASIR UBAH STATUS (PERBAIKAN NO.2)
  socket.on('ubah-status', ({ id, statusBaru, bagian }) => {
    if (!socket.data.peran || socket.data.peran === 'bos') return;

    const order = orders.find(o => o.id === id);
    if (!order) return;

    if (bagian === 'dapur') {
      if (order.statusDapur === 'tidak-ada') return;
      order.statusDapur = statusBaru;
      order.status = hitungStatusTotal(order);
    } else if (bagian === 'air') {
      if (order.statusAir === 'tidak-ada') return;
      order.statusAir = statusBaru;
      order.status = hitungStatusTotal(order);
    } else if (bagian === 'kasir' || !bagian) {
      // Kasir yang selesaikan / bayar
      if (statusBaru === 'selesai' && order.status !== 'selesai') {
        const totalOrder = order.items.reduce((sum, it) => sum + (it.harga * it.qty), 0);
        totalHariIni += totalOrder;
        order.status = 'selesai';
      } else {
        order.status = statusBaru;
      }
    }

    simpanKeFile(); // PERBAIKAN NO.1
    io.emit('status-berubah', order);
  });

  // KASIR RESET HARIAN
  socket.on('reset-harian', () => {
    if (socket.data.peran !== 'kasir') return;
    orders = [];
    totalHariIni = 0;
    idCounter = 1;
    simpanKeFile(); // PERBAIKAN NO.1: simpan yang sudah kosong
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
  console.log(`Bos ngintip: http://IP-HP-KASIR:${PORT}/api/bos?pin=${PIN_PERAN.bos}`);
  console.log(`Data disimpan di: ${FILE_DATA}`);
  console.log(`====================================`);
});
