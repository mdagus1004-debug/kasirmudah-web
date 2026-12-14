// offline.js - antrian offline dengan mutex anti-double-sync
(function(){
  var _syncing = false;
  function currentKode(){
    try{ return (window.getKodeWarung ? window.getKodeWarung() : '') || ''; }catch(e){ return ''; }
  }
  function getQ(){ try{ return JSON.parse(localStorage.getItem('km_offline_q') || '[]'); }catch(e){ return []; } }
  function setQ(q){ localStorage.setItem('km_offline_q', JSON.stringify(q)); }

  function buatRowIdUnik(){
    var rnd = Math.random().toString(36).slice(2, 10);
    var rnd2 = Math.random().toString(36).slice(2, 8);
    return ('km' + Date.now().toString(36) + rnd + rnd2).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
  }
  function isAppwriteSudahAdaError(err){
    if(!err) return false;
    if(err.code === 409 || err.status === 409) return true;
    var msg = String(err.message || err || '').toLowerCase();
    return msg.indexOf('already exists') !== -1 || msg.indexOf('duplicate') !== -1 || msg.indexOf('requested id') !== -1;
  }
  window.buatOrderRowId = buatRowIdUnik;
  window.isAppwriteSudahAdaError = isAppwriteSudahAdaError;

  window.simpanOrderOffline = function(payload){
    var q = getQ();
    var kode = currentKode();
    var stored = (payload && typeof payload === 'object') ? Object.assign({}, payload) : payload;
    var rowId = '';
    if(stored && typeof stored === 'object' && (stored._type === 'create' || (!stored._type && stored.meja))){
      rowId = String(stored._rowId || (!stored._type ? stored.rowId : '') || buatRowIdUnik()).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
      if(!/^[a-zA-Z0-9]/.test(rowId)) rowId = 'km' + rowId.slice(0, 34);
      stored._rowId = rowId;
    }
    var entry = { order: stored, at: Date.now(), kedai: kode };
    if(rowId) entry.rowId = rowId;
    q.push(entry);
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
          var raw = (entry && entry.order !== undefined) ? entry.order : entry;
          var payload = (raw && typeof raw === 'object') ? Object.assign({}, raw) : raw;
          if(payload && typeof payload === 'object' && (payload._type === 'create' || (!payload._type && payload.meja))){
            var stableId = payload._rowId || (entry && entry.rowId) || buatRowIdUnik();
            payload._rowId = stableId;
            if(entry && typeof entry === 'object'){
              entry.rowId = stableId;
              if(entry.order && typeof entry.order === 'object') entry.order._rowId = stableId;
            }
          }
          var res = await kirimFn(payload);
          if(res === false){
            sisa.push(entry);
            continue;
          }
          terkirim++;
        }catch(e){
          if(isAppwriteSudahAdaError(e)){
            terkirim++;
          }else{
            sisa.push(entry);
          }
        }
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
