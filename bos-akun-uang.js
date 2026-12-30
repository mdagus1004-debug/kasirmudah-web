// Modul Akun Uang & Mutasi (dipisah dari bos.js, dimuat lazy lewat ensureBosAkunUangLoaded)
const MUTASI_LIPAT_LIMIT = 5;
let _mutasiAkunRows = [];
let _mutasiAkunExpanded = 5;
let _mutasiAkunQuery = '';

function _labelJenisMutasi(jenis){
  if(jenis === 'penjualan') return TT('akun_mutasi_jenis_penjualan', 'Penjualan');
  if(jenis === 'pembelian_lunas') return TT('akun_mutasi_jenis_pembelian_lunas', 'Pembelian Lunas');
  if(jenis === 'pembelian_bayar') return TT('akun_mutasi_jenis_pembelian_bayar', 'Bayar Hutang');
  if(jenis === 'transfer') return TT('akun_mutasi_jenis_transfer', 'Transfer');
  if(jenis === 'biaya') return TT('akun_mutasi_jenis_biaya', 'Biaya');
  return String(jenis || '-');
}
function renderAkunUangBos(){
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let sum = akunSummaryBos || {};
  let totEl = document.getElementById('akunTotalSaldo');
  let mskEl = document.getElementById('akunTotalMasuk');
  let klrEl = document.getElementById('akunTotalKeluar');
  if(totEl) totEl.innerText = fmt(sum.total_saldo);
  if(mskEl) mskEl.innerText = fmt(sum.total_pemasukan);
  if(klrEl) klrEl.innerText = fmt(sum.total_pengeluaran);
  let el = document.getElementById('listAkunUangBos');
  if(!el) return;
  if(!akunUangBosRows.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('akun_kosong', 'Belum ada akun uang.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaModalAkunUang()">+ Akun</button></div>';
    return;
  }
  el.innerHTML = akunUangBosRows.map(a => {
    let badges = `<span class="tag" style="font-size:10.5px">${esc(_labelJenisAkun(a.jenis))}</span>`;
    if(a.is_default) badges += ` <span class="tag" style="font-size:10.5px;background:#eef2ff;color:#3730a3">${esc(TT('akun_default_badge', 'Utama'))}</span>`;
    if(!a.aktif) badges += ` <span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('akun_nonaktif_badge', 'Nonaktif'))}</span>`;
    let toggleLbl = a.aktif ? TT('sup_nonaktifkan', 'Nonaktifkan') : TT('sup_aktifkan', 'Aktifkan');
    let nextAktif = a.aktif ? 'false' : 'true';
    return `<div class="list-item" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap${a.aktif ? '' : ';opacity:0.68'}">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <b>${esc(a.nama)}</b> ${badges}
        </div>
        <small class="muted">
          ${esc(TT('akun_saldo_awal_lbl', 'Saldo Awal'))}: ${esc(fmt(a.saldo_awal))} •
          ${esc(TT('akun_pemasukan_lbl', 'Pemasukan'))}: ${esc(fmt(a.total_masuk))} •
          ${esc(TT('akun_pengeluaran_lbl', 'Pengeluaran'))}: ${esc(fmt(a.total_keluar))}
        </small>
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <b class="mono" style="font-size:15px;margin-right:4px">${esc(fmt(a.saldo))}</b>
        <button type="button" class="btn-primary" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaModalMutasiAkun('${esc(a.id)}')">${esc(TT('akun_mutasi_btn', 'Mutasi'))}</button>
        <button type="button" class="btn-ghost" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="bukaModalAkunUang('${esc(a.id)}')">${esc(TT('ubah', 'Ubah'))}</button>
        <button type="button" class="btn-ghost" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="toggleAkunUangBos('${esc(a.id)}', ${nextAktif}, this)">${esc(toggleLbl)}</button>
      </div>
    </div>`;
  }).join('');
}
async function muatAkunUangBos(){
  if(!KODE) return;
  try{
    let r = await apiPost('/api/akun/list', { kode_warung: KODE });
    akunUangBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    akunSummaryBos = (r && r.summary) ? r.summary : null;
    renderAkunUangBos();
  }catch(e){
    let el = document.getElementById('listAkunUangBos');
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaModalAkunUang(akunId){
  let modal = document.getElementById('modalAkunUangBos');
  if(!modal) return;
  let a = akunId ? akunUangBosRows.find(x => x.id === akunId) : null;
  document.getElementById('modalAkunTitle').innerText = a
    ? TT('akun_modal_edit_judul', 'Ubah Akun Uang')
    : TT('akun_modal_tambah_judul', 'Tambah Akun Uang');
  setVal('akunEditId', a ? a.id : '');
  setVal('akunNamaInput', a ? a.nama : '');
  let jenisEl = document.getElementById('akunJenisSelect');
  if(jenisEl){
    jenisEl.value = a ? a.jenis : 'bank';
    jenisEl.disabled = !!a;
  }
  setVal('akunSaldoAwalInput', a ? String(a.saldo_awal || 0) : '');
  let defEl = document.getElementById('akunDefaultCheck');
  if(defEl) defEl.checked = a ? !!a.is_default : false;
  setVal('akunCatatanInput', a ? (a.catatan || '') : '');
  document.getElementById('akunModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'akun', akunId: a ? a.id : '' } });
}
function tutupModalAkunUang(){
  let modal = document.getElementById('modalAkunUangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanAkunUangBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanAkun');
  let errEl = document.getElementById('akunModalErr');
  let id = document.getElementById('akunEditId').value.trim();
  let nama = document.getElementById('akunNamaInput').value.trim();
  let jenis = document.getElementById('akunJenisSelect').value || 'kas';
  let saldoAwalRaw = document.getElementById('akunSaldoAwalInput').value;
  let isDefault = !!document.getElementById('akunDefaultCheck').checked;
  let catatan = document.getElementById('akunCatatanInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('akun_nama_wajib', 'Nama akun wajib diisi.'); return; }
  let saldoAwal = String(saldoAwalRaw).trim() === '' ? 0 : Number(saldoAwalRaw);
  if(!Number.isFinite(saldoAwal)){ if(errEl) errEl.innerText = TT('gagal', 'Gagal'); return; }
  let payload = { kode_warung: KODE, nama, jenis, saldo_awal: saldoAwal, is_default: isDefault, catatan };
  if(id) payload.id = id;
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/akun/save', payload);
    tutupModalAkunUang();
    await muatAkunUangBos();
    tampilFeedbackBos('success', TT('akun_simpan_ok', 'Akun uang disimpan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function toggleAkunUangBos(akunId, nextAktif, btnEl){
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/akun/toggle', { kode_warung: KODE, id: akunId, aktif: !!nextAktif });
    await muatAkunUangBos();
    tampilFeedbackBos('success', TT('akun_status_ok', 'Status akun diperbarui.'));
  }catch(e){
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function bukaModalTransferAkun(){
  let modal = document.getElementById('modalTransferAkunBos');
  if(!modal) return;
  if(!akunUangBosRows.length) await muatAkunUangBos();
  let active = akunUangBosRows.filter(a => a.aktif);
  let dariEl = document.getElementById('trfDariSelect');
  let keEl = document.getElementById('trfKeSelect');
  let html = _buildAkunSelectHtml('', false);
  if(dariEl) dariEl.innerHTML = html;
  if(keEl){
    keEl.innerHTML = html;
    if(active.length > 1) keEl.value = active[1].id;
  }
  let tglEl = document.getElementById('trfTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  setVal('trfJumlahInput', '');
  setVal('trfCatatanInput', '');
  document.getElementById('trfModalErr').innerText = '';
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalTransferAkun(){
  let modal = document.getElementById('modalTransferAkunBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanTransferAkunBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanTransfer');
  let errEl = document.getElementById('trfModalErr');
  let dari = document.getElementById('trfDariSelect').value;
  let ke = document.getElementById('trfKeSelect').value;
  let tanggal = document.getElementById('trfTanggalInput').value;
  let jumlahRaw = document.getElementById('trfJumlahInput').value;
  let catatan = document.getElementById('trfCatatanInput').value.trim();
  let jumlah = Number(jumlahRaw);
  if(!dari || !ke || dari === ke){
    if(errEl) errEl.innerText = TT('akun_trf_err_sama', 'Akun asal dan tujuan tidak boleh sama.');
    return;
  }
  if(String(jumlahRaw).trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('akun_trf_err_jumlah', 'Jumlah transfer harus lebih dari 0.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/akun/transfer', { kode_warung: KODE, dari_akun_id: dari, ke_akun_id: ke, tanggal, jumlah, catatan });
    tutupModalTransferAkun();
    await muatAkunUangBos();
    if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){});
    tampilFeedbackBos('success', TT('akun_trf_ok', 'Transfer antar akun dicatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalMutasiAkun(akunId){
  let modal = document.getElementById('modalMutasiAkunBos');
  if(!modal) return;
  let a = akunUangBosRows.find(x => x.id === akunId);
  setVal('mutAkunId', akunId);
  document.getElementById('modalMutasiTitle').innerText = (a ? a.nama + ' — ' : '') + TT('akun_mutasi_judul', 'Daftar Mutasi Akun');
  setVal('filterMutDari', '');
  setVal('filterMutSampai', '');
  setVal('filterMutJenis', '');
  document.getElementById('mutSummaryBar').innerHTML = '';
  document.getElementById('listMutasiAkunBos').innerHTML = '<p class="muted" style="margin:0">' + esc(TT('memuat', 'Memuat...')) + '</p>';
  modal.style.display = 'flex';
  modal.classList.add('open');
  muatMutasiAkunBos();
}
function tutupModalMutasiAkun(){
  let modal = document.getElementById('modalMutasiAkunBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
function bukaBoxBatalTransfer(grupId){
  let box = document.getElementById('trfBatalBox_' + grupId);
  if(!box) return;
  box.style.display = (box.style.display === 'flex') ? 'none' : 'flex';
}
async function batalTransferAkunBos(grupId, btnEl){
  let inp = document.getElementById('trfBatalAlasan_' + grupId);
  let errEl = document.getElementById('trfBatalErr_' + grupId);
  let alasan = inp ? inp.value.trim() : '';
  if(!alasan){
    if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.');
    return;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/akun/transfer-batal', { kode_warung: KODE, transfer_grup_id: grupId, alasan });
    await Promise.all([muatAkunUangBos(), muatMutasiAkunBos()]);
    if(typeof muatKeuanganBos === 'function') muatKeuanganBos().catch(function(){});
    tampilFeedbackBos('success', TT('akun_trf_batal_ok', 'Transfer dibatalkan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function muatMutasiAkunBos(){
  let akunId = (document.getElementById('mutAkunId') || {}).value || '';
  if(!KODE || !akunId) return;
  let dari = (document.getElementById('filterMutDari') || {}).value || '';
  let sampai = (document.getElementById('filterMutSampai') || {}).value || '';
  let jenis = (document.getElementById('filterMutJenis') || {}).value || '';
  let sumEl = document.getElementById('mutSummaryBar');
  let listEl = document.getElementById('listMutasiAkunBos');
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  try{
    let r = await apiPost('/api/akun/mutasi', { kode_warung: KODE, akun_id: akunId, dari, sampai, jenis });
    let s = (r && r.summary) ? r.summary : {};
    if(sumEl){
      sumEl.innerHTML = `<span>${esc(TT('akun_mutasi_saldo_awal', 'Saldo Awal'))}: <b class="mono">${esc(fmt(s.saldo_sebelum))}</b></span>`
        + `<span>${esc(TT('akun_pemasukan_lbl', 'Pemasukan'))}: <b class="mono text-success">${esc(fmt(s.total_masuk))}</b></span>`
        + `<span>${esc(TT('akun_pengeluaran_lbl', 'Pengeluaran'))}: <b class="mono text-danger">${esc(fmt(s.total_keluar))}</b></span>`
        + `<span>${esc(TT('akun_mutasi_saldo_berjalan', 'Saldo'))}: <b class="mono">${esc(fmt(s.saldo_akhir))}</b></span>`;
    }
    let rows = Array.isArray(r && r.rows) ? r.rows : [];
    _mutasiAkunRows = rows;
    renderMutasiAkunBos();
  }catch(e){
    if(listEl) listEl.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function teksCariMutasiAkunBos(m){
  let isBatal = m && m.status === 'batal';
  let isMasuk = m && m.arah === 'masuk';
  return [
    m && _labelJenisMutasi(m.jenis),
    m && m.jenis,
    isMasuk ? TT('akun_mutasi_masuk', 'Masuk') : TT('akun_mutasi_keluar', 'Keluar'),
    isBatal ? TT('akun_mutasi_batal_badge', 'Batal') : '',
    m && m.tanggal,
    m && m.keterangan,
    m && m.alasan_batal,
  ].map(v => String(v || '')).join(' ').toLowerCase();
}
function renderMutasiAkunBos(){
  let listEl = document.getElementById('listMutasiAkunBos');
  if(!listEl) return;
  let barEl = document.getElementById('barCariMutasiAkun');
  let aksiEl = document.getElementById('aksiLipatMutasiAkun');
  let metaEl = document.getElementById('metaMutasiAkun');
  let btnEl = document.getElementById('btnToggleMutasiAkun');
  let closeBtnEl = document.getElementById('btnTutupMutasiAkun');
  let lipat = KMRiwayatLipat;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let all = Array.isArray(_mutasiAkunRows) ? _mutasiAkunRows : [];
  let total = all.length;
  let st = lipat.hitung(total, 0, _mutasiAkunExpanded, TT);
  if(!total){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('akun_mutasi_kosong', 'Belum ada mutasi pada akun ini.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let q = String(_mutasiAkunQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(m => teksCariMutasiAkunBos(m).includes(q)) : all;
  let filteredTotal = filtered.length;
  st = lipat.hitung(total, filteredTotal, _mutasiAkunExpanded, TT);
  if(!filteredTotal){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_mutasi_cari_kosong', 'Tidak ada mutasi yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  listEl.innerHTML = tampil.map(m => {
    let isBatal = m.status === 'batal';
    let isMasuk = m.arah === 'masuk';
    let sign = isMasuk ? '+' : '-';
    let amtCls = isBatal ? 'muted' : (isMasuk ? 'text-success' : 'text-danger');
    let batalBadge = isBatal ? ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('akun_mutasi_batal_badge', 'Batal'))}</span>` : '';
    let trfBtn = (!isBatal && m.jenis === 'transfer' && m.transfer_grup_id)
      ? `<button type="button" class="btn-ghost bos-btn-26" style="padding:2px 8px;font-size:11.5px;margin-top:4px" onclick="bukaBoxBatalTransfer('${esc(m.transfer_grup_id)}')">${esc(TT('akun_trf_batal_btn', 'Batal Transfer'))}</button>
         <div id="trfBatalBox_${esc(m.transfer_grup_id)}" style="display:none;margin-top:6px;gap:6px;flex-wrap:wrap;align-items:center">
           <input id="trfBatalAlasan_${esc(m.transfer_grup_id)}" placeholder="${esc(TT('pmb_batal_alasan_ph', 'Tulis alasan pembatalan'))}" style="flex:1;min-width:140px;font-size:12px">
           <button type="button" class="btn-primary bos-btn-28" style="padding:3px 10px;font-size:11.5px" onclick="batalTransferAkunBos('${esc(m.transfer_grup_id)}', this)">${esc(TT('akun_trf_batal_btn', 'Batal Transfer'))}</button>
           <small id="trfBatalErr_${esc(m.transfer_grup_id)}" class="text-danger" style="width:100%"></small>
         </div>`
      : '';
    return `<div class="list-item riwayat-lipat-item" style="display:block${isBatal ? ';opacity:0.65' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b style="font-size:13px">${esc(_labelJenisMutasi(m.jenis))}</b>
            <span class="tag" style="font-size:10px">${esc(isMasuk ? TT('akun_mutasi_masuk', 'Masuk') : TT('akun_mutasi_keluar', 'Keluar'))}</span>
            ${batalBadge}
          </div>
          <small class="muted">${esc(m.tanggal || '')}${m.keterangan ? ' • ' + esc(m.keterangan) : ''}${isBatal && m.alasan_batal ? ' • ' + esc(m.alasan_batal) : ''}</small>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <b class="mono ${amtCls}" style="${isBatal ? 'text-decoration:line-through' : ''}">${sign}${esc(fmt(m.jumlah))}</b><br>
          <small class="muted mono">${esc(TT('akun_mutasi_saldo_berjalan', 'Saldo'))}: ${esc(fmt(m.saldo_berjalan))}</small>
        </div>
      </div>
      ${trfBtn}
    </div>`;
  }).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariMutasiAkunBos(val){
  let next = String(val || '');
  if(next.trim().toLowerCase() !== String(_mutasiAkunQuery || '').trim().toLowerCase()){
    _mutasiAkunExpanded = KMRiwayatLipat.tutup();
  }
  _mutasiAkunQuery = next;
  renderMutasiAkunBos();
}
function toggleLipatMutasiAkunBos(){
  _mutasiAkunExpanded = KMRiwayatLipat.lanjut(_mutasiAkunExpanded);
  renderMutasiAkunBos();
}
function tutupLipatMutasiAkunBos(){
  _mutasiAkunExpanded = KMRiwayatLipat.tutup();
  renderMutasiAkunBos();
}

if(typeof window !== 'undefined'){
  window.muatAkunUangBos = muatAkunUangBos;
  window.bukaModalAkunUang = bukaModalAkunUang;
  window.tutupModalAkunUang = tutupModalAkunUang;
  window.simpanAkunUangBos = simpanAkunUangBos;
  window.toggleAkunUangBos = toggleAkunUangBos;
  window.bukaModalTransferAkun = bukaModalTransferAkun;
  window.tutupModalTransferAkun = tutupModalTransferAkun;
  window.simpanTransferAkunBos = simpanTransferAkunBos;
  window.bukaModalMutasiAkun = bukaModalMutasiAkun;
  window.tutupModalMutasiAkun = tutupModalMutasiAkun;
  window.muatMutasiAkunBos = muatMutasiAkunBos;
  window.renderMutasiAkunBos = renderMutasiAkunBos;
  window.cariMutasiAkunBos = cariMutasiAkunBos;
  window.toggleLipatMutasiAkunBos = toggleLipatMutasiAkunBos;
  window.tutupLipatMutasiAkunBos = tutupLipatMutasiAkunBos;
  window.bukaBoxBatalTransfer = bukaBoxBatalTransfer;
  window.batalTransferAkunBos = batalTransferAkunBos;
}
