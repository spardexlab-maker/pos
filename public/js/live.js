// ==================== LIVE SYNC BETWEEN CASHIER TERMINALS ====================
// One Server-Sent Events stream per terminal. The main computer (server) pushes:
//   stock     -> new stock values after a sale / return on ANY terminal
//   catalog   -> products / categories changed (reload product grid)
//   settings  -> store settings changed
//   reload    -> database restored: reload the whole app
//   terminals -> number of connected terminals changed
const LiveSync = {
  es: null,
  online: false,
  everConnected: false,
  retryTimer: null,
  catalogTimer: null,
  terminalsCount: 0,
  stopped: true
};

function setLiveStatus(online, text) {
  LiveSync.online = online;
  const chip = document.getElementById('liveStatusChip');
  const label = document.getElementById('liveStatusText');
  if (chip) {
    chip.classList.toggle('online', online);
    chip.classList.toggle('offline', !online);
  }
  if (label) label.textContent = text;
  document.getElementById('offlineBanner')?.classList.toggle('hidden', online || !LiveSync.everConnected);
  const checkoutBtn = document.getElementById('checkoutBtn');
  if (checkoutBtn) checkoutBtn.classList.toggle('is-offline', !online && LiveSync.everConnected);
}

function liveOnlineText() {
  const name = getTerminalName();
  const n = LiveSync.terminalsCount;
  return n > 1 ? `متصل • ${name} • ${n} أجهزة` : `متصل • ${name}`;
}

function stopLiveSync() {
  LiveSync.stopped = true;
  clearTimeout(LiveSync.retryTimer);
  if (LiveSync.es) { try { LiveSync.es.close(); } catch { /* ignore */ } }
  LiveSync.es = null;
}

function startLiveSync() {
  if (!window.AppState.token || typeof EventSource === 'undefined') return;
  stopLiveSync();
  LiveSync.stopped = false;
  const url = `/api/events?token=${encodeURIComponent(window.AppState.token)}&terminal=${encodeURIComponent(getTerminalName())}`;
  const es = new EventSource(url);
  LiveSync.es = es;

  es.addEventListener('hello', () => {
    const wasOffline = LiveSync.everConnected && !LiveSync.online;
    LiveSync.everConnected = true;
    setLiveStatus(true, liveOnlineText());
    if (wasOffline) {
      showToast('تمت إعادة الاتصال بالجهاز الرئيسي ✔', 'success');
      // We may have missed updates while offline: refresh everything once
      scheduleCatalogRefresh(200);
      if (typeof refreshAlerts === 'function') refreshAlerts();
    }
  });

  es.addEventListener('terminals', (e) => {
    try { LiveSync.terminalsCount = JSON.parse(e.data).count || 0; } catch { /* ignore */ }
    if (LiveSync.online) setLiveStatus(true, liveOnlineText());
    if (window.AppState.currentView === 'settings' && typeof loadNetworkTab === 'function') loadNetworkTab();
  });

  es.addEventListener('stock', (e) => {
    try {
      const data = JSON.parse(e.data);
      if (typeof applyStockUpdates === 'function') applyStockUpdates(data.updates || []);
    } catch { /* ignore */ }
  });

  es.addEventListener('catalog', () => scheduleCatalogRefresh(1200));

  es.addEventListener('settings', async () => {
    try {
      window.AppState.settings = await apiRequest('/api/settings');
      updateStoreBranding(window.AppState.settings);
      if (window.AppState.currentView === 'pos' && typeof renderPosProducts === 'function') {
        renderPosProducts(false);
        renderCart();
      }
    } catch { /* ignore */ }
  });

  es.addEventListener('license', () => {
    if (typeof refreshLicense === 'function') refreshLicense();
  });

  es.addEventListener('shifts', () => {
    if (typeof refreshShiftChip === 'function') refreshShiftChip();
    const shiftsTab = document.getElementById('rep-tab-shifts');
    if (window.AppState.currentView === 'reports' && shiftsTab && !shiftsTab.classList.contains('hidden') && typeof loadShiftsReport === 'function') loadShiftsReport();
  });

  es.addEventListener('reload', () => {
    showToast('تم استعادة قاعدة البيانات من الجهاز الرئيسي، سيتم إعادة التحميل...', 'info');
    setTimeout(() => window.location.reload(), 1500);
  });

  es.onerror = () => {
    if (LiveSync.stopped) return;
    try { es.close(); } catch { /* ignore */ }
    LiveSync.es = null;
    setLiveStatus(false, 'غير متصل بالسيرفر');
    clearTimeout(LiveSync.retryTimer);
    LiveSync.retryTimer = setTimeout(checkAndReconnect, 3000);
  };
}

async function checkAndReconnect() {
  if (LiveSync.stopped) return;
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    if (!r.ok) throw new Error('down');
    // Server is back: verify our session is still valid (401 -> login screen)
    await apiRequest('/api/auth/me');
    startLiveSync();
  } catch (err) {
    if (LiveSync.stopped || !window.AppState.token) return;
    LiveSync.retryTimer = setTimeout(checkAndReconnect, 3000);
  }
}

function scheduleCatalogRefresh(delay) {
  clearTimeout(LiveSync.catalogTimer);
  LiveSync.catalogTimer = setTimeout(() => {
    if (window.AppState.currentView === 'pos' && typeof refreshPosCatalogSilently === 'function') {
      refreshPosCatalogSilently();
    } else if (typeof PosState !== 'undefined') {
      PosState.stale = true;
    }
  }, delay);
}

function startTopbarClock() {
  const el = document.getElementById('topbarClock');
  if (!el) return;
  const tick = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    el.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())} • ${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  };
  tick();
  setInterval(tick, 15000);
}

document.addEventListener('DOMContentLoaded', () => {
  startTopbarClock();
  setLiveStatus(false, 'جارٍ الاتصال...');
});
