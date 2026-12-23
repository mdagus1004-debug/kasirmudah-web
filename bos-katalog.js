// ===== BOS-KATALOG.JS - tambahan saja, JANGAN ganti bos.js =====
// Load sesudah bos.js di bos.html:
// <script src="bos.js?v=10.0"></script>
// <script src="bos-katalog.js?v=1.0"></script>
let pengaturan = { nama_warung:'', jam_buka:'', no_wa:'', banner_promo:'', status_buka:'Buka', qr_bayar_url:'', no_rekening:'', nama_bank:'', nama_pemilik:'', katalog_aktif:false };
let pengaturanId = null;
function TK(k, fb){
try{ if(typeof T === 'function'){ let v = T(k); if(v && v !== k) return v; } }catch(e){}
return fb || k;
}
function getTierAktifBos(){
try{
let raw = (typeof LISENSI !== 'undefined' && LISENSI && LISENSI.tier) || (window.getTierWarung ? window.getTierWarung(KODE) : 'RM 29');
return window.normalizeTierWarung ? window.normalizeTierWarung(raw, KODE) : (String(raw || 'RM 29').toUpperCase());
}catch(e){ return 'RM 29'; }
}
function isKatalogBlokirTrialAtauSetup(){
try{
if(typeof isSetupBranch === 'function' && isSetupBranch()) return true;
if(typeof isTrialExpired === 'function' && isTrialExpired()) return true;
if(typeof LISENSI !== 'undefined' && LISENSI){
if(String(LISENSI.status || '').trim().toLowerCase() === 'setup') return true;
if(LISENSI._offlineDisplayOnly === true || LISENSI._displayOnly === true) return true;
let tier = getTierAktifBos();
if(tier === 'TRIAL' && LISENSI.sampai_tanggal){
let today = (typeof window.tanggalLisensiHariIni === 'function') ? window.tanggalLisensiHariIni(LISENSI.kode_warung) : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
if(String(LISENSI.sampai_tanggal) < today) return true;
}
}
}catch(e){}
return false;
}
function isKatalogAktif(){
try{
if(isKatalogBlokirTrialAtauSetup()) return false;
let tier = getTierAktifBos();
if(tier === 'RM 29') return false;
if(tier === 'RM 99' || tier === 'TRIAL') return true;
if(typeof JATAH !== 'undefined' && JATAH.katalog === 1) return true;
if(pengaturan && pengaturan.katalog_aktif) return true;
if(typeof LISENSI !== 'undefined' && LISENSI){
let v = LISENSI.katalog ?? LISENSI.fitur_katalog ?? LISENSI.addon_katalog;
if(v === 1 || v === '1' || v === true || v === 'aktif') return true;
}
}catch(e){}
return false;
}
function syncJatahKatalog(){
try{
let tier = getTierAktifBos();
if(typeof JATAH !== 'undefined'){
if(isKatalogBlokirTrialAtauSetup()){ JATAH.katalog = 0; return; }
if(tier === 'RM 29'){ JATAH.katalog = 0; return; }
if(tier === 'RM 99' || tier === 'TRIAL'){ JATAH.katalog = 1; return; }
}
if(typeof LISENSI !== 'undefined' && LISENSI && typeof JATAH !== 'undefined'){
let v = LISENSI.katalog ?? LISENSI.fitur_katalog ?? LISENSI.addon_katalog;
if(v === 1 || v === '1' || v === true || v === 'aktif') JATAH.katalog = 1;
}
}catch(e){}
}
function kompresFoto(file){
return new Promise((resolve, reject)=>{
let img = new Image();
let url = URL.createObjectURL(file);
img.onload = ()=>{
let w = img.width, h = img.height, maxW = 800;
if(w > maxW){ h = Math.round(h * maxW / w); w = maxW; }
let canvas = document.createElement('canvas');
canvas.width = w; canvas.height = h;
canvas.getContext('2d').drawImage(img, 0, 0, w, h);
URL.revokeObjectURL(url);
let q = 0.82, out = null;
for(let i=0;i<5;i++){ out = canvas.toDataURL('image/jpeg', q); if(out.length < 50000) break; q -= 0.15; }
resolve(out);
};
img.onerror = ()=>reject(new Error(TK('gagal','Gagal') + ': ' + TK('kat_foto_tidak_baca','Foto tidak bisa dibaca')));
img.src = url;
});
}
async function loadPengaturan(){
try{
syncJatahKatalog();
if(typeof getShopToken === 'function' && !getShopToken()){ tampilPengaturanKatalog(); return; }
let r = await apiPost('/api/pengaturan/get', { kode_warung: KODE });
let x = r && r.row;
if(x){
pengaturanId = x.$id;
pengaturan = { nama_warung: x.nama_warung || '', jam_buka: x.jam_buka || '', no_wa: x.no_wa || '', banner_promo: x.banner_promo || '', status_buka: x.status_buka || 'Buka', qr_bayar_url: x.qr_bayar_url || '', no_rekening: x.no_rekening || '', nama_bank: x.nama_bank || '', nama_pemilik: x.nama_pemilik || '', katalog_aktif: x.katalog_aktif ? true : false };
}
if(typeof window.bacaSettingServer === 'function'){
let extra = await window.bacaSettingServer('katalog_extra', KODE);
if(extra && extra.selfOrder !== undefined){
pengaturan.selfOrder = !!extra.selfOrder;
localStorage.setItem('km_self_order_' + KODE, extra.selfOrder ? '1' : '0');
}
}
}catch(e){ console.log('pengaturan belum ada', e.message); }
if(pengaturan.selfOrder === undefined){
pengaturan.selfOrder = localStorage.getItem('km_self_order_' + KODE) !== '0';
}
tampilPengaturanKatalog();
}
function tampilPengaturanKatalog(){
let ids = { inNamaWarung:'nama_warung', inJamBuka:'jam_buka', inNoWa:'no_wa', inBanner:'banner_promo', inStatusBuka:'status_buka', inQrBayar:'qr_bayar_url', inNoRek:'no_rekening', inBank:'nama_bank', inPemilik:'nama_pemilik' };
Object.keys(ids).forEach(id=>{ let el = document.getElementById(id); if(el) el.value = pengaturan[ids[id]] || ''; });
let so = document.getElementById('inSelfOrder');
if(so) so.value = (pengaturan.selfOrder === false || localStorage.getItem('km_self_order_' + KODE) === '0') ? '0' : '1';
let tier = getTierAktifBos();
let aktif = isKatalogAktif();
let info = document.getElementById('katalogInfo');
if(info){
let _h25 = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(25) : '';
let _h59 = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59) : '';
let _h99 = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(99) : '';
if(tier === 'RM 29') info.textContent = TK('kat_hanya_business_info','Katalog hanya tersedia untuk paket Business ke atas. Upgrade paket di Perpanjang.').replace(/\bBusiness\b/, 'Business' + (_h59 && _h59 !== '-' ? ' (' + _h59 + ')' : ''));
else if(isKatalogBlokirTrialAtauSetup() && ((typeof isSetupBranch === 'function' && isSetupBranch()) || (typeof LISENSI !== 'undefined' && LISENSI && String(LISENSI.status || '').trim().toLowerCase() === 'setup'))) info.textContent = TK('kat_katalog_status_setup','Katalog: NONAKTIF (Cabang masih status Setup). Aktifkan cabang dulu.');
else if(isKatalogBlokirTrialAtauSetup() && tier === 'TRIAL') info.textContent = TK('kat_katalog_status_trial_habis','Katalog: NONAKTIF (Masa TRIAL habis). Perpanjang paket untuk mengaktifkan kembali.');
else if(isKatalogBlokirTrialAtauSetup()) info.textContent = TK('kat_katalog_status_setup','Katalog: NONAKTIF (Cabang masih status Setup). Aktifkan cabang dulu.');
else if(tier === 'TRIAL') info.textContent = TK('kat_katalog_status_trial','Katalog: AKTIF (Termasuk Paket TRIAL)');
else if(tier === 'RM 99') info.textContent = TK('kat_katalog_status_pro','Katalog: AKTIF (Termasuk Paket Pro)').replace(/\b(Pro|RM\s*99)\b/, 'Pro' + (_h99 && _h99 !== '-' ? ' (' + _h99 + ')' : ''));
else info.textContent = aktif ? TK('kat_katalog_status_aktif','Katalog: AKTIF') : (TK('katalog_belum_status','Katalog: BELUM AKTIF - Beli dulu') + (_h25 && _h25 !== '-' ? ' (' + _h25 + '/bulan)' : ''));
}
let btn = document.getElementById('btnBeliKatalog');
if(btn) btn.style.display = (tier === 'RM 29' || tier === 'RM 99' || tier === 'TRIAL' || aktif || isKatalogBlokirTrialAtauSetup()) ? 'none' : 'block';
let box = document.getElementById('boxPengaturanKatalog');
if(box) box.style.display = aktif ? 'block' : 'none';
}
async function simpanPengaturanKatalog(btnEl){
let btn = typeof resolveActionBtn === 'function' ? resolveActionBtn(btnEl, 'btnSimpanKatalog') : (btnEl || null);
if(isKatalogBlokirTrialAtauSetup()){
alert(TK('kat_katalog_blokir_nonaktif','Katalog tidak aktif saat TRIAL habis atau cabang masih Setup. Perpanjang atau aktifkan paket terlebih dahulu.'));
return;
}
if(getTierAktifBos() === 'RM 29'){
let _h59a = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59) : '';
alert(TK('kat_hanya_business_alert','Fitur Katalog hanya untuk paket Business ke atas.').replace(/\bBusiness\b/, 'Business' + (_h59a && _h59a !== '-' ? ' (' + _h59a + ')' : '')));
return;
}
if(!isKatalogAktif()){ alert(TK('katalog_belum_status','Katalog belum aktif. Beli dulu.')); return; }
let soVal = (document.getElementById('inSelfOrder')||{}).value !== '0';
let data = { kedai: KODE, nama_warung: (document.getElementById('inNamaWarung')||{}).value || '', jam_buka: (document.getElementById('inJamBuka')||{}).value || '', no_wa: (document.getElementById('inNoWa')||{}).value || '', banner_promo: (document.getElementById('inBanner')||{}).value || '', status_buka: (document.getElementById('inStatusBuka')||{}).value || 'Buka', qr_bayar_url: (document.getElementById('inQrBayar')||{}).value || '', no_rekening: (document.getElementById('inNoRek')||{}).value || '', nama_bank: (document.getElementById('inBank')||{}).value || '', nama_pemilik: (document.getElementById('inPemilik')||{}).value || '', katalog_aktif: true };
if(typeof setBtnBusy === 'function') setBtnBusy(btn, true, TK('bos_menyimpan','Menyimpan...'));
try{
if(typeof navigator !== 'undefined' && navigator.onLine === false){
throw new Error(TK('kat_offline_msg','Tidak ada koneksi internet. Belum tersimpan, coba lagi saat online.'));
}
let saved = await apiPost('/api/pengaturan/save', { kode_warung: KODE, id: pengaturanId, data: data });
if(saved && saved.row && saved.row.$id) pengaturanId = saved.row.$id;
if(typeof window.simpanSettingServer === 'function'){
let ok = await window.simpanSettingServer('katalog_extra', { selfOrder: soVal }, KODE);
if(ok === false) throw new Error(TK('kat_gagal_simpan_self_order','Gagal menyimpan pengaturan self-order ke server'));
}
try{ localStorage.setItem('km_self_order_' + KODE, soVal ? '1' : '0'); }catch(_){}
pengaturan = { ...pengaturan, ...data, selfOrder: soVal };
if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', TK('katalog_simpan_ok','Pengaturan Katalog disimpan'));
alert(TK('katalog_simpan_ok','Pengaturan Katalog disimpan'));
}catch(e){
if(typeof window.setBtnSaveError === 'function' && btn) window.setBtnSaveError(btn, TK('bos_belum_tersimpan','Belum tersimpan, coba lagi'));
if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', TK('gagal','Gagal') + ': ' + e.message);
alert(TK('gagal','Gagal') + ': ' + e.message);
throw e;
}finally{
if(typeof setBtnBusy === 'function') setBtnBusy(btn, false);
}
}
async function uploadQrBayar(input){
let f = input.files && input.files[0]; if(!f) return;
let dataUrl = await kompresFoto(f);
let el = document.getElementById('inQrBayar'); if(el) el.value = dataUrl;
alert(TK('katalog_qr_dimuat','QR Bayar dimuat, klik Simpan Pengaturan Katalog'));
}
(function(){
let origBeli = beliTambah;
beliTambah = function(jenis){
let tier = getTierAktifBos();
let j = String(jenis || '').trim().toLowerCase();
let isQuotaDitawarkanRm99 = (j === 'pelayan' || j === 'kasir' || j === 'dapur');
if(j === 'laporan' || j === 'backup' || j === 'offline'){
alert(TK('kat_fitur_semua_paket','Fitur ini sudah termasuk di semua paket.'));
return;
}
if(tier === 'TRIAL'){
alert(TK('kat_trial_semua_fitur','Paket TRIAL sudah termasuk semua fitur dan kuota.'));
return;
}
if(tier === 'RM 99'){
let _h99b = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(99) : '';
if(isQuotaDitawarkanRm99) return origBeli(jenis);
if(j === 'meja' || j === 'menu'){
alert(TK('kat_kuota_tanpa_batas_a','Kuota ') + (j === 'meja' ? TK('meja','Meja') : TK('menu','Menu')) + ' ' + TK('kat_kuota_tanpa_batas_b','sudah tanpa batas pada paket Pro.').replace(/\bPro\b/, 'Pro' + (_h99b && _h99b !== '-' ? ' (' + _h99b + ')' : '')));
return;
}
alert(TK('kat_pro_semua_fitur','Paket Pro sudah termasuk semua fitur.').replace(/\bPro\b/, 'Pro' + (_h99b && _h99b !== '-' ? ' (' + _h99b + ')' : '')));
return;
}
if(j === 'katalog'){
if(tier === 'RM 29'){
let _h59c = typeof window.formatHargaAdmin === 'function' ? window.formatHargaAdmin(59) : '';
alert(TK('kat_hanya_business_alert','Fitur Katalog hanya untuk paket Business ke atas.').replace(/\bBusiness\b/, 'Business' + (_h59c && _h59c !== '-' ? ' (' + _h59c + ')' : '')));
return;
}
window.location.href = 'tambahan.html';
return;
}
return origBeli(jenis);
};
})();
(function(){
let origTambah = tambah;
tambah = async function(k, btnEl){
if(k === 'menus'){
let fileInput = document.getElementById('inMenuFoto');
if(fileInput && fileInput.files && fileInput.files[0]){
try{
let dataUrl = await kompresFoto(fileInput.files[0]);
let imgEl = document.getElementById('inMenuGambar');
if(imgEl) imgEl.value = dataUrl;
}catch(e){ alert(e.message); return; }
}
}
await origTambah(k, btnEl);
if(k === 'menus'){
let f = document.getElementById('inMenuFoto');
if(f) f.value = '';
}
};
})();
(function(){
let origQr = qrItems;
qrItems = function(){
let items = origQr();
try{
if(!isKatalogAktif()) return items;
let base = baseUrl();
db.mejas.forEach(mj=>{
items.push({ judul: 'KATALOG - ' + mj.nama, sub: 'KATALOG • ' + mj.nama, url: base + 'menu.html?kode=' + encodeURIComponent(KODE) + '&meja=' + encodeURIComponent(mj.nama) + '&lock=1' });
});
}catch(e){}
return items;
};
})();
if(typeof document !== 'undefined' && document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', ()=>{ setTimeout(()=>{ syncJatahKatalog(); loadPengaturan(); }, 800); });
} else {
  setTimeout(()=>{ syncJatahKatalog(); loadPengaturan(); }, 800);
}
setTimeout(()=>{ syncJatahKatalog(); loadPengaturan(); }, 2000);
