#!/usr/bin/env node
// Generates a large Iraqi supermarket catalog (default 100,000 products) from scripts/iraq-catalog-data.js
// and either seeds a Spardex Cashier Pro database or writes a CSV for the in-app "استيراد Excel/CSV".
//
// Usage:
//   node scripts/seed-iraq-catalog.js                        -> seed ./data (and the installed app on Windows)
//   SUPER_POS_DATA_DIR=/path node scripts/seed-iraq-catalog.js
//   node scripts/seed-iraq-catalog.js --count 20000          -> smaller catalog
//   node scripts/seed-iraq-catalog.js --csv catalog.csv      -> CSV only (no database)
//   node scripts/seed-iraq-catalog.js --csv catalog.csv --stock zero   -> real shop: stock 0, no alerts, no expiry
//
// Notes:
//  - Prices are APPROXIMATE 2025/2026 shelf prices in IQD (estimates, not a live market feed).
//  - Barcodes are EAN-13 in the GS1 in-store range (prefix 29), so they never clash with the real
//    barcode printed on a manufacturer's product. Shops replace them with the real barcode by editing
//    the product (or print the generated one as a shelf/sticker label).
//  - Output is deterministic: the same options always give the same products and barcodes.

const path = require('path');
const fs = require('fs');
const CATALOG = require('./iraq-catalog-data');

// ---------- options ----------
function parseArgs(argv) {
  const opts = { count: 100000, stock: 'demo', csv: '', seed: 2026 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--count') opts.count = Math.max(1, parseInt(next(), 10) || opts.count);
    else if (a === '--stock') opts.stock = next() === 'zero' ? 'zero' : 'demo';
    else if (a === '--csv') opts.csv = next();
    else if (a === '--seed') opts.seed = parseInt(next(), 10) || opts.seed;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

// ---------- deterministic random ----------
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- helpers ----------
function roundIQD(v, step = 250) {
  return Math.max(step, Math.round(v / step) * step);
}

function ean13(twelve) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelve[i]) * (i % 2 === 0 ? 1 : 3);
  return twelve + String((10 - (sum % 10)) % 10);
}

function inStoreBarcode(seq) {
  return ean13('29' + String(seq).padStart(10, '0'));
}

// Small units of these categories are also sold by the carton (wholesale), with their own barcode
const CARTON_CATEGORIES = {
  'المشروبات الغازية': [12, 24],
  'مشروبات الطاقة': [24],
  'العصائر': [24, 27],
  'الحليب والألبان': [12],
  'المعكرونة والشعرية': [20, 24],
  'المعلبات': [24, 48],
  'الصلصات والمربيات والعسل': [12, 24],
  'الشيبس والمقرمشات': [12, 24],
  'الشوكولاتة والحلويات': [12, 24],
  'البسكويت والكيك': [12, 24],
  'البهارات والتوابل': [12],
  'الشاي والقهوة': [12, 24],
  'المنظفات ومساحيق الغسيل': [6, 12],
  'العناية الشخصية': [12, 24],
  'المناديل والورقيات': [6, 12],
  'الآيس كريم': [24],
  'الطرشي والمخللات': [12],
  'مستلزمات الحلويات والخبز': [12, 24],
  'الإفطار والحبوب': [12],
  'البقوليات والحبوب': [10, 20],
  'الأجبان والقيمر والبيض': [12],
  'الزيوت والسمن': [12],
  'الرز والسكر والطحين': [10],
  'أغذية الحيوانات الأليفة': [24],
  'الحلويات العراقية': [12]
};
const PACK_RE = /كرتون|شدة|عبوة|طقم|شوال|تنكة|سطل|قنينة/;

function expandSizes(category, sizes) {
  const out = sizes.map(([label, price]) => ({ label, price }));
  const qtys = CARTON_CATEGORIES[category];
  if (!qtys) return out;
  for (const [label, price] of sizes) {
    if (price > 3000 || PACK_RE.test(label)) continue;
    for (const q of qtys) out.push({ label: `كرتون ${q}×${label}`, price: Math.round(price * q * 0.92), carton: q });
  }
  return out;
}

