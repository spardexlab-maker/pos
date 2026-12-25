# CLAUDE.md — Project Handoff & Engineering Guide

This file provides complete context for **Claude** (or any developer) taking over **Spardex Cashier Pro** (`v2.11.2`) by **Spardex Lab LLC**.

---

## 1. Brand & Company Identity
- **App Name:** `Spardex Cashier Pro`
- **Version:** `2.11.2`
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
  - Exports `{ app, startServer, runExitBackupIfEnabled }`. `startServer(port, host)`: Electron runs Express in-process on `0.0.0.0:4590` (main computer) so other cashier terminals on the LAN can connect. `npm run server` listens on `0.0.0.0:3000`.
- **Desktop Wrapper:** Electron v45 + `electron-builder` (NSIS installer target, `oneClick: false`, `allowToChangeInstallationDirectory: true`).
  - `electron/main.js`: single-instance lock; reads `terminal-config.json`; first run → `electron/ui/setup.html` wizard. **server** mode = start embedded Express on `0.0.0.0:<port>` + UDP discovery responder, load `http://127.0.0.1:<port>`. **client** mode = health-check `http://<serverHost>:<port>` (auto re-discover if the IP changed), load it, or show `electron/ui/offline.html` (auto-retry). Exit backup on `will-quit`/`window-all-closed` (server mode only). Elevated `netsh` firewall rule helper. `SPARDEX_NO_RELAUNCH=1` disables self-relaunch (tests only).
  - `electron/config.js`: terminal config `{ mode: server|client, terminalName, serverHost, serverHostName, port }` stored in `%APPDATA%\super-pos\super_pos_data\terminal-config.json`. Default TCP port `4590`, UDP discovery port `4591`.
  - `electron/discovery.js`: UDP broadcast discovery (`SPARDEX_DISCOVER_V1`) + `GET /api/health` check.
  - `electron/preload.js`: exposes `window.spardexDesktop` (`getInfo` [sync], `selectFolder`, `getConfig`, `saveConfig`, `discover`, `testServer`, `openSetup`, `cancelSetup`, `retryConnect`, `addFirewallRule`).
- **Frontend:** Vanilla HTML/CSS/JS under `public/`. `Chart.js`, `JsBarcode` and the Cairo variable font are bundled in `public/vendor/` (fully offline).

### Multi-terminal (LAN) model — v2.3.0
- One **main computer** owns the SQLite DB; other terminals are thin clients that load the UI from it over HTTP. `node:sqlite` is synchronous, so every request runs atomically (no races between terminals); sales/returns use `BEGIN IMMEDIATE`.
- Each request carries `X-Terminal-Name` (URL-encoded). Sales store `terminal_name`; checkout sends a `client_ref` UUID (unique index) so a retried/double-clicked checkout returns the same invoice instead of a duplicate.
- **Live sync:** `GET /api/events` (Server-Sent Events, token in query). Events: `stock` (absolute stock values with a monotonic `seq`), `catalog`, `settings`, `reload` (after DB restore), `terminals`, `ping`. Client: `public/js/live.js` (status chip, offline banner, auto-reconnect via `/api/health`).
- Sessions are persisted in the `sessions` table (survive server restarts). `GET /api/network/status` lists connected terminals.

---

## 3. Database Schema & Upgrade Safety (`db/database.js`)
- **Live Packaged DB Path:** `%APPDATA%\super-pos\super_pos_data\data\super_pos.db`
  - **CRITICAL:** Keep `SUPER_POS_DATA_DIR` pointing to `path.join(app.getPath('appData'), 'super-pos', 'super_pos_data')` in `electron/main.js` so existing customer installations never lose data when upgrading to newer versions!
