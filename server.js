const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const pkg = require('./package.json');
const license = require('./lib/license');

const {
  DB_PATH,
  BACKUPS_DIR,
  UPLOADS_DIR,
  getDb,
  closeDb,
  initDatabase,
  logActivity,
  getAllSettings
} = require('./db/database');

initDatabase();

const app = express();
const DEFAULT_PORT = Number(process.env.PORT) || 3000;
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Session cache (persisted in the `sessions` table so a server restart does not log out other terminals)
const sessions = new Map();

function getSession(token) {
  if (!token) return null;
  if (sessions.has(token)) return sessions.get(token);
  const row = getDb().prepare('SELECT token, user_id, terminal_name FROM sessions WHERE token = ?').get(token);
  if (!row) return null;
  const sess = { userId: row.user_id, terminal: row.terminal_name, lastTouch: 0 };
  sessions.set(token, sess);
  return sess;
}

function touchSession(token, sess) {
  const now = Date.now();
  if (now - (sess.lastTouch || 0) < 5 * 60 * 1000) return;
  sess.lastTouch = now;
  try { getDb().prepare('UPDATE sessions SET last_seen = ? WHERE token = ?').run(nowLocalString(), token); } catch { /* ignore */ }
}

function deleteSession(token) {
  sessions.delete(token);
  try { getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token); } catch { /* ignore */ }
}

function terminalFromReq(req) {
  const raw = req.headers['x-terminal-name'] || req.query.terminal || '';
  let name = '';
  try { name = decodeURIComponent(String(raw)); } catch { name = String(raw); }
  name = name.trim().slice(0, 40);
  // A plain browser sends no name (or the generic "متصفح"): name it by its address so each browser
  // gets its own shift and shows up separately in the connected-devices list
  if (!name || name === 'متصفح') {
    const ip = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
    name = `متصفح ${ip === '::1' ? '127.0.0.1' : ip}`.trim();
  }
  return name;
}

// ==================== LIVE EVENTS (Server-Sent Events) ====================
// Every connected terminal keeps one SSE stream open. When a sale / return / product change
// happens on ANY terminal, all other terminals are notified instantly (stock, catalog, settings).
const liveClients = new Map();
let liveClientSeq = 0;
let stockSeq = Date.now(); // increases on every stock change so terminals can ignore stale values

function broadcast(type, payload = {}) {
  const data = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const c of liveClients.values()) {
    try { c.res.write(data); } catch { /* ignore */ }
  }
}

setInterval(() => {
  for (const c of liveClients.values()) {
    try { c.res.write(`event: ping\ndata: {"t":${Date.now()}}\n\n`); } catch { /* ignore */ }
  }
}, 15000).unref();

function getLanAddresses() {
  const list = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) list.push({ name, address: a.address });
    }
  }
  return list;
}

// Multer for product/store images
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  }
});
// Only real raster images: an uploaded .html/.svg would be served from this app's own address
// and could run scripts with a logged-in user's token.
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (IMAGE_EXTS.has(ext) && /^image\/(png|jpe?g|gif|webp|bmp|x-ms-bmp)$/i.test(file.mimetype || '')) return cb(null, true);
    const err = new Error('يُسمح فقط بالصور (PNG, JPG, GIF, WEBP)');
    err.status = 400;
    cb(err);
  }
});
const uploadMemory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } }); // CSV catalogs up to ~400k rows

// Basic hardening headers (the app is reachable from the shop's local network)
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
// Uploaded files are only ever served as images (older uploads of other types are refused)
app.use('/uploads', (req, res, next) => {
  if (!IMAGE_EXTS.has(path.extname(req.path).toLowerCase())) return res.status(404).end();
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  next();
}, express.static(UPLOADS_DIR));
app.use(express.static(path.join(__dirname, 'public')));

// Auth middleware
function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim() || String(req.query.token || '');
  const session = getSession(token);
  if (!session) {
    return res.status(401).json({ error: 'غير مصرح، يرجى تسجيل الدخول' });
  }
  const db = getDb();
  const user = db.prepare('SELECT id, full_name, username, role, permissions, last_login FROM users WHERE id = ?').get(session.userId);
  if (!user) {
    deleteSession(token);
    return res.status(401).json({ error: 'المستخدم غير موجود' });
  }
  user.permissions = safeJsonParse(user.permissions, {});
  touchSession(token, session);
  req.user = user;
  req.token = token;
  req.terminal = terminalFromReq(req) || session.terminal || '';
  next();
}

function requirePermission(perm) {
  return (req, res, next) => {
    if (req.user.role === 'مدير' || req.user.permissions[perm]) return next();
    return res.status(403).json({ error: 'ليس لديك صلاحية للوصول إلى هذا القسم' });
  };
}

// Cost prices and profit are only for users who manage products or see reports, not for a cashier
function canSeeCost(user) {
  return user.role === 'مدير' || !!user.permissions.products || !!user.permissions.reports;
}
function hideCost(req, value) {
  if (canSeeCost(req.user) || value == null) return value;
  const strip = (o) => {
    if (!o || typeof o !== 'object') return o;
    const c = { ...o };
    delete c.cost; delete c.unit_cost; delete c.total_cost; delete c.profit;
    if (Array.isArray(c.variants)) c.variants = c.variants.map(strip);
    return c;
  };
  return Array.isArray(value) ? value.map(strip) : strip(value);
}

function safeJsonParse(str, fallback) {
  try { return JSON.parse(str); } catch { return fallback; }
}

function nowLocalString() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function todayLocalDate() {
  return nowLocalString().slice(0, 10);
}

// Notify all terminals after any successful change to the catalog or settings
app.use((req, res, next) => {
  if (req.method === 'GET') return next();
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const url = req.path || '';
    if (url.startsWith('/api/products') || url.startsWith('/api/categories')) broadcast('catalog', { by: req.terminal || '' });
    else if (url.startsWith('/api/settings/general')) broadcast('settings', {});
    else if (/^\/api\/backups\/(\d+\/restore|restore-upload)/.test(url)) broadcast('reload', {});
  });
  next();
});

// ==================== PUBLIC ROUTES ====================
// ==================== LICENSE ====================
function licenseStatus() {
  return license.getStatus(getAllSettings());
}

function clientIp(req) {
  const ip = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
  return ip === '::1' ? '127.0.0.1' : ip;
}

// Devices are counted by network address (a name can be copied, an address on the shop LAN can not)
function terminalLimitError(req) {
  const st = licenseStatus();
  const ip = clientIp(req);
  const active = new Map();
  for (const c of liveClients.values()) if (!active.has(c.ip)) active.set(c.ip, c.terminal);
  if (active.has(ip)) return null;
  if (active.size >= st.terminals) {
    return `الترخيص يسمح بتشغيل ${st.terminals} أجهزة كاشير فقط في نفس الوقت، وهي متصلة حالياً (${[...active.values()].join('، ')}). أغلق أحد الأجهزة أو اطلب ترخيصاً لعدد أكبر من Spardex Lab.`;
  }
  return null;
}

app.get('/api/license', (_req, res) => {
  res.json(licenseStatus());
});

app.post('/api/license/activate', (req, res) => {
  const key = String((req.body && req.body.key) || '').trim();
  const v = license.verifyKey(key);
  if (!v.ok) return res.status(400).json({ error: v.error });
  getDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('license_key', key.replace(/\s+/g, ''));
  logActivity(null, 'النظام', 'LICENSE_ACTIVATED', `Licensed to ${v.payload.name} (${v.payload.terminals} terminals, exp ${v.payload.exp || 'never'})`);
  broadcast('license', {});
  res.json(licenseStatus());
});

app.get('/api/health', (_req, res) => {
  const s = getAllSettings();
  res.json({
    ok: true,
    app: 'spardex-cashier-pro',
    version: pkg.version,
    store_name: s.store_name || '',
    host_name: os.hostname(),
    server_time: nowLocalString()
  });
});

app.get('/api/public/store-info', (_req, res) => {
  const s = getAllSettings();
  res.json({
    store_name: s.store_name || 'متجر SUPER_POS',
    store_logo: s.store_logo || '',
    currency_symbol: s.currency_symbol || 'د.ع',
    hide_decimals: s.hide_decimals === 'true',
    enable_sound: s.enable_sound !== 'false'
  });
});

