// bos-supplier.js - Supplier, Pembelian Bahan, & Hutang Supplier (dipisah dari bos.js pada Paket CORE-4)
// ---------- SUPPLIER & PEMBELIAN BAHAN (Paket 4 Nomor 6 Tahap 1) ----------
var supplierBosRows = [];
var pembelianBosRows = [];
var hutangSummaryBos = null;
var hutangSuppliersBos = [];
var _pmbBarisDraft = [];
const PEMBELIAN_LIPAT_LIMIT = 5;
var _pembelianBosExpanded = 5;
var _pembelianBosQuery = '';

function _labelMetodeBayar(m){
  let key = String(m || '').toLowerCase();
  if(key === 'transfer') return TT('pmb_metode_transfer', 'Transfer');
  if(key === 'qr') return TT('pmb_metode_qr', 'QR');
  return TT('pmb_metode_tunai', 'Tunai');
}
function _labelStatusBayar(s){
  let key = String(s || '').toLowerCase();
  if(key === 'hutang') return TT('pmb_status_bayar_hutang', 'Hutang');
  if(key === 'sebagian') return TT('pmb_status_bayar_sebagian', 'Sebagian');
  return TT('pmb_status_bayar_lunas', 'Lunas');
}
function _findNotaById(notaId){
  let found = pembelianBosRows.find(x => x.id === notaId);
  if(found) return found;
  for(let g of hutangSuppliersBos){
    if(Array.isArray(g.notas)){
      let nf = g.notas.find(x => x.id === notaId);
      if(nf) return nf;
    }
  }
  return null;
}

