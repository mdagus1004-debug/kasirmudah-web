// server.js - LENGKAP FINAL: PINDAH, BUKAN NUMPUK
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

let settings = {
  pin: { kasir: '1234', bos: '9999' },
  nama: { pelayan: 'Pelayan', dapur: 'Dapur', air: 'Air', kasir: 'Kasir', bos: 'Bos' },
  menu: [
    { nama: 'Nasi Goreng', harga: 15000, jenis: 'dapur' },
    { nama: 'Mie Goreng', harga: 13000, jenis: 'dapur' },
    { nama: 'Ayam Goreng + Nasi', harga: 18000, jenis: 'dapur' },
    { nama: 'Telur Dadar + Nasi', harga: 10000, jenis: 'dapur' },
    { nama: 'Es Teh Manis', harga: 5000, jenis: 'air' },
    { nama: 'Es Jeruk', harga: 7000, jenis: 'air' },
    { nama: 'Kopi Hitam', harga: 5000, jenis: 'air' },
    { nama: 'Air Mineral', harga: 3000, jenis: 'air' },
  ],
  modalMenu: { 'Nasi Goreng': 8000, 'Mie Goreng': 7000, 'Ayam Goreng + Nasi': 11000, 'Telur Dadar + Nasi': 6000, 'Es Teh Manis': 2000, 'Es Jeruk': 3000, 'Kopi Hitam': 2000, 'Air Mineral': 2000 },
  stok: [
    { nama: 'Beras', jumlah: 10, satuan: 'kg', modalSatuan: 12000 },
    { nama: 'Telur', jumlah: 30, satuan: 'butir', modalSatuan: 2000 },
    { nama: 'Teh', jumlah: 20, satuan: 'bungkus', modalSatuan: 1500 },
  ]
};

let orders = [];
let totalHariIni = 0;
let totalModalHariIni = 0;
let idCounter = 1;
let aktivitas = [];

function jamSekarang() { return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
function tanggalHariIni() { return new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); }
function tambahAktivitas(siapa, peran, aksi, detail) {
  const log = { waktu: jamSekarang(), tanggal: tanggalHariIni(), siapa, peran, aksi, detail };
  aktivitas.unshift(log);
  if (aktivitas.length > 200) aktivitas = aktivitas.slice(0, 200);
  simpanKeFile();
  io.emit('aktivitas-update', aktivitas);
  return log;
}
function simpanKeFile() {
  try { fs.writeFileSync(FILE_DATA, JSON.stringify({ orders, totalHariIni, totalModalHariIni, idCounter, settings, aktivitas }, null, 2)); }
  catch (e) { console.log('Gagal simpan:', e.message); }
}
function bacaDariFile() {
  try {
    if (fs.existsSync(FILE_DATA)) {
      const data = JSON.parse(fs.readFileSync(FILE_DATA, 'utf-8'));
      orders = data.orders || [];
      totalHariIni = data.totalHariIni || 0;
      totalModalHariIni = data.totalModalHariIni || 0;
      idCounter = data.idCounter || 1;
      aktivitas = data.aktivitas || [];
      if (data.settings) {
        settings = { ...settings, ...data.settings, pin: { ...settings.pin, ...(data.settings.pin||{}) }, nama: { ...settings.nama, ...(data.settings.nama||{}) }, modalMenu: { ...settings.modalMenu, ...(data.settings.modalMenu||{}) } };
      }
      if (!data.totalModalHariIni) totalModalHariIni = orders.filter(o=>o.status==='selesai').reduce((s,o)=> s + (o.modal||0), 0);
      orders.forEach(o => {
        if (!o.statusDapur) {
          const adaDapur = o.items.some(it => it.jenis === 'dapur' || it.jenis === 'snack');
          const adaAir = o.items.some(it => it.jenis === 'air');
          o.statusDapur = adaDapur ? (o.status || 'baru') : 'tidak-ada';
          o.statusAir = adaAir ? (o.status || 'baru') : 'tidak-ada';
        }
        if (!o.modal) o.modal = o.items.reduce((s,it)=> s + ((settings.modalMenu[it.nama]||0)*it.qty), 0);
      });
      console.log(`Data balik: ${orders.length} order, ${aktivitas.length} aktivitas`);
    }
  } catch (e) { console.log('Mulai dari 0:', e.message); }
}
bacaDariFile();

