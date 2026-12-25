const PosState = {
  categories: [],
  products: [],
  selectedCategory: 'all',
  searchQuery: '',
  renderLimit: 60,
  tabs: [],
  activeTabId: 1,
  nextTabSeq: 2,
  checkoutBusy: false,
  stale: false,
  total: 0,          // products matching the current category/search on the server
  querySeq: 0,       // ignores late responses from older searches
  catalogEmpty: false
};

const POS_PAGE = 60;

// The catalog can hold 100k+ products, so the POS asks the main computer for one page at a time
// (category + search are filtered server-side) instead of downloading the whole list.
function fetchPosPage(offset, limit) {
  const params = new URLSearchParams({ paged: '1', offset: String(offset), limit: String(limit) });
  if (PosState.selectedCategory !== 'all') params.set('category_id', PosState.selectedCategory);
  const q = PosState.searchQuery.trim();
  if (q) params.set('search', q);
  return apiRequest(`/api/products?${params.toString()}`);
}

async function queryPosProducts(limit = POS_PAGE) {
  const seq = ++PosState.querySeq;
  try {
    const res = await fetchPosPage(0, limit);
    if (seq !== PosState.querySeq) return false;
    PosState.products = res.items;
    PosState.total = res.total;
    if (PosState.selectedCategory === 'all' && !PosState.searchQuery.trim()) PosState.catalogEmpty = res.total === 0;
    drawPosProducts();
    return true;
  } catch (err) {
    if (seq === PosState.querySeq) showToast(err.message, 'error');
    return false;
  }
}

function newClientRef() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

// Apply absolute stock values pushed by the server (sale / return on any terminal)
function applyStockUpdates(updates) {
  if (!Array.isArray(updates) || updates.length === 0) return;
  const byId = new Map(PosState.products.map((p) => [p.id, p]));
  let changed = false;
  for (const u of updates) {
    const p = byId.get(u.product_id);
    if (!p) continue;
    if (u.seq && p._seq && u.seq < p._seq) continue; // older value arrived late: ignore
    if (u.seq) p._seq = u.seq;
    p.stock = u.stock;
    if (u.variant_id && Array.isArray(p.variants)) {
      const v = p.variants.find((x) => x.id === u.variant_id);
      if (v) v.stock = u.variant_stock;
    }
    changed = true;
  }
  if (changed && window.AppState.currentView === 'pos') renderPosProducts(false);
}

// Reload products & categories in the background without losing the cashier's place
async function refreshPosCatalogSilently() {
  try {
    PosState.categories = await apiRequest('/api/categories');
    PosState.stale = false;
    renderPosCategories();
    // re-fetch the rows the cashier is looking at (keeps "load more" progress)
    await queryPosProducts(Math.max(POS_PAGE, Math.min(500, PosState.products.length)));
  } catch { /* ignore: will retry on next event */ }
}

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
    const itemCount = tab.items.reduce((s, it) => s + (it.byWeight ? 1 : it.quantity), 0);
    const total = Math.max(0, tab.items.reduce((s, it) => s + cartLineTotal(it), 0) - Number(tab.discount || 0));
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
    syncInputsFromActiveTab();
    renderCart();
    PosState.categories = await apiRequest('/api/categories');
    renderPosCategories();
    await queryPosProducts();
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

// resetLimit=true: new category/search -> ask the server. false: redraw the rows already loaded
// (stock update, settings change).
function renderPosProducts(resetLimit = true) {
  if (resetLimit) return queryPosProducts();
  drawPosProducts();
  return Promise.resolve(true);
}

