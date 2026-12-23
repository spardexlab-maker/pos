// Builds a realistic demo shop for the tutorial videos (30 days of sales, shifts, expenses, users)
const { execFileSync } = require('child_process');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const KEY = process.env.SPARDEX_PRIVATE_KEY || '';
const base = 'http://127.0.0.1:3990';
let T;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const call = async (p, body, { method = 'POST', tok = T, term = 'مكتب المدير' } = {}) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Terminal-Name': encodeURIComponent(term) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const b = await r.json().catch(() => null);
  if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + JSON.stringify(b));
  return b;
};
(async () => {
  T = (await call('/api/auth/login', { username: 'admin', password: '123456' }, { tok: '' })).token;
  // license (demo key for this machine)
  const st = await (await fetch(base + '/api/license')).json();
  const key = execFileSync('node', [path.join(ROOT, 'scripts', 'license-keygen.js'), 'issue', '--key', KEY, '--mid', st.machine_id, '--name', 'أسواق النخيل', '--terminals', '2'], ).toString().trim().split('\n').find((l) => l.startsWith('SPX1.'));
  await call('/api/license/activate', { key }, { tok: '' });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ store_name: 'أسواق النخيل', store_phone: '0770 123 4567', store_address: 'بغداد - المنصور - شارع 14 رمضان', receipt_footer: 'شكراً لتسوقكم معنا • البضاعة المباعة تُستبدل خلال 3 أيام', currency_symbol: 'د.ع', hide_decimals: 'true', enable_sound: 'true', expiry_alert_days: '30', scale_enabled: 'true', scale_prefix: '20', scale_mode: 'weight', cashier_max_discount: '10' })) fd.append(k, v);
  await fetch(base + '/api/settings/general', { method: 'POST', headers: { Authorization: 'Bearer ' + T }, body: fd });
  for (const s of [['شركة الرافدين للمواد الغذائية', '0780 111 2233', 'بغداد - جميلة'], ['مخازن البصرة للتمور', '0771 444 5566', 'البصرة - العشار'], ['شركة دجلة للمنظفات', '0790 777 8899', 'بغداد - الشورجة']])
    await call('/api/suppliers', { name: s[0], phone: s[1], address: s[2] });
  const users = [['أحمد كريم', 'ahmed', { pos: true }], ['زينب علي', 'zainab', { pos: true }], ['حسين جبار (مشرف)', 'hussein', { pos: true, products: true, expenses: true, reports: true }]];
  const tok = {};
  for (const [n, u, p] of users) { await call('/api/users', { full_name: n, username: u, password: '1234', role: 'كاشير', permissions: p }); tok[u] = (await call('/api/auth/login', { username: u, password: '1234' }, { tok: '' })).token; }
  // products pool
  const all = []; for (let off = 0; off < 3000; off += 500) all.push(...(await call(`/api/products?paged=1&limit=500&offset=${off}`, undefined, { method: 'GET' })).items);
  const normal = all.filter((p) => !p.by_weight && p.price <= 25000);
  const weighed = all.filter((p) => p.by_weight);
  const plan = []; // [dayOffset, terminal, user, saleIds, shiftId]
  for (let d = 29; d >= 1; d--) {
    for (const [term, u] of [['كاشير 1', 'ahmed'], ['كاشير 2', 'zainab']]) {
      await call('/api/shifts/open', { opening_cash: 50000 }, { tok: tok[u], term }).catch(() => {});
      const n = 8 + Math.floor(rnd() * 12) + (d % 7 === 4 ? 10 : 0); // Fridays busier
      const ids = [];
      for (let i = 0; i < n; i++) {
        const items = [];
        const lines = 1 + Math.floor(rnd() * 5);
        for (let l = 0; l < lines; l++) {
          if (rnd() < 0.18 && weighed.length) items.push({ product_id: pick(weighed).id, quantity: pick([0.25, 0.5, 0.75, 1, 1.5, 2]) });
          else items.push({ product_id: pick(normal).id, quantity: 1 + Math.floor(rnd() * 3) });
        }
        const s = await call('/api/sales', { items, payment_method: rnd() < 0.85 ? 'نقد' : 'بطاقة', discount: 0, client_ref: `demo-${d}-${term}-${i}` }, { tok: tok[u], term });
        ids.push(s.sale.id);
        if (rnd() < 0.03) await call(`/api/sales/${s.sale.id}/return`, { items: [{ sale_item_id: s.items[0].id, return_qty: s.items[0].quantity }], reason: 'المادة تالفة' });
      }
      if (rnd() < 0.3) await call('/api/shifts/current/cash-move', { type: 'سحب', amount: 25000, reason: 'تسليم للمدير' }, { tok: tok[u], term });
      const cur = await call('/api/shifts/current', undefined, { method: 'GET', tok: tok[u], term });
      const diff = pick([0, 0, 0, -250, 500, -1000]);
      await call(`/api/shifts/${cur.shift.id}/close`, { counted_cash: cur.summary.expected_cash + diff }, { tok: tok[u], term });
      plan.push([d, term, ids, cur.shift.id]);
    }
  }
  const exp = [['إيجار المحل', 'إيجار', 750000, 28], ['اشتراك المولدة', 'كهرباء ومولدة', 180000, 25], ['رواتب العمال', 'رواتب', 1200000, 2], ['أكياس نايلون', 'مستلزمات', 35000, 20], ['صيانة الثلاجة', 'صيانة', 60000, 12], ['نقل بضاعة', 'نقل', 25000, 9], ['ماء وتنظيف', 'أخرى', 15000, 5], ['أكياس نايلون', 'مستلزمات', 30000, 3], ['فاتورة الإنترنت', 'أخرى', 40000, 1]];
  const day = (o) => { const t = new Date(Date.now() - o * 86400000); return t.toISOString().slice(0, 10); };
  for (const [t, c, a, o] of exp) await call('/api/expenses', { title: t, category: c, amount: a, expense_date: day(o), notes: '' });
  require('fs').writeFileSync(process.argv[2] || path.join(__dirname, 'plan.json'), JSON.stringify(plan));
  console.log('demo ready:', plan.reduce((s, p) => s + p[2].length, 0), 'sales');
})().catch((e) => { console.error(e); process.exit(1); });
