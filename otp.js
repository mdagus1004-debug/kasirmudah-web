// otp.js - FINAL - OTP + PIN BOS di Appwrite (anti double submit & respect role routing)
(function(){
  var cfg = window.WARUNG_CONFIG || {};
  var ENDPOINT = cfg.APPWRITE_ENDPOINT;
  var PROJECT = cfg.APPWRITE_PROJECT;
  var _otpSending = false;
  var _verifying = false;

  function buatKodeWarung(){
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var s = '';
    for(var i=0;i<4;i++) s += chars[Math.floor(Math.random()*chars.length)];
    var s2 = '';
    for(var i=0;i<4;i++) s2 += chars[Math.floor(Math.random()*chars.length)];
    return 'KM-' + s + '-' + s2;
  }

  function userIdDariEmail(email){
    var bersih = email.toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,30);
    return 'km_' + bersih;
  }

  async function kirimOTP(email){
    email = (email || '').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Format email tidak valid');
    if(_otpSending) throw new Error('Sedang mengirim OTP, tunggu sebentar...');
    _otpSending = true;
    try{
      var userId = userIdDariEmail(email);
      var res = await fetch(ENDPOINT + '/account/tokens/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': PROJECT },
        body: JSON.stringify({ userId: userId, email: email })
      });
      var data = await res.json().catch(function(){ return {}; });
      if(!res.ok) throw new Error(data.message || ('Gagal kirim OTP (HTTP ' + res.status + ')'));
      localStorage.setItem('km_otp_tokenid', data.$id || data.id || '');
      localStorage.setItem('km_otp_email', email);
      return data;
    }finally{
      _otpSending = false;
    }
  }

  async function buatSesiOTP(otp){
    otp = (otp || '').trim();
    if(!otp) throw new Error('Isi kode OTP dulu');
    var email = localStorage.getItem('km_otp_email');
    var tokenId = localStorage.getItem('km_otp_tokenid');
    if(!email || !tokenId) throw new Error('Kirim OTP ke email terlebih dahulu');

    var res = await fetch(ENDPOINT + '/account/sessions/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': PROJECT },
      body: JSON.stringify({ tokenId: tokenId, secret: otp })
    });
    var sessionData = await res.json().catch(function(){ return {}; });
    if(!res.ok){
      throw new Error(sessionData.message || ('Gagal verifikasi OTP (HTTP ' + res.status + ')'));
    }
    var fallbackCookies = (res.headers && res.headers.get && res.headers.get('x-fallback-cookies')) || '';
    return {
      userId: sessionData.userId || '',
      sessionId: sessionData.$id || sessionData.id || '',
      secret: sessionData.secret || '',
      fallbackCookies: fallbackCookies,
      email: email
    };
  }

  async function verifikasiOTP(otp, namaWarung, isDaftar, pinBos, peranTujuan){
    if(_verifying) throw new Error('Sedang memverifikasi...');
    otp = (otp || '').trim();
    if(!otp) throw new Error('Isi kode OTP dulu');

    _verifying = true;
    try{
      var otpSession = await buatSesiOTP(otp);
      var email = otpSession.email;

      var tujuanMap = { bos:'bos.html', kasir:'kasir.html', pelayan:'pelayan.html', dapur:'dapur.html' };

      if(isDaftar && !/^\d{4}$/.test(pinBos || '')){
        var cekLama = await window.cekLisensiByEmail(email);
        if(!cekLama || !cekLama.kode_warung) throw new Error('PIN BOS wajib 4 angka!');
      }

      var kodeBaru = isDaftar ? buatKodeWarung() : '';
      var result = await window.kmApiPost('/api/license/create-by-otp', {
        otpSession: otpSession,
        email: email,
        namaWarung: namaWarung,
        kodeBaru: kodeBaru,
        pinBos: pinBos,
        isDaftar: !!isDaftar,
        peranTujuan: peranTujuan || 'bos'
      }, { noAuth: true, noClearOn401: true });

      var warung = result.warung || {};
      var kodeFinal = warung.kode_warung || kodeBaru;
      var peranOk = result.peran || (result.sudahAda ? (peranTujuan || 'bos') : 'bos');
      if(kodeFinal){
        window.setKodeWarung(kodeFinal);
        if(result.token && window.kmSetShopToken) window.kmSetShopToken(kodeFinal, peranOk, result.token);
        try{ localStorage.setItem('km_cache_lisensi_' + kodeFinal, JSON.stringify(warung)); }catch(_){}
        localStorage.setItem('km_email', email);
        localStorage.setItem('peran_dipilih', peranOk);
        localStorage.setItem('km_sesi_' + peranOk + '_' + kodeFinal, '1');
        if(peranOk === 'bos') localStorage.setItem('bos_pin_ok_' + kodeFinal, '1');
      }
      var targetUrl = tujuanMap[peranOk] || 'bos.html';
      return { warung: warung, sudahAda: !!result.sudahAda, targetUrl: targetUrl, token: result.token || '' };
    }finally{
      _verifying = false;
    }
  }

  window.OTP = { kirimOTP: kirimOTP, buatSesiOTP: buatSesiOTP, verifikasiOTP: verifikasiOTP };
})();
