// loader.js v1 - 1 tempat untuk atur versi Appwrite
// Cara pakai di HTML:
// <script src="loader.js?v=1" data-page="dashboard.js?v=9.8"></script>

(function(){
  var APPWRITE_VERSION = '17.0.0';
  var VER = '9.8';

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
    var pageJs = document.currentScript && document.currentScript.getAttribute('data-page');
    try{
      // 1. Load Appwrite dulu
      await loadScript('https://cdn.jsdelivr.net/npm/appwrite@' + APPWRITE_VERSION);
      // 2. Baru load config + license
      await loadScript('config.js?v=' + VER);
      await loadScript('license.js?v=' + VER);
      // 3. Terakhir load JS halaman itu
      if(pageJs){
        await loadScript(pageJs);
      }
    }catch(e){
      console.log('Loader gagal:', e.message);
      var el = document.getElementById('statusKonek');
      if(el) el.innerHTML = 'Gagal load: ' + e.message;
    }
  }

  start();
})();
