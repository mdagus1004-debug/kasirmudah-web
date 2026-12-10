// loader.js v4 - 1 FILE SAJA yang pegang SDK + KUNCI LISENSI
(function(){
  var SDK_URL = 'https://sdk.appwrite.io/web/30.0.0/sdk.min.js';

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
      // 1. Appwrite SDK
      await loadScript(SDK_URL);
      if(!window.Appwrite || !Appwrite.TablesDB){
        throw new Error('TablesDB tidak ketemu. Cek CDN. Versi: ' + SDK_URL);
      }

      // 2. Config + License - 1 jalur
      await loadScript('config.js?v=9.8');
      await loadScript('license.js?v=9.8');

      // 3. KUNCI LISENSI - WAJIB, SEBELUM BUKA HALAMAN APAPUN
      // Kalau index.html, jangan kunci, karena di situlah tempat masukkan kode
      var isIndex = window.location.pathname.includes('index.html') || window.location.pathname === '/' || window.location.pathname.endsWith('/');
      if(!isIndex){
        var lic = await window.wajibLisensi();
        if(!lic) return; // sudah ditendang ke index.html oleh wajibLisensi
      }

      // 4. Page bos.js / kasir.js dll - baru boleh jalan kalau lolos lisensi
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
