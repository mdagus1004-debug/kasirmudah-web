// offline.js - antrian offline dengan mutex anti-double-sync & conflict-aware sync (Tahap 3.1)
(function(){
  var _syncing = false;
  var _retryTimer = null;
  var BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000, 16000];
  var MAX_AUTO_RETRIES = 5;

  var VALID_ORDER_TRANSITIONS = {
    tunggu: ['baru', 'masak', 'siap', 'antar', 'selesai', 'batal'],
    baru: ['masak', 'siap', 'antar', 'selesai', 'batal'],
    masak: ['siap', 'antar', 'selesai', 'batal'],
    siap: ['antar', 'selesai', 'batal'],
    antar: ['selesai', 'batal'],
    selesai: [],
    batal: []
  };

  function currentKode(){
    try{ return (window.getKodeWarung ? window.getKodeWarung() : '') || ''; }catch(e){ return ''; }
  }
  function getQ(){ try{ var arr = JSON.parse(localStorage.getItem('km_offline_q') || '[]'); return Array.isArray(arr) ? arr : []; }catch(e){ return []; } }
  function setQ(q){ localStorage.setItem('km_offline_q', JSON.stringify(q)); }

  function buatRowIdUnik(){
    var rnd = Math.random().toString(36).slice(2, 10);
    var rnd2 = Math.random().toString(36).slice(2, 8);
    return ('km' + Date.now().toString(36) + rnd + rnd2).replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
  }
  function buatQid(){
    return 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  function isAppwriteSudahAdaError(err){
    if(!err) return false;
    if(err.code === 409 || err.status === 409) return true;
    var msg = String(err.message || err || '').toLowerCase();
    return msg.indexOf('already exists') !== -1 || msg.indexOf('duplicate') !== -1 || msg.indexOf('requested id') !== -1;
  }
  function getOfflineBackoffDelay(retries){
    var r = parseInt(retries, 10) || 0;
    if(r <= 0) return 0;
    if(r > MAX_AUTO_RETRIES) return null;
    return BACKOFF_DELAYS_MS[r - 1] || BACKOFF_DELAYS_MS[BACKOFF_DELAYS_MS.length - 1];
  }
  function isValidOrderTransition(fromStatus, toStatus){
    var f = String(fromStatus || '').trim().toLowerCase();
    var t = String(toStatus || '').trim().toLowerCase();
    if(!f || !t || f === t) return false;
    var allowed = VALID_ORDER_TRANSITIONS[f];
    return Array.isArray(allowed) ? allowed.indexOf(t) !== -1 : false;
  }
  function scheduleBackoffRetry(sisa){
    if(_retryTimer){ try{ clearTimeout(_retryTimer); }catch(_){} _retryTimer = null; }
    var soonest = 0;
    var now = Date.now();
    for(var i = 0; i < sisa.length; i++){
      var it = sisa[i];
      if(!it) continue;
      var r = Number(it.retries) || 0;
      if(r > 0 && r < MAX_AUTO_RETRIES && it.nextRetryAt){
        var wait = Math.max(250, it.nextRetryAt - now);
        if(!soonest || wait < soonest) soonest = wait;
      }
    }
    if(soonest > 0 && typeof setTimeout === 'function'){
      _retryTimer = setTimeout(function(){
        _retryTimer = null;
        try{
          var ev;
          if(typeof CustomEvent === 'function'){
            ev = new CustomEvent('km-sync', { detail: { respectBackoff: true } });
          }else{
            ev = new Event('km-sync');
            ev.detail = { respectBackoff: true };
          }
          window.dispatchEvent(ev);
        }catch(_){}
      }, soonest);
      if(_retryTimer && typeof _retryTimer.unref === 'function'){ _retryTimer.unref(); }
    }
  }

  window.buatOrderRowId = buatRowIdUnik;
  window.isAppwriteSudahAdaError = isAppwriteSudahAdaError;
  window.getOfflineBackoffDelay = getOfflineBackoffDelay;
  window.isValidOrderTransition = isValidOrderTransition;
  window.VALID_ORDER_TRANSITIONS = VALID_ORDER_TRANSITIONS;

  window.jalankanUpdOfflineDenganKonflik = async function(opts){
    var cfg = opts || {};
    var col = cfg.col;
    var id = cfg.id;
    var data = (cfg.data && typeof cfg.data === 'object') ? Object.assign({}, cfg.data) : {};
    var baseUpdatedAt = String(cfg.baseUpdatedAt || '');
    var getRowFn = cfg.getRowFn;
    var updateRowFn = cfg.updateRowFn;
    var logKonflikFn = cfg.logKonflikFn;

    if(!col || !id || typeof updateRowFn !== 'function') return { ok: false, reason: 'invalid_args' };

    var serverRow = null;
    if(typeof getRowFn === 'function'){
      try{
        serverRow = await getRowFn(col, id);
      }catch(errGet){
        var msg = String((errGet && errGet.message) || '');
        if((errGet && (errGet.code === 404 || errGet.status === 404)) || /not found/i.test(msg)){
          return { ok: true, skipped: true, reason: 'not_found' };
        }
        throw errGet;
      }
    }

    if(!serverRow){
      return { ok: true, skipped: true, reason: 'not_found' };
    }

    // Proteksi lock status 'selesai' dari server
    if(col === 'orders' && String(serverRow.status || '').toLowerCase() === 'selesai' && Object.prototype.hasOwnProperty.call(data, 'status') && String(data.status || '').toLowerCase() !== 'selesai'){
      if(typeof logKonflikFn === 'function'){
        try{
          await logKonflikFn(
            'Konflik update ditolak: order ' + id + ' sudah selesai di server (mencoba ubah ke ' + data.status + ')',
            'selesai',
            String(data.status || '')
          );
        }catch(_){}
      }
      return { ok: true, conflict: true, skipped: true, reason: 'selesai_locked' };
    }

    var baseMs = baseUpdatedAt ? Date.parse(baseUpdatedAt) : 0;
    var serverTs = String(serverRow.$updatedAt || serverRow.$createdAt || '');
    var serverMs = serverTs ? Date.parse(serverTs) : 0;
    var serverIsNewer = Boolean(baseMs > 0 && isFinite(baseMs) && serverMs > 0 && isFinite(serverMs) && serverMs > baseMs);

    if(!serverIsNewer){
      await updateRowFn(col, id, data);
      return { ok: true, applied: true };
    }

    // Server lebih baru dari waktu dasar enqueue
    if(col === 'orders' && Object.prototype.hasOwnProperty.call(data, 'status')){
      var keys = Object.keys(data);
      var statusOnly = keys.length === 1 && keys[0] === 'status';
      if(statusOnly && isValidOrderTransition(serverRow.status, data.status)){
        await updateRowFn(col, id, { status: data.status });
        return { ok: true, applied: true, mergedStatus: true };
      }
    }

    // Selain transisi status valid: catat KONFLIK di logs dan lewati aman
    if(typeof logKonflikFn === 'function'){
      try{
        var summaryFields = Object.keys(data).join(',');
        await logKonflikFn(
          'Konflik ' + col + '/' + id + ' dilewati (server $updatedAt=' + serverTs + ' > base=' + baseUpdatedAt + ', field=' + summaryFields + ', statusServer=' + (serverRow.status || '-') + ')',
          String(serverRow.status || baseUpdatedAt || ''),
          String((data && data.status) || summaryFields || '')
        );
      }catch(_){}
    }
    return { ok: true, conflict: true, skipped: true, reason: 'server_newer' };
  };

  window.simpanOrderOffline = function(payload){
    var q = getQ();
    var kode = currentKode();
    var stored = (payload && typeof payload === 'object') ? Object.assign({}, payload) : payload;
    var baseUpdatedAt = '';
    if(stored && typeof stored === 'object'){
      baseUpdatedAt = String(stored.baseUpdatedAt || stored._baseUpdatedAt || '');
      delete stored._baseUpdatedAt;
    }
    var rowId = '';
    if(stored && typeof stored === 'object' && (stored._type === 'create' || (!stored._type && stored.meja))){
      rowId = String(stored._rowId || (!stored._type ? stored.rowId : '') || buatRowIdUnik()).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
      if(!/^[a-zA-Z0-9]/.test(rowId)) rowId = 'km' + rowId.slice(0, 34);
      stored._rowId = rowId;
    }
    var entry = { _qid: buatQid(), order: stored, at: Date.now(), kedai: kode, retries: 0, nextRetryAt: 0 };
    if(rowId) entry.rowId = rowId;
    if(baseUpdatedAt) entry.baseUpdatedAt = baseUpdatedAt;
    q.push(entry);
    setQ(q);
    return q.length;
  };
  window.jumlahOffline = function(){ return getQ().length; };
  window.syncOffline = async function(kirimFn, opts){
    if(_syncing) return 0;
    var q = getQ();
    if(!q.length) return 0;
    if(!navigator.onLine) return 0;
    _syncing = true;
    var respectBackoff = Boolean(opts && opts.respectBackoff);
    try{
      var kode = currentKode();
      var sisa = [];
      var terkirim = 0;
      var processedQids = {};
      var now = Date.now();
      for(var i=0;i<q.length;i++){
        var entry = q[i];
        if(entry && entry._qid) processedQids[entry._qid] = true;
        if(kode && entry && entry.kedai && entry.kedai !== kode){
          sisa.push(entry);
          continue;
        }
        var curRetries = Number(entry && entry.retries) || 0;
        if(respectBackoff && (curRetries >= MAX_AUTO_RETRIES || (entry && entry.nextRetryAt && now < entry.nextRetryAt))){
          sisa.push(entry);
          continue;
        }
        try{
          var raw = (entry && entry.order !== undefined) ? entry.order : entry;
          var payload = (raw && typeof raw === 'object') ? Object.assign({}, raw) : raw;
          if(payload && typeof payload === 'object'){
            if(entry && entry.baseUpdatedAt && !payload._baseUpdatedAt && !payload.baseUpdatedAt){
              payload._baseUpdatedAt = entry.baseUpdatedAt;
            }
            if(payload._type === 'create' || (!payload._type && payload.meja)){
              var stableId = payload._rowId || (entry && entry.rowId) || buatRowIdUnik();
              payload._rowId = stableId;
              if(entry && typeof entry === 'object'){
                entry.rowId = stableId;
                if(entry.order && typeof entry.order === 'object') entry.order._rowId = stableId;
              }
            }
          }
          var res = await kirimFn(payload);
          if(res === false){
            // Item tak dikenal tetap disimpan tanpa dihapus diam-diam
            sisa.push(entry);
            continue;
          }
          terkirim++;
        }catch(e){
          if(isAppwriteSudahAdaError(e)){
            terkirim++;
          }else{
            if(entry && typeof entry === 'object'){
              var nextRetry = (Number(entry.retries) || 0) + 1;
              var delay = getOfflineBackoffDelay(nextRetry);
              entry.retries = nextRetry;
              entry.backoffMs = delay === null ? 0 : delay;
              entry.nextRetryAt = Date.now() + (delay === null ? 3600000 : delay);
              entry.lastError = String((e && e.message) || e || 'Sync error').slice(0, 200);
            }
            sisa.push(entry);
          }
        }
      }
      // Gabungkan item baru yang mungkin masuk saat sync berjalan async
      var latestQ = getQ();
      for(var j = 0; j < latestQ.length; j++){
        var extra = latestQ[j];
        if(extra && extra._qid && !processedQids[extra._qid]){
          sisa.push(extra);
        }
      }
      setQ(sisa);
      scheduleBackoffRetry(sisa);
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
