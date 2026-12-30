// Modul Biaya & Laporan Keuangan (dipisah dari bos.js, dimuat lazy lewat ensureBosBiayaLoaded)
function gantiTabLaporanKeu(tab){
  let isLr = tab !== 'ak';
  let pLr = document.getElementById('panelLabaRugi');
  let pAk = document.getElementById('panelArusKas');
  let bLr = document.getElementById('tabBtnLabaRugi');
  let bAk = document.getElementById('tabBtnArusKas');
  if(pLr) pLr.classList.toggle('hidden', !isLr);
  if(pAk) pAk.classList.toggle('hidden', isLr);
  if(bLr) bLr.className = isLr ? 'btn-primary' : 'btn-ghost';
  if(bAk) bAk.className = isLr ? 'btn-ghost' : 'btn-primary';
}
const BIAYA_LIPAT_LIMIT = 5;
let _biayaBosExpanded = 5;
let _biayaBosQuery = '';

function teksCariBiayaBos(b){
  let isBatal = b && b.status === 'batal';
  return [
    b && _labelKategoriBiaya(b.kategori_kode, b.kategori_nama),
    b && b.akun_nama,
    b && b.tanggal,
    b && b.catatan,
    b && b.alasan_batal,
    isBatal ? TT('biaya_status_batal', 'Batal') : '',
  ].map(v => String(v || '')).join(' ').toLowerCase();
}
function renderBiayaListBos(){
  let el = document.getElementById('listBiayaBos');
  if(!el) return;
  let barEl = document.getElementById('barCariBiayaBos');
  let aksiEl = document.getElementById('aksiLipatBiayaBos');
  let metaEl = document.getElementById('metaBiayaBos');
  let btnEl = document.getElementById('btnToggleBiayaBos');
  let closeBtnEl = document.getElementById('btnTutupBiayaBos');
  let lipat = KMRiwayatLipat;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let all = Array.isArray(biayaBosRows) ? biayaBosRows : [];
  let total = all.length;
  let st = lipat.hitung(total, 0, _biayaBosExpanded, TT);
  if(!total){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('biaya_kosong', 'Belum ada catatan biaya pada periode ini.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaModalBiaya()">+ Catat Biaya</button></div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let q = String(_biayaBosQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(b => teksCariBiayaBos(b).includes(q)) : all;
  let filteredTotal = filtered.length;
  st = lipat.hitung(total, filteredTotal, _biayaBosExpanded, TT);
  if(!filteredTotal){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_biaya_cari_kosong', 'Tidak ada catatan biaya yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  el.innerHTML = tampil.map(b => {
    let isBatal = b.status === 'batal';
    let badgeBatal = isBatal ? ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('biaya_status_batal', 'Batal'))}</span>` : '';
    let btnBatal = !isBatal
      ? `<button type="button" class="btn-ghost no-print bos-btn-26" style="padding:2px 8px;font-size:11.5px" onclick="bukaModalBatalBiaya('${esc(b.id)}')">${esc(TT('biaya_batal_btn', 'Batalkan'))}</button>`
      : '';
    return `<div class="list-item riwayat-lipat-item" style="justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap${isBatal ? ';opacity:0.65' : ''}">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="tag" style="font-size:10.5px">${esc(_labelKategoriBiaya(b.kategori_kode, b.kategori_nama))}</span>
          <b style="font-size:12.5px">${esc(b.akun_nama || '-')}</b>
          ${badgeBatal}
        </div>
        <small class="muted">${esc(b.tanggal || '')}${b.catatan ? ' • ' + esc(b.catatan) : ''}${isBatal && b.alasan_batal ? ' • ' + esc(b.alasan_batal) : ''}</small>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
        <b class="mono ${isBatal ? 'muted' : 'text-danger'}" style="${isBatal ? 'text-decoration:line-through' : ''}">-${esc(fmt(b.jumlah))}</b>
        ${btnBatal}
      </div>
    </div>`;
  }).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariBiayaBos(val){
  let next = String(val || '');
  if(next.trim().toLowerCase() !== String(_biayaBosQuery || '').trim().toLowerCase()){
    _biayaBosExpanded = KMRiwayatLipat.tutup();
  }
  _biayaBosQuery = next;
  renderBiayaListBos();
}
function toggleLipatBiayaBos(){
  _biayaBosExpanded = KMRiwayatLipat.lanjut(_biayaBosExpanded);
  renderBiayaListBos();
}
function tutupLipatBiayaBos(){
  _biayaBosExpanded = KMRiwayatLipat.tutup();
  renderBiayaListBos();
}
function _labelAlasanKerugianLR(alasan){
  let a = String(alasan || '').trim().toLowerCase();
  if(a === 'buang_pagi') return TT('alasan_buang_pagi', 'Buang sisa pagi');
  if(a === 'basi') return TT('alasan_basi', 'Basi');
  if(a === 'rusak') return TT('alasan_rusak', 'Rusak');
  if(a === 'tumpah') return TT('alasan_tumpah', 'Tumpah');
  if(a === 'makan staf') return TT('alasan_makan_staf', 'Makan staf');
  if(a === 'hilang tidak tahu') return TT('alasan_hilang_tidak_tahu', 'Hilang tidak tahu');
  return alasan || '-';
}
function toggleRincianKerugianLR(){
  let body = document.getElementById('lrRincianKerugianBody');
  let btn = document.getElementById('btnToggleRincianKerugianLR');
  if(!body) return;
  let open = body.classList.contains('hidden');
  body.classList.toggle('hidden', !open);
  if(btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if(btn) btn.textContent = open ? TT('lap_lr_tutup_rincian_rugi', 'Tutup rincian') : TT('lap_lr_buka_rincian_rugi', 'Lihat rincian');
}
function _htmlKunciLaporanLanjutan(){
  let url = 'tambahan.html' + (KODE ? ('?kode=' + encodeURIComponent(KODE)) : '');
  return `<div style="padding:10px 12px;border:1px solid var(--line-soft);border-radius:8px;background:#f8fafc">
    <p class="muted" style="margin:0 0 8px;font-size:12.5px">${esc(TT('lap_lanjutan_terkunci', 'Fitur Laporan Lanjutan terkunci. Aktifkan add-on Laporan Lanjutan (RM 5 / Rp15.000 per bulan) atau naik ke paket Pro.'))}</p>
    <a class="btn-primary" style="display:inline-block;padding:6px 12px;font-size:12px;text-decoration:none" href="${escAttr(url)}">${esc(TT('lap_lanjutan_buka_btn', 'Aktifkan Add-on'))}</a>
  </div>`;
}
function _isLaporanLanjutanAktifClient(){
  return (typeof isLaporanAktifBos === 'function') ? Boolean(isLaporanAktifBos()) : true;
}
function renderLaporanLabaRugiBos(){
  let el = document.getElementById('laporanLabaRugiBody');
  if(!el) return;
  if(!_isLaporanLanjutanAktifClient()){
    el.innerHTML = _htmlKunciLaporanLanjutan();
    return;
  }
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let lr = laporanLabaRugiBos;
  if(!lr || !lr.ok){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  let katList = Array.isArray(lr.biaya_per_kategori) ? lr.biaya_per_kategori : [];
  let katHtml = katList.length
    ? katList.map(k => `<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(_labelKategoriBiaya(k.kode, k.nama))}</span><span class="mono">${esc(fmt(k.total))}</span></div>`).join('')
    : `<div class="riwayat-lipat-kosong muted" style="padding:2px 0 4px 10px;font-size:12px">${esc(TT('lap_lr_biaya_kosong', 'Tidak ada biaya pada periode ini.'))}</div>`;
  let kBuang = Number(lr.kerugian_buang) || 0;
  let kTumpah = Number(lr.kerugian_tumpah) || 0;
  let kStaf = Number(lr.kerugian_makan_staf) || 0;
  let kOpname = Number(lr.kerugian_opname) || 0;
  let kList = Array.isArray(lr.rincian_kerugian) ? lr.rincian_kerugian : [];
  let kSectionHtml = '';
  if(kBuang > 0 || kTumpah > 0 || kStaf > 0 || kOpname > 0 || kList.length){
    let kRows = [];
    if(kBuang > 0){
      kRows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(TT('lap_lr_kerugian_buang', 'Kerugian buang (basi / rusak)'))}</span><span class="mono text-danger">-${esc(fmt(kBuang))}</span></div>`);
    }
    if(kTumpah > 0){
      kRows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(TT('lap_lr_kerugian_tumpah', 'Tumpah'))}</span><span class="mono text-danger">-${esc(fmt(kTumpah))}</span></div>`);
    }
    if(kStaf > 0){
      kRows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(TT('lap_lr_kerugian_makan_staf', 'Makan staf'))}</span><span class="mono text-danger">-${esc(fmt(kStaf))}</span></div>`);
    }
    if(kOpname > 0){
      kRows.push(`<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(TT('lap_lr_kerugian_opname', 'Selisih opname (hilang)'))}</span><span class="mono text-danger">-${esc(fmt(kOpname))}</span></div>`);
    }
    let detailHtml = kList.length ? `<div style="margin-top:4px;padding-left:10px">
      <button type="button" class="btn-ghost bos-btn-26" id="btnToggleRincianKerugianLR" aria-expanded="false" style="padding:2px 8px;font-size:11.5px" onclick="toggleRincianKerugianLR()">${esc(TT('lap_lr_buka_rincian_rugi', 'Lihat rincian'))}</button>
      <div id="lrRincianKerugianBody" class="hidden" style="margin-top:6px;border-left:2px solid var(--line-soft);padding-left:8px">
        ${kList.map(it => {
          let qtyLbl = (Number(it.jumlah) || 0) + (it.satuan ? ' ' + it.satuan : ' ' + TT('stok_porsi', 'porsi'));
          return `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-size:11.5px;border-bottom:1px dashed var(--line-soft)">
            <div style="min-width:0"><b>${esc(it.nama || '-')}</b> <span class="muted">(${esc(qtyLbl)})</span><br><small class="muted">${esc(it.tanggal || '')} • ${esc(_labelAlasanKerugianLR(it.alasan))}</small></div>
            <span class="mono text-danger" style="flex-shrink:0">-${esc(fmt(it.nilai))}</span>
          </div>`;
        }).join('')}
      </div>
    </div>` : '';
    kSectionHtml = `<div style="margin-top:6px;font-weight:700;font-size:12px" class="muted">${esc(TT('lap_lr_kerugian_judul', 'Kerugian Stok & Terbuang'))}</div>${kRows.join('')}${detailHtml}`;
  }
  let bersihCls = Number(lr.laba_bersih) < 0 ? 'text-danger' : 'text-success';
  el.innerHTML = `
    <div style="font-size:13px">
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_penjualan', 'Penjualan'))}</span><b class="mono">${esc(fmt(lr.penjualan))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_modal', 'Modal (Snapshot)'))}</span><span class="mono">-${esc(fmt(lr.modal))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line-soft);font-weight:700"><span>${esc(TT('lap_lr_laba_kotor', 'Laba Kotor'))}</span><b class="mono">${esc(fmt(lr.laba_kotor))}</b></div>
      <div style="margin-top:6px;font-weight:700;font-size:12px" class="muted">${esc(TT('lap_lr_biaya_judul', 'Biaya per Kategori'))}</div>
      ${katHtml}
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_total_biaya', 'Total Biaya'))}</span><span class="mono text-danger">-${esc(fmt(lr.total_biaya))}</span></div>
      ${kSectionHtml}
      <div style="display:flex;justify-content:space-between;padding:8px 0 2px;border-top:2px solid var(--line-soft);font-size:14.5px"><b>${esc(TT('lap_lr_laba_bersih', 'Laba Bersih'))}</b><b class="mono ${bersihCls}">${esc(fmt(lr.laba_bersih))}</b></div>
      <p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('lap_lr_nota_bahan', 'Beli bahan TIDAK masuk biaya di sini karena modal sudah dihitung dari snapshot saat menu terjual.'))}</p>
      <p class="muted" style="margin:4px 0 0;font-size:11.5px">${esc(TT('lap_lr_nota_kerugian', 'Kerugian stok terbuang mengurangi laba bersih tanpa mengubah Arus Kas.'))}</p>
    </div>`;
}
function renderLaporanArusKasBos(){
  let el = document.getElementById('laporanArusKasBody');
  if(!el) return;
  if(!_isLaporanLanjutanAktifClient()){
    el.innerHTML = _htmlKunciLaporanLanjutan();
    return;
  }
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let ak = laporanArusKasBos;
  if(!ak || !ak.ok || !ak.summary){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  let s = ak.summary;
  let perAkun = Array.isArray(ak.per_akun) ? ak.per_akun : [];
  let akunHtml = perAkun.length
    ? perAkun.map(a => {
        let trfNote = (a.transfer_masuk > 0 || a.transfer_keluar > 0)
          ? `<br><small class="muted">${esc(TT('lap_ak_trf_info', 'Transfer periode ini'))}: +${esc(fmt(a.transfer_masuk))} / -${esc(fmt(a.transfer_keluar))}</small>`
          : '';
        return `<div class="list-item" style="display:block;padding:8px 10px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <b>${esc(a.nama)}</b>
            <b class="mono">${esc(fmt(a.saldo_akhir))}</b>
          </div>
          <small class="muted">
            ${esc(TT('lap_ak_saldo_awal', 'Saldo Awal'))}: ${esc(fmt(a.saldo_awal))} •
            ${esc(TT('lap_ak_masuk', 'Uang Masuk'))}: <span class="text-success">+${esc(fmt(a.uang_masuk))}</span> •
            ${esc(TT('lap_ak_keluar', 'Uang Keluar'))}: <span class="text-danger">-${esc(fmt(a.uang_keluar))}</span>
            (${esc(TT('lap_ak_keluar_supplier', 'Bayar Supplier'))}: ${esc(fmt(a.keluar_supplier))}, ${esc(TT('lap_ak_keluar_biaya', 'Biaya'))}: ${esc(fmt(a.keluar_biaya))})
          </small>${trfNote}
        </div>`;
      }).join('')
    : `<div class="riwayat-lipat-kosong muted"><span>${esc(TT('lap_ak_kosong', 'Belum ada akun uang.'))}</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaModalAkunUang()">+ Akun</button></div>`;
  el.innerHTML = `
    <div style="font-size:13px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_saldo_awal', 'Saldo Awal'))}</span><b class="mono">${esc(fmt(s.saldo_awal))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_masuk', 'Uang Masuk'))}</span><b class="mono text-success">+${esc(fmt(s.uang_masuk))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:3px 0"><span>${esc(TT('lap_ak_keluar', 'Uang Keluar'))}</span><b class="mono text-danger">-${esc(fmt(s.uang_keluar))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:2px 0 2px 10px;font-size:12px" class="muted"><span>• ${esc(TT('lap_ak_keluar_supplier', 'Bayar Supplier'))}</span><span class="mono">${esc(fmt(s.keluar_supplier))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:2px 0 2px 10px;font-size:12px" class="muted"><span>• ${esc(TT('lap_ak_keluar_biaya', 'Biaya'))}</span><span class="mono">${esc(fmt(s.keluar_biaya))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:6px 0 2px;border-top:2px solid var(--line-soft);font-size:14.5px"><b>${esc(TT('lap_ak_saldo_akhir', 'Saldo Akhir'))}</b><b class="mono">${esc(fmt(s.saldo_akhir))}</b></div>
    </div>
    ${akunHtml}
    <p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('lap_ak_nota_trf', 'Transfer antar akun TIDAK dihitung dalam uang masuk/keluar.'))}</p>`;
}
function renderKategoriBiayaListBos(){
  let el = document.getElementById('listKategoriBiayaBos');
  if(!el) return;
  el.innerHTML = biayaKategoriBosRows.map(k => {
    let badge = k.is_bawaan
      ? `<span class="tag" style="font-size:10px">${esc(TT('biaya_kat_bawaan', 'Bawaan'))}</span>`
      : `<span class="tag" style="font-size:10px;background:#eef2ff;color:#3730a3">${esc(TT('biaya_kat_custom', 'Tambahan'))}</span>`;
    return `<div class="list-item" style="justify-content:space-between;align-items:center;padding:6px 10px"><span>${esc(_labelKategoriBiaya(k.kode, k.nama))}</span>${badge}</div>`;
  }).join('');
}
async function muatKeuanganBos(){
  if(!KODE) return;
  let range = _getActiveKeuRange();
  let laporanAktif = _isLaporanLanjutanAktifClient();
  try{
    let [katRes, bRes, lrRes, akRes] = await Promise.all([
      apiPost('/api/biaya/kategori-list', { kode_warung: KODE }),
      apiPost('/api/biaya/list', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
      laporanAktif
        ? apiPost('/api/laporan/laba-rugi', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }).catch(e => ({ ok: false, error: e && e.message, locked: true }))
        : Promise.resolve(null),
      laporanAktif
        ? apiPost('/api/laporan/arus-kas', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }).catch(e => ({ ok: false, error: e && e.message, locked: true }))
        : Promise.resolve(null),
    ]);
    biayaKategoriBosRows = Array.isArray(katRes && katRes.rows) ? katRes.rows : [];
    biayaBosRows = Array.isArray(bRes && bRes.rows) ? bRes.rows : [];
    biayaSummaryBos = (bRes && bRes.summary) ? bRes.summary : null;
    laporanLabaRugiBos = (lrRes && lrRes.ok) ? lrRes : null;
    laporanArusKasBos = (akRes && akRes.ok) ? akRes : null;
    renderBiayaListBos();
    if(laporanAktif && lrRes && !lrRes.ok && /laporan lanjutan|add-on|addon/i.test(String(lrRes.error || ''))){
      let elLr = document.getElementById('laporanLabaRugiBody');
      if(elLr) elLr.innerHTML = _htmlKunciLaporanLanjutan();
    } else {
      renderLaporanLabaRugiBos();
    }
    if(laporanAktif && akRes && !akRes.ok && /laporan lanjutan|add-on|addon/i.test(String(akRes.error || ''))){
      let elAk = document.getElementById('laporanArusKasBody');
      if(elAk) elAk.innerHTML = _htmlKunciLaporanLanjutan();
    } else {
      renderLaporanArusKasBos();
    }
    renderKategoriBiayaListBos();
    if(typeof hitungOmset === 'function') hitungOmset();
  }catch(e){
    let msg = esc(e && e.message ? e.message : TT('gagal', 'Gagal'));
    let elB = document.getElementById('listBiayaBos');
    if(elB) elB.innerHTML = '<p class="muted text-danger" style="margin:0">' + msg + '</p>';
  }
}
async function bukaModalBiaya(){
  let modal = document.getElementById('modalBiayaBos');
  if(!modal) return;
  if(!biayaKategoriBosRows.length || !akunUangBosRows.length){
    await Promise.all([
      (!biayaKategoriBosRows.length ? apiPost('/api/biaya/kategori-list', { kode_warung: KODE }).then(r => { biayaKategoriBosRows = Array.isArray(r && r.rows) ? r.rows : []; }).catch(() => {}) : Promise.resolve()),
      (!akunUangBosRows.length && typeof muatAkunUangBos === 'function' ? muatAkunUangBos().catch(() => {}) : Promise.resolve()),
    ]);
  }
  let tglEl = document.getElementById('biayaTanggalInput');
  let range = _getActiveKeuRange();
  if(tglEl) tglEl.value = range.sampai || (typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback());
  let katEl = document.getElementById('biayaKategoriSelect');
  if(katEl){
    katEl.innerHTML = biayaKategoriBosRows.filter(k => k.aktif).map(k => `<option value="${esc(k.kode)}">${esc(_labelKategoriBiaya(k.kode, k.nama))}</option>`).join('');
  }
  let akEl = document.getElementById('biayaAkunSelect');
  if(akEl){
    akEl.innerHTML = _buildAkunSelectHtml('', false);
  }
  setVal('biayaJumlahInput', '');
  setVal('biayaCatatanInput', '');
  document.getElementById('biayaModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'biaya' } });
}
function tutupModalBiaya(){
  let modal = document.getElementById('modalBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBiayaTransaksi');
  let errEl = document.getElementById('biayaModalErr');
  let tanggal = document.getElementById('biayaTanggalInput').value;
  let kategori_kode = document.getElementById('biayaKategoriSelect').value;
  let akun_id = document.getElementById('biayaAkunSelect').value;
  let jumlahRaw = document.getElementById('biayaJumlahInput').value;
  let catatan = document.getElementById('biayaCatatanInput').value.trim();
  let jumlah = toAngka(jumlahRaw);
  if(!kategori_kode){ if(errEl) errEl.innerText = TT('biaya_err_kat', 'Pilih kategori biaya.'); return; }
  if(!akun_id){ if(errEl) errEl.innerText = TT('biaya_err_akun', 'Pilih akun sumber.'); return; }
  if(String(jumlahRaw).trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('biaya_err_jumlah', 'Jumlah biaya harus lebih dari 0.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/biaya/simpan', { kode_warung: KODE, tanggal, kategori_kode, akun_id, jumlah, catatan });
    tutupModalBiaya();
    await Promise.all([muatKeuanganBos(), muatAkunUangBos()]);
    tampilFeedbackBos('success', TT('biaya_simpan_ok', 'Biaya disimpan & mutasi keluar tercatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalKategoriBiaya(){
  let modal = document.getElementById('modalKategoriBiayaBos');
  if(!modal) return;
  setVal('biayaKatNamaInput', '');
  document.getElementById('biayaKatModalErr').innerText = '';
  renderKategoriBiayaListBos();
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalKategoriBiaya(){
  let modal = document.getElementById('modalKategoriBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKategoriBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanKategoriBiaya');
  let errEl = document.getElementById('biayaKatModalErr');
  let nama = document.getElementById('biayaKatNamaInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('biaya_err_kat', 'Pilih kategori biaya.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/biaya/kategori-save', { kode_warung: KODE, nama });
    setVal('biayaKatNamaInput', '');
    let katRes = await apiPost('/api/biaya/kategori-list', { kode_warung: KODE });
    biayaKategoriBosRows = Array.isArray(katRes && katRes.rows) ? katRes.rows : [];
    renderKategoriBiayaListBos();
    tampilFeedbackBos('success', TT('biaya_kat_simpan_ok', 'Kategori biaya ditambahkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalBiaya(biayaId){
  let modal = document.getElementById('modalBatalBiayaBos');
  if(!modal) return;
  setVal('batalBiayaId', biayaId);
  setVal('batalBiayaAlasanInput', '');
  document.getElementById('batalBiayaErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalBatalBiaya(){
  let modal = document.getElementById('modalBatalBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalBiayaBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalBiaya');
  let errEl = document.getElementById('batalBiayaErr');
  let id = document.getElementById('batalBiayaId').value.trim();
  let alasan = document.getElementById('batalBiayaAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/biaya/batal', { kode_warung: KODE, id, alasan });
    tutupModalBatalBiaya();
    await Promise.all([muatKeuanganBos(), muatAkunUangBos()]);
    tampilFeedbackBos('success', TT('biaya_batal_ok', 'Biaya dan mutasi dibatalkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.gantiTabLaporanKeu = gantiTabLaporanKeu;
  window.muatKeuanganBos = muatKeuanganBos;
  window.renderBiayaListBos = renderBiayaListBos;
  window.cariBiayaBos = cariBiayaBos;
  window.toggleLipatBiayaBos = toggleLipatBiayaBos;
  window.tutupLipatBiayaBos = tutupLipatBiayaBos;
  window.bukaModalBiaya = bukaModalBiaya;
  window.tutupModalBiaya = tutupModalBiaya;
  window.simpanBiayaBos = simpanBiayaBos;
  window.bukaModalKategoriBiaya = bukaModalKategoriBiaya;
  window.tutupModalKategoriBiaya = tutupModalKategoriBiaya;
  window.simpanKategoriBiayaBos = simpanKategoriBiayaBos;
  window.bukaModalBatalBiaya = bukaModalBatalBiaya;
  window.tutupModalBatalBiaya = tutupModalBatalBiaya;
  window.konfirmBatalBiayaBos = konfirmBatalBiayaBos;
  window.toggleRincianKerugianLR = toggleRincianKerugianLR;
}
