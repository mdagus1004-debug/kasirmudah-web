// bayar-lisensi.js - Logika bersama pembayaran lisensi (perpanjang.html & tambahan.html)
function getBayarCfg(){
  return (typeof window !== 'undefined' && window.BAYAR_LISENSI_CONFIG) || {};
}
function formatPaketOrder(order){
  var cfg = getBayarCfg();
  if(typeof cfg.formatPaket === 'function') return cfg.formatPaket(order);
  return String((order && order.paket) || '-');
}
var _cachedOrders = [];
var STATUS_BAYAR_LIPAT_LIMIT = 5;
var _statusBayarExpanded = 5;
var _statusBayarQuery = '';
var _statusBayarLastLabel = '';

var TELEGRAM_ADMIN = 'kasirmudah';
var EMAIL_ADMIN = 'admin@kasirmudah.app';
var NAMA_PENERIMA_TNG = 'HAFIS MUHAMMAD';
var NAMA_PENERIMA_DANA = 'RAJA GABUS NUSANTARA';
var POLL_SCHEDULE_SEC = [5, 15, 35, 70, 120];
var POLL_MAX_SCHEDULED = 5;
var POLL_MAX_RESERVE = 1;
var POLL_RESERVE_COOLDOWN_MS = 30000;
var POLL_MAX_NET_FAILS = 3;
var BAYAR_FETCH_TIMEOUT_MS = 15000;
var MY_TIMEZONE = 'Asia/Kuala_Lumpur';
function TT(k, fb){ try{ if(typeof T==='function'){ var v=T(k); if(v!==k) return v; } }catch(e){} return fb||k; }
function esc(s){ return String(s === undefined || s === null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function bosAuthHeaders(kode){
  var h = { 'Content-Type': 'application/json' };
  try{
    var tok = window.kmGetShopToken ? window.kmGetShopToken(kode, 'bos') : localStorage.getItem('km_token_bos_' + String(kode || '').trim().toUpperCase());
    if(tok){
      h['Authorization'] = 'Bearer ' + tok;
      h['X-Shop-Token'] = tok;
    }
  }catch(_){}
  return h;
}
function pesanSesiBosHabis(){
  return TT('byr_wajib_login_bos', 'Sesi Pemilik diperlukan. Silakan masuk sebagai Bos melalui halaman Masuk terlebih dahulu.');
}
var activeOrder = null;
var uploadedProofDataUrl = '';
var _sendingProof = false;
var _currentQrFile = '';
var _currentQrDownloadName = '';
var _statusInFlight = false;
var _pollTimer = null;
var _pollTimerStartedAt = 0;
var _pollTimerDelayMs = 0;
var _pollPendingRemainingMs = 0;
var _pollFrozen = false;
var _pollScheduledStartMs = 0;
var _lastCheckMs = 0;
var _lastCheckLabel = '';
var _netFailCount = 0;
var _statusTidakPasti = false;
var _wasOfflineBayar = false;
var _prevOrderStatusMap = null;
var _trackedPendingKeys = {};
var HARGA_IDR_MAP = { 5: 15000, 10: 30000, 15: 45000, 25: 75000, 29: 87000, 59: 177000, 99: 297000, 290: 870000, 590: 1770000, 990: 2970000 }; // TABEL HARGA IDR LANGSUNG
var IDR_TIMEZONES = ['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Jayapura']; // PERBAIKAN IDR: timezone Indonesia
var NEGARA_LISENSI = ''; // PERBAIKAN 4F3: kosong sampai negara warung diketahui
var CURRENCY = ''; // PERBAIKAN 4F3: jangan tampilkan RM/Rp sebelum negara warung diketahui
var CURRENCY_LABEL = ''; // PERBAIKAN 4F3: label mata uang hanya diisi setelah negara diketahui

function parseNegaraLisensi(val){
  var s = String(val || '').trim();
  if(!s) return '';
  if(s.charAt(0) === '{'){
    try{
      var obj = JSON.parse(s);
      s = String((obj && (obj.negara || obj.kode)) || '').trim();
    }catch(_){ return ''; }
  }
  var up = s.toUpperCase();
  if(up === 'ID' || up === 'IDR' || up === 'RP') return 'ID';
  if(up === 'MY' || up === 'MYR' || up === 'RM') return 'MY';
  return '';
}

function setNegaraLisensi(neg){
  var norm = parseNegaraLisensi(neg);
  NEGARA_LISENSI = norm;
  if(norm === 'ID'){
    CURRENCY = 'IDR';
    CURRENCY_LABEL = 'Rp';
  } else if(norm === 'MY'){
    CURRENCY = 'MYR';
    CURRENCY_LABEL = 'RM';
  } else {
    CURRENCY = '';
    CURRENCY_LABEL = '';
  }
  return CURRENCY;
}

function hargaTampilan(hargaRm, mataUang){ // TABEL HARGA LANGSUNG sesuai mata uang
  var cur = String(mataUang || CURRENCY || '').toUpperCase();
  var rm = Number(hargaRm) || 0;
  if(cur === 'IDR'){
    var tbl = (typeof window !== 'undefined' && window.HARGA_IDR_BY_RM) ? window.HARGA_IDR_BY_RM : HARGA_IDR_MAP;
    return Object.prototype.hasOwnProperty.call(tbl, rm) ? Number(tbl[rm]) : 0;
  }
  return rm;
}

function formatHargaDisplay(hargaRm, mataUang, hargaKonversi){ // PERBAIKAN 4G: format harga lisensi lewat formatUang pusat
  var cur = String(mataUang || CURRENCY || '').toUpperCase(); // PERBAIKAN 4F3: netral bila negara belum diketahui
  if(cur !== 'IDR' && cur !== 'MYR') return '-'; // PERBAIKAN 4F3:
  var val = (hargaKonversi !== undefined && hargaKonversi !== null && !isNaN(Number(hargaKonversi))) // PERBAIKAN IDR:
    ? Number(hargaKonversi) // PERBAIKAN IDR:
    : hargaTampilan(hargaRm, cur); // PERBAIKAN IDR:
  if(typeof window !== 'undefined' && typeof window.formatUang === 'function'){
    return window.formatUang(val, cur, { admin: true });
  }
  if(cur === 'IDR') return 'Rp' + Math.round(val).toLocaleString('id-ID'); // PERBAIKAN 4G: tanpa spasi setelah Rp
  var minD = Number.isInteger(val) ? 0 : 2;
  return 'RM ' + val.toLocaleString('en-MY', { minimumFractionDigits: minD, maximumFractionDigits: 2 }); // PERBAIKAN 4G: bulat tanpa sen
} // PERBAIKAN IDR:

function setMataUangAktif(cur){ // PERBAIKAN IDR: set status mata uang aktif
  var up = String(cur || '').trim().toUpperCase();
  if(up === 'IDR' || up === 'RP'){
    setNegaraLisensi('ID');
  } else if(up === 'MYR' || up === 'RM'){
    setNegaraLisensi('MY');
  } else {
    setNegaraLisensi('');
  }
} // PERBAIKAN IDR:

function updateSemuaHargaTampilan(){ // PERBAIKAN IDR: perbarui semua label harga paket & input jumlah
  var rmEls = document.querySelectorAll('.harga-display[data-rm]');
  var els = [];
  for(var r = 0; r < rmEls.length; r++) els.push(rmEls[r]);
  var idrOnlyEls = document.querySelectorAll('.harga-display[data-idr]:not([data-rm])');
  for(var j = 0; j < idrOnlyEls.length; j++){
    if(els.indexOf(idrOnlyEls[j]) === -1) els.push(idrOnlyEls[j]);
  }
  for(var i = 0; i < els.length; i++){
    var hasRm = (typeof els[i].hasAttribute === 'function') ? els[i].hasAttribute('data-rm') : (els[i].getAttribute('data-rm') !== null);
    var rm = hasRm ? (Number(els[i].getAttribute('data-rm')) || 0) : 0;
    var hasIdr = (typeof els[i].hasAttribute === 'function') ? els[i].hasAttribute('data-idr') : true;
    var idrAttr = hasIdr ? els[i].getAttribute('data-idr') : null;
    var idrNum = (idrAttr !== null && idrAttr !== '' && !isNaN(Number(idrAttr))) ? Number(idrAttr) : NaN;
    if(CURRENCY === 'IDR' && isFinite(idrNum) && idrNum > 0 && idrNum !== rm){
      els[i].textContent = formatHargaDisplay(rm, 'IDR', idrNum);
    } else if(hasRm){
      els[i].textContent = CURRENCY ? formatHargaDisplay(rm, CURRENCY) : '-';
    } else {
      els[i].textContent = '-';
    }
  }
  var lblEl = document.getElementById('labelMataUangJumlah'); // PERBAIKAN IDR:
  if(lblEl){ // PERBAIKAN IDR:
    var formCur = (activeOrder && activeOrder.mata_uang) ? String(activeOrder.mata_uang).toUpperCase() : CURRENCY; // PERBAIKAN 4F3:
    var formCurLbl = formCur === 'IDR' ? 'Rp' : (formCur === 'MYR' ? 'RM' : ''); // PERBAIKAN 4F3:
    var baseLbl = TT('byr_jumlah_bayar', 'Jumlah yang Harus Dibayar');
    lblEl.textContent = formCurLbl ? (baseLbl + ' (' + formCurLbl + ')') : baseLbl; // PERBAIKAN 4F3:
  } // PERBAIKAN IDR:
  if(!CURRENCY && !activeOrder){
    var hintEl = document.getElementById('qrScanHint');
    if(hintEl) hintEl.textContent = '';
    var recEl = document.getElementById('qrRecipientName');
    if(recEl) recEl.textContent = '-';
    var stepRecEl = document.getElementById('qrStepRecipientName');
    if(stepRecEl) stepRecEl.textContent = '-';
    var qrImgEl = document.getElementById('qrPayImg');
    if(qrImgEl){ qrImgEl.src = ''; qrImgEl.alt = TT('byr_qr_alt', 'QR Pembayaran'); }
  }
  var noticeEl = document.getElementById('negaraLisensiNotice');
  if(noticeEl){
    noticeEl.style.display = CURRENCY ? 'none' : 'block';
  }
  if(typeof terapkanStatusKoneksiBayar === 'function') terapkanStatusKoneksiBayar();
} // PERBAIKAN IDR:

async function deteksiMataUangToko(){ // PERBAIKAN IDR: deteksi mata uang toko dari negara/timezone/server
  var kode = ambilKodeAktif(); // PERBAIKAN IDR:
  setNegaraLisensi(''); // PERBAIKAN 4F3: mulai dari netral sampai negara terdeteksi
  if(!kode) return ''; // PERBAIKAN 4F3: tanpa kode toko tetap netral
  try{
    if(typeof window !== 'undefined' && typeof window.negaraWarungAktif === 'function'){
      var negHelper = parseNegaraLisensi(window.negaraWarungAktif(kode));
      if(negHelper) setNegaraLisensi(negHelper);
    }
    if(!NEGARA_LISENSI){
      var negLocal = parseNegaraLisensi(localStorage.getItem('negara_' + kode));
      if(negLocal) setNegaraLisensi(negLocal);
    }
    if(!NEGARA_LISENSI){
      var tzLocal = localStorage.getItem('km_tz_' + kode) || ''; // PERBAIKAN IDR:
      if(tzLocal){ // PERBAIKAN IDR:
        setNegaraLisensi(IDR_TIMEZONES.indexOf(tzLocal) !== -1 ? 'ID' : 'MY'); // PERBAIKAN IDR:
      } // PERBAIKAN IDR:
    }
  }catch(_){} // PERBAIKAN IDR:
  if(isOfflineBayar()) return CURRENCY;
  try{ // PERBAIKAN IDR:
    var res = await fetchDenganBatasBayar('/api/payment/status', { // PERBAIKAN IDR:
      method: 'POST', // PERBAIKAN IDR:
      headers: bosAuthHeaders(kode), // PERBAIKAN IDR:
      body: JSON.stringify({ kode_warung: kode }) // PERBAIKAN IDR:
    }); // PERBAIKAN IDR:
    var d = await res.json().catch(function(){ return {}; }); // PERBAIKAN IDR:
    if(res.ok && d){ // PERBAIKAN 4F3: prioritaskan d.negara lalu d.mata_uang
      if(d.negara){
        setNegaraLisensi(d.negara);
      } else if(d.mata_uang){
        setMataUangAktif(d.mata_uang);
      }
    } // PERBAIKAN IDR:
  }catch(_){} // PERBAIKAN IDR:
  return CURRENCY; // PERBAIKAN IDR:
} // PERBAIKAN IDR:

async function onGantiKodeToko(){ // PERBAIKAN IDR: muat ulang mata uang & status saat kode diubah
  var cfg = getBayarCfg();
  var val = (document.getElementById('kodeInput').value || '').trim().toUpperCase();
  if(typeof cfg.onBeforeCodeReload === 'function') await cfg.onBeforeCodeReload(val);
  activeOrder = null;
  uploadedProofDataUrl = '';
  clearPollTimer();
  _prevOrderStatusMap = null;
  _trackedPendingKeys = {};
  _pollScheduledStartMs = 0;
  _netFailCount = 0;
  _lastCheckMs = 0;
  _lastCheckLabel = '';
  setPollNetMsg('', false);
  setProofMsg('', false);
  var box = document.getElementById('paymentProofBox');
  if(box) box.style.display = 'none';
  if(typeof cfg.onKodeChanged === 'function') await cfg.onKodeChanged(val);
  await deteksiMataUangToko(); // PERBAIKAN IDR:
  updateSemuaHargaTampilan(); // PERBAIKAN IDR:
  if(typeof cfg.afterHargaUpdated === 'function') cfg.afterHargaUpdated();
  muatStatusPembayaran({ autoOpenPending: true }); // PERBAIKAN IDR:
} // PERBAIKAN IDR:

function setMsg(txt, isErr){
  var el = document.getElementById('payMsg');
  if(!el) return;
  if(!txt){ el.className = 'pay-msg'; el.textContent = ''; return; }
  el.textContent = txt;
  el.className = 'pay-msg ' + (isErr ? 'err' : 'ok');
}
function setProofMsg(txt, isErr){
  var el = document.getElementById('proofMsg');
  if(!el) return;
  if(!txt){ el.className = 'pay-msg'; el.textContent = ''; return; }
  el.textContent = txt;
  el.className = 'pay-msg ' + (isErr ? 'err' : 'ok');
}
function setPollNetMsg(txt, isErr){
  var el = document.getElementById('pollNetMsg');
  if(!el) return;
  if(!txt){ el.className = 'pay-msg'; el.textContent = ''; return; }
  el.textContent = txt;
  el.className = 'pay-msg ' + (isErr ? 'err' : 'ok');
}
function isOfflineBayar(){
  return Boolean(typeof navigator !== 'undefined' && navigator.onLine === false);
}
function fetchDenganBatasBayar(url, options, timeoutMs){
  var ms = (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : BAYAR_FETCH_TIMEOUT_MS;
  var opts = Object.assign({}, options || {});
  var controller = (typeof AbortController === 'function') ? new AbortController() : null;
  var timedOut = false;
  var timer = null;
  if(controller){
    opts.signal = controller.signal;
    timer = setTimeout(function(){
      timedOut = true;
      try{ controller.abort(); }catch(_){}
    }, ms);
  }
  return Promise.resolve().then(function(){
    return fetch(url, opts);
  }).catch(function(err){
    var e = (err && typeof err === 'object') ? err : new Error(String(err || ''));
    if(timedOut || e.name === 'AbortError'){
      e.isTimeout = true;
    } else {
      e.isNetworkError = true;
    }
    throw e;
  }).finally(function(){
    if(timer) clearTimeout(timer);
  });
}
function setOfflineBanner(show){
  var el = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('offlinePayBanner') : null;
  if(!el) return;
  if(!show){
    el.className = 'pay-msg';
    el.textContent = '';
    return;
  }
  el.textContent = TT('byr_offline_banner', 'Tidak ada koneksi internet. Tombol pembayaran dinonaktifkan sementara — sambungkan ke internet untuk melanjutkan.');
  el.className = 'pay-msg err';
}
function terapkanStatusKoneksiBayar(){
  var offline = isOfflineBayar();
  setOfflineBanner(offline);
  var titleOffline = TT('byr_btn_offline_title', 'Dinonaktifkan sementara karena tidak ada koneksi internet');
  if(typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'){
    var planBtns = document.querySelectorAll('.plan-btn') || [];
    for(var i = 0; i < planBtns.length; i++){
      var pb = planBtns[i];
      if(!pb) continue;
      if(offline){
        if(!pb.disabled){
          if(typeof pb.setAttribute === 'function') pb.setAttribute('data-km-offline-disabled', '1');
          pb.disabled = true;
        }
        if(typeof pb.setAttribute === 'function') pb.setAttribute('title', titleOffline);
      } else {
        if(typeof pb.getAttribute === 'function' && pb.getAttribute('data-km-offline-disabled') === '1'){
          if(typeof pb.removeAttribute === 'function') pb.removeAttribute('data-km-offline-disabled');
          pb.disabled = false;
        }
        if(typeof pb.removeAttribute === 'function') pb.removeAttribute('title');
      }
    }
  }
  var btnKirim = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('btnKirimBukti') : null;
  if(btnKirim){
    if(offline){
      btnKirim.disabled = true;
      if(typeof btnKirim.setAttribute === 'function') btnKirim.setAttribute('title', titleOffline);
    } else {
      if(typeof btnKirim.removeAttribute === 'function') btnKirim.removeAttribute('title');
      btnKirim.disabled = !(!_sendingProof && Boolean(activeOrder && uploadedProofDataUrl));
    }
  }
  return offline;
}
function _boxPunyaPesananStatus(box){
  return Boolean(box && String(box.innerHTML || '').indexOf('status-item') !== -1);
}
function tanganiGagalBuatPesanan(err, resData, statusCode){
  if(!err){
    if(statusCode === 401){
      setMsg(pesanSesiBosHabis(), true);
      return;
    }
    var srvErr = (resData && (resData.error || resData.message)) || '';
    var safeMsg = TT('byr_gagal_buat_aman', 'Pesanan belum terbuat karena gagal terhubung ke server. Aman untuk dicoba lagi.');
    setMsg(srvErr ? (srvErr + ' — ' + safeMsg) : safeMsg, true);
    return;
  }
  _statusTidakPasti = true;
  var msgRagu = TT('byr_timeout_buat_ragu', 'Waktu koneksi habis saat membuat pesanan. Pesanan mungkin sudah terbuat — jangan bayar ulang dulu. Tekan Cek Status untuk memastikan.');
  setMsg(msgRagu, true);
  setPollNetMsg(msgRagu, true);
  var box = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('statusListBox') : null;
  if(box && !_boxPunyaPesananStatus(box)){
    box.textContent = TT('byr_status_menunggu_cek_ulang', 'Menunggu konfirmasi status pembayaran. Jangan bayar ulang. Sambungkan ke internet lalu tekan Muat Ulang atau Cek Status.');
  }
}
if(typeof window !== 'undefined' && typeof window.addEventListener === 'function'){
  window.addEventListener('offline', function(){
    _wasOfflineBayar = true;
    terapkanStatusKoneksiBayar();
  });
  window.addEventListener('online', function(){
    var prevOffline = _wasOfflineBayar;
    _wasOfflineBayar = false;
    terapkanStatusKoneksiBayar();
    if(prevOffline && !_statusTidakPasti){
      setMsg(TT('byr_online_kembali', 'Koneksi internet kembali. Halaman siap dilanjutkan.'), false);
    }
    if(!CURRENCY && ambilKodeAktif()){
      deteksiMataUangToko().then(function(){
        updateSemuaHargaTampilan();
        var cfg = getBayarCfg();
        if(typeof cfg.afterHargaUpdated === 'function') cfg.afterHargaUpdated();
      }).catch(function(){});
    }
    if((_statusTidakPasti || prevOffline) && ambilKodeAktif()){
      muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
    }
  });
}
function _tzAktifLisensi(){
  return NEGARA_LISENSI === 'ID' ? 'Asia/Jakarta' : MY_TIMEZONE;
}
function formatJamMY(dateObj){
  try{
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: _tzAktifLisensi(),
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    }).formatToParts(dateObj || new Date());
    var map = {};
    for(var i = 0; i < parts.length; i++) map[parts[i].type] = parts[i].value;
    var hh = map.hour === '24' ? '00' : (map.hour || '00');
    return hh + ':' + (map.minute || '00') + ':' + (map.second || '00');
  }catch(_){
    var d = dateObj || new Date();
    return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0') + ':' + String(d.getSeconds()).padStart(2,'0');
  }
}
function formatWaktuMY(isoStr){
  if(!isoStr) return '-';
  var s = String(isoStr).trim();
  if(!s) return '-';
  var dt = new Date(s);
  if(isNaN(dt.getTime())) return s.slice(0, 16).replace('T', ' ');
  try{
    var tz = _tzAktifLisensi();
    var tzLbl = tz === 'Asia/Jakarta' ? 'WIB' : 'MYT';
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(dt);
    var map = {};
    for(var i = 0; i < parts.length; i++) map[parts[i].type] = parts[i].value;
    var hh = map.hour === '24' ? '00' : (map.hour || '00');
    return (map.year || '') + '-' + (map.month || '') + '-' + (map.day || '') + ' ' + hh + ':' + (map.minute || '00') + ' ' + tzLbl;
  }catch(_){
    return s.slice(0, 16).replace('T', ' ');
  }
}
function orderBudgetKey(o){
  return 'km_poll_budget_' + String((o && (o.nomor_pesanan || o.id || o.$id)) || '').trim();
}
function readPollBudget(o){
  var key = orderBudgetKey(o);
  try{
    var raw = sessionStorage.getItem(key);
    if(raw){
      var p = JSON.parse(raw);
      return {
        scheduledUsed: Math.max(0, Number(p.scheduledUsed) || 0),
        reserveUsed: Math.max(0, Number(p.reserveUsed) || 0)
      };
    }
  }catch(_){}
  return { scheduledUsed: 0, reserveUsed: 0 };
}
function writePollBudget(o, b){
  var key = orderBudgetKey(o);
  try{
    sessionStorage.setItem(key, JSON.stringify({
      scheduledUsed: Math.min(POLL_MAX_SCHEDULED, Math.max(0, Number(b.scheduledUsed) || 0)),
      reserveUsed: Math.min(POLL_MAX_RESERVE, Math.max(0, Number(b.reserveUsed) || 0))
    }));
  }catch(_){}
}
function buildAdminContactHtml(nomorPesanan, paket, jumlahStr){
  var nom = String(nomorPesanan || '').trim() || '-';
  var pkt = String(paket || '').trim() || '-';
  var jml = String(jumlahStr || '').trim() || '-';
  var subj = TT('byr_subj_bantuan', 'Bantuan Pembayaran') + ' ' + nom;
  var bodyTxt = TT('byr_body_nomor', 'Nomor Pesanan:') + ' ' + nom + '\n' + TT('byr_body_paket', 'Paket:') + ' ' + pkt + '\n' + TT('byr_body_jumlah', 'Jumlah:') + ' ' + jml + '\n';
  var mailtoHref = 'mailto:' + EMAIL_ADMIN + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(bodyTxt);
  var tgHref = 'https://t.me/' + TELEGRAM_ADMIN;
  return '<div class="contact-box">' +
    '<div class="contact-actions">' +
      '<a class="contact-btn tg" href="' + esc(tgHref) + '" target="_blank" rel="noopener noreferrer">' + esc(TT('byr_hubungi_tg', 'Hubungi Admin (Telegram)')) + '</a>' +
      '<a class="contact-btn" href="' + esc(mailtoHref) + '">' + esc(TT('byr_email_admin', 'Email Admin')) + '</a>' +
    '</div>' +
    '<div class="contact-email-row">' +
      '<span>Email:</span> <code>' + esc(EMAIL_ADMIN) + '</code>' +
      '<button type="button" class="contact-btn" style="padding:3px 8px;font-size:11.5px" onclick="salinEmailAdmin()">' + esc(TT('salin', 'Salin')) + '</button>' +
    '</div>' +
  '</div>';
}
function salinEmailAdmin(){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(EMAIL_ADMIN).then(function(){ setMsg(TT('byr_email_disalin', 'Email admin disalin:') + ' ' + EMAIL_ADMIN, false); });
  } else {
    var ta = document.createElement('textarea');
    ta.value = EMAIL_ADMIN;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    setMsg(TT('byr_email_disalin', 'Email admin disalin:') + ' ' + EMAIL_ADMIN, false);
  }
}
function clearPollTimer(){
  if(_pollTimer){
    clearTimeout(_pollTimer);
    _pollTimer = null;
  }
  _pollTimerStartedAt = 0;
  _pollTimerDelayMs = 0;
}
function getActiveAutoPollOrders(){
  var out = [];
  for(var i = 0; i < _cachedOrders.length; i++){
    var o = _cachedOrders[i];
    if(!o || o.status !== 'Menunggu Verifikasi') continue;
    var b = readPollBudget(o);
    if(b.scheduledUsed < POLL_MAX_SCHEDULED) out.push(o);
  }
  return out;
}
function getReserveEligibleOrders(){
  var out = [];
  for(var i = 0; i < _cachedOrders.length; i++){
    var o = _cachedOrders[i];
    if(!o || o.status !== 'Menunggu Verifikasi') continue;
    var b = readPollBudget(o);
    if(b.reserveUsed < POLL_MAX_RESERVE) out.push(o);
  }
  return out;
}
function scheduleNextAutoPoll(overrideDelayMs){
  clearPollTimer();
  if(_netFailCount >= POLL_MAX_NET_FAILS) return;
  var targets = getActiveAutoPollOrders();
  if(!targets.length) return;
  if(document.hidden){
    _pollFrozen = true;
    if(typeof overrideDelayMs === 'number' && overrideDelayMs > 0){
      _pollPendingRemainingMs = overrideDelayMs;
    }
    return;
  }
  _pollFrozen = false;
  var delayMs;
  if(typeof overrideDelayMs === 'number' && overrideDelayMs > 0){
    delayMs = overrideDelayMs;
  } else {
    var minStep = POLL_MAX_SCHEDULED;
    for(var i = 0; i < targets.length; i++){
      var b = readPollBudget(targets[i]);
      if(b.scheduledUsed < minStep) minStep = b.scheduledUsed;
    }
    if(minStep >= POLL_MAX_SCHEDULED) return;
    if(!_pollScheduledStartMs) _pollScheduledStartMs = Date.now();
    var targetOffsetMs = POLL_SCHEDULE_SEC[minStep] * 1000;
    var elapsedMs = Date.now() - _pollScheduledStartMs;
    delayMs = Math.max(1000, targetOffsetMs - elapsedMs);
  }
  _pollPendingRemainingMs = delayMs;
  _pollTimerStartedAt = Date.now();
  _pollTimerDelayMs = delayMs;
  _pollTimer = setTimeout(function(){
    _pollTimer = null;
    _pollTimerStartedAt = 0;
    _pollTimerDelayMs = 0;
    _pollPendingRemainingMs = 0;
    if(document.hidden){
      _pollFrozen = true;
      return;
    }
    muatStatusPembayaran({ autoOpenPending: false, pollKind: 'scheduled' });
  }, delayMs);
}
if(typeof document !== 'undefined' && typeof document.addEventListener === 'function'){
  document.addEventListener('visibilitychange', function(){
    if(document.hidden){
      if(_pollTimer){
        var spent = Date.now() - _pollTimerStartedAt;
        _pollPendingRemainingMs = Math.max(1000, _pollTimerDelayMs - spent);
        clearPollTimer();
        _pollFrozen = true;
      }
      return;
    }
    if(_netFailCount >= POLL_MAX_NET_FAILS) return;
    var reserveTargets = getReserveEligibleOrders();
    var now = Date.now();
    if(reserveTargets.length && !_statusInFlight && _lastCheckMs > 0 && (now - _lastCheckMs) >= POLL_RESERVE_COOLDOWN_MS){
      clearPollTimer();
      _pollFrozen = false;
      _pollPendingRemainingMs = 0;
      muatStatusPembayaran({ autoOpenPending: false, pollKind: 'reserve' });
      return;
    }
    if(_pollFrozen){
      _pollFrozen = false;
      scheduleNextAutoPoll(_pollPendingRemainingMs > 0 ? _pollPendingRemainingMs : undefined);
    }
  });
}