// ==================== AUTH ROUTES ====================
// Wrong-password throttle: 5 failures for the same user from the same device lock that pair for
// 5 minutes (stops guessing the admin password from another device on the shop network).
const loginFailures = new Map();
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;
function loginKey(req, username) {
  return `${String(req.socket.remoteAddress || '')}|${String(username).trim().toLowerCase()}`;
}

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
  }
  const key = loginKey(req, username);
  const fail = loginFailures.get(key);
  if (fail && fail.until > Date.now()) {
    const mins = Math.ceil((fail.until - Date.now()) / 60000);
    return res.status(429).json({ error: `محاولات دخول خاطئة كثيرة. حاول مرة أخرى بعد ${mins} دقيقة.` });
  }
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
    const f = fail && fail.until > 0 && fail.until <= Date.now() ? { count: 0, until: 0 } : (fail || { count: 0, until: 0 });
    f.count++;
    if (f.count >= LOGIN_MAX_FAILS) {
      f.until = Date.now() + LOGIN_LOCK_MS;
      f.count = 0;
      logActivity(null, 'النظام', 'LOGIN_LOCKED', `Too many failed logins for "${String(username).slice(0, 40)}" from ${String(req.socket.remoteAddress || '')}`);
    }
    loginFailures.set(key, f);
    return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }
  loginFailures.delete(key);

  const limitErr = terminalLimitError(req);
  if (limitErr) return res.status(403).json({ error: limitErr, code: 'TERMINALS' });

  const now = nowLocalString();
  db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now, user.id);
  logActivity(user.id, user.full_name, 'LOGIN', 'User logged in');

  const token = crypto.randomBytes(24).toString('hex');
  const terminal = terminalFromReq(req);
  db.prepare('INSERT INTO sessions (token, user_id, terminal_name, created_at, last_seen) VALUES (?, ?, ?, ?, ?)')
    .run(token, user.id, terminal, now, now);
  sessions.set(token, { userId: user.id, terminal, lastTouch: Date.now() });

  res.json({
    token,
    // Default password still in use: the UI asks the admin to change it (the app is reachable over the LAN)
    weak_password: String(password) === '123456',
    user: {
      id: user.id,
      full_name: user.full_name,
      username: user.username,
      role: user.role,
      permissions: safeJsonParse(user.permissions, {}),
      last_login: now
    }
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  logActivity(req.user.id, req.user.full_name, 'LOGOUT', 'User logged out');
  deleteSession(req.token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Live event stream for real-time sync between terminals
app.get('/api/events', requireAuth, (req, res) => {
  const limitErr = terminalLimitError(req);
  if (limitErr) return res.status(403).json({ error: limitErr, code: 'TERMINALS' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  const id = ++liveClientSeq;
  const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  liveClients.set(id, {
    res,
    terminal: req.terminal || 'جهاز بدون اسم',
    user_name: req.user.full_name,
    ip: ip === '::1' ? '127.0.0.1' : ip,
    since: nowLocalString()
  });
  req.socket.setKeepAlive(true);
  req.socket.setTimeout(0);
  res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ id, server_time: nowLocalString() })}\n\n`);
  broadcast('terminals', { count: liveClients.size });
  req.on('close', () => {
    liveClients.delete(id);
    broadcast('terminals', { count: liveClients.size });
  });
});

app.get('/api/network/status', requireAuth, (_req, res) => {
  const terminals = [...liveClients.entries()].map(([id, c]) => ({
    id, terminal: c.terminal, user_name: c.user_name, ip: c.ip, since: c.since
  }));
  res.json({
    host_name: os.hostname(),
    addresses: getLanAddresses(),
    port: currentPort,
    version: pkg.version,
    terminals
  });
});

// ==================== ALERTS (LOW STOCK + EXPIRY) ====================
app.get('/api/alerts', requireAuth, (_req, res) => {
  const db = getDb();
  const s = getAllSettings();
  const alertDays = Number(s.expiry_alert_days) || 30;
  const today = todayLocalDate();
  const futureDateObj = new Date();
  futureDateObj.setDate(futureDateObj.getDate() + alertDays);
  const pad = (n) => String(n).padStart(2, '0');
  const futureDate = `${futureDateObj.getFullYear()}-${pad(futureDateObj.getMonth() + 1)}-${pad(futureDateObj.getDate())}`;

  const lowStock = db.prepare(`
    SELECT id, barcode, name, stock, min_stock
    FROM products
    WHERE min_stock > 0 AND stock <= min_stock
    ORDER BY stock ASC
    LIMIT 50
  `).all();

  const expired = db.prepare(`
    SELECT id, barcode, name, expiry_date, stock
    FROM products
    WHERE expiry_date IS NOT NULL AND expiry_date != '' AND date(expiry_date) < date(?)
    ORDER BY date(expiry_date) ASC
    LIMIT 50
  `).all(today);

  const expiringSoon = db.prepare(`
    SELECT id, barcode, name, expiry_date, stock
    FROM products
    WHERE expiry_date IS NOT NULL AND expiry_date != ''
      AND date(expiry_date) >= date(?) AND date(expiry_date) <= date(?)
    ORDER BY date(expiry_date) ASC
    LIMIT 50
  `).all(today, futureDate);

  res.json({
    low_stock: lowStock,
    expired,
    expiring_soon: expiringSoon,
    total_count: lowStock.length + expired.length + expiringSoon.length
  });
});

// ==================== CATEGORIES ====================
app.get('/api/categories', requireAuth, (_req, res) => {
  const db = getDb();
  res.json(db.prepare('SELECT * FROM categories ORDER BY id ASC').all());
});

app.post('/api/categories', requireAuth, requirePermission('products'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الفئة مطلوب' });
  const db = getDb();
  try {
    const info = db.prepare('INSERT INTO categories (name) VALUES (?)').run(name);
    logActivity(req.user.id, req.user.full_name, 'ADD_CATEGORY', `Added category: ${name}`);
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
  } catch {
    res.status(400).json({ error: 'هذه الفئة موجودة بالفعل' });
  }
});

app.put('/api/categories/:id', requireAuth, requirePermission('products'), (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الفئة مطلوب' });
  const db = getDb();
  try {
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, req.params.id);
    logActivity(req.user.id, req.user.full_name, 'EDIT_CATEGORY', `Updated category #${req.params.id} to ${name}`);
    res.json({ id: Number(req.params.id), name });
  } catch {
    res.status(400).json({ error: 'اسم الفئة مستخدم بالفعل' });
  }
});

app.delete('/api/categories/:id', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  const cat = db.prepare('SELECT name FROM categories WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  if (cat) logActivity(req.user.id, req.user.full_name, 'DELETE_CATEGORY', `Deleted category: ${cat.name}`);
  res.json({ ok: true });
});

// ==================== SUPPLIERS ====================
app.get('/api/suppliers', requireAuth, (_req, res) => {
  const db = getDb();
  res.json(db.prepare('SELECT * FROM suppliers ORDER BY id DESC').all());
});

app.post('/api/suppliers', requireAuth, requirePermission('products'), (req, res) => {
  const { name, phone, address, notes } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'اسم المورد مطلوب' });
  const db = getDb();
  const info = db.prepare('INSERT INTO suppliers (name, phone, address, notes) VALUES (?, ?, ?, ?)').run(
    String(name).trim(),
    String(phone || '').trim(),
    String(address || '').trim(),
    String(notes || '').trim()
  );
  logActivity(req.user.id, req.user.full_name, 'ADD_SUPPLIER', `Added supplier: ${name}`);
  res.status(201).json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/suppliers/:id', requireAuth, requirePermission('products'), (req, res) => {
  const { name, phone, address, notes } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'اسم المورد مطلوب' });
  const db = getDb();
  db.prepare('UPDATE suppliers SET name = ?, phone = ?, address = ?, notes = ? WHERE id = ?').run(
    String(name).trim(), String(phone || '').trim(), String(address || '').trim(), String(notes || '').trim(), req.params.id
  );
  res.json(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id));
});

app.delete('/api/suppliers/:id', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== PRODUCTS ====================
app.get('/api/products/template-csv', requireAuth, (_req, res) => {
  const lines = [
    'barcode,name,category,price,cost,stock,min_stock,expiry_date,unit',
    '100001,بيبسي 330مل,مشروبات,1000,750,50,10,2027-06-30,',
    '100002,برجر دجاج,وجبات,5000,3000,30,5,,',
    '101,برتقال (بالكيلو),خضار وفواكه,2000,1500,40.5,5,,كغم'
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="products_template.csv"');
  res.send('\uFEFF' + lines.join('\n'));
});

function parseCsvLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if ((ch === ',' || ch === ';') && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

app.post('/api/products/import-csv', requireAuth, requirePermission('products'), uploadMemory.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'يرجى اختيار ملف CSV' });
  const raw = req.file.buffer.toString('utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return res.status(400).json({ error: 'الملف فارغ أو لا يحتوي على بيانات' });

  const db = getDb();
  let imported = 0;
  let updated = 0;
  const errors = [];

  const getCat = db.prepare('SELECT id FROM categories WHERE name = ?');
  const insCat = db.prepare('INSERT INTO categories (name) VALUES (?)');
  const getProd = db.prepare('SELECT * FROM products WHERE barcode = ?');
  const insProd = db.prepare(`
    INSERT INTO products (barcode, name, category_id, price, cost, stock, min_stock, expiry_date, by_weight)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updProd = db.prepare(`
    UPDATE products SET name = ?, category_id = ?, price = ?, cost = ?, stock = ?, min_stock = ?, expiry_date = ?, by_weight = ?
    WHERE id = ?
  `);
  const insMove = db.prepare(`
    INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name)
    VALUES (?, 'Import', ?, ?, 'استيراد CSV', ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const barcode = cols[0] || '';
      const name = cols[1] || '';
      const categoryName = cols[2] || '';
      const price = Number(cols[3]) || 0;
      const cost = Number(cols[4]) || 0;
      const stock = Number(cols[5]) || 0;
      const minStock = cols[6] !== undefined && cols[6] !== '' ? Number(cols[6]) : 5;
      const expiryDate = cols[7] || '';
      // optional 9th column "unit": كغم / kg = sold by weight (older 8-column files keep the current value)
      const unitCol = cols[8] !== undefined ? String(cols[8]).trim().toLowerCase() : null;
      const byWeightCol = unitCol === null ? null : (['كغم', 'كيلو', 'kg', 'كغ'].includes(unitCol) ? 1 : 0);

      if (!barcode || !name) {
        errors.push(`سطر ${i + 1}: الباركود أو الاسم مفقود`);
        continue;
      }

      let catId = null;
      if (categoryName) {
        const foundCat = getCat.get(categoryName);
        if (foundCat) catId = foundCat.id;
        else catId = insCat.run(categoryName).lastInsertRowid;
      }

      const existing = getProd.get(barcode);
      if (existing) {
        updProd.run(name, catId ?? existing.category_id, price, cost, stock, minStock, expiryDate, byWeightCol ?? Number(existing.by_weight || 0), existing.id);
        updated++;
      } else {
        const info = insProd.run(barcode, name, catId, price, cost, stock, minStock, expiryDate, byWeightCol ?? 0);
        if (stock !== 0) {
          insMove.run(info.lastInsertRowid, stock, stock, req.user.id, req.user.full_name);
        }
        imported++;
      }
    }
    db.exec('COMMIT');
    logActivity(req.user.id, req.user.full_name, 'IMPORT_CSV', `Imported ${imported}, updated ${updated} products`);
    res.json({ imported, updated, errors });
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: `فشل الاستيراد: ${err.message}` });
  }
});

// Variants for a set of product ids only (a full catalog can hold 100k+ products)
// Money is rounded to whole units when the store hides decimals (IQD), else to 2 decimals.
// Needed for weighed items: 0.125 kg × 1,250 = 156.25 must be charged (and paid) as 156.
function roundMoney(x, settings) {
  const hide = String((settings || getAllSettings()).hide_decimals) !== 'false';
  return hide ? Math.round(x) : Math.round(x * 100) / 100;
}
// 4 decimals: "1000 dinars of nuts at 15,750/kg" = 0.0635 kg charges exactly 1000
const roundQty = (q) => Math.round(q * 10000) / 10000;

// Price of a pack variant. 0 = automatic: a half unit ("نص طبقة") costs half of its full unit's price
// when that one has a price; otherwise piece price × pieces.
function packVariantPrice(db, prod, v, moneySettings) {
  if (Number(v.price) > 0) return Number(v.price);
  const pack = Number(v.pack_qty) || 0;
  if (/^نص /.test(String(v.name || ''))) {
    const main = db.prepare("SELECT * FROM product_variants WHERE product_id = ? AND pack_qty > 0 AND id <> ? AND name NOT LIKE 'نص %' ORDER BY id ASC LIMIT 1").get(prod.id, v.id);
    if (main && Number(main.price) > 0 && Number(main.pack_qty) > 0) return roundMoney(Number(main.price) * pack / Number(main.pack_qty), moneySettings);
  }
  return roundMoney(Number(prod.price) * pack, moneySettings);
}

