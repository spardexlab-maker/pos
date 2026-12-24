// All tutorial videos. Run: node scenes.js [id ...]   (no id = all)
const { record, intro, outro, sleep, BASE, OUT, ROOT, KEY } = require('./lib');
const { DatabaseSync } = require('node:sqlite');
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const dbExec = (dir, sql) => { const d = new DatabaseSync(path.join(dir, 'data', 'super_pos.db')); d.exec(sql); d.close(); };
const ean = (d12) => { let s = 0; for (let i = 0; i < 12; i++) s += Number(d12[i]) * (i % 2 ? 3 : 1); return d12 + ((10 - (s % 10)) % 10); };
const goto = async (t, view, html) => t.click(`.nav-item[data-view="${view}"]`, html, { after: 1500 });
const closeModal = async (t, id) => t.click(`#${id} .modal-close`, null, { after: 800 });

const V = {};

// ---------------------------------------------------------------- 01
V['01-البداية-والواجهة'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('1', 'البداية: الدخول والتعرف على الواجهة', 'تسجيل الدخول • فتح الوردية • القائمة • الشريط العلوي • التنبيهات • الوضع الليلي'), 4500);
    await t.hideCard();
    await t.step('شاشة الدخول');
    await t.say('هاي <b>شاشة الدخول</b>. كل موظف عنده اسم مستخدم وكلمة مرور خاصة بيه');
    await t.point('#loginTerminalInfo', 'هنا يبين <b>اسم الجهاز</b> (كاشير 1) — يطلع على الفواتير والتقارير');
    await login(true);
    await t.step('القائمة الجانبية');
    await t.say('دخلنا ✔ البرنامج يفتح مباشرة على <b>شاشة البيع</b>');
    const nav = [['pos', 'نقطة البيع: البيع والفواتير'], ['products', 'المنتجات: الأصناف والأسعار والمخزون'], ['expenses', 'المصاريف اليومية للمحل'], ['reports', 'التقارير: المبيعات والأرباح والمرتجعات والورديات'], ['users', 'المستخدمون والصلاحيات'], ['settings', 'الإعدادات: المحل والطابعة والنسخ الاحتياطي والشبكة']];
    for (const [v, txt] of nav) await t.point(`.nav-item[data-view="${v}"]`, `<b>${txt}</b>`, { ms: 2600 });
    await t.say('كل موظف يشوف بس الأقسام المسموحة إله حسب صلاحياته', { ms: 3200 });
    await t.step('الشريط العلوي');
    await t.point('#liveStatusChip', '<b>حالة الاتصال</b>: أخضر = متصل، وإذا انقطع يتحول أحمر ويحاول يرجع وحده', { pos: 'top' });
    await t.point('#shiftChipBtn', '<b>الوردية</b> المفتوحة: منها تشوف الصندوق وتطبع تقرير X و Z', { pos: 'top' });
    await t.point('#topbarClock', 'التاريخ والوقت', { pos: 'top', ms: 2200 });
    await t.click('#notifBellBtn', '<b>جرس التنبيهات</b>: مواد قربت تخلص، ومواد قرب تنتهي صلاحيتها', { pos: 'top', after: 1800 });
    await t.say('اضغط على أي تنبيه حتى تروح للمادة مباشرة', { pos: 'top', ms: 3000 });
    await t.click('#notifBellBtn', null, { after: 700 });
    await t.click('#darkModeToggle', '<b>الوضع الليلي</b>: مريح للعين بالليل', { pos: 'top', after: 2400 });
    await t.click('#darkModeToggle', 'واضغطه مرة ثانية حتى يرجع فاتح', { pos: 'top', after: 1200 });
    await t.step('معلومات وخروج');
    await t.click('#openAboutBtn', 'معلومات البرنامج والتواصل مع الدعم', { after: 2200 });
    await closeModal(t, 'aboutModal');
    await t.point('#sidebarUserBadge', 'اسم المستخدم الحالي ودوره');
    await t.point('#logoutBtn', 'زر <b>خروج</b>: استخدمه عند تبديل الكاشير حتى كل فاتورة تنحسب على صاحبها');
    await t.clear();
    await t.card(outro('الخطوة الجاية: البيع ✔', ['كل موظف بحسابه', 'الوردية تفتح أول ما تبدي البيع', 'التنبيهات بالجرس', 'الوضع الليلي']), 4500);
  }
};

// ---------------------------------------------------------------- 02
V['02-البيع-السريع'] = { file: './v02' };

// ---------------------------------------------------------------- 03
V['03-تعليق-الفواتير'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('3', 'تعليق الفاتورة والعمل على أكثر من زبون', 'زبون نسى غرض؟ علّق فاتورته وكمّل ويا اللي بعده'), 4200);
    await login(false);
    await t.hideCard();
    await t.step('الزبون الأول');
    await t.click('.product-card >> nth=0', 'الزبون الأول ضاف مواده للسلة…', { after: 700 });
    await t.click('.product-card >> nth=4', null, { after: 700 });
    await t.click('.product-card >> nth=7', null, { after: 900 });
    await t.say('…وگال: نسيت غرض، هسه أرجع!', { ms: 2600 });
    await t.step('تعليق الفاتورة');
    await t.click('#holdCartBtn', 'اضغط <b>تعليق</b> <kbd>F4</kbd>: الفاتورة تبقى محفوظة بالأسفل وتنفتح فاتورة جديدة', { after: 1500 });
    await t.point('#posTabsBar', 'الفواتير المعلقة تظهر هنا بالأسفل: كل وحدة بعدد موادها ومجموعها', { pos: 'top' });
    await t.step('الزبون الثاني');
    await t.click('.product-card >> nth=2', 'نخدم الزبون الثاني بنفس الوقت', { after: 700, pos: 'top' });
    await t.click('.quick-cash-btn[data-cash="exact"]', null, { after: 700 });
    await t.click('#sellOnlyBtn', 'ونبيعله عادي', { after: 1800, pos: 'top' });
    await t.step('الرجوع للفاتورة المعلقة');
    await t.click('#posTabsBar [data-switch-tab] >> nth=0', 'الزبون الأول رجع: اضغط على <b>فاتورته</b> بالأسفل', { pos: 'top', after: 1400 });
    await t.say('رجعت مواده كلها ✔ نكمل ونبيع', { pos: 'top' });
    await t.click('.product-card >> nth=9', null, { after: 700 });
    await t.click('.quick-cash-btn[data-cash="exact"]', null, { after: 700 });
    await t.click('#sellOnlyBtn', null, { after: 1500 });
    await t.step('فاتورة جديدة يدوياً');
    await t.click('#addNewPosTabBtn', 'تكدر تفتح <b>فاتورة جديدة</b> بأي وقت من هنا', { pos: 'top', after: 1100 });
    await t.click('#posTabsBar .pos-tab-close >> nth=0', 'وزر <b>×</b> يغلق الفاتورة الفارغة', { pos: 'top', after: 1000 }).catch(() => {});
    await t.say('الفواتير المعلقة تبقى محفوظة حتى لو انطفى الجهاز أو انغلق البرنامج', { ms: 4200 });
    await t.clear();
    await t.card(outro('تعليق الفواتير ✔', ['تعليق F4 يحفظ الفاتورة', 'خدمة أكثر من زبون بنفس الوقت', 'ترجع للفاتورة بضغطة', 'محفوظة حتى لو انطفى الجهاز']), 4500);
  }
};

