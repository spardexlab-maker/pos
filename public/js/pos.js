const PosState = {
  categories: [],
  products: [],
  selectedCategory: 'all',
  searchQuery: '',
  renderLimit: 60,
  tabs: [],
  activeTabId: 1,
  nextTabSeq: 2
};

function initPosTabs() {
  try {
    const saved = JSON.parse(localStorage.getItem('super_pos_tabs_v1') || 'null');
    if (saved && Array.isArray(saved.tabs) && saved.tabs.length > 0) {
      PosState.tabs = saved.tabs;
      PosState.activeTabId = saved.activeTabId || saved.tabs[0].id;
      PosState.nextTabSeq = saved.nextTabSeq || (Math.max(...saved.tabs.map((t) => t.id)) + 1);
      return;
    }
  } catch { /* ignore */ }
  PosState.tabs = [{ id: 1, label: 'فاتورة 1', items: [], discount: 0, paymentMethod: 'نقد', paidAmount: '' }];
  PosState.activeTabId = 1;
  PosState.nextTabSeq = 2;
}

function persistPosTabs() {
  try {
    localStorage.setItem('super_pos_tabs_v1', JSON.stringify({
      tabs: PosState.tabs,
      activeTabId: PosState.activeTabId,
      nextTabSeq: PosState.nextTabSeq
    }));
  } catch { /* ignore */ }
}

function getActiveTab() {
  let tab = PosState.tabs.find((t) => t.id === PosState.activeTabId);
  if (!tab) {
    if (PosState.tabs.length === 0) {
      tab = { id: PosState.nextTabSeq++, label: 'فاتورة 1', items: [], discount: 0, paymentMethod: 'نقد', paidAmount: '' };
      PosState.tabs.push(tab);
    } else {
      tab = PosState.tabs[0];
    }
    PosState.activeTabId = tab.id;
  }
  return tab;
}

function syncInputsFromActiveTab() {
  const tab = getActiveTab();
  document.getElementById('cartPanelHeader').textContent = `سلة المشتريات — ${tab.label}`;
  document.getElementById('cartDiscountInput').value = tab.discount || 0;
  document.getElementById('cartPaidInput').value = tab.paidAmount || '';
  document.querySelectorAll('.pay-btn').forEach((b) => b.classList.toggle('active', b.dataset.pay === (tab.paymentMethod || 'نقد')));
  document.getElementById('cashChangeBox').classList.toggle('hidden', (tab.paymentMethod || 'نقد') !== 'نقد');
}

function switchPosTab(tabId) {
  PosState.activeTabId = tabId;
  persistPosTabs();
  syncInputsFromActiveTab();
  renderCart();
  renderPosTabsBar();
}

function createNewPosTab() {
  const num = PosState.nextTabSeq++;
  const newTab = {
    id: num,
    label: `فاتورة ${num}`,
    items: [],
    discount: 0,
    paymentMethod: 'نقد',
    paidAmount: ''
  };
  PosState.tabs.push(newTab);
  switchPosTab(newTab.id);
}

function closePosTab(tabId) {
  const tab = PosState.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  if (tab.items.length > 0 && !confirm(`إغلاق "${tab.label}" وحذف الأصناف التي بداخلها؟`)) return;

  if (PosState.tabs.length === 1) {
    tab.items = [];
    tab.discount = 0;
    tab.paidAmount = '';
    tab.paymentMethod = 'نقد';
  } else {
    const idx = PosState.tabs.findIndex((t) => t.id === tabId);
    PosState.tabs.splice(idx, 1);
    if (PosState.activeTabId === tabId) {
      PosState.activeTabId = PosState.tabs[Math.max(0, idx - 1)].id;
    }
  }
  persistPosTabs();
  syncInputsFromActiveTab();
  renderCart();
  renderPosTabsBar();
}

