// bos-grow.js - Ruangan Grow AI, SELECT, Briefing, & Demo (dipisah dari bos.js pada Paket CORE-3)
// RUANGAN GROW BOS (hanya membaca ringkasan angka)
let growData = null;
let _growLoading = false;
let _growNeedReload = false;

function formatAngkaGrow1(v){
  let n = Number(v);
  if(!Number.isFinite(n)) return '0';
  let r = Math.round(n * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
}
function renderGrowListHtml(items, emptyText, mapFn){
  if(!Array.isArray(items) || !items.length){
    return '<div class="riwayat-lipat-kosong muted">' + esc(emptyText) + '</div>';
  }
  return items.map(mapFn).join('');
}
function renderGrowJamChartHtml(jamRamai){
  let jr = jamRamai && typeof jamRamai === 'object' ? jamRamai : null;
  let perJam = jr && Array.isArray(jr.per_jam) ? jr.per_jam : [];
  let maxVal = 0;
  for(let i = 0; i < perJam.length; i++){
    let p = Number(perJam[i] && perJam[i].pesanan) || 0;
    if(p > maxVal) maxVal = p;
  }
  if(!perJam.length || maxVal <= 0){
    return '<div class="riwayat-lipat-kosong muted">' + esc(TT('grow_kosong_jam_ramai', 'Belum ada pesanan selesai dalam 14 hari terakhir untuk menampilkan jam ramai.')) + '</div>';
  }
  let map = {};
  perJam.forEach(r => {
    let h = Number(r && r.jam);
    if(Number.isInteger(h) && h >= 0 && h <= 23) map[h] = Number(r.pesanan) || 0;
  });
  let peakJam = jr.jam !== null && jr.jam !== undefined ? Number(jr.jam) : -1;
  let pesananLbl = TT('grow_pesanan_label', 'pesanan');
  let cols = [];
  for(let h = 0; h < 24; h++){
    let cnt = map[h] || 0;
    let pct = cnt > 0 ? Math.min(100, Math.max(8, Math.round((cnt / maxVal) * 100))) : 2;
    let isPeak = h === peakJam && cnt > 0;
    let hh = String(h).padStart(2, '0');
    let barCls = 'grow-hour-bar' + (isPeak ? ' is-peak' : (cnt === 0 ? ' is-zero' : ''));
    let lblCls = 'grow-hour-lbl' + (isPeak ? ' is-peak' : '') + ((h % 2 === 1) ? ' is-odd-hide' : '');
    let tip = hh + ':00 — ' + cnt + ' ' + pesananLbl;
    cols.push(`<div class="grow-hour-col" title="${esc(tip)}"><div class="grow-hour-bar-wrap"><div class="${barCls}" style="height:${pct}%"></div></div><span class="${lblCls}">${esc(hh)}</span></div>`);
  }
  return '<div class="grow-hours-chart">' + cols.join('') + '</div>';
}
function renderRuangGrow(){
  let d = growData;
  if(!d || typeof d !== 'object') return;
  let hariIni = d.hari_ini || { omzet: 0, pesanan: 0, porsi_terjual: 0 };
  let kemarin = d.kemarin_sama_jam || { omzet: 0, pesanan: 0 };
  let batal = d.batal || { jumlah_7_hari: 0, persen_dari_pesanan: 0 };
  let jamRamai = d.jam_ramai || { jam: null, pesanan: 0, per_jam: [] };
  let porsiLbl = TT('grow_porsi_label', 'porsi');
  let pesananLbl = TT('grow_pesanan_label', 'pesanan');

  let metaEl = document.getElementById('growMetaInfo');
  if(metaEl){
    let tgl = d.tanggal ? String(d.tanggal) : '-';
    let tzLbl = tzLabelShort(d.zona_waktu || tzWarung());
    metaEl.textContent = tgl + ' • ' + tzLbl;
  }
  let omzetEl = document.getElementById('growOmzetHariIni');
  if(omzetEl) omzetEl.textContent = FM(hariIni.omzet || 0);
  let porsiEl = document.getElementById('growPorsiMeta');
  if(porsiEl) porsiEl.textContent = TT('grow_porsi_terjual', 'Porsi terjual') + ': ' + (Number(hariIni.porsi_terjual) || 0) + ' ' + porsiLbl;

  let deltaEl = document.getElementById('growPerubahan');
  let kemEl = document.getElementById('growKemarinMeta');
  if(deltaEl){
    if(d.perubahan_persen === null || d.perubahan_persen === undefined || !Number.isFinite(Number(d.perubahan_persen))){
      deltaEl.className = 'grow-delta is-flat';
      deltaEl.textContent = '—';
      if(kemEl) kemEl.textContent = TT('grow_kemarin_kosong', 'Belum ada data kemarin');
    }else{
      let pct = Number(d.perubahan_persen);
      if(pct > 0){
        deltaEl.className = 'grow-delta is-up';
        deltaEl.textContent = '▲ +' + formatAngkaGrow1(pct) + '%';
      }else if(pct < 0){
        deltaEl.className = 'grow-delta is-down';
        deltaEl.textContent = '▼ ' + formatAngkaGrow1(pct) + '%';
      }else{
        deltaEl.className = 'grow-delta is-flat';
        deltaEl.textContent = '— 0%';
      }
      if(kemEl) kemEl.textContent = TT('grow_kemarin_label', 'Kemarin') + ': ' + FM(kemarin.omzet || 0) + ' (' + (Number(kemarin.pesanan) || 0) + ' ' + pesananLbl + ')';
    }
  }

  let pesEl = document.getElementById('growPesananHariIni');
  if(pesEl) pesEl.textContent = String(Number(hariIni.pesanan) || 0);
  let batEl = document.getElementById('growBatalMeta');
  if(batEl) batEl.textContent = TT('grow_batal_7_hari', 'Batal 7 hari') + ': ' + (Number(batal.jumlah_7_hari) || 0) + ' (' + formatAngkaGrow1(batal.persen_dari_pesanan || 0) + '%)';

  let puncakEl = document.getElementById('growJamPuncak');
  if(puncakEl){
    if(jamRamai.jam !== null && jamRamai.jam !== undefined && Number(jamRamai.pesanan) > 0){
      let hh = String(Number(jamRamai.jam)).padStart(2, '0');
      puncakEl.textContent = TT('grow_jam_puncak', 'Jam paling ramai') + ': ' + hh + ':00 (' + Number(jamRamai.pesanan) + ' ' + pesananLbl + ')';
    }else{
      puncakEl.textContent = '-';
    }
  }
  let chartEl = document.getElementById('growJamChart');
  if(chartEl) chartEl.innerHTML = renderGrowJamChartHtml(jamRamai);

  let terlarisEl = document.getElementById('growListTerlaris');
  if(terlarisEl){
    terlarisEl.innerHTML = renderGrowListHtml(d.menu_terlaris, TT('grow_kosong_terlaris', 'Belum ada penjualan selesai dalam 7 hari terakhir.'), (r, idx) =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${idx + 1}. ${esc(r.nama)}</b></div>
        <div style="text-align:right;flex-shrink:0">
          <b class="num-mono">${esc(String(Number(r.porsi) || 0))} ${esc(porsiLbl)}</b><br>
          <small class="muted num-mono">${esc(FM(r.omzet || 0))}</small>
        </div>
      </div>`
    );
  }

  let habisEl = document.getElementById('growListStokHabis');
  if(habisEl){
    let tjLbl = TT('grow_terjual_7_hari', 'Terjual 7 hari');
    habisEl.innerHTML = renderGrowListHtml(d.stok_habis, TT('grow_kosong_stok_habis', 'Tidak ada menu aktif yang stoknya habis.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted">${esc(tjLbl)}: ${esc(String(Number(r.terjual_7_hari) || 0))} ${esc(porsiLbl)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><span class="tag batal">${esc(TT('stok_habis', 'HABIS'))}</span></div>
      </div>`
    );
  }

  let menipisEl = document.getElementById('growListStokMenipis');
  if(menipisEl){
    let lajuLbl = TT('grow_laju_hari', '/hari');
    let sisaLbl = TT('grow_sisa_hari', 'hari lagi');
    let stokLbl = TT('stok', 'Stok');
    menipisEl.innerHTML = renderGrowListHtml(d.stok_menipis, TT('grow_kosong_stok_menipis', 'Tidak ada stok menu yang diperkirakan habis dalam 3 hari.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(String(Number(r.stok) || 0))} • ${esc(formatAngkaGrow1(r.laju_per_hari))}${esc(lajuLbl)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono text-danger">${esc(formatAngkaGrow1(r.sisa_hari))} ${esc(sisaLbl)}</b></div>
      </div>`
    );
  }

  let bahanEl = document.getElementById('growListBahanMenipis');
  if(bahanEl){
    let sisaLbl = TT('grow_sisa_hari', 'hari lagi');
    let stokLbl = TT('stok', 'Stok');
    bahanEl.innerHTML = renderGrowListHtml(d.bahan_menipis, TT('grow_kosong_bahan_menipis', 'Tidak ada bahan yang diperkirakan habis dalam 3 hari.'), r => {
      let sat = r.satuan ? (' ' + String(r.satuan).trim()) : '';
      return `<div class="stok-hist-row">
        <div style="min-width:0;flex:1">
          <b>${esc(r.nama)}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(formatAngkaStok(r.stok) + sat)}</small>
        </div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono text-danger">${esc(formatAngkaGrow1(r.sisa_hari))} ${esc(sisaLbl)}</b></div>
      </div>`;
    });
  }

  let sepiEl = document.getElementById('growListMenuSepi');
  if(sepiEl){
    let stokLbl = TT('stok', 'Stok');
    sepiEl.innerHTML = renderGrowListHtml(d.menu_sepi, TT('grow_kosong_sepi', 'Tidak ada menu sepi. Semua menu aktif terjual dalam 14 hari terakhir.'), r =>
      `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${esc(r.nama)}</b></div>
        <div style="text-align:right;flex-shrink:0">
          <b class="num-mono">${esc(FM(r.harga || 0))}</b><br>
          <small class="muted num-mono">${esc(stokLbl)}: ${esc(String(Number(r.stok) || 0))}</small>
        </div>
      </div>`
    );
  }
}
async function muatRuangGrow(){
  if(!KODE) return;
  if(_growLoading){ _growNeedReload = true; return; }
  _growLoading = true;
  let metaEl = document.getElementById('growMetaInfo');
  let chartEl = document.getElementById('growJamChart');
  let baruEl = document.getElementById('growListSaranBaru');
  if(!growData){
    if(metaEl) metaEl.textContent = TT('loading', 'Memuat...');
    if(chartEl) chartEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  }
  if(!_growSaranLoaded && baruEl){
    baruEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  }
  try{
    let bhs = getBahasaAktifGrow();
    let br = await apiPost('/api/grow/briefing', { kode_warung: KODE, bahasa: bhs });
    growLockedState = null;
    if(br && br.ok !== false && br.mode_awal){
      growBriefingState = br;
      renderGrowOnboarding(br);
      if(!growDemoData) setGrowViewMode('onboarding');
      return;
    }
    let [r, sr, sel] = await Promise.all([
      apiPost('/api/grow/ringkasan', { kode_warung: KODE }),
      apiPost('/api/grow/saran/list', { kode_warung: KODE }),
      apiPost('/api/grow/select/beranda', { kode_warung: KODE, bahasa: bhs }).catch(err => {
        if(err && err.status === 401) throw err;
        return null;
      }),
    ]);
    if(!growDemoData) setGrowViewMode('active');
    if(r && r.ok !== false){
      growData = r;
      renderRuangGrow();
    }
    if(sr && sr.ok !== false){
      growSaranBaru = Array.isArray(sr.baru) ? sr.baru : [];
      growSaranRiwayat = Array.isArray(sr.riwayat) ? sr.riwayat : [];
      _growSaranLoaded = true;
      renderSaranGrow();
    }
    if(br && br.ok !== false){
      growBriefingState = br;
      renderBriefingGrow();
      renderMingguanGrow();
    }
    if(sel && sel.ok !== false){
      growSelectBeranda = sel;
      if(!growSelectSesi) renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(e && e.status === 403 && e.data && e.data.locked === true){
      growLockedState = e.data;
      renderGrowLocked(e.data);
      if(!growDemoData) setGrowViewMode('locked');
      return;
    }
    let isNet = (typeof window !== 'undefined' && typeof window.isNetworkErrorBos === 'function')
      ? window.isNetworkErrorBos(e)
      : (!e || !(Number(e.status) > 0)) && ((typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|networkerror|load failed|network request failed|timeout|offline|jaringan/i.test(String((e && e.message) || e || '')));
    let msg = isNet
      ? TT('err_jaringan_aman', 'Gagal tersimpan karena gangguan jaringan atau server. Data Anda tetap aman, silakan coba lagi.')
      : ((e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal'));
    if(metaEl) metaEl.textContent = TT('gagal', 'Gagal') + ': ' + msg;
    if(!growData && chartEl) chartEl.innerHTML = '<p class="muted text-danger">' + esc(msg) + '</p>';
  }finally{
    _growLoading = false;
    if(_growNeedReload){
      _growNeedReload = false;
      muatRuangGrow();
    }
  }
}
if(typeof window !== 'undefined'){
  window.muatRuangGrow = muatRuangGrow;
  window.renderRuangGrow = renderRuangGrow;
  window.renderGrowJamChartHtml = renderGrowJamChartHtml;
  window.formatAngkaGrow1 = formatAngkaGrow1;
}

// BAGIAN SARAN DI RUANGAN GROW (Putaran 5 — manual, daftar putih)
let growSaranBaru = [];
let growSaranRiwayat = [];
const GROW_RIWAYAT_LIPAT_LIMIT = 5;
let _growSaranRiwayatExpanded = 5;
let _growSaranRiwayatQuery = '';
let _growSaranLoaded = false;
let _growAbaikanOpenId = '';

function formatAkibatSaranGrow(s){
  let aksi = (s && s.aksi_obj && typeof s.aksi_obj === 'object') ? s.aksi_obj : null;
  if(!aksi && s && typeof s.aksi === 'string'){
    try{ aksi = JSON.parse(s.aksi); }catch(_){ aksi = null; }
  }
  if(!aksi || typeof aksi.tipe !== 'string') return '';
  if(aksi.tipe === 'diskon_menu'){
    let nama = (s && s.target_nama) ? String(s.target_nama) : '';
    if(!nama && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === aksi.menu_id);
      if(m && m.n) nama = String(m.n);
    }
    if(!nama) nama = TT('menu', 'Menu');
    return nama + ' ' + TT('grow_saran_akibat_diskon', 'diskon') + ' ' + (Number(aksi.diskon) || 0) + ' ' + TT('grow_saran_persen', 'persen');
  }
  if(aksi.tipe === 'harga_menu'){
    let nama = (s && s.target_nama) ? String(s.target_nama) : '';
    if(!nama && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === aksi.menu_id);
      if(m && m.n) nama = String(m.n);
    }
    if(!nama) nama = TT('menu', 'Menu');
    return nama + ' ' + TT('grow_saran_akibat_harga', 'harga menjadi') + ' ' + FM(Number(aksi.harga) || 0);
  }
  if(aksi.tipe === 'pengingat'){
    return TT('grow_saran_akibat_pengingat', 'Pengingat saja, tidak mengubah data.');
  }
  return TT('grow_saran_aksi_tidak_dikenal', 'Aksi tidak dikenali.');
}
function labelStatusSaranGrow(status){
  let st = String(status || '').toLowerCase();
  if(st === 'diterima') return { text: TT('grow_saran_status_diterima', 'Diterima'), cls: 'siap' };
  if(st === 'selesai') return { text: TT('grow_saran_status_selesai', 'Selesai'), cls: 'siap' };
  if(st === 'diabaikan') return { text: TT('grow_saran_status_diabaikan', 'Diabaikan'), cls: 'batal' };
  return { text: TT('grow_saran_status_baru', 'Baru'), cls: '' };
}
function renderSaranGrow(){
  let baruEl = document.getElementById('growListSaranBaru');
  let riwEl = document.getElementById('growListSaranRiwayat');
  if(baruEl){
    if(!growSaranBaru.length){
      baruEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('grow_saran_kosong', 'Belum ada saran baru. Tekan Periksa Saran.')) + '</div>';
    }else{
      let lblTerima = TT('grow_saran_terima', 'Terima');
      let lblAbaikan = TT('grow_saran_abaikan', 'Abaikan');
      let lblKonf = TT('grow_saran_konfirmasi_abaikan', 'Konfirmasi Abaikan');
      let lblBatal = TT('batal', 'Batal');
      let phAlasan = TT('grow_saran_alasan_ph', 'Alasan singkat (opsional)...');
      let lblAkibat = TT('grow_saran_akibat', 'Akibat');
      baruEl.innerHTML = growSaranBaru.map(s => {
        let sid = String(s.id || '');
        let efek = formatAkibatSaranGrow(s);
        let isDiskon = s.aksi_obj && (s.aksi_obj.tipe === 'diskon_menu' || s.aksi_obj.tipe === 'harga_menu');
        let efekHtml = efek
          ? (isDiskon
              ? `<div class="grow-saran-efek">${esc(lblAkibat)}: ${esc(efek)}</div>`
              : `<div class="grow-sub-meta">${esc(efek)}</div>`)
          : '';
        let abaikanBox = '';
        if(_growAbaikanOpenId === sid){
          abaikanBox = `<div class="grow-saran-abaikan-box">
            <input type="text" id="inAlasanAbaikanGrow" maxlength="300" placeholder="${esc(phAlasan)}">
            <div class="grow-saran-aksi" style="margin-top:0">
              <button type="button" class="btn-primary" data-saran-id="${esc(sid)}" onclick="kirimAbaikanSaranGrow(this)">${esc(lblKonf)}</button>
              <button type="button" class="btn-ghost" onclick="tutupAbaikanSaranGrow()">${esc(lblBatal)}</button>
            </div>
          </div>`;
        }
        let aiBadge = s.sumber === 'ai'
          ? `<span class="grow-ai-badge">${esc(TT('grow_saran_badge_ai', 'AI'))}</span>`
          : '';
        return `<div class="grow-saran-item">
          <div class="grow-saran-judul">${esc(s.judul)}${aiBadge}</div>
          <p class="grow-saran-isi">${esc(s.isi)}</p>
          ${efekHtml}
          <div class="grow-saran-aksi">
            <button type="button" class="btn-primary" data-saran-id="${esc(sid)}" onclick="terimaSaranGrow(this)">${esc(lblTerima)}</button>
            <button type="button" class="btn-ghost" data-saran-id="${esc(sid)}" onclick="bukaAbaikanSaranGrow(this)">${esc(lblAbaikan)}</button>
          </div>
          ${abaikanBox}
        </div>`;
      }).join('');
    }
  }
  if(riwEl){
    renderRiwayatSaranGrow();
  }
}
function teksCariRiwayatSaranGrow(s){
  let st = labelStatusSaranGrow(s && s.status);
  let waktu = formatWaktuRiwayatStok(s && (s.diputuskan_pada || s.dibuat_pada));
  return [
    s && s.judul,
    s && s.target_nama,
    st && st.text,
    s && s.status,
    s && s.oleh_nama,
    s && s.alasan_abaikan,
    waktu,
  ].map(v => String(v || '')).join(' ').toLowerCase();
}
function renderRiwayatSaranGrow(){
  let riwEl = document.getElementById('growListSaranRiwayat');
  if(!riwEl) return;
  let barEl = document.getElementById('barCariGrowSaranRiwayat');
  let aksiEl = document.getElementById('aksiLipatGrowSaranRiwayat');
  let metaEl = document.getElementById('metaGrowSaranRiwayat');
  let btnEl = document.getElementById('btnToggleGrowSaranRiwayat');
  let closeBtnEl = document.getElementById('btnTutupGrowSaranRiwayat');
  let lipat = KMRiwayatLipat;

  let all = Array.isArray(growSaranRiwayat) ? growSaranRiwayat : [];
  let total = all.length;
  if(!total){
    riwEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('grow_saran_riwayat_kosong', 'Belum ada keputusan saran.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, lipat.hitung(0, 0, _growSaranRiwayatExpanded, TT));
    return;
  }

  let q = String(_growSaranRiwayatQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(s => teksCariRiwayatSaranGrow(s).includes(q)) : all;
  let st = lipat.hitung(total, filtered.length, _growSaranRiwayatExpanded, TT);

  if(st.cariKosong){
    riwEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_grow_cari_kosong', 'Tidak ada riwayat yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }

  let tampil = filtered.slice(0, st.limit);
  let lblOleh = TT('stok_oleh_label', 'Oleh');
  let lblAlasan = TT('grow_saran_alasan_label', 'Alasan');
  riwEl.innerHTML = tampil.map(s => {
    let stRow = labelStatusSaranGrow(s.status);
    let meta = formatWaktuRiwayatStok(s.diputuskan_pada || s.dibuat_pada);
    if(s.oleh_nama) meta += ' • ' + lblOleh + ': ' + s.oleh_nama;
    let alasanHtml = s.alasan_abaikan
      ? `<br><small class="muted">${esc(lblAlasan)}: ${esc(s.alasan_abaikan)}</small>`
      : '';
    return `<div class="stok-hist-row riwayat-lipat-item">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <b>${esc(s.judul)}</b>
          <span class="tag ${stRow.cls}">${esc(stRow.text)}</span>
        </div>
        <small class="muted">${esc(meta)}</small>${alasanHtml}
      </div>
    </div>`;
  }).join('');

  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariRiwayatSaranGrow(val){
  let nextQ = String(val || '');
  if(nextQ !== _growSaranRiwayatQuery){
    _growSaranRiwayatQuery = nextQ;
    _growSaranRiwayatExpanded = KMRiwayatLipat.tutup();
  }
  renderRiwayatSaranGrow();
}
function toggleLipatRiwayatSaranGrow(){
  _growSaranRiwayatExpanded = KMRiwayatLipat.lanjut(_growSaranRiwayatExpanded);
  renderRiwayatSaranGrow();
}
function tutupLipatRiwayatSaranGrow(){
  _growSaranRiwayatExpanded = KMRiwayatLipat.tutup();
  renderRiwayatSaranGrow();
}
async function muatSaranGrow(){
  if(!KODE) return;
  let sr = await apiPost('/api/grow/saran/list', { kode_warung: KODE });
  if(sr && sr.ok !== false){
    growSaranBaru = Array.isArray(sr.baru) ? sr.baru : [];
    growSaranRiwayat = Array.isArray(sr.riwayat) ? sr.riwayat : [];
    _growSaranLoaded = true;
    renderSaranGrow();
  }
}
async function periksaSaranGrow(btn){
  if(!KODE) return;
  let infoEl = document.getElementById('growSaranInfo');
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/saran/buat', { kode_warung: KODE });
    let dibuat = Number(r && r.dibuat) || 0;
    let dilewati = Number(r && r.dilewati) || 0;
    let msg = dibuat + ' ' + TT('grow_saran_hasil_dibuat', 'saran baru dibuat') + ', ' + dilewati + ' ' + TT('grow_saran_hasil_dilewati', 'dilewati') + '.';
    if(infoEl) infoEl.textContent = msg;
    await muatSaranGrow();
    tampilFeedbackBos('success', msg);
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(infoEl) infoEl.textContent = TT('gagal', 'Gagal') + ': ' + msg;
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
function bukaAbaikanSaranGrow(btn){
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  _growAbaikanOpenId = (_growAbaikanOpenId === sid) ? '' : sid;
  renderSaranGrow();
}
function tutupAbaikanSaranGrow(){
  _growAbaikanOpenId = '';
  renderSaranGrow();
}
async function terimaSaranGrow(btn){
  if(!KODE) return;
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/saran/terima', { kode_warung: KODE, saran_id: sid });
    if(r && r.menu && Array.isArray(db.menus)){
      let m = db.menus.find(x => x.id === r.menu.id || x.id === r.menu.$id);
      if(m){
        if(r.menu.diskon !== undefined) m.diskon = Math.min(100, Math.max(0, Number(r.menu.diskon) || 0));
        if(r.menu.harga !== undefined) m.h = Number(r.menu.harga) || m.h;
      }
      renderRakit();
    }
    if(_growAbaikanOpenId === sid) _growAbaikanOpenId = '';
    await muatSaranGrow();
    let isSelesai = r && r.row && r.row.status === 'selesai';
    tampilFeedbackBos('success', isSelesai
      ? TT('grow_saran_berhasil_selesai', 'Pengingat ditandai selesai.')
      : TT('grow_saran_berhasil_diterima', 'Saran diterima dan dijalankan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
async function kirimAbaikanSaranGrow(btn){
  if(!KODE) return;
  let sid = btn && btn.getAttribute ? String(btn.getAttribute('data-saran-id') || '') : '';
  if(!sid) return;
  let inEl = document.getElementById('inAlasanAbaikanGrow');
  let alasan = inEl ? String(inEl.value || '').trim() : '';
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/grow/saran/abaikan', { kode_warung: KODE, saran_id: sid, alasan: alasan });
    _growAbaikanOpenId = '';
    await muatSaranGrow();
    tampilFeedbackBos('success', TT('grow_saran_berhasil_diabaikan', 'Saran diabaikan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}
// BAGIAN BRIEFING PAGI, MODE AWAL, LAPORAN MINGGUAN, & BAHASA (Putaran 6)
let growBriefingState = null;

function getBahasaAktifGrow(){
  try{
    let b = (typeof window !== 'undefined' && typeof window.getBahasa === 'function')
      ? window.getBahasa()
      : (localStorage.getItem('bahasa_hp') || 'ms');
    b = String(b || 'ms').trim().toLowerCase();
    return (b === 'ms' || b === 'id' || b === 'en') ? b : 'ms';
  }catch(_){
    return 'ms';
  }
}

function renderBriefingGrow(){
  let bodyEl = document.getElementById('growBriefingBody');
  let metaEl = document.getElementById('growBriefingMeta');
  if(!bodyEl) return;
  let st = growBriefingState;
  if(!st){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<div class="riwayat-lipat-kosong muted" style="font-size:12.5px">' + esc(TT('grow_briefing_kosong', 'Briefing pagi belum tersedia. Dibuat otomatis sekitar jam 2 pagi bila kedai ada jualan kemarin.')) + '</div>';
    return;
  }
  let lblKemarin = TT('grow_briefing_kemarin', 'Keadaan Kemarin');
  let lblPrio = TT('grow_briefing_prioritas', 'Satu Prioritas Hari Ini');
  let lblAngka = TT('grow_briefing_angka', 'Satu Angka yang Dijaga');

  if(st.mode_awal){
    let demo = st.contoh_demo || {};
    let hari = Number(st.hari_jualan) || 0;
    let minHari = Number(st.min_hari_jualan) || 3;
    let badge = demo.label_demo || TT('grow_briefing_demo_badge', 'Contoh dari kedai demo');
    let ket = demo.keterangan || TT('grow_briefing_demo_info', 'Saran kedai sendiri muncul sesudah 3 hari jualan.');
    if(metaEl) metaEl.textContent = TT('grow_briefing_hari_jualan', 'Hari jualan tercatat') + ': ' + hari + '/' + minHari;
    bodyEl.innerHTML = `<div class="grow-briefing-demo"><b>${esc(badge)}</b> — ${esc(ket)}</div>
      <div class="grow-briefing-grid">
        <div class="grow-briefing-box"><small>${esc(lblKemarin)}</small><p>${esc(demo.keadaan_kemarin || '')}</p></div>
        <div class="grow-briefing-box"><small>${esc(lblPrio)}</small><p>${esc(demo.prioritas_hari_ini || '')}</p></div>
        <div class="grow-briefing-box"><small>${esc(lblAngka)}</small><p>${esc(demo.angka_dijaga || '')}</p></div>
      </div>`;
    return;
  }

  let b = st.briefing;
  if(!b){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<div class="riwayat-lipat-kosong muted" style="font-size:12.5px">' + esc(TT('grow_briefing_kosong', 'Briefing pagi belum tersedia. Dibuat otomatis sekitar jam 2 pagi bila kedai ada jualan kemarin.')) + '</div>';
    return;
  }

  let aiTag = b.sumber === 'ai' ? ' • ' + TT('grow_saran_badge_ai', 'AI') : '';
  if(metaEl) metaEl.textContent = (b.tanggal || '') + aiTag;

  let hasilHtml = '';
  let hasilList = Array.isArray(b.hasil_saran) ? b.hasil_saran : [];
  if(hasilList.length){
    let itemsHtml = hasilList.map(h => `<li>${esc(h && h.catatan ? h.catatan : '')}</li>`).join('');
    hasilHtml = `<div class="grow-briefing-hasil"><b>${esc(TT('grow_briefing_hasil_judul', 'Hasil Saran 7 Hari Lalu'))}</b><ul>${itemsHtml}</ul></div>`;
  }

  let bid = String(b.id || '');
  let respon = String(b.status_respon || '');
  let clsBuat = respon === 'buat' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
  let clsTidak = respon === 'tidak_cocok' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
  let lblBuat = TT('grow_briefing_saya_buat', 'Saya buat');
  let lblTidak = TT('grow_briefing_tidak_cocok', 'Tidak cocok');
  let statusNote = '';
  if(respon === 'buat'){
    statusNote = `<small class="muted" style="align-self:center">${esc(TT('grow_briefing_respon_buat_ok', 'Ditandai: Saya buat'))}</small>`;
  }else if(respon === 'tidak_cocok'){
    statusNote = `<small class="muted" style="align-self:center">${esc(TT('grow_briefing_respon_tidak_ok', 'Ditandai: Tidak cocok'))}</small>`;
  }

  bodyEl.innerHTML = `<div class="grow-briefing-grid">
      <div class="grow-briefing-box"><small>${esc(lblKemarin)}</small><p>${esc(b.keadaan_kemarin)}</p></div>
      <div class="grow-briefing-box"><small>${esc(lblPrio)}</small><p>${esc(b.prioritas_hari_ini)}</p></div>
      <div class="grow-briefing-box"><small>${esc(lblAngka)}</small><p>${esc(b.angka_dijaga)}</p></div>
    </div>
    ${hasilHtml}
    <div class="grow-saran-aksi">
      <button type="button" class="${clsBuat}" data-briefing-id="${esc(bid)}" data-respon="buat" onclick="responBriefingGrow(this)">${esc(lblBuat)}</button>
      <button type="button" class="${clsTidak}" data-briefing-id="${esc(bid)}" data-respon="tidak_cocok" onclick="responBriefingGrow(this)">${esc(lblTidak)}</button>
      ${statusNote}
    </div>`;
}

function renderMingguanGrow(){
  let cardEl = document.getElementById('growMingguanCard');
  let bodyEl = document.getElementById('growMingguanBody');
  let metaEl = document.getElementById('growMingguanMeta');
  if(!cardEl || !bodyEl) return;
  let m = growBriefingState && growBriefingState.mingguan;
  if(!m){
    cardEl.classList.add('hidden');
    return;
  }
  cardEl.classList.remove('hidden');
  let aiTag = m.sumber === 'ai' ? ' • ' + TT('grow_saran_badge_ai', 'AI') : '';
  if(metaEl) metaEl.textContent = (m.minggu_key || '') + (m.tanggal_mulai && m.tanggal_selesai ? ' (' + m.tanggal_mulai + ' - ' + m.tanggal_selesai + ')' : '') + aiTag;
  let sorotan = Array.isArray(m.sorotan) ? m.sorotan : [];
  let sorotanHtml = sorotan.length
    ? `<div class="grow-briefing-hasil"><b>${esc(TT('grow_mingguan_sorotan', 'Sorotan Minggu Ini'))}</b><ul>${sorotan.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`
    : '';
  bodyEl.innerHTML = `<div class="grow-saran-judul">${esc(m.judul)}</div>
    <p class="grow-saran-isi" style="color:var(--ink)">${esc(m.isi)}</p>
    ${sorotanHtml}`;
}

async function responBriefingGrow(btn){
  if(!KODE || !btn || !btn.getAttribute) return;
  let bid = String(btn.getAttribute('data-briefing-id') || '');
  let respon = String(btn.getAttribute('data-respon') || '');
  if(!bid || (respon !== 'buat' && respon !== 'tidak_cocok')) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/briefing/respon', { kode_warung: KODE, briefing_id: bid, respon: respon });
    if(r && r.row && growBriefingState){
      growBriefingState.briefing = r.row;
      renderBriefingGrow();
    }
    tampilFeedbackBos('success', TT('grow_briefing_respon_tersimpan', 'Jawaban disimpan.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.muatSaranGrow = muatSaranGrow;
  window.renderSaranGrow = renderSaranGrow;
  window.renderRiwayatSaranGrow = renderRiwayatSaranGrow;
  window.cariRiwayatSaranGrow = cariRiwayatSaranGrow;
  window.toggleLipatRiwayatSaranGrow = toggleLipatRiwayatSaranGrow;
  window.tutupLipatRiwayatSaranGrow = tutupLipatRiwayatSaranGrow;
  window.periksaSaranGrow = periksaSaranGrow;
  window.terimaSaranGrow = terimaSaranGrow;
  window.bukaAbaikanSaranGrow = bukaAbaikanSaranGrow;
  window.tutupAbaikanSaranGrow = tutupAbaikanSaranGrow;
  window.kirimAbaikanSaranGrow = kirimAbaikanSaranGrow;
  window.formatAkibatSaranGrow = formatAkibatSaranGrow;
  window.renderBriefingGrow = renderBriefingGrow;
  window.renderMingguanGrow = renderMingguanGrow;
  window.responBriefingGrow = responBriefingGrow;
  window.getBahasaAktifGrow = getBahasaAktifGrow;
}

var growSelectBeranda = null;
var growSelectSesi = null;

function formatRmSelect(v){
  let n = Number(v);
  if(!isFinite(n) || n < 0) n = 0;
  return typeof FM === 'function' ? FM(n) : ((typeof window !== 'undefined' && typeof window.formatUang === 'function') ? window.formatUang(n) : String(n));
}

function renderSelectGrow(){
  let bodyEl = document.getElementById('growSelectBody');
  let metaEl = document.getElementById('growSelectMeta');
  if(!bodyEl) return;

  let sesi = growSelectSesi;
  if(sesi){
    let aiTag = sesi.sumber === 'ai'
      ? ' • ' + TT('grow_saran_badge_ai', 'AI')
      : (sesi.ai_harian_habis ? ' • ' + TT('grow_select_mode_aturan_harian', 'Mode aturan (kuota AI harian selesai)') : '');
    let maxT = Number(sesi.max_tingkat) || 3;
    let curT = Number(sesi.tingkat) || 1;
    let jalur = Array.isArray(sesi.jalur) ? sesi.jalur : [];
    let pathText = [sesi.pintu_label || sesi.pintu].concat(jalur.map(j => String(j.label || ''))).filter(Boolean).join(' → ');

    if(sesi.tahap === 'tindakan' && sesi.tindakan){
      let td = sesi.tindakan;
      let usahaRaw = String(td.usaha || 'ringan').toLowerCase();
      let usahaLbl = usahaRaw === 'sedang'
        ? TT('grow_select_usaha_sedang', 'Sedang')
        : TT('grow_select_usaha_ringan', 'Ringan');
      let respon = String(sesi.status_respon || '');
      let clsBuat = respon === 'buat' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
      let clsTidak = respon === 'tidak_cocok' ? 'btn-primary grow-respon-aktif' : 'btn-ghost';
      if(metaEl) metaEl.textContent = (sesi.pintu_label || '') + aiTag;
      let dasarHtml = td.dasar_perkiraan
        ? `<div class="grow-sub-meta" style="margin:0 0 8px">${esc(td.dasar_perkiraan)}</div>`
        : '';
      let kuotaNoteHtml = (sesi.sumber === 'aturan' && sesi.ai_harian_habis)
        ? `<div class="grow-sub-meta" style="margin:0 0 8px">${esc(TT('grow_select_mode_aturan_harian', 'Mode aturan (kuota AI harian selesai)'))}</div>`
        : '';
      bodyEl.innerHTML = `<div class="grow-select-path">${esc(pathText)}</div>
        ${kuotaNoteHtml}
        <div class="grow-select-action-card">
          <div class="grow-select-action-title">${esc(td.judul || '')}</div>
          <p class="grow-select-action-body">${esc(td.tindakan || '')}</p>
          <div class="grow-select-metrics">
            <div class="grow-select-metric"><small>${esc(TT('grow_select_perkiraan', 'Perkiraan hasil'))}</small><b>${esc(formatRmSelect(td.perkiraan_hasil_rm))}</b></div>
            <div class="grow-select-metric"><small>${esc(TT('grow_select_usaha', 'Usaha'))}</small><b>${esc(usahaLbl)}</b></div>
            <div class="grow-select-metric"><small>${esc(TT('grow_select_modal', 'Modal'))}</small><b>${esc(formatRmSelect(td.modal_rm))}</b></div>
          </div>
          ${dasarHtml}
          <div class="grow-select-risk"><b>${esc(TT('grow_select_risiko', 'Risiko'))}:</b> ${esc(td.risiko || '')}</div>
          <div class="grow-saran-aksi">
            <button type="button" class="${clsBuat}" data-respon="buat" onclick="responSelectGrow(this)">${esc(TT('grow_select_saya_buat', 'Saya buat'))}</button>
            <button type="button" class="${clsTidak}" data-respon="tidak_cocok" onclick="responSelectGrow(this)">${esc(TT('grow_select_tidak_cocok', 'Tidak cocok'))}</button>
            <button type="button" class="btn-ghost" onclick="kembaliSelectGrow(this)">${esc(TT('grow_select_kembali', 'Kembali'))}</button>
            <button type="button" class="btn-ghost" onclick="tutupSelectGrow()">${esc(TT('grow_select_mula_semula', 'Pilih masalah lain'))}</button>
          </div>
        </div>`;
      return;
    }

    if(metaEl) metaEl.textContent = TT('grow_select_tingkat', 'Langkah') + ' ' + curT + '/' + maxT + aiTag;
    let kuotaStepNoteHtml = (sesi.sumber === 'aturan' && sesi.ai_harian_habis)
      ? `<div class="grow-sub-meta" style="margin:0 0 8px">${esc(TT('grow_select_mode_aturan_harian', 'Mode aturan (kuota AI harian selesai)'))}</div>`
      : '';
    let choices = Array.isArray(sesi.pilihan) ? sesi.pilihan : [];
    let choicesHtml = choices.map(c =>
      `<button type="button" class="grow-select-choice" data-pilihan-id="${esc(c.id || '')}" onclick="pilihSelectGrow(this)">
        <b>${esc(c.label || '')}</b>
        ${c.ringkas ? `<small>${esc(c.ringkas)}</small>` : ''}
      </button>`
    ).join('');
    bodyEl.innerHTML = `<div class="grow-select-path">${esc(pathText)}</div>
      ${kuotaStepNoteHtml}
      <div class="grow-select-q">${esc(sesi.pertanyaan || sesi.judul_langkah || '')}</div>
      <div class="grow-select-choices">${choicesHtml}</div>
      <div class="grow-saran-aksi">
        <button type="button" class="btn-ghost" onclick="tidakCocokSelectGrow(this)">${esc(TT('grow_select_tidak_cocok', 'Tidak cocok'))}</button>
        <button type="button" class="btn-ghost" onclick="kembaliSelectGrow(this)">${esc(TT('grow_select_kembali', 'Kembali'))}</button>
      </div>`;
    return;
  }

  let st = growSelectBeranda;
  if(!st){
    if(metaEl) metaEl.textContent = '';
    bodyEl.innerHTML = '<p class="muted" style="margin:4px 0;font-size:12.5px">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  if(metaEl) metaEl.textContent = '';
  let pp = st.paling_penting || null;
  let topHtml = '';
  if(pp && pp.pintu){
    topHtml = `<button type="button" class="grow-select-top" data-pintu="${esc(pp.pintu)}" onclick="mulaiSelectGrow(this)">
      <div class="grow-select-top-body">
        <span class="grow-select-top-kicker">${esc(TT('grow_select_paling_penting', 'Paling penting hari ini'))}</span>
        <span class="grow-select-top-title">${esc(pp.judul || pp.pintu_label || '')}</span>
        <span class="grow-select-top-sub">${esc(pp.alasan || '')}</span>
      </div>
      <span class="grow-select-top-go">${esc(TT('grow_select_masuk', 'Buka →'))}</span>
    </button>`;
  }
  let doors = Array.isArray(st.pintu) ? st.pintu : [];
  let doorsHtml = doors.map(d =>
    `<button type="button" class="grow-select-door" data-pintu="${esc(d.id || '')}" onclick="mulaiSelectGrow(this)">
      <b>${esc(d.label || '')}</b>
      <small>${esc(d.desc || '')}</small>
    </button>`
  ).join('');
  bodyEl.innerHTML = `${topHtml}<div class="grow-select-doors">${doorsHtml}</div>`;
}

function handleSelectExpired(){
  growSelectSesi = null;
  renderSelectGrow();
  tampilFeedbackBos('info', TT('grow_select_sesi_habis', 'Sesi habis (30 menit). Silakan pilih ulang.'));
}

function handleSelectConflict(err){
  let latest = err && err.data && err.data.sesi;
  if(latest && latest.sesi_id){
    growSelectSesi = latest;
    renderSelectGrow();
    return;
  }
  growSelectSesi = null;
  renderSelectGrow();
  if(typeof muatRuangGrow === 'function') muatRuangGrow();
}

async function mulaiSelectGrow(btnOrPintu){
  if(!KODE) return;
  let pintu = typeof btnOrPintu === 'string'
    ? btnOrPintu
    : String((btnOrPintu && btnOrPintu.getAttribute && btnOrPintu.getAttribute('data-pintu')) || '');
  if(!pintu) return;
  let btn = typeof btnOrPintu === 'object' ? btnOrPintu : null;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/mulai', { kode_warung: KODE, pintu: pintu, bahasa: getBahasaAktifGrow() });
    if(r && r.ok !== false && r.sesi_id){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function pilihSelectGrow(btn){
  if(!KODE || !growSelectSesi || !btn || !btn.getAttribute) return;
  let pid = String(btn.getAttribute('data-pilihan-id') || '');
  if(!pid) return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/pilih', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, pilihan_id: pid });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function tidakCocokSelectGrow(btn){
  if(!KODE || !growSelectSesi) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/pilih', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, tidak_cocok: true });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

async function kembaliSelectGrow(btn){
  if(!KODE || !growSelectSesi) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/kembali', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id });
    if(r && r.kembali_ke_pintu){
      growSelectSesi = null;
      renderSelectGrow();
    }else if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

function tutupSelectGrow(){
  growSelectSesi = null;
  renderSelectGrow();
}

async function responSelectGrow(btn){
  if(!KODE || !growSelectSesi || !btn || !btn.getAttribute) return;
  let respon = String(btn.getAttribute('data-respon') || '');
  if(respon !== 'buat' && respon !== 'tidak_cocok') return;
  if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let r = await apiPost('/api/grow/select/respon', { kode_warung: KODE, sesi_id: growSelectSesi.sesi_id, respon: respon });
    if(r && r.ok !== false){
      growSelectSesi = r;
      renderSelectGrow();
      tampilFeedbackBos('success', TT('grow_select_tersimpan', 'Keputusan SELECT disimpan.'));
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    if(e && e.status === 409){ handleSelectConflict(e); return; }
    if(e && e.status === 410){ handleSelectExpired(); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.renderSelectGrow = renderSelectGrow;
  window.mulaiSelectGrow = mulaiSelectGrow;
  window.pilihSelectGrow = pilihSelectGrow;
  window.tidakCocokSelectGrow = tidakCocokSelectGrow;
  window.kembaliSelectGrow = kembaliSelectGrow;
  window.tutupSelectGrow = tutupSelectGrow;
  window.responSelectGrow = responSelectGrow;
}

// KUNCI PAKET, MODE AWAL, & ETALASE DEMO 3 LANGKAH GROW
let growLockedState = null;
let growDemoData = null;
let growDemoStep = 1;
let growDemoChoice = '';
let growDemoSentDone = false;
let _growViewBeforeDemo = 'active';

function formatHargaGrowPayload(rm, tampilan, mataUang){
  let cur = String(mataUang || 'MYR').toUpperCase();
  if(cur === 'IDR'){
    let v = Number(tampilan);
    if(!Number.isFinite(v) || v <= 0){
      let rmNum = Number(rm) || 0;
      let tbl = (typeof window !== 'undefined' && window.HARGA_IDR_BY_RM) ? window.HARGA_IDR_BY_RM : { 15: 45000, 99: 297000 };
      v = Object.prototype.hasOwnProperty.call(tbl, rmNum) ? Number(tbl[rmNum]) : 0;
    }
    if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
      return window.formatUang(v, 'ID', { admin: true });
    }
    return 'Rp' + new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(Math.round(v));
  }
  let n = Number(rm) || 0;
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(n, 'MY', { admin: true });
  }
  let minD = Number.isInteger(n) ? 0 : 2;
  return 'RM ' + new Intl.NumberFormat('en-MY', { minimumFractionDigits: minD, maximumFractionDigits: 2 }).format(n);
}

function setGrowViewMode(mode){
  let lockedEl = document.getElementById('growLockedBox');
  let onbEl = document.getElementById('growOnboardingBox');
  let demoEl = document.getElementById('growDemoBox');
  let activeEl = document.getElementById('growActiveContent');
  if(lockedEl) lockedEl.classList.toggle('hidden', mode !== 'locked');
  if(onbEl) onbEl.classList.toggle('hidden', mode !== 'onboarding');
  if(demoEl) demoEl.classList.toggle('hidden', mode !== 'demo');
  if(activeEl) activeEl.classList.toggle('hidden', mode !== 'active');
}

function renderGrowLocked(data){
  let el = document.getElementById('growLockedBox');
  if(!el || !data) return;
  let pkgName = String(data.paket_pembuka_nama || 'Pro');
  let pkgCode = String(data.paket_pembuka || '');
  let cur = String(data.mata_uang || (typeof window.negaraWarungAktif === 'function' && window.negaraWarungAktif(KODE) === 'ID' ? 'IDR' : 'MYR'));
  let negGrow = cur.toUpperCase() === 'IDR' ? 'ID' : 'MY';
  let addonPrice = formatHargaGrowPayload(data.addon_harga_rm, data.addon_harga_tampilan, cur);
  let pkgPrice = formatHargaGrowPayload(data.paket_pembuka_harga_rm, data.paket_pembuka_harga_tampilan, cur);
  let pkgLbl = (typeof window.formatTierLabelAdmin === 'function' && pkgCode) ? window.formatTierLabelAdmin(pkgCode, negGrow) : (pkgName + (pkgCode ? ' (' + pkgCode + ')' : ''));
  let tierLbl = (typeof window.formatTierLabelAdmin === 'function' && data.tier) ? window.formatTierLabelAdmin(data.tier, negGrow) : String(data.tier || '');
  let perBln = TT('grow_lock_per_bln', '/ bulan');
  el.innerHTML = `<span class="grow-gate-kicker">${esc(TT('grow_lock_badge', 'Fitur Pro'))}</span>
    <h2 class="grow-gate-title">${esc(TT('grow_lock_judul', 'Grow + SELECT terkunci untuk kedai ini'))}</h2>
    <p class="grow-gate-desc">${esc(TT('grow_lock_desc', 'Lihat ringkasan harian, briefing pagi, saran tindakan, dan jalur SELECT dari data kedai Anda sendiri.'))}</p>
    <div class="grow-gate-price-grid">
      <div class="grow-gate-price-box">
        <small>${esc(TT('grow_lock_addon_lbl', 'Grow'))}</small>
        <b>${esc(addonPrice)} <span style="font-size:12px;font-weight:600;color:var(--muted)">${esc(perBln)}</span></b>
        <span>${esc(tierLbl)}</span>
      </div>
      <div class="grow-gate-price-box">
        <small>${esc(TT('grow_lock_paket_lbl', 'Termasuk di paket'))}</small>
        <b>${esc(pkgLbl)}</b>
        <span>${esc(pkgPrice)} ${esc(perBln)}</span>
      </div>
    </div>
    <div class="grow-gate-actions">
      <a class="btn-primary" href="tambahan.html">${esc(TT('grow_lock_beli_addon', 'Tambah Grow'))}</a>
      <a class="btn-ghost" href="perpanjang.html">${esc(TT('grow_lock_naik_paket', 'Naik ke'))} ${esc(pkgName)}</a>
      <button type="button" class="btn-ghost" onclick="bukaDemoGrow(this)">${esc(TT('grow_lock_lihat_contoh', 'Lihat Contoh'))}</button>
    </div>`;
}

function renderGrowOnboarding(st){
  let el = document.getElementById('growOnboardingBox');
  if(!el || !st) return;
  let menuCount = Number(st.menu_count) || 0;
  let stokCount = Number(st.stok_terisi_count) || 0;
  let hari = Number(st.hari_jualan) || 0;
  let minHari = Number(st.min_hari_jualan) || 3;
  let d1 = menuCount > 0;
  let d2 = stokCount > 0;
  let d3 = hari >= minHari;
  el.innerHTML = `<span class="grow-gate-kicker">${esc(TT('grow_onboard_badge', 'Mode Awal'))}</span>
    <h2 class="grow-gate-title">${esc(TT('grow_onboard_judul', 'Siapkan kedai agar Grow mulai bekerja'))}</h2>
    <p class="grow-gate-desc">${esc(TT('grow_onboard_desc', 'Grow menampilkan briefing dan saran nyata setelah data penjualan cukup.'))}</p>
    <div class="grow-onboard-list">
      <div class="grow-onboard-step ${d1 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s1_judul', '1. Isi menu'))} (${menuCount})</b>
          <small>${esc(TT('grow_onboard_s1_desc', 'Tambahkan nama menu, harga jual, dan modal.'))}</small>
        </div>
        <button type="button" class="btn-ghost" onclick="gantiTabBos('rakit')">${esc(TT('grow_onboard_s1_btn', 'Buka Kelola Menu'))}</button>
      </div>
      <div class="grow-onboard-step ${d2 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s2_judul', '2. Isi stok'))} (${stokCount})</b>
          <small>${esc(TT('grow_onboard_s2_desc', 'Isi stok menu dan bahan agar Grow bisa memantau stok menipis.'))}</small>
        </div>
        <button type="button" class="btn-ghost" onclick="gantiTabBos('stok')">${esc(TT('grow_onboard_s2_btn', 'Buka Stok'))}</button>
      </div>
      <div class="grow-onboard-step ${d3 ? 'is-done' : ''}">
        <div class="grow-onboard-step-info">
          <b>${esc(TT('grow_onboard_s3_judul', '3. Catat penjualan'))} (${hari}/${minHari} ${esc(TT('grow_onboard_hari', 'hari'))})</b>
          <small>${esc(TT('grow_onboard_s3_desc', 'Catat pesanan di Kasir minimal'))} ${minHari} ${esc(TT('grow_onboard_hari', 'hari'))}.</small>
        </div>
      </div>
    </div>
    <div class="grow-gate-actions">
      <button type="button" class="btn-primary" onclick="bukaDemoGrow(this)">${esc(TT('grow_lock_lihat_contoh', 'Lihat Contoh'))}</button>
    </div>`;
}

function catatEventDemoGrow(ev, target){
  if(!KODE || !ev) return;
  try{
    apiPost('/api/grow/demo/event', { kode_warung: KODE, event: ev, target: target || '' }).catch(() => {});
  }catch(_){}
}

async function bukaDemoGrow(btn){
  if(!KODE) return;
  if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, true, TT('loading', 'Memuat...'));
  try{
    if(growLockedState) _growViewBeforeDemo = 'locked';
    else if(growBriefingState && growBriefingState.mode_awal) _growViewBeforeDemo = 'onboarding';
    else _growViewBeforeDemo = 'active';
    let r = await apiPost('/api/grow/demo', { kode_warung: KODE, bahasa: getBahasaAktifGrow() });
    if(r && r.demo){
      growDemoData = r.demo;
      growDemoStep = 1;
      growDemoChoice = '';
      growDemoSentDone = false;
      renderDemoGrow();
      setGrowViewMode('demo');
      catatEventDemoGrow('buka');
    }
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btn); return; }
    tampilFeedbackBos('error', (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal'));
  }finally{
    if(btn && typeof setBtnBusy === 'function') setBtnBusy(btn, false);
  }
}

function langkahDemoGrow(step){
  if(!growDemoData) return;
  let next = Math.max(1, Math.min(3, Number(step) || 1));
  growDemoStep = next;
  if(next === 3 && !growDemoSentDone){
    growDemoSentDone = true;
    catatEventDemoGrow('selesai');
  }
  renderDemoGrow();
}

function pilihDemoGrow(btn){
  if(!growDemoData || !btn || !btn.getAttribute) return;
  let id = String(btn.getAttribute('data-demo-opsi') || '');
  if(!id || !growDemoData.hasil_map || !growDemoData.hasil_map[id]) return;
  growDemoChoice = id;
  langkahDemoGrow(3);
}

function tutupDemoGrow(){
  growDemoData = null;
  growDemoStep = 1;
  growDemoChoice = '';
  growDemoSentDone = false;
  setGrowViewMode(_growViewBeforeDemo || (growLockedState ? 'locked' : 'onboarding'));
}

async function pergiBeliDariDemo(target){
  let safeTarget = target === 'upgrade' ? 'upgrade' : 'addon';
  try{
    await apiPost('/api/grow/demo/event', { kode_warung: KODE, event: 'beli', target: safeTarget });
  }catch(_){}
  window.location.href = safeTarget === 'upgrade' ? 'perpanjang.html' : 'tambahan.html';
}

function renderDemoGrow(){
  let el = document.getElementById('growDemoBox');
  if(!el || !growDemoData) return;
  let d = growDemoData;
  let badge = String(d.label_contoh || 'Contoh');
  let stepLbl = growDemoStep === 1
    ? TT('grow_demo_langkah_1', 'Langkah 1/3 • Masalah')
    : (growDemoStep === 2
        ? TT('grow_demo_langkah_2', 'Langkah 2/3 • Pilihan')
        : TT('grow_demo_langkah_3', 'Langkah 3/3 • Hasil'));
  let exitBtn = `<button type="button" class="btn-ghost" style="min-height:34px;padding:4px 12px;font-size:12px" onclick="tutupDemoGrow()">${esc(TT('grow_demo_tutup', 'Tutup contoh'))}</button>`;
  let srcNote = d.pakai_menu_asli
    ? TT('grow_demo_menu_asli', 'Memakai nama menu kedai Anda')
    : TT('grow_demo_menu_umum', 'Memakai contoh kedai makan Malaysia');

  let bodyHtml = '';
  if(growDemoStep === 1){
    let m = d.masalah || {};
    let nums = Array.isArray(m.angka) ? m.angka : [];
    let numsHtml = nums.map(a =>
      `<div class="grow-demo-num"><small>${esc(a.label || '')}</small><b>${esc(a.nilai || '')}</b></div>`
    ).join('');
    bodyHtml = `<div class="grow-select-q">${esc(m.judul || '')}</div>
      <p class="muted" style="margin:0 0 8px;font-size:13px">${esc(srcNote)}</p>
      <p class="grow-saran-isi" style="color:var(--ink);font-size:13.5px">${esc(m.ringkasan || '')}</p>
      <div class="grow-demo-nums">${numsHtml}</div>
      <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      <div class="grow-gate-actions">
        <button type="button" class="btn-primary" onclick="langkahDemoGrow(2)">${esc(TT('grow_demo_lanjut', 'Lihat Pilihan →'))}</button>
        ${exitBtn}
      </div>`;
  }else if(growDemoStep === 2){
    let p = d.pilihan || {};
    let opts = Array.isArray(p.opsi) ? p.opsi : [];
    let optsHtml = opts.map(o =>
      `<button type="button" class="grow-select-choice" data-demo-opsi="${esc(o.id || '')}" onclick="pilihDemoGrow(this)">
        <b>${esc(o.label || '')}</b>
        <small>${esc(o.ringkas || '')}</small>
      </button>`
    ).join('');
    bodyHtml = `<div class="grow-select-q">${esc(p.pertanyaan || '')}</div>
      <div class="grow-select-choices">${optsHtml}</div>
      <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      <div class="grow-gate-actions">
        <button type="button" class="btn-ghost" onclick="langkahDemoGrow(1)">${esc(TT('grow_demo_kembali', '← Kembali'))}</button>
        ${exitBtn}
      </div>`;
  }else{
    let h = (d.hasil_map && d.hasil_map[growDemoChoice]) || (d.hasil_map && d.hasil_map.naik_harga) || {};
    let ctaHtml = d.terkunci
      ? `<button type="button" class="btn-primary" onclick="pergiBeliDariDemo('addon')">${esc(TT('grow_lock_beli_addon', 'Tambah Grow'))} (${esc(formatHargaGrowPayload(d.addon_harga_rm, d.addon_harga_tampilan, d.mata_uang))} ${esc(TT('grow_lock_per_bln', '/ bulan'))})</button>
         <button type="button" class="btn-ghost" onclick="pergiBeliDariDemo('upgrade')">${esc(TT('grow_lock_naik_paket', 'Naik ke'))} ${esc(d.paket_pembuka_nama || 'Pro')}</button>`
      : `<button type="button" class="btn-primary" onclick="tutupDemoGrow()">${esc(TT('grow_demo_kembali_awal', 'Kembali ke Panduan Awal'))}</button>`;
    bodyHtml = `<div class="grow-select-action-card">
        <div class="grow-select-action-title">${esc(h.judul || '')}</div>
        <p class="grow-select-action-body">${esc(h.tindakan || '')}</p>
        <div class="grow-demo-big-profit">
          <small>${esc(badge)} • ${esc(TT('grow_demo_tambahan_bln', 'Perkiraan tambahan untung / bulan'))}</small>
          <b>${esc(h.perkiraan_bulanan_teks || '')}</b>
          <div style="font-size:12px;margin-top:2px">${esc(h.dasar || '')}</div>
        </div>
        <div class="grow-select-metrics">
          <div class="grow-select-metric"><small>${esc(TT('grow_select_usaha', 'Usaha'))}</small><b>${esc(h.usaha || 'ringan')}</b></div>
          <div class="grow-select-metric"><small>${esc(TT('grow_select_modal', 'Modal (RM)'))}</small><b>${esc(h.modal_teks || '0')}</b></div>
          <div class="grow-select-metric"><small>${esc(badge)}</small><b>${esc(d.menu_nama || '')}</b></div>
        </div>
        <div class="grow-select-risk"><b>${esc(TT('grow_select_risiko', 'Risiko'))}:</b> ${esc(h.risiko || '')}</div>
        <div class="grow-demo-disclaimer">${esc(d.disclaimer || '')}</div>
      </div>
      <div class="grow-gate-actions">
        ${ctaHtml}
        <button type="button" class="btn-ghost" onclick="langkahDemoGrow(2)">${esc(TT('grow_demo_kembali', '← Kembali'))}</button>
        ${exitBtn}
      </div>`;
  }

  el.innerHTML = `<div class="grow-demo-head">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="grow-demo-badge">${esc(badge)}</span>
        <span class="grow-demo-steps">${esc(stepLbl)}</span>
      </div>
      ${exitBtn}
    </div>
    ${bodyHtml}`;
}

if(typeof window !== 'undefined'){
  window.bukaDemoGrow = bukaDemoGrow;
  window.pilihDemoGrow = pilihDemoGrow;
  window.langkahDemoGrow = langkahDemoGrow;
  window.tutupDemoGrow = tutupDemoGrow;
  window.pergiBeliDariDemo = pergiBeliDariDemo;
  window.renderGrowLocked = renderGrowLocked;
  window.renderGrowOnboarding = renderGrowOnboarding;
  window.renderDemoGrow = renderDemoGrow;
}