// ---------------------------------------------------------------- 04
const SCALE = ean('20' + '00105' + '01250');
V['04-البيع-بالوزن-والميزان'] = {
  setup: (dir) => dbExec(dir, "UPDATE products SET barcode = '105' WHERE name LIKE 'تفاح أصفر - محلي - بالكيلو'"),
  scene: async (t, page, { login }) => {
    await t.card(intro('4', 'البيع بالوزن (كيلو) والميزان', 'خضار • فواكه • تمر • مكسرات… بالكيلو أو بالمبلغ أو بملصق الميزان'), 4500);
    await login(false);
    await t.hideCard();
    await t.step('مادة بالكيلو');
    await t.type('#posSearchInput', 'تفاح أصفر', 'المواد اللي تنباع بالوزن مكتوب عليها <b>بالكيلو</b>');
    await sleep(800);
    await t.click('.product-card >> nth=0', 'اضغط عليها…', { after: 1200 });
    await t.point('#weightModal .modal-content, #weightModal .modal', 'تطلع نافذة <b>الوزن</b>: سعر الكيلو مكتوب فوق', { ms: 3200 });
    await t.type('#weightKgInput', '1.5', 'اكتب الوزن بالكيلو: مثلاً <b>1.5 كيلو</b>');
    await t.point('#weightTotal', 'البرنامج يحسب السعر وحده');
    await t.click('#weightConfirmBtn', 'تأكيد', { after: 1200 });
    await t.step('البيع بالمبلغ');
    await t.type('#posSearchInput', 'ليمون حامض - زراعة', 'زبون يگول: <b>انطيني بألفين</b> ليمون؟');
    await sleep(800);
    await t.click('.product-card >> nth=0', null, { after: 1200 });
    await t.type('#weightAmountInput', '2000', 'اكتب <b>المبلغ</b> بدل الوزن… البرنامج يحسب كم كيلو');
    await t.point('#weightKgInput', 'هاي الكمية بالكيلو اللي تساوي 2,000');
    await t.click('#weightConfirmBtn', null, { after: 1200 });
    await t.step('تعديل الوزن بالسلة');
    await t.point('#cartItemsList .cart-item >> nth=0', 'بالسلة: المواد الوزنية مكتوب يمها <b>كغم</b>، وأزرار + و − تغيّر ربع كيلو', { ms: 4000 });
    await t.step('ملصق الميزان');
    await t.say('إذا عندك <b>ميزان يطبع ملصق باركود</b>: الملصق بيه رقم المادة والوزن', { ms: 3800 });
    await t.type('#posSearchInput', SCALE, 'امسح الملصق بالقارئ…', { delay: 35 });
    await t.key('Enter', null, { after: 1400 });
    await t.say('المادة انضافت <b>بوزنها</b> مباشرة (1.25 كيلو) بدون ما تكتب شي ✔', { ms: 4000 });
    await t.step('إعدادات الميزان');
    await goto(t, 'settings', 'إعدادات الميزان من <b>الإعدادات</b>');
    await t.point('#setScaleEnabled', 'تفعيل قراءة ملصقات الميزان');
    await t.point('#setScalePrefix', 'بادئة الملصق (غالباً 20) — نفس اللي مضبوطة بالميزان');
    await t.point('#setScaleMode', 'الملصق يحمل <b>الوزن</b> أو <b>السعر</b> حسب نوع الميزان');
    await t.say('رقم المادة بالميزان = <b>باركود المنتج</b> بالبرنامج (مثلاً 105)', { ms: 4000 });
    await t.step('تعريف مادة بالوزن');
    await goto(t, 'products');
    await t.click('#addProductBtn', 'وعند إضافة منتج جديد…', { after: 1200 });
    await t.click('#prodMoreOpts summary', 'افتح <b>خيارات إضافية</b>…', { after: 900 });
    await t.point('label.checkbox-row:has(#prodByWeightInput)', 'فعّل <b>يُباع بالوزن</b>: السعر يصير لكل كيلو والمخزون بالكيلو', { ms: 4200 });
    await closeModal(t, 'productModal');
    await t.clear();
    await t.card(outro('البيع بالوزن ✔', ['بالكيلو أو بالمبلغ', 'زيادة ونقصان ربع كيلو', 'ملصقات الميزان تنقرا مباشرة', 'تعريف المادة "يُباع بالوزن"']), 4500);
  }
};

