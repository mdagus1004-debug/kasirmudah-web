// loader.js v2 - load Appwrite 17 dulu, baru config, license, baru page
(function(){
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
      // 1. Appwrite 17 - ini yang ada TablesDB
      await loadScript('https://sdk.appwrite.io/web/19.0.0/sdk.min.js');
      console.log('Appwrite loaded:', typeof Appwrite, 'TablesDB:', typeof Appwrite.TablesDB);
      if(!window.Appwrite || !Appwrite.TablesDB){
        throw new Error('TablesDB tidak ketemu di Appwrite 17. Cek koneksi / CDN.');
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
