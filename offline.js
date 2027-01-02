// offline.js - Antrian order offline (ID unik OFFLINE-...), snapshot menu aman, status per order & backoff sync
(function(){
  var _syncing = false;
  var _retryTimer = null;
  var BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000, 16000];
  var MAX_AUTO_RETRIES = 5;
  var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var IDB_NAME = 'KasirMudahCacheDB';
  var IDB_STORE = 'snapshots';

  var VALID_ORDER_TRANSITIONS = {
    tunggu: ['baru', 'batal'],
    baru: ['masak', 'siap', 'antar', 'selesai', 'batal'],
    masak: ['siap', 'antar', 'selesai', 'batal'],
    siap: ['antar', 'selesai', 'batal'],
    antar: ['selesai', 'batal'],
    selesai: [],
    batal: []
  };

  function currentKode(){
    try{ return String((window.getKodeWarung ? window.getKodeWarung() : '') || '').trim().toUpperCase(); }catch(e){ return ''; }
  }
  function lsGet(key){
    try{ return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null; }catch(_){ return null; }
  }
  function lsSet(key, val){
    try{
      if(typeof localStorage !== 'undefined'){
        localStorage.setItem(key, val);
        return true;
      }
    }catch(_){}
    return false;
  }
  function lsRemove(key){
    try{ if(typeof localStorage !== 'undefined') localStorage.removeItem(key); }catch(_){}
  }

  function getQ(){
    try{
      var arr = JSON.parse(lsGet('km_offline_q') || '[]');
      return Array.isArray(arr) ? arr : [];
    }catch(e){
      return [];
    }
  }
  function setQ(q){
    lsSet('km_offline_q', JSON.stringify(Array.isArray(q) ? q : []));
  }

  function randomAlnum(len){
    var chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    var out = '';
    try{
      if(typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'){
        var buf = new Uint8Array(len);
        crypto.getRandomValues(buf);
        for(var i = 0; i < len; i++){
          out += chars.charAt(buf[i] % chars.length);
        }
        return out;
      }
    }catch(_){}
    for(var j = 0; j < len; j++){
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  // Format wajib: OFFLINE-{timestamp}-{random12} (34 karakter, aman untuk D1 & Appwrite <=36 karakter)
  function buatOfflineOrderId(){
    return 'OFFLINE-' + String(Date.now()) + '-' + randomAlnum(12);
  }
  function buatRowIdUnik(){
    return buatOfflineOrderId();
  }
  function buatQid(){
    return 'q_' + Date.now().toString(36) + '_' + randomAlnum(6);
  }

  function emitOfflineUpdated(detail){
    try{
      var ev;
      if(typeof CustomEvent === 'function'){
        ev = new CustomEvent('km-offline-updated', { detail: detail || {} });
      }else{
        ev = new Event('km-offline-updated');
        ev.detail = detail || {};
      }
      window.dispatchEvent(ev);
    }catch(_){}
  }

  function statusKey(kodeOverride){
    var k = String(kodeOverride || currentKode() || 'GLOBAL').trim().toUpperCase();
    return 'km_order_status_' + k;
  }
  function getStatusOrderMap(kodeOverride){
    try{
      var raw = JSON.parse(lsGet(statusKey(kodeOverride)) || '{}');
      if(!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      var now = Date.now();
      var cleaned = {};
      var changed = false;
      Object.keys(raw).forEach(function(id){
        var item = raw[id];
        if(!item || typeof item !== 'object'){ changed = true; return; }
        var ts = Number(item.updatedAt || item.at || 0);
        if(ts > 0 && (now - ts) > CACHE_TTL_MS){
          changed = true;
          return;
        }
        cleaned[id] = item;
      });
      if(changed) lsSet(statusKey(kodeOverride), JSON.stringify(cleaned));
      return cleaned;
    }catch(_){
      return {};
    }
  }
  function setStatusOrderLokal(rowId, status, info, kodeOverride){
    if(!rowId) return;
    try{
      var map = getStatusOrderMap(kodeOverride);
      var prev = map[rowId] || {};
      map[rowId] = Object.assign({}, prev, info || {}, {
        rowId: rowId,
        status: String(status || 'menunggu'),
        updatedAt: Date.now()
      });
      // Batasi maksimal 150 entri status agar localStorage tidak penuh
      var keys = Object.keys(map);
      if(keys.length > 150){
        keys.sort(function(a, b){ return (Number(map[a].updatedAt) || 0) - (Number(map[b].updatedAt) || 0); });
        for(var i = 0; i < keys.length - 150; i++){
          delete map[keys[i]];
        }
      }
      lsSet(statusKey(kodeOverride), JSON.stringify(map));
    }catch(_){}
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

  // IndexedDB helpers aman (fallback diam-diam bila diblokir/kuota penuh)
  function openIdb(){
    return new Promise(function(resolve){
      try{
        if(typeof indexedDB === 'undefined' || !indexedDB || typeof indexedDB.open !== 'function'){
          return resolve(null);
        }
        var req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function(){
          try{
            var db = req.result;
            if(!db.objectStoreNames.contains(IDB_STORE)){
              db.createObjectStore(IDB_STORE, { keyPath: 'key' });
            }
          }catch(_){}
        };
        req.onsuccess = function(){ resolve(req.result || null); };
        req.onerror = function(){ resolve(null); };
      }catch(_){
        resolve(null);
      }
    });
  }
  async function idbPutSnapshot(key, value){
    try{
      var db = await openIdb();
      if(!db) return false;
      return await new Promise(function(resolve){
        try{
          var tx = db.transaction(IDB_STORE, 'readwrite');
          var st = tx.objectStore(IDB_STORE);
          st.put(Object.assign({ key: key }, value));
          tx.oncomplete = function(){ try{ db.close(); }catch(_){} resolve(true); };
          tx.onerror = function(){ try{ db.close(); }catch(_){} resolve(false); };
        }catch(_){
          try{ db.close(); }catch(__){}
          resolve(false);
        }
      });
    }catch(_){
      return false;
    }
  }
  async function idbGetSnapshot(key){
    try{
      var db = await openIdb();
      if(!db) return null;
      return await new Promise(function(resolve){
        try{
          var tx = db.transaction(IDB_STORE, 'readonly');
          var st = tx.objectStore(IDB_STORE);
          var req = st.get(key);
          req.onsuccess = function(){ try{ db.close(); }catch(_){} resolve(req.result || null); };
          req.onerror = function(){ try{ db.close(); }catch(_){} resolve(null); };
        }catch(_){
          try{ db.close(); }catch(__){}
          resolve(null);
        }
      });
    }catch(_){
      return null;
    }
  }
  async function idbDeleteSnapshot(key){
    try{
      var db = await openIdb();
      if(!db) return false;
      return await new Promise(function(resolve){
        try{
          var tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(key);
          tx.oncomplete = function(){ try{ db.close(); }catch(_){} resolve(true); };
          tx.onerror = function(){ try{ db.close(); }catch(_){} resolve(false); };
        }catch(_){
          try{ db.close(); }catch(__){}
          resolve(false);
        }
      });
    }catch(_){
      return false;
    }
  }

  function pruneCacheLama(kodeOverride){
    try{
      if(typeof localStorage === 'undefined') return;
      var explicitKode = String(kodeOverride || currentKode() || '').trim().toUpperCase();
      lsRemove('km_cache_dapur_');
      if(explicitKode) lsRemove('km_cache_dapur_' + explicitKode);
      var now = Date.now();
      var prefixes = [
        'km_cache_menu',
        'km_cache_lisensi_',
        'km_cache_kasir_',
        'km_cache_pelayan_',
        'km_cache_bos_',
        'km_cache_dapur_'
      ];
      var keys = [];
      for(var i = 0; i < localStorage.length; i++){
        var k = localStorage.key(i);
        if(k) keys.push(k);
      }
      keys.forEach(function(k){
        if(k === 'km_cache_dapur_' || k.indexOf('km_cache_dapur_') === 0){
          // Aturan audit: Dapur TIDAK BOLEH cache order
          lsRemove(k);
          return;
        }
        var match = prefixes.some(function(p){ return k === p || k.indexOf(p) === 0; });
        if(!match) return;
        try{
          var parsed = JSON.parse(lsGet(k) || 'null');
          if(!parsed || typeof parsed !== 'object'){
            lsRemove(k);
            return;
          }
          var ts = Number(parsed.cachedAt || parsed.at || 0);
          if(ts > 0 && (now - ts) > CACHE_TTL_MS){
            lsRemove(k);
          }
        }catch(_){
          lsRemove(k);
        }
      });
      getStatusOrderMap(kodeOverride);
    }catch(_){}
  }

  function formatWaktuSnapshot(ts, tz){
    var n = Number(ts) || 0;
    if(!n) return '-';
    try{
      var zone = (tz || (window.getTimezoneWarung ? window.getTimezoneWarung() : '') || 'Asia/Kuala_Lumpur');
      var loc = (typeof window.getLocaleTanggalBahasa === 'function') ? window.getLocaleTanggalBahasa() : 'ms-MY';
      return new Date(n).toLocaleString(loc, {
        timeZone: zone,
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    }catch(_){
      try{
        return new Date(n).toISOString().slice(11, 16);
      }catch(__){
        return '-';
      }
    }
  }

  window.buatOfflineOrderId = buatOfflineOrderId;
  window.buatOrderRowId = buatOfflineOrderId;
  window.isAppwriteSudahAdaError = isAppwriteSudahAdaError;
  window.getOfflineBackoffDelay = getOfflineBackoffDelay;
  window.isValidOrderTransition = isValidOrderTransition;
  window.VALID_ORDER_TRANSITIONS = VALID_ORDER_TRANSITIONS;
  window.MAX_OFFLINE_RETRIES = MAX_AUTO_RETRIES;
  window.getStatusOrderMap = getStatusOrderMap;
  window.setStatusOrderLokal = setStatusOrderLokal;
  window.pruneCacheLama = pruneCacheLama;
  window.formatWaktuSnapshot = formatWaktuSnapshot;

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
      var reasonSelesai = 'Order sudah selesai di server';
      setStatusOrderLokal(id, 'konflik', {
        error: reasonSelesai,
        reason: 'selesai_locked',
        statusServer: 'selesai',
        statusLokal: String(data.status || '')
      });
      emitOfflineUpdated({ action: 'conflict', id: id, reason: 'selesai_locked' });
      return { ok: true, conflict: true, skipped: true, reason: 'selesai_locked' };
    }

    var baseMs = baseUpdatedAt ? Date.parse(baseUpdatedAt) : 0;
    var serverTs = String(serverRow.$updatedAt || serverRow.$createdAt || '');
    var serverMs = serverTs ? Date.parse(serverTs) : 0;
    var serverIsNewer = Boolean(baseMs > 0 && isFinite(baseMs) && serverMs > 0 && isFinite(serverMs) && serverMs > baseMs);

    if(!serverIsNewer){
      await updateRowFn(col, id, data, { expected_updated_at: serverTs || baseUpdatedAt || undefined });
      return { ok: true, applied: true };
    }

    // Server lebih baru dari waktu dasar enqueue
    if(col === 'orders' && Object.prototype.hasOwnProperty.call(data, 'status')){
      var keys = Object.keys(data);
      var statusOnly = keys.length === 1 && keys[0] === 'status';
      if(statusOnly && isValidOrderTransition(serverRow.status, data.status)){
        await updateRowFn(col, id, { status: data.status }, { expected_updated_at: serverTs || baseUpdatedAt || undefined });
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
    var reasonNewer = 'Server lebih baru';
    setStatusOrderLokal(id, 'konflik', {
      error: reasonNewer,
      reason: 'server_newer',
      statusServer: String(serverRow.status || ''),
      statusLokal: String((data && data.status) || '')
    });
    emitOfflineUpdated({ action: 'conflict', id: id, reason: 'server_newer' });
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
      if(!kode && stored.kedai) kode = String(stored.kedai).trim().toUpperCase();
    }
    var rowId = '';
    if(stored && typeof stored === 'object' && (stored._type === 'create' || (!stored._type && stored.meja))){
      var explicitId = stored._rowId || (!stored._type ? stored.rowId : '');
      if(explicitId){
        rowId = String(explicitId).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
        if(!/^[a-zA-Z0-9]/.test(rowId)) rowId = 'km' + rowId.slice(0, 34);
      }else{
        rowId = buatOfflineOrderId();
      }
      stored._rowId = rowId;
      if((!stored._col || stored._col === 'orders') && stored.menu){
        setStatusOrderLokal(rowId, 'menunggu', {
          menu: stored.menu,
          meja: stored.meja,
          qty: stored.qty,
          harga: stored.harga,
          total: stored.total
        }, kode);
      }
    }
    var entry = { _qid: buatQid(), order: stored, at: Date.now(), kedai: kode, retries: 0, nextRetryAt: 0 };
    if(rowId) entry.rowId = rowId;
    if(baseUpdatedAt) entry.baseUpdatedAt = baseUpdatedAt;
    q.push(entry);
    setQ(q);
    emitOfflineUpdated({ action: 'enqueue', count: q.length, rowId: rowId });
    return q.length;
  };
  window.jumlahOffline = function(){ return getQ().length; };
  window.getOfflineQueue = function(kodeOverride){
    var k = String(kodeOverride || currentKode() || '').trim().toUpperCase();
    return getQ().filter(function(it){
      if(!it) return false;
      if(k && it.kedai && String(it.kedai).trim().toUpperCase() !== k) return false;
      return true;
    });
  };

  function matchOfflineEntryId(entry, targetId){
    var tid = String(targetId || '').trim();
    if(!tid || !entry || typeof entry !== 'object') return false;
    var qid = entry._qid ? String(entry._qid).trim() : '';
    var rid = entry.rowId ? String(entry.rowId).trim() : '';
    var ordRid = (entry.order && typeof entry.order === 'object' && entry.order._rowId) ? String(entry.order._rowId).trim() : '';
    return qid === tid || rid === tid || ordRid === tid;
  }

  window.resetRetryOfflineItem = function(targetId){
    var tid = String(targetId || '').trim();
    if(!tid) return false;
    var q = getQ();
    if(!q.length) return false;
    var kode = currentKode();
    var changed = false;
    var matchedRowId = '';
    var matchedKode = kode;
    for(var i = 0; i < q.length; i++){
      var entry = q[i];
      if(!entry || !matchOfflineEntryId(entry, tid)) continue;
      var entryKode = entry.kedai ? String(entry.kedai).trim().toUpperCase() : kode;
      if(kode && entry.kedai && entryKode !== kode) continue;
      entry.retries = 0;
      entry.nextRetryAt = 0;
      entry.backoffMs = 0;
      delete entry.lastError;
      matchedRowId = entry.rowId || (entry.order && entry.order._rowId) || '';
      matchedKode = entryKode;
      changed = true;
      break;
    }
    if(!changed) return false;
    setQ(q);
    if(matchedRowId){
      setStatusOrderLokal(matchedRowId, 'menunggu', { error: '', retries: 0 }, matchedKode);
    }
    emitOfflineUpdated({ action: 'retry_reset', id: tid, rowId: matchedRowId });
    return true;
  };

  window.syncOffline = async function(kirimFn, opts){
    if(_syncing) return 0;
    var q = getQ();
    if(!q.length) return 0;
    if(typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
    _syncing = true;
    var respectBackoff = Boolean(opts && opts.respectBackoff);
    var onlyId = (opts && opts.onlyId) ? String(opts.onlyId).trim() : '';
    try{
      var kode = currentKode();
      var sisa = [];
      var terkirim = 0;
      var processedQids = {};
      var now = Date.now();
      for(var i=0;i<q.length;i++){
        var entry = q[i];
        if(entry && entry._qid) processedQids[entry._qid] = true;
        var entryKode = (entry && entry.kedai) ? String(entry.kedai).trim().toUpperCase() : kode;
        if(kode && entry && entry.kedai && entryKode !== kode){
          sisa.push(entry);
          continue;
        }
        if(onlyId && !matchOfflineEntryId(entry, onlyId)){
          sisa.push(entry);
          continue;
        }
        var curRetries = Number(entry && entry.retries) || 0;
        if(!onlyId && respectBackoff && (curRetries >= MAX_AUTO_RETRIES || (entry && entry.nextRetryAt && now < entry.nextRetryAt))){
          sisa.push(entry);
          continue;
        }
        var payload = null;
        try{
          var raw = (entry && entry.order !== undefined) ? entry.order : entry;
          payload = (raw && typeof raw === 'object') ? Object.assign({}, raw) : raw;
          if(payload && typeof payload === 'object'){
            if(entry && entry.baseUpdatedAt && !payload._baseUpdatedAt && !payload.baseUpdatedAt){
              payload._baseUpdatedAt = entry.baseUpdatedAt;
            }
            if(payload._type === 'create' || (!payload._type && payload.meja)){
              var stableId = payload._rowId || (entry && entry.rowId) || buatOfflineOrderId();
              payload._rowId = stableId;
              if(entry && typeof entry === 'object'){
                entry.rowId = stableId;
                if(entry.order && typeof entry.order === 'object') entry.order._rowId = stableId;
              }
            }
          }
          var res = await kirimFn(payload);
          if(res === false){
            sisa.push(entry);
            continue;
          }
          // Baik res === true atau { duplicateIgnored: true }, anggap terkirim dan hapus dari antrian
          if(entry && entry.rowId){
            setStatusOrderLokal(entry.rowId, 'terkirim', {
              duplicateIgnored: Boolean(res && typeof res === 'object' && res.duplicateIgnored)
            }, entryKode);
          }
          terkirim++;
        }catch(e){
          if(isAppwriteSudahAdaError(e)){
            if(entry && entry.rowId){
              setStatusOrderLokal(entry.rowId, 'terkirim', { duplicateIgnored: true }, entryKode);
            }
            terkirim++;
          }else{
            var errMsg = String((e && e.message) || e || 'Sync error').slice(0, 200);
            if(entry && typeof entry === 'object'){
              var nextRetry = (Number(entry.retries) || 0) + 1;
              var delay = getOfflineBackoffDelay(nextRetry);
              entry.retries = nextRetry;
              entry.backoffMs = delay === null ? 0 : delay;
              entry.nextRetryAt = Date.now() + (delay === null ? 3600000 : delay);
              entry.lastError = errMsg;
              if(entry.rowId){
                setStatusOrderLokal(
                  entry.rowId,
                  nextRetry >= MAX_AUTO_RETRIES ? 'gagal' : 'menunggu',
                  { error: errMsg, retries: nextRetry },
                  entryKode
                );
              }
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
      emitOfflineUpdated({ action: 'sync', sent: terkirim, remaining: sisa.length });
      return terkirim;
    }finally{
      _syncing = false;
    }
  };

  window.simpanCacheMenu = function(menus, mejas, opts){
    var cfg = opts || {};
    var kode = String(cfg.kode || currentKode() || '').trim().toUpperCase();
    var versiMenu = Number(cfg.versi_menu || cfg.versiMenu || 1) || 1;
    var snap = {
      menus: Array.isArray(menus) ? menus : [],
      mejas: Array.isArray(mejas) ? mejas : [],
      versi_menu: versiMenu,
      at: Date.now(),
      kedai: kode
    };
    try{
      if(kode) lsSet('km_cache_menu_' + kode, JSON.stringify(snap));
      lsSet('km_cache_menu', JSON.stringify(snap));
    }catch(_){}
    try{
      idbPutSnapshot('menu_' + (kode || 'GLOBAL'), snap);
    }catch(_){}
    return snap;
  };

  function validateMenuSnap(parsed, expectedKode){
    if(!parsed || typeof parsed !== 'object') return null;
    var ts = Number(parsed.at || 0);
    if(ts > 0 && (Date.now() - ts) > CACHE_TTL_MS){
      return null;
    }
    if(expectedKode && parsed.kedai && String(parsed.kedai).trim().toUpperCase() !== expectedKode){
      return null;
    }
    if(!Array.isArray(parsed.menus)) return null;
    return parsed;
  }

  window.ambilCacheMenu = function(kodeOverride){
    var kode = String(kodeOverride || currentKode() || '').trim().toUpperCase();
    try{
      if(kode){
        var rawK = lsGet('km_cache_menu_' + kode);
        if(rawK){
          var pK = validateMenuSnap(JSON.parse(rawK), kode);
          if(pK) return pK;
          lsRemove('km_cache_menu_' + kode);
        }
      }
      var rawG = lsGet('km_cache_menu');
      if(rawG){
        var pG = validateMenuSnap(JSON.parse(rawG), kode);
        if(pG) return pG;
        if(!kode) lsRemove('km_cache_menu');
      }
    }catch(_){}
    return null;
  };

  window.ambilCacheMenuAsync = async function(kodeOverride){
    var syncSnap = window.ambilCacheMenu(kodeOverride);
    if(syncSnap) return syncSnap;
    var kode = String(kodeOverride || currentKode() || '').trim().toUpperCase();
    try{
      var idbSnap = await idbGetSnapshot('menu_' + (kode || 'GLOBAL'));
      var valid = validateMenuSnap(idbSnap, kode);
      if(valid) return valid;
      if(idbSnap) await idbDeleteSnapshot('menu_' + (kode || 'GLOBAL'));
    }catch(_){}
    return null;
  };

  window.bersihkanSemuaCache = async function(kodeOverride){
    var kode = String(kodeOverride || currentKode() || '').trim().toUpperCase();
    var keysToClear = [
      'km_cache_menu',
      'km_cache_kasir_' + kode,
      'km_cache_pelayan_' + kode,
      'km_cache_bos_' + kode,
      'km_cache_dapur_' + kode,
      'km_cache_menu_' + kode,
      'km_menu_dapur_hist_' + kode,
      'km_order_status_' + kode
    ];
    keysToClear.forEach(function(k){ if(k && !k.endsWith('_')) lsRemove(k); });
    try{
      if(typeof localStorage !== 'undefined'){
        var all = [];
        for(var i = 0; i < localStorage.length; i++){
          var key = localStorage.key(i);
          if(key) all.push(key);
        }
        all.forEach(function(key){
          if(
            key === 'km_cache_menu' ||
            key.indexOf('km_cache_menu_') === 0 ||
            key.indexOf('km_cache_kasir_') === 0 ||
            key.indexOf('km_cache_pelayan_') === 0 ||
            key.indexOf('km_cache_bos_') === 0 ||
            key.indexOf('km_cache_dapur_') === 0 ||
            key.indexOf('km_order_status_') === 0
          ){
            if(!kode || key.endsWith('_' + kode) || key === 'km_cache_menu'){
              lsRemove(key);
            }
          }
        });
      }
    }catch(_){}
    try{
      await idbDeleteSnapshot('menu_' + (kode || 'GLOBAL'));
    }catch(_){}
    try{
      if(typeof caches !== 'undefined' && typeof caches.keys === 'function'){
        var cKeys = await caches.keys();
        await Promise.all(cKeys.map(function(ck){ return caches.delete(ck); }));
      }
    }catch(_){}
    try{
      if(typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.controller){
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_KM_CACHE' });
      }
    }catch(_){}
    emitOfflineUpdated({ action: 'cache_cleared', kode: kode });
    return true;
  };

  pruneCacheLama();
  window.addEventListener('online', function(){ window.dispatchEvent(new Event('km-sync')); });
})();
