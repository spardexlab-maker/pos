async function loadSettingsView() {
  try {
    const s = await apiRequest('/api/settings');
    window.AppState.settings = s;
    document.getElementById('setStoreName').value = s.store_name || '';
    document.getElementById('setStorePhone').value = s.store_phone || '';
    document.getElementById('setStoreAddress').value = s.store_address || '';
    document.getElementById('setReceiptFooter').value = s.receipt_footer || '';
    document.getElementById('setCurrencySymbol').value = s.currency_symbol ?? 'د.ع';
    document.getElementById('setExpiryAlertDays').value = s.expiry_alert_days || '30';
    document.getElementById('setHideDecimals').checked = s.hide_decimals === 'true';
    document.getElementById('setEnableSound').checked = s.enable_sound !== 'false';
    document.getElementById('setScaleEnabled').checked = s.scale_enabled !== 'false';
    document.getElementById('setCashierMaxDiscount').value = s.cashier_max_discount ?? '100';
    document.getElementById('setScalePrefix').value = s.scale_prefix || '20';
    document.getElementById('setScaleMode').value = s.scale_mode === 'price' ? 'price' : 'weight';

    const img = document.getElementById('settingsLogoPreview');
    const fallback = document.getElementById('settingsLogoFallback');
    if (s.store_logo) {
      img.src = s.store_logo;
      img.classList.remove('hidden');
      fallback.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      fallback.classList.remove('hidden');
    }

    document.getElementById('autoBackupEnabled').checked = s.auto_backup_enabled === 'true';
    document.getElementById('backupPathInput').value = s.backup_path || '';

    const isClient = (window.DesktopInfo || {}).mode === 'client';
    document.getElementById('clientBackupNote')?.classList.toggle('hidden', !isClient);
    document.getElementById('browseBackupPathBtn')?.classList.toggle('hidden', isClient);

    await loadBackupsList();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

async function loadBackupsList() {
  try {
    const rows = await apiRequest('/api/backups');
    const tbody = document.getElementById('backupsTableBody');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">لا توجد سجلات</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map((b) => `
      <tr>
        <td>${escapeHtml(b.created_at)}</td>
        <td>${escapeHtml(b.backup_type)}</td>
        <td dir="ltr">${formatBytes(b.file_size)}</td>
        <td><span class="badge badge-success">${escapeHtml(b.status)}</span></td>
        <td>
          <div class="action-btns">
            <button class="btn btn-primary btn-sm" data-dl-bak="${b.id}">تنزيل</button>
            <button class="btn btn-warning btn-sm" data-res-bak="${b.id}">استعادة</button>
            <button class="btn btn-danger btn-sm" data-del-bak="${b.id}">حذف</button>
          </div>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-dl-bak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.location.href = `/api/backups/${btn.dataset.dlBak}/download?token=${encodeURIComponent(window.AppState.token)}`;
      });
    });

    tbody.querySelectorAll('[data-res-bak]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('سيتم استبدال قاعدة البيانات الحالية بهذه النسخة الاحتياطية. هل تريد المتابعة؟')) return;
        try {
          await apiRequest(`/api/backups/${btn.dataset.resBak}/restore`, { method: 'POST' });
          showAlert('تم استعادة النسخة الاحتياطية بنجاح');
          await loadSettingsView();
        } catch (err) {
          showAlert(err.message);
        }
      });
    });

    tbody.querySelectorAll('[data-del-bak]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('حذف ملف النسخة الاحتياطية؟')) return;
        await apiRequest(`/api/backups/${btn.dataset.delBak}`, { method: 'DELETE' });
        await loadBackupsList();
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-stab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-stab]').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('stab-general').classList.toggle('hidden', btn.dataset.stab !== 'general');
      document.getElementById('stab-backup').classList.toggle('hidden', btn.dataset.stab !== 'backup');
      document.getElementById('stab-network').classList.toggle('hidden', btn.dataset.stab !== 'network');
      document.getElementById('stab-printer').classList.toggle('hidden', btn.dataset.stab !== 'printer');
      document.getElementById('stab-license').classList.toggle('hidden', btn.dataset.stab !== 'license');
      if (btn.dataset.stab === 'network') loadNetworkTab();
      if (btn.dataset.stab === 'printer') loadPrinterTab();
      if (btn.dataset.stab === 'license' && typeof refreshLicense === 'function') refreshLicense();
    });
  });

  document.getElementById('netRefreshBtn')?.addEventListener('click', loadNetworkTab);

  document.getElementById('prnRefreshBtn')?.addEventListener('click', loadPrinterTab);
  document.getElementById('prnSaveBtn')?.addEventListener('click', async () => {
    try {
      await savePrinterForm();
      showToast('تم حفظ إعدادات الطابعة لهذا الجهاز ✔', 'success');
    } catch (err) { showAlert(err.message); }
  });
  document.getElementById('prnTestBtn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await savePrinterForm();
      const html = renderPrinterTestHtml();
      if (!silentPrintingEnabled()) {
        showToast('الطباعة الصامتة غير مفعلة — ستظهر نافذة الطباعة', 'info');
        printOrPreview(html, 'طباعة تجريبية');
        return;
      }
      const r = await printSilently(html);
      showAlert(r.ok ? 'تم إرسال صفحة التجربة للطابعة ✔' : `فشلت الطباعة: ${r.error}`);
    } catch (err) { showAlert(err.message); } finally { e.target.disabled = false; }
  });
  document.getElementById('prnDrawerBtn')?.addEventListener('click', async () => {
    try {
      await savePrinterForm();
      const r = await window.spardexDesktop.openCashDrawer();
      showAlert(r.ok ? 'تم إرسال أمر فتح الدرج ✔' : `تعذّر فتح الدرج: ${r.error}`);
    } catch (err) { showAlert(err.message); }
  });

  document.getElementById('netOpenSetupBtn')?.addEventListener('click', async () => {
    if (!window.spardexDesktop?.openSetup) {
      showAlert('هذا الخيار متاح فقط داخل برنامج سطح المكتب (Spardex Cashier Pro على ويندوز).');
      return;
    }
    const inPos = (typeof PosState !== 'undefined') && PosState.tabs.some((t) => t.items.length > 0);
    if (inPos && !confirm('توجد فواتير مفتوحة في نقطة البيع. ستبقى محفوظة على هذا الجهاز. متابعة؟')) return;
    await window.spardexDesktop.openSetup();
  });

  document.getElementById('netFirewallBtn')?.addEventListener('click', async () => {
    if (!window.spardexDesktop?.addFirewallRule) {
      showAlert('هذا الخيار متاح فقط داخل برنامج سطح المكتب على ويندوز.');
      return;
    }
    const r = await window.spardexDesktop.addFirewallRule();
    showAlert(r && r.ok
      ? 'تم إرسال طلب السماح. وافق على نافذة صلاحيات المدير (نعم/Yes) إن ظهرت.'
      : `تعذّر تنفيذ الأمر: ${(r && r.error) || 'غير معروف'}`);
  });

  document.getElementById('settingsLogoInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const img = document.getElementById('settingsLogoPreview');
      img.src = URL.createObjectURL(file);
      img.classList.remove('hidden');
      document.getElementById('settingsLogoFallback').classList.add('hidden');
    }
  });

  document.getElementById('generalSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('store_name', document.getElementById('setStoreName').value.trim());
    fd.append('store_phone', document.getElementById('setStorePhone').value.trim());
    fd.append('store_address', document.getElementById('setStoreAddress').value.trim());
    fd.append('receipt_footer', document.getElementById('setReceiptFooter').value.trim());
    fd.append('currency_symbol', document.getElementById('setCurrencySymbol').value);
    fd.append('expiry_alert_days', document.getElementById('setExpiryAlertDays').value || '30');
    fd.append('hide_decimals', document.getElementById('setHideDecimals').checked ? 'true' : 'false');
    fd.append('enable_sound', document.getElementById('setEnableSound').checked ? 'true' : 'false');
    fd.append('scale_enabled', document.getElementById('setScaleEnabled').checked ? 'true' : 'false');
    fd.append('cashier_max_discount', document.getElementById('setCashierMaxDiscount').value || '100');
    fd.append('scale_prefix', document.getElementById('setScalePrefix').value.trim() || '20');
    fd.append('scale_mode', document.getElementById('setScaleMode').value);
    const logoFile = document.getElementById('settingsLogoInput').files[0];
    if (logoFile) fd.append('store_logo', logoFile);

    try {
      const updated = await apiRequest('/api/settings/general', { method: 'POST', body: fd });
      window.AppState.settings = updated;
      updateStoreBranding(updated);
      if (typeof refreshAlerts === 'function') refreshAlerts();
      showAlert('تم حفظ الإعدادات بنجاح');
    } catch (err) {
      showAlert(err.message);
    }
  });

  document.getElementById('backupNowBtn').addEventListener('click', async () => {
    try {
      await apiRequest('/api/backups/now', { method: 'POST' });
      await loadBackupsList();
      showAlert('تم إنشاء النسخة الاحتياطية بنجاح');
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Native Desktop Folder Picker
  document.getElementById('browseBackupPathBtn')?.addEventListener('click', async () => {
    if (window.spardexDesktop && typeof window.spardexDesktop.selectFolder === 'function') {
      const selected = await window.spardexDesktop.selectFolder();
      if (selected) {
        document.getElementById('backupPathInput').value = selected;
        showToast('تم اختيار المجلد، اضغط حفظ الإعدادات لتأكيد المسار', 'success');
      }
    } else {
      showAlert('اكتب مسار المجلد مباشرة (مثال: D:\\SpardexBackups)');
    }
  });

  // Restore from external .db file
  document.getElementById('restoreDbFileBtn')?.addEventListener('click', async () => {
    const fileInput = document.getElementById('restoreDbFileInput');
    const file = fileInput?.files?.[0];
    if (!file) {
      showAlert('يرجى اختيار ملف قاعدة بيانات (.db) أولاً');
      return;
    }
    if (!confirm('سيتم أخذ نسخة أمان تلقائية للقاعدة الحالية ثم استعادة الملف المختار. هل تريد المتابعة؟')) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      await apiRequest('/api/backups/restore-upload', { method: 'POST', body: fd });
      fileInput.value = '';
      showAlert('تم استعادة قاعدة البيانات من الملف بنجاح!');
      await loadSettingsView();
    } catch (err) {
      showAlert(err.message);
    }
  });

  document.getElementById('saveBackupConfigBtn').addEventListener('click', async () => {
    try {
      await apiRequest('/api/settings/backup-config', {
        method: 'POST',
        body: JSON.stringify({
          auto_backup_enabled: document.getElementById('autoBackupEnabled').checked,
          backup_path: document.getElementById('backupPathInput').value.trim()
        })
      });
      showAlert('تم حفظ إعدادات النسخ الاحتياطي');
    } catch (err) {
      showAlert(err.message);
    }
  });
});


