// Tutorial recorder: drives the real app in Chromium, with Arabic captions, a visible cursor and highlights.
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// Paths (override with env): ROOT = the app, WORK = scratch folder (demo data, output)
const ROOT = path.resolve(__dirname, '..', '..');
const SP = process.env.TUT_WORK || path.join(require('os').tmpdir(), 'spardex-tutorials');
const KEY = process.env.SPARDEX_PRIVATE_KEY || ''; // the license PRIVATE key (never commit it)
const OUT = path.join(SP, 'out');
const PORT = 3990;
const BASE = `http://127.0.0.1:${PORT}`;
const W = 1366;
const H = 768;

// Overlay injected in every page (before the app's own scripts)
const OVERLAY = () => {
  const css = `
  #tutLayer{position:fixed;inset:0;pointer-events:none;z-index:2147483646;font-family:'Cairo',Tahoma,sans-serif}
  #tutCap{position:fixed;left:50%;transform:translateX(-50%) translateY(10px);max-width:1040px;min-width:420px;
    background:rgba(6,10,22,.92);color:#fff;border-radius:16px;padding:14px 26px 16px;font-size:25px;font-weight:700;
    line-height:1.6;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.45);border-bottom:4px solid #0070FC;
    opacity:0;transition:opacity .35s,transform .35s;direction:rtl}
  #tutCap.show{opacity:1;transform:translateX(-50%) translateY(0)}
  #tutCap.bottom{bottom:62px} #tutCap.top{top:70px}
  #tutCap.side{left:18px;top:42%;transform:translateY(10px);min-width:0;width:400px;font-size:23px} #tutCap.side.show{transform:translateY(0)}
  #tutCap small{display:block;font-size:17px;font-weight:600;color:#9cc7ff;margin-top:2px}
  #tutCap kbd{display:inline-block;background:#0070FC;color:#fff;border-radius:7px;padding:0 10px;margin:0 3px;font-family:inherit;font-size:21px;box-shadow:0 3px 0 #00145C}
  #tutCursor{position:fixed;left:683px;top:384px;width:30px;height:30px;margin:-4px 0 0 -4px;transition:left .7s cubic-bezier(.4,.0,.2,1),top .7s cubic-bezier(.4,.0,.2,1);filter:drop-shadow(0 3px 4px rgba(0,0,0,.45))}
  #tutRing{position:fixed;border:3px solid #0070FC;border-radius:12px;box-shadow:0 0 0 6px rgba(0,112,252,.22),0 0 26px rgba(56,189,248,.65);opacity:0;transition:opacity .25s}
  #tutRing.show{opacity:1;animation:tutPulse 1s ease-in-out infinite}
  @keyframes tutPulse{50%{box-shadow:0 0 0 11px rgba(0,112,252,.12),0 0 34px rgba(56,189,248,.8)}}
  .tutRipple{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:rgba(0,112,252,.55);animation:tutRip .6s ease-out forwards}
  @keyframes tutRip{to{transform:scale(5);opacity:0}}
  #tutCard{position:fixed;inset:0;background:radial-gradient(1200px 600px at 70% 20%,#0d2a6b 0%,#00145C 45%,#090C12 100%);color:#fff;
    display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;opacity:0;transition:opacity .5s;direction:rtl;text-align:center}
  #tutCard.show{opacity:1}
  #tutCard img{width:110px;height:110px;margin-bottom:6px;filter:drop-shadow(0 10px 30px rgba(0,112,252,.5))}
  #tutCard .k{font-size:20px;color:#7fb6ff;font-weight:700;letter-spacing:.5px}
  #tutCard .t{font-size:50px;font-weight:800;line-height:1.3;max-width:1100px}
  #tutCard .s{font-size:24px;color:#cfe2ff;font-weight:600;max-width:1000px;line-height:1.7}
  #tutCard .f{position:absolute;bottom:34px;font-size:17px;color:#8aa3c7}
  #tutCard ul{list-style:none;padding:0;margin:8px 0 0;font-size:23px;line-height:2;color:#e6efff;font-weight:600}
  #tutCard ul li::before{content:'✔';color:#38BDF8;margin-left:10px}
  #tutStep{position:fixed;bottom:14px;left:14px;background:rgba(6,10,22,.85);color:#fff;border-radius:10px;padding:4px 14px;font-size:16px;font-weight:700;opacity:0;transition:opacity .3s;direction:rtl}
  #tutStep.show{opacity:1}
  #tutStep b{color:#38BDF8}
  `;
  const mount = () => {
    if (document.getElementById('tutLayer')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const layer = document.createElement('div'); layer.id = 'tutLayer';
    layer.innerHTML = `<div id="tutRing"></div><div id="tutCap" class="bottom"></div><div id="tutStep"></div>
      <svg id="tutCursor" viewBox="0 0 24 24"><path d="M3 2 L3 19 L8 14.5 L11.5 22 L14.5 20.6 L11 13.3 L17.5 13.3 Z" fill="#fff" stroke="#00145C" stroke-width="1.6" stroke-linejoin="round"/></svg><div id="tutCard"></div>`;
    document.body.appendChild(layer);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  window.__tut = {
    mount,
    cap(html, pos) { mount(); const c = document.getElementById('tutCap'); if (!html) { c.classList.remove('show'); return; } c.className = pos || 'bottom'; c.innerHTML = html; void c.offsetWidth; c.classList.add('show'); },
    step(txt) { mount(); const s = document.getElementById('tutStep'); s.innerHTML = txt || ''; s.classList.toggle('show', !!txt); },
    move(x, y) { mount(); const k = document.getElementById('tutCursor'); k.style.left = x + 'px'; k.style.top = y + 'px'; },
    ring(r) { mount(); const g = document.getElementById('tutRing'); if (!r) { g.classList.remove('show'); return; } Object.assign(g.style, { left: (r.x - 6) + 'px', top: (r.y - 6) + 'px', width: (r.width + 12) + 'px', height: (r.height + 12) + 'px' }); g.classList.add('show'); },
    ripple(x, y) { mount(); const d = document.createElement('div'); d.className = 'tutRipple'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.getElementById('tutLayer').appendChild(d); setTimeout(() => d.remove(), 700); },
    card(html) { mount(); const c = document.getElementById('tutCard'); if (!html) { c.classList.remove('show'); return; } c.innerHTML = html; void c.offsetWidth; c.classList.add('show'); },
    cardInstant(html) { mount(); const c = document.getElementById('tutCard'); c.style.transition = 'none'; c.innerHTML = html; c.classList.add('show'); void c.offsetWidth; c.style.transition = ''; }
  };
};

// Fake desktop bridge so the desktop-only screens (printer, network, setup wizard) can be shown
const DESKTOP = () => {
  const printer = { silent: false, name: 'XP-Q260 (80mm)', paperWidth: 80, copies: 1, autoPrint: true, openDrawer: true };
  window.spardexDesktop = {
    getInfo: () => ({ desktop: true, version: '2.9.0', platform: 'win32', mode: 'server', terminalName: localStorage.getItem('spardex_terminal_name') || 'كاشير 1', serverHost: '127.0.0.1', port: 4590, hostName: 'POS-MAIN', printer }),
    listPrinters: async () => [{ name: 'XP-Q260 (80mm)', isDefault: true }, { name: 'Microsoft Print to PDF', isDefault: false }],
    savePrinterSettings: async (p) => ({ ok: true, printer: p }),
    printHtml: async () => ({ ok: true }),
    openCashDrawer: async () => ({ ok: true }),
    selectFolder: async () => 'D:\\Spardex-Backups',
    openSetup: async () => ({ ok: true }),
    addFirewallRule: async () => ({ ok: true }),
    getConfig: async () => ({ config: null, defaults: { port: 4590 }, hostName: 'POS-MAIN', platform: 'win32', addresses: [{ address: '192.168.1.10' }] }),
    saveConfig: async () => { await new Promise((r) => setTimeout(r, 1500)); return { ok: true }; },
    discover: async () => { await new Promise((r) => setTimeout(r, 1600)); return [{ name: 'كاشير 1 (رئيسي)', address: '192.168.1.10', port: 4590, host_name: 'POS-MAIN', version: '2.9.0' }]; },
    testServer: async () => { await new Promise((r) => setTimeout(r, 700)); return { ok: true, data: { host_name: 'POS-MAIN', store_name: 'أسواق النخيل', version: '2.9.0' } }; },
    cancelSetup: async () => {}, retryConnect: async () => {}
  };
};

let serverProc = null;
function startServer(dataDir) {
  stopServer();
    serverProc = spawn('node', [path.join(ROOT, 'server.js')], {
    env: { ...process.env, SUPER_POS_DATA_DIR: dataDir, PORT: String(PORT), SPARDEX_TRIAL_MARKER: path.join(dataDir, 'mk.dat') },
    stdio: 'ignore'
  });
}
function stopServer() { if (serverProc) { serverProc.kill(); serverProc = null; } }
async function waitServer() {
  for (let i = 0; i < 50; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('server did not start');
}
function freshData(name, src = 'demo-clean') {
  const dir = path.join(SP, 'tutdata', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  execFileSync('cp', ['-r', path.join(SP, src), dir]);
  return dir;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readMs = (txt) => Math.max(2600, Math.min(7000, 900 + String(txt).replace(/<[^>]+>/g, '').length * 62));

class Tut {
  constructor(page) { this.page = page; this.cx = 683; this.cy = 384; this.n = 0; this.total = 0; }
  async ev(fn, ...a) { await this.page.evaluate(([f, args]) => window.__tut[f](...args), [fn, a]); }
  async card(html, ms = 3500) { await this.ev('card', html); await sleep(ms); }
  async hideCard() { await this.ev('card', null); await sleep(600); }
  async say(html, opts = {}) { await this.ev('cap', html, opts.pos || 'bottom'); await sleep(opts.ms || readMs(html)); }
  async clear() { await this.ev('cap', null); await sleep(250); }
  async step(label) { this.n++; await this.ev('step', `<b>${this.n}</b> • ${label}`); }
  async box(sel) {
    const loc = this.page.locator(sel).first();
    await loc.waitFor({ state: 'visible', timeout: 15000 });
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    return { loc, b: await loc.boundingBox() };
  }
  async moveTo(sel) {
    const { loc, b } = await this.box(sel);
    this.cx = b.x + b.width / 2; this.cy = b.y + b.height / 2;
    await this.ev('move', this.cx, this.cy);
    await sleep(750);
    return { loc, b };
  }
  // the app's own message box (e.g. "saved"): let it be seen, then press OK
  async ackAlert() {
    if (!(await this.page.isVisible('#alertModal').catch(() => false))) return;
    await sleep(1400);
    const ok = this.page.locator('#alertModal .btn-primary');
    const b = await ok.boundingBox();
    if (b) { await this.ev('move', b.x + b.width / 2, b.y + b.height / 2); await sleep(700); await this.ev('ripple', b.x + b.width / 2, b.y + b.height / 2); }
    await ok.click().catch(() => {});
    await sleep(600);
  }
  autoPos(b, opts) { return opts.pos || ((b.y + b.height / 2) > 470 ? 'top' : 'bottom'); }
  async point(sel, html, opts = {}) {
    const { b } = await this.moveTo(sel);
    await this.ev('ring', b);
    if (html) await this.say(html, { ...opts, pos: this.autoPos(b, opts) }); else await sleep(opts.ms || 900);
    await this.ev('ring', null);
  }
  async click(sel, html, opts = {}) {
    const { loc, b } = await this.moveTo(sel);
    await this.ev('ring', b);
    if (html) await this.say(html, { ms: opts.ms || readMs(html) * 0.8, pos: this.autoPos(b, opts) }); else await sleep(450);
    await this.ev('ripple', this.cx, this.cy);
    await loc.click({ force: !!opts.force });
    await this.ev('ring', null);
    await sleep(opts.after ?? 900);
    await this.ackAlert();
  }
  async type(sel, value, html, opts = {}) {
    const { loc, b } = await this.moveTo(sel);
    await this.ev('ring', b);
    if (html) await this.ev('cap', html, this.autoPos(b, opts));
    await loc.click();
    if (opts.clear !== false) await loc.fill('');
    await loc.pressSequentially(String(value), { delay: opts.delay || 85 });
    await sleep(html ? Math.max(900, readMs(html) - String(value).length * 85) : 600);
    await this.ev('ring', null);
  }
  async select(sel, value, html, opts = {}) {
    const { loc, b } = await this.moveTo(sel);
    await this.ev('ring', b);
    if (html) await this.ev('cap', html, this.autoPos(b, opts));
    await sleep(700);
    await loc.selectOption(value);
    await sleep(html ? readMs(html) : 900);
    await this.ev('ring', null);
  }
  async key(k, html, opts = {}) {
    if (html) await this.say(html, { ms: opts.ms || readMs(html) * 0.8, pos: opts.pos });
    await this.page.keyboard.press(k);
    await sleep(opts.after ?? 1000);
  }
  async scroll(sel, dy) { await this.page.locator(sel).first().evaluate((el, d) => el.scrollBy({ top: d, behavior: 'smooth' }), dy); await sleep(900); }
}

const intro = (num, title, sub) => `<img src="${BASE}/assets/logo.svg" onerror="this.style.display='none'"/><div class="k">Spardex Cashier Pro • شرح ${num}</div><div class="t">${title}</div><div class="s">${sub || ''}</div><div class="f">Spardex Lab • برمجيات تُبنى بعناية • واتساب 07883173489</div>`;
const outro = (title, points) => `<img src="${BASE}/assets/logo.svg" onerror="this.style.display='none'"/><div class="t" style="font-size:40px">${title}</div><ul>${points.map((p) => `<li>${p}</li>`).join('')}</ul><div class="f">للدعم: واتساب 07883173489 • www.spardexlab.site</div>`;

// Record one video. scene(t, page, ctx) does the work.
async function record(id, { data = 'demo-clean', setup, scene, login = true, url = BASE, user = 'admin', pass = '123456', terminal = 'كاشير 1', dark = false }) {
  const dir = freshData(id, data);
  if (setup) await setup(dir);
  startServer(dir);
  await waitServer();
  fs.mkdirSync(OUT, { recursive: true });
  const vdir = path.join(OUT, 'raw-' + id);
  fs.rmSync(vdir, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: vdir, size: { width: W, height: H } }, locale: 'ar-IQ' });
  await ctx.addInitScript(DESKTOP);
  // show what a real shop would see, not this machine's temp folders, host name and test ports
  const host = require('os').hostname();
  const winDir = 'C:\\Users\\Cashier\\AppData\\Roaming\\super-pos\\super_pos_data';
  const ipMap = { '127.0.0.1': '192.168.1.10', '127.0.0.2': '192.168.1.11', '::1': '192.168.1.10' };
  const clean = (v, k) => {
    if (typeof v === 'string') {
      if (v.startsWith(dir)) return winDir + v.slice(dir.length).replace(/\//g, '\\');
      if (/^\/(tmp|home|root|var)\//.test(v)) return winDir + '\\backups';
      if (v === host) return 'POS-MAIN';
      if (ipMap[v]) return ipMap[v];
      if (/^(192\.0\.2\.|10\.|172\.)/.test(v)) return '192.168.1.10';
      return v.replace(':' + PORT, ':4590');
    }
    if (typeof v === 'number' && k === 'port' && v === PORT) return 4590;
    if (Array.isArray(v)) return v.map((x) => clean(x));
    if (v && typeof v === 'object') { const o = {}; for (const [kk, vv] of Object.entries(v)) o[kk] = clean(vv, kk); return o; }
    return v;
  };
  await ctx.route(/\/api\/(settings|backups|network|health|license)(\?|\/|$)/, async (route) => {
    if (route.request().method() !== 'GET' || /download/.test(route.request().url())) return route.continue();
    const resp = await route.fetch();
    let body = await resp.text();
    try { body = JSON.stringify(clean(JSON.parse(body))); } catch { /* not json */ }
    await route.fulfill({ response: resp, body });
  });
  await ctx.addInitScript(OVERLAY);
  await ctx.addInitScript(([term, dk]) => {
    localStorage.setItem('spardex_terminal_name', term);
    localStorage.setItem('super_pos_dark', dk ? '1' : '0');
  }, [terminal, dark]);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t = new Tut(page);
  await page.goto(url);
  await page.waitForFunction(() => window.__tut && document.getElementById('tutLayer'));
  if (login) {
    // login happens hidden under the title card; the scene shows it again where useful
    await page.waitForSelector('#loginForm', { state: 'visible' });
  }
  const t0 = Date.now();
  try {
    await scene(t, page, { login: async (show) => doLogin(t, page, user, pass, show) });
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, `fail-${id}.png`) });
    throw e;
  } finally {
    const video = page.video();
    await ctx.close();
    await browser.close();
    stopServer();
    const raw = await video.path();
    const mp4 = path.join(OUT, `${id}.mp4`);
    // drop the first frames (blank page before the title card) and encode for phones/WhatsApp
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '0.6', '-i', raw, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', mp4]);
    fs.rmSync(vdir, { recursive: true, force: true });
    console.log(`${id}: ${((Date.now() - t0) / 1000).toFixed(0)}s  ${(fs.statSync(mp4).size / 1048576).toFixed(1)} MB${errors.length ? '  PAGE ERRORS: ' + errors.join(' | ') : ''}`);
  }
}

async function doLogin(t, page, user, pass, show) {
  if (show) {
    await t.type('#loginUsername', user, 'اكتب <b>اسم المستخدم</b>');
    await t.type('#loginPassword', pass, 'واكتب <b>كلمة المرور</b>');
    await t.click('#loginSubmitBtn', 'واضغط <b>دخول</b>');
  } else {
    await page.fill('#loginUsername', user); await page.fill('#loginPassword', pass); await page.click('#loginSubmitBtn');
  }
  await page.waitForSelector('#appShell', { state: 'visible' });
  await page.waitForSelector('#alertModal:not(.hidden), #shiftOpenBtn', { timeout: 3500 }).catch(() => {});
  await sleep(600);
  // close the weak-password reminder if it shows
  if (await page.isVisible('#alertModal')) {
    if (show) {
      await t.say('تنبيه أمني: البرنامج يذكّرك إذا بعدك تستخدم الرمز الافتراضي 123456 — <b>غيّره من شاشة المستخدمين</b>', { pos: 'top', ms: 5200 });
      await t.click('#alertModal .btn-primary', null, { after: 600 });
    } else { await page.locator('#alertModal .btn-primary').click().catch(() => {}); await sleep(300); }
  }
  // open the shift if the terminal has none
  if (await page.isVisible('#shiftOpenBtn')) {
    if (show) {
      await t.say('أول دخول بكل يوم يطلب <b>فتح وردية</b>: اكتب المبلغ اللي بالدرج (الفكة) واضغط فتح', { ms: 4200 });
      await t.type('#shiftOpeningCash', '50000');
      await t.click('#shiftOpenBtn', 'فتح الوردية وبدء البيع');
    } else {
      await page.fill('#shiftOpeningCash', '50000'); await page.click('#shiftOpenBtn');
    }
    await sleep(800);
  }
}

module.exports = { record, intro, outro, sleep, BASE, SP, OUT, ROOT, KEY };