// v2.11: the product form's "big unit" (carton / tray): the first pack variant of the product.
// Body fields pack_name, pack_qty, pack_price, pack_barcode; sent empty → that unit is removed.
// Returns an error text, or ''.
function savePrimaryPack(db, productId, body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, 'pack_qty')) return '';
  const name = String(body.pack_name || '').trim();
  const qty = roundQty(Number(body.pack_qty) || 0);
  const price = Number(body.pack_price) || 0;
  const code = String(body.pack_barcode || '').trim();
  const cur = db.prepare('SELECT * FROM product_variants WHERE product_id = ? AND pack_qty > 0 ORDER BY id ASC LIMIT 1').get(productId);
  const half = db.prepare("SELECT * FROM product_variants WHERE product_id = ? AND pack_qty > 0 AND id <> ? AND name LIKE 'نص %' ORDER BY id ASC LIMIT 1").get(productId, cur ? cur.id : 0);
  if (!(qty > 1)) {
    if (cur) db.prepare('DELETE FROM product_variants WHERE id = ?').run(cur.id);
    if (half) db.prepare('DELETE FROM product_variants WHERE id = ?').run(half.id);
    return '';
  }
  if (code) {
    const clash = db.prepare('SELECT 1 FROM products WHERE barcode = ?').get(code) ||
      db.prepare('SELECT 1 FROM product_variants WHERE barcode = ? AND id <> ?').get(code, cur ? cur.id : 0);
    if (clash) return 'باركود الكرتونة مستخدم لمنتج آخر';
  }
  if (cur) db.prepare('UPDATE product_variants SET name = ?, pack_qty = ?, price = ?, barcode = ?, stock = 0 WHERE id = ?').run(name || 'كرتونة', qty, price, code, cur.id);
  else db.prepare('INSERT INTO product_variants (product_id, name, barcode, price, stock, pack_qty) VALUES (?, ?, ?, ?, 0, ?)').run(productId, name || 'كرتونة', code, price, qty);
  // optional half unit (half a tray of eggs = 15)
  const wantHalf = String(body.pack_half) === '1' || String(body.pack_half) === 'true';
  const halfQty = roundQty(qty / 2);
  if (wantHalf && halfQty >= 1) {
    const halfName = `نص ${name || 'كرتونة'}`;
    const halfPrice = Number(body.pack_half_price) || 0;
    if (half) db.prepare('UPDATE product_variants SET name = ?, pack_qty = ?, price = ?, stock = 0 WHERE id = ?').run(halfName, halfQty, halfPrice, half.id);
    else db.prepare("INSERT INTO product_variants (product_id, name, barcode, price, stock, pack_qty) VALUES (?, ?, '', ?, 0, ?)").run(productId, halfName, halfPrice, halfQty);
  } else if (half) {
    db.prepare('DELETE FROM product_variants WHERE id = ?').run(half.id);
  }
  return '';
}

// Label-scale barcode: <prefix 2><item code 5><weight in grams | price 5><check 1>
function parseScaleBarcode(code, settings) {
  if (String(settings.scale_enabled) === 'false') return null;
  const prefix = String(settings.scale_prefix || '20').trim();
  if (!/^\d{13}$/.test(code) || !prefix || !code.startsWith(prefix)) return null;
  const item = code.slice(prefix.length, 7);
  const value = Number(code.slice(7, 12));
  if (!item || !value) return null;
  return { item, value, mode: settings.scale_mode === 'price' ? 'price' : 'weight' };
}

function attachVariants(db, products) {
  if (products.length === 0) return products;
  const ids = products.map((p) => p.id);
  const map = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT * FROM product_variants WHERE product_id IN (${chunk.map(() => '?').join(',')}) ORDER BY id ASC`).all(...chunk);
    for (const v of rows) {
      if (!map.has(v.product_id)) map.set(v.product_id, []);
      map.get(v.product_id).push(v);
    }
  }
  for (const p of products) p.variants = map.get(p.id) || [];
  return products;
}

// Exact barcode lookup (product or variant) used by the scanner on the POS screen
app.get('/api/products/lookup', requireAuth, (req, res) => {
  const code = String(req.query.barcode || '').trim();
  if (!code) return res.status(400).json({ error: 'الباركود مطلوب' });
  const db = getDb();
  let product = db.prepare('SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.barcode = ?').get(code);
  let variant = null;
  if (!product) {
    variant = db.prepare('SELECT * FROM product_variants WHERE barcode = ? AND barcode <> \'\' LIMIT 1').get(code) || null;
    if (variant) product = db.prepare('SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.id = ?').get(variant.product_id);
  }
  let quantity = null;
  if (!product) {
    // printed by a label scale: find the product by its scale item code (stored as its barcode)
    const sc = parseScaleBarcode(code, getAllSettings());
    if (sc) {
      const plain = String(Number(sc.item));
      product = db.prepare('SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.barcode IN (?, ?) ORDER BY p.by_weight DESC LIMIT 1').get(sc.item, plain);
      if (product) {
        if (sc.mode === 'weight') quantity = roundQty(sc.value / 1000);
        else quantity = Number(product.price) > 0 ? roundQty(sc.value / Number(product.price)) : null;
        if (!quantity) product = null;
      }
    }
  }
  if (!product) return res.status(404).json({ error: `الباركود ${code} غير موجود في المنتجات` });
  attachVariants(db, [product]);
  res.json({ product: hideCost(req, product), variant: hideCost(req, variant), quantity });
});

app.get('/api/products', requireAuth, (req, res) => {
  const db = getDb();
  const { category_id, search } = req.query;
  if (req.query.paged) {
    // Server-side paging + search: the POS and products screens fetch one page at a time
    const where = ['1=1'];
    const params = [];
    if (category_id && category_id !== 'all') { where.push('p.category_id = ?'); params.push(Number(category_id)); }
    const q = String(search || '').trim();
    if (q) {
      const like = `%${q}%`;
      where.push(`(p.name LIKE ? OR p.barcode LIKE ? OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.barcode LIKE ?))`);
      params.push(like, like, like);
    }
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 60));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM products p WHERE ${whereSql}`).get(...params).n;
    // Exact barcode / name-prefix matches first, then catalog order
    const order = q ? 'CASE WHEN p.barcode = ? THEN 0 WHEN p.name LIKE ? THEN 1 ELSE 2 END, p.id ASC' : 'p.id ASC';
    const orderParams = q ? [q, `${q}%`] : [];
    const items = db.prepare(`
      SELECT p.*, c.name AS category_name, s.name AS supplier_name
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE ${whereSql}
      ORDER BY ${order}
      LIMIT ? OFFSET ?
    `).all(...params, ...orderParams, limit, offset);
    attachVariants(db, items);
    return res.json({ items: hideCost(req, items), total, offset, limit });
  }
  let sql = `
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE 1=1
  `;
  const params = [];
  if (category_id && category_id !== 'all') {
    sql += ' AND p.category_id = ?';
    params.push(Number(category_id));
  }
  if (search && String(search).trim()) {
    sql += ' AND (p.name LIKE ? OR p.barcode LIKE ?)';
    const q = `%${String(search).trim()}%`;
    params.push(q, q);
  }
  sql += ' ORDER BY p.id ASC';
  const products = db.prepare(sql).all(...params);

  const variants = db.prepare('SELECT * FROM product_variants ORDER BY id ASC').all();
  const variantMap = new Map();
  for (const v of variants) {
    if (!variantMap.has(v.product_id)) variantMap.set(v.product_id, []);
    variantMap.get(v.product_id).push(v);
  }
  for (const p of products) {
    p.variants = variantMap.get(p.id) || [];
  }
  res.json(hideCost(req, products));
});

app.post('/api/products', requireAuth, requirePermission('products'), upload.single('image'), (req, res) => {
  const db = getDb();
  const { barcode, name, category_id, supplier_id, price, cost, stock, min_stock, expiry_date, by_weight } = req.body || {};
  if (!barcode || !name) {
    return res.status(400).json({ error: 'الباركود واسم المنتج مطلوبان' });
  }
  const imagePath = req.file ? `/uploads/${req.file.filename}` : '';
  const numPrice = Number(price) || 0;
  const numCost = Number(cost) || 0;
  const numStock = Number(stock) || 0;
  const numMinStock = min_stock !== undefined && min_stock !== '' ? Number(min_stock) : 5;

  try {
    const info = db.prepare(`
      INSERT INTO products (barcode, name, category_id, supplier_id, price, cost, stock, min_stock, expiry_date, image, by_weight)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(barcode).trim(),
      String(name).trim(),
      category_id ? Number(category_id) : null,
      supplier_id ? Number(supplier_id) : null,
      numPrice, numCost, numStock, numMinStock,
      String(expiry_date || '').trim(),
      imagePath,
      String(by_weight) === 'true' || String(by_weight) === '1' ? 1 : 0
    );
    const productId = info.lastInsertRowid;
    const packErr = savePrimaryPack(db, productId, req.body);
    if (packErr) {
      db.prepare('DELETE FROM products WHERE id = ?').run(productId);
      return res.status(400).json({ error: packErr });
    }

    if (numStock !== 0) {
      db.prepare(`
        INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name)
        VALUES (?, 'Initial', ?, ?, 'Initial Stock', ?, ?)
      `).run(productId, numStock, numStock, req.user.id, req.user.full_name);
    }

    logActivity(req.user.id, req.user.full_name, 'ADD_PRODUCT', `Added ${name}`);
    res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(productId));
  } catch {
    res.status(400).json({ error: 'الباركود مستخدم لمنتج آخر بالفعل' });
  }
});

app.put('/api/products/:id', requireAuth, requirePermission('products'), upload.single('image'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'المنتج غير موجود' });

  const { barcode, name, category_id, supplier_id, price, cost, stock, min_stock, expiry_date, by_weight } = req.body || {};
  const imagePath = req.file ? `/uploads/${req.file.filename}` : existing.image;
  const byWeight = by_weight === undefined ? Number(existing.by_weight || 0) : (String(by_weight) === 'true' || String(by_weight) === '1' ? 1 : 0);
  const newStock = stock !== undefined && stock !== '' ? Number(stock) : existing.stock;

  try {
    db.prepare(`
      UPDATE products
      SET barcode = ?, name = ?, category_id = ?, supplier_id = ?, price = ?, cost = ?, stock = ?, min_stock = ?, expiry_date = ?, image = ?, by_weight = ?
      WHERE id = ?
    `).run(
      String(barcode || existing.barcode).trim(),
      String(name || existing.name).trim(),
      category_id ? Number(category_id) : null,
      supplier_id ? Number(supplier_id) : null,
      Number(price ?? existing.price),
      Number(cost ?? existing.cost),
      newStock,
      Number(min_stock ?? existing.min_stock),
      expiry_date !== undefined ? String(expiry_date).trim() : (existing.expiry_date || ''),
      imagePath,
      byWeight,
      existing.id
    );
    const packErr = savePrimaryPack(db, existing.id, req.body);
    if (packErr) return res.status(400).json({ error: packErr });

    if (newStock !== existing.stock) {
      const diff = newStock - existing.stock;
      db.prepare(`
        INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name)
        VALUES (?, 'تسوية', ?, ?, 'تعديل بيانات المنتج', ?, ?)
      `).run(existing.id, diff, newStock, req.user.id, req.user.full_name);
    }

    logActivity(req.user.id, req.user.full_name, 'EDIT_PRODUCT', `Updated ${name || existing.name}`);
    res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id));
  } catch {
    res.status(400).json({ error: 'الباركود مستخدم لمنتج آخر بالفعل' });
  }
});

app.delete('/api/products/:id', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT name FROM products WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  if (existing) logActivity(req.user.id, req.user.full_name, 'DELETE_PRODUCT', `Deleted ${existing.name}`);
  res.json({ ok: true });
});

app.post('/api/products/:id/adjust-stock', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'المنتج غير موجود' });

  const { type, quantity, reason } = req.body || {};
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty === 0) return res.status(400).json({ error: 'يرجى إدخال كمية صحيحة' });

  let delta = qty;
  let typeLabel = 'تسوية';
  if (type === 'purchase') { delta = Math.abs(qty); typeLabel = 'شراء'; }
  else if (type === 'return') { delta = Math.abs(qty); typeLabel = 'مرتجع'; }
  else if (type === 'damaged') { delta = -Math.abs(qty); typeLabel = 'تالف'; }
  else if (type === 'lost') { delta = -Math.abs(qty); typeLabel = 'فقدان'; }

  const newStock = Math.max(0, Number(product.stock) + delta);
  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(newStock, product.id);
  db.prepare(`
    INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(product.id, typeLabel, delta, newStock, String(reason || '').trim() || typeLabel, req.user.id, req.user.full_name);

  logActivity(req.user.id, req.user.full_name, 'STOCK_ADJUST', `${product.name} (${delta > 0 ? '+' : ''}${delta})`);
  res.json({ stock: newStock });
});

