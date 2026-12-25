window.AppState = {
  token: localStorage.getItem('super_pos_token') || '',
  user: null,
  settings: {
    currency_symbol: 'د.ع',
    hide_decimals: 'true',
    enable_sound: 'true',
    expiry_alert_days: '30'
  },
  currentView: 'pos'
};

// Desktop info (provided by Electron preload): mode = server | client, terminal name, version...
window.DesktopInfo = (window.spardexDesktop && typeof window.spardexDesktop.getInfo === 'function')
  ? (window.spardexDesktop.getInfo() || {})
  : {};

function getTerminalName() {
  return window.DesktopInfo.terminalName || localStorage.getItem('spardex_terminal_name') || 'متصفح';
}

async function apiRequest(url, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (window.AppState.token) {
    headers['Authorization'] = `Bearer ${window.AppState.token}`;
  }
  headers['X-Terminal-Name'] = encodeURIComponent(getTerminalName());
  if (!(options.body instanceof FormData) && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    const e = new Error('تعذّر الاتصال بالجهاز الرئيسي (السيرفر). تأكد أنه يعمل وأن الشبكة متصلة ثم أعد المحاولة.');
    e.network = true;
    throw e;
  }
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/auth/login') {
      window.AppState.token = '';
      localStorage.removeItem('super_pos_token');
      if (typeof showLoginScreen === 'function') showLoginScreen();
    }
    const apiErr = new Error((data && data.error) || 'حدث خطأ غير متوقع');
    apiErr.status = res.status;
    apiErr.code = data && data.code;
    if (apiErr.code === 'LICENSE' && typeof openLicenseModal === 'function') setTimeout(openLicenseModal, 50);
    throw apiErr;
  }
  return data;
}

function fmt(num, includeSymbol = true) {
  const val = Number(num || 0);
  const s = window.AppState.settings || {};
  const hideDec = s.hide_decimals === 'true' || s.hide_decimals === true;
  const formatted = val.toLocaleString('en-US', {
    minimumFractionDigits: hideDec ? 0 : 2,
    maximumFractionDigits: hideDec ? 0 : 2
  });
  const sym = (s.currency_symbol ?? 'د.ع').trim();
  return includeSymbol && sym ? `${formatted} ${sym}` : formatted;
}

// Same rounding as the server (roundMoney in server.js): whole units when decimals are hidden (IQD)
function roundMoney(x) {
  const s = window.AppState.settings || {};
  return String(s.hide_decimals) !== 'false' ? Math.round(x) : Math.round(x * 100) / 100;
}

// Quantity text: "3" for pieces, "0.750 كغم" for weighed products
function fmtQty(q, byWeight) {
  const n = Number(q || 0);
  if (byWeight) return `${n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 })} كغم`;
  return Number.isInteger(n) ? String(n) : n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

let audioCtx = null;
function playBeep(mode = 'scan') {
  if (mode === 'error') {
    const s0 = window.AppState.settings || {};
    if (s0.enable_sound === 'false' || s0.enable_sound === false) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'square';
      o.connect(g); g.connect(audioCtx.destination);
      o.frequency.setValueAtTime(220, audioCtx.currentTime);
      g.gain.setValueAtTime(0.08, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      o.start(); o.stop(audioCtx.currentTime + 0.35);
    } catch { /* ignore */ }
    return;
  }
  const s = window.AppState.settings || {};
  if (s.enable_sound === 'false' || s.enable_sound === false) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (mode === 'checkout') {
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      osc.frequency.setValueAtTime(1180, audioCtx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.22);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.22);
    } else {
      osc.frequency.setValueAtTime(1040, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.09);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.09);
    }
  } catch { /* ignore */ }
}

