// bos-absensi.js - Absensi, Jadwal Staf, Komisi, & Sinkron Menu Cabang (dipisah dari bos.js pada Paket CORE-5)
let absensiDataBos = { rows: [], belum_pulang: [], rekap: [], dari: '', sampai: '' };
let absensiKoreksiId = '';
const ABSEN_RIWAYAT_LIPAT_LIMIT = 5;
let _absenRiwayatRows = [];
let _absenRiwayatTz = '';
let _absenRiwayatExpanded = 5;
let _absenRiwayatQuery = '';

function formatJamAbsenBos(iso, tzOverride){
  if(!iso) return '-';
  try{
    let locNeg = (typeof window !== 'undefined' && typeof window.localeNegaraWarung === 'function')
      ? window.localeNegaraWarung(typeof KODE !== 'undefined' ? KODE : '')
      : '';
    let opts = {
      timeZone: tzOverride || tzWarung(),
      hour: '2-digit',
      minute: '2-digit'
    };
    if(locNeg === 'id-ID') opts.hour12 = false;
    return new Date(iso).toLocaleTimeString(localeTanggalBos(), opts);
  }catch(_){
    return String(iso).slice(11, 16) || '-';
  }
}
function formatDurasiAbsenBos(menit){
  if(menit === null || menit === undefined || menit === '') return '-';
  let m = Math.max(0, Math.round(Number(menit) || 0));
  let j = Math.floor(m / 60);
  let s = m % 60;
  return j > 0 ? (j + 'j ' + s + 'm') : (s + 'm');
}
function getRentangAbsensiBos(){
  if(tanggalDari && tanggalSampai) return { dari: tanggalDari, sampai: tanggalSampai };
  let t = tanggalDipilih || tanggalJakartaHariIni(0);
  return { dari: t, sampai: t };
}
function renderAbsensiBos(data){
  let d = data || absensiDataBos || { rows: [], belum_pulang: [], rekap: [] };
  let rows = Array.isArray(d.rows) ? d.rows : [];
  let belum = Array.isArray(d.belum_pulang) ? d.belum_pulang : [];
  let rekap = Array.isArray(d.rekap) ? d.rekap : [];
  let tz = d.tz || tzWarung();

  let sumEl = document.getElementById('absensiBosSummary');
  if(sumEl){
    let totalTelat = rekap.reduce((acc, x) => acc + (Number(x.telat_count) || 0), 0);
    let lbl = (d.dari && d.sampai && d.dari !== d.sampai) ? (d.dari + ' – ' + d.sampai) : (d.dari || '-');
    sumEl.innerText = rekap.length + ' ' + TT('absen_staf_hadir','staf hadir') + ' • ' + belum.length + ' ' + TT('absen_belum_pulang_low','belum pulang') + (totalTelat > 0 ? ' • ' + totalTelat + 'x ' + TT('absen_telat_low','telat') : '') + ' • ' + lbl;
  }

  let bpWrap = document.getElementById('absensiBelumPulangWrap');
  let bpList = document.getElementById('absensiBelumPulangList');
  if(bpWrap && bpList){
    if(belum.length){
      bpWrap.classList.remove('hidden');
      bpList.innerHTML = belum.map(r => `
        <div class="item" style="align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b>${esc(r.nama_staf)}</b> <span class="tag status-badge-err" style="font-size:10px">${esc(TT('absen_belum_pulang','Belum Pulang'))}</span>${Number(r.telat_menit) > 0 ? ' <span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Math.round(Number(r.telat_menit)) + ' ' + esc(TT('absen_mnt','mnt')) + '</span>' : ''}<br>
            <small class="muted">${esc(r.tanggal)} • ${esc(TT('absen_masuk_lbl','Masuk'))} ${esc(formatJamAbsenBos(r.jam_masuk, tz))}${r.jadwal_masuk ? ' (' + esc(TT('absen_jadwal_lbl','Jadwal')) + ' ' + esc(r.jadwal_masuk) + (r.jadwal_pulang ? '–' + esc(r.jadwal_pulang) : '') + ')' : ''}</small>
          </div>
          <button type="button" class="btn-primary no-print bos-btn-30" style="padding:4px 10px;font-size:12px" onclick="bukaKoreksiAbsen('${esc(r.id)}')">${esc(TT('absen_betulkan_btn','Betulkan Jam Pulang'))}</button>
        </div>
      `).join('');
    }else{
      bpWrap.classList.add('hidden');
      bpList.innerHTML = '';
    }
  }

  let rekapEl = document.getElementById('absensiRekapList');
  if(rekapEl){
    rekapEl.innerHTML = rekap.length ? rekap.map(x => `
      <div class="item" style="align-items:center;gap:8px">
        <div>
          <b>${esc(x.nama_staf)}</b> <small class="muted">(${esc(x.peran || '-')})</small><br>
          <small class="muted">${x.hari_hadir} ${esc(TT('absen_hari_hadir','hari hadir'))}${x.belum_pulang_count > 0 ? ' • <span class="text-danger">' + x.belum_pulang_count + ' ' + esc(TT('absen_belum_pulang_low','belum pulang')) + '</span>' : ''}${Number(x.telat_count) > 0 ? ' • <span class="text-danger">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Number(x.telat_count) + 'x (' + Math.round(Number(x.total_telat_menit) || 0) + ' ' + esc(TT('absen_mnt','mnt')) + ')</span>' : ''}</small>
        </div>
        <b class="num">${Number(x.total_jam || 0).toFixed(2)} ${esc(TT('absen_jam_unit','jam'))}<br><small class="muted" style="font-weight:500">${esc(formatDurasiAbsenBos(x.total_menit))}</small></b>
      </div>
    `).join('') : '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_absensi_rekap','Belum ada rekap absensi pada periode ini.')) + '</div>';
  }

  _absenRiwayatRows = rows;
  _absenRiwayatTz = tz;
  renderRiwayatAbsensiBos();
}
function teksCariRiwayatAbsenBos(r, tz){
  let parts = [
    r && r.nama_staf,
    r && r.tanggal,
    r && r.catatan,
    r && r.jadwal_masuk,
    r && r.jadwal_pulang,
    formatJamAbsenBos(r && r.jam_masuk, tz),
  ];
  if(r && r.belum_pulang){
    parts.push(TT('absen_belum_pulang', 'Belum Pulang'));
  }else{
    parts.push(formatJamAbsenBos(r && r.jam_pulang, tz));
    parts.push(formatDurasiAbsenBos(r && r.durasi_menit));
    if(r && r.dikoreksi_bos) parts.push(TT('absen_dikoreksi_bos', 'Dikoreksi BOS'));
  }
  if(r && Number(r.telat_menit) > 0){
    parts.push(TT('absen_telat_cap', 'Telat') + ' ' + Math.round(Number(r.telat_menit)) + ' ' + TT('absen_mnt', 'mnt'));
  }
  return parts.map(v => String(v || '')).join(' ').toLowerCase();
}
function renderRiwayatAbsensiBos(){
  let riwEl = document.getElementById('absensiRiwayatList');
  if(!riwEl) return;
  let barEl = document.getElementById('barCariRiwayatAbsen');
  let aksiEl = document.getElementById('aksiLipatRiwayatAbsen');
  let metaEl = document.getElementById('metaRiwayatAbsen');
  let btnEl = document.getElementById('btnToggleRiwayatAbsen');
  let closeBtnEl = document.getElementById('btnTutupRiwayatAbsen');
  let lipat = KMRiwayatLipat;

  let all = Array.isArray(_absenRiwayatRows) ? _absenRiwayatRows : [];
  let tz = _absenRiwayatTz || (absensiDataBos && absensiDataBos.tz) || tzWarung();
  let total = all.length;
  if(!total){
    riwEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_absensi_riwayat','Belum ada riwayat absensi.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, lipat.hitung(0, 0, _absenRiwayatExpanded, TT));
    return;
  }

  let q = String(_absenRiwayatQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(r => teksCariRiwayatAbsenBos(r, tz).includes(q)) : all;
  let st = lipat.hitung(total, filtered.length, _absenRiwayatExpanded, TT);

  if(st.cariKosong){
    riwEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_absen_cari_kosong', 'Tidak ada riwayat absensi yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }

  let tampil = filtered.slice(0, st.limit);
  riwEl.innerHTML = tampil.map(r => {
    let badges = [];
    if(r.belum_pulang) badges.push('<span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_belum_pulang','Belum Pulang')) + '</span>');
    else if(r.dikoreksi_bos) badges.push('<span class="tag" style="font-size:10px">' + esc(TT('absen_dikoreksi_bos','Dikoreksi BOS')) + '</span>');
    if(Number(r.telat_menit) > 0) badges.push('<span class="tag status-badge-err" style="font-size:10px">' + esc(TT('absen_telat_cap','Telat')) + ' ' + Math.round(Number(r.telat_menit)) + ' ' + esc(TT('absen_mnt','mnt')) + '</span>');
    let badge = badges.join(' ');
    let pulangTxt = r.belum_pulang ? TT('absen_belum_pulang','Belum Pulang') : formatJamAbsenBos(r.jam_pulang, tz);
    let jadwalTxt = r.jadwal_masuk ? (' • ' + esc(TT('absen_jadwal_lbl','Jadwal')) + ' ' + esc(r.jadwal_masuk) + (r.jadwal_pulang ? '–' + esc(r.jadwal_pulang) : '')) : '';
    return `
      <div class="item riwayat-lipat-item" style="align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <b>${esc(r.nama_staf)}</b> ${badge}<br>
          <small class="muted num">${esc(r.tanggal)} • ${esc(formatJamAbsenBos(r.jam_masuk, tz))} – ${esc(pulangTxt)}${r.belum_pulang ? '' : ' • ' + esc(formatDurasiAbsenBos(r.durasi_menit))}${jadwalTxt}</small>
          ${r.catatan ? '<br><small class="muted">📝 ' + esc(r.catatan) + '</small>' : ''}
        </div>
        <button type="button" class="btn-ghost no-print bos-btn-28" style="padding:3px 9px;font-size:11.5px" onclick="bukaKoreksiAbsen('${esc(r.id)}')">${esc(TT('absen_edit_pulang','Edit Pulang'))}</button>
      </div>
    `;
  }).join('');

  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariRiwayatAbsensiBos(val){
  let nextQ = String(val || '');
  if(nextQ !== _absenRiwayatQuery){
    _absenRiwayatQuery = nextQ;
    _absenRiwayatExpanded = KMRiwayatLipat.tutup();
  }
  renderRiwayatAbsensiBos();
}
function toggleLipatRiwayatAbsenBos(){
  _absenRiwayatExpanded = KMRiwayatLipat.lanjut(_absenRiwayatExpanded);
  renderRiwayatAbsensiBos();
}
function tutupLipatRiwayatAbsenBos(){
  _absenRiwayatExpanded = KMRiwayatLipat.tutup();
  renderRiwayatAbsensiBos();
}
async function muatAbsensiBos(){
  if(!KODE) return null;
  let r = getRentangAbsensiBos();
  try{
    let data = await apiPost('/api/absen/list', {
      kode_warung: KODE,
      dari: r.dari,
      sampai: r.sampai
    });
    absensiDataBos = data;
    renderAbsensiBos(data);
    return data;
  }catch(e){
    let sumEl = document.getElementById('absensiBosSummary');
    if(sumEl) sumEl.innerText = TT('absen_gagal_muat','Gagal memuat absensi:') + ' ' + ((e && e.message) || e);
    return null;
  }
}
function bukaKoreksiAbsen(id){
  let all = [...(absensiDataBos.belum_pulang || []), ...(absensiDataBos.rows || [])];
  let row = all.find(x => x && x.id === id);
  if(!row){ alert(TT('absen_data_tidak_ada','Data absensi tidak ditemukan.')); return; }
  absensiKoreksiId = id;
  let tz = absensiDataBos.tz || tzWarung();
  let infoEl = document.getElementById('koreksiAbsenInfo');
  if(infoEl){
    infoEl.innerText = (row.nama_staf || '-') + ' • ' + (row.tanggal || '-') + ' • ' + TT('absen_masuk_lbl','Masuk') + ' ' + formatJamAbsenBos(row.jam_masuk, tz);
  }
  let tglEl = document.getElementById('koreksiTglPulang');
  if(tglEl) tglEl.value = row.jam_pulang ? tanggalJakarta(row.jam_pulang) : (row.tanggal || tanggalJakartaHariIni(0));
  let jamEl = document.getElementById('koreksiJamPulang');
  if(jamEl){
    let raw = row.jam_pulang ? formatJamAbsenBos(row.jam_pulang, tz) : '';
    jamEl.value = /^\d{2}:\d{2}$/.test(raw) ? raw : '17:00';
  }
  let catEl = document.getElementById('koreksiCatatan');
  if(catEl) catEl.value = row.catatan || '';
  let errEl = document.getElementById('koreksiAbsenErr');
  if(errEl) errEl.innerText = '';
  let modal = document.getElementById('modalKoreksiAbsen');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
}
function tutupKoreksiAbsen(){
  absensiKoreksiId = '';
  let modal = document.getElementById('modalKoreksiAbsen');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKoreksiAbsen(btnEl){
  if(!absensiKoreksiId) return;
  let tgl = String((document.getElementById('koreksiTglPulang') || {}).value || '').trim();
  let jam = String((document.getElementById('koreksiJamPulang') || {}).value || '').trim();
  let catatan = String((document.getElementById('koreksiCatatan') || {}).value || '').trim();
  let errEl = document.getElementById('koreksiAbsenErr');
  if(errEl) errEl.innerText = '';
  if(!jam){ if(errEl) errEl.innerText = TT('absen_jam_pulang_wajib','Jam pulang wajib diisi.'); return; }
  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    await apiPost('/api/absen/koreksi', {
      kode_warung: KODE,
      id: absensiKoreksiId,
      tanggal_pulang: tgl,
      jam_pulang: jam,
      catatan: catatan
    });
    tutupKoreksiAbsen();
    await muatAbsensiBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('absen_gagal_koreksi','Gagal menyimpan koreksi.');
  }finally{
    if(btn) btn.disabled = false;
  }
}

