// bahasa.js - WarungKu V11.1
// Bahasa = ikut HP, cuma 3: ms, id, en
// Mata uang = ikut warung, pilihan RM / Rp / Tulis Sendiri, pakem
// Semua tulisan mesti ikut KAMUS ini

(function(){
  // ---------- BAHASA HP - CUMA 3 ----------
  var DAFTAR_BAHASA = ['ms','id','en'];
  function getBahasa(){
    try{
      var b = localStorage.getItem('bahasa_hp') || 'ms';
      if(DAFTAR_BAHASA.indexOf(b) === -1) return 'ms';
      return b;
    }catch(e){ return 'ms'; }
  }
  function setBahasa(b){
    if(DAFTAR_BAHASA.indexOf(b) === -1) return;
    try{ localStorage.setItem('bahasa_hp', b); }catch(e){}
    try{ location.reload(); }catch(e){}
  }
  window.getBahasa = getBahasa;
  window.setBahasa = setBahasa;

  // ---------- MATA UANG WARUNG ----------
  // Pilihan cepat: RM (ada sen) / Rp (tidak ada sen)
  // Pilihan lain: BOS tulis sendiri
  function getKodeWarungUntukMataUang(){
    try{
      if(window.getKodeWarung) return window.getKodeWarung() || '';
      return localStorage.getItem('km_kode_warung') || localStorage.getItem('kode_warung') || '';
    }catch(e){ return ''; }
  }
  function getMataUangSimbol(){
    try{
      var kode = getKodeWarungUntukMataUang();
      var s = '';
      if(kode) s = localStorage.getItem('mata_uang_simbol_' + kode) || '';
      if(!s) s = localStorage.getItem('mata_uang_simbol') || '';
      if(!s) s = localStorage.getItem('mata_uang_warung') || '';
      if(s === 'MYR') s = 'RM';
      if(s === 'IDR') s = 'Rp';
      if(s === 'SGD') s = 'S$';
      if(s === 'BND') s = 'B$';
      if(s === 'THB') s = '฿';
      if(s === 'VND') s = '₫';
      if(s === 'PHP') s = '₱';
      if(s === 'MMK') s = 'K';
      if(s === 'KHR') s = '៛';
      if(s === 'LAK') s = '₭';
      return s || 'RM';
    }catch(e){ return 'RM'; }
  }
  function getMataUangSen(){
    try{
      var kode = getKodeWarungUntukMataUang();
      var v = '';
      if(kode) v = localStorage.getItem('mata_uang_sen_' + kode) || '';
      if(!v) v = localStorage.getItem('mata_uang_sen') || '';
      if(v === '0' || v === '2') return v;
      var s = getMataUangSimbol();
      if(s === 'Rp' || s === '₫' || s === '₭' || s === '៛' || s === 'K') return '0';
      return '2';
    }catch(e){ return '2'; }
  }
  function setMataUangSendiri(simbol, sen){
    simbol = (simbol || '').trim();
    if(!simbol) return false;
    if(sen !== '0' && sen !== '2') sen = '2';
    try{
      var kode = getKodeWarungUntukMataUang();
      if(kode){
        localStorage.setItem('mata_uang_simbol_' + kode, simbol);
        localStorage.setItem('mata_uang_sen_' + kode, sen);
      }
      localStorage.setItem('mata_uang_simbol', simbol);
      localStorage.setItem('mata_uang_sen', sen);
      localStorage.setItem('mata_uang_warung', simbol);
      return true;
    }catch(e){ return false; }
  }
  function pilihMataUangCepat(simbol, sen){
    if(simbol === 'RM') sen = '2';
    if(simbol === 'Rp') sen = '0';
    return setMataUangSendiri(simbol, sen);
  }
  function getMataUang(){ return getMataUangSimbol(); }
  function setMataUang(v){ return setMataUangSendiri(v, getMataUangSen()); }
  window.getMataUangSimbol = getMataUangSimbol;
  window.getMataUangSen = getMataUangSen;
  window.setMataUangSendiri = setMataUangSendiri;
  window.pilihMataUangCepat = pilihMataUangCepat;
  window.getMataUang = getMataUang;
  window.setMataUang = setMataUang;
  window.DAFTAR_MATA_UANG = [
    {kode:'RM', nama:'Malaysia - Ringgit (RM)', sen:'2'},
    {kode:'Rp', nama:'Indonesia - Rupiah (Rp)', sen:'0'},
    {kode:'S$', nama:'Singapura - Dollar (S$)', sen:'2'},
    {kode:'B$', nama:'Brunei - Dollar (B$)', sen:'2'}
  ];

  // ---------- KAMUS - CUMA 3 BAHASA ----------
  var KAMUS = {
    ms: {
      app_nama:'WarungKu', masuk:'Masuk', keluar:'Keluar', batal:'Batal', hapus:'Padam', edit:'Ubah', tambah:'Tambah', simpan:'Simpan', cari:'Cari', tampilkan:'Papar', refresh:'Segar Semula', print:'Cetak', salin:'Salin', kirim:'Hantar', tutup:'Tutup', lanjut:'Teruskan', kembali:'Kembali', pilih:'Pilih', belum_pilih:'Belum pilih', belum_ada:'Belum ada', loading:'Memuatkan...', offline:'LUAR TALIAN', gagal:'Gagal', berhasil:'Berjaya', menghubungkan:'Menghubungkan...',
      bos:'BOS', kasir:'Juruwang', pelayan:'Pelayan', dapur:'Dapur', semua_peran:'Semua Peranan',
      masuk_bos:'Masuk BOS', masuk_kasir:'Masuk Juruwang', masuk_pelayan:'Masuk Pelayan', masuk_dapur:'Masuk Dapur',
      pilih_pelayan:'Pilih Pelayan', pilih_kasir:'Pilih Juruwang', pilih_meja:'Pilih Meja', pilih_peran:'Pilih Peranan', kamu_sebagai:'Kamu sebagai',
      kode_warung:'Kod Kedai', pin_4_angka:'PIN 4 angka', pin_salah:'PIN salah!', pin_baru:'PIN Baharu 4 angka', ganti_pin:'Tukar PIN', ganti_pin_bos:'Tukar PIN BOS',
      dashboard:'Papan Pemuka', rakit:'Bina', pengaturan:'Tetapan / QR', log:'Log', log_aktivitas:'Log Aktiviti', tanggal:'Tarikh', hari_ini:'Hari Ini', dari:'Dari', sampai:'Hingga', rentang:'Rentang', sehari_sebelumnya:'Sehari Sebelumnya', bulan_ini:'Bulan Ini', bulan_lalu:'Bulan Lalu', belum_selesai:'Belum Selesai',
      omset_dipilih:'Jualan Dipilih', modal:'Modal', untung_kotor:'Untung Kasar', untung_bersih:'Untung Bersih', biaya:'Kos', gaji:'Gaji', sewa:'Sewa', listrik_gas:'Elektrik + Gas', lainnya:'Lainnya', simpan_biaya:'Simpan Kos', target_harian:'Sasaran Harian', kas_awal:'Wang Tunai Awal', simpan_kas:'Simpan Kas', cara_bayar:'Cara Bayar', tunai:'Tunai', qris:'QRIS', transfer:'Pindahan',
      menu:'Menu', meja:'Meja', staf:'Kakitangan', nama_menu:'Nama Menu', harga_jual:'Harga Jual', nama_meja:'Nama Meja', nama_staf:'Nama Kakitangan',
      sst:'SST (Caj Perkhidmatan)', stok:'Stok', stok_habis:'HABIS', stok_mau_habis:'HAMPIR HABIS', tambah_stok:'+Stok',
      uang_bayar:'Wang Bayar', uang_kurang:'Wang tidak cukup!', kembalian:'Baki', lunas:'Lunas', lunaskan:'Lunaskan', struk:'Resit', diskon_menu:'Diskaun Menu', subtotal:'Subjumlah', total:'Jumlah', bayar:'Bayar', terima_kasih:'Terima kasih! Datang lagi ya!',
      keranjang:'Bakul', keranjang_kosong:'Bakul kosong', kirim_order:'Hantar Pesanan', order_terkirim:'Pesanan dihantar ke Dapur & Juruwang.', masak_selesai:'Masak Selesai',
      keluar_paksa:'Keluar Paksa', dikeluarkan_bos:'Anda dikeluarkan oleh BOS. Sila hubungi BOS.', lisensi_tidak_aktif:'Lesen Tidak Aktif',
      bahasa:'Bahasa', pilih_bahasa:'Pilih Bahasa', mata_uang:'Mata Wang', warung_di:'Kedai ini di',
      grafik_7_hari:'Grafik 7 Hari', jam_ramai:'Jam Ramai', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Menu Tidak Laku', staf_rajin:'Staf Rajin', order_terbaru:'Order Terbaru', laporan:'Laporan', arsip:'Arsip', cek_otomatis:'Cek Otomatis', cetak_qr:'Cetak QR', print_semua_qr:'Print Semua QR', rata_per_order:'Rata / Order', total_porsi:'Total Porsi',
      daftar_baru:'Daftar Baru', masuk_lagi:'Masuk Lagi', email_gmail:'Email Gmail', nama_warung:'Nama Restoran / Warung', email_dulu:'Email yang dulu daftar', kirim_otp:'Hantar OTP ke Email', kode_otp:'Kod OTP 6 angka', verifikasi_masuk:'Sahkan & Masuk', trial_14:'Percubaan 14 hari percuma.', trial_habis_perpanjang:'Percubaan tamat? Perpanjang', isi_email:'Isi email dulu', otp_dikirim:'OTP dihantar ke ',
      masa_trial_habis:'Masa Percubaan Tamat', perpanjang_lanjut:'Perpanjang untuk terus guna kasir.', kod_warung:'KOD WARUNG', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Semak Status', bayar_qr:'Bayar melalui QR di atas, lalu pilih pakej. Tunggu approve, lalu Semak Status.', belum_login:'- belum login -'
    },
    id: {
      app_nama:'WarungKu', masuk:'Masuk', keluar:'Keluar', batal:'Batal', hapus:'Hapus', edit:'Edit', tambah:'Tambah', simpan:'Simpan', cari:'Cari', tampilkan:'Tampilkan', refresh:'Refresh', print:'Print', salin:'Salin', kirim:'Kirim', tutup:'Tutup', lanjut:'Lanjut', kembali:'Kembali', pilih:'Pilih', belum_pilih:'Belum pilih', belum_ada:'Belum ada', loading:'Memuat...', offline:'OFFLINE', gagal:'Gagal', berhasil:'Berhasil', menghubungkan:'Menghubungkan...',
      bos:'BOS', kasir:'Kasir', pelayan:'Pelayan', dapur:'Dapur', semua_peran:'Semua Peran',
      masuk_bos:'Masuk BOS', masuk_kasir:'Masuk Kasir', masuk_pelayan:'Masuk Pelayan', masuk_dapur:'Masuk Dapur',
      pilih_pelayan:'Pilih Pelayan', pilih_kasir:'Pilih Kasir', pilih_meja:'Pilih Meja', pilih_peran:'Pilih Peran', kamu_sebagai:'Kamu sebagai',
      kode_warung:'Kode Warung', pin_4_angka:'PIN 4 angka', pin_salah:'PIN salah!', pin_baru:'PIN Baru 4 angka', ganti_pin:'Ganti PIN', ganti_pin_bos:'Ganti PIN BOS',
      dashboard:'Dashboard', rakit:'Rakit', pengaturan:'Pengaturan / QR', log:'Log', log_aktivitas:'Log Aktivitas', tanggal:'Tanggal', hari_ini:'Hari Ini', dari:'Dari', sampai:'Sampai', rentang:'Rentang', sehari_sebelumnya:'Sehari Sebelumnya', bulan_ini:'Bulan Ini', bulan_lalu:'Bulan Lalu', belum_selesai:'Belum Selesai',
      omset_dipilih:'Omset Dipilih', modal:'Modal', untung_kotor:'Untung Kotor', untung_bersih:'Untung Bersih', biaya:'Biaya', gaji:'Gaji', sewa:'Sewa', listrik_gas:'Listrik + Gas', lainnya:'Lainnya', simpan_biaya:'Simpan Biaya', target_harian:'Target Harian', kas_awal:'Kas Awal', simpan_kas:'Simpan Kas', cara_bayar:'Cara Bayar', tunai:'Tunai', qris:'QRIS', transfer:'Transfer',
      menu:'Menu', meja:'Meja', staf:'Staf', nama_menu:'Nama Menu', harga_jual:'Harga Jual', nama_meja:'Nama Meja', nama_staf:'Nama Staf',
      sst:'SST (Service Charge)', stok:'Stok', stok_habis:'HABIS', stok_mau_habis:'MAU HABIS', tambah_stok:'+Stok',
      uang_bayar:'Uang Bayar', uang_kurang:'Uang kurang!', kembalian:'Kembalian', lunas:'Lunas', lunaskan:'Lunaskan', struk:'Struk', diskon_menu:'Diskon Menu', subtotal:'Subtotal', total:'Total', bayar:'Bayar', terima_kasih:'Terima kasih! Datang lagi ya!',
      keranjang:'Keranjang', keranjang_kosong:'Keranjang kosong', kirim_order:'Kirim Order', order_terkirim:'Order terkirim ke Dapur & Kasir.', masak_selesai:'Masak Selesai',
      keluar_paksa:'Keluar Paksa', dikeluarkan_bos:'Kamu dikeluarkan oleh BOS. Silakan hubungi BOS.', lisensi_tidak_aktif:'Lisensi Tidak Aktif',
      bahasa:'Bahasa', pilih_bahasa:'Pilih Bahasa', mata_uang:'Mata Uang', warung_di:'Warung ini di',
      grafik_7_hari:'Grafik 7 Hari', jam_ramai:'Jam Ramai', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Menu Tidak Laku', staf_rajin:'Staf Rajin', order_terbaru:'Order Terbaru', laporan:'Laporan', arsip:'Arsip', cek_otomatis:'Cek Otomatis', cetak_qr:'Cetak QR', print_semua_qr:'Print Semua QR', rata_per_order:'Rata / Order', total_porsi:'Total Porsi',
      daftar_baru:'Daftar Baru', masuk_lagi:'Masuk Lagi', email_gmail:'Email Gmail', nama_warung:'Nama Restoran / Warung', email_dulu:'Email yang dulu daftar', kirim_otp:'Kirim OTP ke Email', kode_otp:'Kode OTP 6 angka', verifikasi_masuk:'Verifikasi & Masuk', trial_14:'Trial 14 hari gratis.', trial_habis_perpanjang:'Trial habis? Perpanjang', isi_email:'Isi email dulu', otp_dikirim:'OTP dikirim ke ',
      masa_trial_habis:'Masa Trial Habis', perpanjang_lanjut:'Perpanjang untuk lanjut pakai kasir.', kod_warung:'KODE WARUNG', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Cek Status', bayar_qr:'Bayar via QR di atas, lalu pilih paket. Tunggu approve, lalu Cek Status.', belum_login:'- belum login -'
    },
    en: {
      app_nama:'WarungKu', masuk:'Login', keluar:'Logout', batal:'Cancel', hapus:'Delete', edit:'Edit', tambah:'Add', simpan:'Save', cari:'Search', tampilkan:'Show', refresh:'Refresh', print:'Print', salin:'Copy', kirim:'Send', tutup:'Close', lanjut:'Continue', kembali:'Back', pilih:'Select', belum_pilih:'Not selected', belum_ada:'No data yet', loading:'Loading...', offline:'OFFLINE', gagal:'Failed', berhasil:'Success', menghubungkan:'Connecting...',
      bos:'BOS', kasir:'Cashier', pelayan:'Waiter', dapur:'Kitchen', semua_peran:'All Roles',
      masuk_bos:'Login BOS', masuk_kasir:'Login Cashier', masuk_pelayan:'Login Waiter', masuk_dapur:'Login Kitchen',
      pilih_pelayan:'Select Waiter', pilih_kasir:'Select Cashier', pilih_meja:'Select Table', pilih_peran:'Select Role', kamu_sebagai:'You are',
      kode_warung:'Shop Code', pin_4_angka:'4-digit PIN', pin_salah:'Wrong PIN!', pin_baru:'New PIN 4 digits', ganti_pin:'Change PIN', ganti_pin_bos:'Change BOS PIN',
      dashboard:'Dashboard', rakit:'Setup', pengaturan:'Settings / QR', log:'Log', log_aktivitas:'Activity Log', tanggal:'Date', hari_ini:'Today', dari:'From', sampai:'To', rentang:'Range', sehari_sebelumnya:'Day Before', bulan_ini:'This Month', bulan_lalu:'Last Month', belum_selesai:'Not Done',
      omset_dipilih:'Selected Sales', modal:'Cost', untung_kotor:'Gross Profit', untung_bersih:'Net Profit', biaya:'Expenses', gaji:'Salary', sewa:'Rent', listrik_gas:'Electricity + Gas', lainnya:'Others', simpan_biaya:'Save Expenses', target_harian:'Daily Target', kas_awal:'Opening Cash', simpan_kas:'Save Cash', cara_bayar:'Payment Method', tunai:'Cash', qris:'QRIS', transfer:'Transfer',
      menu:'Menu', meja:'Table', staf:'Staff', nama_menu:'Menu Name', harga_jual:'Selling Price', nama_meja:'Table Name', nama_staf:'Staff Name',
      sst:'SST (Service Charge)', stok:'Stock', stok_habis:'OUT', stok_mau_habis:'LOW', tambah_stok:'+Stock',
      uang_bayar:'Payment', uang_kurang:'Not enough money!', kembalian:'Change', lunas:'Paid', lunaskan:'Settle', struk:'Receipt', diskon_menu:'Menu Discount', subtotal:'Subtotal', total:'Total', bayar:'Pay', terima_kasih:'Thank you! Come again!',
      keranjang:'Cart', keranjang_kosong:'Cart is empty', kirim_order:'Send Order', order_terkirim:'Order sent to Kitchen & Cashier.', masak_selesai:'Cooking Done',
      keluar_paksa:'Force Logout', dikeluarkan_bos:'You were logged out by BOS. Please contact BOS.', lisensi_tidak_aktif:'License Not Active',
      bahasa:'Language', pilih_bahasa:'Select Language', mata_uang:'Currency', warung_di:'This shop is in',
      grafik_7_hari:'7-Day Chart', jam_ramai:'Busy Hours', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Slow Menu', staf_rajin:'Top Staff', order_terbaru:'Latest Orders', laporan:'Report', arsip:'Archive', cek_otomatis:'Auto Check', cetak_qr:'Print QR', print_semua_qr:'Print All QR', rata_per_order:'Avg / Order', total_porsi:'Total Portions',
      daftar_baru:'Sign Up', masuk_lagi:'Login', email_gmail:'Gmail Email', nama_warung:'Restaurant / Shop Name', email_dulu:'Email you registered', kirim_otp:'Send OTP to Email', kode_otp:'6-digit OTP Code', verifikasi_masuk:'Verify & Login', trial_14:'14 days free trial.', trial_habis_perpanjang:'Trial expired? Renew', isi_email:'Fill email first', otp_dikirim:'OTP sent to ',
      masa_trial_habis:'Trial Expired', perpanjang_lanjut:'Renew to continue using the cashier.', kod_warung:'SHOP CODE', satu_bulan:'1 Month', satu_tahun:'1 Year', cek_status:'Check Status', bayar_qr:'Pay via QR above, then choose a package. Wait for approval, then Check Status.', belum_login:'- not logged in -'
    }
  };

  function T(kunci){
    var b = getBahasa();
    if(KAMUS[b] && KAMUS[b][kunci]) return KAMUS[b][kunci];
    if(KAMUS.ms[kunci]) return KAMUS.ms[kunci];
    return kunci;
  }
  window.T = T;
  window.KAMUS_WARUNGKU = KAMUS;

  // ---------- FORMAT UANG ----------
  function UANG(nilai){
    var v = Number(nilai) || 0;
    var simbol = getMataUangSimbol();
    var sen = getMataUangSen();
    try{
      var des = parseInt(sen) || 0;
      var txt = v.toFixed(des).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return simbol + ' ' + txt;
    }catch(e){
      return simbol + ' ' + v;
    }
  }
  window.UANG = UANG;
  window.formatUang = UANG;

  // ---------- TOMBOL BAHASA - CUMA 3 ----------
  function renderPilihBahasa(){
    var el = document.getElementById('pilihBahasa');
    if(!el) return;
    if(el.querySelector('select')) return;
    var b = getBahasa();
    var list = [{k:'ms', l:'Melayu'}, {k:'id', l:'Indonesia'}, {k:'en', l:'English'}];
    var html = '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">';
    list.forEach(function(x){
      html += '<button onclick="setBahasa(\'' + x.k + '\')" style="flex:1;min-width:70px;padding:8px;border-radius:8px;border:1px solid #e8e2d9;background:' + (b === x.k ? '#111;color:#fff' : '#fff') + ';font-weight:700;font-size:12px">' + x.l + '</button>';
    });
    html += '</div>';
    el.innerHTML = html;
  }
  window.renderPilihBahasa = renderPilihBahasa;
  document.addEventListener('DOMContentLoaded', renderPilihBahasa);

  // ---------- PILIH MATA UANG - RM / Rp / TULIS SENDIRI ----------
  function renderPilihMataUang(){
    var el = document.getElementById('pilihMataUang');
    if(!el) return;
    if(el.querySelector('input')) return;
    var s = getMataUangSimbol();
    var sen = getMataUangSen();
    var aktifRM = (s === 'RM') ? '#111;color:#fff' : '#fff';
    var aktifRp = (s === 'Rp') ? '#111;color:#fff' : '#fff';
    el.innerHTML = '<div style="display:flex;gap:8px">'
      + '<button onclick="pilihMataUangCepat(\'RM\',\'2\');location.reload()" style="flex:1;padding:11px;border-radius:8px;border:1px solid #e8e2d9;background:'+aktifRM+';font-weight:700">RM - Malaysia</button>'
      + '<button onclick="pilihMataUangCepat(\'Rp\',\'0\');location.reload()" style="flex:1;padding:11px;border-radius:8px;border:1px solid #e8e2d9;background:'+aktifRp+';font-weight:700">Rp - Indonesia</button></div>'
      + '<input id="mataUangSimbolOld" value="'+(s!=='RM'&&s!=='Rp'?s:'')+'" placeholder="Tulis sendiri: S$ / B$ / dll" style="width:100%;padding:10px;border-radius:8px;border:1px solid #e8e2d9;margin-top:8px">'
      + '<select id="mataUangSenOld" style="width:100%;padding:10px;border-radius:8px;border:1px solid #e8e2d9;margin-top:8px"><option value="2"'+(sen==='2'?' selected':'')+'>Ada sen - RM 30.00</option><option value="0"'+(sen==='0'?' selected':'')+'>Tidak ada sen - Rp 30000</option></select>'
      + '<button onclick="if(confirm(\'Simpan mata uang warung?\')){if(confirm(\'Betul? Tekan OK sekali lagi.\')){setMataUangSendiri(document.getElementById(\'mataUangSimbolOld\').value, document.getElementById(\'mataUangSenOld\').value);location.reload();}}" style="width:100%;padding:10px;border-radius:8px;background:#111;color:#fff;margin-top:8px;font-weight:700">Simpan Mata Uang Warung</button>'
      + '<p style="font-size:12px;color:#6b6b6b">Sekarang: '+s+' - '+(sen==='2'?'Ada sen':'Tidak ada sen')+'</p>';
  }
  window.renderPilihMataUang = renderPilihMataUang;
  document.addEventListener('DOMContentLoaded', renderPilihMataUang);
})();
