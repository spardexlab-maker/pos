#!/usr/bin/env node
// Spardex Cashier Pro — License key generator (FOR SPARDEX LAB ONLY — never ship with the app)
//
// Usage:
//   node scripts/license-keygen.js issue --key <private.pem> --mid XXXX-XXXX-XXXX-XXXX --name "اسم المتجر" [--terminals 2] [--days 365 | --exp 2027-12-31]
//   node scripts/license-keygen.js verify --mid XXXX-XXXX-XXXX-XXXX --license SPX1....
//   node scripts/license-keygen.js init --out <folder>      (creates a NEW key pair: requires rebuilding the app with the new public key)
//
// The private key file must stay secret. Anyone holding it can create valid licenses.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function args() {
  const out = { _: [] };
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) { out[a[i].slice(2)] = a[i + 1]; i++; } else out._.push(a[i]);
  }
  return out;
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function today(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function issue(opts) {
  if (!opts.key || !opts.mid || !opts.name) {
    console.error('مطلوب: --key <private.pem> --mid <Machine ID> --name "<اسم الزبون/المتجر>"');
    process.exit(1);
  }
  const mid = String(opts.mid).trim().toUpperCase();
  if (!/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(mid)) {
    console.error('Machine ID غير صحيح. الصيغة: XXXX-XXXX-XXXX-XXXX');
    process.exit(1);
  }
  const payload = {
    v: 1,
    mid,
    name: String(opts.name).trim(),
    terminals: Math.max(1, Number(opts.terminals) || 2),
    exp: opts.exp ? String(opts.exp) : (opts.days ? today(Number(opts.days)) : null),
    iat: today()
  };
  const privateKey = crypto.createPrivateKey(fs.readFileSync(opts.key));
  const body = `SPX1.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.sign(null, Buffer.from(body), privateKey);
  const key = `${body}.${b64url(sig)}`;
  console.log('\n=== مفتاح الترخيص ===\n');
  console.log(key);
  console.log('\nالزبون:', payload.name, '| الأجهزة:', payload.terminals, '| ينتهي:', payload.exp || 'دائم', '| Machine ID:', mid, '\n');
  return key;
}

function verify(opts) {
  process.env.SPARDEX_SKIP = '1';
  const { verifyKey } = require(path.join(__dirname, '..', 'lib', 'license'));
  console.log(verifyKey(opts.license, String(opts.mid || '').toUpperCase()));
}

function init(opts) {
  const dir = opts.out || path.join(require('os').homedir(), '.spardex-license');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'spardex-license-PRIVATE.pem');
  if (fs.existsSync(target)) {
    console.error(`يوجد مفتاح خاص مسبقاً: ${target} — لن يتم استبداله.`);
    process.exit(1);
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(target, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  console.log(`تم حفظ المفتاح الخاص في: ${target}`);
  console.log('ضع المفتاح العام التالي في lib/license.js (PUBLIC_KEY_PEM) ثم أعد بناء البرنامج:\n');
  console.log(publicKey.export({ type: 'spki', format: 'pem' }));
}

const o = args();
const cmd = o._[0];
if (cmd === 'issue') issue(o);
else if (cmd === 'verify') verify(o);
else if (cmd === 'init') init(o);
else {
  console.log('الأوامر: issue | verify | init — راجع أعلى الملف للتفاصيل');
}
