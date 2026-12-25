const ProdState = {
  categories: [],
  suppliers: [],
  products: [],
  selectedCategoryId: 'all',
  search: '',
  total: 0,
  querySeq: 0,
  activeDetailsProductId: null,
  activeBarcodeProduct: null
};

async function loadProductsView() {
  try {
    const [cats, sups] = await Promise.all([
      apiRequest('/api/categories'),
      apiRequest('/api/suppliers')
    ]);
    ProdState.categories = cats;
    ProdState.suppliers = sups;
    renderManageCategories();
    // keep how many rows were already shown (e.g. after editing a product further down)
    await queryManageProducts(Math.max(PROD_PAGE, Math.min(500, ProdState.products.length)));
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderManageCategories() {
  const list = document.getElementById('manageCategoriesList');
  let html = `
    <div class="cat-manage-item ${ProdState.selectedCategoryId === 'all' ? 'active' : ''}" data-sel-cat="all">
      <span>كل المنتجات</span>
    </div>
  `;
  for (const c of ProdState.categories) {
    const active = String(ProdState.selectedCategoryId) === String(c.id) ? 'active' : '';
    html += `
      <div class="cat-manage-item ${active}" data-sel-cat="${c.id}">
        <span>${escapeHtml(c.name)}</span>
        <div class="cat-manage-actions">
          <button class="ia-btn primary" title="تعديل" aria-label="تعديل الفئة" data-edit-cat="${c.id}" data-cat-name="${escapeHtml(c.name)}"><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
          <button class="ia-btn danger" title="حذف" aria-label="حذف الفئة" data-del-cat="${c.id}"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
        </div>
      </div>
    `;
  }
  list.innerHTML = html;

  list.querySelectorAll('[data-sel-cat]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      ProdState.selectedCategoryId = el.dataset.selCat;
      const heading = ProdState.selectedCategoryId === 'all'
        ? 'كل المنتجات'
        : (ProdState.categories.find((c) => String(c.id) === String(ProdState.selectedCategoryId))?.name || 'كل المنتجات');
      document.getElementById('selectedCategoryHeading').textContent = heading;
      renderManageCategories();
      renderManageProducts();
    });
  });

  list.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('catEditId').value = btn.dataset.editCat;
      document.getElementById('catNameInput').value = btn.dataset.catName;
      openModal('categoryModal');
    });
  });

  list.querySelectorAll('[data-del-cat]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('هل أنت متأكد من حذف هذه الفئة؟')) return;
      try {
        await apiRequest(`/api/categories/${btn.dataset.delCat}`, { method: 'DELETE' });
        if (String(ProdState.selectedCategoryId) === btn.dataset.delCat) {
          ProdState.selectedCategoryId = 'all';
          document.getElementById('selectedCategoryHeading').textContent = 'كل المنتجات';
        }
        await loadProductsView();
        showToast('تم حذف الفئة', 'success');
      } catch (err) {
        showAlert(err.message);
      }
    });
  });
}

const PROD_PAGE = 50;

function fetchManagePage(offset, limit) {
  const params = new URLSearchParams({ paged: '1', offset: String(offset), limit: String(limit) });
  if (ProdState.selectedCategoryId !== 'all') params.set('category_id', ProdState.selectedCategoryId);
  if (ProdState.search.trim()) params.set('search', ProdState.search.trim());
  return apiRequest(`/api/products?${params.toString()}`);
}

async function queryManageProducts(limit = PROD_PAGE) {
  const seq = ++ProdState.querySeq;
  try {
    const res = await fetchManagePage(0, limit);
    if (seq !== ProdState.querySeq) return;
    ProdState.products = res.items;
    ProdState.total = res.total;
    drawManageProducts();
  } catch (err) {
    if (seq === ProdState.querySeq) showToast(err.message, 'error');
  }
}

// resetLimit=true: category/search changed -> ask the server; false: redraw loaded rows
function renderManageProducts(resetLimit = true) {
  if (resetLimit) return queryManageProducts();
  drawManageProducts();
  return Promise.resolve();
}

