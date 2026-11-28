// server.js - SERVER WARUNG + AUTOSAVE + STATUS PISAH
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = 3000;
const FILE_DATA = path.join(__dirname, 'data-warung.json');

let orders = [];
let totalHariIni = 0;
let idCounter = 1;

function simpanKeFile() {
  try {
    fs.writeFileSync(FILE_DATA, JSON.stringify({ orders, totalHariIni, idCounter }, null, 2));
  } catch (e) { console.log('Gagal simpan:', e.message); }
}

function bacaDariFile() {
  try {
    if (fs.existsSync(FILE_DATA)) {
      const data = JSON.parse(fs.readFileSync(FILE_DATA, 'utf-8'));
      orders = data.orders || [];
      totalHariIni = data.totalHariIni || 0;
      idCounter = data.idCounter || 1;
      // Perbaiki order lama yang belum punya status pisah
      orders.forEach(o => {
        if (!o.statusDapur) {
          const adaDapur = o.items.some(it => it.jenis === 'dapur');
          const adaAir = o.items.some(it => it.jenis === 'air');
          o.statusDapur = adaDapur ? (o.status || 'baru') : 'tidak-ada';
          o.statusAir = adaAir ? (o.status || 'baru') : 'tidak-ada';
        }
      });
      console.log(`Data lama ketemu! ${orders.length} order balik lagi.`);
    }
  } catch (e) {
    console.log('File rusak, mulai dari 0');
    orders = []; totalHariIni = 0; idCounter = 1;
  }
}
bacaDariFile();

// Hitung status total dari 2 status pisah
function hitungStatusTotal(order) {
  if (order.status === 'selesai') return 'selesai';
  const sD = order.statusDapur;
  const sA = order.statusAir;
  // Kalau dua-duanya siap -> siap
  if ((sD === 'siap' || sD === 'tidak-ada') && (sA === 'siap' || sA === 'tidak-ada')) return 'siap';
  // Kalau ada yang masak -> masak
  if (sD === 'masak' || sA === 'masak') return 'masak';
  return 'baru';
}

app.use(express.static(__dirname));
app.use(express.json());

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

io.on('connection', (socket) => {
  console.log('HP nyambung:', socket.id);

  socket.on('join', (peran) => {
    socket.data.peran = peran;
    socket.join(peran);
    socket.emit('semua-order', orders);
  });

  socket.on('order-baru', (data) => {
    if (socket.data.peran === 'bos') return;
    const adaDapur = data.items.some(it => it.jenis === 'dapur');
    const adaAir = data.items.some(it => it.jenis === 'air');
    const orderBaru = {
      id: idCounter++,
      meja: data.meja,
      items: data.items,
      catatan: data.catatan || '',
      status: 'baru',
      statusDapur: adaDapur ? 'baru' : 'tidak-ada',
      statusAir: adaAir ? 'baru' : 'tidak-ada',
      waktu: new Date().toLocaleTimeString('id-ID')
    };
    orders.push(orderBaru);
    simpanKeFile();
    io.emit('order-baru', orderBaru);
  });

  // BARU: ubah-status sekarang bawa bagian: 'dapur' / 'air' / 'kasir'
  socket.on('ubah-status', ({ id, statusBaru, bagian }) => {
    if (socket.data.peran === 'bos') return;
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

    simpanKeFile();
    io.emit('status-berubah', order);
  });

  socket.on('reset-harian', () => {
    if (socket.data.peran !== 'kasir') return;
    orders = []; totalHariIni = 0; idCounter = 1;
    simpanKeFile();
    io.emit('semua-order', orders);
  });

  socket.on('disconnect', () => console.log('HP putus:', socket.id));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`SERVER WARUNG JALAN di port ${PORT}`);
});