// ---------------------------------------------------------------- 05
V['05-المنتجات-والمخزون'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('5', 'المنتجات والأقسام والمخزون', 'إضافة قسم ومنتج • باركود تلقائي • تعديل المخزون • الأحجام • طباعة ملصقات'), 4500);
    await login(false);
    await t.hideCard();
    await goto(t, 'products', 'ندخل على <b>المنتجات</b>');
    await t.step('الأقسام');
    await t.point('#manageCategoriesList', 'يمين: <b>الأقسام</b>. اضغط قسم حتى تشوف منتجاته');
    await t.click('#addCategoryBtn', 'إضافة <b>قسم جديد</b>', { after: 1000 });
    await t.type('#catNameInput', 'منتجات العيد', 'اكتب اسم القسم');
    await t.click('#categoryForm button[type="submit"]', null, { after: 1300 });
    await t.step('إضافة منتج');
    await t.click('#addProductBtn', 'إضافة <b>منتج جديد</b>', { after: 1200 });
    await t.click('#genBarcodeBtn', 'المادة ما عليها باركود؟ اضغط <b>توليد</b> ينطيك باركود جاهز', { after: 900 });
    await t.say('وإذا عليها باركود: وجّه القارئ على خانة الباركود وينكتب وحده', { ms: 3200 });
    await t.say('الأساسيات بس: <b>الاسم، السعر، الكمية</b> — و Enter ينقلك للخانة اللي بعدها', { ms: 3400 });
    await t.type('#prodNameInput', 'كليجة النخيل بالتمر 500غم', 'اسم المنتج');
    await t.type('#prodPriceInput', '4000', '<b>سعر البيع</b>');
    await t.type('#prodStockInput', '40', 'الكمية الموجودة');
    await t.type('#prodCostInput', '3000', '<b>سعر الشراء</b> (اختياري) — حتى يحسب البرنامج الربح');
    await t.select('#prodCategorySelect', { label: 'منتجات العيد' }, '<b>الصنف</b> — مفضّل تختاره، حتى تلكاه بسرعة بشاشة البيع');
    await t.click('#prodMoreOpts summary', 'باقي الخيارات مطوية هنا — تفتحها بس إذا تحتاجها', { after: 1000 });
    await t.select('#prodSupplierSelect', { index: 1 }, 'المورد');
    await t.type('#prodMinStockInput', '10', '<b>التنبيه</b>: إذا نزلت الكمية لهذا الرقم يطلع تنبيه');
    await page.locator('#prodExpiryInput').fill('2027-03-01');
    await t.point('#prodExpiryInput', 'تاريخ الانتهاء — ينبهك قبل ما تنتهي');
    await t.point('#prodImageInput', 'وصورة المنتج');
    await t.point('#prodSaveNextBtn', 'عندك بضاعة هواية؟ <b>حفظ وإضافة غيره</b> يفتحلك واحد جديد بنفس الصنف', { ms: 3600 });
    await t.click('#productForm button[data-after="close"]', 'حفظ', { after: 1500 });
    await t.step('البحث');
    await t.type('#prodSearchInput', 'كليجة النخيل', 'ابحث بالاسم أو الباركود');
    await sleep(1200);
    await t.point('#productsTableBody tr >> nth=0', 'المنتج: الباركود، السعر، الكلفة، الكمية والصلاحية', { ms: 3200 });
    await t.step('تعديل المخزون');
    await t.click('#productsTableBody [data-adjust-prod] >> nth=0', 'وصلت بضاعة؟ زر <b>تعديل المخزون</b>', { after: 1100 });
    await t.select('#adjustTypeSelect', 'purchase', 'النوع: <b>شراء (إضافة)</b> — أو تالف، أو مرتجع، أو تسوية جرد');
    await t.type('#adjustQtyInput', '24', 'الكمية');
    await t.type('#adjustReasonInput', 'وصول بضاعة من المورد', 'السبب');
    await t.click('#stockAdjustForm button[type="submit"]', null, { after: 1500 });
    await t.say('الكمية صارت 64 ✔ وكل حركة تنسجل', { ms: 2600 });
    await t.step('الأحجام والسجل');
    await t.click('#productsTableBody [data-details-prod] >> nth=0', 'زر <b>التفاصيل</b>: أحجام المادة وسجل حركتها', { after: 1300 });
    await t.say('<b>الأحجام</b>: نفس المادة بأكثر من حجم أو لون، كل واحد بسعره وباركوده', { ms: 3600 });
    await t.type('#varNameInput', 'علبة هدية 1 كغم', 'اسم الحجم');
    await t.type('#varPriceInput', '7500', 'سعره');
    await t.type('#varStockInput', '15', 'كميته');
    await t.click('#addVariantForm button[type="submit"]', null, { after: 1200 });
    await t.click('#detTabMovementsBtn', '<b>سجل الحركة</b>: كل بيع وشراء وتعديل بالتاريخ والموظف', { after: 2600 });
    await closeModal(t, 'productDetailsModal');
    await t.step('ملصقات الباركود');
    await t.click('#productsTableBody [data-barcode-prod] >> nth=0', 'زر <b>الباركود</b>: اطبع ملصقات تلزگها على المادة', { after: 1300 });
    await t.type('#barcodeCountInput', '12', 'عدد الملصقات');
    await t.point('#printBarcodeNowBtn', 'واضغط طباعة');
    await closeModal(t, 'barcodeModal');
    await t.step('تعديل السعر');
    await t.click('#productsTableBody [data-edit-prod] >> nth=0', 'تغيّر السعر؟ زر <b>تعديل</b>', { after: 1200 });
    await t.type('#prodPriceInput', '4250', 'السعر الجديد');
    await t.click('#productForm button[data-after="close"]', null, { after: 1400 });
    await t.point('#productsTableBody [data-del-prod] >> nth=0', 'وزر <b>الحذف</b> — الفواتير القديمة تبقى سليمة', { ms: 3000 });
    await t.clear();
    await t.card(outro('المنتجات ✔', ['أقسام ومنتجات وباركود تلقائي', 'الحد الأدنى وتاريخ الانتهاء', 'تعديل المخزون مع سجل كامل', 'أحجام وملصقات باركود']), 4500);
  }
};

// ---------------------------------------------------------------- 06
V['06-استيراد-اكسل-والموردين'] = {
  scene: async (t, page, { login }) => {
    const csv = path.join(OUT, 'eid-products.csv');
    fs.writeFileSync(csv, '\uFEFFbarcode,name,category,price,cost,stock,min_stock,expiry_date,unit\n6281000000011,بقلاوة بالفستق 1كغم,منتجات العيد,18000,14000,10,2,2027-02-01,\n6281000000028,حلقوم بالورد 500غم,منتجات العيد,3500,2500,25,5,,\n6281000000035,مكسرات مشكلة,منتجات العيد,16000,12000,8.5,1,,كغم\n6281000000042,شموع عيد ميلاد,منتجات العيد,1000,500,60,10,,\n');
    await t.card(intro('6', 'استيراد المنتجات من Excel والموردين', 'تدخّل مئات المنتجات مرة وحدة • دليل المنتجات العراقي الجاهز • الموردين'), 4500);
    await login(false);
    await t.hideCard();
    await goto(t, 'products', 'من <b>المنتجات</b>');
    await t.step('الاستيراد');
    await t.click('#openCsvImportBtn', 'زر <b>استيراد Excel/CSV</b>', { after: 1300 });
    await t.point('#downloadCsvTemplateBtn', 'نزّل <b>النموذج</b> وافتحه بالـ Excel: باركود، اسم، قسم، سعر، كلفة، كمية، حد أدنى، انتهاء، وحدة', { ms: 5200 });
    await t.say('عبّي المنتجات بالـ Excel واحفظ الملف بصيغة <b>CSV UTF-8</b>', { ms: 3800 });
    await page.setInputFiles('#csvFileInput', csv);
    await t.point('#csvFileInput', 'اختار الملف…', { ms: 2000 });
    await t.click('#csvImportForm button[type="submit"]', 'واضغط <b>بدء الاستيراد</b>', { after: 2200 });
    await t.say('تم ✔ الأقسام الجديدة تنضاف وحدها، والمنتج الموجود (نفس الباركود) يتحدّث سعره', { ms: 4600 });
    await page.keyboard.press('Escape'); await sleep(600);
    if (await page.isVisible('#csvImportModal')) await closeModal(t, 'csvImportModal');
    await t.say('💡 مع البرنامج <b>دليل منتجات عراقي جاهز</b> (10 آلاف و100 ألف منتج بأسعار تقريبية) تستورده بنفس الطريقة', { ms: 5400 });
    await t.step('الموردين');
    await t.click('#openSuppliersBtn', 'زر <b>الموردين</b>', { after: 1300 });
    await t.type('#supName', 'شركة بغداد للحلويات', 'اسم المورد');
    await t.type('#supPhone', '07701234567', 'رقم الهاتف');
    await t.type('#supAddress', 'بغداد - الكرادة', 'العنوان');
    await t.click('#supplierForm button[type="submit"]', null, { after: 1300 });
    await t.point('#suppliersTableBody', 'قائمة الموردين — تختارهم عند إضافة المنتج');
    await closeModal(t, 'suppliersModal');
    await t.clear();
    await t.card(outro('الاستيراد والموردين ✔', ['نموذج Excel جاهز', 'مئات المنتجات بثواني', 'دليل منتجات عراقي جاهز', 'قائمة الموردين']), 4500);
  }
};

