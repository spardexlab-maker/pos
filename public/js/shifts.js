// ==================== SHIFTS & Z REPORT ====================
// One open shift per terminal (cash drawer). The cashier opens it with the opening cash, records
// deposits/withdrawals, and closes it by counting the drawer -> Z report (printed on the thermal printer).

const ShiftState = { current: null, summary: null, loading: false };

function userCanPos() {
  const u = window.AppState.user;
  return Boolean(u && (u.role === 'مدير' || (u.permissions && u.permissions.pos)));
}

function userCanManageShifts() {
  const u = window.AppState.user;
  return Boolean(u && (u.role === 'مدير' || (u.permissions && u.permissions.reports)));
}

async function refreshShiftChip() {
  const chip = document.getElementById('shiftChipBtn');
  if (!chip) return;
  if (!userCanPos()) { chip.classList.add('hidden'); return; }
  try {
    const data = await apiRequest('/api/shifts/current');
    ShiftState.current = data.shift;
    ShiftState.summary = data.summary || null;
  } catch { return; }
  chip.classList.remove('hidden');
  chip.classList.toggle('is-open', Boolean(ShiftState.current));
  document.getElementById('shiftChipText').textContent = ShiftState.current
    ? `وردية #${ShiftState.current.id}`
    : 'لا توجد وردية';
}

function shiftStatCard(label, value, cls = '') {
  return `<div class="shift-stat ${cls}"><span>${label}</span><strong>${value}</strong></div>`;
}

function renderShiftSummaryCards(sm) {
  return `
    <div class="shift-stats">
      ${shiftStatCard('المبلغ الافتتاحي', fmt(sm.opening_cash))}
      ${shiftStatCard(`مبيعات نقدية (${sm.cash_count})`, fmt(sm.cash_sales))}
      ${shiftStatCard(`مبيعات بطاقة (${sm.card_count})`, fmt(sm.card_sales))}
      ${shiftStatCard(`مرتجعات (${sm.refunds_count})`, fmt(Number(sm.cash_refunds) + Number(sm.card_refunds)))}
      ${shiftStatCard('إيداعات', fmt(sm.deposits))}
      ${shiftStatCard('سحوبات', fmt(sm.withdrawals))}
      ${shiftStatCard('صافي المبيعات', fmt(sm.net_sales), 'accent')}
      ${shiftStatCard('النقد المتوقع في الدرج', fmt(sm.expected_cash), 'primary')}
    </div>`;
}