function ambilKodeAktif(){
  var k = window.getKodeWarung();
  if(!k){
    k = (document.getElementById('kodeInput').value || '').trim().toUpperCase();
    if(k && window.setKodeWarung) window.setKodeWarung(k);
  }
  return k;
}

function kompresBukti(file){
  return new Promise(function(resolve, reject){
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function(){
      var w = img.width, h = img.height, maxW = 900;
      if(w > maxW){ h = Math.round(h * maxW / w); w = maxW; }
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      var q = 0.82, out = '';
      for(var i = 0; i < 6; i++){
        out = canvas.toDataURL('image/jpeg', q);
        if(out.length < 180000) break;
        q -= 0.12;
      }
      resolve(out);
    };
    img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error(TT('byr_gambar_gagal_baca', 'File gambar tidak bisa dibaca'))); };
    img.src = url;
  });
}

function tanggalLokalHariIni(){
  var d = new Date();
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function terapkanQrPembayaran(mataUang){
  var cur = String(mataUang || CURRENCY || '').toUpperCase();
  var img = document.getElementById('qrPayImg');
  var hint = document.getElementById('qrScanHint');
  var rec = document.getElementById('qrRecipientName');
  var stepRec = document.getElementById('qrStepRecipientName');
  if(cur !== 'IDR' && cur !== 'MYR'){
    _currentQrFile = '';
    _currentQrDownloadName = '';
    if(img){ img.src = ''; img.alt = TT('byr_qr_alt', 'QR Pembayaran'); }
    if(hint) hint.textContent = '';
    if(rec) rec.textContent = '-';
    if(stepRec) stepRec.textContent = '-';
    return;
  }
  var isIdr = cur === 'IDR';
  var qrSrc = isIdr ? 'dana.png' : 'tng.png';
  var qrAlt = isIdr ? TT('byr_qr_alt', 'QR Pembayaran') + ' DANA' : TT('byr_qr_alt', 'QR Pembayaran') + " Touch 'n Go";
  var namaPenerima = isIdr ? NAMA_PENERIMA_DANA : NAMA_PENERIMA_TNG;
  var scanHint = isIdr
    ? TT('byr_qr_hint_dana', 'Buka DANA atau aplikasi bank, scan QR ini. Kalau pakai HP yang sama, simpan QR dulu lalu scan dari galeri.')
    : TT('byr_qr_hint_tng', "Buka Touch 'n Go atau aplikasi bank, scan QR ini. Kalau pakai HP yang sama, simpan QR dulu lalu scan dari galeri.");
  _currentQrFile = qrSrc;
  _currentQrDownloadName = isIdr ? 'QR-DANA-KasirMudah.png' : 'QR-TouchNGo-KasirMudah.png';
  if(img){ img.src = qrSrc; img.alt = qrAlt; }
  if(hint) hint.textContent = scanHint;
  if(rec) rec.textContent = namaPenerima;
  if(stepRec) stepRec.textContent = namaPenerima;
}

async function simpanQr(){
  if(!_currentQrFile){ return; }
  var fname = _currentQrDownloadName || _currentQrFile;
  try{
    var res = await fetch(_currentQrFile);
    if(!res.ok) throw new Error(TT('byr_qr_belum_tersedia', 'File QR belum tersedia'));
    var blob = await res.blob();
    var objUrl = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = objUrl;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(objUrl); }, 1000);
  }catch(_){
    var aFallback = document.createElement('a');
    aFallback.href = _currentQrFile;
    aFallback.download = fname;
    document.body.appendChild(aFallback);
    aFallback.click();
    document.body.removeChild(aFallback);
  }
}