function drawManageProducts() {
  const tbody = document.getElementById('productsTableBody');
  const visible = ProdState.products;

  const headingBase = ProdState.selectedCategoryId === 'all'
    ? 'كل المنتجات'
    : (ProdState.categories.find((c) => String(c.id) === String(ProdState.selectedCategoryId))?.name || 'كل المنتجات');
  document.getElementById('selectedCategoryHeading').textContent = `${headingBase} (${ProdState.total.toLocaleString('en-US')})`;

  if (visible.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--muted); padding:26px;">${ProdState.search.trim() ? 'لا توجد نتائج للبحث' : 'لا توجد منتجات'}</td></tr>`;
    return;
  }

  let html = visible.map((p) => {
    const imgHtml = p.image
      ? `<img src="${escapeHtml(p.image)}" class="prod-thumb" alt="${escapeHtml(p.name)}" />`
      : `<div class="prod-thumb" style="display:inline-flex;align-items:center;justify-content:center;">📦</div>`;
    return `
      <tr>
        <td>${imgHtml}</td>
        <td><code>${escapeHtml(p.barcode)}</code></td>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td>${fmt(p.price)}${Number(p.by_weight) ? '<div class="per-kg-tag">بالكيلو</div>' : ''}${packTagHtml(p)}</td>
        <td>${fmt(p.cost)}</td>
        <td><strong>${fmtQty(p.stock, Number(p.by_weight) === 1)}</strong>${packStockHtml(p)}</td>
        <td>${expiryBadgeHtml(p.expiry_date)}</td>
        <td>
          <div class="icon-actions">
            <button class="ia-btn" title="طباعة باركود" aria-label="طباعة باركود" data-barcode-prod="${p.id}"><svg viewBox="0 0 24 24"><path d="M4 5v14M8 5v14M11 5v14M15 5v14M18 5v14M21 5v14"/></svg></button>
            <button class="ia-btn warn" title="تسوية المخزون" aria-label="تسوية المخزون" data-adjust-prod="${p.id}"><svg viewBox="0 0 24 24"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg></button>
            <button class="ia-btn" title="تفاصيل وخيارات" aria-label="تفاصيل وخيارات" data-details-prod="${p.id}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 8h.01"/></svg></button>
            <button class="ia-btn primary" title="تعديل" aria-label="تعديل" data-edit-prod="${p.id}"><svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>
            <button class="ia-btn danger" title="حذف" aria-label="حذف" data-del-prod="${p.id}"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (ProdState.total > visible.length) {
    html += `
      <tr>
        <td colspan="8" style="padding:14px;">
          <button id="prodLoadMoreBtn" class="btn btn-outline">
            عرض المزيد (يظهر ${visible.length.toLocaleString('en-US')} من ${ProdState.total.toLocaleString('en-US')} منتج)
          </button>
        </td>
      </tr>
    `;
  }

  tbody.innerHTML = html;

  document.getElementById('prodLoadMoreBtn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const seq = ProdState.querySeq;
    try {
      const res = await fetchManagePage(ProdState.products.length, 100);
      if (seq !== ProdState.querySeq) return;
      const have = new Set(ProdState.products.map((p) => p.id));
      ProdState.products = ProdState.products.concat(res.items.filter((p) => !have.has(p.id)));
      ProdState.total = res.total;
      drawManageProducts();
    } catch (err) {
      showToast(err.message, 'error');
      e.target.disabled = false;
    }
  });

  tbody.querySelectorAll('[data-barcode-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = ProdState.products.find((x) => String(x.id) === btn.dataset.barcodeProd);
      if (p) openBarcodeStickerModal(p);
    });
  });

  tbody.querySelectorAll('[data-adjust-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = ProdState.products.find((x) => String(x.id) === btn.dataset.adjustProd);
      if (!p) return;
      document.getElementById('adjustProdId').value = p.id;
      document.getElementById('adjustProdName').textContent = p.name;
      document.getElementById('adjustTypeSelect').value = 'purchase';
      document.getElementById('adjustQtyInput').value = '';
      document.getElementById('adjustReasonInput').value = '';
      // receiving 10 cartons of 20: pick the carton and type 10
      const unitSel = document.getElementById('adjustUnitSelect');
      const packs = (p.variants || []).filter((v) => Number(v.pack_qty) > 1);
      unitSel.innerHTML = `<option value="1">${Number(p.by_weight) === 1 ? 'كيلو' : 'قطعة'}</option>` +
        packs.map((v) => `<option value="${v.pack_qty}">${escapeHtml(v.name)} (${v.pack_qty})</option>`).join('');
      unitSel.value = packs.length ? String(packs.find((v) => !/^نص /.test(v.name))?.pack_qty || packs[0].pack_qty) : '1';
      unitSel.closest('.stock-unit-row').classList.toggle('single', !packs.length);
      document.getElementById('adjustProdId').dataset.stock = p.stock;
      refreshAdjustHint();
      openModal('stockAdjustModal');
      setTimeout(() => document.getElementById('adjustQtyInput').focus(), 60);
    });
  });

  tbody.querySelectorAll('[data-details-prod]').forEach((btn) => {
    btn.addEventListener('click', () => openProductDetails(btn.dataset.detailsProd));
  });

  tbody.querySelectorAll('[data-edit-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = ProdState.products.find((x) => String(x.id) === btn.dataset.editProd);
      if (p) openProductFormModal(p);
    });
  });

  tbody.querySelectorAll('[data-del-prod]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('هل أنت متأكد من حذف هذا المنتج؟')) return;
      try {
        await apiRequest(`/api/products/${btn.dataset.delProd}`, { method: 'DELETE' });
        await loadProductsView();
        if (typeof refreshAlerts === 'function') refreshAlerts();
        showToast('تم حذف المنتج', 'success');
      } catch (err) {
        showAlert(err.message);
      }
    });
  });
}

function renderBarcodeSheet() {
  const p = ProdState.activeBarcodeProduct;
  if (!p) return;
  const count = Math.max(1, Math.min(40, Number(document.getElementById('barcodeCountInput').value) || 4));
  const sheet = document.getElementById('barcodePrintSheet');
  const storeName = window.AppState.settings?.store_name || 'SUPER_POS';

  let html = '';
  for (let i = 0; i < count; i++) {
    html += `
      <div class="barcode-label-card">
        <div style="font-size:11px; font-weight:700; color:#475569;">${escapeHtml(storeName)}</div>
        <div style="font-size:13px; font-weight:800; margin:2px 0;">${escapeHtml(p.name)}</div>
        <svg class="barcode-svg" id="bc-svg-${i}"></svg>
        <div style="font-size:14px; font-weight:800; margin-top:2px;">${fmt(p.price)}${Number(p.by_weight) ? ' / كغم' : ''}</div>
      </div>
    `;
  }
  sheet.innerHTML = html;

  if (typeof JsBarcode !== 'undefined') {
    for (let i = 0; i < count; i++) {
      try {
        JsBarcode(`#bc-svg-${i}`, p.barcode, {
          format: 'CODE128',
          width: 1.5,
          height: 40,
          displayValue: true,
          fontSize: 12,
          margin: 4
        });
      } catch { /* ignore */ }
    }
  }
}

