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
      masa_trial_habis:'Masa Percubaan Tamat', perpanjang_lanjut:'Perpanjang untuk terus guna kasir.', kod_warung:'KOD WARUNG', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Semak Status', bayar_qr:'Bayar melalui QR di atas, lalu pilih pakej. Tunggu approve, lalu Semak Status.', belum_login:'- belum login -',
      tersambung:'Tersambung', pin_wajib_4:'PIN wajib 4 angka!', hemat_diskon:'Jimat daripada diskaun menu', diskon_tambahan:'Diskaun Tambahan - contoh baucar', pas:'Ngam', kurang:'Kurang', terkunci_qr:'Dikunci QR', ganti_akun:'Tukar Akaun', coba_lagi:'Cuba Lagi', lisensi_kedaluwarsa:'Lesen Tamat Tempoh', pilih_dapurmu:'Pilih Dapur Anda', order_offline:'Pesanan disimpan LUAR TALIAN! Akan dihantar bila dalam talian.', pilih_nama_dulu:'Pilih nama pelayan dulu!', pilih_meja_dulu:'Pilih meja dulu!', tambah_menu:'+ Pesan', print_ini:'Cetak Ini', menampilkan:'Memaparkan', omset_rentang:'Jualan Julat',
      pajak_sst_ppn:'Cukai (SST / PPN) & Caj Servis', service_charge:'Caj Servis', catatan:'Catatan', catatan_placeholder:'Catatan dapur (cth: kurang pedas, tanpa ais)', pindah_meja:'Tukar Meja', split_bill:'Asing Bil', tutup_shift:'Tutup Syif', pesanan_qr_tunggu:'Pesanan QR Menunggu Pengesahan', terima_ke_dapur:'Terima → Dapur', tolak:'Tolak', menunggu_pelayan:'Menunggu Pelayan'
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
      masa_trial_habis:'Masa Trial Habis', perpanjang_lanjut:'Perpanjang untuk lanjut pakai kasir.', kod_warung:'KODE WARUNG', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Cek Status', bayar_qr:'Bayar via QR di atas, lalu pilih paket. Tunggu approve, lalu Cek Status.', belum_login:'- belum login -',
      tersambung:'Tersambung', pin_wajib_4:'PIN wajib 4 angka!', hemat_diskon:'Hemat dari diskon menu', diskon_tambahan:'Diskon Tambahan - misal voucher', pas:'Pas', kurang:'Kurang', terkunci_qr:'Terkunci QR', ganti_akun:'Ganti Akun', coba_lagi:'Coba Lagi', lisensi_kedaluwarsa:'Lisensi Kedaluwarsa', pilih_dapurmu:'Pilih Dapurmu', order_offline:'Order disimpan OFFLINE! Akan terkirim pas online.', pilih_nama_dulu:'Pilih nama pelayan dulu!', pilih_meja_dulu:'Pilih meja dulu!', tambah_menu:'+ Order', print_ini:'Print Ini', menampilkan:'Menampilkan', omset_rentang:'Omset Rentang',
      pajak_sst_ppn:'Pajak (PPN / SST) & Service Charge', service_charge:'Service Charge', catatan:'Catatan', catatan_placeholder:'Catatan dapur (mis: pedas, es sedikit)', pindah_meja:'Pindah Meja', split_bill:'Split Bill', tutup_shift:'Tutup Shift Kasir', pesanan_qr_tunggu:'Pesanan QR Menunggu Persetujuan', terima_ke_dapur:'Terima → Dapur', tolak:'Tolak', menunggu_pelayan:'Menunggu Pelayan'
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
      masa_trial_habis:'Trial Expired', perpanjang_lanjut:'Renew to continue using the cashier.', kod_warung:'SHOP CODE', satu_bulan:'1 Month', satu_tahun:'1 Year', cek_status:'Check Status', bayar_qr:'Pay via QR above, then choose a package. Wait for approval, then Check Status.', belum_login:'- not logged in -',
      tersambung:'Connected', pin_wajib_4:'4-digit PIN required!', hemat_diskon:'Saved from menu discount', diskon_tambahan:'Extra Discount - e.g. voucher', pas:'Exact', kurang:'Short', terkunci_qr:'QR Locked', ganti_akun:'Switch Account', coba_lagi:'Try Again', lisensi_kedaluwarsa:'License Expired', pilih_dapurmu:'Select Your Kitchen', order_offline:'Order saved OFFLINE! Will send when online.', pilih_nama_dulu:'Select waiter name first!', pilih_meja_dulu:'Select table first!', tambah_menu:'+ Order', print_ini:'Print This', menampilkan:'Showing', omset_rentang:'Range Sales',
      pajak_sst_ppn:'Tax (PPN / SST) & Service Charge', service_charge:'Service Charge', catatan:'Notes', catatan_placeholder:'Kitchen notes (e.g. less spicy, no ice)', pindah_meja:'Move Table', split_bill:'Split Bill', tutup_shift:'Close Shift', pesanan_qr_tunggu:'QR Orders Waiting Approval', terima_ke_dapur:'Accept → Kitchen', tolak:'Reject', menunggu_pelayan:'Waiting Waiter'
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

  // ---------- SYNC SETTINGS UMUM LINTAS PERANGKAT ----------
  async function simpanSettingServer(keyPrefix, dataObj, kodeOverride){
    try{
      var cfg = window.WARUNG_CONFIG;
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!cfg || !cfg.COL || !cfg.COL.settings || !kode) return false;
      var keyName = keyPrefix + '_' + kode;
      var valStr = JSON.stringify(dataObj);
      var q = encodeURIComponent(JSON.stringify({ method: 'equal', attribute: 'key', values: [keyName] }));
      var base = cfg.APPWRITE_ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.COL.settings + '/rows';
      var r = await fetch(base + '?queries[]=' + q + '&limit=1', { headers: { 'X-Appwrite-Project': cfg.APPWRITE_PROJECT } });
      if(!r.ok) return false;
      var d = await r.json();
      var row = (d.rows || [])[0];
      if(row && row.$id){
        var p = await fetch(base + '/' + row.$id, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': cfg.APPWRITE_PROJECT },
          body: JSON.stringify({ data: { value: valStr } })
        });
        return p.ok;
      } else {
        var c = await fetch(base, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Appwrite-Project': cfg.APPWRITE_PROJECT },
          body: JSON.stringify({ rowId: 'unique()', data: { key: keyName, value: valStr } })
        });
        return c.ok;
      }
    }catch(e){ return false; }
  }
  async function bacaSettingServer(keyPrefix, kodeOverride){
    try{
      var cfg = window.WARUNG_CONFIG;
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!cfg || !cfg.COL || !cfg.COL.settings || !kode) return null;
      var keyName = keyPrefix + '_' + kode;
      var q = encodeURIComponent(JSON.stringify({ method: 'equal', attribute: 'key', values: [keyName] }));
      var url = cfg.APPWRITE_ENDPOINT + '/tablesdb/' + cfg.DB_ID + '/tables/' + cfg.COL.settings + '/rows?queries[]=' + q + '&limit=1';
      var r = await fetch(url, { headers: { 'X-Appwrite-Project': cfg.APPWRITE_PROJECT } });
      if(!r.ok) return null;
      var d = await r.json();
      var row = (d.rows || [])[0];
      if(row && row.value){
        return JSON.parse(row.value);
      }
    }catch(e){}
    return null;
  }
  window.simpanSettingServer = simpanSettingServer;
  window.bacaSettingServer = bacaSettingServer;

  // ---------- SYNC MATA UANG LINTAS PERANGKAT ----------
  async function simpanMataUangKeServer(simbol, sen){
    return await simpanSettingServer('mata_uang', { simbol: simbol, sen: sen });
  }
  async function syncMataUangDariServer(kodeOverride){
    var parsed = await bacaSettingServer('mata_uang', kodeOverride);
    if(parsed && parsed.simbol){
      setMataUangSendiri(parsed.simbol, parsed.sen || '2');
      return parsed;
    }
    return null;
  }
  window.simpanMataUangKeServer = simpanMataUangKeServer;
  window.syncMataUangDariServer = syncMataUangDariServer;

  // ---------- PAJAK (PPN INDONESIA / SST MALAYSIA) & SERVICE CHARGE ----------
  function getPajakConfig(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var def = { mode: 'auto', pajakPersen: 0, servicePersen: 0, termasukPajak: false, labelCustom: '' };
    try{
      var raw = (kode && localStorage.getItem('km_pajak_' + kode)) || localStorage.getItem('km_pajak') || '';
      if(raw){
        var p = JSON.parse(raw);
        return {
          mode: p.mode || 'auto',
          pajakPersen: Math.max(0, Math.min(100, Number(p.pajakPersen) || 0)),
          servicePersen: Math.max(0, Math.min(100, Number(p.servicePersen) || 0)),
          termasukPajak: !!p.termasukPajak,
          labelCustom: String(p.labelCustom || '').trim()
        };
      }
    }catch(e){}
    return def;
  }
  function setPajakConfig(cfg, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = {
      mode: (cfg && cfg.mode) || 'auto',
      pajakPersen: Math.max(0, Math.min(100, Number(cfg && cfg.pajakPersen) || 0)),
      servicePersen: Math.max(0, Math.min(100, Number(cfg && cfg.servicePersen) || 0)),
      termasukPajak: !!(cfg && cfg.termasukPajak),
      labelCustom: String((cfg && cfg.labelCustom) || '').trim()
    };
    try{
      if(kode) localStorage.setItem('km_pajak_' + kode, JSON.stringify(clean));
      localStorage.setItem('km_pajak', JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  async function simpanPajakKeServer(cfg, kodeOverride){
    var clean = setPajakConfig(cfg, kodeOverride);
    return await simpanSettingServer('pajak', clean, kodeOverride);
  }
  async function syncPajakDariServer(kodeOverride){
    var parsed = await bacaSettingServer('pajak', kodeOverride);
    if(parsed && typeof parsed === 'object'){
      return setPajakConfig(parsed, kodeOverride);
    }
    return getPajakConfig(kodeOverride);
  }
  function getLabelPajak(cfg){
    var c = cfg || getPajakConfig();
    if(c.mode === 'id') return 'PPN';
    if(c.mode === 'ms') return 'SST';
    if(c.mode === 'custom' && c.labelCustom) return c.labelCustom;
    var sim = getMataUangSimbol();
    if(sim === 'Rp') return 'PPN';
    if(sim === 'RM') return 'SST';
    var b = getBahasa();
    if(b === 'id') return 'PPN';
    if(b === 'ms') return 'SST';
    return 'Tax';
  }
  function hitungPajakDanService(subtotalSetelahDiskon, cfg){
    var c = cfg || getPajakConfig();
    var sub = Math.max(0, Number(subtotalSetelahDiskon) || 0);
    var svcPct = Math.max(0, Number(c.servicePersen) || 0);
    var taxPct = Math.max(0, Number(c.pajakPersen) || 0);
    var label = getLabelPajak(c);
    var serviceNilai = Math.round(sub * (svcPct / 100) * 100) / 100;
    var pajakNilai = 0;
    var totalAkhir = sub + serviceNilai;
    if(taxPct > 0){
      if(c.termasukPajak){
        // Pajak sudah termasuk di harga menu
        pajakNilai = Math.round((totalAkhir - (totalAkhir / (1 + taxPct / 100))) * 100) / 100;
      } else {
        pajakNilai = Math.round(totalAkhir * (taxPct / 100) * 100) / 100;
        totalAkhir = Math.round((totalAkhir + pajakNilai) * 100) / 100;
      }
    } else {
      totalAkhir = Math.round(totalAkhir * 100) / 100;
    }
    return {
      servicePersen: svcPct,
      serviceNilai: serviceNilai,
      pajakPersen: taxPct,
      pajakLabel: label,
      pajakNilai: pajakNilai,
      termasukPajak: !!c.termasukPajak,
      totalAkhir: totalAkhir
    };
  }
  window.getPajakConfig = getPajakConfig;
  window.setPajakConfig = setPajakConfig;
  window.simpanPajakKeServer = simpanPajakKeServer;
  window.syncPajakDariServer = syncPajakDariServer;
  window.getLabelPajak = getLabelPajak;
  window.hitungPajakDanService = hitungPajakDanService;

  // ---------- ORDER METADATA (CATATAN / SOURCE / PAYMENT CLAIM) ----------
  function parseOrderMeta(rawItems){
    if(!rawItems) return {};
    if(typeof rawItems === 'object') return rawItems;
    try{
      var p = JSON.parse(String(rawItems));
      if(p && typeof p === 'object') return p;
    }catch(e){}
    return { c: String(rawItems) };
  }
  function buildOrderMeta(obj){
    try{
      var out = {};
      if(obj && obj.c) out.c = String(obj.c).trim().slice(0, 140);
      if(obj && obj.src) out.src = String(obj.src).slice(0, 20);
      if(obj && obj.pay) out.pay = String(obj.pay).slice(0, 30);
      if(obj && obj.tax) out.tax = obj.tax;
      if(!Object.keys(out).length) return '';
      return JSON.stringify(out);
    }catch(e){ return ''; }
  }
  window.parseOrderMeta = parseOrderMeta;
  window.buildOrderMeta = buildOrderMeta;

  // ---------- AUDIO BEEP NOTIFIKASI ----------
  function playNotifBeep(freq){
    try{
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if(!Ctx) return;
      var ctx = new Ctx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq || 880;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.26);
    }catch(e){}
  }
  window.playNotifBeep = playNotifBeep;
})();
