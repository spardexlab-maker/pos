// ==================== LICENSE (hardware-bound activation) ====================
// A license key is a JSON payload signed with Spardex Lab's PRIVATE Ed25519 key.
// The app only holds the PUBLIC key below, so keys cannot be forged or edited.
// Key format:  SPX1.<base64url(payload JSON)>.<base64url(signature)>
// Payload:     { v: 1, mid: "XXXX-XXXX-XXXX-XXXX", name: "customer / store", terminals: 2, exp: "YYYY-MM-DD" | null, iat: "YYYY-MM-DD" }
// Keys are generated with scripts/license-keygen.js or tools/license-generator.html (private key required).
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAe6YWifrJotJ+0b2qkqTU+K9ubCD+xCXIbjGkR8fs7vc=
-----END PUBLIC KEY-----`;

const TRIAL_DAYS = 14;
const TRIAL_TERMINALS = 2;

let cachedMachineId = null;

// Stable per-computer identifier (Windows MachineGuid; Linux machine-id; fallback hostname+MAC)
function rawMachineSource() {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], {
        encoding: 'utf8', windowsHide: true, timeout: 5000
      });
      const m = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/);
      if (m) return `win:${m[1].toLowerCase()}`;
    } catch { /* fall through */ }
  }
  for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      const v = fs.readFileSync(f, 'utf8').trim();
      if (v) return `linux:${v}`;
    } catch { /* ignore */ }
  }
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 });
      const m = out.match(/"IOPlatformUUID" = "([^"]+)"/);
      if (m) return `mac:${m[1]}`;
    } catch { /* ignore */ }
  }
  const macs = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && !a.internal && a.mac && a.mac !== '00:00:00:00:00:00')
    .map((a) => a.mac).sort();
  return `host:${os.hostname()}|${macs[0] || ''}`;
}

function getMachineId() {
  if (cachedMachineId) return cachedMachineId;
  const hash = crypto.createHash('sha256').update(`spardex-cashier-pro|${rawMachineSource()}`).digest('hex').toUpperCase();
  cachedMachineId = `${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}`;
  return cachedMachineId;
}

function b64urlDecode(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---------- trial / clock guard ----------
// The first-use date and the latest date ever seen are also kept OUTSIDE the database, signed with
// this computer's ID. So deleting the database, restoring an old backup or moving the Windows clock
// back does not restart the trial or stretch a license's expiry date.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function markerPaths() {
  if (process.env.SPARDEX_TRIAL_MARKER) return [process.env.SPARDEX_TRIAL_MARKER];
  if (process.platform === 'win32') {
    return [
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'SpardexLab', 'spx-cache.dat'),
      path.join(process.env.LOCALAPPDATA || os.homedir(), 'SpardexLab', 'spx-cache.dat')
    ];
  }
  return [path.join(os.homedir(), '.spardex', 'spx-cache.dat')];
}
function markerSig(s, l) {
  return crypto.createHmac('sha256', `spx-clock-v1|${getMachineId()}`).update(`${s}|${l}`).digest('hex').slice(0, 32);
}
function readMarkers() {
  let s = null;
  let l = null;
  for (const f of markerPaths()) {
    try {
      const m = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!DATE_RE.test(m.s) || !DATE_RE.test(m.l) || m.h !== markerSig(m.s, m.l)) continue; // edited by hand: ignored
      if (!s || m.s < s) s = m.s;
      if (!l || m.l > l) l = m.l;
    } catch { /* missing or unreadable */ }
  }
  return { s, l };
}
function writeMarkers(s, l) {
  const body = JSON.stringify({ s, l, h: markerSig(s, l) });
  for (const f of markerPaths()) {
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); } catch { /* best effort */ }
  }
}
let clockCache = null;
// Returns { start: first-use date, today: max(real today, latest date seen) }
function guardedClock(dbTrialStart) {
  const real = todayStr();
  if (clockCache && clockCache.real === real && clockCache.db === dbTrialStart && Date.now() - clockCache.at < 60000) return clockCache.value;
  const m = readMarkers();
  const starts = [m.s, DATE_RE.test(dbTrialStart || '') ? dbTrialStart : null, real].filter(Boolean).sort();
  const start = starts[0];
  const today = [m.l, real].filter(Boolean).sort().pop();
  if (m.s !== start || m.l !== today) writeMarkers(start, today);
  const value = { start, today, clockBack: real < today };
  clockCache = { real, db: dbTrialStart, at: Date.now(), value };
  return value;
}

// Returns { ok, payload } or { ok: false, error }
function verifyKey(key, machineId = getMachineId(), today = todayStr()) {
  const clean = String(key || '').replace(/\s+/g, '');
  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== 'SPX1') return { ok: false, error: 'صيغة مفتاح الترخيص غير صحيحة' };
  let payload;
  try {
    const sig = b64urlDecode(parts[2]);
    const valid = crypto.verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), PUBLIC_KEY_PEM, sig);
    if (!valid) return { ok: false, error: 'مفتاح الترخيص غير صالح (توقيع خاطئ)' };
    payload = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, error: 'مفتاح الترخيص غير صالح' };
  }
  if (payload.v !== 1) return { ok: false, error: 'إصدار مفتاح غير مدعوم' };
  if (String(payload.mid).toUpperCase() !== machineId) {
    return { ok: false, error: `هذا المفتاح مخصص لجهاز آخر (${payload.mid}) وليس لهذا الجهاز (${machineId})` };
  }
  if (payload.exp && String(payload.exp) < today) {
    return { ok: false, error: `انتهت صلاحية الترخيص بتاريخ ${payload.exp}`, payload, expired: true };
  }
  return { ok: true, payload };
}

function daysBetween(a, b) {
  return Math.floor((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
}

// settings = getAllSettings() of the database
function getStatus(settings) {
  const machine_id = getMachineId();
  const clock = guardedClock(settings.trial_started);
  const base = { machine_id, trial_days: TRIAL_DAYS };
  if (clock.clockBack) base.clock_warning = `تاريخ الجهاز (${todayStr()}) أقدم من آخر تاريخ استُخدم فيه البرنامج (${clock.today}). صحّح تاريخ ويندوز.`;
  if (settings.license_key) {
    const v = verifyKey(settings.license_key, machine_id, clock.today);
    if (v.ok) {
      const p = v.payload;
      return {
        ...base,
        state: 'licensed',
        licensed_to: p.name || '',
        terminals: Number(p.terminals) || 1,
        expires: p.exp || null,
        days_left: p.exp ? Math.max(0, daysBetween(clock.today, p.exp)) : null
      };
    }
    base.error = v.error;
  }
  const used = Math.max(0, daysBetween(clock.start, clock.today));
  const left = TRIAL_DAYS - used;
  return {
    ...base,
    state: left > 0 ? 'trial' : 'expired',
    days_left: Math.max(0, left),
    terminals: TRIAL_TERMINALS,
    licensed_to: '',
    expires: null
  };
}

module.exports = { getMachineId, verifyKey, getStatus, TRIAL_DAYS, TRIAL_TERMINALS };
