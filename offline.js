// offline.js - antrian offline dengan mutex anti-double-sync
(function(){
  var _syncing = false;
  function currentKode(){
    try{ return (window.getKodeWarung ? window.getKodeWarung() : '') || ''; }catch(e){ return ''; }
  }
  function getQ(){ try{ return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); }catch(e){ return []; } }
  function setQ(q){ localStorage.setItem('km_offline_q', JSON.stringify(q)); }

  window.simpanOrderOffline = function(order){
    var q = getQ();
    var kode = currentKode();
    if(order && order.order && order.at && !order._type && !order.meja){
      if(kode && !order.kedai) order.kedai = kode;
      q.push(order);
    } else {
      q.push({ order: order, at: Date.now(), kedai: kode });
    }
    setQ(q);
    return q.length;
  };
  window.jumlahOffline = function(){ return getQ().length; };
  window.syncOffline = async function(kirimFn){
    if(_syncing) return 0;
    var q = getQ();
    if(!q.length) return 0;
    if(!navigator.onLine) return 0;
    _syncing = true;
    try{
      var kode = currentKode();
      var sisa = [];
      var terkirim = 0;
      for(var i=0;i<q.length;i++){
        var entry = q[i];
        if(kode && entry && entry.kedai && entry.kedai !== kode){
          sisa.push(entry);
          continue;
        }
        try{
          var payload = entry && entry.order !== undefined ? entry.order : entry;
          await kirimFn(payload);
          terkirim++;
        }catch(e){ sisa.push(entry); }
      }
      setQ(sisa);
      return terkirim;
    }finally{
      _syncing = false;
    }
  };
  window.simpanCacheMenu = function(menus, mejas){
    try{ localStorage.setItem('km_cache_menu', JSON.stringify({ menus: menus, mejas: mejas, at: Date.now() })); }catch(e){}
  };
  window.ambilCacheMenu = function(){
    try{ return JSON.parse(localStorage.getItem('km_cache_menu') || 'null'); }catch(e){ return null; }
  };
  window.addEventListener('online', function(){ window.dispatchEvent(new Event('km-sync')); });
})();
