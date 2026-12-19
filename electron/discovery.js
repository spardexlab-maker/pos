// Automatic discovery of the main computer (server) on the local network (UDP broadcast),
// plus a small HTTP health check used to verify a server address.
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const { DISCOVERY_PORT } = require('./config');

const MAGIC = 'SPARDEX_DISCOVER_V1';
const APP_ID = 'spardex-cashier-pro';

function lanAddresses() {
  const list = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) list.push({ name, address: a.address, netmask: a.netmask });
    }
  }
  return list;
}

function broadcastAddress(address, netmask) {
  const ip = address.split('.').map(Number);
  const mask = netmask.split('.').map(Number);
  return ip.map((b, i) => (b | (~mask[i] & 255))).join('.');
}

// Runs on the main computer: answers "who is the server?" questions from cashier terminals
function startResponder(getInfo) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('message', (msg, rinfo) => {
    if (msg.toString().trim() !== MAGIC) return;
    const reply = Buffer.from(JSON.stringify({ app: APP_ID, ...getInfo() }));
    sock.send(reply, rinfo.port, rinfo.address);
  });
  sock.on('error', (err) => {
    console.error('Discovery responder error:', err.message);
    try { sock.close(); } catch { /* ignore */ }
  });
  sock.bind(DISCOVERY_PORT, '0.0.0.0');
  return sock;
}

// Runs on a cashier terminal: broadcast a question and collect all servers that answer
function discover(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => {
      try { sock.close(); } catch { /* ignore */ }
      resolve([...found.values()]);
    };
    sock.on('message', (msg, rinfo) => {
      try {
        const data = JSON.parse(msg.toString());
        if (data.app !== APP_ID) return;
        found.set(rinfo.address, { ...data, address: rinfo.address });
      } catch { /* ignore */ }
    });
    sock.on('error', finish);
    sock.bind(0, () => {
      try { sock.setBroadcast(true); } catch { /* ignore */ }
      const targets = new Set(['255.255.255.255']);
      for (const a of lanAddresses()) {
        try { targets.add(broadcastAddress(a.address, a.netmask)); } catch { /* ignore */ }
      }
      const msg = Buffer.from(MAGIC);
      const sendAll = () => {
        for (const t of targets) sock.send(msg, DISCOVERY_PORT, t, () => {});
      };
      sendAll();
      setTimeout(sendAll, 700);
      setTimeout(finish, timeoutMs);
    });
  });
}

// GET http://host:port/api/health  ->  resolves { ok, data } (never rejects)
function checkServer(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/api/health', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve(data && data.app === APP_ID ? { ok: true, data } : { ok: false, error: 'العنوان لا يعود لبرنامج Spardex Cashier Pro' });
        } catch {
          resolve({ ok: false, error: 'رد غير صالح من الجهاز' });
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'انتهت مهلة الاتصال (الجهاز لا يرد)' }); });
    req.on('error', (err) => {
      const map = {
        ECONNREFUSED: 'الجهاز موجود لكن البرنامج لا يعمل عليه كجهاز رئيسي',
        EHOSTUNREACH: 'لا يمكن الوصول للجهاز (تحقق من الشبكة)',
        ENETUNREACH: 'لا يوجد اتصال بالشبكة',
        ENOTFOUND: 'اسم الجهاز غير موجود على الشبكة'
      };
      resolve({ ok: false, error: map[err.code] || err.message });
    });
  });
}

module.exports = { startResponder, discover, checkServer, lanAddresses };
