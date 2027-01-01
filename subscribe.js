(function (root) {
  'use strict';

  var activeOpts = null;
  var stopped = true;
  var ws = null;
  var connecting = false;
  var connGen = 0;
  var attempt = 0;
  var lastSeq = 0;
  var syncInFlight = false;
  var pendingSyncScope = '';
  var queuedWhileInFlight = '';
  var eventQueue = [];

  var reconnectTimer = null;
  var syncDebounceTimer = null;
  var renderTimer = null;
  var fallbackTimer = null;
  var pingTimer = null;
  var pongWatchdogTimer = null;

  var onlineHandler = null;
  var visibilityHandler = null;

  function readToken() {
    if (!activeOpts) return '';
    try {
      if (typeof activeOpts.token === 'function') return String(activeOpts.token() || '');
      return String(activeOpts.token || '');
    } catch (_) {
      return '';
    }
  }

  function resolveStatusEl() {
    if (!activeOpts || !activeOpts.statusEl) return null;
    if (typeof activeOpts.statusEl === 'object') return activeOpts.statusEl;
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(String(activeOpts.statusEl));
    }
    return null;
  }

  function setStatus(state) {
    var el = resolveStatusEl();
    if (!el) return;
    if (state === 'open') {
      el.innerHTML = 'Realtime: <span class="dot on"></span> nyambung';
    } else if (state === 'reconnecting') {
      el.innerHTML = 'Realtime: <span class="dot"></span> menyambung ulang\u2026';
    } else {
      el.innerHTML = 'Realtime: <span class="dot"></span> putus';
    }
  }

  function mergeScope(a, b) {
    if (a === 'all' || b === 'all') return 'all';
    if ((a === 'menus' && b === 'orders') || (a === 'orders' && b === 'menus')) return 'om';
    if (a === 'om' || b === 'om') return 'om';
    return b || a || 'om';
  }

  function clearHeartbeat() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (pongWatchdogTimer) {
      clearTimeout(pongWatchdogTimer);
      pongWatchdogTimer = null;
    }
  }

  function clearFallback() {
    if (fallbackTimer) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
  }

  function isWsOpen() {
    return !!(ws && ws.readyState === 1);
  }

  async function runSync(scope) {
    if (stopped || !activeOpts) return;
    var targetScope = scope || 'om';
    if (syncInFlight) {
      queuedWhileInFlight = mergeScope(queuedWhileInFlight, targetScope);
      return;
    }
    syncInFlight = true;
    try {
      if (typeof activeOpts.sync === 'function') {
        await activeOpts.sync(targetScope);
      }
    } catch (_) {
    } finally {
      syncInFlight = false;
      if (!stopped && queuedWhileInFlight) {
        var nextScope = queuedWhileInFlight;
        queuedWhileInFlight = '';
        runSync(nextScope);
      }
    }
  }

  function scheduleSync(scope) {
    if (stopped || !activeOpts) return;
    pendingSyncScope = mergeScope(pendingSyncScope, scope || 'om');
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(function () {
      syncDebounceTimer = null;
      var sc = pendingSyncScope || 'om';
      pendingSyncScope = '';
      runSync(sc);
    }, 400);
  }

  function ensureFallback() {
    if (stopped || fallbackTimer || isWsOpen()) return;
    fallbackTimer = setInterval(function () {
      if (stopped || !activeOpts) return;
      if (isWsOpen()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!readToken()) return;
      runSync('om');
    }, 60000);
  }

  function scheduleEventFlush() {
    if (stopped || !activeOpts) return;
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(function () {
      renderTimer = null;
      if (stopped || !activeOpts) {
        eventQueue.length = 0;
        return;
      }
      var batch = eventQueue.splice(0, eventQueue.length);
      for (var i = 0; i < batch.length; i++) {
        try {
          if (typeof activeOpts.applyEvent === 'function') {
            activeOpts.applyEvent(batch[i], scheduleSync, {
              batch: true,
              isLast: i === batch.length - 1,
              index: i,
              length: batch.length
            });
          }
        } catch (_) {}
      }
    }, 150);
  }

  function scheduleReconnect() {
    if (stopped || !activeOpts) return;
    ensureFallback();
    if (reconnectTimer) return;
    if (!readToken()) {
      setStatus('putus');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('putus');
      return;
    }
    setStatus('reconnecting');
    var delay = 30000;
    try {
      var failCount = attempt + 1;
      var jitter = Math.floor(Math.random() * 1000);
      if (failCount <= 10) {
        var baseDelay = Math.min(30000, 1000 * Math.pow(2, attempt));
        delay = Math.min(30000, baseDelay + jitter);
      } else if (failCount === 11) {
        delay = Math.min(300000, 120000 + jitter);
      } else {
        delay = 300000;
      }
    } catch (_) {
      delay = 30000;
    }
    attempt += 1;
    reconnectTimer = setTimeout(function () {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function buildWsUrl(ticket) {
    var proto = 'ws://';
    var host = 'localhost:3000';
    if (typeof location !== 'undefined') {
      if (location.protocol === 'https:') proto = 'wss://';
      if (location.host) host = location.host;
      else if (location.origin) host = String(location.origin).replace(/^https?:\/\//, '');
    }
    return proto + host + '/api/subscribe?kode=' + encodeURIComponent((activeOpts && activeOpts.kode) || '') + '&ticket=' + encodeURIComponent(ticket);
  }

  async function connect() {
    if (stopped || !activeOpts) return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    var tok = readToken();
    if (!tok) {
      setStatus('putus');
      ensureFallback();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('putus');
      ensureFallback();
      return;
    }
    var WsCtor = (typeof WebSocket !== 'undefined') ? WebSocket : (root && root.WebSocket);
    if (typeof WsCtor !== 'function') {
      setStatus('putus');
      ensureFallback();
      return;
    }
    if (typeof fetch !== 'function') {
      setStatus('putus');
      ensureFallback();
      return;
    }
    if (connecting) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

    connecting = true;
    var myGen = connGen;
    var myOpts = activeOpts;
    var ticket = '';
    try {
      var res = await fetch('/api/subscribe-ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + tok,
          'X-Shop-Token': tok,
        },
        body: JSON.stringify({ kode_warung: (myOpts && myOpts.kode) || '' }),
      });
      if (stopped || connGen !== myGen || activeOpts !== myOpts) return;
      var data = await res.json().catch(function () { return {}; });
      if (res.status === 401 || res.status === 403) {
        if (connGen === myGen) connecting = false;
        setStatus('putus');
        return;
      }
      if (!res.ok || !data || data.ok === false || !data.ticket) {
        if (connGen === myGen) connecting = false;
        scheduleReconnect();
        return;
      }
      ticket = String(data.ticket);
    } catch (_) {
      if (connGen === myGen) connecting = false;
      if (!stopped && connGen === myGen && activeOpts === myOpts) {
        scheduleReconnect();
      }
      return;
    }
    if (stopped || connGen !== myGen || activeOpts !== myOpts) return;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
      connecting = false;
      return;
    }

    var sock;
    try {
      sock = new WsCtor(buildWsUrl(ticket));
    } catch (_) {
      connecting = false;
      ws = null;
      scheduleReconnect();
      return;
    }
    connecting = false;
    ws = sock;
    var disconnectedHandled = false;

    function handleDisconnect() {
      if (disconnectedHandled || sock !== ws) return;
      disconnectedHandled = true;
      clearHeartbeat();
      ws = null;
      if (!stopped) scheduleReconnect();
    }

    sock.onopen = function () {
      if (stopped || sock !== ws) return;
      attempt = 0;
      clearFallback();
      setStatus('open');
      clearHeartbeat();
      pingTimer = setInterval(function () {
        if (stopped || !ws || ws !== sock || ws.readyState !== 1) return;
        try {
          ws.send('ping');
        } catch (_) {
          return;
        }
        if (!pongWatchdogTimer) {
          pongWatchdogTimer = setTimeout(function () {
            pongWatchdogTimer = null;
            if (stopped || !ws || ws !== sock) return;
            clearHeartbeat();
            try { sock.close(4000, 'pong-timeout'); } catch (_) {}
            handleDisconnect();
          }, 15000);
        }
      }, 30000);
      scheduleSync('om');
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
        try { window.dispatchEvent(new Event('km-sync')); } catch (_) {}
      }
    };

    sock.onmessage = function (msgEv) {
      if (stopped || sock !== ws) return;
      var raw = msgEv ? msgEv.data : '';
      if (raw === 'pong') {
        if (pongWatchdogTimer) {
          clearTimeout(pongWatchdogTimer);
          pongWatchdogTimer = null;
        }
        return;
      }
      var ev = null;
      try {
        ev = typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch (_) {
        return;
      }
      if (!ev || typeof ev !== 'object' || !ev.type) return;

      if (ev.seq !== undefined && ev.seq !== null) {
        var seq = Number(ev.seq);
        if (isFinite(seq) && seq > 0) {
          if (seq <= lastSeq) return;
          var hadGap = lastSeq > 0 && seq > lastSeq + 1;
          lastSeq = seq;
          if (hadGap) {
            if (renderTimer) {
              clearTimeout(renderTimer);
              renderTimer = null;
            }
            eventQueue.length = 0;
            scheduleSync('om');
            return;
          }
        }
      }

      eventQueue.push(ev);
      scheduleEventFlush();
    };

    sock.onerror = function () {
      if (stopped || sock !== ws) return;
      if (sock.readyState !== 0 && sock.readyState !== 1) {
        handleDisconnect();
      }
    };

    sock.onclose = function () {
      handleDisconnect();
    };
  }

  function stop() {
    stopped = true;
    connecting = false;
    connGen += 1;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (syncDebounceTimer) { clearTimeout(syncDebounceTimer); syncDebounceTimer = null; }
    if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
    clearFallback();
    clearHeartbeat();
    pendingSyncScope = '';
    queuedWhileInFlight = '';
    eventQueue.length = 0;

    if (onlineHandler && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      try { window.removeEventListener('online', onlineHandler); } catch (_) {}
    }
    onlineHandler = null;

    if (visibilityHandler && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      try { document.removeEventListener('visibilitychange', visibilityHandler); } catch (_) {}
    }
    visibilityHandler = null;

    if (ws) {
      var prevWs = ws;
      ws = null;
      prevWs.onopen = null;
      prevWs.onmessage = null;
      prevWs.onerror = null;
      prevWs.onclose = null;
      try { prevWs.close(); } catch (_) {}
    }
    if (activeOpts) {
      setStatus('putus');
      activeOpts = null;
    }
    attempt = 0;
    lastSeq = 0;
    syncInFlight = false;
  }

  function start(opts) {
    stop();
    activeOpts = opts || {};
    stopped = false;
    attempt = 0;
    lastSeq = 0;
    syncInFlight = false;
    pendingSyncScope = '';
    queuedWhileInFlight = '';
    eventQueue.length = 0;

    onlineHandler = function () {
      if (stopped) return;
      attempt = 0;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      connect();
      scheduleSync('om');
    };

    visibilityHandler = function () {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        if (!isWsOpen()) {
          attempt = 0;
          if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }
          connect();
        }
        scheduleSync('om');
      }
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', onlineHandler);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', visibilityHandler);
    }

    connect();
  }

  var api = { start: start, stop: stop };
  if (typeof window !== 'undefined') window.KMSubscribe = api;
  if (root && root !== window) root.KMSubscribe = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