function drawPosProducts() {
  const grid = document.getElementById('posProductsGrid');
  const visible = PosState.products;

  if (visible.length === 0) {
    grid.innerHTML = PosState.catalogEmpty
      ? `<div class="pos-empty-state"><div class="pos-empty-icon">📦</div><div class="pos-empty-title">لا توجد منتجات بعد</div><div>أضف منتجاتك من شاشة <strong>المنتجات</strong> أو استوردها من ملف Excel / CSV</div></div>`
      : `<div class="pos-empty-state"><div class="pos-empty-icon">🔍</div><div class="pos-empty-title">لا توجد نتائج</div><div>جرّب اسماً آخر أو امسح الباركود مرة أخرى</div></div>`;
    return;
  }

  let html = visible.map((p) => {
    const imgHtml = p.image
      ? `<img src="${escapeHtml(p.image)}" class="product-card-img" alt="${escapeHtml(p.name)}" loading="lazy" />`
      : '';
    const lowClass = Number(p.stock) <= Number(p.min_stock) ? 'low' : '';
    const varBadge = (p.variants && p.variants.length > 0)
      ? `<span class="badge badge-warning" style="margin-bottom:4px;">${hasPackUnits(p) ? 'قطعة • ' + escapeHtml(p.variants.filter(isPackVariant).map((v) => v.name).join(' • ')) : p.variants.length + ' خيارات'}</span>` : '';
    return `
      <div class="product-card" data-prod-id="${p.id}" style="--hue:${productHue(p)}">
        ${imgHtml}
        <div class="product-card-name">${escapeHtml(p.name)}</div>
        ${varBadge}
        <div class="product-card-meta">
          <div class="product-card-price">${fmt(p.price)}${Number(p.by_weight) ? '<span class="per-kg">/كغم</span>' : ''}</div>
          <div class="product-card-stock ${lowClass} ${Number(p.stock) <= 0 ? 'out' : ''}" title="المخزون">${Number(p.stock) <= 0 ? 'نفد' : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>${fmtQty(p.stock)}`}</div>
        </div>
      </div>
    `;
  }).join('');

  if (PosState.total > visible.length) {
    html += `
      <div style="grid-column:1/-1; text-align:center; padding:12px;">
        <button id="posLoadMoreBtn" class="btn btn-outline">
          عرض المزيد (يظهر ${visible.length.toLocaleString('en-US')} من ${PosState.total.toLocaleString('en-US')} منتج)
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
      card.classList.remove('just-added');
      void card.offsetWidth; // restart the flash animation on repeated taps
      card.classList.add('just-added');
    });
  });

  document.getElementById('posLoadMoreBtn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const seq = PosState.querySeq;
    try {
      const res = await fetchPosPage(PosState.products.length, POS_PAGE);
      if (seq !== PosState.querySeq) return;
      const have = new Set(PosState.products.map((p) => p.id));
      PosState.products = PosState.products.concat(res.items.filter((p) => !have.has(p.id)));
      PosState.total = res.total;
      drawPosProducts();
    } catch (err) {
      showToast(err.message, 'error');
      e.target.disabled = false;
    }
  });
}

// v2.11 packaging units: a variant with pack_qty > 0 is a bigger unit of the same product
// (carton of 20, egg tray of 30). Its price defaults to piece price × pieces.
const isPackVariant = (v) => Number(v && v.pack_qty) > 0;
// same rule as packVariantPrice() in server.js: 0 = half of the full unit's price for "نص ...", else piece × pieces
function packPrice(product, v) {
  if (Number(v.price) > 0) return Number(v.price);
  if (/^نص /.test(String(v.name || ''))) {
    const main = (product.variants || []).find((x) => x !== v && Number(x.pack_qty) > 0 && !/^نص /.test(String(x.name || '')));
    if (main && Number(main.price) > 0) return roundMoney(Number(main.price) * Number(v.pack_qty) / Number(main.pack_qty));
  }
  return roundMoney(Number(product.price) * Number(v.pack_qty));
}
function hasPackUnits(product) { return (product.variants || []).some(isPackVariant); }