app.get('/api/products/:id/details', requireAuth, (req, res) => {
  const db = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) return res.status(404).json({ error: 'المنتج غير موجود' });
  const variants = db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC').all(product.id);
  const movements = db.prepare('SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT 100').all(product.id);
  res.json({ product: hideCost(req, product), variants: hideCost(req, variants), movements });
});

app.post('/api/products/:id/variants', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  const { name, barcode, price, stock, pack_qty } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'وصف المتغير مطلوب' });
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(Number(req.params.id) || 0)) return res.status(404).json({ error: 'المنتج غير موجود' });
  const pack = Math.max(0, roundQty(Number(pack_qty) || 0));
  const code = String(barcode || '').trim();
  if (code && (db.prepare('SELECT 1 FROM products WHERE barcode = ?').get(code) || db.prepare('SELECT 1 FROM product_variants WHERE barcode = ?').get(code))) {
    return res.status(400).json({ error: 'الباركود مستخدم لمنتج آخر بالفعل' });
  }
  const info = db.prepare(`
    INSERT INTO product_variants (product_id, name, barcode, price, stock, pack_qty)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(Number(req.params.id), String(name).trim(), code, Number(price) || 0, pack > 0 ? 0 : (Number(stock) || 0), pack);
  res.status(201).json(db.prepare('SELECT * FROM product_variants WHERE id = ?').get(info.lastInsertRowid));
});

app.delete('/api/products/:id/variants/:variantId', requireAuth, requirePermission('products'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM product_variants WHERE id = ? AND product_id = ?').run(req.params.variantId, req.params.id);
  res.json({ ok: true });
});

// ==================== SALES & RETURNS ====================
app.post('/api/sales', requireAuth, requirePermission('pos'), (req, res) => {
  const db = getDb();
  const { items, discount, payment_method, customer_name, paid_amount, client_ref } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'السلة فارغة' });
  }
  const lic = licenseStatus();
  if (lic.state === 'expired') {
    return res.status(403).json({
      error: 'انتهت الفترة التجريبية / صلاحية الترخيص. يرجى تفعيل البرنامج للمتابعة بالبيع (الإعدادات ← الترخيص).',
      code: 'LICENSE'
    });
  }
  const devErr = terminalLimitError(req);
  if (devErr) return res.status(403).json({ error: devErr, code: 'TERMINALS' });
  const clientRef = client_ref ? String(client_ref).slice(0, 64) : null;

  // Idempotency: if this exact checkout was already saved (e.g. network dropped before the
  // response reached the terminal and the cashier pressed F9 again) return the same invoice.
  if (clientRef) {
    const dup = db.prepare('SELECT * FROM sales WHERE client_ref = ?').get(clientRef);
    if (dup) {
      const dupItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(dup.id);
      return res.status(200).json({ sale: hideCost(req, dup), items: hideCost(req, dupItems), settings: getAllSettings(), stock_updates: [], duplicate: true });
    }
  }

  let subtotal = 0;
  let totalCost = 0;
  const preparedItems = [];
  const moneySettings = getAllSettings();

  const MAX_LINE_QTY = 100000;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const qty = roundQty(Number(item.quantity) || 0);
    if (qty <= 0) continue;
    // e.g. a barcode scanned into the quantity box by mistake
    if (qty > MAX_LINE_QTY) return res.status(400).json({ error: `كمية غير منطقية (${qty}). تأكد من الكمية قبل البيع.` });
    const prod = db.prepare(`
      SELECT p.*, c.name AS category_name
      FROM products p LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.id = ?
    `).get(Number(item.product_id) || 0);
    if (!prod) continue;

    let unitPrice = Number(prod.price);
    let unitCost = Number(prod.cost);
    let displayName = prod.name;
    let barcode = prod.barcode;
    let variantId = null;
    let packQty = 1; // pieces of the product taken from stock per unit sold

    if (item.variant_id) {
      const v = db.prepare('SELECT * FROM product_variants WHERE id = ? AND product_id = ?').get(Number(item.variant_id) || 0, prod.id);
      if (v) {
        variantId = v.id;
        const pack = Number(v.pack_qty) || 0;
        if (pack > 0) {
          packQty = pack;
          unitPrice = packVariantPrice(db, prod, v, moneySettings);
          unitCost = Math.round(unitCost * pack * 100) / 100;
          displayName = `${prod.name} - ${v.name} (${pack} قطعة)`;
        } else {
          unitPrice = Number(v.price) || unitPrice;
          displayName = `${prod.name} (${v.name})`;
        }
        barcode = v.barcode || barcode;
      }
    }
    if (qty * packQty > MAX_LINE_QTY) return res.status(400).json({ error: `كمية غير منطقية (${qty}). تأكد من الكمية قبل البيع.` });

    const lineTotal = roundMoney(unitPrice * qty, moneySettings);
    subtotal += lineTotal;
    totalCost += Math.round(unitCost * qty * 100) / 100;

    preparedItems.push({
      product_id: prod.id,
      variant_id: variantId,
      product_name: displayName,
      barcode,
      category_id: prod.category_id,
      category_name: prod.category_name || 'غير مصنف',
      quantity: qty,
      pack_qty: packQty,
      unit: Number(prod.by_weight) && !variantId ? 'كغم' : '',
      unit_price: unitPrice,
      unit_cost: unitCost,
      line_total: lineTotal
    });
  }

  if (preparedItems.length === 0) {
    return res.status(400).json({ error: 'لا توجد أصناف صالحة في السلة' });
  }

  const numDiscount = Math.max(0, Math.min(subtotal, Number(discount) || 0));
  const maxPct = Math.max(0, Math.min(100, Number(moneySettings.cashier_max_discount ?? 100)));
  if (req.user.role !== 'مدير' && maxPct < 100 && subtotal > 0 && numDiscount > subtotal * maxPct / 100 + 0.0001) {
    return res.status(400).json({ error: `الخصم أكبر من المسموح للكاشير (${maxPct}% من الفاتورة = ${roundMoney(subtotal * maxPct / 100, moneySettings)}). اطلب من المدير.` });
  }
  const netTotal = Math.max(0, subtotal - numDiscount);
  const profit = netTotal - totalCost;
  const payMethod = payment_method === 'بطاقة' ? 'بطاقة' : 'نقد';
  const numPaid = payMethod === 'نقد' && Number(paid_amount) > 0 ? Number(paid_amount) : netTotal;
  if (payMethod === 'نقد' && Number(paid_amount) > 0 && numPaid + 0.0001 < netTotal) {
    return res.status(400).json({ error: `المبلغ المدفوع (${numPaid}) أقل من صافي الفاتورة (${netTotal})` });
  }
  const changeAmount = payMethod === 'نقد' ? Math.max(0, numPaid - netTotal) : 0;
  const custName = String(customer_name || 'عميل نقدي').trim() || 'عميل نقدي';
  const createdAt = nowLocalString();
  const stockUpdates = [];
  let invoiceNumber = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const lastInv = db.prepare('SELECT MAX(invoice_number) AS max_num FROM sales').get();
    invoiceNumber = (lastInv?.max_num || 0) + 1;
    const shift = getOrOpenShift(req);
    const saleInfo = db.prepare(`
      INSERT INTO sales (invoice_number, subtotal, discount, net_total, total_cost, profit, paid_amount, change_amount, status, payment_method, customer_name, user_id, user_name, created_at, terminal_name, client_ref, shift_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'مكتمل', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(invoiceNumber, subtotal, numDiscount, netTotal, totalCost, profit, numPaid, changeAmount, payMethod, custName, req.user.id, req.user.full_name, createdAt, req.terminal || '', clientRef, shift.id);

    const saleId = saleInfo.lastInsertRowid;
    const insertItem = db.prepare(`
      INSERT INTO sale_items (sale_id, product_id, variant_id, product_name, barcode, category_id, category_name, quantity, unit, returned_qty, unit_price, unit_cost, line_total, pack_qty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `);
    const isPack = db.prepare('SELECT pack_qty FROM product_variants WHERE id = ?');
    const updateProdStock = db.prepare('UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?');
    const updateVarStock = db.prepare('UPDATE product_variants SET stock = MAX(0, stock - ?) WHERE id = ?');
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name, created_at)
      VALUES (?, 'Sale', ?, ?, ?, ?, ?, ?)
    `);

    for (const it of preparedItems) {
      insertItem.run(
        saleId, it.product_id, it.variant_id, it.product_name, it.barcode,
        it.category_id, it.category_name, it.quantity, it.unit, it.unit_price, it.unit_cost, it.line_total, it.pack_qty
      );
      const pieces = roundQty(it.quantity * it.pack_qty);
      const packVariant = it.variant_id && Number((isPack.get(it.variant_id) || {}).pack_qty) > 0;
      if (it.variant_id && !packVariant) updateVarStock.run(it.quantity, it.variant_id);
      updateProdStock.run(pieces, it.product_id);
      const updated = db.prepare('SELECT stock FROM products WHERE id = ?').get(it.product_id);
      insertMove.run(
        it.product_id, -pieces, updated ? updated.stock : 0,
        `فاتورة #${invoiceNumber}`, req.user.id, req.user.full_name, createdAt
      );
      const upd = { seq: ++stockSeq, product_id: it.product_id, stock: updated ? updated.stock : 0 };
      if (it.variant_id && !packVariant) {
        const v = db.prepare('SELECT stock FROM product_variants WHERE id = ?').get(it.variant_id);
        upd.variant_id = it.variant_id;
        upd.variant_stock = v ? v.stock : 0;
      }
      stockUpdates.push(upd);
    }

    db.exec('COMMIT');
    broadcast('stock', { updates: stockUpdates, by: req.terminal || '', invoice_number: invoiceNumber });

    logActivity(req.user.id, req.user.full_name, 'SALE', `Sale #${invoiceNumber} - Net: ${netTotal}`);

    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId);
    const saleItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
    const settings = getAllSettings();
    res.status(201).json({ sale: hideCost(req, sale), items: hideCost(req, saleItems), settings, stock_updates: stockUpdates });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    console.error('Sale error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء حفظ الفاتورة' });
  }
});