let jadwalDataBos = { stafs: [] };
const JADWAL_HARI_ORDER = [1, 2, 3, 4, 5, 6, 0];
const NAMA_HARI_BOS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function namaHariBos(h){ return TT('hari_' + h, NAMA_HARI_BOS[h] || ''); }

function renderJadwalFormBos(stafId){
  let rowsEl = document.getElementById('jadwalHariRows');
  if(!rowsEl) return;
  let stafs = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
  let staf = stafs.find(s => s.staf_id === stafId) || stafs[0];
  if(!staf){
    rowsEl.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="gantiTabBos(\'rakit\');setTimeout(function(){var e=document.getElementById(\'inStaf\');if(e)e.focus();},100)">+ Tambah Staf</button></div>';
    return;
  }
  let mapHari = new Map();
  (Array.isArray(staf.jadwal) ? staf.jadwal : []).forEach(item => {
    mapHari.set(Number(item.hari), item);
  });
  rowsEl.innerHTML = JADWAL_HARI_ORDER.map(h => {
    let it = mapHari.get(h) || { hari: h, aktif: false, jam_masuk: '', jam_pulang: '' };
    let aktif = Boolean(it.aktif);
    let jm = aktif && /^\d{2}:\d{2}$/.test(String(it.jam_masuk || '')) ? String(it.jam_masuk) : (it.jam_masuk || '09:00');
    let jp = aktif && /^\d{2}:\d{2}$/.test(String(it.jam_pulang || '')) ? String(it.jam_pulang) : (it.jam_pulang || '17:00');
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px">
        <label style="display:flex;align-items:center;gap:8px;min-width:110px;margin:0;cursor:pointer;font-weight:700">
          <input type="checkbox" id="jdAktif_${h}" ${aktif ? 'checked' : ''} onchange="onToggleHariJadwal(${h})" style="width:auto;margin:0">
          <span>${esc(namaHariBos(h))}</span>
        </label>
        <div style="display:flex;align-items:center;gap:6px">
          <input type="time" id="jdMasuk_${h}" value="${esc(jm)}" ${aktif ? '' : 'disabled'} style="width:108px;min-height:34px;padding:4px 6px;margin:0">
          <span class="muted">–</span>
          <input type="time" id="jdPulang_${h}" value="${esc(jp)}" ${aktif ? '' : 'disabled'} style="width:108px;min-height:34px;padding:4px 6px;margin:0">
          <span id="jdLblLibur_${h}" class="muted" style="font-size:11.5px;min-width:34px;text-align:right">${aktif ? '' : esc(TT('jadwal_libur','Libur'))}</span>
        </div>
      </div>
    `;
  }).join('');
}
function onToggleHariJadwal(hari){
  let chk = document.getElementById('jdAktif_' + hari);
  let jm = document.getElementById('jdMasuk_' + hari);
  let jp = document.getElementById('jdPulang_' + hari);
  let lbl = document.getElementById('jdLblLibur_' + hari);
  let on = Boolean(chk && chk.checked);
  if(jm){ jm.disabled = !on; if(on && !jm.value) jm.value = '09:00'; }
  if(jp){ jp.disabled = !on; if(on && !jp.value) jp.value = '17:00'; }
  if(lbl) lbl.textContent = on ? '' : TT('jadwal_libur','Libur');
}
function onGantiStafJadwal(){
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  let okEl = document.getElementById('jadwalModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  renderJadwalFormBos(sel ? sel.value : '');
}
async function muatJadwalStafBos(selectedStafId){
  if(!KODE) return null;
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  if(errEl) errEl.innerText = '';
  try{
    let data = await apiPost('/api/jadwal/list', { kode_warung: KODE });
    jadwalDataBos = data || { stafs: [] };
    let stafs = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
    if(sel){
      if(!stafs.length){
        sel.innerHTML = '<option value="">' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf')) + '</option>';
      }else{
        sel.innerHTML = stafs.map(s => `<option value="${esc(s.staf_id)}">${esc(s.nama_staf)}${s.peran ? ' (' + esc(s.peran) + ')' : ''}</option>`).join('');
        let targetId = selectedStafId && stafs.some(s => s.staf_id === selectedStafId) ? selectedStafId : stafs[0].staf_id;
        sel.value = targetId;
        renderJadwalFormBos(targetId);
      }
    }
    if(!stafs.length) renderJadwalFormBos('');
    return data;
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('jadwal_gagal_muat','Gagal memuat jadwal staf.');
    return null;
  }
}
async function bukaModalJadwal(){
  let okEl = document.getElementById('jadwalModalOk');
  let errEl = document.getElementById('jadwalModalErr');
  if(okEl) okEl.innerText = '';
  if(errEl) errEl.innerText = '';
  let modal = document.getElementById('modalJadwalStaf');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  await muatJadwalStafBos();
}
function tutupModalJadwal(){
  let modal = document.getElementById('modalJadwalStaf');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanJadwalStaf(btnEl){
  let sel = document.getElementById('jadwalStafSelect');
  let errEl = document.getElementById('jadwalModalErr');
  let okEl = document.getElementById('jadwalModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let stafId = sel ? String(sel.value || '').trim() : '';
  if(!stafId){ if(errEl) errEl.innerText = TT('jadwal_pilih_staf_dulu','Pilih staf terlebih dahulu.'); return; }

  let jadwal = [];
  for(const h of JADWAL_HARI_ORDER){
    let chk = document.getElementById('jdAktif_' + h);
    let jmEl = document.getElementById('jdMasuk_' + h);
    let jpEl = document.getElementById('jdPulang_' + h);
    let aktif = Boolean(chk && chk.checked);
    let jamMasuk = jmEl ? String(jmEl.value || '').trim() : '';
    let jamPulang = jpEl ? String(jpEl.value || '').trim() : '';
    if(aktif){
      if(!/^\d{2}:\d{2}$/.test(jamMasuk) || !/^\d{2}:\d{2}$/.test(jamPulang)){
        if(errEl) errEl.innerText = TT('jadwal_lengkapi_jam','Lengkapi jam masuk dan pulang untuk hari') + ' ' + namaHariBos(h) + '.';
        return;
      }
      if(jamPulang <= jamMasuk){
        if(errEl) errEl.innerText = TT('jadwal_pulang_lebih_besar','Jam pulang harus lebih besar dari jam masuk pada hari') + ' ' + namaHariBos(h) + '.';
        return;
      }
    }
    jadwal.push({
      hari: h,
      aktif: aktif ? 1 : 0,
      jam_masuk: aktif ? jamMasuk : '',
      jam_pulang: aktif ? jamPulang : ''
    });
  }

  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    let res = await apiPost('/api/jadwal/save', {
      kode_warung: KODE,
      staf_id: stafId,
      jadwal: jadwal
    });
    if(res && Array.isArray(res.stafs) && res.stafs.length){
      let updated = res.stafs[0];
      let arr = Array.isArray(jadwalDataBos.stafs) ? jadwalDataBos.stafs : [];
      let idx = arr.findIndex(s => s.staf_id === stafId);
      if(idx >= 0) arr[idx] = updated;
      else arr.push(updated);
      jadwalDataBos.stafs = arr;
    }
    if(okEl) okEl.innerText = TT('jadwal_tersimpan','Jadwal tersimpan.');
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('jadwal_gagal_simpan','Gagal menyimpan jadwal.');
  }finally{
    if(btn) btn.disabled = false;
  }
}
let komisiDataBos = { rekap: [], dari: '', sampai: '', total_omzet: 0, total_komisi: 0, total_order: 0 };
let komisiStafListBos = [];

function formatPersenKomisiBos(val){
  let n = Number(val);
  if(!Number.isFinite(n) || n <= 0) return '0%';
  return (Math.round(n * 100) / 100) + '%';
}
function renderKomisiBos(data){
  let d = data || komisiDataBos || { rekap: [] };
  let rekap = Array.isArray(d.rekap) ? d.rekap : [];
  let sumEl = document.getElementById('komisiBosSummary');
  if(sumEl){
    let lbl = (d.dari && d.sampai && d.dari !== d.sampai) ? (d.dari + ' – ' + d.sampai) : (d.dari || '-');
    sumEl.innerText = (Number(d.total_order) || 0) + ' ' + TT('komisi_order_lunas','order lunas') + ' • ' + TT('komisi_omzet_lbl','Omzet') + ' ' + FM(Number(d.total_omzet) || 0) + ' • ' + TT('komisi_total_lbl','Total komisi') + ' ' + FM(Number(d.total_komisi) || 0) + ' • ' + lbl;
  }
  let listEl = document.getElementById('komisiRekapList');
  if(!listEl) return;
  if(!rekap.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('kosong_komisi_rekap','Belum ada rekap komisi pada periode ini.')) + '</div>';
    return;
  }
  listEl.innerHTML = rekap.map(x => {
    let persenTxt = x.persen_beragam && Array.isArray(x.rincian_persen)
      ? x.rincian_persen.map(rp => formatPersenKomisiBos(rp.persen) + ' (' + rp.jumlah_order + 'x)').join(', ')
      : formatPersenKomisiBos(x.persen);
    let bedaNote = (x.jumlah_order > 0 && Number(x.persen_saat_ini) !== Number(x.persen) && !x.persen_beragam)
      ? ' • ' + TT('komisi_kini_lbl','Kini:') + ' ' + formatPersenKomisiBos(x.persen_saat_ini)
      : '';
    return `
      <div class="item" style="align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <b>${esc(x.nama_staf)}</b> <small class="muted">(${esc(x.peran || '-')})</small><br>
          <small class="muted num">${Number(x.jumlah_order) || 0} order • ${esc(TT('komisi_omzet_lbl','Omzet'))} ${esc(FM(Number(x.omzet) || 0))} • ${esc(TT('komisi_lbl','Komisi'))} ${esc(persenTxt)}${esc(bedaNote)}</small>
        </div>
        <b class="num">${esc(FM(Number(x.komisi_nominal) || 0))}</b>
      </div>
    `;
  }).join('');
}
async function muatKomisiBos(){
  if(!KODE) return null;
  let r = getRentangAbsensiBos();
  try{
    let data = await apiPost('/api/komisi/rekap', {
      kode_warung: KODE,
      dari: r.dari,
      sampai: r.sampai
    });
    komisiDataBos = data;
    renderKomisiBos(data);
    return data;
  }catch(e){
    let sumEl = document.getElementById('komisiBosSummary');
    if(sumEl) sumEl.innerText = TT('komisi_gagal_muat','Gagal memuat komisi:') + ' ' + ((e && e.message) || e);
    return null;
  }
}
function renderKomisiModalRows(){
  let el = document.getElementById('komisiStafRows');
  if(!el) return;
  if(!komisiStafListBos.length){
    el.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('jadwal_belum_ada_staf','Belum ada data staf.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="gantiTabBos(\'rakit\');setTimeout(function(){var e=document.getElementById(\'inStaf\');if(e)e.focus();},100)">+ Tambah Staf</button></div>';
    return;
  }
  el.innerHTML = komisiStafListBos.map(s => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px">
      <div>
        <b>${esc(s.nama_staf)}</b><br>
        <small class="muted">${esc(s.peran || '-')}</small>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <input type="number" min="0" max="100" step="0.01" id="inKomisi_${esc(s.staf_id)}" value="${esc(String(Number(s.komisi_persen) || 0))}" style="width:84px;min-height:34px;padding:4px 8px;margin:0;text-align:right">
        <span class="muted" style="font-weight:700">%</span>
        <button type="button" class="btn-primary bos-btn-34" style="padding:4px 10px;font-size:12px" onclick="simpanKomisiStaf('${esc(s.staf_id)}', this)">${esc(TT('simpan','Simpan'))}</button>
      </div>
    </div>
  `).join('');
}
async function bukaModalKomisi(){
  let errEl = document.getElementById('komisiModalErr');
  let okEl = document.getElementById('komisiModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let modal = document.getElementById('modalKomisiStaf');
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  try{
    let data = await apiPost('/api/komisi/list', { kode_warung: KODE });
    komisiStafListBos = Array.isArray(data && data.stafs) ? data.stafs : [];
    renderKomisiModalRows();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('komisi_gagal_daftar','Gagal memuat daftar komisi staf.');
  }
}
function tutupModalKomisi(){
  let modal = document.getElementById('modalKomisiStaf');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function simpanKomisiStaf(stafId, btnEl){
  let errEl = document.getElementById('komisiModalErr');
  let okEl = document.getElementById('komisiModalOk');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let inp = document.getElementById('inKomisi_' + stafId);
  let raw = inp ? String(inp.value || '').trim() : '0';
  let val = raw === '' ? 0 : Number(raw.replace(',', '.'));
  if(!Number.isFinite(val) || val < 0 || val > 100){
    if(errEl) errEl.innerText = TT('komisi_err_persen','Persen komisi harus antara 0 dan 100.');
    return;
  }
  let btn = resolveActionBtn(btnEl);
  if(btn) btn.disabled = true;
  try{
    let res = await apiPost('/api/komisi/save', {
      kode_warung: KODE,
      staf_id: stafId,
      komisi_persen: val
    });
    let updated = res && res.staf ? res.staf : null;
    if(updated){
      let item = komisiStafListBos.find(s => s.staf_id === stafId);
      if(item) item.komisi_persen = updated.komisi_persen;
      let dbItem = Array.isArray(db.stafs) ? db.stafs.find(s => s.id === stafId) : null;
      if(dbItem) dbItem.komisiPersen = updated.komisi_persen;
      if(inp) inp.value = String(updated.komisi_persen);
      if(okEl) okEl.innerText = TT('komisi_disimpan_a','Komisi ') + (updated.nama_staf || '') + TT('komisi_disimpan_b',' disimpan') + ' (' + formatPersenKomisiBos(updated.komisi_persen) + ').';
      renderRakit();
    }
    await muatKomisiBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('komisi_gagal_simpan','Gagal menyimpan komisi.');
  }finally{
    if(btn) btn.disabled = false;
  }
}
let sinkronPreviewBos = null;
function renderPreviewSinkronMenu(data){
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(!listEl || !sumEl) return;
  let baru = Array.isArray(data && data.baru) ? data.baru : [];
  let hargaBeda = Array.isArray(data && data.harga_beda) ? data.harga_beda : [];
  let samaCount = Number(data && data.sama_count) || 0;
  let hanyaTujuanCount = Number(data && data.hanya_tujuan_count) || 0;

  sumEl.innerText =
    baru.length + ' ' + TT('sinkron_sum_baru','menu baru') + ' • ' +
    hargaBeda.length + ' ' + TT('sinkron_sum_beda','perubahan harga') + ' • ' +
    samaCount + ' ' + TT('sinkron_sum_sama','harga sama') + ' • ' +
    hanyaTujuanCount + ' ' + TT('sinkron_sum_hanya_tujuan','hanya di cabang tujuan (tidak dihapus)');

  if(!baru.length && !hargaBeda.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('sinkron_tidak_ada_beda','Tidak ada perbedaan menu atau harga dengan cabang tujuan.')) + '</div>';
    if(applyBtn) applyBtn.disabled = true;
    return;
  }
  if(applyBtn) applyBtn.disabled = false;

  let parts = [];
  if(baru.length){
    let baruRows = baru.map(it => {
      let sid = esc(String(it.source_id || ''));
      let nama = esc(String(it.nama || '-'));
      let hargaTxt = esc(FM(Number(it.harga_asal) || 0));
      let modalTxt = it.ada_modal_manual
        ? ' • ' + esc(TT('sinkron_modal_txt','Modal')) + ' ' + esc(FM(Number(it.modal_asal) || 0))
        : ' • ' + esc(TT('sinkron_resep_tidak_salin','Resep tidak disalin (modal awal 0)'));
      let katTxt = esc(String(it.kategori || 'Makanan'));
      return `
        <label style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px;cursor:pointer;margin:0">
          <input type="checkbox" data-sinkron-source-id="${sid}" data-sinkron-jenis="baru" checked style="width:auto;min-height:auto;margin-top:3px">
          <span style="flex:1;min-width:0">
            <b>${nama}</b> <span class="tag" style="font-size:11px">${esc(TT('sinkron_badge_baru','Baru'))}</span><br>
            <small class="muted num">${katTxt} • ${esc(TT('sinkron_harga_lbl','Harga'))} ${hargaTxt}${modalTxt} • ${esc(TT('sinkron_stok_tujuan_awal','Stok tujuan awal: 0'))}</small>
          </span>
        </label>`;
    }).join('');
    parts.push(
      '<div style="display:flex;flex-direction:column;gap:6px">' +
      '<div style="font-size:13px;font-weight:700">' + esc(TT('sinkron_sec_baru','Menu Baru')) + ' (' + baru.length + ')</div>' +
      baruRows +
      '</div>'
    );
  }

  if(hargaBeda.length){
    let bedaRows = hargaBeda.map(it => {
      let sid = esc(String(it.source_id || ''));
      let nama = esc(String(it.nama || '-'));
      let oldHarga = esc(FM(Number(it.harga_tujuan) || 0));
      let newHarga = esc(FM(Number(it.harga_asal) || 0));
      let modalTxt = it.ada_modal_manual
        ? ' • ' + esc(TT('sinkron_modal_txt','Modal')) + ' ' + esc(FM(Number(it.modal_tujuan) || 0)) + ' → ' + esc(FM(Number(it.modal_asal) || 0))
        : ' • ' + esc(TT('sinkron_modal_tujuan_tetap','Modal tujuan tetap (sumber resep tidak disalin)'));
      return `
        <label style="display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid var(--line-soft);border-radius:10px;cursor:pointer;margin:0">
          <input type="checkbox" data-sinkron-source-id="${sid}" data-sinkron-jenis="harga_beda" style="width:auto;min-height:auto;margin-top:3px">
          <span style="flex:1;min-width:0">
            <b>${nama}</b> <span class="tag" style="font-size:11px;background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-line)">${esc(TT('sinkron_badge_beda','Harga beda'))}</span><br>
            <small class="muted num">${oldHarga} → <b>${newHarga}</b>${modalTxt} • ${esc(TT('sinkron_stok_tujuan_tetap','Stok tujuan tetap'))} (${esc(String(Number(it.stok_tujuan) || 0))})</small>
          </span>
        </label>`;
    }).join('');
    parts.push(
      '<div style="display:flex;flex-direction:column;gap:6px;margin-top:6px">' +
      '<div style="font-size:13px;font-weight:700">' + esc(TT('sinkron_sec_beda','Perubahan Harga')) + ' (' + hargaBeda.length + ') <small class="muted" style="font-weight:500">' + esc(TT('sinkron_sec_beda_hint','— awalnya tidak tercentang')) + '</small></div>' +
      bedaRows +
      '</div>'
    );
  }

  listEl.innerHTML = parts.join('');
}
async function muatPreviewSinkronMenu(){
  let sel = document.getElementById('sinkronTujuanSelect');
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let kodeTujuan = sel ? String(sel.value || '').trim().toUpperCase() : '';
  if(!kodeTujuan){
    sinkronPreviewBos = null;
    if(sumEl) sumEl.innerText = '';
    if(listEl) listEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('sinkron_pilih_tujuan_dulu','Pilih cabang tujuan dulu.')) + '</p>';
    if(applyBtn) applyBtn.disabled = true;
    return;
  }
  if(sumEl) sumEl.innerText = TT('sinkron_membandingkan','Membandingkan menu dengan') + ' ' + kodeTujuan + '...';
  if(listEl) listEl.innerHTML = '';
  if(applyBtn) applyBtn.disabled = true;
  try{
    let data = await apiPost('/api/cabang/sinkron-menu/preview', {
      kode_warung: KODE,
      kode_tujuan: kodeTujuan
    });
    sinkronPreviewBos = data;
    renderPreviewSinkronMenu(data);
  }catch(e){
    sinkronPreviewBos = null;
    if(sumEl) sumEl.innerText = '';
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_preview','Gagal memuat perbandingan menu.');
  }
}
async function bukaModalSinkronMenu(){
  let modal = document.getElementById('modalSinkronMenuCabang');
  let sel = document.getElementById('sinkronTujuanSelect');
  let sumEl = document.getElementById('sinkronMenuSummary');
  let listEl = document.getElementById('sinkronMenuList');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let applyBtn = document.getElementById('btnTerapkanSinkronMenu');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  if(sumEl) sumEl.innerText = '';
  if(listEl) listEl.innerHTML = '';
  if(applyBtn) applyBtn.disabled = true;
  if(modal){ modal.style.display = 'flex'; modal.classList.add('open'); }
  try{
    let r = await apiPost('/api/cabang/list', { kode_warung: KODE });
    cabangRowsBos = (r && Array.isArray(r.rows)) ? r.rows : [];
    renderCabangBos();
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_daftar','Gagal memuat daftar cabang.');
    return;
  }
  let curKode = String(KODE || '').trim().toUpperCase();
  let targets = cabangRowsBos.filter(c => String(c.kode_warung || '').trim().toUpperCase() !== curKode);
  if(!sel) return;
  if(!targets.length){
    sel.innerHTML = '<option value="">' + esc(TT('sinkron_belum_ada_lain','Belum ada cabang lain')) + '</option>';
    sel.disabled = true;
    if(listEl) listEl.innerHTML = '<p class="muted" style="margin:4px 0">' + esc(TT('sinkron_belum_ada_lain_desc','Anda belum memiliki cabang lain untuk disamakan menunya.')) + '</p>';
    return;
  }
  sel.disabled = false;
  sel.innerHTML = targets.map(c => {
    let kd = String(c.kode_warung || '').trim().toUpperCase();
    let nm = String(c.nama_warung || kd);
    return `<option value="${esc(kd)}">${esc(nm)} (${esc(kd)})</option>`;
  }).join('');
  await muatPreviewSinkronMenu();
}
function tutupModalSinkronMenu(){
  let modal = document.getElementById('modalSinkronMenuCabang');
  if(modal){ modal.style.display = 'none'; modal.classList.remove('open'); }
}
async function terapkanSinkronMenu(btnEl){
  let sel = document.getElementById('sinkronTujuanSelect');
  let errEl = document.getElementById('sinkronMenuErr');
  let okEl = document.getElementById('sinkronMenuOk');
  let listEl = document.getElementById('sinkronMenuList');
  if(errEl) errEl.innerText = '';
  if(okEl) okEl.innerText = '';
  let kodeTujuan = sel ? String(sel.value || '').trim().toUpperCase() : '';
  if(!kodeTujuan){
    if(errEl) errEl.innerText = TT('sinkron_pilih_tujuan_dulu','Pilih cabang tujuan dulu.');
    return;
  }
  let checkedBoxes = listEl ? Array.from(listEl.querySelectorAll('input[data-sinkron-source-id]:checked')) : [];
  let selectedIds = checkedBoxes.map(cb => String(cb.getAttribute('data-sinkron-source-id') || '').trim()).filter(Boolean);
  if(!selectedIds.length){
    if(errEl) errEl.innerText = TT('sinkron_centang_min1','Centang minimal satu menu yang ingin disamakan.');
    return;
  }
  let btn = resolveActionBtn(btnEl, 'btnTerapkanSinkronMenu');
  setBtnBusy(btn, true, TT('loading','Memuat...'));
  try{
    let res = await apiPost('/api/cabang/sinkron-menu/apply', {
      kode_warung: KODE,
      kode_tujuan: kodeTujuan,
      selected_source_ids: selectedIds
    });
    let msg = TT('sinkron_selesai_a','Sinkron selesai ke ') + kodeTujuan + ': ' + (res.ditambah || 0) + ' ' + TT('sinkron_selesai_b','menu ditambah, ') + (res.diperbarui || 0) + ' ' + TT('sinkron_selesai_c','harga/modal diperbarui. Stok dan resep tujuan tidak diubah.');
    await muatPreviewSinkronMenu();
    if(okEl) okEl.innerText = msg;
    tampilFeedbackBos('success', msg);
  }catch(e){
    if(errEl) errEl.innerText = (e && e.message) || TT('sinkron_gagal_apply','Gagal menyamakan menu ke cabang tujuan.');
  }finally{
    setBtnBusy(btn, false);
  }
}
if(typeof window !== 'undefined'){
  window.muatAbsensiBos = muatAbsensiBos;
  window.renderAbsensiBos = renderAbsensiBos;
  window.renderRiwayatAbsensiBos = renderRiwayatAbsensiBos;
  window.cariRiwayatAbsensiBos = cariRiwayatAbsensiBos;
  window.toggleLipatRiwayatAbsenBos = toggleLipatRiwayatAbsenBos;
  window.tutupLipatRiwayatAbsenBos = tutupLipatRiwayatAbsenBos;
  window.bukaKoreksiAbsen = bukaKoreksiAbsen;
  window.tutupKoreksiAbsen = tutupKoreksiAbsen;
  window.simpanKoreksiAbsen = simpanKoreksiAbsen;
  window.bukaModalJadwal = bukaModalJadwal;
  window.tutupModalJadwal = tutupModalJadwal;
  window.muatJadwalStafBos = muatJadwalStafBos;
  window.onGantiStafJadwal = onGantiStafJadwal;
  window.onToggleHariJadwal = onToggleHariJadwal;
  window.simpanJadwalStaf = simpanJadwalStaf;
  window.muatKomisiBos = muatKomisiBos;
  window.bukaModalKomisi = bukaModalKomisi;
  window.tutupModalKomisi = tutupModalKomisi;
  window.simpanKomisiStaf = simpanKomisiStaf;
  window.bukaModalSinkronMenu = bukaModalSinkronMenu;
  window.tutupModalSinkronMenu = tutupModalSinkronMenu;
  window.muatPreviewSinkronMenu = muatPreviewSinkronMenu;
  window.terapkanSinkronMenu = terapkanSinkronMenu;
}