let pickerProduct = null;
function openVariantPicker(product) {
  pickerProduct = product;
  const packs = hasPackUnits(product);
  document.getElementById('variantPickerTitle').textContent = packs ? `${product.name} — شكد يريد؟` : `اختر خيار: ${product.name}`;
  const list = document.getElementById('variantPickerList');
  const cards = [];
  if (packs) {
    cards.push(`
    <div class="variant-pick-card" data-pick-var="">
      <div style="font-weight:800; margin-bottom:4px;">قطعة واحدة</div>
      <div style="font-size:12px; color:var(--muted); margin-bottom:4px;">الموجود: ${fmtQty(product.stock)} قطعة</div>
      <div style="font-weight:800; color:var(--success);">${fmt(product.price)}</div>
    </div>`);
  }
  for (const v of product.variants || []) {
    const pack = isPackVariant(v);
    const stockTxt = pack ? `${v.pack_qty} قطعة • الموجود: ${Math.floor((Number(product.stock) || 0) / Number(v.pack_qty))}` : `مخزون: ${v.stock}`;
    cards.push(`
    <div class="variant-pick-card" data-pick-var="${v.id}">
      <div style="font-weight:800; margin-bottom:4px;">${escapeHtml(v.name)}</div>
      <div style="font-size:12px; color:var(--muted); margin-bottom:4px;">${stockTxt}</div>
      <div style="font-weight:800; color:var(--success);">${fmt(pack ? packPrice(product, v) : v.price)}</div>
    </div>`);
  }
  list.innerHTML = cards.join('');

  list.querySelectorAll('[data-pick-var]').forEach((el) => {
    el.addEventListener('click', () => {
      if (!el.dataset.pickVar) addToCart(product);
      else {
        const v = product.variants.find((x) => String(x.id) === el.dataset.pickVar);
        if (v) addToCart(product, v);
      }
      closeModal('variantPickerModal');
    });
  });
  // selling by amount: 1000 dinars of eggs at 250 = 4 eggs
  const amountForm = document.getElementById('variantAmountForm');
  amountForm.classList.toggle('hidden', !(packs && Number(product.price) > 0));
  document.getElementById('variantAmountInput').value = '';
  document.getElementById('variantAmountHint').textContent = '';
  openModal('variantPickerModal');
}

function piecesForAmount(product, amount) {
  const price = Number(product.price) || 0;
  if (!(price > 0) || !(amount > 0)) return 0;
  return Math.floor(amount / price + 1e-9);
}

function initAmountPicker() {
  const form = document.getElementById('variantAmountForm');
  const input = document.getElementById('variantAmountInput');
  const hint = document.getElementById('variantAmountHint');
  if (!form) return;
  input.addEventListener('input', () => {
    const p = pickerProduct; if (!p) return;
    const amount = Number(input.value) || 0;
    const n = piecesForAmount(p, amount);
    if (!amount) { hint.textContent = ''; return; }
    if (!n) { hint.textContent = `المبلغ أقل من سعر القطعة (${fmt(p.price)})`; return; }
    const total = roundMoney(n * Number(p.price));
    hint.innerHTML = `= <b>${n}</b> قطعة بـ <b>${fmt(total)}</b>${total < amount ? ` (الباقي ${fmt(roundMoney(amount - total))})` : ''}`;
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = pickerProduct; if (!p) return;
    const n = piecesForAmount(p, Number(input.value) || 0);
    if (!n) { showToast('اكتب مبلغ أكبر من سعر القطعة', 'error'); return; }
    closeModal('variantPickerModal');
    addToCart(p, null, n);
    document.getElementById('posSearchInput')?.focus();
  });
}

const roundKg = (q) => Math.round(q * 10000) / 10000; // same precision as roundQty in server.js
function cartLineTotal(it) { return roundMoney(it.price * it.quantity); }

