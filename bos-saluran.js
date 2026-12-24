// Modul Saluran Penjualan Manual (dipisah dari bos.js, dimuat lazy lewat ensureBosSaluranLoaded)
// =========================================================
// SALURAN PENJUALAN MANUAL (GrabFood / foodpanda / ShopeeFood / GoFood / WhatsApp)
// =========================================================
let saluranConfigBos = null;
let saluranRekapModeBos = 'harian';

function renderSaluranConfigBos(channels){
  let box = document.getElementById('saluranConfigList');
  if(!box) return;
  if(!Array.isArray(channels) || !channels.length){
    box.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('sal_tidak_ada_aktif', 'Tidak ada saluran aktif saat ini.'))}</div>`;
    return;
  }
  box.innerHTML = channels.map(ch => {
    let isCustom = Boolean(ch.is_custom || String(ch.kode || '').startsWith('c_'));
    let headerLeft = isCustom
      ? `<div style="flex:1;min-width:140px;display:flex;align-items:center;gap:6px">
           <input type="text" class="sal-cfg-nama" data-kode="${escAttr(ch.kode)}" maxlength="40" value="${escAttr(ch.nama || '')}" aria-label="${escAttr(TT('sal_custom_nama_lbl', 'Nama Saluran'))}" style="flex:1;padding:6px 8px;font-size:13.5px;font-weight:700">
           <span class="tag" style="font-size:10.5px">${esc(TT('sal_custom_tag', 'Custom'))}</span>
         </div>`
      : `<b style="font-size:14px">${esc(ch.nama)}</b>`;
    return `
      <div style="border:1px solid var(--line-soft);border-radius:10px;padding:10px" data-sal-kode="${escAttr(ch.kode)}" data-sal-custom="${isCustom ? '1' : '0'}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
          ${headerLeft}
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12.5px">
            <input type="checkbox" class="sal-cfg-aktif" data-kode="${escAttr(ch.kode)}" ${ch.aktif ? 'checked' : ''}>
            <span>${esc(ch.aktif ? TT('sal_aktif', 'Aktif') : TT('sal_nonaktif', 'Dimatikan'))}</span>
          </label>
        </div>
        <div class="row" style="gap:8px">
          <div>
            <label style="font-size:12px">${esc(TT('sal_komisen_lbl', 'Komisen (%)'))}</label>
            <input type="number" class="sal-cfg-komisen" data-kode="${escAttr(ch.kode)}" min="0" max="100" step="0.1" value="${escAttr(String(ch.komisen_persen || 0))}">
          </div>
          <div>
            <label style="font-size:12px">${esc(TT('sal_markup_lbl', 'Naik Harga (%)'))}</label>
            <input type="number" class="sal-cfg-markup" data-kode="${escAttr(ch.kode)}" min="0" max="500" step="0.1" value="${escAttr(String(ch.markup_persen || 0))}">
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function muatSaluranConfigBos(){
  if(!KODE || typeof apiPost !== 'function') return null;
  try{
    let res = await apiPost('/api/saluran/config-get', { kode_warung: KODE });
    if(!res || !res.ok) return null;
    saluranConfigBos = res;
    renderSaluranConfigBos(res.channels || []);
    return res;
  }catch(_){
    return null;
  }
}

