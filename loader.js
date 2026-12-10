// loader.js v3 - 1 FILE SAJA yang pegang versi SDK
// Semua file lain (bos.html, kasir.html, dapur.html, pelayan.html, index.htm)
// cuma panggil loader.js ini saja, jangan taruh link SDK lagi di sana.
// Kalau Appwrite keluar versi baru, ubah cuma 1 baris di bawah ini saja.
(function(){
  // === 1 TEMPAT SAJA - UBAH DI SINI SAJA ===
  var SDK_URL = 'https://sdk.appwrite.io/web/30.0.0/sdk.min.js';
  // ===========================================

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function(){ reject(new Error('Gagal load ' + src)); };
      document.head.appendChild(s);
    });
  }

  async function start(){
    try{
      // 1. Appwrite - versi dari SDK_URL di atas saja
      await loadScript(SDK_URL);
      console.log('Appwrite loaded:', typeof Appwrite, 'TablesDB:', typeof Appwrite.TablesDB);
      if(!window.Appwrite || !Appwrite.TablesDB){
        throw new Error('TablesDB tidak ketemu di Appwrite. Cek koneksi / CDN. Versi: ' + SDK_URL);
      }

      // 2. Config + License
      await loadScript('config.js?v=9.8');
      await loadScript('license.js?v=9.8');

      // 3. Page bos.js / kasir.js dll
      var page = null;
      var scripts = document.getElementsByTagName('script');
      for(var i = scripts.length - 1; i >= 0; i--){
        if(scripts[i].getAttribute('data-page')){
          page = scripts[i].getAttribute('data-page');
          break;
        }
      }
      if(page) await loadScript(page);
    }catch(e){
      console.error(e);
      var el = document.getElementById('statusKonek');
      if(el) el.innerHTML = 'Gagal load: ' + e.message;
      else document.body.innerHTML = '<div style="padding:20px;font-family:sans-serif">Gagal load: ' + e.message + '<br><button onclick="location.reload()">Coba Lagi</button></div>';
    }
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