app.get('/api/sales/:id', requireAuth, (req, res) => {
  const db = getDb();
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
  const items = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id);
  const returns = db.prepare('SELECT * FROM sales_returns WHERE sale_id = ? ORDER BY id DESC').all(sale.id);
  const settings = getAllSettings();
  res.json({ sale: hideCost(req, sale), items: hideCost(req, items), returns, settings });
});

app.post('/api/sales/:id/return', requireAuth, requirePermission('reports'), (req, res) => {
  const db = getDb();
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });

  const { items, reason } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'يرجى تحديد صنف واحد على الأقل للإرجاع' });
  }

  let totalRefund = 0;
  let totalReturnedCost = 0;
  const createdAt = nowLocalString();
  const stockUpdates = [];
  // The invoice discount is shared over its lines: a customer who paid 8,000 for 10,000 of goods
  // gets 8,000 back, not 10,000 (otherwise the drawer ends up short).
  const saleSubtotal = Number(sale.subtotal) || 0;
  const paidRatio = saleSubtotal > 0 ? Math.max(0, Math.min(1, (saleSubtotal - Number(sale.discount || 0)) / saleSubtotal)) : 1;

  let returnedLines = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const reqItem of items) {
      if (!reqItem || typeof reqItem !== 'object') continue;
      const retQty = roundQty(Number(reqItem.return_qty) || 0);
      if (retQty <= 0) continue;

      const si = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(Number(reqItem.sale_item_id) || 0, sale.id);
      if (!si) continue;

      const remaining = roundQty(Number(si.quantity) - Number(si.returned_qty || 0));
      const actualRet = Math.min(retQty, remaining);
      if (actualRet <= 0) continue;

      // returning everything left of a line refunds exactly what was charged for it
      const grossPart = actualRet === remaining
        ? Math.max(0, Number(si.line_total) - Number(si.returned_qty || 0) * Number(si.unit_price))
        : actualRet * Number(si.unit_price);
      const refundPart = roundMoney(grossPart * paidRatio);
      returnedLines++;
      const costPart = actualRet * Number(si.unit_cost || 0);
      totalRefund += refundPart;
      totalReturnedCost += costPart;

      db.prepare('UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?').run(actualRet, si.id);

      if (si.product_id) {
        // a carton line puts its pieces back (2 cartons of 20 = 40 pieces)
        const linePack = Number(si.pack_qty) > 0 ? Number(si.pack_qty) : 1;
        const backPieces = roundQty(actualRet * linePack);
        const packLine = linePack !== 1 || (si.variant_id && Number((db.prepare('SELECT pack_qty FROM product_variants WHERE id = ?').get(si.variant_id) || {}).pack_qty) > 0);
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(backPieces, si.product_id);
        if (si.variant_id && !packLine) {
          db.prepare('UPDATE product_variants SET stock = stock + ? WHERE id = ?').run(actualRet, si.variant_id);
        }
        const updated = db.prepare('SELECT stock FROM products WHERE id = ?').get(si.product_id);
        const upd = { seq: ++stockSeq, product_id: si.product_id, stock: updated ? updated.stock : 0 };
        if (si.variant_id && !packLine) {
          const v = db.prepare('SELECT stock FROM product_variants WHERE id = ?').get(si.variant_id);
          upd.variant_id = si.variant_id;
          upd.variant_stock = v ? v.stock : 0;
        }
        stockUpdates.push(upd);
        db.prepare(`
          INSERT INTO stock_movements (product_id, type, quantity, balance_after, reason, user_id, user_name, created_at)
          VALUES (?, 'مرتجع مبيعات', ?, ?, ?, ?, ?, ?)
        `).run(
          si.product_id, backPieces, updated ? updated.stock : 0,
          `مرتجع فاتورة #${sale.invoice_number}${reason ? ' - ' + reason : ''}`,
          req.user.id, req.user.full_name, createdAt
        );
      }
    }

    if (returnedLines === 0) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: 'لا توجد كميات قابلة للإرجاع' });
    }

    const allItems = db.prepare('SELECT quantity, returned_qty FROM sale_items WHERE sale_id = ?').all(sale.id);
    const fullyReturned = allItems.every((x) => Number(x.returned_qty) >= Number(x.quantity));
    // Never refund more than is left of the invoice; the last return gives back exactly the rest
    const remainingNet = Math.max(0, Number(sale.net_total) || 0);
    if (fullyReturned || totalRefund > remainingNet) totalRefund = remainingNet;
    const newStatus = fullyReturned ? 'مرتجع كلي' : 'مرتجع جزئي';
    const newNet = Math.max(0, Number(sale.net_total) - totalRefund);
    const newCost = Math.max(0, Number(sale.total_cost) - totalReturnedCost);
    const newProfit = newNet - newCost;

    db.prepare('UPDATE sales SET net_total = ?, total_cost = ?, profit = ?, status = ? WHERE id = ?')
      .run(newNet, newCost, newProfit, newStatus, sale.id);

    const retShift = getOrOpenShift(req);
    db.prepare(`
      INSERT INTO sales_returns (sale_id, invoice_number, total_refund, reason, user_id, user_name, created_at, shift_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(sale.id, sale.invoice_number, totalRefund, String(reason || '').trim(), req.user.id, req.user.full_name, createdAt, retShift.id);

    db.exec('COMMIT');
    broadcast('stock', { updates: stockUpdates, by: req.terminal || '' });

    logActivity(req.user.id, req.user.full_name, 'SALE_RETURN', `Return on #${sale.invoice_number} - Refund: ${totalRefund}`);
    res.json({ ok: true, total_refund: totalRefund, status: newStatus });
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    res.status(500).json({ error: `فشل تنفيذ المرتجع: ${err.message}` });
  }
});

// ==================== SHIFTS & Z REPORT ====================
// One open shift per terminal (cash drawer). Every sale / return is linked to the open shift of the
// terminal that made it. If a cashier sells without opening a shift, one is opened automatically (opening cash 0).
function getOpenShift(terminal) {
  return getDb().prepare("SELECT * FROM shifts WHERE terminal_name = ? AND status = 'مفتوحة' ORDER BY id DESC LIMIT 1").get(terminal || '');
}

function getOrOpenShift(req, openingCash = 0, notes = 'فتح تلقائي عند أول عملية') {
  const existing = getOpenShift(req.terminal);
  if (existing) return existing;
  const db = getDb();
  const info = db.prepare(`
    INSERT INTO shifts (terminal_name, opened_by_id, opened_by, opened_at, opening_cash, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, 'مفتوحة')
  `).run(req.terminal || '', req.user.id, req.user.full_name, nowLocalString(), Number(openingCash) || 0, notes);
  return db.prepare('SELECT * FROM shifts WHERE id = ?').get(info.lastInsertRowid);
}

function shiftSummary(shift) {
  const db = getDb();
  const sales = db.prepare(`
    SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(subtotal - discount), 0) AS total, COALESCE(SUM(discount), 0) AS discount
    FROM sales WHERE shift_id = ? GROUP BY payment_method
  `).all(shift.id);
  const refunds = db.prepare(`
    SELECT s.payment_method, COUNT(r.id) AS count, COALESCE(SUM(r.total_refund), 0) AS total
    FROM sales_returns r JOIN sales s ON s.id = r.sale_id
    WHERE r.shift_id = ? GROUP BY s.payment_method
  `).all(shift.id);
  const moves = db.prepare('SELECT * FROM cash_movements WHERE shift_id = ? ORDER BY id ASC').all(shift.id);
  const byCashier = db.prepare(`
    SELECT user_name, COUNT(*) AS count, COALESCE(SUM(subtotal - discount), 0) AS total
    FROM sales WHERE shift_id = ? GROUP BY user_id, user_name ORDER BY total DESC
  `).all(shift.id);
  const pick = (rows, m) => rows.find((r) => r.payment_method === m) || { count: 0, total: 0, discount: 0 };
  const cashSales = pick(sales, 'نقد');
  const cardSales = pick(sales, 'بطاقة');
  const cashRefunds = pick(refunds, 'نقد');
  const cardRefunds = pick(refunds, 'بطاقة');
  const deposits = moves.filter((m) => m.type === 'إيداع').reduce((a, m) => a + Number(m.amount), 0);
  const withdrawals = moves.filter((m) => m.type === 'سحب').reduce((a, m) => a + Number(m.amount), 0);
  const opening = Number(shift.opening_cash) || 0;
  const expectedCash = opening + cashSales.total - cashRefunds.total + deposits - withdrawals;
  return {
    opening_cash: opening,
    invoice_count: cashSales.count + cardSales.count,
    cash_sales: cashSales.total,
    cash_count: cashSales.count,
    card_sales: cardSales.total,
    card_count: cardSales.count,
    total_sales: cashSales.total + cardSales.total,
    discounts: cashSales.discount + cardSales.discount,
    cash_refunds: cashRefunds.total,
    card_refunds: cardRefunds.total,
    refunds_count: cashRefunds.count + cardRefunds.count,
    net_sales: cashSales.total + cardSales.total - cashRefunds.total - cardRefunds.total,
    deposits,
    withdrawals,
    expected_cash: expectedCash,
    movements: moves,
    by_cashier: byCashier
  };
}

app.get('/api/shifts/current', requireAuth, requirePermission('pos'), (req, res) => {
  const shift = getOpenShift(req.terminal);
  if (!shift) return res.json({ shift: null });
  res.json({ shift, summary: shiftSummary(shift) });
});

app.post('/api/shifts/open', requireAuth, requirePermission('pos'), (req, res) => {
  if (getOpenShift(req.terminal)) return res.status(400).json({ error: 'توجد وردية مفتوحة بالفعل على هذا الجهاز' });
  const opening = Number(req.body && req.body.opening_cash);
  if (!Number.isFinite(opening) || opening < 0) return res.status(400).json({ error: 'يرجى إدخال مبلغ افتتاحي صحيح' });
  const shift = getOrOpenShift(req, opening, String((req.body && req.body.notes) || '').trim());
  logActivity(req.user.id, req.user.full_name, 'SHIFT_OPEN', `Shift #${shift.id} on ${req.terminal} - opening ${opening}`);
  broadcast('shifts', {});
  res.status(201).json({ shift, summary: shiftSummary(shift) });
});