async function openShiftModal() {
  await refreshShiftChip();
  const body = document.getElementById('shiftModalBody');
  const title = document.getElementById('shiftModalTitle');
  const terminal = (typeof getTerminalName === 'function' && getTerminalName()) || 'هذا الجهاز';

  if (!ShiftState.current) {
    title.textContent = 'فتح وردية جديدة';
    body.innerHTML = `
      <p class="net-hint" style="margin-bottom:12px;">الجهاز: <strong>${escapeHtml(terminal)}</strong> — عدّ النقود الموجودة في الدرج الآن (الفكة) واكتب المبلغ.</p>
      <div class="form-group">
        <label>المبلغ الافتتاحي في الدرج</label>
        <input type="number" id="shiftOpeningCash" class="form-control input-lg" min="0" step="250" value="0" />
      </div>
      <div class="form-group">
        <label>ملاحظات (اختياري)</label>
        <input type="text" id="shiftOpenNotes" class="form-control" />
      </div>
      <button type="button" id="shiftOpenBtn" class="btn btn-primary btn-block btn-lg">فتح الوردية وبدء البيع</button>`;
    document.getElementById('shiftOpenBtn').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        await apiRequest('/api/shifts/open', {
          method: 'POST',
          body: JSON.stringify({
            opening_cash: Number(document.getElementById('shiftOpeningCash').value) || 0,
            notes: document.getElementById('shiftOpenNotes').value
          })
        });
        showToast('تم فتح الوردية ✔', 'success');
        closeModal('shiftModal');
        refreshShiftChip();
      } catch (err) {
        showAlert(err.message);
      } finally {
        e.target.disabled = false;
      }
    });
    openModal('shiftModal');
    setTimeout(() => document.getElementById('shiftOpeningCash')?.select(), 60);
    return;
  }

  const sh = ShiftState.current;
  const sm = ShiftState.summary;
  title.textContent = `الوردية #${sh.id} — ${sh.terminal_name}`;
  body.innerHTML = `
    <div class="shift-head">
      <div>فتحها: <strong>${escapeHtml(sh.opened_by || '-')}</strong> • منذ: <span dir="ltr">${escapeHtml(sh.opened_at)}</span></div>
      <button type="button" id="shiftPrintXBtn" class="btn btn-outline btn-sm">طباعة تقرير X (بدون إغلاق)</button>
    </div>
    ${renderShiftSummaryCards(sm)}
    <details class="shift-box">
      <summary>إيداع / سحب نقدي من الدرج</summary>
      <div class="shift-move-form">
        <select id="shiftMoveType" class="form-control"><option value="سحب">سحب (مصروف، تسليم للمدير...)</option><option value="إيداع">إيداع (إضافة فكة...)</option></select>
        <input type="number" id="shiftMoveAmount" class="form-control" min="0" placeholder="المبلغ" />
        <input type="text" id="shiftMoveReason" class="form-control" placeholder="السبب" />
        <button type="button" id="shiftMoveBtn" class="btn btn-dark">تسجيل</button>
      </div>
    </details>
    <div class="shift-box shift-close-box">
      <h4>إغلاق الوردية (جرد الصندوق)</h4>
      <div class="form-group">
        <label>المبلغ الموجود فعلياً في الدرج بعد العدّ</label>
        <input type="number" id="shiftCountedCash" class="form-control input-lg" min="0" placeholder="${Number(sm.expected_cash) || 0}" />
        <div id="shiftDiffPreview" class="shift-diff-preview"></div>
      </div>
      <div class="form-group">
        <label>ملاحظات الإغلاق (اختياري)</label>
        <input type="text" id="shiftCloseNotes" class="form-control" />
      </div>
      <button type="button" id="shiftCloseBtn" class="btn btn-danger btn-block btn-lg">إغلاق الوردية وطباعة تقرير Z</button>
    </div>`;

  const counted = document.getElementById('shiftCountedCash');
  counted.addEventListener('input', () => {
    const box = document.getElementById('shiftDiffPreview');
    if (counted.value === '') { box.textContent = ''; box.className = 'shift-diff-preview'; return; }
    const diff = Number(counted.value) - Number(sm.expected_cash);
    box.className = `shift-diff-preview ${Math.abs(diff) < 0.01 ? 'ok' : diff > 0 ? 'over' : 'short'}`;
    box.textContent = Math.abs(diff) < 0.01 ? 'الصندوق مطابق ✔' : diff > 0 ? `زيادة: ${fmt(diff)}` : `عجز: ${fmt(Math.abs(diff))}`;
  });

  document.getElementById('shiftPrintXBtn').addEventListener('click', () => {
    printOrPreview(renderZReportHtml(sh, sm, window.AppState.settings), 'تقرير X');
  });

  document.getElementById('shiftMoveBtn').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await apiRequest('/api/shifts/current/cash-move', {
        method: 'POST',
        body: JSON.stringify({
          type: document.getElementById('shiftMoveType').value,
          amount: Number(document.getElementById('shiftMoveAmount').value),
          reason: document.getElementById('shiftMoveReason').value
        })
      });
      showToast('تم تسجيل الحركة', 'success');
      await openShiftModal();
    } catch (err) {
      showAlert(err.message);
    } finally {
      e.target.disabled = false;
    }
  });

  document.getElementById('shiftCloseBtn').addEventListener('click', async (e) => {
    if (counted.value === '') { showAlert('اكتب المبلغ الموجود فعلياً في الدرج بعد عدّه.'); counted.focus(); return; }
    if (!confirm('إغلاق الوردية نهائياً وطباعة تقرير Z؟')) return;
    e.target.disabled = true;
    try {
      await closeShiftAndPrint(sh.id, Number(counted.value), document.getElementById('shiftCloseNotes').value);
      closeModal('shiftModal');
    } catch (err) {
      showAlert(err.message);
    } finally {
      e.target.disabled = false;
    }
  });

  openModal('shiftModal');
}