function openBarcodeStickerModal(product) {
  ProdState.activeBarcodeProduct = product;
  document.getElementById('barcodeCountInput').value = 4;
  renderBarcodeSheet();
  openModal('barcodeModal');
}

function populateProductDropdowns(selectedCatId = '', selectedSupId = '') {
  const catSel = document.getElementById('prodCategorySelect');
  catSel.innerHTML = `<option value="">بدون فئة</option>` +
    ProdState.categories.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  catSel.value = selectedCatId || (ProdState.selectedCategoryId !== 'all' ? ProdState.selectedCategoryId : '');

  const supSel = document.getElementById('prodSupplierSelect');
  supSel.innerHTML = `<option value="">اختر المورد</option>` +
    ProdState.suppliers.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  supSel.value = selectedSupId || '';
}

function openProductFormModal(product = null) {
  document.getElementById('productForm').reset();
  document.getElementById('prodEditId').value = product ? product.id : '';
  document.getElementById('prodBarcodeInput').value = product ? product.barcode : '';
  document.getElementById('prodNameInput').value = product ? product.name : '';
  document.getElementById('prodPriceInput').value = product ? product.price : '';
  document.getElementById('prodCostInput').value = product ? product.cost : '';
  document.getElementById('prodStockInput').value = product ? product.stock : '';
  document.getElementById('prodMinStockInput').value = product ? product.min_stock : 5;
  document.getElementById('prodExpiryInput').value = product?.expiry_date || '';
  document.getElementById('prodByWeightInput').checked = Number(product?.by_weight) === 1;
  populateProductDropdowns(product?.category_id || '', product?.supplier_id || '');
  // v2.11 big unit (carton / tray) = the product's first pack variant; "نص ..." = its half
  const packs = (product?.variants || []).filter((v) => Number(v.pack_qty) > 0);
  const mainPack = packs.find((v) => !/^نص /.test(v.name)) || null;
  const halfPack = packs.find((v) => v !== mainPack && /^نص /.test(v.name)) || null;
  setPackName(mainPack ? mainPack.name : '');
  document.getElementById('prodPackQty').value = mainPack ? mainPack.pack_qty : '';
  document.getElementById('prodPackPrice').value = mainPack && Number(mainPack.price) > 0 ? mainPack.price : '';
  document.getElementById('prodPackBarcode').value = mainPack ? (mainPack.barcode || '') : '';
  document.getElementById('prodPackHalf').checked = Boolean(halfPack);
  // a half price equal to half the tray price is the automatic one: show it empty so it follows the tray price
  const autoHalf = mainPack && halfPack && Number(mainPack.price) > 0 && Number(halfPack.price) === roundMoney(Number(mainPack.price) / 2);
  document.getElementById('prodPackHalfPrice').value = halfPack && Number(halfPack.price) > 0 && !autoHalf ? halfPack.price : '';
  document.getElementById('prodPackCost').value = '';
  ProdState.stockUnitTouched = false;
  document.getElementById('prodPackBox').open = Boolean(mainPack);
  document.getElementById('prodStockUnit').value = 'piece';
  refreshPackHints();

  const preview = document.getElementById('prodImgPreview');
  if (product && product.image) {
    preview.src = product.image;
    preview.classList.remove('hidden');
  } else {
    preview.classList.add('hidden');
  }
  // the extra options stay folded unless this product already uses one of them
  document.getElementById('prodMoreOpts').open = Boolean(product && (product.supplier_id || product.expiry_date ||
    Number(product.by_weight) === 1 || product.image));
  document.getElementById('prodSaveNextBtn').classList.toggle('hidden', Boolean(product));
  openModal('productModal');
  setTimeout(() => document.getElementById(product ? 'prodNameInput' : 'prodBarcodeInput').focus(), 60);
}