function renderPosTabsBar() {
  const bar = document.getElementById('posTabsBar');
  if (!bar) return;

  let html = PosState.tabs.map((tab) => {
    const isActive = tab.id === PosState.activeTabId;
    const itemCount = tab.items.reduce((s, it) => s + it.quantity, 0);
    const total = Math.max(0, tab.items.reduce((s, it) => s + it.price * it.quantity, 0) - Number(tab.discount || 0));
    const hasItemsClass = itemCount > 0 ? 'has-items' : '';
    const metaText = itemCount > 0 ? `${itemCount} صنف • ${fmt(total)}` : 'فارغة';
    const closeBtn = PosState.tabs.length > 1 || itemCount > 0
      ? `<button type="button" class="pos-tab-close" data-close-tab="${tab.id}" title="إغلاق الفاتورة">&times;</button>` : '';
    return `
      <div class="pos-invoice-tab ${isActive ? 'active' : ''} ${hasItemsClass}" data-switch-tab="${tab.id}">
        <span>${escapeHtml(tab.label)}</span>
        <span class="pos-tab-meta">${metaText}</span>
        ${closeBtn}
      </div>
    `;
  }).join('');

  html += `<button type="button" id="addNewPosTabBtn" class="pos-tab-add">+ فاتورة جديدة</button>`;
  bar.innerHTML = html;

  bar.querySelectorAll('[data-switch-tab]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-tab]')) return;
      switchPosTab(Number(el.dataset.switchTab));
    });
  });

  bar.querySelectorAll('[data-close-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closePosTab(Number(btn.dataset.closeTab));
    });
  });

  document.getElementById('addNewPosTabBtn')?.addEventListener('click', createNewPosTab);
}

async function loadPosData() {
  if (PosState.tabs.length === 0) initPosTabs();
  try {
    const [cats, prods] = await Promise.all([
      apiRequest('/api/categories'),
      apiRequest('/api/products')
    ]);
    PosState.categories = cats;
    PosState.products = prods;
    syncInputsFromActiveTab();
    renderPosCategories();
    renderPosProducts();
    renderCart();
    renderPosTabsBar();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderPosCategories() {
  const list = document.getElementById('posCategoriesList');
  let html = `<button class="pos-cat-btn ${PosState.selectedCategory === 'all' ? 'active' : ''}" data-cat="all">الكل</button>`;
  for (const c of PosState.categories) {
    const active = String(PosState.selectedCategory) === String(c.id) ? 'active' : '';
    html += `<button class="pos-cat-btn ${active}" data-cat="${c.id}">${escapeHtml(c.name)}</button>`;
  }
  list.innerHTML = html;
  list.querySelectorAll('.pos-cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      PosState.selectedCategory = btn.dataset.cat;
      renderPosCategories();
      renderPosProducts(true);
    });
  });
}

function renderPosProducts(resetLimit = true) {
  if (resetLimit) PosState.renderLimit = 60;
  const grid = document.getElementById('posProductsGrid');
  const q = PosState.searchQuery.trim().toLowerCase();
  const filtered = PosState.products.filter((p) => {
    const catMatch = PosState.selectedCategory === 'all' || String(p.category_id) === String(PosState.selectedCategory);
    const varMatch = (p.variants || []).some((v) => (v.barcode || '').toLowerCase().includes(q));
    const searchMatch = !q || p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q) || varMatch;
    return catMatch && searchMatch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; color:var(--muted); padding:30px;">لا توجد نتائج</div>`;
    return;
  }

  const limit = PosState.renderLimit || 60;
  const visible = filtered.slice(0, limit);

  let html = visible.map((p) => {
    const imgHtml = p.image
      ? `<img src="${escapeHtml(p.image)}" class="product-card-img" alt="${escapeHtml(p.name)}" />`
      : `<div class="product-card-img">📦</div>`;
    const lowClass = Number(p.stock) <= Number(p.min_stock) ? 'low' : '';
    const varBadge = (p.variants && p.variants.length > 0)
      ? `<span class="badge badge-warning" style="margin-bottom:4px;">${p.variants.length} خيارات</span>` : '';
    return `
      <div class="product-card" data-prod-id="${p.id}">
        ${imgHtml}
        <div class="product-card-name">${escapeHtml(p.name)}</div>
        ${varBadge}
        <div class="product-card-stock ${lowClass}">مخزون: ${p.stock}</div>
        <div class="product-card-price">${fmt(p.price)}</div>
      </div>
    `;
  }).join('');

  if (filtered.length > visible.length) {
    html += `
      <div style="grid-column:1/-1; text-align:center; padding:12px;">
        <button id="posLoadMoreBtn" class="btn btn-outline">
          عرض المزيد (يظهر ${visible.length.toLocaleString('en-US')} من ${filtered.length.toLocaleString('en-US')} منتج)
        </button>
      </div>
    `;
  }

  grid.innerHTML = html;

  grid.querySelectorAll('.product-card').forEach((card) => {
    card.addEventListener('click', () => {
      const prod = PosState.products.find((p) => String(p.id) === card.dataset.prodId);
      if (!prod) return;
      if (prod.variants && prod.variants.length > 0) {
        openVariantPicker(prod);
      } else {
        addToCart(prod);
      }
    });
  });

  document.getElementById('posLoadMoreBtn')?.addEventListener('click', () => {
    PosState.renderLimit = (PosState.renderLimit || 60) + 60;
    renderPosProducts(false);
  });
}

