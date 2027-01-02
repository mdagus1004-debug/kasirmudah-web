// bos-tempel.js - Fitur "Tempel Daftar" dari WA / Meta AI (9 jenis, 3 bahasa ID/MS/EN, 100% parsing teks lokal tanpa AI)
(function(){
  'use strict';

  var MAIN_TYPES = ['menu', 'bahan', 'resep', 'harga_modal', 'kategori', 'meja', 'varian'];

  var CONTOH_MAP = {
    menu: 'Nasi Goreng - 15000\nMie Goreng - 13000\nEs Teh Manis - 5000',
    bahan: 'Beras - 5 - kg\nAyam - 2 - kg\nMinyak Goreng - 1 - liter\nGaram - 0.5 - kg',
    resep: 'Nasi Goreng: Beras 200 gram, Telur 1 pcs, Minyak Goreng 20 ml',
    harga_modal: 'Beras - 12000 - kg\nAyam - 35000 - kg',
    kategori: 'Paket Hemat\nKopi & Teh\nGorengan',
    meja: 'Meja 1\nMeja 2\nVIP 1',
    varian: 'Nasi Goreng: Besar +5000, Jumbo +10000, Extra Telur +3000',
    pembelian: 'Beras - 10 kg - 120000\nAyam - 2 kg - 70000',
    opname: 'Beras - 3.5 kg\nTelur - 40 pcs\nAyam - 2 kg',
  };

  var _state = {
    jenis: 'menu',
    rows: [],
    previewed: false,
    showAllPreview: false,
    dupMode: 'update', // 'update' | 'skip'
    autoTukarResep: true,
    busy: false,
    drafts: { menu: '', bahan: '', resep: '', harga_modal: '', kategori: '', meja: '', varian: '' },
    previewedByTab: {},
  };

  var _treeState = {
    selectedMenuId: '',
    showAll: false,
    rincianByMenu: {},
    loadingIds: {},
    actions: [],
    pendingAction: null,
    contextInfo: null,
    targetDapurId: '',
    targetKategori: '',
    katPerDapur: {},
    katLoaded: false,
    hpMode: 'input',
    hpStep: 'auto',
    drillDapurId: '',
    drillKategori: '',
    drillMenuId: '',
    openDapurs: {},
    openKategoris: {},
    openMenuId: '',
    openSharedBahan: false,
    openTables: false,
    menuLimit: 10,
    bahanLimit: 10,
    mejaLimit: 10,
    searchMenu: '',
    searchBahan: '',
    searchMeja: '',
  };

  var _notaState = {
    rows: [],
    allowNew: true,
  };

  var _opnameTempelState = {
    rows: [],
  };

  function _t(key, fallback, vars){
    var txt = (typeof TT === 'function') ? TT(key, fallback) : (fallback !== undefined ? fallback : key);
    if(fallback === '' && txt === key) return '';
    if(vars && typeof vars === 'object'){
      Object.keys(vars).forEach(function(k){
        txt = txt.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
      });
    }
    return txt;
  }

  function _esc(s){
    if(typeof esc === 'function') return esc(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _kode(){
    if(typeof KODE !== 'undefined' && KODE) return String(KODE).trim().toUpperCase();
    try{ return String(window.getKodeWarung ? window.getKodeWarung() : '').trim().toUpperCase(); }catch(_){ return ''; }
  }

  function _getShopCurrencyInfo(){
    var kode = _kode();
    var sim = '';
    try{
      if(typeof window !== 'undefined' && typeof window.getMataUangSimbol === 'function'){
        sim = String(window.getMataUangSimbol(kode) || '').trim();
      }
    }catch(_){}
    if(!sim){
      try{
        var negRaw = String(localStorage.getItem('negara_' + kode) || '').trim();
        var neg = negRaw;
        if(negRaw && negRaw.charAt(0) === '{'){
          try{
            var negObj = JSON.parse(negRaw);
            if(negObj && negObj.negara) neg = String(negObj.negara);
          }catch(_){}
        }
        neg = neg.trim().toUpperCase();
        if(neg === 'ID' || neg === 'INDONESIA') sim = 'Rp';
        else if(neg === 'MY' || neg === 'MALAYSIA') sim = 'RM';
      }catch(_){}
    }
    if(sim === 'IDR' || sim === 'RP') sim = 'Rp';
    else if(sim === 'MYR') sim = 'RM';
    if(!sim) sim = 'RM';
    var nama = '';
    try{
      if(typeof LISENSI !== 'undefined' && LISENSI && LISENSI.nama_warung){
        nama = String(LISENSI.nama_warung).trim();
      }
    }catch(_){}
    if(!nama) nama = kode || '-';
    return { kode: kode, nama: nama, simbol: sim };
  }

  function _normCurrencyGroup(raw){
    var s = String(raw || '').trim().toUpperCase();
    if(s === 'RP' || s === 'IDR') return 'RP';
    if(s === 'RM' || s === 'MYR') return 'RM';
    return s;
  }

  function _hargaErrorMsg(hp){
    if(hp && hp.reason === 'currency_mismatch'){
      var exCur = _normCurrencyGroup(hp.shop) === 'RP' ? 'Beras - 12000 - kg' : 'Beras - 12 - kg';
      return _t('td_err_currency_mismatch_tpl', 'Mata uang {found} tidak cocok dengan toko ini yang {shop}. Ganti jadi {shop}. Contoh: {ex}', {
        found: hp.found,
        shop: hp.shop,
        ex: exCur,
      });
    }
    if(hp && hp.reason === 'no_price'){
      return _t('td_err_no_price', 'Baris ini tidak ada harga');
    }
    return _t('td_err_harga_invalid', 'Harga tidak valid atau kurang dari / sama dengan 0');
  }

  function _getContohByJenis(jenis){
    var j = String(jenis || _state.jenis || 'menu');
    var info = _getShopCurrencyInfo();
    var isRp = _normCurrencyGroup(info.simbol) === 'RP';
    var lang = '';
    try{ lang = typeof window.getBahasa === 'function' ? window.getBahasa() : 'id'; }catch(_){ lang = 'id'; }
    if(j === 'menu'){
      if(lang === 'en'){
        return isRp
          ? 'Fried Rice - 15000\nFried Noodles - 13000\nIced Tea - 5000'
          : 'Fried Rice - 15\nFried Noodles - 13\nIced Tea - 5';
      }
      if(lang === 'ms'){
        return isRp
          ? 'Nasi Goreng - 15000\nMee Goreng - 13000\nTeh Ais - 5000'
          : 'Nasi Goreng - 15\nMee Goreng - 13\nTeh Ais - 5';
      }
      return isRp
        ? 'Nasi Goreng - 15000\nMie Goreng - 13000\nEs Teh Manis - 5000'
        : 'Nasi Goreng - 15\nMie Goreng - 13\nEs Teh Manis - 5';
    }
    if(j === 'bahan'){
      if(lang === 'en') return 'Rice - 5 - kg\nChicken - 2 - kg\nCooking Oil - 1 - liter\nSalt - 0.5 - kg';
      if(lang === 'ms') return 'Beras - 5 - kg\nAyam - 2 - kg\nMinyak Masak - 1 - liter\nGaram - 0.5 - kg';
      return 'Beras - 5 - kg\nAyam - 2 - kg\nMinyak Goreng - 1 - liter\nGaram - 0.5 - kg';
    }
    if(j === 'resep'){
      if(lang === 'en') return 'Fried Rice: Rice 200 gram, Egg 1 pcs, Cooking Oil 20 ml';
      if(lang === 'ms') return 'Nasi Goreng: Beras 200 gram, Telur 1 pcs, Minyak Masak 20 ml';
      return 'Nasi Goreng: Beras 200 gram, Telur 1 pcs, Minyak Goreng 20 ml';
    }
    if(j === 'harga_modal'){
      if(lang === 'en'){
        return isRp ? 'Rice - 12000 - kg\nChicken - 35000 - kg' : 'Rice - 12 - kg\nChicken - 35 - kg';
      }
      return isRp ? 'Beras - 12000 - kg\nAyam - 35000 - kg' : 'Beras - 12 - kg\nAyam - 35 - kg';
    }
    if(j === 'kategori'){
      if(lang === 'en') return 'Value Sets\nCoffee & Tea\nFried Snacks';
      if(lang === 'ms') return 'Set Jimat\nKopi & Teh\nGorengan';
      return 'Paket Hemat\nKopi & Teh\nGorengan';
    }
    if(j === 'meja'){
      if(lang === 'en') return 'Table 1\nTable 2\nVIP 1';
      return 'Meja 1\nMeja 2\nVIP 1';
    }
    if(j === 'varian'){
      if(lang === 'en'){
        return isRp
          ? 'Fried Rice: Large +5000, Jumbo +10000, Extra Egg +3000'
          : 'Fried Rice: Large +5, Jumbo +10, Extra Egg +3';
      }
      return isRp
        ? 'Nasi Goreng: Besar +5000, Jumbo +10000, Extra Telur +3000'
        : 'Nasi Goreng: Besar +5, Jumbo +10, Extra Telur +3';
    }
    if(j === 'pembelian'){
      if(lang === 'en'){
        return isRp ? 'Rice - 10 kg - 120000\nChicken - 2 kg - 70000' : 'Rice - 10 kg - 120\nChicken - 2 kg - 70';
      }
      return isRp ? 'Beras - 10 kg - 120000\nAyam - 2 kg - 70000' : 'Beras - 10 kg - 120\nAyam - 2 kg - 70';
    }
    if(j === 'opname'){
      if(lang === 'en') return 'Rice - 3.5 kg\nEgg - 40 pcs\nChicken - 2 kg';
      return 'Beras - 3.5 kg\nTelur - 40 pcs\nAyam - 2 kg';
    }
    return CONTOH_MAP[j] || '';
  }

  function _getContohVarian(){
    return _getContohByJenis('varian');
  }

  function _fm(n){
    if(typeof FM === 'function') return FM(n);
    var num = Number(n);
    if(!Number.isFinite(num)) return String(n || 0);
    return num.toLocaleString();
  }

  function _roundPrice(v){
    var num = Number(v);
    if(!Number.isFinite(num)) return 0;
    if(typeof bulatHargaPerNegara === 'function') return bulatHargaPerNegara(num);
    return Math.round(num * 100) / 100;
  }

  function _roundQty(v){
    var num = Number(v);
    if(!Number.isFinite(num)) return 0;
    return Math.round(num * 1e6) / 1e6;
  }

  function _normName(s){
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function _normSatuan(raw){
    var s = String(raw == null ? '' : raw).trim().toLowerCase().replace(/\./g, '').slice(0, 30);
    if(!s) return '';
    if(typeof normalisasiSatuanLayar === 'function') return normalisasiSatuanLayar(s);
    var fallbackMap = {
      kg:'kg', kilo:'kg', kilogram:'kg', kgs:'kg',
      g:'g', gr:'g', gram:'g', grams:'g',
      mg:'mg', miligram:'mg', milligram:'mg', milligrams:'mg',
      l:'l', ltr:'l', liter:'l', litre:'l', liters:'l', litres:'l',
      ml:'ml', mililiter:'ml', milliliter:'ml', milliliters:'ml',
      pcs:'pcs', pc:'pcs', piece:'pcs', pieces:'pcs',
      butir:'butir', biji:'butir', bj:'butir',
      potong:'potong', ptg:'potong',
      slice:'slice', slices:'slice',
    };
    return Object.prototype.hasOwnProperty.call(fallbackMap, s) ? fallbackMap[s] : s;
  }

  function _isSatuanKnown(raw){
    var s = _normSatuan(raw);
    if(!s) return false;
    if(typeof isSatuanKnownLayar === 'function') return isSatuanKnownLayar(s);
    return ['kg','g','mg','l','ml','pcs','butir','potong','slice'].indexOf(s) >= 0;
  }

  function _satuanLabel(raw){
    var s = _normSatuan(raw);
    if(!s) return String(raw || '').trim();
    if(typeof labelSatuanLayar === 'function') return labelSatuanLayar(s);
    if(s === 'l') return 'L';
    return s;
  }

  function _satuanInfo(raw){
    var s = _normSatuan(raw);
    var map = (typeof SATUAN_BAHAN_INFO !== 'undefined' && SATUAN_BAHAN_INFO) ? SATUAN_BAHAN_INFO : {
      kg: { keluarga: 'berat', faktor: 1000000n },
      g: { keluarga: 'berat', faktor: 1000n },
      mg: { keluarga: 'berat', faktor: 1n },
      l: { keluarga: 'volume', faktor: 1000n },
      ml: { keluarga: 'volume', faktor: 1n },
      pcs: { keluarga: 'pcs', faktor: 1n },
      butir: { keluarga: 'butir', faktor: 1n },
      potong: { keluarga: 'potong', faktor: 1n },
      slice: { keluarga: 'slice', faktor: 1n },
    };
    return Object.prototype.hasOwnProperty.call(map, s) ? map[s] : null;
  }

  function _satuanSekeluarga(a, b){
    var ia = _satuanInfo(a);
    var ib = _satuanInfo(b);
    if(!ia || !ib) return false;
    return ia.keluarga === ib.keluarga;
  }

  // Konversi jumlah qty dari satuan fromUnit ke satuan toUnit
  function _konversiQty(qty, fromUnit, toUnit){
    var fInfo = _satuanInfo(fromUnit);
    var tInfo = _satuanInfo(toUnit);
    if(!fInfo || !tInfo || fInfo.keluarga !== tInfo.keluarga) return null;
    var ratio = Number(fInfo.faktor) / Number(tInfo.faktor);
    return _roundQty(Number(qty) * ratio);
  }

  // Konversi harga per satuan: misal 12000 per kg -> 12 per g
  function _konversiHargaPerSatuan(harga, fromUnit, toUnit){
    var fInfo = _satuanInfo(fromUnit);
    var tInfo = _satuanInfo(toUnit);
    if(!fInfo || !tInfo || fInfo.keluarga !== tInfo.keluarga) return null;
    var ratio = Number(tInfo.faktor) / Number(fInfo.faktor);
    return Math.round((Number(harga) * ratio) * 1e6) / 1e6;
  }

  // Parser harga ketat untuk: 15000, 15.000, Rp 15.000, RM 12.50, 12.50, +5000, +5.000, Rp +5000
  function parseHargaTempel(raw, opts){
    opts = opts || {};
    var allowZero = Boolean(opts.allowZero);
    var allowPlus = Boolean(opts.allowPlus);
    if(raw === null || raw === undefined) return { ok: false, reason: 'no_price' };
    var s = String(raw).trim();
    if(!s) return { ok: false, reason: 'no_price' };
    if(/^-/.test(s)) return { ok: false, reason: 'invalid' };
    var hasRp = /(?:^|[\s+])(?:rp|idr)\.?(?=\s|\d|$)/i.test(s);
    var hasRm = /(?:^|[\s+])(?:rm|myr)\.?(?=\s|\d|$)/i.test(s);
    var shopCurRaw = opts.shopCurrency !== undefined ? opts.shopCurrency : _getShopCurrencyInfo().simbol;
    var shopCurGroup = _normCurrencyGroup(shopCurRaw);
    if(shopCurGroup === 'RP' && hasRm){
      return { ok: false, reason: 'currency_mismatch', found: 'RM', shop: 'Rp' };
    }
    if(shopCurGroup === 'RM' && hasRp){
      return { ok: false, reason: 'currency_mismatch', found: 'Rp', shop: 'RM' };
    }
    s = s.replace(/(?:^|[\s+])(?:rp|idr|rm|myr)\.?\s*/ig, function(match){
      return match.charAt(0) === '+' ? '+' : ' ';
    }).trim();
    if(allowPlus) s = s.replace(/^\+\s*/, '');
    if(!s) return { ok: false, reason: 'no_price' };
    if(/^-/.test(s)) return { ok: false, reason: 'invalid' };
    s = s.replace(/\s+/g, '');
    if(!/^[0-9][0-9.,]*$/.test(s)) return { ok: false, reason: 'invalid' };

    var normalized = s;
    var hasDot = s.indexOf('.') >= 0;
    var hasComma = s.indexOf(',') >= 0;
    if(hasDot && hasComma){
      var lastDot = s.lastIndexOf('.');
      var lastComma = s.lastIndexOf(',');
      if(lastComma > lastDot){
        // 1.250,50 -> 1250.50
        normalized = s.replace(/\./g, '').replace(/,/g, '.');
      }else{
        // 1,250.50 -> 1250.50
        normalized = s.replace(/,/g, '');
      }
    }else if(hasDot && !hasComma){
      var dotParts = s.split('.');
      if(dotParts.length > 2){
        // 1.250.000 -> 1250000
        if(dotParts.slice(1).every(function(p){ return p.length === 3; })){
          normalized = dotParts.join('');
        }else{
          return { ok: false, reason: 'invalid' };
        }
      }else{
        // 15.000 vs 12.50
        var frac = dotParts[1];
        if(frac.length === 3 && !hasRm){
          normalized = dotParts[0] + frac;
        }else if(frac.length <= 2 || hasRm){
          normalized = dotParts[0] + '.' + frac;
        }else{
          return { ok: false, reason: 'invalid' };
        }
      }
    }else if(hasComma && !hasDot){
      var comParts = s.split(',');
      if(comParts.length > 2){
        if(comParts.slice(1).every(function(p){ return p.length === 3; })){
          normalized = comParts.join('');
        }else{
          return { ok: false, reason: 'invalid' };
        }
      }else{
        var cFrac = comParts[1];
        if(cFrac.length === 3 && !hasRm){
          normalized = comParts[0] + cFrac;
        }else if(cFrac.length <= 2){
          normalized = comParts[0] + '.' + cFrac;
        }else{
          return { ok: false, reason: 'invalid' };
        }
      }
    }
    var n = parseFloat(normalized);
    if(!Number.isFinite(n)) return { ok: false, reason: 'invalid' };
    if(allowZero){
      if(n < 0) return { ok: false, reason: 'invalid' };
    }else{
      if(n <= 0) return { ok: false, reason: 'invalid' };
    }
    // Jika format Rp tanpa desimal, pastikan bersih
    if(hasRp && Math.floor(n) === n) n = Math.round(n);
    return { ok: true, value: Math.round(n * 100) / 100 };
  }

  function _parseAngkaQty(raw){
    if(raw === null || raw === undefined) return NaN;
    var s = String(raw).trim().replace(/\s+/g, '');
    if(!s || !/^[0-9]+(?:[.,][0-9]+)?$/.test(s)) return NaN;
    s = s.replace(',', '.');
    var n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function _splitLines(text){
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map(function(line){ return line.trim(); })
      .filter(function(line){ return line.length > 0; });
  }

  var TABULAR_NORMALIZE_MODES = { menu: 1, bahan: 1, harga_modal: 1, pembelian: 1, opname: 1 };

  // Helper ringan sadar-mode: rapikan karakter sampah WA/AI semua mode,
  // dan normalkan pemisah ", =", ".=", "=" hanya untuk mode baris-kolom
  // tanpa menyentuh angka desimal, mata uang, "/", urutan kolom, atau resep/varian/kategori/meja.
  function _normalisasiBarisTempel(raw, mode){
    var s = String(raw == null ? '' : raw);
    s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
    s = s.replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
    s = s.replace(/ {2,}/g, ' ').trim();
    if(!s || !TABULAR_NORMALIZE_MODES[mode]) return s;
    s = s.replace(/\s*[–—]\s*/g, ' - ');
    s = s.replace(/\s*[,.]+\s*=\s*/g, ' - ');
    s = s.replace(/\s*=\s*/g, ' - ');
    s = s.replace(/\s*,(?=\s*(?:-|:|\|))/g, '');
    s = s.replace(/\s*['`’‘]+(?=\s*(?:-|:|\|))/g, '');
    s = s.replace(/\.(?=(?:-|:|\|))/g, '');
    // Gabungkan pemisah ganda / campuran (contoh: "- -", "- —", "— —", "-;", ";-", "-:", "-|", "- -Rp20.000")
    // Kecualikan mode "bahan" agar pola stok kosong "Beras - - kg" tetap utuh,
    // dan jangan sentuh tanda minus yang menempel langsung pada angka (contoh: "-5000").
    if(mode !== 'bahan'){
      var prevSep;
      do{
        prevSep = s;
        s = s.replace(/\s*(?:[-;|:]\s*){2,}(?=\s|$)/g, ' - ');
        s = s.replace(/(\s+-\s+)-(?=\s*(?:rp|idr|rm|myr)\.?(?:\s|\d|$))/ig, '$1');
        s = s.replace(/\s*(?:-\s*[;:|]|[;:|]\s*-|[;:|]\s*[;:|])\s*/g, ' - ');
      }while(s !== prevSep);
    }
    s = s.replace(/ {2,}/g, ' ').trim();
    return s;
  }

  // Format qty baku untuk paste: desimal koma -> titik, ribuan titik (aturan ID) -> tanpa titik
  function _rapikanQtyBaku(raw){
    var s = String(raw == null ? '' : raw).trim().replace(/\s+/g, '');
    if(!s) return '';
    if(/^-/.test(s)) return s;
    if(/^[0-9]{1,3}(?:\.[0-9]{3})+,[0-9]+$/.test(s)){
      return s.replace(/\./g, '').replace(',', '.');
    }
    if(/^[0-9]+,[0-9]+$/.test(s)){
      return s.replace(',', '.');
    }
    if(/^[0-9]{1,3}(?:\.[0-9]{3})+$/.test(s)){
      return s.replace(/\./g, '');
    }
    return s;
  }

  // Format harga baku untuk paste: buang Rp/RM bila sesuai toko & titik ribuan;
  // JANGAN buang mata uang asing (RM di toko Rp atau Rp di toko RM) agar parser tetap tolak currency_mismatch!
  function _rapikanHargaBaku(raw){
    var s = String(raw == null ? '' : raw).trim();
    if(!s) return '';
    var hp = parseHargaTempel(s, { allowZero: false });
    if(!hp.ok) return s;
    return String(hp.value);
  }

  // Rapikan 1 baris menjadi format baku per tab HANYA saat paste (tidak mengubah baris ambigu 4 bagian,
  // tidak membalik urutan Nota, tidak merusak titik nama singkatan, tidak merusak koma Resep/Varian).
  function _formatBarisBaku(raw, mode){
    var norm = _normalisasiBarisTempel(raw, mode);
    if(!norm) return '';
    if(mode === 'kategori' || mode === 'meja' || mode === 'varian'){
      return norm;
    }
    if(mode === 'resep'){
      // Rapikan ", =" atau ".=" hanya di pemisah nama menu (sebelum daftar bahan), jangan sentuh koma bahan
      return norm.replace(/^([^:,]+?)\s*[,.]?\s*=\s*/, '$1: ');
    }
    if(mode === 'menu'){
      var mParts = _splitFlexible(norm);
      if(mParts.length === 2){
        var mNama = mParts[0].replace(/[\s,]+$/, '').trim();
        var mHarga = _rapikanHargaBaku(mParts[1]);
        if(mNama && mHarga) return mNama + ' - ' + mHarga;
        return norm;
      }
      if(mParts.length > 2) return norm;
      var mSep = norm.match(/^(.+?)[,.]\s*((?:(?:rp|idr|rm|myr)\.?\s*)?(?:[+-]\s*)?[0-9][0-9.,]*)$/i);
      if(mSep){
        var leftClean = mSep[1].replace(/[\s,]+$/, '').trim();
        if(!(/\d/.test(leftClean) && /[,.]\s*[0-9][0-9.,]*$/.test(leftClean))){
          var hClean = _rapikanHargaBaku(mSep[2]);
          if(leftClean && hClean) return leftClean + ' - ' + hClean;
        }
      }
      return norm;
    }
    if(mode === 'bahan'){
      var bParts = _splitFlexible(norm);
      if(bParts.length > 3) return norm;
      if(bParts.length === 3){
        var bNama3 = bParts[0].trim();
        var bQty3 = bParts[1].trim() === '' ? '' : _rapikanQtyBaku(bParts[1]);
        var bSat3 = bParts[2].trim();
        var bSatOut3 = _isSatuanKnown(bSat3) ? _normSatuan(bSat3) : bSat3;
        if(bQty3 === '') return bNama3 + ' - - ' + bSatOut3;
        return bNama3 + ' - ' + bQty3 + ' - ' + bSatOut3;
      }
      if(bParts.length === 2){
        var bNama2 = bParts[0].trim();
        var mB2 = String(bParts[1] || '').trim().match(/^([0-9]+(?:[.,][0-9]+)*)\s*([a-zA-Z]+)$/);
        if(mB2 && _isSatuanKnown(mB2[2])){
          return bNama2 + ' - ' + _rapikanQtyBaku(mB2[1]) + ' - ' + _normSatuan(mB2[2]);
        }
        var bSat2 = bParts[1].trim();
        var bSatOut2 = _isSatuanKnown(bSat2) ? _normSatuan(bSat2) : bSat2;
        return bNama2 + ' - ' + bSatOut2;
      }
      var mB1 = norm.match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)*)\s*([a-zA-Z]+)$/);
      if(mB1 && _isSatuanKnown(mB1[3])){
        return mB1[1].trim() + ' - ' + _rapikanQtyBaku(mB1[2]) + ' - ' + _normSatuan(mB1[3]);
      }
      return norm;
    }
    if(mode === 'harga_modal'){
      var hParts = _splitFlexible(norm);
      if(hParts.length > 3) return norm;
      if(hParts.length === 3){
        var hNama3 = hParts[0].trim();
        var hVal3 = _rapikanHargaBaku(hParts[1]);
        var hSat3 = hParts[2].trim();
        var hSatOut3 = _isSatuanKnown(hSat3) ? _normSatuan(hSat3) : hSat3;
        return hNama3 + ' - ' + hVal3 + ' - ' + hSatOut3;
      }
      if(hParts.length === 2){
        var sp = _splitHargaPerSatuan(hParts[1]);
        if(sp){
          var hVal2 = _rapikanHargaBaku(sp.hargaRaw);
          var hSatOut2 = _isSatuanKnown(sp.satuanRaw) ? _normSatuan(sp.satuanRaw) : sp.satuanRaw;
          return hParts[0].trim() + ' - ' + hVal2 + ' - ' + hSatOut2;
        }
      }
      return norm;
    }
    if(mode === 'pembelian'){
      var pParts = _splitFlexible(norm);
      if(pParts.length > 3) return norm;
      if(pParts.length === 3){
        var pNama3 = pParts[0].trim();
        var qm3 = String(pParts[1] || '').trim().match(/^([+-]?[0-9]+(?:[.,][0-9]+)*)\s*([a-zA-Z]+)?$/);
        var pQty3 = qm3 ? (_rapikanQtyBaku(qm3[1]) + (qm3[2] ? ' ' + (_isSatuanKnown(qm3[2]) ? _normSatuan(qm3[2]) : qm3[2]) : '')) : pParts[1].trim();
        var pTotal3 = _rapikanHargaBaku(pParts[2]);
        return pNama3 + ' - ' + pQty3 + ' - ' + pTotal3;
      }
      if(pParts.length === 2){
        var slashParts = String(pParts[1] || '').split(/\s*(?:\/|\bper\b)\s*/i).map(function(p){ return p.trim(); }).filter(Boolean);
        if(slashParts.length === 2 && /^[0-9]+(?:[.,][0-9]+)*\s*[a-zA-Z]+$/.test(slashParts[1])){
          var qm2 = slashParts[1].match(/^([0-9]+(?:[.,][0-9]+)*)\s*([a-zA-Z]+)$/);
          var pQty2 = qm2 ? (_rapikanQtyBaku(qm2[1]) + ' ' + (_isSatuanKnown(qm2[2]) ? _normSatuan(qm2[2]) : qm2[2])) : slashParts[1];
          var pTotal2 = _rapikanHargaBaku(slashParts[0]);
          // Urutan baku Nota: Nama - Jumlah Satuan - Total (qty dulu, total kemudian!)
          return pParts[0].trim() + ' - ' + pQty2 + ' - ' + pTotal2;
        }
      }
      return norm;
    }
    if(mode === 'opname'){
      var oParts = _splitFlexible(norm);
      if(oParts.length !== 2) return norm;
      var qmO = String(oParts[1] || '').trim().match(/^([+-]?[0-9]+(?:[.,][0-9]+)*)\s*([a-zA-Z]+)?$/);
      if(!qmO) return norm;
      var oSat = qmO[2] ? (' ' + (_isSatuanKnown(qmO[2]) ? _normSatuan(qmO[2]) : qmO[2])) : '';
      return oParts[0].trim() + ' - ' + _rapikanQtyBaku(qmO[1]) + oSat;
    }
    return norm;
  }

  function _formatTeksPasteTempel(text, mode){
    var lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    return lines.map(function(line){
      if(!String(line || '').trim()) return '';
      return _formatBarisBaku(line, mode);
    }).join('\n');
  }

  function _attachPasteAutoFormat(ta, getMode, onAfter){
    if(!ta || ta.__kmPasteAutoBound) return;
    if(typeof ta.addEventListener !== 'function') return;
    ta.__kmPasteAutoBound = true;
    ta.addEventListener('paste', function(e){
      var cd = (e && e.clipboardData) || (typeof window !== 'undefined' && window.clipboardData);
      if(!cd || typeof cd.getData !== 'function') return;
      var pasted = cd.getData('text/plain') || cd.getData('text');
      if(typeof pasted !== 'string' || !pasted) return;
      var mode = typeof getMode === 'function' ? getMode() : getMode;
      var formatted = _formatTeksPasteTempel(pasted, mode);
      if(e && typeof e.preventDefault === 'function') e.preventDefault();
      var val = String(ta.value || '');
      var start = (typeof ta.selectionStart === 'number') ? ta.selectionStart : val.length;
      var end = (typeof ta.selectionEnd === 'number') ? ta.selectionEnd : val.length;
      var nextVal = val.slice(0, start) + formatted + val.slice(end);
      ta.value = nextVal;
      var caret = start + formatted.length;
      if(typeof ta.setSelectionRange === 'function'){
        try{ ta.setSelectionRange(caret, caret); }catch(_){}
      }
      if(typeof onAfter === 'function') onAfter(nextVal);
    });
  }

  function _bindPasteAutoFormat(){
    if(typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    _attachPasteAutoFormat(
      document.getElementById('tdInputArea'),
      function(){ return _state.jenis || 'menu'; },
      function(val){
        if(_state.drafts) _state.drafts[_state.jenis] = val;
        updateLineCountTempelDaftar();
      }
    );
    _attachPasteAutoFormat(
      document.getElementById('pmbTempelInput'),
      'pembelian',
      function(){ updateLineCountNota(); }
    );
    _attachPasteAutoFormat(
      document.getElementById('opnameTempelInput'),
      'opname',
      function(){ updateLineCountOpname(); }
    );
  }

  function _splitByDash(line){
    // Normalisasi em-dash / en-dash ke '-' dengan spasi agar rapi
    var norm = String(line || '').replace(/\s*[–—]\s*/g, ' - ');
    return norm.split(/\s+-\s+|\s*-\s*/).map(function(p){ return p.trim(); });
  }

  // Helper lentur bersama: belah pemisah umum (- – — | ; TAB :) tanpa merusak "Beras - - kg" atau angka negatif
  function _splitFlexible(line){
    var raw = String(line || '').trim();
    if(!raw) return [];
    var s = raw.replace(/\s*[–—]\s*/g, ' - ');
    var hasStrong = /[|;:\t]/.test(s);
    var hasSpacedDash = /\s-\s/.test(s) || /^-\s|\s-$/.test(s);
    if(hasStrong || hasSpacedDash){
      // Jaga pola kosong tengah seperti "Beras - - kg" atau "Beras | | kg"
      var sep = '\u001F';
      var norm = s.replace(/\s*[|;:\t]\s*/g, sep);
      // Ubah " - " berulang agar "Beras - - kg" -> "Beras\u001F\u001Fkg"
      var prev;
      do{
        prev = norm;
        norm = norm.replace(/\s+-\s+-\s+/g, sep + sep);
      }while(norm !== prev);
      norm = norm.replace(/\s+-\s+/g, sep);
      norm = norm.replace(/\s+-\s*$/g, sep);
      norm = norm.replace(/^\s*-\s+/g, sep);
      return norm.split(sep).map(function(p){ return p.trim(); });
    }
    if(/-/.test(s) && !/^-\s*\d/.test(s)){
      return s.split(/\s*-\s*/).map(function(p){ return p.trim(); });
    }
    return [s];
  }

  // Helper lentur bersama: pecah "Rp 30.000/kg", "30.000 / kg", "30000 per kg", "RM 12.50/liter"
  function _splitHargaPerSatuan(str){
    var s = String(str || '').trim();
    if(!s) return null;
    var m = s.match(/^(.+?)\s*(?:\/|\bper\b)\s*([a-zA-Z]+)\.?$/i);
    if(!m) return null;
    var hargaRaw = m[1].trim();
    var satuanRaw = m[2].trim();
    if(!hargaRaw || !satuanRaw) return null;
    return { hargaRaw: hargaRaw, satuanRaw: satuanRaw };
  }

  function _getMenus(){
    return (typeof db !== 'undefined' && Array.isArray(db.menus)) ? db.menus : [];
  }
  function _getMejas(){
    return (typeof db !== 'undefined' && Array.isArray(db.mejas)) ? db.mejas : [];
  }
  function _getDapurs(){
    return (typeof db !== 'undefined' && Array.isArray(db.dapurs)) ? db.dapurs : [];
  }
  function _getBahan(){
    if(typeof stokBahanRows !== 'undefined' && Array.isArray(stokBahanRows)) return stokBahanRows;
    return [];
  }
  function _getJatah(){
    return (typeof JATAH !== 'undefined' && JATAH) ? JATAH : {};
  }

  function _copyText(txt, okKey){
    var msgOk = _t(okKey || 'td_copied_ok', 'Tersalin ke papan klip.');
    var msgFail = _t('td_copied_fail', 'Tidak bisa menyalin. Silakan salin manual.');
    var notify = function(type, msg){
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos(type, msg);
      var info = document.getElementById('tdStatusMsg');
      if(info){
        info.textContent = msg;
        info.className = 'muted ' + (type === 'error' ? 'text-danger' : 'text-success');
      }
    };
    if(navigator.clipboard && typeof navigator.clipboard.writeText === 'function'){
      navigator.clipboard.writeText(txt).then(function(){
        notify('success', msgOk);
      }).catch(function(){
        _fallbackCopy(txt, notify, msgOk, msgFail);
      });
    }else{
      _fallbackCopy(txt, notify, msgOk, msgFail);
    }
  }

  function _fallbackCopy(txt, notify, msgOk, msgFail){
    try{
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      notify(ok ? 'success' : 'error', ok ? msgOk : msgFail);
    }catch(_){
      notify('error', msgFail);
    }
  }

  // ========== PARSERS (URUTAN AMAN: 1 MENU, 2 BAHAN, 3 KATEGORI, 4 HARGA MODAL, 5 MEJA, 6 VARIAN, 7 RESEP, 8 PEMBELIAN, 9 OPNAME) ==========

  // 1. MENU: Nasi Goreng - 15000
  function parseListMenu(text){
    var lines = _splitLines(text);
    var menus = _getMenus();
    var existingByName = {};
    menus.forEach(function(m){
      var k = _normName(m.n || m.nama);
      if(k) existingByName[k] = m;
    });
    var seen = {};
    var dapurs = _getDapurs();
    var defaultDapur = dapurs.length ? (dapurs[0].n || dapurs[0].nama || '') : '';
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', data: null, action: 'create', existing: null };
      var norm = _normalisasiBarisTempel(raw, 'menu');
      var nama = '';
      var hargaStr = '';
      if(norm.indexOf('=') >= 0){
        var eqParts = norm.split('=').map(function(p){ return p.trim(); });
        if(eqParts.length > 2){
          row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
          return row;
        }
        nama = eqParts[0].replace(/[\s,]+$/, '').trim();
        hargaStr = String(eqParts[1] || '').trim();
      }else{
        var parts = _splitFlexible(norm);
        if(parts.length >= 2){
          if(parts.length > 2){
            var midHasNum = parts.slice(1, -1).some(function(p){ return /\d/.test(p); });
            if(midHasNum){
              row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
              return row;
            }
          }
          nama = parts.slice(0, -1).join(' - ').replace(/[\s,]+$/, '').trim();
          hargaStr = String(parts[parts.length - 1] || '').trim();
        }else{
          var mSep = norm.match(/^(.+?)[,.]\s*((?:(?:rp|idr|rm|myr)\.?\s*)?(?:[+-]\s*)?[0-9][0-9.,]*)$/i);
          if(mSep){
            var leftClean = mSep[1].replace(/[\s,]+$/, '').trim();
            if(/\d/.test(leftClean) && /[,.]\s*[0-9][0-9.,]*$/.test(leftClean)){
              row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
              return row;
            }
            nama = leftClean;
            hargaStr = mSep[2].trim();
          }else{
            if(/\d/.test(raw)){
              row.error = _t('td_err_pemisah_harga_modal', 'Format pemisah salah. Gunakan - atau — atau : atau |. Contoh: Beras - 12000 - kg');
            }else{
              row.error = _t('td_err_no_price', 'Baris ini tidak ada harga');
            }
            return row;
          }
        }
      }
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      if(!hargaStr){
        row.error = _t('td_err_no_price', 'Baris ini tidak ada harga');
        return row;
      }
      var hp = parseHargaTempel(hargaStr, { allowZero: false });
      if(!hp.ok){
        row.error = _hargaErrorMsg(hp);
        return row;
      }
      var key = _normName(nama);
      if(seen[key]){
        row.error = _t('td_err_menu_kembar_input', 'Nama menu kembar di daftar tempel');
        return row;
      }
      seen[key] = true;
      var dup = existingByName[key] || null;
      row.ok = true;
      row.data = { nama: nama.slice(0, 120), harga: hp.value, dapur: defaultDapur, kategori: _getFirstKategori() };
      if(dup){
        row.status = 'dup';
        row.existing = dup;
        row.action = _state.dupMode === 'skip' ? 'skip' : 'update';
      }else{
        row.status = 'ok';
        row.action = 'create';
      }
      return row;
    });
  }

  function _getFirstKategori(){
    try{
      var list = typeof window.getMenuKategoriListBos === 'function' ? window.getMenuKategoriListBos() : [];
      if(list && list.length) return list[0];
    }catch(_){}
    return 'Makanan';
  }

  // 2. BAHAN: Beras - 5 - kg  |  Beras - - kg  |  Beras - kg  (stok kosong -> NULL, bukan 0!)
  function parseListBahan(text){
    var lines = _splitLines(text);
    var bahanList = _getBahan();
    var existingByName = {};
    bahanList.forEach(function(b){
      var k = _normName(b.nama);
      if(k) existingByName[k] = b;
    });
    var seen = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', note: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'bahan');
      var parts = _splitFlexible(norm);
      if(parts.length > 3){
        row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
        return row;
      }
      var nama = '';
      var stokRaw = '';
      var satuanRaw = '';
      if(parts.length === 1){
        // Pola tanpa pemisah: "Telur 30 pcs"
        var mOne = parts[0].match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)$/);
        if(mOne && _isSatuanKnown(mOne[3])){
          nama = mOne[1].trim();
          stokRaw = mOne[2].trim();
          satuanRaw = mOne[3].trim();
        }else{
          row.error = _t('td_err_format_bahan', 'Format salah. Gunakan: Nama Bahan - Jumlah - Satuan (atau Nama Bahan - Satuan)');
          return row;
        }
      }else if(parts.length === 2){
        nama = parts[0];
        var mTwo = String(parts[1] || '').match(/^([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)$/);
        if(mTwo){
          // Beras — 5 kg | Gula - 5 kg | Ayam: 2 kg
          stokRaw = mTwo[1].trim();
          satuanRaw = mTwo[2].trim();
        }else{
          // Beras - kg  (stok NULL)
          stokRaw = '';
          satuanRaw = parts[1];
        }
      }else{
        // Beras - 5 - kg  atau  Beras - - kg
        nama = parts[0];
        stokRaw = parts[1];
        satuanRaw = parts[2];
      }
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      if(!satuanRaw){
        row.error = _t('td_err_satuan_wajib', 'Satuan wajib diisi');
        return row;
      }
      if(!_isSatuanKnown(satuanRaw)){
        row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satuanRaw;
        return row;
      }
      var stokVal = null;
      if(stokRaw !== ''){
        var q = _parseAngkaQty(stokRaw);
        if(!Number.isFinite(q) || q < 0){
          row.error = _t('td_err_stok_invalid', 'Angka jumlah tidak valid (tidak boleh kurang dari 0)');
          return row;
        }
        stokVal = _roundQty(q);
      }
      var key = _normName(nama);
      if(seen[key]){
        row.error = _t('td_err_bahan_kembar_input', 'Nama bahan kembar di daftar tempel');
        return row;
      }
      seen[key] = true;
      if(existingByName[key]){
        row.error = _t('td_err_bahan_sudah_ada', 'Nama bahan sudah ada');
        return row;
      }
      var satCanon = _normSatuan(satuanRaw);
      row.ok = true;
      row.status = 'ok';
      row.data = { nama: nama.slice(0, 120), stok_awal: stokVal, satuan: satCanon };
      if(stokVal === null){
        row.note = _t('td_err_stok_null_note', 'Jumlah kosong (hanya hitung untung)');
      }else if(stokVal === 0){
        row.note = _t('td_err_stok_nol_note', 'Jumlah 0 (habis)');
      }
      return row;
    });
  }

  // 3. KATEGORI: satu nama per baris
  function parseListKategori(text){
    var lines = _splitLines(text);
    var curList = (typeof window.getMenuKategoriListBos === 'function') ? window.getMenuKategoriListBos() : ['Makanan','Minuman','Snack','Dessert','Lainnya'];
    var existing = {};
    curList.forEach(function(k){ existing[_normName(k)] = true; });
    var seen = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'kategori');
      var nama = norm.replace(/^[-•*]\s*/, '').trim().slice(0, 60);
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      var key = _normName(nama);
      if(seen[key] || existing[key]){
        row.error = _t('td_err_kategori_kembar', 'Kategori sudah ada');
        return row;
      }
      seen[key] = true;
      row.ok = true;
      row.status = 'ok';
      row.data = { nama: nama };
      return row;
    });
  }

  // 4. HARGA MODAL (Harga Beli Bahan): Beras - 12000 - kg
  function parseListHargaModal(text){
    var lines = _splitLines(text);
    var bahanList = _getBahan();
    var byName = {};
    bahanList.forEach(function(b){ byName[_normName(b.nama)] = b; });
    var seen = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', note: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'harga_modal');
      var parts = _splitFlexible(norm);
      var nama = '';
      var hargaRaw = '';
      var satuanRaw = '';
      if(parts.length > 3){
        row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
        return row;
      }
      if(parts.length === 3){
        nama = parts[0];
        hargaRaw = parts[1];
        satuanRaw = parts[2];
      }else if(parts.length === 2){
        var sp = _splitHargaPerSatuan(parts[1]);
        if(sp){
          nama = parts[0];
          hargaRaw = sp.hargaRaw;
          satuanRaw = sp.satuanRaw;
        }else{
          row.error = _t('td_err_format_harga_modal', 'Format salah. Gunakan: Nama Bahan - Harga - Satuan');
          return row;
        }
      }else{
        if(/\d/.test(raw)){
          row.error = _t('td_err_pemisah_harga_modal', 'Format pemisah salah. Gunakan - atau — atau : atau |. Contoh: Beras - 12000 - kg');
        }else{
          row.error = _t('td_err_no_price', 'Baris ini tidak ada harga');
        }
        return row;
      }
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      var hp = parseHargaTempel(hargaRaw, { allowZero: false });
      if(!hp.ok){
        row.error = _hargaErrorMsg(hp);
        return row;
      }
      if(!satuanRaw || !_isSatuanKnown(satuanRaw)){
        row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + (satuanRaw ? ': ' + satuanRaw : '');
        return row;
      }
      var key = _normName(nama);
      var b = byName[key];
      if(!b){
        row.error = _t('td_err_bahan_tidak_ada', 'Bahan tidak ditemukan di daftar bahan');
        return row;
      }
      if(seen[key]){
        row.error = _t('td_err_bahan_kembar_input', 'Nama bahan kembar di daftar tempel');
        return row;
      }
      seen[key] = true;
      var satInput = _normSatuan(satuanRaw);
      var satDb = _normSatuan(b.satuan);
      if(!_satuanSekeluarga(satInput, satDb)){
        row.error = _t('td_err_satuan_beda_keluarga', 'Satuan tidak sekeluarga dengan satuan bahan') + ' (' + _satuanLabel(satInput) + ' ≠ ' + _satuanLabel(satDb) + ')';
        return row;
      }
      var hargaDb = _konversiHargaPerSatuan(hp.value, satInput, satDb);
      var converted = satInput !== satDb;
      row.ok = true;
      row.status = converted ? 'konversi' : 'ok';
      row.data = {
        bahan_id: b.id,
        nama: b.nama,
        satuan_input: satInput,
        satuan_db: satDb,
        harga_input: hp.value,
        harga_beli: hargaDb,
        converted: converted,
      };
      if(converted){
        row.note = _t('td_lbl_dikonversi_dari', 'dikonversi dari') + ' ' + _fm(hp.value) + '/' + _satuanLabel(satInput);
      }
      return row;
    });
  }

  // 5. MEJA: satu nama per baris
  function parseListMeja(text){
    var lines = _splitLines(text);
    var mejas = _getMejas();
    var existing = {};
    mejas.forEach(function(m){ existing[_normName(m.n || m.nama)] = true; });
    var seen = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'meja');
      var nama = norm.replace(/^[-•*]\s*/, '').trim().slice(0, 60);
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      var key = _normName(nama);
      if(seen[key]){
        row.error = _t('td_err_meja_kembar_input', 'Nama meja kembar di daftar tempel');
        return row;
      }
      if(existing[key]){
        row.error = _t('td_err_meja_sudah_ada', 'Nama meja sudah ada');
        return row;
      }
      seen[key] = true;
      row.ok = true;
      row.status = 'ok';
      row.data = { nama: nama };
      return row;
    });
  }

  // 6. VARIAN / TOPPING: Nasi Goreng: Besar +5000, Jumbo +10000, Extra Telur +3000
  function parseListVarian(text){
    var lines = _splitLines(text);
    var menus = _getMenus();
    var byName = {};
    menus.forEach(function(m){ byName[_normName(m.n || m.nama)] = m; });
    var seenMenu = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'varian');
      var sepIdx = norm.indexOf(':');
      if(sepIdx < 0){
        sepIdx = norm.search(/[–—]/);
      }
      if(sepIdx < 0){
        row.error = _t('td_err_format_varian', 'Format salah. Gunakan: Nama Menu: Varian +Harga, ...');
        return row;
      }
      var menuNama = norm.slice(0, sepIdx).trim();
      var rhs = norm.slice(sepIdx + 1).trim();
      if(!menuNama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      if(!rhs){
        row.error = _t('td_err_varian_kosong', 'Daftar varian tidak boleh kosong');
        return row;
      }
      var menu = byName[_normName(menuNama)];
      if(!menu){
        row.error = _t('td_err_menu_tidak_ada', 'Menu tidak ditemukan di daftar menu') + ': ' + menuNama;
        return row;
      }
      if(seenMenu[menu.id]){
        row.error = _t('td_err_menu_kembar_input', 'Nama menu kembar di daftar tempel');
        return row;
      }
      var segs = [];
      var curSeg = '';
      var inBracket = false;
      for(var ci = 0; ci < rhs.length; ci++){
        var ch = rhs.charAt(ci);
        if(ch === '[') inBracket = true;
        else if(ch === ']') inBracket = false;
        if(ch === ',' && !inBracket){
          if(curSeg.trim()) segs.push(curSeg.trim());
          curSeg = '';
        }else{
          curSeg += ch;
        }
      }
      if(curSeg.trim()) segs.push(curSeg.trim());
      if(!segs.length){
        row.error = _t('td_err_varian_kosong', 'Daftar varian tidak boleh kosong');
        return row;
      }
      var bahanListDb = _getBahan();
      var bahanByName = {};
      bahanListDb.forEach(function(b){ bahanByName[_normName(b.nama)] = b; });
      var varians = [];
      var dupRows = [];
      var seenVarNorm = {};
      var missingBahan = [];
      var missingSeen = {};
      var badSeg = '';
      var mismatchErr = '';
      for(var i = 0; i < segs.length; i++){
        var seg = segs[i];
        var bracketMatch = seg.match(/\[([^\]]+)\]\s*$/);
        var mainSeg = bracketMatch ? seg.slice(0, bracketMatch.index).trim() : seg;
        var bracketBody = bracketMatch ? bracketMatch[1].trim() : '';
        var m = mainSeg.match(/^(.+?)\s+((?:(?:rp|idr|rm|myr)\.?\s*)?\+\s*(?:(?:rp|idr|rm|myr)\.?\s*)?[0-9][0-9.,]*|(?:(?:rp|idr|rm|myr)\.?\s*)[0-9][0-9.,]*|[0-9][0-9.,]*)$/i);
        if(!m){
          badSeg = seg;
          break;
        }
        var vNama = m[1].trim().slice(0, 40);
        var hp = parseHargaTempel(m[2], { allowZero: true, allowPlus: true });
        if(!hp.ok && hp.reason === 'currency_mismatch'){
          mismatchErr = _hargaErrorMsg(hp) + ' (' + seg + ')';
          break;
        }
        if(!vNama || !hp.ok){
          badSeg = seg;
          break;
        }
        var vKeyNorm = (typeof window.normNamaVarian === 'function')
          ? window.normNamaVarian(vNama)
          : vNama.trim().toLowerCase().replace(/\s+/g, ' ');
        if(seenVarNorm[vKeyNorm]){
          dupRows.push({
            no: row.no,
            raw: (menu.n || menu.nama) + ': ' + seg,
            ok: false,
            status: 'error',
            error: _t('td_err_varian_dobel_menu', 'Nama dobel di menu ini') + ': ' + vNama,
            data: { menu_id: menu.id, menu_nama: menu.n || menu.nama, varians: [{ nama: vNama, tambah: hp.value }] }
          });
          continue;
        }
        seenVarNorm[vKeyNorm] = true;
        var vItem = { nama: vNama, tambah: hp.value };
        if(bracketBody){
          var bColon = bracketBody.indexOf(':');
          var bPrefix = bColon >= 0 ? bracketBody.slice(0, bColon).trim().toLowerCase() : 'bahan';
          var bItemsRaw = bColon >= 0 ? bracketBody.slice(bColon + 1).trim() : bracketBody;
          var asalTipe = (bPrefix.indexOf('naik') >= 0 || bPrefix.indexOf('upsize') >= 0 || bPrefix.indexOf('porsi') >= 0 || bPrefix.indexOf('saiz') >= 0)
            ? 'naik_porsi'
            : 'tambah_bahan';
          var bParts = bItemsRaw.split(/[;,]/).map(function(p){ return p.trim(); }).filter(Boolean);
          var parsedBahanList = [];
          bParts.forEach(function(bp){
            var bm = bp.match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)(?:\s+([a-zA-Z]+))?$/);
            var bNama = bm ? bm[1].trim() : bp.trim();
            var bQty = bm ? _parseAngkaQty(bm[2]) : 1;
            var bSat = bm && bm[3] ? _normSatuan(bm[3]) : 'pcs';
            if(!bNama) return;
            if(!Number.isFinite(bQty) || bQty <= 0) bQty = 1;
            var bKey = _normName(bNama);
            var foundB = bahanByName[bKey];
            if(!foundB){
              if(!missingSeen[bKey]){
                missingSeen[bKey] = true;
                missingBahan.push({ nama: bNama.slice(0, 120), satuan: bSat || 'pcs' });
              }
              parsedBahanList.push({ nama: bNama, qty: _roundQty(bQty), satuan: bSat || 'pcs', missing: true });
            }else{
              parsedBahanList.push({ bahan_id: foundB.id, nama: foundB.nama, qty: _roundQty(bQty), satuan: bSat || _normSatuan(foundB.satuan) || 'pcs' });
            }
          });
          if(parsedBahanList.length){
            vItem.asal_tipe = asalTipe;
            vItem.bahan_list = parsedBahanList;
          }
        }
        varians.push(vItem);
      }
      if(mismatchErr){
        row.error = mismatchErr;
        return row;
      }
      if(badSeg){
        var curInfoV = _getShopCurrencyInfo();
        var isRpV = _normCurrencyGroup(curInfoV.simbol) === 'RP';
        var langV = '';
        try{ langV = typeof window.getBahasa === 'function' ? window.getBahasa() : 'id'; }catch(_){ langV = 'id'; }
        var exV = langV === 'en'
          ? (isRpV ? 'Add Egg +3000' : 'Add Egg +3')
          : (isRpV ? 'Tambah Telur +3000' : 'Tambah Telur +3');
        row.error = _t('td_err_varian_format', 'Format varian salah (contoh: {ex})', { ex: exV }) + ': ' + badSeg;
        return row;
      }
      seenMenu[menu.id] = true;
      row.data = { menu_id: menu.id, menu_nama: menu.n || menu.nama, varians: varians };
      if(missingBahan.length){
        row.ok = false;
        row.status = 'error';
        row.missingBahan = missingBahan;
        row.error = _t('td_err_varian_bahan_missing', 'Ada bahan varian yang belum dibuat')
          + ': ' + missingBahan.map(function(mb){ return mb.nama; }).join(', ');
      }else{
        row.ok = true;
        row.status = 'ok';
      }
      if(dupRows.length){
        return { __multiRows: [row].concat(dupRows) };
      }
      return row;
    }).reduce(function(acc, item){
      if(item && item.__multiRows){
        item.__multiRows.forEach(function(mr){ acc.push(mr); });
      }else if(item){
        acc.push(item);
      }
      return acc;
    }, []);
  }

  // 7. RESEP: Nasi Goreng: Beras 200 gram, Telur 1 pcs, Minyak 20 ml
  function parseListResep(text){
    var lines = _splitLines(text);
    var menus = _getMenus();
    var menuByName = {};
    menus.forEach(function(m){ menuByName[_normName(m.n || m.nama)] = m; });
    var bahanList = _getBahan();
    var bahanByName = {};
    bahanList.forEach(function(b){ bahanByName[_normName(b.nama)] = b; });
    var seenMenu = {};
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', note: '', data: null, needConvert: false, convertChecked: _state.autoTukarResep };
      var norm = _normalisasiBarisTempel(raw, 'resep');
      var sepIdx = norm.indexOf(':');
      if(sepIdx < 0){
        sepIdx = norm.search(/[–—]/);
      }
      if(sepIdx < 0){
        row.error = _t('td_err_format_resep', 'Format salah. Gunakan: Nama Menu: Bahan Jumlah Satuan, ...');
        return row;
      }
      var menuNama = norm.slice(0, sepIdx).trim();
      var rhs = norm.slice(sepIdx + 1).trim();
      if(!menuNama || !rhs){
        row.error = _t('td_err_format_resep', 'Format salah. Gunakan: Nama Menu: Bahan Jumlah Satuan, ...');
        return row;
      }
      var menu = menuByName[_normName(menuNama)];
      if(!menu){
        row.error = _t('td_err_menu_tidak_ada', 'Menu tidak ditemukan di daftar menu') + ': ' + menuNama;
        return row;
      }
      if(seenMenu[menu.id]){
        row.error = _t('td_err_menu_kembar_input', 'Nama menu kembar di daftar tempel');
        return row;
      }
      var segs = rhs.split(/[,;]/).map(function(s){ return s.trim(); }).filter(Boolean);
      if(!segs.length){
        row.error = _t('td_err_format_resep', 'Format salah. Gunakan: Nama Menu: Bahan Jumlah Satuan, ...');
        return row;
      }
      var rincian = [];
      var seenBahan = {};
      var missingBahan = [];
      var missingSeen = {};
      for(var i = 0; i < segs.length; i++){
        var seg = segs[i];
        var bNama = '';
        var qtyRawS = '';
        var satRaw = '';
        var m = seg.match(/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)$/);
        if(m){
          bNama = m[1].trim();
          qtyRawS = m[2].trim();
          satRaw = m[3].trim();
        }else{
          var segParts = _splitFlexible(seg);
          if(segParts.length === 3){
            bNama = segParts[0];
            qtyRawS = segParts[1];
            satRaw = segParts[2];
          }else if(segParts.length === 2){
            var sm2 = String(segParts[1] || '').match(/^([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)$/);
            if(sm2){
              bNama = segParts[0];
              qtyRawS = sm2[1].trim();
              satRaw = sm2[2].trim();
            }
          }
        }
        if(!bNama || !qtyRawS || !satRaw){
          row.error = _t('td_err_format_resep', 'Format salah. Gunakan: Nama Menu: Bahan Jumlah Satuan, ...') + ' (' + seg + ')';
          return row;
        }
        var qty = _parseAngkaQty(qtyRawS);
        if(!Number.isFinite(qty) || qty <= 0){
          row.error = _t('td_err_qty_invalid', 'Jumlah harus lebih dari 0') + ': ' + bNama;
          return row;
        }
        if(!_isSatuanKnown(satRaw)){
          row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satRaw;
          return row;
        }
        var bahan = bahanByName[_normName(bNama)];
        if(!bahan){
          var missKey = _normName(bNama);
          if(!missingSeen[missKey]){
            missingSeen[missKey] = true;
            missingBahan.push({ nama: bNama.slice(0, 120), satuan: _normSatuan(satRaw) });
          }
          continue;
        }
        if(seenBahan[bahan.id]){
          row.error = _t('td_err_bahan_duplikat_resep', 'Bahan ganda dalam satu resep') + ': ' + bahan.nama;
          return row;
        }
        var satCanon = _normSatuan(satRaw);
        var satBahan = _normSatuan(bahan.satuan);
        if(!_satuanSekeluarga(satCanon, satBahan)){
          row.error = _t('td_err_satuan_beda_keluarga', 'Satuan tidak sekeluarga dengan satuan bahan') + ': ' + bahan.nama + ' (' + _satuanLabel(satCanon) + ' ≠ ' + _satuanLabel(satBahan) + ')';
          return row;
        }
        seenBahan[bahan.id] = true;
        rincian.push({
          bahan_id: bahan.id,
          bahan_nama: bahan.nama,
          qty: _roundQty(qty),
          satuan: satCanon,
          satuan_db: satBahan,
        });
      }
      if(missingBahan.length > 0){
        row.missingBahan = missingBahan;
        row.error = _t('td_err_bahan_tidak_ada', 'Bahan tidak ditemukan di daftar bahan') + ': ' + missingBahan.map(function(x){ return x.nama; }).join(', ');
        return row;
      }
      seenMenu[menu.id] = true;
      var cara = String(menu.cara_stok || 'porsi').trim().toLowerCase();
      row.ok = true;
      row.data = { menu_id: menu.id, menu_nama: menu.n || menu.nama, cara_stok: cara, rincian: rincian };
      if(cara !== 'resep'){
        row.needConvert = true;
        row.status = 'convert';
        row.convertChecked = _state.autoTukarResep;
      }else{
        row.status = 'ok';
      }
      return row;
    });
  }

  // 8. ITEM NOTA PEMBELIAN: Beras - 10 kg - 120000
  function parseListPembelian(text, allowNew){
    var lines = _splitLines(text);
    var bahanList = _getBahan();
    var byName = {};
    var seenKeys = {};
    bahanList.forEach(function(b){ byName[_normName(b.nama)] = b; });
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', note: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'pembelian');
      var parts = _splitFlexible(norm);
      var nama = '';
      var qtyPart = '';
      var totalPart = '';
      if(parts.length > 3){
        row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
        return row;
      }
      if(parts.length === 3){
        nama = parts[0];
        qtyPart = parts[1];
        totalPart = parts[2];
      }else if(parts.length === 2){
        // Pola baru Nota: "Beras — Rp 120.000 / 10 kg" atau "Beras - 120000 / 10 kg"
        var slashParts = String(parts[1] || '').split(/\s*(?:\/|\bper\b)\s*/i).map(function(p){ return p.trim(); }).filter(Boolean);
        if(slashParts.length === 2 && /^[0-9]+(?:[.,][0-9]+)?\s*[a-zA-Z]+$/.test(slashParts[1])){
          nama = parts[0];
          totalPart = slashParts[0];
          qtyPart = slashParts[1];
        }else if(slashParts.length > 2){
          row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
          return row;
        }else{
          row.error = _t('td_err_format_pembelian', 'Format salah. Gunakan: Nama Bahan - Jumlah Satuan - Total Harga');
          return row;
        }
      }else{
        row.error = _t('td_err_format_pembelian', 'Format salah. Gunakan: Nama Bahan - Jumlah Satuan - Total Harga');
        return row;
      }
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      var qm = qtyPart.match(/^([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)?$/);
      if(!qm){
        row.error = _t('td_err_qty_invalid', 'Jumlah harus lebih dari 0');
        return row;
      }
      var qty = _parseAngkaQty(qm[1]);
      var satRaw = (qm[2] || '').trim();
      if(!Number.isFinite(qty) || qty <= 0){
        row.error = _t('td_err_qty_invalid', 'Jumlah harus lebih dari 0');
        return row;
      }
      var tp = parseHargaTempel(totalPart, { allowZero: false });
      if(!tp.ok){
        row.error = _hargaErrorMsg(tp);
        return row;
      }
      var b = byName[_normName(nama)];
      if(b){
        var dupKey = _normName(b.nama);
        if(seenKeys[dupKey]){
          row.error = _t('td_err_bahan_ganda_nota', 'Nama bahan ganda dalam 1 tempelan. Gabung jadi 1 baris atau hapus 1 baris.');
          return row;
        }
        var satDb = _normSatuan(b.satuan);
        var satIn = satRaw ? _normSatuan(satRaw) : satDb;
        if(satRaw && !_isSatuanKnown(satRaw)){
          row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satRaw;
          return row;
        }
        if(!_satuanSekeluarga(satIn, satDb)){
          row.error = _t('td_err_satuan_beda_keluarga', 'Satuan tidak sekeluarga dengan satuan bahan')
            + ' (' + _satuanLabel(satIn) + ' ≠ ' + _satuanLabel(satDb) + '). '
            + _t('td_fix_satuan_beda_nota_tpl', 'Ganti satuan jadi {satuan}, atau hapus baris ini.', { satuan: _satuanLabel(satDb) });
          return row;
        }
        var qtyDb = _konversiQty(qty, satIn, satDb);
        var hargaSatuan = Math.round((tp.value / qtyDb) * 1e6) / 1e6;
        var converted = satIn !== satDb;
        seenKeys[dupKey] = true;
        row.ok = true;
        row.status = converted ? 'konversi' : 'ok';
        row.data = {
          bahan_id: b.id,
          nama: b.nama,
          qty: qtyDb,
          satuan: satDb,
          harga_satuan: hargaSatuan,
          total: tp.value,
          is_new: false,
        };
        if(converted){
          row.note = _t('td_lbl_dikonversi_dari', 'dikonversi dari') + ' ' + qty + ' ' + _satuanLabel(satIn);
        }
      }else{
        var newDupKey = _normName(nama);
        if(seenKeys[newDupKey]){
          row.error = _t('td_err_bahan_ganda_nota', 'Nama bahan ganda dalam 1 tempelan. Gabung jadi 1 baris atau hapus 1 baris.');
          return row;
        }
        if(!satRaw){
          row.error = _t('td_err_satuan_wajib', 'Satuan wajib diisi');
          return row;
        }
        if(!_isSatuanKnown(satRaw)){
          row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satRaw;
          return row;
        }
        if(!allowNew){
          row.error = _t('td_err_bahan_tidak_ada_nota_tpl', 'Bahan {nama} tidak ditemukan. Nyalakan centang Izinkan tambah bahan baru, atau hapus baris ini.', { nama: nama.slice(0, 120) });
          return row;
        }
        var satCanon = _normSatuan(satRaw);
        seenKeys[newDupKey] = true;
        row.ok = true;
        row.status = 'ok';
        row.note = _t('td_lbl_bahan_baru_nota', 'Bahan baru (akan dibuat saat simpan nota)');
        row.data = {
          bahan_id: '__new__',
          nama_baru: nama.slice(0, 120),
          satuan_baru: satCanon,
          qty: _roundQty(qty),
          satuan: satCanon,
          harga_satuan: Math.round((tp.value / qty) * 1e6) / 1e6,
          total: tp.value,
          is_new: true,
        };
      }
      return row;
    });
  }

  // 9. HITUNGAN STOK OPNAME: Beras - 3.5 kg | Telur - 40 pcs
  function parseListOpname(text){
    var lines = _splitLines(text);
    var kand = (typeof window.getOpnameKandidatBos === 'function') ? window.getOpnameKandidatBos() : { bahan: [], menus: [] };
    var bahanByName = {};
    (kand.bahan || []).forEach(function(b){ bahanByName[_normName(b.nama)] = b; });
    var menuByName = {};
    (kand.menus || []).forEach(function(m){ menuByName[_normName(m.nama)] = m; });
    return lines.map(function(raw, idx){
      var row = { no: idx + 1, raw: raw, ok: false, status: 'error', error: '', note: '', data: null };
      var norm = _normalisasiBarisTempel(raw, 'opname');
      var parts = _splitFlexible(norm);
      if(parts.length > 2){
        row.error = _t('td_err_format_ambigu', 'Baris ini ada terlalu banyak bagian, tidak jelas mana harga mana jumlah. Gabung jadi Nama - Harga - Satuan saja. Contoh: Beras - 12000 - kg');
        return row;
      }
      if(parts.length < 2){
        row.error = _t('td_err_format_opname', 'Format salah. Gunakan: Nama Bahan/Menu - Jumlah Satuan');
        return row;
      }
      var nama = parts[0];
      var rhs = parts[1];
      if(!nama){
        row.error = _t('td_err_nama_kosong', 'Nama wajib diisi');
        return row;
      }
      var qm = rhs.match(/^([0-9]+(?:[.,][0-9]+)?)\s*([a-zA-Z]+)?$/);
      if(!qm){
        row.error = _t('td_err_format_opname', 'Format salah. Gunakan: Nama Bahan/Menu - Jumlah Satuan');
        return row;
      }
      var qty = _parseAngkaQty(qm[1]);
      var satRaw = (qm[2] || '').trim();
      if(!Number.isFinite(qty) || qty < 0){
        row.error = _t('td_err_stok_invalid', 'Angka jumlah tidak valid (tidak boleh kurang dari 0)');
        return row;
      }
      var key = _normName(nama);
      var b = bahanByName[key];
      if(b){
        var satDb = _normSatuan(b.satuan);
        var satIn = satRaw ? _normSatuan(satRaw) : satDb;
        if(satRaw && !_isSatuanKnown(satRaw)){
          row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satRaw;
          return row;
        }
        if(!_satuanSekeluarga(satIn, satDb)){
          row.error = _t('td_err_satuan_beda_keluarga', 'Satuan tidak sekeluarga dengan satuan bahan') + ' (' + _satuanLabel(satIn) + ' ≠ ' + _satuanLabel(satDb) + ')';
          return row;
        }
        var qtyDb = _konversiQty(qty, satIn, satDb);
        var converted = satIn !== satDb;
        row.ok = true;
        row.status = converted ? 'konversi' : 'ok';
        row.data = { tipe: 'bahan', id: b.id, nama: b.nama, fisik: qtyDb, satuan: satDb };
        if(converted){
          row.note = _t('td_lbl_dikonversi_dari', 'dikonversi dari') + ' ' + qty + ' ' + _satuanLabel(satIn);
        }
        return row;
      }
      var menu = menuByName[key];
      if(menu){
        var satLow = satRaw.toLowerCase();
        if(satLow && satLow !== 'porsi' && satLow !== 'pcs' && satLow !== 'pc'){
          row.error = _t('td_err_satuan_tidak_dikenal', 'Satuan tidak dikenal') + ': ' + satRaw;
          return row;
        }
        row.ok = true;
        row.status = 'ok';
        row.data = { tipe: 'menu', id: menu.id, nama: menu.nama, fisik: Math.floor(qty), satuan: 'porsi' };
        return row;
      }
      row.error = _t('td_err_item_opname_tidak_ada', 'Bahan atau menu tidak ditemukan di daftar opname');
      return row;
    });
  }

  // ========== UI MODAL UTAMA (JENIS 1-7) ==========

  function _renderTabs(){
    var wrap = document.getElementById('tdTabsWrap');
    if(!wrap) return;
    wrap.innerHTML = MAIN_TYPES.map(function(k){
      var active = _state.jenis === k;
      return '<button type="button" class="' + (active ? 'btn-primary' : 'btn-ghost') + '" data-td-tab="' + k + '" onclick="pilihJenisTempelDaftar(\'' + k + '\')" style="padding:6px 10px;font-size:12.5px;min-height:34px;white-space:nowrap">' + _esc(_t('td_tab_' + k, k)) + '</button>';
    }).join('');
  }

  function _renderMetaText(){
    var bannerEl = document.getElementById('tdActiveShopBanner');
    if(bannerEl){
      var shopInfo = _getShopCurrencyInfo();
      bannerEl.textContent = _t('td_active_shop_banner', 'Sedang mengisi: {toko} - {sim}', {
        toko: shopInfo.nama,
        sim: shopInfo.simbol,
      });
    }
    var hintEl = document.getElementById('tdFormatHint');
    if(hintEl){
      var hintKey = 'td_hint_' + _state.jenis;
      var hintTxt = _t(hintKey, '');
      hintEl.textContent = (hintTxt && hintTxt !== hintKey) ? hintTxt : '';
    }
    var exEl = document.getElementById('tdContohText');
    if(exEl) exEl.textContent = _getContohByJenis(_state.jenis);
    var titleEl = document.getElementById('tdModalTitle');
    if(titleEl) titleEl.textContent = _t('td_modal_judul', 'Tempel Daftar');
    var lblContoh = document.getElementById('tdLblContoh');
    if(lblContoh) lblContoh.textContent = _t('td_lbl_contoh', 'Contoh Format');
    var promptHelp = document.getElementById('tdPromptHelp');
    if(promptHelp){
      var langNow = 'id';
      try{ langNow = typeof window.getBahasa === 'function' ? window.getBahasa() : 'id'; }catch(_){ langNow = 'id'; }
      var fmtMap = {
        menu:        { id: 'Nama - Harga', ms: 'Nama - Harga', en: 'Name - Price' },
        bahan:       { id: 'Nama - Jumlah - Satuan', ms: 'Nama - Jumlah - Unit', en: 'Name - Qty - Unit' },
        resep:       { id: 'Menu: Bahan Qty Satuan, ...', ms: 'Menu: Bahan Kuantiti Unit, ...', en: 'Menu: Ingredient Qty Unit, ...' },
        harga_modal: { id: 'Nama - Harga - Satuan', ms: 'Nama - Harga - Unit', en: 'Name - Price - Unit' },
        kategori:    { id: '1 nama per baris', ms: '1 nama setiap baris', en: '1 name per line' },
        meja:        { id: '1 nama per baris', ms: '1 nama setiap baris', en: '1 name per line' },
        varian:      { id: 'Menu: Varian +Harga, ...', ms: 'Menu: Varian +Harga, ...', en: 'Menu: Variant +Price, ...' },
      };
      var fmtEntry = fmtMap[_state.jenis] || fmtMap.menu;
      var fmtLabel = fmtEntry[langNow] || fmtEntry.id;
      promptHelp.textContent = _t('td_lbl_prompt_help', 'Tempel apa saja, langsung jadi rapi') + ': ' + fmtLabel;
    }
    var lblInput = document.getElementById('tdLblInput');
    if(lblInput) lblInput.textContent = _t('td_lbl_input', 'Kotak Daftar');
    var ta = document.getElementById('tdInputArea');
    if(ta) ta.placeholder = _t('td_ph_input', 'Tempel atau ketik daftar kamu di sini...');

    var btns = [
      ['tdBtnPratinjau', 'td_btn_pratinjau', 'Pratinjau'],
      ['tdBtnBersihkan', 'td_btn_bersihkan', 'Bersihkan'],
      ['tdBtnSimpanSemua', 'td_btn_simpan_semua', 'Simpan Semua'],
      ['tdBtnTutup', 'td_btn_tutup', 'Tutup'],
      ['tdBtnBatal', 'td_btn_batal', 'Batal'],
    ];
    btns.forEach(function(pair){
      var el = document.getElementById(pair[0]);
      if(el) el.textContent = _t(pair[1], pair[2]);
    });
    var lbMain = document.getElementById('tdLargeBatchWarnMain');
    var lbSub = document.getElementById('tdLargeBatchWarnSub');
    if(lbMain) lbMain.textContent = _t('td_warn_jangan_tutup', 'Jangan tutup layar sampai selesai.');
    if(lbSub) lbSub.textContent = _t('td_warn_aman_terputus', 'Jika layar tertutup di tengah jalan, yang sudah tersimpan tetap aman.');
    updateLineCountTempelDaftar();
  }

  function _updateLineCount(taId, outId){
    var out = document.getElementById(outId);
    if(!out) return 0;
    var ta = document.getElementById(taId);
    var cnt = ta ? _splitLines(ta.value).length : 0;
    out.textContent = _t('td_line_count_tpl', '{n} baris terbaca', { n: cnt });
    return cnt;
  }

  function updateLineCountTempelDaftar(){
    var ta = document.getElementById('tdInputArea');
    if(ta && _state.drafts && _state.jenis){
      _state.drafts[_state.jenis] = ta.value;
    }
    return _updateLineCount('tdInputArea', 'tdLineCount');
  }

  function updateLineCountNota(){
    return _updateLineCount('pmbTempelInput', 'pmbTempelLineCount');
  }

  function updateLineCountOpname(){
    return _updateLineCount('opnameTempelInput', 'opnameTempelLineCount');
  }

  function _formatHasilRow(jenis, r){
    if(!r.ok) return '<span class="text-danger">' + _esc(r.error) + '</span>';
    var d = r.data || {};
    if(jenis === 'menu'){
      return '<b>' + _esc(d.nama) + '</b> — ' + _esc(_fm(d.harga));
    }
    if(jenis === 'bahan'){
      var sTxt = d.stok_awal === null ? _t('td_lbl_kosong', 'Kosong') : String(d.stok_awal);
      return '<b>' + _esc(d.nama) + '</b> — ' + _esc(sTxt) + ' ' + _esc(_satuanLabel(d.satuan)) + (r.note ? '<br><small class="muted">' + _esc(r.note) + '</small>' : '');
    }
    if(jenis === 'kategori'){
      return '<b>' + _esc(d.nama) + '</b>';
    }
    if(jenis === 'harga_modal'){
      return '<b>' + _esc(d.nama) + '</b> — ' + _esc(_fm(d.harga_beli)) + ' / ' + _esc(_satuanLabel(d.satuan_db)) + (r.note ? '<br><small class="muted">' + _esc(r.note) + '</small>' : '');
    }
    if(jenis === 'meja'){
      return '<b>' + _esc(d.nama) + '</b>';
    }
    if(jenis === 'varian'){
      var vParts = (d.varians || []).map(function(v){
        var txt = _esc(v.nama) + ' +' + _esc(_fm(v.tambah));
        if(Number(v.tambah) === 0){
          txt += ' <span class="tag" style="background:#fef3c7;color:#92400e;font-size:10.5px">'
            + _esc(_t('td_varian_gratis_warn', 'Ini gratis? Lebih pas ditulis di Catatan Pesanan saja agar daftar tambahan tidak penuh.'))
            + '</span>';
        }
        if(Array.isArray(v.bahan_list) && v.bahan_list.length){
          var bInfo = v.bahan_list.map(function(b){
            return _esc(b.nama) + ' ' + _esc(String(b.qty)) + (b.satuan ? ' ' + _esc(_satuanLabel(b.satuan)) : '');
          }).join(', ');
          txt += ' <small class="text-success">[' + bInfo + ']</small>';
        }else{
          txt += ' <span class="tag" style="background:#fef3c7;color:#92400e;font-size:10.5px">'
            + _esc(_t('varian_belum_asal_bahan_warn', 'Belum ada asal bahan, stok dan modal belum dihitung'))
            + '</span>';
        }
        return txt;
      }).join(', ');
      return '<b>' + _esc(d.menu_nama) + '</b>: ' + vParts;
    }
    if(jenis === 'resep'){
      var rList = d.rincian || [];
      var rStr = rList.map(function(it){ return it.bahan_nama + ' ' + it.qty + ' ' + _satuanLabel(it.satuan); }).join(', ');
      var convItems = rList.filter(function(it){
        return it.satuan && it.satuan_db && it.satuan !== it.satuan_db;
      });
      var convNotes = [];
      convItems.forEach(function(it){
        var hasil = _konversiQty(it.qty, it.satuan, it.satuan_db);
        if(hasil !== null && Number.isFinite(hasil)){
          var hasilFmt = (typeof formatAngkaStok === 'function')
            ? formatAngkaStok(hasil)
            : String(Object.is(_roundQty(hasil), -0) ? 0 : _roundQty(hasil));
          var txt = _t('td_resep_dikonversi', 'otomatis dihitung = {hasil} {satuanBahan}', {
            hasil: hasilFmt,
            satuanBahan: _satuanLabel(it.satuan_db),
          });
          convNotes.push(convItems.length > 1 ? (it.bahan_nama + ': ' + txt) : txt);
        }
      });
      var noteHtml = convNotes.length
        ? '<br><small class="muted">' + convNotes.map(function(n){ return _esc(n); }).join('<br>') + '</small>'
        : '';
      return '<b>' + _esc(d.menu_nama) + '</b>: ' + _esc(rStr) + noteHtml;
    }
    return '';
  }

  function _renderPreview(){
    var wrap = document.getElementById('tdPreviewWrap');
    var sumEl = document.getElementById('tdSummaryBar');
    var optsEl = document.getElementById('tdPreviewOptions');
    var btnSave = document.getElementById('tdBtnSimpanSemua');
    var largeWarn = document.getElementById('tdLargeBatchWarn');
    if(!wrap || !sumEl) return;

    function _syncLargeBatchWarn(count){
      if(!largeWarn) return;
      var mainEl = document.getElementById('tdLargeBatchWarnMain');
      var subEl = document.getElementById('tdLargeBatchWarnSub');
      if(mainEl) mainEl.textContent = _t('td_warn_jangan_tutup', 'Jangan tutup layar sampai selesai.');
      if(subEl) subEl.textContent = _t('td_warn_aman_terputus', 'Jika layar tertutup di tengah jalan, yang sudah tersimpan tetap aman.');
      if(count > 50) largeWarn.classList.remove('hidden');
      else largeWarn.classList.add('hidden');
    }

    if(!_state.previewed){
      sumEl.textContent = _t('td_ringkasan_kosong', 'Tempel teks terlebih dahulu lalu tekan Pratinjau.');
      sumEl.className = 'muted';
      wrap.innerHTML = '';
      if(optsEl) optsEl.innerHTML = '';
      _syncLargeBatchWarn(0);
      if(btnSave){
        btnSave.textContent = _t('td_btn_simpan_semua', 'Simpan Semua');
        btnSave.disabled = true;
      }
      return;
    }

    var rows = _state.rows;
    var okCount = 0;
    var errCount = 0;
    var hasDupMenu = false;
    var hasConvertResep = false;
    rows.forEach(function(r){
      if(r.ok && !(r.needConvert && !r.convertChecked)) okCount++;
      else errCount++;
      if(_state.jenis === 'menu' && r.existing) hasDupMenu = true;
      if(_state.jenis === 'resep' && r.needConvert) hasConvertResep = true;
    });

    sumEl.textContent = _t('td_ringkasan_tpl', 'Total {total} baris • {ok} siap • {err} perlu perbaikan', {
      total: rows.length,
      ok: okCount,
      err: errCount,
    });
    sumEl.className = errCount > 0 ? 'text-danger' : 'text-success';
    _syncLargeBatchWarn(rows.length);

    if(optsEl){
      var optHtml = '';
      if(hasDupMenu){
        optHtml += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0">'
          + '<small class="muted" style="font-weight:700">' + _esc(_t('td_dup_bulk_lbl', 'Jika ada menu kembar:')) + '</small>'
          + '<button type="button" class="' + (_state.dupMode === 'update' ? 'btn-primary' : 'btn-ghost') + '" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="setDupModeTempelDaftar(\'update\')">' + _esc(_t('td_dup_update', 'Perbarui harga menu lama')) + '</button>'
          + '<button type="button" class="' + (_state.dupMode === 'skip' ? 'btn-primary' : 'btn-ghost') + '" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="setDupModeTempelDaftar(\'skip\')">' + _esc(_t('td_dup_skip', 'Lewati menu kembar')) + '</button>'
          + '</div>';
      }
      if(hasConvertResep){
        optHtml += '<label style="display:flex;align-items:center;gap:8px;margin:6px 0;cursor:pointer;font-size:12.5px">'
          + '<input type="checkbox" style="width:auto;min-height:auto" ' + (_state.autoTukarResep ? 'checked' : '') + ' onchange="toggleAutoTukarResepTempel(this.checked)">'
          + '<span>' + _esc(_t('td_resep_auto_tukar', 'Ubah menu ke "Hitung bahan (resep)" sekalian')) + '</span>'
          + '</label>';
      }
      optsEl.innerHTML = optHtml;
    }

    if(!rows.length){
      wrap.innerHTML = '';
      if(btnSave){
        btnSave.textContent = _t('td_btn_simpan_semua', 'Simpan Semua');
        btnSave.disabled = true;
      }
      return;
    }

    var PREVIEW_COMPACT_LIMIT = 30;
    var entries = rows.map(function(r, idx){ return { r: r, idx: idx }; });
    var isCompact = rows.length > PREVIEW_COMPACT_LIMIT && !_state.showAllPreview;
    var hiddenCount = 0;
    if(isCompact){
      entries.sort(function(a, b){
        var aErr = (!a.r.ok || (a.r.needConvert && !a.r.convertChecked)) ? 0 : 1;
        var bErr = (!b.r.ok || (b.r.needConvert && !b.r.convertChecked)) ? 0 : 1;
        if(aErr !== bErr) return aErr - bErr;
        return a.idx - b.idx;
      });
      hiddenCount = entries.length - PREVIEW_COMPACT_LIMIT;
      entries = entries.slice(0, PREVIEW_COMPACT_LIMIT);
    }

    var trHtml = entries.map(function(entry){
      var r = entry.r;
      var idx = entry.idx;
      var isErr = !r.ok || (r.needConvert && !r.convertChecked);
      var isDupBahan = isErr && _state.jenis === 'bahan' && r.error === _t('td_err_bahan_sudah_ada', 'Nama bahan sudah ada');
      var isDupKat = isErr && _state.jenis === 'kategori' && r.error === _t('td_err_kategori_kembar', 'Kategori sudah ada');
      var isDupMeja = isErr && _state.jenis === 'meja' && r.error === _t('td_err_meja_sudah_ada', 'Nama meja sudah ada');
      var bg = isErr ? 'rgba(239,68,68,.09)' : (r.status === 'dup' || r.status === 'konversi' || r.status === 'convert' ? 'rgba(245,158,11,.10)' : 'transparent');
      var badge = '';
      var aksiHtml = '-';
      if(isErr){
        badge = '<span class="tag" style="background:#fee2e2;color:#b91c1c">' + _esc(_t('td_status_error', 'Perlu perbaikan')) + '</span>';
        if((_state.jenis === 'resep' || _state.jenis === 'varian') && Array.isArray(r.missingBahan) && r.missingBahan.length){
          aksiHtml = '<div style="display:flex;flex-direction:column;gap:4px">'
            + r.missingBahan.map(function(mb, mIdx){
              return '<button type="button" class="btn-primary" style="min-height:28px;padding:3px 9px;font-size:11.5px;white-space:nowrap" onclick="buatBahanDariResepTempel(' + idx + ',' + mIdx + ',this)">'
                + _esc(_t('td_btn_buat_bahan_tpl', 'Buat Bahan {nama}', { nama: mb.nama }))
                + '</button>';
            }).join('')
            + '</div>';
        }else if(_state.jenis === 'harga_modal' && r.error === _t('td_err_bahan_tidak_ada', 'Bahan tidak ditemukan di daftar bahan')){
          aksiHtml = '<button type="button" class="btn-primary" style="min-height:28px;padding:3px 9px;font-size:11.5px;white-space:nowrap" onclick="buatBahanDariHargaModalTempel(' + idx + ')">'
            + _esc(_t('td_buat_bahan_cepat', 'Buat Bahan'))
            + '</button>';
        }else if(isDupBahan){
          aksiHtml = '<div style="display:flex;flex-direction:column;gap:4px">'
            + '<button type="button" class="btn-ghost" style="min-height:28px;padding:3px 9px;font-size:11.5px;white-space:nowrap" onclick="pakaiItemSudahAdaTempel(' + idx + ')">'
            + _esc(_t('td_btn_pakai_ada', 'Pakai yang ada'))
            + '</button>'
            + '<button type="button" class="btn-primary" style="min-height:28px;padding:3px 9px;font-size:11.5px;white-space:nowrap" onclick="ubahHargaBahanSudahAdaTempel(' + idx + ')">'
            + _esc(_t('td_btn_ubah_harga', 'Ubah harganya'))
            + '</button>'
            + '</div>';
        }else if(isDupKat || isDupMeja){
          aksiHtml = '<button type="button" class="btn-ghost" style="min-height:28px;padding:3px 9px;font-size:11.5px;white-space:nowrap" onclick="pakaiItemSudahAdaTempel(' + idx + ')">'
            + _esc(_t('td_btn_pakai_ada', 'Pakai yang ada'))
            + '</button>';
        }
      }else if(_state.jenis === 'menu' && r.existing){
        badge = '<span class="tag" style="background:#fef3c7;color:#92400e">' + _esc(r.action === 'skip' ? _t('td_status_skip', 'Lewati') : _t('td_status_update', 'Perbarui harga')) + '</span>';
        aksiHtml = '<select style="min-height:30px;padding:2px 6px;font-size:12px" onchange="ubahAksiDupMenuTempel(' + idx + ', this.value)">'
          + '<option value="update"' + (r.action === 'update' ? ' selected' : '') + '>' + _esc(_t('td_status_update', 'Perbarui harga')) + '</option>'
          + '<option value="skip"' + (r.action === 'skip' ? ' selected' : '') + '>' + _esc(_t('td_status_skip', 'Lewati')) + '</option>'
          + '</select>';
      }else if(_state.jenis === 'resep' && r.needConvert){
        badge = '<span class="tag" style="background:#fef3c7;color:#92400e">' + _esc(_t('td_status_convert', 'Ubah ke resep')) + '</span>';
        aksiHtml = '<input type="checkbox" style="width:auto;min-height:auto" ' + (r.convertChecked ? 'checked' : '') + ' onchange="toggleRowConvertResepTempel(' + idx + ', this.checked)">';
      }else if(r.status === 'konversi'){
        badge = '<span class="tag" style="background:#dbeafe;color:#1d4ed8">' + _esc(_t('td_status_konversi', 'Dikonversi')) + '</span>';
      }else{
        badge = '<span class="tag siap" style="font-size:11px">' + _esc(_t('td_status_ok', 'Siap')) + '</span>';
      }
      var hasil = isErr && r.needConvert && !r.convertChecked
        ? '<span class="text-danger">' + _esc(_t('td_err_menu_bukan_resep', 'Menu belum pakai resep. Centang ubah ke resep dulu.')) + '</span>'
        : _formatHasilRow(_state.jenis, r);
      if(isErr && _state.jenis === 'harga_modal' && r.error === _t('td_err_bahan_tidak_ada', 'Bahan tidak ditemukan di daftar bahan')){
        var mNamaH = String((_splitFlexible(_normalisasiBarisTempel(r.raw, 'harga_modal'))[0] || '')).trim();
        if(mNamaH){
          hasil += '<br><small class="muted">' + _esc(_t('td_harga_bahan_belum_ada_tpl', 'Bahan {nama} belum ada. Buat Bahan dulu?', { nama: mNamaH })) + '</small>';
        }
      }else if(isDupBahan || isDupKat || isDupMeja){
        var dupNama = String((_splitFlexible(_normalisasiBarisTempel(r.raw, _state.jenis))[0] || r.raw || '')).replace(/^[-•*]\s*/, '').trim();
        if(dupNama){
          hasil = '<span class="text-danger">' + _esc(_t('td_dup_sudah_ada_tpl', '{nama} sudah ada. Mau pakai yang ini saja?', { nama: dupNama })) + '</span>';
        }
      }

      return '<tr style="background:' + bg + ';border-bottom:1px solid var(--line-soft)">'
        + '<td style="padding:6px;font-size:12px;vertical-align:top">' + r.no + '</td>'
        + '<td style="padding:6px;font-size:12px;vertical-align:top;word-break:break-word">' + hasil + '</td>'
        + '<td style="padding:6px;font-size:12px;vertical-align:top">' + badge + '</td>'
        + '<td style="padding:6px;font-size:12px;vertical-align:top">' + aksiHtml + '</td>'
        + '</tr>';
    }).join('');

    var moreHtml = '';
    if(isCompact && hiddenCount > 0){
      moreHtml = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-top:1px solid var(--line-soft);background:var(--surface-subtle,#f8fafc)">'
        + '<small class="muted" style="font-weight:700">' + _esc(_t('td_preview_more_tpl', 'dan {n} baris lagi', { n: hiddenCount })) + '</small>'
        + '<button type="button" class="btn-ghost" id="tdBtnLihatSemua" style="min-height:28px;padding:3px 10px;font-size:12px" onclick="tampilkanSemuaPratinjauTempel()">'
        + _esc(_t('td_btn_lihat_semua', 'Lihat semua'))
        + '</button></div>';
    }

    wrap.innerHTML = '<div style="overflow-x:auto;border:1px solid var(--line-soft);border-radius:10px">'
      + '<table style="width:100%;border-collapse:collapse;text-align:left">'
      + '<thead><tr style="border-bottom:1px solid var(--line-soft);background:var(--surface-subtle,#f8fafc)">'
      + '<th style="padding:6px;font-size:11.5px">' + _esc(_t('td_col_no', '#')) + '</th>'
      + '<th style="padding:6px;font-size:11.5px">' + _esc(_t('td_col_hasil', 'Hasil Baca')) + '</th>'
      + '<th style="padding:6px;font-size:11.5px">' + _esc(_t('td_col_status', 'Status')) + '</th>'
      + '<th style="padding:6px;font-size:11.5px">' + _esc(_t('td_col_aksi', 'Aksi')) + '</th>'
      + '</tr></thead><tbody>' + trHtml + '</tbody></table>' + moreHtml + '</div>';

    if(btnSave){
      if(okCount === 0){
        btnSave.textContent = _t('td_btn_simpan_semua', 'Simpan Semua');
        btnSave.disabled = true;
        if(errCount > 0){
          var msgEl = document.getElementById('tdStatusMsg');
          if(msgEl && !msgEl.textContent){
            msgEl.textContent = _t('td_err_ada_merah', 'Masih ada baris merah yang perlu diperbaiki atau dihapus dari teks sebelum menyimpan.');
            msgEl.className = 'muted text-danger';
          }
        }
      }else if(errCount > 0){
        btnSave.textContent = _t('td_btn_simpan_hijau_tpl', 'Simpan yang Hijau Saja ({n})', { n: okCount });
        btnSave.disabled = false;
      }else{
        btnSave.textContent = _t('td_btn_simpan_semua', 'Simpan Semua');
        btnSave.disabled = false;
      }
    }
  }

  function tampilkanSemuaPratinjauTempel(){
    _state.showAllPreview = true;
    _renderPreview();
  }

  function pakaiItemSudahAdaTempel(idx){
    if(!_state.rows || !_state.rows[idx]) return;
    _state.rows.splice(idx, 1);
    var ta = document.getElementById('tdInputArea');
    var remainingText = _state.rows.map(function(r){ return r.raw; }).join('\n');
    if(ta) ta.value = remainingText;
    if(_state.drafts) _state.drafts[_state.jenis] = remainingText;
    updateLineCountTempelDaftar();
    _renderPreview();
  }

  async function ubahHargaBahanSudahAdaTempel(idx){
    var row = _state.rows && _state.rows[idx];
    if(!row) return;
    var parts = _splitFlexible(_normalisasiBarisTempel(row.raw, 'bahan'));
    var nama = String(parts[0] || '').trim();
    var sat = String(parts[2] || '').trim();
    _state.rows.splice(idx, 1);
    var ta = document.getElementById('tdInputArea');
    var curLeft = _state.rows.map(function(r){ return r.raw; }).join('\n');
    if(ta) ta.value = curLeft;
    if(_state.drafts) _state.drafts.bahan = curLeft;
    var curHargaDraft = (_state.drafts && _state.drafts.harga_modal) || '';
    var newLine = sat ? (nama + ' - - ' + sat) : (nama + ' - ');
    var existingLines = _splitLines(curHargaDraft);
    var merged = existingLines.concat([newLine]).join('\n');
    if(_state.drafts) _state.drafts.harga_modal = merged;
    if(_state.previewedByTab) _state.previewedByTab.harga_modal = false;
    await pilihJenisTempelDaftar('harga_modal');
    if(ta && typeof ta.focus === 'function'){
      try{ ta.focus(); }catch(_){}
    }
  }

  async function _ensureStokDataReady(){
    if(typeof window.ensureBosStokLoaded === 'function'){
      try{ await window.ensureBosStokLoaded(); }catch(_){}
    }
    var kode = _kode();
    if(kode && typeof apiPost === 'function'){
      try{
        var res = await apiPost('/api/bahan/list', { kode_warung: kode });
        if(res && Array.isArray(res.rows) && typeof stokBahanRows !== 'undefined'){
          stokBahanRows = res.rows;
        }
      }catch(_){}
    }
  }

  function _parseCurrentJenis(text){
    if(_state.jenis === 'menu') return parseListMenu(text);
    if(_state.jenis === 'bahan') return parseListBahan(text);
    if(_state.jenis === 'kategori') return parseListKategori(text);
    if(_state.jenis === 'harga_modal') return parseListHargaModal(text);
    if(_state.jenis === 'meja') return parseListMeja(text);
    if(_state.jenis === 'varian') return parseListVarian(text);
    if(_state.jenis === 'resep') return parseListResep(text);
    return [];
  }

  async function bukaModalTempelDaftar(jenis){
    var modal = document.getElementById('modalTempelDaftarBos');
    if(!modal) return;
    _bindPasteAutoFormat();
    var nextJenis = MAIN_TYPES.indexOf(jenis) >= 0 ? jenis : 'menu';
    var ta = document.getElementById('tdInputArea');
    if(ta && _state.drafts && _state.jenis && modal.classList.contains('open')){
      _state.drafts[_state.jenis] = ta.value;
    }
    _state.jenis = nextJenis;
    if(ta) ta.value = (_state.drafts && _state.drafts[nextJenis]) || '';
    _state.rows = [];
    _state.previewed = false;
    _treeState.pendingAction = null;
    if(!modal.classList.contains('open')){
      _treeState.hpMode = 'input';
      _treeState.hpStep = (nextJenis === 'bahan') ? 'bahan' : ((nextJenis === 'meja') ? 'meja' : 'auto');
    }
    _syncHpModeUI();
    _syncUnsavedGuardUI();
    var msg = document.getElementById('tdStatusMsg');
    if(msg){ msg.textContent = ''; msg.className = 'muted'; }
    _renderTabs();
    _renderMetaText();
    _syncTreeContextInfo();
    await _ensureStokDataReady();
    await _syncKatPerDapurFromServer();
    await _ensureMainDapurIfEmpty(true);
    _syncMenuTargetControls();
    _renderTree();
    if(_state.previewedByTab && _state.previewedByTab[nextJenis] && ta && ta.value.trim()){
      _state.rows = _parseCurrentJenis(ta.value);
      _state.previewed = true;
    }
    _renderPreview();
    modal.classList.add('open');
    if(!_isHpViewport()){
      _loadVisibleTreeRecipes(false);
    }
  }

  function tutupModalTempelDaftar(){
    var ta = document.getElementById('tdInputArea');
    if(ta && _state.drafts && _state.jenis){
      _state.drafts[_state.jenis] = ta.value;
    }
    var modal = document.getElementById('modalTempelDaftarBos');
    if(modal) modal.classList.remove('open');
  }

  async function pilihJenisTempelDaftar(jenis){
    if(MAIN_TYPES.indexOf(jenis) < 0) return;
    var ta = document.getElementById('tdInputArea');
    if(ta && _state.drafts && _state.jenis){
      _state.drafts[_state.jenis] = ta.value;
    }
    _state.jenis = jenis;
    if(ta) ta.value = (_state.drafts && _state.drafts[jenis]) || '';
    _state.rows = [];
    _state.previewed = false;
    _state.showAllPreview = false;
    if(jenis === 'bahan'){
      _treeState.hpStep = 'bahan';
    }else if(jenis === 'meja'){
      _treeState.hpStep = 'meja';
    }else if(_treeState.hpStep === 'bahan' || _treeState.hpStep === 'meja'){
      _treeState.hpStep = 'auto';
    }
    var msg = document.getElementById('tdStatusMsg');
    if(msg){ msg.textContent = ''; msg.className = 'muted'; }
    _renderTabs();
    _renderMetaText();
    _syncTreeContextInfo();
    _syncMenuTargetControls();
    if(jenis === 'bahan' || jenis === 'harga_modal' || jenis === 'resep' || jenis === 'varian'){
      await _ensureStokDataReady();
    }
    _renderTree();
    if(_state.previewedByTab && _state.previewedByTab[jenis] && ta && ta.value.trim()){
      _state.rows = _parseCurrentJenis(ta.value);
      _state.previewed = true;
    }
    _renderPreview();
  }

  function salinContohTempelDaftar(jenisOverride){
    var j = jenisOverride || _state.jenis;
    var ex = _getContohByJenis(j);
    _copyText(ex, 'td_copied_ok');
  }

  function pakaiContohTempelDaftar(){
    var ta = document.getElementById('tdInputArea');
    var ex = _getContohByJenis(_state.jenis);
    if(ta) ta.value = ex;
    if(_state.drafts) _state.drafts[_state.jenis] = ex;
    updateLineCountTempelDaftar();
    pratinjauTempelDaftar();
  }

  function bersihkanTempelDaftar(){
    var ta = document.getElementById('tdInputArea');
    if(ta) ta.value = '';
    if(_state.drafts) _state.drafts[_state.jenis] = '';
    if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = false;
    _state.rows = [];
    _state.previewed = false;
    _state.showAllPreview = false;
    _treeState.contextInfo = null;
    _treeState.pendingAction = null;
    _syncTreeContextInfo();
    _syncUnsavedGuardUI();
    var msg = document.getElementById('tdStatusMsg');
    if(msg){ msg.textContent = ''; msg.className = 'muted'; }
    updateLineCountTempelDaftar();
    _renderPreview();
  }

  function setDupModeTempelDaftar(mode){
    _state.dupMode = mode === 'skip' ? 'skip' : 'update';
    _state.rows.forEach(function(r){
      if(r.existing) r.action = _state.dupMode;
    });
    _renderPreview();
  }

  function ubahAksiDupMenuTempel(idx, val){
    if(_state.rows[idx] && _state.rows[idx].existing){
      _state.rows[idx].action = val === 'skip' ? 'skip' : 'update';
      _renderPreview();
    }
  }

  function toggleAutoTukarResepTempel(checked){
    _state.autoTukarResep = Boolean(checked);
    _state.rows.forEach(function(r){
      if(r.needConvert) r.convertChecked = _state.autoTukarResep;
    });
    _renderPreview();
  }

  function toggleRowConvertResepTempel(idx, checked){
    if(_state.rows[idx] && _state.rows[idx].needConvert){
      _state.rows[idx].convertChecked = Boolean(checked);
      _renderPreview();
    }
  }

  async function pratinjauTempelDaftar(){
    var ta = document.getElementById('tdInputArea');
    var msg = document.getElementById('tdStatusMsg');
    if(msg){ msg.textContent = ''; msg.className = 'muted'; }
    var text = ta ? ta.value : '';
    if(!String(text || '').trim()){
      if(msg){ msg.textContent = _t('td_err_kosong', 'Kotak tempel masih kosong.'); msg.className = 'muted text-danger'; }
      _state.rows = [];
      _state.previewed = false;
      _renderPreview();
      return;
    }
    var cleaned = _formatTeksPasteTempel(text, _state.jenis || 'menu');
    if(ta && cleaned !== text) ta.value = cleaned;
    text = cleaned;
    if(_state.drafts) _state.drafts[_state.jenis] = text;
    updateLineCountTempelDaftar();
    if(_state.jenis === 'bahan' || _state.jenis === 'harga_modal' || _state.jenis === 'resep' || _state.jenis === 'varian'){
      await _ensureStokDataReady();
    }
    _state.rows = _parseCurrentJenis(text);
    _state.previewed = true;
    _state.showAllPreview = false;
    if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = true;
    _renderPreview();
  }

  async function buatBahanDariResepTempel(rowIdx, missingIdx, btnEl){
    var row = _state.rows[rowIdx];
    if(!row || !Array.isArray(row.missingBahan) || !row.missingBahan[missingIdx]) return;
    var item = row.missingBahan[missingIdx];
    var kode = _kode();
    var msg = document.getElementById('tdStatusMsg');
    if(btnEl) btnEl.disabled = true;
    try{
      var res = await apiPost('/api/bahan/buat', {
        kode_warung: kode,
        nama: item.nama,
        satuan: item.satuan || 'pcs',
        stok_awal: '',
      });
      if(res && res.row && typeof stokBahanRows !== 'undefined' && Array.isArray(stokBahanRows)){
        var normNew = _normName(res.row.nama);
        var exists = stokBahanRows.some(function(b){ return b.id === res.row.id || _normName(b.nama) === normNew; });
        if(!exists) stokBahanRows.push(res.row);
      }else{
        await _ensureStokDataReady();
      }
      var ta = document.getElementById('tdInputArea');
      if(ta && ta.value.trim()){
        if(_state.drafts) _state.drafts[_state.jenis] = ta.value;
        _state.rows = _parseCurrentJenis(ta.value);
        _state.previewed = true;
        if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = true;
      }
      updateLineCountTempelDaftar();
      _renderPreview();
      var okTxt = _t('td_buat_bahan_ok', 'Bahan "{nama}" berhasil ditambahkan (belum dihitung, harga beli bisa diisi nanti).', { nama: item.nama });
      if(msg){ msg.textContent = okTxt; msg.className = 'muted text-success'; }
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('success', okTxt);
      if(typeof window.renderDaftarBahan === 'function'){
        try{ window.renderDaftarBahan(); }catch(_){}
      }
    }catch(e){
      if(e && e.status === 409){
        await _ensureStokDataReady();
        var taDup = document.getElementById('tdInputArea');
        if(taDup && taDup.value.trim()){
          _state.rows = _parseCurrentJenis(taDup.value);
          _state.previewed = true;
        }
        updateLineCountTempelDaftar();
        _renderPreview();
        return;
      }
      var errTxt = (e && e.data && e.data.error) || (e && e.message) || _t('gagal', 'Gagal');
      if(msg){ msg.textContent = errTxt; msg.className = 'muted text-danger'; }
      if(typeof tampilFeedbackBos === 'function') tampilFeedbackBos('error', errTxt);
      if(btnEl) btnEl.disabled = false;
    }
  }

  async function buatBahanDariHargaModalTempel(rowIdx){
    if(_state.jenis !== 'harga_modal') return;
    var errNotFound = _t('td_err_bahan_tidak_ada', 'Bahan tidak ditemukan di daftar bahan');
    var missingNames = [];
    var seenNames = {};
    var addName = function(rawLine){
      var nm = String((_splitFlexible(_normalisasiBarisTempel(rawLine, 'harga_modal'))[0] || '')).trim().slice(0, 120);
      var key = _normName(nm);
      if(!nm || !key || seenNames[key]) return;
      seenNames[key] = true;
      missingNames.push(nm);
    };
    var clickedRow = _state.rows[rowIdx];
    if(clickedRow && !clickedRow.ok && clickedRow.error === errNotFound){
      addName(clickedRow.raw);
    }
    _state.rows.forEach(function(r){
      if(r && !r.ok && r.error === errNotFound) addName(r.raw);
    });
    if(!missingNames.length) return;

    var curDraft = String((_state.drafts && _state.drafts.bahan) || '');
    var existingLines = _splitLines(curDraft);
    var existingKeys = {};
    existingLines.forEach(function(line){
      var k = _normName((_splitFlexible(_normalisasiBarisTempel(line, 'bahan'))[0] || '').trim());
      if(k) existingKeys[k] = true;
    });
    var toAdd = missingNames
      .filter(function(nm){ return !existingKeys[_normName(nm)]; })
      .map(function(nm){ return nm + ' - '; });
    var merged = existingLines.concat(toAdd).join('\n');
    if(_state.drafts) _state.drafts.bahan = merged;
    if(_state.previewedByTab) _state.previewedByTab.bahan = false;
    await pilihJenisTempelDaftar('bahan');
    var ta = document.getElementById('tdInputArea');
    if(ta && typeof ta.focus === 'function'){
      try{ ta.focus(); }catch(_){}
    }
  }

  async function simpanSemuaTempelDaftar(){
    if(_state.busy) return;
    var msg = document.getElementById('tdStatusMsg');
    var btn = document.getElementById('tdBtnSimpanSemua');
    if(!_state.previewed || !_state.rows.length){
      if(msg){ msg.textContent = _t('td_err_tidak_ada_siap', 'Belum ada baris yang siap disimpan.'); msg.className = 'muted text-danger'; }
      return;
    }
    var readyRows = [];
    var redRows = [];
    _state.rows.forEach(function(r){
      if(r.ok && !(r.needConvert && !r.convertChecked)) readyRows.push(r);
      else redRows.push(r);
    });
    if(!readyRows.length){
      if(msg){ msg.textContent = _t('td_err_ada_merah', 'Masih ada baris merah yang perlu diperbaiki atau dihapus dari teks sebelum menyimpan.'); msg.className = 'muted text-danger'; }
      return;
    }

    var kode = _kode();
    var jatah = _getJatah();

    // Cek kuota sebelum menyimpan (hanya hitung baris hijau yang akan disimpan)
    if(_state.jenis === 'menu'){
      var createCount = readyRows.filter(function(r){ return r.action === 'create'; }).length;
      var maxMenu = Number(jatah.maxMenu) || 0;
      var usedMenu = _getMenus().length;
      if(maxMenu > 0 && maxMenu < 999999 && (usedMenu + createCount > maxMenu)){
        if(msg){
          msg.textContent = _t('td_err_kuota_menu', 'Melebihi kuota menu. Terpakai {used}/{max}, mau tambah {add}. Data tidak disimpan sebagian.', {
            used: usedMenu, max: maxMenu, add: createCount,
          });
          msg.className = 'muted text-danger';
        }
        return;
      }
    }
    if(_state.jenis === 'meja'){
      var maxMeja = Number(jatah.maxMeja) || 0;
      var usedMeja = _getMejas().length;
      var addMeja = readyRows.length;
      if(maxMeja > 0 && maxMeja < 999999 && (usedMeja + addMeja > maxMeja)){
        if(msg){
          msg.textContent = _t('td_err_kuota_meja', 'Melebihi kuota meja. Terpakai {used}/{max}, mau tambah {add}. Data tidak disimpan sebagian.', {
            used: usedMeja, max: maxMeja, add: addMeja,
          });
          msg.className = 'muted text-danger';
        }
        return;
      }
    }

    _state.busy = true;
    if(btn) btn.disabled = true;
    if(typeof setBtnBusy === 'function' && btn) setBtnBusy(btn, true);

    var ok = 0;
    var skip = 0;
    var fail = 0;
    var lastErr = '';
    var failedRows = [];
    var totalRows = readyRows.length;
    function setProgress(done){
      var txt = _t('td_saving_progress_tpl', 'Menyimpan {n}/{total}...', { n: done, total: totalRows });
      if(msg){ msg.textContent = txt; msg.className = 'muted'; }
      if(btn) btn.textContent = txt;
    }

    try{
      setProgress(0);
      if(_state.jenis === 'menu'){
        await _ensureMainDapurIfEmpty(false);
        var dapursNow = _getDapurs();
        var targetDid = String(_treeState.targetDapurId || (dapursNow[0] && dapursNow[0].id) || '').trim();
        var targetKat = String(_treeState.targetKategori || '').trim() || 'Makanan';
        var katMapMenu = _getKatPerDapurMap();
        if(targetDid){
          var curDList = Array.isArray(katMapMenu[targetDid]) ? katMapMenu[targetDid].slice() : [];
          if(!curDList.some(function(k){ return _normName(k) === _normName(targetKat); })){
            curDList.push(targetKat);
            katMapMenu[targetDid] = curDList;
            _saveKatPerDapurMap(katMapMenu).catch(function(){});
          }
        }
        for(var i = 0; i < readyRows.length; i++){
          var rm = readyRows[i];
          setProgress(i + 1);
          if(rm.action === 'skip'){ skip++; continue; }
          try{
            if(rm.action === 'update' && rm.existing){
              await apiPost('/api/menu/update', {
                kode_warung: kode,
                id: rm.existing.id,
                data: {
                  harga: _roundPrice(rm.data.harga),
                  dapur_id: targetDid,
                  kategori: targetKat,
                },
              });
            }else{
              await apiPost('/api/menu/create', {
                kode_warung: kode,
                data: {
                  nama: rm.data.nama,
                  harga: _roundPrice(rm.data.harga),
                  modal: 0,
                  dapur_id: targetDid,
                  kategori: targetKat,
                  stok: 0,
                  diskon: 0,
                  cara_stok: 'tidak',
                },
              });
            }
            ok++;
          }catch(e){
            fail++;
            failedRows.push(rm);
            lastErr = (e && e.data && e.data.error) || (e && e.message) || '';
          }
        }
      }else if(_state.jenis === 'bahan'){
        for(var j = 0; j < readyRows.length; j++){
          var rb = readyRows[j];
          setProgress(j + 1);
          try{
            await apiPost('/api/bahan/buat', {
              kode_warung: kode,
              nama: rb.data.nama,
              satuan: rb.data.satuan,
              stok_awal: rb.data.stok_awal === null ? '' : rb.data.stok_awal,
            });
            ok++;
          }catch(e){
            fail++;
            failedRows.push(rb);
            lastErr = (e && e.data && e.data.error) || (e && e.message) || '';
          }
        }
      }else if(_state.jenis === 'kategori'){
        await _ensureMainDapurIfEmpty(false);
        var dapursKat = _getDapurs();
        var katTargetDid = String(_treeState.targetDapurId || (dapursKat[0] && dapursKat[0].id) || '').trim();
        var katPerDapur = _getKatPerDapurMap();
        var listInDapur = (katTargetDid && Array.isArray(katPerDapur[katTargetDid])) ? katPerDapur[katTargetDid].slice() : [];
        var curKat = (typeof window.getMenuKategoriListBos === 'function') ? window.getMenuKategoriListBos().slice() : ['Makanan','Minuman','Snack','Dessert','Lainnya'];
        readyRows.forEach(function(rk){
          var kNama = String(rk.data.nama || '').trim();
          if(!kNama) return;
          if(katTargetDid && !listInDapur.some(function(x){ return _normName(x) === _normName(kNama); })){
            listInDapur.push(kNama);
          }
          if(!curKat.some(function(x){ return _normName(x) === _normName(kNama); })){
            curKat.push(kNama);
          }
          ok++;
        });
        if(katTargetDid){
          katPerDapur[katTargetDid] = listInDapur;
          await _saveKatPerDapurMap(katPerDapur);
        }
        if(typeof window.simpanSettingServer === 'function'){
          await window.simpanSettingServer('menu_kategori', curKat, kode);
        }else{
          await apiPost('/api/setting/set', { kode_warung: kode, keyPrefix: 'menu_kategori', data: curKat });
        }
        try{ localStorage.setItem('km_menu_kategori_' + kode, JSON.stringify(curKat)); }catch(_){}
        if(typeof window.renderDatalistKategoriMenu === 'function'){
          window.renderDatalistKategoriMenu(curKat);
        }
        _syncMenuTargetControls();
      }else if(_state.jenis === 'harga_modal'){
        for(var h = 0; h < readyRows.length; h++){
          var rh = readyRows[h];
          setProgress(h + 1);
          try{
            await apiPost('/api/bahan/harga', {
              kode_warung: kode,
              bahan_id: rh.data.bahan_id,
              harga_beli: rh.data.harga_beli,
            });
            ok++;
          }catch(e){
            fail++;
            failedRows.push(rh);
            lastErr = (e && e.data && e.data.error) || (e && e.message) || '';
          }
        }
      }else if(_state.jenis === 'meja'){
        for(var t = 0; t < readyRows.length; t++){
          var rt = readyRows[t];
          setProgress(t + 1);
          try{
            await apiPost('/api/meja/create', {
              kode_warung: kode,
              data: { nama: rt.data.nama },
            });
            ok++;
          }catch(e){
            fail++;
            failedRows.push(rt);
            lastErr = (e && e.data && e.data.error) || (e && e.message) || '';
          }
        }
      }else if(_state.jenis === 'varian'){
        var vMap = (typeof window.getMenuVarianMap === 'function') ? Object.assign({}, window.getMenuVarianMap(kode)) : {};
        readyRows.forEach(function(rv){
          var mid = rv.data.menu_id;
          var cur = Array.isArray(vMap[mid]) ? vMap[mid].slice() : [];
          rv.data.varians.forEach(function(nv){
            var saveObj = { nama: nv.nama, tambah: nv.tambah };
            if(nv.asal_tipe === 'tambah_bahan' || nv.asal_tipe === 'naik_porsi'){
              saveObj.asal_tipe = nv.asal_tipe;
            }
            if(Array.isArray(nv.bahan_list) && nv.bahan_list.length){
              saveObj.bahan_list = nv.bahan_list.map(function(b){
                var bClean = { nama: b.nama, qty: b.qty, satuan: b.satuan || '' };
                if(b.bahan_id) bClean.bahan_id = b.bahan_id;
                return bClean;
              });
            }
            var idxExist = cur.findIndex(function(x){ return _normName(x && x.nama) === _normName(nv.nama); });
            if(idxExist >= 0){
              cur[idxExist] = Object.assign({}, cur[idxExist], saveObj);
            }else{
              var vid = (typeof window.makeVarianId === 'function') ? window.makeVarianId() : ('v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
              cur.push(Object.assign({ id: vid }, saveObj));
            }
          });
          vMap[mid] = cur;
          ok++;
        });
        if(typeof window.simpanMenuVarianKeServer === 'function'){
          await window.simpanMenuVarianKeServer(vMap, kode);
        }else{
          await apiPost('/api/setting/set', { kode_warung: kode, keyPrefix: 'menu_opsi', data: vMap });
        }
      }else if(_state.jenis === 'resep'){
        for(var p = 0; p < readyRows.length; p++){
          var rr = readyRows[p];
          setProgress(p + 1);
          var payloadRincian = rr.data.rincian.map(function(it){
            return { bahan_id: it.bahan_id, qty: it.qty, satuan: it.satuan };
          });
          try{
            if(rr.needConvert && rr.convertChecked){
              await apiPost('/api/menu/tukar-cara', {
                kode_warung: kode,
                menu_id: rr.data.menu_id,
                cara_stok_baru: 'resep',
                rincian: payloadRincian,
              });
            }else{
              await apiPost('/api/rincian/atur', {
                kode_warung: kode,
                menu_id: rr.data.menu_id,
                rincian: payloadRincian,
              });
            }
            ok++;
          }catch(e){
            fail++;
            failedRows.push(rr);
            lastErr = (e && e.data && e.data.error) || (e && e.message) || '';
          }
        }
      }

      // Segarkan data lokal Bos
      if(typeof loadAll === 'function'){
        try{ await loadAll(function(){ if(typeof renderRakit === 'function') renderRakit(); }); }catch(_){}
      }
      if((_state.jenis === 'bahan' || _state.jenis === 'harga_modal' || _state.jenis === 'resep') && typeof window.muatRuangStok === 'function'){
        try{ await window.muatRuangStok(); }catch(_){}
      }
      _renderTree();
      _loadVisibleTreeRecipes(true);

      var remainingRows = redRows.concat(failedRows).sort(function(a, b){ return (a.no || 0) - (b.no || 0); });
      var summaryText = '';
      if(fail === 0 && redRows.length > 0){
        summaryText = _t('td_simpan_hijau_ok', 'Berhasil menyimpan {ok} baris hijau. {sisa} baris merah masih tersisa di kotak untuk diperbaiki.', { ok: ok, sisa: redRows.length });
      }else if(skip > 0 || fail > 0){
        summaryText = _t('td_simpan_sebagian', 'Berhasil: {ok}, Dilewati: {skip}, Gagal: {fail}.', { ok: ok, skip: skip, fail: fail }) + (lastErr ? ' ' + lastErr : '');
      }else{
        summaryText = _t('td_simpan_ok', 'Berhasil menyimpan {n} data.', { n: ok });
      }
      if(msg){
        msg.textContent = summaryText;
        msg.className = 'muted ' + (fail > 0 ? 'text-danger' : 'text-success');
      }
      if(typeof tampilFeedbackBos === 'function'){
        tampilFeedbackBos(fail > 0 ? 'error' : 'success', summaryText);
      }

      var ta = document.getElementById('tdInputArea');
      if(remainingRows.length === 0){
        _state.rows = [];
        _state.previewed = false;
        if(_state.drafts) _state.drafts[_state.jenis] = '';
        if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = false;
        if(ta) ta.value = '';
      }else{
        var remainingText = remainingRows.map(function(r){ return r.raw; }).join('\n');
        if(ta) ta.value = remainingText;
        if(_state.drafts) _state.drafts[_state.jenis] = remainingText;
        _state.rows = remainingRows;
        _state.previewed = true;
        if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = true;
      }
      updateLineCountTempelDaftar();
    }finally{
      _state.busy = false;
      if(typeof setBtnBusy === 'function' && btn) setBtnBusy(btn, false);
      _renderPreview();
    }
  }

  // ========== 8. PANEL TEMPEL DI DALAM MODAL NOTA PEMBELIAN ==========

  function togglePanelTempelNota(){
    var panel = document.getElementById('pmbTempelPanel');
    if(!panel) return;
    _bindPasteAutoFormat();
    var isOpen = !panel.classList.contains('hidden');
    panel.classList.toggle('hidden', isOpen);
    if(!isOpen) _renderMetaNota();
  }

  function _renderMetaNota(){
    var lbl = document.getElementById('pmbTempelHint');
    if(lbl) lbl.textContent = _t('td_hint_pembelian', 'Tempel barang belanja di bawah. 1 baris = 1 barang.\nFormat: Nama Bahan - Jumlah Satuan - Total Harga. Periksa dulu sebelum simpan.');
    var ta = document.getElementById('pmbTempelInput');
    if(ta) ta.placeholder = _getContohByJenis('pembelian');
    var btnPr = document.getElementById('btnPmbTempelPratinjau');
    if(btnPr) btnPr.textContent = _t('td_btn_pratinjau', 'Pratinjau');
    var btnAp = document.getElementById('btnPmbTempelTerapkan');
    if(btnAp) btnAp.textContent = _t('td_btn_terapkan_nota', 'Isi Baris Nota');
    var chkNew = document.getElementById('chkPmbTempelAllowNew');
    if(chkNew) chkNew.checked = Boolean(_notaState.allowNew);
    var lblNew = document.getElementById('lblPmbTempelAllowNew');
    if(lblNew) lblNew.textContent = _t('td_btn_buat_bahan_baru_nota', 'Izinkan tambah bahan baru sekalian');
    var hintNew = document.getElementById('pmbTempelAllowNewHint');
    if(hintNew) hintNew.textContent = _t('td_hint_bahan_baru_nota', 'Bahan baru akan dibuat saat simpan nota.');
    updateLineCountNota();
  }

  function _renderPreviewNota(){
    var wrap = document.getElementById('pmbTempelPreview');
    var btnAp = document.getElementById('btnPmbTempelTerapkan');
    if(!wrap) return;
    var rows = _notaState.rows;
    if(!rows.length){
      wrap.innerHTML = '';
      if(btnAp) btnAp.disabled = true;
      return;
    }
    var okCount = 0;
    var errCount = 0;
    var estTotal = 0;
    var tr = rows.map(function(r){
      if(r.ok){ okCount++; estTotal += r.data.total; }
      else errCount++;
      var bg = r.ok ? (r.status === 'konversi' ? 'rgba(245,158,11,.10)' : 'transparent') : 'rgba(239,68,68,.09)';
      var desc = r.ok
        ? '<b>' + _esc(r.data.is_new ? r.data.nama_baru : r.data.nama) + '</b> • ' + _esc(r.data.qty + ' ' + _satuanLabel(r.data.satuan)) + ' • ' + _esc(_fm(r.data.total)) + (r.note ? '<br><small class="muted">' + _esc(r.note) + '</small>' : '')
        : '<b>' + _esc(r.raw || '') + '</b> | <span class="text-danger">' + _esc(r.error) + '</span>';
      return '<tr style="background:' + bg + ';border-bottom:1px solid var(--line-soft)">'
        + '<td style="padding:4px 6px;font-size:11.5px">' + r.no + '</td>'
        + '<td style="padding:4px 6px;font-size:11.5px">' + desc + '</td>'
        + '</tr>';
    }).join('');
    var errBanner = '';
    if(errCount > 0){
      errBanner = '<div class="text-danger" style="font-size:12px;font-weight:600;margin:4px 0 6px;padding:6px 8px;border-radius:8px;background:rgba(239,68,68,.09)">'
        + _esc(_t('td_nota_merah_banner_tpl', 'Ada {err} baris merah dari {total} baris. {ok} baris hijau belum bisa masuk. Betulkan atau hapus {err} baris merah itu saja, tidak perlu ulang semua.', { err: errCount, total: rows.length, ok: okCount }))
        + '</div>';
    }
    wrap.innerHTML = errBanner
      + '<div class="muted" style="font-size:11.5px;margin:4px 0">'
      + _esc(_t('td_ringkasan_tpl', 'Total {total} baris • {ok} siap • {err} perlu perbaikan', { total: rows.length, ok: okCount, err: errCount }))
      + (okCount > 0 ? ' • ' + _esc(_t('td_lbl_resep_total', 'Total biaya nota')) + ': <b>' + _esc(_fm(estTotal)) + '</b>' : '')
      + '</div>'
      + '<table style="width:100%;border-collapse:collapse">' + tr + '</table>';
    if(btnAp) btnAp.disabled = (okCount === 0 || errCount > 0);
  }

  function onToggleAllowNewNota(checked){
    _notaState.allowNew = Boolean(checked);
    var ta = document.getElementById('pmbTempelInput');
    if(ta && ta.value.trim()) pratinjauTempelNota();
  }

  async function pratinjauTempelNota(){
    var ta = document.getElementById('pmbTempelInput');
    var errEl = document.getElementById('pmbTempelMsg');
    if(errEl){ errEl.textContent = ''; errEl.className = 'muted'; }
    var text = ta ? ta.value : '';
    if(!String(text || '').trim()){
      if(errEl){ errEl.textContent = _t('td_err_kosong', 'Kotak tempel masih kosong.'); errEl.className = 'muted text-danger'; }
      _notaState.rows = [];
      _renderPreviewNota();
      return;
    }
    var cleanedNota = _formatTeksPasteTempel(text, 'pembelian');
    if(ta && cleanedNota !== text) ta.value = cleanedNota;
    text = cleanedNota;
    updateLineCountNota();
    await _ensureStokDataReady();
    _notaState.rows = parseListPembelian(text, _notaState.allowNew);
    _renderPreviewNota();
  }

  function terapkanTempelNota(){
    var errEl = document.getElementById('pmbTempelMsg');
    var errCount = _notaState.rows.filter(function(r){ return !r.ok; }).length;
    var okCount = _notaState.rows.length - errCount;
    if(!_notaState.rows.length || errCount > 0){
      if(errEl){
        errEl.textContent = errCount > 0
          ? _t('td_nota_merah_banner_tpl', 'Ada {err} baris merah dari {total} baris. {ok} baris hijau belum bisa masuk. Betulkan atau hapus {err} baris merah itu saja, tidak perlu ulang semua.', { err: errCount, total: _notaState.rows.length, ok: okCount })
          : _t('td_err_ada_merah', 'Masih ada baris merah yang perlu diperbaiki atau dihapus dari teks sebelum menyimpan.');
        errEl.className = 'muted text-danger';
      }
      return;
    }
    var items = _notaState.rows.map(function(r){ return r.data; });
    if(typeof window.terapkanItemTempelPembelian === 'function'){
      window.terapkanItemTempelPembelian(items);
    }
    if(errEl){
      errEl.textContent = _t('td_terapkan_nota_ok', 'Berhasil mengisi {n} baris barang. Periksa pemasok, tanggal, cara bayar, dan akun sebelum Simpan Nota.', { n: items.length });
      errEl.className = 'muted text-success';
    }
    var ta = document.getElementById('pmbTempelInput');
    if(ta) ta.value = '';
    _notaState.rows = [];
    updateLineCountNota();
    _renderPreviewNota();
  }

  // ========== 9. PANEL TEMPEL DI DALAM MODAL STOK OPNAME ==========

  function togglePanelTempelOpname(){
    var panel = document.getElementById('opnameTempelPanel');
    if(!panel) return;
    _bindPasteAutoFormat();
    var isOpen = !panel.classList.contains('hidden');
    panel.classList.toggle('hidden', isOpen);
    if(!isOpen) _renderMetaOpname();
  }

  function _renderMetaOpname(){
    var lbl = document.getElementById('opnameTempelHint');
    if(lbl) lbl.textContent = _t('td_hint_opname', 'Tempel hitungan sisa barang di bawah. 1 baris = 1 barang.\nFormat: Nama Barang - Jumlah Satuan. Periksa dulu sebelum simpan.');
    var ta = document.getElementById('opnameTempelInput');
    if(ta) ta.placeholder = _getContohByJenis('opname');
    var btnPr = document.getElementById('btnOpnameTempelPratinjau');
    if(btnPr) btnPr.textContent = _t('td_btn_pratinjau', 'Pratinjau');
    var btnAp = document.getElementById('btnOpnameTempelTerapkan');
    if(btnAp) btnAp.textContent = _t('td_btn_terapkan_opname', 'Isi Hitungan');
    var btnPm = document.getElementById('btnOpnameTempelSalinContoh');
    if(btnPm) btnPm.textContent = _t('td_btn_salin_contoh', 'Salin Contoh');
    updateLineCountOpname();
  }

  function _renderPreviewOpname(){
    var wrap = document.getElementById('opnameTempelPreview');
    var btnAp = document.getElementById('btnOpnameTempelTerapkan');
    if(!wrap) return;
    var rows = _opnameTempelState.rows;
    if(!rows.length){
      wrap.innerHTML = '';
      if(btnAp) btnAp.disabled = true;
      return;
    }
    var okCount = 0;
    var errCount = 0;
    var tr = rows.map(function(r){
      if(r.ok) okCount++;
      else errCount++;
      var bg = r.ok ? (r.status === 'konversi' ? 'rgba(245,158,11,.10)' : 'transparent') : 'rgba(239,68,68,.09)';
      var desc = r.ok
        ? '<b>' + _esc(r.data.nama) + '</b> → ' + _esc(r.data.fisik + ' ' + _satuanLabel(r.data.satuan)) + (r.note ? '<br><small class="muted">' + _esc(r.note) + '</small>' : '')
        : '<span class="text-danger">' + _esc(r.error) + '</span>';
      return '<tr style="background:' + bg + ';border-bottom:1px solid var(--line-soft)">'
        + '<td style="padding:4px 6px;font-size:11.5px">' + r.no + '</td>'
        + '<td style="padding:4px 6px;font-size:11.5px">' + desc + '</td>'
        + '</tr>';
    }).join('');
    wrap.innerHTML = '<div class="muted" style="font-size:11.5px;margin:4px 0">'
      + _esc(_t('td_ringkasan_tpl', 'Total {total} baris • {ok} siap • {err} perlu perbaikan', { total: rows.length, ok: okCount, err: errCount }))
      + '</div>'
      + '<table style="width:100%;border-collapse:collapse">' + tr + '</table>';
    if(btnAp) btnAp.disabled = (okCount === 0 || errCount > 0);
  }

  function pratinjauTempelOpname(){
    var ta = document.getElementById('opnameTempelInput');
    var errEl = document.getElementById('opnameTempelMsg');
    if(errEl){ errEl.textContent = ''; errEl.className = 'muted'; }
    var text = ta ? ta.value : '';
    if(!String(text || '').trim()){
      if(errEl){ errEl.textContent = _t('td_err_kosong', 'Kotak tempel masih kosong.'); errEl.className = 'muted text-danger'; }
      _opnameTempelState.rows = [];
      _renderPreviewOpname();
      return;
    }
    var cleanedOpn = _formatTeksPasteTempel(text, 'opname');
    if(ta && cleanedOpn !== text) ta.value = cleanedOpn;
    text = cleanedOpn;
    updateLineCountOpname();
    _opnameTempelState.rows = parseListOpname(text);
    _renderPreviewOpname();
  }

  function terapkanTempelOpname(){
    var errEl = document.getElementById('opnameTempelMsg');
    var hasErr = _opnameTempelState.rows.some(function(r){ return !r.ok; });
    if(!_opnameTempelState.rows.length || hasErr){
      if(errEl){ errEl.textContent = _t('td_err_ada_merah', 'Masih ada baris merah yang perlu diperbaiki atau dihapus dari teks sebelum menyimpan.'); errEl.className = 'muted text-danger'; }
      return;
    }
    var entries = _opnameTempelState.rows.map(function(r){ return r.data; });
    if(typeof window.terapkanItemTempelOpname === 'function'){
      window.terapkanItemTempelOpname(entries);
    }
    if(errEl){
      errEl.textContent = _t('td_terapkan_opname_ok', 'Berhasil mengisi {n} angka hitungan fisik. Tekan Lihat Ringkasan untuk memeriksa sebelum Simpan Opname.', { n: entries.length });
      errEl.className = 'muted text-success';
    }
    var ta = document.getElementById('opnameTempelInput');
    if(ta) ta.value = '';
    _opnameTempelState.rows = [];
    updateLineCountOpname();
    _renderPreviewOpname();
  }

  // ========== 9. POHON READ-ONLY (TAHAP 2): MENU -> KATEGORI + VARIAN BERBAYAR + RESEP -> BAHAN + HARGA BELI; MEJA TERPISAH ==========

  function _getTreeRincianForMenu(menu){
    if(!menu) return [];
    var mid = menu.id || '';
    if(mid && Array.isArray(_treeState.rincianByMenu[mid])) return _treeState.rincianByMenu[mid];
    if(typeof window !== 'undefined' && window.__tdRincianByMenu && mid && Array.isArray(window.__tdRincianByMenu[mid])){
      return window.__tdRincianByMenu[mid];
    }
    if(Array.isArray(menu.rincian)) return menu.rincian;
    return [];
  }

  function _getDedupedTreeMenus(){
    var rawMenus = _getMenus();
    var seen = {};
    var out = [];
    for(var i = 0; i < rawMenus.length; i++){
      var m = rawMenus[i];
      if(!m) continue;
      var nama = String(m.n || m.nama || '').trim();
      var key = _normName(nama) || String(m.id || i);
      if(seen[key]) continue;
      seen[key] = true;
      out.push(m);
    }
    // Menu terbaru tampil paling atas supaya yang baru disimpan langsung terlihat
    out.sort(function(a, b){
      var ta = String(a.created_at || a.updated_at || a.$createdAt || '');
      var tb = String(b.created_at || b.updated_at || b.$createdAt || '');
      if(ta && tb && ta !== tb) return tb.localeCompare(ta);
      return 0;
    });
    return out;
  }

  function _getDedupedTreeBahan(){
    var raw = _getBahan();
    var seen = {};
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var b = raw[i];
      if(!b) continue;
      var key = _normName(b.nama);
      if(!key || seen[key]) continue;
      seen[key] = true;
      out.push(b);
    }
    return out;
  }

  function _getDedupedTreeDapurs(){
    var raw = _getDapurs();
    var seen = {};
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var d = raw[i];
      if(!d) continue;
      var id = String(d.id || d.$id || '').trim();
      var nama = String(d.nama || '').trim();
      var key = id ? ('id:' + id) : ('empty:' + _normName(nama));
      if(seen[key]) continue;
      seen[key] = true;
      out.push({ id: id, nama: nama || _t('td_dapur_utama_nama', 'Dapur Utama') });
    }
    return out;
  }

  function _getDedupedTreeMejas(){
    var raw = _getMejas();
    var seen = {};
    var out = [];
    for(var i = 0; i < raw.length; i++){
      var mj = raw[i];
      if(!mj) continue;
      var nama = String(mj.n || mj.nama || '').trim();
      var key = _normName(nama);
      if(!key || seen[key]) continue;
      seen[key] = true;
      out.push(mj);
    }
    return out;
  }

  function _isMejaUsed(mejaNama){
    var target = _normName(mejaNama);
    if(!target) return false;
    var orders = (typeof db !== 'undefined' && Array.isArray(db.orders)) ? db.orders : [];
    for(var i = 0; i < orders.length; i++){
      var o = orders[i];
      if(!o) continue;
      var st = String(o.status || '').trim().toLowerCase();
      if(st === 'selesai' || st === 'batal' || st === 'dibatalkan' || st === 'cancelled' || st === 'done' || st === 'paid') continue;
      if(_normName(o.meja || o.meja_nama || '') === target) return true;
    }
    return false;
  }

  function _registerTreeAction(action){
    var idx = _treeState.actions.length;
    _treeState.actions.push(action);
    return idx;
  }

  function _getMenusUsingBahan(bahanNama, bahanId, allMenus, bahanById, bahanByName){
    var targetKey = _normName(bahanNama);
    var out = [];
    var seen = {};
    (allMenus || []).forEach(function(m){
      if(!m) return;
      var mNama = String(m.n || m.nama || '').trim();
      if(!mNama || seen[_normName(mNama)]) return;
      var rinc = _getTreeRincianForMenu(m);
      for(var i = 0; i < rinc.length; i++){
        var r = rinc[i];
        if(!r) continue;
        var bObj = (r.bahan_id && bahanById[r.bahan_id]) || bahanByName[_normName(r.nama_bahan || r.bahan_nama || r.nama || '')];
        var bNm = bObj ? bObj.nama : String(r.nama_bahan || r.bahan_nama || r.nama || '').trim();
        var matchId = Boolean(bahanId && r.bahan_id && String(r.bahan_id) === String(bahanId));
        var matchName = Boolean(targetKey && _normName(bNm) === targetKey);
        if(matchId || matchName){
          seen[_normName(mNama)] = true;
          out.push(mNama);
          break;
        }
      }
    });
    return out;
  }

  function _syncTreeContextInfo(){
    var el = document.getElementById('tdTreeContextInfo');
    if(!el) return;
    var info = _treeState.contextInfo;
    if(!info || !info.menus || !info.menus.length || info.type !== _state.jenis){
      el.textContent = '';
      el.classList.add('hidden');
      return;
    }
    var tplKey = info.type === 'harga_modal' ? 'td_tree_ctx_harga_tpl' : 'td_tree_ctx_bahan_tpl';
    var tplDef = info.type === 'harga_modal'
      ? '{nama} dipakai di {menus}. Jika harga berubah, untung menu tersebut ikut berubah.'
      : '{nama} dipakai di {menus}. Jika diubah, menu tersebut ikut berubah.';
    el.textContent = _t(tplKey, tplDef, { nama: info.nama, menus: info.menus.join(', ') });
    el.classList.remove('hidden');
  }

  function _syncUnsavedGuardUI(){
    var bar = document.getElementById('tdUnsavedGuardBar');
    var msgEl = document.getElementById('tdUnsavedGuardMsg');
    var btnSave = document.getElementById('tdUnsavedBtnSave');
    var btnDisc = document.getElementById('tdUnsavedBtnDiscard');
    var btnCanc = document.getElementById('tdUnsavedBtnCancel');
    if(msgEl) msgEl.textContent = _t('td_unsaved_msg', 'Kotak Daftar masih ada yang belum disimpan. Mau simpan dulu atau buang?');
    if(btnSave) btnSave.textContent = _t('td_unsaved_save', 'Simpan dulu');
    if(btnDisc) btnDisc.textContent = _t('td_unsaved_discard', 'Buang');
    if(btnCanc) btnCanc.textContent = _t('td_unsaved_cancel', 'Batal');
    if(!bar) return;
    if(_treeState.pendingAction){
      bar.classList.remove('hidden');
    }else{
      bar.classList.add('hidden');
    }
  }

  function _formatNumClean(n){
    var v = Number(n);
    if(!Number.isFinite(v)) return '';
    return String(Math.round(v * 10000) / 10000);
  }

  function _buildRecipeDraft(menuNama, rinc, bahanById, bahanByName){
    var segs = [];
    (rinc || []).forEach(function(r){
      if(!r) return;
      var bObj = (r.bahan_id && bahanById[r.bahan_id]) || bahanByName[_normName(r.nama_bahan || r.bahan_nama || r.nama || '')];
      var bNama = bObj ? bObj.nama : String(r.nama_bahan || r.bahan_nama || r.nama || '').trim();
      if(!bNama) return;
      var rawQty = (r.qty !== undefined && r.qty !== null && r.qty !== '') ? r.qty : r.jumlah;
      var qNum = Number(rawQty);
      var satCanon = _normSatuan(r.satuan || (bObj && bObj.satuan) || r.satuan_bahan || '');
      if(Number.isFinite(qNum) && qNum > 0 && satCanon){
        segs.push(bNama + ' ' + _formatNumClean(qNum) + ' ' + satCanon);
      }else{
        segs.push(bNama);
      }
    });
    return menuNama + ': ' + segs.join(', ');
  }

  function _getKatPerDapurMap(){
    if(_treeState.katPerDapur && typeof _treeState.katPerDapur === 'object' && Object.keys(_treeState.katPerDapur).length){
      return _treeState.katPerDapur;
    }
    var kode = _kode();
    if(kode && typeof localStorage !== 'undefined'){
      try{
        var raw = localStorage.getItem('km_menu_kategori_per_dapur_' + kode);
        if(raw){
          var parsed = JSON.parse(raw);
          if(parsed && typeof parsed === 'object' && !Array.isArray(parsed)){
            _treeState.katPerDapur = parsed;
            return _treeState.katPerDapur;
          }
        }
      }catch(_){}
    }
    return _treeState.katPerDapur || {};
  }

  async function _saveKatPerDapurMap(map){
    var clean = (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    _treeState.katPerDapur = clean;
    var kode = _kode();
    if(kode && typeof localStorage !== 'undefined'){
      try{ localStorage.setItem('km_menu_kategori_per_dapur_' + kode, JSON.stringify(clean)); }catch(_){}
    }
    if(kode){
      try{
        if(typeof window !== 'undefined' && typeof window.simpanSettingServer === 'function'){
          await window.simpanSettingServer('menu_kategori_per_dapur', clean, kode);
        }else if(typeof apiPost === 'function'){
          await apiPost('/api/setting/set', { kode_warung: kode, keyPrefix: 'menu_kategori_per_dapur', data: clean });
        }
      }catch(_){}
    }
  }

  async function _syncKatPerDapurFromServer(){
    var kode = _kode();
    if(!kode || typeof window === 'undefined' || typeof window.bacaSettingServer !== 'function') return;
    try{
      var srv = await window.bacaSettingServer('menu_kategori_per_dapur', kode);
      if(srv && typeof srv === 'object' && !Array.isArray(srv)){
        _treeState.katPerDapur = srv;
        if(typeof localStorage !== 'undefined'){
          try{ localStorage.setItem('km_menu_kategori_per_dapur_' + kode, JSON.stringify(srv)); }catch(_){}
        }
      }
    }catch(_){}
  }

  function _resolveMenuDapurIdLocal(menu, dapurs){
    var list = Array.isArray(dapurs) ? dapurs : _getDapurs();
    var mDid = String((menu && menu.dapur_id) || '').trim();
    if(mDid && list.some(function(d){ return String(d.id) === mDid; })) return mDid;
    var mDNama = String((menu && (menu.d || menu.dapur)) || '').trim().toLowerCase();
    if(mDNama){
      var found = list.find(function(d){ return String(d.nama || '').trim().toLowerCase() === mDNama; });
      if(found) return String(found.id);
    }
    return list[0] ? String(list[0].id) : '';
  }

  function _getKategoriListForDapur(dapurId){
    var dapurs = _getDapurs();
    var did = String(dapurId || '').trim();
    var map = _getKatPerDapurMap();
    var out = [];
    var seen = {};
    function pushUniq(val){
      var s = String(val || '').trim();
      var k = _normName(s);
      if(!s || !k || seen[k]) return;
      seen[k] = true;
      out.push(s);
    }
    if(did && Array.isArray(map[did])){
      map[did].forEach(pushUniq);
    }
    var menus = _getDedupedTreeMenus();
    menus.forEach(function(m){
      var mDid = _resolveMenuDapurIdLocal(m, dapurs);
      if(did && mDid === did){
        pushUniq(m.kategori || m.kat || '');
      }
    });
    if(!out.length && dapurs.length <= 1){
      pushUniq('Makanan');
    }
    return out;
  }

  async function _ensureMainDapurIfEmpty(silent){
    var dapurs = _getDapurs();
    if(dapurs.length > 0){
      if(!_treeState.targetDapurId || !dapurs.some(function(d){ return String(d.id) === _treeState.targetDapurId; })){
        _treeState.targetDapurId = String(dapurs[0].id);
      }
      return dapurs[0];
    }
    var kode = _kode();
    if(!kode || typeof apiPost !== 'function') return null;
    var mainNama = _t('td_dapur_utama_nama', 'Dapur Utama');
    var langKode = (typeof BAHASA !== 'undefined' && BAHASA) ? BAHASA : 'id';
    try{
      var res = await apiPost('/api/dapur/create', {
        kode_warung: kode,
        data: { nama: mainNama },
        bahasa: langKode,
      });
      var row = res && res.row;
      if(row && (row.id || row.$id)){
        var newD = { id: String(row.id || row.$id), nama: String(row.nama || mainNama) };
        if(typeof db !== 'undefined' && Array.isArray(db.dapurs)){
          db.dapurs.push(newD);
        }
        _treeState.targetDapurId = newD.id;
        _treeState.targetKategori = 'Makanan';
        var map = _getKatPerDapurMap();
        if(!Array.isArray(map[newD.id]) || !map[newD.id].length){
          map[newD.id] = ['Makanan'];
          await _saveKatPerDapurMap(map);
        }
        return newD;
      }
    }catch(e){
      if(!silent){
        var msgEl = document.getElementById('tdStatusMsg');
        var errTxt = (e && e.data && e.data.quotaFull)
          ? _t('td_dapur_kuota_penuh', 'Batas dapur pada paketmu sudah penuh. Tambah paket dapur dulu untuk menambah dapur baru.')
          : ((e && e.data && e.data.error) || (e && e.message) || '');
        if(msgEl && errTxt){
          msgEl.textContent = errTxt;
          msgEl.className = 'muted text-danger';
        }
      }
    }
    return null;
  }

  function _syncMenuTargetControls(){
    var wrap = document.getElementById('tdMenuTargetWrap');
    var lblD = document.getElementById('tdLblSelDapur');
    var lblK = document.getElementById('tdLblSelKategori');
    var hintEl = document.getElementById('tdMenuTargetHint');
    var selD = document.getElementById('tdSelDapur');
    var badgeSingle = document.getElementById('tdSingleDapurBadge');
    var selK = document.getElementById('tdSelKategori');
    if(lblD) lblD.textContent = _t('td_lbl_pilih_dapur', 'Pilih Dapur');
    if(lblK) lblK.textContent = _t('td_lbl_pilih_kategori', 'Pilih Kategori');
    if(hintEl) hintEl.textContent = _t('td_tree_hint_batch_cap', 'Semua baris Menu di bawah akan masuk ke Dapur dan Kategori yang dipilih.');
    if(wrap){
      wrap.classList.toggle('hidden', _state.jenis !== 'menu');
    }
    var dapurs = _getDedupedTreeDapurs();
    if(!dapurs.length){
      var mainNm = _t('td_dapur_utama_nama', 'Dapur Utama');
      if(selD){ selD.innerHTML = ''; selD.classList.add('hidden'); }
      if(badgeSingle){
        badgeSingle.textContent = _t('td_dapur_utama_dipilih', '{nama} sudah dipilih', { nama: mainNm });
        badgeSingle.classList.remove('hidden');
      }
      _treeState.targetDapurId = '';
    }else if(dapurs.length === 1){
      var onlyD = dapurs[0];
      _treeState.targetDapurId = String(onlyD.id);
      if(selD){
        selD.innerHTML = '<option value="' + _esc(onlyD.id) + '">' + _esc(onlyD.nama) + '</option>';
        selD.value = String(onlyD.id);
        selD.classList.add('hidden');
      }
      if(badgeSingle){
        badgeSingle.textContent = _t('td_dapur_utama_dipilih', '{nama} sudah dipilih', { nama: onlyD.nama });
        badgeSingle.classList.remove('hidden');
      }
    }else{
      if(!_treeState.targetDapurId || !dapurs.some(function(d){ return String(d.id) === _treeState.targetDapurId; })){
        _treeState.targetDapurId = String(dapurs[0].id);
      }
      if(badgeSingle) badgeSingle.classList.add('hidden');
      if(selD){
        selD.classList.remove('hidden');
        selD.innerHTML = dapurs.map(function(d){
          var did = String(d.id);
          return '<option value="' + _esc(did) + '"' + (did === _treeState.targetDapurId ? ' selected' : '') + '>' + _esc(d.nama) + '</option>';
        }).join('');
        selD.value = _treeState.targetDapurId;
      }
    }
    var katList = _getKategoriListForDapur(_treeState.targetDapurId);
    if(selK){
      if(katList.length){
        if(!_treeState.targetKategori || !katList.some(function(k){ return _normName(k) === _normName(_treeState.targetKategori); })){
          _treeState.targetKategori = katList[0];
        }else{
          var matchedK = katList.find(function(k){ return _normName(k) === _normName(_treeState.targetKategori); });
          if(matchedK) _treeState.targetKategori = matchedK;
        }
        selK.innerHTML = katList.map(function(k){
          return '<option value="' + _esc(k) + '"' + (k === _treeState.targetKategori ? ' selected' : '') + '>' + _esc(k) + '</option>';
        }).join('');
        selK.value = _treeState.targetKategori;
      }else{
        _treeState.targetKategori = '';
        selK.innerHTML = '<option value="">' + _esc(_t('td_kat_kosong_dapur', 'Belum ada kategori di dapur ini')) + '</option>';
        selK.value = '';
      }
    }
  }

  function ubahTargetDapurTempelDaftar(dapurId){
    _treeState.targetDapurId = String(dapurId || '').trim();
    _treeState.targetKategori = '';
    _syncMenuTargetControls();
  }

  function ubahTargetKategoriTempelDaftar(katNama){
    _treeState.targetKategori = String(katNama || '').trim();
  }

  function _isHpViewport(){
    if(typeof window !== 'undefined' && typeof window.innerWidth === 'number'){
      return window.innerWidth < 720;
    }
    return false;
  }

  function _syncHpModeUI(){
    var modal = document.getElementById('modalTempelDaftarBos');
    var mode = (_treeState.hpMode === 'tree') ? 'tree' : 'input';
    if(modal && typeof modal.setAttribute === 'function'){
      modal.setAttribute('data-hp-mode', mode);
    }
    var btnIn = document.getElementById('tdBtnModeInput');
    var btnTr = document.getElementById('tdBtnModeTree');
    if(btnIn){
      btnIn.textContent = _t('td_hp_toggle_input', 'Isi Daftar');
      btnIn.className = (mode === 'input') ? 'btn-primary' : 'btn-ghost';
    }
    if(btnTr){
      btnTr.textContent = _t('td_hp_toggle_pohon', 'Tampilkan Pohon');
      btnTr.className = (mode === 'tree') ? 'btn-primary' : 'btn-ghost';
    }
  }

  function setModeHpTempelDaftar(mode){
    _treeState.hpMode = (mode === 'tree') ? 'tree' : 'input';
    _syncHpModeUI();
    if(_treeState.hpMode === 'tree'){
      _renderTree();
    }
  }

  function _buildDapurTreeBuckets(dapurList, allMenus, katMapRead, lblDefKat){
    return dapurList.map(function(dObj){
      var did = String(dObj.id || '');
      var dNama = String(dObj.nama || '').trim() || _t('td_dapur_utama_nama', 'Dapur Utama');
      var dMenus = allMenus.filter(function(m){
        return _resolveMenuDapurIdLocal(m, dapurList) === did;
      });
      var katGroups = {};
      var katOrder = [];
      function ensureKatGroup(kRaw){
        var kNama = String(kRaw || '').trim() || lblDefKat;
        var kKey = _normName(kNama);
        if(!katGroups[kKey]){
          katGroups[kKey] = { key: kKey, nama: kNama, menus: [] };
          katOrder.push(kKey);
        }
        return katGroups[kKey];
      }
      if(did && Array.isArray(katMapRead[did])){
        katMapRead[did].forEach(ensureKatGroup);
      }
      dMenus.forEach(function(m){
        var mKat = String(m.kategori || m.kat || '').trim() || lblDefKat;
        ensureKatGroup(mKat).menus.push(m);
      });
      return { id: did, nama: dNama, menus: dMenus, katGroups: katGroups, katOrder: katOrder };
    });
  }

  function _resolveEffectiveHpStep(buckets, allMenus){
    if(_treeState.hpStep === 'bahan') return 'bahan';
    if(_treeState.hpStep === 'meja') return 'meja';
    if(_treeState.hpStep === 'detail' && _treeState.drillMenuId && allMenus.some(function(m){ return String(m.id || '') === _treeState.drillMenuId; })){
      return 'detail';
    }
    if(_treeState.hpStep === 'menu' || _treeState.hpStep === 'kategori' || _treeState.hpStep === 'dapur'){
      if(_treeState.hpStep === 'dapur' && buckets.length <= 1){
        var onlyB = buckets[0];
        if(onlyB){
          _treeState.drillDapurId = onlyB.id;
          if(onlyB.katOrder.length <= 1){
            _treeState.drillKategori = onlyB.katOrder[0] ? onlyB.katGroups[onlyB.katOrder[0]].nama : '';
            return 'menu';
          }
          return 'kategori';
        }
      }
      return _treeState.hpStep;
    }
    // mode 'auto'
    if(buckets.length <= 1){
      var single = buckets[0];
      if(!single) return 'dapur';
      _treeState.drillDapurId = single.id;
      if(single.katOrder.length <= 1){
        _treeState.drillKategori = single.katOrder[0] ? single.katGroups[single.katOrder[0]].nama : '';
        return 'menu';
      }
      return 'kategori';
    }
    return 'dapur';
  }

  function _buildMenuDetailHtml(m, dObj, mKat, ctx){
    var mid = String(m.id || '');
    var mNama = String(m.n || m.nama || '').trim();
    var mDid = String((dObj && dObj.id) || _resolveMenuDapurIdLocal(m, ctx.dapurList) || '');
    var editCueHtml = ctx.editCueHtml;

    var actKatIdx = _registerTreeAction({
      jenis: 'kategori',
      menuId: mid,
      dapurId: mDid,
      kategori: mKat,
      draft: mKat,
      contextInfo: null,
    });

    var rawVars = Array.isArray(ctx.vMap[mid]) ? ctx.vMap[mid] : (Array.isArray(m.varians) ? m.varians : []);
    var paidVars = rawVars.filter(function(v){ return v && Number(v.tambah) > 0; });
    var varBlockHtml = '';
    if(paidVars.length){
      var varBtns = paidVars.map(function(v){
        var actVarIdx = _registerTreeAction({
          jenis: 'varian',
          menuId: mid,
          dapurId: mDid,
          kategori: mKat,
          draft: mNama + ': ' + String(v.nama || '').trim() + ' +' + _formatNumClean(v.tambah),
          contextInfo: null,
        });
        return '<button type="button" class="td-tree-branch td-tree-branch-inline" onclick="klikPohonKeTempel(' + actVarIdx + ')">'
          + '<span>' + _esc(v.nama) + ' +' + _esc(_fm(v.tambah)) + '</span>'
          + editCueHtml + '</button>';
      }).join('');
      varBlockHtml = '<div class="td-tree-static" style="color:#0f172a">├── ' + _esc(ctx.lblVar) + ':'
        + '<div style="display:flex;flex-wrap:wrap;gap:4px;padding-left:14px;margin-top:2px">' + varBtns + '</div></div>';
    }else{
      varBlockHtml = '<div class="td-tree-static" style="color:#475569">├── ' + _esc(ctx.lblVar) + ': <span class="muted">' + _esc(ctx.lblNone) + '</span></div>';
    }

    var rinc = _getTreeRincianForMenu(m);
    var resNames = [];
    var bahanLines = [];
    rinc.forEach(function(r){
      var bObj = (r.bahan_id && ctx.bahanById[r.bahan_id]) || ctx.bahanByName[_normName(r.nama_bahan || r.bahan_nama || r.nama || '')];
      var bNama = bObj ? bObj.nama : String(r.nama_bahan || r.bahan_nama || r.nama || '').trim();
      if(!bNama) return;
      var bId = bObj ? bObj.id : (r.bahan_id || '');
      var bSatCanon = _normSatuan((bObj && bObj.satuan) || r.satuan || r.satuan_bahan || '');
      var hbNum = (bObj && bObj.harga_beli !== null && bObj.harga_beli !== undefined && Number(bObj.harga_beli) > 0)
        ? Number(bObj.harga_beli)
        : ((r.harga_beli !== null && r.harga_beli !== undefined && Number(r.harga_beli) > 0) ? Number(r.harga_beli) : 0);
      resNames.push(bNama);
      var hbVal = hbNum > 0
        ? _fm(hbNum) + (bSatCanon ? '/' + _satuanLabel(bSatCanon) : '')
        : ctx.lblNone;
      var usedMenus = _getMenusUsingBahan(bNama, bId, ctx.allMenus, ctx.bahanById, ctx.bahanByName);
      var actBhnIdx = _registerTreeAction({
        jenis: 'bahan',
        menuId: mid,
        dapurId: mDid,
        kategori: mKat,
        draft: bNama,
        contextInfo: { type: 'bahan', nama: bNama, menus: usedMenus },
      });
      var hbDraft = hbNum > 0
        ? (bNama + ' - ' + _formatNumClean(hbNum) + (bSatCanon ? (' - ' + bSatCanon) : ''))
        : (bNama + (bSatCanon ? (' - 0 - ' + bSatCanon) : ''));
      var actHrgIdx = _registerTreeAction({
        jenis: 'harga_modal',
        menuId: mid,
        dapurId: mDid,
        kategori: mKat,
        draft: hbDraft,
        contextInfo: { type: 'harga_modal', nama: bNama, menus: usedMenus },
      });
      bahanLines.push(
        '<button type="button" class="td-tree-branch td-tree-branch-sub" onclick="klikPohonKeTempel(' + actBhnIdx + ')">'
        + '<span>└── ' + _esc(ctx.lblBhn) + ': <b>' + _esc(bNama) + '</b></span>'
        + editCueHtml + '</button>'
        + '<button type="button" class="td-tree-branch td-tree-branch-sub" style="padding-left:30px" onclick="klikPohonKeTempel(' + actHrgIdx + ')">'
        + '<span>└── ' + _esc(ctx.lblHrg) + ': ' + _esc(hbVal) + '</span>'
        + editCueHtml + '</button>'
      );
    });

    var resBlockHtml = '';
    if(resNames.length){
      var actResIdx = _registerTreeAction({
        jenis: 'resep',
        menuId: mid,
        dapurId: mDid,
        kategori: mKat,
        draft: _buildRecipeDraft(mNama, rinc, ctx.bahanById, ctx.bahanByName),
        contextInfo: null,
      });
      resBlockHtml = '<button type="button" class="td-tree-branch" style="color:#0f172a" onclick="klikPohonKeTempel(' + actResIdx + ')">'
        + '<span>└── ' + _esc(ctx.lblRes) + ': ' + _esc(resNames.join(', ')) + '</span>'
        + editCueHtml + '</button>';
    }else{
      resBlockHtml = '<div class="td-tree-static" style="color:#475569">└── ' + _esc(ctx.lblRes) + ': <span class="muted">' + _esc(ctx.lblNone) + '</span></div>';
    }

    return '<div class="td-tree-detail-box">'
      + '<button type="button" class="td-tree-branch" style="color:#475569" onclick="klikPohonKeTempel(' + actKatIdx + ')">'
      + '<span>├── ' + _esc(ctx.lblKat) + ': ' + _esc(mKat) + '</span>'
      + editCueHtml + '</button>'
      + varBlockHtml
      + resBlockHtml
      + bahanLines.join('')
      + '</div>';
  }

  function _buildMenuCardHtml(m, dObj, mKat, ctx, forceExpanded, isHpMode){
    var mid = String(m.id || '');
    var mNama = String(m.n || m.nama || '').trim();
    var mHarga = m.h !== undefined ? m.h : m.harga;
    var mHargaNum = Number(mHarga);
    var mHargaDraft = Number.isFinite(mHargaNum) ? _formatNumClean(mHargaNum) : String(mHarga || '');
    var isSel = Boolean(_treeState.selectedMenuId && _treeState.selectedMenuId === mid);
    var isOpen = Boolean(forceExpanded || (_treeState.openMenuId && _treeState.openMenuId === mid));
    var mDid = String((dObj && dObj.id) || _resolveMenuDapurIdLocal(m, ctx.dapurList) || '');
    var actMenuIdx = _registerTreeAction({
      jenis: 'menu',
      menuId: mid,
      dapurId: mDid,
      kategori: mKat,
      draft: mNama + ' - ' + mHargaDraft,
      contextInfo: null,
    });
    var midJs = _esc(mid).replace(/'/g, '&#39;');
    var arrow = isOpen ? '▾' : '›';
    var lblToggle = isOpen ? _t('td_tree_tutup', 'Tutup') : _t('td_tree_buka', 'Buka');
    var rowClickAttr = isHpMode
      ? ('bukaLangkahMenuPohon(\'' + midJs + '\')')
      : ('toggleLipatMenuPohon(\'' + midJs + '\')');
    return '<div class="td-tree-card' + (isSel ? ' is-selected' : '') + '" data-menu-id="' + _esc(mid) + '">'
      + '<div class="td-tree-row">'
      + (forceExpanded ? '' : '<button type="button" class="td-tree-fold-btn" aria-expanded="' + (isOpen ? 'true' : 'false') + '" aria-label="' + _esc(lblToggle) + '" onclick="toggleLipatMenuPohon(\'' + midJs + '\')">' + arrow + '</button>')
      + '<button type="button" class="td-tree-row-main" onclick="' + rowClickAttr + '">'
      + '<span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">'
      + '<b>' + _esc(mNama) + ' — ' + _esc(_fm(mHarga)) + '</b>'
      + (isSel ? '<span class="tag siap" style="font-size:10px">' + _esc(ctx.lblSel) + '</span>' : '')
      + '</span></button>'
      + '<button type="button" class="td-tree-edit-cue" onclick="if(event&&event.stopPropagation)event.stopPropagation();klikPohonKeTempel(' + actMenuIdx + ')">' + _esc(ctx.lblEdit) + '</button>'
      + '</div>'
      + (isOpen ? _buildMenuDetailHtml(m, dObj, mKat, ctx) : '')
      + '</div>';
  }

  function _renderMoreBar(containerEl, remaining, kind){
    if(!containerEl) return;
    if(remaining > 0){
      var step = Math.min(10, remaining);
      var lblMore = _t('td_tree_lihat_lagi_tpl', 'Lihat lagi {n}', { n: step });
      var lblRem = _t('td_tree_more_tpl', 'dan {n} Menu lagi', { n: remaining });
      if(kind !== 'menu'){
        lblRem = '+' + remaining;
      }
      containerEl.innerHTML = '<div class="td-tree-more-bar">'
        + '<small class="muted" style="font-weight:700">' + _esc(lblRem) + '</small>'
        + '<button type="button" class="btn-ghost" id="tdTreeBtnMore_' + _esc(kind) + '" style="min-height:30px;padding:4px 10px;font-size:12px" onclick="lihatLagiPohonTempel(\'' + _esc(kind) + '\')">'
        + _esc(lblMore) + '</button></div>';
    }else{
      containerEl.innerHTML = '';
    }
  }

  function _renderTree(opts){
    var skipSearchSync = Boolean(opts && opts.skipSearchInputSync);
    var treeSecEl = document.getElementById('tdTreeSection');
    var titleEl = document.getElementById('tdTreeTitle');
    var helpEl = document.getElementById('tdTreeHelp');
    var navEl = document.getElementById('tdTreeNavBar');
    var searchMenuWrap = document.getElementById('tdTreeSearchMenuWrap');
    var searchMenuInput = document.getElementById('tdTreeSearchMenu');
    var listEl = document.getElementById('tdTreeList');
    var moreEl = document.getElementById('tdTreeMoreWrap');
    var sharedEl = document.getElementById('tdTreeSharedWrap');
    var sharedHdrEl = document.getElementById('tdTreeSharedHeader');
    var sharedBodyEl = document.getElementById('tdTreeSharedBody');
    var searchBahanInput = document.getElementById('tdTreeSearchBahan');
    var sharedListEl = document.getElementById('tdTreeSharedList');
    var sharedMoreEl = document.getElementById('tdTreeSharedMoreWrap');
    var tblBoxEl = document.getElementById('tdTreeTablesBox');
    var tblHdrEl = document.getElementById('tdTreeTablesHeader');
    var tblBodyEl = document.getElementById('tdTreeTablesBody');
    var searchMejaInput = document.getElementById('tdTreeSearchMeja');
    var tblListEl = document.getElementById('tdTreeTablesList');
    var tblMoreEl = document.getElementById('tdTreeTablesMoreWrap');
    if(!listEl) return;

    _syncHpModeUI();
    _treeState.actions = [];

    if(titleEl) titleEl.textContent = _t('td_tree_title', 'Struktur Menu & Resep - Terhubung');
    if(helpEl) helpEl.textContent = _t('td_tree_help', 'Pilih Menu untuk sorot. Bahan yang dipakai banyak Menu tetap 1 kali di daftar Bahan.');

    if(!skipSearchSync){
      if(searchMenuInput){
        searchMenuInput.placeholder = _t('td_tree_cari_menu_ph', 'Cari menu...');
        if(searchMenuInput.value !== _treeState.searchMenu) searchMenuInput.value = _treeState.searchMenu;
      }
      if(searchBahanInput){
        searchBahanInput.placeholder = _t('td_tree_cari_bahan_ph', 'Cari bahan...');
        if(searchBahanInput.value !== _treeState.searchBahan) searchBahanInput.value = _treeState.searchBahan;
      }
      if(searchMejaInput){
        searchMejaInput.placeholder = _t('td_tree_cari_meja_ph', 'Cari meja...');
        if(searchMejaInput.value !== _treeState.searchMeja) searchMejaInput.value = _treeState.searchMeja;
      }
    }

    var lblEdit = _t('td_tree_edit', 'Ubah');
    var editCueHtml = '<span class="td-tree-edit-cue">' + _esc(lblEdit) + '</span>';
    var lblBack = _t('td_tree_kembali', 'Kembali');
    var lblNoMatch = _t('td_tree_cari_kosong', 'Tidak ada yang cocok.');

    var kode = _kode();
    var allDapurs = _getDedupedTreeDapurs();
    var dapurList = allDapurs.length
      ? allDapurs
      : [{ id: '', nama: _t('td_dapur_utama_nama', 'Dapur Utama') }];
    var allMenus = _getDedupedTreeMenus();
    var allBahan = _getDedupedTreeBahan();
    var allMejas = _getDedupedTreeMejas();

    var bahanById = {};
    var bahanByName = {};
    allBahan.forEach(function(b){
      if(b.id) bahanById[b.id] = b;
      var bk = _normName(b.nama);
      if(bk) bahanByName[bk] = b;
    });

    var vMap = (typeof window !== 'undefined' && typeof window.getMenuVarianMap === 'function')
      ? (window.getMenuVarianMap(kode) || {})
      : {};

    var bahanUseCount = {};
    allMenus.forEach(function(m){
      var rinc = _getTreeRincianForMenu(m);
      var seenInMenu = {};
      rinc.forEach(function(r){
        var bObj = (r.bahan_id && bahanById[r.bahan_id]) || bahanByName[_normName(r.nama_bahan || r.bahan_nama || r.nama || '')];
        var bKey = bObj ? _normName(bObj.nama) : _normName(r.nama_bahan || r.bahan_nama || r.nama || '');
        if(!bKey || seenInMenu[bKey]) return;
        seenInMenu[bKey] = true;
        bahanUseCount[bKey] = (bahanUseCount[bKey] || 0) + 1;
      });
    });

    var lblDefKat = _t('td_tree_kat_makanan', 'Makanan');
    var lblDapur = _t('td_tree_dapur', 'Dapur');
    var lblKat = _t('td_tree_kategori', 'Kategori');
    var lblDapurKosong = _t('td_tree_dapur_kosong', 'Belum ada Menu di dapur ini.');

    var ctx = {
      dapurList: dapurList,
      allMenus: allMenus,
      bahanById: bahanById,
      bahanByName: bahanByName,
      vMap: vMap,
      editCueHtml: editCueHtml,
      lblEdit: lblEdit,
      lblKat: lblKat,
      lblVar: _t('td_tree_varian', 'Varian Berbayar'),
      lblRes: _t('td_tree_resep', 'Resep'),
      lblBhn: _t('td_tree_bahan', 'Bahan'),
      lblHrg: _t('td_tree_harga_beli', 'Harga Beli'),
      lblNone: _t('td_tree_belum_ada', 'Belum ada'),
      lblSel: _t('td_tree_selected', 'Sedang dilihat'),
    };

    var katMapRead = _getKatPerDapurMap();
    var buckets = _buildDapurTreeBuckets(dapurList, allMenus, katMapRead, lblDefKat);
    var isHp = _isHpViewport();
    var menuQuery = _normName(_treeState.searchMenu);
    var bahanQuery = _normName(_treeState.searchBahan);
    var mejaQuery = _normName(_treeState.searchMeja);
    var menuLimit = Math.max(10, Number(_treeState.menuLimit) || 10);
    var bahanLimit = Math.max(10, Number(_treeState.bahanLimit) || 10);
    var mejaLimit = Math.max(10, Number(_treeState.mejaLimit) || 10);

    function renderSharedBahanContents(expanded){
      var sharedLbl = _t('td_tree_shared_lbl', 'Daftar Bahan (1 kali)');
      if(sharedHdrEl){
        var arrB = expanded ? '▾' : '›';
        sharedHdrEl.innerHTML = '<button type="button" class="td-tree-acc-head" aria-expanded="' + (expanded ? 'true' : 'false') + '" onclick="toggleLipatBahanPohon()">'
          + '<span>' + arrB + ' ' + _esc(sharedLbl) + ' (' + allBahan.length + ')</span>'
          + '<small class="muted">' + _esc(expanded ? _t('td_tree_tutup', 'Tutup') : _t('td_tree_buka', 'Buka')) + '</small>'
          + '</button>';
      }
      if(sharedBodyEl){
        sharedBodyEl.classList.toggle('hidden', !expanded);
      }
      if(!expanded){
        if(sharedListEl) sharedListEl.innerHTML = '';
        if(sharedMoreEl) sharedMoreEl.innerHTML = '';
        return;
      }
      var filteredBahan = bahanQuery
        ? allBahan.filter(function(b){ return _normName(b.nama).indexOf(bahanQuery) >= 0; })
        : allBahan;
      var shownBahan = filteredBahan.slice(0, bahanLimit);
      var remBahan = Math.max(0, filteredBahan.length - shownBahan.length);
      if(sharedListEl){
        if(!filteredBahan.length){
          sharedListEl.innerHTML = '<small class="muted">' + _esc(allBahan.length ? lblNoMatch : ctx.lblNone) + '</small>';
        }else{
          sharedListEl.innerHTML = shownBahan.map(function(b){
            var cnt = bahanUseCount[_normName(b.nama)] || 0;
            var hb = (b.harga_beli !== null && b.harga_beli !== undefined && Number(b.harga_beli) > 0)
              ? ' • ' + _fm(b.harga_beli) + (b.satuan ? '/' + _satuanLabel(b.satuan) : '')
              : '';
            var useTxt = cnt > 0 ? ' (' + _t('td_tree_dipakai_tpl', 'dipakai {n} Menu', { n: cnt }) + ')' : '';
            var usedMenus = _getMenusUsingBahan(b.nama, b.id, allMenus, bahanById, bahanByName);
            var actSharedIdx = _registerTreeAction({
              jenis: 'bahan',
              menuId: '',
              draft: b.nama,
              contextInfo: { type: 'bahan', nama: b.nama, menus: usedMenus },
            });
            return '<button type="button" class="td-tree-shared-btn" onclick="klikPohonKeTempel(' + actSharedIdx + ')">'
              + '<span>' + _esc(b.nama) + _esc(hb) + _esc(useTxt) + '</span>'
              + editCueHtml + '</button>';
          }).join('');
        }
      }
      _renderMoreBar(sharedMoreEl, remBahan, 'bahan');
    }

    function renderTablesContents(expanded, showBackBtn){
      var tblTitleTxt = _t('td_tree_tables_title', 'Meja - Untuk Order, Tidak Masuk Pohon');
      if(tblHdrEl){
        var arrT = expanded ? '▾' : '›';
        tblHdrEl.innerHTML = (showBackBtn
          ? '<div class="td-tree-nav"><button type="button" class="btn-ghost td-tree-back-btn" onclick="kembaliLangkahPohon()">‹ ' + _esc(lblBack) + '</button><span class="td-tree-step-title">' + _esc(tblTitleTxt) + ' (' + allMejas.length + ')</span></div>'
          : '<button type="button" class="td-tree-acc-head" aria-expanded="' + (expanded ? 'true' : 'false') + '" onclick="toggleLipatMejaPohon()">'
            + '<span>' + arrT + ' ' + _esc(tblTitleTxt) + ' (' + allMejas.length + ')</span>'
            + '<small class="muted">' + _esc(expanded ? _t('td_tree_tutup', 'Tutup') : _t('td_tree_buka', 'Buka')) + '</small>'
            + '</button>');
      }
      if(tblBodyEl){
        tblBodyEl.classList.toggle('hidden', !expanded);
      }
      if(!expanded){
        if(tblListEl) tblListEl.innerHTML = '';
        if(tblMoreEl) tblMoreEl.innerHTML = '';
        return;
      }
      var filteredMejas = mejaQuery
        ? allMejas.filter(function(mj){ return _normName(mj.n || mj.nama || '').indexOf(mejaQuery) >= 0; })
        : allMejas;
      var shownMejas = filteredMejas.slice(0, mejaLimit);
      var remMejas = Math.max(0, filteredMejas.length - shownMejas.length);
      if(tblListEl){
        if(!allMejas.length){
          tblListEl.innerHTML = '<small class="muted">' + _esc(_t('td_tree_tables_empty', 'Belum ada Meja.')) + '</small>';
        }else if(!filteredMejas.length){
          tblListEl.innerHTML = '<small class="muted">' + _esc(lblNoMatch) + '</small>';
        }else{
          var lblUsed = _t('td_tree_table_used', 'Dipakai');
          var lblFree = _t('td_tree_table_free', 'Kosong');
          tblListEl.innerHTML = shownMejas.map(function(mj){
            var mNama = String(mj.n || mj.nama || '').trim();
            var used = _isMejaUsed(mNama);
            var bg = used ? '#fef3c7' : '#f0fdf4';
            var fg = used ? '#92400e' : '#166534';
            var actMejaIdx = _registerTreeAction({
              jenis: 'meja',
              menuId: '',
              draft: mNama,
              contextInfo: null,
            });
            return '<button type="button" class="td-tree-table-btn" style="background:' + bg + ';color:' + fg + '" onclick="klikPohonKeTempel(' + actMejaIdx + ')">'
              + '<span>' + _esc(mNama) + ' • ' + _esc(used ? lblUsed : lblFree) + '</span>'
              + editCueHtml + '</button>';
          }).join('');
        }
      }
      _renderMoreBar(tblMoreEl, remMejas, 'meja');
    }

    if(isHp){
      // === HP (<720px): Drill-down 1 langkah 1 layar ===
      var step = _resolveEffectiveHpStep(buckets, allMenus);
      if(step === 'meja'){
        if(treeSecEl) treeSecEl.classList.add('hidden');
        if(tblBoxEl) tblBoxEl.classList.remove('hidden');
        if(sharedEl) sharedEl.classList.add('hidden');
        if(listEl) listEl.innerHTML = '';
        if(moreEl) moreEl.innerHTML = '';
        if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
        if(navEl) navEl.classList.add('hidden');
        renderTablesContents(true, true);
      }else if(step === 'bahan'){
        if(treeSecEl) treeSecEl.classList.remove('hidden');
        if(tblBoxEl) tblBoxEl.classList.add('hidden');
        if(listEl){ listEl.classList.add('hidden'); listEl.innerHTML = ''; }
        if(moreEl) moreEl.innerHTML = '';
        if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
        if(navEl){
          navEl.classList.remove('hidden');
          navEl.innerHTML = '<button type="button" class="btn-ghost td-tree-back-btn" onclick="kembaliLangkahPohon()">‹ ' + _esc(lblBack) + '</button>'
            + '<span class="td-tree-step-title">' + _esc(_t('td_tree_shared_lbl', 'Daftar Bahan (1 kali)')) + ' (' + allBahan.length + ')</span>';
        }
        if(sharedEl) sharedEl.classList.remove('hidden');
        renderSharedBahanContents(true);
      }else{
        if(treeSecEl) treeSecEl.classList.remove('hidden');
        if(tblBoxEl) tblBoxEl.classList.add('hidden');
        if(sharedEl) sharedEl.classList.add('hidden');
        if(listEl) listEl.classList.remove('hidden');
        renderSharedBahanContents(false);
        renderTablesContents(false, false);

        if(!allMenus.length && !allDapurs.length){
          if(navEl) navEl.classList.add('hidden');
          if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
          listEl.innerHTML = '<p class="muted" style="margin:0;font-size:12px">'
            + _esc(_t('td_tree_empty', 'Belum ada Menu. Tempel Menu di bawah dulu.')) + '</p>';
          if(moreEl) moreEl.innerHTML = '';
        }else if(step === 'dapur'){
          if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
          if(navEl){
            navEl.classList.remove('hidden');
            navEl.innerHTML = '<span class="td-tree-step-title">' + _esc(_t('td_tree_step_dapur', 'Pilih Dapur')) + ' (' + buckets.length + ')</span>';
          }
          listEl.innerHTML = buckets.map(function(b){
            var actDIdx = _registerTreeAction({
              jenis: 'menu',
              menuId: '',
              dapurId: b.id,
              kategori: '',
              draft: '',
              contextInfo: null,
            });
            var didJs = _esc(b.id).replace(/'/g, '&#39;');
            return '<div class="td-tree-card" style="grid-column:1 / -1">'
              + '<div class="td-tree-row">'
              + '<button type="button" class="td-tree-row-main" onclick="bukaLangkahDapurPohon(\'' + didJs + '\')">'
              + '<span>› <b>' + _esc(b.nama) + '</b> <small class="muted">(' + b.menus.length + ')</small></span>'
              + '</button>'
              + '<button type="button" class="td-tree-edit-cue" onclick="if(event&&event.stopPropagation)event.stopPropagation();klikPohonKeTempel(' + actDIdx + ')">' + _esc(lblEdit) + '</button>'
              + '</div></div>';
          }).join('');
          if(moreEl) moreEl.innerHTML = '';
        }else if(step === 'kategori'){
          var activeB = buckets.find(function(b){ return b.id === _treeState.drillDapurId; }) || buckets[0];
          if(activeB) _treeState.drillDapurId = activeB.id;
          if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
          var showBackKat = buckets.length > 1;
          if(navEl){
            navEl.classList.remove('hidden');
            navEl.innerHTML = (showBackKat ? '<button type="button" class="btn-ghost td-tree-back-btn" onclick="kembaliLangkahPohon()">‹ ' + _esc(lblBack) + '</button>' : '')
              + '<span class="td-tree-step-title">' + _esc(activeB ? activeB.nama : '') + ' • ' + _esc(_t('td_tree_step_kategori', 'Pilih Kategori')) + '</span>';
          }
          if(!activeB || !activeB.katOrder.length){
            listEl.innerHTML = '<div class="td-tree-static muted">' + _esc(lblDapurKosong) + '</div>';
          }else{
            listEl.innerHTML = activeB.katOrder.map(function(kKey){
              var grp = activeB.katGroups[kKey];
              var actKIdx = _registerTreeAction({
                jenis: 'kategori',
                menuId: '',
                dapurId: activeB.id,
                kategori: grp.nama,
                draft: grp.nama,
                contextInfo: null,
              });
              var didJs = _esc(activeB.id).replace(/'/g, '&#39;');
              var kJs = _esc(grp.nama).replace(/'/g, '&#39;');
              return '<div class="td-tree-card" style="grid-column:1 / -1">'
                + '<div class="td-tree-row">'
                + '<button type="button" class="td-tree-row-main" onclick="bukaLangkahKategoriPohon(\'' + didJs + '\',\'' + kJs + '\')">'
                + '<span>› <b>' + _esc(grp.nama) + '</b> <small class="muted">(' + grp.menus.length + ')</small></span>'
                + '</button>'
                + '<button type="button" class="td-tree-edit-cue" onclick="if(event&&event.stopPropagation)event.stopPropagation();klikPohonKeTempel(' + actKIdx + ')">' + _esc(lblEdit) + '</button>'
                + '</div></div>';
            }).join('');
          }
          if(moreEl) moreEl.innerHTML = '';
        }else if(step === 'menu'){
          var activeBM = buckets.find(function(b){ return b.id === _treeState.drillDapurId; }) || buckets[0];
          if(activeBM) _treeState.drillDapurId = activeBM.id;
          var targetKatKey = _normName(_treeState.drillKategori);
          var activeGrp = (activeBM && targetKatKey && activeBM.katGroups[targetKatKey]) ? activeBM.katGroups[targetKatKey] : null;
          var katMenus = activeGrp ? activeGrp.menus : (activeBM ? activeBM.menus : allMenus);
          var filteredHpMenus = menuQuery
            ? katMenus.filter(function(m){ return _normName(m.n || m.nama || '').indexOf(menuQuery) >= 0; })
            : katMenus;
          var shownHpMenus = filteredHpMenus.slice(0, menuLimit);
          var remHpMenus = Math.max(0, filteredHpMenus.length - shownHpMenus.length);
          var canBackFromMenu = (buckets.length > 1) || (activeBM && activeBM.katOrder.length > 1);
          if(navEl){
            navEl.classList.remove('hidden');
            var crumb = (activeBM ? activeBM.nama : '') + (activeGrp ? (' • ' + activeGrp.nama) : '');
            navEl.innerHTML = (canBackFromMenu ? '<button type="button" class="btn-ghost td-tree-back-btn" onclick="kembaliLangkahPohon()">‹ ' + _esc(lblBack) + '</button>' : '')
              + '<span class="td-tree-step-title">' + _esc(crumb) + ' (' + katMenus.length + ')</span>';
          }
          if(searchMenuWrap) searchMenuWrap.classList.remove('hidden');
          if(!filteredHpMenus.length){
            listEl.innerHTML = '<div class="td-tree-static muted">' + _esc(katMenus.length ? lblNoMatch : lblDapurKosong) + '</div>';
          }else{
            var dObjM = activeBM ? { id: activeBM.id, nama: activeBM.nama } : dapurList[0];
            listEl.innerHTML = shownHpMenus.map(function(m){
              var mKat = String(m.kategori || m.kat || '').trim() || (activeGrp ? activeGrp.nama : lblDefKat);
              return _buildMenuCardHtml(m, dObjM, mKat, ctx, false, true);
            }).join('');
          }
          _renderMoreBar(moreEl, remHpMenus, 'menu');
        }else if(step === 'detail'){
          if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
          var targetM = allMenus.find(function(m){ return String(m.id || '') === _treeState.drillMenuId; });
          if(!targetM){
            _treeState.hpStep = 'menu';
            _renderTree(opts);
            return;
          }
          var mDidDet = _resolveMenuDapurIdLocal(targetM, dapurList);
          var detBucket = buckets.find(function(b){ return b.id === mDidDet; }) || buckets[0];
          var detKat = String(targetM.kategori || targetM.kat || '').trim() || lblDefKat;
          if(navEl){
            navEl.classList.remove('hidden');
            navEl.innerHTML = '<button type="button" class="btn-ghost td-tree-back-btn" onclick="kembaliLangkahPohon()">‹ ' + _esc(lblBack) + '</button>'
              + '<span class="td-tree-step-title">' + _esc(String(targetM.n || targetM.nama || '').trim()) + '</span>';
          }
          var dObjDet = detBucket ? { id: detBucket.id, nama: detBucket.nama } : dapurList[0];
          listEl.innerHTML = _buildMenuCardHtml(targetM, dObjDet, detKat, ctx, true, true);
          if(moreEl) moreEl.innerHTML = '';
        }
      }
    }else{
      // === Laptop (>=720px): Tampilan 2 kolom lebar tetap nyaman, terlipat & batas 10 ===
      if(treeSecEl) treeSecEl.classList.remove('hidden');
      if(tblBoxEl) tblBoxEl.classList.remove('hidden');
      if(sharedEl) sharedEl.classList.remove('hidden');
      if(listEl) listEl.classList.remove('hidden');
      if(navEl) navEl.classList.add('hidden');

      if(!allMenus.length && !allDapurs.length){
        if(searchMenuWrap) searchMenuWrap.classList.add('hidden');
        listEl.innerHTML = '<p class="muted" style="margin:0;font-size:12px">'
          + _esc(_t('td_tree_empty', 'Belum ada Menu. Tempel Menu di bawah dulu.')) + '</p>';
        if(moreEl) moreEl.innerHTML = '';
      }else{
        if(searchMenuWrap) searchMenuWrap.classList.remove('hidden');
        var totalMatching = 0;
        var renderedMenuCount = 0;
        var hasOpenDapur = Object.keys(_treeState.openDapurs || {}).some(function(k){ return _treeState.openDapurs[k]; });
        var sectionsHtml = buckets.map(function(b){
          var dKey = b.id || ('empty:' + _normName(b.nama));
          var isDapurOpen = Boolean(menuQuery) || (buckets.length <= 1) || Boolean(_treeState.openDapurs && _treeState.openDapurs[dKey]);
          if(!hasOpenDapur && buckets.length <= 1) isDapurOpen = true;
          var actDapurIdx = _registerTreeAction({
            jenis: 'menu',
            menuId: '',
            dapurId: b.id,
            kategori: '',
            draft: '',
            contextInfo: null,
          });
          var dKeyJs = _esc(dKey).replace(/'/g, '&#39;');
          var dObj = { id: b.id, nama: b.nama };
          var katBlocksHtml = '';
          if(isDapurOpen){
            if(!b.menus.length && !b.katOrder.length){
              katBlocksHtml = '<div class="td-tree-static muted">' + _esc(lblDapurKosong) + '</div>';
            }else{
              katBlocksHtml = b.katOrder.map(function(kKey){
                var grp = b.katGroups[kKey];
                var grpMenus = menuQuery
                  ? grp.menus.filter(function(m){ return _normName(m.n || m.nama || '').indexOf(menuQuery) >= 0; })
                  : grp.menus;
                if(menuQuery && !grpMenus.length) return '';
                totalMatching += grpMenus.length;
                var katFoldKey = dKey + '::' + kKey;
                var isKatOpen = Boolean(menuQuery) || b.katOrder.length <= 1 || (_treeState.openKategoris && _treeState.openKategoris[katFoldKey] !== false && Object.keys(_treeState.openKategoris).length > 0 ? Boolean(_treeState.openKategoris[katFoldKey]) : true);
                if(!menuQuery && b.katOrder.length > 1 && _treeState.openKategoris && _treeState.openKategoris[katFoldKey] === false){
                  isKatOpen = false;
                }
                var actKatHdrIdx = _registerTreeAction({
                  jenis: 'kategori',
                  menuId: '',
                  dapurId: b.id,
                  kategori: grp.nama,
                  draft: grp.nama,
                  contextInfo: null,
                });
                var kfJs = _esc(katFoldKey).replace(/'/g, '&#39;');
                var cards = [];
                if(isKatOpen){
                  for(var mi = 0; mi < grpMenus.length; mi++){
                    if(renderedMenuCount >= menuLimit) break;
                    renderedMenuCount++;
                    cards.push(_buildMenuCardHtml(grpMenus[mi], dObj, grp.nama, ctx, false, false));
                  }
                  if(!cards.length && grpMenus.length > 0 && renderedMenuCount >= menuLimit){
                    return '';
                  }
                }
                return '<div style="margin:4px 0 6px;padding-left:6px;border-left:2px solid #cbd5e1">'
                  + '<div class="td-tree-row" style="min-height:30px">'
                  + '<button type="button" class="td-tree-fold-btn" style="width:24px;height:24px;font-size:12px" onclick="toggleLipatKategoriPohon(\'' + kfJs + '\')">' + (isKatOpen ? '▾' : '›') + '</button>'
                  + '<button type="button" class="td-tree-row-main" style="font-weight:700;color:#334155;font-size:12px" onclick="toggleLipatKategoriPohon(\'' + kfJs + '\')">'
                  + '<span>' + _esc(lblKat) + ': ' + _esc(grp.nama) + ' (' + grp.menus.length + ')</span></button>'
                  + '<button type="button" class="td-tree-edit-cue" onclick="if(event&&event.stopPropagation)event.stopPropagation();klikPohonKeTempel(' + actKatHdrIdx + ')">' + _esc(lblEdit) + '</button>'
                  + '</div>'
                  + (isKatOpen ? (cards.length ? '<div class="td-tree-grid" style="margin-top:4px">' + cards.join('') + '</div>' : '<div class="td-tree-static muted" style="padding-left:14px">' + _esc(ctx.lblNone) + '</div>') : '')
                  + '</div>';
              }).filter(Boolean).join('');
              if(!katBlocksHtml && menuQuery){
                katBlocksHtml = '';
              }else if(!b.menus.length && katBlocksHtml){
                katBlocksHtml += '<div class="td-tree-static muted">' + _esc(lblDapurKosong) + '</div>';
              }
            }
          }
          if(menuQuery && !katBlocksHtml) return '';
          return '<div style="grid-column:1 / -1;border:1px solid var(--line-soft);border-radius:10px;padding:7px 8px;background:#fff;margin-bottom:4px">'
            + '<div class="td-tree-row" style="background:#f1f5f9;border-radius:6px;padding:2px 4px">'
            + '<button type="button" class="td-tree-fold-btn" style="width:26px;height:26px" onclick="toggleLipatDapurPohon(\'' + dKeyJs + '\')">' + (isDapurOpen ? '▾' : '›') + '</button>'
            + '<button type="button" class="td-tree-row-main" onclick="toggleLipatDapurPohon(\'' + dKeyJs + '\')">'
            + '<span><b>' + _esc(lblDapur) + ': ' + _esc(b.nama) + '</b> <small class="muted">(' + b.menus.length + ')</small></span></button>'
            + '<button type="button" class="td-tree-edit-cue" onclick="if(event&&event.stopPropagation)event.stopPropagation();klikPohonKeTempel(' + actDapurIdx + ')">' + _esc(lblEdit) + '</button>'
            + '</div>'
            + katBlocksHtml
            + '</div>';
        }).filter(Boolean).join('');
        listEl.innerHTML = sectionsHtml || ('<div class="td-tree-static muted">' + _esc(lblNoMatch) + '</div>');
        var remLaptop = Math.max(0, totalMatching - renderedMenuCount);
        _renderMoreBar(moreEl, remLaptop, 'menu');
      }

      renderSharedBahanContents(Boolean(_treeState.openSharedBahan));
      renderTablesContents(Boolean(_treeState.openTables), false);
    }

    _syncUnsavedGuardUI();
    _syncTreeContextInfo();
  }

  function toggleLipatDapurPohon(dKey){
    var key = String(dKey || '');
    var wasOpen = Boolean(_treeState.openDapurs && _treeState.openDapurs[key]);
    _treeState.openDapurs = wasOpen ? {} : {};
    if(!wasOpen) _treeState.openDapurs[key] = true;
    _renderTree();
  }

  function toggleLipatKategoriPohon(katFoldKey){
    var key = String(katFoldKey || '');
    if(!_treeState.openKategoris) _treeState.openKategoris = {};
    var cur = (_treeState.openKategoris[key] === false) ? false : true;
    _treeState.openKategoris[key] = !cur;
    _renderTree();
  }

  function toggleLipatMenuPohon(menuId){
    var id = String(menuId || '');
    var nextOpen = (_treeState.openMenuId === id) ? '' : id;
    _treeState.openMenuId = nextOpen;
    _treeState.selectedMenuId = nextOpen;
    _renderTree();
    if(nextOpen){
      _loadSingleMenuRecipe(nextOpen, false);
    }
  }

  function toggleLipatBahanPohon(){
    _treeState.openSharedBahan = !_treeState.openSharedBahan;
    _renderTree();
  }

  function toggleLipatMejaPohon(){
    _treeState.openTables = !_treeState.openTables;
    _renderTree();
  }

  function bukaLangkahDapurPohon(dapurId){
    var did = String(dapurId || '');
    _treeState.drillDapurId = did;
    _treeState.drillKategori = '';
    _treeState.drillMenuId = '';
    _treeState.openMenuId = '';
    _treeState.searchMenu = '';
    _treeState.menuLimit = 10;
    var allDapurs = _getDedupedTreeDapurs();
    var dapurList = allDapurs.length ? allDapurs : [{ id: '', nama: _t('td_dapur_utama_nama', 'Dapur Utama') }];
    var buckets = _buildDapurTreeBuckets(dapurList, _getDedupedTreeMenus(), _getKatPerDapurMap(), _t('td_tree_kat_makanan', 'Makanan'));
    var found = buckets.find(function(b){ return b.id === did; });
    if(found && found.katOrder.length <= 1){
      _treeState.drillKategori = found.katOrder[0] ? found.katGroups[found.katOrder[0]].nama : '';
      _treeState.hpStep = 'menu';
    }else{
      _treeState.hpStep = 'kategori';
    }
    _renderTree();
  }

  function bukaLangkahKategoriPohon(dapurId, katNama){
    _treeState.drillDapurId = String(dapurId || '');
    _treeState.drillKategori = String(katNama || '');
    _treeState.drillMenuId = '';
    _treeState.openMenuId = '';
    _treeState.searchMenu = '';
    _treeState.menuLimit = 10;
    _treeState.hpStep = 'menu';
    _renderTree();
  }

  function bukaLangkahMenuPohon(menuId){
    var id = String(menuId || '');
    _treeState.drillMenuId = id;
    _treeState.selectedMenuId = id;
    _treeState.openMenuId = id;
    _treeState.hpStep = 'detail';
    _renderTree();
    if(id){
      _loadSingleMenuRecipe(id, false);
    }
  }

  function kembaliLangkahPohon(){
    var allDapurs = _getDedupedTreeDapurs();
    var dapurList = allDapurs.length ? allDapurs : [{ id: '', nama: _t('td_dapur_utama_nama', 'Dapur Utama') }];
    var buckets = _buildDapurTreeBuckets(dapurList, _getDedupedTreeMenus(), _getKatPerDapurMap(), _t('td_tree_kat_makanan', 'Makanan'));
    var step = _treeState.hpStep;
    if(step === 'detail'){
      _treeState.drillMenuId = '';
      _treeState.hpStep = 'menu';
    }else if(step === 'menu'){
      var activeB = buckets.find(function(b){ return b.id === _treeState.drillDapurId; }) || buckets[0];
      if(activeB && activeB.katOrder.length > 1){
        _treeState.hpStep = 'kategori';
      }else if(buckets.length > 1){
        _treeState.hpStep = 'dapur';
      }
    }else if(step === 'kategori'){
      if(buckets.length > 1){
        _treeState.hpStep = 'dapur';
      }
    }else if(step === 'bahan' || step === 'meja'){
      if(buckets.length > 1){
        _treeState.hpStep = 'dapur';
      }else{
        var only = buckets[0];
        if(only && only.katOrder.length > 1){
          _treeState.drillDapurId = only.id;
          _treeState.hpStep = 'kategori';
        }else{
          _treeState.drillDapurId = only ? only.id : '';
          _treeState.drillKategori = (only && only.katOrder[0]) ? only.katGroups[only.katOrder[0]].nama : '';
          _treeState.hpStep = 'menu';
        }
      }
    }
    _renderTree();
  }

  function cariPohonTempel(kind, query){
    var q = String(query || '');
    if(kind === 'bahan'){
      _treeState.searchBahan = q;
      _treeState.bahanLimit = 10;
    }else if(kind === 'meja'){
      _treeState.searchMeja = q;
      _treeState.mejaLimit = 10;
    }else{
      _treeState.searchMenu = q;
      _treeState.menuLimit = 10;
    }
    _renderTree({ skipSearchInputSync: true });
  }

  function lihatLagiPohonTempel(kind){
    if(kind === 'bahan'){
      _treeState.bahanLimit = (Number(_treeState.bahanLimit) || 10) + 10;
    }else if(kind === 'meja'){
      _treeState.mejaLimit = (Number(_treeState.mejaLimit) || 10) + 10;
    }else{
      _treeState.menuLimit = (Number(_treeState.menuLimit) || 10) + 10;
    }
    _renderTree();
  }

  async function _applyQuickClickTarget(target, discardPrev){
    if(!target) return;
    var ta = document.getElementById('tdInputArea');
    if(discardPrev && ta && _state.drafts && _state.jenis){
      ta.value = '';
      _state.drafts[_state.jenis] = '';
      if(_state.previewedByTab) _state.previewedByTab[_state.jenis] = false;
    }
    _treeState.selectedMenuId = String(target.menuId || '');
    _treeState.contextInfo = target.contextInfo || null;
    if(target.dapurId !== undefined && target.dapurId !== ''){
      _treeState.targetDapurId = String(target.dapurId);
    }
    if(target.kategori !== undefined && target.kategori !== ''){
      _treeState.targetKategori = String(target.kategori);
    }
    if(_isHpViewport()){
      _treeState.hpMode = 'input';
    }
    await pilihJenisTempelDaftar(target.jenis);
    if(ta) ta.value = target.draft;
    if(_state.drafts) _state.drafts[target.jenis] = target.draft;
    if(_state.previewedByTab) _state.previewedByTab[target.jenis] = false;
    _state.rows = [];
    _state.previewed = false;
    _state.showAllPreview = false;
    updateLineCountTempelDaftar();
    _syncHpModeUI();
    _syncMenuTargetControls();
    _renderTree();
    _syncTreeContextInfo();
    _renderPreview();
    if(ta){
      if(typeof ta.scrollIntoView === 'function'){
        try{ ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); }catch(_){ try{ ta.scrollIntoView(); }catch(__){} }
      }
      if(typeof ta.focus === 'function'){
        try{ ta.focus(); }catch(_){}
      }
    }
  }

  async function klikPohonKeTempel(actionIdx){
    var target = _treeState.actions[actionIdx];
    if(!target) return;
    var ta = document.getElementById('tdInputArea');
    var curText = ta ? String(ta.value || '').trim() : '';
    var nextText = String(target.draft || '').trim();
    if(curText && (_state.jenis !== target.jenis || curText !== nextText)){
      _treeState.pendingAction = target;
      _syncUnsavedGuardUI();
      var bar = document.getElementById('tdUnsavedGuardBar');
      if(bar && typeof bar.scrollIntoView === 'function'){
        try{ bar.scrollIntoView({ behavior: 'smooth', block: 'center' }); }catch(_){ try{ bar.scrollIntoView(); }catch(__){} }
      }
      return;
    }
    _treeState.pendingAction = null;
    _syncUnsavedGuardUI();
    await _applyQuickClickTarget(target, false);
  }

  async function konfirmasiUnsavedPohonTempel(choice){
    var target = _treeState.pendingAction;
    _treeState.pendingAction = null;
    _syncUnsavedGuardUI();
    if(choice === 'cancel' || !target) return;
    if(choice === 'discard'){
      await _applyQuickClickTarget(target, true);
      return;
    }
    if(choice === 'save'){
      if(!_state.previewed || !_state.rows.length){
        await pratinjauTempelDaftar();
      }
      var hasRed = _state.rows.some(function(r){ return !r.ok; });
      var hasReady = _state.rows.some(function(r){ return r.ok && r.action !== 'skip'; });
      if(!hasRed && hasReady){
        await simpanSemuaTempelDaftar();
        var ta = document.getElementById('tdInputArea');
        if(!ta || !String(ta.value || '').trim()){
          await _applyQuickClickTarget(target, false);
        }
      }
    }
  }

  async function _loadSingleMenuRecipe(menuId, force){
    var kode = _kode();
    var mid = String(menuId || '').trim();
    if(!kode || !mid || typeof apiPost !== 'function') return;
    if(!force && Array.isArray(_treeState.rincianByMenu[mid])) return;
    if(_treeState.loadingIds[mid]) return;
    _treeState.loadingIds[mid] = true;
    var changed = false;
    try{
      var res = await apiPost('/api/rincian/list', { kode_warung: kode, menu_id: mid });
      if(res && Array.isArray(res.rows)){
        _treeState.rincianByMenu[mid] = res.rows;
        changed = true;
      }
    }catch(_){}
    delete _treeState.loadingIds[mid];
    if(changed) _renderTree();
  }

  async function _loadVisibleTreeRecipes(force){
    var kode = _kode();
    if(!kode || typeof apiPost !== 'function') return;
    var openId = String(_treeState.drillMenuId || _treeState.openMenuId || '').trim();
    if(openId){
      await _loadSingleMenuRecipe(openId, force);
      return;
    }
    // Muat maksimal 10 menu pertama secara bertahap (batch 3), tidak pernah 200 request paralel sekaligus
    var allMenus = _getDedupedTreeMenus();
    var maxVisible = Math.min(10, allMenus.length);
    var toFetch = allMenus.slice(0, maxVisible).filter(function(m){
      var mid = m && m.id;
      if(!mid) return false;
      if(!force && Array.isArray(_treeState.rincianByMenu[mid])) return false;
      if(_treeState.loadingIds[mid]) return false;
      return true;
    });
    if(!toFetch.length) return;
    var changed = false;
    for(var i = 0; i < toFetch.length; i += 3){
      var chunk = toFetch.slice(i, i + 3);
      await Promise.all(chunk.map(async function(m){
        _treeState.loadingIds[m.id] = true;
        try{
          var res = await apiPost('/api/rincian/list', { kode_warung: kode, menu_id: m.id });
          if(res && Array.isArray(res.rows)){
            _treeState.rincianByMenu[m.id] = res.rows;
            changed = true;
          }
        }catch(_){}
        delete _treeState.loadingIds[m.id];
      }));
    }
    if(changed) _renderTree();
  }

  function pilihMenuPohonTempel(menuId){
    var id = String(menuId || '');
    _treeState.selectedMenuId = (_treeState.selectedMenuId === id) ? '' : id;
    _renderTree();
  }

  function tampilkanSemuaPohonTempel(){
    lihatLagiPohonTempel('menu');
  }

  function refreshBahasaTempelDaftar(){
    _renderTabs();
    _renderMetaText();
    _syncHpModeUI();
    _syncMenuTargetControls();
    _renderTree();
    _syncUnsavedGuardUI();
    _syncTreeContextInfo();
    if(_state.previewed){
      var ta = document.getElementById('tdInputArea');
      if(ta && ta.value.trim()){
        if(_state.jenis === 'menu') _state.rows = parseListMenu(ta.value);
        else if(_state.jenis === 'bahan') _state.rows = parseListBahan(ta.value);
        else if(_state.jenis === 'kategori') _state.rows = parseListKategori(ta.value);
        else if(_state.jenis === 'harga_modal') _state.rows = parseListHargaModal(ta.value);
        else if(_state.jenis === 'meja') _state.rows = parseListMeja(ta.value);
        else if(_state.jenis === 'varian') _state.rows = parseListVarian(ta.value);
        else if(_state.jenis === 'resep') _state.rows = parseListResep(ta.value);
      }
      _renderPreview();
    }
    _renderMetaNota();
    _renderPreviewNota();
    _renderMetaOpname();
    _renderPreviewOpname();
  }

  var _lastIsHpBreakpoint = null;
  function _bindTreeResizeWatcher(){
    if(typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    _lastIsHpBreakpoint = _isHpViewport();
    window.addEventListener('resize', function(){
      var nowHp = _isHpViewport();
      if(nowHp !== _lastIsHpBreakpoint){
        _lastIsHpBreakpoint = nowHp;
        _renderTree();
      }
    });
  }

  if(typeof window !== 'undefined'){
    window.bukaModalTempelDaftar = bukaModalTempelDaftar;
    window.tutupModalTempelDaftar = tutupModalTempelDaftar;
    window.pilihJenisTempelDaftar = pilihJenisTempelDaftar;
    window.salinContohTempelDaftar = salinContohTempelDaftar;
    window.pakaiContohTempelDaftar = pakaiContohTempelDaftar;
    window.bersihkanTempelDaftar = bersihkanTempelDaftar;
    window.pratinjauTempelDaftar = pratinjauTempelDaftar;
    window.simpanSemuaTempelDaftar = simpanSemuaTempelDaftar;
    window.setDupModeTempelDaftar = setDupModeTempelDaftar;
    window.ubahAksiDupMenuTempel = ubahAksiDupMenuTempel;
    window.toggleAutoTukarResepTempel = toggleAutoTukarResepTempel;
    window.toggleRowConvertResepTempel = toggleRowConvertResepTempel;
    window.togglePanelTempelNota = togglePanelTempelNota;
    window.onToggleAllowNewNota = onToggleAllowNewNota;
    window.pratinjauTempelNota = pratinjauTempelNota;
    window.terapkanTempelNota = terapkanTempelNota;
    window.togglePanelTempelOpname = togglePanelTempelOpname;
    window.pratinjauTempelOpname = pratinjauTempelOpname;
    window.terapkanTempelOpname = terapkanTempelOpname;
    window.refreshBahasaTempelDaftar = refreshBahasaTempelDaftar;
    window.updateLineCountTempelDaftar = updateLineCountTempelDaftar;
    window.updateLineCountNota = updateLineCountNota;
    window.updateLineCountOpname = updateLineCountOpname;
    window.buatBahanDariResepTempel = buatBahanDariResepTempel;
    window.buatBahanDariHargaModalTempel = buatBahanDariHargaModalTempel;
    window.tampilkanSemuaPratinjauTempel = tampilkanSemuaPratinjauTempel;
    window.pakaiItemSudahAdaTempel = pakaiItemSudahAdaTempel;
    window.ubahHargaBahanSudahAdaTempel = ubahHargaBahanSudahAdaTempel;
    window.pilihMenuPohonTempel = pilihMenuPohonTempel;
    window.tampilkanSemuaPohonTempel = tampilkanSemuaPohonTempel;
    window.renderPohonTempelDaftar = _renderTree;
    window.klikPohonKeTempel = klikPohonKeTempel;
    window.konfirmasiUnsavedPohonTempel = konfirmasiUnsavedPohonTempel;
    window.ubahTargetDapurTempelDaftar = ubahTargetDapurTempelDaftar;
    window.ubahTargetKategoriTempelDaftar = ubahTargetKategoriTempelDaftar;
    window.syncTargetDapurTempelDaftar = _syncMenuTargetControls;
    window.setModeHpTempelDaftar = setModeHpTempelDaftar;
    window.toggleLipatDapurPohon = toggleLipatDapurPohon;
    window.toggleLipatKategoriPohon = toggleLipatKategoriPohon;
    window.toggleLipatMenuPohon = toggleLipatMenuPohon;
    window.toggleLipatBahanPohon = toggleLipatBahanPohon;
    window.toggleLipatMejaPohon = toggleLipatMejaPohon;
    window.bukaLangkahDapurPohon = bukaLangkahDapurPohon;
    window.bukaLangkahKategoriPohon = bukaLangkahKategoriPohon;
    window.bukaLangkahMenuPohon = bukaLangkahMenuPohon;
    window.kembaliLangkahPohon = kembaliLangkahPohon;
    window.cariPohonTempel = cariPohonTempel;
    window.lihatLagiPohonTempel = lihatLagiPohonTempel;
    // Ekspor helper parser untuk uji otomatis
    window._tdParsers = {
      parseHargaTempel: parseHargaTempel,
      parseListMenu: parseListMenu,
      parseListBahan: parseListBahan,
      parseListKategori: parseListKategori,
      parseListHargaModal: parseListHargaModal,
      parseListMeja: parseListMeja,
      parseListVarian: parseListVarian,
      parseListResep: parseListResep,
      parseListPembelian: parseListPembelian,
      parseListOpname: parseListOpname,
      formatTeksPasteTempel: _formatTeksPasteTempel,
    };
    if(typeof document !== 'undefined'){
      if(document.readyState === 'loading' && typeof document.addEventListener === 'function'){
        document.addEventListener('DOMContentLoaded', function(){
          _bindPasteAutoFormat();
          _bindTreeResizeWatcher();
        });
      }else{
        _bindPasteAutoFormat();
        _bindTreeResizeWatcher();
      }
    }
  }
})();
