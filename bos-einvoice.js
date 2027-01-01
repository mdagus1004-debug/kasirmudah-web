// bos-einvoice.js - Kesiapan e-Invoice & Adapter MyInvois (dipisah dari bos.js pada Paket CORE-2)
// ==========================================================
// KESIAPAN E-INVOICE & ADAPTER MYINVOIS (Paket C)
// ==========================================================
let einvoiceConfigBos = null;
let einvoiceReminderBos = null;
let einvoiceRekapBos = null;
let myinvoisConfigBos = null;
let myinvoisSubmissionsBos = [];
const EINVOICE_LIPAT_LIMIT = 5;
let _myinvoisLogExpanded = 5;
let _myinvoisLogQuery = '';

function _defaultBulanEinvoice(){
  try{
    let today = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
    return today.slice(0, 7);
  }catch(_){
    return todayYmdTzFallback().slice(0, 7);
  }
}

function _defaultTanggalEinvoice(){
  try{
    let today = typeof tanggalJakartaHariIni === 'function' ? tanggalJakartaHariIni(0) : todayYmdTzFallback();
    return { awal: today.slice(0, 7) + '-01', akhir: today };
  }catch(_){
    let iso = todayYmdTzFallback();
    return { awal: iso.slice(0, 7) + '-01', akhir: iso };
  }
}

