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
    });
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
