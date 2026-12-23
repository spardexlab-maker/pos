async function loadPublicStoreInfo() {
  try {
    const info = await fetch('/api/public/store-info').then((r) => r.json());
    window.AppState.settings = { ...window.AppState.settings, ...info };
    updateStoreBranding(info);
  } catch { /* ignore */ }
}

function updateStoreBranding(info) {
  const name = info.store_name || 'Spardex Cashier Pro';
  document.getElementById('loginStoreName').textContent = name;
  const topTitle = document.getElementById('topbarStoreTitle');
  if (topTitle) topTitle.textContent = name;
  const iconWrap = document.getElementById('loginStoreIcon');
  if (info.store_logo) {
    iconWrap.innerHTML = `<img src="${escapeHtml(info.store_logo)}" alt="شعار المتجر" />`;
  } else {
    iconWrap.innerHTML = `<img src="/assets/logo.svg" alt="Spardex Lab LLC" />`;
  }
}

function applyDarkMode(enabled) {
  document.body.classList.toggle('dark-mode', enabled);
  document.getElementById('darkIconMoon')?.classList.toggle('hidden', enabled);
  document.getElementById('darkIconSun')?.classList.toggle('hidden', !enabled);
  localStorage.setItem('super_pos_dark', enabled ? '1' : '0');
}

async function refreshAlerts() {
  if (!window.AppState.token) return;
  try {
    const data = await apiRequest('/api/alerts');
    const badge = document.getElementById('notifBadge');
    if (data.total_count > 0) {
      badge.textContent = data.total_count > 99 ? '99+' : data.total_count;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    const dd = document.getElementById('notifDropdown');
    if (data.total_count === 0) {
      dd.innerHTML = `<div style="text-align:center; color:var(--muted); padding:16px; font-size:13px;">لا توجد تنبيهات حالياً 👍</div>`;
      return;
    }

    let html = '';
    if (data.expired.length > 0) {
      html += `<div class="notif-section-title" style="color:var(--danger);">منتجات منتهية الصلاحية (${data.expired.length})</div>`;
      html += data.expired.map((p) => `
        <div class="notif-item" data-jump-products="1">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="badge badge-danger">${escapeHtml(p.expiry_date)}</span>
        </div>
      `).join('');
    }
    if (data.expiring_soon.length > 0) {
      html += `<div class="notif-section-title" style="color:var(--warning-dark);">قريبة انتهاء الصلاحية (${data.expiring_soon.length})</div>`;
      html += data.expiring_soon.map((p) => `
        <div class="notif-item" data-jump-products="1">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="badge badge-warning">${escapeHtml(p.expiry_date)}</span>
        </div>
      `).join('');
    }
    if (data.low_stock.length > 0) {
      html += `<div class="notif-section-title">نقص المخزون (${data.low_stock.length})</div>`;
      html += data.low_stock.map((p) => `
        <div class="notif-item" data-jump-products="1">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="badge ${p.stock <= 0 ? 'badge-danger' : 'badge-warning'}">المتبقي: ${p.stock}</span>
        </div>
      `).join('');
    }
    dd.innerHTML = html;
    dd.querySelectorAll('[data-jump-products]').forEach((el) => {
      el.addEventListener('click', () => {
        dd.classList.add('hidden');
        switchView('products');
      });
    });
  } catch { /* ignore */ }
}

function showSplashThen(callback) {
  const splash = document.getElementById('splashScreen');
  splash.classList.remove('hidden');
  const bar = splash.querySelector('.splash-bar');
  bar.style.animation = 'none';
  void bar.offsetWidth;
  bar.style.animation = 'splashLoad 0.65s ease forwards';
  setTimeout(() => {
    splash.classList.add('hidden');
    callback();
  }, 700);
}

function showLoginScreen() {
  if (typeof stopLiveSync === 'function') stopLiveSync();
  document.getElementById('appShell').classList.add('hidden');
  const info = window.DesktopInfo || {};
  const tInfo = document.getElementById('loginTerminalInfo');
  if (tInfo) {
    if (info.mode === 'client') tInfo.innerHTML = `جهاز كاشير فرعي: <strong>${escapeHtml(info.terminalName || '')}</strong> • متصل بالسيرفر <span dir="ltr">${escapeHtml(info.serverHost || '')}</span>`;
    else if (info.mode === 'server') tInfo.innerHTML = `الجهاز الرئيسي (السيرفر): <strong>${escapeHtml(info.terminalName || '')}</strong>`;
    else tInfo.innerHTML = '';
  }
  document.getElementById('loginScreen').classList.remove('hidden');
  loadPublicStoreInfo();
  if (typeof refreshLicense === 'function') refreshLicense();
  const savedUser = localStorage.getItem('super_pos_saved_user');
  if (savedUser) document.getElementById('loginUsername').value = savedUser;
}

function applyUserPermissions(user) {
  document.getElementById('sidebarUserBadge').textContent = `${user.full_name} (${user.role})`;
  const buttons = document.querySelectorAll('#sidebarNav .nav-item');
  let firstAllowed = null;
  buttons.forEach((btn) => {
    const perm = btn.dataset.perm;
    const allowed = user.role === 'مدير' || Boolean(user.permissions && user.permissions[perm]);
    btn.classList.toggle('hidden', !allowed);
    if (allowed && !firstAllowed) firstAllowed = btn.dataset.view;
  });
  return firstAllowed || 'pos';
}

function switchView(viewName) {
  window.AppState.currentView = viewName;
  document.querySelectorAll('.view-section').forEach((sec) => sec.classList.add('hidden'));
  document.getElementById(`view-${viewName}`)?.classList.remove('hidden');

  document.querySelectorAll('#sidebarNav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  if (viewName === 'pos' && typeof loadPosData === 'function') loadPosData();
  if (viewName === 'pos' && typeof maybePromptOpenShift === 'function') maybePromptOpenShift();
  if (viewName === 'products' && typeof loadProductsView === 'function') loadProductsView();
  if (viewName === 'expenses' && typeof loadExpensesView === 'function') loadExpensesView();
  if (viewName === 'reports' && typeof loadReportsView === 'function') loadReportsView();
  if (viewName === 'users' && typeof loadUsersView === 'function') loadUsersView();
  if (viewName === 'settings' && typeof loadSettingsView === 'function') loadSettingsView();
  refreshAlerts();
}

async function enterApp(user) {
  window.AppState.user = user;
  try {
    window.AppState.settings = await apiRequest('/api/settings');
    updateStoreBranding(window.AppState.settings);
  } catch { /* ignore */ }

  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  const defaultView = applyUserPermissions(user);
  switchView(defaultView);
  if (typeof startLiveSync === 'function') startLiveSync();
  if (typeof refreshShiftChip === 'function') refreshShiftChip();
  if (typeof refreshLicense === 'function') refreshLicense();
}

document.addEventListener('DOMContentLoaded', () => {
  // Restore Dark Mode preference
  applyDarkMode(localStorage.getItem('super_pos_dark') === '1');

  document.getElementById('darkModeToggle').addEventListener('click', () => {
    applyDarkMode(!document.body.classList.contains('dark-mode'));
  });

  // Notifications dropdown toggle
  const bellBtn = document.getElementById('notifBellBtn');
  const notifDd = document.getElementById('notifDropdown');
  bellBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    notifDd.classList.toggle('hidden');
    if (!notifDd.classList.contains('hidden')) refreshAlerts();
  });
  document.addEventListener('click', (e) => {
    if (!notifDd.contains(e.target) && e.target !== bellBtn) {
      notifDd.classList.add('hidden');
    }
  });

  // Global keyboard shortcuts (F2, F4, F9, Esc)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      notifDd.classList.add('hidden');
      return;
    }
    if (window.AppState.currentView !== 'pos' || !window.AppState.user) return;
    if (e.key === 'F2') {
      e.preventDefault();
      document.getElementById('posSearchInput')?.focus();
    } else if (e.key === 'F4') {
      e.preventDefault();
      document.getElementById('holdCartBtn')?.click();
    } else if (e.key === 'F9') {
      e.preventDefault();
      document.getElementById('checkoutBtn')?.click();
    } else if (e.key === 'F8') {
      e.preventDefault();
      document.getElementById('sellOnlyBtn')?.click();
    }
  });

  // Modal close handlers
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.add('hidden');
    });
  });

  document.getElementById('printReceiptNowBtn').addEventListener('click', printCurrentReceipt);
  document.getElementById('openAboutBtn')?.addEventListener('click', () => openModal('aboutModal'));

  document.querySelectorAll('#sidebarNav .nav-item').forEach((btn) => {
    btn.title = btn.textContent.trim(); // tooltip when the sidebar is collapsed to icons
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const remember = document.getElementById('rememberLogin').checked;
    const submitBtn = document.getElementById('loginSubmitBtn');
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      window.AppState.token = data.token;
      localStorage.setItem('super_pos_token', data.token);
      if (remember) localStorage.setItem('super_pos_saved_user', username);
      else localStorage.removeItem('super_pos_saved_user');
      document.getElementById('loginPassword').value = '';
      await enterApp(data.user);
      if (data.weak_password) {
        showAlert('⚠ تنبيه أمني: أنت تستخدم كلمة المرور الافتراضية (123456).\nغيّرها الآن من شاشة "المستخدمون" لأن البرنامج متاح لأجهزة الشبكة.');
      }
    } catch (err) {
      playBeep('error');
      showAlert(err.code === 'TERMINALS' ? `⛔ ${err.message}` : err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (typeof stopLiveSync === 'function') stopLiveSync();
    try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    window.AppState.token = '';
    window.AppState.user = null;
    localStorage.removeItem('super_pos_token');
    sessionStorage.removeItem('spx_shift_prompted');
    showSplashThen(showLoginScreen);
  });

  showSplashThen(async () => {
    if (window.AppState.token) {
      try {
        const res = await apiRequest('/api/auth/me');
        await enterApp(res.user);
        return;
      } catch { /* fall through */ }
    }
    showLoginScreen();
  });
});

