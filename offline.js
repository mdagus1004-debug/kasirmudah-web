// offline.js - antrian offline dengan mutex anti-double-sync
(function(){
  var _syncing = false;
  function getQ(){ try{ return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); }catch(e){ return []; } }
  function setQ(q){ localStorage.setItem('km_offline_q', JSON.stringify(q)); }

  window.simpanOrderOffline = function(order){
    var q = getQ();
    if(order && order.order && order.at && !order._type && !order.meja) q.push(order);
    else q.push({ order: order, at: Date.now() });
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
      var sisa = [];
      for(var i=0;i<q.length;i++){
        try{ await kirimFn(q[i].order !== undefined ? q[i].order : q[i]); }
        catch(e){ sisa.push(q[i]); }
      }
      setQ(sisa);
      return q.length - sisa.length;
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