app.post('/api/shifts/current/cash-move', requireAuth, requirePermission('pos'), (req, res) => {
  const { type, amount, reason } = req.body || {};
  const amt = Number(amount);
  if (!['إيداع', 'سحب'].includes(type)) return res.status(400).json({ error: 'نوع الحركة غير صحيح' });
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'يرجى إدخال مبلغ صحيح' });
  if (!String(reason || '').trim()) return res.status(400).json({ error: 'يرجى كتابة سبب الحركة' });
  const shift = getOrOpenShift(req);
  getDb().prepare(`
    INSERT INTO cash_movements (shift_id, type, amount, reason, user_id, user_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(shift.id, type, amt, String(reason).trim(), req.user.id, req.user.full_name, nowLocalString());
  logActivity(req.user.id, req.user.full_name, 'CASH_MOVE', `${type} ${amt} - ${reason} (shift #${shift.id})`);
  res.status(201).json({ shift, summary: shiftSummary(shift) });
});

app.post('/api/shifts/:id/close', requireAuth, requirePermission('pos'), (req, res) => {
  const db = getDb();
  const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!shift) return res.status(404).json({ error: 'الوردية غير موجودة' });
  if (shift.status !== 'مفتوحة') return res.status(400).json({ error: 'هذه الوردية مغلقة بالفعل' });
  const canManage = req.user.role === 'مدير' || req.user.permissions.reports;
  if (shift.terminal_name !== req.terminal && !canManage) {
    return res.status(403).json({ error: 'لا يمكنك إغلاق وردية جهاز آخر' });
  }
  const counted = Number(req.body && req.body.counted_cash);
  if (!Number.isFinite(counted) || counted < 0) return res.status(400).json({ error: 'يرجى إدخال المبلغ الموجود فعلياً في الصندوق' });
  const summary = shiftSummary(shift);
  const difference = counted - summary.expected_cash;
  const closedAt = nowLocalString();
  db.prepare(`
    UPDATE shifts SET status = 'مغلقة', closed_by_id = ?, closed_by = ?, closed_at = ?, expected_cash = ?, counted_cash = ?, difference = ?, summary_json = ?,
      notes = TRIM(notes || ' ' || ?)
    WHERE id = ?
  `).run(req.user.id, req.user.full_name, closedAt, summary.expected_cash, counted, difference, JSON.stringify(summary), String((req.body && req.body.notes) || '').trim(), shift.id);
  logActivity(req.user.id, req.user.full_name, 'SHIFT_CLOSE', `Z report shift #${shift.id} (${shift.terminal_name}) expected ${summary.expected_cash} counted ${counted} diff ${difference}`);
  broadcast('shifts', {});
  const closed = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shift.id);
  res.json({ shift: closed, summary, settings: getAllSettings() });
});

app.get('/api/shifts', requireAuth, requirePermission('reports'), (req, res) => {
  const clauses = ['1=1'];
  const params = [];
  if (req.query.from) { clauses.push('date(opened_at) >= date(?)'); params.push(req.query.from); }
  if (req.query.to) { clauses.push('date(opened_at) <= date(?)'); params.push(req.query.to); }
  const rows = getDb().prepare(`SELECT * FROM shifts WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 300`).all(...params);
  res.json(rows.map((sh) => {
    const summary = sh.status === 'مفتوحة' ? shiftSummary(sh) : safeJsonParse(sh.summary_json, null) || shiftSummary(sh);
    return { ...sh, summary_json: undefined, summary };
  }));
});

app.get('/api/shifts/:id', requireAuth, (req, res) => {
  const shift = getDb().prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
  if (!shift) return res.status(404).json({ error: 'الوردية غير موجودة' });
  const canView = req.user.role === 'مدير' || req.user.permissions.reports || shift.terminal_name === req.terminal;
  if (!canView) return res.status(403).json({ error: 'ليس لديك صلاحية' });
  const summary = shift.status === 'مفتوحة' ? shiftSummary(shift) : safeJsonParse(shift.summary_json, null) || shiftSummary(shift);
  res.json({ shift: { ...shift, summary_json: undefined }, summary, settings: getAllSettings() });
});

// ==================== HELD CARTS ====================
app.get('/api/held-carts', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM held_carts ORDER BY id DESC').all();
  res.json(rows.map((r) => ({ ...r, items: safeJsonParse(r.items_json, []) })));
});

app.post('/api/held-carts', requireAuth, requirePermission('pos'), (req, res) => {
  const { items, discount, payment_method, note } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) return res.status(400).json({ error: 'السلة فارغة' });
  const db = getDb();
  const info = db.prepare(`
    INSERT INTO held_carts (note, items_json, discount, payment_method, user_id, user_name)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(String(note || '').trim(), JSON.stringify(items), Number(discount) || 0, payment_method || 'نقد', req.user.id, req.user.full_name);
  res.status(201).json({ id: info.lastInsertRowid });
});

app.delete('/api/held-carts/:id', requireAuth, requirePermission('pos'), (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM held_carts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== EXPENSES ====================
app.get('/api/expenses', requireAuth, requirePermission('expenses'), (req, res) => {
  const db = getDb();
  const { from, to, category } = req.query;
  const clauses = ['1=1'];
  const params = [];
  if (from) { clauses.push('date(expense_date) >= date(?)'); params.push(from); }
  if (to) { clauses.push('date(expense_date) <= date(?)'); params.push(to); }
  if (category && category !== 'all') { clauses.push('category = ?'); params.push(category); }

  const where = clauses.join(' AND ');
  const rows = db.prepare(`SELECT * FROM expenses WHERE ${where} ORDER BY date(expense_date) DESC, id DESC`).all(...params);
  const filteredTotal = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  const today = todayLocalDate();
  const monthStart = today.slice(0, 7) + '-01';
  const todayTotal = db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date(expense_date) = date(?)').get(today).total;
  const monthTotal = db.prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE date(expense_date) >= date(?)').get(monthStart).total;

  res.json({
    rows,
    summary: {
      today_total: todayTotal,
      month_total: monthTotal,
      filtered_total: filteredTotal
    }
  });
});

app.post('/api/expenses', requireAuth, requirePermission('expenses'), (req, res) => {
  const { title, category, amount, expense_date, notes } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'عنوان المصروف مطلوب' });
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) return res.status(400).json({ error: 'يرجى إدخال مبلغ صحيح أكبر من صفر' });

  const db = getDb();
  const expDate = String(expense_date || todayLocalDate()).trim() || todayLocalDate();
  const cat = String(category || 'أخرى').trim() || 'أخرى';
  const info = db.prepare(`
    INSERT INTO expenses (title, category, amount, expense_date, notes, user_id, user_name)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(String(title).trim(), cat, numAmount, expDate, String(notes || '').trim(), req.user.id, req.user.full_name);

  logActivity(req.user.id, req.user.full_name, 'ADD_EXPENSE', `${title} (${cat}) - ${numAmount}`);
  res.status(201).json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/expenses/:id', requireAuth, requirePermission('expenses'), (req, res) => {
  const { title, category, amount, expense_date, notes } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'عنوان المصروف مطلوب' });
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) return res.status(400).json({ error: 'يرجى إدخال مبلغ صحيح' });

  const db = getDb();
  db.prepare(`
    UPDATE expenses SET title = ?, category = ?, amount = ?, expense_date = ?, notes = ?
    WHERE id = ?
  `).run(
    String(title).trim(),
    String(category || 'أخرى').trim(),
    numAmount,
    String(expense_date || todayLocalDate()).trim(),
    String(notes || '').trim(),
    req.params.id
  );
  logActivity(req.user.id, req.user.full_name, 'EDIT_EXPENSE', `Updated expense #${req.params.id}: ${title} - ${numAmount}`);
  res.json(db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id));
});

app.delete('/api/expenses/:id', requireAuth, requirePermission('expenses'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT title, amount FROM expenses WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id);
  if (existing) logActivity(req.user.id, req.user.full_name, 'DELETE_EXPENSE', `Deleted expense: ${existing.title} (${existing.amount})`);
  res.json({ ok: true });
});

// ==================== REPORTS ====================
function buildSalesWhere(query) {
  const clauses = ['1=1'];
  const params = [];
  if (query.from) { clauses.push('date(s.created_at) >= date(?)'); params.push(query.from); }
  if (query.to) { clauses.push('date(s.created_at) <= date(?)'); params.push(query.to); }
  if (query.user_id && query.user_id !== 'all') { clauses.push('s.user_id = ?'); params.push(Number(query.user_id)); }
  if (query.payment_method && query.payment_method !== 'all') { clauses.push('s.payment_method = ?'); params.push(query.payment_method); }
  return { where: clauses.join(' AND '), params };
}