function bukaFormBukti(order, opts){
  activeOrder = order;
  uploadedProofDataUrl = '';
  var ordCur = (order && order.mata_uang) ? String(order.mata_uang).toUpperCase() : CURRENCY; // PERBAIKAN IDR: mata uang pesanan
  var ordJumlahTampil = (order && order.harga_paket_tampilan !== undefined && order.harga_paket_tampilan !== null) // PERBAIKAN IDR:
    ? Number(order.harga_paket_tampilan) // PERBAIKAN IDR:
    : hargaTampilan(order.harga_paket, ordCur); // PERBAIKAN IDR:
  var nominalTxt = formatHargaDisplay(order.harga_paket, ordCur, ordJumlahTampil);
  var exactEl = document.getElementById('payExactAmount');
  if(exactEl) exactEl.textContent = nominalTxt;
  terapkanQrPembayaran(ordCur);
  document.getElementById('ordNomor').value = order.nomor_pesanan || '';
  document.getElementById('ordPaket').value = formatPaketOrder(order);
  document.getElementById('ordJumlah').value = ordJumlahTampil || ''; // PERBAIKAN IDR: tampilkan jumlah sesuai mata uang
  var lblEl = document.getElementById('labelMataUangJumlah'); // PERBAIKAN IDR:
  if(lblEl) lblEl.textContent = TT('byr_jumlah_bayar', 'Jumlah yang Harus Dibayar') + ' (' + (ordCur === 'IDR' ? 'Rp' : 'RM') + ')'; // PERBAIKAN IDR: update label jumlah
  document.getElementById('ordTanggal').value = tanggalLokalHariIni();
  var fEl = document.getElementById('ordBuktiFile');
  if(fEl) fEl.value = '';
  var prev = document.getElementById('ordBuktiPreview');
  if(prev){ prev.src = ''; prev.style.display = 'none'; }
  var btn = document.getElementById('btnKirimBukti');
  btn.disabled = true;
  btn.textContent = TT('byr_kirim_bukti_btn', 'Kirim Bukti Bayar');
  setProofMsg('', false);
  var box = document.getElementById('paymentProofBox');
  box.style.display = 'block';
  terapkanStatusKoneksiBayar();
  if(!opts || !opts.noScroll){
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function salinNomor(){
  var val = document.getElementById('ordNomor').value;
  if(!val) return;
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(val).then(function(){ setMsg(TT('byr_nomor_disalin', 'Nomor pesanan disalin:') + ' ' + val, false); });
  } else {
    document.getElementById('ordNomor').select();
    document.execCommand('copy');
    setMsg(TT('byr_nomor_disalin', 'Nomor pesanan disalin:') + ' ' + val, false);
  }
}

async function pilihBukti(input){
  var file = input && input.files && input.files[0];
  var btn = document.getElementById('btnKirimBukti');
  var prev = document.getElementById('ordBuktiPreview');
  uploadedProofDataUrl = '';
  btn.disabled = true;
  setProofMsg('', false);
  if(!file){
    if(prev){ prev.src = ''; prev.style.display = 'none'; }
    return;
  }
  try{
    uploadedProofDataUrl = await kompresBukti(file);
    if(prev){ prev.src = uploadedProofDataUrl; prev.style.display = 'block'; }
    btn.disabled = !(_sendingProof ? true : Boolean(activeOrder && uploadedProofDataUrl));
    terapkanStatusKoneksiBayar();
    setMsg('', false);
  }catch(e){
    var errTxt = e.message || TT('byr_gagal_proses_bukti', 'Gagal memproses gambar bukti');
    setMsg(errTxt, true);
    setProofMsg(errTxt, true);
  }
}

function cariPesananMenungguBayaran(){
  for(var i = 0; i < _cachedOrders.length; i++){
    if(_cachedOrders[i] && _cachedOrders[i].status === 'Menunggu Bayaran') return _cachedOrders[i];
  }
  return null;
}

async function kirimBuktiBayar(){
  if(_sendingProof) return;
  if(isOfflineBayar()){
    var offMsg = TT('byr_offline_aksi', 'Tidak ada koneksi internet. Belum dikirim, aman dicoba lagi setelah online.');
    setMsg(offMsg, true);
    setProofMsg(offMsg, true);
    terapkanStatusKoneksiBayar();
    return;
  }
  var kode = ambilKodeAktif();
  if(!activeOrder || !kode){
    var cfgMiss = getBayarCfg();
    var mPak = TT(cfgMiss.missingOrderErrKey || 'byr_pilih_paket_dulu', cfgMiss.missingOrderErrFb || 'Pilih paket terlebih dahulu.');
    setMsg(mPak, true);
    setProofMsg(mPak, true);
    return;
  }
  if(!uploadedProofDataUrl){
    var noImgMsg = TT('byr_wajib_upload_bukti', 'Upload foto bukti struk transfer wajib dilakukan sebelum mengirim.');
    setMsg(noImgMsg, true);
    setProofMsg(noImgMsg, true);
    return;
  }
  var submittedKey = String(activeOrder.nomor_pesanan || activeOrder.id || activeOrder.$id || '').trim();
  var btn = document.getElementById('btnKirimBukti');
  _sendingProof = true;
  btn.disabled = true;
  btn.textContent = TT('byr_mengirim', 'Mengirim...');
  setProofMsg('', false);
  try{
    var res = await fetchDenganBatasBayar('/api/payment/submit-proof', {
      method: 'POST',
      headers: bosAuthHeaders(kode),
      body: JSON.stringify({
        type: getBayarCfg().orderType || 'perpanjang',
        reqId: activeOrder.id || activeOrder.$id,
        kode_warung: kode,
        jumlah_dibayar: Number(document.getElementById('ordJumlah').value),
        tanggal_bayar: document.getElementById('ordTanggal').value,
        bukti_bayar: uploadedProofDataUrl
      })
    });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || !data.ok){
      var failMsg = res.status === 401 ? pesanSesiBosHabis() : (data.error || TT('byr_gagal_kirim_bukti', 'Gagal mengirim bukti bayar'));
      setMsg(failMsg, true);
      setProofMsg(failMsg, true);
      btn.disabled = !(activeOrder && uploadedProofDataUrl);
      btn.textContent = TT('byr_kirim_bukti_btn', 'Kirim Bukti Bayar');
      return;
    }
    if(submittedKey){
      _trackedPendingKeys[submittedKey] = true;
      if(_prevOrderStatusMap) _prevOrderStatusMap[submittedKey] = 'Menunggu Verifikasi';
    }
    _pollScheduledStartMs = Date.now();
    _netFailCount = 0;
    _statusTidakPasti = false;
    setPollNetMsg('', false);
    document.getElementById('paymentProofBox').style.display = 'none';
    activeOrder = null;
    uploadedProofDataUrl = '';
    btn.disabled = true;
    btn.textContent = TT('byr_kirim_bukti_btn', 'Kirim Bukti Bayar');
    setProofMsg('', false);
    if(data.ai_limit_reached || (data.row && data.row.ai_limit_reached)){
      setMsg(data.pesan_bos || TT('byr_ai_batas_3x', 'Sudah 3x coba AI, foto diteruskan ke admin untuk cek manual, silakan tunggu. Kamu masih bisa upload foto yang lebih jelas.'), false);
    } else if(data.ai_antri_status === 'menunggu_giliran' && data.pesan_bos){
      setMsg(data.pesan_bos, false);
    } else {
      setMsg(TT('byr_bukti_diterima', 'Bukti diterima dan sedang diperiksa. Biasanya aktif dalam 1 menit. Halaman ini memperbarui sendiri.'), false);
    }
    muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
  }catch(e){
    _statusTidakPasti = true;
    var uncertainMsg = TT('byr_status_tidak_pasti_bukti', 'Status pengiriman bukti belum terkonfirmasi karena koneksi terputus atau lambat. Jangan transfer atau kirim ulang dulu — tekan Muat Ulang / Cek Status untuk memastikan.');
    setMsg(uncertainMsg, true);
    setProofMsg(uncertainMsg, true);
    setPollNetMsg(uncertainMsg, true);
    btn.disabled = !(activeOrder && uploadedProofDataUrl) || isOfflineBayar();
    btn.textContent = TT('byr_kirim_bukti_btn', 'Kirim Bukti Bayar');
  } finally {
    _sendingProof = false;
    terapkanStatusKoneksiBayar();
  }
}

