// otp.js - V32 - OTP + TRIAL 14 HARI + MASUK HP MANA PUN + LEMPAR KE BOS
(function(){
  var cfg = window.WARUNG_CONFIG || {};
  var ENDPOINT = cfg.APPWRITE_ENDPOINT;
  var PROJECT = cfg.APPWRITE_PROJECT;
  var DB_ID = cfg.DB_ID;
  var LICENSE_TABLE = cfg.COL.licenses;

  // KODE WARUNG ACAK - TIDAK URUT
  function buatKodeWarung(){
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var s = '';
    for(var i=0;i<4;i++) s += chars[Math.floor(Math.random()*chars.length)];
    var s2 = '';
    for(var i=0;i<4;i++) s2 += chars[Math.floor(Math.random()*chars.length)];
    return 'KM-' + s + '-' + s2;
  }

  function hitungSampai(){
    var d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  }

  // B - Email yang sama = userId yang sama, di HP mana pun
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

    // 2. Cek license lama by email - JANGAN BUAT BARU KALAU SUDAH ADA
    var lama = await window.cekLisensiByEmail(email);
    if(lama){
      window.setKodeWarung(lama.kode_warung);
      localStorage.setItem('km_email', email);
      window.location.href = 'bos.html';
      return lama;
    }

    // 3. Kalau daftar baru, buat license baru + trial 14 hari + kode acak
    if(isDaftar){
      var kode = buatKodeWarung();
      var sampai = hitungSampai();
      var create = await fetch(ENDPOINT + '/tablesdb/' + DB_ID + '/tables/' + LICENSE_TABLE + '/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': PROJECT },
        body: JSON.stringify({
          data: { kode_warung: kode, email_pembeli: email, nama_warung: namaWarung || 'WARUNG', aktif: true, sampai_tanggal: sampai }
        })
      });
      if(!create.ok) throw new Error('Gagal buat license');
      window.setKodeWarung(kode);
      localStorage.setItem('km_email', email);
      window.location.href = 'bos.html';
      return kode;
    }
    throw new Error('Email belum terdaftar, silakan daftar dulu');
  }

  window.OTP = { kirimOTP: kirimOTP, verifikasiOTP: verifikasiOTP };
})();