// After "حفظ وإضافة غيره": keep the category/supplier, empty the rest, ready for the next scan
function resetProductFormForNext() {
  const keepCat = document.getElementById('prodCategorySelect').value;
  const keepSup = document.getElementById('prodSupplierSelect').value;
  const keepOpen = document.getElementById('prodMoreOpts').open;
  const keepPack = [document.getElementById('prodPackName').value, document.getElementById('prodPackQty').value];
  const keepPackOpen = document.getElementById('prodPackBox').open;
  const keepUnit = document.getElementById('prodStockUnit').value;
  const keepTouched = ProdState.stockUnitTouched;
  openProductFormModal(null);
  ProdState.stockUnitTouched = keepTouched;
  // the next product usually comes in the same kind of carton
  if (keepPackOpen && keepPack[1]) {
    setPackName(keepPack[0]);
    document.getElementById('prodPackQty').value = keepPack[1];
    document.getElementById('prodPackBox').open = true;
    document.getElementById('prodStockUnit').value = keepUnit;
    refreshPackHints();
  }
  document.getElementById('prodCategorySelect').value = keepCat;
  document.getElementById('prodSupplierSelect').value = keepSup;
  document.getElementById('prodMoreOpts').open = keepOpen;
}

// pieces in one big unit as typed in the form (0 = none)
function formPackQty() {
  const q = Number(document.getElementById('prodPackQty').value) || 0;
  return q > 1 ? q : 0;
}

const PACK_CHIP_NAMES = ['كرتونة', 'طبقة', 'باكيت', 'شدّة', 'درزن'];
// big-unit name: a chip for the usual names, "اسم ثاني…" opens a text box
function setPackName(name, other = false) {
  name = String(name || '').trim();
  const input = document.getElementById('prodPackName');
  const custom = other || (name !== '' && !PACK_CHIP_NAMES.includes(name));
  input.value = name;
  input.classList.toggle('hidden', !custom);
  document.querySelectorAll('#prodPackChips .pack-chip').forEach((c) => {
    c.classList.toggle('active', custom ? c.dataset.packName === '' : (name !== '' && c.dataset.packName === name));
  });
}

// piece purchase cost: typed, or the carton's purchase cost ÷ its pieces
function formPieceCost() {
  const typed = Number(document.getElementById('prodCostInput').value) || 0;
  if (typed) return { cost: typed, derived: false };
  const packQty = formPackQty();
  const packCost = Number(document.getElementById('prodPackCost').value) || 0;
  return packQty && packCost ? { cost: Math.round(packCost / packQty * 100) / 100, derived: true } : { cost: 0, derived: false };
}

