// otp.js - FINAL - OTP + 2 KASUS (SUDAH DAFTAR / BELUM DAFTAR) + ANTI-409
(function(){
  var cfg = window.WARUNG_CONFIG || {};
  var ENDPOINT = cfg.APPWRITE_ENDPOINT;
  var PROJECT = cfg.APPWRITE_PROJECT;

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
    email = email.trim().toLowerCase();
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
  }

  async function verifikasiOTP(otp, namaWarung, isDaftar){
    var email = localStorage.getItem('km_otp_email');
    var userId = localStorage.getItem('km_otp_userid');
    // 1. Verifikasi OTP ke Appwrite Auth
    var res = await fetch(ENDPOINT + '/account/sessions/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': PROJECT },
      body: JSON.stringify({ userId: userId, secret: otp })
    });
    if(!res.ok) throw new Error('OTP salah / kedaluarsa');

    // 2. KASUS 1 - SUDAH DAFTAR: cek license lama by email
    var lama = null;
    try{
      lama = await window.cekLisensiByEmail(email);
    }catch(e){
      lama = null;
    }
    if(lama && lama.kode_warung){
      window.setKodeWarung(lama.kode_warung);
      localStorage.setItem('km_email', email);
      window.location.href = 'bos.html';
      return lama;
    }

    // 3. KASUS 2 - BELUM DAFTAR: buat baru
    if(isDaftar){
      var kode = buatKodeWarung();
      try{
        await window.buatLicense(email, namaWarung, kode);
      }catch(e){
        // Kalau gagal karena sudah ada (409 / Unique), cek lagi, pakai yang lama
        var msg = (e.message || '').toLowerCase();
        if(msg.indexOf('unique') !== -1 || msg.indexOf('409') !== -1 || msg.indexOf('violat') !== -1 || msg.indexOf('already') !== -1){
          var cekUlang = null;
          try{ cekUlang = await window.cekLisensiByEmail(email); }catch(_){}
          if(cekUlang && cekUlang.kode_warung){
            window.setKodeWarung(cekUlang.kode_warung);
            localStorage.setItem('km_email', email);
            window.location.href = 'bos.html';
            return cekUlang;
          }
        }
        throw e;
      }
      window.setKodeWarung(kode);
      localStorage.setItem('km_email', email);
      window.location.href = 'bos.html';
      return kode;
    }

    // 4. Masuk Lagi tapi memang belum pernah daftar
    throw new Error('Email belum terdaftar, silakan daftar dulu');
  }

  window.OTP = { kirimOTP: kirimOTP, verifikasiOTP: verifikasiOTP };
})();