function renderFilterSupplierPembelian(){
  let sel = document.getElementById('filterPmbSupplier');
  if(!sel) return;
  let cur = sel.value || '';
  let opts = '<option value="">' + esc(TT('pmb_semua_supplier', 'Semua Supplier')) + '</option>';
  supplierBosRows.forEach(s => {
    let suffix = s.aktif ? '' : ' (' + TT('sup_nonaktif', 'Nonaktif') + ')';
    opts += `<option value="${esc(s.id)}">${esc(s.nama + suffix)}</option>`;
  });
  sel.innerHTML = opts;
  if(cur) sel.value = cur;
}
function renderSupplierBos(){
  let el = document.getElementById('listSupplierBos');
  if(!el) return;
  renderFilterSupplierPembelian();
  if(!supplierBosRows.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('sup_kosong', 'Belum ada supplier. Tambah dengan tombol + Supplier.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaModalSupplier()">+ Supplier</button></div>';
    return;
  }
  el.innerHTML = supplierBosRows.map(s => {
    let badge = s.aktif
      ? `<span class="tag siap" style="font-size:10.5px">${esc(TT('sup_aktif', 'Aktif'))}</span>`
      : `<span class="tag" style="font-size:10.5px">${esc(TT('sup_nonaktif', 'Nonaktif'))}</span>`;
    let infoParts = [];
    if(s.hp) infoParts.push(esc(s.hp));
    if(s.alamat) infoParts.push(esc(s.alamat));
    if(s.catatan) infoParts.push(esc(s.catatan));
    let toggleLabel = s.aktif ? TT('sup_nonaktifkan_btn', 'Nonaktifkan') : TT('sup_aktifkan_btn', 'Aktifkan');
    let toggleCls = s.aktif ? 'btn-danger' : 'btn-primary';
    return `<div class="list-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <b>${esc(s.nama)}</b> ${badge}
        </div>
        ${infoParts.length ? `<small class="muted">${infoParts.join(' • ')}</small>` : ''}
      </div>
      <div class="row" style="gap:6px;flex-shrink:0">
        <button type="button" class="btn-ghost" style="min-height:34px;padding:4px 10px;font-size:12px" onclick="bukaModalSupplier('${esc(s.id)}')">${esc(TT('edit', 'Edit'))}</button>
        <button type="button" class="${toggleCls}" style="min-height:34px;padding:4px 10px;font-size:12px" onclick="toggleSupplierBos('${esc(s.id)}', ${s.aktif ? 0 : 1}, this)">${esc(toggleLabel)}</button>
      </div>
    </div>`;
  }).join('');
}
async function muatSupplierBos(){
  if(!KODE) return;
  let el = document.getElementById('listSupplierBos');
  if(!supplierBosRows.length && el) el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  try{
    let r = await apiPost('/api/supplier/list', { kode_warung: KODE, include_nonaktif: true });
    supplierBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    renderSupplierBos();
  }catch(e){
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaModalSupplier(supplierId){
  let modal = document.getElementById('modalSupplierBos');
  if(!modal) return;
  let s = supplierId ? supplierBosRows.find(x => x.id === supplierId) : null;
  setVal('supEditId', s ? s.id : '');
  setVal('supNamaInput', s ? s.nama : '');
  setVal('supHpInput', s ? s.hp : '');
  setVal('supAlamatInput', s ? s.alamat : '');
  setVal('supCatatanInput', s ? s.catatan : '');
  document.getElementById('supModalErr').innerText = '';
  let titleEl = document.getElementById('modalSupplierTitle');
  if(titleEl) titleEl.innerText = s ? TT('sup_edit_judul', 'Ubah Supplier') : TT('sup_tambah_judul', 'Tambah Supplier');
  modal.style.display = 'flex';
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'supplier', supplierId: s ? s.id : '' } });
}
function tutupModalSupplier(){
  let modal = document.getElementById('modalSupplierBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanSupplierBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanSupplier');
  let errEl = document.getElementById('supModalErr');
  let id = document.getElementById('supEditId').value.trim();
  let nama = document.getElementById('supNamaInput').value.trim();
  let hp = document.getElementById('supHpInput').value.trim();
  let alamat = document.getElementById('supAlamatInput').value.trim();
  let catatan = document.getElementById('supCatatanInput').value.trim();
  if(!nama){ if(errEl) errEl.innerText = TT('sup_nama_wajib', 'Nama supplier wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/supplier/save', { kode_warung: KODE, supplier_id: id, nama, hp, alamat, catatan });
    tutupModalSupplier();
    await muatSupplierBos();
    tampilFeedbackBos('success', TT('sup_simpan_ok', 'Data supplier disimpan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function toggleSupplierBos(supplierId, nextAktif, btnEl){
  let konfirmMsg = nextAktif ? TT('sup_konfirm_aktifkan', 'Aktifkan kembali supplier ini?') : TT('sup_konfirm_nonaktif', 'Nyahaktifkan supplier ini?');
  if(!confirm(konfirmMsg)) return;
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/supplier/toggle', { kode_warung: KODE, supplier_id: supplierId, aktif: nextAktif });
    await muatSupplierBos();
    tampilFeedbackBos('success', TT('sup_status_ok', 'Status supplier diperbarui.'));
  }catch(e){
    tanganiErrorBos(e, '', btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}

function teksCariPembelianBos(n){
  let isBatal = n && n.status === 'batal';
  let parts = [
    n && n.nomor,
    n && n.id,
    n && n.supplier_nama,
    n && n.tanggal,
    n && n.catatan,
    n && n.alasan_batal,
    isBatal ? TT('pmb_status_batal', 'Batal') : TT('pmb_status_aktif', 'Aktif'),
    _labelStatusBayar(n && n.status_bayar),
    n && n.lewat_jatuh_tempo ? TT('htg_lewat_badge', 'Lewat Jatuh Tempo') : '',
  ];
  if(Array.isArray(n && n.items)){
    n.items.forEach(it => { if(it && it.bahan_nama) parts.push(it.bahan_nama); });
  }
  if(Array.isArray(n && n.pembayaran)){
    n.pembayaran.forEach(b => {
      if(!b) return;
      parts.push(b.tanggal, _labelMetodeBayar(b.metode), b.metode, b.catatan, b.alasan_batal);
    });
  }
  return parts.map(v => String(v || '')).join(' ').toLowerCase();
}
function renderPembelianBos(){
  let el = document.getElementById('listPembelianBos');
  if(!el) return;
  let barEl = document.getElementById('barCariPembelianBos');
  let aksiEl = document.getElementById('aksiLipatPembelianBos');
  let metaEl = document.getElementById('metaPembelianBos');
  let btnEl = document.getElementById('btnTogglePembelianBos');
  let closeBtnEl = document.getElementById('btnTutupPembelianBos');
  let lipat = KMRiwayatLipat;
  let all = Array.isArray(pembelianBosRows) ? pembelianBosRows : [];
  let total = all.length;
  let st = lipat.hitung(total, 0, _pembelianBosExpanded, TT);
  if(!total){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('pmb_kosong', 'Belum ada nota pembelian.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaModalPembelian()">+ Catat Pembelian</button></div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let q = String(_pembelianBosQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(n => teksCariPembelianBos(n).includes(q)) : all;
  let filteredTotal = filtered.length;
  st = lipat.hitung(total, filteredTotal, _pembelianBosExpanded, TT);
  if(!filteredTotal){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_pmb_cari_kosong', 'Tidak ada nota pembelian yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  el.innerHTML = tampil.map(n => {
    let isBatal = n.status === 'batal';
    let badge = isBatal
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('pmb_status_batal', 'Batal'))}</span>`
      : `<span class="tag siap" style="font-size:10.5px">${esc(TT('pmb_status_aktif', 'Aktif'))}</span>`;
    let stBayar = n.status_bayar || 'lunas';
    let bayarCls = stBayar === 'lunas' ? 'siap' : (n.lewat_jatuh_tempo ? 'status-badge-err' : '');
    let bayarBadge = isBatal ? '' : `<span class="tag ${bayarCls}" style="font-size:10.5px">${esc(_labelStatusBayar(stBayar))}</span>`;
    let dueBadge = (!isBatal && n.lewat_jatuh_tempo)
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
      : ((!isBatal && n.jatuh_tempo_minggu_ini) ? `<span class="tag" style="font-size:10.5px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
    let itemsHtml = (Array.isArray(n.items) ? n.items : []).map(it => {
      let satLbl = labelSatuanLayar(it.satuan || '');
      let sub = typeof FM === 'function' ? FM(it.subtotal) : it.subtotal;
      let hrg = typeof FM === 'function' ? FM(it.harga_satuan) : it.harga_satuan;
      return `<li>${esc(it.bahan_nama)}: ${esc(formatAngkaStok(it.qty))} ${esc(satLbl)} × ${esc(hrg)} = <b>${esc(sub)}</b></li>`;
    }).join('');
    let totalTxt = typeof FM === 'function' ? FM(n.total) : n.total;
    let dibayarTxt = typeof FM === 'function' ? FM(n.dibayar || 0) : (n.dibayar || 0);
    let sisaTxt = typeof FM === 'function' ? FM(n.sisa || 0) : (n.sisa || 0);
    let showPayMeta = !isBatal && (n.cara_bayar !== 'lunas' || (Number(n.sisa_sen) || 0) > 0 || (Number(n.jumlah_bayar_aktif) || 0) > 0);
    let payMetaHtml = showPayMeta
      ? `<div style="margin-top:4px;font-size:12px;display:flex;gap:10px;flex-wrap:wrap">
          <span>${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: <b class="mono">${esc(dibayarTxt)}</b></span>
          <span class="${(Number(n.sisa_sen) || 0) > 0 ? (n.lewat_jatuh_tempo ? 'text-danger' : '') : 'text-success'}">${esc(TT('pmb_sisa_lbl', 'Sisa'))}: <b class="mono">${esc(sisaTxt)}</b></span>
          ${n.jatuh_tempo ? `<span class="${n.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">${esc(TT('pmb_jatuh_tempo_lbl', 'Tanggal Jatuh Tempo'))}: <b class="mono">${esc(n.jatuh_tempo)}</b></span>` : ''}
        </div>`
      : '';
    let bayarList = Array.isArray(n.pembayaran) ? n.pembayaran : [];
    let riwayatHtml = bayarList.length
      ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--line-soft);font-size:12px">
          <small class="muted" style="font-weight:700">${esc(TT('pmb_riwayat_bayar_lbl', 'Riwayat Pembayaran'))}</small>
          <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px">${bayarList.map(b => {
            let bBatal = b.status === 'batal';
            let jTxt = typeof FM === 'function' ? FM(b.jumlah) : b.jumlah;
            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;${bBatal ? 'opacity:0.65;text-decoration:line-through;' : ''}">
              <span>${esc(b.tanggal || '')} • ${esc(_labelMetodeBayar(b.metode))} • <b class="mono">${esc(jTxt)}</b>${b.catatan ? ' • ' + esc(b.catatan) : ''}${bBatal ? ' (' + esc(TT('pmb_bayar_status_batal', 'Dibatalkan')) + (b.alasan_batal ? ': ' + esc(b.alasan_batal) : '') + ')' : ''}</span>
              ${bBatal ? '' : `<button type="button" class="btn-ghost bos-btn-28" style="padding:2px 8px;font-size:11px" onclick="bukaModalBatalBayar('${esc(b.id)}', '${esc(n.id)}')">${esc(TT('pmb_bayar_batal_btn', 'Batal Bayar'))}</button>`}
            </div>`;
          }).join('')}</div>
        </div>`
      : '';
    let batalHtml = isBatal
      ? `<small class="text-danger" style="display:block;margin-top:4px">${esc(TT('pmb_batal_alasan_lbl', 'Alasan Pembatalan'))}: ${esc(n.alasan_batal || '-')}${n.dibatalkan_oleh ? ' • ' + esc(TT('stok_oleh_label', 'Oleh')) + ': ' + esc(n.dibatalkan_oleh) : ''}</small>`
      : '';
    let hasActivePay = (Number(n.jumlah_bayar_aktif) || 0) > 0;
    let btnBayar = (!isBatal && (Number(n.sisa_sen) || 0) > 0)
      ? `<button type="button" class="btn-primary bos-btn-32" style="padding:4px 10px;font-size:12px" onclick="bukaModalBayarHutang('${esc(n.id)}')">${esc(TT('htg_bayar_btn', 'Bayar'))}</button>`
      : '';
    let btnBatal = isBatal ? '' : (hasActivePay
      ? `<button type="button" class="btn-danger bos-btn-32" disabled title="${esc(TT('pmb_err_batal_ada_bayar', 'Batalkan semua pembayaran dulu sebelum membatalkan nota ini.'))}" style="padding:4px 10px;font-size:12px;opacity:0.5;cursor:not-allowed">${esc(TT('pmb_batal_btn', 'Batalkan'))}</button>`
      : `<button type="button" class="btn-danger bos-btn-32" style="padding:4px 10px;font-size:12px" onclick="bukaModalBatalPembelian('${esc(n.id)}')">${esc(TT('pmb_batal_btn', 'Batalkan'))}</button>`);
    let borderStyle = (!isBatal && n.lewat_jatuh_tempo) ? 'border-left:3px solid var(--danger, #dc2626);' : '';
    return `<div class="list-item riwayat-lipat-item" style="display:block;${borderStyle}${isBatal ? 'opacity:0.75;' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b class="mono">${esc(n.nomor || n.id)}</b> ${badge} ${bayarBadge} ${dueBadge}
          </div>
          <small class="muted">${esc(n.tanggal || '')} • ${esc(n.supplier_nama || '-')}${n.catatan ? ' • ' + esc(n.catatan) : ''}</small>
          ${payMetaHtml}
        </div>
        <div style="text-align:right;flex-shrink:0">
          <b class="mono">${esc(totalTxt)}</b>
          <div class="row" style="gap:6px;justify-content:flex-end;margin-top:4px">${btnBayar}${btnBatal}</div>
        </div>
      </div>
      ${itemsHtml ? `<ul style="margin:6px 0 0;padding-left:18px;font-size:12.5px">${itemsHtml}</ul>` : ''}
      ${(!isBatal && hasActivePay) ? `<small class="muted" style="display:block;margin-top:4px">${esc(TT('pmb_err_batal_ada_bayar', 'Batalkan semua pembayaran dulu sebelum membatalkan nota ini.'))}</small>` : ''}
      ${riwayatHtml}
      ${batalHtml}
    </div>`;
  }).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariPembelianBos(val){
  let next = String(val || '');
  if(next.trim().toLowerCase() !== String(_pembelianBosQuery || '').trim().toLowerCase()){
    _pembelianBosExpanded = KMRiwayatLipat.tutup();
  }
  _pembelianBosQuery = next;
  renderPembelianBos();
}
function toggleLipatPembelianBos(){
  _pembelianBosExpanded = KMRiwayatLipat.lanjut(_pembelianBosExpanded);
  renderPembelianBos();
}
function tutupLipatPembelianBos(){
  _pembelianBosExpanded = KMRiwayatLipat.tutup();
  renderPembelianBos();
}
async function muatPembelianBos(){
  if(!KODE) return;
  let el = document.getElementById('listPembelianBos');
  if(!pembelianBosRows.length && el) el.innerHTML = '<p class="muted" style="margin:0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  let supId = (document.getElementById('filterPmbSupplier') || {}).value || '';
  let statusBayar = (document.getElementById('filterPmbStatusBayar') || {}).value || '';
  let dari = (document.getElementById('filterPmbDari') || {}).value || '';
  let sampai = (document.getElementById('filterPmbSampai') || {}).value || '';
  try{
    let r = await apiPost('/api/pembelian/list', { kode_warung: KODE, supplier_id: supId, status_bayar: statusBayar, dari, sampai, batas: 50 });
    pembelianBosRows = Array.isArray(r && r.rows) ? r.rows : [];
    renderPembelianBos();
  }catch(e){
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function _buildBahanOptionHtml(selectedId){
  let opts = '<option value="">' + esc(TT('pmb_pilih_bahan', '-- Pilih bahan --')) + '</option>';
  stokBahanRows.forEach(b => {
    let satLbl = labelSatuanLayar(b.satuan || '');
    let sel = (b.id === selectedId) ? ' selected' : '';
    opts += `<option value="${esc(b.id)}"${sel}>${esc(b.nama)} (${esc(satLbl)})</option>`;
  });
  opts += `<option value="__new__"${selectedId === '__new__' ? ' selected' : ''}>${esc(TT('pmb_bahan_baru_opt', '+ Buat bahan baru'))}</option>`;
  return opts;
}
function _hitungTotalDraftPembelian(){
  let total = 0;
  _pmbBarisDraft.forEach((row, idx) => {
    let q = Number(row.qty);
    let h = toAngka(row.harga_satuan);
    let sub = (Number.isFinite(q) && q > 0 && Number.isFinite(h) && h >= 0) ? (q * h) : 0;
    total += sub;
    let subEl = document.getElementById('pmbSub_' + idx);
    if(subEl) subEl.innerText = typeof FM === 'function' ? FM(sub) : sub.toFixed(2);
  });
  let totEl = document.getElementById('pmbTotalPreview');
  if(totEl) totEl.innerText = typeof FM === 'function' ? FM(total) : total.toFixed(2);
}
function onUbahSupplierPembelian(){
  let sel = document.getElementById('pmbSupplierSelect');
  let wrap = document.getElementById('pmbSupBaruWrap');
  if(wrap) wrap.classList.toggle('hidden', !sel || sel.value !== '__new__');
}
function renderBarisPembelian(){
  let wrap = document.getElementById('pmbItemsWrap');
  if(!wrap) return;
  wrap.innerHTML = _pmbBarisDraft.map((row, idx) => {
    let isNew = row.bahan_id === '__new__';
    let newFieldsHtml = isNew ? `<div class="pmb-new-grid">
        <div class="menu-field">
          <label>${esc(TT('nama_bahan', 'Nama Bahan'))}</label>
          <input type="text" class="pmb-nama-baru" value="${esc(row.nama_baru || '')}" oninput="onUbahBarisPembelian(${idx}, 'nama_baru', this.value)" placeholder="${esc(TT('nama_bahan_ph', 'Contoh: Ayam, Beras'))}">
        </div>
        <div class="menu-field">
          <label>${esc(TT('satuan_bahan', 'Satuan'))}</label>
          <input type="text" list="resepSatuanSuggest" value="${esc(row.satuan_baru || '')}" oninput="onUbahBarisPembelian(${idx}, 'satuan_baru', this.value)" placeholder="kg / g / L / ml / pcs">
        </div>
      </div>` : '';
    let ambHtml = (isNew || row.bahan_id) ? `<div class="menu-field pmb-col-amb">
          <label>${esc(TT('ambang_menipis_lbl', 'Batas menipis (opsional)'))}</label>
          <input type="number" step="any" min="0" value="${esc(row.ambang_menipis !== undefined && row.ambang_menipis !== null ? row.ambang_menipis : '')}" oninput="onUbahBarisPembelian(${idx}, 'ambang_menipis', this.value)" placeholder="${esc(TT('ambang_menipis_ph', 'Kosong = tanpa peringatan'))}">
        </div>` : '';
    return `<div class="pmb-row" data-pmb-idx="${idx}">
      <div class="pmb-head-row">
        <select class="pmb-sel-bahan" onchange="onUbahBarisPembelian(${idx}, 'bahan_id', this.value)">${_buildBahanOptionHtml(row.bahan_id)}</select>
        ${_pmbBarisDraft.length > 1 ? `<button type="button" class="btn-danger resep-del-btn" onclick="hapusBarisPembelian(${idx})">×</button>` : ''}
      </div>
      ${newFieldsHtml}
      <div class="pmb-fields-grid">
        <div class="menu-field">
          <label>${esc(TT('pmb_qty_lbl', 'Qty'))}</label>
          <input type="number" step="any" min="0" value="${esc(row.qty)}" oninput="onUbahBarisPembelian(${idx}, 'qty', this.value)" placeholder="0">
        </div>
        <div class="menu-field">
          <label>${esc(TT('pmb_harga_lbl', 'Harga / satuan'))}</label>
          <input type="text" inputmode="decimal" value="${esc(row.harga_satuan)}" oninput="onUbahBarisPembelian(${idx}, 'harga_satuan', this.value)" placeholder="0">
        </div>
        ${ambHtml}
      </div>
      <div class="pmb-subtotal-line">
        <span class="muted">${esc(TT('pmb_subtotal_lbl', 'Subtotal'))}:</span>
        <b id="pmbSub_${idx}" class="mono">0</b>
      </div>
    </div>`;
  }).join('');
  _hitungTotalDraftPembelian();
}
function tambahBarisPembelian(){
  let newIdx = _pmbBarisDraft.length;
  _pmbBarisDraft.push({ bahan_id: stokBahanRows.length ? '' : '__new__', qty: '', harga_satuan: '', nama_baru: '', satuan_baru: '', ambang_menipis: '', _ambTouched: false });
  renderBarisPembelian();
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('.pmb-row[data-pmb-idx="' + newIdx + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let target = rowEl.querySelector ? (rowEl.querySelector('.pmb-nama-baru') || rowEl.querySelector('.pmb-sel-bahan')) : null;
    if(target && typeof target.focus === 'function'){
      try { target.focus({ preventScroll: true }); } catch(_) { target.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}
function hapusBarisPembelian(idx){
  _pmbBarisDraft.splice(idx, 1);
  if(!_pmbBarisDraft.length) _pmbBarisDraft.push({ bahan_id: stokBahanRows.length ? '' : '__new__', qty: '', harga_satuan: '', nama_baru: '', satuan_baru: '', ambang_menipis: '', _ambTouched: false });
  renderBarisPembelian();
}
function onUbahBarisPembelian(idx, field, val){
  if(!_pmbBarisDraft[idx]) return;
  _pmbBarisDraft[idx][field] = val;
  if(field === 'ambang_menipis'){
    _pmbBarisDraft[idx]._ambTouched = true;
  }
  if(field === 'bahan_id'){
    if(val && val !== '__new__'){
      let b = stokBahanRows.find(x => x.id === val);
      if(b){
        if(b.harga_beli !== null && b.harga_beli !== undefined && _pmbBarisDraft[idx].harga_satuan === ''){
          _pmbBarisDraft[idx].harga_satuan = String(b.harga_beli);
        }
        _pmbBarisDraft[idx].ambang_menipis = (b.ambang_menipis !== null && b.ambang_menipis !== undefined && Number(b.ambang_menipis) > 0) ? String(b.ambang_menipis) : '';
        _pmbBarisDraft[idx]._ambTouched = false;
      }
    }else{
      _pmbBarisDraft[idx].ambang_menipis = '';
      _pmbBarisDraft[idx]._ambTouched = false;
    }
    renderBarisPembelian();
    return;
  }
  _hitungTotalDraftPembelian();
}
function onUbahCaraBayarPembelian(){
  let cara = (document.getElementById('pmbCaraBayarSelect') || {}).value || 'lunas';
  let jtWrap = document.getElementById('pmbJatuhTempoWrap');
  let byWrap = document.getElementById('pmbBayarWrap');
  let akunWrap = document.getElementById('pmbAkunWrap');
  if(jtWrap) jtWrap.classList.toggle('hidden', cara === 'lunas');
  if(byWrap) byWrap.classList.toggle('hidden', cara !== 'sebagian');
  if(akunWrap) akunWrap.classList.toggle('hidden', cara === 'hutang');
}
async function bukaModalPembelian(){
  let modal = document.getElementById('modalPembelianBos');
  if(!modal) return;
  if(!supplierBosRows.length) await muatSupplierBos();
  if(!stokBahanRows.length){
    try{
      let bRes = await apiPost('/api/bahan/list', { kode_warung: KODE });
      if(bRes && Array.isArray(bRes.rows)) stokBahanRows = bRes.rows;
    }catch(_){}
  }
  let activeSups = supplierBosRows.filter(s => s.aktif);
  let sel = document.getElementById('pmbSupplierSelect');
  sel.innerHTML = '<option value="">' + esc(TT('pmb_pilih_supplier', '-- Pilih supplier --')) + '</option>' +
    activeSups.map(s => `<option value="${esc(s.id)}">${esc(s.nama)}</option>`).join('') +
    '<option value="__new__">' + esc(TT('pmb_sup_baru_opt', '+ Buat supplier baru')) + '</option>';
  if(!activeSups.length){
    sel.value = '__new__';
  }
  setVal('pmbSupBaruNama', '');
  setVal('pmbSupBaruHp', '');
  onUbahSupplierPembelian();
  let tglEl = document.getElementById('pmbTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  let caraEl = document.getElementById('pmbCaraBayarSelect');
  if(caraEl) caraEl.value = 'lunas';
  let jtEl = document.getElementById('pmbJatuhTempoInput');
  if(jtEl) jtEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(7) : '';
  let awalEl = document.getElementById('pmbBayarAwalInput');
  if(awalEl) awalEl.value = '';
  let metEl = document.getElementById('pmbMetodeAwalSelect');
  if(metEl) metEl.value = 'tunai';
  if(!akunUangBosRows.length && typeof muatAkunUangBos === 'function') await muatAkunUangBos().catch(function(){});
  let pmbAkunEl = document.getElementById('pmbAkunSelect');
  if(pmbAkunEl) pmbAkunEl.innerHTML = _buildAkunSelectHtml('', true);
  onUbahCaraBayarPembelian();
  setVal('pmbCatatanInput', '');
  document.getElementById('pmbModalErr').innerText = '';
  _pmbBarisDraft = [{ bahan_id: stokBahanRows.length ? '' : '__new__', qty: '', harga_satuan: '', nama_baru: '', satuan_baru: '', ambang_menipis: '', _ambTouched: false }];
  renderBarisPembelian();
  modal.style.display = 'flex';
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'pembelian' } });
}
function tutupModalPembelian(){
  let modal = document.getElementById('modalPembelianBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanPembelianBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanPembelian');
  let errEl = document.getElementById('pmbModalErr');
  let supplierId = (document.getElementById('pmbSupplierSelect') || {}).value || '';
  let tanggal = (document.getElementById('pmbTanggalInput') || {}).value || '';
  let catatan = (document.getElementById('pmbCatatanInput') || {}).value.trim() || '';
  let caraBayar = (document.getElementById('pmbCaraBayarSelect') || {}).value || 'lunas';
  let jatuhTempo = (document.getElementById('pmbJatuhTempoInput') || {}).value || '';
  let bayarAwalRaw = (document.getElementById('pmbBayarAwalInput') || {}).value;
  let metodeBayar = (document.getElementById('pmbMetodeAwalSelect') || {}).value || 'tunai';
  let supplierBaru = null;
  if(supplierId === '__new__'){
    let namaSup = ((document.getElementById('pmbSupBaruNama') || {}).value || '').trim();
    let hpSup = ((document.getElementById('pmbSupBaruHp') || {}).value || '').trim();
    if(!namaSup){ if(errEl) errEl.innerText = TT('sup_nama_wajib', 'Nama supplier wajib diisi.'); return; }
    supplierBaru = { nama: namaSup, hp: hpSup };
  }else if(!supplierId){
    if(errEl) errEl.innerText = TT('pmb_err_supplier', 'Pilih supplier dulu.');
    return;
  }
  let seen = new Set();
  let seenNewNames = new Set();
  let items = [];
  let totalSen = 0;
  for(let row of _pmbBarisDraft){
    if(!row.bahan_id) continue;
    let q = Number(row.qty);
    let h = toAngka(row.harga_satuan);
    if(row.bahan_id === '__new__'){
      let namaBaru = String(row.nama_baru || '').trim();
      let satBaru = String(row.satuan_baru || '').trim();
      if(!namaBaru){ if(errEl) errEl.innerText = TT('bahan_nama_wajib', 'Nama bahan wajib diisi.'); return; }
      if(!satBaru){ if(errEl) errEl.innerText = TT('bahan_satuan_wajib', 'Satuan bahan wajib diisi.'); return; }
      let lowN = namaBaru.toLowerCase();
      if(seenNewNames.has(lowN)){ if(errEl) errEl.innerText = TT('pmb_err_duplikat', 'Bahan yang sama tidak boleh dipilih dua kali dalam satu nota.'); return; }
      if(!Number.isFinite(q) || q <= 0){ if(errEl) errEl.innerText = TT('pmb_err_qty', 'Qty harus lebih dari 0.'); return; }
      if(String(row.harga_satuan).trim() === '' || !Number.isFinite(h) || h < 0){ if(errEl) errEl.innerText = TT('pmb_err_harga', 'Harga satuan tidak valid.'); return; }
      let rawAmbNew = String(row.ambang_menipis !== undefined && row.ambang_menipis !== null ? row.ambang_menipis : '').trim();
      let ambNew = null;
      if(rawAmbNew !== ''){
        let nAmb = Number(rawAmbNew);
        if(!Number.isFinite(nAmb) || nAmb < 0){ if(errEl) errEl.innerText = TT('ambang_menipis_tidak_valid', 'Batas menipis harus angka >= 0.'); return; }
        ambNew = nAmb;
      }
      seenNewNames.add(lowN);
      items.push({ bahan_id: '__new__', bahan_baru: { nama: namaBaru, satuan: satBaru, ambang_menipis: ambNew }, qty: q, harga_satuan: h });
      totalSen += Math.round(q * h * 100);
      continue;
    }
    if(seen.has(row.bahan_id)){ if(errEl) errEl.innerText = TT('pmb_err_duplikat', 'Bahan yang sama tidak boleh dipilih dua kali dalam satu nota.'); return; }
    if(!Number.isFinite(q) || q <= 0){ if(errEl) errEl.innerText = TT('pmb_err_qty', 'Qty harus lebih dari 0.'); return; }
    if(String(row.harga_satuan).trim() === '' || !Number.isFinite(h) || h < 0){ if(errEl) errEl.innerText = TT('pmb_err_harga', 'Harga satuan tidak valid.'); return; }
    let itemObj = { bahan_id: row.bahan_id, qty: q, harga_satuan: h };
    if(row._ambTouched){
      let rawAmbEx = String(row.ambang_menipis !== undefined && row.ambang_menipis !== null ? row.ambang_menipis : '').trim();
      if(rawAmbEx === ''){
        itemObj.ambang_menipis = null;
      }else{
        let nAmbEx = Number(rawAmbEx);
        if(!Number.isFinite(nAmbEx) || nAmbEx < 0){ if(errEl) errEl.innerText = TT('ambang_menipis_tidak_valid', 'Batas menipis harus angka >= 0.'); return; }
        itemObj.ambang_menipis = nAmbEx;
      }
    }
    seen.add(row.bahan_id);
    items.push(itemObj);
    totalSen += Math.round(q * h * 100);
  }
  if(!items.length){ if(errEl) errEl.innerText = TT('pmb_err_item', 'Tambahkan minimal 1 bahan pembelian.'); return; }
  if(caraBayar !== 'lunas' && totalSen > 0 && !/^\d{4}-\d{2}-\d{2}$/.test(jatuhTempo)){
    if(errEl) errEl.innerText = TT('pmb_err_jatuh_tempo', 'Tanggal jatuh tempo wajib diisi untuk nota belum lunas.');
    return;
  }
  let payload = { kode_warung: KODE, supplier_id: supplierId, tanggal, catatan, items, cara_bayar: caraBayar };
  if(supplierBaru) payload.supplier_baru = supplierBaru;
  if(caraBayar !== 'lunas'){
    payload.jatuh_tempo = jatuhTempo;
  }
  if(caraBayar === 'sebagian'){
    let awal = Number(bayarAwalRaw);
    if(String(bayarAwalRaw || '').trim() === '' || !Number.isFinite(awal) || Math.round(awal * 100) <= 0){
      if(errEl) errEl.innerText = TT('pmb_err_bayar_awal', 'Jumlah bayar awal harus lebih dari 0.');
      return;
    }
    if(Math.round(awal * 100) >= totalSen){
      if(errEl) errEl.innerText = TT('pmb_err_bayar_awal_lebih', 'Jumlah bayar awal harus kurang dari total nota.');
      return;
    }
    payload.bayar_awal = awal;
    payload.metode_bayar = metodeBayar;
  }
  let akunId = (document.getElementById('pmbAkunSelect') || {}).value || '';
  if(caraBayar !== 'hutang' && akunId){
    payload.akun_id = akunId;
  }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/pembelian/simpan', payload);
    tutupModalPembelian();
    await muatSupplierBos();
    await muatRuangStok();
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('pmb_simpan_ok', 'Nota pembelian disimpan. Stok & harga beli diperbarui.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalPembelian(notaId){
  let n = pembelianBosRows.find(x => x.id === notaId);
  if(!n) return;
  setVal('pmbBatalId', n.id);
  setVal('pmbBatalAlasanInput', '');
  document.getElementById('pmbBatalErr').innerText = '';
  let tot = typeof FM === 'function' ? FM(n.total) : n.total;
  document.getElementById('pmbBatalSummary').innerText = `${n.nomor || n.id} • ${n.supplier_nama || '-'} • ${tot}`;
  let modal = document.getElementById('modalBatalPembelianBos');
  modal.style.display = 'flex';
  modal.classList.add('open');
}
function tutupModalBatalPembelian(){
  let modal = document.getElementById('modalBatalPembelianBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalPembelianBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalPembelian');
  let errEl = document.getElementById('pmbBatalErr');
  let notaId = document.getElementById('pmbBatalId').value.trim();
  let alasan = document.getElementById('pmbBatalAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/pembelian/batal', { kode_warung: KODE, pembelian_id: notaId, alasan });
    tutupModalBatalPembelian();
    await muatRuangStok();
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('pmb_batal_ok', 'Nota pembelian dibatalkan. Stok & harga beli dikembalikan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function renderDashboardHutangCard(){
  let sum = hutangSummaryBos || {};
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let totEl = document.getElementById('dashHtgTotal');
  let mggEl = document.getElementById('dashHtgMingguIni');
  let lwtWrap = document.getElementById('dashHtgLewatWrap');
  let lwtEl = document.getElementById('dashHtgLewat');
  if(totEl) totEl.innerText = fmt(sum.total_hutang);
  if(mggEl) mggEl.innerText = fmt(sum.jatuh_tempo_minggu_ini);
  if(lwtEl) lwtEl.innerText = fmt(sum.lewat_jatuh_tempo);
  if(lwtWrap) lwtWrap.classList.toggle('hidden', !(Number(sum.lewat_jatuh_tempo_sen) > 0));
  if(typeof window.renderPerluTindakanBos === 'function') window.renderPerluTindakanBos();
}
function renderHutangSupplierBos(){
  renderDashboardHutangCard();
  let sum = hutangSummaryBos || {};
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  let notaLbl = TT('htg_nota_count', 'nota');
  let totEl = document.getElementById('htgTotalVal');
  let totSub = document.getElementById('htgTotalSub');
  let mggEl = document.getElementById('htgMingguVal');
  let mggSub = document.getElementById('htgMingguSub');
  let lwtEl = document.getElementById('htgLewatVal');
  let lwtSub = document.getElementById('htgLewatSub');
  if(totEl) totEl.innerText = fmt(sum.total_hutang);
  if(totSub) totSub.innerText = (Number(sum.jumlah_nota_belum_lunas) || 0) + ' ' + notaLbl;
  if(mggEl) mggEl.innerText = fmt(sum.jatuh_tempo_minggu_ini);
  if(mggSub) mggSub.innerText = (Number(sum.jumlah_nota_minggu_ini) || 0) + ' ' + notaLbl;
  if(lwtEl) lwtEl.innerText = fmt(sum.lewat_jatuh_tempo);
  if(lwtSub) lwtSub.innerText = (Number(sum.jumlah_nota_lewat) || 0) + ' ' + notaLbl;

  let el = document.getElementById('listHutangSupplierBos');
  if(!el) return;
  if(!hutangSuppliersBos.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('htg_kosong', 'Tidak ada hutang supplier yang belum lunas.')) + '</div>';
    return;
  }
  el.innerHTML = hutangSuppliersBos.map(g => {
    let overdueStyle = g.lewat_jatuh_tempo ? 'border-left:3px solid var(--danger, #dc2626);' : '';
    let badge = g.lewat_jatuh_tempo
      ? `<span class="tag status-badge-err" style="font-size:10.5px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
      : (g.minggu_ini_count > 0 ? `<span class="tag" style="font-size:10.5px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
    let notasHtml = (Array.isArray(g.notas) ? g.notas : []).map(n => {
      let nBadge = n.lewat_jatuh_tempo
        ? `<span class="tag status-badge-err" style="font-size:10px">${esc(TT('htg_lewat_badge', 'Lewat Jatuh Tempo'))}</span>`
        : (n.jatuh_tempo_minggu_ini ? `<span class="tag" style="font-size:10px">${esc(TT('htg_minggu_badge', 'Minggu Ini'))}</span>` : '');
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 0;border-top:1px dashed var(--line-soft);font-size:12.5px">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b class="mono">${esc(n.nomor || n.id)}</b> ${nBadge}
          </div>
          <small class="${n.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">
            ${esc(TT('htg_total_nota_lbl', 'Total Nota'))}: ${esc(fmt(n.total))} •
            ${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: ${esc(fmt(n.dibayar))} •
            ${esc(TT('pmb_sisa_lbl', 'Sisa'))}: <b>${esc(fmt(n.sisa))}</b>
            ${n.jatuh_tempo ? ' • ' + esc(TT('htg_jatuh_tempo_terdekat_lbl', 'Jatuh Tempo')) + ': ' + esc(n.jatuh_tempo) : ''}
          </small>
        </div>
        <button type="button" class="btn-primary bos-btn-30" style="padding:4px 10px;font-size:12px" onclick="bukaModalBayarHutang('${esc(n.id)}')">${esc(TT('htg_bayar_btn', 'Bayar'))}</button>
      </div>`;
    }).join('');
    return `<div class="list-item" style="display:block;${overdueStyle}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b>${esc(g.supplier_nama)}</b> ${badge}
          </div>
          <small class="${g.lewat_jatuh_tempo ? 'text-danger' : 'muted'}">
            ${g.jumlah_nota} ${esc(notaLbl)} •
            ${esc(TT('htg_total_nota_lbl', 'Total Nota'))}: ${esc(fmt(g.total_nota))} •
            ${esc(TT('pmb_dibayar_lbl', 'Sudah Dibayar'))}: ${esc(fmt(g.sudah_dibayar))}
            ${g.jatuh_tempo_terdekat ? ' • ' + esc(TT('htg_jatuh_tempo_terdekat_lbl', 'Jatuh Tempo')) + ': ' + esc(g.jatuh_tempo_terdekat) : ''}
          </small>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <small class="muted">${esc(TT('pmb_sisa_lbl', 'Sisa'))}</small><br>
          <b class="mono ${g.lewat_jatuh_tempo ? 'text-danger' : ''}" style="font-size:15px">${esc(fmt(g.sisa))}</b>
        </div>
      </div>
      ${notasHtml ? `<div style="margin-top:6px">${notasHtml}</div>` : ''}
    </div>`;
  }).join('');
}
async function muatHutangRingkasanBos(){
  if(!KODE) return;
  try{
    let r = await apiPost('/api/hutang/ringkasan', { kode_warung: KODE });
    hutangSummaryBos = (r && r.summary) ? r.summary : null;
    hutangSuppliersBos = Array.isArray(r && r.suppliers) ? r.suppliers : [];
    renderHutangSupplierBos();
  }catch(e){
    let el = document.getElementById('listHutangSupplierBos');
    if(el) el.innerHTML = '<p class="muted text-danger" style="margin:0">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }
}
function bukaRuangHutangBos(){
  let dash = typeof document !== 'undefined' ? document.getElementById('bosDashboard') : null;
  let fromDash = !!(dash && (!dash.classList || !dash.classList.contains('hidden')));
  if(typeof gantiTabBos === 'function') gantiTabBos('stok');
  if(typeof window !== 'undefined' && typeof window.pilihTabStokBos === 'function'){
    window.pilihTabStokBos('bahan');
  }
  if(typeof window !== 'undefined' && typeof window.bukaTempatKhususStok === 'function'){
    window.bukaTempatKhususStok('hutang', { fromDash: fromDash });
    return;
  }
  setTimeout(function(){
    let card = document.getElementById('hutangSupplierBosCard');
    if(card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 150);
}
function bukaModalBayarHutang(notaId){
  let n = _findNotaById(notaId);
  if(!n) return;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  setVal('htgBayarNotaId', n.id);
  document.getElementById('htgBayarSummary').innerText = `${n.nomor || n.id} • ${n.supplier_nama || '-'} • ${TT('pmb_sisa_lbl', 'Sisa')}: ${fmt(n.sisa)}`;
  let tglEl = document.getElementById('htgBayarTanggalInput');
  if(tglEl) tglEl.value = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
  setVal('htgBayarJumlahInput', String(n.sisa || ''));
  setVal('htgBayarMetodeSelect', 'tunai');
  let htgAkunEl = document.getElementById('htgBayarAkunSelect');
  if(htgAkunEl){
    htgAkunEl.innerHTML = _buildAkunSelectHtml('', true);
    if(!akunUangBosRows.length && typeof muatAkunUangBos === 'function'){
      muatAkunUangBos().then(function(){
        let el2 = document.getElementById('htgBayarAkunSelect');
        if(el2) el2.innerHTML = _buildAkunSelectHtml(el2.value || '', true);
      }).catch(function(){});
    }
  }
  setVal('htgBayarCatatanInput', '');
  document.getElementById('htgBayarErr').innerText = '';
  let modal = document.getElementById('modalBayarHutangBos');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupModalBayarHutang(){
  let modal = document.getElementById('modalBayarHutangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanBayarHutangBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBayarHutang');
  let errEl = document.getElementById('htgBayarErr');
  let notaId = document.getElementById('htgBayarNotaId').value.trim();
  let tanggal = document.getElementById('htgBayarTanggalInput').value.trim();
  let metode = document.getElementById('htgBayarMetodeSelect').value || 'tunai';
  let jumlahRaw = document.getElementById('htgBayarJumlahInput').value;
  let catatan = document.getElementById('htgBayarCatatanInput').value.trim();
  let jumlah = Number(jumlahRaw);
  if(String(jumlahRaw || '').trim() === '' || !Number.isFinite(jumlah) || Math.round(jumlah * 100) <= 0){
    if(errEl) errEl.innerText = TT('htg_bayar_err_jumlah', 'Jumlah pembayaran harus lebih dari 0.');
    return;
  }
  let n = _findNotaById(notaId);
  if(n && Math.round(jumlah * 100) > (Number(n.sisa_sen) || Math.round(Number(n.sisa || 0) * 100))){
    if(errEl) errEl.innerText = TT('htg_bayar_err_lebih', 'Jumlah pembayaran melebihi sisa hutang.');
    return;
  }
  let akunId = (document.getElementById('htgBayarAkunSelect') || {}).value || '';
  let payBody = { kode_warung: KODE, pembelian_id: notaId, tanggal, jumlah, metode, catatan };
  if(akunId) payBody.akun_id = akunId;
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    await apiPost('/api/pembelian/bayar', payBody);
    tutupModalBayarHutang();
    await Promise.all([muatPembelianBos(), muatHutangRingkasanBos()]);
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('htg_bayar_ok', 'Pembayaran hutang dicatat.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}
function bukaModalBatalBayar(bayarId, notaId){
  let n = _findNotaById(notaId);
  let bayar = (n && Array.isArray(n.pembayaran)) ? n.pembayaran.find(b => b.id === bayarId) : null;
  let fmt = v => typeof FM === 'function' ? FM(v || 0) : (Number(v) || 0).toFixed(2);
  setVal('htgBatalBayarId', bayarId);
  setVal('htgBatalBayarAlasanInput', '');
  document.getElementById('htgBatalBayarErr').innerText = '';
  document.getElementById('htgBatalBayarSummary').innerText = bayar
    ? `${n.nomor || notaId} • ${bayar.tanggal || ''} • ${_labelMetodeBayar(bayar.metode)} • ${fmt(bayar.jumlah)}`
    : bayarId;
  let modal = document.getElementById('modalBatalBayarHutangBos');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupModalBatalBayar(){
  let modal = document.getElementById('modalBatalBayarHutangBos');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function konfirmBatalBayarBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnKonfirmBatalBayar');
  let errEl = document.getElementById('htgBatalBayarErr');
  let bayarId = document.getElementById('htgBatalBayarId').value.trim();
  let alasan = document.getElementById('htgBatalBayarAlasanInput').value.trim();
  if(!alasan){ if(errEl) errEl.innerText = TT('pmb_batal_alasan_wajib', 'Alasan pembatalan wajib diisi.'); return; }
  if(errEl) errEl.innerText = '';
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/pembelian/bayar-batal', { kode_warung: KODE, bayar_id: bayarId, alasan });
    tutupModalBatalBayar();
    await Promise.all([muatPembelianBos(), muatHutangRingkasanBos()]);
    if(typeof muatAkunUangBos === 'function') muatAkunUangBos().catch(function(){});
    tampilFeedbackBos('success', TT('htg_batal_bayar_ok', 'Pembayaran hutang dibatalkan. Sisa dikembalikan.'));
  }catch(e){
    if(errEl) errEl.innerText = e && e.message ? e.message : TT('gagal', 'Gagal');
    tanganiErrorBos(e, '', btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

if(typeof window !== 'undefined'){
  window.muatSupplierBos = muatSupplierBos;
  window.bukaModalSupplier = bukaModalSupplier;
  window.tutupModalSupplier = tutupModalSupplier;
  window.simpanSupplierBos = simpanSupplierBos;
  window.toggleSupplierBos = toggleSupplierBos;
  window.muatPembelianBos = muatPembelianBos;
  window.renderPembelianBos = renderPembelianBos;
  window.cariPembelianBos = cariPembelianBos;
  window.toggleLipatPembelianBos = toggleLipatPembelianBos;
  window.tutupLipatPembelianBos = tutupLipatPembelianBos;
  window.bukaModalPembelian = bukaModalPembelian;
  window.tutupModalPembelian = tutupModalPembelian;
  window.onUbahCaraBayarPembelian = onUbahCaraBayarPembelian;
  window.tambahBarisPembelian = tambahBarisPembelian;
  window.hapusBarisPembelian = hapusBarisPembelian;
  window.onUbahBarisPembelian = onUbahBarisPembelian;
  window.simpanPembelianBos = simpanPembelianBos;
  window.bukaModalBatalPembelian = bukaModalBatalPembelian;
  window.tutupModalBatalPembelian = tutupModalBatalPembelian;
  window.konfirmBatalPembelianBos = konfirmBatalPembelianBos;
  window.muatHutangRingkasanBos = muatHutangRingkasanBos;
  window.bukaRuangHutangBos = bukaRuangHutangBos;
  window.bukaModalBayarHutang = bukaModalBayarHutang;
  window.tutupModalBayarHutang = tutupModalBayarHutang;
  window.simpanBayarHutangBos = simpanBayarHutangBos;
  window.bukaModalBatalBayar = bukaModalBatalBayar;
  window.tutupModalBatalBayar = tutupModalBatalBayar;
  window.konfirmBatalBayarBos = konfirmBatalBayarBos;
  window.terapkanItemTempelPembelian = function(items){
    if(!Array.isArray(items) || !items.length) return;
    var mapped = items.map(function(it){
      if(it.is_new || it.bahan_id === '__new__'){
        return {
          bahan_id: '__new__',
          qty: String(it.qty || ''),
          harga_satuan: String(it.harga_satuan || ''),
          nama_baru: String(it.nama_baru || '').slice(0, 120),
          satuan_baru: String(it.satuan_baru || it.satuan || ''),
          ambang_menipis: '',
          _ambTouched: false,
        };
      }
      return {
        bahan_id: String(it.bahan_id || ''),
        qty: String(it.qty || ''),
        harga_satuan: String(it.harga_satuan || ''),
        nama_baru: '',
        satuan_baru: '',
        ambang_menipis: '',
        _ambTouched: false,
      };
    });
    // Ganti baris kosong default jika hanya 1 baris kosong; selain itu tambahkan
    var isSingleEmpty = _pmbBarisDraft.length === 1
      && (!_pmbBarisDraft[0].bahan_id || _pmbBarisDraft[0].bahan_id === '__new__')
      && !String(_pmbBarisDraft[0].qty || '').trim()
      && !String(_pmbBarisDraft[0].harga_satuan || '').trim()
      && !String(_pmbBarisDraft[0].nama_baru || '').trim();
    _pmbBarisDraft = isSingleEmpty ? mapped : _pmbBarisDraft.concat(mapped);
    renderBarisPembelian();
  };
}