// qty: kilograms for a product sold by weight (asked in the weight window when not given)
function addToCart(product, variant = null, qty = null) {
  const byWeight = !variant && Number(product.by_weight) === 1;
  if (byWeight && !(qty > 0)) { openWeightModal(product); return; }
  const tab = getActiveTab();
  const key = variant ? `${product.id}-${variant.id}` : `${product.id}`;
  const existing = tab.items.find((c) => c.key === key);
  const add = byWeight ? roundKg(qty) : (qty > 0 ? qty : 1);
  if (existing) {
    existing.quantity = roundKg(existing.quantity + add);
  } else {
    tab.items.push({
      key,
      product_id: product.id,
      variant_id: variant ? variant.id : null,
      name: variant ? (isPackVariant(variant) ? `${product.name} - ${variant.name} (${variant.pack_qty} قطعة)` : `${product.name} (${variant.name})`) : product.name,
      price: variant ? (isPackVariant(variant) ? packPrice(product, variant) : Number(variant.price)) : Number(product.price),
      quantity: add,
      byWeight
    });
  }
  playBeep('scan');
  PosState.lastAddedKey = key;
  persistPosTabs();
  renderCart();
  renderPosTabsBar();
}

// ---------- weight window (products sold by the kilo) ----------
let weightProduct = null;
function openWeightModal(product) {
  weightProduct = product;
  document.getElementById('weightModalTitle').textContent = product.name;
  document.getElementById('weightKgPrice').textContent = fmt(product.price);
  document.getElementById('weightKgInput').value = '';
  document.getElementById('weightAmountInput').value = '';
  document.getElementById('weightTotal').textContent = fmt(0);
  openModal('weightModal');
  setTimeout(() => document.getElementById('weightKgInput').focus(), 50);
}

function confirmWeight(kg) {
  if (!weightProduct) return;
  kg = roundKg(Number(kg));
  if (!(kg > 0)) { showToast('اكتب الوزن أو المبلغ', 'error'); return; }
  const p = weightProduct;
  closeModal('weightModal');
  weightProduct = null;
  addToCart(p, null, kg);
  document.getElementById('posSearchInput')?.focus();
}

function initWeightModal() {
  const kgIn = document.getElementById('weightKgInput');
  const amtIn = document.getElementById('weightAmountInput');
  const totalEl = document.getElementById('weightTotal');
  const price = () => Number(weightProduct?.price) || 0;
  kgIn.addEventListener('input', () => {
    amtIn.value = '';
    totalEl.textContent = fmt(roundMoney(price() * (Number(kgIn.value) || 0)));
  });
  amtIn.addEventListener('input', () => {
    // "give me 1000 dinars of it": weight = amount / price per kilo
    const kg = price() > 0 ? roundKg((Number(amtIn.value) || 0) / price()) : 0;
    kgIn.value = kg || '';
    totalEl.textContent = fmt(roundMoney(price() * kg));
  });
  document.querySelectorAll('#weightModal [data-w]').forEach((b) => b.addEventListener('click', () => confirmWeight(b.dataset.w)));
  document.getElementById('weightConfirmBtn').addEventListener('click', () => confirmWeight(kgIn.value));
  [kgIn, amtIn].forEach((inp) => inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); confirmWeight(kgIn.value); }
  }));
}