function refreshPackHints() {
  const packQty = formPackQty();
  const isNew = !document.getElementById('prodEditId').value;
  // typing how many pieces a carton holds picks "كرتونة" so the name is never left empty by mistake
  if (packQty && !document.getElementById('prodPackName').value.trim() && document.getElementById('prodPackName').classList.contains('hidden')) setPackName('كرتونة');
  const packName = document.getElementById('prodPackName').value.trim() || 'كرتونة';
  document.querySelectorAll('.pack-name-label').forEach((el) => { el.textContent = packName; });
  const unitSel = document.getElementById('prodStockUnit');
  const packOpt = document.getElementById('prodStockUnitPack');
  packOpt.hidden = !packQty;
  packOpt.textContent = packName;
  if (!packQty && unitSel.value === 'pack') unitSel.value = 'piece';
  // a new product that comes in trays is usually counted in trays ("10 طبقات"), not pieces
  if (packQty && isNew && !ProdState.stockUnitTouched) unitSel.value = 'pack';
  document.getElementById('prodPackHalfRow').classList.toggle('hidden', !document.getElementById('prodPackHalf').checked);

  const typedPrice = Number(document.getElementById('prodPriceInput').value) || 0;
  const typedPack = Number(document.getElementById('prodPackPrice').value) || 0;
  // eggs: only the tray price is known → the piece price is worked out (6000 / 24 = 250)
  const price = typedPrice || (packQty && typedPack ? roundMoney(typedPack / packQty) : 0);
  document.getElementById('prodPriceHint').textContent = !typedPrice && price ? `فارغ = ${fmt(price)} للقطعة (سعر ال${packName} ÷ ${packQty})` : '';
  const packHint = document.getElementById('prodPackHint');
  const full = typedPack || roundMoney(price * packQty);
  if (packQty) {
    let t = `ال${packName} = ${packQty} قطعة بـ ${fmt(full)}`;
    if (document.getElementById('prodPackHalf').checked) {
      const halfPrice = Number(document.getElementById('prodPackHalfPrice').value) || roundMoney(full / 2);
      t += ` • نص ${packName} = ${packQty / 2} قطعة بـ ${fmt(halfPrice)}`;
    }
    if (price) t += ` • بالمبلغ: 1,000 = ${Math.floor(1000 / price + 1e-9)} قطعة`;
    packHint.textContent = t;
  } else packHint.textContent = '';

  const stockVal = Number(document.getElementById('prodStockInput').value) || 0;
  const stockHint = document.getElementById('prodStockHint');
  stockHint.classList.toggle('strong-hint', Boolean(packQty && stockVal));
  stockHint.textContent = unitSel.value === 'pack' && packQty && stockVal
    ? `= ${fmtQty(stockVal * packQty)} قطعة بالمخزن (${fmtQty(stockVal)} ${packName})`
    : (packQty && stockVal ? `= ${fmtQty(stockVal)} قطعة (${Math.floor(stockVal / packQty)} ${packName} و ${fmtQty(Math.round((stockVal % packQty) * 10000) / 10000)} قطعة)` : '');

  const pc = formPieceCost();
  const costHint = document.getElementById('prodCostHint');
  costHint.classList.toggle('warn-hint', !pc.cost);
  if (!pc.cost) costHint.textContent = '⚠️ اكتب سعر الشراء حتى تطلع الأرباح صح';
  else if (pc.derived) costHint.textContent = `فارغ = ${fmt(pc.cost)} للقطعة (سعر شراء ال${packName} ÷ ${packQty})`;
  else costHint.textContent = price && pc.cost > price ? '⚠️ سعر الشراء أكبر من سعر البيع!' : '';
  if (pc.cost && price && pc.cost > price) { costHint.classList.add('warn-hint'); costHint.textContent = '⚠️ سعر الشراء أكبر من سعر البيع!'; }
}