// ---------------------------------------------------------------- 07
V['07-الورديات-وتقرير-Z'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('7', 'الورديات وجرد الصندوق (تقرير X و Z)', 'تعرف بالضبط كم لازم يكون بالدرج • سحب وإيداع • إغلاق الوردية'), 4500);
    await login(false);
    await t.hideCard();
    await t.say('الوردية تنفتح أول ما يبدي الكاشير، وكل فاتورة تنحسب عليها', { ms: 3400 });
    for (const n of [0, 3, 6]) { await page.locator('.product-card').nth(n).click(); await sleep(350); await page.locator('.quick-cash-btn[data-cash="exact"]').click(); await page.locator('#sellOnlyBtn').click(); await sleep(900); }
    await t.step('ملخص الوردية');
    await t.click('#shiftChipBtn', 'اضغط على <b>الوردية</b> فوق', { pos: 'side', after: 1500 });
    await t.point('#shiftModalBody', 'ملخص الوردية: الافتتاح، المبيعات النقد والبطاقة، المرتجعات، والمبلغ <b>المفروض يكون بالدرج</b>', { ms: 5200, pos: 'side' });
    await t.step('سحب من الدرج');
    await t.click('#shiftModalBody summary', 'افتح <b>إيداع / سحب</b>', { pos: 'side', after: 900 });
    await t.select('#shiftMoveType', 'سحب', 'طلّعت فلوس من الدرج؟ (مصروف، تسليم للمدير) سجّلها <b>سحب</b>', { pos: 'side' });
    await t.type('#shiftMoveAmount', '20000', 'المبلغ', { pos: 'side' });
    await t.type('#shiftMoveReason', 'تسليم للمدير', 'السبب', { pos: 'side' });
    await t.click('#shiftMoveBtn', null, { after: 1500 });
    await t.say('المبلغ المتوقع بالدرج نزل ✔ <small>وبنفس الطريقة "إيداع" إذا ضفت فكة</small>', { ms: 3800, pos: 'side' });
    await t.step('تقرير X');
    await t.click('#shiftPrintXBtn', '<b>تقرير X</b>: جرد بنص الدوام بدون ما تسد الوردية', { after: 1800, pos: 'side' });
    await sleep(1800);
    await closeModal(t, 'receiptModal');
    await t.step('إغلاق الوردية — تقرير Z');
    await t.say('سدّينا التقرير ورجعنا لنافذة الوردية… هسه <b>آخر الدوام</b>', { pos: 'side', ms: 3000 });
    await t.scroll('#shiftModal .modal-body', 600);
    await t.type('#shiftCountedCash', '54000', 'عدّ الفلوس اللي بالدرج واكتبها هنا', { pos: 'side' });
    await t.point('#shiftDiffPreview', 'البرنامج يبين <b>الفرق</b> مباشرة: هنا <b>نقص 1,000</b>', { ms: 3800, pos: 'side' });
    await t.click('#shiftCloseBtn', 'اضغط <b>إغلاق الوردية وطباعة تقرير Z</b>', { after: 2200, pos: 'side' });
    await t.say('هذا <b>تقرير Z</b>: يطبع ويتخزن، والوردية الجاية تبدي من الصفر', { ms: 4600, pos: 'side' });
    await closeModal(t, 'receiptModal');
    await t.step('أرشيف الورديات');
    await goto(t, 'reports', 'كل الورديات القديمة محفوظة بـ <b>التقارير</b>');
    await t.click('#reportTabs [data-tab="shifts"]', null, { after: 1600 });
    await t.point('#repShiftsBody tr >> nth=0', 'كل وردية: الجهاز، الكاشير، المتوقع، المعدود والفرق — وتكدر تعيد طباعة تقرير Z', { ms: 5000 });
    await t.clear();
    await t.card(outro('الورديات ✔', ['الوردية تنفتح تلقائياً', 'سحب وإيداع مسجل', 'تقرير X بنص الدوام', 'تقرير Z عند الإغلاق مع الفرق']), 4500);
  }
};

// ---------------------------------------------------------------- 08
V['08-المصاريف'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('8', 'المصاريف اليومية', 'إيجار • مولدة • رواتب • مستلزمات… وتنخصم من الربح بالتقارير'), 4200);
    await login(false);
    await t.hideCard();
    await goto(t, 'expenses', 'ندخل على <b>المصاريف</b>');
    await t.point('#expTodayTotal', 'مصاريف <b>اليوم</b>');
    await t.point('#expMonthTotal', 'ومصاريف <b>الشهر</b>');
    await t.step('إضافة مصروف');
    await t.click('#addExpenseBtn', 'إضافة مصروف', { after: 1100 });
    await t.type('#expTitleInput', 'اشتراك المولدة - شهر 12', 'شنو المصروف');
    await t.select('#expCategoryInput', 'كهرباء ومولدة', 'نوعه');
    await t.type('#expAmountInput', '175000', 'المبلغ');
    await t.click('#expenseForm button[type="submit"]', null, { after: 1600 });
    await t.step('البحث والفلترة');
    await t.click('#expMonthBtn', 'اعرض مصاريف الشهر', { after: 1400 });
    await t.select('#expCategoryFilter', 'رواتب', 'أو حسب النوع');
    await t.click('#expRefreshBtn', null, { after: 1300 });
    await t.point('#expFilteredTotal', 'مجموع اللي تعرضه');
    await t.point('#expensesTableBody tr >> nth=0', 'وكل مصروف تكدر تعدله أو تحذفه', { ms: 2800 });
    await t.say('المصاريف تنخصم من الأرباح بالتقارير حتى تعرف <b>صافي ربحك الحقيقي</b>', { ms: 4200 });
    await t.clear();
    await t.card(outro('المصاريف ✔', ['تسجيل أي مصروف بثواني', 'حسب اليوم والشهر والنوع', 'تنخصم من صافي الربح']), 4200);
  }
};

