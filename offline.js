// offline.js - antrian offline kelas dunia
// Cara pakai di kasir.js: kalau gagal kirim order karena offline, panggil window.simpanOrderOffline(order)
(function(){
  function getQ(){ try{ return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); }catch(e){ return []; } }
  function setQ(q){ localStorage.setItem('km_offline_q', JSON.stringify(q)); }
  window.simpanOrderOffline = function(order){
    var q = getQ(); q.push({ order: order, at: Date.now() }); setQ(q);
    return q.length;
  };
  window.jumlahOffline = function(){ return getQ().length; };
  window.syncOffline = async function(kirimFn){
    var q = getQ(); if(!q.length) return 0;
    if(!navigator.onLine) return 0;
    var sisa = [];
    for(var i=0;i<q.length;i++){
      try{ await kirimFn(q[i].order); }catch(e){ sisa.push(q[i]); }
    }
    setQ(sisa);
    return q.length - sisa.length;
  };
  // Simpan menu terakhir biar kasir tetap buka walau offline
  window.simpanCacheMenu = function(menus, mejas){
    try{ localStorage.setItem('km_cache_menu', JSON.stringify({ menus: menus, mejas: mejas, at: Date.now() })); }catch(e){}
  };
  window.ambilCacheMenu = function(){
    try{ return JSON.parse(localStorage.getItem('km_cache_menu') || 'null'); }catch(e){ return null; }
  };
  window.addEventListener('online', function(){ window.dispatchEvent(new Event('km-sync')); });
})();