async function openProductDetails(productId) {
  ProdState.activeDetailsProductId = productId;
  try {
    const data = await apiRequest(`/api/products/${productId}/details`);
    document.getElementById('detailsModalTitle').textContent = `تفاصيل: ${data.product.name}`;

    const varBody = document.getElementById('variantsTableBody');
    if (data.variants.length === 0) {
      varBody.innerHTML = `<tr><td colspan="5" style="color:var(--muted);">لا توجد متغيرات</td></tr>`;
    } else {
      varBody.innerHTML = data.variants.map((v) => `
        <tr>
          <td>${escapeHtml(v.name)}</td>
          <td>${escapeHtml(v.barcode || '-')}</td>
          <td>${Number(v.pack_qty) > 0 ? fmt(packPrice({ ...data.product, variants: data.variants }, v)) : fmt(v.price)}</td>
          <td>${Number(v.pack_qty) > 0 ? `${v.pack_qty} قطعة` : v.stock}</td>
          <td><button class="btn btn-danger btn-sm" data-del-var="${v.id}">حذف</button></td>
        </tr>
      `).join('');
      varBody.querySelectorAll('[data-del-var]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await apiRequest(`/api/products/${productId}/variants/${btn.dataset.delVar}`, { method: 'DELETE' });
          openProductDetails(productId);
        });
      });
    }

    const movBody = document.getElementById('movementsTableBody');
    if (data.movements.length === 0) {
      movBody.innerHTML = `<tr><td colspan="6" style="color:var(--muted);">لا توجد حركات مسجلة</td></tr>`;
    } else {
      movBody.innerHTML = data.movements.map((m) => {
        const qtyStr = Number(m.quantity) > 0 ? `+${m.quantity}` : `${m.quantity}`;
        const color = Number(m.quantity) >= 0 ? 'var(--success)' : 'var(--danger)';
        return `
          <tr>
            <td>${escapeHtml(m.created_at)}</td>
            <td>${escapeHtml(m.type)}</td>
            <td style="color:${color}; font-weight:700;">${qtyStr}</td>
            <td>${m.balance_after}</td>
            <td>${escapeHtml(m.reason || '-')}</td>
            <td>${escapeHtml(m.user_name || '-')}</td>
          </tr>
        `;
      }).join('');
    }

    document.getElementById('detPaneVariants').classList.remove('hidden');
    document.getElementById('detPaneMovements').classList.add('hidden');
    openModal('productDetailsModal');
  } catch (err) {
    showAlert(err.message);
  }
}

