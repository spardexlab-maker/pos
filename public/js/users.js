let cachedUsers = [];

async function loadUsersView() {
  try {
    cachedUsers = await apiRequest('/api/users');
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = cachedUsers.map((u) => `
      <tr>
        <td><strong>${escapeHtml(u.full_name)}</strong></td>
        <td>${escapeHtml(u.username)}</td>
        <td>${escapeHtml(u.role)}</td>
        <td>
          <div class="action-btns">
            <button class="btn btn-primary btn-sm" data-stats-user="${u.id}">إحصائيات</button>
            <button class="btn btn-warning btn-sm" data-edit-user="${u.id}">تعديل</button>
            ${u.username !== 'admin' ? `<button class="btn btn-danger btn-sm" data-del-user="${u.id}">حذف</button>` : ''}
          </div>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-stats-user]').forEach((btn) => {
      btn.addEventListener('click', () => openUserStats(btn.dataset.statsUser));
    });

    tbody.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const user = cachedUsers.find((x) => String(x.id) === btn.dataset.editUser);
        if (user) openUserFormModal(user);
      });
    });

    tbody.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('هل أنت متأكد من حذف هذا المستخدم؟')) return;
        try {
          await apiRequest(`/api/users/${btn.dataset.delUser}`, { method: 'DELETE' });
          await loadUsersView();
          showToast('تم حذف المستخدم', 'success');
        } catch (err) {
          showAlert(err.message);
        }
      });
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function openUserStats(userId) {
  try {
    const s = await apiRequest(`/api/users/${userId}/stats`);
    document.getElementById('userStatsTitle').textContent = `إحصائيات: ${s.full_name}`;
    document.getElementById('statTotalSales').textContent = fmt(s.total_sales);
    document.getElementById('statInvCount').textContent = s.invoice_count;
    document.getElementById('statAvgInv').textContent = fmt(s.avg_invoice);
    document.getElementById('statLastLogin').textContent = s.last_login;
    openModal('userStatsModal');
  } catch (err) {
    showAlert(err.message);
  }
}

function openUserFormModal(user = null) {
  document.getElementById('userForm').reset();
  document.getElementById('userModalTitle').textContent = user ? 'تعديل بيانات المستخدم' : 'مستخدم جديد';
  document.getElementById('userEditId').value = user ? user.id : '';
  document.getElementById('userFullName').value = user ? user.full_name : '';
  document.getElementById('userUsername').value = user ? user.username : '';
  document.getElementById('userPassword').required = !user;
  document.getElementById('userRole').value = user ? user.role : 'كاشير';

  const perms = user ? (user.permissions || {}) : { pos: true, products: false, expenses: false, reports: false, users: false, settings: false };
  document.getElementById('permPos').checked = Boolean(perms.pos);
  document.getElementById('permProducts').checked = Boolean(perms.products);
  document.getElementById('permExpenses').checked = Boolean(perms.expenses);
  document.getElementById('permReports').checked = Boolean(perms.reports);
  document.getElementById('permUsers').checked = Boolean(perms.users);
  document.getElementById('permSettings').checked = Boolean(perms.settings);

  openModal('userModal');
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('addUserBtn').addEventListener('click', () => openUserFormModal(null));

  document.getElementById('userRole').addEventListener('change', (e) => {
    if (e.target.value === 'مدير') {
      document.getElementById('permPos').checked = true;
      document.getElementById('permProducts').checked = true;
      document.getElementById('permExpenses').checked = true;
      document.getElementById('permReports').checked = true;
      document.getElementById('permUsers').checked = true;
      document.getElementById('permSettings').checked = true;
    }
  });

  document.getElementById('userForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('userEditId').value;
    const payload = {
      full_name: document.getElementById('userFullName').value.trim(),
      username: document.getElementById('userUsername').value.trim(),
      password: document.getElementById('userPassword').value,
      role: document.getElementById('userRole').value,
      permissions: {
        pos: document.getElementById('permPos').checked,
        products: document.getElementById('permProducts').checked,
        expenses: document.getElementById('permExpenses').checked,
        reports: document.getElementById('permReports').checked,
        users: document.getElementById('permUsers').checked,
        settings: document.getElementById('permSettings').checked
      }
    };
    try {
      if (id) {
        await apiRequest(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/users', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal('userModal');
      await loadUsersView();
      showToast('تم حفظ بيانات المستخدم', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });
});
