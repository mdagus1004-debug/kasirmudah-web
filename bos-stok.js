// Modul Ruang Stok, Bahan Baku, Riwayat Stok, Resep, Tukar Cara Stok, & Periksa Pagi (dipisah dari bos.js, dimuat bertahap lewat ensureBosStokLoaded)
let stokRiwayatSemuaRows = [];
const STOK_RIWAYAT_LIPAT_LIMIT = 5;
let stokRiwayatSemuaExpanded = 5;
let stokRiwayatSemuaQuery = '';
let stokMenuRiwayatOpenId = '';
let stokMenuRiwayatCache = {};
let stokMenuRiwayatExpanded = {};
let stokMenuRiwayatQuery = {};
let stokBahanRiwayatOpenId = '';
let stokBahanRiwayatCache = {};
let stokBahanRiwayatExpanded = {};
let stokBahanRiwayatQuery = {};
let stokSheetState = { target: 'menu', mode: '', id: '', menuId: '' };
let rincianSheetState = { menuId: '', namaMenu: '', rows: [] };
let _stokLoading = false;
let _stokNeedReload = false;
let stokSubTabAktif = 'porsi';

function getSatuanSekeluargaLayar(v){
  let s = normalisasiSatuanLayar(v);
  if(!s) return [];
  if(!Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, s)) return [s];
  let kel = SATUAN_BAHAN_INFO[s].keluarga;
  return SATUAN_BAHAN_LIST.filter(u => SATUAN_BAHAN_INFO[u].keluarga === kel);
}
function satuanSekeluargaLayar(a, b){
  let sa = normalisasiSatuanLayar(a);
  let sb = normalisasiSatuanLayar(b);
  if(!sa || !sb) return false;
  if(!Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, sa) || !Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, sb)) return sa === sb;
  return SATUAN_BAHAN_INFO[sa].keluarga === SATUAN_BAHAN_INFO[sb].keluarga;
}
function decimalToScaledBigIntLayar(val, scaleDigits){
  let sd = scaleDigits === undefined ? BASIS_SCALE_DIGITS_LAYAR : scaleDigits;
  let n = Number(val);
  if(!Number.isFinite(n)) return null;
  if(n === 0) return 0n;
  let neg = n < 0;
  let absStr = Math.abs(n).toString();
  if(absStr.includes('e') || absStr.includes('E')){
    absStr = Math.abs(n).toFixed(Math.max(sd + 2, 12));
  }
  let parts = absStr.split('.');
  let intPart = parts[0] || '0';
  let fracPart = parts[1] || '';
  if(fracPart.length <= sd){
    fracPart = fracPart.padEnd(sd, '0');
  }else{
    let keep = fracPart.slice(0, sd);
    let nextDigit = Number(fracPart[sd] || '0');
    let bi = BigInt(intPart + keep);
    if(nextDigit >= 5) bi += 1n;
    return neg ? -bi : bi;
  }
  let bi = BigInt(intPart + fracPart);
  return neg ? -bi : bi;
}
function keBasisSatuanLayar(qty, satuan){
  let s = normalisasiSatuanLayar(satuan);
  if(!s || !Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, s)) return null;
  let scaled = decimalToScaledBigIntLayar(qty, BASIS_SCALE_DIGITS_LAYAR);
  if(scaled === null) return null;
  return scaled * SATUAN_BAHAN_INFO[s].faktor;
}
function getAmbangMenuStok(m){
  if(!m) return 5;
  let raw = m.ambang_menipis;
  if(raw === null || raw === undefined || String(raw).trim() === '') return 5;
  let n = Number(raw);
  if(!Number.isFinite(n) || n < 0) return 5;
  return Math.floor(n);
}
function labelJenisPergerakanStok(jenis, refJenis){
  let j = String(jenis || '').toLowerCase();
  let rj = String(refJenis || '').toLowerCase();
  if(j === 'opname' || rj === 'opname') return TT('mov_jenis_opname', 'Opname');
  if(j === 'penyesuaian'){
    if(rj === 'kurang_bahan') return TT('tombol_kurang_bahan', 'Kurang bahan');
    if(rj === 'selisih_fizikal') return TT('selisih', 'Selisih');
    if(rj === 'batal_buang') return TT('buang', 'Buang');
    if(rj === 'buang_pagi') return TT('mov_jenis_buang', 'Buang sisa');
    if(rj === 'tukar_cara') return TT('tukar_cara_stok', 'Tukar cara stok');
    if(rj === 'pembelian_batal') return TT('pmb_jenis_batal', 'Batal Beli');
    return TT('jenis_stok_penyesuaian', 'Koreksi');
  }
  if(j === 'awal') return TT('jenis_stok_awal', 'Awal');
  if(j === 'masuk'){
    if(rj === 'pembelian') return TT('pmb_jenis_masuk', 'Pembelian');
    return TT('jenis_stok_masuk', 'Masuk');
  }
  if(j === 'jual') return TT('jenis_stok_jual', 'Terjual');
  if(j === 'retur') return TT('jenis_stok_retur', 'Kembali');
  return jenis || '-';
}
function tagClassJenisStok(jenis){
  let j = String(jenis || '').toLowerCase();
  if(j === 'masuk') return 'siap';
  if(j === 'jual') return 'takeaway';
  if(j === 'retur') return 'antar';
  if(j === 'opname') return 'antar';
  if(j === 'penyesuaian') return 'masak';
  return '';
}
function renderBarisRiwayatStokHtml(rows, sertakanNamaMenu, sembunyiNamaBahan){
  if(!Array.isArray(rows) || !rows.length){
    return '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada_riwayat_stok', 'Belum ada riwayat pergerakan stok.')) + '</div>';
  }
  return rows.map(r => {
    let q = Number(r.qty) || 0;
    let isBahan = Boolean(r.is_bahan || r.bahan_id || r.nama_bahan);
    let sat = isBahan && r.satuan_bahan ? (' ' + labelSatuanLayar(r.satuan_bahan)) : '';
    let qStr = (q > 0 ? ('+' + formatAngkaStok(q)) : formatAngkaStok(q)) + sat;
    let qCls = q > 0 ? 'text-success' : (q < 0 ? 'text-danger' : 'muted');
    let jCls = tagClassJenisStok(r.jenis);
    let titleHtml = '';
    if(isBahan){
      let namaB = r.nama_bahan || r.bahan_id || '';
      if(!sembunyiNamaBahan && namaB){
        titleHtml += `<b>${esc(namaB)}</b>`;
      }
      if(sertakanNamaMenu && r.nama_menu){
        titleHtml += sembunyiNamaBahan ? `<small class="muted">${esc(r.nama_menu)}</small>` : `<small class="muted">(${esc(r.nama_menu)})</small>`;
      }
    }else if(sertakanNamaMenu && r.nama_menu){
      titleHtml = `<b>${esc(r.nama_menu)}</b>`;
    }
    let sisaStr = formatAngkaStok(r.stok_sesudah) + sat;
    let nilaiHtml = (r.nilai_uang_sen !== null && r.nilai_uang_sen !== undefined && Number.isFinite(Number(r.nilai_uang_sen)))
      ? `<br><small class="muted num-mono">${esc(TT('nilai_rugi_lbl', 'Nilai'))}: ${esc(typeof FM === 'function' ? FM(Number(r.nilai_uang_sen) / 100) : (Number(r.nilai_uang_sen) / 100).toFixed(2))}</small>`
      : '';
    return `<div class="stok-hist-row riwayat-lipat-item">
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${titleHtml}
          <span class="tag ${jCls}">${esc(labelJenisPergerakanStok(r.jenis, r.ref_jenis))}</span>
        </div>
        <small class="muted">${esc(formatWaktuRiwayatStok(r.created_at))}${r.sebab ? ' • ' + esc(r.sebab) : ''}${r.oleh_nama ? ' • ' + esc(TT('stok_oleh_label', 'Oleh')) + ': ' + esc(r.oleh_nama) : ''}</small>
      </div>
      <div style="text-align:right;flex-shrink:0">
        <b class="num-mono ${qCls}">${esc(qStr)}</b><br>
        <small class="muted num-mono">${esc(TT('stok_sisa_label', 'Sisa'))}: ${esc(sisaStr)}</small>${nilaiHtml}
      </div>
    </div>`;
  }).join('');
}
function teksCariRiwayatStok(r){
  let waktu = (r && r.created_at) ? formatWaktuRiwayatStok(r.created_at) : '';
  let labelJenis = labelJenisPergerakanStok(r && r.jenis, r && r.ref_jenis);
  return [
    r && r.nama_menu,
    r && r.nama_bahan,
    r && r.bahan_id,
    r && r.satuan_bahan,
    labelJenis,
    r && r.jenis,
    r && r.ref_jenis,
    r && r.sebab,
    r && r.oleh_nama,
    r && r.qty,
    waktu,
  ].map(v => String(v || '')).join(' ').toLowerCase();
}
function hitungStateRiwayatStokLipat(rows, query, expanded, sertakanNamaMenu, sembunyiNamaBahan){
  let lipat = KMRiwayatLipat;
  let all = Array.isArray(rows) ? rows : [];
  let total = all.length;
  if(!total){
    let stEmpty = lipat.hitung(0, 0, expanded, TT);
    return {
      ...stEmpty,
      total: 0,
      filteredTotal: 0,
      btnText: stEmpty.toggleText,
      listHtml: '<div class="riwayat-lipat-kosong muted">' + esc(TT('belum_ada_riwayat_stok', 'Belum ada riwayat pergerakan stok.')) + '</div>',
    };
  }
  let q = String(query || '').trim().toLowerCase();
  let filtered = q ? all.filter(r => teksCariRiwayatStok(r).includes(q)) : all;
  let filteredTotal = filtered.length;
  let st = lipat.hitung(total, filteredTotal, expanded, TT);
  if(st.cariKosong){
    return {
      ...st,
      total,
      filteredTotal: 0,
      btnText: st.toggleText,
      listHtml: '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_stok_cari_kosong', 'Tidak ada riwayat yang cocok')) + '. ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>',
    };
  }
  let tampil = filtered.slice(0, st.limit);
  return {
    ...st,
    total,
    filteredTotal,
    btnText: st.toggleText,
    listHtml: renderBarisRiwayatStokHtml(tampil, sertakanNamaMenu, sembunyiNamaBahan),
  };
}
function renderRiwayatStokLipatWrapHtml(cfg){
  let st = hitungStateRiwayatStokLipat(cfg.rows, cfg.query, cfg.expanded, cfg.sertakanNamaMenu, cfg.sembunyiNamaBahan);
  let idSafe = esc(cfg.id);
  let closePrefix = cfg.closePrefix || (String(cfg.btnPrefix || '').replace(/^btn/, 'btnTutup'));
  let onCloseFn = cfg.onCloseFn || (String(cfg.onToggleFn || '').replace(/^toggleLipat/, 'tutupLipat'));
  return `<div class="riwayat-lipat" id="${esc(cfg.wrapPrefix)}_${idSafe}" data-limit="${STOK_RIWAYAT_LIPAT_LIMIT}">
    <div class="riwayat-lipat-bar" id="${esc(cfg.barPrefix)}_${idSafe}"${st.barHidden ? ' hidden' : ''}>
      <input type="search" class="riwayat-lipat-search" id="${esc(cfg.inPrefix)}_${idSafe}" value="${esc(cfg.query || '')}" placeholder="${esc(cfg.placeholder)}" aria-label="${esc(cfg.placeholder)}" oninput="${cfg.onInputFn}('${idSafe}',this.value)">
      <span class="riwayat-lipat-meta" id="${esc(cfg.metaPrefix)}_${idSafe}">${esc(st.meta)}</span>
    </div>
    <div id="${esc(cfg.listPrefix)}_${idSafe}" class="riwayat-lipat-list">${st.listHtml}</div>
    <div class="riwayat-lipat-actions" id="${esc(cfg.aksiPrefix)}_${idSafe}"${st.aksiHidden ? ' hidden' : ''}>
      <button type="button" class="btn-ghost riwayat-lipat-toggle" id="${esc(cfg.btnPrefix)}_${idSafe}" onclick="${cfg.onToggleFn}('${idSafe}')" aria-expanded="${st.expanded ? 'true' : 'false'}"${st.showToggle ? '' : ' hidden'}>${esc(st.toggleText)}</button>
      <button type="button" class="btn-ghost riwayat-lipat-close" id="${esc(closePrefix)}_${idSafe}" onclick="${onCloseFn}('${idSafe}')"${st.showClose ? '' : ' hidden'}>${esc(st.closeText)}</button>
    </div>
  </div>`;
}
function updateRiwayatStokLipatDom(ids, rows, query, expanded, sertakanNamaMenu, sembunyiNamaBahan){
  let st = hitungStateRiwayatStokLipat(rows, query, expanded, sertakanNamaMenu, sembunyiNamaBahan);
  let listEl = document.getElementById(ids.listId); if(listEl) listEl.innerHTML = st.listHtml;
  let barEl = document.getElementById(ids.barId);
  let aksiEl = document.getElementById(ids.aksiId);
  let metaEl = document.getElementById(ids.metaId);
  let btnEl = document.getElementById(ids.btnId);
  let closeBtnEl = ids.closeBtnId ? document.getElementById(ids.closeBtnId) : null;
  KMRiwayatLipat.terapkanKontrol({ barEl, aksiEl, metaEl, btnEl, closeBtnEl }, st);
}
function renderRiwayatStokSemua(){
  updateRiwayatStokLipatDom({
    listId: 'listRiwayatStokSemua',
    barId: 'barCariRiwayatStokSemua',
    aksiId: 'aksiLipatRiwayatStokSemua',
    metaId: 'metaRiwayatStokSemua',
    btnId: 'btnToggleRiwayatStokSemua',
    closeBtnId: 'btnTutupRiwayatStokSemua',
  }, stokRiwayatSemuaRows, stokRiwayatSemuaQuery, stokRiwayatSemuaExpanded, true, false);
}
function cariRiwayatStokSemua(val){
  let nextQ = String(val || '');
  if(nextQ !== stokRiwayatSemuaQuery){
    stokRiwayatSemuaQuery = nextQ;
    stokRiwayatSemuaExpanded = KMRiwayatLipat.tutup();
  }
  renderRiwayatStokSemua();
}
function toggleLipatRiwayatStokSemua(){
  stokRiwayatSemuaExpanded = KMRiwayatLipat.lanjut(stokRiwayatSemuaExpanded);
  renderRiwayatStokSemua();
}
function tutupLipatRiwayatStokSemua(){
  stokRiwayatSemuaExpanded = KMRiwayatLipat.tutup();
  renderRiwayatStokSemua();
}
function cariRiwayatMenuStok(menuId, val){
  if(!menuId) return;
  let nextQ = String(val || '');
  if(nextQ !== (stokMenuRiwayatQuery[menuId] || '')){
    stokMenuRiwayatQuery[menuId] = nextQ;
    stokMenuRiwayatExpanded[menuId] = KMRiwayatLipat.tutup();
  }
  updateRiwayatStokLipatDom({
    listId: 'listMenuHist_' + menuId,
    barId: 'barMenuHist_' + menuId,
    aksiId: 'aksiMenuHist_' + menuId,
    metaId: 'metaMenuHist_' + menuId,
    btnId: 'btnMenuHist_' + menuId,
    closeBtnId: 'btnTutupMenuHist_' + menuId,
  }, stokMenuRiwayatCache[menuId], stokMenuRiwayatQuery[menuId], stokMenuRiwayatExpanded[menuId], false, false);
}
function toggleLipatRiwayatMenuStok(menuId){
  if(!menuId) return;
  stokMenuRiwayatExpanded[menuId] = KMRiwayatLipat.lanjut(stokMenuRiwayatExpanded[menuId]);
  updateRiwayatStokLipatDom({
    listId: 'listMenuHist_' + menuId,
    barId: 'barMenuHist_' + menuId,
    aksiId: 'aksiMenuHist_' + menuId,
    metaId: 'metaMenuHist_' + menuId,
    btnId: 'btnMenuHist_' + menuId,
    closeBtnId: 'btnTutupMenuHist_' + menuId,
  }, stokMenuRiwayatCache[menuId], stokMenuRiwayatQuery[menuId], stokMenuRiwayatExpanded[menuId], false, false);
}
function tutupLipatRiwayatMenuStok(menuId){
  if(!menuId) return;
  stokMenuRiwayatExpanded[menuId] = KMRiwayatLipat.tutup();
  updateRiwayatStokLipatDom({
    listId: 'listMenuHist_' + menuId,
    barId: 'barMenuHist_' + menuId,
    aksiId: 'aksiMenuHist_' + menuId,
    metaId: 'metaMenuHist_' + menuId,
    btnId: 'btnMenuHist_' + menuId,
    closeBtnId: 'btnTutupMenuHist_' + menuId,
  }, stokMenuRiwayatCache[menuId], stokMenuRiwayatQuery[menuId], stokMenuRiwayatExpanded[menuId], false, false);
}
function cariRiwayatBahanStok(bahanId, val){
  if(!bahanId) return;
  let nextQ = String(val || '');
  if(nextQ !== (stokBahanRiwayatQuery[bahanId] || '')){
    stokBahanRiwayatQuery[bahanId] = nextQ;
    stokBahanRiwayatExpanded[bahanId] = KMRiwayatLipat.tutup();
  }
  updateRiwayatStokLipatDom({
    listId: 'listBahanHist_' + bahanId,
    barId: 'barBahanHist_' + bahanId,
    aksiId: 'aksiBahanHist_' + bahanId,
    metaId: 'metaBahanHist_' + bahanId,
    btnId: 'btnBahanHist_' + bahanId,
    closeBtnId: 'btnTutupBahanHist_' + bahanId,
  }, stokBahanRiwayatCache[bahanId], stokBahanRiwayatQuery[bahanId], stokBahanRiwayatExpanded[bahanId], true, true);
}
function toggleLipatRiwayatBahanStok(bahanId){
  if(!bahanId) return;
  stokBahanRiwayatExpanded[bahanId] = KMRiwayatLipat.lanjut(stokBahanRiwayatExpanded[bahanId]);
  updateRiwayatStokLipatDom({
    listId: 'listBahanHist_' + bahanId,
    barId: 'barBahanHist_' + bahanId,
    aksiId: 'aksiBahanHist_' + bahanId,
    metaId: 'metaBahanHist_' + bahanId,
    btnId: 'btnBahanHist_' + bahanId,
    closeBtnId: 'btnTutupBahanHist_' + bahanId,
  }, stokBahanRiwayatCache[bahanId], stokBahanRiwayatQuery[bahanId], stokBahanRiwayatExpanded[bahanId], true, true);
}
function tutupLipatRiwayatBahanStok(bahanId){
  if(!bahanId) return;
  stokBahanRiwayatExpanded[bahanId] = KMRiwayatLipat.tutup();
  updateRiwayatStokLipatDom({
    listId: 'listBahanHist_' + bahanId,
    barId: 'barBahanHist_' + bahanId,
    aksiId: 'aksiBahanHist_' + bahanId,
    metaId: 'metaBahanHist_' + bahanId,
    btnId: 'btnBahanHist_' + bahanId,
    closeBtnId: 'btnTutupBahanHist_' + bahanId,
  }, stokBahanRiwayatCache[bahanId], stokBahanRiwayatQuery[bahanId], stokBahanRiwayatExpanded[bahanId], true, true);
}
function formatJamHabisStokBos(iso){
  if(!iso) return '';
  try{
    return new Date(iso).toLocaleTimeString(typeof localeTanggalBos === 'function' ? localeTanggalBos() : 'id-ID', {
      timeZone: typeof tzWarung === 'function' ? tzWarung() : 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      minute: '2-digit',
    });
  }catch(_){
    return String(iso).slice(11, 16);
  }
}
function pilihTabStokBos(tab){
  let next = tab === 'bahan' ? 'bahan' : 'porsi';
  stokSubTabAktif = next;
  let btnP = document.getElementById('btnStokTabPorsi');
  let btnB = document.getElementById('btnStokTabBahan');
  let panP = document.getElementById('stokPanelPorsi');
  let panB = document.getElementById('stokPanelBahan');
  if(btnP){
    btnP.classList.toggle('active', next === 'porsi');
    if(btnP.setAttribute) btnP.setAttribute('aria-selected', next === 'porsi' ? 'true' : 'false');
  }
  if(btnB){
    btnB.classList.toggle('active', next === 'bahan');
    if(btnB.setAttribute) btnB.setAttribute('aria-selected', next === 'bahan' ? 'true' : 'false');
  }
  if(panP) panP.classList.toggle('hidden', next !== 'porsi');
  if(panB) panB.classList.toggle('hidden', next !== 'bahan');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ stokTab: next });
}
function getMenuResepUntukBahan(b){
  if(!b) return [];
  if(Array.isArray(b.menu_resep) && b.menu_resep.length){
    return b.menu_resep.filter(x => x && x.id);
  }
  return [];
}
function hitungMasalahStokBos(){
  let items = [];
  let porsiCount = 0;
  let bahanCount = 0;
  let bList = Array.isArray(stokBahanRows) ? stokBahanRows : [];
  let mList = Array.isArray(stokRuangRows) ? stokRuangRows : [];

  bList.forEach(b => {
    if(!b) return;
    let isKosong = b.stok === null || b.stok === undefined || String(b.stok).trim() === '';
    if(isKosong) return;
    let s = Number(b.stok) || 0;
    let sat = String(b.satuan || '').trim();
    let resepList = getMenuResepUntukBahan(b);
    let rawAmb = b.ambang_menipis;
    let amb = (rawAmb !== null && rawAmb !== undefined && String(rawAmb).trim() !== '' && Number.isFinite(Number(rawAmb)) && Number(rawAmb) > 0)
      ? Number(rawAmb)
      : null;
    if(s < 0){
      bahanCount++;
      items.push({
        tipe: 'bahan_minus',
        tab: 'bahan',
        id: b.id,
        nama: String(b.nama || ''),
        stok: s,
        satuan: sat,
        menuResep: resepList,
      });
    }else if(s === 0 && resepList.length > 0){
      bahanCount++;
      items.push({
        tipe: 'bahan_habis_resep',
        tab: 'bahan',
        id: b.id,
        nama: String(b.nama || ''),
        stok: s,
        satuan: sat,
        menuResep: resepList,
      });
    }else if(s > 0 && amb !== null && s <= amb){
      bahanCount++;
      items.push({
        tipe: 'bahan_menipis',
        tab: 'bahan',
        id: b.id,
        nama: String(b.nama || ''),
        stok: s,
        ambang: amb,
        satuan: sat,
        menuResep: resepList,
      });
    }
  });

  mList.forEach(m => {
    if(!m) return;
    let isResep = m.cara_stok === 'resep';
    let isTidak = m.cara_stok === 'tidak';
    let isPorsi = !isResep && !isTidak;
    let isHabisManual = Number(m.ditandai_habis) === 1 || m.ditandai_habis === true;
    if(isHabisManual){
      if(isResep) bahanCount++;
      else porsiCount++;
      items.push({
        tipe: 'ditandai_habis',
        tab: isResep ? 'bahan' : 'porsi',
        id: m.id,
        nama: String(m.nama || ''),
        cara_stok: m.cara_stok || 'porsi',
        oleh: String(m.ditandai_habis_oleh || ''),
        pada: String(m.ditandai_habis_pada || ''),
      });
    }
    if(isPorsi){
      let s = Number(m.stok) || 0;
      let amb = getAmbangMenuStok(m);
      if(s <= 0){
        porsiCount++;
        items.push({
          tipe: 'porsi_habis',
          tab: 'porsi',
          id: m.id,
          nama: String(m.nama || ''),
          stok: s,
          ambang: amb,
        });
      }else if(s <= amb){
        porsiCount++;
        items.push({
          tipe: 'porsi_menipis',
          tab: 'porsi',
          id: m.id,
          nama: String(m.nama || ''),
          stok: s,
          ambang: amb,
        });
      }
    }
  });

  return { items, porsiCount, bahanCount };
}
function renderPerluTindakanStok(){
  let data = hitungMasalahStokBos();
  let bP = document.getElementById('badgeStokTabPorsi');
  let bB = document.getElementById('badgeStokTabBahan');
  if(bP){
    bP.textContent = String(data.porsiCount);
    bP.classList.toggle('hidden', data.porsiCount <= 0);
  }
  if(bB){
    bB.textContent = String(data.bahanCount);
    bB.classList.toggle('hidden', data.bahanCount <= 0);
  }
  let listEl = document.getElementById('stokPerluTindakanList');
  if(!listEl) return;
  if(!data.items.length){
    listEl.innerHTML = `<div class="stok-all-clear"><span>✓</span><span>${esc(TT('stok_semua_aman', 'Semua aman — tidak ada stok yang perlu ditindaklanjuti.'))}</span></div>`;
    return;
  }
  listEl.innerHTML = data.items.map(it => {
    if(it.tipe === 'bahan_minus'){
      let satStr = it.satuan ? ' ' + labelSatuanLayar(it.satuan) : '';
      let menuNames = it.menuResep.map(r => r.nama).filter(Boolean).join(', ');
      let meta = esc(TT('stok_bahan_minus_desc', 'Stok minus')) + ': <b class="text-danger">' + esc(formatAngkaStok(it.stok) + satStr) + '</b>';
      if(menuNames) meta += ' · ' + esc(TT('stok_resep_terdampak_lbl', 'Dipakai resep')) + ': ' + esc(menuNames);
      return `<div class="stok-action-row" data-tipe="bahan_minus">
        <div class="stok-action-info">
          <div class="stok-action-title">
            <span>${esc(it.nama)}</span>
            <span class="tag status-badge-err">${esc(TT('bahan_minus_tindak', 'PERLU DITINDAKLANJUTI'))}</span>
          </div>
          <small class="stok-action-meta">${meta}</small>
        </div>
        <button type="button" class="btn-primary" onclick="bukaSheetTambahBahan('${esc(it.id)}')">${esc(TT('catat_pembelian_btn', 'Catat Pembelian'))}</button>
      </div>`;
    }
    if(it.tipe === 'bahan_habis_resep'){
      let satStr = it.satuan ? ' ' + labelSatuanLayar(it.satuan) : '';
      let menuNames = it.menuResep.map(r => r.nama).filter(Boolean).join(', ');
      let meta = esc(TT('stok_habis_nol_desc', 'Stok habis')) + ' (0' + esc(satStr) + ') · ' + esc(TT('stok_dipakai_resep_lbl', 'Dipakai resep')) + ': <b>' + esc(menuNames) + '</b>';
      return `<div class="stok-action-row" data-tipe="bahan_habis_resep">
        <div class="stok-action-info">
          <div class="stok-action-title">
            <span>${esc(it.nama)}</span>
            <span class="tag status-badge-err">${esc(TT('stok_habis', 'HABIS'))}</span>
          </div>
          <small class="stok-action-meta">${meta}</small>
        </div>
        <button type="button" class="btn-primary" onclick="bukaSheetTambahBahan('${esc(it.id)}')">${esc(TT('catat_pembelian_btn', 'Catat Pembelian'))}</button>
      </div>`;
    }
    if(it.tipe === 'bahan_menipis'){
      let satStr = it.satuan ? ' ' + labelSatuanLayar(it.satuan) : '';
      let meta = esc(TT('stok_sisa_label', 'Sisa')) + ': <b>' + esc(formatAngkaStok(it.stok) + satStr) + '</b> · ' + esc(TT('ambang_menipis_info', 'Batas')) + ': ' + esc(formatAngkaStok(it.ambang) + satStr);
      return `<div class="stok-action-row" data-tipe="bahan_menipis">
        <div class="stok-action-info">
          <div class="stok-action-title">
            <span>${esc(it.nama)}</span>
            <span class="tag status-badge-wait">${esc(TT('stok_status_menipis', 'MENIPIS'))}</span>
          </div>
          <small class="stok-action-meta">${meta}</small>
        </div>
        <button type="button" class="btn-primary" onclick="bukaSheetTambahBahan('${esc(it.id)}')">${esc(TT('catat_pembelian_btn', 'Catat Pembelian'))}</button>
      </div>`;
    }
    if(it.tipe === 'ditandai_habis'){
      let jam = formatJamHabisStokBos(it.pada);
      let metaParts = [esc(TT('menu_ditandai_habis', 'Ditandai habis'))];
      if(it.oleh) metaParts.push(esc(TT('stok_oleh_label', 'Oleh')) + ' <b>' + esc(it.oleh) + '</b>');
      if(jam) metaParts.push(esc(jam));
      return `<div class="stok-action-row" data-tipe="ditandai_habis">
        <div class="stok-action-info">
          <div class="stok-action-title">
            <span>${esc(it.nama)}</span>
            <span class="tag batal">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>
          </div>
          <small class="stok-action-meta">${metaParts.join(' · ')}</small>
        </div>
        <button type="button" class="btn-primary" onclick="toggleMenuHabisBos('${esc(it.id)}',false,this)">${esc(TT('buka_lagi', 'Buka lagi'))}</button>
      </div>`;
    }
    let isHabis = it.tipe === 'porsi_habis';
    let badgeTxt = isHabis ? TT('stok_habis', 'HABIS') : TT('stok_status_menipis', 'MENIPIS');
    let badgeCls = isHabis ? 'status-badge-err' : 'status-badge-wait';
    let meta = esc(TT('stok_sisa_label', 'Sisa')) + ': <b>' + esc(String(it.stok)) + ' ' + esc(TT('stok_porsi', 'porsi')) + '</b>';
    if(!isHabis && it.ambang !== undefined && it.ambang !== null){
      meta += ' · ' + esc(TT('ambang_menipis_info', 'Batas')) + ': ' + esc(String(it.ambang));
    }
    return `<div class="stok-action-row" data-tipe="${esc(it.tipe)}">
      <div class="stok-action-info">
        <div class="stok-action-title">
          <span>${esc(it.nama)}</span>
          <span class="tag ${badgeCls}">${esc(badgeTxt)}</span>
        </div>
        <small class="stok-action-meta">${meta}</small>
      </div>
      <button type="button" class="btn-primary" onclick="bukaSheetTambahStok('${esc(it.id)}')">${esc(TT('masak_lagi_btn', 'Masak Lagi'))}</button>
    </div>`;
  }).join('');
}
function hitungRingkasanStok(rows){
  let list = Array.isArray(rows) ? rows : [];
  let habis = 0, menipis = 0, aman = 0;
  list.forEach(m => {
    if(!m || m.cara_stok === 'tidak' || m.cara_stok === 'resep') return;
    let s = Number(m.stok) || 0;
    let amb = getAmbangMenuStok(m);
    if(s <= 0) habis++;
    else if(s <= amb) menipis++;
    else aman++;
  });
  return { habis, menipis, aman };
}
function renderMenuHistInlineHtml(m){
  let isOpen = stokMenuRiwayatOpenId === m.id;
  if(!isOpen) return '';
  let cached = stokMenuRiwayatCache[m.id];
  return `<div class="stok-riwayat-inline" id="stokMenuHist_${esc(m.id)}">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <small style="font-weight:700">${esc(TT('riwayat_menu_stok', 'Riwayat Menu'))}: ${esc(m.nama)}</small>
      <button type="button" class="btn-ghost bos-btn-28" style="padding:2px 8px;font-size:11.5px" onclick="toggleRiwayatMenuStok('${esc(m.id)}')">${esc(TT('tutup', 'Tutup'))}</button>
    </div>
    ${cached === undefined ? '<p class="muted" style="margin:4px 0">' + esc(TT('loading', 'Memuat...')) + '</p>' : renderRiwayatStokLipatWrapHtml({
      id: m.id,
      rows: cached,
      query: stokMenuRiwayatQuery[m.id] || '',
      expanded: stokMenuRiwayatExpanded[m.id],
      sertakanNamaMenu: false,
      sembunyiNamaBahan: false,
      wrapPrefix: 'wrapMenuHist',
      barPrefix: 'barMenuHist',
      inPrefix: 'inMenuHist',
      metaPrefix: 'metaMenuHist',
      listPrefix: 'listMenuHist',
      aksiPrefix: 'aksiMenuHist',
      btnPrefix: 'btnMenuHist',
      placeholder: TT('cari_riwayat_menu_stok_ph', 'Cari jenis atau sebab perubahan...'),
      onInputFn: 'cariRiwayatMenuStok',
      onToggleFn: 'toggleLipatRiwayatMenuStok',
    })}
  </div>`;
}
function renderMetaHabisManualHtml(m){
  let jamHabis = typeof formatJamHabisStokBos === 'function' ? formatJamHabisStokBos(m.ditandai_habis_pada) : String(m.ditandai_habis_pada || '').slice(11, 16);
  let metaHabis = esc(TT('menu_ditandai_habis', 'Ditandai habis'));
  if(m.ditandai_habis_oleh) metaHabis += ' · ' + esc(TT('stok_oleh_label', 'Oleh')) + ' <b>' + esc(String(m.ditandai_habis_oleh)) + '</b>';
  if(jamHabis) metaHabis += ' · ' + esc(jamHabis);
  return metaHabis;
}
function renderRuangStok(){
  if(typeof renderPerluTindakanStok === 'function') renderPerluTindakanStok();
  let listEl = document.getElementById('listStokMenu');
  if(!listEl) return;
  let sum = hitungRingkasanStok(stokRuangRows);
  let cH = document.getElementById('stokCountHabis'); if(cH) cH.textContent = String(sum.habis);
  let cM = document.getElementById('stokCountMenipis'); if(cM) cM.textContent = String(sum.menipis);
  let cA = document.getElementById('stokCountAman'); if(cA) cA.textContent = String(sum.aman);
  let tidakEl = document.getElementById('listStokTidakHitung');
  let tidakWrap = document.getElementById('stokTidakHitungSection');
  if(!stokRuangRows.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('belum_ada_menu_stok', 'Belum ada menu. Tambahkan menu di tab Kelola Menu.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="gantiTabBos(\'rakit\')">' + esc(TT('tombol_kelola_menu', 'Kelola Menu')) + '</button></div>';
    if(tidakEl) tidakEl.innerHTML = '';
    if(tidakWrap) tidakWrap.classList.add('hidden');
    return;
  }
  let qEl = document.getElementById('inCariStok');
  let q = (qEl ? qEl.value : '').trim().toLowerCase();
  let porsiRows = stokRuangRows.filter(m => m && m.cara_stok !== 'resep' && m.cara_stok !== 'tidak');
  let tidakRows = stokRuangRows.filter(m => m && m.cara_stok === 'tidak');
  let filteredPorsi = q ? porsiRows.filter(m => String(m.nama || '').toLowerCase().includes(q)) : porsiRows;
  let filteredTidak = q ? tidakRows.filter(m => String(m.nama || '').toLowerCase().includes(q)) : tidakRows;

  if(!porsiRows.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('stok_porsi_kosong', 'Belum ada menu hitung porsi.')) + '</span></div>';
  }else if(!filteredPorsi.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('stok_cari_kosong', 'Tidak ada menu yang cocok dengan pencarian.')) + ' ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
  }else{
    listEl.innerHTML = filteredPorsi.map(m => {
      let s = Number(m.stok) || 0;
      let amb = getAmbangMenuStok(m);
      let hasCustomAmb = m.ambang_menipis !== null && m.ambang_menipis !== undefined && String(m.ambang_menipis).trim() !== '';
      let cls = s <= 0 ? 'is-habis' : (s <= amb ? 'is-menipis' : 'is-aman');
      let badge = s <= 0
        ? `<span class="tag status-badge-err">${esc(TT('stok_habis', 'HABIS'))}</span>`
        : (s <= amb ? `<span class="tag status-badge-wait">${esc(TT('stok_status_menipis', 'MENIPIS'))}</span>` : '');
      let isHabisManual = Number(m.ditandai_habis) === 1 || m.ditandai_habis === true;
      let badgeHabisManual = isHabisManual ? `<span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : '';
      let noteParts = [];
      if(isHabisManual){
        noteParts.push(typeof renderMetaHabisManualHtml === 'function' ? renderMetaHabisManualHtml(m) : esc(TT('menu_ditandai_habis', 'Ditandai habis')));
      }
      if(hasCustomAmb){
        noteParts.push(esc(TT('ambang_menipis_info', 'Batas')) + ': ' + esc(String(amb)));
      }
      let noteHtml = noteParts.length ? `<small class="muted stok-dari-bahan-note">${noteParts.join(' · ')}</small>` : '';
      let switchSisaRuang = `<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;margin:4px 0 0;cursor:pointer"><input type="checkbox" style="width:auto;margin:0"${Number(m.tampil_sisa_katalog) === 1 ? ' checked' : ''} onchange="toggleTampilSisaKatalog('${esc(m.id)}',this.checked,this)"><span>${esc(TT('tampilkan_sisa_katalog','Tampilkan sisa di Menu Digital'))}</span></label>`;
      let qtyWrapHtml = `<div class="stok-qty-wrap"><b class="stok-qty-big ${cls}">${s}</b> <small class="muted">${esc(TT('stok_porsi', 'porsi'))}</small></div>`;
      let isOpen = stokMenuRiwayatOpenId === m.id;
      let histHtml = typeof renderMenuHistInlineHtml === 'function' ? renderMenuHistInlineHtml(m) : (isOpen ? `<div class="stok-riwayat-inline" id="stokMenuHist_${esc(m.id)}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <small style="font-weight:700">${esc(TT('riwayat_menu_stok', 'Riwayat Menu'))}: ${esc(m.nama)}</small>
          <button type="button" class="btn-ghost bos-btn-28" style="padding:2px 8px;font-size:11.5px" onclick="toggleRiwayatMenuStok('${esc(m.id)}')">${esc(TT('tutup', 'Tutup'))}</button>
        </div>
        ${stokMenuRiwayatCache[m.id] === undefined ? '<p class="muted" style="margin:4px 0">' + esc(TT('loading', 'Memuat...')) + '</p>' : renderRiwayatStokLipatWrapHtml({
          id: m.id,
          rows: stokMenuRiwayatCache[m.id],
          query: stokMenuRiwayatQuery[m.id] || '',
          expanded: stokMenuRiwayatExpanded[m.id],
          sertakanNamaMenu: false,
          sembunyiNamaBahan: false,
          wrapPrefix: 'wrapMenuHist',
          barPrefix: 'barMenuHist',
          inPrefix: 'inMenuHist',
          metaPrefix: 'metaMenuHist',
          listPrefix: 'listMenuHist',
          aksiPrefix: 'aksiMenuHist',
          btnPrefix: 'btnMenuHist',
          placeholder: TT('cari_riwayat_menu_stok_ph', 'Cari jenis atau sebab perubahan...'),
          onInputFn: 'cariRiwayatMenuStok',
          onToggleFn: 'toggleLipatRiwayatMenuStok',
        })}
      </div>` : '');
      return `<div class="stok-menu-row">
        <div class="stok-menu-main">
          <div class="stok-menu-info">
            <button type="button" class="stok-menu-toggle" onclick="toggleRiwayatMenuStok('${esc(m.id)}')" title="${esc(TT('lihat_riwayat', 'Riwayat'))}">
              <span>${esc(m.nama)}</span>
              ${badgeHabisManual}
              ${badge}
              <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(TT('lihat_riwayat', 'Riwayat'))}</small>
            </button>
            ${qtyWrapHtml}
            ${noteHtml}
            ${switchSisaRuang}
          </div>
          <div class="aksi">
            <button type="button" class="${isHabisManual ? 'btn-primary' : 'btn-danger'}" onclick="toggleMenuHabisBos('${esc(m.id)}',${isHabisManual ? 'false' : 'true'},this)">${esc(isHabisManual ? TT('buka_lagi', 'Buka lagi') : TT('tandai_habis', 'Tandai habis'))}</button>
            <button type="button" class="btn-primary" onclick="bukaSheetTambahStok('${esc(m.id)}')">${esc(TT('masak_lagi_btn', 'Masak Lagi'))}</button>
            <button type="button" class="btn-ghost" onclick="bukaSheetAturStok('${esc(m.id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
            <button type="button" class="btn-ghost" onclick="bukaModalTukarCara('${esc(m.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>
            <button type="button" class="btn-ghost" onclick="bukaPergerakanItemBos('menu','${esc(m.id)}')">${esc(TT('mov_btn_lihat', 'Pergerakan'))}</button>
          </div>
        </div>
        ${histHtml}
      </div>`;
    }).join('');
  }

  if(tidakWrap){
    tidakWrap.classList.toggle('hidden', !filteredTidak.length);
  }
  if(tidakEl){
    if(!filteredTidak.length){
      tidakEl.innerHTML = '';
    }else{
      tidakEl.innerHTML = filteredTidak.map(m => {
        let isHabisManual = Number(m.ditandai_habis) === 1 || m.ditandai_habis === true;
        let badgeHabisManual = isHabisManual ? `<span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : '';
        let noteText = isHabisManual
          ? (typeof renderMetaHabisManualHtml === 'function' ? renderMetaHabisManualHtml(m) : esc(TT('menu_ditandai_habis', 'Ditandai habis')))
          : esc(TT('cara_stok_tidak_desc', 'Selalu bisa dipesan'));
        let isOpen = stokMenuRiwayatOpenId === m.id;
        let histHtml = typeof renderMenuHistInlineHtml === 'function' ? renderMenuHistInlineHtml(m) : '';
        return `<div class="stok-menu-row">
          <div class="stok-menu-main">
            <div class="stok-menu-info">
              <button type="button" class="stok-menu-toggle" onclick="toggleRiwayatMenuStok('${esc(m.id)}')" title="${esc(TT('lihat_riwayat', 'Riwayat'))}">
                <span>${esc(m.nama)}</span>
                ${badgeHabisManual}
                <span class="tag">${esc(TT('cara_stok_tidak', 'Tidak dihitung'))}</span>
                <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(TT('lihat_riwayat', 'Riwayat'))}</small>
              </button>
              <small class="muted stok-dari-bahan-note">${noteText}</small>
            </div>
            <div class="aksi">
              <button type="button" class="${isHabisManual ? 'btn-primary' : 'btn-danger'}" onclick="toggleMenuHabisBos('${esc(m.id)}',${isHabisManual ? 'false' : 'true'},this)">${esc(isHabisManual ? TT('buka_lagi', 'Buka lagi') : TT('tandai_habis', 'Tandai habis'))}</button>
              <button type="button" class="btn-ghost" onclick="bukaModalTukarCara('${esc(m.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>
            </div>
          </div>
          ${histHtml}
        </div>`;
      }).join('');
    }
  }
}
function renderDaftarBahan(){
  if(typeof renderPerluTindakanStok === 'function') renderPerluTindakanStok();
  let listEl = document.getElementById('listBahanStok');
  let tanpaBahanEl = document.getElementById('listBahanResepTanpaBahan');
  if(!listEl) return;
  if(!stokBahanRows.length){
    listEl.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dengan tombol Bahan Baru.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaSheetBahanBaru()">' + esc(TT('tombol_bahan_baru', '+ Bahan Baru')) + '</button></div>';
  }else{
    let qEl = document.getElementById('inCariBahan');
    let q = (qEl ? qEl.value : '').trim().toLowerCase();
    let filtered = q ? stokBahanRows.filter(b => String(b.nama || '').toLowerCase().includes(q)) : stokBahanRows;
    if(!filtered.length){
      listEl.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('bahan_cari_kosong', 'Tidak ada bahan yang cocok dengan pencarian.')) + ' ' + esc(TT('kosong_cari_hint', 'Coba ubah kata kunci pencarian.')) + '</div>';
    }else{
      let perSatFallback = ' / ' + TT('satuan_umum', 'satuan');
      listEl.innerHTML = filtered.map(b => {
        let isKosong = b.stok === null || b.stok === undefined || String(b.stok).trim() === '';
        let s = isKosong ? null : (Number(b.stok) || 0);
        let rawAmb = b.ambang_menipis;
        let amb = (rawAmb !== null && rawAmb !== undefined && String(rawAmb).trim() !== '' && Number.isFinite(Number(rawAmb)) && Number(rawAmb) > 0)
          ? Number(rawAmb)
          : null;
        let isMenipis = !isKosong && s > 0 && amb !== null && s <= amb;
        let cls = isKosong ? 'muted' : (s <= 0 ? 'is-habis' : (isMenipis ? 'is-menipis' : 'is-aman'));
        let badge = isKosong
          ? ''
          : (s < 0
            ? `<span class="tag status-badge-err">${esc(TT('bahan_minus_tindak', 'PERLU DITINDAKLANJUTI'))}</span>`
            : (s === 0
              ? `<span class="tag status-badge-err">${esc(TT('stok_habis', 'HABIS'))}</span>`
              : (isMenipis ? `<span class="tag status-badge-wait">${esc(TT('stok_status_menipis', 'MENIPIS'))}</span>` : '')));
        let sat = String(b.satuan || '').trim();
        let ambHtml = amb !== null
          ? `<small class="muted">• ${esc(TT('ambang_menipis_info', 'Batas'))}: ${esc(formatAngkaStok(amb))}${sat ? ' ' + esc(sat) : ''}</small>`
          : '';
        let hargaHtml = '';
        if(b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== ''){
          let hbStr = typeof FM === 'function' ? FM(Number(b.harga_beli) || 0) : formatAngkaStok(b.harga_beli);
          let perSat = sat ? ' / ' + labelSatuanLayar(sat) : perSatFallback;
          hargaHtml = `<small class="muted">• ${esc(hbStr + perSat)}</small>`;
        } else {
          hargaHtml = `<small class="text-danger" style="font-weight:700">• ${esc(TT('belum_ada_harga', 'Belum ada harga'))}</small>`;
        }
        let resepList = typeof getMenuResepUntukBahan === 'function' ? getMenuResepUntukBahan(b) : [];
        let resepHtml = '';
        if(resepList.length){
          let isWarn = !isKosong && s <= 0;
          let lbl = isWarn
            ? TT('stok_resep_terdampak_lbl', 'Menu resep kurang bahan ini')
            : TT('stok_dipakai_resep_lbl', 'Dipakai menu resep');
          let chips = resepList.map(rm => {
            let rmRow = (Array.isArray(stokRuangRows) ? stokRuangRows.find(x => x.id === rm.id) : null) || rm;
            let rmHabis = Number(rmRow.ditandai_habis) === 1 || rmRow.ditandai_habis === true;
            return `<span class="stok-resep-chip${isWarn ? ' is-warn' : ''}">
              <span><b>${esc(rm.nama)}</b>${rmHabis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : ''}</span>
              <button type="button" class="btn-ghost stok-resep-chip-btn" onclick="bukaSheetRincianMenu('${esc(rm.id)}')">${esc(TT('tombol_rincian', 'Rincian'))}</button>
              <button type="button" class="btn-ghost stok-resep-chip-btn" onclick="bukaModalTukarCara('${esc(rm.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>
              <button type="button" class="${rmHabis ? 'btn-primary' : 'btn-danger'} stok-resep-chip-btn" onclick="toggleMenuHabisBos('${esc(rm.id)}',${rmHabis ? 'false' : 'true'},this)">${esc(rmHabis ? TT('buka_lagi', 'Buka lagi') : TT('tandai_habis', 'Tandai habis'))}</button>
            </span>`;
          }).join('');
          resepHtml = `<div class="stok-resep-used">
            <small class="stok-resep-used-lbl${isWarn ? ' is-warn' : ''}">${esc(lbl)}:</small>
            <div class="stok-resep-chip-list">${chips}</div>
          </div>`;
        }
        let isOpen = stokBahanRiwayatOpenId === b.id;
        let histHtml = '';
        if(isOpen){
          let cached = stokBahanRiwayatCache[b.id];
          histHtml = `<div class="stok-riwayat-inline" id="stokBahanHist_${esc(b.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <small style="font-weight:700">${esc(TT('riwayat_bahan_stok', 'Riwayat Bahan'))}: ${esc(b.nama)}</small>
              <button type="button" class="btn-ghost bos-btn-28" style="padding:2px 8px;font-size:11.5px" onclick="toggleRiwayatBahanStok('${esc(b.id)}')">${esc(TT('tutup', 'Tutup'))}</button>
            </div>
            ${cached === undefined ? '<p class="muted" style="margin:4px 0">' + esc(TT('loading', 'Memuat...')) + '</p>' : renderRiwayatStokLipatWrapHtml({
              id: b.id,
              rows: cached,
              query: stokBahanRiwayatQuery[b.id] || '',
              expanded: stokBahanRiwayatExpanded[b.id],
              sertakanNamaMenu: true,
              sembunyiNamaBahan: true,
              wrapPrefix: 'wrapBahanHist',
              barPrefix: 'barBahanHist',
              inPrefix: 'inBahanHist',
              metaPrefix: 'metaBahanHist',
              listPrefix: 'listBahanHist',
              aksiPrefix: 'aksiBahanHist',
              btnPrefix: 'btnBahanHist',
              placeholder: TT('cari_riwayat_bahan_stok_ph', 'Cari menu, jenis, atau sebab...'),
              onInputFn: 'cariRiwayatBahanStok',
              onToggleFn: 'toggleLipatRiwayatBahanStok',
            })}
          </div>`;
        }
        return `<div class="stok-menu-row">
          <div class="stok-menu-main">
            <div class="stok-menu-info">
              <button type="button" class="stok-menu-toggle" onclick="toggleRiwayatBahanStok('${esc(b.id)}')" title="${esc(TT('lihat_riwayat', 'Riwayat'))}">
                <span>${esc(b.nama)}</span>
                ${badge}
                <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(TT('lihat_riwayat', 'Riwayat'))}</small>
              </button>
              <div class="stok-qty-wrap">
                ${isKosong
                  ? `<span class="stok-bahan-kosong-pill">${esc(TT('bahan_stok_modal_saja', 'Modal saja'))}</span>${sat ? ` <small class="muted">(${esc(sat)})</small>` : ''}`
                  : `<b class="stok-qty-big ${cls}">${esc(formatAngkaStok(s))}</b>${sat ? ` <small class="muted">${esc(sat)}</small>` : ''}`}
                ${hargaHtml}
                ${ambHtml}
              </div>
              ${resepHtml}
            </div>
            <div class="aksi">
              <button type="button" class="btn-primary" onclick="bukaSheetTambahBahan('${esc(b.id)}')">${esc(TT('catat_pembelian_btn', 'Catat Pembelian'))}</button>
              <button type="button" class="btn-ghost" onclick="bukaSheetKurangBahan('${esc(b.id)}')"${isKosong ? ` disabled title="${esc(TT('bahan_kurang_stok_kosong', 'Stok bahan belum diisi; tidak bisa dikurangi.'))}"` : ''}>${esc(TT('tombol_kurang_bahan', 'Kurang Bahan'))}</button>
              <button type="button" class="btn-ghost" onclick="ubahHargaBahanBos('${esc(b.id)}', this)">${esc(TT('tombol_harga_bahan', 'Harga'))}</button>
              <button type="button" class="btn-ghost" onclick="bukaSheetAturBahan('${esc(b.id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
              <button type="button" class="btn-ghost" onclick="bukaPergerakanItemBos('bahan','${esc(b.id)}')">${esc(TT('mov_btn_lihat', 'Pergerakan'))}</button>
              <button type="button" class="btn-danger" onclick="hapusBahanStok('${esc(b.id)}', this)">${esc(TT('hapus', 'Hapus'))}</button>
            </div>
          </div>
          ${histHtml}
        </div>`;
      }).join('');
    }
  }
  if(tanpaBahanEl){
    let resepTanpa = (Array.isArray(stokRuangRows) ? stokRuangRows : []).filter(m => m && m.cara_stok === 'resep' && !m.dari_bahan);
    tanpaBahanEl.classList.toggle('hidden', !resepTanpa.length);
    if(!resepTanpa.length){
      tanpaBahanEl.innerHTML = '';
    }else{
      tanpaBahanEl.innerHTML = `<small class="stok-resep-used-lbl is-warn">${esc(TT('stok_resep_tanpa_bahan_lbl', 'Menu resep belum punya bahan'))}:</small>
        <div class="stok-resep-chip-list" style="margin-top:6px">${resepTanpa.map(rm => {
          let rmHabis = Number(rm.ditandai_habis) === 1 || rm.ditandai_habis === true;
          return `<span class="stok-resep-chip is-warn">
            <span><b>${esc(rm.nama)}</b>${rmHabis ? ` <span class="tag batal" style="font-size:10px">${esc(TT('menu_ditandai_habis', 'Ditandai habis'))}</span>` : ''}</span>
            <button type="button" class="btn-ghost stok-resep-chip-btn" onclick="bukaSheetRincianMenu('${esc(rm.id)}')">${esc(TT('tombol_rincian', 'Rincian'))}</button>
            <button type="button" class="btn-ghost stok-resep-chip-btn" onclick="bukaModalTukarCara('${esc(rm.id)}')">${esc(TT('tukar_cara_stok', 'Tukar cara'))}</button>
            <button type="button" class="${rmHabis ? 'btn-primary' : 'btn-danger'} stok-resep-chip-btn" onclick="toggleMenuHabisBos('${esc(rm.id)}',${rmHabis ? 'false' : 'true'},this)">${esc(rmHabis ? TT('buka_lagi', 'Buka lagi') : TT('tandai_habis', 'Tandai habis'))}</button>
          </span>`;
        }).join('')}</div>`;
    }
  }
}
async function muatRuangStok(){
  if(!KODE) return;
  if(_stokLoading){ _stokNeedReload = true; return; }
  _stokLoading = true;
  let listEl = document.getElementById('listStokMenu');
  let bahanEl = document.getElementById('listBahanStok');
  let histEl = document.getElementById('listRiwayatStokSemua');
  if(!stokRuangRows.length && listEl) listEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  if(!stokBahanRows.length && bahanEl) bahanEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  if(!stokRiwayatSemuaRows.length && histEl) histEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  try{
    let movPayload = getFilterPergerakanParams();
    movPayload.batas = 100;
    let reqs = [
      apiPost('/api/stok/list', { kode_warung: KODE }),
      apiPost('/api/bahan/list', { kode_warung: KODE }),
      apiPost('/api/stok/riwayat', movPayload),
    ];
    let idxMenuHist = -1;
    let idxBahanHist = -1;
    if(stokMenuRiwayatOpenId){
      idxMenuHist = reqs.length;
      reqs.push(apiPost('/api/stok/riwayat', { kode_warung: KODE, menu_id: stokMenuRiwayatOpenId, batas: 50 }));
    }
    if(stokBahanRiwayatOpenId){
      idxBahanHist = reqs.length;
      reqs.push(apiPost('/api/stok/riwayat', { kode_warung: KODE, bahan_id: stokBahanRiwayatOpenId, batas: 50 }));
    }
    let res = await Promise.all(reqs);
    stokRuangRows = Array.isArray(res[0] && res[0].rows) ? res[0].rows : [];
    stokBahanRows = Array.isArray(res[1] && res[1].rows) ? res[1].rows : [];
    stokRiwayatSemuaRows = Array.isArray(res[2] && res[2].rows) ? res[2].rows : [];
    let movRingkasan = res[2] && res[2].ringkasan ? res[2].ringkasan : null;
    if(idxMenuHist >= 0 && res[idxMenuHist]){
      stokMenuRiwayatCache[stokMenuRiwayatOpenId] = Array.isArray(res[idxMenuHist].rows) ? res[idxMenuHist].rows : [];
    }
    if(idxBahanHist >= 0 && res[idxBahanHist]){
      stokBahanRiwayatCache[stokBahanRiwayatOpenId] = Array.isArray(res[idxBahanHist].rows) ? res[idxBahanHist].rows : [];
    }
    if(Array.isArray(db.menus) && db.menus.length){
      let mapStok = new Map(stokRuangRows.map(x => [x.id, x]));
      db.menus.forEach(m => {
        if(!mapStok.has(m.id)) return;
        let row = mapStok.get(m.id);
        m.stok = m.cara_stok === 'porsi' ? (Number(row.stok) || 0) : null;
        if(m.cara_stok === 'porsi' && row.ambang_menipis !== undefined){
          m.ambang_menipis = (row.ambang_menipis === null || row.ambang_menipis === '') ? null : Number(row.ambang_menipis);
        }
        if(m.cara_stok === 'resep'){
          m.dari_bahan = Boolean(row.dari_bahan);
          m.cukup_porsi = row.cukup_porsi !== undefined ? (row.cukup_porsi === null ? null : Number(row.cukup_porsi) || 0) : m.stok;
          m.pembatas = Array.isArray(row.pembatas) ? row.pembatas : [];
          m.berbagi = Boolean(row.berbagi);
          m.berbagi_bahan = Array.isArray(row.berbagi_bahan) ? row.berbagi_bahan : [];
        }
      });
    }
    renderRuangStok();
    renderDaftarBahan();
    isiOpsiFilterPergerakan();
    renderMovReportRingkasan(movRingkasan);
    renderRiwayatStokSemua();
    if(typeof muatRiwayatOpnameBos === 'function') muatRiwayatOpnameBos().catch(function(){});
    if(typeof window.bacaSettingServer === 'function'){
      window.bacaSettingServer('ambang_selisih_bahan', KODE).then(function(d){
        let p = d && d.persen !== undefined ? Number(d.persen) : NaN;
        if(Number.isFinite(p) && p >= 0){
          try{ if(typeof localStorage !== 'undefined') localStorage.setItem(_keyAmbangSelisihLS(), String(p)); }catch(_){}
          let inpAmb = document.getElementById('inSelisihAmbangPct');
          if(inpAmb) inpAmb.value = String(p);
        }
      }).catch(function(){});
    }
    if(typeof muatLaporanSelisihBahanBos === 'function') muatLaporanSelisihBahanBos().catch(function(){});
    if(typeof muatSupplierBos === 'function') muatSupplierBos().catch(function(){});
    if(typeof muatPembelianBos === 'function') muatPembelianBos().catch(function(){});
    if(typeof muatHutangRingkasanBos === 'function') muatHutangRingkasanBos().catch(function(){});
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(listEl) listEl.innerHTML = '<p class="muted text-danger">' + esc(e && e.message ? e.message : TT('gagal', 'Gagal')) + '</p>';
  }finally{
    _stokLoading = false;
    if(_stokNeedReload){
      _stokNeedReload = false;
      muatRuangStok();
    }
  }
}
async function toggleRiwayatMenuStok(menuId){
  if(!menuId) return;
  if(stokMenuRiwayatOpenId === menuId){
    stokMenuRiwayatOpenId = '';
    renderRuangStok();
    return;
  }
  stokMenuRiwayatOpenId = menuId;
  stokMenuRiwayatExpanded[menuId] = false;
  stokMenuRiwayatQuery[menuId] = '';
  delete stokMenuRiwayatCache[menuId];
  renderRuangStok();
  try{
    let r = await apiPost('/api/stok/riwayat', { kode_warung: KODE, menu_id: menuId, batas: 50 });
    stokMenuRiwayatCache[menuId] = Array.isArray(r && r.rows) ? r.rows : [];
    if(stokMenuRiwayatOpenId === menuId) renderRuangStok();
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(stokMenuRiwayatOpenId === menuId){
      stokMenuRiwayatCache[menuId] = [];
      renderRuangStok();
    }
    tampilFeedbackBos('error', (e && e.message) || TT('gagal', 'Gagal'));
  }
}
async function toggleRiwayatBahanStok(bahanId){
  if(!bahanId) return;
  if(stokBahanRiwayatOpenId === bahanId){
    stokBahanRiwayatOpenId = '';
    renderDaftarBahan();
    return;
  }
  stokBahanRiwayatOpenId = bahanId;
  stokBahanRiwayatExpanded[bahanId] = false;
  stokBahanRiwayatQuery[bahanId] = '';
  delete stokBahanRiwayatCache[bahanId];
  renderDaftarBahan();
  try{
    let r = await apiPost('/api/stok/riwayat', { kode_warung: KODE, bahan_id: bahanId, batas: 50 });
    stokBahanRiwayatCache[bahanId] = Array.isArray(r && r.rows) ? r.rows : [];
    if(stokBahanRiwayatOpenId === bahanId) renderDaftarBahan();
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(stokBahanRiwayatOpenId === bahanId){
      stokBahanRiwayatCache[bahanId] = [];
      renderDaftarBahan();
    }
    tampilFeedbackBos('error', (e && e.message) || TT('gagal', 'Gagal'));
  }
}
function toggleSebabLainStok(mode){
  if(mode === 'tambah'){
    let sel = document.getElementById('inTambahSebabPilih');
    let inp = document.getElementById('inTambahSebabLain');
    if(inp) inp.classList.toggle('hidden', !sel || sel.value !== 'lainnya');
  }else{
    let sel = document.getElementById('inAturSebabPilih');
    let inp = document.getElementById('inAturSebabLain');
    if(inp) inp.classList.toggle('hidden', !sel || sel.value !== 'lainnya');
  }
}
function setCepatTambahStok(n){
  let inp = document.getElementById('inTambahJumlahStok');
  if(inp) inp.value = String(n);
}
function setQuickButtonsStok(vals){
  let list = Array.isArray(vals) ? vals : [5, 10, 20];
  ['stokQuick1', 'stokQuick2', 'stokQuick3'].forEach((id, i) => {
    let btn = document.getElementById(id);
    if(!btn || list[i] === undefined) return;
    let v = list[i];
    btn.textContent = '+' + v;
    btn.onclick = function(){ setCepatTambahStok(v); };
  });
}
function bukaSheetTambahStok(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.dari_bahan){
    tampilFeedbackBos('error', TT('stok_mengikuti_bahan_hint', 'Stok menu ini mengikuti bahan.'));
    return;
  }
  let nama = m.nama || m.n || '';
  let curStok = Number(m.stok) || 0;
  stokSheetState = { target: 'menu', mode: 'tambah', id: m.id, menuId: m.id };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('masak_lagi_panel', 'Masak Lagi');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + curStok + ' ' + TT('stok_porsi', 'porsi');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.remove('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.add('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  let wAmb = document.getElementById('stokSheetAmbangWrap'); if(wAmb) wAmb.classList.add('hidden');
  setQuickButtonsStok([5, 10, 20]);
  let jInp = document.getElementById('inTambahJumlahStok');
  if(jInp){ jInp.step = '1'; jInp.min = '1'; jInp.value = '10'; jInp.placeholder = '10'; }
  let sel = document.getElementById('inTambahSebabPilih'); if(sel) sel.value = 'beli_pagi';
  let lain = document.getElementById('inTambahSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'stokSheet', target: 'menu', mode: 'tambah', id: m.id } });
}
function bukaSheetAturStok(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.dari_bahan){
    tampilFeedbackBos('error', TT('stok_mengikuti_bahan_hint', 'Stok menu ini mengikuti bahan.'));
    return;
  }
  let nama = m.nama || m.n || '';
  let curStok = Number(m.stok) || 0;
  stokSheetState = { target: 'menu', mode: 'atur', id: m.id, menuId: m.id };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('betulkan_stok', 'Betulkan Stok');
  let subEl = document.getElementById('stokSheetSub');
  if(subEl) subEl.textContent = nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + curStok + ' ' + TT('stok_porsi', 'porsi');
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.add('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.remove('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  let wAmb = document.getElementById('stokSheetAmbangWrap'); if(wAmb) wAmb.classList.add('hidden');
  let sInp = document.getElementById('inAturStokBaru');
  if(sInp){ sInp.step = '1'; sInp.min = '0'; sInp.value = String(Math.max(0, curStok)); }
  let sel = document.getElementById('inAturSebabPilih'); if(sel) sel.value = 'koreksi';
  let lain = document.getElementById('inAturSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'stokSheet', target: 'menu', mode: 'atur', id: m.id } });
}
function bukaSheetTambahBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let isKosong = b.stok === null || b.stok === undefined || String(b.stok).trim() === '';
  let curStok = isKosong ? null : (Number(b.stok) || 0);
  stokSheetState = { target: 'bahan', mode: 'tambah', id: b.id, menuId: '' };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('catat_pembelian_panel', 'Catat Pembelian');
  let subEl = document.getElementById('stokSheetSub');
  let stokNowLbl = isKosong ? TT('bahan_stok_modal_saja', 'Modal saja') : (formatAngkaStok(curStok) + (sat ? ' ' + sat : ''));
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + stokNowLbl;
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.remove('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.add('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.remove('hidden');
  let wAmb = document.getElementById('stokSheetAmbangWrap'); if(wAmb) wAmb.classList.remove('hidden');
  let ambInp = document.getElementById('inTambahAmbang');
  if(ambInp) ambInp.value = (b.ambang_menipis !== null && b.ambang_menipis !== undefined && Number(b.ambang_menipis) > 0) ? formatAngkaStok(b.ambang_menipis) : '';
  let lblHb = document.getElementById('lblTambahHargaBeli');
  if(lblHb){
    let satLbl = sat ? labelSatuanLayar(sat) : TT('satuan_umum', 'satuan');
    lblHb.textContent = TT('bahan_harga_beli_per_hint', 'Harga beli per {s} (opsional, untuk hitung modal resep)').replace('{s}', satLbl);
  }
  let hbInp = document.getElementById('inTambahHargaBeli');
  if(hbInp){
    hbInp.value = '';
    hbInp.placeholder = (b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? formatAngkaStok(b.harga_beli) + (sat ? ' / ' + labelSatuanLayar(sat) : '') : ('0' + (sat ? ' / ' + labelSatuanLayar(sat) : ' / ' + TT('satuan_umum', 'satuan')));
  }
  setQuickButtonsStok([100, 500, 1000]);
  let jInp = document.getElementById('inTambahJumlahStok');
  if(jInp){ jInp.step = 'any'; jInp.min = '0.0001'; jInp.value = ''; jInp.placeholder = sat ? ('0 ' + sat) : '0'; }
  let sel = document.getElementById('inTambahSebabPilih'); if(sel) sel.value = 'beli_pagi';
  let lain = document.getElementById('inTambahSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'stokSheet', target: 'bahan', mode: 'tambah', id: b.id } });
}
function bukaSheetAturBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let isKosong = b.stok === null || b.stok === undefined || String(b.stok).trim() === '';
  let curStok = isKosong ? null : (Number(b.stok) || 0);
  stokSheetState = { target: 'bahan', mode: 'atur', id: b.id, menuId: '' };
  let titleEl = document.getElementById('stokSheetTitle');
  if(titleEl) titleEl.textContent = TT('betulkan_stok', 'Betulkan Stok');
  let subEl = document.getElementById('stokSheetSub');
  let stokNowLbl = isKosong ? TT('bahan_stok_modal_saja', 'Modal saja') : (formatAngkaStok(curStok) + (sat ? ' ' + sat : ''));
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + stokNowLbl;
  let wT = document.getElementById('stokSheetTambahWrap'); if(wT) wT.classList.add('hidden');
  let wA = document.getElementById('stokSheetAturWrap'); if(wA) wA.classList.remove('hidden');
  let wH = document.getElementById('stokSheetHargaBeliWrap'); if(wH) wH.classList.add('hidden');
  let wAmb = document.getElementById('stokSheetAmbangWrap'); if(wAmb) wAmb.classList.remove('hidden');
  let ambInp = document.getElementById('inTambahAmbang');
  if(ambInp) ambInp.value = (b.ambang_menipis !== null && b.ambang_menipis !== undefined && Number(b.ambang_menipis) > 0) ? formatAngkaStok(b.ambang_menipis) : '';
  let sInp = document.getElementById('inAturStokBaru');
  if(sInp){ sInp.step = 'any'; sInp.min = '0'; sInp.value = isKosong ? '' : formatAngkaStok(curStok); }
  let sel = document.getElementById('inAturSebabPilih'); if(sel) sel.value = 'koreksi';
  let lain = document.getElementById('inAturSebabLain'); if(lain){ lain.value = ''; lain.classList.add('hidden'); }
  let errEl = document.getElementById('stokSheetErr'); if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalStokBos'); if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'stokSheet', target: 'bahan', mode: 'atur', id: b.id } });
}
let kurangBahanSheetId = '';
function bukaSheetKurangBahan(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  if(b.stok === null || b.stok === undefined || String(b.stok).trim() === ''){
    tampilFeedbackBos('error', TT('bahan_kurang_stok_kosong', 'Stok bahan belum diisi; tidak bisa dikurangi.'));
    return;
  }
  kurangBahanSheetId = b.id;
  let sat = String(b.satuan || '').trim();
  let curStok = Number(b.stok) || 0;
  let subEl = document.getElementById('kurangBahanSub');
  if(subEl) subEl.textContent = b.nama + ' • ' + TT('stok_sekarang', 'Stok sekarang') + ': ' + formatAngkaStok(curStok) + (sat ? ' ' + sat : '');
  let jInp = document.getElementById('inKurangBahanJumlah');
  if(jInp){ jInp.value = ''; jInp.placeholder = sat ? ('0 ' + sat) : '0'; }
  let aSel = document.getElementById('inKurangBahanAlasan');
  if(aSel) aSel.value = 'rusak';
  let cInp = document.getElementById('inKurangBahanCatatan');
  if(cInp) cInp.value = '';
  let errEl = document.getElementById('kurangBahanErr');
  if(errEl) errEl.textContent = '';
  let modal = document.getElementById('modalKurangBahanBos');
  if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'stokSheet', target: 'bahan', mode: 'kurang', id: b.id } });
}
function tutupSheetKurangBahan(){
  let modal = document.getElementById('modalKurangBahanBos');
  if(modal) modal.classList.remove('open');
  kurangBahanSheetId = '';
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanKurangBahan(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanKurangBahan');
  let errEl = document.getElementById('kurangBahanErr');
  if(errEl) errEl.textContent = '';
  if(!kurangBahanSheetId) return;
  let rawJ = (document.getElementById('inKurangBahanJumlah')?.value || '').trim();
  let jNum = Number(rawJ);
  if(!rawJ || !Number.isFinite(jNum) || jNum <= 0){
    if(errEl) errEl.textContent = TT('kurang_bahan_wajib_pos', 'Jumlah kurang bahan harus lebih dari 0.');
    return;
  }
  let alasan = document.getElementById('inKurangBahanAlasan')?.value || 'rusak';
  let catatan = (document.getElementById('inKurangBahanCatatan')?.value || '').trim();
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/bahan/kurang', {
      kode_warung: KODE,
      bahan_id: kurangBahanSheetId,
      jumlah: jNum,
      alasan,
      catatan,
    });
    if(res && Array.isArray(res.menu_diperbarui) && Array.isArray(db.menus)){
      res.menu_diperbarui.forEach(u => {
        let mMenu = db.menus.find(x => x.id === u.menu_id);
        if(mMenu && u.stok_sesudah !== undefined) mMenu.stok = Number(u.stok_sesudah) || 0;
      });
    }
    tutupSheetKurangBahan();
    renderRakit();
    await muatRuangStok();
    tampilFeedbackBos('success', TT('kurang_bahan_berhasil', 'Pengurangan bahan berhasil dicatat.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetKurangBahan(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
function tutupSheetStok(){
  let modal = document.getElementById('modalStokBos');
  if(modal) modal.classList.remove('open');
  stokSheetState = { target: 'menu', mode: '', id: '', menuId: '' };
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanSheetStok(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanStokSheet');
  let errEl = document.getElementById('stokSheetErr');
  if(errEl) errEl.textContent = '';
  let target = (stokSheetState && stokSheetState.target) || 'menu';
  let itemId = (stokSheetState && (stokSheetState.id || stokSheetState.menuId)) || '';
  if(!stokSheetState || !itemId) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let mode = stokSheetState.mode;
  let endpoint = '';
  let payload = target === 'bahan'
    ? { kode_warung: KODE, bahan_id: itemId }
    : { kode_warung: KODE, menu_id: itemId };
  if(mode === 'tambah'){
    let rawJ = (document.getElementById('inTambahJumlahStok')?.value || '').trim();
    let jNum = Number(rawJ);
    if(target === 'bahan'){
      if(!rawJ || !Number.isFinite(jNum) || jNum <= 0){
        if(errEl) errEl.textContent = TT('bahan_jumlah_wajib_pos', 'Jumlah tambah bahan harus lebih dari 0.');
        return;
      }
      let rawHb = (document.getElementById('inTambahHargaBeli')?.value || '').trim();
      if(rawHb !== ''){
        let hbNum = parseHargaInputBos(rawHb);
        if(!Number.isFinite(hbNum) || hbNum < 0){
          if(errEl) errEl.textContent = TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.');
          return;
        }
        payload.harga_beli = hbNum;
      }
      let ambElT = document.getElementById('inTambahAmbang');
      if(ambElT){
        let rawAmbT = (ambElT.value || '').trim();
        if(rawAmbT === ''){
          payload.ambang_menipis = null;
        }else{
          let ambNumT = Number(rawAmbT);
          if(!Number.isFinite(ambNumT) || ambNumT < 0){
            if(errEl) errEl.textContent = TT('ambang_menipis_tidak_valid', 'Batas menipis harus angka >= 0.');
            return;
          }
          payload.ambang_menipis = ambNumT;
        }
      }
    }else if(!rawJ || !Number.isFinite(jNum) || jNum <= 0 || Math.floor(jNum) !== jNum){
      if(errEl) errEl.textContent = TT('stok_jumlah_wajib_pos', 'Jumlah tambah harus lebih dari 0.');
      return;
    }
    let selVal = document.getElementById('inTambahSebabPilih')?.value || 'beli_pagi';
    let sebab = '';
    if(selVal === 'lainnya'){
      sebab = (document.getElementById('inTambahSebabLain')?.value || '').trim();
      if(!sebab){
        if(errEl) errEl.textContent = TT('stok_sebab_wajib', 'Sebab wajib diisi.');
        return;
      }
    }else{
      sebab = TT('sebab_beli_pagi', 'Beli / Buat pagi');
    }
    endpoint = target === 'bahan' ? '/api/bahan/tambah' : '/api/stok/tambah';
    payload.jumlah = target === 'bahan' ? jNum : Math.floor(jNum);
    payload.sebab = sebab;
  }else if(mode === 'atur'){
    let rawS = (document.getElementById('inAturStokBaru')?.value ?? '').trim();
    let sNum = Number(rawS);
    if(target === 'bahan'){
      if(rawS === '' || !Number.isFinite(sNum) || sNum < 0){
        if(errEl) errEl.textContent = TT('bahan_stok_tidak_negatif', 'Stok bahan tidak boleh negatif.');
        return;
      }
      let ambElA = document.getElementById('inTambahAmbang');
      if(ambElA){
        let rawAmbA = (ambElA.value || '').trim();
        if(rawAmbA === ''){
          payload.ambang_menipis = null;
        }else{
          let ambNumA = Number(rawAmbA);
          if(!Number.isFinite(ambNumA) || ambNumA < 0){
            if(errEl) errEl.textContent = TT('ambang_menipis_tidak_valid', 'Batas menipis harus angka >= 0.');
            return;
          }
          payload.ambang_menipis = ambNumA;
        }
      }
    }else if(rawS === '' || !Number.isFinite(sNum) || sNum < 0 || Math.floor(sNum) !== sNum){
      if(errEl) errEl.textContent = TT('stok_baru_tidak_negatif', 'Stok baru tidak boleh negatif.');
      return;
    }
    let selVal = document.getElementById('inAturSebabPilih')?.value || 'koreksi';
    let sebab = '';
    if(selVal === 'lainnya'){
      sebab = (document.getElementById('inAturSebabLain')?.value || '').trim();
    }else if(selVal === 'rusak'){
      sebab = TT('sebab_rusak_buang', 'Rusak / terbuang');
    }else{
      sebab = TT('sebab_koreksi_hitung', 'Koreksi hitung');
    }
    if(!sebab){
      if(errEl) errEl.textContent = TT('stok_sebab_wajib', 'Sebab wajib diisi.');
      return;
    }
    endpoint = target === 'bahan' ? '/api/bahan/atur' : '/api/stok/atur';
    payload.stok_baru = target === 'bahan' ? sNum : Math.floor(sNum);
    payload.sebab = sebab;
  }else{
    return;
  }
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost(endpoint, payload);
    if(target === 'menu'){
      let mMenu = db.menus.find(x => x.id === itemId);
      if(mMenu && res && res.stok_baru !== undefined) mMenu.stok = Number(res.stok_baru) || 0;
    }else if(res && Array.isArray(res.menu_diperbarui) && Array.isArray(db.menus)){
      res.menu_diperbarui.forEach(u => {
        let mMenu = db.menus.find(x => x.id === u.menu_id);
        if(mMenu){
          if(u.stok_sesudah !== undefined) mMenu.stok = u.stok_sesudah === null ? null : (Number(u.stok_sesudah) || 0);
          if(u.modal_lengkap !== undefined){
            mMenu.modal_lengkap = Boolean(u.modal_lengkap);
            mMenu.modal_bahan_kurang = Array.isArray(u.modal_bahan_kurang) ? u.modal_bahan_kurang : [];
            if(u.modal_lengkap && u.modal_sesudah !== undefined){
              mMenu.modal_resep = Number(u.modal_sesudah) || 0;
              mMenu.modal = Number(u.modal_sesudah) || 0;
            } else {
              mMenu.modal_resep = null;
            }
          }
        }
      });
    }
    tutupSheetStok();
    renderRakit();
    await muatRuangStok();
    if(target === 'bahan') await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', (res && res.disahkan) ? TT('pengesahan_stok', 'Pengesahan kira fizikal tercatat.') : TT('stok_berhasil_disimpan', 'Stok berhasil diperbarui.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetStok(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
function updateLabelHargaBahanBaru(){
  let sInp = document.getElementById('inBahanBaruSatuan');
  let lbl = document.getElementById('lblBahanBaruHargaBeli');
  let hInp = document.getElementById('inBahanBaruHargaBeli');
  let sat = normalisasiSatuanLayar(sInp ? sInp.value : '');
  if(lbl){
    lbl.textContent = sat
      ? TT('bahan_harga_beli_per_hint', 'Harga beli per {s} (opsional, untuk hitung modal resep)').replace('{s}', labelSatuanLayar(sat))
      : TT('harga_beli_per_satuan', 'Harga beli per satuan (opsional, contoh: per kg / per L)');
  }
  if(hInp){
    hInp.placeholder = sat ? ('0 / ' + labelSatuanLayar(sat)) : ('0 / ' + TT('satuan_umum', 'satuan'));
  }
}
let _hargaBahanModalState = { bahanId: '', nama: '', satLbl: '' };
function ubahHargaBahanBos(bahanId){
  let b = stokBahanRows.find(x => x.id === bahanId);
  if(!b) return;
  let sat = String(b.satuan || '').trim();
  let satLbl = sat ? labelSatuanLayar(sat) : TT('satuan_umum', 'satuan');
  let cur = (b.harga_beli !== null && b.harga_beli !== undefined && b.harga_beli !== '') ? String(b.harga_beli) : '';
  _hargaBahanModalState = { bahanId: bahanId, nama: b.nama, satLbl: satLbl };
  let modal = document.getElementById('modalHargaBahanBos');
  if(!modal) return;
  let sub = document.getElementById('hargaBahanSub');
  if(sub) sub.textContent = b.nama + ' • per ' + satLbl;
  let inp = document.getElementById('inHargaBahanVal');
  if(inp){
    inp.value = cur;
    inp.placeholder = '0 / ' + satLbl;
  }
  let errEl = document.getElementById('hargaBahanErr');
  if(errEl) errEl.textContent = '';
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'hargaBahan', bahanId: bahanId } });
  if(inp && typeof inp.focus === 'function'){ setTimeout(function(){ try{ inp.focus(); }catch(_){} }, 40); }
}
function tutupModalHargaBahanBos(){
  let modal = document.getElementById('modalHargaBahanBos');
  if(modal) modal.classList.remove('open');
  _hargaBahanModalState = { bahanId: '', nama: '', satLbl: '' };
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanHargaBahanModalBos(btnEl){
  let st = _hargaBahanModalState || {};
  if(!st.bahanId) return;
  let errEl = document.getElementById('hargaBahanErr');
  if(errEl) errEl.textContent = '';
  let inp = document.getElementById('inHargaBahanVal');
  let trimmed = String((inp ? inp.value : '') || '').trim();
  let hargaVal = null;
  if(trimmed !== ''){
    let n = parseHargaInputBos(trimmed);
    if(!Number.isFinite(n) || n < 0){
      let msgInv = TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.');
      if(errEl) errEl.textContent = msgInv;
      tampilFeedbackBos('error', msgInv);
      return;
    }
    hargaVal = n;
  }
  setBtnBusy(btnEl, true, '...');
  try{
    await apiPost('/api/bahan/harga', { kode_warung: KODE, bahan_id: st.bahanId, harga_beli: hargaVal });
    tutupModalHargaBahanBos();
    await muatRuangStok();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', TT('harga_bahan_diperbarui', 'Harga {nama} per {s} diperbarui.').replace('{nama}', st.nama).replace('{s}', st.satLbl));
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal_ubah_harga_bahan', 'Gagal ubah harga bahan');
    tanganiErrorBos(e, TT('gagal_ubah_harga_bahan', 'Gagal ubah harga bahan'), btnEl);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
function bukaSheetBahanBaru(){
  let nInp = document.getElementById('inBahanBaruNama'); if(nInp) nInp.value = '';
  let sInp = document.getElementById('inBahanBaruSatuan');
  if(sInp){
    sInp.value = '';
    if(!sInp._hargaLblBound){
      sInp.addEventListener('change', updateLabelHargaBahanBaru);
      sInp.addEventListener('input', updateLabelHargaBahanBaru);
      sInp._hargaLblBound = true;
    }
  }
  let aInp = document.getElementById('inBahanBaruStokAwal'); if(aInp) aInp.value = '';
  let hInp = document.getElementById('inBahanBaruHargaBeli'); if(hInp) hInp.value = '';
  let ambInp = document.getElementById('inBahanBaruAmbang'); if(ambInp) ambInp.value = '';
  let errEl = document.getElementById('bahanBaruErr'); if(errEl) errEl.textContent = '';
  updateLabelHargaBahanBaru();
  let modal = document.getElementById('modalBahanBaruBos'); if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'bahanBaru' } });
}
function tutupSheetBahanBaru(){
  let modal = document.getElementById('modalBahanBaruBos');
  if(modal) modal.classList.remove('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
async function simpanBahanBaru(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanBahanBaru');
  let errEl = document.getElementById('bahanBaruErr');
  if(errEl) errEl.textContent = '';
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let nama = (document.getElementById('inBahanBaruNama')?.value || '').trim();
  if(!nama){
    if(errEl) errEl.textContent = TT('bahan_nama_wajib', 'Nama bahan wajib diisi.');
    return;
  }
  let satuanRaw = (document.getElementById('inBahanBaruSatuan')?.value || '').trim();
  let satuan = normalisasiSatuanLayar(satuanRaw);
  if(!satuan){
    if(errEl) errEl.textContent = TT('bahan_satuan_wajib', 'Satuan bahan wajib diisi.');
    return;
  }
  let rawAwal = (document.getElementById('inBahanBaruStokAwal')?.value ?? '').trim();
  let stokAwal = rawAwal === '' ? null : Number(rawAwal);
  if(stokAwal !== null && (!Number.isFinite(stokAwal) || stokAwal < 0)){
    if(errEl) errEl.textContent = TT('bahan_stok_tidak_negatif', 'Stok bahan tidak boleh negatif.');
    return;
  }
  let rawHb = (document.getElementById('inBahanBaruHargaBeli')?.value || '').trim();
  let rawAmb = (document.getElementById('inBahanBaruAmbang')?.value ?? '').trim();
  let payload = { kode_warung: KODE, nama, satuan, stok_awal: stokAwal };
  if(rawHb !== ''){
    let hbNum = parseHargaInputBos(rawHb);
    if(!Number.isFinite(hbNum) || hbNum < 0){
      if(errEl) errEl.textContent = TT('bahan_harga_tidak_valid', 'Harga beli tidak valid.');
      return;
    }
    payload.harga_beli = hbNum;
  }
  if(rawAmb !== ''){
    let ambNum = Number(rawAmb);
    if(!Number.isFinite(ambNum) || ambNum < 0){
      if(errEl) errEl.textContent = TT('ambang_menipis_tidak_valid', 'Batas menipis harus angka >= 0.');
      return;
    }
    payload.ambang_menipis = ambNum;
  }
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/bahan/buat', payload);
    tutupSheetBahanBaru();
    await muatRuangStok();
    tampilFeedbackBos('success', TT('bahan_berhasil_dibuat', 'Bahan berhasil ditambahkan.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetBahanBaru(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
async function hapusBahanStok(bahanId, btnEl){
  if(!bahanId) return;
  let b = stokBahanRows.find(x => x.id === bahanId);
  let label = TT('konfirmasi_hapus_bahan', 'Hapus bahan ini?') + (b && b.nama ? ' (' + b.nama + ')' : '');
  if(!confirm(label)) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    tampilFeedbackBos('error', TT('offline', 'OFFLINE'));
    return;
  }
  setBtnBusy(btnEl, true, TT('memproses', 'Memproses...'));
  try{
    await apiPost('/api/bahan/hapus', { kode_warung: KODE, bahan_id: bahanId });
    if(stokBahanRiwayatOpenId === bahanId) stokBahanRiwayatOpenId = '';
    delete stokBahanRiwayatCache[bahanId];
    await muatRuangStok();
    tampilFeedbackBos('success', TT('bahan_berhasil_dihapus', 'Bahan berhasil dihapus.'));
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', btnEl); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btnEl, false);
  }
}
function hitungDetailPerkiraanPorsiLayar(rows, bahanList){
  if(!Array.isArray(rows) || !rows.length) return { porsi: null, pembatas: [] };
  let map = new Map((Array.isArray(bahanList) ? bahanList : []).map(b => [b.id, b]));
  let minPorsi = null;
  let pembatasSet = new Set();
  for(let i = 0; i < rows.length; i++){
    let r = rows[i];
    if(!r || !r.bahan_id) return { porsi: null, pembatas: [] };
    let q = Number(r.qty);
    if(!Number.isFinite(q) || q <= 0) return { porsi: null, pembatas: [] };
    let b = map.get(r.bahan_id);
    if(!b) return { porsi: null, pembatas: [] };
    if(b.stok === null || b.stok === undefined || String(b.stok).trim() === '') continue;
    let stok = Number(b.stok);
    if(!Number.isFinite(stok)) continue;
    let bSatRaw = String(b.satuan || '').trim();
    let rSatRaw = String(r.satuan || '').trim();
    let p;
    if(!bSatRaw && !rSatRaw){
      if(stok <= 0){ p = 0n; }
      else{
        let stokBi = decimalToScaledBigIntLayar(stok, BASIS_SCALE_DIGITS_LAYAR);
        let qtyBi = decimalToScaledBigIntLayar(q, BASIS_SCALE_DIGITS_LAYAR);
        if(stokBi === null || qtyBi === null || qtyBi <= 0n) return { porsi: null, pembatas: [] };
        p = stokBi / qtyBi;
      }
    }else{
      let bSat = normalisasiSatuanLayar(bSatRaw);
      let rSat = rSatRaw ? normalisasiSatuanLayar(rSatRaw) : bSat;
      if(!bSat || !rSat || !satuanSekeluargaLayar(bSat, rSat)) return { porsi: null, pembatas: [] };
      if(stok <= 0){ p = 0n; }
      else if(Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, bSat) && Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, rSat)){
        let stokBasis = keBasisSatuanLayar(stok, bSat);
        let qtyBasis = keBasisSatuanLayar(q, rSat);
        if(stokBasis === null || qtyBasis === null || qtyBasis <= 0n) return { porsi: null, pembatas: [] };
        p = stokBasis / qtyBasis;
      }else{
        let stokBi = decimalToScaledBigIntLayar(stok, BASIS_SCALE_DIGITS_LAYAR);
        let qtyBi = decimalToScaledBigIntLayar(q, BASIS_SCALE_DIGITS_LAYAR);
        if(stokBi === null || qtyBi === null || qtyBi <= 0n) return { porsi: null, pembatas: [] };
        p = stokBi / qtyBi;
      }
    }
    if(p < 0n) p = 0n;
    if(minPorsi === null || p < minPorsi){
      minPorsi = p;
      pembatasSet = new Set();
      if(b.nama) pembatasSet.add(String(b.nama));
    }else if(p === minPorsi){
      if(b.nama) pembatasSet.add(String(b.nama));
    }
  }
  return {
    porsi: minPorsi === null ? null : Number(minPorsi),
    pembatas: Array.from(pembatasSet).sort((a, b) => a.localeCompare(b)),
  };
}
function hitungPerkiraanPorsiLayar(rows, bahanList){
  return hitungDetailPerkiraanPorsiLayar(rows, bahanList).porsi;
}
function hitungModalPreviewLayar(rows, bahanList){
  if(!Array.isArray(rows) || !rows.length) return { kosong: true, lengkap: false, modal: null, kurang: [] };
  let bahanMap = new Map((Array.isArray(bahanList) ? bahanList : []).map(b => [b.id, b]));
  let total = 0;
  let kurang = [];
  let kurangSet = new Set();
  for(let i = 0; i < rows.length; i++){
    let r = rows[i];
    if(!r || !r.bahan_id) continue;
    let q = Number(r.qty);
    if(!Number.isFinite(q) || q <= 0) continue;
    let b = bahanMap.get(r.bahan_id);
    if(!b){ continue; }
    let hasHb = b.harga_beli !== null && b.harga_beli !== undefined && String(b.harga_beli).trim() !== '' && Number.isFinite(Number(b.harga_beli)) && Number(b.harga_beli) >= 0;
    if(!hasHb){
      if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
      continue;
    }
    let bSat = normalisasiSatuanLayar(b.satuan);
    let rSat = normalisasiSatuanLayar(r.satuan) || bSat;
    let qtyBahan = q;
    if(bSat && rSat){
      if(!satuanSekeluargaLayar(bSat, rSat)){
        if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
        continue;
      }
      if(Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, bSat) && Object.prototype.hasOwnProperty.call(SATUAN_BAHAN_INFO, rSat)){
        let fR = keBasisSatuanLayar(q, rSat);
        let fB = keBasisSatuanLayar(1, bSat);
        if(fR === null || fB === null || fB <= 0n){
          if(!kurangSet.has(b.id)){ kurangSet.add(b.id); kurang.push(String(b.nama || b.id)); }
          continue;
        }
        qtyBahan = Number(fR) / Number(fB);
      }else{
        qtyBahan = q;
      }
    }
    total += qtyBahan * Number(b.harga_beli);
  }
  return {
    kosong: false,
    lengkap: kurang.length === 0,
    modal: kurang.length === 0 ? Math.round(total * 100) / 100 : null,
    kurang: kurang.sort((a, b) => a.localeCompare(b)),
  };
}
function hitungKalkulatorMasakBanyak(rows, bahanList, jumlahPorsi){
  let porsiNum = Math.floor(Number(jumlahPorsi));
  if(!Number.isFinite(porsiNum) || porsiNum < 1) porsiNum = 1;
  let bahanMap = new Map((Array.isArray(bahanList) ? bahanList : []).map(b => [b.id, b]));
  let items = [];
  if(Array.isArray(rows)){
    for(let i = 0; i < rows.length; i++){
      let r = rows[i];
      if(!r || !r.bahan_id) continue;
      let q = Number(r.qty);
      if(!Number.isFinite(q) || q <= 0) continue;
      let b = bahanMap.get(r.bahan_id);
      if(!b) continue;
      let satNorm = normalisasiSatuanLayar(r.satuan) || normalisasiSatuanLayar(b.satuan);
      let qScaled = decimalToScaledBigIntLayar(q, BASIS_SCALE_DIGITS_LAYAR);
      let totalQty = q * porsiNum;
      if(qScaled !== null){
        let prod = qScaled * BigInt(porsiNum);
        let div = 10n ** BigInt(BASIS_SCALE_DIGITS_LAYAR);
        let whole = prod / div;
        let rem = prod % div;
        if(rem === 0n){
          totalQty = Number(whole);
        } else {
          let frac = String(rem).padStart(BASIS_SCALE_DIGITS_LAYAR, '0').replace(/0+$/, '');
          totalQty = Number(whole.toString() + '.' + frac);
        }
      }
      items.push({
        bahan_id: b.id,
        nama: String(b.nama || b.id),
        qty_per_porsi: q,
        total_qty: totalQty,
        satuan: satNorm,
        satuan_label: labelSatuanLayar(satNorm),
      });
    }
  }
  let mPrev = hitungModalPreviewLayar(rows, bahanList);
  let modalPerPorsi = (mPrev && mPrev.lengkap && mPrev.modal !== null) ? mPrev.modal : null;
  let totalModal = null;
  if(modalPerPorsi !== null){
    let mSen = Math.round(modalPerPorsi * 100);
    totalModal = (mSen * porsiNum) / 100;
  }
  return {
    jumlah_porsi: porsiNum,
    items,
    modal_per_porsi: modalPerPorsi,
    total_modal: totalModal,
    modal_lengkap: Boolean(mPrev && mPrev.lengkap),
    kurang: mPrev && Array.isArray(mPrev.kurang) ? mPrev.kurang : [],
  };
}
function renderKalkulatorMasakBanyak(){
  let resEl = document.getElementById('rincianKalkulatorHasil');
  if(!resEl) return;
  let inp = document.getElementById('inKalkMasakPorsi');
  let kalk = hitungKalkulatorMasakBanyak(rincianSheetState.rows, stokBahanRows, inp ? inp.value : 10);
  if(!kalk.items.length){
    resEl.innerHTML = `<span class="muted">${esc(TT('kalk_masak_kosong', 'Tambahkan bahan di atas untuk melihat hitungan.'))}</span>`;
    return;
  }
  let lines = kalk.items.map(it => {
    let satTxt = it.satuan_label ? (' ' + esc(it.satuan_label)) : '';
    return `<div>${esc(it.nama)} ${esc(formatAngkaStok(it.qty_per_porsi))}${satTxt} × ${kalk.jumlah_porsi} = <b>${esc(formatAngkaStok(it.total_qty))}${satTxt}</b></div>`;
  }).join('');
  let modalHtml = '';
  if(kalk.total_modal !== null){
    modalHtml = `<div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--line,#e5e7eb)">${esc(TT('kalk_masak_total_modal', 'Total modal'))} ${esc(FM(kalk.modal_per_porsi))} × ${kalk.jumlah_porsi} = <b>${esc(FM(kalk.total_modal))}</b></div>`;
  }
  resEl.innerHTML = lines + modalHtml;
}
function updatePreviewRincian(){
  let el = document.getElementById('rincianPreviewPorsi');
  if(!el) return;
  let detail = hitungDetailPerkiraanPorsiLayar(rincianSheetState.rows, stokBahanRows);
  let porsi = detail.porsi;
  el.classList.remove('is-habis', 'is-menipis', 'is-aman');
  if(porsi === null){
    el.textContent = '-';
  } else {
    let pText = porsi + ' ' + TT('stok_porsi', 'porsi');
    if(detail.pembatas.length){
      pText += ' · ' + TT('menu_pembatas_label', 'Pembatas') + ': ' + detail.pembatas.join(', ');
    }
    el.textContent = pText;
    el.classList.add(porsi <= 0 ? 'is-habis' : (porsi <= 5 ? 'is-menipis' : 'is-aman'));
  }
  let mEl = document.getElementById('rincianPreviewModal');
  if(mEl){
    let mPrev = hitungModalPreviewLayar(rincianSheetState.rows, stokBahanRows);
    mEl.classList.remove('text-danger', 'text-success');
    if(mPrev.kosong){
      mEl.textContent = '-';
    } else if(mPrev.lengkap && mPrev.modal !== null){
      mEl.textContent = FM(mPrev.modal);
      mEl.classList.add('text-success');
    } else {
      mEl.textContent = '⚠ ' + TT('harga_bahan_belum_lengkap', 'harga bahan belum lengkap') + (mPrev.kurang.length ? ' (' + mPrev.kurang.join(', ') + ')' : '');
      mEl.classList.add('text-danger');
    }
  }
  renderKalkulatorMasakBanyak();
}
function renderBarisRincian(){
  let wrap = document.getElementById('listRincianRows');
  if(!wrap) return;
  let rows = Array.isArray(rincianSheetState.rows) ? rincianSheetState.rows : [];
  if(!stokBahanRows.length){
    wrap.innerHTML = '<div class="riwayat-lipat-kosong muted"><span>' + esc(TT('rincian_belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dulu di bagian Daftar Bahan.')) + '</span><button type="button" class="btn-ghost riwayat-lipat-kosong-btn" onclick="bukaSheetBahanBaru()">+ Bahan Baru</button></div>';
    updatePreviewRincian();
    return;
  }
  if(!rows.length){
    wrap.innerHTML = '';
    updatePreviewRincian();
    return;
  }
  let bahanMap = new Map(stokBahanRows.map(b => [b.id, b]));
  let stokLbl = TT('rincian_stok_label', 'Stok');
  let pilihLbl = TT('rincian_pilih_bahan', '-- Pilih bahan --');
  let qtyPh = TT('rincian_qty_per_porsi', 'Qty / porsi');
  wrap.innerHTML = rows.map((r, idx) => {
    let selB = r.bahan_id ? bahanMap.get(r.bahan_id) : null;
    let famUnits = selB ? getSatuanSekeluargaLayar(selB.satuan) : [];
    let curUnit = normalisasiSatuanLayar(r.satuan) || (selB ? normalisasiSatuanLayar(selB.satuan) : '');
    if(famUnits.length && famUnits.indexOf(curUnit) < 0) curUnit = famUnits[0];
    let modalSajaLbl = TT('bahan_stok_modal_saja', 'Modal saja');
    let opts = `<option value="">${esc(pilihLbl)}</option>` + stokBahanRows.map(b => {
      let satB = String(b.satuan || '').trim();
      let isK = b.stok === null || b.stok === undefined || String(b.stok).trim() === '';
      let info = isK
        ? `${b.nama} (${satB ? labelSatuanLayar(satB) + ' · ' : ''}${modalSajaLbl})`
        : `${b.nama} (${stokLbl}: ${formatAngkaStok(b.stok)}${satB ? ' ' + labelSatuanLayar(satB) : ''})`;
      let selAttr = b.id === r.bahan_id ? ' selected' : '';
      return `<option value="${esc(b.id)}"${selAttr}>${esc(info)}</option>`;
    }).join('');
    let unitSelectHtml = famUnits.length
      ? `<select class="stok-rincian-unit" id="rincianUnit_${idx}" onchange="ubahBarisRincian(${idx}, 'satuan', this.value)">${famUnits.map(u => `<option value="${esc(u)}"${u === curUnit ? ' selected' : ''}>${esc(labelSatuanLayar(u))}</option>`).join('')}</select>`
      : `<select class="stok-rincian-unit" id="rincianUnit_${idx}" disabled><option value="">-</option></select>`;
    let qtyVal = (r.qty === undefined || r.qty === null) ? '' : String(r.qty);
    return `<div class="stok-rincian-row" data-rincian-idx="${idx}">
      <select class="stok-rincian-bahan" onchange="ubahBarisRincian(${idx}, 'bahan_id', this.value)">${opts}</select>
      <input type="number" min="0.0001" step="any" placeholder="${esc(qtyPh)}" value="${esc(qtyVal)}" oninput="ubahBarisRincian(${idx}, 'qty', this.value)">
      ${unitSelectHtml}
      <button type="button" class="btn-ghost resep-del-btn" onclick="hapusBarisRincian(${idx})" aria-label="${esc(TT('hapus', 'Hapus'))}">&times;</button>
    </div>`;
  }).join('');
  updatePreviewRincian();
}
async function bukaSheetRincianMenu(menuId){
  let m = stokRuangRows.find(x => x.id === menuId) || db.menus.find(x => x.id === menuId);
  if(!m) return;
  if(m.cara_stok !== 'resep'){
    tampilFeedbackBos('error', m.cara_stok === 'porsi'
      ? TT('rincian_tidak_untuk_porsi', 'Menu hitung porsi tidak boleh memiliki rincian bahan.')
      : TT('rincian_tidak_untuk_tidak', 'Menu yang tidak menghitung stok tidak memiliki rincian bahan.'));
    return;
  }
  let nama = m.nama || m.n || '';
  rincianSheetState = { menuId: m.id, namaMenu: nama, rows: [] };
  let subEl = document.getElementById('rincianSheetSub');
  if(subEl) subEl.textContent = nama;
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  let wrap = document.getElementById('listRincianRows');
  if(wrap) wrap.innerHTML = '<p class="muted" style="margin:6px 0">' + esc(TT('loading', 'Memuat...')) + '</p>';
  let prevEl = document.getElementById('rincianPreviewPorsi');
  if(prevEl){ prevEl.textContent = '-'; prevEl.classList.remove('is-habis', 'is-menipis', 'is-aman'); }
  let modal = document.getElementById('modalRincianBos');
  if(modal) modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'rincian', menuId: m.id } });
  try{
    let reqs = [apiPost('/api/rincian/list', { kode_warung: KODE, menu_id: m.id })];
    if(!stokBahanRows.length){
      reqs.push(apiPost('/api/bahan/list', { kode_warung: KODE }));
    }
    let res = await Promise.all(reqs);
    if(res[1] && Array.isArray(res[1].rows)){
      stokBahanRows = res[1].rows;
      renderDaftarBahan();
    }
    let rRows = Array.isArray(res[0] && res[0].rows) ? res[0].rows : [];
    rincianSheetState.rows = rRows.map(r => {
      let b = stokBahanRows.find(x => x.id === r.bahan_id);
      let sat = normalisasiSatuanLayar(r.satuan) || (b ? normalisasiSatuanLayar(b.satuan) : '');
      return { bahan_id: r.bahan_id || '', qty: r.qty !== undefined ? formatAngkaStok(r.qty) : '', satuan: sat };
    });
    renderBarisRincian();
  }catch(e){
    if(e && e.status === 401){ tutupSheetRincianMenu(); tanganiErrorBos(e, '', null); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    if(wrap) wrap.innerHTML = '';
  }
}
function tutupSheetRincianMenu(){
  let modal = document.getElementById('modalRincianBos');
  if(modal) modal.classList.remove('open');
  rincianSheetState = { menuId: '', namaMenu: '', rows: [] };
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
function tambahBarisRincian(){
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  if(!stokBahanRows.length){
    if(errEl) errEl.textContent = TT('rincian_belum_ada_bahan', 'Belum ada bahan. Tambahkan bahan dulu di bagian Daftar Bahan.');
    return;
  }
  let newIdx = rincianSheetState.rows.length;
  rincianSheetState.rows.push({ bahan_id: '', qty: '', satuan: '' });
  renderBarisRincian();
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('.stok-rincian-row[data-rincian-idx="' + newIdx + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let firstEl = rowEl.querySelector ? rowEl.querySelector('select') : null;
    if(firstEl && typeof firstEl.focus === 'function'){
      try { firstEl.focus({ preventScroll: true }); } catch(_) { firstEl.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}
function ubahBarisRincian(idx, field, val){
  if(!rincianSheetState.rows || !rincianSheetState.rows[idx]) return;
  rincianSheetState.rows[idx][field] = val;
  if(field === 'bahan_id'){
    let b = stokBahanRows.find(x => x.id === val);
    rincianSheetState.rows[idx].satuan = b ? normalisasiSatuanLayar(b.satuan) : '';
    renderBarisRincian();
    return;
  }
  updatePreviewRincian();
}
function hapusBarisRincian(idx){
  if(!rincianSheetState.rows || idx < 0 || idx >= rincianSheetState.rows.length) return;
  rincianSheetState.rows.splice(idx, 1);
  renderBarisRincian();
}
async function simpanRincianMenu(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanRincian');
  let errEl = document.getElementById('rincianSheetErr');
  if(errEl) errEl.textContent = '';
  if(!rincianSheetState || !rincianSheetState.menuId) return;
  let mTargetRincian = stokRuangRows.find(x => x.id === rincianSheetState.menuId) || db.menus.find(x => x.id === rincianSheetState.menuId);
  if(!mTargetRincian || mTargetRincian.cara_stok !== 'resep'){
    let msgCara = (mTargetRincian && mTargetRincian.cara_stok === 'porsi')
      ? TT('rincian_tidak_untuk_porsi', 'Menu hitung porsi tidak boleh memiliki rincian bahan.')
      : TT('rincian_tidak_untuk_tidak', 'Menu yang tidak menghitung stok tidak memiliki rincian bahan.');
    if(errEl) errEl.textContent = msgCara;
    tampilFeedbackBos('error', msgCara);
    return;
  }
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    let msgOff = TT('offline', 'OFFLINE');
    if(errEl) errEl.textContent = msgOff;
    tampilFeedbackBos('error', msgOff);
    return;
  }
  let seen = new Set();
  let items = [];
  for(let i = 0; i < rincianSheetState.rows.length; i++){
    let r = rincianSheetState.rows[i];
    let bId = String(r && r.bahan_id || '').trim();
    if(!bId){
      if(errEl) errEl.textContent = TT('rincian_bahan_wajib', 'Pilih bahan pada setiap baris.');
      return;
    }
    if(seen.has(bId)){
      if(errEl) errEl.textContent = TT('rincian_bahan_dobel', 'Bahan tidak boleh dobel dalam satu rincian.');
      return;
    }
    let rawQ = String(r && r.qty !== undefined ? r.qty : '').trim();
    let qNum = Number(rawQ);
    if(!rawQ || !Number.isFinite(qNum) || qNum <= 0){
      if(errEl) errEl.textContent = TT('rincian_qty_wajib_pos', 'Qty rincian harus lebih dari 0.');
      return;
    }
    let b = stokBahanRows.find(x => x.id === bId);
    let bSat = b ? normalisasiSatuanLayar(b.satuan) : '';
    let rSat = normalisasiSatuanLayar(r && r.satuan) || bSat;
    if(!rSat){
      if(errEl) errEl.textContent = TT('rincian_satuan_wajib', 'Pilih satuan pada setiap baris rincian.');
      return;
    }
    if(bSat && !satuanSekeluargaLayar(bSat, rSat)){
      if(errEl) errEl.textContent = TT('rincian_satuan_beda_keluarga', 'Satuan rincian harus sekeluarga dengan satuan bahan.');
      return;
    }
    seen.add(bId);
    items.push({ bahan_id: bId, qty: qNum, satuan: rSat });
  }
  let menuId = rincianSheetState.menuId;
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/rincian/atur', { kode_warung: KODE, menu_id: menuId, rincian: items });
    let mMenu = db.menus.find(x => x.id === menuId);
    if(mMenu && res){
      if(res.stok_baru !== undefined) mMenu.stok = Number(res.stok_baru) || 0;
      if(res.modal_lengkap !== undefined){
        mMenu.modal_lengkap = Boolean(res.modal_lengkap);
        mMenu.modal_bahan_kurang = Array.isArray(res.modal_bahan_kurang) ? res.modal_bahan_kurang : [];
        mMenu.modal_belum_ada_resep = Boolean(res.modal_belum_ada_resep);
        if(res.modal_lengkap && res.modal_resep !== null && res.modal_resep !== undefined){
          mMenu.modal_resep = Number(res.modal_resep) || 0;
          mMenu.modal = Number(res.modal_resep) || 0;
        } else {
          mMenu.modal_resep = null;
        }
      }
    }
    tutupSheetRincianMenu();
    renderRakit();
    await muatRuangStok();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    tampilFeedbackBos('success', TT('rincian_berhasil_disimpan', 'Rincian menu berhasil disimpan.'));
  }catch(e){
    if(e && e.status === 401){ tutupSheetRincianMenu(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errEl) errEl.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
// TAHAP 4: TUKAR CARA STOK & PERIKSA PAGI
let _tukarMenuTarget = null;
let _tukarCaraTujuan = '';
let _tukarRincianRows = [];
let _semakPagiSudahCek = false;
let _semakPagiData = null;
let _semakHabisPilihan = {};
let _semakSisaPilihan = {};
let _semakSisaAngka = {};

async function bukaModalTukarCara(menuId){
  let m = (Array.isArray(stokRuangRows) && stokRuangRows.find(x => x.id === menuId))
    || (Array.isArray(db.menus) && db.menus.find(x => x.id === menuId));
  if(!m) return;
  let caraLama = (m.cara_stok === 'resep' || m.cara_stok === 'tidak') ? m.cara_stok : 'porsi';
  let caraBaru = caraLama === 'porsi' ? 'resep' : 'porsi';
  _tukarMenuTarget = { id: m.id, nama: m.nama || m.n || '', caraLama, stokLama: Number(m.stok) || 0 };
  _tukarCaraTujuan = caraBaru;
  _tukarRincianRows = [];
  let titleEl = document.getElementById('tukarCaraTitle');
  let subEl = document.getElementById('tukarCaraSub');
  let noticeEl = document.getElementById('tukarCaraNotice');
  let wrapResep = document.getElementById('wrapTukarKeResep');
  let wrapPorsi = document.getElementById('wrapTukarKePorsi');
  let errEl = document.getElementById('tukarCaraErr');
  let inAwal = document.getElementById('inTukarStokAwal');
  if(errEl) errEl.textContent = '';
  if(titleEl) titleEl.textContent = TT('tukar_cara_stok', 'Tukar cara stok');
  if(subEl){
    let fromLbl = caraLama === 'resep' ? TT('kira_resep', 'Hitung bahan') : (caraLama === 'tidak' ? TT('cara_stok_tidak', 'Tidak dihitung') : TT('kira_porsi', 'Hitung porsi'));
    let toLbl = caraBaru === 'resep' ? TT('kira_resep', 'Hitung bahan') : TT('kira_porsi', 'Hitung porsi');
    subEl.textContent = _tukarMenuTarget.nama + ' • ' + fromLbl + ' → ' + toLbl;
  }
  if(noticeEl){
    if(caraBaru === 'resep'){
      noticeEl.textContent = TT('pengesahan_tukar_ke_resep', 'Stok porsi tersisa akan diabaikan dan tidak diubah jadi bahan. Penjualan sesudah ini mengurangi bahan.')
        + ' (' + _tukarMenuTarget.stokLama + ' ' + TT('stok_porsi', 'porsi') + ')';
    }else{
      noticeEl.textContent = TT('pengesahan_tukar_ke_porsi', 'Bahan tidak lagi dikurangi untuk menu ini. Stok bahan tetap untuk menu lain.');
    }
  }
  if(wrapResep) wrapResep.style.display = caraBaru === 'resep' ? 'block' : 'none';
  if(wrapPorsi) wrapPorsi.style.display = caraBaru === 'porsi' ? 'block' : 'none';
  if(inAwal) inAwal.value = '';
  let modal = document.getElementById('modalTukarCaraStok');
  if(modal) modal.classList.add('open');

  if(caraBaru === 'resep'){
    try{
      if(!Array.isArray(stokBahanRows) || !stokBahanRows.length){
        let bRes = await apiPost('/api/bahan/list', { kode_warung: KODE });
        if(bRes && Array.isArray(bRes.rows)) stokBahanRows = bRes.rows;
      }
      let rRes = await apiPost('/api/rincian/list', { kode_warung: KODE, menu_id: m.id });
      if(rRes && Array.isArray(rRes.rows) && rRes.rows.length){
        _tukarRincianRows = rRes.rows.map(r => ({
          bahan_id: r.bahan_id || '',
          qty: r.qty !== undefined ? String(r.qty) : '',
          satuan: r.satuan || r.satuan_bahan || '',
        }));
      }else if(stokBahanRows.length){
        _tukarRincianRows = [{ bahan_id: stokBahanRows[0].id || '', qty: '', satuan: stokBahanRows[0].satuan || '' }];
      }
    }catch(_){
      if(stokBahanRows.length){
        _tukarRincianRows = [{ bahan_id: stokBahanRows[0].id || '', qty: '', satuan: stokBahanRows[0].satuan || '' }];
      }
    }
    renderListTukarRincian();
  }
}
function tutupModalTukarCara(){
  let modal = document.getElementById('modalTukarCaraStok');
  if(modal) modal.classList.remove('open');
  _tukarMenuTarget = null;
  _tukarCaraTujuan = '';
  _tukarRincianRows = [];
}
function renderListTukarRincian(){
  let el = document.getElementById('listTukarRincian');
  if(!el) return;
  if(!Array.isArray(stokBahanRows) || !stokBahanRows.length){
    el.innerHTML = '<p class="muted">' + esc(TT('belum_ada_bahan', 'Belum ada bahan.')) + '</p>';
    return;
  }
  el.innerHTML = _tukarRincianRows.map((row, idx) => {
    let bOpts = stokBahanRows.map(b => `<option value="${esc(b.id)}"${b.id === row.bahan_id ? ' selected' : ''}>${esc(b.nama)} (${esc(labelSatuanLayar(b.satuan))})</option>`).join('');
    let chosenBahan = stokBahanRows.find(b => b.id === row.bahan_id);
    let satList = chosenBahan ? getSatuanSekeluargaLayar(chosenBahan.satuan) : [];
    let curSat = row.satuan || (chosenBahan ? chosenBahan.satuan : '');
    let sOpts = satList.map(u => `<option value="${esc(u)}"${u === curSat ? ' selected' : ''}>${esc(labelSatuanLayar(u))}</option>`).join('');
    return `<div class="stok-rincian-row" data-tukar-idx="${idx}">
      <select class="stok-rincian-bahan" onchange="ubahBarisTukarRincian(${idx},'bahan_id',this.value)">${bOpts}</select>
      <input type="number" min="0.0001" step="any" value="${esc(row.qty)}" placeholder="Qty" oninput="ubahBarisTukarRincian(${idx},'qty',this.value)">
      <select class="stok-rincian-unit" onchange="ubahBarisTukarRincian(${idx},'satuan',this.value)">${sOpts}</select>
      <button type="button" class="btn-ghost resep-del-btn" onclick="hapusBarisTukarRincian(${idx})">×</button>
    </div>`;
  }).join('');
}
function tambahBarisTukarRincian(){
  if(!Array.isArray(stokBahanRows) || !stokBahanRows.length) return;
  let b0 = stokBahanRows[0];
  let newIdx = _tukarRincianRows.length;
  _tukarRincianRows.push({ bahan_id: b0.id || '', qty: '', satuan: b0.satuan || '' });
  renderListTukarRincian();
  let focusNewRow = function(){
    if(typeof document === 'undefined' || !document.querySelector) return;
    let rowEl = document.querySelector('.stok-rincian-row[data-tukar-idx="' + newIdx + '"]');
    if(!rowEl) return;
    if(typeof rowEl.scrollIntoView === 'function'){
      try { rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(_) { rowEl.scrollIntoView(); }
    }
    let firstEl = rowEl.querySelector ? rowEl.querySelector('select') : null;
    if(firstEl && typeof firstEl.focus === 'function'){
      try { firstEl.focus({ preventScroll: true }); } catch(_) { firstEl.focus(); }
    }
  };
  if(typeof requestAnimationFrame === 'function') requestAnimationFrame(focusNewRow);
  else focusNewRow();
}
function ubahBarisTukarRincian(idx, field, val){
  if(!_tukarRincianRows[idx]) return;
  _tukarRincianRows[idx][field] = val;
  if(field === 'bahan_id'){
    let b = stokBahanRows.find(x => x.id === val);
    _tukarRincianRows[idx].satuan = b ? (b.satuan || '') : '';
    renderListTukarRincian();
  }
}
function hapusBarisTukarRincian(idx){
  _tukarRincianRows.splice(idx, 1);
  renderListTukarRincian();
}
async function simpanTukarCara(btnEl){
  if(!_tukarMenuTarget || !_tukarCaraTujuan) return;
  let errEl = document.getElementById('tukarCaraErr');
  if(errEl) errEl.textContent = '';
  let payload = { kode_warung: KODE, menu_id: _tukarMenuTarget.id, cara_stok_baru: _tukarCaraTujuan };
  if(_tukarCaraTujuan === 'resep'){
    let items = _tukarRincianRows.map(r => ({
      bahan_id: String(r.bahan_id || '').trim(),
      qty: Number(r.qty),
      satuan: String(r.satuan || '').trim(),
    }));
    if(!items.length){
      if(errEl) errEl.textContent = TT('isi_rincian_dulu', 'Isi rincian dulu.');
      return;
    }
    payload.rincian = items;
  }else{
    let inAwal = document.getElementById('inTukarStokAwal');
    let raw = inAwal ? String(inAwal.value || '').trim() : '';
    if(raw === '' || isNaN(Number(raw)) || Number(raw) < 0 || Math.floor(Number(raw)) !== Number(raw)){
      if(errEl) errEl.textContent = TT('stok_porsi_awal_bulat_err', 'Stok porsi awal wajib bilangan bulat >= 0.');
      return;
    }
    payload.stok_awal = Math.floor(Number(raw));
  }
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/menu/tukar-cara', payload);
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    tutupModalTukarCara();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    if(typeof muatRuangStok === 'function') await muatRuangStok();
    tampilFeedbackBos('success', TT('tukar_cara_berhasil', 'Cara stok berhasil ditukar.'));
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}

async function cekSemakPagiBos(force){
  if(!KODE) return;
  if(_semakPagiSudahCek && !force) return;
  _semakPagiSudahCek = true;
  try{
    let res = await apiPost('/api/semak-pagi/cek', { kode_warung: KODE });
    if(res && res.ok && res.perlu_semak){
      _semakPagiData = res;
      _semakHabisPilihan = {};
      _semakSisaPilihan = {};
      _semakSisaAngka = {};
      (res.habis_lama || []).forEach(x => { _semakHabisPilihan[x.menu_id] = 'tetap'; });
      (res.sisa_porsi || []).forEach(x => { _semakSisaPilihan[x.menu_id] = 'jual'; _semakSisaAngka[x.menu_id] = String(x.stok); });
      renderModalSemakPagi(res);
      let modal = document.getElementById('modalSemakPagi');
      if(modal) modal.classList.add('open');
    }
  }catch(_){}
}
function renderModalSemakPagi(data){
  let d = data || _semakPagiData;
  if(!d) return;
  let tglEl = document.getElementById('semakPagiTanggal');
  if(tglEl) tglEl.textContent = (d.tanggal || '') + (d.zona_waktu ? ' • ' + d.zona_waktu : '');
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';

  let habisList = Array.isArray(d.habis_lama) ? d.habis_lama : [];
  let wHabis = document.getElementById('wrapSemakHabis');
  let lHabis = document.getElementById('listSemakHabis');
  if(wHabis) wHabis.style.display = habisList.length ? 'block' : 'none';
  if(lHabis && habisList.length){
    lHabis.innerHTML = habisList.map(m => {
      let pil = _semakHabisPilihan[m.menu_id] || 'tetap';
      return `<div class="stok-menu-row" style="padding:8px 10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <b>${esc(m.nama)}</b>
          <div style="display:flex;gap:6px">
            <button type="button" class="${pil === 'buka' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakHabis('${esc(m.menu_id)}','buka')">${esc(TT('buka_lagi', 'Buka lagi'))}</button>
            <button type="button" class="${pil === 'tetap' ? 'btn-danger' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakHabis('${esc(m.menu_id)}','tetap')">${esc(TT('tetap_habis', 'Tetap habis'))}</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  let sisaList = Array.isArray(d.sisa_porsi) ? d.sisa_porsi : [];
  let wSisa = document.getElementById('wrapSemakSisa');
  let lSisa = document.getElementById('listSemakSisa');
  if(wSisa) wSisa.style.display = sisaList.length ? 'block' : 'none';
  if(lSisa && sisaList.length){
    lSisa.innerHTML = sisaList.map(m => {
      let pil = _semakSisaPilihan[m.menu_id] || 'jual';
      let val = _semakSisaAngka[m.menu_id] !== undefined ? _semakSisaAngka[m.menu_id] : String(m.stok);
      let inputBetul = pil === 'betulkan'
        ? `<div style="margin-top:6px"><input type="number" min="0" step="1" value="${esc(val)}" style="max-width:120px" oninput="ubahStokSemakSisa('${esc(m.menu_id)}',this.value)"></div>`
        : '';
      let hasRugi = m.nilai_rugi_sen !== null && m.nilai_rugi_sen !== undefined && Number.isFinite(Number(m.nilai_rugi_sen));
      let rugiValStr = hasRugi ? (typeof FM === 'function' ? FM(Number(m.nilai_rugi_sen) / 100) : (Number(m.nilai_rugi_sen) / 100).toFixed(2)) : '';
      let rugiPreviewHtml = hasRugi
        ? `<div class="${pil === 'buang' ? 'text-danger' : 'muted'}" style="font-size:12px;margin-top:4px;font-weight:${pil === 'buang' ? '700' : '400'}">${esc(TT('semak_nilai_rugi_buang', 'Nilai kerugian jika dibuang'))}: <span class="mono">${esc(rugiValStr)}</span></div>`
        : '';
      return `<div class="stok-menu-row" style="padding:8px 10px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div><b>${esc(m.nama)}</b> <small class="muted">(${esc(String(m.stok))} ${esc(TT('stok_porsi', 'porsi'))})</small>${rugiPreviewHtml}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="${pil === 'jual' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','jual')">${esc(TT('masih_bisa_jual', 'Masih bisa jual'))}</button>
            <button type="button" class="${pil === 'buang' ? 'btn-danger' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','buang')">${esc(TT('buang_sisa', 'Buang sisa'))}</button>
            <button type="button" class="${pil === 'betulkan' ? 'btn-primary' : 'btn-ghost'}" style="min-height:32px;padding:4px 10px;font-size:12px" onclick="pilihSemakSisa('${esc(m.menu_id)}','betulkan')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
          </div>
        </div>
        ${inputBetul}
      </div>`;
    }).join('');
  }

  let menuMinus = Array.isArray(d.menu_minus) ? d.menu_minus : [];
  let bahanMinus = Array.isArray(d.bahan_minus) ? d.bahan_minus : [];
  let wMinus = document.getElementById('wrapSemakMinus');
  let lMinus = document.getElementById('listSemakMinus');
  if(wMinus) wMinus.style.display = (menuMinus.length || bahanMinus.length) ? 'block' : 'none';
  if(lMinus && (menuMinus.length || bahanMinus.length)){
    let htmlM = menuMinus.map(m => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border:1px solid rgba(220,38,38,.25);border-radius:8px">
      <span><b>${esc(m.nama)}</b> <b class="text-danger">${esc(String(m.stok))}</b> <small class="muted">${esc(TT('stok_porsi', 'porsi'))}</small></span>
      <button type="button" class="btn-ghost" style="min-height:30px;padding:3px 10px;font-size:12px" onclick="betulkanMinusDariSemak('menu','${esc(m.menu_id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
    </div>`).join('');
    let htmlB = bahanMinus.map(b => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border:1px solid rgba(220,38,38,.25);border-radius:8px">
      <span><b>${esc(b.nama)}</b> <b class="text-danger">${esc(formatQtyBahan(b.stok))}</b> <small class="muted">${esc(b.satuan)}</small></span>
      <button type="button" class="btn-ghost" style="min-height:30px;padding:3px 10px;font-size:12px" onclick="betulkanMinusDariSemak('bahan','${esc(b.bahan_id)}')">${esc(TT('betulkan_stok', 'Betulkan'))}</button>
    </div>`).join('');
    lMinus.innerHTML = htmlM + htmlB;
  }
}
function pilihSemakHabis(menuId, pilih){
  _semakHabisPilihan[menuId] = pilih;
  renderModalSemakPagi();
}
function pilihSemakSisa(menuId, pilih){
  _semakSisaPilihan[menuId] = pilih;
  renderModalSemakPagi();
}
function ubahStokSemakSisa(menuId, val){
  _semakSisaAngka[menuId] = val;
}
async function betulkanMinusDariSemak(jenis, id){
  if(typeof muatRuangStok === 'function' && (!stokRuangRows.length || !stokBahanRows.length)){
    try{ await muatRuangStok(); }catch(_){}
  }
  if(jenis === 'menu') bukaSheetAturStok(id);
  else bukaSheetAturBahan(id);
}
async function lewatiSemakPagi(btnEl){
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/semak-pagi/simpan', { kode_warung: KODE, aksi: 'lewati' });
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    let modal = document.getElementById('modalSemakPagi');
    if(modal) modal.classList.remove('open');
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}
async function selesaiSemakPagi(btnEl){
  if(!_semakPagiData) return;
  let errEl = document.getElementById('semakPagiErr');
  if(errEl) errEl.textContent = '';
  let kepHabis = (_semakPagiData.habis_lama || []).map(m => ({ menu_id: m.menu_id, pilih: _semakHabisPilihan[m.menu_id] || 'tetap' }));
  let kepSisa = [];
  for(const m of (_semakPagiData.sisa_porsi || [])){
    let pil = _semakSisaPilihan[m.menu_id] || 'jual';
    let item = { menu_id: m.menu_id, pilih: pil };
    if(pil === 'betulkan'){
      let raw = String(_semakSisaAngka[m.menu_id] ?? '').trim();
      if(raw === '' || isNaN(Number(raw)) || Number(raw) < 0 || Math.floor(Number(raw)) !== Number(raw)){
        if(errEl) errEl.textContent = m.nama + ': ' + TT('semak_angka_fizikal_err', 'angka fisik harus bilangan bulat >= 0.');
        return;
      }
      item.stok_baru = Math.floor(Number(raw));
    }
    kepSisa.push(item);
  }
  setBtnBusy(btnEl, true, TT('loading', 'Menyimpan...'));
  try{
    let res = await apiPost('/api/semak-pagi/simpan', {
      kode_warung: KODE,
      aksi: 'selesai',
      keputusan_habis: kepHabis,
      keputusan_sisa: kepSisa,
    });
    if(!res || res.ok === false){
      if(errEl) errEl.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    let modal = document.getElementById('modalSemakPagi');
    if(modal) modal.classList.remove('open');
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    if(typeof muatRuangStok === 'function') await muatRuangStok();
    tampilFeedbackBos('success', TT('semak_pagi_selesai', 'Semak pagi selesai.'));
  }catch(e){
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
  }finally{
    setBtnBusy(btnEl, false);
  }
}

// PAKET-G: LAPORAN PERGERAKAN TERSARING & STOK OPNAME
let _opnameKandidat = { tanggal: '', zona_waktu: '', bahan: [], menus: [] };
let _opnameInput = {};
let _opnameRiwayatRows = [];
let _opnameRiwayatOpenId = '';

function _formatUangSenStok(sen){
  if(sen === null || sen === undefined || !Number.isFinite(Number(sen))) return '-';
  let n = Number(sen) / 100;
  return typeof FM === 'function' ? FM(n) : n.toFixed(2);
}
function getFilterPergerakanParams(){
  let tipe = document.getElementById('filterMovTipe')?.value || 'semua';
  let bahanId = document.getElementById('filterMovBahan')?.value || '';
  let menuId = document.getElementById('filterMovMenu')?.value || '';
  let jenis = document.getElementById('filterMovJenis')?.value || 'semua';
  let dari = document.getElementById('filterMovDari')?.value || '';
  let sampai = document.getElementById('filterMovSampai')?.value || '';
  let p = { kode_warung: KODE };
  if(tipe && tipe !== 'semua') p.tipe = tipe;
  if(bahanId) p.bahan_id = bahanId;
  if(menuId) p.menu_id = menuId;
  if(jenis && jenis !== 'semua') p.jenis = jenis;
  if(dari) p.dari = dari;
  if(sampai) p.sampai = sampai;
  return p;
}
function isiOpsiFilterPergerakan(){
  let bSel = document.getElementById('filterMovBahan');
  let mSel = document.getElementById('filterMovMenu');
  if(bSel){
    let curB = bSel.value || '';
    let bOpts = `<option value="">${esc(TT('mov_semua_bahan', 'Semua Bahan'))}</option>` +
      (Array.isArray(stokBahanRows) ? stokBahanRows : []).map(b => `<option value="${esc(b.id)}">${esc(b.nama)}</option>`).join('');
    bSel.innerHTML = bOpts;
    bSel.value = curB;
  }
  if(mSel){
    let curM = mSel.value || '';
    let mOpts = `<option value="">${esc(TT('mov_semua_menu', 'Semua Menu'))}</option>` +
      (Array.isArray(stokRuangRows) ? stokRuangRows : []).map(m => `<option value="${esc(m.id)}">${esc(m.nama)}</option>`).join('');
    mSel.innerHTML = mOpts;
    mSel.value = curM;
  }
}
function onUbahFilterTipeMov(){
  let tipe = document.getElementById('filterMovTipe')?.value || 'semua';
  let bSel = document.getElementById('filterMovBahan');
  let mSel = document.getElementById('filterMovMenu');
  if(tipe === 'bahan' && mSel) mSel.value = '';
  if(tipe === 'menu' && bSel) bSel.value = '';
  muatLaporanPergerakanBos();
}
function onUbahFilterBahanMov(){
  let bSel = document.getElementById('filterMovBahan');
  let mSel = document.getElementById('filterMovMenu');
  let tSel = document.getElementById('filterMovTipe');
  if(bSel && bSel.value){
    if(mSel) mSel.value = '';
    if(tSel) tSel.value = 'bahan';
  }
  muatLaporanPergerakanBos();
}
function onUbahFilterMenuMov(){
  let bSel = document.getElementById('filterMovBahan');
  let mSel = document.getElementById('filterMovMenu');
  let tSel = document.getElementById('filterMovTipe');
  if(mSel && mSel.value){
    if(bSel) bSel.value = '';
    if(tSel) tSel.value = 'menu';
  }
  muatLaporanPergerakanBos();
}
function renderMovReportRingkasan(ring){
  let el = document.getElementById('movReportRingkasan');
  if(!el) return;
  if(!ring || !Number(ring.jumlah)){
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  el.classList.remove('hidden');
  let masukNilai = (ring.ada_nilai && ring.total_masuk_nilai_sen !== null && ring.total_masuk_nilai_sen !== undefined)
    ? `<br><small class="muted num-mono">${esc(_formatUangSenStok(ring.total_masuk_nilai_sen))}</small>`
    : '';
  let keluarNilai = (ring.ada_nilai && ring.total_keluar_nilai_sen !== null && ring.total_keluar_nilai_sen !== undefined)
    ? `<br><small class="muted num-mono">${esc(_formatUangSenStok(ring.total_keluar_nilai_sen))}</small>`
    : '';
  el.innerHTML = `
    <div class="omset-box"><small>${esc(TT('mov_jml_baris_lbl', 'Jumlah Baris'))}</small><b class="num-mono">${esc(String(ring.jumlah || 0))}</b></div>
    <div class="omset-box"><small>${esc(TT('mov_total_masuk_lbl', 'Total Masuk'))}</small><b class="num-mono text-success">+${esc(formatAngkaStok(ring.total_masuk_qty || 0))}</b>${masukNilai}</div>
    <div class="omset-box"><small>${esc(TT('mov_total_keluar_lbl', 'Total Keluar'))}</small><b class="num-mono text-danger">-${esc(formatAngkaStok(ring.total_keluar_qty || 0))}</b>${keluarNilai}</div>
  `;
}
async function muatLaporanPergerakanBos(){
  if(!KODE) return;
  let listEl = document.getElementById('listRiwayatStokSemua');
  if(listEl) listEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  try{
    let payload = getFilterPergerakanParams();
    payload.batas = 100;
    let res = await apiPost('/api/stok/riwayat', payload);
    stokRiwayatSemuaRows = Array.isArray(res && res.rows) ? res.rows : [];
    stokRiwayatSemuaExpanded = KMRiwayatLipat.tutup();
    renderMovReportRingkasan(res && res.ringkasan ? res.ringkasan : null);
    renderRiwayatStokSemua();
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(listEl) listEl.innerHTML = '<p class="muted text-danger">' + esc((e && e.message) || TT('gagal', 'Gagal')) + '</p>';
  }
}
function resetFilterPergerakanBos(){
  let tSel = document.getElementById('filterMovTipe'); if(tSel) tSel.value = 'semua';
  let bSel = document.getElementById('filterMovBahan'); if(bSel) bSel.value = '';
  let mSel = document.getElementById('filterMovMenu'); if(mSel) mSel.value = '';
  let jSel = document.getElementById('filterMovJenis'); if(jSel) jSel.value = 'semua';
  let dInp = document.getElementById('filterMovDari'); if(dInp) dInp.value = '';
  let sInp = document.getElementById('filterMovSampai'); if(sInp) sInp.value = '';
  stokRiwayatSemuaQuery = '';
  let qInp = document.getElementById('inCariRiwayatStokSemua'); if(qInp) qInp.value = '';
  muatLaporanPergerakanBos();
}
async function bukaPergerakanItemBos(tipe, id, dariOpt, sampaiOpt){
  if(!id) return;
  isiOpsiFilterPergerakan();
  let tSel = document.getElementById('filterMovTipe');
  let bSel = document.getElementById('filterMovBahan');
  let mSel = document.getElementById('filterMovMenu');
  let jSel = document.getElementById('filterMovJenis');
  let dInp = document.getElementById('filterMovDari');
  let sInp = document.getElementById('filterMovSampai');
  if(jSel) jSel.value = 'semua';
  if(dInp) dInp.value = dariOpt ? String(dariOpt) : '';
  if(sInp) sInp.value = sampaiOpt ? String(sampaiOpt) : '';
  if(tipe === 'bahan'){
    if(tSel) tSel.value = 'bahan';
    if(bSel) bSel.value = id;
    if(mSel) mSel.value = '';
  }else{
    if(tSel) tSel.value = 'menu';
    if(mSel) mSel.value = id;
    if(bSel) bSel.value = '';
  }
  stokRiwayatSemuaQuery = '';
  let qInp = document.getElementById('inCariRiwayatStokSemua'); if(qInp) qInp.value = '';
  await muatLaporanPergerakanBos();
  let card = document.getElementById('stokPergerakanReportCard');
  if(card && typeof card.scrollIntoView === 'function'){
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function _alasanOpnameOptionsHtml(selected){
  let opts = [
    { v: '', l: TT('opname_pilih_alasan_ph', 'Pilih alasan...') },
    { v: 'basi', l: TT('alasan_basi', 'Basi') },
    { v: 'rusak', l: TT('alasan_rusak', 'Rusak') },
    { v: 'tumpah', l: TT('alasan_tumpah', 'Tumpah') },
    { v: 'makan staf', l: TT('alasan_makan_staf', 'Makan staf') },
    { v: 'hilang tidak tahu', l: TT('alasan_hilang_tidak_tahu', 'Hilang tidak tahu') },
    { v: 'salah catat', l: TT('alasan_salah_catat', 'Salah catat') },
  ];
  return opts.map(o => `<option value="${esc(o.v)}"${o.v === selected ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
}
function _findOpnameItem(tipe, id){
  let list = tipe === 'bahan' ? _opnameKandidat.bahan : _opnameKandidat.menus;
  return (Array.isArray(list) ? list : []).find(x => String(x.id) === String(id)) || null;
}
function _hitungBarisOpname(tipe, id){
  let item = _findOpnameItem(tipe, id);
  let state = _opnameInput[tipe + ':' + id] || { fisik: '', alasan: '' };
  let raw = String(state.fisik === undefined || state.fisik === null ? '' : state.fisik).trim();
  if(!item || raw === '') return null;
  let fisik = Number(raw);
  if(!Number.isFinite(fisik) || fisik < 0) return { invalid: true, item, state };
  if(tipe === 'menu' && Math.floor(fisik) !== fisik) return { invalid: true, item, state };
  let sistem = tipe === 'bahan' ? Number(item.stok) || 0 : Number(item.stok) || 0;
  let selisih = Math.round((fisik - sistem) * 10000) / 10000;
  let unitCost = tipe === 'bahan' ? item.harga_beli : item.modal;
  let hasCost = unitCost !== null && unitCost !== undefined && Number.isFinite(Number(unitCost)) && Number(unitCost) >= 0;
  let nilaiSen = (selisih !== 0 && hasCost) ? Math.round(Math.abs(selisih) * Number(unitCost) * 100) : null;
  return {
    invalid: false,
    tipe,
    id: item.id,
    item,
    sistem,
    fisik,
    selisih,
    nilaiSen,
    alasan: String(state.alasan || '').trim(),
  };
}
function _updateOpnameRowUi(tipe, id){
  let diffEl = document.getElementById('opnameDiff_' + tipe + '_' + id);
  let wrapAlasan = document.getElementById('opnameAlasanWrap_' + tipe + '_' + id);
  let calc = _hitungBarisOpname(tipe, id);
  if(!calc){
    if(diffEl) diffEl.innerHTML = '';
    if(wrapAlasan) wrapAlasan.classList.add('hidden');
    return;
  }
  if(calc.invalid){
    if(diffEl) diffEl.innerHTML = `<small class="text-danger">${esc(TT('bahan_stok_tidak_negatif', 'Angka tidak valid (>= 0).'))}</small>`;
    if(wrapAlasan) wrapAlasan.classList.add('hidden');
    return;
  }
  let sat = tipe === 'bahan' && calc.item.satuan ? (' ' + calc.item.satuan) : (' ' + TT('stok_porsi', 'porsi'));
  let valStr = calc.nilaiSen !== null ? (' · ' + _formatUangSenStok(calc.nilaiSen)) : '';
  if(diffEl){
    if(calc.selisih === 0){
      diffEl.innerHTML = `<small class="muted">${esc(TT('opname_cocok_lbl', 'Cocok'))} (0)</small>`;
    }else if(calc.selisih > 0){
      diffEl.innerHTML = `<small class="text-success" style="font-weight:700">${esc(TT('opname_lebih_lbl', 'Lebih'))} +${esc(formatAngkaStok(calc.selisih) + sat)}${esc(valStr)}</small>`;
    }else{
      diffEl.innerHTML = `<small class="text-danger" style="font-weight:700">${esc(TT('opname_kurang_lbl', 'Kurang'))} ${esc(formatAngkaStok(calc.selisih) + sat)}${esc(valStr)}</small>`;
    }
  }
  if(wrapAlasan){
    wrapAlasan.classList.toggle('hidden', !(calc.selisih < 0));
  }
}
function renderOpnameModalLists(){
  let bEl = document.getElementById('opnameListBahan');
  let mEl = document.getElementById('opnameListMenu');
  let bList = Array.isArray(_opnameKandidat.bahan) ? _opnameKandidat.bahan : [];
  let mList = Array.isArray(_opnameKandidat.menus) ? _opnameKandidat.menus : [];
  if(bEl){
    if(!bList.length){
      bEl.innerHTML = `<p class="muted" style="margin:4px 0">${esc(TT('opname_bahan_kosong', 'Tidak ada bahan terhitung untuk opname.'))}</p>`;
    }else{
      bEl.innerHTML = bList.map(b => {
        let key = 'bahan:' + b.id;
        let st = _opnameInput[key] || { fisik: '', alasan: '' };
        let satLbl = b.satuan ? labelSatuanLayar(b.satuan) : '';
        let sat = satLbl ? (' ' + satLbl) : '';
        let hargaNote = (b.harga_beli !== null && b.harga_beli !== undefined)
          ? ` · ${_formatUangSenStok(Math.round(Number(b.harga_beli) * 100))}/${esc(satLbl || TT('satuan_umum', 'satuan'))}`
          : '';
        return `<div class="stok-menu-row opname-row">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <b>${esc(b.nama)}</b>
              <div class="opname-row-meta muted">${esc(TT('opname_sistem_lbl', 'Sistem'))}: <span class="num-mono">${esc(formatAngkaStok(b.stok) + sat)}</span>${hargaNote}</div>
              <div id="opnameDiff_bahan_${esc(b.id)}"></div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
              <input type="number" min="0" step="any" style="width:120px" value="${esc(st.fisik)}" placeholder="${esc(TT('opname_fisik_ph', 'Hitung fisik'))}" oninput="onInputOpnameFisik('bahan','${esc(b.id)}',this.value)">
              <div id="opnameAlasanWrap_bahan_${esc(b.id)}" class="hidden">
                <select style="width:165px" onchange="onUbahOpnameAlasan('bahan','${esc(b.id)}',this.value)">${_alasanOpnameOptionsHtml(st.alasan)}</select>
              </div>
            </div>
          </div>
        </div>`;
      }).join('');
    }
  }
  if(mEl){
    if(!mList.length){
      mEl.innerHTML = `<p class="muted" style="margin:4px 0">${esc(TT('opname_menu_kosong', 'Tidak ada hidangan siap untuk opname.'))}</p>`;
    }else{
      mEl.innerHTML = mList.map(m => {
        let key = 'menu:' + m.id;
        let st = _opnameInput[key] || { fisik: '', alasan: '' };
        let badgeSemak = m.sudah_semak_pagi
          ? ` <span class="tag siap" style="font-size:10px">${esc(TT('opname_semak_pagi_badge', 'Sudah semak pagi'))}</span>`
          : '';
        let modalNote = (m.modal !== null && m.modal !== undefined)
          ? ` · ${_formatUangSenStok(Math.round(Number(m.modal) * 100))}/${esc(TT('stok_porsi', 'porsi'))}`
          : '';
        return `<div class="stok-menu-row opname-row">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <b>${esc(m.nama)}</b>${badgeSemak}
              <div class="opname-row-meta muted">${esc(TT('opname_sistem_lbl', 'Sistem'))}: <span class="num-mono">${esc(String(m.stok))} ${esc(TT('stok_porsi', 'porsi'))}</span>${modalNote}</div>
              <div id="opnameDiff_menu_${esc(m.id)}"></div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
              <input type="number" min="0" step="1" style="width:120px" value="${esc(st.fisik)}" placeholder="${esc(TT('opname_fisik_ph', 'Hitung fisik'))}" oninput="onInputOpnameFisik('menu','${esc(m.id)}',this.value)">
              <div id="opnameAlasanWrap_menu_${esc(m.id)}" class="hidden">
                <select style="width:165px" onchange="onUbahOpnameAlasan('menu','${esc(m.id)}',this.value)">${_alasanOpnameOptionsHtml(st.alasan)}</select>
              </div>
            </div>
          </div>
        </div>`;
      }).join('');
    }
  }
  bList.forEach(b => _updateOpnameRowUi('bahan', b.id));
  mList.forEach(m => _updateOpnameRowUi('menu', m.id));
}
async function bukaModalOpnameBos(){
  let modal = document.getElementById('modalOpnameBos');
  if(!modal) return;
  let stepIn = document.getElementById('opnameStepInput');
  let stepRing = document.getElementById('opnameStepRingkasan');
  if(stepIn) stepIn.classList.remove('hidden');
  if(stepRing) stepRing.classList.add('hidden');
  let errEl = document.getElementById('opnameErr'); if(errEl) errEl.textContent = '';
  let errS = document.getElementById('opnameSimpanErr'); if(errS) errS.textContent = '';
  let bEl = document.getElementById('opnameListBahan'); if(bEl) bEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  let mEl = document.getElementById('opnameListMenu'); if(mEl) mEl.innerHTML = '<p class="muted">' + esc(TT('loading', 'Memuat...')) + '</p>';
  _opnameInput = {};
  modal.classList.add('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: { type: 'opname' } });
  try{
    let res = await apiPost('/api/opname/list-kandidat', { kode_warung: KODE });
    _opnameKandidat = {
      tanggal: res.tanggal || '',
      zona_waktu: res.zona_waktu || '',
      bahan: Array.isArray(res.bahan) ? res.bahan : [],
      menus: Array.isArray(res.menus) ? res.menus : [],
    };
    renderOpnameModalLists();
  }catch(e){
    if(e && e.status === 401){ tutupModalOpnameBos(); tanganiErrorBos(e, '', null); return; }
    if(errEl) errEl.textContent = (e && e.data && e.data.error) || (e && e.message) || TT('gagal', 'Gagal');
    if(bEl) bEl.innerHTML = '';
    if(mEl) mEl.innerHTML = '';
  }
}
function tutupModalOpnameBos(){
  let modal = document.getElementById('modalOpnameBos');
  if(modal) modal.classList.remove('open');
  if(typeof window._tulisBosView === 'function') window._tulisBosView({ modal: null });
}
function onInputOpnameFisik(tipe, id, val){
  let key = tipe + ':' + id;
  if(!_opnameInput[key]) _opnameInput[key] = { fisik: '', alasan: '' };
  _opnameInput[key].fisik = val;
  _updateOpnameRowUi(tipe, id);
}
function onUbahOpnameAlasan(tipe, id, val){
  let key = tipe + ':' + id;
  if(!_opnameInput[key]) _opnameInput[key] = { fisik: '', alasan: '' };
  _opnameInput[key].alasan = val;
}
function _kumpulkanOpnameTerisi(){
  let rows = [];
  (_opnameKandidat.bahan || []).forEach(b => {
    let c = _hitungBarisOpname('bahan', b.id);
    if(c) rows.push(c);
  });
  (_opnameKandidat.menus || []).forEach(m => {
    let c = _hitungBarisOpname('menu', m.id);
    if(c) rows.push(c);
  });
  return rows;
}
function tampilRingkasanOpname(){
  let errEl = document.getElementById('opnameErr'); if(errEl) errEl.textContent = '';
  let errS = document.getElementById('opnameSimpanErr'); if(errS) errS.textContent = '';
  let filled = _kumpulkanOpnameTerisi();
  if(!filled.length){
    if(errEl) errEl.textContent = TT('opname_kosong_err', 'Isi minimal 1 baris hitung fisik terlebih dahulu.');
    return;
  }
  let cocok = 0, lebih = 0, kurang = 0, nilaiKurangSen = 0, nilaiLebihSen = 0;
  for(let i = 0; i < filled.length; i++){
    let r = filled[i];
    if(r.invalid){
      if(errEl) errEl.textContent = r.item.nama + ': ' + TT('bahan_stok_tidak_negatif', 'Angka tidak valid (>= 0).');
      return;
    }
    if(r.selisih === 0){
      cocok++;
    }else if(r.selisih > 0){
      lebih++;
      if(r.nilaiSen !== null) nilaiLebihSen += r.nilaiSen;
    }else{
      if(!r.alasan){
        if(errEl) errEl.textContent = r.item.nama + ': ' + TT('opname_alasan_wajib_err', 'Selisih kurang wajib pilih alasan.');
        return;
      }
      kurang++;
      if(r.nilaiSen !== null) nilaiKurangSen += r.nilaiSen;
    }
  }
  let bodyEl = document.getElementById('opnameRingkasanBody');
  if(bodyEl){
    let itemsHtml = filled.map(r => {
      let sat = r.tipe === 'bahan' && r.item.satuan ? (' ' + r.item.satuan) : (' ' + TT('stok_porsi', 'porsi'));
      let cls = r.selisih > 0 ? 'text-success' : (r.selisih < 0 ? 'text-danger' : 'muted');
      let selStr = (r.selisih > 0 ? '+' : '') + formatAngkaStok(r.selisih) + sat;
      let alasanStr = r.selisih < 0 ? (' · ' + esc(r.alasan)) : '';
      let nilaiStr = r.nilaiSen !== null ? (' · ' + esc(_formatUangSenStok(r.nilaiSen))) : '';
      return `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${esc(r.item.nama)}</b><br><small class="muted num-mono">${esc(formatAngkaStok(r.sistem))} → ${esc(formatAngkaStok(r.fisik))}${esc(sat)}${alasanStr}</small></div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono ${cls}">${esc(selStr)}</b><br><small class="muted num-mono">${nilaiStr ? nilaiStr.replace(/^ · /, '') : '-'}</small></div>
      </div>`;
    }).join('');
    bodyEl.innerHTML = `
      <div class="omset-grid" style="margin:8px 0 10px">
        <div class="omset-box"><small>${esc(TT('opname_cocok_lbl', 'Cocok'))}</small><b class="num-mono">${cocok}</b></div>
        <div class="omset-box"><small>${esc(TT('opname_lebih_lbl', 'Lebih'))}</small><b class="num-mono text-success">${lebih}</b></div>
        <div class="omset-box"><small>${esc(TT('opname_kurang_lbl', 'Kurang'))}</small><b class="num-mono text-danger">${kurang}</b></div>
        <div class="omset-box"><small>${esc(TT('opname_nilai_kurang_lbl', 'Total Nilai Kurang'))}</small><b class="num-mono text-danger">${esc(_formatUangSenStok(nilaiKurangSen))}</b></div>
        <div class="omset-box"><small>${esc(TT('opname_nilai_lebih_lbl', 'Total Nilai Lebih'))}</small><b class="num-mono">${esc(_formatUangSenStok(nilaiLebihSen))}</b></div>
      </div>
      ${lebih > 0 ? `<p class="muted" style="font-size:12px;margin:0 0 8px">${esc(TT('opname_nota_lebih', 'Selisih lebih hanya koreksi stok dan tidak menambah laba.'))}</p>` : ''}
      <div style="display:flex;flex-direction:column;gap:4px">${itemsHtml}</div>
    `;
  }
  let stepIn = document.getElementById('opnameStepInput');
  let stepRing = document.getElementById('opnameStepRingkasan');
  if(stepIn) stepIn.classList.add('hidden');
  if(stepRing) stepRing.classList.remove('hidden');
}
function kembaliInputOpname(){
  let stepIn = document.getElementById('opnameStepInput');
  let stepRing = document.getElementById('opnameStepRingkasan');
  if(stepIn) stepIn.classList.remove('hidden');
  if(stepRing) stepRing.classList.add('hidden');
}
async function simpanOpnameBos(btnEl){
  let btn = resolveActionBtn(btnEl, 'btnSimpanOpname');
  let errS = document.getElementById('opnameSimpanErr'); if(errS) errS.textContent = '';
  let filled = _kumpulkanOpnameTerisi().filter(r => !r.invalid);
  if(!filled.length){
    if(errS) errS.textContent = TT('opname_kosong_err', 'Isi minimal 1 baris hitung fisik terlebih dahulu.');
    return;
  }
  let items = filled.map(r => ({
    tipe: r.tipe,
    id: r.id,
    hitung_fisik: r.fisik,
    alasan: r.selisih < 0 ? r.alasan : '',
  }));
  setBtnBusy(btn, true, TT('memproses', 'Memproses...'));
  try{
    let res = await apiPost('/api/opname/simpan', { kode_warung: KODE, items });
    if(!res || res.ok === false){
      if(errS) errS.textContent = (res && res.error) || TT('gagal', 'Gagal');
      return;
    }
    tutupModalOpnameBos();
    await loadAll(() => { renderRakit(); hitungOmset(); }, 'menus');
    await muatRuangStok();
    tampilFeedbackBos('success', TT('opname_berhasil_msg', 'Stok opname tersimpan.'));
  }catch(e){
    if(e && e.status === 401){ tutupModalOpnameBos(); tanganiErrorBos(e, '', btn); return; }
    let msg = (e && e.data && (e.data.error || e.data.message)) || (e && e.message) || TT('gagal', 'Gagal');
    if(errS) errS.textContent = msg;
    tampilFeedbackBos('error', msg);
  }finally{
    setBtnBusy(btn, false);
  }
}
function toggleDetailOpnameRow(id){
  _opnameRiwayatOpenId = (_opnameRiwayatOpenId === id) ? '' : id;
  renderRiwayatOpnameBos();
}
function renderRiwayatOpnameBos(){
  let el = document.getElementById('listRiwayatOpnameBos');
  if(!el) return;
  if(!Array.isArray(_opnameRiwayatRows) || !_opnameRiwayatRows.length){
    el.innerHTML = `<div class="riwayat-lipat-kosong muted">${esc(TT('opname_riwayat_kosong', 'Belum ada riwayat stok opname.'))}</div>`;
    return;
  }
  el.innerHTML = _opnameRiwayatRows.map(r => {
    let isOpen = _opnameRiwayatOpenId === r.id;
    let rincian = Array.isArray(r.rincian) ? r.rincian : [];
    let detHtml = isOpen ? `<div class="stok-riwayat-inline" style="margin-top:8px">${rincian.map(it => {
      let sat = it.tipe === 'bahan' && it.satuan ? (' ' + it.satuan) : (' ' + TT('stok_porsi', 'porsi'));
      let sel = Number(it.selisih) || 0;
      let cls = sel > 0 ? 'text-success' : (sel < 0 ? 'text-danger' : 'muted');
      let selStr = (sel > 0 ? '+' : '') + formatAngkaStok(sel) + sat;
      let valStr = (it.nilai_uang_sen !== null && it.nilai_uang_sen !== undefined) ? _formatUangSenStok(it.nilai_uang_sen) : '-';
      return `<div class="stok-hist-row">
        <div style="min-width:0;flex:1"><b>${esc(it.nama || it.id)}</b><br><small class="muted num-mono">${esc(formatAngkaStok(it.stok_sistem))} → ${esc(formatAngkaStok(it.hitung_fisik))}${esc(sat)}${it.alasan ? ' · ' + esc(it.alasan) : ''}</small></div>
        <div style="text-align:right;flex-shrink:0"><b class="num-mono ${cls}">${esc(selStr)}</b><br><small class="muted num-mono">${esc(valStr)}</small></div>
      </div>`;
    }).join('')}</div>` : '';
    return `<div class="stok-menu-row" style="padding:8px 10px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <button type="button" class="stok-menu-toggle" onclick="toggleDetailOpnameRow('${esc(r.id)}')">
          <span><b>${esc(r.tanggal || formatWaktuRiwayatStok(r.created_at))}</b> · ${esc(r.oleh_nama || '-')}</span>
          <small class="muted" style="font-weight:600">${isOpen ? '▴' : '▾'} ${esc(String(r.jumlah_item || 0))} item (${esc(TT('opname_cocok_lbl', 'Cocok'))} ${r.jumlah_cocok || 0} · ${esc(TT('opname_lebih_lbl', 'Lebih'))} ${r.jumlah_lebih || 0} · ${esc(TT('opname_kurang_lbl', 'Kurang'))} ${r.jumlah_kurang || 0})</small>
        </button>
        <div style="text-align:right;flex-shrink:0">
          <small class="text-danger num-mono">-${esc(_formatUangSenStok(r.total_nilai_kurang_sen || 0))}</small> / <small class="text-success num-mono">+${esc(_formatUangSenStok(r.total_nilai_lebih_sen || 0))}</small>
        </div>
      </div>
      ${detHtml}
    </div>`;
  }).join('');
}
async function muatRiwayatOpnameBos(){
  if(!KODE) return;
  try{
    let res = await apiPost('/api/opname/riwayat', { kode_warung: KODE, batas: 30 });
    _opnameRiwayatRows = Array.isArray(res && res.rows) ? res.rows : [];
    renderRiwayatOpnameBos();
  }catch(_){}
}

if(typeof window !== 'undefined'){
  window.muatRuangStok = muatRuangStok;
  window.renderRuangStok = renderRuangStok;
  window.renderDaftarBahan = renderDaftarBahan;
  window.getAmbangMenuStok = getAmbangMenuStok;
  window.bukaSheetTambahStok = bukaSheetTambahStok;
  window.bukaSheetAturStok = bukaSheetAturStok;
  window.bukaSheetTambahBahan = bukaSheetTambahBahan;
  window.bukaSheetAturBahan = bukaSheetAturBahan;
  window.bukaSheetKurangBahan = bukaSheetKurangBahan;
  window.tutupSheetKurangBahan = tutupSheetKurangBahan;
  window.simpanKurangBahan = simpanKurangBahan;
  window.tutupSheetStok = tutupSheetStok;
  window.simpanSheetStok = simpanSheetStok;
  window.toggleRiwayatMenuStok = toggleRiwayatMenuStok;
  window.toggleRiwayatBahanStok = toggleRiwayatBahanStok;
  window.renderRiwayatStokSemua = renderRiwayatStokSemua;
  window.cariRiwayatStokSemua = cariRiwayatStokSemua;
  window.toggleLipatRiwayatStokSemua = toggleLipatRiwayatStokSemua;
  window.tutupLipatRiwayatStokSemua = tutupLipatRiwayatStokSemua;
  window.cariRiwayatMenuStok = cariRiwayatMenuStok;
  window.toggleLipatRiwayatMenuStok = toggleLipatRiwayatMenuStok;
  window.tutupLipatRiwayatMenuStok = tutupLipatRiwayatMenuStok;
  window.cariRiwayatBahanStok = cariRiwayatBahanStok;
  window.toggleLipatRiwayatBahanStok = toggleLipatRiwayatBahanStok;
  window.tutupLipatRiwayatBahanStok = tutupLipatRiwayatBahanStok;
  window.toggleSebabLainStok = toggleSebabLainStok;
  window.setCepatTambahStok = setCepatTambahStok;
  window.bukaSheetBahanBaru = bukaSheetBahanBaru;
  window.tutupSheetBahanBaru = tutupSheetBahanBaru;
  window.simpanBahanBaru = simpanBahanBaru;
  window.hapusBahanStok = hapusBahanStok;
  window.bukaSheetRincianMenu = bukaSheetRincianMenu;
  window.tutupSheetRincianMenu = tutupSheetRincianMenu;
  window.tambahBarisRincian = tambahBarisRincian;
  window.ubahBarisRincian = ubahBarisRincian;
  window.hapusBarisRincian = hapusBarisRincian;
  window.simpanRincianMenu = simpanRincianMenu;
  window.hitungPerkiraanPorsiLayar = hitungPerkiraanPorsiLayar;
  window.hitungDetailPerkiraanPorsiLayar = hitungDetailPerkiraanPorsiLayar;
  window.getSatuanSekeluargaLayar = getSatuanSekeluargaLayar;
  window.bukaModalTukarCara = bukaModalTukarCara;
  window.tutupModalTukarCara = tutupModalTukarCara;
  window.tambahBarisTukarRincian = tambahBarisTukarRincian;
  window.ubahBarisTukarRincian = ubahBarisTukarRincian;
  window.hapusBarisTukarRincian = hapusBarisTukarRincian;
  window.simpanTukarCara = simpanTukarCara;
  window.cekSemakPagiBos = cekSemakPagiBos;
  window.renderModalSemakPagi = renderModalSemakPagi;
  window.pilihSemakHabis = pilihSemakHabis;
  window.pilihSemakSisa = pilihSemakSisa;
  window.ubahStokSemakSisa = ubahStokSemakSisa;
  window.betulkanMinusDariSemak = betulkanMinusDariSemak;
  window.pilihTabStokBos = pilihTabStokBos;
  window.hitungMasalahStokBos = hitungMasalahStokBos;
  window.renderPerluTindakanStok = renderPerluTindakanStok;
  window.lewatiSemakPagi = lewatiSemakPagi;
  window.selesaiSemakPagi = selesaiSemakPagi;
  window.isiOpsiFilterPergerakan = isiOpsiFilterPergerakan;
  window.onUbahFilterTipeMov = onUbahFilterTipeMov;
  window.onUbahFilterBahanMov = onUbahFilterBahanMov;
  window.onUbahFilterMenuMov = onUbahFilterMenuMov;
  window.muatLaporanPergerakanBos = muatLaporanPergerakanBos;
  window.resetFilterPergerakanBos = resetFilterPergerakanBos;
  window.bukaPergerakanItemBos = bukaPergerakanItemBos;
  window.bukaModalOpnameBos = bukaModalOpnameBos;
  window.tutupModalOpnameBos = tutupModalOpnameBos;
  window.onInputOpnameFisik = onInputOpnameFisik;
  window.onUbahOpnameAlasan = onUbahOpnameAlasan;
  window.tampilRingkasanOpname = tampilRingkasanOpname;
  window.kembaliInputOpname = kembaliInputOpname;
  window.simpanOpnameBos = simpanOpnameBos;
  window.muatRiwayatOpnameBos = muatRiwayatOpnameBos;
  window.toggleDetailOpnameRow = toggleDetailOpnameRow;
  window.muatLaporanSelisihBahanBos = muatLaporanSelisihBahanBos;
  window.ubahAmbangSelisihBahanBos = ubahAmbangSelisihBahanBos;
  window.renderLaporanSelisihBahanBos = renderLaporanSelisihBahanBos;
  window.tutupModalHargaBahanBos = tutupModalHargaBahanBos;
  window.simpanHargaBahanModalBos = simpanHargaBahanModalBos;
  window.getOpnameKandidatBos = function(){
    return {
      tanggal: (_opnameKandidat && _opnameKandidat.tanggal) || '',
      bahan: (_opnameKandidat && Array.isArray(_opnameKandidat.bahan)) ? _opnameKandidat.bahan : [],
      menus: (_opnameKandidat && Array.isArray(_opnameKandidat.menus)) ? _opnameKandidat.menus : [],
    };
  };
  window.terapkanItemTempelOpname = function(entries){
    if(!Array.isArray(entries) || !entries.length) return;
    entries.forEach(function(en){
      if(!en || !en.tipe || !en.id) return;
      var key = en.tipe + ':' + en.id;
      var prev = _opnameInput[key] || { fisik: '', alasan: '' };
      _opnameInput[key] = { fisik: String(en.fisik), alasan: prev.alasan || '' };
    });
    renderOpnameModalLists();
  };
}

// PAKET-H: LAPORAN SELISIH BAHAN TEORI VS NYATA (HANYA BACA)
let _selisihBahanLastData = null;

function _keyAmbangSelisihLS(){
  return 'km_selisih_ambang_pct_' + (typeof KODE !== 'undefined' && KODE ? KODE : 'default');
}
function _getAmbangSelisihBahanBos(){
  try{
    let raw = typeof localStorage !== 'undefined' ? localStorage.getItem(_keyAmbangSelisihLS()) : null;
    if(raw !== null && raw !== ''){
      let n = Number(raw);
      if(Number.isFinite(n) && n >= 0) return n;
    }
  }catch(_){}
  let inp = document.getElementById('inSelisihAmbangPct');
  if(inp && String(inp.value || '').trim() !== ''){
    let n = Number(inp.value);
    if(Number.isFinite(n) && n >= 0) return n;
  }
  return 5;
}
async function ubahAmbangSelisihBahanBos(val){
  let n = Number(val);
  if(!Number.isFinite(n) || n < 0) n = 5;
  try{
    if(typeof localStorage !== 'undefined') localStorage.setItem(_keyAmbangSelisihLS(), String(n));
  }catch(_){}
  let inp = document.getElementById('inSelisihAmbangPct');
  if(inp) inp.value = String(n);
  if(typeof window.simpanSettingServer === 'function'){
    try{
      await window.simpanSettingServer('ambang_selisih_bahan', { persen: n }, KODE);
    }catch(_){}
  }
  if(typeof tampilFeedbackBos === 'function'){
    tampilFeedbackBos('success', TT('tersimpan', 'Tersimpan'));
  }
  muatLaporanSelisihBahanBos();
}
function _ketTidakLengkapSelisih(kode){
  if(kode === 'belum_opname_awal') return TT('selisih_ket_belum_awal', 'Belum diopname di awal periode');
  if(kode === 'belum_opname_akhir') return TT('selisih_ket_belum_akhir', 'Belum diopname di akhir periode');
  return TT('selisih_ket_belum_keduanya', 'Belum diopname di awal & akhir periode');
}
function _fmtPersenSelisih(v, signed){
  if(v === null || v === undefined || !Number.isFinite(Number(v))) return '-';
  let n = Number(v);
  let prefix = (signed && n > 0) ? '+' : '';
  return prefix + n.toFixed(2).replace(/\.00$/, '') + '%';
}
function renderLaporanSelisihBahanBos(data){
  _selisihBahanLastData = data || null;
  let bodyEl = document.getElementById('selisihBahanBody');
  let selAwal = document.getElementById('selSelisihOpnameAwal');
  let selAkhir = document.getElementById('selSelisihOpnameAkhir');
  let inpAmb = document.getElementById('inSelisihAmbangPct');
  if(inpAmb && data && data.ambang_persen !== undefined){
    inpAmb.value = String(data.ambang_persen);
  }
  if(!bodyEl) return;
  if(!data || data.status_periode === 'belum_ada_opname'){
    if(selAwal) selAwal.innerHTML = `<option value="">-</option>`;
    if(selAkhir) selAkhir.innerHTML = `<option value="">-</option>`;
    bodyEl.innerHTML = `<div class="riwayat-lipat-kosong muted" style="flex-direction:column;gap:8px;align-items:flex-start">
      <span>${esc(TT('selisih_belum_opname_desc', 'Belum ada stok opname bahan. Lakukan stok opname dulu untuk membuka laporan ini.'))}</span>
      <button type="button" class="btn-primary bos-btn-36" style="padding:6px 12px;font-size:12.5px" onclick="bukaModalOpnameBos()">${esc(TT('opname_btn', 'Stok Opname'))}</button>
    </div>`;
    return;
  }
  let opList = Array.isArray(data.opname_list) ? data.opname_list : [];
  let per = data.periode || {};
  if(selAwal){
    let curA = per.opname_awal_id || '';
    selAwal.innerHTML = `<option value="">${esc(TT('selisih_auto_awal_opt', 'Otomatis (periode sebelumnya / stok awal)'))}</option>` +
      opList.map(op => `<option value="${esc(op.id)}">${esc(op.tanggal)} · ${esc(op.oleh_nama || '-')} (${op.jumlah_bahan})</option>`).join('');
    selAwal.value = curA;
  }
  if(selAkhir){
    let curB = per.opname_akhir_id || '';
    selAkhir.innerHTML = opList.map(op => `<option value="${esc(op.id)}">${esc(op.tanggal)} · ${esc(op.oleh_nama || '-')} (${op.jumlah_bahan})</option>`).join('');
    selAkhir.value = curB;
  }
  let r = data.ringkasan || {};
  let rows = Array.isArray(data.rows) ? data.rows : [];
  let tidakLengkap = Array.isArray(data.tidak_lengkap) ? data.tidak_lengkap : [];
  let badgePertama = per.periode_pertama
    ? ` <span class="tag siap" style="font-size:10.5px">${esc(TT('selisih_periode_pertama_badge', 'Periode pertama (sejak stok awal tercatat)'))}</span>`
    : '';
  let periodHtml = `<p class="muted" style="margin:0 0 8px;font-size:12.5px"><b>${esc(TT('selisih_periode_lbl', 'Periode'))}:</b> ${esc(per.tanggal_mulai || '-')} → ${esc(per.tanggal_akhir || '-')}${badgePertama}</p>`;
  let selNilaiCls = (r.total_selisih_nilai_sen || 0) > 0 ? 'text-danger' : ((r.total_selisih_nilai_sen || 0) < 0 ? 'text-success' : '');
  let summaryHtml = `<div class="omset-grid" style="margin:0 0 10px">
    <div class="omset-box"><small>${esc(TT('selisih_total_teori_lbl', 'Total Nilai Teori'))}</small><b class="num-mono">${esc(r.ada_nilai ? _formatUangSenStok(r.total_nilai_teori_sen) : '-')}</b></div>
    <div class="omset-box"><small>${esc(TT('selisih_total_nyata_lbl', 'Total Nilai Nyata'))}</small><b class="num-mono">${esc(r.ada_nilai ? _formatUangSenStok(r.total_nilai_nyata_sen) : '-')}</b></div>
    <div class="omset-box"><small>${esc(TT('selisih_total_selisih_lbl', 'Total Selisih'))}</small><b class="num-mono ${selNilaiCls}">${esc(r.ada_nilai ? _formatUangSenStok(r.total_selisih_nilai_sen) : '-')}</b><br><small class="muted num-mono">${esc(_fmtPersenSelisih(r.total_selisih_persen, true))}</small></div>
    <div class="omset-box"><small>${esc(TT('selisih_food_cost_teori_lbl', '% Biaya Bahan (Teori)'))}</small><b class="num-mono">${esc(_fmtPersenSelisih(r.biaya_bahan_teori_persen, false))}</b></div>
    <div class="omset-box"><small>${esc(TT('selisih_food_cost_nyata_lbl', '% Biaya Bahan (Nyata)'))}</small><b class="num-mono">${esc(_fmtPersenSelisih(r.biaya_bahan_nyata_persen, false))}</b></div>
  </div>`;
  let tableHtml = '';
  if(!rows.length){
    tableHtml = `<div class="riwayat-lipat-kosong muted">${esc(TT('selisih_kosong_dihitung', 'Tidak ada bahan lengkap yang dapat dibandingkan pada periode ini.'))}</div>`;
  }else{
    let tRows = rows.map(it => {
      let sQty = Number(it.selisih_qty) || 0;
      let cls = sQty > 0 ? 'text-danger' : (sQty < 0 ? 'text-success' : 'muted');
      let flag = it.melebihi_ambang
        ? ` <span class="tag status-badge-err" style="font-size:10px">${esc(TT('selisih_tanda_besar', 'Besar'))}</span>`
        : '';
      let sat = it.satuan ? esc(it.satuan) : '-';
      let sQtyStr = (sQty > 0 ? '+' : '') + formatAngkaStok(sQty);
      let sValStr = (it.selisih_nilai_sen !== null && it.selisih_nilai_sen !== undefined)
        ? ((it.selisih_nilai_sen > 0 ? '+' : '') + _formatUangSenStok(it.selisih_nilai_sen))
        : '-';
      let sPctStr = _fmtPersenSelisih(it.selisih_persen, true);
      let dariArg = esc(per.tanggal_mulai || '');
      let sampaiArg = esc(per.tanggal_akhir || '');
      return `<tr>
        <td><b>${esc(it.nama)}</b>${flag}</td>
        <td>${sat}</td>
        <td class="num-mono" style="text-align:right">${esc(formatAngkaStok(it.teori_qty))}</td>
        <td class="num-mono" style="text-align:right">${esc(formatAngkaStok(it.nyata_qty))}</td>
        <td class="num-mono ${cls}" style="text-align:right;font-weight:700">${esc(sQtyStr)}</td>
        <td class="num-mono ${cls}" style="text-align:right">${esc(sValStr)}</td>
        <td class="num-mono ${cls}" style="text-align:right">${esc(sPctStr)}</td>
        <td style="text-align:right"><button type="button" class="btn-ghost bos-btn-28" style="padding:2px 8px;font-size:11.5px" onclick="bukaPergerakanItemBos('bahan','${esc(it.bahan_id)}','${dariArg}','${sampaiArg}')">${esc(TT('mov_btn_lihat', 'Pergerakan'))}</button></td>
      </tr>`;
    }).join('');
    tableHtml = `<div style="overflow-x:auto"><table class="table" style="width:100%;border-collapse:collapse;font-size:12.5px">
      <thead><tr>
        <th style="text-align:left">${esc(TT('selisih_col_bahan', 'Bahan'))}</th>
        <th style="text-align:left">${esc(TT('selisih_col_satuan', 'Satuan'))}</th>
        <th style="text-align:right">${esc(TT('selisih_col_teori', 'Teori'))}</th>
        <th style="text-align:right">${esc(TT('selisih_col_nyata', 'Nyata'))}</th>
        <th style="text-align:right">${esc(TT('selisih_col_selisih_qty', 'Selisih'))}</th>
        <th style="text-align:right">${esc(TT('selisih_col_selisih_nilai', 'Nilai Selisih'))}</th>
        <th style="text-align:right">${esc(TT('selisih_col_selisih_pct', '% Selisih'))}</th>
        <th></th>
      </tr></thead>
      <tbody>${tRows}</tbody>
    </table></div>`;
  }
  let incHtml = '';
  if(tidakLengkap.length){
    incHtml = `<div style="margin-top:10px;padding:8px 10px;border:1px solid var(--border,#e5e7eb);border-radius:8px">
      <small style="font-weight:700">${esc(TT('selisih_tidak_lengkap_judul', 'Bahan belum lengkap (tidak dihitung)'))} (${tidakLengkap.length})</small>
      <div style="margin-top:4px;display:flex;flex-direction:column;gap:3px">${tidakLengkap.map(x => `<small class="muted">• <b>${esc(x.nama)}</b>${x.satuan ? ' (' + esc(x.satuan) + ')' : ''} — ${esc(_ketTidakLengkapSelisih(x.keterangan))}</small>`).join('')}</div>
    </div>`;
  }
  let notaHtml = `<p class="muted" style="margin:8px 0 0;font-size:11.5px">${esc(TT('selisih_nota_baca', 'Laporan ini hanya membaca data dan tidak mengubah stok maupun Laba Rugi.'))}</p>`;
  bodyEl.innerHTML = periodHtml + summaryHtml + tableHtml + incHtml + notaHtml;
}
async function muatLaporanSelisihBahanBos(){
  if(!KODE) return;
  let bodyEl = document.getElementById('selisihBahanBody');
  let selAwal = document.getElementById('selSelisihOpnameAwal');
  let selAkhir = document.getElementById('selSelisihOpnameAkhir');
  let amb = _getAmbangSelisihBahanBos();
  let inpAmb = document.getElementById('inSelisihAmbangPct');
  if(inpAmb) inpAmb.value = String(amb);
  try{
    let payload = { kode_warung: KODE, ambang_persen: amb };
    if(selAwal && selAwal.value) payload.opname_awal_id = selAwal.value;
    if(selAkhir && selAkhir.value) payload.opname_akhir_id = selAkhir.value;
    let res = await apiPost('/api/stok/laporan-selisih', payload);
    renderLaporanSelisihBahanBos(res);
  }catch(e){
    if(e && e.status === 401){ tanganiErrorBos(e, '', null); return; }
    if(bodyEl) bodyEl.innerHTML = '<p class="muted text-danger">' + esc((e && e.message) || TT('gagal', 'Gagal')) + '</p>';
  }
}