async function renderSuppliersModal() {
  ProdState.suppliers = await apiRequest('/api/suppliers');
  const tbody = document.getElementById('suppliersTableBody');
  if (ProdState.suppliers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--muted);">لا يوجد موردون</td></tr>`;
  } else {
    tbody.innerHTML = ProdState.suppliers.map((s) => `
      <tr>
        <td><strong>${escapeHtml(s.name)}</strong></td>
        <td>${escapeHtml(s.phone || '-')}</td>
        <td>${escapeHtml(s.address || '-')}</td>
        <td><button class="btn btn-danger btn-sm" data-del-sup="${s.id}">حذف</button></td>
      </tr>
    `).join('');
    tbody.querySelectorAll('[data-del-sup]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiRequest(`/api/suppliers/${btn.dataset.delSup}`, { method: 'DELETE' });
        renderSuppliersModal();
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  let prodSearchTimer = null;
  document.getElementById('prodSearchInput')?.addEventListener('input', (e) => {
    clearTimeout(prodSearchTimer);
    prodSearchTimer = setTimeout(() => {
      ProdState.search = e.target.value;
      queryManageProducts();
    }, 250);
  });

  // Auto-generate barcode
  document.getElementById('genBarcodeBtn').addEventListener('click', () => {
    const code = '629' + String(Math.floor(100000000 + Math.random() * 900000000));
    document.getElementById('prodBarcodeInput').value = code;
  });

  // Barcode count & print
  document.getElementById('barcodeCountInput').addEventListener('input', renderBarcodeSheet);
  document.getElementById('printBarcodeNowBtn').addEventListener('click', () => {
    document.body.classList.add('printing-barcode');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-barcode'), 500);
  });

  // CSV Import modal
  document.getElementById('openCsvImportBtn').addEventListener('click', () => {
    document.getElementById('csvImportForm').reset();
    openModal('csvImportModal');
  });

  document.getElementById('downloadCsvTemplateBtn').addEventListener('click', () => {
    window.location.href = `/api/products/template-csv?token=${encodeURIComponent(window.AppState.token)}`;
  });

  document.getElementById('csvImportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('csvFileInput').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiRequest('/api/products/import-csv', { method: 'POST', body: fd });
      closeModal('csvImportModal');
      await loadProductsView();
      if (typeof refreshAlerts === 'function') refreshAlerts();
      showAlert(`تم الاستيراد بنجاح! مضاف جديد: ${res.imported} | محدث: ${res.updated}`);
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Add Category
  document.getElementById('addCategoryBtn').addEventListener('click', () => {
    document.getElementById('catEditId').value = '';
    document.getElementById('catNameInput').value = '';
    openModal('categoryModal');
  });

  document.getElementById('categoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('catEditId').value;
    const name = document.getElementById('catNameInput').value.trim();
    try {
      if (id) await apiRequest(`/api/categories/${id}`, { method: 'PUT', body: JSON.stringify({ name }) });
      else await apiRequest('/api/categories', { method: 'POST', body: JSON.stringify({ name }) });
      closeModal('categoryModal');
      await loadProductsView();
      showToast('تم حفظ الفئة بنجاح', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Add Product
  document.getElementById('addProductBtn').addEventListener('click', () => openProductFormModal(null));

  // The scanner ends with Enter: in the barcode box it moves to the name instead of saving a half-filled form.
  // In the other boxes Enter goes to the next box; on the last one it saves.
  const prodForm = document.getElementById('productForm');
  prodForm.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox' || e.target.type === 'file') return;
    const order = ['prodBarcodeInput', 'prodNameInput', 'prodPriceInput', 'prodStockInput', 'prodCostInput'];
    const i = order.indexOf(e.target.id);
    if (i === -1 || i === order.length - 1) return;
    e.preventDefault();
    const next = document.getElementById(order[i + 1]);
    next.focus();
    if (next.select) next.select();
  });

  // registered before the hint listeners: choosing from the list fires "input" first, and the auto-switch
  // to the tray unit must already know the cashier picked a unit by hand
  ['input', 'change'].forEach((ev) => document.getElementById('prodStockUnit').addEventListener(ev, () => { ProdState.stockUnitTouched = true; }));
  document.querySelectorAll('#prodPackChips .pack-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const other = chip.dataset.packName === '';
      setPackName(other ? '' : chip.dataset.packName, other);
      if (other) document.getElementById('prodPackName').focus();
      refreshPackHints();
    });
  });
  ['prodPackName', 'prodPackQty', 'prodPackPrice', 'prodPackHalf', 'prodPackHalfPrice', 'prodPackCost', 'prodCostInput', 'prodPriceInput', 'prodStockInput', 'prodStockUnit']
    .forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener('input', refreshPackHints);
      el.addEventListener('change', refreshPackHints);
    });
  document.getElementById('adjustQtyInput').addEventListener('input', refreshAdjustHint);
  document.getElementById('adjustUnitSelect').addEventListener('change', refreshAdjustHint);

  document.getElementById('prodImageInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const preview = document.getElementById('prodImgPreview');
      preview.src = URL.createObjectURL(file);
      preview.classList.remove('hidden');
    }
  });

  document.getElementById('productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('prodEditId').value;
    const fd = new FormData();
    fd.append('barcode', document.getElementById('prodBarcodeInput').value.trim());
    fd.append('name', document.getElementById('prodNameInput').value.trim());
    fd.append('category_id', document.getElementById('prodCategorySelect').value);
    fd.append('supplier_id', document.getElementById('prodSupplierSelect').value);
    let priceVal = Number(document.getElementById('prodPriceInput').value) || 0;
    const packPriceVal = Number(document.getElementById('prodPackPrice').value) || 0;
    if (!priceVal && formPackQty() && packPriceVal) priceVal = roundMoney(packPriceVal / formPackQty());
    if (!priceVal && document.getElementById('prodPriceInput').value.trim() === '') {
      showAlert('اكتب سعر البيع، أو سعر الكرتونة/الطبقة وعدد قطعها');
      return;
    }
    fd.append('price', String(priceVal));
    fd.append('cost', String(formPieceCost().cost));
    const packQty = formPackQty();
    const rawStock = Number(document.getElementById('prodStockInput').value) || 0;
    const inPacks = document.getElementById('prodStockUnit').value === 'pack' && packQty;
    fd.append('stock', String(inPacks ? Math.round(rawStock * packQty * 10000) / 10000 : rawStock));
    fd.append('pack_qty', packQty ? String(packQty) : '0');
    fd.append('pack_name', document.getElementById('prodPackName').value.trim());
    fd.append('pack_price', document.getElementById('prodPackPrice').value || '0');
    fd.append('pack_barcode', document.getElementById('prodPackBarcode').value.trim());
    fd.append('pack_half', document.getElementById('prodPackHalf').checked ? '1' : '0');
    fd.append('pack_half_price', document.getElementById('prodPackHalfPrice').value || '0');
    fd.append('min_stock', document.getElementById('prodMinStockInput').value || '5');
    fd.append('expiry_date', document.getElementById('prodExpiryInput').value || '');
    fd.append('by_weight', document.getElementById('prodByWeightInput').checked ? '1' : '0');
    const imgFile = document.getElementById('prodImageInput').files[0];
    if (imgFile) fd.append('image', imgFile);
    const addNext = !id && e.submitter && e.submitter.dataset.after === 'next';

    try {
      if (id) await apiRequest(`/api/products/${id}`, { method: 'PUT', body: fd });
      else await apiRequest('/api/products', { method: 'POST', body: fd });
      if (addNext) resetProductFormForNext();
      else closeModal('productModal');
      await loadProductsView();
      if (typeof refreshAlerts === 'function') refreshAlerts();
      showToast(addNext ? 'تم الحفظ ✓ — امسح باركود المنتج التالي' : 'تم حفظ المنتج بنجاح', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Suppliers modal
  document.getElementById('openSuppliersBtn').addEventListener('click', async () => {
    await renderSuppliersModal();
    openModal('suppliersModal');
  });

  document.getElementById('supplierForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('supName').value.trim(),
          phone: document.getElementById('supPhone').value.trim(),
          address: document.getElementById('supAddress').value.trim()
        })
      });
      document.getElementById('supplierForm').reset();
      await renderSuppliersModal();
      showToast('تم إضافة المورد', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Stock adjustment
  document.getElementById('stockAdjustForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('adjustProdId').value;
    try {
      await apiRequest(`/api/products/${id}/adjust-stock`, {
        method: 'POST',
        body: JSON.stringify({
          type: document.getElementById('adjustTypeSelect').value,
          quantity: Math.round(Number(document.getElementById('adjustQtyInput').value) * (Number(document.getElementById('adjustUnitSelect').value) || 1) * 10000) / 10000,
          reason: document.getElementById('adjustReasonInput').value.trim()
        })
      });
      closeModal('stockAdjustModal');
      await loadProductsView();
      if (typeof refreshAlerts === 'function') refreshAlerts();
      showToast('تم تحديث المخزون بنجاح', 'success');
    } catch (err) {
      showAlert(err.message);
    }
  });

  // Details tabs & variant add
  document.getElementById('detTabVariantsBtn').addEventListener('click', () => {
    document.getElementById('detPaneVariants').classList.remove('hidden');
    document.getElementById('detPaneMovements').classList.add('hidden');
  });
  document.getElementById('detTabMovementsBtn').addEventListener('click', () => {
    document.getElementById('detPaneVariants').classList.add('hidden');
    document.getElementById('detPaneMovements').classList.remove('hidden');
  });

  document.getElementById('addVariantForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ProdState.activeDetailsProductId) return;
    try {
      await apiRequest(`/api/products/${ProdState.activeDetailsProductId}/variants`, {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('varNameInput').value.trim(),
          barcode: document.getElementById('varBarcodeInput').value.trim(),
          price: Number(document.getElementById('varPriceInput').value),
          stock: Number(document.getElementById('varStockInput').value) || 0
        })
      });
      document.getElementById('addVariantForm').reset();
      openProductDetails(ProdState.activeDetailsProductId);
    } catch (err) {
      showAlert(err.message);
    }
  });
});