function _isSafeHttpUrl(url){
  let s = String(url || '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(s);
}

function _myinvoisStatusByStruk(){
  let map = new Map();
  if(Array.isArray(myinvoisSubmissionsBos)){
    for(let i = 0; i < myinvoisSubmissionsBos.length; i++){
      let row = myinvoisSubmissionsBos[i];
      if(row && row.no_struk) map.set(String(row.no_struk), row);
    }
  }
  return map;
}

function _getEinvoiceNegaraBos(){
  let raw = (einvoiceConfigBos && einvoiceConfigBos.negara)
    || (myinvoisConfigBos && myinvoisConfigBos.negara)
    || (typeof window.negaraWarungAktif === 'function' ? window.negaraWarungAktif(KODE) : '')
    || (typeof NEGARA !== 'undefined' ? NEGARA : '');
  let up = String(raw || '').trim().toUpperCase();
  return (up === 'ID' || up === 'MY') ? up : '';
}

function _isEinvoiceMalaysia(){
  return _getEinvoiceNegaraBos() === 'MY';
}

function _setLblPh(lblId, inputId, lblKey, lblFb, phKey, phFb){
  let lbl = document.getElementById(lblId);
  if(lbl && lblKey) lbl.textContent = TT(lblKey, lblFb || '');
  let inp = inputId ? document.getElementById(inputId) : null;
  if(inp && phKey) inp.placeholder = TT(phKey, phFb || '');
}

function _removeOrClearEl(el){
  if(!el) return;
  if(typeof el.remove === 'function') el.remove();
  else {
    el.innerHTML = '';
    el.classList.add('hidden');
  }
}

function toggleEinvoiceFieldsByNegara(negara){
  let up = String(negara || _getEinvoiceNegaraBos() || '').trim().toUpperCase();
  let isId = up === 'ID';
  let isMy = up === 'MY';
  let myEl = document.getElementById('einvoiceFieldsMY');
  let idEl = document.getElementById('einvoiceFieldsID');
  let tutIdEl = document.getElementById('tutorialEinvoiceID');
  let tutMyEl = document.getElementById('tutorialEinvoiceMY');
  let myApiEl = document.getElementById('einvoiceMyInvoisSection');
  let idOnlyEl = document.getElementById('einvoiceIdCsvOnlyNote');
  let subWrap = document.getElementById('myinvoisSubmissionsWrap');
  let rekapHint = document.getElementById('einvoiceRekapHint');
  let tplInfo = document.getElementById('einvoiceTplInfo');
  let cardSub = document.getElementById('einvoiceCardSub');
  let helpWrap = document.getElementById('einvoiceHelpLinkWrap');
  let info = (typeof window.getEinvoiceInfoWarung === 'function')
    ? window.getEinvoiceInfoWarung(KODE)
    : (isId
      ? { negara: 'ID', jenis: 'coretax', nama: 'Coretax', helpTitle: 'Panduan Coretax', helpUrl: 'https://coretaxdjp.pajak.go.id' }
      : (isMy ? { negara: 'MY', jenis: 'myinvois', nama: 'MyInvois', helpTitle: 'Panduan MyInvois', helpUrl: 'https://myinvois.hasil.gov.my' } : { negara: '', jenis: '', nama: 'e-Invoice', helpTitle: '', helpUrl: '' }));

  let btnXml = document.getElementById('btnEinvoiceCoretaxXml');
  if(isId){
    _removeOrClearEl(myEl);
    _removeOrClearEl(tutMyEl);
    _removeOrClearEl(myApiEl);
    _removeOrClearEl(subWrap);
    if(tutIdEl) tutIdEl.classList.remove('hidden');
    _setLblPh('lblTutEinvIdBadge', null, 'einv_tut_id_badge', 'Khusus Indonesia');
    _setLblPh('lblTutEinvId1', null, 'einv_tut_id_1', 'Langkah 1: Isi NPWP dan Status PKP');
    _setLblPh('lblTutEinvId2', null, 'einv_tut_id_2', 'Langkah 2: Tekan Simpan Data Pajak');
    _setLblPh('lblTutEinvId3', null, 'einv_tut_id_3', 'Langkah 3: Unduh CSV / XML Coretax di tab e-Invoice untuk unggah ke portal DJP');
    if(idEl) idEl.classList.remove('hidden');
    if(btnXml){
      btnXml.classList.remove('hidden');
      btnXml.textContent = TT('einv_coretax_xml_id_btn', 'Unduh XML Coretax');
    }
    if(idOnlyEl){
      idOnlyEl.classList.remove('hidden');
      idOnlyEl.textContent = TT('einv_id_csv_only', 'Indonesia mendukung ekspor XML Coretax Tahap 1 untuk unggah ke portal (PJAP Host-to-Host: Tahap 2).');
    }
    _setLblPh('lblEinvIdNpwp', 'einvIdNpwp', 'einv_id_npwp', 'NPWP Kedai', 'einv_id_npwp_ph', 'Contoh: 01.234.567.8-012.000');
    _setLblPh('lblEinvIdPkp', null, 'einv_id_pkp', 'Status PKP (Pengusaha Kena Pajak)');
    if(cardSub) cardSub.textContent = TT('einv_manual_coretax_sub', 'Siap untuk e-Invoice manual (Coretax).');
    if(rekapHint) rekapHint.textContent = TT('einv_manual_coretax_csv_hint', 'CSV siap diunggah manual ke Coretax atau diberikan ke akuntan.');
    if(tplInfo) tplInfo.textContent = TT('einv_manual_coretax_tpl_info', 'Templat CSV & XML Coretax Tahap 1 (unggah portal).');
    if(helpWrap && info.helpUrl){
      helpWrap.classList.remove('hidden');
      helpWrap.innerHTML = `<a href="${escAttr(info.helpUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(info.helpTitle || (TT('einv_panduan_prefix', 'Panduan ') + info.nama))}</a>`;
    }
    _syncTombolBeliEfakturBos(false);
  } else if(isMy){
    _removeOrClearEl(idEl);
    _removeOrClearEl(tutIdEl);
    _removeOrClearEl(idOnlyEl);
    _syncTombolBeliEfakturBos(false);
    if(btnXml) btnXml.classList.add('hidden');
    if(tutMyEl) tutMyEl.classList.remove('hidden');
    _setLblPh('lblTutEinvMyBadge', null, 'einv_tut_my_badge', 'Khusus Malaysia');
    _setLblPh('lblTutEinvMy1', null, 'einv_tut_my_1', 'Langkah 1: Isi TIN, No. SSM, No. SST, Kode MSIC, Keterangan Usaha, Alamat Toko');
    _setLblPh('lblTutEinvMy2', null, 'einv_tut_my_2', 'Langkah 2: Isi API MyInvois dan Tekan Simpan Data Pajak');
    _setLblPh('lblTutEinvMy3', null, 'einv_tut_my_3', 'Langkah 3: Unduh CSV MyInvois dan cek Riwayat Pengiriman MyInvois di tab e-Invoice untuk LHDN');
    if(myEl) myEl.classList.remove('hidden');
    if(myApiEl) myApiEl.classList.remove('hidden');
    if(subWrap) subWrap.classList.remove('hidden');
    _setLblPh('lblEinvMyTin', 'einvMyTin', 'einv_my_tin', 'TIN Kedai (LHDN)', 'einv_my_tin_ph', 'Contoh: C12345678900');
    _setLblPh('lblEinvMySsm', 'einvMySsm', 'einv_my_ssm', 'No. SSM / BRN', 'einv_my_ssm_ph', 'Contoh: 202001012345');
    _setLblPh('lblEinvMySst', 'einvMySst', 'einv_my_sst', 'No. SST', 'einv_my_sst_ph', 'Contoh: W10-2401-32000001 (opsional)');
    _setLblPh('lblEinvMyMsic', 'einvMyMsic', 'einv_my_msic', 'Kode MSIC', 'einv_my_msic_ph', 'Contoh: 56101 (opsional)');
    _setLblPh('lblEinvMyBidang', 'einvMyBidang', 'einv_my_bidang', 'Keterangan Usaha', 'einv_my_bidang_ph', 'Contoh: Restoran dan kafe (opsional)');
    _setLblPh('lblEinvMyAlamat', 'einvMyAlamat', 'einv_my_alamat', 'Alamat Toko', 'einv_my_alamat_ph', 'Alamat lengkap kedai untuk CSV (opsional)');
    let subTitle = document.getElementById('einvoiceSubmissionsTitle');
    if(subTitle) subTitle.textContent = TT('einv_myinvois_log_judul', 'Riwayat Pengiriman MyInvois');
    let apiHeading = document.getElementById('einvoiceApiHeading');
    if(apiHeading) apiHeading.textContent = TT('einv_myinvois_judul', 'API MyInvois (Malaysia)');
    let apiSub = document.getElementById('einvoiceApiSub');
    if(apiSub) apiSub.textContent = TT('einv_myinvois_sub', 'Kredensial disimpan terenkripsi dan tidak pernah ditampilkan kembali secara penuh.');
    _setLblPh('lblMyinvoisMode', null, 'einv_myinvois_mode', 'Mode Lingkungan');
    _setLblPh('lblMyinvoisTin', 'myinvoisTin', 'einv_my_tin', 'TIN Kedai (LHDN)', 'einv_my_tin_ph', 'Contoh: C12345678900');
    _setLblPh('lblMyinvoisClientId', 'myinvoisClientId', 'einv_myinvois_client_id', 'Client ID', 'einv_myinvois_client_id_ph', 'Masukkan Client ID MyInvois');
    _setLblPh('lblMyinvoisClientSecret', 'myinvoisClientSecret', 'einv_myinvois_client_secret', 'Client Secret', 'einv_myinvois_client_secret_ph', 'Masukkan Client Secret MyInvois');
    let btnMy = document.getElementById('btnSimpanMyInvois');
    if(btnMy) btnMy.textContent = TT('einv_myinvois_simpan_btn', 'Simpan Kredensial MyInvois');
    let sigNote = document.getElementById('myinvoisSigNote');
    if(sigNote && !sigNote.textContent.trim()){
      sigNote.textContent = TT('einv_myinvois_sig_note', 'Catatan v1.1: Tanda tangan digital dokumen X.509 (.p12/.pfx dari CA berlisensi Malaysia) belum tersedia di server ini. Pengiriman memakai struktur UBL 2.1 v1.0 tanpa tanda tangan palsu.');
    }
    if(cardSub) cardSub.textContent = TT('einv_manual_myinvois_sub', 'Siap untuk e-Invoice manual (MyInvois).');
    if(rekapHint) rekapHint.textContent = TT('einv_manual_myinvois_csv_hint', 'CSV siap diunggah manual ke MyInvois atau diberikan ke akuntan.');
    if(tplInfo) tplInfo.textContent = TT('einv_manual_myinvois_tpl_info', 'Templat CSV resmi MyInvois. Kolom tanpa data dibiarkan kosong.');
    if(helpWrap && info.helpUrl){
      helpWrap.classList.remove('hidden');
      helpWrap.innerHTML = `<a href="${escAttr(info.helpUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(info.helpTitle || (TT('einv_panduan_prefix', 'Panduan ') + info.nama))}</a>`;
    }
  } else {
    if(myEl) myEl.classList.add('hidden');
    if(idEl) idEl.classList.add('hidden');
    if(tutIdEl) tutIdEl.classList.add('hidden');
    if(tutMyEl) tutMyEl.classList.add('hidden');
    if(myApiEl) myApiEl.classList.add('hidden');
    if(idOnlyEl) idOnlyEl.classList.add('hidden');
    if(subWrap) subWrap.classList.add('hidden');
    if(helpWrap) helpWrap.classList.add('hidden');
    _syncTombolBeliEfakturBos(false);
  }
}

async function muatEinvoiceConfigBos(){
  if(!KODE) return null;
  try{
    let res = await apiPost('/api/einvoice/config-get', { kode_warung: KODE });
    if(res && res.ok){
      einvoiceConfigBos = res;
      toggleEinvoiceFieldsByNegara(res.negara);
      let pi = res.pajak_identitas || { my: {}, id: {} };
      let elMyTin = document.getElementById('einvMyTin'); if(elMyTin) elMyTin.value = (pi.my && pi.my.tin) || '';
      let elMySsm = document.getElementById('einvMySsm'); if(elMySsm) elMySsm.value = (pi.my && pi.my.ssm_brn) || '';
      let elMySst = document.getElementById('einvMySst'); if(elMySst) elMySst.value = (pi.my && pi.my.sst_no) || '';
      let elMyMsic = document.getElementById('einvMyMsic'); if(elMyMsic) elMyMsic.value = (pi.my && pi.my.msic_code) || '';
      let elMyBidang = document.getElementById('einvMyBidang'); if(elMyBidang) elMyBidang.value = (pi.my && pi.my.business_activity_desc) || '';
      let elMyAlamat = document.getElementById('einvMyAlamat'); if(elMyAlamat) elMyAlamat.value = (pi.my && pi.my.alamat) || '';
      let elIdNpwp = document.getElementById('einvIdNpwp'); if(elIdNpwp) elIdNpwp.value = (pi.id && pi.id.npwp) || '';
      let elIdPkp = document.getElementById('einvIdPkp'); if(elIdPkp) elIdPkp.value = (pi.id && pi.id.pkp) ? '1' : '0';
      let warnEl = document.getElementById('einvoiceTaxIdWarning');
      if(warnEl){
        let tw = res.tax_id_warning;
        if(tw && tw.message){
          warnEl.textContent = TT('einv_warn_format_lama', 'Peringatan format lama') + ': ' + tw.message + (tw.value ? (' (' + tw.value + ')') : '');
          warnEl.classList.remove('hidden');
        }else{
          warnEl.textContent = '';
          warnEl.classList.add('hidden');
        }
      }
      let infoEl = document.getElementById('einvoicePajakInfo');
      if(infoEl){
        if(res.negara === 'ID'){
          infoEl.textContent = (pi.id && pi.id.npwp ? ('NPWP: ' + pi.id.npwp + ' • ') : '') + ((pi.id && pi.id.pkp) ? TT('einv_pkp_ya', 'PKP') : TT('einv_pkp_tidak', 'Bukan PKP'));
        }else{
          let parts = [];
          if(pi.my && pi.my.tin) parts.push('TIN: ' + pi.my.tin);
          if(pi.my && pi.my.ssm_brn) parts.push('SSM/BRN: ' + pi.my.ssm_brn);
          if(pi.my && pi.my.sst_no) parts.push('SST: ' + pi.my.sst_no);
          if(pi.my && pi.my.msic_code) parts.push('MSIC: ' + pi.my.msic_code);
          infoEl.textContent = parts.length ? parts.join(' • ') : '-';
        }
      }
      return res;
    }
  }catch(e){
    let infoEl = document.getElementById('einvoicePajakInfo');
    if(infoEl) infoEl.textContent = (e && e.message) || TT('gagal', 'Gagal');
  }
  return null;
}

async function simpanEinvoicePajakBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanEinvoicePajak');
  let neg = _getEinvoiceNegaraBos();
  let payload = { kode_warung: KODE };
  if(neg === 'ID'){
    payload.jenis = 'coretax';
    payload.id = {
      npwp: ((document.getElementById('einvIdNpwp') || {}).value || '').trim(),
      pkp: ((document.getElementById('einvIdPkp') || {}).value || '0') === '1',
    };
  } else {
    payload.jenis = 'myinvois';
    payload.my = {
      tin: ((document.getElementById('einvMyTin') || {}).value || '').trim(),
      ssm_brn: ((document.getElementById('einvMySsm') || {}).value || '').trim(),
      sst_no: ((document.getElementById('einvMySst') || {}).value || '').trim(),
      msic_code: ((document.getElementById('einvMyMsic') || {}).value || '').trim(),
      business_activity_desc: ((document.getElementById('einvMyBidang') || {}).value || '').trim(),
      alamat: ((document.getElementById('einvMyAlamat') || {}).value || '').trim(),
    };
  }
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/einvoice/config-save', payload);
    if(!res || !res.ok) throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    await muatEinvoiceConfigBos();
    tampilFeedbackBos('success', TT('einv_simpan_ok', 'Data pajak kedai disimpan.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

function _isLaporanLanjutanAktifEinv(){
  return (typeof isLaporanAktifBos === 'function') ? Boolean(isLaporanAktifBos()) : true;
}
function _isMyInvoisAktifEinv(){
  return (typeof isMyInvoisAktifBos === 'function') ? Boolean(isMyInvoisAktifBos()) : true;
}
function _isEfakturAktifEinv(){
  return (typeof isEfakturAktifBos === 'function') ? Boolean(isEfakturAktifBos()) : true;
}
function _bolehTampilTombolBeliEfakturBos(){
  if(_getEinvoiceNegaraBos() !== 'ID') return false;
  if(typeof LISENSI === 'undefined' || !LISENSI) return false;
  let tier = (typeof getTierAktifBosCore === 'function')
    ? getTierAktifBosCore()
    : (window.normalizeTierWarung ? window.normalizeTierWarung(LISENSI.tier, KODE) : String(LISENSI.tier || '').trim().toUpperCase());
  if(tier !== 'RM 29') return false;
  if(typeof isTrialExpired === 'function' && isTrialExpired()) return false;
  if(typeof isSetupBranch === 'function' && isSetupBranch()) return false;
  if(_isEfakturAktifEinv()) return false;
  return true;
}
function _buildHtmlBeliEfakturBos(){
  let url = 'tambahan.html?' + (KODE ? ('kode=' + encodeURIComponent(KODE) + '&') : '') + 'addon=efaktur';
  let txtInfo = TT('einv_addon_terkunci_a', 'Fitur ini memerlukan ') + 'e-Faktur' + TT('einv_addon_terkunci_b', ' (30 hari) atau paket Pro.');
  let txtBtn = TT('lap_lanjutan_buka_btn', 'Buka Halaman Tambah Fitur');
  return `<div style="display:flex;flex-direction:column;gap:8px;align-items:flex-start">
    <span>${esc(txtInfo)}</span>
    <a class="btn-primary bos-btn-34" style="display:inline-flex;align-items:center;padding:6px 12px;font-size:12px;text-decoration:none" href="${escAttr(url)}">${esc(txtBtn)}</a>
  </div>`;
}
function _syncTombolBeliEfakturBos(highlight){
  if(typeof document === 'undefined') return;
  let boleh = _bolehTampilTombolBeliEfakturBos();
  let targets = [
    { id: 'einvoiceEfakturBeliBox', anchorId: 'einvoiceIdCsvOnlyNote' },
    { id: 'einvoiceEfakturRekapBeliBox', anchorId: 'einvoiceTplInfo' },
  ];
  for(let i = 0; i < targets.length; i++){
    let t = targets[i];
    let box = document.getElementById(t.id);
    if(!boleh){
      if(box && box.parentNode) box.parentNode.removeChild(box);
      continue;
    }
    let anchor = document.getElementById(t.anchorId);
    if(!anchor || !anchor.parentNode) continue;
    if(!box){
      box = document.createElement('div');
      box.id = t.id;
      box.className = 'no-print';
      box.style.cssText = 'margin-top:8px;padding:8px 10px;border-radius:8px;background:#f8fafc;color:#475569;font-size:12px;border:1px solid var(--line-soft)';
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }
    box.innerHTML = _buildHtmlBeliEfakturBos();
    if(highlight && box.style){
      box.style.borderColor = '#f97316';
    }
  }
}
function _tampilKunciAddonEinv(label){
  let msg = TT('einv_addon_terkunci_a', 'Fitur ') + label + TT('einv_addon_terkunci_b', ' terkunci. Aktifkan di halaman Tambah Fitur atau naik ke paket Pro.');
  if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', msg);
  if(label === 'e-Faktur') _syncTombolBeliEfakturBos(true);
  return msg;
}
async function muatMyInvoisConfigBos(){
  if(!KODE || !_isEinvoiceMalaysia()) return null;
  if(!_isMyInvoisAktifEinv()){
    let infoEl = document.getElementById('myinvoisConfigInfo');
    if(infoEl) infoEl.textContent = TT('einv_myinvois_terkunci', 'MyInvois (RM 5/bln) belum aktif.');
    return null;
  }
  try{
    let res = await apiPost('/api/einvoice/myinvois-config-get', { kode_warung: KODE });
    if(res && res.ok){
      myinvoisConfigBos = res;
      toggleEinvoiceFieldsByNegara(res.negara);
      let cfg = res.config || {};
      let modeEl = document.getElementById('myinvoisMode');
      if(modeEl) modeEl.value = cfg.mode === 'production' ? 'production' : 'sandbox';
      let tinEl = document.getElementById('myinvoisTin');
      if(tinEl) tinEl.value = cfg.tin || '';
      let cidEl = document.getElementById('myinvoisClientId');
      if(cidEl) cidEl.value = '';
      let secEl = document.getElementById('myinvoisClientSecret');
      if(secEl) secEl.value = '';
      let cidHint = document.getElementById('myinvoisClientIdHint');
      if(cidHint) cidHint.textContent = cfg.has_client_id ? TT('einv_myinvois_tersimpan', 'Sudah tersimpan — kosongkan jika tidak diubah.') : TT('einv_myinvois_belum_simpan', 'Belum tersimpan.');
      let secHint = document.getElementById('myinvoisClientSecretHint');
      if(secHint) secHint.textContent = cfg.has_client_secret ? TT('einv_myinvois_tersimpan', 'Sudah tersimpan — kosongkan jika tidak diubah.') : TT('einv_myinvois_belum_simpan', 'Belum tersimpan.');
      let warnEl = document.getElementById('myinvoisTinWarning');
      if(warnEl){
        if(cfg.tin_warning){
          warnEl.textContent = TT('einv_warn_format_lama', 'Peringatan format lama') + ': ' + cfg.tin_warning;
          warnEl.classList.remove('hidden');
        }else{
          warnEl.textContent = '';
          warnEl.classList.add('hidden');
        }
      }
      let infoEl = document.getElementById('myinvoisConfigInfo');
      if(infoEl){
        let modeLbl = cfg.mode === 'production' ? 'Production' : 'Sandbox';
        let statusLbl = cfg.terkonfigurasi ? TT('einv_myinvois_siap', 'Siap digunakan') : TT('einv_myinvois_belum_lengkap', 'Belum lengkap');
        infoEl.textContent = modeLbl + ' • ' + statusLbl + (cfg.tin ? (' • TIN: ' + cfg.tin) : '');
      }
      let sigEl = document.getElementById('myinvoisSigNote');
      if(sigEl && cfg.signature_note){
        sigEl.textContent = cfg.signature_note;
      }
      return res;
    }
  }catch(e){
    let infoEl = document.getElementById('myinvoisConfigInfo');
    if(infoEl) infoEl.textContent = (e && e.message) || TT('gagal', 'Gagal');
  }
  return null;
}

async function simpanMyInvoisConfigBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanMyInvois');
  if(!_isMyInvoisAktifEinv()){
    _tampilKunciAddonEinv('MyInvois');
    return;
  }
  let mode = ((document.getElementById('myinvoisMode') || {}).value || 'sandbox').trim();
  let tin = ((document.getElementById('myinvoisTin') || {}).value || '').trim();
  let clientId = ((document.getElementById('myinvoisClientId') || {}).value || '').trim();
  let clientSecret = ((document.getElementById('myinvoisClientSecret') || {}).value || '').trim();
  setBtnBusy(btn, true, TT('bos_menyimpan', 'Menyimpan...'));
  try{
    let payload = { kode_warung: KODE, mode, tin };
    if(clientId) payload.client_id = clientId;
    if(clientSecret) payload.client_secret = clientSecret;
    let res = await apiPost('/api/einvoice/myinvois-config-save', payload);
    if(!res || !res.ok) throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    await muatMyInvoisConfigBos();
    tampilFeedbackBos('success', TT('einv_myinvois_simpan_ok', 'Kredensial MyInvois disimpan.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    setBtnBusy(btn, false);
  }
}

function teksCariMyInvoisSub(s){
  let st = String((s && s.status) || '');
  return [
    s && s.no_struk,
    st,
    TT('einv_myinvois_st_' + st, st || '-'),
    s && s.mode,
    s && s.uuid,
    s && s.submission_uid,
    s && s.error_message,
  ].map(v => String(v || '')).join(' ').toLowerCase();
}
function renderMyInvoisSubmissionsBos(rows){
  let box = document.getElementById('myinvoisSubmissionsList');
  if(!box) return;
  let barEl = document.getElementById('barCariMyInvoisLog');
  let aksiEl = document.getElementById('aksiLipatMyInvoisLog');
  let metaEl = document.getElementById('metaMyInvoisLog');
  let btnEl = document.getElementById('btnToggleMyInvoisLog');
  let closeBtnEl = document.getElementById('btnTutupMyInvoisLog');
  let lipat = KMRiwayatLipat;
  let all = Array.isArray(rows) ? rows : myinvoisSubmissionsBos;
  if(!Array.isArray(all)) all = [];
  if(Array.isArray(rows)) myinvoisSubmissionsBos = rows;
  let total = all.length;
  let st = lipat.hitung(total, 0, _myinvoisLogExpanded, TT);
  if(!total){
    box.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('einv_myinvois_log_kosong', 'Belum ada pengiriman MyInvois.'))}</div>`;
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let q = String(_myinvoisLogQuery || '').trim().toLowerCase();
  let filtered = q ? all.filter(s => teksCariMyInvoisSub(s).includes(q)) : all;
  let filteredTotal = filtered.length;
  st = lipat.hitung(total, filteredTotal, _myinvoisLogExpanded, TT);
  if(!filteredTotal){
    box.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('riwayat_einv_cari_kosong', 'Tidak ada pengiriman yang cocok'))}. ${esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.'))}</div>`;
    lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
    return;
  }
  let tampil = filtered.slice(0, st.limit);
  box.innerHTML = tampil.map(s => {
    let st = String(s.status || '');
    let stLbl = TT('einv_myinvois_st_' + st, st || '-');
    let bg = st === 'valid' ? '#dcfce7' : (st === 'submitted' ? '#e0f2fe' : (st === 'failed' ? '#fee2e2' : '#f1f5f9'));
    let fg = st === 'valid' ? '#166534' : (st === 'submitted' ? '#075985' : (st === 'failed' ? '#991b1b' : '#475569'));
    let linkHtml = _isSafeHttpUrl(s.validation_url)
      ? ` <a href="${escAttr(s.validation_url)}" target="_blank" rel="noopener noreferrer" style="font-size:11px;text-decoration:underline">${esc(TT('einv_myinvois_lihat_validasi', 'Tautan Validasi'))}</a>`
      : '';
    let uuidLine = s.uuid ? `<div class="muted num" style="font-size:11px">UUID: ${esc(s.uuid)}${s.submission_uid ? (' • UID: ' + esc(s.submission_uid)) : ''}${linkHtml}</div>` : '';
    let errLine = (st === 'failed' && s.error_message) ? `<div style="font-size:11px;color:#b91c1c;margin-top:2px">${esc(s.error_message)}</div>` : '';
    let retryBtn = st === 'failed'
      ? `<button type="button" class="btn-ghost no-print bos-btn-26" style="padding:2px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(s.no_struk || '')))}, this)">${esc(TT('einv_myinvois_kirim_ulang_btn', 'Kirim Ulang'))}</button>`
      : '';
    return `<div class="list-item riwayat-lipat-item" style="justify-content:space-between;align-items:flex-start;padding:6px 8px;gap:8px">
      <div style="min-width:0">
        <div><b class="num">${esc(s.no_struk || '-')}</b> <span class="tag" style="font-size:10px;background:${bg};color:${fg}">${esc(stLbl)}</span> <span class="muted" style="font-size:10.5px">${esc(s.mode || 'sandbox')}</span></div>
        ${uuidLine}
        ${errLine}
      </div>
      <div style="flex-shrink:0">${retryBtn}</div>
    </div>`;
  }).join('');
  lipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function cariMyInvoisSubmissionsBos(val){
  let next = String(val || '');
  if(next.trim().toLowerCase() !== String(_myinvoisLogQuery || '').trim().toLowerCase()){
    _myinvoisLogExpanded = KMRiwayatLipat.tutup();
  }
  _myinvoisLogQuery = next;
  renderMyInvoisSubmissionsBos(myinvoisSubmissionsBos);
}
function toggleLipatMyInvoisSubmissionsBos(){
  _myinvoisLogExpanded = KMRiwayatLipat.lanjut(_myinvoisLogExpanded);
  renderMyInvoisSubmissionsBos(myinvoisSubmissionsBos);
}
function tutupLipatMyInvoisSubmissionsBos(){
  _myinvoisLogExpanded = KMRiwayatLipat.tutup();
  renderMyInvoisSubmissionsBos(myinvoisSubmissionsBos);
}

async function muatMyInvoisSubmissionsBos(){
  if(!KODE || !_isEinvoiceMalaysia()) return [];
  if(!_isMyInvoisAktifEinv()){
    let box = document.getElementById('myinvoisSubmissionsList');
    if(box){
      let url = 'tambahan.html' + (KODE ? ('?kode=' + encodeURIComponent(KODE)) : '');
      box.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('einv_myinvois_terkunci', 'MyInvois (RM 5/bln) belum aktif.'))} <a href="${escAttr(url)}" style="text-decoration:underline">${esc(TT('lap_lanjutan_buka_btn', 'Buka Halaman Tambah Fitur'))}</a></div>`;
    }
    return [];
  }
  try{
    let res = await apiPost('/api/einvoice/myinvois-submissions', { kode_warung: KODE, limit: 50 });
    if(res && res.ok && Array.isArray(res.rows)){
      myinvoisSubmissionsBos = res.rows;
      renderMyInvoisSubmissionsBos(res.rows);
      if(einvoiceRekapBos && einvoiceRekapBos.ok) renderEinvoiceRekapBos(einvoiceRekapBos);
      return res.rows;
    }
  }catch(_){}
  return [];
}

async function kirimMyInvoisBos(noStruk, btnEl){
  let cleanStruk = String(noStruk || '').trim();
  if(!KODE || !cleanStruk) return;
  if(!_isMyInvoisAktifEinv()){
    _tampilKunciAddonEinv('MyInvois');
    return;
  }
  if(btnEl) setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/myinvois-send', { kode_warung: KODE, no_struk: cleanStruk });
    await muatMyInvoisSubmissionsBos();
    if(!res || !res.ok){
      throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    }
    tampilFeedbackBos('success', TT('einv_myinvois_kirim_ok', 'Dokumen berhasil dikirim ke MyInvois.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btnEl);
  }finally{
    if(btnEl) setBtnBusy(btnEl, false);
  }
}

async function muatEinvoiceReminderBos(){
  let banner = document.getElementById('bannerEinvoiceReminder');
  if(!KODE || !banner) return null;
  try{
    let res = await apiPost('/api/einvoice/reminder', { kode_warung: KODE });
    einvoiceReminderBos = res;
    if(res && res.ok && res.show){
      let txt = document.getElementById('bannerEinvoiceReminderText');
      if(txt){
        let tpl = TT('einv_ingat_desc', 'Rekap e-Invoice bulan lalu ({bulan}) belum diunduh. Silakan unduh CSV sebelum tanggal 7.');
        txt.textContent = tpl.replace('{bulan}', res.bulan_lalu || '-');
      }
      banner.classList.remove('hidden');
    }else{
      banner.classList.add('hidden');
    }
    return res;
  }catch(_){
    banner.classList.add('hidden');
    return null;
  }
}

function _renderEinvoiceReceiptListHtml(items, emptyText, isSeparated){
  if(!Array.isArray(items) || !items.length){
    return `<div class="riwayat-lipat-kosong muted" style="font-size:12.5px">${esc(emptyText)}</div>`;
  }
  let isMy = _isEinvoiceMalaysia();
  let subMap = isMy ? _myinvoisStatusByStruk() : new Map();
  return items.map(r => {
    let badges = '';
    if(isSeparated){
      if(isMy && r.einvoice_wajib){
        badges += ` <span class="tag" style="font-size:10px;background:#fef2f2;color:#b91c1c">${esc(TT('einv_rekap_alasan_wajib', 'Wajib > RM10.000'))}</span>`;
      }
      if(r.einvoice_minta){
        badges += ` <span class="tag" style="font-size:10px;background:#eef2ff;color:#3730a3">${esc(TT('einv_rekap_alasan_minta', 'Diminta'))}</span>`;
      }
    }
    let myinvoisHtml = '';
    if(isMy && r.no_struk && !r.is_legacy_no_struk){
      let sub = subMap.get(String(r.no_struk));
      if(sub){
        let st = String(sub.status || '');
        let stLbl = TT('einv_myinvois_st_' + st, st);
        let bg = st === 'valid' ? '#dcfce7' : (st === 'submitted' ? '#e0f2fe' : (st === 'failed' ? '#fee2e2' : '#f1f5f9'));
        let fg = st === 'valid' ? '#166534' : (st === 'submitted' ? '#075985' : (st === 'failed' ? '#991b1b' : '#475569'));
        badges += ` <span class="tag" style="font-size:10px;background:${bg};color:${fg}">${esc(stLbl)}</span>`;
        if(st === 'failed'){
          let errPart = sub.error_message ? `<span style="color:#b91c1c;font-size:11px"> • ${esc(sub.error_message)}</span>` : '';
          myinvoisHtml = `<div style="margin-top:3px"><button type="button" class="btn-ghost no-print bos-btn-24" style="padding:1px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(r.no_struk)))}, this)">${esc(TT('einv_myinvois_kirim_ulang_btn', 'Kirim Ulang'))}</button>${errPart}</div>`;
        }else if(sub.uuid){
          let linkPart = _isSafeHttpUrl(sub.validation_url)
            ? ` • <a href="${escAttr(sub.validation_url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(TT('einv_myinvois_lihat_validasi', 'Tautan Validasi'))}</a>`
            : '';
          myinvoisHtml = `<div class="muted num" style="font-size:10.5px;margin-top:2px">UUID: ${esc(sub.uuid)}${linkPart}</div>`;
        }
      }else{
        myinvoisHtml = `<div style="margin-top:3px"><button type="button" class="btn-ghost no-print bos-btn-24" style="padding:1px 8px;font-size:11px" onclick="kirimMyInvoisBos(${esc(JSON.stringify(String(r.no_struk)))}, this)">${esc(TT('einv_myinvois_kirim_btn', 'Kirim MyInvois'))}</button></div>`;
      }
    }
    let pembeliLine = '';
    if(r.pembeli && (r.pembeli.nama || r.pembeli.tax_id || r.pembeli.hp)){
      let pParts = [];
      if(r.pembeli.nama) pParts.push(r.pembeli.nama);
      if(r.pembeli.tax_id) pParts.push(r.pembeli.tax_id);
      if(r.pembeli.hp) pParts.push(r.pembeli.hp);
      if(r.pembeli.alamat) pParts.push(r.pembeli.alamat);
      pembeliLine = `<div class="muted" style="font-size:11.5px;margin-top:2px">${esc(pParts.join(' • '))}</div>`;
    }
    let pajakTxt = r.pajak_sen > 0 ? (` • ${esc(r.pajak_label || 'Pajak')} ${esc(FM(r.pajak))}`) : '';
    return `<div class="list-item" style="justify-content:space-between;align-items:flex-start;padding:6px 8px;gap:8px">
      <div style="min-width:0">
        <div><b class="num">${esc(r.no_struk)}</b> <span class="muted" style="font-size:11.5px">${esc(r.tanggal)}</span>${badges}</div>
        ${pembeliLine}
        ${myinvoisHtml}
      </div>
      <div style="text-align:right;white-space:nowrap">
        <b class="num">${esc(FM(r.total))}</b>
        <div class="muted num" style="font-size:11px">${esc(r.bayar || '-')}${pajakTxt}</div>
      </div>
    </div>`;
  }).join('');
}