app.get('/api/reports/overview', requireAuth, requirePermission('reports'), (req, res) => {
  const db = getDb();
  const { where, params } = buildSalesWhere(req.query);

  const kpi = db.prepare(`
    SELECT
      COALESCE(SUM(s.net_total), 0) AS total_sales,
      COALESCE(SUM(s.profit), 0) AS total_profit,
      COUNT(s.id) AS invoice_count
    FROM sales s
    WHERE ${where}
  `).get(...params);

  const lowStockCount = db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE min_stock > 0 AND stock <= min_stock').get().cnt;

  // Expenses in selected date range
  const expClauses = ['1=1'];
  const expParams = [];
  if (req.query.from) { expClauses.push('date(expense_date) >= date(?)'); expParams.push(req.query.from); }
  if (req.query.to) { expClauses.push('date(expense_date) <= date(?)'); expParams.push(req.query.to); }
  if (req.query.user_id && req.query.user_id !== 'all') { expClauses.push('user_id = ?'); expParams.push(Number(req.query.user_id)); }
  const expWhere = expClauses.join(' AND ');

  const totalExpenses = db.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE ${expWhere}`).get(...expParams).total;
  const expensesList = db.prepare(`SELECT * FROM expenses WHERE ${expWhere} ORDER BY date(expense_date) DESC, id DESC LIMIT 300`).all(...expParams);
  const expensesByCategory = db.prepare(`
    SELECT category, COUNT(id) AS count, COALESCE(SUM(amount), 0) AS total
    FROM expenses WHERE ${expWhere}
    GROUP BY category ORDER BY total DESC
  `).all(...expParams);

  const dailySales = db.prepare(`
    SELECT date(s.created_at) AS day, COALESCE(SUM(s.net_total), 0) AS total
    FROM sales s
    WHERE ${where}
    GROUP BY date(s.created_at)
    ORDER BY day ASC
  `).all(...params);

  const byProduct = db.prepare(`
    SELECT
      si.barcode,
      si.product_name,
      SUM(si.quantity - COALESCE(si.returned_qty, 0)) AS quantity,
      SUM((si.quantity - COALESCE(si.returned_qty, 0)) * si.unit_price) AS revenue
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE ${where}
    GROUP BY si.product_id, si.product_name, si.barcode
    HAVING quantity > 0
    ORDER BY revenue DESC
  `).all(...params);

  const byCategory = db.prepare(`
    SELECT
      COALESCE(si.category_name, 'غير مصنف') AS category_name,
      COUNT(DISTINCT si.sale_id) AS operations_count,
      SUM((si.quantity - COALESCE(si.returned_qty, 0)) * si.unit_price) AS revenue
    FROM sale_items si
    JOIN sales s ON si.sale_id = s.id
    WHERE ${where}
    GROUP BY COALESCE(si.category_name, 'غير مصنف')
    HAVING revenue > 0
    ORDER BY revenue DESC
  `).all(...params);

  const bestCashier = db.prepare(`
    SELECT s.user_name, COALESCE(SUM(s.net_total), 0) AS total
    FROM sales s
    WHERE ${where}
    GROUP BY s.user_id, s.user_name
    ORDER BY total DESC
    LIMIT 1
  `).get(...params) || null;

  const inventory = db.prepare(`
    SELECT p.id, p.barcode, p.name, COALESCE(c.name, 'غير مصنف') AS category_name,
           p.cost, p.price, p.stock, p.min_stock, p.expiry_date
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    ORDER BY p.stock ASC, p.id ASC
    LIMIT 200
  `).all();
  // the screen shows the 200 lowest-stock products; with 100k products the full list would be ~10MB
  const inventoryTotal = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;

  const invoices = db.prepare(`
    SELECT s.*
    FROM sales s
    WHERE ${where}
    ORDER BY s.id DESC
    LIMIT 500
  `).all(...params);

  const actClauses = ['1=1'];
  const actParams = [];
  if (req.query.from) { actClauses.push('date(created_at) >= date(?)'); actParams.push(req.query.from); }
  if (req.query.to) { actClauses.push('date(created_at) <= date(?)'); actParams.push(req.query.to); }
  if (req.query.user_id && req.query.user_id !== 'all') { actClauses.push('user_id = ?'); actParams.push(Number(req.query.user_id)); }
  const activity = db.prepare(`
    SELECT * FROM activity_logs
    WHERE ${actClauses.join(' AND ')}
    ORDER BY id DESC
    LIMIT 300
  `).all(...actParams);

  const netProfit = Number(kpi.total_profit) - Number(totalExpenses);

  res.json({
    kpi: {
      total_sales: kpi.total_sales,
      total_profit: kpi.total_profit,
      total_expenses: totalExpenses,
      net_profit: netProfit,
      invoice_count: kpi.invoice_count,
      low_stock_count: lowStockCount
    },
    dailySales, byProduct, byCategory, bestCashier, inventory, inventoryTotal, invoices, activity, expensesList, expensesByCategory
  });
});

app.get('/api/reports/export-csv', requireAuth, requirePermission('reports'), (req, res) => {
  const db = getDb();
  const { where, params } = buildSalesWhere(req.query);
  const rows = db.prepare(`SELECT * FROM sales s WHERE ${where} ORDER BY s.id DESC`).all(...params);

  const header = ['رقم الفاتورة', 'التاريخ', 'العميل', 'الكاشير', 'طريقة الدفع', 'الحالة', 'المجموع الفرعي', 'الخصم', 'الصافي', 'الربح'];
  // Text cells are quoted and never start with = + - @ (Excel would run them as formulas)
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const csvLines = [header.join(',')];
  for (const r of rows) {
    csvLines.push([
      `#${r.invoice_number}`, cell(r.created_at), cell(r.customer_name),
      cell(r.user_name), cell(r.payment_method), cell(r.status || 'مكتمل'),
      Number(r.subtotal).toFixed(2), Number(r.discount).toFixed(2), Number(r.net_total).toFixed(2), Number(r.profit).toFixed(2)
    ].join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="super_pos_report.csv"');
  res.send('\uFEFF' + csvLines.join('\n'));
});

// ==================== USERS ====================
app.get('/api/users', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT id, full_name, username, role, permissions, last_login, created_at FROM users ORDER BY id ASC').all();
  res.json(rows.map((u) => ({ ...u, permissions: safeJsonParse(u.permissions, {}) })));
});

const ROLES = ['كاشير', 'مدير'];
const PERM_KEYS = ['pos', 'products', 'expenses', 'reports', 'users', 'settings'];
const isManager = (u) => u && u.role === 'مدير';

// Only keep known permission keys; a non-manager can grant only permissions they hold themselves
function cleanPermissions(perms, actor) {
  const out = {};
  for (const k of PERM_KEYS) {
    if (perms && perms[k] && (isManager(actor) || actor.permissions[k])) out[k] = true;
  }
  return out;
}

function managerCount(db) {
  return db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'مدير'").get().n;
}

function revokeUserSessions(userId, keepToken) {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(userId, keepToken || '');
  for (const [tok, sess] of sessions) {
    if (sess.userId === userId && tok !== keepToken) sessions.delete(tok);
  }
}

app.post('/api/users', requireAuth, requirePermission('users'), (req, res) => {
  const { full_name, username, password, role, permissions } = req.body || {};
  if (!full_name || !username || !password) {
    return res.status(400).json({ error: 'الاسم الكامل واسم الدخول وكلمة المرور مطلوبة' });
  }
  if (String(password).length < 4) return res.status(400).json({ error: 'كلمة المرور قصيرة جداً (4 أحرف على الأقل)' });
  const newRole = ROLES.includes(role) ? role : 'كاشير';
  if (newRole === 'مدير' && !isManager(req.user)) {
    return res.status(403).json({ error: 'فقط المدير يمكنه إنشاء حساب مدير' });
  }
  const db = getDb();
  const hash = bcrypt.hashSync(String(password), 10);
  const permsJson = JSON.stringify(cleanPermissions(permissions || { pos: true }, req.user));
  try {
    const info = db.prepare(`
      INSERT INTO users (full_name, username, password_hash, role, permissions)
      VALUES (?, ?, ?, ?, ?)
    `).run(String(full_name).trim(), String(username).trim(), hash, newRole, permsJson);
    logActivity(req.user.id, req.user.full_name, 'ADD_USER', `Added user: ${full_name} (${username})`);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch {
    res.status(400).json({ error: 'اسم الدخول مستخدم بالفعل' });
  }
});

app.put('/api/users/:id', requireAuth, requirePermission('users'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const { full_name, username, password, role, permissions } = req.body || {};
  const newRole = role === undefined ? existing.role : (ROLES.includes(role) ? role : existing.role);
  // A user-manager who is not a manager can not touch managers or make anyone (themselves included) a manager
  if (!isManager(req.user) && (isManager(existing) || newRole === 'مدير')) {
    return res.status(403).json({ error: 'فقط المدير يمكنه تعديل حسابات المدراء أو منح صلاحية مدير' });
  }
  if (existing.role === 'مدير' && newRole !== 'مدير' && managerCount(db) <= 1) {
    return res.status(400).json({ error: 'لا يمكن إلغاء صلاحية آخر مدير في النظام' });
  }
  if (existing.id === req.user.id && newRole !== existing.role) {
    return res.status(400).json({ error: 'لا يمكنك تغيير دورك بنفسك' });
  }
  const passwordChanged = !!(password && String(password).trim());
  if (passwordChanged && String(password).length < 4) return res.status(400).json({ error: 'كلمة المرور قصيرة جداً (4 أحرف على الأقل)' });
  const newHash = passwordChanged ? bcrypt.hashSync(String(password), 10) : existing.password_hash;
  const newPerms = permissions ? JSON.stringify(cleanPermissions(permissions, req.user)) : existing.permissions;

  try {
    db.prepare(`
      UPDATE users SET full_name = ?, username = ?, password_hash = ?, role = ?, permissions = ?
      WHERE id = ?
    `).run(String(full_name || existing.full_name).trim(), String(username || existing.username).trim(), newHash, newRole, newPerms, existing.id);
    // a new password logs the account out everywhere else (e.g. a cashier who knew the old one)
    if (passwordChanged) revokeUserSessions(existing.id, req.token);
    logActivity(req.user.id, req.user.full_name, 'EDIT_USER', `Updated user: ${full_name || existing.full_name}${passwordChanged ? ' (password changed)' : ''}`);
    res.json({ ok: true });
  } catch {
    res.status(400).json({ error: 'اسم الدخول مستخدم بالفعل' });
  }
});

app.delete('/api/users/:id', requireAuth, requirePermission('users'), (req, res) => {
  const db = getDb();
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'المستخدم غير موجود' });
  if (target.username === 'admin') return res.status(400).json({ error: 'لا يمكن حذف المدير الرئيسي للنظام' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'لا يمكنك حذف حسابك وأنت مسجّل به' });
  if (isManager(target) && !isManager(req.user)) return res.status(403).json({ error: 'فقط المدير يمكنه حذف حساب مدير' });
  if (isManager(target) && managerCount(db) <= 1) return res.status(400).json({ error: 'لا يمكن حذف آخر مدير في النظام' });
  db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  revokeUserSessions(target.id, null);
  logActivity(req.user.id, req.user.full_name, 'DELETE_USER', `Deleted user: ${target.full_name}`);
  res.json({ ok: true });
});

app.get('/api/users/:id/stats', requireAuth, requirePermission('users'), (req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT id, full_name, last_login FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

  const stats = db.prepare(`
    SELECT COALESCE(SUM(net_total), 0) AS total_sales, COUNT(id) AS invoice_count, COALESCE(AVG(net_total), 0) AS avg_invoice
    FROM sales WHERE user_id = ?
  `).get(user.id);

  res.json({
    full_name: user.full_name,
    last_login: user.last_login || 'لم يسجل دخول بعد',
    total_sales: stats.total_sales,
    invoice_count: stats.invoice_count,
    avg_invoice: stats.avg_invoice
  });
});

// ==================== SETTINGS & BACKUPS ====================
app.get('/api/settings', requireAuth, (_req, res) => {
  res.json(getAllSettings());
});