async function closeShiftAndPrint(shiftId, countedCash, notes) {
  const res = await apiRequest(`/api/shifts/${shiftId}/close`, {
    method: 'POST',
    body: JSON.stringify({ counted_cash: countedCash, notes: notes || '' })
  });
  showToast(`تم إغلاق الوردية #${shiftId}`, 'success');
  await refreshShiftChip();
  await printOrPreview(renderZReportHtml(res.shift, res.summary, res.settings), 'تقرير Z');
  return res;
}

// Called when the POS view opens: ask once per login to open a shift with the opening cash.
function maybePromptOpenShift() {
  if (!userCanPos() || sessionStorage.getItem('spx_shift_prompted') === '1') return;
  sessionStorage.setItem('spx_shift_prompted', '1');
  refreshShiftChip().then(() => {
    if (!ShiftState.current && window.AppState.currentView === 'pos') openShiftModal();
  });
}

// ===== Reports tab =====
async function loadShiftsReport() {
  const body = document.getElementById('repShiftsBody');
  if (!body) return;
  const from = document.getElementById('repFromDate')?.value || '';
  const to = document.getElementById('repToDate')?.value || '';
  body.innerHTML = '<tr><td colspan="10" class="text-center">جارٍ التحميل...</td></tr>';
  try {
    const rows = await apiRequest(`/api/shifts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="10" class="text-center">لا توجد ورديات في هذه الفترة</td></tr>';
      return;
    }
    body.innerHTML = rows.map((sh) => {
      const sm = sh.summary || {};
      const open = sh.status === 'مفتوحة';
      const diff = Number(sh.difference || 0);
      const diffCell = open ? '-' : `<span class="${Math.abs(diff) < 0.01 ? 'text-success' : 'text-danger'}">${diff > 0 ? '+' : ''}${fmt(diff)}</span>`;
      return `<tr>
        <td>${sh.id}</td>
        <td>${escapeHtml(sh.terminal_name)}</td>
        <td dir="ltr">${escapeHtml(sh.opened_at)}<br/><small>${escapeHtml(sh.opened_by || '')}</small></td>
        <td dir="ltr">${escapeHtml(sh.closed_at || '-')}<br/><small>${escapeHtml(sh.closed_by || '')}</small></td>
        <td>${fmt(sm.net_sales)}</td>
        <td>${fmt(open ? sm.expected_cash : sh.expected_cash)}</td>
        <td>${open ? '-' : fmt(sh.counted_cash)}</td>
        <td>${diffCell}</td>
        <td><span class="badge ${open ? 'badge-warning' : 'badge-success'}">${escapeHtml(sh.status)}</span></td>
        <td style="white-space:nowrap;">
          <button class="btn btn-outline btn-sm" data-shift-print="${sh.id}">${open ? 'تقرير X' : 'طباعة Z'}</button>
          ${open ? `<button class="btn btn-danger btn-sm" data-shift-close="${sh.id}">إغلاق</button>` : ''}
        </td>
      </tr>`;
    }).join('');
    body.querySelectorAll('[data-shift-print]').forEach((btn) => btn.addEventListener('click', async () => {
      try {
        const r = await apiRequest(`/api/shifts/${btn.dataset.shiftPrint}`);
        printOrPreview(renderZReportHtml(r.shift, r.summary, r.settings), r.shift.status === 'مفتوحة' ? 'تقرير X' : 'تقرير Z');
      } catch (err) { showAlert(err.message); }
    }));
    body.querySelectorAll('[data-shift-close]').forEach((btn) => btn.addEventListener('click', async () => {
      const v = prompt('اكتب المبلغ الموجود فعلياً في درج هذا الجهاز بعد العدّ:');
      if (v === null || v.trim() === '' || !Number.isFinite(Number(v))) return;
      try {
        await closeShiftAndPrint(btn.dataset.shiftClose, Number(v), 'أُغلقت من التقارير');
        loadShiftsReport();
      } catch (err) { showAlert(err.message); }
    }));
  } catch (err) {
    body.innerHTML = `<tr><td colspan="10" class="text-center">${escapeHtml(err.message)}</td></tr>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('shiftChipBtn')?.addEventListener('click', openShiftModal);
  document.querySelector('#reportTabs [data-tab="shifts"]')?.addEventListener('click', loadShiftsReport);
});