function renderEinvoiceRekapBos(data){
  let body = document.getElementById('einvoiceRekapBody');
  let stEl = document.getElementById('einvoiceRekapStatus');
  if(!body) return;
  if(!data || !data.ok){
    body.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('einv_rekap_kosong', 'Belum ada struk selesai pada bulan ini.'))}</div>`;
    return;
  }
  if(stEl){
    if(data.downloaded_at){
      stEl.textContent = TT('einv_rekap_sudah_dl', 'CSV diunduh pada') + ' ' + formatWaktuRiwayatStok(data.downloaded_at);
    }else{
      stEl.textContent = TT('einv_rekap_belum_dl', 'CSV bulan ini belum diunduh.');
    }
  }
  let con = data.consolidated || { jumlah_struk: 0, total_penjualan: 0, total_pajak: 0, items: [] };
  let ind = data.individual || { jumlah_struk: 0, total_penjualan: 0, total_pajak: 0, items: [] };
  body.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:10px">
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_total_jual', 'Total Penjualan'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_penjualan))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_total_pajak', 'Total Pajak'))}</small><div class="num" style="font-weight:800">${esc(FM(data.total_pajak))}</div></div>
      <div style="padding:8px;border:1px solid var(--line-soft);border-radius:8px"><small class="muted">${esc(TT('einv_rekap_jml_struk', 'Jml Struk'))}</small><div class="num" style="font-weight:800">${esc(String(data.jumlah_struk || 0))}</div></div>
    </div>
    <div style="margin-top:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
        <b style="font-size:13px">${esc(TT('einv_rekap_terpisah', 'Permintaan / Wajib e-Invoice (Terpisah)'))}</b>
        <span class="tag num" style="font-size:11px">${esc(String(ind.jumlah_struk || 0))} • ${esc(FM(ind.total_penjualan || 0))}</span>
      </div>
      <div>${_renderEinvoiceReceiptListHtml(ind.items, TT('einv_rekap_terpisah_kosong', 'Tidak ada permintaan atau transaksi wajib e-Invoice pada bulan ini.'), true)}</div>
    </div>
    <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line-soft)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
        <b style="font-size:13px">${esc(TT('einv_rekap_gabungan', 'Rekap Gabungan'))}</b>
        <span class="tag num" style="font-size:11px">${esc(String(con.jumlah_struk || 0))} • ${esc(FM(con.total_penjualan || 0))}</span>
      </div>
      <div>${_renderEinvoiceReceiptListHtml(con.items, TT('einv_rekap_gabungan_kosong', 'Tidak ada struk gabungan pada bulan ini.'), false)}</div>
    </div>
  `;
}

