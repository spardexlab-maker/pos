let salesLineChart = null;
let categoryDoughnutChart = null;

function localDateStr(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function loadReportsView() {
  try {
    const users = await apiRequest('/api/users');
    const userSel = document.getElementById('repUserFilter');
    const prevVal = userSel.value || 'all';
    userSel.innerHTML = `<option value="all">كل الكاشير</option>` +
      users.map((u) => `<option value="${u.id}">${escapeHtml(u.full_name)}</option>`).join('');
    userSel.value = prevVal;
  } catch { /* ignore */ }

  await fetchAndRenderReports();
}

function getReportQueryParams() {
  const params = new URLSearchParams();
  const from = document.getElementById('repFromDate').value;
  const to = document.getElementById('repToDate').value;
  const userId = document.getElementById('repUserFilter').value;
  const pay = document.getElementById('repPayFilter').value;
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (userId && userId !== 'all') params.set('user_id', userId);
  if (pay && pay !== 'all') params.set('payment_method', pay);
  return params.toString();
}

async function fetchAndRenderReports() {
  try {
    const qs = getReportQueryParams();
    const data = await apiRequest(`/api/reports/overview${qs ? '?' + qs : ''}`);

    document.getElementById('kpiSales').textContent = fmt(data.kpi.total_sales);
    document.getElementById('kpiProfit').textContent = fmt(data.kpi.total_profit);
    document.getElementById('kpiExpenses').textContent = fmt(data.kpi.total_expenses || 0);
    const netProfitVal = Number(data.kpi.net_profit ?? (Number(data.kpi.total_profit) - Number(data.kpi.total_expenses || 0)));
    const netProfitEl = document.getElementById('kpiNetProfit');
    netProfitEl.textContent = fmt(netProfitVal);
    netProfitEl.className = `kpi-val ${netProfitVal >= 0 ? 'green' : 'red'}`;
    document.getElementById('kpiInvoices').textContent = data.kpi.invoice_count;
    document.getElementById('kpiLowStock').textContent = data.kpi.low_stock_count;

    // Expenses sub-tab in reports
    const expCatBody = document.getElementById('repExpensesCatBody');
    if (expCatBody) {
      expCatBody.innerHTML = (data.expensesByCategory || []).length
        ? data.expensesByCategory.map((c) => `<tr><td><span class="badge badge-warning">${escapeHtml(c.category)}</span></td><td>${c.count}</td><td style="color:var(--danger); font-weight:700;">${fmt(c.total)}</td></tr>`).join('')
        : `<tr><td colspan="3" style="color:var(--muted);">لا توجد مصاريف في هذه الفترة</td></tr>`;
    }
    const expListBody = document.getElementById('repExpensesBody');
    if (expListBody) {
      expListBody.innerHTML = (data.expensesList || []).length
        ? data.expensesList.map((ex) => `<tr><td>${escapeHtml(ex.expense_date)}</td><td><strong>${escapeHtml(ex.title)}</strong></td><td>${escapeHtml(ex.category)}</td><td style="color:var(--danger); font-weight:700;">${fmt(ex.amount)}</td><td>${escapeHtml(ex.notes || '-')}</td><td>${escapeHtml(ex.user_name || '-')}</td></tr>`).join('')
        : `<tr><td colspan="6" style="color:var(--muted);">لا توجد مصاريف مسجلة</td></tr>`;
    }

    if (data.bestCashier) {
      document.getElementById('bestCashierName').textContent = data.bestCashier.user_name;
      document.getElementById('bestCashierTotal').textContent = fmt(data.bestCashier.total);
    } else {
      document.getElementById('bestCashierName').textContent = '-';
      document.getElementById('bestCashierTotal').textContent = fmt(0);
    }

    const topBody = document.getElementById('topProductsBody');
    const topSlice = data.byProduct.slice(0, 6);
    topBody.innerHTML = topSlice.length
      ? topSlice.map((r) => `<tr><td>${escapeHtml(r.product_name)}</td><td>${fmtQty(r.quantity)}</td><td>${fmt(r.revenue)}</td></tr>`).join('')
      : `<tr><td colspan="3" style="color:var(--muted);">لا توجد مبيعات</td></tr>`;

    renderReportCharts(data.dailySales, data.byCategory);

    document.getElementById('repProductsBody').innerHTML = data.byProduct.length
      ? data.byProduct.map((r) => `<tr><td>${escapeHtml(r.barcode)}</td><td>${escapeHtml(r.product_name)}</td><td>${fmtQty(r.quantity)}</td><td>${fmt(r.revenue)}</td></tr>`).join('')
      : `<tr><td colspan="4" style="color:var(--muted);">لا توجد بيانات</td></tr>`;

    document.getElementById('repCategoriesBody').innerHTML = data.byCategory.length
      ? data.byCategory.map((r) => `<tr><td>${escapeHtml(r.category_name)}</td><td>${r.operations_count}</td><td>${fmt(r.revenue)}</td></tr>`).join('')
      : `<tr><td colspan="3" style="color:var(--muted);">لا توجد بيانات</td></tr>`;

    const invSlice = data.inventory.slice(0, 200);
    let invHtml = invSlice.length
      ? invSlice.map((p) => {
          let badge = `<span class="badge badge-success">متوفر</span>`;
          if (Number(p.stock) <= 0) badge = `<span class="badge badge-danger">نفد</span>`;
          else if (Number(p.stock) <= Number(p.min_stock)) badge = `<span class="badge badge-warning">منخفض</span>`;
          return `<tr><td>${escapeHtml(p.barcode)}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category_name)}</td><td>${fmt(p.cost)}</td><td>${fmt(p.price)}</td><td><strong>${p.stock}</strong></td><td>${expiryBadgeHtml(p.expiry_date)}</td><td>${badge}</td></tr>`;
        }).join('')
      : `<tr><td colspan="8" style="color:var(--muted);">لا توجد منتجات</td></tr>`;
    const invTotal = data.inventoryTotal ?? data.inventory.length;
    if (invTotal > invSlice.length) {
      invHtml += `<tr><td colspan="8" style="color:var(--muted); font-weight:700;">يظهر أقل ${invSlice.length} منتج مخزوناً من أصل ${invTotal.toLocaleString('en-US')} منتج</td></tr>`;
    }
    document.getElementById('repInventoryBody').innerHTML = invHtml;

    const invBody = document.getElementById('repInvoicesBody');
    invBody.innerHTML = data.invoices.length
      ? data.invoices.map((inv) => {
          const st = inv.status || 'مكتمل';
          const stBadge = st === 'مرتجع كلي'
            ? `<span class="badge badge-danger">${st}</span>`
            : st === 'مرتجع جزئي'
              ? `<span class="badge badge-warning">${st}</span>`
              : `<span class="badge badge-success">${st}</span>`;
          return `
            <tr>
              <td><strong>#${inv.invoice_number}</strong></td>
              <td>${escapeHtml(inv.created_at)}</td>
              <td>${escapeHtml(inv.customer_name)}</td>
              <td>${escapeHtml(inv.user_name)}${inv.terminal_name ? `<div style="font-size:11px; color:var(--muted);">${escapeHtml(inv.terminal_name)}</div>` : ''}</td>
              <td>${escapeHtml(inv.payment_method)}</td>
              <td>${stBadge}</td>
              <td><strong>${fmt(inv.net_total)}</strong></td>
              <td><button class="btn btn-primary btn-sm" data-view-inv="${inv.id}">عرض</button></td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="8" style="color:var(--muted);">لا توجد فواتير</td></tr>`;

    invBody.querySelectorAll('[data-view-inv]').forEach((btn) => {
      btn.addEventListener('click', () => openInvoiceDetails(btn.dataset.viewInv));
    });

    document.getElementById('repActivityBody').innerHTML = data.activity.length
      ? data.activity.map((a) => `
          <tr>
            <td>${escapeHtml(a.created_at)}</td>
            <td>${escapeHtml(a.user_name)}</td>
            <td><code>${escapeHtml(a.action)}</code></td>
            <td>${escapeHtml(a.details)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="4" style="color:var(--muted);">لا يوجد نشاط مسجل</td></tr>`;
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderReportCharts(dailySales, byCategory) {
  if (typeof Chart === 'undefined') return;

  const lineCtx = document.getElementById('salesLineChart').getContext('2d');
  if (salesLineChart) salesLineChart.destroy();
  salesLineChart = new Chart(lineCtx, {
    type: 'line',
    data: {
      labels: dailySales.map((d) => d.day),
      datasets: [{
        label: 'المبيعات',
        data: dailySales.map((d) => d.total),
        borderColor: '#3498db',
        backgroundColor: 'rgba(52, 152, 219, 0.14)',
        fill: true,
        tension: 0.3,
        pointRadius: 4
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
  });

  const doughCtx = document.getElementById('categoryDoughnutChart').getContext('2d');
  if (categoryDoughnutChart) categoryDoughnutChart.destroy();
  const colors = ['#2ecc71', '#3498db', '#f39c12', '#9b59b6', '#e74c3c', '#1abc9c', '#34495e'];
  categoryDoughnutChart = new Chart(doughCtx, {
    type: 'doughnut',
    data: {
      labels: byCategory.map((c) => c.category_name),
      datasets: [{
        data: byCategory.map((c) => c.revenue),
        backgroundColor: byCategory.map((_, i) => colors[i % colors.length])
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } } }
  });
}

async function openInvoiceDetails(saleId) {
  try {
    const res = await apiRequest(`/api/sales/${saleId}`);
    const { sale, items, settings } = res;
    const rowsHtml = items.map((it) => `
      <tr>
        <td>${escapeHtml(it.product_name)}</td>
        <td>×${fmtQty(it.quantity, !!it.unit)}${Number(it.returned_qty) > 0 ? ` <span class="badge badge-danger">مرتجع ${fmtQty(it.returned_qty, !!it.unit)}</span>` : ''}</td>
        <td>${fmt(it.line_total)}</td>
      </tr>
    `).join('');

    const canReturn = items.some((it) => Number(it.quantity) > Number(it.returned_qty || 0));

    document.getElementById('invoiceDetailsBody').innerHTML = `
      <h3 style="text-align:center; margin-bottom:12px;">فاتورة #${sale.invoice_number}</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div style="margin-top:14px; padding-top:10px; border-top:1px solid var(--border);">
        <div class="summary-row"><span>المجموع:</span><strong>${fmt(sale.subtotal)}</strong></div>
        ${Number(sale.discount) > 0 ? `<div class="summary-row"><span>الخصم:</span><strong>-${fmt(sale.discount)}</strong></div>` : ''}
        <div class="summary-row" style="font-size:16px;"><span>الصافي:</span><strong>${fmt(sale.net_total)}</strong></div>
        <div style="font-size:12px; color:var(--muted);">الدفع: ${escapeHtml(sale.payment_method)} | الكاشير: ${escapeHtml(sale.user_name)}${sale.terminal_name ? ` | الجهاز: ${escapeHtml(sale.terminal_name)}` : ''} | الحالة: ${escapeHtml(sale.status || 'مكتمل')}</div>
      </div>
      <div style="display:flex; gap:8px; justify-content:center; margin-top:16px;">
        <button class="btn btn-dark" id="reprintInvBtn">طباعة</button>
        ${canReturn ? `<button class="btn btn-warning" id="openReturnBtn">مرتجع مبيعات</button>` : ''}
      </div>
    `;
    document.getElementById('reprintInvBtn').addEventListener('click', () => {
      closeModal('invoiceDetailsModal');
      openReceiptModal(sale, items, settings);
    });
    document.getElementById('openReturnBtn')?.addEventListener('click', () => {
      closeModal('invoiceDetailsModal');
      openSalesReturnModal(sale, items);
    });
    openModal('invoiceDetailsModal');
  } catch (err) {
    showAlert(err.message);
  }
}

function openSalesReturnModal(sale, items) {
  document.getElementById('salesReturnTitle').textContent = `مرتجع مبيعات — فاتورة #${sale.invoice_number}`;
  const returnable = items.filter((it) => Number(it.quantity) > Number(it.returned_qty || 0));

  document.getElementById('salesReturnBody').innerHTML = `
    <form id="doSalesReturnForm">
      <div class="table-wrap" style="margin-bottom:12px;">
        <table>
          <thead><tr><th>الصنف</th><th>المتبقي للإرجاع</th><th>كمية المرتجع</th></tr></thead>
          <tbody>
            ${returnable.map((it) => {
              const rem = Math.round((Number(it.quantity) - Number(it.returned_qty || 0)) * 10000) / 10000;
              return `
                <tr>
                  <td>${escapeHtml(it.product_name)}</td>
                  <td>${fmtQty(rem, !!it.unit)}</td>
                  <td><input type="number" class="form-control ret-qty-input" data-si-id="${it.id}" min="0" max="${rem}" step="${it.unit ? 'any' : '1'}" value="0" style="width:90px; margin:0 auto; text-align:center;" /></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
      <div class="form-group">
        <label>سبب الإرجاع (اختياري)</label>
        <input type="text" id="returnReasonInput" class="form-control" placeholder="مثال: استبدال أو طلب الزبون" />
      </div>
      <div style="display:flex; gap:8px;">
        <button type="button" id="returnAllBtn" class="btn btn-outline btn-block">تحديد الكل</button>
        <button type="submit" class="btn btn-danger btn-block">تأكيد المرتجع</button>
      </div>
    </form>
  `;

  document.getElementById('returnAllBtn').addEventListener('click', () => {
    document.querySelectorAll('.ret-qty-input').forEach((inp) => { inp.value = inp.max; });
  });

  document.getElementById('doSalesReturnForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payloadItems = [];
    document.querySelectorAll('.ret-qty-input').forEach((inp) => {
      const q = Number(inp.value) || 0;
      if (q > 0) payloadItems.push({ sale_item_id: Number(inp.dataset.siId), return_qty: q });
    });
    if (payloadItems.length === 0) {
      showToast('حدد كمية للإرجاع أولاً', 'error');
      return;
    }
    try {
      const res = await apiRequest(`/api/sales/${sale.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ items: payloadItems, reason: document.getElementById('returnReasonInput').value.trim() })
      });
      closeModal('salesReturnModal');
      await fetchAndRenderReports();
      if (typeof refreshAlerts === 'function') refreshAlerts();
      showAlert(`تم تنفيذ المرتجع بنجاح! المبلغ المسترد: ${fmt(res.total_refund)}`);
    } catch (err) {
      showAlert(err.message);
    }
  });

  openModal('salesReturnModal');
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#reportTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#reportTabs .tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.rep-tab-pane').forEach((p) => p.classList.add('hidden'));
      document.getElementById(`rep-tab-${btn.dataset.tab}`)?.classList.remove('hidden');
    });
  });

  document.getElementById('repTodayBtn').addEventListener('click', () => {
    const today = localDateStr();
    document.getElementById('repFromDate').value = today;
    document.getElementById('repToDate').value = today;
    fetchAndRenderReports();
  });

  document.getElementById('repWeekBtn').addEventListener('click', () => {
    const now = new Date();
    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 6);
    document.getElementById('repFromDate').value = localDateStr(weekAgo);
    document.getElementById('repToDate').value = localDateStr(now);
    fetchAndRenderReports();
  });

  document.getElementById('repMonthBtn').addEventListener('click', () => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    document.getElementById('repFromDate').value = localDateStr(first);
    document.getElementById('repToDate').value = localDateStr(now);
    fetchAndRenderReports();
  });

  document.getElementById('repRefreshBtn').addEventListener('click', fetchAndRenderReports);

  document.getElementById('repCsvBtn').addEventListener('click', () => {
    const qs = getReportQueryParams();
    const sep = qs ? '&' : '';
    window.location.href = `/api/reports/export-csv?${qs}${sep}token=${encodeURIComponent(window.AppState.token)}`;
  });

  document.getElementById('repPdfBtn').addEventListener('click', () => {
    document.body.classList.add('printing-report');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-report'), 500);
  });
});