// Native file inputs show the OS language ("No file chosen"). Replace their look with an Arabic button
// + file name, keeping the real <input> (same id, events and .files) so existing code is unaffected.
function enhanceFileInputs(root = document) {
  root.querySelectorAll('input[type="file"]:not([data-enhanced])').forEach((input) => {
    input.dataset.enhanced = '1';
    const wrap = document.createElement('label');
    wrap.className = 'file-pick';
    const btn = document.createElement('span');
    btn.className = 'file-pick-btn';
    btn.textContent = input.accept && input.accept.includes('image') ? 'اختيار صورة' : 'اختيار ملف';
    const name = document.createElement('span');
    name.className = 'file-pick-name';
    name.textContent = 'لم يتم اختيار ملف';
    input.parentNode.insertBefore(wrap, input);
    wrap.append(input, btn, name);
    const sync = () => {
      const f = input.files && input.files[0];
      name.textContent = f ? f.name : 'لم يتم اختيار ملف';
      wrap.classList.toggle('has-file', Boolean(f));
    };
    input.addEventListener('change', sync);
    input._syncFileName = sync;
    // Code that clears the input (input.value = '') doesn't fire change: re-check on focus/click
    wrap.addEventListener('mouseenter', sync);
  });
}
document.addEventListener('DOMContentLoaded', () => enhanceFileInputs());