// ---------------------------------------------------------------- 09
V['09-التقارير-والأرباح'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('9', 'التقارير والأرباح', 'المبيعات • صافي الربح • أفضل المنتجات • المخزون • الفواتير • الورديات • سجل النشاط'), 4500);
    await login(false);
    await t.hideCard();
    await goto(t, 'reports', 'ندخل على <b>التقارير</b>');
    await t.step('اختيار الفترة');
    await t.click('#repMonthBtn', 'اختار الفترة: اليوم، الأسبوع، الشهر — أو من تاريخ لتاريخ', { after: 2000 });
    await t.step('الأرقام الرئيسية');
    await t.point('#kpiSales', 'مجموع <b>المبيعات</b>');
    await t.point('#kpiProfit', '<b>ربح</b> المبيعات (البيع − الكلفة)');
    await t.point('#kpiExpenses', 'المصاريف');
    await t.point('#kpiNetProfit', '<b>صافي الربح الحقيقي</b> = ربح المبيعات − المصاريف');
    await t.point('#kpiInvoices', 'عدد الفواتير');
    await t.point('#kpiLowStock', 'مواد قربت تخلص');
    await t.step('الرسوم والأفضل');
    await t.point('#salesLineChart', 'المبيعات يوم بيوم', { ms: 2800 });
    await t.point('#categoryDoughnutChart', 'وحصة كل قسم من المبيعات', { ms: 2800 });
    await t.point('#bestCashierName', 'أفضل كاشير بالمبيعات');
    await t.point('#topProductsBody', 'والمنتجات الأكثر مبيعاً', { ms: 2800 });
    await t.step('باقي التقارير');
    const tabs = [['products', 'مبيعات وربح <b>كل منتج</b>'], ['categories', 'مبيعات <b>كل قسم</b>'], ['inventory', '<b>المخزون</b>: قيمة البضاعة والمواد الناقصة'], ['invoices', 'كل <b>الفواتير</b> ومنها <b>المرتجع</b>'], ['expenses', 'المصاريف حسب النوع'], ['activity', '<b>سجل النشاط</b>: منو سوّى شنو ومتى']];
    for (const [k, txt] of tabs) { await t.click(`#reportTabs [data-tab="${k}"]`, null, { after: 900 }); await t.say(txt, { ms: 2800 }); }
    await t.step('الفلترة والتصدير');
    await t.click('#reportTabs [data-tab="overview"]', null, { after: 900 });
    await t.select('#repUserFilter', { label: 'أحمد كريم' }, 'تكدر تفلتر حسب <b>الكاشير</b>…');
    await t.click('#repRefreshBtn', null, { after: 1500 });
    await t.point('#repPayFilter', '…أو طريقة الدفع (نقد/بطاقة)');
    await t.point('#repCsvBtn', 'تصدير للـ <b>Excel</b>');
    await t.point('#repPdfBtn', 'أو طباعة / حفظ <b>PDF</b>');
    await t.clear();
    await t.card(outro('التقارير ✔', ['صافي الربح الحقيقي', 'أفضل المنتجات والأقسام والكاشير', 'المخزون والفواتير والورديات', 'Excel و PDF']), 4500);
  }
};

// ---------------------------------------------------------------- 10
V['10-ارجاع-البضاعة'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('10', 'إرجاع البضاعة (مرتجع المبيعات)', 'إرجاع جزئي أو كامل • المخزون يرجع وحده • الصندوق ينضبط'), 4200);
    await login(false);
    await t.hideCard();
    await t.step('البيع');
    for (const n of [1, 5]) { await page.locator('.product-card').nth(n).click(); await sleep(400); }
    await page.locator('#cartItemsList [data-act="inc"]').first().click(); await sleep(300);
    await t.say('زبون اشترى مادتين… وبعدين رجع يريد يرجّع وحدة', { ms: 3200 });
    await t.click('.quick-cash-btn[data-cash="exact"]', null, { after: 500 });
    await t.click('#sellOnlyBtn', null, { after: 1600 });
    await t.step('إيجاد الفاتورة');
    await goto(t, 'reports', 'الإرجاع من <b>التقارير</b>');
    await t.click('#repTodayBtn', null, { after: 1200 });
    await t.click('#reportTabs [data-tab="invoices"]', '<b>الفواتير والمرتجعات</b>', { after: 1600 });
    await t.click('#repInvoicesBody [data-view-inv] >> nth=0', 'اضغط <b>عرض</b> على الفاتورة (رقمها مكتوب بالوصل)', { after: 1500 });
    await t.say('تفاصيل الفاتورة كاملة', { ms: 2400 });
    await t.step('الإرجاع');
    await t.click('#openReturnBtn', 'زر <b>مرتجع مبيعات</b>', { after: 1400 });
    await t.type('#salesReturnModal .ret-qty-input >> nth=0', '1', 'اكتب الكمية اللي رجعت');
    await t.type('#returnReasonInput', 'الزبون غيّر رأيه', 'السبب');
    await t.point('#returnAllBtn', 'أو <b>تحديد الكل</b> للإرجاع الكامل');
    await t.click('#doSalesReturnForm button[type="submit"]', 'تأكيد المرتجع', { after: 2000 });
    await t.say('✔ المبلغ ينطرح من الصندوق، والمادة ترجع للمخزون، والفاتورة تصير "مرتجع جزئي"', { ms: 4800 });
    await page.keyboard.press('Escape'); await sleep(700);
    await t.say('إذا الفاتورة عليها خصم، المبلغ المرجّع يكون <b>بعد الخصم</b> — ما ينرجع أكثر من اللي دفعه الزبون', { ms: 5000 });
    await t.say('🔒 الإرجاع مسموح بس للي عنده صلاحية التقارير (المدير/المشرف) — الكاشير ما يكدر', { ms: 4600 });
    await t.clear();
    await t.card(outro('الإرجاع ✔', ['جزئي أو كامل', 'المخزون يرجع تلقائياً', 'الصندوق ينضبط', 'مسموح بس للمدير أو المشرف']), 4500);
  }
};