- **Safe Migrations:** Uses `CREATE TABLE IF NOT EXISTS` and `ensureColumn(conn, table, column, def)`. Never drop/overwrite user tables on upgrade.
- **17 Tables:**
  1. `settings` (store info, `currency_symbol` default `د.ع`, `hide_decimals` default `true`, `enable_sound`, `expiry_alert_days`, `auto_backup_enabled` default `true`, `backup_path`, `last_auto_backup`)
  2. `users` (default seeded `admin` / `123456`, JSON `permissions`: `pos`, `products`, `expenses`, `reports`, `users`, `settings`)
  3. `categories`
  4. `suppliers`
  5. `products` (includes `min_stock`, `expiry_date`, `image`)
  6. `product_variants` (v2.11: `pack_qty`)
  7. `stock_movements`
  8. `sales` (includes `paid_amount`, `change_amount`, `status`: `مكتمل` / `مرتجع جزئي` / `مرتجع كلي`)
  9. `sale_items` (includes `returned_qty`)
  10. `sales_returns`
  11. `held_carts`
  12. `expenses` (daily expenses by category)
  13. `activity_logs`
  14. `backups` (auto-retains last 30 automatic backups, supports external `.db` restore with automatic safety snapshot first)
  15. `sessions` (v2.3.0 — persisted login tokens with `terminal_name`, pruned after 30 days idle)
  16. `shifts` (v2.4.0 — one open shift per `terminal_name`; opening/expected/counted cash, difference, frozen `summary_json` on close, status `مفتوحة`/`مغلقة`)
  17. `cash_movements` (v2.4.0 — `إيداع`/`سحب` per shift)
- v2.7.0 columns: `products.by_weight` (0/1, price per kg, stock/qty in kg), `sale_items.unit` (`'كغم'` for weighed lines, else `''`); settings `scale_enabled`, `scale_prefix` (default `20`), `scale_mode` (`weight`|`price`).
- v2.4.0 columns: `sales.shift_id`, `sales_returns.shift_id`; settings `trial_started`, `license_key`.
- v2.3.0 columns: `sales.terminal_name`, `sales.client_ref` (unique partial index). Indexes on `sales(created_at)`, `sale_items(sale_id)`, `stock_movements(product_id)`.

---

## 4. Key Files Map
| Path | Purpose |
| :--- | :--- |
| `server.js` | Complete REST API (Auth, Alerts, Categories, Suppliers, Products, CSV Import, Sales, Returns, Expenses, Reports, Users, Settings, Backups & External Restore) |
| `db/database.js` | SQLite initialization, WAL mode, safe column migrations, default settings & admin seed |
| `electron/main.js` | Electron lifecycle, server/client terminal modes, setup & offline screens, IPC, firewall helper, auto-backup on exit |
| `electron/config.js` | Terminal role config (`terminal-config.json`), default ports |
| `electron/discovery.js` | UDP auto-discovery of the main computer + health check |
| `electron/ui/` | `setup.html` (role wizard), `offline.html` (connecting screen), `ui.css` |
| `electron/printing.js` | v2.4 silent printing (hidden window → `webContents.print({silent})`, page height measured; `SPARDEX_PRINT_TO_PDF=<dir>` saves PDFs for testing) + cash drawer kick via PowerShell/winspool RAW |
| `lib/license.js` | Machine ID + Ed25519 license verification (embedded public key), 14-day trial, terminal limit |
| `scripts/license-keygen.js` | CLI to issue/verify keys (needs the PRIVATE key, never committed, not packaged) |
| `tools/license-generator.html` | Offline browser key generator (WebCrypto Ed25519, loads PRIVATE.pem from a file input) |
| `public/js/shifts.js` | Shift chip/modal, X & Z reports, cash moves, reports "الورديات" tab |
| `public/js/license.js` | License banner/chip/modal, activation |
| `public/css/print.css` | Standalone thermal print CSS (80/58mm) used by silent print |
| `electron/preload.js` | Context-isolated bridge (`window.spardexDesktop.*`) |
| `public/js/live.js` | SSE live sync, connection status chip, offline banner, topbar clock |
| `public/vendor/` | Bundled Chart.js, JsBarcode, Cairo font (offline) |
| `docs/دليل-التنصيب-والربط.md` | Arabic install & two-terminal LAN setup guide for customers/technicians |
| `.github/workflows/build-windows.yml` | Builds NSIS installer + portable exe on `windows-latest`, publishes to Releases `v<version>` |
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
| `tools/tutorial-videos/` | Arabic tutorial video recorder (`make-videos.sh`, `scenes.js` = one scene per video, `lib.js` = captions/cursor/highlight overlay + desktop stub) |
| `scripts/seed-iraq-catalog.js` | Deterministic Iraqi catalog generator (default 100,000 products, 38 categories): seeds a DB (`INSERT OR IGNORE`) or writes an import CSV (`--csv`, `--count`, `--stock demo|zero`, `--seed`) |
| `scripts/iraq-catalog-data.js` | Catalog templates: category → lines `{brands, items:[[name, variants, sizes?, brands?]], sizes}`; tiers L/S/P; prices are APPROXIMATE IQD estimates |