// ---------- generation ----------
function buildCombos() {
  const byCategory = [];
  for (const cat of CATALOG) {
    const combos = [];
    for (const line of cat.lines) {
      if (line.fixed) {
        for (const [name, price] of line.fixed) combos.push({ name, price, tier: 1, fixed: true });
        continue;
      }
      const lineSizes = expandSizes(cat.category, line.sizes);
      for (const [item, variants, itemSizes, itemBrands] of line.items) {
        // an item can carry its own sizes (a toothbrush is not sold in 400مل) and its own brands
        // (Colgate makes toothpaste, not razors)
        const sizes = itemSizes ? expandSizes(cat.category, itemSizes) : lineSizes;
        for (const [brand, tier] of (itemBrands || line.brands)) {
          for (const variant of variants) {
            for (const size of sizes) {
              // loose produce/nuts/dates at "1 كغم" are weighed at the till: price per kilo, sold by weight
              const byWeight = cat.unit === 'kg' && size.label === '1 كغم';
              const name = cat.unit === 'kg'
                ? `${item} ${variant} - ${brand} - ${byWeight ? 'بالكيلو' : size.label}`
                : `${item} ${brand} ${variant} ${size.label}`;
              combos.push({ name, price: size.price, tier, brand, item, carton: size.carton || 0, byWeight });
            }
          }
        }
      }
    }
    byCategory.push({ cat, combos });
  }
  // a name must be unique across the whole catalog (two lines can produce the same text)
  const seen = new Set();
  for (const c of byCategory) {
    c.combos = c.combos.filter((x) => !seen.has(x.name) && seen.add(x.name));
  }
  return byCategory;
}

function generateCatalog(opts) {
  const rnd = mulberry32(opts.seed);
  // stock/expiry use their own stream, so demo and zero modes give the same products, prices and barcodes
  const rndStock = mulberry32(opts.seed ^ 0x5eed);
  const byCategory = buildCombos();
  // every possible product gets a fixed number, so its barcode is the same whatever --count is
  // (a shop can import the 10k file now and the 100k file later without duplicates)
  let globalNo = 1;
  for (const c of byCategory) for (const x of c.combos) x.no = globalNo++;
  const available = byCategory.reduce((n, c) => n + c.combos.length, 0);
  const target = Math.min(opts.count, available);

  // Fixed items (top-up cards) are always kept; the rest is shared in proportion to what each
  // category can offer
  const fixedCounts = byCategory.map((c) => c.combos.filter((x) => x.fixed).length);
  const fixedTotal = fixedCounts.reduce((a, b) => a + b, 0);
  const freeAvail = available - fixedTotal;
  const freeTarget = Math.max(0, target - fixedTotal);
  const quotas = byCategory.map((c, i) => fixedCounts[i] + Math.min(c.combos.length - fixedCounts[i], Math.floor(freeTarget * (c.combos.length - fixedCounts[i]) / Math.max(1, freeAvail))));
  let rest = target - quotas.reduce((a, b) => a + b, 0);
  for (let i = 0; rest > 0; i = (i + 1) % byCategory.length) {
    if (quotas[i] < byCategory[i].combos.length) { quotas[i]++; rest--; }
  }

  const products = [];
  byCategory.forEach(({ cat, combos }, ci) => {
    const fixed = combos.filter((c) => c.fixed);
    const pool = shuffle(combos.filter((c) => !c.fixed), rnd);
    const picked = fixed.concat(pool.slice(0, Math.max(0, quotas[ci] - fixed.length)));
    // nice browsing order: brand, then product, then price
    picked.sort((a, b) => (a.brand || '').localeCompare(b.brand || '', 'ar') || (a.item || '').localeCompare(b.item || '', 'ar') || a.price - b.price);
    for (const c of picked) {
      const jitter = c.fixed ? 1 : 0.94 + rnd() * 0.14; // shops differ a little
      const price = c.fixed ? c.price : roundIQD(c.price * c.tier * jitter);
      const marginFactor = c.fixed ? 0.97 : 0.74 + rnd() * 0.14;
      const cost = Math.min(price, Math.max(50, Math.round(price * marginFactor / 50) * 50));
      let stock = 0;
      let minStock = 0;
      let expiry = '';
      if (opts.stock === 'demo') {
        stock = c.carton ? Math.floor(rndStock() * 15) : Math.floor(rndStock() * 120);
        minStock = c.carton ? 2 : 5;
        if (cat.perishable) {
          const d = new Date();
          d.setDate(d.getDate() + Math.floor(cat.perishable * (0.3 + rndStock() * 0.9)));
          expiry = d.toISOString().slice(0, 10);
        }
      }
      products.push({ barcode: inStoreBarcode(c.no), name: c.name, category: cat.category, price, cost, stock, minStock, expiry, unit: c.byWeight ? 'كغم' : '' });
    }
  });
  return { products, available };
}