function labelStatusBayar(status){
  if(status === 'Menunggu Verifikasi') return TT('byr_status_menunggu_verifikasi', 'Menunggu Verifikasi');
  if(status === 'Aktif') return TT('byr_status_aktif', 'Aktif');
  if(status === 'Ditolak') return TT('byr_status_ditolak', 'Ditolak');
  if(status === 'Dibatalkan') return TT('byr_status_dibatalkan', 'Dibatalkan');
  return TT('byr_status_menunggu_bayaran', 'Menunggu Bayaran');
}
function badgeClass(status){
  if(status === 'Menunggu Verifikasi') return 'st-verify';
  if(status === 'Aktif') return 'st-active';
  if(status === 'Ditolak' || status === 'Dibatalkan') return 'st-reject';
  return 'st-waitpay';
}

var _pendingCancelOrderId = '';
var _cancellingOrderId = '';

function mintaKonfirmasiBatal(id){
  _pendingCancelOrderId = String(id || '');
  muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
}
function batalKonfirmasiBatal(){
  _pendingCancelOrderId = '';
  muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
}
async function konfirmasiBatalkanPesanan(id){
  var cleanId = String(id || '').trim();
  if(!cleanId || _cancellingOrderId) return;
  if(isOfflineBayar()){
    setMsg(TT('byr_offline_aksi', 'Tidak ada koneksi internet. Belum dikirim, aman dicoba lagi setelah online.'), true);
    return;
  }
  var kode = ambilKodeAktif();
  if(!kode) return;
  _cancellingOrderId = cleanId;
  try{
    var res = await fetchDenganBatasBayar('/api/payment/cancel', {
      method: 'POST',
      headers: bosAuthHeaders(kode),
      body: JSON.stringify({
        type: getBayarCfg().orderType || 'perpanjang',
        reqId: cleanId,
        kode_warung: kode,
      })
    });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || !data.ok){
      setMsg(res.status === 401 ? pesanSesiBosHabis() : (data.error || TT('byr_batal_gagal', 'Gagal membatalkan pesanan.')), true);
      return;
    }
    _pendingCancelOrderId = '';
    if(activeOrder && String(activeOrder.id || activeOrder.$id || '') === cleanId){
      activeOrder = null;
      uploadedProofDataUrl = '';
      var boxProof = document.getElementById('paymentProofBox');
      if(boxProof) boxProof.style.display = 'none';
    }
    setMsg(TT('byr_batal_ok', 'Pesanan dibatalkan. Anda bisa pilih paket baru.'), false);
    muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
  }catch(e){
    setMsg(TT('byr_batal_gagal', 'Gagal membatalkan pesanan.'), true);
  }finally{
    _cancellingOrderId = '';
  }
}

