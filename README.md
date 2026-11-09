# Point One Business Logic

> **Official documentation:** [Official Application Guide](docs/official-application-guide.md). The guide is the authoritative reference for supported behavior, workflows, architecture, data handling, security, and limitations. This README is the repository landing page and development quick reference.

Point One Business Logic is a local desktop application for preparing, issuing, previewing, and exporting invoices, proforma invoices, and letterhead correspondence. It runs on one computer, stores everything locally, and does not require an account, server, or internet connection.

## What it does

### Standard documents

- **Invoice**, **Proforma invoice**, and **Letterhead** document kinds.
- A fixed A4 invoice/proforma form with business and customer details, optional customer ID/account number, dates, references, payment and delivery terms, notes, line items, per-line tax treatments, currency, tax rate/name, and live totals.
- Document-level **Discount** (fixed or percent), **Shipping / Handling**, and, for invoices, **Amount Paid / Deposit** with a calculated **Balance Due**.
- Optional **Show Unit (UOM)**, **Show Line Discounts**, and **Show Tax Column** display toggles. Unit and line-discount values persist with the document and affect saved/issued totals.
- A formatted letterhead layout with business header, recipient details, subject, letter body, sign-off, and an optional registration number. Letterheads have no financial totals, and their internal reference is never printed.
- Live A4 preview with a table-capacity warning when content may be clipped.

### Templated documents

- Upload PDF, PNG, or JPEG stationery up to 25 MB; PDFs are rasterized from the first page.
- Automatic OCR and OpenCV geometry detection at upload, with an explicit **Re-scan** action.
- Drag-and-drop **Text Input Field**, **Checkbox Option (✓)**, **Line Items Table**, and **Notes / Terms Block** tools, with optional magnetic snapping.
- Map fields to app-filled values, calculated values (subtotal, discount, shipping, tax, tax rate, total, amount in words, amount paid, balance due), or manual entry.
- Configure line-item table columns, roles, labels, widths, typography, and column order. Re-detect column boundaries from the document when needed.
- Optional printed table grid with column labels, column dividers, row separators, header separator, line width, and a separate column-label color.
- Per-field and per-column font size, weight, and alignment. Template text colors are Ink, Black, and Slate.
- Saved documents retain their template version and layout snapshot. Templated financial documents with a saved line-item table are checked against that table’s boundary before issue.

### Document lifecycle

- Drafts do not consume official numbers and can be continued or deleted.
- Issuing assigns a sequential number per entry mode, document kind, and year, then locks the document.
- Issued invoices and proformas can be voided with a required reason; letterheads cannot be voided.
- History groups drafts, invoices, proforma invoices, and letterheads. Search filters by type, status, and sort order.
- PDF export is available only after issue or void, writes to structured export folders, and is never included in `.pobak` backups.

## Key workflows

### Issue an invoice or proforma

1. Open **Invoices** and choose **Invoice** or **Proforma invoice**.
2. Use **Standard** or **Templated** mode. If a matching template exists, Templated opens by default; switch before the first save if needed.
3. Fill the required business, customer, date, item, tax, and pricing details and review the live preview.
4. Choose **Save draft**, or **Issue invoice** / **Issue proforma** to assign the official number.
5. Export the issued or voided document to PDF from the editor or History.

### Set up and use stationery

1. Open **Templates**, choose the document type, and upload the stationery file.
2. Review the automatic detection, then draw or adjust fields, checkboxes, the line-item table, and notes blocks.
3. Assign each field’s role and typography. Configure table columns and, if needed, the optional printed grid.
4. Choose **Save Preset**, then open a matching document, select **Templated**, and fill the mapped fields.

### Back up and restore

1. Open **Settings** and choose **Create backup**.
2. Enter and confirm a passphrase of at least 12 characters. The default destination is `Documents\Business Logic\Backups`.
3. To restore, choose **Restore backup**, select a `.pobak` file (or a legacy `.db` / `.sqlite3` backup); for a `.pobak` file, enter its passphrase, then confirm the replacement.

Backups contain the database contents, including documents, templates, numbering, and settings. They do **not** contain exported PDFs. The live encrypted database and its machine-protected key are not a portable pair.

## Data and security

- Encrypted SQLite storage via `better-sqlite3-multiple-ciphers` in SQLCipher-compatible mode.
- The database key is stored separately as `database-key.bin` and protected through Electron `safeStorage` and the operating-system credential store.
- Renderer context isolation, sandboxing, a restricted preload API, trusted-origin IPC checks, popup/navigation denial, and a Content Security Policy.
- Optional device sign-in lock using the platform authenticator (Windows Hello, Touch ID, or another WebAuthn authenticator) with no separate app password.
- `.pobak` backups use an authenticated header, scrypt key derivation, and AES-256-GCM encryption. Passphrases cannot be recovered.

## Licensing

The application requires activation before use and supports three license sources through one provider layer:

- **Offline license** — a signed, perpetual license issued by the internal generator for manual/flashdrive sales. Verified locally with an embedded public key; works without internet and can optionally be machine-bound.
- **Lemon Squeezy** — a license key activated and validated against Lemon Squeezy's License API for direct online sales.
- **Microsoft Store** — the Store channel checks the Microsoft Store entitlement for the packaged MSIX build.

Two distributables are built from one codebase:

- **Direct** (NSIS/portable) — offline licenses and Lemon Squeezy keys.
- **Store** (MSIX) — Microsoft Store entitlement only.

### License generators

Three tools issue offline licenses; pick whichever fits:

- **Web (zero install, recommended for quick use)** — open
  `tools/license-generator-web/index.html` in a browser. It generates or imports
  the keypair, issues machine-bound or unbound licenses, keeps a ledger, and
  exports passphrase-encrypted backups. The signing key is kept in that browser's
  local storage, so treat it as a convenience tool rather than a hardened store.
- **Desktop GUI (native)** — `tools/license-generator-gui/`, a Tauri app that
  stores the signing key in the OS keychain. Building it requires Rust and the
  MSVC C++ Build Tools (see that folder's `setup.ps1` and `README.md`).
- **CLI** — `tools/license-generator/`, a Node script:

```powershell
npm run license:keypair
npm run license:issue -- --customer-name "Acme Ltd" --customer-email "a@b.co" --out "Acme-Ltd.pol"
npm run license:verify -- "Acme-Ltd.pol"
```

Publish the public key by copying `tools/license-generator/keys/public.pem` to
`resources/license-public-key.pem` (or use the GUI/web tool's "save public key"),
or by setting `POINT_ONE_LICENSE_PUBLIC_KEY` at build time. Keep the private key
offline and out of source control.

## Technology

- **Desktop:** Electron ^45.0.0, built with `electron-vite` ^4.0.0
- **UI:** React ^19.1.1, TypeScript ~5.9.2, Vite ^7.1.5
- **Storage:** `better-sqlite3-multiple-ciphers` ^13.0.3
- **Template analysis:** `@techstark/opencv-js` plus native OCR scripts for Windows and macOS
- **PDF:** Electron Chromium `printToPDF`, A4
- **Runtime:** Node.js 22.12 or newer and npm

Native template OCR and PDF-to-image conversion are implemented for Windows and macOS. Linux template OCR and PDF rasterization are not implemented; Linux database protection also requires supported secure credential storage.

## Development

```powershell
npm install
npm run dev
```

Build the main, preload, and renderer assets:

```powershell
npm run build
```

Build output is written to `out/`. Rebuild the native SQLite module for the target Electron runtime when needed:

```powershell
npm run rebuild:native
```

The project has no automated test script. A successful build verifies compilation, not every interactive UI, OCR, restore, or printed-PDF scenario.

### Packaging (Windows x64)

```powershell
npm run package:dir
npm run package:installer
npm run package:portable
npm run package:all
npm run package:store
```

Packaging is configured for Windows x64 NSIS and portable targets and writes to `dist/`. The installer and portable artifacts have not been verified as signed, release-ready builds in this repository. The Store (MSIX) target is a scaffold (`electron-builder.store.json5`) that still requires a Partner Center identity, a signing certificate, and the Windows SDK.

### Source layout

- `src/main/` — Electron main process, SQLite store and migrations, encryption, backup/restore, PDF export, OCR, security, geometry detection, and licensing.
- `src/preload/` — restricted renderer API exposed through context isolation.
- `src/renderer/src/` — React screens, invoice editor, template builder, previews, history, search, settings, activation, and styles.
- `src/shared/` — document types, currencies, money and tax calculations, validation, licensing types, and template-layout helpers.
- `scripts/` — native OCR and PDF-rasterization scripts used by template analysis.
- `tools/license-generator/` — offline-license signing CLI (kept out of the packaged app).
- `tools/license-generator-web/` — single-file offline-license generator that runs in a browser (no build).
- `tools/license-generator-gui/` — native Tauri offline-license generator (stores the key in the OS keychain).
- `tools/store-license-helper/` — native helper source for the Microsoft Store entitlement check.

## Current limitations

- No NRS e-invoicing, UBL/XML e-invoice export, or automatic jurisdiction-specific tax compliance.
- No multi-user accounts, cloud sync, shared numbering, or credit-note workflow.
- No automatic payment ledger or accounts-receivable tracking; **Amount Paid / Deposit** is a document field only.
- Standard table overflow is a warning; templated financial documents with a saved line-item table enforce that table boundary at issue.
- Letterheads do not use financial totals and cannot be voided.
- Automatic OCR and geometry detection can be incomplete; manual mapping is required.
- PDF files are not included in `.pobak` backups. Copy them separately when moving a workspace.
- Offline licenses are copyable unless machine-bound; there is no remote revocation of an already-issued offline license. Use expiring licenses or machine binding when that matters.
- The Microsoft Store (MSIX) build is a scaffold and is not yet submitted, signed, or certified.
- Windows packaging is configured but not verified as a release artifact. There is no automated test suite.
