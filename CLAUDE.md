# CLAUDE.md — Project Handoff & Engineering Guide

This file provides complete context for **Claude** (or any developer) taking over **Spardex Cashier Pro** (`v2.2.0`) by **Spardex Lab LLC**.

---

## 1. Brand & Company Identity
- **App Name:** `Spardex Cashier Pro`
- **Version:** `2.2.0`
- **Company:** `Spardex Lab LLC` (`شركة سباردكس لاب للحلول البرمجية`)
- **Tagline:** `برمجيات تُبنى بعناية` / `Software, thoughtfully built.`
- **Website:** `https://www.spardexlab.site/`
- **Support WhatsApp:** `+964 788 317 3489` (`https://wa.me/9647883173489`)
- **Email:** `info@spardexlab.site`
- **Official Logo Assets:**
  - SVG: `assets/logo.svg` & `public/assets/logo.svg` (Colors: Electric Cobalt `#0070FC`, Deep Navy `#00145C`)
  - Windows Icons: `assets/icon.png` (256×256) & `assets/icon.ico`
- **UI Palette:** Deep Obsidian Navy (`#090C12`), Royal Navy (`#00145C`), Electric Blue (`#0070FC`), Violet (`#6366F1`), Sky Cyan (`#38BDF8`), full Light & Obsidian Dark Mode, 100% Arabic RTL (`dir="rtl"`), Touch-Screen friendly.

---

## 2. Tech Stack & Architecture
- **Runtime:** Node.js v24 (uses built-in `node:sqlite` `DatabaseSync` — zero native C++ rebuilds required!)
- **Backend:** Express (`server.js`), `bcryptjs`, `multer`.
  - Exports `{ app, startServer, runExitBackupIfEnabled }` so Electron runs Express in-process on an ephemeral localhost port (`127.0.0.1:0`).
- **Desktop Wrapper:** Electron v45 + `electron-builder` (NSIS installer target, `oneClick: false`, `allowToChangeInstallationDirectory: true`).
  - `electron/main.js`: launches embedded Express server, opens maximized `BrowserWindow`, handles `dialog:selectFolder` IPC, opens external links via `shell.openExternal`, and runs `runExitBackupIfEnabled()` on `window-all-closed`.
  - `electron/preload.js`: exposes `window.spardexDesktop.selectFolder()`.
- **Frontend:** Vanilla HTML/CSS/JS under `public/` (`Chart.js` + `JsBarcode` via CDN).

---

## 3. Database Schema & Upgrade Safety (`db/database.js`)
- **Live Packaged DB Path:** `%APPDATA%\super-pos\super_pos_data\data\super_pos.db`
  - **CRITICAL:** Keep `SUPER_POS_DATA_DIR` pointing to `path.join(app.getPath('appData'), 'super-pos', 'super_pos_data')` in `electron/main.js` so existing customer installations never lose data when upgrading to newer versions!
- **Safe Migrations:** Uses `CREATE TABLE IF NOT EXISTS` and `ensureColumn(conn, table, column, def)`. Never drop/overwrite user tables on upgrade.
- **14 Tables:**
  1. `settings` (store info, `currency_symbol` default `د.ع`, `hide_decimals` default `true`, `enable_sound`, `expiry_alert_days`, `auto_backup_enabled` default `true`, `backup_path`, `last_auto_backup`)
  2. `users` (default seeded `admin` / `123456`, JSON `permissions`: `pos`, `products`, `expenses`, `reports`, `users`, `settings`)
  3. `categories`
  4. `suppliers`
  5. `products` (includes `min_stock`, `expiry_date`, `image`)
  6. `product_variants`
  7. `stock_movements`
  8. `sales` (includes `paid_amount`, `change_amount`, `status`: `مكتمل` / `مرتجع جزئي` / `مرتجع كلي`)
  9. `sale_items` (includes `returned_qty`)
  10. `sales_returns`
  11. `held_carts`
  12. `expenses` (daily expenses by category)
  13. `activity_logs`
  14. `backups` (auto-retains last 30 automatic backups, supports external `.db` restore with automatic safety snapshot first)

---