// ---------------------------------------------------------------- 11
V['11-المستخدمين-والصلاحيات'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('11', 'المستخدمون والصلاحيات', 'حساب لكل موظف • شنو يشوف وشنو ما يشوف • تغيير الرمز • أداء الكاشير'), 4500);
    await login(false);
    await t.hideCard();
    await goto(t, 'users', 'ندخل على <b>المستخدمين</b>');
    await t.step('موظف جديد');
    await t.click('#addUserBtn', 'إضافة مستخدم', { after: 1100 });
    await t.type('#userFullName', 'مصطفى حسن', 'الاسم الكامل');
    await t.type('#userUsername', 'mustafa', 'اسم الدخول');
    await t.type('#userPassword', '4826', 'كلمة المرور');
    await t.select('#userRole', 'كاشير', 'الدور: <b>كاشير</b> أو <b>مدير</b> (المدير يشوف كلشي)');
    await t.point('#permPos', 'الصلاحيات: <b>البيع</b> فقط للكاشير…', { ms: 3000 });
    await t.point('#permReports', '…التقارير والإرجاع للمشرف أو المدير', { ms: 3000 });
    await t.click('#userForm button[type="submit"]', null, { after: 1500 });
    await t.say('🔒 الكاشير ما يشوف <b>سعر الكلفة ولا الربح</b>، وما يكدر يرجّع فواتير', { ms: 4400 });
    await t.step('أداء الكاشير');
    await t.click('#usersTableBody [data-stats-user] >> nth=1', 'زر <b>الإحصائيات</b>: مبيعات الموظف وعدد فواتيره', { after: 2200 });
    await sleep(1500);
    await closeModal(t, 'userStatsModal');
    await t.step('تغيير كلمة المرور');
    await t.click('#usersTableBody [data-edit-user] >> nth=0', 'مهم: غيّر رمز <b>المدير</b> (123456) من أول يوم', { after: 1200 });
    await t.type('#userPassword', 'Nakheel@2026', 'اكتب الرمز الجديد');
    await t.click('#userForm button[type="submit"]', null, { after: 1500 });
    await t.say('تغيير الرمز يطلّع الحساب من باقي الأجهزة ✔ <small>وبعد 5 محاولات رمز خاطئ يتقفل الدخول 5 دقائق</small>', { ms: 5000 });
    await t.clear();
    await t.card(outro('المستخدمين ✔', ['حساب لكل موظف', 'صلاحيات حسب العمل', 'الكاشير ما يشوف الكلفة والربح', 'غيّر رمز المدير من أول يوم']), 4500);
  }
};

// ---------------------------------------------------------------- 12
V['12-الاعدادات-والطابعة-والنسخ-الاحتياطي'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('12', 'الإعدادات: المحل • الطابعة • النسخ الاحتياطي', 'اسم وشعار المحل على الوصل • العملة • حد الخصم • الطابعة والدرج • حماية البيانات'), 4800);
    await login(false);
    await t.hideCard();
    await goto(t, 'settings', 'ندخل على <b>الإعدادات</b>');
    await t.step('معلومات المحل');
    await t.point('#setStoreName', 'اسم المحل، الهاتف والعنوان — تطلع على <b>الوصل</b>');
    await page.setInputFiles('#settingsLogoInput', path.join(ROOT, 'assets', 'icon.png'));
    await t.point('.logo-preview-wrap', '<b>شعار المحل</b> يطلع على الوصل وشاشة الدخول', { ms: 3000 });
    await t.point('#setCurrencySymbol', 'العملة (د.ع)');
    await t.point('#setHideDecimals', 'إخفاء الكسور (الدينار بدون فلوس)');
    await t.type('#setCashierMaxDiscount', '5', '<b>أقصى خصم للكاشير</b>: مثلاً 5% من الفاتورة — المدير بدون حد');
    await t.point('#setExpiryAlertDays', 'قبل كم يوم ينبهك على انتهاء الصلاحية');
    await t.type('#setReceiptFooter', 'شكراً لزيارتكم • البضاعة المباعة تُستبدل خلال 3 أيام', 'رسالة <b>أسفل الوصل</b>', { delay: 40 });
    await t.click('#generalSettingsForm button[type="submit"]', 'حفظ', { after: 1600 });
    if (await page.isVisible('#alertModal')) await t.click('#alertModal .btn-primary', 'تم الحفظ ✔', { after: 900 });
    await t.step('الطابعة ودرج النقود');
    await t.click('[data-stab="printer"]', 'تبويب <b>الطابعة</b> (لكل جهاز إعداده)', { after: 1600 });
    await t.point('#prnName', 'اختار طابعة الوصولات (مثلاً XP-Q260)');
    await t.point('#prnPaper', 'عرض الورق: 80 أو 58 ملم');
    await t.point('#prnSilent', '<b>طباعة مباشرة</b>: الوصل يطلع بدون نافذة طباعة');
    await t.point('#prnDrawer', '<b>فتح الدرج</b> تلقائياً مع كل بيع نقدي');
    await t.click('#prnSaveBtn', 'حفظ', { after: 1200 });
    await t.point('#prnTestBtn', 'وجرّب: وصل تجريبي وفتح الدرج');
    await t.step('النسخ الاحتياطي');
    await t.click('[data-stab="backup"]', 'تبويب <b>النسخ الاحتياطي</b> — أهم شي لحماية بيانات المحل', { after: 1500 });
    await t.click('#backupNowBtn', '<b>نسخة الآن</b>', { after: 1800 });
    await t.point('#backupsTableBody tr >> nth=0', 'النسخ محفوظة هنا: تنزيل، استعادة أو حذف');
    await t.point('#autoBackupEnabled', '<b>النسخ التلقائي</b>: كل ما تسد البرنامج يسوي نسخة (يحتفظ بآخر 30)', { ms: 3800 });
    await t.click('#browseBackupPathBtn', 'وتكدر تختار مكان ثاني للنسخ — مثلاً <b>فلاشة أو قرص D</b>', { after: 1200 });
    await t.click('#saveBackupConfigBtn', null, { after: 1200 });
    await t.point('#restoreDbFileBtn', '<b>الاستعادة من ملف</b>: البرنامج يفحص الملف أول ويسوي نسخة أمان قبل الاستبدال', { ms: 4600 });
    await t.step('الشبكة والترخيص');
    await t.click('[data-stab="network"]', 'تبويب <b>الشبكة</b>: الأجهزة المتصلة (شرحه بفيديو ربط حاسبتين)', { after: 2000 });
    await t.click('[data-stab="license"]', 'وتبويب <b>الترخيص</b>', { after: 2000 });
    await t.clear();
    await t.card(outro('الإعدادات ✔', ['اسم وشعار المحل على الوصل', 'حد خصم الكاشير', 'طباعة مباشرة وفتح الدرج', 'نسخ احتياطي تلقائي + فلاشة']), 4500);
  }
};

