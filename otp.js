// otp.js - Worker + Resend Email OTP (Zero Appwrite Auth)
(function(){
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

  async function kirimOTP(email){
    email = (email || '').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Format email tidak valid');
    if(_otpSending) throw new Error('Sedang mengirim OTP, tunggu sebentar...');
    _otpSending = true;
    try{
      var data = await window.kmApiPost('/api/otp/send', { email: email }, { noAuth: true, noClearOn401: true });
      localStorage.setItem('km_otp_email', email);
      return data;
    }finally{
      _otpSending = false;
    }
  }

  async function buatSesiOTP(otp, emailOverride){
    otp = (otp || '').trim();
    if(!otp) throw new Error('Isi kode OTP dulu');
    if(!/^\d{6}$/.test(otp)) throw new Error('Kode OTP harus 6 angka');
    var email = String(emailOverride || localStorage.getItem('km_otp_email') || localStorage.getItem('km_email') || '').trim().toLowerCase();
    if(!email) throw new Error('Kirim OTP ke email terlebih dahulu');

    var res = await window.kmApiPost('/api/otp/verify', { email: email, otp: otp }, { noAuth: true, noClearOn401: true });
    return {
      email: res.email || email,
      otpToken: res.otpToken || ''
    };
  }

  async function verifikasiOTP(otp, namaWarung, isDaftar, pinBos, peranTujuan, negara){
    if(_verifying) throw new Error('Sedang memverifikasi...');
    var roleReq = String(peranTujuan || 'bos').trim().toLowerCase();
    if(roleReq !== 'bos') throw new Error('OTP hanya untuk pemilik (bos). Staf wajib masuk dengan PIN.');
    otp = (otp || '').trim();
    if(!otp) throw new Error('Isi kode OTP dulu');

    _verifying = true;
    try{
      var otpSession = await buatSesiOTP(otp);
      var email = otpSession.email;

      if(isDaftar && !/^\d{6}$/.test(pinBos || '')){
        var cekLama = await window.cekLisensiByEmail(email);
        if(!cekLama || !cekLama.kode_warung){
          var _langOtpPin = 'ms';
          try{ _langOtpPin = String((typeof localStorage !== 'undefined' && localStorage.getItem('bahasa_hp')) || 'ms').trim().toLowerCase(); }catch(_){}
          var _msgOtpPin = _langOtpPin.indexOf('id') === 0
            ? 'PIN Bos harus 6 angka. Contoh: 123456.'
            : (_langOtpPin.indexOf('en') === 0
              ? 'Bos PIN must be 6 digits. Example: 123456.'
              : 'PIN Bos mesti 6 digit. Contoh: 123456.');
          throw new Error(_msgOtpPin);
        }
      }

      var kodeBaru = isDaftar ? buatKodeWarung() : '';
      var payload = {
        otpSession: otpSession,
        email: email,
        namaWarung: namaWarung,
        kodeBaru: kodeBaru,
        pinBos: pinBos,
        isDaftar: !!isDaftar,
        peranTujuan: 'bos'
      };
      if(isDaftar){
        payload.negara = String(negara || '').trim().toUpperCase();
      }
      var result = await window.kmApiPost('/api/license/create-by-otp', payload, { noAuth: true, noClearOn401: true });

      if(result && result.pilihKedai && Array.isArray(result.kedais)){
        return { pilihKedai: true, kedais: result.kedais, otpSession: otpSession, email: email };
      }

      var warung = result.warung || {};
      var kodeFinal = warung.kode_warung || kodeBaru;
      var peranOk = 'bos';
      if(kodeFinal){
        window.setKodeWarung(kodeFinal);
        if(result.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(kodeFinal, result.settings);
        if(result.token && window.kmSetShopToken) window.kmSetShopToken(kodeFinal, peranOk, result.token);
        if(window.simpanCacheLisensi){
          window.simpanCacheLisensi(kodeFinal, warung);
        }else{
          try{ localStorage.setItem('km_cache_lisensi_' + kodeFinal, JSON.stringify({ lis: warung, cachedAt: Date.now() })); }catch(_){}
        }
        localStorage.setItem('km_email', email);
        localStorage.setItem('peran_dipilih', peranOk);
        localStorage.setItem('km_sesi_bos_' + kodeFinal, '1');
        localStorage.setItem('bos_pin_ok_' + kodeFinal, '1');
      }
      return { warung: warung, sudahAda: !!result.sudahAda, billingOnly: !!result.billingOnly, targetUrl: result.billingOnly ? 'perpanjang.html' : 'bos.html', token: result.token || '' };
    }finally{
      _verifying = false;
    }
  }

  async function pilihKedaiOTP(otpSession, kodePilih){
    if(_verifying) throw new Error('Sedang memverifikasi...');
    var email = String((otpSession && otpSession.email) || '').trim().toLowerCase();
    var kode = String(kodePilih || '').trim().toUpperCase();
    if(!email || !kode) throw new Error('Data pilihan kedai tidak lengkap.');
    _verifying = true;
    try{
      var result = await window.kmApiPost('/api/license/create-by-otp', {
        otpSession: otpSession,
        email: email,
        kodePilih: kode,
        peranTujuan: 'bos'
      }, { noAuth: true, noClearOn401: true });
      var warung = result.warung || {};
      var kodeFinal = warung.kode_warung || kode;
      window.setKodeWarung(kodeFinal);
      if(result.settings && window.terapkanCoreSettingsLokal) window.terapkanCoreSettingsLokal(kodeFinal, result.settings);
      if(result.token && window.kmSetShopToken) window.kmSetShopToken(kodeFinal, 'bos', result.token);
      if(window.simpanCacheLisensi){
        window.simpanCacheLisensi(kodeFinal, warung);
      }else{
        try{ localStorage.setItem('km_cache_lisensi_' + kodeFinal, JSON.stringify({ lis: warung, cachedAt: Date.now() })); }catch(_){}
      }
      localStorage.setItem('km_email', email);
      localStorage.setItem('peran_dipilih', 'bos');
      localStorage.setItem('km_sesi_bos_' + kodeFinal, '1');
      localStorage.setItem('bos_pin_ok_' + kodeFinal, '1');
      return { warung: warung, sudahAda: true, billingOnly: !!result.billingOnly, targetUrl: result.billingOnly ? 'perpanjang.html' : 'bos.html', token: result.token || '' };
    }finally{
      _verifying = false;
    }
  }

  window.OTP = { kirimOTP: kirimOTP, buatSesiOTP: buatSesiOTP, verifikasiOTP: verifikasiOTP, pilihKedaiOTP: pilihKedaiOTP };
})();