function lanjutUploadById(id){
  var found = _cachedOrders.find(function(o){ return (o.id || o.$id) === id; });
  if(found && found.type === (getBayarCfg().orderType || 'perpanjang')) bukaFormBukti(found);
}

function onMuatUlangManual(){
  _netFailCount = 0;
  setPollNetMsg('', false);
  clearPollTimer();
  muatStatusPembayaran({ autoOpenPending: false, pollKind: 'manual' });
}

function renderStatusAdminContact(orders){
  var el = document.getElementById('statusAdminContact');
  if(!el) return;
  var refOrd = null;
  if(orders && orders.length){
    for(var i = 0; i < orders.length; i++){
      if(orders[i].status === 'Menunggu Verifikasi' || orders[i].status === 'Ditolak'){ refOrd = orders[i]; break; }
    }
    if(!refOrd) refOrd = orders[0];
  }
  var nom = refOrd ? (refOrd.nomor_pesanan || refOrd.id || refOrd.$id || '-') : TT('byr_umum', 'Umum');
  var pkt = refOrd ? formatPaketOrder(refOrd) : '-';
  var jml = refOrd ? formatHargaDisplay(refOrd.harga_paket, refOrd.mata_uang || '', refOrd.harga_paket_tampilan) : '-';
  el.innerHTML = buildAdminContactHtml(nom, pkt, jml);
}