// ---------------------------------------------------------------- 13
V['13-الترخيص-والتفعيل'] = {
  setup: (dir) => { dbExec(dir, "UPDATE settings SET value = '' WHERE key = 'license_key'"); fs.rmSync(path.join(dir, 'mk.dat'), { force: true }); },
  scene: async (t, page, { login }) => {
    await t.card(intro('13', 'الترخيص والتفعيل', 'الفترة التجريبية • رقم الجهاز • التفعيل بمفتاح من Spardex Lab'), 4300);
    await t.hideCard();
    await t.step('الفترة التجريبية');
    await t.point('#loginLicenseBanner', 'البرنامج يشتغل <b>14 يوم تجربة</b> — الشريط يبين الأيام المتبقية', { ms: 3800 });
    await login(false);
    await t.point('#licenseChip', 'وبالأعلى أيضاً', { pos: 'top' });
    await goto(t, 'settings');
    await t.click('[data-stab="license"]', 'من الإعدادات ← <b>الترخيص</b>', { after: 1300 });
    await t.click('#licenseOpenBtn', 'تفعيل البرنامج', { after: 1300 });
    await t.step('رقم الجهاز');
    await t.point('#licenseMachineId', 'هذا <b>رقم الجهاز</b> — كل حاسبة إلها رقم خاص', { ms: 3400 });
    await t.point('#licenseCopyBtn', 'انسخه…');
    await t.point('#licenseWhatsappLink', '…أو دزّه مباشرة على <b>واتساب Spardex Lab</b>', { ms: 3200 });
    await t.step('إدخال المفتاح');
    const mid = await page.inputValue('#licenseMachineId');
    const out = execFileSync('node', [path.join(ROOT, 'scripts', 'license-keygen.js'), 'issue', '--key', KEY, '--mid', mid, '--name', 'أسواق النخيل', '--terminals', '2']).toString();
    const key = out.split('\n').find((l) => l.startsWith('SPX1.'));
    await t.moveTo('#licenseKeyInput');
    await t.ev('cap', 'نرسلك <b>مفتاح التفعيل</b> — الصقه هنا');
    await page.fill('#licenseKeyInput', key); await sleep(2200);
    await t.click('#licenseActivateBtn', 'واضغط <b>تفعيل</b>', { after: 2200 });
    await t.say('✔ البرنامج مفعّل: اسم المحل وعدد الأجهزة المسموحة', { ms: 4000 });
    await page.keyboard.press('Escape'); await sleep(800);
    await t.say('الأجهزة الفرعية تاخذ الترخيص من الجهاز الرئيسي تلقائياً — ما تحتاج تفعيل', { ms: 4400 });
    await t.say('⚠ خلي تاريخ ووقت الويندوز <b>تلقائي</b> — البرنامج يحس إذا رجع التاريخ لورا', { ms: 4400 });
    await t.clear();
    await t.card(outro('التفعيل ✔', ['14 يوم تجربة', 'رقم الجهاز ← واتساب', 'مفتاح التفعيل', 'الفرعي ياخذ الترخيص من الرئيسي']), 4500);
  }
};

// ---------------------------------------------------------------- 14
function secondTerminal() {
  // a second cashier (another address) connects live, so it shows in the devices list
  const req = (method, p, body, headers = {}) => new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: 3990, method, path: p, localAddress: '127.0.0.2', headers: { 'Content-Type': 'application/json', 'X-Terminal-Name': encodeURIComponent('كاشير 2'), ...headers } }, (s) => {
      if (p.startsWith('/api/events')) return res(s);
      let d = ''; s.on('data', (c) => (d += c)); s.on('end', () => res(JSON.parse(d)));
    });
    r.on('error', rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
  return req('POST', '/api/auth/login', { username: 'zainab', password: '1234' })
    .then((j) => req('GET', `/api/events?token=${j.token}&terminal=${encodeURIComponent('كاشير 2')}`));
}
V['14-ربط-حاسبتين-بالشبكة'] = {
  login: false,
  url: 'file://' + path.join(ROOT, 'electron', 'ui', 'setup.html'),
  scene: async (t, page) => {
    await t.card(intro('14', 'ربط حاسبتين (كاشيرين) بنفس الوقت', 'جهاز رئيسي يحفظ البيانات + جهاز فرعي • نفس المخزون والتقارير • عبر الراوتر أو السويچ'), 5000);
    await t.hideCard();
    await t.say('أول تشغيل للبرنامج يسألك: <b>شنو دور هذا الجهاز؟</b>', { pos: 'top' });
    await t.step('الجهاز الرئيسي');
    await t.click('#roleServer', 'بالحاسبة الأولى اختار <b>الجهاز الرئيسي</b> — هي اللي تحفظ كل البيانات', { pos: 'top', after: 1200 });
    await t.point('#terminalName', 'اسمها: <b>كاشير 1</b>', { pos: 'top' });
    await t.point('#ipList', 'هذا <b>عنوانها بالشبكة</b> (IP) — ثبّته من إعدادات الراوتر حتى ما يتغير', { pos: 'top', ms: 4400 });
    await t.point('#firewallRow', 'خلي هذا الخيار مفعّل حتى الويندوز يسمح للجهاز الثاني يتصل (اضغط "نعم" إذا سأل)', { pos: 'top', ms: 4600 });
    await t.click('#saveBtn', '<b>حفظ وتشغيل</b>', { pos: 'top', after: 1800 });
    await t.step('الجهاز الفرعي');
    await t.ev('card', intro('14', 'هسه بالحاسبة الثانية…', 'نفس البرنامج، ونفس الخطوات'));
    await sleep(2600);
    await page.reload(); await page.waitForFunction(() => window.__tut && document.getElementById('tutLayer')); await sleep(500);
    await t.click('#roleClient', 'بالحاسبة الثانية اختار <b>جهاز كاشير فرعي</b>', { pos: 'top', after: 600 });
    await t.say('البرنامج <b>يبحث وحده</b> عن الجهاز الرئيسي بالشبكة…', { pos: 'top', ms: 3000 });
    await t.point('#foundList', 'لكاه ✔ الجهاز الرئيسي', { pos: 'top', ms: 2600 });
    await t.point('#testResult', 'والاتصال ناجح ✔', { pos: 'top', ms: 3000 });
    await t.say('إذا ما لكاه: اكتب عنوان الـ IP مالت الرئيسي يدوياً واضغط اختبار', { pos: 'top', ms: 4000 });
    await t.click('#saveBtn', '<b>حفظ وتشغيل</b> — وصار الكاشيرين يبيعون سوة', { pos: 'top', after: 1800 });
    await t.step('التأكد من الربط');
    await t.ev('card', intro('14', 'التأكد من الربط', 'الإعدادات ← الشبكة والأجهزة'));
    await sleep(2000);
    const sse = await secondTerminal();
    await page.goto(BASE); await page.waitForFunction(() => window.__tut && document.getElementById('tutLayer'));
    await t.ev('cardInstant', intro('14', 'التأكد من الربط', 'الإعدادات ← الشبكة والأجهزة'));
    await page.fill('#loginUsername', 'admin'); await page.fill('#loginPassword', '123456'); await page.click('#loginSubmitBtn');
    await page.waitForSelector('#appShell', { state: 'visible' });
    await page.waitForSelector('#alertModal:not(.hidden)', { timeout: 3500 }).catch(() => {}); await sleep(400);
    if (await page.isVisible('#alertModal')) await page.locator('#alertModal .btn-primary').click();
    if (await page.isVisible('#shiftOpenBtn')) { await page.fill('#shiftOpeningCash', '50000'); await page.click('#shiftOpenBtn'); }
    await sleep(600);
    await t.hideCard();
    await t.point('#liveStatusChip', 'أخضر = <b>متصل</b> بالجهاز الرئيسي', { pos: 'top' });
    await goto(t, 'settings');
    await t.click('[data-stab="network"]', 'الإعدادات ← <b>الشبكة والأجهزة</b>', { after: 1800 });
    await t.click('#netRefreshBtn', null, { after: 1200 });
    await t.point('#netTerminalsBody', 'الأجهزة المتصلة هسه: <b>كاشير 1</b> و <b>كاشير 2</b> ✔', { ms: 4200 });
    await t.say('أي بيع بأي جهاز ينقص المخزون <b>بالجهازين فوراً</b>، والتقارير وحدة', { ms: 4200 });
    await t.say('⚠ الجهاز الرئيسي لازم يكون شغّال. إذا انطفى، الفرعي يبين "جارٍ الاتصال" ويرجع وحده — والفاتورة المفتوحة ما تضيع', { ms: 6200 });
    await t.say('💡 ننصح بـ <b>UPS</b> للجهاز الرئيسي والراوتر/السويچ', { ms: 3600 });
    sse.destroy();
    await t.clear();
    await t.card(outro('الربط ✔', ['رئيسي واحد يحفظ البيانات', 'الفرعي يلكي الرئيسي وحده', 'نفس المخزون والتقارير فوراً', 'الرئيسي لازم يبقى شغّال (UPS)']), 4800);
  }
};