app.post('/api/settings/general', requireAuth, requirePermission('settings'), upload.single('store_logo'), (req, res) => {
  const db = getDb();
  const {
    store_name, store_phone, store_address, receipt_footer,
    currency_symbol, hide_decimals, enable_sound, expiry_alert_days,
    scale_enabled, scale_prefix, scale_mode, cashier_max_discount
  } = req.body || {};
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

  if (store_name !== undefined) upsert.run('store_name', String(store_name).trim());
  if (store_phone !== undefined) upsert.run('store_phone', String(store_phone).trim());
  if (store_address !== undefined) upsert.run('store_address', String(store_address).trim());
  if (receipt_footer !== undefined) upsert.run('receipt_footer', String(receipt_footer).trim());
  if (currency_symbol !== undefined) upsert.run('currency_symbol', String(currency_symbol).trim());
  if (hide_decimals !== undefined) upsert.run('hide_decimals', String(hide_decimals) === 'true' ? 'true' : 'false');
  if (enable_sound !== undefined) upsert.run('enable_sound', String(enable_sound) === 'true' ? 'true' : 'false');
  if (expiry_alert_days !== undefined) upsert.run('expiry_alert_days', String(Number(expiry_alert_days) || 30));
  if (scale_enabled !== undefined) upsert.run('scale_enabled', String(scale_enabled) === 'false' ? 'false' : 'true');
  if (scale_prefix !== undefined) upsert.run('scale_prefix', String(scale_prefix).replace(/\D/g, '').slice(0, 2) || '20');
  if (scale_mode !== undefined) upsert.run('scale_mode', scale_mode === 'price' ? 'price' : 'weight');
  if (cashier_max_discount !== undefined && cashier_max_discount !== '') {
    const pct = Math.max(0, Math.min(100, Number(cashier_max_discount)));
    if (Number.isFinite(pct)) upsert.run('cashier_max_discount', String(pct));
  }
  if (req.file) upsert.run('store_logo', `/uploads/${req.file.filename}`);

  logActivity(req.user.id, req.user.full_name, 'UPDATE_SETTINGS', 'Updated general store settings');
  res.json(getAllSettings());
});

app.post('/api/settings/backup-config', requireAuth, requirePermission('settings'), (req, res) => {
  const db = getDb();
  const { auto_backup_enabled, backup_path } = req.body || {};
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  upsert.run('auto_backup_enabled', auto_backup_enabled ? 'true' : 'false');
  upsert.run('backup_path', String(backup_path || BACKUPS_DIR).trim() || BACKUPS_DIR);
  logActivity(req.user.id, req.user.full_name, 'BACKUP_CONFIG', 'Updated auto-backup settings');
  res.json(getAllSettings());
});

function performBackup(backupType, userId, userName) {
  const settings = getAllSettings();
  const targetDir = settings.backup_path || BACKUPS_DIR;
  fs.mkdirSync(targetDir, { recursive: true });

  const stamp = nowLocalString().replace(/[: ]/g, '-');
  const fileName = `spardex_backup_${stamp}.db`;
  const destPath = path.join(targetDir, fileName);

  const db = getDb();
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* ignore */ }

  fs.copyFileSync(DB_PATH, destPath);
  const stat = fs.statSync(destPath);

  const info = db.prepare(`
    INSERT INTO backups (file_name, file_path, backup_type, file_size, status)
    VALUES (?, ?, ?, ?, 'مكتمل')
  `).run(fileName, destPath, backupType, stat.size);

  if (backupType.startsWith('تلقائي')) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('last_auto_backup', todayLocalDate());

    // Keep only last 30 automatic backups so disk space stays clean
    const oldAuto = db.prepare(`
      SELECT id, file_path FROM backups
      WHERE backup_type LIKE 'تلقائي%'
      ORDER BY id DESC
      LIMIT -1 OFFSET 30
    `).all();
    for (const old of oldAuto) {
      if (old.file_path && /^spardex_backup_[\w-]+\.db$/.test(path.basename(old.file_path)) && fs.existsSync(old.file_path)) {
        try { fs.unlinkSync(old.file_path); } catch { /* ignore */ }
      }
      db.prepare('DELETE FROM backups WHERE id = ?').run(old.id);
    }
  }

  logActivity(userId, userName, 'BACKUP', `Created ${backupType} backup: ${fileName}`);
  return db.prepare('SELECT * FROM backups WHERE id = ?').get(info.lastInsertRowid);
}

// After a restore the sessions table comes from the restored file. Keep the current admin logged in;
// other terminals receive a `reload` event and simply log in again.
function keepSessionAfterRestore(req) {
  sessions.clear();
  try {
    const db = getDb();
    const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(req.user.id);
    if (userExists) {
      const now = nowLocalString();
      db.prepare('INSERT OR REPLACE INTO sessions (token, user_id, terminal_name, created_at, last_seen) VALUES (?, ?, ?, ?, ?)')
        .run(req.token, req.user.id, req.terminal || '', now, now);
    }
  } catch { /* ignore */ }
}

// Open a candidate database file read-only and make sure it is a healthy Spardex database
// BEFORE it replaces the live one (a broken file would otherwise leave the shop with no data).
function validateDbFile(filePath) {
  const { DatabaseSync } = require('node:sqlite');
  let conn;
  try {
    conn = new DatabaseSync(filePath, { readOnly: true });
    const ok = conn.prepare('PRAGMA quick_check').get();
    if (!ok || Object.values(ok)[0] !== 'ok') return 'الملف تالف (فشل فحص سلامة قاعدة البيانات)';
    const tables = new Set(conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    for (const t of ['users', 'products', 'sales', 'settings']) {
      if (!tables.has(t)) return 'الملف ليس نسخة احتياطية من برنامج Spardex Cashier Pro';
    }
    if (!conn.prepare('SELECT COUNT(*) AS n FROM users').get().n) return 'النسخة لا تحتوي على أي مستخدم';
    return null;
  } catch (err) {
    return `تعذّر فتح الملف: ${err.message}`;
  } finally {
    try { conn && conn.close(); } catch { /* ignore */ }
  }
}

function runExitBackupIfEnabled() {
  try {
    const s = getAllSettings();
    if (s.auto_backup_enabled === 'true') {
      performBackup('تلقائي (إغلاق)', null, 'النسخ التلقائي');
    }
  } catch (err) {
    console.error('Exit backup failed:', err.message);
  }
}

app.get('/api/backups', requireAuth, requirePermission('settings'), (_req, res) => {
  const db = getDb();
  res.json(db.prepare('SELECT * FROM backups ORDER BY id DESC LIMIT 50').all());
});

app.post('/api/backups/now', requireAuth, requirePermission('settings'), (req, res) => {
  try {
    res.status(201).json(performBackup('يدوي', req.user.id, req.user.full_name));
  } catch (err) {
    res.status(500).json({ error: `فشل إنشاء النسخة الاحتياطية: ${err.message}` });
  }
});

app.post('/api/backups/restore-upload', requireAuth, requirePermission('settings'), uploadMemory.single('file'), (req, res) => {
  if (!req.file || !req.file.buffer || req.file.buffer.length < 100) {
    return res.status(400).json({ error: 'يرجى اختيار ملف قاعدة بيانات (.db) صالح' });
  }
  const magic = req.file.buffer.subarray(0, 16).toString('utf8');
  if (!magic.startsWith('SQLite format 3')) {
    return res.status(400).json({ error: 'الملف المختار ليس قاعدة بيانات SQLite صالحة' });
  }
  const tmpPath = `${DB_PATH}.incoming-${Date.now()}`;
  fs.writeFileSync(tmpPath, req.file.buffer);
  const bad = validateDbFile(tmpPath);
  if (bad) {
    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    return res.status(400).json({ error: bad });
  }
  try {
    // Take a safety snapshot before overwriting current DB
    try { performBackup('أمان قبل الاستعادة', req.user.id, req.user.full_name); } catch { /* ignore */ }

    closeDb();
    fs.renameSync(tmpPath, DB_PATH);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + suffix)) fs.unlinkSync(DB_PATH + suffix);
    }
    initDatabase();
    keepSessionAfterRestore(req);
    logActivity(req.user.id, req.user.full_name, 'RESTORE_FILE', `Restored external DB file: ${req.file.originalname || 'backup.db'}`);
    res.json({ ok: true });
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    initDatabase();
    res.status(500).json({ error: `فشل استعادة الملف: ${err.message}` });
  }
});

app.get('/api/backups/:id/download', requireAuth, requirePermission('settings'), (req, res) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM backups WHERE id = ?').get(req.params.id);
  if (!rec || !fs.existsSync(rec.file_path)) return res.status(404).json({ error: 'ملف النسخة الاحتياطية غير موجود' });
  res.download(rec.file_path, rec.file_name);
});

app.post('/api/backups/:id/restore', requireAuth, requirePermission('settings'), (req, res) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM backups WHERE id = ?').get(req.params.id);
  if (!rec || !fs.existsSync(rec.file_path)) return res.status(404).json({ error: 'ملف النسخة الاحتياطية غير موجود' });
  const bad = validateDbFile(rec.file_path);
  if (bad) return res.status(400).json({ error: bad });
  try {
    try { performBackup('أمان قبل الاستعادة', req.user.id, req.user.full_name); } catch { /* ignore */ }
    closeDb();
    fs.copyFileSync(rec.file_path, DB_PATH);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + suffix)) fs.unlinkSync(DB_PATH + suffix);
    }
    initDatabase();
    keepSessionAfterRestore(req);
    logActivity(req.user.id, req.user.full_name, 'RESTORE_BACKUP', `Restored backup: ${rec.file_name}`);
    res.json({ ok: true });
  } catch (err) {
    initDatabase();
    res.status(500).json({ error: `فشل استعادة النسخة الاحتياطية: ${err.message}` });
  }
});

app.delete('/api/backups/:id', requireAuth, requirePermission('settings'), (req, res) => {
  const db = getDb();
  const rec = db.prepare('SELECT * FROM backups WHERE id = ?').get(req.params.id);
  // only ever delete files this app created (a restored database could carry any path in this table)
  if (rec && /^spardex_backup_[\w-]+\.db$/.test(path.basename(rec.file_path || '')) && fs.existsSync(rec.file_path)) {
    try { fs.unlinkSync(rec.file_path); } catch { /* ignore */ }
  }
  db.prepare('DELETE FROM backups WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function dailyBackupCheck() {
  try {
    const s = getAllSettings();
    if (s.auto_backup_enabled === 'true' && s.last_auto_backup !== todayLocalDate()) {
      performBackup('تلقائي يومي', null, 'النسخ التلقائي');
    }
  } catch (err) {
    console.error('Auto backup check failed:', err.message);
  }
}
setTimeout(dailyBackupCheck, 2 * 60 * 1000).unref();
setInterval(dailyBackupCheck, 30 * 60 * 1000).unref();

// Upload / body errors become a clear Arabic message instead of an HTML error page
app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  const msg = err.code === 'LIMIT_FILE_SIZE' ? 'حجم الملف أكبر من المسموح' : (status < 500 ? err.message : 'حدث خطأ في الخادم');
  if (status >= 500) console.error(err);
  res.status(status).json({ error: msg });
});

let currentPort = 0;

// host '0.0.0.0' = accept connections from other cashier terminals on the local network (LAN)
// host '127.0.0.1' = this computer only
function startServer(port = DEFAULT_PORT, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const addr = server.address();
      currentPort = addr.port;
      server.keepAliveTimeout = 65000;
      console.log(`Spardex Cashier Pro server running at http://${host}:${addr.port}`);
      resolve({ server, port: addr.port });
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  startServer(DEFAULT_PORT, process.env.HOST || '0.0.0.0');
}

module.exports = { app, startServer, runExitBackupIfEnabled };