function expiryBadgeHtml(expiryDate) {
  if (!expiryDate) return '<span style="color:var(--muted);">-</span>';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiryDate + 'T00:00:00');
  const diffDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
  const alertDays = Number(window.AppState.settings?.expiry_alert_days) || 30;
  if (diffDays < 0) {
    return `<span class="badge badge-danger" title="${escapeHtml(expiryDate)}">منتهي (${escapeHtml(expiryDate)})</span>`;
  }
  if (diffDays <= alertDays) {
    return `<span class="badge badge-warning" title="${escapeHtml(expiryDate)}">ينتهي خلال ${diffDays} يوم</span>`;
  }
  return `<span style="font-size:12px;">${escapeHtml(expiryDate)}</span>`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function showAlert(msg) {
  document.getElementById('alertMessage').textContent = msg;
  openModal('alertModal');
}

function openModal(id) {
  const modal = document.getElementById(id);
  // the newest window goes on top (e.g. the X report preview opened from the shift window)
  if (modal && modal.parentNode && modal.nextElementSibling) modal.parentNode.appendChild(modal);
  modal?.classList.remove('hidden');
  // forms are reset before opening: refresh the visible file names
  setTimeout(() => modal?.querySelectorAll('input[type="file"]').forEach((i) => i._syncFileName && i._syncFileName()), 0);
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

function renderReceiptHtml(sale, items, settings) {
  const logoHtml = settings.store_logo
    ? `<img src="${escapeHtml(settings.store_logo)}" class="receipt-logo" alt="logo" />`
    : `<img src="/assets/logo.svg" class="receipt-logo" alt="Spardex Lab" />`;

  const rowsHtml = items.map((it) => `
    <tr>
      <td>
        <div style="font-weight:700;">${escapeHtml(it.product_name)}</div>
        <div style="font-size:10px; color:#555;">${fmt(it.unit_price)}${it.unit ? ` / ${escapeHtml(it.unit)}` : ''}</div>
      </td>
      <td>${fmtQty(it.quantity, !!it.unit)}</td>
      <td>${fmt(it.line_total)}</td>
    </tr>
  `).join('');

  const cashDetails = sale.payment_method === 'نقد' && Number(sale.paid_amount) > 0
    ? `
      <div class="receipt-total-row"><span>المدفوع:</span><span>${fmt(sale.paid_amount)}</span></div>
      <div class="receipt-total-row"><span>الباقي:</span><span>${fmt(sale.change_amount || 0)}</span></div>
    ` : '';

  return `
    <div class="receipt-center">
      ${logoHtml}
      <div class="receipt-store">${escapeHtml(settings.store_name || 'Spardex Cashier Pro')}</div>
      ${settings.store_address ? `<div>${escapeHtml(settings.store_address)}</div>` : ''}
      ${settings.store_phone ? `<div>${escapeHtml(settings.store_phone)}</div>` : ''}
    </div>
    <div class="receipt-meta">
      <div>رقم الفاتورة: #${sale.invoice_number}</div>
      <div>${escapeHtml(sale.created_at)}</div>
    </div>
    <div style="text-align:center; font-size:11px; margin-bottom:6px;">
      موظف الكاشير: <strong>${escapeHtml(sale.user_name)}</strong> | الدفع: <strong>${escapeHtml(sale.payment_method)}</strong>
      ${sale.terminal_name ? `<br/>الجهاز: <strong>${escapeHtml(sale.terminal_name)}</strong>` : ''}
    </div>
    <table class="receipt-table">
      <thead><tr><th>الصنف</th><th>الكمية</th><th>الإجمالي</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="receipt-totals">
      <div class="receipt-total-row"><span>المجموع:</span><span>${fmt(sale.subtotal)}</span></div>
      ${Number(sale.discount) > 0 ? `<div class="receipt-total-row"><span>الخصم:</span><span>-${fmt(sale.discount)}</span></div>` : ''}
      <div class="receipt-total-row receipt-grand"><span>الإجمالي:</span><span>${fmt(sale.net_total)}</span></div>
      ${cashDetails}
    </div>
    <div class="receipt-footer-text">
      <div>${escapeHtml(settings.receipt_footer || 'شكراً لزيارتكم')}</div>
      <div style="margin-top:4px; font-size:10px;">Powered by Spardex Cashier Pro • Spardex Lab LLC</div>
    </div>
  `;
}

function openReceiptModal(sale, items, settings) {
  document.getElementById('receiptPrintArea').innerHTML = renderReceiptHtml(sale, items, settings);
  const t = document.querySelector('#receiptModal .modal-title');
  if (t) t.textContent = 'طباعة الفاتورة';
  openModal('receiptModal');
}

// ==================== PRINTING ====================
function getPrinterSettings() {
  return (window.DesktopInfo && window.DesktopInfo.printer) || null;
}

function silentPrintingEnabled() {
  const p = getPrinterSettings();
  return Boolean(p && p.silent && window.spardexDesktop && typeof window.spardexDesktop.printHtml === 'function');
}

// Wraps receipt/Z HTML into a standalone document for the hidden print window
function buildPrintDocument(innerHtml, paperWidth) {
  const p = getPrinterSettings() || {};
  const width = Number(paperWidth || p.paperWidth) === 58 ? 58 : 80;
  // thermal printers print only part of the roll: 72 mm of 80 mm paper, 48 mm of 58 mm paper.
  // Drawing the full paper width cut the right edge (where Arabic lines start).
  const narrow = [0, 4, 8].includes(Number(p.printNarrow)) ? Number(p.printNarrow) : 0;
  const printable = (width === 58 ? 48 : 72) - narrow;
  const origin = window.location.origin;
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" />
    <base href="${origin}/" />
    <link rel="stylesheet" href="${origin}/vendor/cairo.css" />
    <link rel="stylesheet" href="${origin}/css/print.css" />
    <style>:root{--paper-width:${width}mm;--print-width:${printable}mm}</style>
  </head><body class="paper-${width}"><div class="receipt-paper">${innerHtml}</div></body></html>`;
}

// Prints HTML silently on the configured printer. Returns { ok, error }.
async function printSilently(innerHtml, overrides) {
  if (!silentPrintingEnabled()) return { ok: false, error: 'الطباعة المباشرة غير مفعلة' };
  const p = getPrinterSettings() || {};
  const opts = { name: p.name, paperWidth: p.paperWidth, copies: p.copies, ...(overrides || {}) };
  return window.spardexDesktop.printHtml(buildPrintDocument(innerHtml, opts.paperWidth), opts);
}

async function openDrawerIfEnabled(paymentMethod) {
  const p = getPrinterSettings();
  if (!p || !p.openDrawer || paymentMethod !== 'نقد' || !window.spardexDesktop?.openCashDrawer) return;
  const r = await window.spardexDesktop.openCashDrawer();
  if (!r.ok) showToast(`درج النقود: ${r.error}`, 'error');
}

async function printCurrentReceipt() {
  if (silentPrintingEnabled()) {
    const r = await printSilently(document.getElementById('receiptPrintArea').innerHTML);
    if (r.ok) { showToast('تم إرسال الفاتورة للطابعة ✔', 'success'); return; }
    showToast(`تعذّرت الطباعة المباشرة: ${r.error} — ستظهر نافذة الطباعة`, 'error');
  }
  document.body.classList.add('printing-receipt');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-receipt'), 500);
}

// ==================== Z REPORT (shift closing) ====================
function renderZReportHtml(shift, summary, settings) {
  const sm = summary || {};
  const row = (label, val, cls = '') => `<div class="z-row ${cls}"><span>${label}</span><span>${val}</span></div>`;
  const diff = Number(shift.difference || 0);
  const diffText = shift.status === 'مغلقة'
    ? (Math.abs(diff) < 0.01 ? 'الصندوق مطابق ✔' : diff > 0 ? `زيادة في الصندوق: ${fmt(diff)}` : `عجز في الصندوق: ${fmt(Math.abs(diff))}`)
    : 'تقرير X — الوردية ما زالت مفتوحة';
  const moves = (sm.movements || []).map((m) => row(`${escapeHtml(m.type)}: ${escapeHtml(m.reason)}`, `${m.type === 'سحب' ? '-' : '+'}${fmt(m.amount)}`)).join('');
  const cashiers = (sm.by_cashier || []).map((c) => row(`${escapeHtml(c.user_name)} (${c.count})`, fmt(c.total))).join('');
  return `
    <div class="receipt-center">
      <div class="receipt-store">${escapeHtml((settings && settings.store_name) || 'Spardex Cashier Pro')}</div>
    </div>
    <div class="z-title">${shift.status === 'مغلقة' ? 'تقرير Z — إغلاق وردية' : 'تقرير X — وردية حالية'}</div>
    <div class="z-sub">وردية #${shift.id} • ${escapeHtml(shift.terminal_name || '-')}</div>
    <div class="z-section">
      ${row('فتح بواسطة:', escapeHtml(shift.opened_by || '-'))}
      ${row('وقت الفتح:', escapeHtml(shift.opened_at || '-'))}
      ${shift.closed_at ? row('أُغلق بواسطة:', escapeHtml(shift.closed_by || '-')) : ''}
      ${shift.closed_at ? row('وقت الإغلاق:', escapeHtml(shift.closed_at)) : ''}
    </div>
    <div class="z-section">
      <div class="z-section-title">المبيعات</div>
      ${row(`مبيعات نقدية (${sm.cash_count || 0} فاتورة):`, fmt(sm.cash_sales))}
      ${row(`مبيعات بطاقة (${sm.card_count || 0} فاتورة):`, fmt(sm.card_sales))}
      ${row('إجمالي المبيعات:', fmt(sm.total_sales), 'strong')}
      ${Number(sm.discounts) > 0 ? row('الخصومات الممنوحة:', fmt(sm.discounts)) : ''}
      ${Number(sm.refunds_count) > 0 ? row(`المرتجعات (${sm.refunds_count}):`, `-${fmt(Number(sm.cash_refunds) + Number(sm.card_refunds))}`) : ''}
      ${row('صافي المبيعات:', fmt(sm.net_sales), 'strong')}
    </div>
    <div class="z-section">
      <div class="z-section-title">حركة الصندوق (النقد)</div>
      ${row('المبلغ الافتتاحي:', fmt(sm.opening_cash))}
      ${row('+ مبيعات نقدية:', fmt(sm.cash_sales))}
      ${Number(sm.cash_refunds) > 0 ? row('− مرتجعات نقدية:', fmt(sm.cash_refunds)) : ''}
      ${Number(sm.deposits) > 0 ? row('+ إيداعات:', fmt(sm.deposits)) : ''}
      ${Number(sm.withdrawals) > 0 ? row('− سحوبات:', fmt(sm.withdrawals)) : ''}
      ${moves}
      ${row('النقد المتوقع في الصندوق:', fmt(sm.expected_cash), 'strong')}
      ${shift.status === 'مغلقة' ? row('النقد الفعلي (الجرد):', fmt(shift.counted_cash), 'strong') : ''}
    </div>
    <div class="z-diff">${diffText}</div>
    ${cashiers ? `<div class="z-section"><div class="z-section-title">حسب الكاشير</div>${cashiers}</div>` : ''}
    ${shift.notes ? `<div class="z-section">ملاحظات: ${escapeHtml(shift.notes)}</div>` : ''}
    <div class="z-sign"><span>توقيع الكاشير: ..........</span><span>توقيع المدير: ..........</span></div>
    <div class="receipt-footer-text">طُبع: ${escapeHtml(new Date().toLocaleString('en-GB'))}<br/>Spardex Cashier Pro • Spardex Lab LLC</div>
  `;
}

// Print any document: silent if enabled, otherwise show it in the print modal
async function printOrPreview(innerHtml, title) {
  if (silentPrintingEnabled()) {
    const r = await printSilently(innerHtml);
    if (r.ok) { showToast('تم إرسال التقرير للطابعة ✔', 'success'); return; }
    showToast(`تعذّرت الطباعة المباشرة: ${r.error}`, 'error');
  }
  document.getElementById('receiptPrintArea').innerHTML = innerHtml;
  const t = document.querySelector('#receiptModal .modal-title');
  if (t) t.textContent = title || 'طباعة';
  openModal('receiptModal');
}