// FIX: kenal status 'diantar'
function hitungStatusTotal(order) {
  if (order.status === 'selesai') return 'selesai';
  const sD = order.statusDapur, sA = order.statusAir;
  if ((sD === 'diantar' || sD === 'tidak-ada') && (sA === 'diantar' || sA === 'tidak-ada')) return 'diantar';
  if ((sD === 'siap' || sD === 'tidak-ada') && (sA === 'siap' || sA === 'tidak-ada')) return 'siap';
  if (sD === 'masak' || sA === 'masak') return 'masak';
  return 'baru';
}
function hitungModalOrder(items) { return items.reduce((s, it) => s + ((settings.modalMenu[it.nama] || 0) * it.qty), 0); }
function kurangiStokOtomatis(items) { items.forEach(it => { const s = settings.stok.find(x => x.nama.toLowerCase() === it.nama.toLowerCase()); if (s) s.jumlah = Math.max(0, s.jumlah - it.qty); }); }
function buatLaporan() {
  const selesai = orders.filter(o => o.status === 'selesai');
  const perMenu = {};
  selesai.forEach(o => o.items.forEach(it => { perMenu[it.nama] = (perMenu[it.nama] || 0) + it.qty; }));
  const perPegawai = {};
  const hitung = (nama, key) => { if (!nama) return; if (!perPegawai[nama]) perPegawai[nama] = { nama, pesan: 0, masak: 0, buatAir: 0, kasir: 0 }; perPegawai[nama][key]++; };
  orders.forEach(o => { hitung(o.olehPelayan, 'pesan'); });
  selesai.forEach(o => { hitung(o.olehDapur, 'masak'); hitung(o.olehAir, 'buatAir'); hitung(o.olehKasir, 'kasir'); });
  let menuTerlaris = '-'; let maxQty = 0;
  for (const k in perMenu) { if (perMenu[k] > maxQty) { maxQty = perMenu[k]; menuTerlaris = k + ' (' + maxQty + 'x)'; } }
  return { tanggal: tanggalHariIni(), totalOrder: orders.length, orderSelesai: selesai.length, orderAktif: orders.length - selesai.length, totalJualan: totalHariIni, totalModal: totalModalHariIni, untung: totalHariIni - totalModalHariIni, menuTerlaris, perMenu, perPegawai: Object.values(perPegawai), stokMenipis: settings.stok.filter(s => s.jumlah <= 3).map(s => s.nama + ' sisa ' + s.jumlah + ' ' + s.satuan) };
}
app.use(express.static(__dirname));
app.use(express.json());
app.get('/api/bos', (req, res) => {
  if (req.query.pin !== settings.pin.bos) return res.status(401).json({ status: 'ditolak' });
  res.json({ status: 'ok', laporan: buatLaporan(), settings, aktivitas: aktivitas.slice(0, 50), orderAktif: orders.filter(o => o.status !== 'selesai'), orderSelesai: orders.filter(o => o.status === 'selesai').slice(-20) });
});
app.get('/api/status', (req, res) => res.json({ status: 'Server Jalan', jumlahOrder: orders.length }));
io.on('connection', (socket) => {
  socket.data.peran = null; socket.data.nama = '';
  socket.on('join', (data) => {
    const peran = typeof data === 'string' ? data : data.peran;
    const pin = typeof data === 'string' ? '' : (data.pin || '');
    if (settings.pin[peran] && pin !== settings.pin[peran]) { socket.emit('join-ditolak', 'PIN salah untuk ' + peran); return; }
    socket.data.peran = peran; socket.data.nama = settings.nama[peran] || peran;
    socket.join(peran);
    socket.emit('join-ok', peran);
    socket.emit('semua-order', orders);
    socket.emit('pengaturan-update', settings);
    socket.emit('laporan-update', { totalHariIni, totalModalHariIni, untung: totalHariIni - totalModalHariIni });
    socket.emit('aktivitas-update', aktivitas);
    socket.emit('laporan-harian', buatLaporan());
    tambahAktivitas(socket.data.nama, peran, 'LOGIN', 'Buka HP sebagai ' + peran);
  });
  socket.on('simpan-pengaturan', (baru) => {
    if (socket.data.peran !== 'bos') return;
    if (baru.pin) settings.pin = { ...settings.pin, ...baru.pin };
    if (baru.nama) settings.nama = { ...settings.nama, ...baru.nama };
    if (baru.modalMenu) settings.modalMenu = { ...settings.modalMenu, ...baru.modalMenu };
    simpanKeFile(); io.emit('pengaturan-update', settings);
    tambahAktivitas(socket.data.nama, 'bos', 'UBAH PENGATURAN', 'Ganti PIN / Nama / Modal');
  });
  socket.on('tambah-menu', (menuBaru) => {
    if (socket.data.peran !== 'bos') return;
    if (!menuBaru.nama || !menuBaru.harga) return;
    settings.menu.push({ nama: menuBaru.nama, harga: Number(menuBaru.harga), jenis: menuBaru.jenis || 'dapur' });
    if (menuBaru.modal) settings.modalMenu[menuBaru.nama] = Number(menuBaru.modal);
    simpanKeFile(); io.emit('pengaturan-update', settings);
    tambahAktivitas(socket.data.nama, 'bos', 'TAMBAH MENU', menuBaru.nama + ' Rp ' + menuBaru.harga);
  });
  socket.on('hapus-menu', (namaMenu) => {
    if (socket.data.peran !== 'bos') return;
    settings.menu = settings.menu.filter(m => m.nama !== namaMenu); delete settings.modalMenu[namaMenu];
    simpanKeFile(); io.emit('pengaturan-update', settings);
    tambahAktivitas(socket.data.nama, 'bos', 'HAPUS MENU', namaMenu);
  });
  socket.on('tambah-stok', (stokBaru) => {
    if (socket.data.peran !== 'bos') return;
    const ada = settings.stok.find(s => s.nama.toLowerCase() === stokBaru.nama.toLowerCase());
    if (ada) { ada.jumlah += Number(stokBaru.jumlah); ada.satuan = stokBaru.satuan; ada.modalSatuan = Number(stokBaru.modalSatuan); }
    else settings.stok.push({ nama: stokBaru.nama, jumlah: Number(stokBaru.jumlah), satuan: stokBaru.satuan, modalSatuan: Number(stokBaru.modalSatuan) || 0 });
    simpanKeFile(); io.emit('pengaturan-update', settings);
    tambahAktivitas(socket.data.nama, 'bos', 'TAMBAH STOK', stokBaru.nama + ' +' + stokBaru.jumlah + ' ' + stokBaru.satuan);
  });
  socket.on('hapus-stok', (namaStok) => {
    if (socket.data.peran !== 'bos') return;
    settings.stok = settings.stok.filter(s => s.nama !== namaStok);
    simpanKeFile(); io.emit('pengaturan-update', settings);
    tambahAktivitas(socket.data.nama, 'bos', 'HAPUS STOK', namaStok);
  });
  socket.on('set-stok', ({ nama, jumlah }) => {
    if (socket.data.peran !== 'bos') return;
    const s = settings.stok.find(x => x.nama === nama); if (s) s.jumlah = Number(jumlah);
    simpanKeFile(); io.emit('pengaturan-update', settings);
  });
  socket.on('order-baru', (data) => {
    if (!socket.data.peran || socket.data.peran === 'bos') return;
    const adaDapur = data.items.some(it => it.jenis === 'dapur' || it.jenis === 'snack');
    const adaAir = data.items.some(it => it.jenis === 'air');
    const modal = hitungModalOrder(data.items);
    const orderBaru = { id: idCounter++, meja: data.meja, items: data.items, catatan: data.catatan || '', status: 'baru', statusDapur: adaDapur ? 'baru' : 'tidak-ada', statusAir: adaAir ? 'baru' : 'tidak-ada', waktu: jamSekarang(), olehPelayan: socket.data.nama || 'Pelayan', olehDapur: '', olehAir: '', olehKasir: '', modal };
    orders.push(orderBaru);
    kurangiStokOtomatis(data.items);
    simpanKeFile();
    io.emit('order-baru', orderBaru);
    io.emit('pengaturan-update', settings);
    io.emit('laporan-harian', buatLaporan());
    tambahAktivitas(socket.data.nama, socket.data.peran, 'ORDER BARU', 'Meja ' + data.meja + ' - ' + data.items.map(i=>i.qty+'x '+i.nama).join(', '));
  });
  // FIX FINAL: Pelayan bisa klik DIANTAR
  socket.on('ubah-status', ({ id, statusBaru, bagian }) => {
    if (!socket.data.peran || socket.data.peran === 'bos') return;
    const order = orders.find(o => o.id === id); if (!order) return;
    if (bagian === 'dapur') {
      if (order.statusDapur === 'tidak-ada') return;
      order.statusDapur = statusBaru; order.status = hitungStatusTotal(order);
      if (statusBaru === 'masak' && !order.olehDapur) order.olehDapur = socket.data.nama;
      if (statusBaru === 'siap') order.olehDapur = socket.data.nama;
      if (statusBaru === 'diantar') tambahAktivitas(socket.data.nama, 'pelayan', 'SUDAH DIANTAR', 'Meja ' + order.meja + ' - Makanan');
      else tambahAktivitas(socket.data.nama, 'dapur', statusBaru === 'masak' ? 'MULAI MASAK' : 'MAKANAN SIAP', 'Meja ' + order.meja);
    } else if (bagian === 'air') {
      if (order.statusAir === 'tidak-ada') return;
      order.statusAir = statusBaru; order.status = hitungStatusTotal(order);
      if (statusBaru === 'masak' && !order.olehAir) order.olehAir = socket.data.nama;
      if (statusBaru === 'siap') order.olehAir = socket.data.nama;
      if (statusBaru === 'diantar') tambahAktivitas(socket.data.nama, 'pelayan', 'SUDAH DIANTAR', 'Meja ' + order.meja + ' - Minuman');
      else tambahAktivitas(socket.data.nama, 'air', statusBaru === 'masak' ? 'MULAI BUAT' : 'MINUMAN SIAP', 'Meja ' + order.meja);
    } else if (bagian === 'kasir' || !bagian) {
      if (statusBaru === 'selesai' && order.status !== 'selesai') {
        const totalOrder = order.items.reduce((s, it) => s + (it.harga * it.qty), 0);
        totalHariIni += totalOrder; totalModalHariIni += order.modal || hitungModalOrder(order.items);
        order.status = 'selesai'; order.olehKasir = socket.data.nama;
        io.emit('laporan-update', { totalHariIni, totalModalHariIni, untung: totalHariIni - totalModalHariIni });
        tambahAktivitas(socket.data.nama, 'kasir', 'BAYAR / SELESAI', 'Meja ' + order.meja + ' Rp ' + totalOrder);
      } else order.status = statusBaru;
    }
    simpanKeFile(); io.emit('status-berubah', order); io.emit('laporan-harian', buatLaporan());
  });
  socket.on('reset-harian', () => {
    if (socket.data.peran !== 'kasir') return;
    tambahAktivitas(socket.data.nama, 'kasir', 'RESET HARIAN', 'Hapus ' + orders.length + ' order, Jualan Rp ' + totalHariIni);
    orders = []; totalHariIni = 0; totalModalHariIni = 0; idCounter = 1;
    simpanKeFile(); io.emit('semua-order', orders);
    io.emit('laporan-update', { totalHariIni: 0, totalModalHariIni: 0, untung: 0 });
    io.emit('laporan-harian', buatLaporan());
  });
  socket.on('hapus-aktivitas', () => {
    if (socket.data.peran !== 'bos') return;
    aktivitas = []; simpanKeFile(); io.emit('aktivitas-update', aktivitas);
  });
});
server.listen(PORT, '0.0.0.0', () => console.log(`SERVER WARUNG JALAN di port ${PORT} | PIN Bos: ${settings.pin.bos}`));