async function tambahSaluranCustomBos(btnEl){
  let btn = btnEl || document.getElementById('btnTambahSaluranCustom');
  let info = document.getElementById('saluranConfigInfo');
  let namaEl = document.getElementById('saluranCustomNama');
  let komEl = document.getElementById('saluranCustomKomisen');
  let mkEl = document.getElementById('saluranCustomMarkup');
  if(!KODE) return;
  let nama = String((namaEl && namaEl.value) || '').trim();
  if(!nama){
    let msg = TT('sal_custom_nama_wajib', 'Nama saluran custom wajib diisi.');
    if(info) info.textContent = msg;
    if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
    return;
  }
  let kom = komEl ? Number(komEl.value || 0) : 0;
  let mk = mkEl ? Number(mkEl.value || 0) : 0;
  if(btn) btn.disabled = true;
  if(info) info.textContent = '';
  try{
    let res = await apiPost('/api/saluran/config-save', {
      kode_warung: KODE,
      add_custom: { nama, aktif: true, komisen_persen: kom, markup_persen: mk },
    });
    if(res && res.ok){
      saluranConfigBos = res;
      renderSaluranConfigBos(res.channels || []);
      if(namaEl) namaEl.value = '';
      if(komEl) komEl.value = '0';
      if(mkEl) mkEl.value = '0';
      let msg = TT('sal_custom_tambah_ok', 'Saluran custom berhasil ditambahkan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', msg);
    }else{
      let msg = (res && res.error) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
    }
  }catch(e){
    let msg = (e && e.message) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
    if(info) info.textContent = msg;
  }finally{
    if(btn) btn.disabled = false;
  }
}

async function simpanSaluranConfigBos(btnEl){
  let btn = btnEl || document.getElementById('btnSimpanSaluranBos');
  let info = document.getElementById('saluranConfigInfo');
  if(!KODE || !saluranConfigBos) return;
  let channels = (saluranConfigBos.channels || []).map(ch => {
    let chk = document.querySelector(`.sal-cfg-aktif[data-kode="${ch.kode}"]`);
    let kom = document.querySelector(`.sal-cfg-komisen[data-kode="${ch.kode}"]`);
    let mk = document.querySelector(`.sal-cfg-markup[data-kode="${ch.kode}"]`);
    let nm = document.querySelector(`.sal-cfg-nama[data-kode="${ch.kode}"]`);
    let isCustom = Boolean(ch.is_custom || String(ch.kode || '').startsWith('c_'));
    let item = {
      kode: ch.kode,
      is_custom: isCustom,
      aktif: chk ? chk.checked : !!ch.aktif,
      komisen_persen: kom ? Number(kom.value || 0) : Number(ch.komisen_persen || 0),
      markup_persen: mk ? Number(mk.value || 0) : Number(ch.markup_persen || 0),
    };
    if(isCustom) item.nama = nm ? String(nm.value || '').trim() : String(ch.nama || '');
    return item;
  });
  if(btn) btn.disabled = true;
  if(info) info.textContent = '';
  try{
    let res = await apiPost('/api/saluran/config-save', { kode_warung: KODE, channels });
    if(res && res.ok){
      saluranConfigBos = res;
      renderSaluranConfigBos(res.channels || []);
      let msg = TT('sal_simpan_ok', 'Pengaturan saluran penjualan berhasil disimpan.');
      if(info) info.textContent = msg;
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', msg);
    }else{
      let msg = (res && res.error) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
      if(info) info.textContent = msg;
    }
  }catch(e){
    if(info) info.textContent = (e && e.message) || TT('sal_simpan_gagal', 'Gagal menyimpan pengaturan saluran penjualan.');
  }finally{
    if(btn) btn.disabled = false;
  }
}

function gantiModeRekapSaluranBos(mode){
  saluranRekapModeBos = mode === 'bulanan' ? 'bulanan' : 'harian';
  let btnH = document.getElementById('btnSalModeHarian');
  let btnB = document.getElementById('btnSalModeBulanan');
  let inpT = document.getElementById('saluranTanggalInput');
  let inpB = document.getElementById('saluranBulanInput');
  if(btnH) btnH.classList.toggle('is-active', saluranRekapModeBos === 'harian');
  if(btnB) btnB.classList.toggle('is-active', saluranRekapModeBos === 'bulanan');
  if(inpT) inpT.classList.toggle('hidden', saluranRekapModeBos !== 'harian');
  if(inpB) inpB.classList.toggle('hidden', saluranRekapModeBos !== 'bulanan');
  muatSaluranRekapBos();
}

