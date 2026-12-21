// bahasa.js - KasirMudah V12.0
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
    try{
      localStorage.setItem('bahasa_hp', b);
      localStorage.setItem('bahasa_manual', '1');
    }catch(e){}
    try{ location.reload(); }catch(e){}
  }
  function bahasaDariNegara(negara){
    var n = String(negara || '').trim().toUpperCase();
    if(n === 'ID') return 'id';
    if(n === 'MY') return 'ms';
    return 'ms';
  }
  function terapkanBahasaAwalDariNegara(negara){
    var manual = '';
    try{ manual = localStorage.getItem('bahasa_manual') || ''; }catch(e){}
    if(manual === '1'){
      return { changed: false, manual: true, bahasa: getBahasa() };
    }
    var prev = getBahasa();
    var hasSaved = '';
    try{ hasSaved = localStorage.getItem('bahasa_hp') || ''; }catch(e){}
    var target = bahasaDariNegara(negara);
    try{ localStorage.setItem('bahasa_hp', target); }catch(e){}
    var changed = (!hasSaved && target !== 'ms') || (hasSaved !== target);
    if(changed && typeof terapkanTerjemahanOtomatis === 'function'){
      terapkanTerjemahanOtomatis();
    }
    return { changed: changed, manual: false, bahasa: target };
  }
  async function syncBahasaDariNegara(kodeOverride){
    try{
      var manual = '';
      try{ manual = localStorage.getItem('bahasa_manual') || ''; }catch(e){}
      if(manual === '1') return { changed: false, manual: true, bahasa: getBahasa() };
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode) return { changed: false, manual: false, bahasa: getBahasa() };
      var isKatalog = !!window.KM_IS_KATALOG_PAGE;
      var tok = (!isKatalog && window.kmGetShopToken) ? window.kmGetShopToken(kode) : '';
      if(!tok && !isKatalog) return { changed: false, manual: false, bahasa: getBahasa() };
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var r = await fetch('/api/negara/get', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ kode_warung: kode, source: isKatalog ? 'katalog' : '' })
      });
      if(!r.ok) return { changed: false, manual: false, bahasa: getBahasa() };
      var d = await r.json().catch(function(){ return null; });
      if(!d || !d.ok || !d.negara) return { changed: false, manual: false, bahasa: getBahasa() };
      return terapkanBahasaAwalDariNegara(d.negara);
    }catch(e){
      return { changed: false, manual: false, bahasa: getBahasa() };
    }
  }
  window.getBahasa = getBahasa;
  window.setBahasa = setBahasa;
  window.bahasaDariNegara = bahasaDariNegara;
  window.terapkanBahasaAwalDariNegara = terapkanBahasaAwalDariNegara;
  window.syncBahasaDariNegara = syncBahasaDariNegara;

  // ---------- MATA UANG WARUNG ----------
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
      app_nama:'KasirMudah', masuk:'Masuk', keluar:'Keluar', batal:'Batal', hapus:'Padam', edit:'Ubah', tambah:'Tambah', simpan:'Simpan', cari:'Cari', tampilkan:'Papar', refresh:'Segar Semula', print:'Cetak', salin:'Salin', kirim:'Hantar', tutup:'Tutup', lanjut:'Teruskan', kembali:'Kembali', pilih:'Pilih', belum_pilih:'Belum pilih', belum_ada:'Belum ada', loading:'Memuatkan...', offline:'LUAR TALIAN', gagal:'Gagal', berhasil:'Berjaya', menghubungkan:'Menghubungkan...',
      bos:'Pemilik', kasir:'Juruwang', pelayan:'Pelayan', dapur:'Dapur', semua_peran:'Semua Peranan',
      masuk_bos:'Masuk Pemilik', masuk_kasir:'Masuk Juruwang', masuk_pelayan:'Masuk Pelayan', masuk_dapur:'Masuk Dapur',
      pilih_pelayan:'Pilih Pelayan', pilih_kasir:'Pilih Juruwang', pilih_meja:'Pilih Meja', pilih_peran:'Pilih Peranan', kamu_sebagai:'Anda sebagai',
      kode_warung:'Kod Kedai', pin_4_angka:'PIN 4 angka', pin_salah:'PIN salah!', pin_baru:'PIN Baharu 4 angka', ganti_pin:'Tukar PIN', ganti_pin_bos:'Tukar PIN Pemilik', lupa_pin:'Lupa PIN?', reset_pin_simpan:'Simpan PIN Baharu',
      dashboard:'Papan Pemuka', rakit:'Urus Menu', pengaturan:'Tetapan / QR', log:'Log', log_aktivitas:'Log Aktiviti', tanggal:'Tarikh', hari_ini:'Hari Ini', dari:'Dari', sampai:'Hingga', rentang:'Julat', sehari_sebelumnya:'Sehari Sebelumnya', bulan_ini:'Bulan Ini', bulan_lalu:'Bulan Lalu', belum_selesai:'Belum Selesai',
      omset_dipilih:'Jualan Dipilih', modal:'Modal', untung_kotor:'Untung Kasar', untung_bersih:'Untung Bersih', biaya:'Kos', gaji:'Gaji', sewa:'Sewa', listrik_gas:'Elektrik + Gas', lainnya:'Lainnya', simpan_biaya:'Simpan Kos', target_harian:'Sasaran Harian', kas_awal:'Wang Tunai Awal', kas_fisik:'Tunai Fizikal (Tutup Syif)', kas_awal_akhir:'Tunai Awal / Akhir', simpan_kas:'Simpan Tunai', cara_bayar:'Cara Bayar', tunai:'Tunai', qris:'QRIS', transfer:'Pindahan',
      cari_order:'Cari Pesanan', tampil_semua:'Papar Semua', untung_menu:'Untung Per Menu', laporan_tidak_hapus:'Tidak boleh dipadam.',
      menu:'Menu', meja:'Meja', staf:'Kakitangan', nama_menu:'Nama Menu', harga_jual:'Harga Jual', nama_meja:'Nama Meja', nama_staf:'Nama Kakitangan',
      sst:'Caj Perkhidmatan', stok:'Stok', stok_habis:'HABIS', stok_ada:'Ada', stok_mau_habis:'HAMPIR HABIS', tambah_stok:'+Stok',
      uang_bayar:'Wang Bayar', uang_kurang:'Wang tidak cukup!', isi_uang_bayar:'Isi wang bayar dahulu', kembalian:'Baki', lunas:'Lunas', lunaskan:'Lunaskan', memproses:'Memproses...', mengirim:'Menghantar...', struk:'Resit', diskon_menu:'Diskaun Menu', subtotal:'Subjumlah', total:'Jumlah', estimasi_total:'Anggaran Jumlah', bayar:'Bayar', terima_kasih:'Terima kasih atas kunjungan anda.',
      keranjang:'Bakul', keranjang_kosong:'Bakul kosong', kirim_order:'Hantar Pesanan', order_terkirim:'Pesanan dihantar ke Dapur & Juruwang.', masak_selesai:'Masak Selesai', masak:'Masak', antar:'Hantar', status_order_aktif:'Status Pesanan Aktif', belum_ada_order_aktif:'Belum ada pesanan aktif.', belum_ada_order_meja:'Belum ada pesanan. Menunggu Pelayan.', belum_ada_order_dapur:'Belum ada pesanan untuk dapur ini.', menunggu_data_dapur:'Menunggu data dapur...',
      keluar_paksa:'Keluar Paksa', dikeluarkan_bos:'Anda dikeluarkan oleh Pemilik. Sila hubungi Pemilik.', lisensi_tidak_aktif:'Lesen Tidak Aktif',
      bahasa:'Bahasa', pilih_bahasa:'Pilih Bahasa', mata_uang:'Mata Wang', info_bahasa_staf:'Bahasa ikut peranti ini. Mata wang ikut kedai, Pemilik tetapkan di Tetapan Pemilik.', warung_di:'Kedai ini di',
      grafik_7_hari:'Grafik 7 Hari', jam_ramai:'Jam Ramai', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Menu Tidak Laku', staf_rajin:'Kakitangan Rajin', order_terbaru:'Pesanan Terbaru', laporan:'Laporan', arsip:'Arkib', hapus_30_hari:'Padam >30 Hari', cek_otomatis:'Semak Automatik', cetak_qr:'Cetak QR - Peranan + Katalog Meja', print_semua_qr:'Cetak Semua QR', refresh_qr:'Segar QR', rata_per_order:'Purata / Pesanan', total_porsi:'Jumlah Hidangan',
      daftar_baru:'Daftar Baru', masuk_lagi:'Masuk Lagi', email_gmail:'Emel Gmail', nama_warung:'Nama Restoran / Kedai', email_dulu:'Emel yang pernah didaftar', kirim_otp:'Hantar OTP ke Emel', kode_otp:'Kod OTP 6 angka', verifikasi_masuk:'Sahkan & Masuk', trial_14:'Percubaan 14 hari percuma.', trial_habis_perpanjang:'Percubaan tamat? Perpanjang', isi_email:'Isi emel dahulu', otp_dikirim:'OTP dihantar ke ',
      kasir_restoran:'Juruwang Restoran', masa_trial_habis:'Masa Percubaan Tamat', perpanjang_lanjut:'Perpanjang untuk terus guna juruwang.', kod_warung:'KOD KEDAI', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Semak Status', bayar_qr:'Bayar melalui QR di atas, lalu pilih pakej. Tunggu kelulusan, lalu Semak Status.', belum_login:'- belum log masuk -',
      tersambung:'Tersambung', pin_wajib_4:'PIN wajib 4 angka!', hemat_diskon:'Jimat daripada diskaun menu', diskon_tambahan:'Diskaun Tambahan - contoh baucar', diskon_split:'Diskaun Tambahan Asing Bil', pas:'Tepat', kurang:'Kurang', terkunci_qr:'Dikunci QR', ganti_akun:'Tukar Akaun', coba_lagi:'Cuba Lagi', lisensi_kedaluwarsa:'Lesen Tamat Tempoh', pilih_dapurmu:'Pilih Dapur Anda', order_offline:'Pesanan disimpan LUAR TALIAN! Akan dihantar bila dalam talian.', pilih_nama_dulu:'Pilih nama pelayan dahulu!', pilih_meja_dulu:'Pilih meja dahulu!', tambah_menu:'+ Pesan', print_ini:'Cetak Ini', menampilkan:'Memaparkan', omset_rentang:'Jualan Julat',
      pajak_sst_ppn:'Cukai (SST) & Caj Perkhidmatan', negara_label_pajak:'Negara / Label Cukai', pajak_auto:'Automatik (Rp = PPN, RM = SST)', pajak_custom:'Tulis Sendiri', label_pajak:'Label Cukai', persen_pajak:'% Cukai (PPN / SST)', persen_service:'% Caj Perkhidmatan', pajak_termasuk:'Harga menu sudah termasuk cukai', service_dine_only:'Caj perkhidmatan hanya untuk Makan di Kedai (Dine-In)', simpan_pajak:'Simpan Tetapan Cukai', pajak_nonaktif:'Cukai: Tidak aktif (0%)',
      service_charge:'Caj Perkhidmatan', catatan:'Catatan', catatan_placeholder:'Catatan dapur (cth: kurang pedas, tanpa ais)', pindah_meja:'Tukar Meja', pilih_meja_tujuan:'Pilih meja tujuan:', pindahkan:'Pindahkan', split_bill:'Asing Bil', bayar_split:'Bayar Asing Bil', tutup_shift:'Tutup Syif Juruwang', buka_tutup:'Buka / Tutup', modal_laci:'Tunai Awal (Modal Laci)', uang_fisik_laci:'Tunai Fizikal Laci', simpan_hitung_shift:'Simpan & Kira Syif', salin_laporan_shift:'Salin Laporan Syif', belum_dihitung:'Belum dikira.',
      pesanan_qr_tunggu:'Pesanan QR Menunggu Pengesahan', hint_pending_qr:'Semak pelanggan di meja atau bukti bayaran sebelum hantar ke Dapur.', terima_ke_dapur:'Terima → Dapur', tolak:'Tolak', menunggu_pelayan:'Menunggu Pelayan', diterima:'Diterima', dimasak:'Dimasak', siap:'Siap', diantar:'Dihantar',
      tipe_order:'Jenis Pesanan', dine_in:'Makan di Kedai', takeaway:'Bungkus', pilih_varian:'Pilih Varian / Tambahan', varian_label:'Varian / Tambahan (pilihan)', varian_placeholder:'cth: Biasa:0, Pedas:0, Jumbo:+5, Telur:+2',
      katalog_addon:'Katalog - Add-on', beli_katalog:'Beli Katalog - Aktifkan', jam_buka:'Waktu Operasi', no_wa_warung:'No WhatsApp Kedai', banner_promo:'Sepanduk Promosi', status_warung:'Status Kedai', status_buka:'Buka', status_tutup:'Tutup', self_order_label:'Self-Order QR Pelanggan (Kelulusan Pelayan)', self_order_on:'Aktif (Pelanggan pesan via QR → Pelayan Luluskan)', self_order_off:'Tidak aktif (Katalog lihat sahaja)', qr_bayar_upload:'QR Bayar - Muat Naik Gambar QR', no_rekening:'No Akaun Bank', nama_bank:'Nama Bank', nama_pemilik_rek:'Nama Pemilik Akaun', simpan_pengaturan_katalog:'Simpan Tetapan Katalog',
      katalog_terkunci:'Katalog Dikunci', katalog_terkunci_desc:'Ciri Katalog ini adalah Add-on berbayar. Pemilik belum mengaktifkan Katalog untuk kedai ini.', beli_katalog_dev:'Beli Katalog - Hubungi Pembangun', cari_menu_ph:'Cari menu...', urut_laris:'Terlaris', urut_murah:'Termurah', urut_az:'A-Z', semua:'Semua', sembunyi_habis_off:'Sembunyikan Habis: MATI', sembunyi_habis_on:'Sembunyikan Habis: HIDUP', pesanan_meja_saya:'Pesanan Meja Saya', info_status_tunggu:'Pesanan berstatus ⏳ akan masuk ke dapur selepas disahkan pelayan.', menu_tidak_ketemu:'Menu tidak ditemui.', bayar_info_menu:'Tunjukkan kepada juruwang selepas makan, atau imbas QR jika bayar melalui QRIS/Pindahan.', lihat_qr_bayar:'Lihat QR Bayar', salin_no_rek:'Salin No Akaun', info_warung:'Maklumat Kedai', ganti_meja:'Tukar Meja', kirim_pesanan_bar:'Hantar Pesanan →', tambah_ke_pesanan:'+ Tambah ke Pesanan', modal_qr_judul:'Pesanan Anda (Pengesahan Pelayan)', modal_qr_sub:'Pesanan akan disemak & disahkan oleh pelayan sebelum dimasak di dapur.', nama_pemesan_lbl:'Nama Pemesan (supaya pelayan mudah semak di meja)', nama_pemesan_ph:'Contoh: Ali / Baju Merah', rencana_bayar_lbl:'Rancangan Pembayaran', bayar_di_kasir:'Bayar di Juruwang (selepas makan)', klaim_qris:'Sudah Imbas QRIS / Pindahan (Semak Pelayan)', kirim_ke_pelayan:'Hantar ke Pelayan', tambah_menu_lain:'Tambah Menu Lain', pesan_qr_terkirim:'Pesanan dihantar! Sila tunggu pelayan mengesahkan pesanan anda.', tidak_perlu_kembalian:'tidak perlu baki. Tekan Lunas selepas bayaran diterima.',
      hanya_selesai:'Jualan = pesanan SELESAI sahaja.', cari_order_ph:'Meja 1 / Ayam Geprek / Ali...', tpl_makan:'Kedai Makan', tpl_kopi:'Kedai Kopi', tpl_nol:'Mula dari Kosong', beli_tambah_dapur:'🔒 Tambah Kuota Dapur', beli_tambah_meja:'🔒 Tambah Kuota Meja (+15)', beli_tambah_pelayan:'🔒 Tambah Kuota Pelayan', beli_tambah_kasir:'🔒 Tambah Kuota Juruwang', stok_awal_ph:'Stok (lalai 0)', diskon_ph:'Diskaun % (0)', gambar_url_ph:'URL Gambar (pilihan)', foto_kompres_info:'Foto dimampatkan automatik ke 50KB. Jika kosong, guna URL di atas / SVG.', tambah_menu_btn:'Tambah Menu', edit_pin_dapur:'Ubah PIN/Dapur', info_qr_note:'Jika tukar nama dapur, cetak semula QR. QR Katalog tampal di meja, pelanggan tidak boleh tukar kedai/meja.', bahasa_hp_info:'Bahasa - ikut peranti ini (3 sahaja)', mata_uang_warung_info:'Mata Wang - ikut kedai, semua peranti sama', mata_uang_simbol_ph:'Tulis sendiri: S$ / B$ / dll', ada_sen:'Ada sen - RM 30.00', tidak_sen:'Tiada sen - Rp 30000', simpan_mata_uang:'Simpan Mata Wang Kedai', varian_opsional:'Varian / Tambahan (pilihan):', simpan_pajak_ok:'Tetapan cukai disimpan & disegerakkan ke Juruwang.', katalog_aktif_status:'Katalog: AKTIF', katalog_belum_status:'Katalog: BELUM AKTIF - Beli dahulu untuk buka', katalog_simpan_ok:'Tetapan Katalog disimpan', katalog_qr_dimuat:'QR Bayar dimuat, klik Simpan Tetapan Katalog', baru:'Baharu', selesai:'Selesai',
      hemat_judul:'Mod Jimat / Lite Mode', hemat_desc:'Kurangkan beban pangkalan data dengan melangkau status perantara (Masak / Hantar) & log rutin (Lunas / Terima QR).', hemat_aktif_lbl:'Aktifkan Mod Jimat (Disyorkan)', hemat_simpan:'Simpan Tetapan Mod Jimat', hemat_simpan_ok:'Tetapan Mod Jimat disimpan & disegerakkan.', hemat_status_on:'Status: AKTIF (Jimat beban pangkalan data ~40-60%)', hemat_status_off:'Status: PENUH (Semua status Masak/Hantar & log aktif)',
      rekap_arsip_45:'Rekap & Arkib >45 Hari', rekap_bulanan_arsip:'Ringkasan Jualan Bulanan (Arkib)', belum_ada_arsip:'Belum ada arkib bulanan.', siap_arsip_45:'pesanan >45 hari sedia diarkibkan', auto_arsip_info:'Auto-arkib aktif: pesanan >45 hari diringkas & diarkib automatik apabila Pemilik dibuka dalam talian.', auto_arsip_selesai:'Auto-arkib selesai:',
      tambah_fitur:'Tambah Kuota & Add-on', tambah_fitur_desc:'Tambah meja atau staf jika kuota habis.', tambah_meja:'Tambah Kuota Meja', tambah_pelayan:'Tambah Kuota Pelayan', tambah_dapur:'Tambah Kuota Dapur', tambah_kasir:'Tambah Kuota Juruwang',
      export_csv_harian:'Export CSV Tarikh', export_csv_rentang:'Export CSV Julat', export_csv_bulanan:'Export CSV Bulanan', nota_grup:'Nota',
      ruang_stok:'Stok', stok_ringkasan_habis:'Habis', stok_ringkasan_menipis:'Hampir Habis (1-5)', stok_ringkasan_aman:'Selamat (>5)',
      stok_status_menipis:'HAMPIR HABIS', stok_status_aman:'SELAMAT', stok_porsi:'hidangan',
      cari_stok_ph:'Cari nama menu...', tombol_tambah_stok:'Tambah', tombol_atur_stok:'Atur', lihat_riwayat:'Riwayat',
      panel_tambah_stok:'Tambah Stok', panel_atur_stok:'Atur Stok Fizikal', stok_sekarang:'Stok semasa',
      jumlah_tambah:'Jumlah tambah', stok_hasil_hitung:'Stok hasil kiraan fizikal', pilih_sebab:'Sebab', tulis_sebab_ph:'Tulis sebab...',
      sebab_beli_pagi:'Beli / Buat pagi', sebab_koreksi_hitung:'Pembetulan kiraan', sebab_rusak_buang:'Rosak / terbuang', sebab_lainnya:'Lainnya',
      simpan_stok:'Simpan Stok', jenis_stok_awal:'Awal', jenis_stok_masuk:'Masuk', jenis_stok_jual:'Terjual', jenis_stok_retur:'Kembali', jenis_stok_penyesuaian:'Pembetulan',
      riwayat_terakhir_stok:'Riwayat Pergerakan Terkini', riwayat_menu_stok:'Riwayat Menu',
      belum_ada_menu_stok:'Belum ada menu lagi. Tambah menu di tab Urus Menu.', stok_cari_kosong:'Tiada menu yang sepadan dengan carian.',
      belum_ada_riwayat_stok:'Belum ada riwayat pergerakan stok.', stok_jumlah_wajib_pos:'Jumlah tambah mesti lebih daripada 0.',
      stok_baru_tidak_negatif:'Stok baharu tidak boleh negatif.', stok_sebab_wajib:'Sebab wajib diisi.',
      stok_berhasil_disimpan:'Stok berjaya dikemas kini.', stok_sisa_label:'Baki', stok_oleh_label:'Oleh', daftar_stok_menu:'Senarai Stok Menu',
      daftar_bahan:'Senarai Bahan', tombol_bahan_baru:'+ Bahan Baharu', cari_bahan_ph:'Cari nama bahan...',
      belum_ada_bahan:'Belum ada bahan. Tambah bahan dengan butang Bahan Baharu.', bahan_cari_kosong:'Tiada bahan yang sepadan dengan carian.',
      nama_bahan:'Nama Bahan', nama_bahan_ph:'Contoh: Ayam, Beras', satuan_bahan:'Unit', satuan_bahan_ph:'Pilih unit',
      satuan_gram:'gram', satuan_kilo:'kilo', satuan_ml:'ml', satuan_liter:'liter', satuan_pcs:'pcs', satuan_potong:'potong', satuan_biji:'biji',
      stok_awal_bahan:'Stok awal', harga_beli:'Harga beli', harga_beli_opsional:'Harga beli (pilihan)',
      panel_bahan_baru:'Bahan Baharu', simpan_bahan:'Simpan Bahan', bahan_berhasil_dibuat:'Bahan berjaya ditambah.',
      bahan_berhasil_dihapus:'Bahan berjaya dipadam.', bahan_nama_wajib:'Nama bahan wajib diisi.',
      bahan_satuan_wajib:'Pilih unit bahan daripada senarai tetap: gram, kilo, ml, liter, pcs, potong, biji.',
      bahan_satuan_terkunci:'Unit bahan sudah dikunci dan tidak boleh ditukar.',
      bahan_stok_tidak_negatif:'Stok bahan tidak boleh negatif.', bahan_jumlah_wajib_pos:'Jumlah tambah bahan mesti lebih daripada 0.',
      bahan_harga_tidak_valid:'Harga beli tidak sah.', konfirmasi_hapus_bahan:'Padam bahan ini?',
      panel_tambah_bahan:'Tambah Bahan', panel_atur_bahan:'Atur Stok Bahan', riwayat_bahan_stok:'Riwayat Bahan',
      tombol_rincian:'Rincian', label_dari_bahan:'Dari bahan', stok_mengikuti_bahan_hint:'Stok menu ini mengikut bahan.',
      panel_rincian_menu:'Rincian Menu', rincian_tambah_baris:'+ Tambah Bahan',
      rincian_kosong_manual:'Senarai kosong bermakna stok hidangan diisi secara manual.',
      rincian_perkiraan_porsi:'Anggaran hidangan tersedia', rincian_pilih_bahan:'-- Pilih bahan --',
      rincian_qty_per_porsi:'Kuantiti / hidangan', rincian_simpan:'Simpan Rincian',
      rincian_berhasil_disimpan:'Rincian menu berjaya disimpan.',
      rincian_belum_ada_bahan:'Belum ada bahan. Tambah bahan dahulu di bahagian Senarai Bahan.',
      rincian_qty_wajib_pos:'Kuantiti rincian mesti lebih daripada 0.', rincian_bahan_wajib:'Pilih bahan pada setiap baris.',
      rincian_satuan_wajib:'Pilih unit pada setiap baris rincian.',
      rincian_satuan_beda_keluarga:'Unit rincian mesti sekeluarga dengan unit bahan.',
      rincian_bahan_dobel:'Bahan tidak boleh berganda dalam satu rincian.', rincian_stok_label:'Stok',
      pembatas:'Penghad', menu_pembatas_label:'Penghad', berbagi:'Berkongsi', menu_berbagi_bahan:'Berkongsi bahan', cukup_porsi:'Cukup',
      peringatan_stok_kurang_lanjut:'Amaran: Stok menu ini tidak mencukupi. Teruskan jual juga?',
      tombol_kurang_bahan:'Kurang', panel_kurang_bahan:'Kurang Bahan', jumlah_kurang:'Jumlah kurang',
      kurang_bahan_berhasil:'Stok bahan berjaya dikurangkan.', kurang_bahan_wajib_pos:'Jumlah kurang mesti lebih daripada 0.',
      alasan_rusak:'Rosak', alasan_tumpah:'Tumpah', alasan_makan_staf:'Makan staf', alasan_lain_lain:'Lain-lain',
      betulkan_stok:'Betulkan Stok', selisih:'Selisih', buang:'Buang', pengesahan_stok:'Pengesahan kira fizikal',
      pesan_jumlah_tersedia:'Pesan jumlah yang tersedia', sesuaikan_tersedia:'Sesuaikan ke jumlah yang tersedia',
      menu_dikeluarkan_habis:'Menu habis dikeluarkan daripada troli',
      tampilkan_sisa_katalog:'Tunjuk baki di katalog', tinggal_sisa:'Tinggal',
      tukar_cara_stok:'Tukar cara stok',
      pengesahan_tukar_ke_resep:'Baki stok porsi akan diabaikan dan tidak ditukar jadi bahan. Jualan selepas ini akan menolak bahan.',
      pengesahan_tukar_ke_porsi:'Bahan tidak lagi ditolak untuk menu ini. Stok bahan kekal untuk menu lain.',
      isi_rincian_dulu:'Isi rincian dulu.',
      stok_porsi_awal:'Stok porsi awal',
      semak_pagi:'Semak pagi',
      tetap_habis:'Kekal habis',
      masih_bisa_jual:'Masih boleh jual',
      buang_sisa:'Buang baki',
      lewati:'Langkau',
      stok_minus_peringatan:'Amaran stok minus',
      kira_porsi:'Kira porsi', kira_resep:'Kira resep',
      pilih_cara_stok:'Pilih cara kira stok', wajib_pilih_cara_stok:'Sila pilih Kira porsi atau Kira resep dahulu.',
      tandai_habis:'Tandai habis', buka_lagi:'Buka lagi',
      menu_ditandai_habis:'Ditandai habis', tetap_jual:'Tetap jual?',
      konfirmasi_habis_kasir:'Menu ini sedang ditandai habis. Tetap jual?',
      pesan_habis_pelayan:'Menu ini sedang ditandai habis dan tidak boleh dipesan.',
      pesan_habis_pelanggan:'Maaf, menu ini sedang habis.',
      verifikasi_stok_kurang:'Stok tidak mencukupi semasa pengesahan',
      verifikasi_ditandai_habis:'Menu ini sedang ditandai habis',
      verifikasi_tetap_menunggu:'Pesanan kekal menunggu.',
      verifikasi_paksa_konfirmasi:'Amaran keras: stok tidak cukup atau menu ditandai habis. Paksa sahkan dan hantar ke Dapur juga?',
      verifikasi_dibatalkan_paksa:'Pengesahan dibatalkan. Pesanan kekal menunggu.',
      terima_grup:'Terima Kumpulan → Dapur',
      tolak_grup:'Tolak Kumpulan',
      nota_grup_tunggu:'Nota Kumpulan',
      daftar_menu_dapur:'Senarai Menu Dapur',
      ruang_grow:'Grow', grow_judul:'Ringkasan Grow',
      grow_omzet_hari_ini:'Jualan Hari Ini', grow_lawan_kemarin:'Lawan Semalam (Jam Sama)',
      grow_kemarin_label:'Semalam', grow_kemarin_kosong:'Belum ada data semalam',
      grow_naik:'Naik', grow_turun:'Turun', grow_sama:'Sama',
      grow_pesanan_hari_ini:'Pesanan Hari Ini', grow_porsi_terjual:'Hidangan terjual',
      grow_batal_7_hari:'Batal 7 hari', grow_menu_terlaris:'Menu Terlaris (7 Hari)',
      grow_menu_sepi:'Menu Sepi (14 Hari)', grow_stok_menipis:'Stok Menipis (≤3 Hari)',
      grow_stok_habis:'Stok Habis', grow_bahan_menipis:'Bahan Menipis (≤3 Hari)',
      grow_jam_ramai:'Jam Ramai (14 Hari)', grow_jam_puncak:'Jam paling ramai',
      grow_porsi_label:'hidangan', grow_pesanan_label:'pesanan',
      grow_terjual_7_hari:'Terjual 7 hari', grow_laju_hari:'/hari', grow_sisa_hari:'hari lagi',
      grow_kosong_terlaris:'Belum ada jualan selesai dalam 7 hari terakhir.',
      grow_kosong_sepi:'Tiada menu sepi. Semua menu aktif ada jualan dalam 14 hari terakhir.',
      grow_kosong_stok_menipis:'Tiada stok menu yang dijangka habis dalam 3 hari.',
      grow_kosong_stok_habis:'Tiada menu aktif yang kehabisan stok.',
      grow_kosong_bahan_menipis:'Tiada bahan yang dijangka habis dalam 3 hari.',
      grow_kosong_jam_ramai:'Belum ada pesanan selesai dalam 14 hari terakhir untuk memaparkan jam ramai.',
      grow_saran_judul:'Saran Tindakan', grow_saran_periksa:'Periksa Saran',
      grow_saran_terima:'Terima', grow_saran_abaikan:'Abaikan',
      grow_saran_konfirmasi_abaikan:'Sahkan Abaikan', grow_saran_alasan_ph:'Sebab ringkas (pilihan)...',
      grow_saran_akibat:'Kesan', grow_saran_akibat_diskon:'diskaun', grow_saran_persen:'peratus',
      grow_saran_akibat_harga:'harga menjadi', grow_saran_akibat_pengingat:'Peringatan sahaja, tiada data diubah.',
      grow_saran_kosong:'Belum ada saran baharu. Tekan Periksa Saran.',
      grow_saran_riwayat_judul:'10 Keputusan Terakhir', grow_saran_riwayat_kosong:'Belum ada keputusan saran.',
      grow_saran_status_baru:'Baharu', grow_saran_status_diterima:'Diterima',
      grow_saran_status_diabaikan:'Diabaikan', grow_saran_status_selesai:'Selesai',
      grow_saran_hasil_dibuat:'saran baharu dibuat', grow_saran_hasil_dilewati:'dilangkau',
      grow_saran_alasan_label:'Sebab', grow_saran_berhasil_diterima:'Saran diterima dan dijalankan.',
      grow_saran_berhasil_selesai:'Peringatan ditanda selesai.', grow_saran_berhasil_diabaikan:'Saran diabaikan.',
      grow_saran_aksi_tidak_dikenal:'Tindakan tidak dikenali.',
      grow_saran_badge_ai:'AI',
      grow_briefing_judul:'Taklimat Pagi',
      grow_briefing_kosong:'Taklimat pagi belum tersedia. Ia dijana secara automatik sekitar jam 2 pagi apabila kedai ada jualan semalam.',
      grow_briefing_kemarin:'Keadaan Semalam',
      grow_briefing_prioritas:'Satu Keutamaan Hari Ini',
      grow_briefing_angka:'Satu Angka Dijaga',
      grow_briefing_saya_buat:'Saya buat',
      grow_briefing_tidak_cocok:'Tidak sesuai',
      grow_briefing_respon_tersimpan:'Maklum balas disimpan.',
      grow_briefing_respon_buat_ok:'Ditanda: Saya buat',
      grow_briefing_respon_tidak_ok:'Ditanda: Tidak sesuai',
      grow_briefing_hasil_judul:'Hasil Saran 7 Hari Lalu',
      grow_briefing_demo_badge:'Contoh daripada kedai demo',
      grow_briefing_demo_info:'Saran khusus kedai anda akan muncul selepas 3 hari jualan.',
      grow_briefing_hari_jualan:'Hari jualan direkod',
      grow_mingguan_judul:'Laporan Mingguan',
      grow_mingguan_kosong:'Laporan mingguan belum tersedia.',
      grow_mingguan_sorotan:'Sorotan Minggu Ini',
      grow_select_judul:'Pilih Masalah (SELECT)',
      grow_select_paling_penting:'Paling penting hari ini',
      grow_select_masuk:'Buka →',
      grow_select_tingkat:'Langkah',
      grow_select_tidak_cocok:'Tidak cocok',
      grow_select_kembali:'Kembali',
      grow_select_mula_semula:'Pilih masalah lain',
      grow_select_saya_buat:'Saya buat',
      grow_select_perkiraan:'Anggaran hasil (RM)',
      grow_select_usaha:'Usaha',
      grow_select_usaha_ringan:'Ringan',
      grow_select_usaha_sedang:'Sedang',
      grow_select_modal:'Modal (RM)',
      grow_select_risiko:'Risiko',
      grow_select_sesi_habis:'Sesi tamat tempoh (30 minit). Sila pilih semula.',
      grow_select_tersimpan:'Keputusan SELECT disimpan.',
      grow_lock_badge:'Fitur Pro / Add-on',
      grow_lock_judul:'Grow + SELECT terkunci untuk kedai ini',
      grow_lock_desc:'Lihat ringkasan harian, briefing pagi, saran tindakan, dan alur SELECT berasaskan data kedai anda sendiri.',
      grow_lock_addon_lbl:'Add-on Grow',
      grow_lock_paket_lbl:'Termasuk dalam paket',
      grow_lock_per_bln:'/ bulan',
      grow_lock_beli_addon:'Beli Add-on Grow',
      grow_lock_naik_paket:'Naik ke',
      grow_lock_lihat_contoh:'Lihat Contoh',
      grow_onboard_badge:'Mod Permulaan',
      grow_onboard_judul:'Sediakan kedai untuk aktifkan Grow',
      grow_onboard_desc:'Grow akan menyediakan briefing dan saran sebenar selepas ada jualan mencukupi.',
      grow_onboard_s1_judul:'1. Isi menu',
      grow_onboard_s1_desc:'Tambah nama menu, harga jual, dan modal.',
      grow_onboard_s1_btn:'Buka Kelola Menu',
      grow_onboard_s2_judul:'2. Isi stok',
      grow_onboard_s2_desc:'Tetapkan stok menu dan bahan supaya Grow boleh memantau stok habis.',
      grow_onboard_s2_btn:'Buka Stok',
      grow_onboard_s3_judul:'3. Catat penjualan',
      grow_onboard_s3_desc:'Rekod pesanan di Kasir sekurang-kurangnya',
      grow_onboard_hari:'hari',
      grow_demo_tutup:'Tutup contoh',
      grow_demo_lanjut:'Lihat Pilihan →',
      grow_demo_kembali:'← Kembali',
      grow_demo_langkah_1:'Langkah 1/3 • Masalah',
      grow_demo_langkah_2:'Langkah 2/3 • Pilihan',
      grow_demo_langkah_3:'Langkah 3/3 • Hasil',
      grow_demo_menu_asli:'Menggunakan nama menu kedai anda',
      grow_demo_menu_umum:'Menggunakan contoh kedai makan Malaysia',
      grow_demo_tambahan_bln:'Anggaran tambahan untung / bulan',
      grow_demo_kembali_awal:'Kembali ke Panduan Awal',
      menu_contoh_badge:'Contoh',
      menu_contoh_pasang:'Pasang Menu Contoh',
      menu_contoh_hapus:'Hapus Menu Contoh',
      menu_contoh_ok:'menu contoh dipasang.',
      menu_contoh_sudah:'Menu contoh sudah dipasang.',
      menu_contoh_hapus_ok:'menu contoh dipadam.',
      menu_contoh_kosong:'Tiada menu contoh untuk dipadam.',
      menu_contoh_konfirm_hapus:'Padam semua menu contoh sahaja? Menu buatan anda tidak disentuh.',
      panduan_judul:'Panduan Setup Kedai',
      panduan_sub:'5 langkah menuju pesanan pertama',
      panduan_tutup:'Tutup panduan',
      panduan_s1:'Isi menu atau pasang menu contoh',
      panduan_s2:'Atur meja',
      panduan_s3:'Tambah staf + PIN',
      panduan_s4:'Atur cukai dan QR bayar',
      panduan_s5:'Cuba pesanan pertama',
      panduan_btn_meja_cepat:'Buat Meja 1-5',
      panduan_meja_ok:'meja berjaya dibuat.',
      panduan_meja_sudah:'Meja 1-5 sudah lengkap.',
      panduan_btn_staf:'Tambah Staf',
      panduan_btn_pengaturan:'Buka Tetapan',
      panduan_btn_kasir:'Buka Juruwang',
      panduan_btn_kelola:'Urus Menu',
      panduan_selesai:'Semua langkah selesai!',
      cabang_judul:'Cawangan',
      cabang_btn_bikin:'Buat Cawangan Baharu',
      cabang_nama_ph:'Nama cawangan',
      cabang_email_ph:'Emel pemilik cawangan',
      cabang_simpan:'Simpan Cawangan',
      cabang_aktif:'Aktif',
      cabang_setup:'Setup',
      cabang_setup_banner_judul:'Cawangan ini masih berstatus Setup',
      cabang_setup_banner_isi:'Anda boleh atur menu, meja, dapur & staf. Pesanan dan katalog awam belum boleh diterima sehingga pakej diaktifkan.',
      cabang_setup_banner_btn:'Aktifkan Cawangan',
      cabang_bayar_judul:'Bil Cawangan',
      cabang_bayar_sub:'Pilih pakej bulanan atau tahunan untuk cawangan ini.',
      cabang_bayar_induk:'Induk',
      cabang_bayar_info_setup:'Status cawangan: Setup. Aktif +30 hari (bulanan) atau +365 hari (tahunan) selepas disahkan admin.',
      cabang_bayar_info_aktif:'Cawangan aktif — pembaharuan tetap guna harga cawangan.',
      cabang_bayar_sec_bulanan:'1. Pilih Pakej Bulanan Cawangan',
      cabang_bayar_sec_tahunan:'Pilih Pakej Tahunan Cawangan',
      cabang_paket_starter:'Pakej Starter',
      cabang_paket_pro:'Pakej Pro',
      cabang_paket_atas:'Pakej Atas',
      cabang_bayar_bulan:'bulan',
      cabang_bayar_tahun:'tahun',
      cabang_bayar_status_setup:'Status: Setup (belum aktif)',
      cabang_kosong:'Belum ada cawangan lain.',
      cabang_info_salin:'Menyalin menu, dapur, tetapan cukai & Meja 1-5 (tanpa staf, PIN, pesanan, stok).',
      cabang_ok:'Cawangan berjaya dibuat:',
      ringkasan_omzet_hari_ini:'Jualan Hari Ini',
      ringkasan_transaksi_hari_ini:'Transaksi Hari Ini',
      ringkasan_menu_terlaris:'Menu Terlaris',
      ringkasan_stok_mau_habis:'Stok Hampir Habis',
      ringkasan_vs_kemarin:'vs semalam',
      ringkasan_kemarin_nol:'Semalam 0',
      ringkasan_belum_transaksi:'Belum ada transaksi hari ini',
      ringkasan_pesanan_selesai:'pesanan selesai',
      ringkasan_terjual:'terjual',
      ringkasan_stok_aman:'Stok aman',
      ringkasan_menu_perlu_isi:'menu perlu diisi (≤5)',
      pesanan:'Pesanan',
      kds_pesanan:'KDS Pesanan',
      bersihkan_cache:'Bersihkan Cache',
      data_per:'Data pada',
      terkunci_coba_lagi:'Dikunci. Cuba lagi',
      detik:'saat',
      trial_habis_order:'Tempoh percubaan tamat, tidak boleh hantar pesanan',
      gagal_cek_lisensi:'Gagal semak lesen',
      mode_offline_saja:'Mod Luar Talian (Paparan Sahaja)',
      mode_offline_dapur_desc:'Sambungkan internet untuk mengesahkan lesen sebelum membuka dapur.',
      mode_offline_pelayan_desc:'Sambungkan internet untuk mengesahkan lesen sebelum mula melayan.',
      toko_label:'Kedai',
      order_selesai_terkunci:'Pesanan selesai dikunci, tidak boleh diubah statusnya.',
      aktif_label:'aktif',
      batal_label:'batal',
      gagal_muat_server:'Luar talian / Gagal muat pesanan pelayan',
      jaringan_putus:'Sambungan terputus',
      offline_tag:'(Luar Talian)',
      menu_v_label:'Menu v',
      gagal_tolak_order:'Gagal menolak pesanan.',
      kasir_title_page:'Juruwang - KasirMudah',
      pelayan_title_page:'Pelayan - KasirMudah',
      dapur_title_page:'Dapur - KasirMudah',
      menu_title_page:'Menu Digital',
      warung_default:'Kedai',
      absen:'Kehadiran',
      absen_staf:'Kehadiran Staf',
      absen_sub:'Pilih nama, masukkan PIN 4 angka, kemudian tekan Masuk atau Pulang.',
      pin_staf_4:'PIN Staf (4 angka)',
      absen_masuk_btn:'Masuk',
      absen_pulang_btn:'Pulang',
      absen_pilih_staf_dulu:'Pilih nama staf terlebih dahulu.',
      absen_masuk_ok:'Rekod masuk dicatat',
      absen_pulang_ok:'Rekod pulang dicatat',
      absen_pukul:'pukul',
      gagal_absen:'Gagal memproses kehadiran.',
      belum_ada_staf:'Belum ada data staf',
      jam_singkat:'jam',
      mnt_singkat:'mnt',
      jadwal_hari_ini:'Jadual Hari Ini',
      memuat_jadwal:'Memuatkan jadual...',
      staf_dijadwalkan:'staf dijadualkan',
      tidak_ada_jadwal:'Tiada jadual kerja hari ini.',
      gagal_muat_jadwal:'Gagal memuatkan jadual hari ini.',
      buat_order:'Buat Pesanan',
      gabung_meja:'Gabung Meja',
      pilih_meja_tipe:'Pilih Meja & Jenis Pesanan',
      keranjang_dapur:'Troli Pesanan ke Dapur',
      hp_loyalty_opt:'No. Telefon Loyalty (pilihan)',
      hp_contoh_ph:'Contoh: 0123456789',
      cek_poin:'Semak Mata',
      loyalty_kosongkan_hint:'Kosongkan jika tidak kumpul mata.',
      tukar_poin_potongan:'Tebus Mata Jadi Potongan',
      min_label:'Min',
      loyalty_isi_hp:'Isi nombor telefon pelanggan dahulu.',
      loyalty_mengecek:'Menyemak baki mata...',
      loyalty_pelanggan_baru:'Pelanggan baharu',
      loyalty_saldo:'Baki',
      loyalty_poin:'mata',
      loyalty_kunjungan:'lawatan',
      gagal_cek_poin:'Gagal semak baki mata.',
      loyalty_min_tukar:'Minimum tebus',
      loyalty_saldo_kurang:'Baki mata tidak mencukupi',
      loyalty_tukar_btn:'Tebus',
      loyalty_potongan:'potongan',
      gabung_min_2:'Pilih sekurang-kurangnya 2 meja yang ada pesanan aktif:',
      gabung_nama_opt:'Nama Bil Gabungan (pilihan)',
      gabung_nama_ph:'Automatik: Meja 1 + Meja 2',
      gabungkan:'Gabungkan',
      gabung_min_2_err:'Pilih sekurang-kurangnya 2 meja untuk digabungkan.',
      menggabung:'Menggabungkan...',
      gagal_gabung:'Gagal menggabungkan meja.',
      gagal_pisah:'Gagal memisahkan meja.',
      tidak_ada_meja_lain:'Tiada meja lain tersedia.',
      struk_offline_warn:'Amaran: Mod luar talian — harga pada',
      struk_tersalin:'Resit disalin!',
      struk_gagal_salin:'Gagal menyalin resit.',
      kirim_rawbt_info:'Menghantar ke aplikasi RawBT (Pencetak Terma Android). Jika tidak terbuka, guna butang Cetak atau Salin.',
      bayar_campur_belum_pas:'Jumlah bayar campur belum tepat dengan',
      bayar_campur_harus_pas:'Jumlah bayar campur mesti tepat dengan',
      bayar_campur_sisa:'Baki',
      bayar_campur_online_err:'Bayar Campur memerlukan sambungan dalam talian agar butiran tersimpan.',
      gagal_bayar:'Gagal memproses bayaran.',
      gagal_split:'Gagal memproses Split Bill.',
      lunas_offline_msg:'lunas LUAR TALIAN! Akan dihantar apabila dalam talian.',
      gagal_verif:'Gagal pengesahan.',
      gagal_verif_paksa:'Gagal pengesahan paksa.',
      gagal_verif_grup:'Gagal pengesahan kumpulan.',
      gagal_verif_paksa_grup:'Gagal pengesahan paksa kumpulan.',
      gagal_tolak_grup:'Gagal menolak kumpulan pesanan.',
      nav_bayar:'Bayar',
      nav_shift:'Syif',
      bayar_meja_tab:'Bayar Meja',
      pilih_menu_title:'Pilih Menu',
      item_label:'item',
      lanjut_bayar_online:'Teruskan Bayaran Dalam Talian',
      hp_loyalty_menu_lbl:'No. Telefon (pilihan, untuk kumpul mata loyalty)',
      bayar_online:'Bayaran Dalam Talian',
      bayar_online_sub:'Selesaikan bayaran sebelum masa tamat.',
      bayar_online_menyiapkan:'Menyediakan bayaran...',
      bayar_online_scan_qr:'Imbas QR di atas dengan aplikasi e-dompet atau perbankan mudah alih anda.',
      bayar_sekarang:'Bayar Sekarang',
      bayar_online_auto_cek:'Halaman ini menyemak status bayaran secara automatik setiap 4 saat.',
      bayar_online_menunggu:'Menunggu pengesahan bayaran...',
      bayar_di_kasir_btn:'Bayar di Juruwang',
      gagal_buat_bayar_online:'Gagal membuat bayaran dalam talian. Anda boleh bayar terus di juruwang.',
      lanjut_bayar_kasir_alert:'Sila teruskan bayaran terus di juruwang. Pesanan anda telah direkodkan.',
      qr_tidak_tersedia:'QR tidak tersedia',
      ref_label:'Ruj',
      pembayaran_diterima_judul:'Bayaran diterima, pesanan masuk dapur',
      pembayaran_diterima_desc:'Terima kasih! Pesanan anda sedang disediakan.',
      lihat_pesanan:'Lihat Pesanan',
      waktu_bayar_habis_judul:'Masa bayar tamat, pesanan dibatalkan',
      waktu_bayar_habis_desc:'Sila buat pesanan baharu jika masih ingin memesan.',
      pesan_lagi:'Pesan Lagi',
      bayar_gagal_judul:'Bayaran gagal',
      bayar_gagal_desc:'Sila pesan semula atau bayar terus di juruwang.',
      bayar_dulu_banner:'Bayar dahulu, terus masuk dapur',
      tunggu_pelayan_banner:'Tunggu pengesahan pelayan',
      bayar_dulu_info:'Bayar dahulu, terus masuk dapur selepas bayaran diterima.',
      modal_qr_judul_online:'Pesanan Anda (Bayar Dalam Talian)',
      modal_qr_sub_online:'Bayar dahulu, terus masuk dapur.',
      lanjut_ke_pembayaran:'Teruskan ke Bayaran',
      loyalty_belanja:'Belanja',
      siapkan_tagihan_server:'Menyediakan bil dari pelayan...',
      sesi_meja_hilang:'Sesi meja tidak ditemui. Anda boleh teruskan bayaran di juruwang.',
      bayar_online_bermasalah:'Bayaran dalam talian sedang bermasalah',
      coba_atau_kasir:'Cuba lagi atau bayar di juruwang.',
      menunggu_bayar:'Menunggu Bayaran',
      stok_habis_list_prefix:'Menu berikut sudah habis',
      stok_kurang_list_prefix:'Stok tidak mencukupi',
      maaf_prefix:'Maaf,',
      keranjang_tetap_simpan:'Troli anda tetap disimpan.',
      menu_ini_label:'menu ini',
      sudah_habis_label:'sudah habis',
      stok_label:'stok',
      tidak_mencukupi_label:'tidak mencukupi',
      menu_tidak_ditemukan_prefix:'Menu',
      menu_tidak_ditemukan_suffix:'tidak ditemui. Buang dari troli dan pilih semula.',
      opt_label:'pilihan',
      ink_label:'termasuk',
      laporan_batal:'Laporan Batal',
      batal_per_alasan:'Mengikut Sebab',
      batal_per_staf:'Mengikut Staf Pembatal',
      harga_beli_per_satuan:'Harga beli per unit bahan (pilihan, cth: per kilo / per liter)',
      rincian_perkiraan_modal:'Kos automatik dari resipi',
      rincian_tambah_bahan:'Tambah Bahan',
      bos_page_title:'Pemilik - KasirMudah',
      perpanjang_page_title:'Perpanjang - KasirMudah',
      tambahan_page_title:'Tambah Kuota & Add-on - KasirMudah',
      bos_backoffice_chip:'Backoffice',
      bos_bersihkan_cache:'Kosongkan Cache',
      bos_membersihkan:'Membersihkan...',
      bos_cache_dibersihkan:'Cache tempatan berjaya dikosongkan & data dimuat semula.',
      bos_cache_gagal:'Gagal kosongkan cache',
      bos_data_per:'Data pada',
      bos_cache_versi_menu:'Versi menu:',
      bos_cache_judul:'Cache & Versi Menu',
      bos_refresh_data:'Muat Semula Data',
      bos_ringkasan_aria:'Ringkasan hari ini',
      bos_menyimpan:'Menyimpan...',
      bos_menghapus:'Memadam...',
      bos_belum_tersimpan:'Belum disimpan, cuba lagi',
      bos_tidak_ada_internet:'Tiada sambungan internet. Belum disimpan, cuba lagi.',
      bos_terjadi_kesalahan:'Berlaku ralat',
      bos_sesi_habis:'Sesi Pemilik tamat, sila log masuk semula',
      bos_kuota_penuh_lbl:'Kuota penuh',
      bos_kuota_sudah_penuh:'Kuota sudah penuh.',
      bos_tanya_tambah_kuota:'Tambah kuota sekarang?',
      bos_trial_habis_tambah:'Percubaan tamat, tidak boleh menambah data baharu',
      bos_data_offline_terkirim:'data luar talian dihantar.',
      bos_salin_ok:'Disalin!',
      bos_salin_gagal_auto:'Gagal menyalin secara automatik. Gunakan butang Cetak atau WhatsApp.',
      bos_salin_gagal:'Gagal menyalin:',
      bos_popup_diblokir:'Pop-up disekat pelayar. Benarkan pop-up untuk mencetak QR.',
      bos_ya:'Ya',
      bos_tidak:'Tidak',
      bos_isi_pin_baru_4:'Isi dahulu PIN baharu 4 angka!',
      bos_pin_harus_4:'PIN mesti 4 angka!',
      bos_konfirm_tukar_pin_a:'Tukar PIN Pemilik menjadi "',
      bos_konfirm_tukar_pin_b:'"? Semua peranti ikut PIN baharu ini.',
      bos_menyimpan_pin_baru:'Menyimpan PIN baharu...',
      bos_menyimpan_pin_pemilik:'Menyimpan PIN Pemilik baharu...',
      bos_pin_baru_disimpan:'PIN baharu disimpan.',
      bos_pin_pemilik_tersimpan:'PIN Pemilik baharu berjaya disimpan.',
      bos_gagal_ganti_pin:'Gagal tukar PIN',
      bos_isi_email_dulu:'Isi Emel dahulu',
      bos_email_bukan_pemilik:'Emel ini bukan pemilik kedai ini.',
      bos_otp_dikirim_ke:'OTP dihantar ke',
      bos_isi_otp_dulu:'Isi OTP dahulu',
      bos_modul_otp_belum_siap:'Modul OTP belum sedia',
      bos_pin_reset_ok:'PIN baharu disimpan. Sila log masuk guna PIN baharu.',
      bos_pilih_tanggal_dulu:'Pilih 1 tarikh dahulu!',
      bos_isi_dari_sampai:'Isi Dari & Hingga!',
      bos_dari_lebih_sampai:'Tarikh Dari tidak boleh melebihi Hingga!',
      bos_pilih_tanggal:'Pilih tarikh!',
      bos_isi_target_positif:'Isi sasaran lebih daripada 0!',
      bos_biaya_disimpan:'Kos operasi disimpan.',
      bos_gagal_simpan_biaya:'Gagal simpan kos',
      bos_target_disimpan:'Sasaran harian disimpan.',
      bos_gagal_simpan_target:'Gagal simpan sasaran',
      bos_kas_disimpan:'Data tunai harian disimpan.',
      bos_gagal_simpan_kas:'Gagal simpan tunai',
      bos_gagal_simpan_server:'Gagal menyimpan ke pelayan',
      bos_isi_no_wa:'Isi nombor WhatsApp!',
      bos_biaya_label_prefix:'Kos',
      bos_arsip_batal_kosong:'Tiada pesanan BATAL >30 hari. Untuk pesanan SELESAI >45 hari, gunakan butang Rekap & Arkib >45 Hari.',
      bos_arsip_batal_konfirm_a:'Padam',
      bos_arsip_batal_konfirm_b:'pesanan BATAL >30 hari?',
      bos_arsip_harus_online:'Mesti dalam talian untuk menyimpan rekap & mengarkib pesanan.',
      bos_arsip_auto_berjalan:'Auto-arkib sedang berjalan, tunggu beberapa saat lalu cuba lagi.',
      bos_arsip_45_kosong:'Belum ada pesanan SELESAI/BATAL yang melebihi 45 hari.',
      bos_arsip_45_konfirm_judul:'Rekap & arkib',
      bos_arsip_45_order_selesai:'Pesanan selesai:',
      bos_arsip_45_order_batal:'Pesanan batal:',
      bos_arsip_45_konfirm_nota:'Ringkasan jualan bulanan akan disimpan kekal sebelum butiran pesanan dipadam.',
      bos_arsip_45_ok_a:'Berjaya!',
      bos_arsip_45_ok_b:'pesanan >45 hari telah direkap & diarkibkan.',
      bos_arsip_order_45:'pesanan >45 hari?',
      cabang_btn_sinkron_menu:'Samakan menu ke cawangan lain',
      cabang_paket_label:'Pakej Cawangan',
      cabang_opt_starter:'RM 29 — Starter (Cawangan RM 25/bln)',
      cabang_opt_business:'RM 59 — Business (Cawangan RM 45/bln)',
      cabang_opt_pro:'RM 99 — Pro (Cawangan RM 75/bln)',
      cabang_isi_nama_dulu:'Isi nama cawangan dahulu.',
      cabang_email_tidak_valid:'Emel pemilik cawangan tidak sah.',
      cabang_gagal_bikin:'Gagal buat cawangan',
      cabang_gagal_muat:'Gagal memuat cawangan',
      cabang_gagal_ringkasan:'Gagal memuat ringkasan gabungan',
      cabang_hari_ini_lbl:'Hari ini:',
      cabang_bulan_ini_lbl:'Bulan ini:',
      cabang_total_gabungan:'Jumlah Gabungan',
      cabang_total_label:'Jumlah',
      cabang_toko_unit:'kedai',
      cabang_note_pisah_uang:'Jumlah diasingkan mengikut mata wang dan tidak dijumlahkan merentas mata wang.',
      cabang_note_tz_fb:'Kedai tanpa zon masa tersimpan menggunakan sandaran',
      cabang_note_cur_fb:'Kedai tanpa tetapan mata wang menggunakan sandaran',
      sinkron_judul:'Samakan Menu ke Cawangan Lain',
      sinkron_desc:'Stok cawangan tujuan tidak diubah. Menu yang hanya ada di cawangan tujuan tidak dipadam. Bahan dan resipi tidak ikut disalin. Kos manual ikut hanya untuk menu yang dipilih.',
      sinkron_pilih_tujuan:'Pilih Cawangan Tujuan',
      sinkron_terapkan_btn:'Terapkan Segerak',
      sinkron_sum_baru:'menu baharu',
      sinkron_sum_beda:'perubahan harga',
      sinkron_sum_sama:'harga sama',
      sinkron_sum_hanya_tujuan:'hanya di cawangan tujuan (tidak dipadam)',
      sinkron_tidak_ada_beda:'Tiada perbezaan menu atau harga dengan cawangan tujuan.',
      sinkron_badge_baru:'Baharu',
      sinkron_badge_beda:'Harga beza',
      sinkron_modal_txt:'Kos',
      sinkron_resep_tidak_salin:'Resipi tidak disalin (kos awal 0)',
      sinkron_modal_tujuan_tetap:'Kos tujuan kekal (sumber resipi tidak disalin)',
      sinkron_stok_tujuan_awal:'Stok tujuan awal: 0',
      sinkron_stok_tujuan_tetap:'Stok tujuan kekal',
      sinkron_sec_baru:'Menu Baharu',
      sinkron_sec_beda:'Perubahan Harga',
      sinkron_sec_beda_hint:'— awalnya tidak ditanda',
      sinkron_pilih_tujuan_dulu:'Pilih cawangan tujuan dahulu.',
      sinkron_membandingkan:'Membandingkan menu dengan',
      sinkron_gagal_preview:'Gagal memuat perbandingan menu.',
      sinkron_gagal_daftar:'Gagal memuat senarai cawangan.',
      sinkron_belum_ada_lain:'Belum ada cawangan lain',
      sinkron_belum_ada_lain_desc:'Anda belum mempunyai cawangan lain untuk disamakan menunya.',
      sinkron_centang_min1:'Tanda sekurang-kurangnya satu menu yang ingin disamakan.',
      sinkron_selesai_a:'Segerak selesai ke',
      sinkron_selesai_b:'menu ditambah,',
      sinkron_selesai_c:'harga/kos dikemas kini. Stok dan resipi tujuan tidak diubah.',
      sinkron_gagal_apply:'Gagal menyamakan menu ke cawangan tujuan.',
      sinkron_harga_lbl:'Harga',
      negara_kedai_label:'Negara Kedai',
      negara_opt_my:'Malaysia (RM, MYT, SST, Billplz, +60)',
      negara_opt_id:'Indonesia (Rp, WIB, PPN, Midtrans, +62)',
      negara_simpan_btn:'Simpan Negara',
      negara_konfirm_judul:'Sahkan Tukar Negara Kedai',
      negara_konfirm_nota:'Selepas ini, anda masih boleh menukar mata wang, zon masa, cukai, atau gateway satu per satu secara manual.',
      negara_konfirm_ya:'Ya, Tukar Negara',
      negara_asal_mata_uang:'mata wang',
      negara_asal_default:'lalai',
      negara_info_inferred_a:'Dikesan daripada',
      negara_info_inferred_b:'— belum disimpan kekal. Data lain tidak diubah.',
      negara_info_aktif_suf:'Mata wang, zon masa, cukai & gateway masih boleh diubah satu-satu.',
      negara_gagal_muat:'Gagal memuat negara kedai:',
      negara_gagal_simpan:'Gagal menyimpan negara kedai.',
      negara_gagal_simpan_lbl:'Gagal simpan negara',
      negara_saat_ini:'semasa',
      negara_konfirm_tanya_a:'Tukar negara kedai dari',
      negara_konfirm_tanya_b:'ke',
      negara_konfirm_tanya_c:'? Pilihan berikut akan diisi automatik:',
      negara_det_uang:'Mata wang:',
      negara_det_desimal:'perpuluhan',
      negara_det_tz:'Zon masa:',
      negara_det_pajak:'Label cukai:',
      negara_det_persen_tetap:'(peratus lama kekal)',
      negara_det_gw:'Gateway pembayaran:',
      negara_det_hp:'Kod HP loyalty:',
      negara_pilih_valid:'Pilih negara Malaysia atau Indonesia.',
      negara_diatur_ke:'Negara kedai ditetapkan ke',
      negara_gw_reset_a:'Gateway dimatikan secara automatik kerana penyedia berubah; sila isi kunci',
      negara_gw_reset_b:'.',
      bos_tulis_simbol_dulu:'Tulis simbol dahulu, contoh RM / Rp',
      bos_konfirm_uang_a:'Simpan mata wang kedai sebagai "',
      bos_konfirm_uang_b:'"? Semua peranti akan ikut ini.',
      bos_konfirm_uang_lagi:'Pasti? Tekan OK sekali lagi untuk mengesahkan.',
      bos_uang_sekarang:'Sekarang:',
      bos_uang_ada_sen:'Ada sen',
      bos_uang_tidak_sen:'Tiada sen',
      bos_uang_disimpan:'Mata wang kedai disimpan:',
      bos_uang_gagal:'Gagal simpan mata wang:',
      bos_uang_gagal_server:'Gagal menyimpan mata wang ke pelayan',
      bos_uang_btn_rm:'RM - Malaysia',
      bos_uang_btn_rp:'Rp - Indonesia',
      bos_tz_label:'Zon Masa Kedai',
      bos_tz_simpan_btn:'Simpan Zon Masa',
      bos_tz_aktif_prefix:'Aktif:',
      bos_tz_hari_ini:'Hari ini:',
      bos_tz_disimpan:'Zon masa kedai disimpan:',
      bos_tz_gagal:'Gagal simpan zon masa',
      bos_tz_gagal_server:'Gagal menyimpan zon masa ke pelayan',
      bos_pajak_persen_ppn:'% Cukai (PPN)',
      bos_pajak_persen_sst:'% Cukai (SST)',
      bos_pajak_persen_umum:'% Cukai (PPN / SST)',
      bos_pajak_inklusif:'(inklusif)',
      bos_pajak_gagal_simpan:'Gagal simpan cukai',
      bos_pajak_gagal_server:'Gagal menyimpan tetapan cukai ke pelayan',
      bos_hemat_gagal_simpan:'Gagal simpan mod jimat',
      bos_hemat_gagal_server:'Gagal menyimpan mod jimat ke pelayan',
      gw_judul:'Pembayaran Dalam Talian (Gateway / Cara A)',
      gw_desc_html:'Terima pembayaran QR dinamik / checkout automatik melalui akaun Billplz atau Midtrans milik kedai sendiri. Tempoh sah 15 minit. <b>Aktif = Cara A</b> (bayar dahulu, terus masuk dapur). <b>Tidak aktif = Cara B</b> (pesan dahulu, tunggu pelayan sahkan).',
      gw_aktifkan_lbl:'Aktifkan Cara A (Tidak aktif = Cara B, tunggu pelayan sahkan)',
      gw_provider_lbl:'Penyedia Gateway',
      gw_mode_lbl:'Mod',
      gw_apikey_ph:'Masukkan API Key',
      gw_serverkey_ph:'Masukkan Server Key',
      gw_apikey_billplz_lbl:'API Key (Billplz)',
      gw_serverkey_midtrans_lbl:'Server Key (Midtrans)',
      gw_wh_secret_lbl:'Webhook Secret (x_signature)',
      gw_wh_secret_ph:'Masukkan X-Signature Key',
      gw_extra_billplz_lbl:'collection_id (wajib)',
      gw_extra_midtrans_lbl:'Acquirer (pilihan)',
      gw_extra_billplz_ph:'Contoh: coll_xxxxxxxx',
      gw_extra_midtrans_ph:'Contoh: gopay (boleh kosong)',
      gw_saved_hint:'sudah tersimpan, isi hanya jika mahu tukar',
      gw_wh_url_lbl:'Alamat Webhook (tampal di papan pemuka Billplz / Midtrans)',
      gw_simpan_btn:'Simpan Tetapan Gateway',
      gw_status_aktif:'Status: AKTIF',
      gw_status_nonaktif:'Status: Tidak aktif',
      gw_cred_tersimpan:'Kredensial sudah tersimpan',
      gw_belum_konfig:'Belum dikonfigurasi',
      gw_gagal_muat:'Gagal memuat konfigurasi gateway:',
      gw_wajib_midtrans_key:'Server Key Midtrans wajib diisi sebelum mengaktifkan Cara A.',
      gw_wajib_billplz_key:'API Key Billplz wajib diisi sebelum mengaktifkan Cara A.',
      gw_wajib_billplz_wh:'Webhook Secret (x_signature) Billplz wajib diisi.',
      gw_wajib_billplz_coll:'collection_id Billplz wajib diisi.',
      gw_simpan_ok:'Tetapan gateway berjaya disimpan',
      gw_gagal_simpan:'Gagal menyimpan tetapan gateway:',
      gw_gagal_simpan_lbl:'Gagal simpan gateway',
      gw_wh_disalin:'Alamat webhook disalin:',
      gw_wh_salin_manual:'Gagal menyalin automatik. Salin manual:',
      gw_issues_judul:'Masalah Pembayaran',
      gw_issues_muat_ulang:'Muat Semula',
      gw_issues_desc:'Transaksi pembayaran dalam talian yang perlukan perhatian (bayar lewat, refund, chargeback).',
      gw_issues_kosong:'Tiada masalah pembayaran.',
      gw_issue_telat:'Bayar Lewat',
      gw_issue_masalah:'Masalah',
      gw_issue_ket_telat:'Bayar lewat, pesanan telah dibatalkan. Refund atau masak secara manual.',
      gw_issue_jam:'Masa:',
      gw_issue_tandai_selesai:'Tandakan Selesai',
      gw_issue_ditandai_ok:'Masalah pembayaran ditandakan selesai.',
      gw_issue_gagal_resolve:'Gagal menandakan selesai',
      gw_issue_gagal_muat:'Gagal memuat masalah pembayaran:',
      loy_judul:'Mata Loyalty Pelanggan',
      loy_desc:'Pelanggan mengumpul mata semasa bayar dan boleh menukar mata menjadi diskaun di kaunter.',
      loy_aktifkan_lbl:'Aktifkan mata loyalty pelanggan',
      loy_nominal_lbl:'Belanja berapa dapat 1 mata',
      loy_nominal_ph:'Contoh: 10',
      loy_nominal_hint:'Contoh: isi 10 bermakna belanja 10 = 1 mata (dibundar ke bawah).',
      loy_tukar_lbl:'1 mata = diskaun berapa',
      loy_tukar_ph:'Contoh: 0.50',
      loy_tukar_hint:'Dalam mata wang kedai (cth. 0.50 atau 500).',
      loy_min_lbl:'Minimum tukar berapa mata',
      loy_min_hint:'Baki minimum sebelum boleh ditukar.',
      loy_simpan_btn:'Simpan Tetapan Loyalty',
      loy_status_aktif_belanja:'Aktif • Belanja',
      loy_status_poin:'mata',
      loy_status_min:'Min',
      loy_status_nonaktif:'Tidak aktif • Mata belum dikira semasa bayar.',
      loy_gagal_muat:'Gagal memuat tetapan loyalty:',
      loy_err_nominal:'Jumlah belanja per 1 mata mesti sekurang-kurangnya 1.',
      loy_err_tukar:'Nilai tukar per 1 mata mesti 0 atau lebih.',
      loy_err_min:'Minimum tukar mata mesti sekurang-kurangnya 1.',
      loy_simpan_ok:'Tetapan loyalty berjaya disimpan.',
      loy_gagal_simpan:'Gagal menyimpan loyalty',
      loy_gagal_simpan_srv:'Gagal menyimpan tetapan loyalty',
      absen_judul:'Kehadiran Staf',
      absen_atur_jadwal:'Atur Jadual',
      absen_belum_pulang:'Belum Pulang',
      absen_rekap_label:'Ringkasan mengikut Staf (ikut tarikh/julat)',
      absen_riwayat_label:'Sejarah Masuk / Pulang',
      absen_staf_hadir:'staf hadir',
      absen_belum_pulang_low:'belum pulang',
      absen_telat_low:'lewat',
      absen_telat_cap:'Lewat',
      absen_mnt:'mnt',
      absen_masuk_lbl:'Masuk',
      absen_jadwal_lbl:'Jadual',
      absen_betulkan_btn:'Betulkan Masa Pulang',
      absen_hari_hadir:'hari hadir',
      absen_jam_unit:'jam',
      absen_dikoreksi_bos:'Dibetulkan Pemilik',
      absen_edit_pulang:'Sunting Pulang',
      absen_gagal_muat:'Gagal memuat kehadiran:',
      absen_data_tidak_ada:'Data kehadiran tidak ditemui.',
      absen_tgl_pulang:'Tarikh Pulang',
      absen_jam_pulang:'Masa Pulang',
      absen_catatan_ph:'Cth. lupa daftar pulang',
      absen_simpan_koreksi:'Simpan Pembetulan',
      absen_jam_pulang_wajib:'Masa pulang wajib diisi.',
      absen_gagal_koreksi:'Gagal menyimpan pembetulan.',
      jadwal_judul:'Atur Jadual Mingguan Staf',
      jadwal_info:'Tanda hari bekerja kemudian isi masa masuk dan pulang. Mengubah jadual tidak mengubah rekod kehadiran yang telah lepas. Lewat ditanda jika masuk lebih 15 minit selepas jadual.',
      jadwal_pilih_staf:'Pilih Staf',
      jadwal_simpan_btn:'Simpan Jadual',
      jadwal_belum_ada_staf:'Belum ada data staf.',
      jadwal_libur:'Cuti',
      jadwal_gagal_muat:'Gagal memuat jadual staf.',
      jadwal_pilih_staf_dulu:'Pilih staf terlebih dahulu.',
      jadwal_lengkapi_jam:'Lengkapkan masa masuk dan pulang untuk hari',
      jadwal_pulang_lebih_besar:'Masa pulang mesti selepas masa masuk pada hari',
      jadwal_tersimpan:'Jadual disimpan.',
      jadwal_gagal_simpan:'Gagal menyimpan jadual.',
      hari_0:'Ahad',
      hari_1:'Isnin',
      hari_2:'Selasa',
      hari_3:'Rabu',
      hari_4:'Khamis',
      hari_5:'Jumaat',
      hari_6:'Sabtu',
      komisi_judul:'Komisen Staf',
      komisi_atur_btn:'Atur Komisen',
      komisi_rekap_label:'Ringkasan mengikut Staf (ikut tarikh/julat)',
      komisi_note:'Dikira daripada jualan pesanan berbayar milik pelayan; jika tiada pelayan, dikira untuk juruwang. Pesanan batal tidak dikira. Mengubah peratus tidak mengubah komisen lama.',
      komisi_modal_judul:'Atur Peratus Komisen Staf',
      komisi_modal_desc:'Isi 0 jika tiada komisen. Mengubah peratus hanya terpakai untuk pesanan baharu yang dibayar selepasnya; komisen pesanan lama tidak berubah. Hanya pemilik boleh melihat tetapan dan ringkasan komisen.',
      komisi_order_lunas:'pesanan lunas',
      komisi_omzet_lbl:'Jualan',
      komisi_total_lbl:'Jumlah komisen',
      komisi_kini_lbl:'Kini:',
      komisi_lbl:'Komisen',
      komisi_gagal_muat:'Gagal memuat komisen:',
      komisi_gagal_daftar:'Gagal memuat senarai komisen staf.',
      komisi_err_persen:'Peratus komisen mesti antara 0 dan 100.',
      komisi_disimpan_a:'Komisen',
      komisi_disimpan_b:'disimpan',
      komisi_gagal_simpan:'Gagal menyimpan komisen.',
      bos_link_tambah_addon:'🔒 Tambah Kuota & Add-on',
      bos_link_perpanjang:'Perpanjang / Sejarah Bayaran',
      bos_btn_beli_menu_100:'🔒 Tambah Kuota Menu (+100)',
      bos_info_modal_resep_auto:'Kos menu resipi dikira automatik daripada rincian resipi × harga bahan per unit.',
      bos_template_judul:'1. Templat',
      bos_konfirm_timpa_data:'Ganti semua data?',
      bos_jenis_tidak_valid:'Jenis data tidak sah.',
      bos_kuota_dapur_penuh:'Kuota Dapur pakej TRIAL penuh',
      bos_kuota_dapur_habis:'Kuota Dapur habis',
      bos_kuota_meja_penuh:'Kuota Meja penuh.',
      bos_kuota_meja_habis:'Kuota Meja habis',
      bos_kuota_menu_penuh:'Kuota Menu penuh.',
      bos_kuota_menu_habis:'Kuota Menu habis',
      bos_kuota_staf_habis:'Kuota habis',
      bos_kuota_lbl:'Kuota',
      bos_isi_nama_dapur:'Isi dahulu nama dapur!',
      bos_nama_dapur_ada_a:'Nama dapur "',
      bos_sudah_ada_b:'" sudah wujud!',
      bos_menambah_dapur:'Menambah dapur',
      bos_gagal_tambah_dapur:'Gagal tambah dapur',
      bos_isi_nama_meja:'Isi dahulu nama meja!',
      bos_nama_meja_ada_a:'Nama meja "',
      bos_menambah_meja:'Menambah meja',
      bos_gagal_tambah_meja:'Gagal tambah meja',
      bos_isi_nama_staf:'Isi dahulu nama staf!',
      bos_isi_pin_staf_4:'Isi dahulu PIN staf 4 angka!',
      bos_pilih_dapur_staf:'Isi dahulu / pilih Dapur untuk staf ini!',
      bos_menambah_staf:'Menambah staf',
      bos_gagal_tambah_staf:'Gagal tambah staf',
      bos_isi_nama_menu:'Isi dahulu nama menu!',
      bos_isi_harga_positif:'Isi dahulu harga jualan (> 0)!',
      bos_buat_dapur_dulu:'Buat Dapur dahulu!',
      bos_nama_menu_ada_a:'Nama menu "',
      bos_stok_awal_invalid:'Stok awal tidak sah!',
      bos_diskon_invalid:'Diskaun mesti 0 - 100%!',
      bos_menambah_menu:'Menambah menu',
      bos_gagal_tambah_menu:'Gagal tambah menu',
      bos_hapus_tidak_ditemukan:'Data yang hendak dipadam tidak ditemui.',
      bos_gagal_hapus:'Gagal padam',
      bos_menu_tidak_ditemukan:'Menu tidak ditemui.',
      bos_isi_harga_menu:'Isi dahulu harga menu!',
      bos_harga_lebih_0:'Harga mesti lebih daripada 0!',
      bos_isi_stok_menu:'Isi dahulu stok menu!',
      bos_stok_invalid:'Stok tidak sah!',
      bos_diskon_prompt:'Diskaun %:',
      bos_menyimpan_menu:'Menyimpan perubahan menu',
      bos_gagal_edit_menu:'Gagal sunting menu',
      bos_prompt_tambah_stok_a:'Tambah stok',
      bos_prompt_tambah_stok_b:'sebanyak mana?',
      bos_isi_jumlah_stok:'Isi dahulu jumlah stok!',
      bos_jumlah_stok_positif:'Jumlah stok mesti lebih daripada 0!',
      bos_menambah_stok:'Menambah stok',
      bos_gagal_tambah_stok:'Gagal tambah stok',
      bos_staf_tidak_ditemukan:'Staf tidak ditemui.',
      bos_prompt_pin_staf:'PIN baharu 4 angka untuk',
      bos_prompt_pin_kosong:'(kosongkan jika tidak tukar):',
      bos_prompt_dapur_untuk:'Dapur untuk',
      bos_order_tidak_ditemukan:'Pesanan tidak ditemui.',
      bos_order_selesai_kunci:'Pesanan sudah SELESAI dan dikunci.',
      bos_order_sudah_batal:'Pesanan sudah dibatalkan.',
      bos_order_status_sudah:'Status pesanan sudah',
      bos_order_berstatus_selesai:'Pesanan sudah berstatus SELESAI.',
      bos_order_selesai_tidak_batal:'Pesanan SELESAI dikunci, tidak boleh dibatalkan!',
      bos_order_berstatus_batal:'Pesanan sudah berstatus BATAL.',
      bos_gagal_pasang_contoh:'Gagal pasang menu contoh',
      bos_gagal_hapus_contoh:'Gagal padam menu contoh',
      bos_gagal_meja_cepat:'Gagal buat meja pantas',
      bos_gagal_ubah_sisa:'Gagal ubah suis baki katalog',
      bos_gagal_ubah_habis:'Gagal ubah status habis menu',
      bos_prompt_harga_beli_a:'Harga beli',
      bos_prompt_harga_beli_b:'per',
      bos_prompt_harga_beli_c:'(kosongkan untuk padam harga):',
      kat_foto_tidak_baca:'Foto tidak dapat dibaca',
      kat_hanya_business_info:'Katalog hanya tersedia untuk pakej Business (RM 59) ke atas. Naik taraf pakej di Perpanjang.',
      kat_hanya_business_alert:'Ciri Katalog hanya untuk pakej Business (RM 59) ke atas.',
      kat_fitur_semua_paket:'Ciri ini sudah termasuk dalam semua pakej.',
      kat_trial_semua_fitur:'Pakej TRIAL sudah termasuk semua ciri dan kuota.',
      kat_pro_semua_fitur:'Pakej Pro (RM 99) sudah termasuk semua ciri.',
      kat_kuota_tanpa_batas_a:'Kuota',
      kat_kuota_tanpa_batas_b:'sudah tanpa had pada pakej RM 99.',
      kat_gagal_simpan_self_order:'Gagal menyimpan tetapan pesanan kendiri ke pelayan',
      kat_wa_msg_halo:'Hai, mahu tambah Katalog',
      kat_wa_msg_paket:'Pakej: Aktifkan Katalog (RM 25/bulan)',
      kat_wa_msg_transfer:'Sudah transfer ya',
      kat_offline_msg:'Tiada sambungan internet. Belum disimpan, cuba lagi semasa dalam talian.',
      kat_katalog_status_aktif:'Katalog: AKTIF',
      kat_katalog_status_trial:'Katalog: AKTIF (Termasuk Pakej TRIAL)',
      kat_katalog_status_pro:'Katalog: AKTIF (Termasuk Pakej Pro RM 99)',
      prp_judul:'Pilih Pakej & Perpanjang',
      prp_sub:'Pilih pakej Bulanan atau Tahunan mengikut keperluan kedai.',
      prp_sec_bulanan:'1. Pilih Pakej Bulanan',
      prp_sec_tahunan:'Tahunan — Bayar 10 Dapat 12',
      prp_sub_tahunan:'Pilihan jimat — bayar 10 bulan terus aktif 12 bulan.',
      prp_paket_starter:'Pakej Starter',
      prp_paket_business:'Pakej Business',
      prp_paket_pro:'Pakej Pro',
      prp_per_bulan:'bulan',
      prp_per_bln_short:'bln',
      prp_per_tahun:'tahun',
      prp_fitur_starter:'Juruwang 1, Pelayan 1, Dapur 2, Meja 15, Menu 100, Laporan Harian Ringkas',
      prp_fitur_business:'Juruwang 2, Pelayan 3, Dapur 3, Meja 30, Menu 300, Laporan Lengkap, Sasaran, Syif, Cukai',
      prp_fitur_pro:'Juruwang 5, Pelayan 10, Dapur 5, Meja Tanpa Had, Menu Tanpa Had, Katalog, Laporan Lengkap, Sasaran, Syif, Cukai, Sandaran, Luar Talian',
      prp_bayar_10_12:'Bayar 10 Dapat 12',
      prp_step2_judul:'2. Pembayaran & Muat Naik Bukti Pindahan',
      tmb_step1_judul:'1. Pembayaran & Muat Naik Bukti Pindahan',
      byr_transfer_persis:'Pindah tepat',
      byr_step_1:'Imbas QR dan pindahkan jumlah tepat di atas.',
      byr_step_2_pre:'Pastikan nama penerima sebelum sahkan:',
      byr_step_3:'Tangkapan skrin resit yang memaparkan jumlah, tarikh, nama penerima, dan nombor rujukan.',
      byr_step_4:'Muat naik tangkapan skrin itu di bawah ini.',
      byr_qr_alt:'QR Pembayaran',
      byr_simpan_qr:'Simpan QR',
      byr_qr_hint_dana:'Buka DANA atau aplikasi bank, imbas QR ini. Jika guna telefon yang sama, simpan QR dahulu lalu imbas dari galeri.',
      byr_qr_hint_tng:'Buka Touch \'n Go atau aplikasi bank, imbas QR ini. Jika guna telefon yang sama, simpan QR dahulu lalu imbas dari galeri.',
      byr_penerima_lbl:'Nama penerima yang muncul:',
      byr_rule_1:'Tidak perlu tulis sebarang catatan dalam pindahan.',
      byr_rule_2:'Jumlah mesti tepat sama, jangan kurang atau lebih.',
      byr_nomor_pesanan:'Nombor Pesanan (Info)',
      byr_paket_dipilih:'Pakej Dipilih',
      byr_addon_dipilih:'Add-on Dipilih',
      byr_jumlah_bayar:'Jumlah yang Perlu Dibayar',
      byr_upload_criteria:'Tangkapan skrin resit pindahan, pastikan kelihatan: jumlah, tarikh, nama penerima, dan nombor rujukan.',
      byr_tanggal_transfer:'Tarikh Pindahan',
      byr_upload_lbl:'Muat Naik Tangkapan Skrin Resit Pindahan (Wajib)',
      byr_upload_hint:'Format imej JPG/PNG, daripada galeri atau tangkapan skrin terus.',
      byr_preview_alt:'Pratonton bukti pindahan',
      byr_kirim_bukti_btn:'Hantar Bukti Bayar',
      byr_mengirim:'Menghantar...',
      prp_status_judul:'Status Pembayaran Saya',
      tmb_status_judul:'Status Add-on Saya',
      byr_memuat_status:'Memuat status...',
      prp_cek_note:'Selepas status menjadi <b>Aktif</b>, tekan Semak Status untuk masuk semula.',
      tmb_cek_note:'Selepas status menjadi <b>Aktif</b>, tekan Semak Status Lesen.',
      byr_kembali_dash:'← Kembali ke Papan Pemuka',
      byr_hubungi_tg:'Hubungi Admin (Telegram)',
      byr_email_admin:'Emel Admin',
      byr_email_disalin:'Emel admin disalin:',
      byr_nomor_disalin:'Nombor pesanan disalin:',
      byr_subj_bantuan:'Bantuan Pembayaran',
      byr_body_nomor:'Nombor Pesanan:',
      byr_body_paket:'Pakej:',
      byr_body_jumlah:'Jumlah:',
      byr_umum:'Umum',
      byr_gambar_gagal_baca:'Fail imej tidak dapat dibaca',
      byr_qr_belum_tersedia:'Fail QR belum tersedia',
      byr_gagal_proses_bukti:'Gagal memproses imej bukti',
      byr_isi_kode_dulu:'Isi Kod Kedai terlebih dahulu.',
      byr_pending_ada_a:'Anda masih mempunyai pesanan Menunggu Bayaran (',
      byr_pending_ada_b:'). Selesaikan pembayaran dan muat naik bukti di bawah — jangan pindah dua kali.',
      byr_membuat_nomor:'Membuat nombor pesanan...',
      byr_gagal_buat_pesanan:'Gagal membuat pesanan',
      byr_pesanan_dibuat_a:'Pesanan',
      byr_pesanan_dibuat_b:'dibuat. Pindah tepat',
      byr_pesanan_dibuat_c:'melalui QR di bawah kemudian muat naik tangkapan skrin resit.',
      byr_gagal_server:'Gagal menghubungi pelayan',
      byr_pilih_paket_dulu:'Pilih pakej terlebih dahulu.',
      byr_pilih_addon_dulu:'Pilih add-on terlebih dahulu.',
      byr_wajib_upload_bukti:'Muat naik tangkapan skrin resit pindahan wajib dilakukan sebelum menghantar.',
      byr_gagal_kirim_bukti:'Gagal menghantar bukti bayar',
      byr_bukti_diterima:'Bukti diterima dan sedang disemak. Biasanya aktif dalam 1 minit. Halaman ini dikemas kini secara automatik.',
      byr_masukkan_kode_status:'Masukkan Kod Kedai untuk melihat status pembayaran.',
      byr_sambungan_bermasalah:'Sambungan bermasalah. Tekan Muat Semula untuk semak lagi.',
      byr_gagal_muat_status:'Gagal memuat status pembayaran.',
      byr_aktif_msg_a:'Pembayaran',
      byr_aktif_msg_b:'sudah Aktif!',
      byr_aktif_masa_aktif:'Tempoh aktif hingga',
      byr_addon_aktif_msg_a:'Add-on',
      byr_addon_aktif_masa:'Tempoh aktif kedai hingga',
      byr_ditolak_msg_a:'Bukti pembayaran',
      byr_ditolak_addon_msg_a:'Bukti add-on',
      byr_ditolak_msg_b:'ditolak:',
      prp_belum_ada_pesanan:'Belum ada pesanan pembaharuan.',
      tmb_belum_ada_pesanan:'Belum ada pesanan add-on.',
      byr_wait_manual:'Semakan manual admin sedang berjalan. Biasanya selesai dalam beberapa jam pada waktu bekerja. Jika sudah diluluskan, kedai terus boleh digunakan. Semak papan pemuka, atau tekan Muat Semula di sini. Hubungi admin di bawah jika perlu.',
      byr_wait_auto:'Bukti sedang disemak. Biasanya aktif dalam 1 minit. Halaman ini dikemas kini secara automatik.',
      byr_terakhir_dicek:'Terakhir disemak',
      byr_reject_note_a:'Bukti ditolak:',
      byr_reject_note_b:'. Jika wang sudah dihantar, JANGAN pindah lagi. Hubungi admin melalui Telegram atau emel di bawah dan nyatakan nombor pesanan ini.',
      byr_diajukan:'Dihantar:',
      byr_diproses:'Diproses:',
      byr_lanjut_upload_btn:'Teruskan Pembayaran & Muat Naik Bukti',
      byr_status_menunggu_bayaran:'Menunggu Bayaran',
      byr_status_menunggu_verifikasi:'Menunggu Pengesahan',
      byr_status_aktif:'Aktif',
      byr_status_ditolak:'Ditolak',
      byr_gagal_muat_status_short:'Gagal memuat status.',
      prp_paket_saat_ini:'Pakej semasa:',
      prp_trial_14_sisa:'TRIAL (14 hari percuma) • Baki:',
      prp_hari_unit:'hari',
      prp_sd:'hingga',
      prp_bulanan:'Bulanan',
      prp_tahunan:'Tahunan',
      prp_lisensi_belum_aktif:'Lesen masih belum aktif. Sila pantau status pesanan di atas.',
      tmb_memeriksa_paket:'Memeriksa pakej...',
      tmb_paket_aktif_lbl:'Pakej aktif:',
      tmb_notice_rm99:'Pakej RM 99 sudah termasuk semua ciri, meja & menu tanpa had. Anda masih boleh tambah kuota pelayan, juruwang, dan dapur.',
      tmb_notice_trial:'Pakej TRIAL sudah termasuk semua ciri & kuota. Tidak perlu tambah add-on.',
      tmb_notice_katalog:'Katalog hanya tersedia sebagai add-on untuk pakej RM 59.',
      tmb_btn_menu_100:'Tambah Menu (+100)',
      tmb_btn_aktifkan_katalog:'Aktifkan Katalog',
      tmb_btn_grow:'Ciri Grow + SELECT',
      tmb_katalog_hanya_rm59:'Ciri Katalog hanya tersedia sebagai add-on untuk pakej RM 59.',
      tmb_katalog_sudah_aktif:'Ciri Katalog sudah aktif untuk kedai ini.',
      tmb_grow_termasuk_a:'Ciri Grow sudah termasuk dalam pakej',
      tmb_grow_sudah_aktif:'Ciri Grow sudah aktif untuk kedai ini.',
      tmb_lisensi_aktif_ok:'Lesen aktif! Kuota terkini telah dimuat.',
      tmb_lisensi_belum_aktif:'Lesen belum aktif / belum diperpanjang.',
      tmb_gagal_prefix:'Gagal:',
      tmb_membuat_pesanan:'Membuat pesanan...',
      cabang_ringkasan_judul:'Ringkasan Gabungan Pelbagai Kedai',
      cabang_ringkasan_refresh:'Segar Semula',
      bos_berhasil_ditambah:'berjaya ditambah.',
      bos_berhasil_dihapus:'berjaya dipadam.',
      bos_berhasil_diubah:'berjaya dikemas kini.',
      margin_rugi:'RUGI',
      margin_impas:'PULANG MODAL',
      margin_tipis:'NIPIS',
      modal_resep_label:'Kos (resipi)',
      modal_belum_ada_resep:'Kos: tiada resipi lagi',
      harga_bahan_belum_lengkap:'harga bahan belum lengkap',
      untung_per_porsi:'Untung',
      alasan_tidak_tercatat:'Tidak direkodkan',
      staf_tidak_tercatat:'Tidak direkodkan',
      alasan_batal_order:'Sebab Batal Pesanan',
      belum_ada_harga:'Belum ada harga',
      tombol_harga_bahan:'Harga',
      bos_wa_addon_halo:'Hai, nak tambah',
      bos_wa_addon_kode:'Kod',
      bos_wa_addon_paket:'Pakej',
      bos_wa_addon_bayar:'Sudah pindahan ya',
      lap_judul:'LAPORAN',
      lap_tanggal:'Tarikh',
      lap_omset:'Jualan',
      lap_order:'Pesanan',
      lap_modal:'Kos',
      lap_laba_kotor:'Untung Kasar',
      lap_biaya:'Perbelanjaan',
      lap_laba_bersih:'Untung Bersih',
      lap_tunai:'Tunai',
      lap_transfer:'Pindahan',
      lap_menu_laku:'Menu Laris',
      lap_batal:'Batal',
      sup_judul:'Pembekal (Supplier)',
      sup_tambah_btn:'+ Pembekal',
      sup_tambah_judul:'Tambah Pembekal',
      sup_edit_judul:'Ubah Pembekal',
      sup_nama:'Nama Pembekal',
      sup_nama_ph:'Contoh: Pembekal Ayam Segar',
      sup_hp:'No. HP / Telefon',
      sup_hp_ph:'Contoh: 0123456789',
      sup_alamat:'Alamat',
      sup_alamat_ph:'Alamat pembekal (pilihan)',
      sup_catatan:'Nota',
      sup_catatan_ph:'Nota tambahan (pilihan)',
      sup_aktif:'Aktif',
      sup_nonaktif:'Tidak aktif',
      sup_nonaktifkan_btn:'Nyahaktif',
      sup_aktifkan_btn:'Aktifkan',
      sup_kosong:'Belum ada pembekal. Tambah dengan butang + Pembekal.',
      sup_nama_wajib:'Nama pembekal wajib diisi.',
      sup_simpan_ok:'Data pembekal disimpan.',
      sup_status_ok:'Status pembekal dikemas kini.',
      sup_konfirm_nonaktif:'Nyahaktifkan pembekal ini?',
      sup_konfirm_aktifkan:'Aktifkan semula pembekal ini?',
      pmb_judul:'Pembelian Bahan',
      pmb_tambah_btn:'+ Rekod Pembelian',
      pmb_modal_judul:'Rekod Nota Pembelian Bahan',
      pmb_supplier_lbl:'Pembekal',
      pmb_pilih_supplier:'-- Pilih pembekal --',
      pmb_semua_supplier:'Semua Pembekal',
      pmb_tanggal_lbl:'Tarikh',
      pmb_daftar_bahan_lbl:'Senarai Bahan',
      pmb_pilih_bahan:'-- Pilih bahan --',
      pmb_qty_lbl:'Kuantiti',
      pmb_harga_lbl:'Harga / satuan',
      pmb_subtotal_lbl:'Jumlah',
      pmb_tambah_baris:'+ Tambah Baris Bahan',
      pmb_total_lbl:'Jumlah Keseluruhan',
      pmb_catatan_lbl:'Nota',
      pmb_catatan_ph:'No. resit / nota (pilihan)',
      pmb_rata_hint:'Harga beli bahan dikemas kini ikut purata berwajaran (stok lama + pembelian baharu), dan kos resipi dikira semula automatik.',
      pmb_simpan_btn:'Simpan Nota',
      pmb_simpan_ok:'Nota pembelian disimpan. Stok & kos bahan dikemas kini.',
      pmb_kosong:'Belum ada nota pembelian.',
      pmb_status_aktif:'Aktif',
      pmb_status_batal:'Batal',
      pmb_batal_btn:'Batalkan',
      pmb_batal_modal_judul:'Batalkan Nota Pembelian',
      pmb_batal_alasan_lbl:'Sebab Pembatalan',
      pmb_batal_alasan_ph:'Contoh: Salah kira / salah harga',
      pmb_batal_alasan_wajib:'Sebab pembatalan wajib diisi.',
      pmb_batal_konfirm_btn:'Sahkan Batal',
      pmb_batal_ok:'Nota pembelian dibatalkan. Stok & harga beli dipulihkan.',
      pmb_batal_info:'Stok bahan akan ditolak semula dan harga beli kembali seperti sebelum nota ini.',
      pmb_err_supplier:'Sila pilih pembekal dahulu.',
      pmb_err_item:'Tambah sekurang-kurangnya 1 bahan pembelian.',
      pmb_err_duplikat:'Bahan yang sama tidak boleh dipilih dua kali dalam satu nota.',
      pmb_err_qty:'Kuantiti mesti lebih daripada 0.',
      pmb_err_harga:'Harga satuan tidak sah.',
      pmb_jenis_masuk:'Pembelian',
      pmb_jenis_batal:'Batal Beli',
      pmb_filter_dari:'Dari',
      pmb_filter_sampai:'Hingga',
      pmb_sup_belum_ada:'Tambah pembekal aktif dahulu sebelum merekod pembelian.',
      pmb_bahan_belum_ada:'Tambah bahan dahulu sebelum merekod pembelian.'
    },
    id: {
      app_nama:'KasirMudah', masuk:'Masuk', keluar:'Keluar', batal:'Batal', hapus:'Hapus', edit:'Edit', tambah:'Tambah', simpan:'Simpan', cari:'Cari', tampilkan:'Tampilkan', refresh:'Refresh', print:'Print', salin:'Salin', kirim:'Kirim', tutup:'Tutup', lanjut:'Lanjut', kembali:'Kembali', pilih:'Pilih', belum_pilih:'Belum pilih', belum_ada:'Belum ada', loading:'Memuat...', offline:'OFFLINE', gagal:'Gagal', berhasil:'Berhasil', menghubungkan:'Menghubungkan...',
      bos:'Pemilik', kasir:'Kasir', pelayan:'Pelayan', dapur:'Dapur', semua_peran:'Semua Peran',
      masuk_bos:'Masuk Pemilik', masuk_kasir:'Masuk Kasir', masuk_pelayan:'Masuk Pelayan', masuk_dapur:'Masuk Dapur',
      pilih_pelayan:'Pilih Pelayan', pilih_kasir:'Pilih Kasir', pilih_meja:'Pilih Meja', pilih_peran:'Pilih Peran', kamu_sebagai:'Anda sebagai',
      kode_warung:'Kode Toko', pin_4_angka:'PIN 4 angka', pin_salah:'PIN salah!', pin_baru:'PIN Baru 4 angka', ganti_pin:'Ganti PIN', ganti_pin_bos:'Ganti PIN Pemilik', lupa_pin:'Lupa PIN?', reset_pin_simpan:'Simpan PIN Baru',
      dashboard:'Dashboard', rakit:'Kelola Menu', pengaturan:'Pengaturan / QR', log:'Log', log_aktivitas:'Log Aktivitas', tanggal:'Tanggal', hari_ini:'Hari Ini', dari:'Dari', sampai:'Sampai', rentang:'Rentang', sehari_sebelumnya:'Sehari Sebelumnya', bulan_ini:'Bulan Ini', bulan_lalu:'Bulan Lalu', belum_selesai:'Belum Selesai',
      omset_dipilih:'Penjualan Terpilih', modal:'Modal', untung_kotor:'Laba Kotor', untung_bersih:'Laba Bersih', biaya:'Biaya', gaji:'Gaji', sewa:'Sewa', listrik_gas:'Listrik + Gas', lainnya:'Lainnya', simpan_biaya:'Simpan Biaya', target_harian:'Target Harian', kas_awal:'Kas Awal', kas_fisik:'Kas Fisik (Tutup Shift)', kas_awal_akhir:'Kas Awal / Akhir', simpan_kas:'Simpan Kas', cara_bayar:'Cara Bayar', tunai:'Tunai', qris:'QRIS', transfer:'Transfer',
      cari_order:'Cari Pesanan', tampil_semua:'Tampilkan Semua', untung_menu:'Laba Per Menu', laporan_tidak_hapus:'Tidak bisa dihapus.',
      menu:'Menu', meja:'Meja', staf:'Staf', nama_menu:'Nama Menu', harga_jual:'Harga Jual', nama_meja:'Nama Meja', nama_staf:'Nama Staf',
      sst:'Service Charge', stok:'Stok', stok_habis:'HABIS', stok_ada:'Ada', stok_mau_habis:'MAU HABIS', tambah_stok:'+Stok',
      uang_bayar:'Uang Bayar', uang_kurang:'Uang kurang!', isi_uang_bayar:'Isi uang bayar dulu', kembalian:'Kembalian', lunas:'Lunas', lunaskan:'Lunaskan', memproses:'Memproses...', mengirim:'Mengirim...', struk:'Struk', diskon_menu:'Diskon Menu', subtotal:'Subtotal', total:'Total', estimasi_total:'Estimasi Total', bayar:'Bayar', terima_kasih:'Terima kasih atas kunjungan Anda.',
      keranjang:'Keranjang', keranjang_kosong:'Keranjang kosong', kirim_order:'Kirim Pesanan', order_terkirim:'Pesanan terkirim ke Dapur & Kasir.', masak_selesai:'Masak Selesai', masak:'Masak', antar:'Antar', status_order_aktif:'Status Pesanan Aktif', belum_ada_order_aktif:'Belum ada pesanan aktif.', belum_ada_order_meja:'Belum ada pesanan. Menunggu Pelayan.', belum_ada_order_dapur:'Belum ada pesanan untuk dapur ini.', menunggu_data_dapur:'Menunggu data dapur...',
      keluar_paksa:'Keluar Paksa', dikeluarkan_bos:'Anda dikeluarkan oleh Pemilik. Silakan hubungi Pemilik.', lisensi_tidak_aktif:'Lisensi Tidak Aktif',
      bahasa:'Bahasa', pilih_bahasa:'Pilih Bahasa', mata_uang:'Mata Uang', info_bahasa_staf:'Bahasa ikut perangkat ini. Mata uang ikut toko, Pemilik yang atur di Pengaturan Pemilik.', warung_di:'Toko ini di',
      grafik_7_hari:'Grafik 7 Hari', jam_ramai:'Jam Ramai', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Menu Tidak Laku', staf_rajin:'Staf Rajin', order_terbaru:'Pesanan Terbaru', laporan:'Laporan', arsip:'Arsip', hapus_30_hari:'Hapus >30 Hari', cek_otomatis:'Cek Otomatis', cetak_qr:'Cetak QR - Peran + Katalog Per Meja', print_semua_qr:'Print Semua QR', refresh_qr:'Refresh QR', rata_per_order:'Rata-rata / Pesanan', total_porsi:'Total Porsi',
      daftar_baru:'Daftar Baru', masuk_lagi:'Masuk Lagi', email_gmail:'Email Gmail', nama_warung:'Nama Restoran / Toko', email_dulu:'Email yang dulu daftar', kirim_otp:'Kirim OTP ke Email', kode_otp:'Kode OTP 6 angka', verifikasi_masuk:'Verifikasi & Masuk', trial_14:'Trial 14 hari gratis.', trial_habis_perpanjang:'Trial habis? Perpanjang', isi_email:'Isi email dulu', otp_dikirim:'OTP dikirim ke ',
      kasir_restoran:'Kasir Restoran', masa_trial_habis:'Masa Trial Habis', perpanjang_lanjut:'Perpanjang untuk lanjut pakai kasir.', kod_warung:'KODE TOKO', satu_bulan:'1 Bulan', satu_tahun:'1 Tahun', cek_status:'Cek Status', bayar_qr:'Bayar via QR di atas, lalu pilih paket. Tunggu persetujuan, lalu Cek Status.', belum_login:'- belum login -',
      tersambung:'Tersambung', pin_wajib_4:'PIN wajib 4 angka!', hemat_diskon:'Hemat dari diskon menu', diskon_tambahan:'Diskon Tambahan - misal voucher', diskon_split:'Diskon Tambahan Split', pas:'Pas', kurang:'Kurang', terkunci_qr:'Terkunci QR', ganti_akun:'Ganti Akun', coba_lagi:'Coba Lagi', lisensi_kedaluwarsa:'Lisensi Kedaluwarsa', pilih_dapurmu:'Pilih Dapurmu', order_offline:'Pesanan disimpan OFFLINE! Akan terkirim saat online.', pilih_nama_dulu:'Pilih nama pelayan dulu!', pilih_meja_dulu:'Pilih meja dulu!', tambah_menu:'+ Pesan', print_ini:'Print Ini', menampilkan:'Menampilkan', omset_rentang:'Omzet Rentang',
      pajak_sst_ppn:'Pajak (PPN) & Service Charge', negara_label_pajak:'Negara / Label Pajak', pajak_auto:'Otomatis (Rp = PPN, RM = SST)', pajak_custom:'Tulis Sendiri', label_pajak:'Label Pajak', persen_pajak:'% Pajak (PPN)', persen_service:'% Service Charge', pajak_termasuk:'Harga menu sudah termasuk pajak', service_dine_only:'Service charge hanya untuk Makan di Tempat (Dine-In)', simpan_pajak:'Simpan Pengaturan Pajak', pajak_nonaktif:'Pajak: Nonaktif (0%)',
      service_charge:'Service Charge', catatan:'Catatan', catatan_placeholder:'Catatan dapur (mis: pedas, es sedikit)', pindah_meja:'Pindah Meja', pilih_meja_tujuan:'Pilih meja tujuan:', pindahkan:'Pindahkan', split_bill:'Split Bill', bayar_split:'Bayar Split', tutup_shift:'Tutup Shift Kasir', buka_tutup:'Buka / Tutup', modal_laci:'Kas Awal (Modal Laci)', uang_fisik_laci:'Uang Fisik Laci', simpan_hitung_shift:'Simpan & Hitung Shift', salin_laporan_shift:'Salin Laporan Shift', belum_dihitung:'Belum dihitung.',
      pesanan_qr_tunggu:'Pesanan QR Menunggu Persetujuan', hint_pending_qr:'Cek tamu di meja atau bukti bayar dulu sebelum kirim ke Dapur.', terima_ke_dapur:'Terima → Dapur', tolak:'Tolak', menunggu_pelayan:'Menunggu Pelayan', diterima:'Diterima', dimasak:'Dimasak', siap:'Siap', diantar:'Diantar',
      tipe_order:'Tipe Pesanan', dine_in:'Makan di Sini', takeaway:'Bungkus', pilih_varian:'Pilih Varian / Topping', varian_label:'Varian / Topping (opsional)', varian_placeholder:'mis: Biasa:0, Pedas:0, Jumbo:+5000, Telur:+3000',
      katalog_addon:'Katalog - Add-on', beli_katalog:'Beli Katalog - Aktifkan', jam_buka:'Jam Buka', no_wa_warung:'No WA Toko', banner_promo:'Banner Promo', status_warung:'Status Toko', status_buka:'Buka', status_tutup:'Tutup', self_order_label:'QR Pesan Mandiri (Persetujuan Pelayan)', self_order_on:'Aktif (Pelanggan pesan via QR → Disetujui Pelayan)', self_order_off:'Nonaktif (Katalog lihat saja)', qr_bayar_upload:'QR Bayar - Upload Gambar QR', no_rekening:'No Rekening', nama_bank:'Nama Bank', nama_pemilik_rek:'Nama Pemilik Rekening', simpan_pengaturan_katalog:'Simpan Pengaturan Katalog',
      katalog_terkunci:'Katalog Terkunci', katalog_terkunci_desc:'Fitur Katalog ini adalah Add-on berbayar. Pemilik belum mengaktifkan Katalog untuk toko ini.', beli_katalog_dev:'Beli Katalog - Hubungi Developer', cari_menu_ph:'Cari menu...', urut_laris:'Laris', urut_murah:'Termurah', urut_az:'A-Z', semua:'Semua', sembunyi_habis_off:'Sembunyikan Habis: OFF', sembunyi_habis_on:'Sembunyikan Habis: ON', pesanan_meja_saya:'Pesanan Meja Saya', info_status_tunggu:'Pesanan dengan status ⏳ akan masuk dapur setelah dikonfirmasi pelayan.', menu_tidak_ketemu:'Menu tidak ditemukan.', bayar_info_menu:'Tunjukkan ke kasir setelah makan, atau scan QR jika bayar via QRIS/Transfer.', lihat_qr_bayar:'Lihat QR Bayar', salin_no_rek:'Salin No Rekening', info_warung:'Info Toko', ganti_meja:'Ganti Meja', kirim_pesanan_bar:'Kirim Pesanan →', tambah_ke_pesanan:'+ Tambah ke Pesanan', modal_qr_judul:'Pesanan Anda (Persetujuan Pelayan)', modal_qr_sub:'Pesanan akan dicek & disetujui oleh pelayan terlebih dahulu sebelum dimasak di dapur.', nama_pemesan_lbl:'Nama Pemesan (agar pelayan mudah cek di meja)', nama_pemesan_ph:'Misal: Andi / Baju Merah', rencana_bayar_lbl:'Rencana Pembayaran', bayar_di_kasir:'Bayar di Kasir (setelah makan)', klaim_qris:'Sudah Scan QRIS / Transfer (Cek Pelayan)', kirim_ke_pelayan:'Kirim ke Pelayan', tambah_menu_lain:'Tambah Menu Lain', pesan_qr_terkirim:'Pesanan terkirim! Silakan tunggu pelayan menyetujui pesanan Anda.', tidak_perlu_kembalian:'tidak perlu kembalian. Tekan Lunas setelah pembayaran diterima.',
      hanya_selesai:'Omzet = pesanan SELESAI saja.', cari_order_ph:'Meja 1 / Ayam Geprek / Budi...', tpl_makan:'Warung Makan', tpl_kopi:'Warung Kopi', tpl_nol:'Mulai dari Nol', beli_tambah_dapur:'🔒 Tambah Kuota Dapur', beli_tambah_meja:'🔒 Tambah Kuota Meja (+15)', beli_tambah_pelayan:'🔒 Tambah Kuota Pelayan', beli_tambah_kasir:'🔒 Tambah Kuota Kasir', stok_awal_ph:'Stok (default 0)', diskon_ph:'Diskon % (0)', gambar_url_ph:'URL Gambar (opsional)', foto_kompres_info:'Foto otomatis dikompres ke 50KB. Kalau kosong, pakai URL di atas / SVG cantik.', tambah_menu_btn:'Tambah Menu', edit_pin_dapur:'Edit PIN/Dapur', info_qr_note:'Kalau ganti nama dapur, cetak ulang QR. QR Katalog tempel di meja, pembeli tidak bisa ganti toko/meja.', bahasa_hp_info:'Bahasa - ikut perangkat ini (3 saja)', mata_uang_warung_info:'Mata Uang - ikut toko, semua perangkat sama', mata_uang_simbol_ph:'Tulis sendiri: S$ / B$ / dll', ada_sen:'Ada sen - RM 30.00', tidak_sen:'Tidak ada sen - Rp 30000', simpan_mata_uang:'Simpan Mata Uang Toko', varian_opsional:'Varian / Topping (opsional):', simpan_pajak_ok:'Pengaturan Pajak disimpan & disinkronkan ke Kasir.', katalog_aktif_status:'Katalog: AKTIF', katalog_belum_status:'Katalog: BELUM AKTIF - Beli dulu untuk buka', katalog_simpan_ok:'Pengaturan Katalog disimpan', katalog_qr_dimuat:'QR Bayar dimuat, klik Simpan Pengaturan Katalog', baru:'Baru', selesai:'Selesai',
      hemat_judul:'Mode Hemat / Lite Mode', hemat_desc:'Kurangi beban database dengan melewati status perantara (Masak / Antar) & log rutin (Lunas / Terima QR).', hemat_aktif_lbl:'Aktifkan Mode Hemat (Disarankan)', hemat_simpan:'Simpan Pengaturan Mode Hemat', hemat_simpan_ok:'Pengaturan Mode Hemat disimpan & disinkronkan.', hemat_status_on:'Status: AKTIF (Hemat beban database ~40-60%)', hemat_status_off:'Status: PENUH (Semua status Masak/Antar & semua log aktif)',
      rekap_arsip_45:'Rekap & Arsip >45 Hari', rekap_bulanan_arsip:'Rekap Omzet Bulanan (Arsip)', belum_ada_arsip:'Belum ada rekap arsip bulanan.', siap_arsip_45:'pesanan >45 hari siap direkap & diarsip', auto_arsip_info:'Auto-arsip aktif: pesanan >45 hari diringkas & diarsip otomatis saat Pemilik dibuka online.', auto_arsip_selesai:'Auto-arsip selesai:',
      tambah_fitur:'Tambah Kuota & Add-on', tambah_fitur_desc:'Tambah meja atau staf jika kuota habis.', tambah_meja:'Tambah Kuota Meja', tambah_pelayan:'Tambah Kuota Pelayan', tambah_dapur:'Tambah Kuota Dapur', tambah_kasir:'Tambah Kuota Kasir',
      export_csv_harian:'Export CSV Tanggal', export_csv_rentang:'Export CSV Rentang', export_csv_bulanan:'Export CSV Bulanan', nota_grup:'Nota',
      ruang_stok:'Stok', stok_ringkasan_habis:'Habis', stok_ringkasan_menipis:'Menipis (1-5)', stok_ringkasan_aman:'Aman (>5)',
      stok_status_menipis:'MENIPIS', stok_status_aman:'AMAN', stok_porsi:'porsi',
      cari_stok_ph:'Cari nama menu...', tombol_tambah_stok:'Tambah', tombol_atur_stok:'Atur', lihat_riwayat:'Riwayat',
      panel_tambah_stok:'Tambah Stok', panel_atur_stok:'Atur Stok Fisik', stok_sekarang:'Stok sekarang',
      jumlah_tambah:'Jumlah tambah', stok_hasil_hitung:'Stok hasil hitung fisik', pilih_sebab:'Sebab', tulis_sebab_ph:'Tulis sebab...',
      sebab_beli_pagi:'Beli / Buat pagi', sebab_koreksi_hitung:'Koreksi hitung', sebab_rusak_buang:'Rusak / terbuang', sebab_lainnya:'Lainnya',
      simpan_stok:'Simpan Stok', jenis_stok_awal:'Awal', jenis_stok_masuk:'Masuk', jenis_stok_jual:'Terjual', jenis_stok_retur:'Kembali', jenis_stok_penyesuaian:'Koreksi',
      riwayat_terakhir_stok:'Riwayat Pergerakan Terakhir', riwayat_menu_stok:'Riwayat Menu',
      belum_ada_menu_stok:'Belum ada menu. Tambahkan menu di tab Kelola Menu.', stok_cari_kosong:'Tidak ada menu yang cocok dengan pencarian.',
      belum_ada_riwayat_stok:'Belum ada riwayat pergerakan stok.', stok_jumlah_wajib_pos:'Jumlah tambah harus lebih dari 0.',
      stok_baru_tidak_negatif:'Stok baru tidak boleh negatif.', stok_sebab_wajib:'Sebab wajib diisi.',
      stok_berhasil_disimpan:'Stok berhasil diperbarui.', stok_sisa_label:'Sisa', stok_oleh_label:'Oleh', daftar_stok_menu:'Daftar Stok Menu',
      daftar_bahan:'Daftar Bahan', tombol_bahan_baru:'+ Bahan Baru', cari_bahan_ph:'Cari nama bahan...',
      belum_ada_bahan:'Belum ada bahan. Tambahkan bahan dengan tombol Bahan Baru.', bahan_cari_kosong:'Tidak ada bahan yang cocok dengan pencarian.',
      nama_bahan:'Nama Bahan', nama_bahan_ph:'Contoh: Ayam, Beras', satuan_bahan:'Satuan', satuan_bahan_ph:'Pilih satuan',
      satuan_gram:'gram', satuan_kilo:'kilo', satuan_ml:'ml', satuan_liter:'liter', satuan_pcs:'pcs', satuan_potong:'potong', satuan_biji:'biji',
      stok_awal_bahan:'Stok awal', harga_beli:'Harga beli', harga_beli_opsional:'Harga beli (opsional)',
      panel_bahan_baru:'Bahan Baru', simpan_bahan:'Simpan Bahan', bahan_berhasil_dibuat:'Bahan berhasil ditambahkan.',
      bahan_berhasil_dihapus:'Bahan berhasil dihapus.', bahan_nama_wajib:'Nama bahan wajib diisi.',
      bahan_satuan_wajib:'Pilih satuan bahan dari daftar tetap: gram, kilo, ml, liter, pcs, potong, biji.',
      bahan_satuan_terkunci:'Satuan bahan sudah terkunci dan tidak bisa diubah.',
      bahan_stok_tidak_negatif:'Stok bahan tidak boleh negatif.', bahan_jumlah_wajib_pos:'Jumlah tambah bahan harus lebih dari 0.',
      bahan_harga_tidak_valid:'Harga beli tidak valid.', konfirmasi_hapus_bahan:'Hapus bahan ini?',
      panel_tambah_bahan:'Tambah Bahan', panel_atur_bahan:'Atur Stok Bahan', riwayat_bahan_stok:'Riwayat Bahan',
      tombol_rincian:'Rincian', label_dari_bahan:'Dari bahan', stok_mengikuti_bahan_hint:'Stok menu ini mengikuti bahan.',
      panel_rincian_menu:'Rincian Menu', rincian_tambah_baris:'+ Tambah Bahan',
      rincian_kosong_manual:'Daftar kosong berarti stok porsi diisi manual.',
      rincian_perkiraan_porsi:'Perkiraan porsi tersedia', rincian_pilih_bahan:'-- Pilih bahan --',
      rincian_qty_per_porsi:'Qty / porsi', rincian_simpan:'Simpan Rincian',
      rincian_berhasil_disimpan:'Rincian menu berhasil disimpan.',
      rincian_belum_ada_bahan:'Belum ada bahan. Tambahkan bahan dulu di bagian Daftar Bahan.',
      rincian_qty_wajib_pos:'Qty rincian harus lebih dari 0.', rincian_bahan_wajib:'Pilih bahan pada setiap baris.',
      rincian_satuan_wajib:'Pilih satuan pada setiap baris rincian.',
      rincian_satuan_beda_keluarga:'Satuan rincian harus sekeluarga dengan satuan bahan.',
      rincian_bahan_dobel:'Bahan tidak boleh dobel dalam satu rincian.', rincian_stok_label:'Stok',
      pembatas:'Pembatas', menu_pembatas_label:'Pembatas', berbagi:'Berbagi', menu_berbagi_bahan:'Berbagi bahan', cukup_porsi:'Cukup',
      peringatan_stok_kurang_lanjut:'Peringatan: Stok menu ini tidak cukup. Tetap jual?',
      tombol_kurang_bahan:'Kurang', panel_kurang_bahan:'Kurang Bahan', jumlah_kurang:'Jumlah kurang',
      kurang_bahan_berhasil:'Stok bahan berhasil dikurangi.', kurang_bahan_wajib_pos:'Jumlah kurang harus lebih dari 0.',
      alasan_rusak:'Rusak', alasan_tumpah:'Tumpah', alasan_makan_staf:'Makan staf', alasan_lain_lain:'Lain-lain',
      betulkan_stok:'Betulkan Stok', selisih:'Selisih', buang:'Buang', pengesahan_stok:'Pengesahan kira fizikal',
      pesan_jumlah_tersedia:'Pesan jumlah yang tersedia', sesuaikan_tersedia:'Sesuaikan ke jumlah yang tersedia',
      menu_dikeluarkan_habis:'Menu habis dikeluarkan dari keranjang',
      tampilkan_sisa_katalog:'Tampilkan sisa di katalog', tinggal_sisa:'Tinggal',
      tukar_cara_stok:'Tukar cara stok',
      pengesahan_tukar_ke_resep:'Stok porsi tersisa akan diabaikan dan tidak diubah jadi bahan. Penjualan sesudah ini mengurangi bahan.',
      pengesahan_tukar_ke_porsi:'Bahan tidak lagi dikurangi untuk menu ini. Stok bahan tetap untuk menu lain.',
      isi_rincian_dulu:'Isi rincian dulu.',
      stok_porsi_awal:'Stok porsi awal',
      semak_pagi:'Semak pagi',
      tetap_habis:'Tetap habis',
      masih_bisa_jual:'Masih bisa jual',
      buang_sisa:'Buang sisa',
      lewati:'Lewati',
      stok_minus_peringatan:'Peringatan stok minus',
      kira_porsi:'Kira porsi', kira_resep:'Kira resep',
      pilih_cara_stok:'Pilih cara hitung stok', wajib_pilih_cara_stok:'Pilih Kira porsi atau Kira resep dulu.',
      tandai_habis:'Tandai habis', buka_lagi:'Buka lagi',
      menu_ditandai_habis:'Ditandai habis', tetap_jual:'Tetap jual?',
      konfirmasi_habis_kasir:'Menu ini sedang ditandai habis. Tetap jual?',
      pesan_habis_pelayan:'Menu ini sedang ditandai habis dan tidak bisa dipesan.',
      pesan_habis_pelanggan:'Maaf, menu ini sedang habis.',
      verifikasi_stok_kurang:'Stok tidak cukup saat verifikasi',
      verifikasi_ditandai_habis:'Menu ini sedang ditandai habis',
      verifikasi_tetap_menunggu:'Pesanan tetap menunggu.',
      verifikasi_paksa_konfirmasi:'Peringatan keras: stok tidak cukup atau menu ditandai habis. Paksa verifikasi dan kirim ke Dapur juga?',
      verifikasi_dibatalkan_paksa:'Verifikasi dibatalkan. Pesanan tetap menunggu.',
      terima_grup:'Terima Grup → Dapur',
      tolak_grup:'Tolak Grup',
      nota_grup_tunggu:'Nota Grup',
      daftar_menu_dapur:'Daftar Menu Dapur',
      ruang_grow:'Grow', grow_judul:'Ringkasan Grow',
      grow_omzet_hari_ini:'Omzet Hari Ini', grow_lawan_kemarin:'Lawan Kemarin (Jam Sama)',
      grow_kemarin_label:'Kemarin', grow_kemarin_kosong:'Belum ada data kemarin',
      grow_naik:'Naik', grow_turun:'Turun', grow_sama:'Sama',
      grow_pesanan_hari_ini:'Pesanan Hari Ini', grow_porsi_terjual:'Porsi terjual',
      grow_batal_7_hari:'Batal 7 hari', grow_menu_terlaris:'Menu Terlaris (7 Hari)',
      grow_menu_sepi:'Menu Sepi (14 Hari)', grow_stok_menipis:'Stok Menipis (≤3 Hari)',
      grow_stok_habis:'Stok Habis', grow_bahan_menipis:'Bahan Menipis (≤3 Hari)',
      grow_jam_ramai:'Jam Ramai (14 Hari)', grow_jam_puncak:'Jam paling ramai',
      grow_porsi_label:'porsi', grow_pesanan_label:'pesanan',
      grow_terjual_7_hari:'Terjual 7 hari', grow_laju_hari:'/hari', grow_sisa_hari:'hari lagi',
      grow_kosong_terlaris:'Belum ada penjualan selesai dalam 7 hari terakhir.',
      grow_kosong_sepi:'Tidak ada menu sepi. Semua menu aktif terjual dalam 14 hari terakhir.',
      grow_kosong_stok_menipis:'Tidak ada stok menu yang diperkirakan habis dalam 3 hari.',
      grow_kosong_stok_habis:'Tidak ada menu aktif yang stoknya habis.',
      grow_kosong_bahan_menipis:'Tidak ada bahan yang diperkirakan habis dalam 3 hari.',
      grow_kosong_jam_ramai:'Belum ada pesanan selesai dalam 14 hari terakhir untuk menampilkan jam ramai.',
      grow_saran_judul:'Saran Tindakan', grow_saran_periksa:'Periksa Saran',
      grow_saran_terima:'Terima', grow_saran_abaikan:'Abaikan',
      grow_saran_konfirmasi_abaikan:'Konfirmasi Abaikan', grow_saran_alasan_ph:'Alasan singkat (opsional)...',
      grow_saran_akibat:'Akibat', grow_saran_akibat_diskon:'diskon', grow_saran_persen:'persen',
      grow_saran_akibat_harga:'harga menjadi', grow_saran_akibat_pengingat:'Pengingat saja, tidak mengubah data.',
      grow_saran_kosong:'Belum ada saran baru. Tekan Periksa Saran.',
      grow_saran_riwayat_judul:'10 Keputusan Terakhir', grow_saran_riwayat_kosong:'Belum ada keputusan saran.',
      grow_saran_status_baru:'Baru', grow_saran_status_diterima:'Diterima',
      grow_saran_status_diabaikan:'Diabaikan', grow_saran_status_selesai:'Selesai',
      grow_saran_hasil_dibuat:'saran baru dibuat', grow_saran_hasil_dilewati:'dilewati',
      grow_saran_alasan_label:'Alasan', grow_saran_berhasil_diterima:'Saran diterima dan dijalankan.',
      grow_saran_berhasil_selesai:'Pengingat ditandai selesai.', grow_saran_berhasil_diabaikan:'Saran diabaikan.',
      grow_saran_aksi_tidak_dikenal:'Aksi tidak dikenali.',
      grow_saran_badge_ai:'AI',
      grow_briefing_judul:'Briefing Pagi',
      grow_briefing_kosong:'Briefing pagi belum tersedia. Dibuat otomatis sekitar jam 2 pagi bila kedai ada jualan kemarin.',
      grow_briefing_kemarin:'Keadaan Kemarin',
      grow_briefing_prioritas:'Satu Prioritas Hari Ini',
      grow_briefing_angka:'Satu Angka yang Dijaga',
      grow_briefing_saya_buat:'Saya buat',
      grow_briefing_tidak_cocok:'Tidak cocok',
      grow_briefing_respon_tersimpan:'Jawaban disimpan.',
      grow_briefing_respon_buat_ok:'Ditandai: Saya buat',
      grow_briefing_respon_tidak_ok:'Ditandai: Tidak cocok',
      grow_briefing_hasil_judul:'Hasil Saran 7 Hari Lalu',
      grow_briefing_demo_badge:'Contoh dari kedai demo',
      grow_briefing_demo_info:'Saran kedai sendiri muncul sesudah 3 hari jualan.',
      grow_briefing_hari_jualan:'Hari jualan tercatat',
      grow_mingguan_judul:'Laporan Mingguan',
      grow_mingguan_kosong:'Laporan mingguan belum tersedia.',
      grow_mingguan_sorotan:'Sorotan Minggu Ini',
      grow_select_judul:'Pilih Masalah (SELECT)',
      grow_select_paling_penting:'Paling penting hari ini',
      grow_select_masuk:'Buka →',
      grow_select_tingkat:'Langkah',
      grow_select_tidak_cocok:'Tidak cocok',
      grow_select_kembali:'Kembali',
      grow_select_mula_semula:'Pilih masalah lain',
      grow_select_saya_buat:'Saya buat',
      grow_select_perkiraan:'Perkiraan hasil (RM)',
      grow_select_usaha:'Usaha',
      grow_select_usaha_ringan:'Ringan',
      grow_select_usaha_sedang:'Sedang',
      grow_select_modal:'Modal (RM)',
      grow_select_risiko:'Risiko',
      grow_select_sesi_habis:'Sesi habis (30 menit). Silakan pilih ulang.',
      grow_select_tersimpan:'Keputusan SELECT disimpan.',
      grow_lock_badge:'Fitur Pro / Add-on',
      grow_lock_judul:'Grow + SELECT terkunci untuk kedai ini',
      grow_lock_desc:'Lihat ringkasan harian, briefing pagi, saran tindakan, dan jalur SELECT dari data kedai Anda sendiri.',
      grow_lock_addon_lbl:'Add-on Grow',
      grow_lock_paket_lbl:'Termasuk di paket',
      grow_lock_per_bln:'/ bulan',
      grow_lock_beli_addon:'Beli Add-on Grow',
      grow_lock_naik_paket:'Naik ke',
      grow_lock_lihat_contoh:'Lihat Contoh',
      grow_onboard_badge:'Mode Awal',
      grow_onboard_judul:'Siapkan kedai agar Grow mulai bekerja',
      grow_onboard_desc:'Grow menampilkan briefing dan saran nyata setelah data penjualan cukup.',
      grow_onboard_s1_judul:'1. Isi menu',
      grow_onboard_s1_desc:'Tambahkan nama menu, harga jual, dan modal.',
      grow_onboard_s1_btn:'Buka Kelola Menu',
      grow_onboard_s2_judul:'2. Isi stok',
      grow_onboard_s2_desc:'Isi stok menu dan bahan agar Grow bisa memantau stok menipis.',
      grow_onboard_s2_btn:'Buka Stok',
      grow_onboard_s3_judul:'3. Catat penjualan',
      grow_onboard_s3_desc:'Catat pesanan di Kasir minimal',
      grow_onboard_hari:'hari',
      grow_demo_tutup:'Tutup contoh',
      grow_demo_lanjut:'Lihat Pilihan →',
      grow_demo_kembali:'← Kembali',
      grow_demo_langkah_1:'Langkah 1/3 • Masalah',
      grow_demo_langkah_2:'Langkah 2/3 • Pilihan',
      grow_demo_langkah_3:'Langkah 3/3 • Hasil',
      grow_demo_menu_asli:'Memakai nama menu kedai Anda',
      grow_demo_menu_umum:'Memakai contoh kedai makan Malaysia',
      grow_demo_tambahan_bln:'Perkiraan tambahan untung / bulan',
      grow_demo_kembali_awal:'Kembali ke Panduan Awal',
      menu_contoh_badge:'Contoh',
      menu_contoh_pasang:'Pasang Menu Contoh',
      menu_contoh_hapus:'Hapus Menu Contoh',
      menu_contoh_ok:'menu contoh dipasang.',
      menu_contoh_sudah:'Menu contoh sudah terpasang.',
      menu_contoh_hapus_ok:'menu contoh dihapus.',
      menu_contoh_kosong:'Tidak ada menu contoh untuk dihapus.',
      menu_contoh_konfirm_hapus:'Hapus semua menu contoh saja? Menu buatan Anda tidak disentuh.',
      panduan_judul:'Panduan Setup Toko',
      panduan_sub:'5 langkah menuju order pertama',
      panduan_tutup:'Tutup panduan',
      panduan_s1:'Isi menu atau pasang contoh',
      panduan_s2:'Atur meja',
      panduan_s3:'Tambah staf + PIN',
      panduan_s4:'Atur pajak dan QR bayar',
      panduan_s5:'Coba order pertama',
      panduan_btn_meja_cepat:'Bikin Meja 1-5',
      panduan_meja_ok:'meja berhasil dibuat.',
      panduan_meja_sudah:'Meja 1-5 sudah lengkap.',
      panduan_btn_staf:'Tambah Staf',
      panduan_btn_pengaturan:'Buka Pengaturan',
      panduan_btn_kasir:'Buka Kasir',
      panduan_btn_kelola:'Kelola Menu',
      panduan_selesai:'Semua langkah selesai!',
      cabang_judul:'Cabang',
      cabang_btn_bikin:'Bikin Cabang Baru',
      cabang_nama_ph:'Nama cabang',
      cabang_email_ph:'Email bos cabang',
      cabang_simpan:'Buat Cabang',
      cabang_aktif:'Aktif',
      cabang_setup:'Setup',
      cabang_setup_banner_judul:'Cabang ini masih status Setup',
      cabang_setup_banner_isi:'Kamu bisa atur menu, meja, dapur & staf. Order dan katalog publik belum bisa diterima sampai paket diaktifkan.',
      cabang_setup_banner_btn:'Aktifkan Cabang',
      cabang_bayar_judul:'Tagihan Cabang',
      cabang_bayar_sub:'Pilih paket bulanan atau tahunan untuk cabang ini.',
      cabang_bayar_induk:'Induk',
      cabang_bayar_info_setup:'Status cabang: Setup. Aktif +30 hari (bulanan) atau +365 hari (tahunan) sejak disetujui admin.',
      cabang_bayar_info_aktif:'Cabang aktif — perpanjangan tetap pakai harga cabang.',
      cabang_bayar_sec_bulanan:'1. Pilih Paket Bulanan Cabang',
      cabang_bayar_sec_tahunan:'Pilih Paket Tahunan Cabang',
      cabang_paket_starter:'Paket Starter',
      cabang_paket_pro:'Paket Pro',
      cabang_paket_atas:'Paket Atas',
      cabang_bayar_bulan:'bulan',
      cabang_bayar_tahun:'tahun',
      cabang_bayar_status_setup:'Status: Setup (belum aktif)',
      cabang_kosong:'Belum ada cabang lain.',
      cabang_info_salin:'Menyalin menu, dapur, pengaturan pajak & Meja 1-5 (tanpa staf, PIN, order, stok).',
      cabang_ok:'Cabang berhasil dibuat:',
      ringkasan_omzet_hari_ini:'Omzet Hari Ini',
      ringkasan_transaksi_hari_ini:'Transaksi Hari Ini',
      ringkasan_menu_terlaris:'Menu Terlaris',
      ringkasan_stok_mau_habis:'Stok Mau Habis',
      ringkasan_vs_kemarin:'vs kemarin',
      ringkasan_kemarin_nol:'Kemarin 0',
      ringkasan_belum_transaksi:'Belum ada transaksi hari ini',
      ringkasan_pesanan_selesai:'pesanan selesai',
      ringkasan_terjual:'terjual',
      ringkasan_stok_aman:'Stok aman',
      ringkasan_menu_perlu_isi:'menu perlu diisi (≤5)',
      pesanan:'Pesanan',
      kds_pesanan:'KDS Pesanan',
      bersihkan_cache:'Bersihkan Cache',
      data_per:'Data per',
      terkunci_coba_lagi:'Terkunci. Coba lagi',
      detik:'detik',
      trial_habis_order:'Trial habis, tidak bisa kirim order',
      gagal_cek_lisensi:'Gagal cek lisensi',
      mode_offline_saja:'Mode Offline (Tampilan Saja)',
      mode_offline_dapur_desc:'Sambungkan internet untuk verifikasi lisensi sebelum membuka dapur.',
      mode_offline_pelayan_desc:'Sambungkan internet untuk verifikasi lisensi sebelum mulai melayani.',
      toko_label:'Toko',
      order_selesai_terkunci:'Order selesai terkunci, tidak bisa diubah statusnya.',
      aktif_label:'aktif',
      batal_label:'batal',
      gagal_muat_server:'Offline / Gagal muat pesanan server',
      jaringan_putus:'Jaringan putus',
      offline_tag:'(Offline)',
      menu_v_label:'Menu v',
      gagal_tolak_order:'Gagal menolak pesanan.',
      kasir_title_page:'Kasir - KasirMudah',
      pelayan_title_page:'Pelayan - KasirMudah',
      dapur_title_page:'Dapur - KasirMudah',
      menu_title_page:'Menu Digital',
      warung_default:'Warung',
      absen:'Absen',
      absen_staf:'Absen Staf',
      absen_sub:'Pilih nama, masukkan PIN 4 angka, lalu tekan Masuk atau Pulang.',
      pin_staf_4:'PIN Staf (4 angka)',
      absen_masuk_btn:'Masuk',
      absen_pulang_btn:'Pulang',
      absen_pilih_staf_dulu:'Pilih nama staf terlebih dahulu.',
      absen_masuk_ok:'Absen masuk tercatat',
      absen_pulang_ok:'Absen pulang tercatat',
      absen_pukul:'pukul',
      gagal_absen:'Gagal memproses absensi.',
      belum_ada_staf:'Belum ada data staf',
      jam_singkat:'jam',
      mnt_singkat:'mnt',
      jadwal_hari_ini:'Jadwal Hari Ini',
      memuat_jadwal:'Memuat jadwal...',
      staf_dijadwalkan:'staf dijadwalkan',
      tidak_ada_jadwal:'Tidak ada jadwal kerja hari ini.',
      gagal_muat_jadwal:'Gagal memuat jadwal hari ini.',
      buat_order:'Buat Pesanan',
      gabung_meja:'Gabung Meja',
      pilih_meja_tipe:'Pilih Meja & Tipe Pesanan',
      keranjang_dapur:'Keranjang Pesanan ke Dapur',
      hp_loyalty_opt:'No. HP Loyalty (opsional)',
      hp_contoh_ph:'Contoh: 0123456789',
      cek_poin:'Cek Poin',
      loyalty_kosongkan_hint:'Kosongkan jika tidak kumpul poin.',
      tukar_poin_potongan:'Tukar Poin Jadi Potongan',
      min_label:'Min',
      loyalty_isi_hp:'Isi nomor HP pelanggan dulu.',
      loyalty_mengecek:'Mengecek saldo poin...',
      loyalty_pelanggan_baru:'Pelanggan baru',
      loyalty_saldo:'Saldo',
      loyalty_poin:'poin',
      loyalty_kunjungan:'kunjungan',
      gagal_cek_poin:'Gagal cek saldo poin.',
      loyalty_min_tukar:'Minimal tukar',
      loyalty_saldo_kurang:'Saldo poin tidak cukup',
      loyalty_tukar_btn:'Tukar',
      loyalty_potongan:'potongan',
      gabung_min_2:'Pilih minimal 2 meja yang ada order aktif:',
      gabung_nama_opt:'Nama Tagihan Gabungan (opsional)',
      gabung_nama_ph:'Otomatis: Meja 1 + Meja 2',
      gabungkan:'Gabungkan',
      gabung_min_2_err:'Pilih minimal 2 meja untuk digabung.',
      menggabung:'Menggabung...',
      gagal_gabung:'Gagal menggabung meja.',
      gagal_pisah:'Gagal memisahkan meja.',
      tidak_ada_meja_lain:'Tidak ada meja lain tersedia.',
      struk_offline_warn:'Peringatan: Mode offline — harga per',
      struk_tersalin:'Struk tersalin!',
      struk_gagal_salin:'Gagal menyalin struk.',
      kirim_rawbt_info:'Mengirim ke aplikasi RawBT (Printer Thermal Android). Jika tidak terbuka, pakai tombol Print atau Salin.',
      bayar_campur_belum_pas:'Total bayar campur belum pas dengan',
      bayar_campur_harus_pas:'Total bayar campur harus pas dengan',
      bayar_campur_sisa:'Sisa',
      bayar_campur_online_err:'Bayar Campur butuh koneksi online agar rincian tersimpan.',
      gagal_bayar:'Gagal memproses pembayaran.',
      gagal_split:'Gagal memproses Split Bill.',
      lunas_offline_msg:'lunas OFFLINE! Akan terkirim pas online.',
      gagal_verif:'Gagal verifikasi.',
      gagal_verif_paksa:'Gagal verifikasi paksa.',
      gagal_verif_grup:'Gagal verifikasi grup.',
      gagal_verif_paksa_grup:'Gagal verifikasi paksa grup.',
      gagal_tolak_grup:'Gagal menolak grup pesanan.',
      nav_bayar:'Bayar',
      nav_shift:'Shift',
      bayar_meja_tab:'Bayar Meja',
      pilih_menu_title:'Pilih Menu',
      item_label:'item',
      lanjut_bayar_online:'Lanjutkan Pembayaran Online',
      hp_loyalty_menu_lbl:'No. HP (opsional, untuk kumpul poin loyalty)',
      bayar_online:'Pembayaran Online',
      bayar_online_sub:'Selesaikan pembayaran sebelum waktu habis.',
      bayar_online_menyiapkan:'Menyiapkan pembayaran...',
      bayar_online_scan_qr:'Scan QR di atas dengan aplikasi e-wallet atau mobile banking Anda.',
      bayar_sekarang:'Bayar Sekarang',
      bayar_online_auto_cek:'Halaman ini otomatis mengecek status pembayaran setiap 4 detik.',
      bayar_online_menunggu:'Menunggu konfirmasi pembayaran...',
      bayar_di_kasir_btn:'Bayar di Kasir',
      gagal_buat_bayar_online:'Gagal membuat pembayaran online. Anda dapat bayar langsung di kasir.',
      lanjut_bayar_kasir_alert:'Silakan lanjutkan pembayaran langsung di kasir. Pesanan Anda sudah tercatat.',
      qr_tidak_tersedia:'QR tidak tersedia',
      ref_label:'Ref',
      pembayaran_diterima_judul:'Pembayaran diterima, pesanan masuk dapur',
      pembayaran_diterima_desc:'Terima kasih! Pesanan Anda sedang diproses.',
      lihat_pesanan:'Lihat Pesanan',
      waktu_bayar_habis_judul:'Waktu bayar habis, pesanan dibatalkan',
      waktu_bayar_habis_desc:'Silakan buat pesanan baru jika masih ingin memesan.',
      pesan_lagi:'Pesan Lagi',
      bayar_gagal_judul:'Pembayaran gagal',
      bayar_gagal_desc:'Silakan pesan ulang atau bayar langsung di kasir.',
      bayar_dulu_banner:'Bayar dulu, langsung masuk dapur',
      tunggu_pelayan_banner:'Tunggu pelayan sahkan',
      bayar_dulu_info:'Bayar dulu, langsung masuk dapur setelah pembayaran diterima.',
      modal_qr_judul_online:'Pesanan Anda (Bayar Online)',
      modal_qr_sub_online:'Bayar dulu, langsung masuk dapur.',
      lanjut_ke_pembayaran:'Lanjut ke Pembayaran',
      loyalty_belanja:'Belanja',
      siapkan_tagihan_server:'Menyiapkan tagihan dari server...',
      sesi_meja_hilang:'Sesi meja tidak ditemukan. Anda dapat melanjutkan pembayaran langsung di kasir.',
      bayar_online_bermasalah:'Pembayaran online sedang bermasalah',
      coba_atau_kasir:'Coba lagi atau bayar di kasir.',
      menunggu_bayar:'Menunggu Bayar',
      stok_habis_list_prefix:'Menu berikut sudah habis',
      stok_kurang_list_prefix:'Stok tidak mencukupi',
      maaf_prefix:'Maaf,',
      keranjang_tetap_simpan:'Keranjang Anda tetap tersimpan.',
      menu_ini_label:'menu ini',
      sudah_habis_label:'sudah habis',
      stok_label:'stok',
      tidak_mencukupi_label:'tidak mencukupi',
      menu_tidak_ditemukan_prefix:'Menu',
      menu_tidak_ditemukan_suffix:'tidak ditemukan. Hapus dari keranjang dan pilih ulang.',
      opt_label:'opt',
      ink_label:'ink',
      laporan_batal:'Laporan Batal',
      batal_per_alasan:'Per Alasan',
      batal_per_staf:'Per Staf Pembatal',
      harga_beli_per_satuan:'Harga beli per satuan bahan (opsional, contoh: per kilo / per liter)',
      rincian_perkiraan_modal:'Modal otomatis dari resep',
      rincian_tambah_bahan:'Tambah Bahan',
      bos_page_title:'Pemilik - KasirMudah',
      perpanjang_page_title:'Perpanjang - KasirMudah',
      tambahan_page_title:'Tambah Kuota & Add-on - KasirMudah',
      bos_backoffice_chip:'Backoffice',
      bos_bersihkan_cache:'Bersihkan Cache',
      bos_membersihkan:'Membersihkan...',
      bos_cache_dibersihkan:'Cache lokal berhasil dibersihkan & data dimuat ulang.',
      bos_cache_gagal:'Gagal bersihkan cache',
      bos_data_per:'Data per',
      bos_cache_versi_menu:'Versi menu:',
      bos_cache_judul:'Cache & Versi Menu',
      bos_refresh_data:'Refresh Data',
      bos_ringkasan_aria:'Ringkasan hari ini',
      bos_menyimpan:'Menyimpan...',
      bos_menghapus:'Menghapus...',
      bos_belum_tersimpan:'Belum tersimpan, coba lagi',
      bos_tidak_ada_internet:'Tidak ada koneksi internet. Belum tersimpan, coba lagi.',
      bos_terjadi_kesalahan:'Terjadi kesalahan',
      bos_sesi_habis:'Sesi Pemilik habis, silakan login lagi',
      bos_kuota_penuh_lbl:'Kuota penuh',
      bos_kuota_sudah_penuh:'Kuota sudah penuh.',
      bos_tanya_tambah_kuota:'Tambah kuota sekarang?',
      bos_trial_habis_tambah:'Trial habis, tidak bisa menambah data baru',
      bos_data_offline_terkirim:'data offline terkirim.',
      bos_salin_ok:'Tersalin!',
      bos_salin_gagal_auto:'Gagal menyalin otomatis. Gunakan tombol Print atau WhatsApp.',
      bos_salin_gagal:'Gagal menyalin:',
      bos_popup_diblokir:'Popup diblokir browser. Izinkan popup untuk mencetak QR.',
      bos_ya:'Ya',
      bos_tidak:'Tidak',
      bos_isi_pin_baru_4:'Isi dulu PIN baru 4 angka!',
      bos_pin_harus_4:'PIN harus 4 angka!',
      bos_konfirm_tukar_pin_a:'Tukar PIN Pemilik jadi "',
      bos_konfirm_tukar_pin_b:'"? Semua perangkat ikut PIN baru ini.',
      bos_menyimpan_pin_baru:'Menyimpan PIN baru...',
      bos_menyimpan_pin_pemilik:'Menyimpan PIN Pemilik baru...',
      bos_pin_baru_disimpan:'PIN baru disimpan.',
      bos_pin_pemilik_tersimpan:'PIN Pemilik baru berhasil disimpan.',
      bos_gagal_ganti_pin:'Gagal ganti PIN',
      bos_isi_email_dulu:'Isi Email dulu',
      bos_email_bukan_pemilik:'Email ini bukan pemilik warung ini.',
      bos_otp_dikirim_ke:'OTP dikirim ke',
      bos_isi_otp_dulu:'Isi OTP dulu',
      bos_modul_otp_belum_siap:'Modul OTP belum siap',
      bos_pin_reset_ok:'PIN baru disimpan. Silakan masuk pakai PIN baru.',
      bos_pilih_tanggal_dulu:'Pilih 1 tanggal dulu!',
      bos_isi_dari_sampai:'Isi Dari & Sampai!',
      bos_dari_lebih_sampai:'Tanggal Dari tidak boleh lebih besar dari Sampai!',
      bos_pilih_tanggal:'Pilih tanggal!',
      bos_isi_target_positif:'Isi target lebih dari 0!',
      bos_biaya_disimpan:'Biaya operasional disimpan.',
      bos_gagal_simpan_biaya:'Gagal simpan biaya',
      bos_target_disimpan:'Target harian disimpan.',
      bos_gagal_simpan_target:'Gagal simpan target',
      bos_kas_disimpan:'Data kas harian disimpan.',
      bos_gagal_simpan_kas:'Gagal simpan kas',
      bos_gagal_simpan_server:'Gagal menyimpan ke server',
      bos_isi_no_wa:'Isi nomor WA!',
      bos_biaya_label_prefix:'Biaya',
      bos_arsip_batal_kosong:'Tidak ada order BATAL >30 hari. Untuk order SELESAI >45 hari, gunakan tombol Rekap & Arsip >45 Hari.',
      bos_arsip_batal_konfirm_a:'Hapus',
      bos_arsip_batal_konfirm_b:'order BATAL >30 hari?',
      bos_arsip_harus_online:'Harus online untuk menyimpan rekap & mengarsip order.',
      bos_arsip_auto_berjalan:'Auto-arsip sedang berjalan, tunggu beberapa detik lalu coba lagi.',
      bos_arsip_45_kosong:'Belum ada order SELESAI/BATAL yang lebih dari 45 hari.',
      bos_arsip_45_konfirm_judul:'Rekap & arsip',
      bos_arsip_45_order_selesai:'Order selesai:',
      bos_arsip_45_order_batal:'Order batal:',
      bos_arsip_45_konfirm_nota:'Ringkasan omset bulanan akan disimpan permanen sebelum rincian order dihapus.',
      bos_arsip_45_ok_a:'Berhasil!',
      bos_arsip_45_ok_b:'order >45 hari sudah direkap & diarsipkan.',
      bos_arsip_order_45:'order >45 hari?',
      cabang_btn_sinkron_menu:'Samakan menu ke cabang lain',
      cabang_paket_label:'Paket Cabang',
      cabang_opt_starter:'RM 29 — Starter (Cabang RM 25/bln)',
      cabang_opt_business:'RM 59 — Business (Cabang RM 45/bln)',
      cabang_opt_pro:'RM 99 — Pro (Cabang RM 75/bln)',
      cabang_isi_nama_dulu:'Isi nama cabang dulu.',
      cabang_email_tidak_valid:'Email bos cabang tidak valid.',
      cabang_gagal_bikin:'Gagal bikin cabang',
      cabang_gagal_muat:'Gagal memuat cabang',
      cabang_gagal_ringkasan:'Gagal memuat ringkasan gabungan',
      cabang_hari_ini_lbl:'Hari ini:',
      cabang_bulan_ini_lbl:'Bulan ini:',
      cabang_total_gabungan:'Total Gabungan',
      cabang_total_label:'Total',
      cabang_toko_unit:'toko',
      cabang_note_pisah_uang:'Total dipisahkan per mata uang dan tidak dijumlahkan lintas mata uang.',
      cabang_note_tz_fb:'Toko tanpa zona waktu tersimpan memakai fallback',
      cabang_note_cur_fb:'Toko tanpa pengaturan mata uang memakai fallback',
      sinkron_judul:'Samakan Menu ke Cabang Lain',
      sinkron_desc:'Stok cabang tujuan tidak diubah. Menu yang hanya ada di cabang tujuan tidak dihapus. Bahan dan resep tidak ikut disalin. Modal manual ikut hanya untuk menu yang dipilih.',
      sinkron_pilih_tujuan:'Pilih Cabang Tujuan',
      sinkron_terapkan_btn:'Terapkan Sinkron',
      sinkron_sum_baru:'menu baru',
      sinkron_sum_beda:'perubahan harga',
      sinkron_sum_sama:'harga sama',
      sinkron_sum_hanya_tujuan:'hanya di cabang tujuan (tidak dihapus)',
      sinkron_tidak_ada_beda:'Tidak ada perbedaan menu atau harga dengan cabang tujuan.',
      sinkron_badge_baru:'Baru',
      sinkron_badge_beda:'Harga beda',
      sinkron_modal_txt:'Modal',
      sinkron_resep_tidak_salin:'Resep tidak disalin (modal awal 0)',
      sinkron_modal_tujuan_tetap:'Modal tujuan tetap (sumber resep tidak disalin)',
      sinkron_stok_tujuan_awal:'Stok tujuan awal: 0',
      sinkron_stok_tujuan_tetap:'Stok tujuan tetap',
      sinkron_sec_baru:'Menu Baru',
      sinkron_sec_beda:'Perubahan Harga',
      sinkron_sec_beda_hint:'— awalnya tidak tercentang',
      sinkron_pilih_tujuan_dulu:'Pilih cabang tujuan dulu.',
      sinkron_membandingkan:'Membandingkan menu dengan',
      sinkron_gagal_preview:'Gagal memuat perbandingan menu.',
      sinkron_gagal_daftar:'Gagal memuat daftar cabang.',
      sinkron_belum_ada_lain:'Belum ada cabang lain',
      sinkron_belum_ada_lain_desc:'Anda belum memiliki cabang lain untuk disamakan menunya.',
      sinkron_centang_min1:'Centang minimal satu menu yang ingin disamakan.',
      sinkron_selesai_a:'Sinkron selesai ke',
      sinkron_selesai_b:'menu ditambah,',
      sinkron_selesai_c:'harga/modal diperbarui. Stok dan resep tujuan tidak diubah.',
      sinkron_gagal_apply:'Gagal menyamakan menu ke cabang tujuan.',
      sinkron_harga_lbl:'Harga',
      negara_kedai_label:'Negara Kedai',
      negara_opt_my:'Malaysia (RM, MYT, SST, Billplz, +60)',
      negara_opt_id:'Indonesia (Rp, WIB, PPN, Midtrans, +62)',
      negara_simpan_btn:'Simpan Negara',
      negara_konfirm_judul:'Konfirmasi Ganti Negara Kedai',
      negara_konfirm_nota:'Sesudahnya, Anda tetap bisa mengubah mata uang, zona waktu, pajak, atau gateway satu per satu secara manual.',
      negara_konfirm_ya:'Ya, Ganti Negara',
      negara_asal_mata_uang:'mata uang',
      negara_asal_default:'default',
      negara_info_inferred_a:'Terdeteksi dari',
      negara_info_inferred_b:'— belum disimpan permanen. Data lain tidak diubah.',
      negara_info_aktif_suf:'Mata uang, zona waktu, pajak & gateway tetap bisa diubah satu-satu.',
      negara_gagal_muat:'Gagal memuat negara kedai:',
      negara_gagal_simpan:'Gagal menyimpan negara kedai.',
      negara_gagal_simpan_lbl:'Gagal simpan negara',
      negara_saat_ini:'saat ini',
      negara_konfirm_tanya_a:'Ganti negara kedai dari',
      negara_konfirm_tanya_b:'ke',
      negara_konfirm_tanya_c:'? Pilihan berikut akan diisi otomatis:',
      negara_det_uang:'Mata uang:',
      negara_det_desimal:'desimal',
      negara_det_tz:'Zona waktu:',
      negara_det_pajak:'Label pajak:',
      negara_det_persen_tetap:'(persen lama tetap)',
      negara_det_gw:'Gateway pembayaran:',
      negara_det_hp:'Kode HP loyalty:',
      negara_pilih_valid:'Pilih negara Malaysia atau Indonesia.',
      negara_diatur_ke:'Negara kedai diatur ke',
      negara_gw_reset_a:'Gateway otomatis dinonaktifkan karena provider berubah; silakan isi kunci',
      negara_gw_reset_b:'.',
      bos_tulis_simbol_dulu:'Tulis simbol dulu, contoh RM / Rp',
      bos_konfirm_uang_a:'Simpan mata uang toko jadi "',
      bos_konfirm_uang_b:'"? Semua perangkat ikut ini.',
      bos_konfirm_uang_lagi:'Betul? Tekan OK sekali lagi untuk pakem.',
      bos_uang_sekarang:'Sekarang:',
      bos_uang_ada_sen:'Ada sen',
      bos_uang_tidak_sen:'Tidak ada sen',
      bos_uang_disimpan:'Mata uang warung disimpan:',
      bos_uang_gagal:'Gagal simpan mata uang:',
      bos_uang_gagal_server:'Gagal menyimpan mata uang ke server',
      bos_uang_btn_rm:'RM - Malaysia',
      bos_uang_btn_rp:'Rp - Indonesia',
      bos_tz_label:'Zona Waktu Warung',
      bos_tz_simpan_btn:'Simpan Zona Waktu',
      bos_tz_aktif_prefix:'Aktif:',
      bos_tz_hari_ini:'Hari ini:',
      bos_tz_disimpan:'Zona waktu warung disimpan:',
      bos_tz_gagal:'Gagal simpan zona waktu',
      bos_tz_gagal_server:'Gagal menyimpan zona waktu ke server',
      bos_pajak_persen_ppn:'% Pajak (PPN)',
      bos_pajak_persen_sst:'% Pajak (SST)',
      bos_pajak_persen_umum:'% Pajak (PPN / SST)',
      bos_pajak_inklusif:'(inklusif)',
      bos_pajak_gagal_simpan:'Gagal simpan pajak',
      bos_pajak_gagal_server:'Gagal menyimpan pengaturan pajak ke server',
      bos_hemat_gagal_simpan:'Gagal simpan mode hemat',
      bos_hemat_gagal_server:'Gagal menyimpan mode hemat ke server',
      gw_judul:'Pembayaran Online (Gateway / Cara A)',
      gw_desc_html:'Terima pembayaran QR dinamis / checkout otomatis lewat akun Billplz atau Midtrans milik toko sendiri. Masa berlaku 15 menit. <b>Aktif = Cara A</b> (bayar dulu, langsung masuk dapur). <b>Nonaktif = Cara B</b> (pesan dulu, tunggu pelayan sahkan).',
      gw_aktifkan_lbl:'Aktifkan Cara A (Nonaktif = Cara B, tunggu pelayan sahkan)',
      gw_provider_lbl:'Provider Gateway',
      gw_mode_lbl:'Mode',
      gw_apikey_ph:'Masukkan API Key',
      gw_serverkey_ph:'Masukkan Server Key',
      gw_apikey_billplz_lbl:'API Key (Billplz)',
      gw_serverkey_midtrans_lbl:'Server Key (Midtrans)',
      gw_wh_secret_lbl:'Webhook Secret (x_signature)',
      gw_wh_secret_ph:'Masukkan X-Signature Key',
      gw_extra_billplz_lbl:'collection_id (wajib)',
      gw_extra_midtrans_lbl:'Acquirer (opsional)',
      gw_extra_billplz_ph:'Contoh: coll_xxxxxxxx',
      gw_extra_midtrans_ph:'Contoh: gopay (boleh kosong)',
      gw_saved_hint:'sudah tersimpan, isi hanya jika mau ganti',
      gw_wh_url_lbl:'Alamat Webhook (tempel di dashboard Billplz / Midtrans)',
      gw_simpan_btn:'Simpan Pengaturan Gateway',
      gw_status_aktif:'Status: AKTIF',
      gw_status_nonaktif:'Status: Nonaktif',
      gw_cred_tersimpan:'Kredensial sudah tersimpan',
      gw_belum_konfig:'Belum dikonfigurasi',
      gw_gagal_muat:'Gagal memuat konfigurasi gateway:',
      gw_wajib_midtrans_key:'Server Key Midtrans wajib diisi sebelum mengaktifkan Cara A.',
      gw_wajib_billplz_key:'API Key Billplz wajib diisi sebelum mengaktifkan Cara A.',
      gw_wajib_billplz_wh:'Webhook Secret (x_signature) Billplz wajib diisi.',
      gw_wajib_billplz_coll:'collection_id Billplz wajib diisi.',
      gw_simpan_ok:'Pengaturan gateway berhasil disimpan',
      gw_gagal_simpan:'Gagal menyimpan pengaturan gateway:',
      gw_gagal_simpan_lbl:'Gagal simpan gateway',
      gw_wh_disalin:'Alamat webhook disalin:',
      gw_wh_salin_manual:'Gagal menyalin otomatis. Salin manual:',
      gw_issues_judul:'Masalah Pembayaran',
      gw_issues_muat_ulang:'Muat Ulang',
      gw_issues_desc:'Transaksi pembayaran online yang butuh perhatian (bayar telat, refund, chargeback).',
      gw_issues_kosong:'Tidak ada masalah pembayaran.',
      gw_issue_telat:'Bayar Telat',
      gw_issue_masalah:'Masalah',
      gw_issue_ket_telat:'Bayar telat, order sudah batal. Refund atau masak manual.',
      gw_issue_jam:'Jam:',
      gw_issue_tandai_selesai:'Tandai Selesai',
      gw_issue_ditandai_ok:'Masalah pembayaran ditandai selesai.',
      gw_issue_gagal_resolve:'Gagal menandai selesai',
      gw_issue_gagal_muat:'Gagal memuat masalah pembayaran:',
      loy_judul:'Poin Loyalty Pelanggan',
      loy_desc:'Pelanggan mengumpulkan poin saat lunas dan dapat menukar poin jadi potongan harga di kasir.',
      loy_aktifkan_lbl:'Aktifkan poin loyalty pelanggan',
      loy_nominal_lbl:'Belanja berapa dapat 1 poin',
      loy_nominal_ph:'Contoh: 10',
      loy_nominal_hint:'Contoh: isi 10 berarti belanja 10 = 1 poin (pembulatan ke bawah).',
      loy_tukar_lbl:'1 poin = potongan berapa',
      loy_tukar_ph:'Contoh: 0.50',
      loy_tukar_hint:'Dalam mata uang toko (mis. 0.50 atau 500).',
      loy_min_lbl:'Minimal tukar berapa poin',
      loy_min_hint:'Saldo minimal sebelum bisa ditukar.',
      loy_simpan_btn:'Simpan Pengaturan Loyalty',
      loy_status_aktif_belanja:'Aktif • Belanja',
      loy_status_poin:'poin',
      loy_status_min:'Min',
      loy_status_nonaktif:'Nonaktif • Poin belum dihitung saat bayar.',
      loy_gagal_muat:'Gagal memuat pengaturan loyalty:',
      loy_err_nominal:'Nominal belanja per 1 poin harus minimal 1.',
      loy_err_tukar:'Nilai tukar per 1 poin harus 0 atau lebih.',
      loy_err_min:'Minimal tukar poin harus minimal 1.',
      loy_simpan_ok:'Pengaturan loyalty berhasil disimpan.',
      loy_gagal_simpan:'Gagal menyimpan loyalty',
      loy_gagal_simpan_srv:'Gagal menyimpan pengaturan loyalty',
      absen_judul:'Absensi Staf',
      absen_atur_jadwal:'Atur Jadwal',
      absen_belum_pulang:'Belum Pulang',
      absen_rekap_label:'Rekap per Staf (ikut tanggal/rentang)',
      absen_riwayat_label:'Riwayat Masuk / Pulang',
      absen_staf_hadir:'staf hadir',
      absen_belum_pulang_low:'belum pulang',
      absen_telat_low:'telat',
      absen_telat_cap:'Telat',
      absen_mnt:'mnt',
      absen_masuk_lbl:'Masuk',
      absen_jadwal_lbl:'Jadwal',
      absen_betulkan_btn:'Betulkan Jam Pulang',
      absen_hari_hadir:'hari hadir',
      absen_jam_unit:'jam',
      absen_dikoreksi_bos:'Dikoreksi BOS',
      absen_edit_pulang:'Edit Pulang',
      absen_gagal_muat:'Gagal memuat absensi:',
      absen_data_tidak_ada:'Data absensi tidak ditemukan.',
      absen_tgl_pulang:'Tanggal Pulang',
      absen_jam_pulang:'Jam Pulang',
      absen_catatan_ph:'Mis. lupa absen pulang',
      absen_simpan_koreksi:'Simpan Koreksi',
      absen_jam_pulang_wajib:'Jam pulang wajib diisi.',
      absen_gagal_koreksi:'Gagal menyimpan koreksi.',
      jadwal_judul:'Atur Jadwal Mingguan Staf',
      jadwal_info:'Centang hari kerja lalu isi jam masuk dan pulang. Ubah jadwal tidak mengubah catatan absensi yang sudah lewat. Telat ditandai jika masuk lebih dari 15 menit setelah jadwal.',
      jadwal_pilih_staf:'Pilih Staf',
      jadwal_simpan_btn:'Simpan Jadwal',
      jadwal_belum_ada_staf:'Belum ada data staf.',
      jadwal_libur:'Libur',
      jadwal_gagal_muat:'Gagal memuat jadwal staf.',
      jadwal_pilih_staf_dulu:'Pilih staf terlebih dahulu.',
      jadwal_lengkapi_jam:'Lengkapi jam masuk dan pulang untuk hari',
      jadwal_pulang_lebih_besar:'Jam pulang harus lebih besar dari jam masuk pada hari',
      jadwal_tersimpan:'Jadwal tersimpan.',
      jadwal_gagal_simpan:'Gagal menyimpan jadwal.',
      hari_0:'Minggu',
      hari_1:'Senin',
      hari_2:'Selasa',
      hari_3:'Rabu',
      hari_4:'Kamis',
      hari_5:'Jumat',
      hari_6:'Sabtu',
      komisi_judul:'Komisi Staf',
      komisi_atur_btn:'Atur Komisi',
      komisi_rekap_label:'Rekap per Staf (ikut tanggal/rentang)',
      komisi_note:'Dihitung dari omzet order lunas milik pelayan; jika tanpa pelayan, dihitung untuk kasir. Order batal tidak dihitung. Ubah persen tidak mengubah komisi lama.',
      komisi_modal_judul:'Atur Persen Komisi Staf',
      komisi_modal_desc:'Isi 0 jika tidak ada komisi. Mengubah persen hanya berlaku untuk order baru yang dilunaskan sesudahnya; komisi order lama tidak berubah. Hanya pemilik yang dapat melihat pengaturan dan rekap komisi.',
      komisi_order_lunas:'order lunas',
      komisi_omzet_lbl:'Omzet',
      komisi_total_lbl:'Total komisi',
      komisi_kini_lbl:'Kini:',
      komisi_lbl:'Komisi',
      komisi_gagal_muat:'Gagal memuat komisi:',
      komisi_gagal_daftar:'Gagal memuat daftar komisi staf.',
      komisi_err_persen:'Persen komisi harus antara 0 dan 100.',
      komisi_disimpan_a:'Komisi',
      komisi_disimpan_b:'disimpan',
      komisi_gagal_simpan:'Gagal menyimpan komisi.',
      bos_link_tambah_addon:'🔒 Tambah Kuota & Add-on',
      bos_link_perpanjang:'Perpanjang / Riwayat Bayaran',
      bos_btn_beli_menu_100:'🔒 Tambah Kuota Menu (+100)',
      bos_info_modal_resep_auto:'Modal menu resep dihitung otomatis dari rincian resep × harga bahan per satuan.',
      bos_template_judul:'1. Template',
      bos_konfirm_timpa_data:'Timpa semua data?',
      bos_jenis_tidak_valid:'Jenis data tidak valid.',
      bos_kuota_dapur_penuh:'Kuota Dapur paket TRIAL penuh',
      bos_kuota_dapur_habis:'Kuota Dapur habis',
      bos_kuota_meja_penuh:'Kuota Meja penuh.',
      bos_kuota_meja_habis:'Kuota Meja habis',
      bos_kuota_menu_penuh:'Kuota Menu penuh.',
      bos_kuota_menu_habis:'Kuota Menu habis',
      bos_kuota_staf_habis:'Kuota habis',
      bos_kuota_lbl:'Kuota',
      bos_isi_nama_dapur:'Isi dulu nama dapur!',
      bos_nama_dapur_ada_a:'Nama dapur "',
      bos_sudah_ada_b:'" sudah ada!',
      bos_menambah_dapur:'Menambahkan dapur',
      bos_gagal_tambah_dapur:'Gagal tambah dapur',
      bos_isi_nama_meja:'Isi dulu nama meja!',
      bos_nama_meja_ada_a:'Nama meja "',
      bos_menambah_meja:'Menambahkan meja',
      bos_gagal_tambah_meja:'Gagal tambah meja',
      bos_isi_nama_staf:'Isi dulu nama staf!',
      bos_isi_pin_staf_4:'Isi dulu PIN staf 4 angka!',
      bos_pilih_dapur_staf:'Isi dulu / pilih Dapur untuk staf ini!',
      bos_menambah_staf:'Menambahkan staf',
      bos_gagal_tambah_staf:'Gagal tambah staf',
      bos_isi_nama_menu:'Isi dulu nama menu!',
      bos_isi_harga_positif:'Isi dulu harga jual (> 0)!',
      bos_buat_dapur_dulu:'Buat Dapur dulu!',
      bos_nama_menu_ada_a:'Nama menu "',
      bos_stok_awal_invalid:'Stok awal tidak valid!',
      bos_diskon_invalid:'Diskon harus 0 - 100%!',
      bos_menambah_menu:'Menambahkan menu',
      bos_gagal_tambah_menu:'Gagal tambah menu',
      bos_hapus_tidak_ditemukan:'Data yang akan dihapus tidak ditemukan.',
      bos_gagal_hapus:'Gagal hapus',
      bos_menu_tidak_ditemukan:'Menu tidak ditemukan.',
      bos_isi_harga_menu:'Isi dulu harga menu!',
      bos_harga_lebih_0:'Harga harus lebih dari 0!',
      bos_isi_stok_menu:'Isi dulu stok menu!',
      bos_stok_invalid:'Stok tidak valid!',
      bos_diskon_prompt:'Diskon %:',
      bos_menyimpan_menu:'Menyimpan perubahan menu',
      bos_gagal_edit_menu:'Gagal edit menu',
      bos_prompt_tambah_stok_a:'Tambah stok',
      bos_prompt_tambah_stok_b:'sebanyak?',
      bos_isi_jumlah_stok:'Isi dulu jumlah stok!',
      bos_jumlah_stok_positif:'Jumlah stok harus lebih dari 0!',
      bos_menambah_stok:'Menambah stok',
      bos_gagal_tambah_stok:'Gagal tambah stok',
      bos_staf_tidak_ditemukan:'Staf tidak ditemukan.',
      bos_prompt_pin_staf:'PIN baru 4 angka untuk',
      bos_prompt_pin_kosong:'(kosongkan jika tidak ganti):',
      bos_prompt_dapur_untuk:'Dapur untuk',
      bos_order_tidak_ditemukan:'Order tidak ditemukan.',
      bos_order_selesai_kunci:'Order sudah SELESAI dan terkunci.',
      bos_order_sudah_batal:'Order sudah dibatalkan.',
      bos_order_status_sudah:'Status order sudah',
      bos_order_berstatus_selesai:'Order sudah berstatus SELESAI.',
      bos_order_selesai_tidak_batal:'Order SELESAI terkunci, tidak bisa dibatalkan!',
      bos_order_berstatus_batal:'Order sudah berstatus BATAL.',
      bos_gagal_pasang_contoh:'Gagal pasang menu contoh',
      bos_gagal_hapus_contoh:'Gagal hapus menu contoh',
      bos_gagal_meja_cepat:'Gagal bikin meja cepat',
      bos_gagal_ubah_sisa:'Gagal ubah saklar sisa katalog',
      bos_gagal_ubah_habis:'Gagal ubah status habis menu',
      bos_prompt_harga_beli_a:'Harga beli',
      bos_prompt_harga_beli_b:'per',
      bos_prompt_harga_beli_c:'(kosongkan untuk hapus harga):',
      kat_foto_tidak_baca:'Foto tidak bisa dibaca',
      kat_hanya_business_info:'Katalog hanya tersedia untuk paket Business (RM 59) ke atas. Upgrade paket di Perpanjang.',
      kat_hanya_business_alert:'Fitur Katalog hanya untuk paket Business (RM 59) ke atas.',
      kat_fitur_semua_paket:'Fitur ini sudah termasuk di semua paket.',
      kat_trial_semua_fitur:'Paket TRIAL sudah termasuk semua fitur dan kuota.',
      kat_pro_semua_fitur:'Paket Pro (RM 99) sudah termasuk semua fitur.',
      kat_kuota_tanpa_batas_a:'Kuota',
      kat_kuota_tanpa_batas_b:'sudah tanpa batas pada paket RM 99.',
      kat_gagal_simpan_self_order:'Gagal menyimpan pengaturan self-order ke server',
      kat_wa_msg_halo:'Halo, mau tambah Katalog',
      kat_wa_msg_paket:'Paket: Aktifkan Katalog (RM 25/bulan)',
      kat_wa_msg_transfer:'Sudah transfer ya',
      kat_offline_msg:'Tidak ada koneksi internet. Belum tersimpan, coba lagi saat online.',
      kat_katalog_status_aktif:'Katalog: AKTIF',
      kat_katalog_status_trial:'Katalog: AKTIF (Termasuk Paket TRIAL)',
      kat_katalog_status_pro:'Katalog: AKTIF (Termasuk Paket Pro (RM 99))',
      prp_judul:'Pilih Paket & Perpanjang',
      prp_sub:'Pilih paket Bulanan atau Tahunan sesuai kebutuhan warung.',
      prp_sec_bulanan:'1. Pilih Paket Bulanan',
      prp_sec_tahunan:'Tahunan — Bayar 10 Dapat 12',
      prp_sub_tahunan:'Pilihan hemat — bayar 10 bulan langsung aktif 12 bulan.',
      prp_paket_starter:'Paket Starter',
      prp_paket_business:'Paket Business',
      prp_paket_pro:'Paket Pro',
      prp_per_bulan:'bulan',
      prp_per_bln_short:'bln',
      prp_per_tahun:'tahun',
      prp_fitur_starter:'Kasir 1, Pelayan 1, Dapur 2, Meja 15, Menu 100, Laporan Harian Ringkas',
      prp_fitur_business:'Kasir 2, Pelayan 3, Dapur 3, Meja 30, Menu 300, Laporan Lengkap, Target, Shift, Pajak',
      prp_fitur_pro:'Kasir 5, Pelayan 10, Dapur 5, Meja Unlimited, Menu Unlimited, Katalog, Laporan Lengkap, Target, Shift, Pajak, Backup, Offline',
      prp_bayar_10_12:'Bayar 10 Dapat 12',
      prp_step2_judul:'2. Pembayaran & Upload Bukti Transfer',
      tmb_step1_judul:'1. Pembayaran & Upload Bukti Transfer',
      byr_transfer_persis:'Transfer persis',
      byr_step_1:'Scan QR dan transfer jumlah persis di atas.',
      byr_step_2_pre:'Pastikan nama penerima sebelum sahkan:',
      byr_step_3:'Screenshot resit yang nampak nominal, tanggal, nama penerima, dan nomor rujukan.',
      byr_step_4:'Upload screenshot itu di bawah ini.',
      byr_qr_alt:'QR Pembayaran',
      byr_simpan_qr:'Simpan QR',
      byr_qr_hint_dana:'Buka DANA atau aplikasi bank, scan QR ini. Kalau pakai HP yang sama, simpan QR dulu lalu scan dari galeri.',
      byr_qr_hint_tng:'Buka Touch \'n Go atau aplikasi bank, scan QR ini. Kalau pakai HP yang sama, simpan QR dulu lalu scan dari galeri.',
      byr_penerima_lbl:'Nama penerima yang muncul:',
      byr_rule_1:'Tidak perlu tulis keterangan apa pun di transfer.',
      byr_rule_2:'Nominal harus persis sama, jangan kurang atau lebih.',
      byr_nomor_pesanan:'Nomor Pesanan (Info)',
      byr_paket_dipilih:'Paket Dipilih',
      byr_addon_dipilih:'Add-on Dipilih',
      byr_jumlah_bayar:'Jumlah yang Harus Dibayar',
      byr_upload_criteria:'Screenshot resit transfer, pastikan terlihat: nominal, tanggal, nama penerima, dan nomor rujukan.',
      byr_tanggal_transfer:'Tanggal Transfer',
      byr_upload_lbl:'Upload Screenshot Resit Transfer (Wajib)',
      byr_upload_hint:'Format gambar JPG/PNG, dari galeri atau screenshot langsung.',
      byr_preview_alt:'Preview bukti transfer',
      byr_kirim_bukti_btn:'Kirim Bukti Bayar',
      byr_mengirim:'Mengirim...',
      prp_status_judul:'Status Pembayaran Saya',
      tmb_status_judul:'Status Add-on Saya',
      byr_memuat_status:'Memuat status...',
      prp_cek_note:'Setelah status menjadi <b>Aktif</b>, tekan Cek Status untuk masuk kembali.',
      tmb_cek_note:'Setelah status menjadi <b>Aktif</b>, tekan Cek Status Lisensi.',
      byr_kembali_dash:'← Kembali ke Dashboard',
      byr_hubungi_tg:'Hubungi Admin (Telegram)',
      byr_email_admin:'Email Admin',
      byr_email_disalin:'Email admin disalin:',
      byr_nomor_disalin:'Nomor pesanan disalin:',
      byr_subj_bantuan:'Bantuan Pembayaran',
      byr_body_nomor:'Nomor Pesanan:',
      byr_body_paket:'Paket:',
      byr_body_jumlah:'Jumlah:',
      byr_umum:'Umum',
      byr_gambar_gagal_baca:'File gambar tidak bisa dibaca',
      byr_qr_belum_tersedia:'File QR belum tersedia',
      byr_gagal_proses_bukti:'Gagal memproses gambar bukti',
      byr_isi_kode_dulu:'Isi Kode Toko terlebih dahulu.',
      byr_pending_ada_a:'Anda masih punya pesanan Menunggu Bayaran (',
      byr_pending_ada_b:'). Selesaikan pembayaran dan upload bukti di bawah — jangan transfer dua kali.',
      byr_membuat_nomor:'Membuat nomor pesanan...',
      byr_gagal_buat_pesanan:'Gagal membuat pesanan',
      byr_pesanan_dibuat_a:'Pesanan',
      byr_pesanan_dibuat_b:'dibuat. Transfer persis',
      byr_pesanan_dibuat_c:'lewat QR di bawah lalu upload screenshot resit.',
      byr_gagal_server:'Gagal menghubungi server',
      byr_pilih_paket_dulu:'Pilih paket terlebih dahulu.',
      byr_pilih_addon_dulu:'Pilih add-on terlebih dahulu.',
      byr_wajib_upload_bukti:'Upload screenshot resit transfer wajib dilakukan sebelum mengirim.',
      byr_gagal_kirim_bukti:'Gagal mengirim bukti bayar',
      byr_bukti_diterima:'Bukti diterima dan sedang disemak. Biasanya aktif dalam 1 minit. Halaman ini memperbarui sendiri.',
      byr_masukkan_kode_status:'Masukkan Kode Toko untuk melihat status pembayaran.',
      byr_sambungan_bermasalah:'Sambungan bermasalah. Tekan Muat Ulang untuk cek lagi.',
      byr_gagal_muat_status:'Gagal memuat status pembayaran.',
      byr_aktif_msg_a:'Pembayaran',
      byr_aktif_msg_b:'sudah Aktif!',
      byr_aktif_masa_aktif:'Masa aktif sampai',
      byr_addon_aktif_msg_a:'Add-on',
      byr_addon_aktif_masa:'Masa aktif toko sampai',
      byr_ditolak_msg_a:'Bukti pembayaran',
      byr_ditolak_addon_msg_a:'Bukti add-on',
      byr_ditolak_msg_b:'ditolak:',
      prp_belum_ada_pesanan:'Belum ada pesanan perpanjangan.',
      tmb_belum_ada_pesanan:'Belum ada pesanan add-on.',
      byr_wait_manual:'Semakan manual admin sedang berjalan. Biasanya selesai dalam beberapa jam pada waktu kerja. Jika sudah diluluskan, kedai langsung bisa dipakai. Cek dashboard, atau tekan Muat Ulang di sini. Hubungi admin di bawah jika perlu.',
      byr_wait_auto:'Bukti sedang disemak. Biasanya aktif dalam 1 minit. Halaman ini memperbarui sendiri.',
      byr_terakhir_dicek:'Terakhir dicek',
      byr_reject_note_a:'Bukti ditolak:',
      byr_reject_note_b:'. Jika uang sudah terkirim, JANGAN transfer lagi. Hubungi admin lewat Telegram atau email di bawah dan sebut nomor pesanan ini.',
      byr_diajukan:'Diajukan:',
      byr_diproses:'Diproses:',
      byr_lanjut_upload_btn:'Lanjutkan Pembayaran & Upload Bukti',
      byr_status_menunggu_bayaran:'Menunggu Bayaran',
      byr_status_menunggu_verifikasi:'Menunggu Verifikasi',
      byr_status_aktif:'Aktif',
      byr_status_ditolak:'Ditolak',
      byr_gagal_muat_status_short:'Gagal memuat status.',
      prp_paket_saat_ini:'Paket saat ini:',
      prp_trial_14_sisa:'TRIAL (14 hari gratis) • Sisa:',
      prp_hari_unit:'hari',
      prp_sd:'s/d',
      prp_bulanan:'Bulanan',
      prp_tahunan:'Tahunan',
      prp_lisensi_belum_aktif:'Lisensi masih belum aktif. Silakan pantau status pesanan di atas.',
      tmb_memeriksa_paket:'Memeriksa paket...',
      tmb_paket_aktif_lbl:'Paket aktif:',
      tmb_notice_rm99:'Paket RM 99 sudah termasuk semua fitur, meja & menu tanpa batas. Anda tetap bisa tambah kuota pelayan, kasir, dan dapur.',
      tmb_notice_trial:'Paket TRIAL sudah termasuk semua fitur & kuota. Tidak perlu tambah add-on.',
      tmb_notice_katalog:'Katalog hanya tersedia sebagai add-on untuk paket RM 59.',
      tmb_btn_menu_100:'Tambah Menu (+100)',
      tmb_btn_aktifkan_katalog:'Aktifkan Katalog',
      tmb_btn_grow:'Fitur Grow + SELECT',
      tmb_katalog_hanya_rm59:'Fitur Katalog hanya tersedia sebagai add-on untuk paket RM 59.',
      tmb_katalog_sudah_aktif:'Fitur Katalog sudah aktif untuk kedai ini.',
      tmb_grow_termasuk_a:'Fitur Grow sudah termasuk di paket',
      tmb_grow_sudah_aktif:'Fitur Grow sudah aktif untuk kedai ini.',
      tmb_lisensi_aktif_ok:'Lisensi aktif! Kuota terbaru sudah dimuat.',
      tmb_lisensi_belum_aktif:'Lisensi belum aktif / belum diperpanjang.',
      tmb_gagal_prefix:'Gagal:',
      tmb_membuat_pesanan:'Membuat pesanan...',
      cabang_ringkasan_judul:'Ringkasan Gabungan Multi-Toko',
      cabang_ringkasan_refresh:'Segarkan',
      bos_berhasil_ditambah:'berhasil ditambahkan.',
      bos_berhasil_dihapus:'berhasil dihapus.',
      bos_berhasil_diubah:'berhasil diperbarui.',
      margin_rugi:'RUGI',
      margin_impas:'IMPAS',
      margin_tipis:'TIPIS',
      modal_resep_label:'Modal (resep)',
      modal_belum_ada_resep:'Modal: belum ada resep',
      harga_bahan_belum_lengkap:'harga bahan belum lengkap',
      untung_per_porsi:'Untung',
      alasan_tidak_tercatat:'Tidak tercatat',
      staf_tidak_tercatat:'Tidak tercatat',
      alasan_batal_order:'Alasan Batal Order',
      belum_ada_harga:'Belum ada harga',
      tombol_harga_bahan:'Harga',
      bos_wa_addon_halo:'Halo, mau tambah',
      bos_wa_addon_kode:'Kode',
      bos_wa_addon_paket:'Paket',
      bos_wa_addon_bayar:'Sudah transfer ya',
      lap_judul:'LAPORAN',
      lap_tanggal:'Tanggal',
      lap_omset:'Omzet',
      lap_order:'Pesanan',
      lap_modal:'Modal',
      lap_laba_kotor:'Laba Kotor',
      lap_biaya:'Biaya',
      lap_laba_bersih:'Laba Bersih',
      lap_tunai:'Tunai',
      lap_transfer:'Transfer',
      lap_menu_laku:'Menu Laku',
      lap_batal:'Batal',
      sup_judul:'Supplier',
      sup_tambah_btn:'+ Supplier',
      sup_tambah_judul:'Tambah Supplier',
      sup_edit_judul:'Ubah Supplier',
      sup_nama:'Nama Supplier',
      sup_nama_ph:'Contoh: Pemasok Ayam Segar',
      sup_hp:'No. HP',
      sup_hp_ph:'Contoh: 08123456789',
      sup_alamat:'Alamat',
      sup_alamat_ph:'Alamat supplier (opsional)',
      sup_catatan:'Catatan',
      sup_catatan_ph:'Catatan tambahan (opsional)',
      sup_aktif:'Aktif',
      sup_nonaktif:'Nonaktif',
      sup_nonaktifkan_btn:'Nonaktifkan',
      sup_aktifkan_btn:'Aktifkan',
      sup_kosong:'Belum ada supplier. Tambah dengan tombol + Supplier.',
      sup_nama_wajib:'Nama supplier wajib diisi.',
      sup_simpan_ok:'Data supplier disimpan.',
      sup_status_ok:'Status supplier diperbarui.',
      sup_konfirm_nonaktif:'Nonaktifkan supplier ini?',
      sup_konfirm_aktifkan:'Aktifkan kembali supplier ini?',
      pmb_judul:'Pembelian Bahan',
      pmb_tambah_btn:'+ Catat Pembelian',
      pmb_modal_judul:'Catat Nota Pembelian Bahan',
      pmb_supplier_lbl:'Supplier',
      pmb_pilih_supplier:'-- Pilih supplier --',
      pmb_semua_supplier:'Semua Supplier',
      pmb_tanggal_lbl:'Tanggal',
      pmb_daftar_bahan_lbl:'Daftar Bahan',
      pmb_pilih_bahan:'-- Pilih bahan --',
      pmb_qty_lbl:'Qty',
      pmb_harga_lbl:'Harga / satuan',
      pmb_subtotal_lbl:'Subtotal',
      pmb_tambah_baris:'+ Tambah Baris Bahan',
      pmb_total_lbl:'Total',
      pmb_catatan_lbl:'Catatan',
      pmb_catatan_ph:'No. nota / catatan (opsional)',
      pmb_rata_hint:'Harga beli bahan diperbarui dengan rata-rata tertimbang (stok lama + pembelian baru), dan modal resep dihitung ulang otomatis.',
      pmb_simpan_btn:'Simpan Nota',
      pmb_simpan_ok:'Nota pembelian disimpan. Stok & harga beli diperbarui.',
      pmb_kosong:'Belum ada nota pembelian.',
      pmb_status_aktif:'Aktif',
      pmb_status_batal:'Batal',
      pmb_batal_btn:'Batalkan',
      pmb_batal_modal_judul:'Batalkan Nota Pembelian',
      pmb_batal_alasan_lbl:'Alasan Pembatalan',
      pmb_batal_alasan_ph:'Contoh: Salah input qty / harga',
      pmb_batal_alasan_wajib:'Alasan pembatalan wajib diisi.',
      pmb_batal_konfirm_btn:'Konfirmasi Batal',
      pmb_batal_ok:'Nota pembelian dibatalkan. Stok & harga beli dikembalikan.',
      pmb_batal_info:'Stok bahan akan dikurangi kembali dan harga beli kembali seperti sebelum nota ini.',
      pmb_err_supplier:'Pilih supplier dulu.',
      pmb_err_item:'Tambahkan minimal 1 bahan pembelian.',
      pmb_err_duplikat:'Bahan yang sama tidak boleh dipilih dua kali dalam satu nota.',
      pmb_err_qty:'Qty harus lebih dari 0.',
      pmb_err_harga:'Harga satuan tidak valid.',
      pmb_jenis_masuk:'Pembelian',
      pmb_jenis_batal:'Batal Beli',
      pmb_filter_dari:'Dari',
      pmb_filter_sampai:'Sampai',
      pmb_sup_belum_ada:'Tambah supplier aktif dulu sebelum mencatat pembelian.',
      pmb_bahan_belum_ada:'Tambah bahan dulu sebelum mencatat pembelian.'
    },
    en: {
      app_nama:'KasirMudah', masuk:'Login', keluar:'Logout', batal:'Cancel', hapus:'Delete', edit:'Edit', tambah:'Add', simpan:'Save', cari:'Search', tampilkan:'Show', refresh:'Refresh', print:'Print', salin:'Copy', kirim:'Send', tutup:'Close', lanjut:'Continue', kembali:'Back', pilih:'Select', belum_pilih:'Not selected', belum_ada:'No data yet', loading:'Loading...', offline:'OFFLINE', gagal:'Failed', berhasil:'Success', menghubungkan:'Connecting...',
      bos:'Owner', kasir:'Cashier', pelayan:'Waiter', dapur:'Kitchen', semua_peran:'All Roles',
      masuk_bos:'Owner Login', masuk_kasir:'Login Cashier', masuk_pelayan:'Login Waiter', masuk_dapur:'Login Kitchen',
      pilih_pelayan:'Select Waiter', pilih_kasir:'Select Cashier', pilih_meja:'Select Table', pilih_peran:'Select Role', kamu_sebagai:'You are',
      kode_warung:'Shop Code', pin_4_angka:'4-digit PIN', pin_salah:'Wrong PIN!', pin_baru:'New PIN 4 digits', ganti_pin:'Change PIN', ganti_pin_bos:'Change Owner PIN', lupa_pin:'Forgot PIN?', reset_pin_simpan:'Save New PIN',
      dashboard:'Dashboard', rakit:'Menu Setup', pengaturan:'Settings / QR', log:'Log', log_aktivitas:'Activity Log', tanggal:'Date', hari_ini:'Today', dari:'From', sampai:'To', rentang:'Range', sehari_sebelumnya:'Day Before', bulan_ini:'This Month', bulan_lalu:'Last Month', belum_selesai:'Not Done',
      omset_dipilih:'Selected Sales', modal:'Cost', untung_kotor:'Gross Profit', untung_bersih:'Net Profit', biaya:'Expenses', gaji:'Salary', sewa:'Rent', listrik_gas:'Electricity + Gas', lainnya:'Others', simpan_biaya:'Save Expenses', target_harian:'Daily Target', kas_awal:'Opening Cash', kas_fisik:'Physical Cash (Close Shift)', kas_awal_akhir:'Opening / Closing Cash', simpan_kas:'Save Cash', cara_bayar:'Payment Method', tunai:'Cash', qris:'QRIS', transfer:'Transfer',
      cari_order:'Search Orders', tampil_semua:'Show All', untung_menu:'Profit Per Item', laporan_tidak_hapus:'Cannot be deleted.',
      menu:'Menu', meja:'Table', staf:'Staff', nama_menu:'Menu Name', harga_jual:'Selling Price', nama_meja:'Table Name', nama_staf:'Staff Name',
      sst:'Service Charge', stok:'Stock', stok_habis:'OUT', stok_ada:'Available', stok_mau_habis:'LOW', tambah_stok:'+Stock',
      uang_bayar:'Payment', uang_kurang:'Not enough money!', isi_uang_bayar:'Enter payment amount first', kembalian:'Change', lunas:'Paid', lunaskan:'Settle', memproses:'Processing...', mengirim:'Sending...', struk:'Receipt', diskon_menu:'Menu Discount', subtotal:'Subtotal', total:'Total', estimasi_total:'Estimated Total', bayar:'Pay', terima_kasih:'Thank you for your visit.',
      keranjang:'Cart', keranjang_kosong:'Cart is empty', kirim_order:'Send Order', order_terkirim:'Order sent to Kitchen & Cashier.', masak_selesai:'Cooking Done', masak:'Cook', antar:'Serve', status_order_aktif:'Active Order Status', belum_ada_order_aktif:'No active orders yet.', belum_ada_order_meja:'No orders yet. Waiting for Waiter.', belum_ada_order_dapur:'No orders for this kitchen yet.', menunggu_data_dapur:'Loading kitchen data...',
      keluar_paksa:'Force Logout', dikeluarkan_bos:'You were logged out by Owner. Please contact Owner.', lisensi_tidak_aktif:'License Not Active',
      bahasa:'Language', pilih_bahasa:'Select Language', mata_uang:'Currency', info_bahasa_staf:'Language follows this device. Currency follows shop settings set by Owner.', warung_di:'This shop is in',
      grafik_7_hari:'7-Day Chart', jam_ramai:'Busy Hours', top_5_menu:'Top 5 Menu', menu_tidak_laku:'Slow Menu', staf_rajin:'Top Staff', order_terbaru:'Latest Orders', laporan:'Report', arsip:'Archive', hapus_30_hari:'Delete >30 Days', cek_otomatis:'Auto Check', cetak_qr:'Print QR - Roles + Table Menu', print_semua_qr:'Print All QR', refresh_qr:'Refresh QR', rata_per_order:'Avg / Order', total_porsi:'Total Portions',
      daftar_baru:'Sign Up', masuk_lagi:'Login', email_gmail:'Gmail Email', nama_warung:'Restaurant / Shop Name', email_dulu:'Email you registered', kirim_otp:'Send OTP to Email', kode_otp:'6-digit OTP Code', verifikasi_masuk:'Verify & Login', trial_14:'14 days free trial.', trial_habis_perpanjang:'Trial expired? Renew', isi_email:'Fill email first', otp_dikirim:'OTP sent to ',
      kasir_restoran:'Restaurant Cashier', masa_trial_habis:'Trial Expired', perpanjang_lanjut:'Renew to continue using the cashier.', kod_warung:'SHOP CODE', satu_bulan:'1 Month', satu_tahun:'1 Year', cek_status:'Check Status', bayar_qr:'Pay via QR above, then choose a package. Wait for approval, then Check Status.', belum_login:'- not logged in -',
      tersambung:'Connected', pin_wajib_4:'4-digit PIN required!', hemat_diskon:'Saved from menu discount', diskon_tambahan:'Extra Discount - e.g. voucher', diskon_split:'Extra Split Discount', pas:'Exact', kurang:'Short', terkunci_qr:'QR Locked', ganti_akun:'Switch Account', coba_lagi:'Try Again', lisensi_kedaluwarsa:'License Expired', pilih_dapurmu:'Select Your Kitchen', order_offline:'Order saved OFFLINE! Will send when online.', pilih_nama_dulu:'Select waiter name first!', pilih_meja_dulu:'Select table first!', tambah_menu:'+ Order', print_ini:'Print This', menampilkan:'Showing', omset_rentang:'Range Sales',
      pajak_sst_ppn:'Tax (PPN / SST) & Service Charge', negara_label_pajak:'Country / Tax Label', pajak_auto:'Auto (Rp = PPN, RM = SST)', pajak_custom:'Custom Label', label_pajak:'Tax Label', persen_pajak:'% Tax (PPN / SST)', persen_service:'% Service Charge', pajak_termasuk:'Menu prices already include tax', service_dine_only:'Apply service charge to Dine-In only', simpan_pajak:'Save Tax Settings', pajak_nonaktif:'Tax: Inactive (0%)',
      service_charge:'Service Charge', catatan:'Notes', catatan_placeholder:'Kitchen notes (e.g. less spicy, no ice)', pindah_meja:'Move Table', pilih_meja_tujuan:'Select destination table:', pindahkan:'Move', split_bill:'Split Bill', bayar_split:'Pay Split', tutup_shift:'Close Cashier Shift', buka_tutup:'Open / Close', modal_laci:'Opening Cash (Drawer)', uang_fisik_laci:'Physical Cash in Drawer', simpan_hitung_shift:'Save & Calculate Shift', salin_laporan_shift:'Copy Shift Report', belum_dihitung:'Not calculated yet.',
      pesanan_qr_tunggu:'QR Orders Waiting Approval', hint_pending_qr:'Verify the guest at the table or payment proof before sending to Kitchen.', terima_ke_dapur:'Accept → Kitchen', tolak:'Reject', menunggu_pelayan:'Waiting Waiter', diterima:'Accepted', dimasak:'Cooking', siap:'Ready', diantar:'Served',
      tipe_order:'Order Type', dine_in:'Dine-In', takeaway:'Takeaway', pilih_varian:'Select Variant / Add-on', varian_label:'Variants / Add-ons (optional)', varian_placeholder:'e.g. Regular:0, Spicy:0, Large:+2, Egg:+1',
      katalog_addon:'Catalog - Add-on', beli_katalog:'Buy Catalog - Activate', jam_buka:'Opening Hours', no_wa_warung:'Shop WhatsApp No.', banner_promo:'Promo Banner', status_warung:'Shop Status', status_buka:'Open', status_tutup:'Closed', self_order_label:'Customer QR Self-Order (Waiter Approval)', self_order_on:'Active (Customer orders via QR → Waiter Approves)', self_order_off:'Inactive (View-only catalog)', qr_bayar_upload:'Payment QR - Upload QR Image', no_rekening:'Bank Account No.', nama_bank:'Bank Name', nama_pemilik_rek:'Account Holder Name', simpan_pengaturan_katalog:'Save Catalog Settings',
      katalog_terkunci:'Catalog Locked', katalog_terkunci_desc:'This Catalog feature is a paid Add-on. Owner has not activated Catalog for this shop yet.', beli_katalog_dev:'Buy Catalog - Contact Developer', cari_menu_ph:'Search menu...', urut_laris:'Best Seller', urut_murah:'Lowest Price', urut_az:'A-Z', semua:'All', sembunyi_habis_off:'Hide Out-of-Stock: OFF', sembunyi_habis_on:'Hide Out-of-Stock: ON', pesanan_meja_saya:'My Table Orders', info_status_tunggu:'Orders with ⏳ status will go to the kitchen after waiter confirmation.', menu_tidak_ketemu:'No menu items found.', bayar_info_menu:'Show to cashier after dining, or scan QR if paying via QRIS/Transfer.', lihat_qr_bayar:'View Payment QR', salin_no_rek:'Copy Account No.', info_warung:'Shop Info', ganti_meja:'Change Table', kirim_pesanan_bar:'Send Order →', tambah_ke_pesanan:'+ Add to Order', modal_qr_judul:'Your Order (Waiter Confirmation)', modal_qr_sub:'Your order will be reviewed & confirmed by a waiter before the kitchen prepares it.', nama_pemesan_lbl:'Customer Name (helps waiter confirm at table)', nama_pemesan_ph:'e.g. Alex / Red Shirt', rencana_bayar_lbl:'Payment Method', bayar_di_kasir:'Pay at Cashier (after meal)', klaim_qris:'Scanned QRIS / Transfer (Waiter Check)', kirim_ke_pelayan:'Send to Waiter', tambah_menu_lain:'Add More Items', pesan_qr_terkirim:'Order sent! Please wait for the waiter to confirm your order.', tidak_perlu_kembalian:'no change needed. Tap Paid after receiving payment.',
      hanya_selesai:'Sales = COMPLETED orders only.', cari_order_ph:'Table 1 / Chicken / Alex...', tpl_makan:'Restaurant', tpl_kopi:'Coffee Shop', tpl_nol:'Start Empty', beli_tambah_dapur:'🔒 Add Kitchen Quota', beli_tambah_meja:'🔒 Add Table Quota (+15)', beli_tambah_pelayan:'🔒 Add Waiter Quota', beli_tambah_kasir:'🔒 Add Cashier Quota', stok_awal_ph:'Stock (default 0)', diskon_ph:'Discount % (0)', gambar_url_ph:'Image URL (optional)', foto_kompres_info:'Photos auto-compress to 50KB. If blank, uses URL above / icon.', tambah_menu_btn:'Add Menu', edit_pin_dapur:'Edit PIN/Kitchen', info_qr_note:'If you rename a kitchen, reprint QR codes. Stick Table Catalog QR on tables.', bahasa_hp_info:'Language - follows this device (3 only)', mata_uang_warung_info:'Currency - shop-wide across all devices', mata_uang_simbol_ph:'Custom symbol: S$ / B$ / etc', ada_sen:'With cents - RM 30.00', tidak_sen:'No cents - Rp 30000', simpan_mata_uang:'Save Shop Currency', varian_opsional:'Variants / Add-ons (optional):', simpan_pajak_ok:'Tax settings saved & synced to Cashier.', katalog_aktif_status:'Catalog: ACTIVE', katalog_belum_status:'Catalog: INACTIVE - Purchase first to unlock', katalog_simpan_ok:'Catalog settings saved', katalog_qr_dimuat:'Payment QR loaded, click Save Catalog Settings', baru:'New', selesai:'Done',
      hemat_judul:'Lite Mode', hemat_desc:'Reduce database load by skipping intermediate statuses (Cook / Serve) & routine logs (Paid / QR Accept).', hemat_aktif_lbl:'Enable Lite Mode (Recommended)', hemat_simpan:'Save Lite Mode Settings', hemat_simpan_ok:'Lite Mode settings saved & synced.', hemat_status_on:'Status: ACTIVE (Saves ~40-60% database load)', hemat_status_off:'Status: FULL (All Cook/Serve steps & all logs active)',
      rekap_arsip_45:'Summarize & Archive >45 Days', rekap_bulanan_arsip:'Monthly Revenue Archive', belum_ada_arsip:'No monthly archive summaries yet.', siap_arsip_45:'orders >45 days ready to archive', auto_arsip_info:'Auto-archive active: orders >45 days are summarized & archived automatically when Owner opens online.', auto_arsip_selesai:'Auto-archived:',
      tambah_fitur:'Upgrade & Add-ons', tambah_fitur_desc:'Add tables or staff when quota runs out.', tambah_meja:'Add Table Quota', tambah_pelayan:'Add Waiter Quota', tambah_dapur:'Add Kitchen Quota', tambah_kasir:'Add Cashier Quota',
      export_csv_harian:'Export Date CSV', export_csv_rentang:'Export Range CSV', export_csv_bulanan:'Export Monthly CSV', nota_grup:'Receipt',
      ruang_stok:'Stock', stok_ringkasan_habis:'Out of Stock', stok_ringkasan_menipis:'Low (1-5)', stok_ringkasan_aman:'In Stock (>5)',
      stok_status_menipis:'LOW', stok_status_aman:'OK', stok_porsi:'portions',
      cari_stok_ph:'Search menu name...', tombol_tambah_stok:'Add', tombol_atur_stok:'Adjust', lihat_riwayat:'History',
      panel_tambah_stok:'Add Stock', panel_atur_stok:'Adjust Physical Stock', stok_sekarang:'Current stock',
      jumlah_tambah:'Quantity to add', stok_hasil_hitung:'Counted physical stock', pilih_sebab:'Reason', tulis_sebab_ph:'Enter reason...',
      sebab_beli_pagi:'Morning prep / restock', sebab_koreksi_hitung:'Count correction', sebab_rusak_buang:'Spoiled / wasted', sebab_lainnya:'Other',
      simpan_stok:'Save Stock', jenis_stok_awal:'Initial', jenis_stok_masuk:'In', jenis_stok_jual:'Sold', jenis_stok_retur:'Returned', jenis_stok_penyesuaian:'Adjusted',
      riwayat_terakhir_stok:'Recent Stock Movements', riwayat_menu_stok:'Menu History',
      belum_ada_menu_stok:'No menus yet. Add menus in Menu Setup tab.', stok_cari_kosong:'No menus match your search.',
      belum_ada_riwayat_stok:'No stock movement history yet.', stok_jumlah_wajib_pos:'Quantity to add must be greater than 0.',
      stok_baru_tidak_negatif:'New stock cannot be negative.', stok_sebab_wajib:'Reason is required.',
      stok_berhasil_disimpan:'Stock updated successfully.', stok_sisa_label:'Bal', stok_oleh_label:'By', daftar_stok_menu:'Menu Stock List',
      daftar_bahan:'Ingredients', tombol_bahan_baru:'+ New Ingredient', cari_bahan_ph:'Search ingredient...',
      belum_ada_bahan:'No ingredients yet. Add one with New Ingredient.', bahan_cari_kosong:'No ingredients match your search.',
      nama_bahan:'Ingredient Name', nama_bahan_ph:'e.g. Chicken, Rice', satuan_bahan:'Unit', satuan_bahan_ph:'Select unit',
      satuan_gram:'gram', satuan_kilo:'kilo', satuan_ml:'ml', satuan_liter:'liter', satuan_pcs:'pcs', satuan_potong:'cut', satuan_biji:'piece',
      stok_awal_bahan:'Initial stock', harga_beli:'Purchase price', harga_beli_opsional:'Purchase price (optional)',
      panel_bahan_baru:'New Ingredient', simpan_bahan:'Save Ingredient', bahan_berhasil_dibuat:'Ingredient added successfully.',
      bahan_berhasil_dihapus:'Ingredient deleted successfully.', bahan_nama_wajib:'Ingredient name is required.',
      bahan_satuan_wajib:'Select an ingredient unit from the fixed list: gram, kilo, ml, liter, pcs, potong, biji.',
      bahan_satuan_terkunci:'Ingredient unit is locked and cannot be changed.',
      bahan_stok_tidak_negatif:'Ingredient stock cannot be negative.', bahan_jumlah_wajib_pos:'Quantity to add must be greater than 0.',
      bahan_harga_tidak_valid:'Purchase price is invalid.', konfirmasi_hapus_bahan:'Delete this ingredient?',
      panel_tambah_bahan:'Add Ingredient Stock', panel_atur_bahan:'Adjust Ingredient Stock', riwayat_bahan_stok:'Ingredient History',
      tombol_rincian:'Recipe', label_dari_bahan:'From ingredients', stok_mengikuti_bahan_hint:'This menu stock follows ingredients.',
      panel_rincian_menu:'Menu Recipe', rincian_tambah_baris:'+ Add Ingredient',
      rincian_kosong_manual:'Empty list means portion stock is managed manually.',
      rincian_perkiraan_porsi:'Estimated portions available', rincian_pilih_bahan:'-- Select ingredient --',
      rincian_qty_per_porsi:'Qty / portion', rincian_simpan:'Save Recipe',
      rincian_berhasil_disimpan:'Menu recipe saved successfully.',
      rincian_belum_ada_bahan:'No ingredients yet. Add ingredients first in the Ingredients section.',
      rincian_qty_wajib_pos:'Recipe quantity must be greater than 0.', rincian_bahan_wajib:'Select an ingredient on every row.',
      rincian_satuan_wajib:'Select a unit on every recipe row.',
      rincian_satuan_beda_keluarga:'Recipe unit must match the ingredient unit family.',
      rincian_bahan_dobel:'Duplicate ingredients are not allowed in one recipe.', rincian_stok_label:'Stock',
      pembatas:'Limiter', menu_pembatas_label:'Limited by', berbagi:'Shared', menu_berbagi_bahan:'Shared ingredient', cukup_porsi:'Enough for',
      peringatan_stok_kurang_lanjut:'Warning: Stock for this menu is not enough. Sell anyway?',
      tombol_kurang_bahan:'Deduct', panel_kurang_bahan:'Deduct Ingredient', jumlah_kurang:'Quantity to deduct',
      kurang_bahan_berhasil:'Ingredient stock deducted successfully.', kurang_bahan_wajib_pos:'Deduction amount must be greater than 0.',
      alasan_rusak:'Spoiled', alasan_tumpah:'Spilled', alasan_makan_staf:'Staff meal', alasan_lain_lain:'Other',
      betulkan_stok:'Correct Stock', selisih:'Difference', buang:'Waste', pengesahan_stok:'Physical count verified',
      pesan_jumlah_tersedia:'Order available amount', sesuaikan_tersedia:'Adjust to available quantities',
      menu_dikeluarkan_habis:'Sold-out items removed from cart',
      tampilkan_sisa_katalog:'Show remaining in catalog', tinggal_sisa:'Only',
      tukar_cara_stok:'Switch stock mode',
      pengesahan_tukar_ke_resep:'Remaining portion stock will be ignored and not converted into ingredients. Future sales will deduct ingredients.',
      pengesahan_tukar_ke_porsi:'Ingredients will no longer be deducted for this menu. Ingredient stock stays for other menus.',
      isi_rincian_dulu:'Fill in recipe ingredients first.',
      stok_porsi_awal:'Initial portion stock',
      semak_pagi:'Morning check',
      tetap_habis:'Keep sold out',
      masih_bisa_jual:'Still sellable',
      buang_sisa:'Discard remaining',
      lewati:'Skip',
      stok_minus_peringatan:'Negative stock warning',
      kira_porsi:'Count portions', kira_resep:'Count by recipe',
      pilih_cara_stok:'Choose stock counting method', wajib_pilih_cara_stok:'Please choose Count portions or Count by recipe first.',
      tandai_habis:'Mark sold out', buka_lagi:'Reopen',
      menu_ditandai_habis:'Marked sold out', tetap_jual:'Sell anyway?',
      konfirmasi_habis_kasir:'This menu is marked sold out. Sell anyway?',
      pesan_habis_pelayan:'This menu is marked sold out and cannot be ordered.',
      pesan_habis_pelanggan:'Sorry, this menu is currently sold out.',
      verifikasi_stok_kurang:'Not enough stock during verification',
      verifikasi_ditandai_habis:'This menu is marked sold out',
      verifikasi_tetap_menunggu:'Order remains pending.',
      verifikasi_paksa_konfirmasi:'Strong warning: stock is insufficient or menu is marked sold out. Force verify and send to Kitchen anyway?',
      verifikasi_dibatalkan_paksa:'Verification cancelled. Order remains pending.',
      terima_grup:'Accept Group → Kitchen',
      tolak_grup:'Reject Group',
      nota_grup_tunggu:'Group Bill',
      daftar_menu_dapur:'Kitchen Menu List',
      ruang_grow:'Grow', grow_judul:'Grow Summary',
      grow_omzet_hari_ini:'Sales Today', grow_lawan_kemarin:'Vs Yesterday (Same Time)',
      grow_kemarin_label:'Yesterday', grow_kemarin_kosong:'No data for yesterday',
      grow_naik:'Up', grow_turun:'Down', grow_sama:'Flat',
      grow_pesanan_hari_ini:'Orders Today', grow_porsi_terjual:'Portions sold',
      grow_batal_7_hari:'Cancelled 7d', grow_menu_terlaris:'Top Menus (7 Days)',
      grow_menu_sepi:'Slow Menus (14 Days)', grow_stok_menipis:'Low Stock (≤3 Days)',
      grow_stok_habis:'Out of Stock', grow_bahan_menipis:'Low Ingredients (≤3 Days)',
      grow_jam_ramai:'Busy Hours (14 Days)', grow_jam_puncak:'Peak hour',
      grow_porsi_label:'portions', grow_pesanan_label:'orders',
      grow_terjual_7_hari:'Sold 7d', grow_laju_hari:'/day', grow_sisa_hari:'days left',
      grow_kosong_terlaris:'No completed sales in the last 7 days yet.',
      grow_kosong_sepi:'No slow menus. Every active menu sold in the last 14 days.',
      grow_kosong_stok_menipis:'No menu stock is estimated to run out within 3 days.',
      grow_kosong_stok_habis:'No active menus are out of stock.',
      grow_kosong_bahan_menipis:'No ingredients are estimated to run out within 3 days.',
      grow_kosong_jam_ramai:'No completed orders in the last 14 days to show busy hours yet.',
      grow_saran_judul:'Suggested Actions', grow_saran_periksa:'Check Suggestions',
      grow_saran_terima:'Accept', grow_saran_abaikan:'Dismiss',
      grow_saran_konfirmasi_abaikan:'Confirm Dismiss', grow_saran_alasan_ph:'Short reason (optional)...',
      grow_saran_akibat:'Effect', grow_saran_akibat_diskon:'discount', grow_saran_persen:'percent',
      grow_saran_akibat_harga:'price becomes', grow_saran_akibat_pengingat:'Reminder only, no data changed.',
      grow_saran_kosong:'No new suggestions yet. Press Check Suggestions.',
      grow_saran_riwayat_judul:'Last 10 Decisions', grow_saran_riwayat_kosong:'No suggestion decisions yet.',
      grow_saran_status_baru:'New', grow_saran_status_diterima:'Accepted',
      grow_saran_status_diabaikan:'Dismissed', grow_saran_status_selesai:'Done',
      grow_saran_hasil_dibuat:'new suggestions created', grow_saran_hasil_dilewati:'skipped',
      grow_saran_alasan_label:'Reason', grow_saran_berhasil_diterima:'Suggestion accepted and applied.',
      grow_saran_berhasil_selesai:'Reminder marked done.', grow_saran_berhasil_diabaikan:'Suggestion dismissed.',
      grow_saran_aksi_tidak_dikenal:'Unrecognized action.',
      grow_saran_badge_ai:'AI',
      grow_briefing_judul:'Morning Briefing',
      grow_briefing_kosong:'No morning briefing yet. It is generated automatically around 2 AM after a day with sales.',
      grow_briefing_kemarin:'Yesterday',
      grow_briefing_prioritas:'One Priority Today',
      grow_briefing_angka:'One Number to Watch',
      grow_briefing_saya_buat:'I will do this',
      grow_briefing_tidak_cocok:'Not a fit',
      grow_briefing_respon_tersimpan:'Response saved.',
      grow_briefing_respon_buat_ok:'Marked: I will do this',
      grow_briefing_respon_tidak_ok:'Marked: Not a fit',
      grow_briefing_hasil_judul:'Results from 7 Days Ago',
      grow_briefing_demo_badge:'Sample from demo shop',
      grow_briefing_demo_info:'Your own shop suggestions will appear after 3 days of sales.',
      grow_briefing_hari_jualan:'Sales days recorded',
      grow_mingguan_judul:'Weekly Report',
      grow_mingguan_kosong:'No weekly report yet.',
      grow_mingguan_sorotan:'Weekly Highlights',
      grow_select_judul:'Choose Issue (SELECT)',
      grow_select_paling_penting:'Most important today',
      grow_select_masuk:'Open →',
      grow_select_tingkat:'Step',
      grow_select_tidak_cocok:'Not a fit',
      grow_select_kembali:'Back',
      grow_select_mula_semula:'Pick another issue',
      grow_select_saya_buat:'I will do this',
      grow_select_perkiraan:'Est. outcome (RM)',
      grow_select_usaha:'Effort',
      grow_select_usaha_ringan:'Light',
      grow_select_usaha_sedang:'Medium',
      grow_select_modal:'Capital (RM)',
      grow_select_risiko:'Risk',
      grow_select_sesi_habis:'Session expired (30 minutes). Please choose again.',
      grow_select_tersimpan:'SELECT decision saved.',
      grow_lock_badge:'Pro / Add-on Feature',
      grow_lock_judul:'Grow + SELECT is locked for this shop',
      grow_lock_desc:'Get daily summaries, morning briefings, action tips, and guided SELECT flows built from your own shop data.',
      grow_lock_addon_lbl:'Grow Add-on',
      grow_lock_paket_lbl:'Included in plan',
      grow_lock_per_bln:'/ month',
      grow_lock_beli_addon:'Buy Grow Add-on',
      grow_lock_naik_paket:'Upgrade to',
      grow_lock_lihat_contoh:'See Example',
      grow_onboard_badge:'Getting Started',
      grow_onboard_judul:'Set up your shop to unlock Grow insights',
      grow_onboard_desc:'Grow shows real briefings and advice once there are enough sales days recorded.',
      grow_onboard_s1_judul:'1. Add menu items',
      grow_onboard_s1_desc:'Enter menu names, selling prices, and costs.',
      grow_onboard_s1_btn:'Open Menu Manager',
      grow_onboard_s2_judul:'2. Fill stock',
      grow_onboard_s2_desc:'Add menu and ingredient stock so Grow can alert you when stock runs low.',
      grow_onboard_s2_btn:'Open Stock',
      grow_onboard_s3_judul:'3. Record sales',
      grow_onboard_s3_desc:'Record orders in Cashier for at least',
      grow_onboard_hari:'days',
      grow_demo_tutup:'Close example',
      grow_demo_lanjut:'See Choices →',
      grow_demo_kembali:'← Back',
      grow_demo_langkah_1:'Step 1/3 • Problem',
      grow_demo_langkah_2:'Step 2/3 • Choice',
      grow_demo_langkah_3:'Step 3/3 • Result',
      grow_demo_menu_asli:'Using your shop menu name',
      grow_demo_menu_umum:'Using a Malaysian eatery example',
      grow_demo_tambahan_bln:'Est. extra profit / month',
      grow_demo_kembali_awal:'Back to Getting Started',
      menu_contoh_badge:'Sample',
      menu_contoh_pasang:'Install Sample Menu',
      menu_contoh_hapus:'Delete Sample Menu',
      menu_contoh_ok:'sample menu items installed.',
      menu_contoh_sudah:'Sample menu is already installed.',
      menu_contoh_hapus_ok:'sample menu items deleted.',
      menu_contoh_kosong:'No sample menu items to delete.',
      menu_contoh_konfirm_hapus:'Delete sample menu items only? Your own menus stay untouched.',
      panduan_judul:'Shop Setup Guide',
      panduan_sub:'5 steps to your first order',
      panduan_tutup:'Close guide',
      panduan_s1:'Add menus or install sample menu',
      panduan_s2:'Set up tables',
      panduan_s3:'Add staff + PIN',
      panduan_s4:'Set tax and payment QR',
      panduan_s5:'Try your first order',
      panduan_btn_meja_cepat:'Create Tables 1-5',
      panduan_meja_ok:'tables created.',
      panduan_meja_sudah:'Tables 1-5 already exist.',
      panduan_btn_staf:'Add Staff',
      panduan_btn_pengaturan:'Open Settings',
      panduan_btn_kasir:'Open Cashier',
      panduan_btn_kelola:'Manage Menu',
      panduan_selesai:'All steps completed!',
      cabang_judul:'Branches',
      cabang_btn_bikin:'Create New Branch',
      cabang_nama_ph:'Branch name',
      cabang_email_ph:'Branch owner email',
      cabang_simpan:'Create Branch',
      cabang_aktif:'Active',
      cabang_setup:'Setup',
      cabang_setup_banner_judul:'This branch is in Setup mode',
      cabang_setup_banner_isi:'You can set up menus, tables, kitchens & staff. Orders and public catalog are disabled until a plan is activated.',
      cabang_setup_banner_btn:'Activate Branch',
      cabang_bayar_judul:'Branch Billing',
      cabang_bayar_sub:'Choose a monthly or annual plan for this branch.',
      cabang_bayar_induk:'Parent',
      cabang_bayar_info_setup:'Branch status: Setup. Active for +30 days (monthly) or +365 days (annual) from admin approval.',
      cabang_bayar_info_aktif:'Active branch — renewals keep branch pricing.',
      cabang_bayar_sec_bulanan:'1. Choose Monthly Branch Plan',
      cabang_bayar_sec_tahunan:'Choose Annual Branch Plan',
      cabang_paket_starter:'Starter Plan',
      cabang_paket_pro:'Pro Plan',
      cabang_paket_atas:'Top Plan',
      cabang_bayar_bulan:'month',
      cabang_bayar_tahun:'year',
      cabang_bayar_status_setup:'Status: Setup (not active yet)',
      cabang_kosong:'No other branches yet.',
      cabang_info_salin:'Copies menus, kitchens, tax settings & Tables 1-5 (no staff, PIN, orders, stock).',
      cabang_ok:'Branch created:',
      ringkasan_omzet_hari_ini:'Sales Today',
      ringkasan_transaksi_hari_ini:'Transactions Today',
      ringkasan_menu_terlaris:'Top Menu',
      ringkasan_stok_mau_habis:'Low Stock',
      ringkasan_vs_kemarin:'vs yesterday',
      ringkasan_kemarin_nol:'Yesterday 0',
      ringkasan_belum_transaksi:'No transactions today',
      ringkasan_pesanan_selesai:'completed orders',
      ringkasan_terjual:'sold',
      ringkasan_stok_aman:'Stock is safe',
      ringkasan_menu_perlu_isi:'items to restock (≤5)',
      pesanan:'Orders',
      kds_pesanan:'KDS Orders',
      bersihkan_cache:'Clear Cache',
      data_per:'Data as of',
      terkunci_coba_lagi:'Locked. Try again in',
      detik:'seconds',
      trial_habis_order:'Trial expired, cannot send order',
      gagal_cek_lisensi:'Failed to check license',
      mode_offline_saja:'Offline Mode (View Only)',
      mode_offline_dapur_desc:'Connect to the internet to verify license before opening kitchen.',
      mode_offline_pelayan_desc:'Connect to the internet to verify license before starting service.',
      toko_label:'Shop',
      order_selesai_terkunci:'Completed order is locked and cannot change status.',
      aktif_label:'active',
      batal_label:'cancelled',
      gagal_muat_server:'Offline / Failed to load orders from server',
      jaringan_putus:'Connection lost',
      offline_tag:'(Offline)',
      menu_v_label:'Menu v',
      gagal_tolak_order:'Failed to reject order.',
      kasir_title_page:'Cashier - KasirMudah',
      pelayan_title_page:'Waiter - KasirMudah',
      dapur_title_page:'Kitchen - KasirMudah',
      menu_title_page:'Digital Menu',
      warung_default:'Shop',
      absen:'Attendance',
      absen_staf:'Staff Attendance',
      absen_sub:'Select your name, enter 4-digit PIN, then press Clock In or Clock Out.',
      pin_staf_4:'Staff PIN (4 digits)',
      absen_masuk_btn:'Clock In',
      absen_pulang_btn:'Clock Out',
      absen_pilih_staf_dulu:'Select staff name first.',
      absen_masuk_ok:'Clock-in recorded',
      absen_pulang_ok:'Clock-out recorded',
      absen_pukul:'at',
      gagal_absen:'Failed to process attendance.',
      belum_ada_staf:'No staff data yet',
      jam_singkat:'hr',
      mnt_singkat:'min',
      jadwal_hari_ini:"Today's Schedule",
      memuat_jadwal:'Loading schedule...',
      staf_dijadwalkan:'staff scheduled',
      tidak_ada_jadwal:'No work schedule today.',
      gagal_muat_jadwal:"Failed to load today's schedule.",
      buat_order:'Create Order',
      gabung_meja:'Merge Tables',
      pilih_meja_tipe:'Select Table & Order Type',
      keranjang_dapur:'Order Cart to Kitchen',
      hp_loyalty_opt:'Loyalty Phone No. (optional)',
      hp_contoh_ph:'e.g. 0123456789',
      cek_poin:'Check Points',
      loyalty_kosongkan_hint:'Leave blank if not collecting points.',
      tukar_poin_potongan:'Redeem Points for Discount',
      min_label:'Min',
      loyalty_isi_hp:'Enter customer phone number first.',
      loyalty_mengecek:'Checking points balance...',
      loyalty_pelanggan_baru:'New customer',
      loyalty_saldo:'Balance',
      loyalty_poin:'points',
      loyalty_kunjungan:'visits',
      gagal_cek_poin:'Failed to check points balance.',
      loyalty_min_tukar:'Minimum redeem',
      loyalty_saldo_kurang:'Insufficient points balance',
      loyalty_tukar_btn:'Redeem',
      loyalty_potongan:'discount',
      gabung_min_2:'Select at least 2 tables with active orders:',
      gabung_nama_opt:'Combined Bill Name (optional)',
      gabung_nama_ph:'Auto: Table 1 + Table 2',
      gabungkan:'Merge',
      gabung_min_2_err:'Select at least 2 tables to merge.',
      menggabung:'Merging...',
      gagal_gabung:'Failed to merge tables.',
      gagal_pisah:'Failed to split table.',
      tidak_ada_meja_lain:'No other table available.',
      struk_offline_warn:'Warning: Offline mode — prices as of',
      struk_tersalin:'Receipt copied!',
      struk_gagal_salin:'Failed to copy receipt.',
      kirim_rawbt_info:'Sending to RawBT app (Android Thermal Printer). If it does not open, use Print or Copy.',
      bayar_campur_belum_pas:'Mixed payment total does not match',
      bayar_campur_harus_pas:'Mixed payment total must equal',
      bayar_campur_sisa:'Remaining',
      bayar_campur_online_err:'Mixed Payment requires an online connection so details are saved.',
      gagal_bayar:'Failed to process payment.',
      gagal_split:'Failed to process Split Bill.',
      lunas_offline_msg:'paid OFFLINE! Will sync when online.',
      gagal_verif:'Failed to verify.',
      gagal_verif_paksa:'Failed to force verify.',
      gagal_verif_grup:'Failed to verify group.',
      gagal_verif_paksa_grup:'Failed to force verify group.',
      gagal_tolak_grup:'Failed to reject order group.',
      nav_bayar:'Pay',
      nav_shift:'Shift',
      bayar_meja_tab:'Pay Table',
      pilih_menu_title:'Select Menu',
      item_label:'item',
      lanjut_bayar_online:'Continue Online Payment',
      hp_loyalty_menu_lbl:'Phone No. (optional, for loyalty points)',
      bayar_online:'Online Payment',
      bayar_online_sub:'Complete payment before time runs out.',
      bayar_online_menyiapkan:'Preparing payment...',
      bayar_online_scan_qr:'Scan the QR above with your e-wallet or mobile banking app.',
      bayar_sekarang:'Pay Now',
      bayar_online_auto_cek:'This page automatically checks payment status every 4 seconds.',
      bayar_online_menunggu:'Waiting for payment confirmation...',
      bayar_di_kasir_btn:'Pay at Cashier',
      gagal_buat_bayar_online:'Failed to create online payment. You can pay directly at the cashier.',
      lanjut_bayar_kasir_alert:'Please proceed to pay directly at the cashier. Your order has been recorded.',
      qr_tidak_tersedia:'QR unavailable',
      ref_label:'Ref',
      pembayaran_diterima_judul:'Payment received, order sent to kitchen',
      pembayaran_diterima_desc:'Thank you! Your order is being prepared.',
      lihat_pesanan:'View Order',
      waktu_bayar_habis_judul:'Payment expired, order cancelled',
      waktu_bayar_habis_desc:'Please place a new order if you still wish to order.',
      pesan_lagi:'Order Again',
      bayar_gagal_judul:'Payment failed',
      bayar_gagal_desc:'Please reorder or pay directly at the cashier.',
      bayar_dulu_banner:'Pay first, sent straight to kitchen',
      tunggu_pelayan_banner:'Wait for waiter confirmation',
      bayar_dulu_info:'Pay first, sent straight to kitchen once payment is received.',
      modal_qr_judul_online:'Your Order (Online Payment)',
      modal_qr_sub_online:'Pay first, sent straight to kitchen.',
      lanjut_ke_pembayaran:'Proceed to Payment',
      loyalty_belanja:'Spend',
      siapkan_tagihan_server:'Preparing bill from server...',
      sesi_meja_hilang:'Table session not found. You can continue paying directly at the cashier.',
      bayar_online_bermasalah:'Online payment is having an issue',
      coba_atau_kasir:'Try again or pay at the cashier.',
      menunggu_bayar:'Waiting for Payment',
      stok_habis_list_prefix:'The following menu items are sold out',
      stok_kurang_list_prefix:'Insufficient stock',
      maaf_prefix:'Sorry,',
      keranjang_tetap_simpan:'Your cart is still saved.',
      menu_ini_label:'this item',
      sudah_habis_label:'is sold out',
      stok_label:'stock',
      tidak_mencukupi_label:'is insufficient',
      menu_tidak_ditemukan_prefix:'Menu',
      menu_tidak_ditemukan_suffix:'not found. Remove from cart and choose again.',
      opt_label:'opt',
      ink_label:'incl',
      laporan_batal:'Cancelled Orders Report',
      batal_per_alasan:'By Reason',
      batal_per_staf:'By Staff',
      harga_beli_per_satuan:'Purchase price per unit (optional, e.g. per kilo / per liter)',
      rincian_perkiraan_modal:'Automatic cost from recipe',
      rincian_tambah_bahan:'Add Ingredient',
      bos_page_title:'Owner - KasirMudah',
      perpanjang_page_title:'Renew - KasirMudah',
      tambahan_page_title:'Add Quota & Add-ons - KasirMudah',
      bos_backoffice_chip:'Backoffice',
      bos_bersihkan_cache:'Clear Cache',
      bos_membersihkan:'Clearing...',
      bos_cache_dibersihkan:'Local cache cleared & data reloaded.',
      bos_cache_gagal:'Failed to clear cache',
      bos_data_per:'Data as of',
      bos_cache_versi_menu:'Menu version:',
      bos_cache_judul:'Cache & Menu Version',
      bos_refresh_data:'Refresh Data',
      bos_ringkasan_aria:'Today summary',
      bos_menyimpan:'Saving...',
      bos_menghapus:'Deleting...',
      bos_belum_tersimpan:'Not saved yet, try again',
      bos_tidak_ada_internet:'No internet connection. Not saved, please try again.',
      bos_terjadi_kesalahan:'An error occurred',
      bos_sesi_habis:'Owner session expired, please log in again',
      bos_kuota_penuh_lbl:'Quota full',
      bos_kuota_sudah_penuh:'Quota is full.',
      bos_tanya_tambah_kuota:'Add quota now?',
      bos_trial_habis_tambah:'Trial expired, cannot add new data',
      bos_data_offline_terkirim:'offline records sent.',
      bos_salin_ok:'Copied!',
      bos_salin_gagal_auto:'Could not copy automatically. Use Print or WhatsApp.',
      bos_salin_gagal:'Failed to copy:',
      bos_popup_diblokir:'Popup blocked by browser. Allow popups to print QR.',
      bos_ya:'Yes',
      bos_tidak:'No',
      bos_isi_pin_baru_4:'Enter a 4-digit new PIN first!',
      bos_pin_harus_4:'PIN must be 4 digits!',
      bos_konfirm_tukar_pin_a:'Change Owner PIN to "',
      bos_konfirm_tukar_pin_b:'"? All devices will use this new PIN.',
      bos_menyimpan_pin_baru:'Saving new PIN...',
      bos_menyimpan_pin_pemilik:'Saving new Owner PIN...',
      bos_pin_baru_disimpan:'New PIN saved.',
      bos_pin_pemilik_tersimpan:'New Owner PIN saved successfully.',
      bos_gagal_ganti_pin:'Failed to change PIN',
      bos_isi_email_dulu:'Enter email first',
      bos_email_bukan_pemilik:'This email is not the owner of this shop.',
      bos_otp_dikirim_ke:'OTP sent to',
      bos_isi_otp_dulu:'Enter OTP first',
      bos_modul_otp_belum_siap:'OTP module is not ready',
      bos_pin_reset_ok:'New PIN saved. Please sign in with the new PIN.',
      bos_pilih_tanggal_dulu:'Select a single date first!',
      bos_isi_dari_sampai:'Fill From & To dates!',
      bos_dari_lebih_sampai:'From date cannot be later than To date!',
      bos_pilih_tanggal:'Select a date!',
      bos_isi_target_positif:'Enter a target greater than 0!',
      bos_biaya_disimpan:'Operating expenses saved.',
      bos_gagal_simpan_biaya:'Failed to save expenses',
      bos_target_disimpan:'Daily target saved.',
      bos_gagal_simpan_target:'Failed to save target',
      bos_kas_disimpan:'Daily cash data saved.',
      bos_gagal_simpan_kas:'Failed to save cash data',
      bos_gagal_simpan_server:'Failed to save to server',
      bos_isi_no_wa:'Enter WhatsApp number!',
      bos_biaya_label_prefix:'Expenses',
      bos_arsip_batal_kosong:'No CANCELLED orders >30 days. For COMPLETED orders >45 days, use Recap & Archive >45 Days.',
      bos_arsip_batal_konfirm_a:'Delete',
      bos_arsip_batal_konfirm_b:'CANCELLED orders >30 days?',
      bos_arsip_harus_online:'Must be online to save recap & archive orders.',
      bos_arsip_auto_berjalan:'Auto-archive is running, wait a few seconds and try again.',
      bos_arsip_45_kosong:'No COMPLETED/CANCELLED orders older than 45 days.',
      bos_arsip_45_konfirm_judul:'Recap & archive',
      bos_arsip_45_order_selesai:'Completed orders:',
      bos_arsip_45_order_batal:'Cancelled orders:',
      bos_arsip_45_konfirm_nota:'Monthly sales summary will be saved permanently before order details are deleted.',
      bos_arsip_45_ok_a:'Success!',
      bos_arsip_45_ok_b:'orders >45 days have been recapped & archived.',
      bos_arsip_order_45:'orders >45 days?',
      cabang_btn_sinkron_menu:'Sync menu to another branch',
      cabang_paket_label:'Branch Plan',
      cabang_opt_starter:'RM 29 — Starter (Branch RM 25/mo)',
      cabang_opt_business:'RM 59 — Business (Branch RM 45/mo)',
      cabang_opt_pro:'RM 99 — Pro (Branch RM 75/mo)',
      cabang_isi_nama_dulu:'Enter branch name first.',
      cabang_email_tidak_valid:'Branch owner email is invalid.',
      cabang_gagal_bikin:'Failed to create branch',
      cabang_gagal_muat:'Failed to load branches',
      cabang_gagal_ringkasan:'Failed to load combined summary',
      cabang_hari_ini_lbl:'Today:',
      cabang_bulan_ini_lbl:'This month:',
      cabang_total_gabungan:'Combined Total',
      cabang_total_label:'Total',
      cabang_toko_unit:'shops',
      cabang_note_pisah_uang:'Totals are separated by currency and not summed across currencies.',
      cabang_note_tz_fb:'Shops without a saved timezone use fallback',
      cabang_note_cur_fb:'Shops without a saved currency use fallback',
      sinkron_judul:'Sync Menu to Another Branch',
      sinkron_desc:'Destination branch stock is unchanged. Menus only in the destination are not deleted. Ingredients and recipes are not copied. Manual cost is copied only for selected items.',
      sinkron_pilih_tujuan:'Select Destination Branch',
      sinkron_terapkan_btn:'Apply Sync',
      sinkron_sum_baru:'new items',
      sinkron_sum_beda:'price changes',
      sinkron_sum_sama:'same price',
      sinkron_sum_hanya_tujuan:'only in destination (not deleted)',
      sinkron_tidak_ada_beda:'No menu or price differences with destination branch.',
      sinkron_badge_baru:'New',
      sinkron_badge_beda:'Price differs',
      sinkron_modal_txt:'Cost',
      sinkron_resep_tidak_salin:'Recipe not copied (initial cost 0)',
      sinkron_modal_tujuan_tetap:'Destination cost unchanged (recipe source not copied)',
      sinkron_stok_tujuan_awal:'Initial destination stock: 0',
      sinkron_stok_tujuan_tetap:'Destination stock unchanged',
      sinkron_sec_baru:'New Menus',
      sinkron_sec_beda:'Price Changes',
      sinkron_sec_beda_hint:'— unchecked by default',
      sinkron_pilih_tujuan_dulu:'Select a destination branch first.',
      sinkron_membandingkan:'Comparing menus with',
      sinkron_gagal_preview:'Failed to load menu comparison.',
      sinkron_gagal_daftar:'Failed to load branch list.',
      sinkron_belum_ada_lain:'No other branches yet',
      sinkron_belum_ada_lain_desc:'You do not have another branch to sync menus to yet.',
      sinkron_centang_min1:'Select at least one menu item to sync.',
      sinkron_selesai_a:'Sync completed to',
      sinkron_selesai_b:'items added,',
      sinkron_selesai_c:'prices/costs updated. Destination stock and recipes unchanged.',
      sinkron_gagal_apply:'Failed to sync menu to destination branch.',
      sinkron_harga_lbl:'Price',
      negara_kedai_label:'Shop Country',
      negara_opt_my:'Malaysia (RM, MYT, SST, Billplz, +60)',
      negara_opt_id:'Indonesia (Rp, WIB, PPN, Midtrans, +62)',
      negara_simpan_btn:'Save Country',
      negara_konfirm_judul:'Confirm Shop Country Change',
      negara_konfirm_nota:'Afterwards, you can still change currency, timezone, tax, or gateway individually.',
      negara_konfirm_ya:'Yes, Change Country',
      negara_asal_mata_uang:'currency',
      negara_asal_default:'default',
      negara_info_inferred_a:'Detected from',
      negara_info_inferred_b:'— not saved permanently yet. Other data is unchanged.',
      negara_info_aktif_suf:'Currency, timezone, tax & gateway can still be adjusted individually.',
      negara_gagal_muat:'Failed to load shop country:',
      negara_gagal_simpan:'Failed to save shop country.',
      negara_gagal_simpan_lbl:'Failed to save country',
      negara_saat_ini:'current',
      negara_konfirm_tanya_a:'Change shop country from',
      negara_konfirm_tanya_b:'to',
      negara_konfirm_tanya_c:'? The following settings will be prefilled:',
      negara_det_uang:'Currency:',
      negara_det_desimal:'decimals',
      negara_det_tz:'Timezone:',
      negara_det_pajak:'Tax label:',
      negara_det_persen_tetap:'(existing rate kept)',
      negara_det_gw:'Payment gateway:',
      negara_det_hp:'Loyalty phone code:',
      negara_pilih_valid:'Select Malaysia or Indonesia.',
      negara_diatur_ke:'Shop country set to',
      negara_gw_reset_a:'Gateway was disabled automatically because provider changed; please enter your',
      negara_gw_reset_b:' key.',
      bos_tulis_simbol_dulu:'Enter a symbol first, e.g. RM / Rp',
      bos_konfirm_uang_a:'Save shop currency as "',
      bos_konfirm_uang_b:'"? All devices will use this.',
      bos_konfirm_uang_lagi:'Are you sure? Press OK again to confirm.',
      bos_uang_sekarang:'Current:',
      bos_uang_ada_sen:'With decimals',
      bos_uang_tidak_sen:'No decimals',
      bos_uang_disimpan:'Shop currency saved:',
      bos_uang_gagal:'Failed to save currency:',
      bos_uang_gagal_server:'Failed to save currency to server',
      bos_uang_btn_rm:'RM - Malaysia',
      bos_uang_btn_rp:'Rp - Indonesia',
      bos_tz_label:'Shop Timezone',
      bos_tz_simpan_btn:'Save Timezone',
      bos_tz_aktif_prefix:'Active:',
      bos_tz_hari_ini:'Today:',
      bos_tz_disimpan:'Shop timezone saved:',
      bos_tz_gagal:'Failed to save timezone',
      bos_tz_gagal_server:'Failed to save timezone to server',
      bos_pajak_persen_ppn:'% Tax (PPN)',
      bos_pajak_persen_sst:'% Tax (SST)',
      bos_pajak_persen_umum:'% Tax (PPN / SST)',
      bos_pajak_inklusif:'(inclusive)',
      bos_pajak_gagal_simpan:'Failed to save tax settings',
      bos_pajak_gagal_server:'Failed to save tax settings to server',
      bos_hemat_gagal_simpan:'Failed to save Lite Mode',
      bos_hemat_gagal_server:'Failed to save Lite Mode to server',
      gw_judul:'Online Payment (Gateway / Method A)',
      gw_desc_html:'Accept dynamic QR / automatic checkout via your own Billplz or Midtrans account. Valid for 15 minutes. <b>Enabled = Method A</b> (pay first, straight to kitchen). <b>Disabled = Method B</b> (order first, wait for waiter confirmation).',
      gw_aktifkan_lbl:'Enable Method A (Disabled = Method B, wait for waiter)',
      gw_provider_lbl:'Gateway Provider',
      gw_mode_lbl:'Mode',
      gw_apikey_ph:'Enter API Key',
      gw_serverkey_ph:'Enter Server Key',
      gw_apikey_billplz_lbl:'API Key (Billplz)',
      gw_serverkey_midtrans_lbl:'Server Key (Midtrans)',
      gw_wh_secret_lbl:'Webhook Secret (x_signature)',
      gw_wh_secret_ph:'Enter X-Signature Key',
      gw_extra_billplz_lbl:'collection_id (required)',
      gw_extra_midtrans_lbl:'Acquirer (optional)',
      gw_extra_billplz_ph:'Example: coll_xxxxxxxx',
      gw_extra_midtrans_ph:'Example: gopay (optional)',
      gw_saved_hint:'already saved, fill only to replace',
      gw_wh_url_lbl:'Webhook URL (paste in Billplz / Midtrans dashboard)',
      gw_simpan_btn:'Save Gateway Settings',
      gw_status_aktif:'Status: ACTIVE',
      gw_status_nonaktif:'Status: Disabled',
      gw_cred_tersimpan:'Credentials saved',
      gw_belum_konfig:'Not configured',
      gw_gagal_muat:'Failed to load gateway config:',
      gw_wajib_midtrans_key:'Midtrans Server Key is required before enabling Method A.',
      gw_wajib_billplz_key:'Billplz API Key is required before enabling Method A.',
      gw_wajib_billplz_wh:'Billplz Webhook Secret (x_signature) is required.',
      gw_wajib_billplz_coll:'Billplz collection_id is required.',
      gw_simpan_ok:'Gateway settings saved',
      gw_gagal_simpan:'Failed to save gateway settings:',
      gw_gagal_simpan_lbl:'Failed to save gateway',
      gw_wh_disalin:'Webhook URL copied:',
      gw_wh_salin_manual:'Could not copy automatically. Copy manually:',
      gw_issues_judul:'Payment Issues',
      gw_issues_muat_ulang:'Reload',
      gw_issues_desc:'Online payment transactions requiring attention (late payment, refund, chargeback).',
      gw_issues_kosong:'No payment issues.',
      gw_issue_telat:'Late Payment',
      gw_issue_masalah:'Issue',
      gw_issue_ket_telat:'Paid late; order already cancelled. Refund or prepare manually.',
      gw_issue_jam:'Time:',
      gw_issue_tandai_selesai:'Mark Resolved',
      gw_issue_ditandai_ok:'Payment issue marked as resolved.',
      gw_issue_gagal_resolve:'Failed to mark resolved',
      gw_issue_gagal_muat:'Failed to load payment issues:',
      loy_judul:'Customer Loyalty Points',
      loy_desc:'Customers earn points upon payment and can redeem them for discounts at checkout.',
      loy_aktifkan_lbl:'Enable customer loyalty points',
      loy_nominal_lbl:'Spend amount per 1 point',
      loy_nominal_ph:'Example: 10',
      loy_nominal_hint:'Example: 10 means spending 10 = 1 point (rounded down).',
      loy_tukar_lbl:'1 point = discount value',
      loy_tukar_ph:'Example: 0.50',
      loy_tukar_hint:'In shop currency (e.g. 0.50 or 500).',
      loy_min_lbl:'Minimum points to redeem',
      loy_min_hint:'Minimum balance before redemption.',
      loy_simpan_btn:'Save Loyalty Settings',
      loy_status_aktif_belanja:'Active • Spend',
      loy_status_poin:'pts',
      loy_status_min:'Min',
      loy_status_nonaktif:'Disabled • Points are not calculated at checkout.',
      loy_gagal_muat:'Failed to load loyalty settings:',
      loy_err_nominal:'Spend amount per point must be at least 1.',
      loy_err_tukar:'Redeem value per point must be 0 or greater.',
      loy_err_min:'Minimum points to redeem must be at least 1.',
      loy_simpan_ok:'Loyalty settings saved.',
      loy_gagal_simpan:'Failed to save loyalty',
      loy_gagal_simpan_srv:'Failed to save loyalty settings',
      absen_judul:'Staff Attendance',
      absen_atur_jadwal:'Set Schedule',
      absen_belum_pulang:'Not Clocked Out',
      absen_rekap_label:'Summary by Staff (by date/range)',
      absen_riwayat_label:'Clock-In / Out History',
      absen_staf_hadir:'staff present',
      absen_belum_pulang_low:'not clocked out',
      absen_telat_low:'late',
      absen_telat_cap:'Late',
      absen_mnt:'min',
      absen_masuk_lbl:'In',
      absen_jadwal_lbl:'Schedule',
      absen_betulkan_btn:'Fix Clock-Out Time',
      absen_hari_hadir:'days present',
      absen_jam_unit:'hrs',
      absen_dikoreksi_bos:'Corrected by Owner',
      absen_edit_pulang:'Edit Clock-Out',
      absen_gagal_muat:'Failed to load attendance:',
      absen_data_tidak_ada:'Attendance record not found.',
      absen_tgl_pulang:'Clock-Out Date',
      absen_jam_pulang:'Clock-Out Time',
      absen_catatan_ph:'E.g. forgot to clock out',
      absen_simpan_koreksi:'Save Correction',
      absen_jam_pulang_wajib:'Clock-out time is required.',
      absen_gagal_koreksi:'Failed to save correction.',
      jadwal_judul:'Set Weekly Staff Schedule',
      jadwal_info:'Check workdays and set start/end times. Changing schedules does not alter past attendance records. Late is flagged if clocking in over 15 minutes past schedule.',
      jadwal_pilih_staf:'Select Staff',
      jadwal_simpan_btn:'Save Schedule',
      jadwal_belum_ada_staf:'No staff data yet.',
      jadwal_libur:'Off',
      jadwal_gagal_muat:'Failed to load staff schedule.',
      jadwal_pilih_staf_dulu:'Select a staff member first.',
      jadwal_lengkapi_jam:'Complete start and end times for',
      jadwal_pulang_lebih_besar:'Clock-out time must be after clock-in time on',
      jadwal_tersimpan:'Schedule saved.',
      jadwal_gagal_simpan:'Failed to save schedule.',
      hari_0:'Sunday',
      hari_1:'Monday',
      hari_2:'Tuesday',
      hari_3:'Wednesday',
      hari_4:'Thursday',
      hari_5:'Friday',
      hari_6:'Saturday',
      komisi_judul:'Staff Commission',
      komisi_atur_btn:'Set Commission',
      komisi_rekap_label:'Summary by Staff (by date/range)',
      komisi_note:'Calculated from paid orders attributed to the waiter, or cashier if no waiter. Cancelled orders are excluded. Changing percentages does not alter past commissions.',
      komisi_modal_judul:'Set Staff Commission Rate',
      komisi_modal_desc:'Enter 0 for no commission. Rate changes only apply to newly paid orders thereafter; past order commissions do not change. Only the owner can view commission settings and summaries.',
      komisi_order_lunas:'paid orders',
      komisi_omzet_lbl:'Sales',
      komisi_total_lbl:'Total commission',
      komisi_kini_lbl:'Now:',
      komisi_lbl:'Commission',
      komisi_gagal_muat:'Failed to load commission:',
      komisi_gagal_daftar:'Failed to load staff commission list.',
      komisi_err_persen:'Commission rate must be between 0 and 100.',
      komisi_disimpan_a:'Commission for',
      komisi_disimpan_b:'saved',
      komisi_gagal_simpan:'Failed to save commission.',
      bos_link_tambah_addon:'🔒 Add Quota & Add-ons',
      bos_link_perpanjang:'Renew / Payment History',
      bos_btn_beli_menu_100:'🔒 Add Menu Quota (+100)',
      bos_info_modal_resep_auto:'Recipe menu cost is calculated automatically from recipe details × ingredient unit price.',
      bos_template_judul:'1. Template',
      bos_konfirm_timpa_data:'Overwrite all data?',
      bos_jenis_tidak_valid:'Invalid data type.',
      bos_kuota_dapur_penuh:'TRIAL Kitchen quota is full',
      bos_kuota_dapur_habis:'Kitchen quota reached',
      bos_kuota_meja_penuh:'Table quota is full.',
      bos_kuota_meja_habis:'Table quota reached',
      bos_kuota_menu_penuh:'Menu quota is full.',
      bos_kuota_menu_habis:'Menu quota reached',
      bos_kuota_staf_habis:'Quota reached',
      bos_kuota_lbl:'Quota',
      bos_isi_nama_dapur:'Enter kitchen name first!',
      bos_nama_dapur_ada_a:'Kitchen name "',
      bos_sudah_ada_b:'" already exists!',
      bos_menambah_dapur:'Adding kitchen',
      bos_gagal_tambah_dapur:'Failed to add kitchen',
      bos_isi_nama_meja:'Enter table name first!',
      bos_nama_meja_ada_a:'Table name "',
      bos_menambah_meja:'Adding table',
      bos_gagal_tambah_meja:'Failed to add table',
      bos_isi_nama_staf:'Enter staff name first!',
      bos_isi_pin_staf_4:'Enter 4-digit staff PIN first!',
      bos_pilih_dapur_staf:'Select a Kitchen for this staff member first!',
      bos_menambah_staf:'Adding staff',
      bos_gagal_tambah_staf:'Failed to add staff',
      bos_isi_nama_menu:'Enter menu name first!',
      bos_isi_harga_positif:'Enter a selling price (> 0)!',
      bos_buat_dapur_dulu:'Create a Kitchen first!',
      bos_nama_menu_ada_a:'Menu name "',
      bos_stok_awal_invalid:'Invalid initial stock!',
      bos_diskon_invalid:'Discount must be 0 - 100%!',
      bos_menambah_menu:'Adding menu',
      bos_gagal_tambah_menu:'Failed to add menu',
      bos_hapus_tidak_ditemukan:'Data to delete not found.',
      bos_gagal_hapus:'Failed to delete',
      bos_menu_tidak_ditemukan:'Menu not found.',
      bos_isi_harga_menu:'Enter menu price first!',
      bos_harga_lebih_0:'Price must be greater than 0!',
      bos_isi_stok_menu:'Enter menu stock first!',
      bos_stok_invalid:'Invalid stock!',
      bos_diskon_prompt:'Discount %:',
      bos_menyimpan_menu:'Saving menu changes',
      bos_gagal_edit_menu:'Failed to edit menu',
      bos_prompt_tambah_stok_a:'Add stock for',
      bos_prompt_tambah_stok_b:'by how many?',
      bos_isi_jumlah_stok:'Enter stock quantity first!',
      bos_jumlah_stok_positif:'Stock quantity must be greater than 0!',
      bos_menambah_stok:'Adding stock',
      bos_gagal_tambah_stok:'Failed to add stock',
      bos_staf_tidak_ditemukan:'Staff not found.',
      bos_prompt_pin_staf:'New 4-digit PIN for',
      bos_prompt_pin_kosong:'(leave blank to keep current):',
      bos_prompt_dapur_untuk:'Kitchen for',
      bos_order_tidak_ditemukan:'Order not found.',
      bos_order_selesai_kunci:'Order is COMPLETED and locked.',
      bos_order_sudah_batal:'Order is already cancelled.',
      bos_order_status_sudah:'Order status is already',
      bos_order_berstatus_selesai:'Order is already COMPLETED.',
      bos_order_selesai_tidak_batal:'COMPLETED orders are locked and cannot be cancelled!',
      bos_order_berstatus_batal:'Order is already CANCELLED.',
      bos_gagal_pasang_contoh:'Failed to install sample menus',
      bos_gagal_hapus_contoh:'Failed to delete sample menus',
      bos_gagal_meja_cepat:'Failed to create quick tables',
      bos_gagal_ubah_sisa:'Failed to update catalogue stock toggle',
      bos_gagal_ubah_habis:'Failed to update sold-out status',
      bos_prompt_harga_beli_a:'Purchase price of',
      bos_prompt_harga_beli_b:'per',
      bos_prompt_harga_beli_c:'(leave blank to clear price):',
      kat_foto_tidak_baca:'Could not read photo',
      kat_hanya_business_info:'Catalogue is only available for Business (RM 59) plans and above. Upgrade on the Renew page.',
      kat_hanya_business_alert:'Catalogue is only available for Business (RM 59) plans and above.',
      kat_fitur_semua_paket:'This feature is already included in all plans.',
      kat_trial_semua_fitur:'TRIAL plan already includes all features and quotas.',
      kat_pro_semua_fitur:'Pro (RM 99) plan already includes all features.',
      kat_kuota_tanpa_batas_a:'Quota for',
      kat_kuota_tanpa_batas_b:'is already unlimited on the RM 99 plan.',
      kat_gagal_simpan_self_order:'Failed to save self-order setting to server',
      kat_wa_msg_halo:'Hello, I want to add Catalogue',
      kat_wa_msg_paket:'Plan: Activate Catalogue (RM 25/month)',
      kat_wa_msg_transfer:'Transfer completed',
      kat_offline_msg:'No internet connection. Not saved yet, try again when online.',
      kat_katalog_status_aktif:'Catalogue: ACTIVE',
      kat_katalog_status_trial:'Catalogue: ACTIVE (Included in TRIAL)',
      kat_katalog_status_pro:'Catalogue: ACTIVE (Included in Pro RM 99)',
      prp_judul:'Choose Plan & Renew',
      prp_sub:'Choose a Monthly or Annual plan for your shop.',
      prp_sec_bulanan:'1. Choose Monthly Plan',
      prp_sec_tahunan:'Annual — Pay 10 Get 12',
      prp_sub_tahunan:'Best value — pay for 10 months and get 12 months active.',
      prp_paket_starter:'Starter Plan',
      prp_paket_business:'Business Plan',
      prp_paket_pro:'Pro Plan',
      prp_per_bulan:'month',
      prp_per_bln_short:'mo',
      prp_per_tahun:'year',
      prp_fitur_starter:'1 Cashier, 1 Waiter, 2 Kitchens, 15 Tables, 100 Menus, Summary Daily Report',
      prp_fitur_business:'2 Cashiers, 3 Waiters, 3 Kitchens, 30 Tables, 300 Menus, Full Reports, Target, Shift, Tax',
      prp_fitur_pro:'5 Cashiers, 10 Waiters, 5 Kitchens, Unlimited Tables, Unlimited Menus, Catalogue, Full Reports, Target, Shift, Tax, Backup, Offline',
      prp_bayar_10_12:'Pay 10 Get 12',
      prp_step2_judul:'2. Payment & Upload Transfer Proof',
      tmb_step1_judul:'1. Payment & Upload Transfer Proof',
      byr_transfer_persis:'Transfer exact amount',
      byr_step_1:'Scan the QR and transfer the exact amount above.',
      byr_step_2_pre:'Confirm the recipient name before paying:',
      byr_step_3:'Take a screenshot of the receipt showing amount, date, recipient name, and reference number.',
      byr_step_4:'Upload that screenshot below.',
      byr_qr_alt:'Payment QR',
      byr_simpan_qr:'Save QR',
      byr_qr_hint_dana:'Open DANA or your banking app and scan this QR. If using the same phone, save the QR first and scan from gallery.',
      byr_qr_hint_tng:'Open Touch \'n Go or your banking app and scan this QR. If using the same phone, save the QR first and scan from gallery.',
      byr_penerima_lbl:'Recipient name shown:',
      byr_rule_1:'No note or remark is needed on the transfer.',
      byr_rule_2:'Amount must be exact—do not pay less or more.',
      byr_nomor_pesanan:'Order Number (Info)',
      byr_paket_dipilih:'Selected Plan',
      byr_addon_dipilih:'Selected Add-on',
      byr_jumlah_bayar:'Amount to Pay',
      byr_upload_criteria:'Receipt screenshot must clearly show: amount, date, recipient name, and reference number.',
      byr_tanggal_transfer:'Transfer Date',
      byr_upload_lbl:'Upload Transfer Receipt Screenshot (Required)',
      byr_upload_hint:'JPG/PNG image format, from gallery or direct screenshot.',
      byr_preview_alt:'Transfer proof preview',
      byr_kirim_bukti_btn:'Submit Payment Proof',
      byr_mengirim:'Submitting...',
      prp_status_judul:'My Payment Status',
      tmb_status_judul:'My Add-on Status',
      byr_memuat_status:'Loading status...',
      prp_cek_note:'Once status becomes <b>Active</b>, press Check Status to re-enter.',
      tmb_cek_note:'Once status becomes <b>Active</b>, press Check License Status.',
      byr_kembali_dash:'← Back to Dashboard',
      byr_hubungi_tg:'Contact Admin (Telegram)',
      byr_email_admin:'Email Admin',
      byr_email_disalin:'Admin email copied:',
      byr_nomor_disalin:'Order number copied:',
      byr_subj_bantuan:'Payment Help',
      byr_body_nomor:'Order Number:',
      byr_body_paket:'Plan:',
      byr_body_jumlah:'Amount:',
      byr_umum:'General',
      byr_gambar_gagal_baca:'Image file could not be read',
      byr_qr_belum_tersedia:'QR file not available yet',
      byr_gagal_proses_bukti:'Failed to process proof image',
      byr_isi_kode_dulu:'Enter your Shop Code first.',
      byr_pending_ada_a:'You still have an order Awaiting Payment (',
      byr_pending_ada_b:'). Complete payment and upload proof below — do not transfer twice.',
      byr_membuat_nomor:'Creating order number...',
      byr_gagal_buat_pesanan:'Failed to create order',
      byr_pesanan_dibuat_a:'Order',
      byr_pesanan_dibuat_b:'created. Transfer exactly',
      byr_pesanan_dibuat_c:'via the QR below then upload the receipt screenshot.',
      byr_gagal_server:'Failed to reach server',
      byr_pilih_paket_dulu:'Select a plan first.',
      byr_pilih_addon_dulu:'Select an add-on first.',
      byr_wajib_upload_bukti:'Uploading a transfer receipt screenshot is required before submitting.',
      byr_gagal_kirim_bukti:'Failed to submit payment proof',
      byr_bukti_diterima:'Proof received and under review. Usually active within 1 minute. This page refreshes automatically.',
      byr_masukkan_kode_status:'Enter Shop Code to view payment status.',
      byr_sambungan_bermasalah:'Connection issue. Press Reload to check again.',
      byr_gagal_muat_status:'Failed to load payment status.',
      byr_aktif_msg_a:'Payment',
      byr_aktif_msg_b:'is now Active!',
      byr_aktif_masa_aktif:'Active until',
      byr_addon_aktif_msg_a:'Add-on',
      byr_addon_aktif_masa:'Shop active until',
      byr_ditolak_msg_a:'Payment proof for',
      byr_ditolak_addon_msg_a:'Add-on proof for',
      byr_ditolak_msg_b:'rejected:',
      prp_belum_ada_pesanan:'No renewal orders yet.',
      tmb_belum_ada_pesanan:'No add-on orders yet.',
      byr_wait_manual:'Manual admin review is in progress. Usually completed within a few business hours. Once approved, the shop can be used immediately. Check your dashboard or press Reload here. Contact admin below if needed.',
      byr_wait_auto:'Proof is being reviewed. Usually active within 1 minute. This page updates automatically.',
      byr_terakhir_dicek:'Last checked',
      byr_reject_note_a:'Proof rejected:',
      byr_reject_note_b:'. If money was already sent, DO NOT transfer again. Contact admin via Telegram or email below and quote this order number.',
      byr_diajukan:'Submitted:',
      byr_diproses:'Processed:',
      byr_lanjut_upload_btn:'Continue Payment & Upload Proof',
      byr_status_menunggu_bayaran:'Awaiting Payment',
      byr_status_menunggu_verifikasi:'Pending Verification',
      byr_status_aktif:'Active',
      byr_status_ditolak:'Rejected',
      byr_gagal_muat_status_short:'Failed to load status.',
      prp_paket_saat_ini:'Current plan:',
      prp_trial_14_sisa:'TRIAL (14 days free) • Remaining:',
      prp_hari_unit:'days',
      prp_sd:'until',
      prp_bulanan:'Monthly',
      prp_tahunan:'Annual',
      prp_lisensi_belum_aktif:'License is not active yet. Please monitor the order status above.',
      tmb_memeriksa_paket:'Checking plan...',
      tmb_paket_aktif_lbl:'Active plan:',
      tmb_notice_rm99:'The RM 99 plan already includes all features, unlimited tables & menus. You can still add waiter, cashier, and kitchen quotas.',
      tmb_notice_trial:'The TRIAL plan already includes all features & quotas. No add-ons needed.',
      tmb_notice_katalog:'Catalogue is only available as an add-on for the RM 59 plan.',
      tmb_btn_menu_100:'Add Menu Quota (+100)',
      tmb_btn_aktifkan_katalog:'Activate Catalogue',
      tmb_btn_grow:'Grow + SELECT Feature',
      tmb_katalog_hanya_rm59:'Catalogue feature is only available as an add-on for the RM 59 plan.',
      tmb_katalog_sudah_aktif:'Catalogue feature is already active for this shop.',
      tmb_grow_termasuk_a:'Grow feature is already included in the',
      tmb_grow_sudah_aktif:'Grow feature is already active for this shop.',
      tmb_lisensi_aktif_ok:'License active! Latest quotas loaded.',
      tmb_lisensi_belum_aktif:'License not active / not renewed yet.',
      tmb_gagal_prefix:'Failed:',
      tmb_membuat_pesanan:'Creating order...',
      cabang_ringkasan_judul:'Combined Multi-Store Summary',
      cabang_ringkasan_refresh:'Refresh',
      bos_berhasil_ditambah:'added successfully.',
      bos_berhasil_dihapus:'deleted successfully.',
      bos_berhasil_diubah:'updated successfully.',
      margin_rugi:'LOSS',
      margin_impas:'BREAK-EVEN',
      margin_tipis:'THIN',
      modal_resep_label:'Cost (recipe)',
      modal_belum_ada_resep:'Cost: no recipe yet',
      harga_bahan_belum_lengkap:'incomplete ingredient prices',
      untung_per_porsi:'Profit',
      alasan_tidak_tercatat:'Not recorded',
      staf_tidak_tercatat:'Not recorded',
      alasan_batal_order:'Order Cancel Reason',
      belum_ada_harga:'No price yet',
      tombol_harga_bahan:'Price',
      bos_wa_addon_halo:'Hi, I would like to add',
      bos_wa_addon_kode:'Code',
      bos_wa_addon_paket:'Plan',
      bos_wa_addon_bayar:'Payment transferred',
      lap_judul:'REPORT',
      lap_tanggal:'Date',
      lap_omset:'Revenue',
      lap_order:'Orders',
      lap_modal:'Cost',
      lap_laba_kotor:'Gross Profit',
      lap_biaya:'Expenses',
      lap_laba_bersih:'Net Profit',
      lap_tunai:'Cash',
      lap_transfer:'Transfer',
      lap_menu_laku:'Top Menu',
      lap_batal:'Cancelled',
      sup_judul:'Suppliers',
      sup_tambah_btn:'+ Supplier',
      sup_tambah_judul:'Add Supplier',
      sup_edit_judul:'Edit Supplier',
      sup_nama:'Supplier Name',
      sup_nama_ph:'Example: Fresh Poultry Supply',
      sup_hp:'Phone Number',
      sup_hp_ph:'Example: +60123456789',
      sup_alamat:'Address',
      sup_alamat_ph:'Supplier address (optional)',
      sup_catatan:'Notes',
      sup_catatan_ph:'Additional notes (optional)',
      sup_aktif:'Active',
      sup_nonaktif:'Inactive',
      sup_nonaktifkan_btn:'Deactivate',
      sup_aktifkan_btn:'Activate',
      sup_kosong:'No suppliers yet. Add one with + Supplier.',
      sup_nama_wajib:'Supplier name is required.',
      sup_simpan_ok:'Supplier saved.',
      sup_status_ok:'Supplier status updated.',
      sup_konfirm_nonaktif:'Deactivate this supplier?',
      sup_konfirm_aktifkan:'Reactivate this supplier?',
      pmb_judul:'Ingredient Purchases',
      pmb_tambah_btn:'+ Record Purchase',
      pmb_modal_judul:'Record Ingredient Purchase Note',
      pmb_supplier_lbl:'Supplier',
      pmb_pilih_supplier:'-- Select supplier --',
      pmb_semua_supplier:'All Suppliers',
      pmb_tanggal_lbl:'Date',
      pmb_daftar_bahan_lbl:'Ingredients',
      pmb_pilih_bahan:'-- Select ingredient --',
      pmb_qty_lbl:'Qty',
      pmb_harga_lbl:'Unit price',
      pmb_subtotal_lbl:'Subtotal',
      pmb_tambah_baris:'+ Add Ingredient Row',
      pmb_total_lbl:'Total',
      pmb_catatan_lbl:'Notes',
      pmb_catatan_ph:'Invoice no. / notes (optional)',
      pmb_rata_hint:'Ingredient cost updates using weighted average (old stock + new purchase), and recipe cost recalculates automatically.',
      pmb_simpan_btn:'Save Note',
      pmb_simpan_ok:'Purchase note saved. Stock & ingredient cost updated.',
      pmb_kosong:'No purchase notes yet.',
      pmb_status_aktif:'Active',
      pmb_status_batal:'Cancelled',
      pmb_batal_btn:'Cancel Note',
      pmb_batal_modal_judul:'Cancel Purchase Note',
      pmb_batal_alasan_lbl:'Cancellation Reason',
      pmb_batal_alasan_ph:'Example: Wrong qty / price',
      pmb_batal_alasan_wajib:'Cancellation reason is required.',
      pmb_batal_konfirm_btn:'Confirm Cancel',
      pmb_batal_ok:'Purchase note cancelled. Stock & cost restored.',
      pmb_batal_info:'Ingredient stock will be deducted and cost restored to before this note.',
      pmb_err_supplier:'Please select a supplier first.',
      pmb_err_item:'Add at least 1 ingredient item.',
      pmb_err_duplikat:'The same ingredient cannot be selected twice in one note.',
      pmb_err_qty:'Qty must be greater than 0.',
      pmb_err_harga:'Invalid unit price.',
      pmb_jenis_masuk:'Purchase',
      pmb_jenis_batal:'Cancel Purchase',
      pmb_filter_dari:'From',
      pmb_filter_sampai:'To',
      pmb_sup_belum_ada:'Add an active supplier first before recording purchases.',
      pmb_bahan_belum_ada:'Add ingredients first before recording purchases.'
    }
  };

  function T(kunci){
    var b = getBahasa();
    if(KAMUS[b] && KAMUS[b][kunci]) return KAMUS[b][kunci];
    if(KAMUS.ms[kunci]) return KAMUS.ms[kunci];
    return kunci;
  }
  window.T = T;
  window.KAMUS_KASIRMUDAH = KAMUS;

  function terapkanTerjemahanOtomatis(){
    try{
      document.documentElement.lang = getBahasa();
      document.querySelectorAll('[data-i18n]').forEach(function(el){
        var k = el.getAttribute('data-i18n');
        if(!k) return;
        var val = T(k);
        if(el.tagName === 'TITLE') document.title = val;
        else el.textContent = val;
      });
      document.querySelectorAll('[data-i18n-html]').forEach(function(el){
        var k = el.getAttribute('data-i18n-html');
        if(k) el.innerHTML = T(k);
      });
      document.querySelectorAll('[data-i18n-ph]').forEach(function(el){
        var k = el.getAttribute('data-i18n-ph');
        if(k) el.placeholder = T(k);
      });
      document.querySelectorAll('[data-i18n-title]').forEach(function(el){
        var k = el.getAttribute('data-i18n-title');
        if(k) el.title = T(k);
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach(function(el){
        var k = el.getAttribute('data-i18n-aria-label');
        if(k) el.setAttribute('aria-label', T(k));
      });
    }catch(e){}
  }
  window.terapkanTerjemahanOtomatis = terapkanTerjemahanOtomatis;
  document.addEventListener('DOMContentLoaded', terapkanTerjemahanOtomatis);

  // ---------- LOCALE TANGGAL/JAM IKUT BAHASA ----------
  function getLocaleTanggalBahasa(langOverride){
    var b = '';
    try{ b = String(langOverride || getBahasa() || 'ms').trim().toLowerCase(); }catch(_){ b = 'ms'; }
    if(b === 'id') return 'id-ID';
    if(b === 'en') return 'en-GB';
    return 'ms-MY';
  }
  window.getLocaleTanggalBahasa = getLocaleTanggalBahasa;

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
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode || !keyPrefix) return false;
      var tok = window.kmGetShopToken ? window.kmGetShopToken(kode) : '';
      if(window.kmApiPost){
        await window.kmApiPost('/api/setting/set', { kode_warung: kode, keyPrefix: keyPrefix, data: dataObj }, { kode: kode, token: tok });
        return true;
      }
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var r = await fetch('/api/setting/set', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ kode_warung: kode, keyPrefix: keyPrefix, data: dataObj })
      });
      return r.ok;
    }catch(e){ return false; }
  }
  async function bacaSettingServer(keyPrefix, kodeOverride){
    try{
      var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
      if(!kode || !keyPrefix) return null;
      var isKatalog = !!window.KM_IS_KATALOG_PAGE;
      var tok = (!isKatalog && window.kmGetShopToken) ? window.kmGetShopToken(kode) : '';
      if(!tok && !isKatalog) return null;
      if(window.kmApiPost){
        var res = await window.kmApiPost('/api/setting/get', { kode_warung: kode, keyPrefix: keyPrefix, source: isKatalog ? 'katalog' : '' }, { kode: kode, token: tok, noAuth: isKatalog });
        return res.data !== undefined ? res.data : null;
      }
      var headers = { 'Content-Type': 'application/json' };
      if(tok){ headers['Authorization'] = 'Bearer ' + tok; headers['X-Shop-Token'] = tok; }
      var r = await fetch('/api/setting/get', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ kode_warung: kode, keyPrefix: keyPrefix, source: isKatalog ? 'katalog' : '' })
      });
      if(!r.ok) return null;
      var d = await r.json();
      return d && d.data !== undefined ? d.data : null;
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

  // ---------- SYNC TIMEZONE WARUNG LINTAS PERANGKAT ----------
  function normTz(tz){
    if(typeof window.normalizeTimezoneWarung === 'function') return window.normalizeTimezoneWarung(tz);
    var t = String(tz || '').trim();
    if(t === 'Asia/Singapura') t = 'Asia/Singapore';
    if(!t) return 'Asia/Jakarta';
    try{
      new Intl.DateTimeFormat('en-CA', { timeZone: t }).format(new Date());
      return t;
    }catch(_){
      return 'Asia/Jakarta';
    }
  }
  async function simpanTimezoneKeServer(tz, kodeOverride){
    var cleanTz = normTz(tz);
    if(typeof window.setTimezoneWarung === 'function'){
      window.setTimezoneWarung(cleanTz, kodeOverride);
    }else{
      try{
        var k = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
        if(k) localStorage.setItem('km_tz_' + k, cleanTz);
        localStorage.setItem('km_tz_warung', cleanTz);
      }catch(_){}
    }
    return await simpanSettingServer('tz', { tz: cleanTz }, kodeOverride);
  }
  async function syncTimezoneDariServer(kodeOverride){
    var parsed = await bacaSettingServer('tz', kodeOverride);
    if(parsed && parsed.tz){
      var cleanTz = normTz(parsed.tz);
      if(typeof window.setTimezoneWarung === 'function') window.setTimezoneWarung(cleanTz, kodeOverride);
      else{
        try{
          var k = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
          if(k) localStorage.setItem('km_tz_' + k, cleanTz);
          localStorage.setItem('km_tz_warung', cleanTz);
        }catch(_){}
      }
      return cleanTz;
    }
    return (typeof window.getTimezoneWarung === 'function') ? window.getTimezoneWarung(kodeOverride) : 'Asia/Jakarta';
  }
  window.simpanTimezoneKeServer = simpanTimezoneKeServer;
  window.syncTimezoneDariServer = syncTimezoneDariServer;

  // ---------- PAJAK (PPN INDONESIA / SST MALAYSIA) & SERVICE CHARGE ----------
  function getPajakConfig(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var def = { mode: 'auto', pajakPersen: 0, servicePersen: 0, termasukPajak: false, serviceHanyaDineIn: false, labelCustom: '' };
    try{
      var raw = (kode && localStorage.getItem('km_pajak_' + kode)) || localStorage.getItem('km_pajak') || '';
      if(raw){
        var p = JSON.parse(raw);
        return {
          mode: p.mode || 'auto',
          pajakPersen: Math.max(0, Math.min(100, Number(p.pajakPersen) || 0)),
          servicePersen: Math.max(0, Math.min(100, Number(p.servicePersen) || 0)),
          termasukPajak: !!p.termasukPajak,
          serviceHanyaDineIn: !!p.serviceHanyaDineIn,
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
      serviceHanyaDineIn: !!(cfg && cfg.serviceHanyaDineIn),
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
  function hitungPajakDanService(subtotalSetelahDiskon, cfg, tipeOrder){
    var c = cfg || getPajakConfig();
    var sub = Math.max(0, Number(subtotalSetelahDiskon) || 0);
    var svcPct = Math.max(0, Number(c.servicePersen) || 0);
    if(c.serviceHanyaDineIn && tipeOrder === 'takeaway') svcPct = 0;
    var taxPct = Math.max(0, Number(c.pajakPersen) || 0);
    var label = getLabelPajak(c);
    var serviceNilai = Math.round(sub * (svcPct / 100) * 100) / 100;
    var pajakNilai = 0;
    var totalAkhir = sub + serviceNilai;
    if(taxPct > 0){
      if(c.termasukPajak){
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

  // ---------- VARIAN / TOPPING MENU & QUICK NOTES ----------
  function parseMenuVarianString(str){
    var out = [];
    String(str || '').split(',').forEach(function(part){
      var s = part.trim();
      if(!s) return;
      var idx = s.lastIndexOf(':');
      var nama = s;
      var tambah = 0;
      if(idx > 0){
        nama = s.slice(0, idx).trim();
        var num = parseFloat(s.slice(idx + 1).replace(/[^0-9.-]/g, ''));
        if(!isNaN(num)) tambah = Math.max(0, Math.round(num * 100) / 100);
      }
      if(nama) out.push({ nama: nama.slice(0, 40), tambah: tambah });
    });
    return out;
  }
  function formatMenuVarianString(arr){
    if(!Array.isArray(arr) || !arr.length) return '';
    return arr.map(function(v){
      return v.nama + (v.tambah > 0 ? ':+' + v.tambah : ':0');
    }).join(', ');
  }
  function getMenuVarianMap(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    try{
      var raw = (kode && localStorage.getItem('km_menu_opsi_' + kode)) || '{}';
      var obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : {};
    }catch(e){ return {}; }
  }
  function setMenuVarianMap(mapObj, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = (mapObj && typeof mapObj === 'object') ? mapObj : {};
    try{
      if(kode) localStorage.setItem('km_menu_opsi_' + kode, JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  async function simpanMenuVarianKeServer(mapObj, kodeOverride){
    var clean = setMenuVarianMap(mapObj, kodeOverride);
    return await simpanSettingServer('menu_opsi', clean, kodeOverride);
  }
  async function syncMenuVarianDariServer(kodeOverride){
    var parsed = await bacaSettingServer('menu_opsi', kodeOverride);
    if(parsed && typeof parsed === 'object'){
      return setMenuVarianMap(parsed, kodeOverride);
    }
    return getMenuVarianMap(kodeOverride);
  }
  function getMenuVarianList(menuNama, kodeOverride){
    var map = getMenuVarianMap(kodeOverride);
    var raw = map[menuNama];
    if(Array.isArray(raw)) return raw;
    if(typeof raw === 'string') return parseMenuVarianString(raw);
    return [];
  }
  function getQuickNotes(){
    var b = getBahasa();
    if(b === 'ms') return ['Pedas', 'Kurang Pedas', 'Kurang Manis', 'Tanpa Ais', 'Panas', 'Asing Sos'];
    if(b === 'en') return ['Spicy', 'Not Spicy', 'Less Sugar', 'No Ice', 'Hot', 'Sauce Aside'];
    return ['Pedas', 'Tidak Pedas', 'Kurang Manis', 'Tanpa Es', 'Panas', 'Pisah Sambal'];
  }
  window.parseMenuVarianString = parseMenuVarianString;
  window.formatMenuVarianString = formatMenuVarianString;
  window.getMenuVarianMap = getMenuVarianMap;
  window.setMenuVarianMap = setMenuVarianMap;
  window.simpanMenuVarianKeServer = simpanMenuVarianKeServer;
  window.syncMenuVarianDariServer = syncMenuVarianDariServer;
  window.getMenuVarianList = getMenuVarianList;
  window.getQuickNotes = getQuickNotes;

  // ---------- ORDER METADATA (CATATAN / VARIAN / TIPE / SOURCE / PAYMENT CLAIM / GRUP NOTA) ----------
  function parseOrderMeta(rawItems){
    if(!rawItems) return {};
    if(typeof rawItems === 'object'){
      var objCopy = Object.assign({}, rawItems);
      if(objCopy.g !== undefined && objCopy.g !== null) objCopy.g = String(objCopy.g).trim().slice(0, 40);
      if(objCopy.hp !== undefined && objCopy.hp !== null) objCopy.hp = String(objCopy.hp).replace(/\D+/g, '').slice(0, 16);
      return objCopy;
    }
    try{
      var p = JSON.parse(String(rawItems));
      if(p && typeof p === 'object'){
        if(p.g !== undefined && p.g !== null) p.g = String(p.g).trim().slice(0, 40);
        if(p.hp !== undefined && p.hp !== null) p.hp = String(p.hp).replace(/\D+/g, '').slice(0, 16);
        return p;
      }
    }catch(e){}
    return { c: String(rawItems) };
  }
  function buildOrderMeta(obj){
    try{
      var out = {};
      if(obj && obj.c) out.c = String(obj.c).trim().slice(0, 120);
      if(obj && obj.v) out.v = String(obj.v).trim().slice(0, 50);
      if(obj && obj.tip) out.tip = obj.tip === 'takeaway' ? 'takeaway' : 'dine';
      if(obj && obj.src) out.src = String(obj.src).slice(0, 20);
      if(obj && obj.pay) out.pay = String(obj.pay).slice(0, 30);
      if(obj && obj.tax) out.tax = obj.tax;
      if(obj && obj.g) out.g = String(obj.g).trim().slice(0, 40);
      if(obj && obj.hp){
        var hpDigits = String(obj.hp).replace(/\D+/g, '').slice(0, 16);
        if(hpDigits.length >= 7) out.hp = hpDigits;
      }
      if(!Object.keys(out).length) return '';
      return JSON.stringify(out);
    }catch(e){ return ''; }
  }
  function buatNotaGrupId(){
    var ts = Date.now().toString(36).toUpperCase();
    var rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
    return ('N-' + ts + '-' + rnd).replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  }
  window.parseOrderMeta = parseOrderMeta;
  window.buildOrderMeta = buildOrderMeta;
  window.buatNotaGrupId = buatNotaGrupId;

  // ---------- ALASAN BATAL ORDER (SHARED) ----------
  var ALASAN_BATAL_LIST = [
    'Salah pesan',
    'Pelanggan batal',
    'Bahan habis',
    'Salah input',
    'Lainnya'
  ];
  window.ALASAN_BATAL_LIST = ALASAN_BATAL_LIST;

  function pilihAlasanBatal(opts){
    opts = opts || {};
    return new Promise(function(resolve){
      if(typeof document === 'undefined' || !document.body){
        resolve(null);
        return;
      }
      var existing = document.getElementById('modalAlasanBatal');
      if(existing && existing.parentNode) existing.parentNode.removeChild(existing);

      var overlay = document.createElement('div');
      overlay.id = 'modalAlasanBatal';
      overlay.className = 'modal open';
      overlay.style.zIndex = '120';

      var box = document.createElement('div');
      box.className = 'modal-box';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');

      var title = document.createElement('h2');
      title.style.margin = '0 0 6px';
      title.textContent = opts.judul || TT('pilih_alasan_batal', 'Alasan Pembatalan');
      box.appendChild(title);

      if(opts.deskripsi){
        var desc = document.createElement('p');
        desc.className = 'muted';
        desc.style.margin = '0 0 12px';
        desc.style.fontSize = '13px';
        desc.textContent = String(opts.deskripsi);
        box.appendChild(desc);
      }

      var listWrap = document.createElement('div');
      listWrap.style.display = 'flex';
      listWrap.style.flexDirection = 'column';
      listWrap.style.gap = '8px';

      var selected = '';
      var optionBtns = [];

      var lainWrap = document.createElement('div');
      lainWrap.style.marginTop = '10px';
      lainWrap.style.display = 'none';

      var lainLabel = document.createElement('label');
      lainLabel.setAttribute('for', 'inputAlasanBatalLain');
      lainLabel.textContent = TT('alasan_batal_lain_label', 'Tulis alasan pembatalan');
      lainLabel.style.display = 'block';
      lainLabel.style.marginBottom = '4px';
      lainLabel.style.fontSize = '13px';

      var lainInput = document.createElement('input');
      lainInput.id = 'inputAlasanBatalLain';
      lainInput.type = 'text';
      lainInput.maxLength = 140;
      lainInput.placeholder = TT('alasan_batal_lain_ph', 'Contoh: Tamu pindah ruangan / pesanan dobel');
      lainInput.style.width = '100%';
      lainWrap.appendChild(lainLabel);
      lainWrap.appendChild(lainInput);

      var errEl = document.createElement('p');
      errEl.id = 'errAlasanBatal';
      errEl.className = 'text-danger';
      errEl.style.margin = '8px 0 0';
      errEl.style.fontSize = '12.5px';
      errEl.style.display = 'none';

      function updateBtnStyles(){
        optionBtns.forEach(function(item){
          var active = item.value === selected;
          item.btn.className = active ? 'btn-primary' : 'btn-ghost';
          item.btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        lainWrap.style.display = selected === 'Lainnya' ? 'block' : 'none';
        if(selected === 'Lainnya'){
          try{ lainInput.focus(); }catch(_){}
        }
        errEl.style.display = 'none';
        errEl.textContent = '';
      }

      ALASAN_BATAL_LIST.forEach(function(alasan){
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-ghost';
        btn.style.width = '100%';
        btn.style.textAlign = 'left';
        btn.style.justifyContent = 'flex-start';
        btn.textContent = alasan;
        btn.addEventListener('click', function(){
          selected = alasan;
          updateBtnStyles();
        });
        optionBtns.push({ value: alasan, btn: btn });
        listWrap.appendChild(btn);
      });

      box.appendChild(listWrap);
      box.appendChild(lainWrap);
      box.appendChild(errEl);

      var actRow = document.createElement('div');
      actRow.className = 'row';
      actRow.style.gap = '8px';
      actRow.style.marginTop = '14px';

      var btnTutup = document.createElement('button');
      btnTutup.type = 'button';
      btnTutup.className = 'btn-ghost';
      btnTutup.style.flex = '1';
      btnTutup.textContent = TT('tutup', 'Tutup');

      var btnOk = document.createElement('button');
      btnOk.type = 'button';
      btnOk.className = 'btn-danger';
      btnOk.style.flex = '1';
      btnOk.textContent = opts.tombolOk || TT('konfirmasi_batal', 'Konfirmasi Batal');

      actRow.appendChild(btnTutup);
      actRow.appendChild(btnOk);
      box.appendChild(actRow);
      overlay.appendChild(box);
      document.body.appendChild(overlay);

      var settled = false;
      function cleanup(val){
        if(settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve(val);
      }
      function submit(){
        if(!selected){
          errEl.textContent = TT('alasan_batal_wajib', 'Pilih alasan batal dulu.');
          errEl.style.display = 'block';
          return;
        }
        if(selected === 'Lainnya'){
          var ket = String(lainInput.value || '').trim().replace(/\s+/g, ' ');
          if(!ket){
            errEl.textContent = TT('alasan_batal_lain_wajib', 'Tuliskan keterangan untuk alasan "Lainnya".');
            errEl.style.display = 'block';
            try{ lainInput.focus(); }catch(_){}
            return;
          }
          cleanup(('Lainnya: ' + ket).slice(0, 160));
          return;
        }
        cleanup(selected);
      }
      function onKey(ev){
        if(ev.key === 'Escape') cleanup(null);
        else if(ev.key === 'Enter' && selected === 'Lainnya' && document.activeElement === lainInput){
          ev.preventDefault();
          submit();
        }
      }
      btnTutup.addEventListener('click', function(){ cleanup(null); });
      btnOk.addEventListener('click', submit);
      overlay.addEventListener('click', function(ev){
        if(ev.target === overlay) cleanup(null);
      });
      document.addEventListener('keydown', onKey);
    });
  }
  window.pilihAlasanBatal = pilihAlasanBatal;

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

  // ---------- MODE HEMAT WRITES (DATABASE) ----------
  function getHematWritesConfig(kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    try{
      var raw = (kode && localStorage.getItem('km_hemat_writes_' + kode)) || localStorage.getItem('km_hemat_writes') || '';
      if(raw){
        var p = JSON.parse(raw);
        if(p && typeof p === 'object' && p.aktif !== undefined){
          return { aktif: !!p.aktif };
        }
      }
    }catch(e){}
    return { aktif: true };
  }
  function setHematWritesConfig(aktif, kodeOverride){
    var kode = (kodeOverride || getKodeWarungUntukMataUang() || '').trim().toUpperCase();
    var clean = { aktif: !!aktif };
    try{
      if(kode) localStorage.setItem('km_hemat_writes_' + kode, JSON.stringify(clean));
      localStorage.setItem('km_hemat_writes', JSON.stringify(clean));
    }catch(e){}
    return clean;
  }
  function isHematWritesAktif(kodeOverride){
    return !!getHematWritesConfig(kodeOverride).aktif;
  }
  async function simpanHematWritesKeServer(aktif, kodeOverride){
    var clean = setHematWritesConfig(aktif, kodeOverride);
    return await simpanSettingServer('hemat_writes', clean, kodeOverride);
  }
  async function syncHematWritesDariServer(kodeOverride){
    var parsed = await bacaSettingServer('hemat_writes', kodeOverride);
    if(parsed && typeof parsed === 'object' && parsed.aktif !== undefined){
      return setHematWritesConfig(!!parsed.aktif, kodeOverride);
    }
    return getHematWritesConfig(kodeOverride);
  }
  window.getHematWritesConfig = getHematWritesConfig;
  window.setHematWritesConfig = setHematWritesConfig;
  window.isHematWritesAktif = isHematWritesAktif;
  window.simpanHematWritesKeServer = simpanHematWritesKeServer;
  window.syncHematWritesDariServer = syncHematWritesDariServer;
})();