// ---------- outputs ----------
function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeCsv(file, products) {
  const lines = ['barcode,name,category,price,cost,stock,min_stock,expiry_date,unit'];
  for (const p of products) {
    lines.push([p.barcode, p.name, p.category, p.price, p.cost, p.stock, p.minStock, p.expiry, p.unit].map(csvCell).join(','));
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8'); // BOM: Excel opens Arabic correctly
  const mb = (fs.statSync(file).size / 1024 / 1024).toFixed(1);
  console.log(`CSV written: ${file} (${products.length.toLocaleString('en-US')} products, ${mb} MB)`);
}

function seedDatabaseAt(dataDir, products) {
  process.env.SUPER_POS_DATA_DIR = dataDir;
  delete require.cache[require.resolve('../db/database')];
  const { initDatabase, getDb, closeDb } = require('../db/database');
  initDatabase();
  const db = getDb();
  const insCat = db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)');
  const getCat = db.prepare('SELECT id FROM categories WHERE name = ?');
  const insProd = db.prepare(`
    INSERT OR IGNORE INTO products (barcode, name, category_id, price, cost, stock, min_stock, expiry_date, by_weight)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const catIds = new Map();
  let inserted = 0;
  db.exec('BEGIN');
  try {
    for (const p of products) {
      if (!catIds.has(p.category)) {
        insCat.run(p.category);
        catIds.set(p.category, getCat.get(p.category).id);
      }
      const info = insProd.run(p.barcode, p.name, catIds.get(p.category), p.price, p.cost, p.stock, p.minStock, p.expiry, p.unit ? 1 : 0);
      if (info.changes > 0) inserted++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    closeDb();
    throw err;
  }
  const total = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  closeDb();
  console.log(`Seeded ${path.join(dataDir, 'data', 'super_pos.db')}: +${inserted.toLocaleString('en-US')} new | total products ${total.toLocaleString('en-US')}`);
}

// ---------- main ----------
if (require.main === module) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 20).join('\n'));
    process.exit(0);
  }
  const started = Date.now();
  const { products, available } = generateCatalog(opts);
  console.log(`Generated ${products.length.toLocaleString('en-US')} products in ${CATALOG.length} categories (from ${available.toLocaleString('en-US')} combinations) in ${Date.now() - started} ms`);
  if (opts.count > available) console.log(`Note: only ${available.toLocaleString('en-US')} combinations exist, so the catalog is capped there.`);

  if (opts.csv) {
    writeCsv(opts.csv, products);
  } else {
    const dirs = [];
    if (process.env.SUPER_POS_DATA_DIR) dirs.push(process.env.SUPER_POS_DATA_DIR);
    else {
      dirs.push(path.join(__dirname, '..'));
      if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'super-pos', 'super_pos_data'));
    }
    for (const d of dirs) seedDatabaseAt(d, products);
  }
}

module.exports = { generateCatalog, inStoreBarcode, ean13 };