function renderSaluranRekapBos(data){
  let body = document.getElementById('saluranRekapBody');
  if(!body) return;
  if(!data || !data.ok){
    body.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('sal_rekap_kosong', 'Belum ada order saluran pada periode ini.'))}</div>`;
    return;
  }
  let list = Array.isArray(data.saluran) ? data.saluran : [];
  let summary = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px">
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_kotor', 'Total Kotor'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_kotor !== undefined ? data.total_kotor : (data.total_penjualan || 0)))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_komisen', 'Total Komisen'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_komisen || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_promo', 'Promo'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_promo || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_ongkir', 'Ongkir'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_ongkir || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_diskaun', 'Diskaun'))}</small><div class="num text-danger" style="font-weight:800">${esc(FM(data.total_diskaun || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_bersih', 'Bersih Diterima'))}</small><div class="num text-success" style="font-weight:800">${esc(FM(data.total_uang_bersih || 0))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('sal_rekap_pajak', 'Pajak (Sekali)'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_pajak || 0))}</div></div>
    </div>
  `;
  let cards = list.map(ch => `
    <div style="border:1px solid var(--line-soft);border-radius:10px;padding:10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
        <b style="font-size:14px">${esc(ch.nama)}</b>
        <span class="tag num" style="font-size:11px">${esc(String(ch.jumlah_order || 0))} ${esc(TT('sal_rekap_jml_order', 'Jml Order'))}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:6px;font-size:12.5px">
        <div><span class="muted">${esc(TT('sal_rekap_kotor', 'Total Kotor'))}:</span> <b class="num">${esc(FM(ch.total_kotor !== undefined ? ch.total_kotor : (ch.total_penjualan || 0)))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_komisen', 'Total Komisen'))}:</span> <b class="num text-danger">${esc(FM(ch.total_komisen || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_promo', 'Promo'))}:</span> <b class="num text-danger">${esc(FM(ch.total_promo || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_ongkir', 'Ongkir'))}:</span> <b class="num">${esc(FM(ch.total_ongkir || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_diskaun', 'Diskaun'))}:</span> <b class="num text-danger">${esc(FM(ch.total_diskaun || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_bersih', 'Bersih Diterima'))}:</span> <b class="num text-success">${esc(FM(ch.uang_bersih || 0))}</b></div>
        <div><span class="muted">${esc(TT('sal_rekap_pajak', 'Pajak (Sekali)'))}:</span> <b class="num">${esc(FM(ch.total_pajak || 0))}</b></div>
      </div>
    </div>
  `).join('');
  body.innerHTML = summary + (cards || `<div class="riwayat-lipat-kosong muted">${esc(TT('sal_rekap_kosong', 'Belum ada order saluran pada periode ini.'))}</div>`);
}

async function muatSaluranRekapBos(){
  if(!KODE || typeof apiPost !== 'function') return null;
  let inpT = document.getElementById('saluranTanggalInput');
  let inpB = document.getElementById('saluranBulanInput');
  let todayStr = new Date().toLocaleDateString('en-CA', { timeZone: tzWarung() });
  if(inpT && !inpT.value) inpT.value = todayStr;
  if(inpB && !inpB.value) inpB.value = todayStr.slice(0, 7);
  let payload = { kode_warung: KODE, mode: saluranRekapModeBos };
  if(saluranRekapModeBos === 'bulanan') payload.bulan = inpB ? inpB.value : todayStr.slice(0, 7);
  else payload.tanggal = inpT ? inpT.value : todayStr;
  try{
    let res = await apiPost('/api/saluran/rekap', payload);
    renderSaluranRekapBos(res);
    return res;
  }catch(_){
    renderSaluranRekapBos(null);
    return null;
  }
}

async function muatSaluranBos(){
  await Promise.all([
    muatSaluranConfigBos(),
    muatSaluranRekapBos(),
  ]);
}

if(typeof window !== 'undefined'){
  window.muatSaluranConfigBos = muatSaluranConfigBos;
  window.tambahSaluranCustomBos = tambahSaluranCustomBos;
  window.simpanSaluranConfigBos = simpanSaluranConfigBos;
  window.gantiModeRekapSaluranBos = gantiModeRekapSaluranBos;
  window.muatSaluranRekapBos = muatSaluranRekapBos;
  window.muatSaluranBos = muatSaluranBos;
}