function renderCart() {
  const tab = getActiveTab();
  const container = document.getElementById('cartItemsList');
  if (tab.items.length === 0) {
    container.innerHTML = `<div class="cart-empty-state"><div style="font-size:34px;">🛒</div><div>السلة فارغة</div><div style="font-size:12px;">امسح الباركود أو اضغط على منتج لإضافته</div></div>`;
  } else {
    const flashKey = PosState.lastAddedKey;
    PosState.lastAddedKey = null;
    container.innerHTML = tab.items.map((item, idx) => `
      <div class="cart-item${item.key === flashKey ? ' row-new' : ''}">
        <div class="cart-item-info">
          <div class="cart-item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</div>
          <div class="cart-item-unit">${fmt(item.price)}${item.byWeight ? ' / كغم' : ''}</div>
        </div>
        <div class="cart-qty-ctrl${item.byWeight ? ' is-weight' : ''}">
          <button class="qty-btn" data-act="inc" data-idx="${idx}">+</button>
          <input class="cart-qty-input" type="number" min="0" step="any" inputmode="decimal" data-qty-idx="${idx}" value="${item.quantity}" title="${item.byWeight ? 'الوزن بالكيلو' : 'اكتب الكمية'}" />
          <button class="qty-btn" data-act="dec" data-idx="${idx}">-</button>
          ${item.byWeight ? '<span class="qty-unit">كغم</span>' : ''}
        </div>
        <div class="cart-item-total">${fmt(cartLineTotal(item), false)}</div>
        <button class="cart-remove-btn" data-act="rem" data-idx="${idx}">&times;</button>
      </div>
    `).join('');

    container.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const act = btn.dataset.act;
        const step = tab.items[idx]?.byWeight ? 0.25 : 1; // weighed items move by a quarter kilo
        if (act === 'inc') tab.items[idx].quantity = roundKg(tab.items[idx].quantity + step);
        else if (act === 'dec') {
          tab.items[idx].quantity = roundKg(tab.items[idx].quantity - step);
          if (tab.items[idx].quantity <= 0) tab.items.splice(idx, 1);
        } else if (act === 'rem') {
          tab.items.splice(idx, 1);
        }
        persistPosTabs();
        renderCart();
        renderPosTabsBar();
      });
    });

    container.querySelectorAll('[data-qty-idx]').forEach((inp) => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.qtyIdx);
        const q = Number(inp.value);
        if (!Number.isFinite(q) || q <= 0) tab.items.splice(idx, 1);
        else tab.items[idx].quantity = roundKg(q);
        persistPosTabs();
        renderCart();
        renderPosTabsBar();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); inp.blur(); document.getElementById('posSearchInput')?.focus(); }
      });
    });
    container.scrollTop = container.scrollHeight;
  }
  updateCartTotals();
}

function getCartNetTotal() {
  const tab = getActiveTab();
  const subtotal = tab.items.reduce((sum, it) => sum + cartLineTotal(it), 0);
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

// Find a product (or variant) by exact barcode and add it to the cart.
// Resolves true (added), false (barcode not in the catalog) or null (could not reach the main computer).
function addFoundProduct(p, variant, quantity) {
  if (quantity > 0 && !variant) addToCart(p, null, quantity); // weight/price read from a scale label
  else if (variant) addToCart(p, variant);
  else if (p.variants && p.variants.length > 0) openVariantPicker(p);
  else addToCart(p);
}

// v2.10: an unknown barcode at the till: whoever may add products gets a 4-box form
// (barcode filled in), the product is saved and goes straight into the cart.
function canAddProducts() {
  const u = window.AppState && window.AppState.user;
  return Boolean(u && (u.role === 'مدير' || (u.permissions && u.permissions.products)));
}

function barcodeNotFound(code) {
  playBeep('error');
  if (!canAddProducts()) {
    showToast(`الباركود ${code} غير موجود — بلّغ المدير حتى يضيفه`, 'error');
    return;
  }
  document.getElementById('quickAddForm').reset();
  document.getElementById('qaBarcode').value = code;
  // the category list: the category open on the sale screen is chosen for you
  const sel = document.getElementById('qaCategory');
  sel.innerHTML = '<option value="">بدون صنف</option>' +
    (PosState.categories || []).map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  sel.value = PosState.selectedCategory !== 'all' ? String(PosState.selectedCategory) : '';
  openModal('quickAddModal');
  setTimeout(() => document.getElementById('qaName').focus(), 60);
}

function initQuickAdd() {
  const form = document.getElementById('quickAddForm');
  if (!form) return;
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox') return;
    const order = ['qaBarcode', 'qaName', 'qaPrice', 'qaStock'];
    const i = order.indexOf(e.target.id);
    if (i === -1 || i === order.length - 1) return;
    e.preventDefault();
    document.getElementById(order[i + 1]).focus();
  });
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const fd = new FormData();
    fd.append('barcode', document.getElementById('qaBarcode').value.trim());
    fd.append('name', document.getElementById('qaName').value.trim());
    fd.append('price', document.getElementById('qaPrice').value);
    fd.append('cost', '0');
    fd.append('stock', document.getElementById('qaStock').value || '0');
    fd.append('by_weight', document.getElementById('qaByWeight').checked ? '1' : '0');
    fd.append('category_id', document.getElementById('qaCategory').value);
    try {
      const product = await apiRequest('/api/products', { method: 'POST', body: fd });
      closeModal('quickAddModal');
      showToast(`تمت إضافة "${product.name}" للمنتجات والسلة`, 'success');
      addToCart(product);
      renderPosProducts(true);
    } catch (err) {
      showAlert(err.message);
    } finally {
      busy = false;
    }
  });
}

