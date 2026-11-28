// --- DAPUR / AIR / KASIR - VERSI STATUS PISAH ---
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

    // Pisah item makanan vs minuman biar jelas
    const itemDapur = o.items.filter(it => it.jenis === 'dapur');
    const itemAir = o.items.filter(it => it.jenis === 'air');
    let isi = '';
    if (itemDapur.length > 0) isi += `<b>🍳 Dapur [${(o.statusDapur || o.status).toUpperCase()}]:</b><br>${itemDapur.map(it => `${it.qty}x ${it.nama}`).join('<br>')}<br>`;
    if (itemAir.length > 0) isi += `<b>🥤 Air [${(o.statusAir || o.status).toUpperCase()}]:</b><br>${itemAir.map(it => `${it.qty}x ${it.nama}`).join('<br>')}<br>`;

    let tombol = '';
    if (peranSaya === 'dapur') {
      if (o.statusDapur === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'dapur')">MULAI MASAK</button>`;
      if (o.statusDapur === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'dapur')">MAKANAN SIAP</button>`;
      if (o.statusDapur === 'siap') tombol = `<small>✅ Makanan sudah siap, tunggu minuman</small>`;
    }
    if (peranSaya === 'air') {
      if (o.statusAir === 'baru') tombol = `<button onclick="ubahStatus(${o.id}, 'masak', 'air')">MULAI BUAT</button>`;
      if (o.statusAir === 'masak') tombol = `<button onclick="ubahStatus(${o.id}, 'siap', 'air')">MINUMAN SIAP</button>`;
      if (o.statusAir === 'siap') tombol = `<small>✅ Minuman sudah siap, tunggu makanan</small>`;
    }
    if (peranSaya === 'kasir') {
      if (o.status !== 'selesai') tombol = `<button onclick="ubahStatus(${o.id}, 'selesai', 'kasir')">SELESAI / BAYAR</button>`;
    }

    div.innerHTML = `<b>Meja ${o.meja} - TOTAL: ${o.status.toUpperCase()}</b> (${o.waktu})<br>${isi}Catatan: ${o.catatan || '-'}<br><b>Total: Rp ${total}</b><br>${tombol}`;
    el.appendChild(div);
  });
}

function ubahStatus(id, statusBaru, bagian) {
  if (peranSaya === 'bos') return alert('Bos cuma bisa lihat!');
  socket.emit('ubah-status', { id, statusBaru, bagian });
}
