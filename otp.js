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
      var data = await res.json();
      if(!res.ok) throw new Error(data.message || 'Gagal kirim OTP');
      localStorage.setItem('km_otp_userid', data.userId || userId);
      localStorage.setItem('km_otp_email', email);
      return data;
    }finally{
      _otpSending = false;
    }
  }

  async function verifikasiOTP(otp, namaWarung, isDaftar, pinBos, peranTujuan){
    if(_verifying) throw new Error('Sedang memverifikasi...');
    otp = (otp || '').trim();
    if(!otp) throw new Error('Isi kode OTP dulu');
    var email = localStorage.getItem('km_otp_email');
    var userId = localStorage.getItem('km_otp_userid');
    if(!email || !userId) throw new Error('Kirim OTP ke email terlebih dahulu');

    _verifying = true;
    try{
      var res = await fetch(ENDPOINT + '/account/sessions/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': PROJECT },
        body: JSON.stringify({ userId: userId, secret: otp })
      });
      if(!res.ok) throw new Error('OTP salah / kedaluarsa');

      var tujuanMap = { bos:'bos.html', kasir:'kasir.html', pelayan:'pelayan.html', dapur:'dapur.html' };
      var targetUrl = tujuanMap[peranTujuan] || 'bos.html';

      // KASUS 1 - SUDAH DAFTAR: cek license lama by email (jangan buat warung ke-2!)
      var lama = await window.cekLisensiByEmail(email);
      if(lama && lama.kode_warung){
        var peranOk = peranTujuan || 'bos';
        window.setKodeWarung(lama.kode_warung);
        localStorage.setItem('km_email', email);
        localStorage.setItem('peran_dipilih', peranOk);
        localStorage.setItem('km_sesi_' + peranOk + '_' + lama.kode_warung, '1');
        return { warung: lama, sudahAda: true, targetUrl: targetUrl };
      }

      // KASUS 2 - BELUM DAFTAR: buat baru + PIN BOS
      if(isDaftar){
        if(!/^\d{4}$/.test(pinBos || '')) throw new Error('PIN BOS wajib 4 angka!');
        var kode = buatKodeWarung();
        var created = null;
        try{
          created = await window.buatLicense(email, namaWarung, kode, pinBos);
        }catch(e){
          var msg = (e.message || '').toLowerCase();
          if(msg.indexOf('unique') !== -1 || msg.indexOf('409') !== -1 || msg.indexOf('violat') !== -1 || msg.indexOf('already') !== -1){
            var cekUlang = await window.cekLisensiByEmail(email);
            if(cekUlang && cekUlang.kode_warung){
              window.setKodeWarung(cekUlang.kode_warung);
              localStorage.setItem('km_email', email);
              return { warung: cekUlang, sudahAda: true, targetUrl: targetUrl };
            }
          }
          throw e;
        }
        var kodeFinal = (created && created.kode_warung) ? created.kode_warung : kode;
        window.setKodeWarung(kodeFinal);
        localStorage.setItem('km_email', email);
        localStorage.setItem('peran_dipilih', 'bos');
        localStorage.setItem('km_sesi_bos_' + kodeFinal, '1');
        return { warung: created || { kode_warung: kodeFinal }, sudahAda: false, targetUrl: 'bos.html' };
      }

      throw new Error('Email belum terdaftar, silakan daftar dulu');
    }finally{
      _verifying = false;
    }
  }

  window.OTP = { kirimOTP: kirimOTP, verifikasiOTP: verifikasiOTP };
})();