async function muatEinvoiceRekapBos(bulanArg){
  if(!KODE) return null;
  let inp = document.getElementById('einvoiceBulanInput');
  let bulan = (bulanArg && /^\d{4}-\d{2}$/.test(bulanArg)) ? bulanArg : ((inp && inp.value) || _defaultBulanEinvoice());
  if(inp && !inp.value) inp.value = bulan;
  try{
    let res = await apiPost('/api/einvoice/rekap', { kode_warung: KODE, bulan });
    einvoiceRekapBos = res;
    renderEinvoiceRekapBos(res);
    return res;
  }catch(e){
    let body = document.getElementById('einvoiceRekapBody');
    if(body) body.innerHTML = `<p class="muted text-danger" style="margin:0">${esc((e && e.message) || TT('gagal', 'Gagal'))}</p>`;
    return null;
  }
}

async function unduhEinvoiceCsvBos(bulanArg, btnEl){
  let btn = resolveActionBtn(btnEl, 'btnEinvoiceCsv');
  if(!_isLaporanLanjutanAktifEinv()){
    _tampilKunciAddonEinv('Laporan Lanjutan');
    return;
  }
  let inp = document.getElementById('einvoiceBulanInput');
  let bulan = (bulanArg && /^\d{4}-\d{2}$/.test(bulanArg)) ? bulanArg : ((inp && inp.value) || _defaultBulanEinvoice());
  if(btn) setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/rekap-csv', { kode_warung: KODE, bulan });
    if(!res || !res.ok || typeof res.csv !== 'string') throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    let blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = res.filename || ('einvoice-' + bulan + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
    await Promise.all([muatEinvoiceRekapBos(bulan), muatEinvoiceReminderBos()]);
    tampilFeedbackBos('success', TT('einv_rekap_csv_ok', 'CSV rekap e-Invoice berhasil diunduh.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    if(btn) setBtnBusy(btn, false);
  }
}

async function unduhEinvoiceTemplateCsvBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnEinvoiceTplCsv');
  let isId = _getEinvoiceNegaraBos() === 'ID';
  if(isId ? !_isEfakturAktifEinv() : !_isMyInvoisAktifEinv()){
    _tampilKunciAddonEinv(isId ? 'e-Faktur' : 'MyInvois');
    return;
  }
  let def = _defaultTanggalEinvoice();
  let inpAwal = document.getElementById('einvoiceTglAwal');
  let inpAkhir = document.getElementById('einvoiceTglAkhir');
  let tglAwal = ((inpAwal && inpAwal.value) || def.awal).trim();
  let tglAkhir = ((inpAkhir && inpAkhir.value) || def.akhir).trim();
  if(inpAwal && !inpAwal.value) inpAwal.value = tglAwal;
  if(inpAkhir && !inpAkhir.value) inpAkhir.value = tglAkhir;
  if(btn) setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/export-template-csv', { kode_warung: KODE, tanggal_awal: tglAwal, tanggal_akhir: tglAkhir });
    if(!res || !res.ok || typeof res.csv !== 'string') throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    let blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = res.filename || ('einvoice-' + (res.template || 'official') + '.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
    tampilFeedbackBos('success', TT('einv_tpl_csv_ok', 'CSV templat resmi berhasil diunduh.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    if(btn) setBtnBusy(btn, false);
  }
}

async function unduhEinvoiceCoretaxXmlBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnEinvoiceCoretaxXml');
  if(!_isEfakturAktifEinv()){
    _tampilKunciAddonEinv('e-Faktur');
    return;
  }
  let def = _defaultTanggalEinvoice();
  let inpAwal = document.getElementById('einvoiceTglAwal');
  let inpAkhir = document.getElementById('einvoiceTglAkhir');
  let tglAwal = ((inpAwal && inpAwal.value) || def.awal).trim();
  let tglAkhir = ((inpAkhir && inpAkhir.value) || def.akhir).trim();
  if(inpAwal && !inpAwal.value) inpAwal.value = tglAwal;
  if(inpAkhir && !inpAkhir.value) inpAkhir.value = tglAkhir;
  if(btn) setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/einvoice/export-coretax-xml', { kode_warung: KODE, tanggal_awal: tglAwal, tanggal_akhir: tglAkhir });
    if(!res || !res.ok || typeof res.xml !== 'string') throw new Error((res && res.error) || TT('gagal', 'Gagal'));
    let blob = new Blob([res.xml], { type: 'application/xml;charset=utf-8;' });
    let url = URL.createObjectURL(blob);
    let a = document.createElement('a');
    a.href = url;
    a.download = res.filename || 'efaktur-coretax.xml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
    tampilFeedbackBos('success', TT('einv_coretax_xml_ok', 'XML Coretax Tahap 1 berhasil diunduh.'));
  }catch(e){
    tanganiErrorBos(e, TT('gagal', 'Gagal'), btn);
  }finally{
    if(btn) setBtnBusy(btn, false);
  }
}

async function unduhEinvoiceBulanLaluDariBanner(btnEl){
  let bl = einvoiceReminderBos && einvoiceReminderBos.bulan_lalu;
  if(!bl) return;
  let inp = document.getElementById('einvoiceBulanInput');
  if(inp) inp.value = bl;
  await unduhEinvoiceCsvBos(bl, btnEl);
}

async function muatEinvoiceBos(){
  let def = _defaultTanggalEinvoice();
  let inpAwal = document.getElementById('einvoiceTglAwal');
  let inpAkhir = document.getElementById('einvoiceTglAkhir');
  if(inpAwal && !inpAwal.value) inpAwal.value = def.awal;
  if(inpAkhir && !inpAkhir.value) inpAkhir.value = def.akhir;
  let initialNeg = _getEinvoiceNegaraBos();
  if(initialNeg) toggleEinvoiceFieldsByNegara(initialNeg);
  await Promise.all([
    muatEinvoiceConfigBos(),
    muatEinvoiceReminderBos(),
    muatEinvoiceRekapBos(),
  ]);
  if(_isEinvoiceMalaysia()){
    await Promise.all([muatMyInvoisConfigBos(), muatMyInvoisSubmissionsBos()]);
  } else {
    _syncTombolBeliEfakturBos(false);
  }
}

if(typeof window !== 'undefined'){
  window.toggleEinvoiceFieldsByNegara = toggleEinvoiceFieldsByNegara;
  window.muatEinvoiceConfigBos = muatEinvoiceConfigBos;
  window.simpanEinvoicePajakBos = simpanEinvoicePajakBos;
  window.muatMyInvoisConfigBos = muatMyInvoisConfigBos;
  window.simpanMyInvoisConfigBos = simpanMyInvoisConfigBos;
  window.muatMyInvoisSubmissionsBos = muatMyInvoisSubmissionsBos;
  window.renderMyInvoisSubmissionsBos = renderMyInvoisSubmissionsBos;
  window.cariMyInvoisSubmissionsBos = cariMyInvoisSubmissionsBos;
  window.toggleLipatMyInvoisSubmissionsBos = toggleLipatMyInvoisSubmissionsBos;
  window.tutupLipatMyInvoisSubmissionsBos = tutupLipatMyInvoisSubmissionsBos;
  window.kirimMyInvoisBos = kirimMyInvoisBos;
  window.muatEinvoiceReminderBos = muatEinvoiceReminderBos;
  window.muatEinvoiceRekapBos = muatEinvoiceRekapBos;
  window.unduhEinvoiceCsvBos = unduhEinvoiceCsvBos;
  window.unduhEinvoiceTemplateCsvBos = unduhEinvoiceTemplateCsvBos;
  window.unduhEinvoiceCoretaxXmlBos = unduhEinvoiceCoretaxXmlBos;
  window.unduhEinvoiceBulanLaluDariBanner = unduhEinvoiceBulanLaluDariBanner;
  window.muatEinvoiceBos = muatEinvoiceBos;
}