---

## 5. Hardware Target & Commercial Context (Iraq)
- Target hardware bundle sold by Spardex Lab LLC:
  - Touch POS All-in-One (`AW-POS 1563`, Core i5 7th Gen, 8GB RAM, 256GB SSD, 15" Touch, Windows 64-bit)
  - Thermal Printer: `Xprinter XP-Q260` (80mm, USB + LAN, Auto-Cutter, RJ11 Cash Drawer port)
  - Barcode Scanner: `HENEX H1000` (USB 1D + 2D + QR Code)
- **Offline Assets:** Done in v2.3.0 — all scripts and fonts are served from `public/vendor/`; the app needs no internet.
- POS layout is tuned for 1024×768 (AW-POS 15") and 1366×768: icon-only sidebar ≤1280px, compact cart footer.

---

## 6. Recommended Next Features (Roadmap)
1. ~~Silent printing~~, ~~Shift/Z report~~, ~~License activation~~ — done in v2.4.0. Remaining idea: optional ESC/POS raw text mode for very old printers.
2. ~~Bundle `Chart.js` & `JsBarcode` locally~~ (done in v2.3.0). ~~Multi-terminal LAN mode~~ (done in v2.3.0).
3. **Customers & Credit/Debt Ledger (`العملاء والديون / الآجل`):** Credit sales, partial/full debt repayments, payment receipts, customer statements.
5. **Dual Currency (`IQD + USD`)** with daily exchange rate.

### v2.11.0 packaging units (carton / egg tray)
- `product_variants.pack_qty` (> 0 = a bigger unit of the same product: carton of 20, tray of 30; 0 = old-style size with its own stock). Pack variants keep `stock = 0`: stock lives on the product **in pieces**. Selling one takes `quantity × pack_qty` from `products.stock`; `sale_items.pack_qty` (default 1) stores it so returns put the pieces back. Price 0 = piece price × pack_qty; unit cost = product cost × pack_qty.
- Product form: `pack_name`, `pack_qty`, `pack_price`, `pack_barcode`, `pack_half`, `pack_half_price` → `savePrimaryPack()` (server.js) upserts the first pack variant and an optional half (`نص <name>`). Sending `pack_qty` ≤ 1 removes them; omitting `pack_qty` leaves them alone. Pack barcodes must not clash with any product/variant barcode.
- v2.11.1: the piece price may be left empty when a pack price is given: piece price = roundMoney(pack price / pack_qty) (`#prodPriceHint`).
- v2.11.2: pack name chips (`#prodPackChips`, `setPackName()`; "اسم ثاني…" shows `#prodPackName`); new products switch `#prodStockUnit` to the pack unit unless the user picked one (`ProdState.stockUnitTouched`, set on input+change before the hint listeners); `#prodPackCost` → piece cost = pack cost / pack_qty (`formPieceCost()`); `#prodCostHint` warns on empty cost or cost > price. A half pack with price 0 sells at its full unit's price × half/full pieces (`packVariantPrice()` in server.js = `packPrice()` in pos.js).
- UI: `#prodPackBox`, `#prodStockUnit` (stock typed in packs), `#adjustUnitSelect` (receiving in cartons, default type "purchase"); POS `openVariantPicker` shows "قطعة واحدة" + packs and `#variantAmountForm` (sell by amount = floor(amount / piece price) pieces).

### v2.10.3 receipt width notes
- Thermal printers print only part of the roll (XP-Q260: 72 mm of 80 mm; 48 mm of 58 mm). Receipts were drawn full paper width and RTL lines lost their start on the right. `buildPrintDocument` (api.js) sets `--print-width` = 72/48 mm minus `printer.printNarrow` (0/4/8, per terminal, `#prnNarrow`); `print.css` gives `body` that width at the left edge. The browser-dialog path (`#receiptPrintArea`, style.css) uses 72 mm too.

### v2.10.0 simple-entry notes
- POS unknown barcode (search Enter with 4+ digits and the search found nothing (`PosState.total === 0`; a partial barcode that matches products just stays a search), or the global scanner) calls `barcodeNotFound(code)` (`pos.js`): users with `products` permission get `#quickAddModal` (barcode, name, price, optional stock, `#qaCategory` preset to the POS's open category, by-weight) → `POST /api/products` with cost 0 → `addToCart`. Others get a toast.
- `#productModal`: essentials first; supplier/min stock/expiry/by-weight/image live in `<details id="prodMoreOpts">` (opened when editing a product that uses them). Cost is optional. Two submit buttons: `data-after="close"` and `#prodSaveNextBtn` (`data-after="next"`, new products only) → `resetProductFormForNext()` keeps category/supplier. Enter moves barcode → name → price → stock → cost.

### v2.9.1 notes
- `openModal` moves the opened modal to the end of its parent, so the newest window is on top (the X report preview used to open behind `#shiftModal`). `#alertModal` has `z-index: 1500` (above modals, below toasts at 2000).
- Tutorial videos: `tools/tutorial-videos/` (Playwright + ffmpeg recorder, demo shop "أسواق النخيل", 15 Arabic videos + a joined full video). Needs `SPARDEX_PRIVATE_KEY` for the demo license. Videos are release assets, not committed.

### v2.9.0 security & correctness notes (audit)
- Returns: refund = gross line part × `(subtotal - discount) / subtotal`, capped at the invoice's remaining `net_total`; the return that empties the invoice refunds exactly what is left. Empty-return check counts lines, not money (a 100%-discount invoice still returns stock).
- Users: only a `مدير` can create/edit/delete managers or grant the role; nobody changes their own role; the last manager can not be demoted/deleted; a non-manager can only grant permissions they hold (`cleanPermissions`); a password change revokes that user's other sessions (`revokeUserSessions`).
- Login throttle: 5 failures per (IP, username) → HTTP 429 for 5 min (in memory).
- Uploads: `IMAGE_EXTS` + image mimetype only (multer `fileFilter`); `/uploads` serves only image extensions with a sandbox CSP; global `nosniff`, `X-Frame-Options: SAMEORIGIN`; JSON error handler at the end.
- Terminal limit counts distinct client IPs among live SSE clients (`terminalLimitError(req)`), checked at login, on `/api/events` and on `POST /api/sales`. A nameless browser becomes `متصفح <ip>`.
- Restore (upload and from list) runs `validateDbFile` (read-only open, `quick_check`, tables users/products/sales/settings) before swapping; backup files are deleted only if named `spardex_backup_*.db`.
- Trial/clock guard (`lib/license.js`): HMAC-signed marker `{s: first-use, l: latest date seen}` in `%ProgramData%\SpardexLab\spx-cache.dat` and `%LOCALAPPDATA%\SpardexLab\spx-cache.dat` (`SPARDEX_TRIAL_MARKER` overrides, for tests — give each test DB its own). Trial = earliest start; "today" = max(real, latest seen), also used for license `exp`. `clock_warning` is shown as a toast.
- `cashier_max_discount` setting (% of invoice, 100 = no limit; managers exempt). `hideCost()` strips cost/profit from product and sale responses for users without `products`/`reports` permission.
- Sale line quantity > 100000 is refused; body ids are coerced with `Number()`; `PRAGMA synchronous = FULL`.

### v2.8.0 checkout notes
- Two finish buttons share `checkoutCart(withReceipt)` in `pos.js`: `#sellOnlyBtn` (F8, no receipt) and `#checkoutBtn` (F9, prints silently when enabled, else opens the receipt modal). Both use the same `client_ref` idempotency and busy lock.
- `PosState.lastSale` keeps the last invoice; `#reprintLastBtn` in the cart header prints it. The per-terminal `printer.autoPrint` flag is no longer shown (always saved as true): the button decides.

### v2.7.0 sold-by-weight notes
- Quantities are decimals (kg) with 4-decimal precision: `roundQty` (server.js) and `roundKg` (pos.js) must stay in step. Line totals use `roundMoney` (whole units when `hide_decimals`, else 2 decimals) on both sides (`roundMoney` in server.js and api.js), so a cash payment equal to the shown total is never refused.
- POS: `addToCart(product, variant, qty)` opens `#weightModal` for `by_weight` products when no qty is given; weighed cart lines carry `byWeight`, +/− step 0.25 kg. Display quantities with `fmtQty(q, byWeight)` (api.js).
- Scale labels: `GET /api/products/lookup` parses `<prefix 2><item 5><grams|price 5><check>` after the exact-barcode match fails; the item code matches a product barcode (`00101` or `101`). Returns `{product, variant, quantity}`.
- Returns: returning the whole remaining quantity of a line refunds `line_total` minus what was already refunded, so rounding never drifts.
- CSV import/template: optional 9th column `unit` (`كغم`/`kg` → by weight). An 8-column file keeps each product's current `by_weight`.

### v2.6.0 large-catalog notes
- Never load the full product list in the UI. POS and products screens use `GET /api/products?paged=1&limit&offset&category_id&search` → `{items,total,offset,limit}` (exact barcode first, then name prefix). Barcode scan/Enter falls back to `GET /api/products/lookup?barcode=` (product or variant). The non-paged `GET /api/products` still exists for compatibility.
- Generated barcodes are EAN-13 with prefix `29` (GS1 in-store range) so they never collide with manufacturer barcodes. A barcode is tied to the product's position in the full template list (not to `--count`/`--stock`), so the 10k and 100k files agree; editing `iraq-catalog-data.js` can renumber later products.
- Low-stock alerts/counts use `min_stock > 0 AND stock <= min_stock` (min_stock 0 = no alert). Reports overview returns only the 200 lowest-stock products + `inventoryTotal`.
- The release workflow attaches `iraq-catalog-100000.csv` and `iraq-catalog-10000.csv` (`--stock zero`). Measured with 100k products: paged query 7–60 ms, CSV import ~1 s.

### v2.5.0 UI notes
- No animation library: motion is short CSS only (modal/toast/view/cart-row flash) and disabled under `prefers-reduced-motion`. Keep it that way for low-end POS hardware.
- POS cards: no placeholder image; `--hue` per category (`productHue()` in `pos.js`) drives the top colour strip. Products table/categories use `.icon-actions` / `.ia-btn` icon buttons (keep `data-*` attributes; handlers read `btn.dataset`).
- `enhanceFileInputs()` (`app.js`) wraps every `input[type=file]` in an Arabic `.file-pick`; `openModal` refreshes the shown file name.
- All v2.5 CSS lives in the "v2.5 UI polish" section at the end of `style.css` (later rules win).

### v2.4.0 license model
- Key = `SPX1.<b64url(JSON {v,mid,name,terminals,exp,iat})>.<b64url(Ed25519 sig)>`, bound to the **main computer's** Machine ID (sha256 of Windows MachineGuid). Clients inherit it.
- `GET /api/license` (public), `POST /api/license/activate` (public, key verified server-side). Expired → `POST /api/sales` returns 403 `code:LICENSE`. Login from a new terminal beyond the licensed count of live SSE terminals → 403 `code:TERMINALS`.
- The PRIVATE key is held by Spardex Lab only (`.gitignore` blocks `keys/` and `*PRIVATE*.pem`). Losing it means no new keys for the embedded public key.
- Printer settings live per terminal in `terminal-config.json` → `printer {silent,name,paperWidth,printNarrow,copies,autoPrint,openDrawer}`; IPC `print:listPrinters|saveSettings|html|openDrawer`.