function openVariantPicker(product) {
  document.getElementById('variantPickerTitle').textContent = `اختر خيار: ${product.name}`;
  const list = document.getElementById('variantPickerList');
  list.innerHTML = product.variants.map((v) => `
    <div class="variant-pick-card" data-pick-var="${v.id}">
      <div style="font-weight:800; margin-bottom:4px;">${escapeHtml(v.name)}</div>
      <div style="font-size:12px; color:var(--muted); margin-bottom:4px;">مخزون: ${v.stock}</div>
      <div style="font-weight:800; color:var(--success);">${fmt(v.price)}</div>
    </div>
  `).join('');

  list.querySelectorAll('[data-pick-var]').forEach((el) => {
    el.addEventListener('click', () => {
      const v = product.variants.find((x) => String(x.id) === el.dataset.pickVar);
      if (v) addToCart(product, v);
      closeModal('variantPickerModal');
    });
  });
  openModal('variantPickerModal');
}

function addToCart(product, variant = null) {
  const tab = getActiveTab();
  const key = variant ? `${product.id}-${variant.id}` : `${product.id}`;
  const existing = tab.items.find((c) => c.key === key);
  if (existing) {
    existing.quantity += 1;
  } else {
    tab.items.push({
      key,
      product_id: product.id,
      variant_id: variant ? variant.id : null,
      name: variant ? `${product.name} (${variant.name})` : product.name,
      price: variant ? Number(variant.price) : Number(product.price),
      quantity: 1
    });
  }
  playBeep('scan');
  persistPosTabs();
  renderCart();
  renderPosTabsBar();
}

function renderCart() {
  const tab = getActiveTab();
  const container = document.getElementById('cartItemsList');
  if (tab.items.length === 0) {
    container.innerHTML = `<div style="text-align:center; color:var(--muted); padding:28px 10px; font-size:13px;">السلة فارغة</div>`;
  } else {
    container.innerHTML = tab.items.map((item, idx) => `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
        </div>
        <div class="cart-qty-ctrl">
          <button class="qty-btn" data-act="inc" data-idx="${idx}">+</button>
          <span style="min-width:22px; text-align:center; font-weight:700;">${item.quantity}</span>
          <button class="qty-btn" data-act="dec" data-idx="${idx}">-</button>
        </div>
        <div class="cart-item-total">${fmt(item.price * item.quantity, false)}</div>
        <button class="cart-remove-btn" data-act="rem" data-idx="${idx}">&times;</button>
      </div>
    `).join('');

    container.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const act = btn.dataset.act;
        if (act === 'inc') tab.items[idx].quantity += 1;
        else if (act === 'dec') {
          tab.items[idx].quantity -= 1;
          if (tab.items[idx].quantity <= 0) tab.items.splice(idx, 1);
        } else if (act === 'rem') {
          tab.items.splice(idx, 1);
        }
        persistPosTabs();
        renderCart();
        renderPosTabsBar();
      });
    });
  }
  updateCartTotals();
}

function getCartNetTotal() {
  const tab = getActiveTab();
  const subtotal = tab.items.reduce((sum, it) => sum + it.price * it.quantity, 0);
  const discount = Math.max(0, Math.min(subtotal, Number(document.getElementById('cartDiscountInput').value) || 0));
  return { subtotal, discount, net: Math.max(0, subtotal - discount) };
}