// v2.11: "10 cartons" → "= 200 pieces" under the quantity box
function refreshAdjustHint() {
  const per = Number(document.getElementById('adjustUnitSelect').value) || 1;
  const q = Number(document.getElementById('adjustQtyInput').value) || 0;
  const hint = document.getElementById('adjustQtyHint');
  const now = Number(document.getElementById('adjustProdId').dataset.stock) || 0;
  hint.textContent = per > 1 && q ? `= ${fmtQty(q * per)} قطعة (الموجود هسه ${fmtQty(now)})` : (q ? `الموجود هسه ${fmtQty(now)}` : '');
}

function mainPackOf(p) {
  const packs = (p.variants || []).filter((v) => Number(v.pack_qty) > 1);
  return packs.find((v) => !/^نص /.test(v.name)) || packs[0] || null;
}
function packTagHtml(p) {
  const v = mainPackOf(p);
  if (!v) return '';
  const price = packPrice(p, v);
  return `<div class="per-kg-tag">${escapeHtml(v.name)} ${v.pack_qty}: ${fmt(price)}</div>`;
}
function packStockHtml(p) {
  const v = mainPackOf(p);
  if (!v || !(Number(p.stock) > 0)) return '';
  const n = Math.floor(Number(p.stock) / Number(v.pack_qty));
  const rest = Math.round((Number(p.stock) - n * Number(v.pack_qty)) * 10000) / 10000;
  return `<div class="per-kg-tag">${n} ${escapeHtml(v.name)}${rest ? ` + ${fmtQty(rest)}` : ''}</div>`;
}
