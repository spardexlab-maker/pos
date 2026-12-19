// Silent (no dialog) printing to the thermal receipt printer + cash drawer kick.
const { BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const MM_TO_PX = 96 / 25.4;

// Waits for fonts and images, then returns the document height in CSS pixels
const MEASURE_JS = `
  (async () => {
    try { await document.fonts.ready; } catch (e) {}
    await Promise.all([...document.images].map((i) => i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); })));
    return Math.ceil(document.body.getBoundingClientRect().height);
  })()
`;

/**
 * Print a complete HTML document silently.
 * opts: { printerName, paperWidth (80|58), copies }
 * Set env SPARDEX_PRINT_TO_PDF=<folder> to save a PDF instead of printing (testing without a printer).
 */
async function printHtml(html, opts = {}) {
  const paperWidth = Number(opts.paperWidth) === 58 ? 58 : 80;
  const file = path.join(os.tmpdir(), `spardex-print-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.html`);
  fs.writeFileSync(file, html, 'utf8');
  const win = new BrowserWindow({
    show: false,
    width: Math.round(paperWidth * MM_TO_PX),
    height: 800,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const cleanup = () => {
    try { if (!win.isDestroyed()) win.destroy(); } catch { /* ignore */ }
    fs.unlink(file, () => {});
  };
  try {
    await win.loadFile(file);
    const heightPx = await win.webContents.executeJavaScript(MEASURE_JS, true);
    const pageSize = {
      width: paperWidth * 1000, // microns
      height: Math.max(40000, Math.ceil(heightPx / MM_TO_PX * 1000) + 4000)
    };

    if (process.env.SPARDEX_PRINT_TO_PDF) {
      const pdf = await win.webContents.printToPDF({
        printBackground: true,
        margins: { marginType: 'none' },
        pageSize: { width: pageSize.width / 25400, height: pageSize.height / 25400 }
      });
      fs.mkdirSync(process.env.SPARDEX_PRINT_TO_PDF, { recursive: true });
      const out = path.join(process.env.SPARDEX_PRINT_TO_PDF, `print-${Date.now()}.pdf`);
      fs.writeFileSync(out, pdf);
      cleanup();
      return { ok: true, pdf: out, heightPx };
    }

    return await new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        resolve({ ok: false, error: 'انتهت مهلة الطباعة — تأكد أن الطابعة متصلة وتعمل' });
      }, 25000);
      win.webContents.print({
        silent: true,
        printBackground: true,
        deviceName: opts.printerName || undefined,
        copies: Math.min(3, Math.max(1, Number(opts.copies) || 1)),
        margins: { marginType: 'none' },
        pageSize
      }, (success, reason) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cleanup();
        resolve(success ? { ok: true } : { ok: false, error: reason || 'فشل الطباعة' });
      });
    });
  } catch (err) {
    cleanup();
    return { ok: false, error: err.message };
  }
}

// ESC/POS "open cash drawer" pulse (ESC p 0 25 250) sent RAW to the Windows printer queue.
// The drawer is plugged into the printer's RJ11 port (Xprinter XP-Q260).
const DRAWER_PS = `
param([string]$printer)
$code = @"
using System;
using System.Runtime.InteropServices;
public class SpardexRawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool OpenPrinter(string src, out IntPtr h, IntPtr pd);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool StartDocPrinter(IntPtr h, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool WritePrinter(IntPtr h, byte[] b, int c, out int w);
  public static bool Send(string p, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(p, out h, IntPtr.Zero)) return false;
    DOCINFO di = new DOCINFO(); di.pDocName = "Spardex Cash Drawer"; di.pDataType = "RAW";
    bool ok = false;
    if (StartDocPrinter(h, 1, di)) {
      if (StartPagePrinter(h)) { int w; ok = WritePrinter(h, bytes, bytes.Length, out w); EndPagePrinter(h); }
      EndDocPrinter(h);
    }
    ClosePrinter(h);
    return ok;
  }
}
"@
Add-Type -TypeDefinition $code
$bytes = [byte[]](0x1B, 0x70, 0x00, 0x19, 0xFA)
if ([SpardexRawPrint]::Send($printer, $bytes)) { exit 0 } else { exit 1 }
`;

function openCashDrawer(printerName) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ ok: false, error: 'فتح الدرج متاح على ويندوز فقط' });
    if (!printerName) return resolve({ ok: false, error: 'اختر الطابعة أولاً' });
    const file = path.join(os.tmpdir(), 'spardex-drawer.ps1');
    try { fs.writeFileSync(file, DRAWER_PS, 'utf8'); } catch (err) { return resolve({ ok: false, error: err.message }); }
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, '-printer', printerName],
      { windowsHide: true, timeout: 20000 },
      (err) => resolve(err ? { ok: false, error: 'تعذّر إرسال أمر فتح الدرج للطابعة' } : { ok: true }));
  });
}

module.exports = { printHtml, openCashDrawer };
