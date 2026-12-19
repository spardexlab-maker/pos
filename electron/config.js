// Terminal configuration (which role this computer plays on the shop network).
// Stored next to the database folder so it survives app updates:
//   %APPDATA%\super-pos\super_pos_data\terminal-config.json
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 4590;          // TCP port of the main computer (server)
const DISCOVERY_PORT = 4591;        // UDP port used to auto-find the main computer

function configPath() {
  return path.join(process.env.SUPER_POS_DATA_DIR, 'terminal-config.json');
}

function normalize(cfg) {
  const mode = cfg && (cfg.mode === 'client' ? 'client' : cfg.mode === 'server' ? 'server' : null);
  if (!mode) return null;
  const port = Number(cfg.port);
  return {
    mode,
    terminalName: String(cfg.terminalName || (mode === 'server' ? 'الكاشير الرئيسي' : 'كاشير 2')).trim().slice(0, 40),
    serverHost: String(cfg.serverHost || '').trim(),
    serverHostName: String(cfg.serverHostName || '').trim(),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT
  };
}

function load() {
  try {
    return normalize(JSON.parse(fs.readFileSync(configPath(), 'utf8')));
  } catch {
    return null;
  }
}

function save(cfg) {
  const clean = normalize(cfg);
  if (!clean) throw new Error('إعدادات غير صالحة');
  if (clean.mode === 'client' && !clean.serverHost) throw new Error('يرجى إدخال عنوان الجهاز الرئيسي');
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(clean, null, 2), 'utf8');
  return clean;
}

module.exports = { DEFAULT_PORT, DISCOVERY_PORT, load, save, normalize, configPath };