function updateCartTotals() {
  const { subtotal, net } = getCartNetTotal();
  document.getElementById('cartSubtotal').textContent = fmt(subtotal);
  document.getElementById('cartNetTotal').textContent = fmt(net);

  const paidVal = Number(document.getElementById('cartPaidInput').value) || 0;
  const changeEl = document.getElementById('cartChangeDisplay');
  if (paidVal <= 0) {
    changeEl.textContent = fmt(0);
    changeEl.style.color = 'var(--muted)';
  } else if (paidVal >= net) {
    changeEl.textContent = fmt(paidVal - net);
    changeEl.style.color = 'var(--success)';
  } else {
    changeEl.textContent = `متبقي: ${fmt(net - paidVal)}`;
    changeEl.style.color = 'var(--danger)';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initPosTabs();

  const searchInput = document.getElementById('posSearchInput');
  searchInput.addEventListener('input', () => {
    PosState.searchQuery = searchInput.value;
    renderPosProducts(true);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const code = searchInput.value.trim();
      if (!code) return;
      for (const p of PosState.products) {
        if (p.barcode === code) {
          addToCart(p);
          searchInput.value = '';
          PosState.searchQuery = '';
          renderPosProducts(true);
          return;
        }
        const mv = (p.variants || []).find((v) => v.barcode === code);
        if (mv) {
          addToCart(p, mv);
          searchInput.value = '';
          PosState.searchQuery = '';
          renderPosProducts(true);
          return;
        }
      }
    }
  });

  // Payment method buttons
  document.querySelectorAll('.pay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = getActiveTab();
      tab.paymentMethod = btn.dataset.pay;
      persistPosTabs();
      document.querySelectorAll('.pay-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('cashChangeBox').classList.toggle('hidden', tab.paymentMethod !== 'نقد');
    });
  });

  // Discount & Paid change
  document.getElementById('cartDiscountInput').addEventListener('input', (e) => {
    const tab = getActiveTab();
    tab.discount = Number(e.target.value) || 0;
    persistPosTabs();
    updateCartTotals();
    renderPosTabsBar();
  });

  document.getElementById('cartPaidInput').addEventListener('input', (e) => {
    const tab = getActiveTab();
    tab.paidAmount = e.target.value;
    persistPosTabs();
    updateCartTotals();
  });

  // Quick cash buttons
  document.querySelectorAll('.quick-cash-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const paidInput = document.getElementById('cartPaidInput');
      if (btn.dataset.cash === 'exact') {
        paidInput.value = getCartNetTotal().net;
      } else {
        const cur = Number(paidInput.value) || 0;
        paidInput.value = cur + Number(btn.dataset.cash);
      }
      const tab = getActiveTab();
      tab.paidAmount = paidInput.value;
      persistPosTabs();
      updateCartTotals();
    });
  });

  // Hold & open new tab (F4)
  document.getElementById('holdCartBtn').addEventListener('click', () => {
    const tab = getActiveTab();
    if (tab.items.length === 0) {
      showToast('الفاتورة الحالية فارغة بالفعل', 'error');
      return;
    }
    createNewPosTab();
    showToast('تم تعليق الفاتورة بالأسفل وفتح فاتورة جديدة', 'success');
  });

  // Checkout & Print
  document.getElementById('checkoutBtn').addEventListener('click', async () => {
    const tab = getActiveTab();
    if (tab.items.length === 0) {
      showToast('أضف منتجات إلى السلة أولاً', 'error');
      return;
    }
    const { discount } = getCartNetTotal();
    const paidAmount = Number(document.getElementById('cartPaidInput').value) || 0;
    try {
      const res = await apiRequest('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          items: tab.items.map((c) => ({ product_id: c.product_id, variant_id: c.variant_id, quantity: c.quantity })),
          discount,
          payment_method: tab.paymentMethod || 'نقد',
          paid_amount: paidAmount
        })
      });
      playBeep('checkout');

      // Remove completed tab if other tabs exist, otherwise reset it
      if (PosState.tabs.length > 1) {
        const idx = PosState.tabs.findIndex((t) => t.id === tab.id);
        PosState.tabs.splice(idx, 1);
        PosState.activeTabId = PosState.tabs[Math.max(0, idx - 1)].id;
      } else {
        tab.items = [];
        tab.discount = 0;
        tab.paidAmount = '';
        tab.paymentMethod = 'نقد';
      }
      persistPosTabs();
      syncInputsFromActiveTab();
      renderCart();
      renderPosTabsBar();
      await loadPosData();
      if (typeof refreshAlerts === 'function') refreshAlerts();
      openReceiptModal(res.sale, res.items, res.settings);
      showToast(`تم حفظ الفاتورة #${res.sale.invoice_number}`, 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });
});