async function addByBarcode(code) {
  code = String(code || '').trim();
  if (!code) return false;
  for (const p of PosState.products) {
    if (p.barcode === code) { addFoundProduct(p); return true; }
    const mv = (p.variants || []).find((v) => v.barcode === code);
    if (mv) { addFoundProduct(p, mv); return true; }
  }
  try {
    const r = await apiRequest(`/api/products/lookup?barcode=${encodeURIComponent(code)}`);
    addFoundProduct(r.product, r.variant, r.quantity);
    return true;
  } catch (err) {
    if (err.status === 404) return false;
    playBeep('error');
    showToast(err.message, 'error');
    return null;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initPosTabs();
  initWeightModal();
  initQuickAdd();
  initAmountPicker();

  const searchInput = document.getElementById('posSearchInput');
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      PosState.searchQuery = searchInput.value;
      renderPosProducts(true);
    }, 220);
  });
  searchInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const code = searchInput.value.trim();
      if (!code) return;
      clearTimeout(searchTimer);
      const found = await addByBarcode(code);
      if (found === null) return;
      if (found) {
        searchInput.value = '';
        if (PosState.searchQuery) { PosState.searchQuery = ''; renderPosProducts(true); }
        return;
      }
      // Not an exact barcode: if the search finds exactly one product, add it
      PosState.searchQuery = code;
      await queryPosProducts();
      const matches = PosState.products;
      if (PosState.total === 1 && matches.length === 1 && !(matches[0].variants && matches[0].variants.length)) {
        addToCart(matches[0]);
        searchInput.value = '';
        PosState.searchQuery = '';
        renderPosProducts(true);
        return;
      }
      // nothing at all matches this number → it is a new product (part of a barcode that matches
      // some products just shows them, as a search)
      if (/^\d{4,}$/.test(code) && PosState.total === 0) {
        searchInput.value = '';
        PosState.searchQuery = '';
        renderPosProducts(true);
        barcodeNotFound(code);
      }
    }
  });

  // Global barcode-scanner capture: the HENEX scanner "types" fast and ends with Enter.
  // If the focus is not inside an input, collect the keys and treat them as a barcode.
  let scanBuffer = '';
  let scanLast = 0;
  document.addEventListener('keydown', (e) => {
    if (window.AppState.currentView !== 'pos' || !window.AppState.user) return;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (document.querySelector('.modal-backdrop:not(.hidden)')) return;
    const now = Date.now();
    if (now - scanLast > 80) scanBuffer = '';
    scanLast = now;
    if (e.key === 'Enter') {
      if (scanBuffer.length >= 3) {
        e.preventDefault();
        const code = scanBuffer;
        scanBuffer = '';
        addByBarcode(code).then((found) => {
          if (found === false) barcodeNotFound(code);
        });
      }
      scanBuffer = '';
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) scanBuffer += e.key;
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

  // Two ways to finish a sale (touch screen): "بيع" saves and clears the cart without a receipt,
  // "بيع وطباعة" saves and prints. The last invoice can still be printed from the cart header.
  document.getElementById('sellOnlyBtn').addEventListener('click', () => checkoutCart(false));
  document.getElementById('checkoutBtn').addEventListener('click', () => checkoutCart(true));
  document.getElementById('reprintLastBtn').addEventListener('click', async () => {
    const last = PosState.lastSale;
    if (!last) return;
    if (silentPrintingEnabled()) {
      const pr = await printSilently(renderReceiptHtml(last.sale, last.items, last.settings));
      if (pr.ok) { showToast(`تم إرسال وصل الفاتورة #${last.sale.invoice_number} للطابعة`, 'success'); return; }
      showToast(`تعذّرت الطباعة المباشرة: ${pr.error}`, 'error');
    }
    openReceiptModal(last.sale, last.items, last.settings);
  });
});