// ---------------------------------------------------------------- 15
V['15-اضافة-مادة-جديدة-بسرعة'] = {
  scene: async (t, page, { login }) => {
    await t.card(intro('15', 'إضافة مادة جديدة بسرعة', 'باركود مو موجود وقت البيع • الصنف • إدخال بضاعة كثيرة ورا بعض'), 4500);
    await login(false);
    await t.hideCard();
    await t.step('باركود مو موجود');
    await t.click('#posCategoriesList [data-cat] >> nth=1', 'الزبون جاب مادة جديدة؟ (هسه احنا فاتحين صنف <b>المشروبات الغازية</b>)', { after: 1200 });
    await t.type('#posSearchInput', '6260000000123', 'امسح الباركود…', { delay: 35 });
    await t.key('Enter', null, { after: 1300 });
    await t.say('المادة مو موجودة بالبرنامج → تطلع نافذة صغيرة والباركود مكتوب بيها', { ms: 3600 });
    await t.type('#qaName', 'شراب توت بري 1 لتر', 'اكتب <b>الاسم</b> واضغط Enter');
    await t.type('#qaPrice', '2500', '<b>السعر</b>');
    await t.type('#qaStock', '24', 'الكمية الموجودة (اختياري)');
    await t.point('#qaCategory', '<b>الصنف</b> انختار وحده = الصنف المفتوح بشاشة البيع، وتكدر تغيّره', { ms: 4000 });
    await t.click('#quickAddForm button[type="submit"]', 'حفظ وإضافة للسلة', { after: 1500 });
    await t.say('انحفظت بالمنتجات ✔ وانضافت للفاتورة ✔ — بدون ما توكف البيع', { ms: 3800 });
    await t.say('الكاشير اللي ما عنده صلاحية المنتجات تطلعله رسالة: <b>بلّغ المدير</b>', { ms: 3600 });
    await t.step('بضاعة كثيرة ورا بعض');
    await goto(t, 'products', 'وصلت بضاعة جديدة؟ من <b>المنتجات</b>');
    await t.click('.cat-manage-item[data-sel-cat]:has-text("المشروبات الغازية") >> nth=0 >> span', 'اضغط <b>الصنف</b> أول', { after: 1200 });
    await t.click('#addProductBtn', '<b>+ إضافة منتج</b>', { after: 1200 });
    await t.point('#prodCategorySelect', 'الصنف جاهز ✔', { ms: 2400 });
    await t.type('#prodBarcodeInput', '6260000000201', 'امسح الباركود — القارئ ينقلك للاسم وحده', { delay: 35 });
    await page.keyboard.press('Enter');
    await t.type('#prodNameInput', 'عصير مانجو 1 لتر', 'الاسم');
    await t.type('#prodPriceInput', '1750', 'السعر');
    await t.type('#prodStockInput', '48', 'الكمية');
    await t.click('#prodSaveNextBtn', '<b>حفظ وإضافة غيره</b>', { after: 1500 });
    await t.say('انحفظ ✔ والنافذة فارغة وجاهزة للمادة اللي بعدها — بنفس الصنف', { ms: 3600 });
    await t.type('#prodBarcodeInput', '6260000000218', 'المادة الثانية…', { delay: 35 });
    await page.keyboard.press('Enter');
    await t.type('#prodNameInput', 'عصير برتقال 1 لتر', null);
    await t.type('#prodPriceInput', '1750', null);
    await t.type('#prodStockInput', '48', null);
    await t.click('#productForm button[data-after="close"]', 'آخر مادة: <b>حفظ</b> وتنسد النافذة', { after: 1500 });
    await t.type('#prodSearchInput', 'عصير', 'وهاي المواد الجديدة بالصنف ✔');
    await sleep(1500);
    await t.clear();
    await t.card(outro('الإدخال السريع ✔', ['باركود جديد يتضاف وقت البيع', 'الصنف ينختار وحده', 'حفظ وإضافة غيره', 'Enter ينقلك للخانة اللي بعدها']), 4500);
  }
};

async function main() {
  const want = process.argv.slice(2);
  const ids = Object.keys(V).filter((k) => !want.length || want.some((w) => k.startsWith(w)));
  for (const id of ids) {
    const v = V[id];
    if (v.file) { await require(v.file)(); continue; }
    await record(id, v);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { V };
