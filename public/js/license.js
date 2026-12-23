// ==================== LICENSE (trial / activation) ====================
const LicenseState = { status: null };

function licenseStatusText(st) {
  if (!st) return '';
  if (st.state === 'licensed') {
    return `مرخّص لـ: ${st.licensed_to} • ${st.terminals} أجهزة${st.expires ? ` • ينتهي ${st.expires}` : ' • دائم'}`;
  }
  if (st.state === 'trial') return `نسخة تجريبية — متبقي ${st.days_left} يوم`;
  return 'انتهت الفترة التجريبية / الترخيص — البيع متوقف حتى التفعيل';
}

async function refreshLicense() {
  try {
    const r = await fetch('/api/license', { cache: 'no-store' });
    LicenseState.status = await r.json();
  } catch { return LicenseState.status; }
  renderLicenseIndicators();
  return LicenseState.status;
}

function renderLicenseIndicators() {
  const st = LicenseState.status;
  if (!st) return;
  if (st.clock_warning && !LicenseState.clockWarned && typeof showToast === 'function') {
    LicenseState.clockWarned = true;
    showToast(st.clock_warning, 'error');
  }
  const cls = st.state === 'licensed' ? 'ok' : st.state === 'trial' ? 'trial' : 'expired';
  const banner = document.getElementById('loginLicenseBanner');
  if (banner) {
    banner.classList.toggle('hidden', st.state === 'licensed');
    banner.className = `license-banner ${cls}${st.state === 'licensed' ? ' hidden' : ''}`;
    banner.textContent = `${licenseStatusText(st)} — اضغط للتفعيل`;
  }
  const chip = document.getElementById('licenseChip');
  if (chip) {
    const showChip = st.state !== 'licensed' || (st.days_left !== null && st.days_left !== undefined && st.days_left <= 14);
    chip.className = `license-chip ${cls}${showChip ? '' : ' hidden'}`;
    chip.textContent = st.state === 'expired' ? 'غير مفعّل' : st.state === 'trial' ? `تجريبي: ${st.days_left} يوم` : `الترخيص: ${st.days_left} يوم`;
  }
  const box = document.getElementById('licenseSettingsBox');
  if (box) {
    box.innerHTML = `
      <div class="license-status-box ${cls}">${escapeHtml(licenseStatusText(st))}</div>
      <div class="net-row"><span>رقم الجهاز (Machine ID):</span><strong dir="ltr">${escapeHtml(st.machine_id)}</strong></div>
      <div class="net-row"><span>عدد أجهزة الكاشير المسموح:</span><strong>${st.terminals}</strong></div>
      ${st.error ? `<div class="alert-box">${escapeHtml(st.error)}</div>` : ''}`;
  }
  const modalBox = document.getElementById('licenseStatusBox');
  if (modalBox) {
    modalBox.className = `license-status-box ${cls}`;
    modalBox.textContent = licenseStatusText(st) + (st.error ? ` — ${st.error}` : '');
  }
  const mid = document.getElementById('licenseMachineId');
  if (mid) mid.value = st.machine_id;
  const wa = document.getElementById('licenseWhatsappLink');
  if (wa) {
    const store = (window.AppState.settings && window.AppState.settings.store_name) || '';
    const msg = `مرحباً Spardex Lab، أريد تفعيل Spardex Cashier Pro\nرقم الجهاز: ${st.machine_id}\nاسم المحل: ${store}`;
    wa.href = `https://wa.me/9647883173489?text=${encodeURIComponent(msg)}`;
  }
}

async function openLicenseModal() {
  await refreshLicense();
  document.getElementById('licenseKeyInput').value = '';
  openModal('licenseModal');
}

document.addEventListener('DOMContentLoaded', () => {
  refreshLicense();
  document.getElementById('loginLicenseBanner')?.addEventListener('click', openLicenseModal);
  document.getElementById('licenseChip')?.addEventListener('click', openLicenseModal);
  document.getElementById('licenseOpenBtn')?.addEventListener('click', openLicenseModal);
  document.getElementById('licenseCopyBtn')?.addEventListener('click', async () => {
    const input = document.getElementById('licenseMachineId');
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
    showToast('تم نسخ رقم الجهاز', 'success');
  });
  document.getElementById('licenseActivateBtn')?.addEventListener('click', async (e) => {
    const key = document.getElementById('licenseKeyInput').value.trim();
    if (!key) { showAlert('الصق مفتاح الترخيص أولاً.'); return; }
    e.target.disabled = true;
    try {
      const r = await fetch('/api/license/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key })
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'مفتاح غير صالح');
      LicenseState.status = data;
      renderLicenseIndicators();
      closeModal('licenseModal');
      showAlert(`تم تفعيل البرنامج بنجاح ✔\n${licenseStatusText(data)}`);
    } catch (err) {
      playBeep('error');
      showAlert(err.message);
    } finally {
      e.target.disabled = false;
    }
  });
});