async function checkoutCart(withReceipt) {
  {
    const tab = getActiveTab();
    if (tab.items.length === 0) {
      showToast('أضف منتجات إلى السلة أولاً', 'error');
      return;
    }
    if (PosState.checkoutBusy) return;
    const { discount, net } = getCartNetTotal();
    const paidAmount = Number(document.getElementById('cartPaidInput').value) || 0;
    if ((tab.paymentMethod || 'نقد') === 'نقد' && paidAmount > 0 && paidAmount < net) {
      playBeep('error');
      showAlert(`المبلغ المدفوع (${fmt(paidAmount)}) أقل من صافي الفاتورة (${fmt(net)}).\nأكمل المبلغ أو امسح خانة المدفوع.`);
      return;
    }
    // One reference per checkout attempt: if the network drops after the server saved the sale,
    // pressing F8/F9 again returns the SAME invoice instead of creating a duplicate.
    if (!tab.clientRef) {
      tab.clientRef = newClientRef();
      persistPosTabs();
    }
    const btns = [document.getElementById('checkoutBtn'), document.getElementById('sellOnlyBtn')];
    const clicked = btns[withReceipt ? 0 : 1];
    PosState.checkoutBusy = true;
    btns.forEach((b) => { b.disabled = true; });
    clicked.classList.add('is-busy');
    try {
      const res = await apiRequest('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          items: tab.items.map((c) => ({ product_id: c.product_id, variant_id: c.variant_id, quantity: c.quantity })),
          discount,
          payment_method: tab.paymentMethod || 'نقد',
          paid_amount: paidAmount,
          client_ref: tab.clientRef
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
        tab.clientRef = null;
      }
      persistPosTabs();
      syncInputsFromActiveTab();
      renderCart();
      renderPosTabsBar();
      applyStockUpdates(res.stock_updates || []);
      if (typeof refreshAlerts === 'function') refreshAlerts();
      PosState.lastSale = { sale: res.sale, items: res.items, settings: res.settings };
      document.getElementById('reprintLastBtn').classList.remove('hidden');
      openDrawerIfEnabled(res.sale.payment_method);
      if (!withReceipt) {
        const change = Number(res.sale.change_amount) || 0;
        showToast(`✔ تم البيع — فاتورة #${res.sale.invoice_number}${change > 0 ? ` • الباقي ${fmt(change)}` : ''}`, 'success');
        document.getElementById('posSearchInput')?.focus();
      } else {
        showToast(`تم حفظ الفاتورة #${res.sale.invoice_number}`, 'success');
        let printed = false;
        if (silentPrintingEnabled()) {
          const pr = await printSilently(renderReceiptHtml(res.sale, res.items, res.settings));
          printed = pr.ok;
          if (!pr.ok) showToast(`تعذّرت الطباعة المباشرة: ${pr.error}`, 'error');
        }
        if (!printed) openReceiptModal(res.sale, res.items, res.settings);
      }
      if (typeof refreshShiftChip === 'function') refreshShiftChip();
    } catch (err) {
      playBeep('error');
      showAlert(err.network
        ? `${err.message}\n\nالفاتورة ما زالت مفتوحة ولم تضِع. اضغط "بيع" أو "بيع وطباعة" مرة أخرى بعد عودة الاتصال (لن تتكرر الفاتورة).`
        : err.message);
    } finally {
      PosState.checkoutBusy = false;
      btns.forEach((b) => { b.disabled = false; b.classList.remove('is-busy'); });
    }
  }
}

// Each card gets a colour strip that follows its category, so categories are easy to tell apart.
// Products without a photo no longer show a placeholder box: shorter cards, more products per screen.
function productHue(p) {
  const seed = Number(p.category_id) || 0;
  return (seed * 47 + 205) % 360;
}
