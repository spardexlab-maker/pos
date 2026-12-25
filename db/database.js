const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const BASE_DATA_ROOT = process.env.SUPER_POS_DATA_DIR || path.join(__dirname, '..');
const DATA_DIR = path.join(BASE_DATA_ROOT, 'data');
const BACKUPS_DIR = path.join(BASE_DATA_ROOT, 'backups');
const UPLOADS_DIR = path.join(BASE_DATA_ROOT, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'super_pos.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

let db = null;

function getDb() {
  if (!db) {
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
    // FULL: a sale is on disk before the receipt prints, even if the power cuts right after (frequent in Iraq)
    db.exec('PRAGMA synchronous = FULL;');
  }
  return db;
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

function ensureColumn(conn, table, column, definition) {
  const cols = conn.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function initDatabase() {
  const conn = getDb();

  conn.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'كاشير',
      permissions TEXT NOT NULL DEFAULT '{}',
      last_login TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
      price REAL NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0,
      stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      expiry_date TEXT DEFAULT '',
      image TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS product_variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      barcode TEXT DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      stock REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      balance_after REAL NOT NULL,
      reason TEXT DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number INTEGER NOT NULL UNIQUE,
      subtotal REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      net_total REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      profit REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      change_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'مكتمل',
      payment_method TEXT NOT NULL DEFAULT 'نقد',
      customer_name TEXT NOT NULL DEFAULT 'عميل نقدي',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      barcode TEXT DEFAULT '',
      category_id INTEGER,
      category_name TEXT DEFAULT 'غير مصنف',
      quantity REAL NOT NULL,
      returned_qty REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      invoice_number INTEGER NOT NULL,
      total_refund REAL NOT NULL DEFAULT 0,
      reason TEXT DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS held_carts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note TEXT DEFAULT '',
      items_json TEXT NOT NULL,
      discount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'نقد',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      backup_type TEXT NOT NULL DEFAULT 'يدوي',
      file_size INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'مكتمل',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'أخرى',
      amount REAL NOT NULL DEFAULT 0,
      expense_date TEXT NOT NULL DEFAULT (date('now', 'localtime')),
      notes TEXT DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      terminal_name TEXT NOT NULL DEFAULT '',
      opened_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      opened_by TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL,
      opening_cash REAL NOT NULL DEFAULT 0,
      closed_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      closed_by TEXT NOT NULL DEFAULT '',
      closed_at TEXT,
      expected_cash REAL,
      counted_cash REAL,
      difference REAL,
      summary_json TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'مفتوحة'
    );

    CREATE TABLE IF NOT EXISTS cash_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      terminal_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      last_seen TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  // Safe migrations for existing databases
  ensureColumn(conn, 'products', 'expiry_date', "TEXT DEFAULT ''");
  ensureColumn(conn, 'sales', 'paid_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(conn, 'sales', 'change_amount', 'REAL NOT NULL DEFAULT 0');
  ensureColumn(conn, 'sales', 'status', "TEXT NOT NULL DEFAULT 'مكتمل'");
  ensureColumn(conn, 'sale_items', 'returned_qty', 'REAL NOT NULL DEFAULT 0');
  // v2.3.0 — multi-terminal (LAN) support
  ensureColumn(conn, 'sales', 'terminal_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(conn, 'sales', 'client_ref', 'TEXT');
  conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_client_ref ON sales(client_ref) WHERE client_ref IS NOT NULL;');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_variants_barcode ON product_variants(barcode);');
  conn.exec("DELETE FROM sessions WHERE last_seen < datetime('now', 'localtime', '-30 days');");
  // v2.4.0 — shifts (Z report)
  ensureColumn(conn, 'sales', 'shift_id', 'INTEGER');
  ensureColumn(conn, 'sales_returns', 'shift_id', 'INTEGER');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_sales_shift ON sales(shift_id);');
  conn.exec('CREATE INDEX IF NOT EXISTS idx_returns_shift ON sales_returns(shift_id);');
  conn.exec("CREATE INDEX IF NOT EXISTS idx_shifts_open ON shifts(terminal_name, status);");
  // v2.7.0 — products sold by weight (price is per kilogram, quantity is in kg)
  ensureColumn(conn, 'products', 'by_weight', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(conn, 'sale_items', 'unit', "TEXT NOT NULL DEFAULT ''");
  // v2.11: packaging units. A variant with pack_qty > 0 is a bigger unit of the same product
  // (carton = 20 pieces, egg tray = 30): it has its own price/barcode, and selling it takes
  // pack_qty pieces from the product's stock. pack_qty 0 = an old-style size with its own stock.
  ensureColumn(conn, 'product_variants', 'pack_qty', 'REAL NOT NULL DEFAULT 0');
  // pieces of the product in one unit of the sale line (1 for a piece, 20 for a carton of 20)
  ensureColumn(conn, 'sale_items', 'pack_qty', 'REAL NOT NULL DEFAULT 1');

  // Default settings
  const defaultSettings = {
    store_name: 'Spardex Cashier Pro',
    store_phone: '+964 788 317 3489',
    store_address: 'العراق',
    receipt_footer: 'شكراً لزيارتكم',
    store_logo: '',
    currency_symbol: 'د.ع',
    hide_decimals: 'true',
    enable_sound: 'true',
    expiry_alert_days: '30',
    auto_backup_enabled: 'true',
    backup_path: BACKUPS_DIR,
    last_auto_backup: '',
    // License / trial (v2.4.0): trial starts the first time this database is created
    trial_started: new Date().toISOString().slice(0, 10),
    license_key: '',
    // Label-scale barcodes (v2.7.0): EAN-13 = prefix(2) + item code(5) + weight in grams or price(5) + check
    scale_enabled: 'true',
    scale_prefix: '20',
    scale_mode: 'weight',
    // v2.9.0: highest invoice discount (in % of the invoice) a non-manager may give; 100 = no limit
    cashier_max_discount: '100'
  };

  const insertSetting = conn.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }

  // Default admin user (admin / 123456)
  const adminExists = conn.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (!adminExists) {
    const hash = bcrypt.hashSync('123456', 10);
    const allPerms = JSON.stringify({
      pos: true,
      products: true,
      expenses: true,
      reports: true,
      users: true,
      settings: true
    });
    conn.prepare(
      'INSERT INTO users (full_name, username, password_hash, role, permissions) VALUES (?, ?, ?, ?, ?)'
    ).run('مدير النظام', 'admin', hash, 'مدير', allPerms);
  }

  return conn;
}

function logActivity(userId, userName, action, details) {
  try {
    const conn = getDb();
    conn.prepare(
      'INSERT INTO activity_logs (user_id, user_name, action, details) VALUES (?, ?, ?, ?)'
    ).run(userId || null, userName || 'النظام', action, details || '');
  } catch (err) {
    console.error('Failed to log activity:', err.message);
  }
}

function getAllSettings() {
  const conn = getDb();
  const rows = conn.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) {
    obj[r.key] = r.value;
  }
  return obj;
}

module.exports = {
  BASE_DATA_ROOT,
  DB_PATH,
  BACKUPS_DIR,
  UPLOADS_DIR,
  getDb,
  closeDb,
  initDatabase,
  logActivity,
  getAllSettings
};