async function muatStatusPembayaran(opts){
  var autoOpen = !opts || opts.autoOpenPending !== false;
  var pollKind = (opts && opts.pollKind) || 'manual';
  var box = document.getElementById('statusListBox');
  var kode = ambilKodeAktif();
  if(!kode){
    if(box) box.textContent = TT('byr_masukkan_kode_status', 'Masukkan Kode Toko untuk melihat status pembayaran.');
    renderStatusAdminContact([]);
    return;
  }
  if(isOfflineBayar()){
    if(pollKind === 'manual'){
      var offWaitTxt = TT('byr_status_menunggu_cek_ulang', 'Menunggu konfirmasi status pembayaran. Jangan bayar ulang. Sambungkan ke internet lalu tekan Muat Ulang atau Cek Status.');
      setPollNetMsg(offWaitTxt, true);
      if(box && !_boxPunyaPesananStatus(box)) box.textContent = offWaitTxt;
    }
    terapkanStatusKoneksiBayar();
    return;
  }
  if(_statusInFlight) return;
  _statusInFlight = true;
  var scheduledTargets = [];
  var reserveTargets = [];
  if(pollKind === 'scheduled') scheduledTargets = getActiveAutoPollOrders();
  if(pollKind === 'reserve') reserveTargets = getReserveEligibleOrders();
  try{
    var res = await fetchDenganBatasBayar('/api/payment/status', {
      method: 'POST',
      headers: bosAuthHeaders(kode),
      body: JSON.stringify({ kode_warung: kode })
    });
    var data = await res.json().catch(function(){ return {}; });
    if(!res.ok || !data.ok){
      if(res.status === 401){
        clearPollTimer();
        var msg401 = pesanSesiBosHabis();
        if(box) box.innerHTML = esc(msg401) + ' <a href="masuk.html" style="color:#ffd166;font-weight:700;text-decoration:underline;">' + esc(TT('masuk', 'Masuk')) + '</a>';
        setMsg(msg401, true);
        return;
      }
      if(pollKind === 'scheduled' || pollKind === 'reserve'){
        _netFailCount++;
        if(_netFailCount >= POLL_MAX_NET_FAILS){
          clearPollTimer();
          setPollNetMsg(TT('byr_sambungan_bermasalah', 'Koneksi bermasalah. Tekan Muat Ulang untuk cek lagi.'), true);
          return;
        }
        scheduleNextAutoPoll();
        return;
      }
      box.textContent = data.error || TT('byr_gagal_muat_status', 'Gagal memuat status pembayaran.');
      return;
    }
    _netFailCount = 0;
    _statusTidakPasti = false;
    setPollNetMsg('', false);
    _lastCheckMs = Date.now();
    _lastCheckLabel = formatJamMY(new Date(_lastCheckMs));
    if(pollKind === 'scheduled'){
      for(var si = 0; si < scheduledTargets.length; si++){
        var sb = readPollBudget(scheduledTargets[si]);
        sb.scheduledUsed += 1;
        writePollBudget(scheduledTargets[si], sb);
      }
    } else if(pollKind === 'reserve'){
      for(var ri = 0; ri < reserveTargets.length; ri++){
        var rb = readPollBudget(reserveTargets[ri]);
        rb.reserveUsed += 1;
        writePollBudget(reserveTargets[ri], rb);
      }
    }
    if(data.negara){ // PERBAIKAN 4F3: sinkronkan negara & mata uang dari server
      setNegaraLisensi(data.negara);
      updateSemuaHargaTampilan();
    } else if(data.mata_uang){ // PERBAIKAN IDR: perbarui tampilan harga bila server mengembalikan mata_uang
      setMataUangAktif(data.mata_uang); // PERBAIKAN IDR:
      updateSemuaHargaTampilan(); // PERBAIKAN IDR:
    } // PERBAIKAN IDR:
    var cfgSt = getBayarCfg();
    var orders = (data.orders || []).filter(function(o){ return o.type === (cfgSt.orderType || 'perpanjang'); });
    var isFirstLoad = (_prevOrderStatusMap === null);
    var nextMap = {};
    var changedToActive = null;
    var changedToReject = null;
    for(var oi = 0; oi < orders.length; oi++){
      var ordItem = orders[oi];
      var ordKey = String(ordItem.nomor_pesanan || ordItem.id || ordItem.$id || '').trim();
      nextMap[ordKey] = ordItem.status;
      if(!isFirstLoad){
        var prevSt = _prevOrderStatusMap[ordKey];
        if((prevSt === 'Menunggu Verifikasi' || _trackedPendingKeys[ordKey]) && ordItem.status !== prevSt){
          if(ordItem.status === 'Aktif'){
            changedToActive = ordItem;
            delete _trackedPendingKeys[ordKey];
          } else if(ordItem.status === 'Ditolak'){
            changedToReject = ordItem;
            delete _trackedPendingKeys[ordKey];
          }
        }
      } else if(ordItem.status === 'Menunggu Verifikasi'){
        _trackedPendingKeys[ordKey] = true;
      }
    }
    _prevOrderStatusMap = nextMap;
    _cachedOrders = orders;
    if(changedToActive){
      var expDate = (data.lisensi && data.lisensi.sampai_tanggal) ? String(data.lisensi.sampai_tanggal) : '';
      var expDateTxt = (expDate && window.formatTanggalManusia) ? window.formatTanggalManusia(expDate) : expDate;
      var activeTxt = TT(cfgSt.activeMsgKeyA || 'byr_aktif_msg_a', cfgSt.activeMsgFbA || 'Pembayaran') + ' ' + (changedToActive.nomor_pesanan || '-') + ' ' + TT('byr_aktif_msg_b', 'sudah Aktif!');
      if(expDateTxt) activeTxt += ' ' + TT(cfgSt.activeMasaKey || 'byr_aktif_masa_aktif', cfgSt.activeMasaFb || 'Masa aktif sampai') + ' ' + expDateTxt + '.';
      setMsg(activeTxt, false);
    } else if(changedToReject){
      setMsg(TT(cfgSt.rejectMsgKeyA || 'byr_ditolak_msg_a', cfgSt.rejectMsgFbA || 'Bukti pembayaran') + ' ' + (changedToReject.nomor_pesanan || '-') + ' ' + TT('byr_ditolak_msg_b', 'ditolak:') + ' ' + (changedToReject.alasan_tolak || '-') + '.', true);
    }
    if(!orders.length){
      clearPollTimer();
      _statusBayarLastLabel = _lastCheckLabel;
      renderStatusBayarListBox([]);
      renderStatusAdminContact([]);
      return;
    }
    var hasActiveWait = false;
    for(var ai = 0; ai < orders.length; ai++){
      var ao = orders[ai];
      var abdg = readPollBudget(ao);
      if(ao.status === 'Menunggu Verifikasi' && abdg.scheduledUsed < POLL_MAX_SCHEDULED) hasActiveWait = true;
    }
    _statusBayarLastLabel = _lastCheckLabel;
    renderStatusBayarListBox(orders);
    renderStatusAdminContact(orders);
    if(autoOpen && !activeOrder){
      var pending = cariPesananMenungguBayaran();
      if(pending){
        bukaFormBukti(pending, { noScroll: true });
        var pCur = pending.mata_uang || CURRENCY;
        var pNom = formatHargaDisplay(pending.harga_paket, pCur, pending.harga_paket_tampilan);
        setMsg(TT('byr_pending_ada_a', 'Anda masih punya pesanan Menunggu Bayaran (') + (pending.nomor_pesanan || '-') + ', ' + pNom + TT('byr_pending_ada_b', '). Selesaikan pembayaran dan upload bukti di bawah — jangan transfer dua kali.'), false);
      }
    }
    if(hasActiveWait){
      if(!_pollScheduledStartMs) _pollScheduledStartMs = Date.now();
      scheduleNextAutoPoll();
    } else {
      clearPollTimer();
      _pollScheduledStartMs = 0;
    }
  }catch(e){
    if(pollKind === 'scheduled' || pollKind === 'reserve'){
      _netFailCount++;
      if(_netFailCount >= POLL_MAX_NET_FAILS){
        clearPollTimer();
        setPollNetMsg(TT('byr_sambungan_bermasalah', 'Koneksi bermasalah. Tekan Muat Ulang untuk cek lagi.'), true);
        return;
      }
      scheduleNextAutoPoll();
      return;
    }
    var waitTxt = TT('byr_status_menunggu_cek_ulang', 'Menunggu konfirmasi status pembayaran. Jangan bayar ulang. Sambungkan ke internet lalu tekan Muat Ulang atau Cek Status.');
    setPollNetMsg(waitTxt, true);
    if(box && !_boxPunyaPesananStatus(box)){
      box.textContent = waitTxt;
    }
  } finally {
    _statusInFlight = false;
  }
}