// ==================== NETWORK & TERMINALS TAB ====================
async function loadNetworkTab() {
  const info = window.DesktopInfo || {};
  const modeLabel = info.mode === 'server'
    ? 'الجهاز الرئيسي (السيرفر)'
    : info.mode === 'client' ? 'جهاز كاشير فرعي' : 'متصفح ويب';
  document.getElementById('netMode').textContent = modeLabel;
  document.getElementById('netTerminalName').textContent = getTerminalName();
  document.getElementById('netServerUrl').textContent = window.location.host;
  document.getElementById('netOpenSetupBtn').classList.toggle('hidden', !window.spardexDesktop?.openSetup);
  document.getElementById('netFirewallBtn').classList.toggle('hidden', !(window.spardexDesktop?.addFirewallRule && info.mode === 'server' && info.platform === 'win32'));
  document.getElementById('netDesktopHint').textContent = info.mode === 'server'
    ? 'هذا الجهاز يحفظ قاعدة البيانات. يجب أن يبقى يعمل طوال وقت البيع حتى تعمل الأجهزة الفرعية.'
    : info.mode === 'client'
      ? 'هذا الجهاز يبيع على قاعدة بيانات الجهاز الرئيسي. لا تُحفظ أي بيانات محلياً.'
      : '';

  try {
    const st = await apiRequest('/api/network/status');
    document.getElementById('netVersion').textContent = st.version;
    document.getElementById('netHostName').textContent = st.host_name;
    document.getElementById('netPort').textContent = st.port;
    document.getElementById('netAddresses').innerHTML = st.addresses.length
      ? st.addresses.map((a) => `<div><strong>${escapeHtml(a.address)}</strong> <span style="color:var(--muted); font-size:11px;">(${escapeHtml(a.name)})</span></div>`).join('')
      : '<span style="color:var(--danger);">لا يوجد اتصال شبكة</span>';
    const body = document.getElementById('netTerminalsBody');
    body.innerHTML = st.terminals.length
      ? st.terminals.map((t) => `<tr><td><strong>${escapeHtml(t.terminal)}</strong></td><td>${escapeHtml(t.user_name)}</td><td dir="ltr">${escapeHtml(t.ip)}</td><td>${escapeHtml(t.since)}</td></tr>`).join('')
      : '<tr><td colspan="4" style="color:var(--muted);">لا توجد أجهزة متصلة</td></tr>';
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ==================== PRINTER TAB (desktop only, per terminal) ====================
async function loadPrinterTab() {
  const desktop = Boolean(window.spardexDesktop && window.spardexDesktop.listPrinters);
  document.getElementById('printerDesktopOnly').classList.toggle('hidden', desktop);
  document.getElementById('printerForm').classList.toggle('hidden', !desktop);
  if (!desktop) return;
  const p = getPrinterSettings() || {};
  const sel = document.getElementById('prnName');
  sel.innerHTML = '<option value="">جارٍ البحث عن الطابعات...</option>';
  let printers = [];
  try { printers = await window.spardexDesktop.listPrinters(); } catch { /* ignore */ }
  const opts = ['<option value="">الطابعة الافتراضية في ويندوز</option>'];
  printers.forEach((pr) => {
    opts.push(`<option value="${escapeHtml(pr.name)}">${escapeHtml(pr.displayName || pr.name)}${pr.isDefault ? ' (افتراضية)' : ''}</option>`);
  });
  if (p.name && !printers.some((pr) => pr.name === p.name)) opts.push(`<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)} (غير متصلة)</option>`);
  sel.innerHTML = opts.join('');
  sel.value = p.name || '';
  document.getElementById('prnPaper').value = String(p.paperWidth || 80);
  document.getElementById('prnCopies').value = String(p.copies || 1);
  document.getElementById('prnNarrow').value = String(p.printNarrow || 0);
  document.getElementById('prnSilent').checked = Boolean(p.silent);
  // v2.8: printing is chosen per sale (بيع / بيع وطباعة), so there is no auto-print checkbox any more
  document.getElementById('prnDrawer').checked = Boolean(p.openDrawer);
}

async function savePrinterForm() {
  if (!window.spardexDesktop?.savePrinterSettings) throw new Error('هذا الخيار متاح فقط في برنامج سطح المكتب.');
  const printer = {
    name: document.getElementById('prnName').value,
    paperWidth: Number(document.getElementById('prnPaper').value),
    copies: Number(document.getElementById('prnCopies').value),
    printNarrow: Number(document.getElementById('prnNarrow').value),
    silent: document.getElementById('prnSilent').checked,
    autoPrint: true,
    openDrawer: document.getElementById('prnDrawer').checked
  };
  const r = await window.spardexDesktop.savePrinterSettings(printer);
  if (!r || !r.ok) throw new Error((r && r.error) || 'تعذّر حفظ إعدادات الطابعة');
  window.DesktopInfo = { ...(window.DesktopInfo || {}), printer: r.printer || printer };
}

function renderPrinterTestHtml() {
  const s = window.AppState.settings || {};
  const p = getPrinterSettings() || {};
  return `
    <div class="receipt-center"><div class="receipt-store">${escapeHtml(s.store_name || 'Spardex Cashier Pro')}</div></div>
    <div class="z-title">صفحة تجربة الطابعة</div>
    <div class="z-section">
      <div class="z-row"><span>الطابعة:</span><span>${escapeHtml(p.name || 'الافتراضية')}</span></div>
      <div class="z-row"><span>عرض الورق:</span><span>${p.paperWidth || 80} ملم</span></div>
      <div class="z-row"><span>الجهاز:</span><span>${escapeHtml((typeof getTerminalName === 'function' && getTerminalName()) || '-')}</span></div>
      <div class="z-row strong"><span>مبلغ تجريبي:</span><span>${fmt(125000)}</span></div>
    </div>
    <div class="receipt-footer-text">إذا ظهرت هذه الورقة كاملة وقُطعت تلقائياً فالطباعة تعمل ✔<br/>Spardex Lab LLC</div>`;
}
