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
let _biayaBosExpanded = false;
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
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let all = Array.isArray(biayaBosRows) ? biayaBosRows : [];
  let total = all.length;
  if(!total){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('biaya_kosong', 'Belum ada catatan biaya pada periode ini.')) + '</div>';
    if(barEl) barEl.hidden = true;
    if(aksiEl) aksiEl.hidden = true;
    if(metaEl) metaEl.textContent = '';
    if(btnEl){
      btnEl.textContent = TT('lihat_semua', 'Lihat semua');
      if(typeof btnEl.setAttribute === 'function') btnEl.setAttribute('aria-expanded', 'false');
    }
    return;
  }
  let q = String(_biayaBosQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(b => teksCariBiayaBos(b).includes(q)) : all;
  let filteredTotal = filtered.length;
  if(barEl) barEl.hidden = false;
  if(!filteredTotal){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_biaya_cari_kosong', 'Tidak ada catatan biaya yang cocok')) + '</div>';
    if(aksiEl) aksiEl.hidden = true;
    if(metaEl) metaEl.textContent = '0 dari ' + total;
    if(btnEl){
      btnEl.textContent = TT('lihat_semua', 'Lihat semua');
      if(typeof btnEl.setAttribute === 'function') btnEl.setAttribute('aria-expanded', 'false');
    }
    return;
  }
  let perluLipat = filteredTotal > BIAYA_LIPAT_LIMIT;
  let isExp = Boolean(_biayaBosExpanded);
  let tampil = (perluLipat && !isExp) ? filtered.slice(0, BIAYA_LIPAT_LIMIT) : filtered;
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
  if(aksiEl) aksiEl.hidden = !perluLipat;
  if(metaEl){
    metaEl.textContent = (perluLipat && !isExp)
      ? (tampil.length + ' dari ' + filteredTotal)
      : (q ? (filteredTotal + ' dari ' + total) : (total + ' biaya'));
  }
  if(btnEl){
    btnEl.textContent = isExp ? TT('tutup', 'Tutup') : TT('lihat_semua', 'Lihat semua');
    if(typeof btnEl.setAttribute === 'function') btnEl.setAttribute('aria-expanded', isExp ? 'true' : 'false');
  }
}
function cariBiayaBos(val){
  _biayaBosQuery = String(val || '');
  renderBiayaListBos();
}
function toggleLipatBiayaBos(){
  _biayaBosExpanded = !_biayaBosExpanded;
  renderBiayaListBos();
}
function renderLaporanLabaRugiBos(){
  let el = document.getElementById('laporanLabaRugiBody');
  if(!el) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let lr = laporanLabaRugiBos;
  if(!lr || !lr.ok){
    el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
    return;
  }
  let katList = Array.isArray(lr.biaya_per_kategori) ? lr.biaya_per_kategori : [];
  let katHtml = katList.length
    ? katList.map(k => `<div style="display:flex;justify-content:space-between;padding:3px 0 3px 10px;font-size:12.5px"><span>• ${esc(_labelKategoriBiaya(k.kode, k.nama))}</span><span class="mono">${esc(fmt(k.total))}</span></div>`).join('')
    : `<p class="muted" style="margin:2px 0 4px 10px;font-size:12px">${esc(TT('lap_lr_biaya_kosong', 'Tidak ada biaya pada periode ini.'))}</p>`;
  let bersihCls = Number(lr.laba_bersih) < 0 ? 'text-danger' : 'text-success';
  el.innerHTML = `
    <div style="font-size:13px">
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_penjualan', 'Penjualan'))}</span><b class="mono">${esc(fmt(lr.penjualan))}</b></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_modal', 'Modal (Snapshot)'))}</span><span class="mono">-${esc(fmt(lr.modal))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line-soft);font-weight:700"><span>${esc(TT('lap_lr_laba_kotor', 'Laba Kotor'))}</span><b class="mono">${esc(fmt(lr.laba_kotor))}</b></div>
      <div style="margin-top:6px;font-weight:700;font-size:12px" class="muted">${esc(TT('lap_lr_biaya_judul', 'Biaya per Kategori'))}</div>
      ${katHtml}
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>${esc(TT('lap_lr_total_biaya', 'Total Biaya'))}</span><span class="mono text-danger">-${esc(fmt(lr.total_biaya))}</span></div>
      <div style="display:flex;justify-content:space-between;padding:8px 0 2px;border-top:2px solid var(--line-soft);font-size:14.5px"><b>${esc(TT('lap_lr_laba_bersih', 'Laba Bersih'))}</b><b class="mono ${bersihCls}">${esc(fmt(lr.laba_bersih))}</b></div>
      <p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('lap_lr_nota_bahan', 'Beli bahan TIDAK masuk biaya di sini karena modal sudah dihitung dari snapshot saat menu terjual.'))}</p>
    </div>`;
}
function renderLaporanArusKasBos(){
  let el = document.getElementById('laporanArusKasBody');
  if(!el) return;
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
    : `<p class="muted" style="margin:0">${esc(TT('lap_ak_kosong', 'Belum ada akun uang.'))}</p>`;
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
  try{
    let [katRes, bRes, lrRes, akRes] = await Promise.all([
      apiPost('/api/biaya/kategori-list', { kode_warung: KODE }),
      apiPost('/api/biaya/list', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
      apiPost('/api/laporan/laba-rugi', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
      apiPost('/api/laporan/arus-kas', { kode_warung: KODE, dari: range.dari, sampai: range.sampai }),
    ]);
    biayaKategoriBosRows = Array.isArray(katRes && katRes.rows) ? katRes.rows : [];
    biayaBosRows = Array.isArray(bRes && bRes.rows) ? bRes.rows : [];
    biayaSummaryBos = (bRes && bRes.summary) ? bRes.summary : null;
    laporanLabaRugiBos = (lrRes && lrRes.ok) ? lrRes : null;
    laporanArusKasBos = (akRes && akRes.ok) ? akRes : null;
    renderBiayaListBos();
    renderLaporanLabaRugiBos();
    renderLaporanArusKasBos();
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
}
function tutupModalBiaya(){
  let modal = document.getElementById('modalBiayaBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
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
  window.bukaModalBiaya = bukaModalBiaya;
  window.tutupModalBiaya = tutupModalBiaya;
  window.simpanBiayaBos = simpanBiayaBos;
  window.bukaModalKategoriBiaya = bukaModalKategoriBiaya;
  window.tutupModalKategoriBiaya = tutupModalKategoriBiaya;
  window.simpanKategoriBiayaBos = simpanKategoriBiayaBos;
  window.bukaModalBatalBiaya = bukaModalBatalBiaya;
  window.tutupModalBatalBiaya = tutupModalBatalBiaya;
  window.konfirmBatalBiayaBos = konfirmBatalBiayaBos;
}