function teksCariStatusBayarOrder(o){
  var oid = (o && (o.id || o.$id)) || '';
  var oNomor = (o && o.nomor_pesanan) || oid;
  var oCur = (o && o.mata_uang) || CURRENCY || '';
  var oPaket = formatPaketOrder(o);
  var oHargaStr = formatHargaDisplay(o && o.harga_paket, oCur, o && o.harga_paket_tampilan);
  return [
    oNomor,
    oPaket,
    oHargaStr,
    o && o.status,
    labelStatusBayar(o && o.status),
    o && o.alasan_tolak,
    formatWaktuMY(o && o.diajukan_pada),
    o && o.diproses_pada ? formatWaktuMY(o.diproses_pada) : '',
  ].map(function(v){ return String(v || ''); }).join(' ').toLowerCase();
}

function renderStatusBayarListBox(ordersInput){
  var box = document.getElementById('statusListBox');
  if(!box) return;
  var cfgSt = getBayarCfg();
  var barEl = document.getElementById('barCariStatusBayar');
  var aksiEl = document.getElementById('aksiLipatStatusBayar');
  var metaEl = document.getElementById('metaStatusBayar');
  var btnEl = document.getElementById('btnToggleStatusBayar');
  var closeBtnEl = document.getElementById('btnTutupStatusBayar');
  var lipat = KMRiwayatLipat;
  var all = Array.isArray(ordersInput) ? ordersInput : _cachedOrders;
  if(!Array.isArray(all)) all = [];
  var total = all.length;
  var st = lipat.hitung(total, 0, _statusBayarExpanded, TT);
  if(!total){
    box.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT(cfgSt.emptyOrderMsgKey || 'prp_belum_ada_pesanan', cfgSt.emptyOrderMsgFb || 'Belum ada pesanan perpanjangan.')) + '</div>';
    lipat.terapkanKontrol({ barEl: barEl, aksiEl: aksiEl, metaEl: metaEl, btnEl: btnEl, closeBtnEl: closeBtnEl }, st);
    return;
  }
  var q = String(_statusBayarQuery || '').trim().toLowerCase();
  var filtered = q ? all.filter(function(o){ return teksCariStatusBayarOrder(o).indexOf(q) !== -1; }) : all;
  var filteredTotal = filtered.length;
  st = lipat.hitung(total, filteredTotal, _statusBayarExpanded, TT);
  if(!filteredTotal){
    box.innerHTML = '<div class="riwayat-lipat-kosong muted">' + esc(TT('riwayat_byr_cari_kosong', 'Tidak ada pesanan yang cocok')) + '</div>';
    lipat.terapkanKontrol({ barEl: barEl, aksiEl: aksiEl, metaEl: metaEl, btnEl: btnEl, closeBtnEl: closeBtnEl }, st);
    return;
  }
  var tampil = filtered.slice(0, st.limit);
  var checkLbl = _statusBayarLastLabel || _lastCheckLabel;
  box.innerHTML = tampil.map(function(o){
    var oid = o.id || o.$id;
    var oNomor = o.nomor_pesanan || oid;
    var oCur = o.mata_uang || CURRENCY || '';
    var oPaket = formatPaketOrder(o);
    var oHargaStr = formatHargaDisplay(o.harga_paket, oCur, o.harga_paket_tampilan);
    var waitHtml = '';
    if(o.status === 'Menunggu Verifikasi'){
      var isAiLimit = Boolean(o.ai_limit_reached || o.ai_antri_status === 'manual_batas_ai');
      var isAiQueue = (o.ai_antri_status === 'menunggu_giliran' || o.ai_antri_status === 'diproses');
      var waitMsgTxt = isAiLimit
        ? (o.ai_pesan_bos || TT('byr_ai_batas_3x', 'Sudah 3x coba AI, foto diteruskan ke admin untuk cek manual, silakan tunggu. Kamu masih bisa upload foto yang lebih jelas.'))
        : (isAiQueue
            ? (o.ai_pesan_bos || TT('byr_ai_antri', 'Sedang diproses, silakan tunggu'))
            : TT('byr_wait_auto', 'Bukti sedang diperiksa. Biasanya aktif dalam 1 menit. Halaman ini memperbarui sendiri.'));
      waitHtml = '<div class="wait-note">' +
        esc(waitMsgTxt) +
        '</div>' +
        (checkLbl ? '<div class="last-checked">' + esc(TT('byr_terakhir_dicek', 'Terakhir dicek')) + ' ' + esc(checkLbl) + '</div>' : '') +
        '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="btn-ghost" onclick="lanjutUploadById(\'' + esc(oid) + '\')" style="padding:6px 10px;font-size:12px">' + esc(TT('byr_upload_ulang_btn', 'Ganti / Upload Ulang Bukti')) + '</button>' +
        '</div>';
    }
    var rejectHtml = '';
    if(o.status === 'Ditolak'){
      var rejPrefix = o.dibatalkan_dari_otomatis
        ? TT('byr_revoked_note_a', 'Aktivasi otomatis dibatalkan admin:')
        : TT('byr_reject_note_a', 'Bukti ditolak:');
      var rejSuffix = o.dibatalkan_dari_otomatis
        ? TT('byr_revoked_note_b', '. Jika Anda merasa sudah transfer, JANGAN transfer lagi. Hubungi admin lewat Telegram atau email di bawah dan sebut nomor pesanan ini.')
        : TT('byr_reject_note_b', '. Jika uang sudah terkirim, JANGAN transfer lagi. Hubungi admin lewat Telegram atau email di bawah dan sebut nomor pesanan ini.');
      rejectHtml = '<div class="reject-reason">' + esc(rejPrefix) + ' ' + esc(o.alasan_tolak || '-') + esc(rejSuffix) + '</div>' +
        buildAdminContactHtml(oNomor, oPaket, oHargaStr);
    }
    var waitPayActions = '';
    if(o.status === 'Menunggu Bayaran'){
      if(_pendingCancelOrderId === String(oid)){
        waitPayActions = '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
          '<span style="font-size:12px;color:var(--muted)">' + esc(TT('byr_batal_konf', 'Batalkan pesanan yang belum dibayar ini?')) + '</span>' +
          '<button type="button" class="btn-danger" onclick="konfirmasiBatalkanPesanan(\'' + esc(oid) + '\')" style="padding:6px 10px;font-size:12px">' + esc(TT('byr_batal_ya_btn', 'Ya, Batalkan')) + '</button>' +
          '<button type="button" class="btn-ghost" onclick="batalKonfirmasiBatal()" style="padding:6px 10px;font-size:12px">' + esc(TT('byr_batal_tidak_btn', 'Tidak')) + '</button>' +
        '</div>';
      } else {
        waitPayActions = '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
          '<button type="button" class="btn-ghost" onclick="lanjutUploadById(\'' + esc(oid) + '\')" style="padding:6px 10px;font-size:12px">' + esc(TT('byr_lanjut_upload_btn', 'Lanjutkan Pembayaran & Upload Bukti')) + '</button>' +
          '<button type="button" class="btn-danger" onclick="mintaKonfirmasiBatal(\'' + esc(oid) + '\')" style="padding:6px 10px;font-size:12px">' + esc(TT('byr_batal_btn', 'Batalkan Pesanan')) + '</button>' +
        '</div>';
      }
    }
    return '<div class="status-item riwayat-lipat-item">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<b style="font-family:var(--font-mono)">' + esc(oNomor) + '</b>' +
        '<span class="st-badge ' + badgeClass(o.status) + '">' + esc(labelStatusBayar(o.status)) + '</span>' +
      '</div>' +
      waitHtml +
      '<div style="margin-top:4px;color:var(--ink)">' + esc(oPaket) + ' &bull; <b>' + esc(oHargaStr) + '</b></div>' +
      '<div style="margin-top:2px;font-size:11.5px;color:var(--muted)">' + esc(TT('byr_diajukan', 'Diajukan:')) + ' ' + esc(formatWaktuMY(o.diajukan_pada)) +
        (o.diproses_pada ? ' &bull; ' + esc(TT('byr_diproses', 'Diproses:')) + ' ' + esc(formatWaktuMY(o.diproses_pada)) : '') +
      '</div>' +
      waitPayActions +
      rejectHtml +
    '</div>';
  }).join('');
  lipat.terapkanKontrol({ barEl: barEl, aksiEl: aksiEl, metaEl: metaEl, btnEl: btnEl, closeBtnEl: closeBtnEl }, st);
}

function cariStatusBayarLisensi(val){
  var next = String(val || '');
  if(next.trim().toLowerCase() !== String(_statusBayarQuery || '').trim().toLowerCase()){
    _statusBayarExpanded = KMRiwayatLipat.tutup();
  }
  _statusBayarQuery = next;
  renderStatusBayarListBox(_cachedOrders);
}

function toggleLipatStatusBayarLisensi(){
  _statusBayarExpanded = KMRiwayatLipat.lanjut(_statusBayarExpanded);
  renderStatusBayarListBox(_cachedOrders);
}

function tutupLipatStatusBayarLisensi(){
  _statusBayarExpanded = KMRiwayatLipat.tutup();
  renderStatusBayarListBox(_cachedOrders);
}
