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
      ink_label:'termasuk'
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
      ink_label:'ink'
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
      ink_label:'incl'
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
