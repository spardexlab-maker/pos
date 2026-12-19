let cachedExpenses = [];

async function loadExpensesView() {
  try {
    const params = new URLSearchParams();
    const from = document.getElementById('expFromDate').value;
    const to = document.getElementById('expToDate').value;
    const cat = document.getElementById('expCategoryFilter').value;
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (cat && cat !== 'all') params.set('category', cat);

    const qs = params.toString();
    const data = await apiRequest(`/api/expenses${qs ? '?' + qs : ''}`);
    cachedExpenses = data.rows || [];

    document.getElementById('expTodayTotal').textContent = fmt(data.summary.today_total);
    document.getElementById('expMonthTotal').textContent = fmt(data.summary.month_total);
    document.getElementById('expFilteredTotal').textContent = fmt(data.summary.filtered_total);

    const tbody = document.getElementById('expensesTableBody');
    if (cachedExpenses.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="color:var(--muted); padding:26px;">لا توجد مصاريف مسجلة</td></tr>`;
      return;
    }

    tbody.innerHTML = cachedExpenses.map((ex) => `
      <tr>
        <td>${escapeHtml(ex.expense_date)}</td>
        <td><strong>${escapeHtml(ex.title)}</strong></td>
        <td><span class="badge badge-warning">${escapeHtml(ex.category)}</span></td>
        <td style="color:var(--danger); font-weight:800;">${fmt(ex.amount)}</td>
        <td>${escapeHtml(ex.notes || '-')}</td>
        <td>${escapeHtml(ex.user_name || '-')}</td>
        <td>
          <div class="action-btns">
            <button class="btn btn-primary btn-sm" data-edit-exp="${ex.id}">تعديل</button>
            <button class="btn btn-danger btn-sm" data-del-exp="${ex.id}">حذف</button>
          </div>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-edit-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const exp = cachedExpenses.find((x) => String(x.id) === btn.dataset.editExp);
        if (exp) openExpenseModal(exp);
      });
    });

    tbody.querySelectorAll('[data-del-exp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('هل أنت متأكد من حذف هذا المصروف؟')) return;
        try {
          await apiRequest(`/api/expenses/${btn.dataset.delExp}`, { method: 'DELETE' });
          await loadExpensesView();
          showToast('تم حذف المصروف', 'success');
        } catch (err) {
          showAlert(err.message);
        }
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openExpenseModal(exp = null) {
  document.getElementById('expenseForm').reset();
  document.getElementById('expenseModalTitle').textContent = exp ? 'تعديل مصروف' : 'إضافة مصروف جديد';
  document.getElementById('expEditId').value = exp ? exp.id : '';
  document.getElementById('expTitleInput').value = exp ? exp.title : '';
  document.getElementById('expCategoryInput').value = exp ? exp.category : 'إيجار';
  document.getElementById('expAmountInput').value = exp ? exp.amount : '';
  document.getElementById('expDateInput').value = exp ? exp.expense_date : localDateStr();
  document.getElementById('expNotesInput').value = exp ? (exp.notes || '') : '';
  openModal('expenseModal');
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('addExpenseBtn')?.addEventListener('click', () => openExpenseModal(null));
  document.getElementById('expRefreshBtn')?.addEventListener('click', loadExpensesView);
  document.getElementById('expCategoryFilter')?.addEventListener('change', loadExpensesView);

  document.getElementById('expTodayBtn')?.addEventListener('click', () => {
    const t = localDateStr();
    document.getElementById('expFromDate').value = t;
    document.getElementById('expToDate').value = t;
    loadExpensesView();
  });

  document.getElementById('expMonthBtn')?.addEventListener('click', () => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    document.getElementById('expFromDate').value = localDateStr(first);
    document.getElementById('expToDate').value = localDateStr(now);
    loadExpensesView();
  });

  document.getElementById('expAllBtn')?.addEventListener('click', () => {
    document.getElementById('expFromDate').value = '';
    document.getElementById('expToDate').value = '';
    document.getElementById('expCategoryFilter').value = 'all';
    loadExpensesView();
  });

  document.getElementById('expenseForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('expEditId').value;
    const payload = {
      title: document.getElementById('expTitleInput').value.trim(),
      category: document.getElementById('expCategoryInput').value,
      amount: Number(document.getElementById('expAmountInput').value),
      expense_date: document.getElementById('expDateInput').value || localDateStr(),
      notes: document.getElementById('expNotesInput').value.trim()
    };
    try {
      if (id) {
        await apiRequest(`/api/expenses/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/expenses', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal('expenseModal');
      await loadExpensesView();
      showToast('تم حفظ المصروف بنجاح', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });
});
