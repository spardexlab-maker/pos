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

// Receipt printer settings are per computer (each cashier has its own printer)
function normalizePrinter(p) {
  p = p || {};
  return {
    silent: p.silent === true,                 // print directly without the print dialog
    name: String(p.name || ''),                // Windows printer name ('' = default printer)
    paperWidth: Number(p.paperWidth) === 58 ? 58 : 80,
    // v2.10.3: how many mm narrower than the printer's printable width (72 mm on 80 mm paper) to draw,
    // for printers whose driver still cuts the right edge
    printNarrow: [0, 4, 8].includes(Number(p.printNarrow)) ? Number(p.printNarrow) : 0,
    copies: Math.min(3, Math.max(1, Number(p.copies) || 1)),
    autoPrint: p.autoPrint !== false,          // print automatically after each sale (F9)
    openDrawer: p.openDrawer === true          // kick the cash drawer after cash sales
  };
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
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT,
    printer: normalizePrinter(cfg.printer)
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

module.exports = { DEFAULT_PORT, DISCOVERY_PORT, load, save, normalize, normalizePrinter, configPath };