## 4. Key Files Map
| Path | Purpose |
| :--- | :--- |
| `server.js` | Complete REST API (Auth, Alerts, Categories, Suppliers, Products, CSV Import, Sales, Returns, Expenses, Reports, Users, Settings, Backups & External Restore) |
| `db/database.js` | SQLite initialization, WAL mode, safe column migrations, default settings & admin seed |
| `electron/main.js` | Electron desktop lifecycle, embedded server boot, folder picker IPC, auto-backup on exit |
| `electron/preload.js` | Context-isolated bridge (`window.spardexDesktop.selectFolder`) |
| `public/index.html` | Full RTL Arabic UI (Splash, Login, Sidebar, Topbar + Alerts Bell, 6 Views + all Modals + About Spardex Lab modal) |
| `public/css/style.css` | Spardex Lab modern tech theme, Dark Mode, bottom invoice tabs, touch-screen polish, 80mm receipt & barcode print CSS |
| `public/js/api.js` | Auth fetch wrapper, IQD currency formatter (`fmt`), Web Audio beep (`playBeep`), expiry badges, 80mm receipt renderer |
| `public/js/app.js` | Splash, Login, Permissions, Navigation, Dark Mode, Alerts Bell, Keyboard shortcuts (`F2`, `F4`, `F9`, `Esc`) |
| `public/js/pos.js` | Multi-tab bottom invoice bar (`localStorage`), paginated product grid (60/page for 10k products), variant picker, quick IQD cash denominations, checkout |
| `public/js/products.js` | Categories/Products/Suppliers CRUD, paginated table (50/page), auto-barcode gen, JsBarcode sticker printing, CSV bulk import, stock adjustments |
| `public/js/expenses.js` | Daily Expenses CRUD + Today/Month/Filtered summaries |
| `public/js/reports.js` | 7 report tabs, Chart.js line & doughnut charts, True Net Profit (`sales_profit - expenses`), Invoice inspection, Partial/Full Sales Returns, CSV export & PDF print |
| `public/js/users.js` | Users CRUD, granular permissions, cashier performance stats modal |
| `public/js/settings.js` | Store info/logo, currency/sound/expiry config, instant backup, native folder browse, auto-backup config, external `.db` restore |
| `scripts/seed-iraq-10000.js` | Generates & seeds 10,000 realistic Iraqi supermarket products across 20 categories with 2025/2026 IQD pricing |

---

## 5. Hardware Target & Commercial Context (Iraq)
- Target hardware bundle sold by Spardex Lab LLC:
  - Touch POS All-in-One (`AW-POS 1563`, Core i5 7th Gen, 8GB RAM, 256GB SSD, 15" Touch, Windows 64-bit)
  - Thermal Printer: `Xprinter XP-Q260` (80mm, USB + LAN, Auto-Cutter, RJ11 Cash Drawer port)
  - Barcode Scanner: `HENEX H1000` (USB 1D + 2D + QR Code)
- **Note on Offline Assets:** Currently `Chart.js` and `JsBarcode` are loaded from jsDelivr CDN in `public/index.html`, and `Cairo` font from Google Fonts. For 100% air-gapped offline environments, bundling `chart.umd.min.js` and `JsBarcode.all.min.js` locally into `public/vendor/` is a quick recommended improvement.

---

## 6. Recommended Next Features (Roadmap)
1. **Silent Direct Thermal Printing (`Silent Print`):** Use Electron `webContents.print({ silent: true, printBackground: true, deviceName })` + `getPrintersAsync()` in Settings so pressing `F9` prints & cuts immediately on `Xprinter 260` in < 0.5s with zero print dialog (support `80mm` & `58mm` + cash drawer kick).
2. **Bundle `Chart.js` & `JsBarcode` locally** in `public/vendor/` so charts and barcode stickers work even on machines with zero internet access.
3. **Customers & Credit/Debt Ledger (`العملاء والديون / الآجل`):** Credit sales, partial/full debt repayments, payment receipts, customer statements.
4. **Shift Management & Cash Drawer Z-Report (`الورديات وجرد الصندوق`).**
5. **Dual Currency (`IQD + USD`)** with daily exchange rate.
6. **Hardware-Bound License Activation (`Machine ID` + Key Generator)** for commercial distribution.
