// otak.js - FIX FINAL: Dapur & Air PISAH + Kasir Selalu Kelihatan + Bos Liat Jualan
let socket = null;
let peranSaya = localStorage.getItem('peran-warung') || '';
let pinSaya = localStorage.getItem('pin-warung') || '';
let ordersSaya = []; let keranjang = []; let settingsSaya = null;
let MENU = [{ nama: 'Nasi Goreng', harga: 15000, jenis: 'dapur' }, { nama: 'Es Teh Manis', harga: 5000, jenis: 'air' }];
let laporanSaya = { totalHariIni: 0, totalModalHariIni: 0, untung: 0 };
let aktivitasSaya = [];
let laporanHarianSaya = null;
window.onload = function() {
  if (!peranSaya) { document.getElementById('pilih-peran').style.display = 'block'; sembunyikanSemuaHalaman(); }
  else { document.getElementById('pilih-peran').style.display = 'none'; tampilkanHalamanSesuaiPeran(); sambungKeServer(); }
  tampilkanMenu(); tampilkanKeranjang(); tampilkanLaporan();
};
function sembunyikanSemuaHalaman() { ['halaman-pelayan','halaman-dapur','halaman-air','halaman-kasir','halaman-bos'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; }); }
function tampilkanHalamanSesuaiPeran() {
  sembunyikanSemuaHalaman();
  const map = { pelayan: 'halaman-pelayan', dapur: 'halaman-dapur', air: 'halaman-air', kasir: 'halaman-kasir', bos: 'halaman-bos' };
  const t = document.getElementById(map[peranSaya]); if (t) t.style.display = 'block';
  const info = document.getElementById('info-peran');
  if (info) info.innerText = 'Kamu: ' + (settingsSaya?.nama?.[peranSaya] || peranSaya) + ' (' + peranSaya.toUpperCase() + ')';
  if (peranSaya === 'bos') tampilkanLinkBos();
}
function pilihPeran(peranBaru) {
  if (peranBaru === 'kasir' || peranBaru === 'bos') { const pin = prompt('Masukkan PIN ' + peranBaru.toUpperCase() + ':'); if (!pin) return alert('Batal'); pinSaya = pin; localStorage.setItem('pin-warung', pinSaya); }
  else { pinSaya = ''; localStorage.removeItem('pin-warung'); }
  peranSaya = peranBaru; localStorage.setItem('peran-warung', peranBaru);
  document.getElementById('pilih-peran').style.display = 'none'; tampilkanHalamanSesuaiPeran(); sambungKeServer();
}
function gantiPeran() { localStorage.removeItem('peran-warung'); localStorage.removeItem('pin-warung'); location.reload(); }
function sambungKeServer() {
  if (typeof io === 'undefined') return; socket = io();
  socket.on('connect', () => { const el = document.getElementById('info-koneksi'); if (el) el.innerText = 'Router: Nyambung ✅'; pinSaya = localStorage.getItem('pin-warung') || pinSaya; socket.emit('join', { peran: peranSaya, pin: pinSaya }); });
  socket.on('join-ditolak', (p) => { alert(p); localStorage.removeItem('peran-warung'); localStorage.removeItem('pin-warung'); location.reload(); });
  socket.on('disconnect', () => { const el = document.getElementById('info-koneksi'); if (el) el.innerText = 'Router: Putus ❌'; });
  socket.on('semua-order', (d) => { ordersSaya = d; tampilkanOrder(); hitungTotal(); });
  socket.on('order-baru', (o) => { ordersSaya.push(o); tampilkanOrder(); hitungTotal(); if (peranSaya === 'dapur' || peranSaya === 'air') bunyiTing(); });
  socket.on('status-berubah', (upd) => { const i = ordersSaya.findIndex(o => o.id === upd.id); if (i !== -1) ordersSaya[i] = upd; tampilkanOrder(); hitungTotal(); });
  socket.on('pengaturan-update', (s) => { settingsSaya = s; if (s.menu) MENU = s.menu; tampilkanMenu(); tampilkanKeranjang(); tampilkanHalamanSesuaiPeran(); if (peranSaya === 'bos') tampilkanPengaturanBos(); if (peranSaya === 'bos' || peranSaya === 'kasir') tampilkanStokBos(); });
  socket.on('laporan-update', (l) => { laporanSaya = l; tampilkanLaporan(); });
  socket.on('aktivitas-update', (a) => { aktivitasSaya = a; if (peranSaya === 'bos') tampilkanAktivitasBos(); });
  socket.on('laporan-harian', (l) => { laporanHarianSaya = l; if (peranSaya === 'bos') tampilkanLaporanHarianBos(); });
}
function tampilkanMenu() { const el = document.getElementById('list-menu'); if (!el) return; el.innerHTML = ''; MENU.forEach((m, idx) => { const b = document.createElement('button'); b.style.margin = '3px'; b.style.padding = '8px'; b.innerText = `${m.nama} - Rp ${m.harga} ${m.jenis === 'dapur' ? '🍳' : m.jenis === 'snack' ? '🍟' : '🥤'}`; b.onclick = () => tambahKeKeranjang(idx); el.appendChild(b); }); }
function tambahKeKeranjang(idx) { const menu = MENU[idx]; const ada = keranjang.find(k => k.nama === menu.nama); if (ada) ada.qty++; else keranjang.push({ nama: menu.nama, harga: menu.harga, jenis: menu.jenis, qty: 1 }); tampilkanKeranjang(); }
function kurangDariKeranjang(nama) { const a = keranjang.find(k => k.nama === nama); if (!a) return; a.qty--; if (a.qty <= 0) keranjang = keranjang.filter(k => k.nama !== nama); tampilkanKeranjang(); }
function hapusDariKeranjang(nama) { keranjang = keranjang.filter(k => k.nama !== nama); tampilkanKeranjang(); }
function tampilkanKeranjang() { const el = document.getElementById('isi-keranjang'); if (!el) return; if (keranjang.length === 0) { el.innerHTML = '<p>Keranjang kosong.</p>'; return; } let html = '', total = 0; keranjang.forEach(k => { total += k.harga * k.qty; html += `<div style="display:flex;justify-content:space-between;margin:4px 0"><span>${k.qty}x ${k.nama} - Rp ${k.harga*k.qty}</span><span><button onclick="kurangDariKeranjang('${k.nama}')">-</button> <button onclick="tambahKeKeranjang(MENU.findIndex(m=>m.nama==='${k.nama}'))">+</button> <button onclick="hapusDariKeranjang('${k.nama}')">Hapus</button></span></div>`; }); html += `<hr><b>Total: Rp ${total}</b>`; el.innerHTML = html; }
function kirimOrder() { if (keranjang.length === 0) return alert('Keranjang kosong!'); const meja = document.getElementById('input-meja')?.value; if (!meja) return alert('Isi nomor meja!'); const catatan = document.getElementById('input-catatan')?.value || ''; socket.emit('order-baru', { meja, items: keranjang, catatan }); keranjang = []; tampilkanKeranjang(); if (document.getElementById('input-catatan')) document.getElementById('input-catatan').value = ''; alert('Order Meja ' + meja + ' terkirim!'); }
function tampilkanOrderPelayanPisah() {
  const elDapur = document.getElementById('list-order-pelayan-dapur');
  const elAir = document.getElementById('list-order-pelayan-air');
  if (!elDapur || !elAir) return;
  const buatKartu = (o, jenis) => {
    const items = o.items.filter(it => jenis === 'dapur' ? (it.jenis === 'dapur' || it.jenis === 'snack') : it.jenis === 'air');
    if (!items.length) return '';
    const st = jenis === 'dapur' ? (o.statusDapur || '-') : (o.statusAir || '-');
    if (st !== 'siap') return '';
    const total = items.reduce((s, it) => s + it.harga * it.qty, 0);
    return `<div style="border:1px solid #ccc;padding:10px;margin:5px 0;background:#e6ffe6"><b>Meja ${o.meja} - SIAP DIANTAR</b> (${o.waktu||''})<br>${items.map(it=>`${it.qty}x ${it.nama}`).join('<br>')}<br><small>Catatan: ${o.catatan||'-'} | Total bagian ini: Rp ${total}</small><br><button onclick="ubahStatus(${o.id}, 'diantar', '${jenis}')" style="background:green;color:white;padding:10px;width:100%;margin-top:5px">SUDAH DIANTAR ✅</button></div>`;
  };
  const aktif = ordersSaya.filter(o => o.status !== 'selesai');
  const listD = [...aktif].reverse().filter(o => o.items.some(it => it.jenis === 'dapur' || it.jenis === 'snack'));
  const listA = [...aktif].reverse().filter(o => o.items.some(it => it.jenis === 'air'));
  elDapur.innerHTML = listD.map(o => buatKartu(o, 'dapur')).join('') || '<p>Belum ada yang siap diantar.</p>';
  elAir.innerHTML = listA.map(o => buatKartu(o, 'air')).join('') || '<p>Belum ada yang siap diantar.</p>';
}
function tampilkanOrder() {
  if (peranSaya === 'pelayan') { tampilkanOrderPelayanPisah(); return; }
  let list = ordersSaya;
  let targetId = '';
  if (peranSaya === 'dapur') {
    list = ordersSaya.filter(o => o.items.some(it => it.jenis === 'dapur' || it.jenis === 'snack') && o.statusDapur !== 'siap' && o.statusDapur !== 'diantar' && o.statusDapur !== 'tidak-ada' && o.status !== 'selesai');
    targetId = 'list-order-dapur';
  }
  if (peranSaya === 'air') {
    list = ordersSaya.filter(o => o.items.some(it => it.jenis === 'air') && o.statusAir !== 'siap' && o.statusAir !== 'diantar' && o.statusAir !== 'tidak-ada' && o.status !== 'selesai');
    targetId = 'list-order-air';
  }
  if (peranSaya === 'kasir') {
    list = ordersSaya.filter(o => o.status !== 'selesai');
    targetId = 'list-order-kasir';
  }
  if (peranSaya === 'bos') {
    list = [...ordersSaya].reverse().slice(0, 30);
    targetId = 'list-order-bos';
  }
  const el = document.getElementById(targetId); if (!el) return;
  el.innerHTML = list.length === 0 ? '<p>Belum ada order.</p>' : '';
  const listTampil = peranSaya === 'bos' ? list : [...list].reverse();
  listTampil.forEach(o => {
    const total = o.items.reduce((s, it) => s + it.harga * it.qty, 0);
    const div = document.createElement('div'); div.style.border = '1px solid #ccc'; div.style.padding = '10px'; div.style.margin = '5px 0';
    if (o.status === 'selesai') div.style.background = '#e6ffe6';
    const itemDapur = o.items.filter(it => it.jenis === 'dapur' || it.jenis === 'snack');
    const itemAir = o.items.filter(it => it.jenis === 'air');
    let isi = '';
    if (peranSaya === 'dapur' && itemDapur.length) isi += `<b>🍳 Dapur [${(o.statusDapur||o.status||'baru').toUpperCase()}]:</b><br>${itemDapur.map(it=>`${it.qty}x ${it.nama}`).join('<br>')}<br>`;
    else if (peranSaya === 'air' && itemAir.length) isi += `<b>🥤 Air [${(o.statusAir||o.status||'baru').toUpperCase()}]:</b><br>${itemAir.map(it=>`${it.qty}x ${it.nama}`).join('<br>')}<br>`;
    else {
      if (itemDapur.length) isi += `<b>🍳 Dapur [${(o.statusDapur||o.status||'baru').toUpperCase()}]:</b><br>${itemDapur.map(it=>`${it.qty}x ${it.nama}`).join('<br>')}<br>`;
      if (itemAir.length) isi += `<b>🥤 Air [${(o.statusAir||o.status||'baru').toUpperCase()}]:</b><br>${itemAir.map(it=>`${it.qty}x ${it.nama}`).join('<br>')}<br>`;
    }
    let tombol = '';
    if (peranSaya === 'dapur') { if (o.statusDapur === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'dapur')">MULAI MASAK</button>`; else if (o.statusDapur === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'dapur')">MAKANAN SIAP</button>`; }
    if (peranSaya === 'air') { if (o.statusAir === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'air')">MULAI BUAT</button>`; else if (o.statusAir === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'air')">MINUMAN SIAP</button>`; }
    if (peranSaya === 'kasir') {
      const siapBayar = (o.statusDapur === 'diantar' || o.statusDapur === 'tidak-ada') && (o.statusAir === 'diantar' || o.statusAir === 'tidak-ada');
      if (siapBayar) tombol = `<button onclick="ubahStatus(${o.id}, 'selesai', 'kasir')" style="background:#0a7a42;width:100%">SELESAI / BAYAR - Rp ${total}</button>`;
      else tombol = `<button disabled style="background:#ccc;width:100%">⏳ Nunggu Diantar - Dapur: ${o.statusDapur} | Air: ${o.statusAir}</button>`;
    }
    if (peranSaya === 'bos') tombol = `<small>${o.status === 'selesai' ? '✅ UDAH BAYAR' : '⏳ MASIH PROSES'} | Status: ${(o.status||'baru').toUpperCase()} | Dapur: ${(o.statusDapur||'-').toUpperCase()} | Air: ${(o.statusAir||'-').toUpperCase()}</small>`;
    const jejak = `<br><small style="color:#666">👤 ${o.olehPelayan||'-'} | 🍳 ${o.olehDapur||'-'} | 🥤 ${o.olehAir||'-'} | 💰 ${o.olehKasir||'-'} | Modal: Rp ${o.modal||0}</small>`;
    div.innerHTML = `<b>Meja ${o.meja} - ${(o.status||'baru').toUpperCase()}</b> (${o.waktu||''})<br>${isi}Catatan: ${o.catatan||'-'}<br><b>Total: Rp ${total}</b><br>${tombol}${jejak}`;
    el.appendChild(div);
  });
}
function ubahStatus(id, s, b) { if (peranSaya === 'bos') return alert('Bos cuma lihat!'); if (!socket) return alert('Belum nyambung!'); socket.emit('ubah-status', { id, statusBaru: s, bagian: b }); }
function hitungTotal() { const el = document.getElementById('total-hari-ini'); if (!el) return; const total = ordersSaya.filter(o => o.status === 'selesai').reduce((s, o) => s + o.items.reduce((a, it) => a + it.harga*it.qty, 0), 0); el.innerText = 'Total Hari Ini: Rp ' + total; }
function resetHarian() { if (peranSaya !== 'kasir') return alert('Cuma kasir!'); if (!confirm('Yakin reset?')) return; socket.emit('reset-harian'); }
function tampilkanLaporan() {
  ['lap-jualan','lap-jualan-bos'].forEach(id => { const e = document.getElementById(id); if (e) e.innerText = 'Rp ' + laporanSaya.totalHariIni; });
  ['lap-modal','lap-modal-bos'].forEach(id => { const e = document.getElementById(id); if (e) e.innerText = 'Rp ' + laporanSaya.totalModalHariIni; });
  ['lap-untung','lap-untung-bos'].forEach(id => { const e = document.getElementById(id); if (e) e.innerText = 'Rp ' + laporanSaya.untung; });
  const elBos = document.getElementById('total-hari-ini-bos');
  if (elBos) elBos.innerText = 'Total Hari Ini: Rp ' + laporanSaya.totalHariIni;
  const elKasir = document.getElementById('total-hari-ini');
  if (elKasir) elKasir.innerText = 'Total Hari Ini: Rp ' + laporanSaya.totalHariIni;
}
function tampilkanLaporanHarianBos() {
  if (!laporanHarianSaya) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.innerText = v; };
  set('lap-tanggal', laporanHarianSaya.tanggal);
  set('lap-total-order', laporanHarianSaya.totalOrder + ' order (' + laporanHarianSaya.orderSelesai + ' selesai, ' + laporanHarianSaya.orderAktif + ' aktif)');
  set('lap-menu-terlaris', laporanHarianSaya.menuTerlaris);
  const elPegawai = document.getElementById('lap-per-pegawai');
  if (elPegawai) {
    if (!laporanHarianSaya.perPegawai || laporanHarianSaya.perPegawai.length === 0) elPegawai.innerHTML = '<p>Belum ada aktivitas hari ini.</p>';
    else elPegawai.innerHTML = laporanHarianSaya.perPegawai.map(p => `<div style="border:1px solid #eee;padding:8px;border-radius:8px;margin:4px 0"><b>${p.nama}</b><br><small>📝 Pesan: ${p.pesan} | 🍳 Masak: ${p.masak} | 🥤 Buat: ${p.buatAir} | 💰 Kasir: ${p.kasir}</small></div>`).join('');
  }
  const elMenu = document.getElementById('lap-per-menu');
  if (elMenu) {
    const keys = Object.keys(laporanHarianSaya.perMenu || {});
    elMenu.innerHTML = keys.length === 0 ? '<p>Belum ada yang laku.</p>' : keys.map(k => `<div style="display:flex;justify-content:space-between;margin:3px 0"><span>${k}</span><b>${laporanHarianSaya.perMenu[k]}x</b></div>`).join('');
  }
  const elStok = document.getElementById('lap-stok-menipis');
  if (elStok) elStok.innerHTML = laporanHarianSaya.stokMenipis.length === 0 ? '✅ Semua stok aman' : '⚠️ ' + laporanHarianSaya.stokMenipis.join(', ');
}
function tampilkanAktivitasBos() {
  const el = document.getElementById('list-aktivitas-bos'); if (!el) return;
  if (!aktivitasSaya || aktivitasSaya.length === 0) { el.innerHTML = '<p>Belum ada aktivitas.</p>'; return; }
  const emoji = { 'LOGIN': '🔓', 'ORDER BARU': '📝', 'MULAI MASAK': '🍳', 'MAKANAN SIAP': '✅', 'MULAI BUAT': '🥤', 'MINUMAN SIAP': '✅', 'BAYAR / SELESAI': '💰', 'RESET HARIAN': '🔄', 'TAMBAH MENU': '➕', 'HAPUS MENU': '➖', 'TAMBAH STOK': '📦', 'HAPUS STOK': '📦', 'UBAH PENGATURAN': '⚙️', 'SUDAH DIANTAR': '🚶' };
  el.innerHTML = aktivitasSaya.slice(0, 50).map(a => `<div style="border-bottom:1px solid #eee;padding:6px 0;font-size:13px"><b>${a.waktu}</b> - ${emoji[a.aksi]||'•'} <b>${a.siapa}</b> (${a.peran}) - ${a.aksi}<br><small style="color:#666">${a.detail}</small></div>`).join('');
}
function hapusAktivitasBos() { if (!confirm('Hapus semua riwayat?')) return; socket.emit('hapus-aktivitas'); }
function salinLaporanBos() {
  if (!laporanHarianSaya) return alert('Belum ada laporan!');
  const l = laporanHarianSaya;
  const teks = `LAPORAN WARUNG - ${l.tanggal}\nJualan: Rp ${l.totalJualan}\nModal: Rp ${l.totalModal}\nUntung: Rp ${l.untung}\nOrder: ${l.totalOrder} (${l.orderSelesai} selesai)\nMenu Terlaris: ${l.menuTerlaris}\n\nPer Pegawai:\n${l.perPegawai.map(p=>`- ${p.nama}: Pesan ${p.pesan}, Masak ${p.masak}, Buat ${p.buatAir}, Kasir ${p.kasir}`).join('\n')}\n\nStok Menipis: ${l.stokMenipis.join(', ') || 'Aman'}`;
  if (navigator.clipboard) navigator.clipboard.writeText(teks).then(() => alert('Laporan tersalin!'));
  else alert(teks);
}
function tampilkanPengaturanBos() {
  if (!settingsSaya) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v; };
  set('set-pin-kasir', settingsSaya.pin.kasir); set('set-pin-bos', settingsSaya.pin.bos);
  set('set-nama-pelayan', settingsSaya.nama.pelayan); set('set-nama-dapur', settingsSaya.nama.dapur); set('set-nama-air', settingsSaya.nama.air); set('set-nama-kasir', settingsSaya.nama.kasir); set('set-nama-bos', settingsSaya.nama.bos);
  const el = document.getElementById('list-menu-bos'); if (el) el.innerHTML = settingsSaya.menu.map(m => `<div style="display:flex;justify-content:space-between;margin:4px 0"><span>${m.nama} - Rp ${m.harga} (${m.jenis}) | Modal: Rp ${settingsSaya.modalMenu[m.nama]||0}</span><button onclick="hapusMenu('${m.nama}')" style="background:#c00;padding:4px 8px">Hapus</button></div>`).join('');
  tampilkanStokBos();
}
function tampilkanStokBos() {
  if (!settingsSaya) return;
  const el = document.getElementById('list-stok-bos'); if (!el) return;
  if (!settingsSaya.stok || settingsSaya.stok.length === 0) { el.innerHTML = '<p>Belum ada stok.</p>'; return; }
  el.innerHTML = settingsSaya.stok.map(s => { const habis = s.jumlah <= 0 ? '🔴 HABIS' : s.jumlah <= 3 ? '🟡 MAU HABIS' : '🟢 Aman'; return `<div style="display:flex;justify-content:space-between;margin:6px 0;border:1px solid #eee;padding:6px;border-radius:8px"><span><b>${s.nama}</b> - ${s.jumlah} ${s.satuan} (${habis})<br><small>Modal: Rp ${s.modalSatuan}/${s.satuan}</small></span><span><button onclick="ubahStokPrompt('${s.nama}', ${s.jumlah})" style="padding:4px 8px">Ubah</button> <button onclick="hapusStok('${s.nama}')" style="background:#c00;padding:4px 8px">Hapus</button></span></div>`; }).join('');
}
function simpanPengaturanBos() {
  const pinKasir = document.getElementById('set-pin-kasir').value; const pinBos = document.getElementById('set-pin-bos').value;
  const nama = { pelayan: document.getElementById('set-nama-pelayan').value, dapur: document.getElementById('set-nama-dapur').value, air: document.getElementById('set-nama-air').value, kasir: document.getElementById('set-nama-kasir').value, bos: document.getElementById('set-nama-bos').value };
  if (!pinKasir || !pinBos) return alert('PIN tidak boleh kosong!');
  socket.emit('simpan-pengaturan', { pin: { kasir: pinKasir, bos: pinBos }, nama });
  if (pinBos !== pinSaya) { pinSaya = pinBos; localStorage.setItem('pin-warung', pinBos); }
  alert('Pengaturan tersimpan!'); tampilkanLinkBos();
}
function tambahMenuBos() {
  const nama = document.getElementById('new-menu-nama').value.trim(); const harga = document.getElementById('new-menu-harga').value; const jenis = document.getElementById('new-menu-jenis').value; const modal = document.getElementById('new-menu-modal').value;
  if (!nama || !harga) return alert('Isi nama & harga!');
  socket.emit('tambah-menu', { nama, harga, jenis, modal: modal || 0 });
  document.getElementById('new-menu-nama').value = ''; document.getElementById('new-menu-harga').value = ''; document.getElementById('new-menu-modal').value = '';
  alert('Menu ditambah!');
}
function hapusMenu(nama) { if (!confirm('Hapus ' + nama + '?')) return; socket.emit('hapus-menu', nama); }
function tambahStokBos() {
  const nama = document.getElementById('new-stok-nama').value.trim(); const jumlah = document.getElementById('new-stok-jumlah').value; const satuan = document.getElementById('new-stok-satuan').value.trim() || 'pcs'; const modalSatuan = document.getElementById('new-stok-modal').value || 0;
  if (!nama || !jumlah) return alert('Isi nama & jumlah!');
  socket.emit('tambah-stok', { nama, jumlah, satuan, modalSatuan });
  document.getElementById('new-stok-nama').value = ''; document.getElementById('new-stok-jumlah').value = ''; document.getElementById('new-stok-modal').value = '';
}
function hapusStok(nama) { if (!confirm('Hapus stok ' + nama + '?')) return; socket.emit('hapus-stok', nama); }
function ubahStokPrompt(nama, lama) { const baru = prompt('Stok baru untuk ' + nama + ':', lama); if (baru === null) return; socket.emit('set-stok', { nama, jumlah: baru }); }
function tampilkanLinkBos() { const pinBos = settingsSaya?.pin?.bos || localStorage.getItem('pin-warung') || '9999'; const link = location.origin + '/api/bos?pin=' + pinBos; const el = document.getElementById('link-bos-text'); if (el) el.innerText = link; }
function salinLinkBos() { const pinBos = settingsSaya?.pin?.bos || localStorage.getItem('pin-warung') || '9999'; const link = location.origin + '/api/bos?pin=' + pinBos; if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => alert('Link tersalin!')); else alert(link); }
function bunyiTing() { try { const ctx = new (window.AudioContext || window.webkitAudioContext)(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.2; o.start(); setTimeout(() => { o.stop(); ctx.close(); }, 500); } catch (e) {} }
