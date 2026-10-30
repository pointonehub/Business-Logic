# Point One Business Logic — Official Application Guide

**Status:** Authoritative product, workflow, architecture, and operating guide  
**Last reviewed:** 29 October 2026

This guide describes the application as implemented in this repository. It is the source of truth for supported workflows, document behavior, data handling, security boundaries, and known limitations. The repository README is a short entry point; when its summary differs from this guide, follow this guide and update the summary.

## 1. Product overview

Point One Business Logic is a local desktop application for preparing, issuing, previewing, and exporting commercial invoices and pro forma invoices. It has two entry modes:

- **Standard** is the app’s fixed, quick-entry invoice layout. The user fills ordinary business, customer, date, item, and tax fields.
- **Templated** maps fields and line-item columns onto a business’s existing PDF or image stationery. The user configures the mapping and controls where entered or calculated values appear.

These are separate document-entry modes. A saved document records whether it was created in Standard or Templated mode. It cannot be changed to the other mode after saving; start a new document to use a different mode. Both modes use the same local encrypted SQLite database and document lifecycle, but their entry values and layout behavior remain mode-specific.

The application is designed as a local workspace for one user on one computer. It does not provide accounts, cloud synchronization, shared numbering, or a multi-user database service.

## 2. Create a document

### Standard mode

1. Open **Invoices** and choose Invoice or Pro forma.
2. Select **Standard**.
3. Enter the business and customer information, dates and optional references, and line items.
4. Choose the tax treatment for each item when it differs from the invoice’s default rate.
5. Review the live document preview and totals.
6. Save a draft or issue the document.

Standard mode uses a fixed form intended for quick document generation. It does not provide the stationery field mapping, custom table columns, or table geometry controls found in Templated mode.

### Templated mode

1. Open **Templates**, choose Invoice or Pro forma, and upload PDF, PNG, or JPEG stationery.
2. Let OCR and geometry detection suggest text fields, checkboxes, and table boundaries. Treat these suggestions as a starting point and review them.
3. Draw, move, resize, configure, or remove field mappings. Configure table columns and their roles, labels, and widths; drag the column dividers and table boundary as needed.
4. Assign a mapped field a **manual value**, an **app-filled role**, or a **special function** such as subtotal, tax, tax rate, or total.
5. Save the template, choose Templated mode for a matching document type, and enter data in the mapped fields and table.
6. Review the live stationery preview, then save a draft or issue.

The live preview is clean by default. When checking table fit, enable **Alignment guides** in the preview toolbar to show the saved table boundary and column dividers. Guides are an editing aid only and are never included in print or PDF exports.

Templates whose stationery has no printed table can also add an optional **Printed Table Grid**. The setting lives in the template editor, in a separate panel below **Builder Tools**. It is off by default and draws only inside the saved table boundary: column dividers at the saved column positions, row separators at the actual rendered row bottoms, and an optional header separator. It can also print the saved column labels in the header strip for stationery that has no pre-printed headings; labels use each column's saved name and typography. The header separator is off by default because stationery often already prints a rule below its headings, so enable it only when the stationery does not. Line width is configurable from a 0.5 px hairline to 2 px, and the lines use the template's **Text color**. Leave the grid off when the uploaded stationery already contains a table grid, so the app does not draw a second grid over the stationery.

The template-level **Text color** setting lives in **Builder Tools**. Choose Ink, Black, or Slate; one selection controls mapped field text, table cell text, and the optional printed table lines together.

Each mapped field and table column also has its own typography controls for font size, weight, and horizontal alignment. Select a field to edit them in its popover. For table columns, open **Configure Line Items Table** and use the **Aa** button on a column row. Size ranges from 8 to 18 px in half-step increments; weight offers Regular, Medium, Semibold, and Bold; alignment offers Left, Center, and Right. Defaults preserve standard professional appearance: mapped fields default to 11 px semibold text with numeric and monetary fields right-aligned, and table columns use 10.5 px medium text with numeric columns right-aligned. Untouched alignment keeps adapting to a field or column's role, and **Reset** returns a field or column to its default typography. Custom typography is preserved when AI remaps fields or table columns are re-detected, and it appears in the live preview, history preview, and PDF export.

When text or numbers in a mapped field exceed the width of its drawn stationery box, the application avoids scaling down the text to maintain complete typographic consistency, visual hierarchy, and crisp font rendering. Instead, the field preserves its configured font size and weight (e.g. 11 px semibold) and expands strictly rightward into the open document margin (`overflow: visible`), anchored to the left of the box. This prevents characters from scaling into smaller or mismatched font sizes across adjacent fields while guaranteeing numbers never expand leftward over pre-printed artwork or labels.

Before issuing a templated document, the layout must include a mapped bill-to customer-name field with a usable name. For business branding, the system handles two distinct workflows:
- **Pre-printed stationery (unmapped business name)**: When uploaded stationery already contains pre-printed company logos, letterhead titles, or contact headers, drawing a separate business-name box on the artwork is unnecessary. The application leaves that area clean (printing nothing over the artwork) and automatically resolves the business name from **Settings > Business Profile** for database records, search indexing, sequential numbering, and document metadata. If the business name has not yet been configured in Settings, an inline warning banner directs the user to **[Open Settings]** to set it before issuing.
- **Drawn business-name field (plain paper or unbranded stationery)**: If the user draws a text box on the stationery and maps it to the Business Name role, the invoice editor automatically displays an editable **Business Name** field under **Invoice Fields**. The field pre-populates with the company name from Business Profile as a convenient default, can be edited or overridden per invoice, and renders directly onto the document preview and exported PDF at the saved coordinates using its configured typography and auto-fit rules.

Line descriptions are required when the saved table layout has a semantic Description column; a template without that column may issue without descriptions.

The document keeps a snapshot of its template version and layout. Later template edits therefore do not silently remap an existing document. Templated drafts can be saved with partial details when they contain user-entered content, and restored later. Saving a draft does not assign an official number. An overflowing templated draft may be retained, but its content must fit before it can be issued.

## 3. Drafts, issuing, voiding, and history

### Drafts

- Drafts are local records and do not consume invoice numbers.
- A draft is locked to its original entry mode and document type. Switching modes cannot overwrite or convert it.
- Standard drafts require the editor’s standard save requirements to be met. Templated mode supports partial drafts once the user has entered content.
- A draft can be continued or deleted. Issued documents cannot be edited or deleted.

### Issuing

Issuing assigns an official sequential number for the document type and year. Invoice and pro forma sequences are separate. Issuing also locks the document. The main process validates the data again before writing the issued record, rather than relying only on disabled buttons in the screen.

The main issue path checks business and customer names, line-item count and values, numeric limits, tax values, and the template’s saved mapping and fit rules. Commercial invoices require a supply date. Standard documents require descriptions; templated documents require descriptions only when their saved table mapping includes a Description column. Templated documents require a bill-to customer-name mapping, and require a valid business name resolved either from a mapped stationery box or from Business Profile settings. Placeholder names such as “Business,” “Customer,” and “Assigned when issued” are not valid issued names.

The issue operation is transactional: the number sequence and issued document are written together. Repeating an issue request for a document already issued returns that document instead of assigning another number. A voided document cannot be re-issued.

### Voiding and history

An issued document can be voided with a required reason and timestamp. It remains in history with its official number. History identifies the entry mode as Standard or Templated. Selecting a history record opens its saved preview. Issued and voided documents may be exported to PDF; drafts must be issued first.

## 4. Fields, tax, and calculations

### Standard fields

The Standard form supports business and customer names, contact information, free-text addresses, issue and supply dates, due or validity dates, purchase-order reference, payment and delivery terms, notes, currency, tax, and line items. Business tax IDs, registration numbers, customer tax IDs, and addresses are optional. Standard mode does not have a dedicated customer-ID field or per-item unit-of-measure field.

### Templated fields

Template text fields can be mapped to manual values, app-filled business/customer details and dates, invoice references, payment or delivery information, notes, or supported calculations. Calculations include subtotal, tax, tax rate, and total. Table columns can represent descriptions, quantities, unit prices, line totals, tax values, item numbers, or custom text. Calculated table roles are populated by the application; custom text columns remain user-entered.

#### Business Name Resolution in Templates
- **When Business Name is explicitly mapped as a drawn slot**: An editable input field is generated in the document form under **Invoice Fields**, pre-populated with the company name from **Settings > Business Profile** as a default. Users can edit or customize this name for the specific invoice. The entered text is printed directly onto that drawn stationery box in the live preview and exported PDF.
- **When Business Name is left unmapped**: Designed for official stationery where company branding or letterhead artwork is already pre-printed. No duplicate text is printed over the artwork, and the system automatically inherits the business name from **Settings** for database persistence, search indexing, and document numbering. If the business name is not set in Settings, an inline banner prompts the user to open Settings.

### Amounts and tax

Shared calculation code is used by the preview and the main process. Amounts are calculated with fixed-precision integer arithmetic at the currency’s supported decimal precision using native high-precision integer math (`BigInt`). Unit prices, line totals, and invoice totals support values up to 999 billion (`999,999,999,999.99`), allowing large multi-billion transactions (e.g. in NGN, JPY) to compute smoothly without overflow or precision loss. Malformed values and unsupported currencies are rejected. The application currently accepts up to 100 line items per document.

In **Pricing options**, users can also toggle **Show currency symbol** on or off. When enabled (default), amounts format with the full currency code or symbol (e.g. `NGN 172,200.00`). When disabled, amounts format as clean numbers only (e.g. `172,200.00`), saving horizontal width on stationery that already contains pre-printed currency column headings.

Each line can use one of four tax treatments:

| Treatment | Behavior |
| --- | --- |
| Invoice rate | Uses the document’s default tax rate. |
| Custom rate | Uses the rate entered for that line. |
| Zero-rated | Applies a zero rate and identifies the line as zero-rated. |
| Exempt | Applies no tax and identifies the line as exempt. |

Tax is calculated and rounded per line in the currency’s minor units. The app then totals line amounts and tax, and presents the taxable, zero-rated, and exempt bases in the tax breakdown. Users are responsible for selecting the legally correct treatment and rate. This is not tax advice or an automatic compliance service.

## 5. Preview and PDF export

The editor preview represents the current document, and history preview represents the saved document. Standard uses the application’s A4 layout. Templated preview shows the uploaded stationery with mapped values and table rows positioned over it. The in-app preview can be enlarged for inspection; the exported document uses the print layout and A4 page settings.

PDF export is performed by Electron’s Chromium `printToPDF` pipeline with print-specific CSS. The app writes invoice PDFs under `Documents/Business Logic/Invoice` and pro forma PDFs under `Documents/Business Logic/Proforma Invoice`. The PDF path is recorded in the database so History can reveal the saved file location.

PDF files are stored outside the database. They are **not included** in `.pobak` database backups. A restored backup can contain a saved PDF path that does not exist on the computer where it is restored; copy exported PDFs separately if they need to move with the database.

## 6. Application architecture

The app separates the UI from operations that need access to the filesystem, database, or operating-system security services.

```mermaid
flowchart LR
  UI[React renderer\nforms, previews, history] -->|restricted methods| P[Preload bridge\ncontext isolated]
  P -->|validated IPC requests| M[Electron main process\nvalidation, lifecycle, export]
  M --> DB[(Encrypted SQLite\nSQLCipher-compatible)]
  M --> OS[Electron safeStorage\nOS credential store]
  M --> FS[Local files\ntemplates, backups, PDFs]
  M --> OCR[Native OCR and OpenCV geometry detection]
```

The renderer runs with context isolation, Node integration disabled, and sandboxing enabled. It calls a limited API exposed by the preload script; it does not directly open SQLite or access arbitrary Node APIs. IPC handlers verify that requests come from the application window’s main frame and trusted origin. The window denies popups and cross-origin navigation. Protected handlers also enforce the optional device-lock state.

### Source layout

| Location | Responsibility |
| --- | --- |
| `src/main/` | Electron window and IPC handlers, SQLite store and migrations, encryption, backup and restore, PDF export, OCR, security, and geometry detection. |
| `src/preload/` | Restricted methods exposed to the renderer through Electron context isolation. |
| `src/renderer/src/` | React screens, editor and template mapping UI, preview, history, settings, and styles. |
| `src/shared/` | Shared document types, currency handling, numeric validation, tax and money calculations, and template-layout helpers. |
| `scripts/` | Native OCR scripts used by template analysis. |

### Logical data model

The database has a single invoice record per draft or issued document. Standard records have no template association; templated records record their template and version/layout snapshot. Both modes do not create duplicate records merely because the user changes screens.

```mermaid
erDiagram
  INVOICES ||--o{ INVOICE_ITEMS : contains
  DOCUMENT_TEMPLATES ||--o{ DOCUMENT_TEMPLATE_VERSIONS : versions
  INVOICES }o..|| DOCUMENT_TEMPLATES : "optional template association"
  INVOICES }o..|| DOCUMENT_TEMPLATE_VERSIONS : "saved version snapshot"
  SEQUENCES {
    string kind
    int year
    int current_value
  }
  BUSINESS_SETTINGS {
    int id
    string company_name
    string currency
    number tax_rate
  }
  DOCUMENT_DEFAULTS {
    int id
    int due_days
    int valid_until_days
  }
```

`INVOICES` stores document kind, status, business/customer details, dates, currency, tax defaults, entry mode/template references, and lifecycle timestamps. `INVOICE_ITEMS` stores ordered item descriptions, scaled quantity and price values, custom columns, and line tax treatment. Template content and layouts are versioned so saved documents can render against their original mapping. Business settings, document defaults, appearance settings, security settings, and numbering sequences are stored separately. SQLite foreign-key constraints tie line items to their invoice; template references are logical associations stored on the invoice and version records.

## 7. Data protection, backups, and reset

### Local database

The encrypted SQLite database is stored in Electron’s per-user application-data directory as `point-one-invoices.sqlite3`. A random database key is stored separately as `database-key.bin`, protected through Electron `safeStorage` and the operating system’s credential storage. If secure storage is unavailable or the key cannot be recovered, the application refuses to silently replace the key or open an inaccessible database.

The live database and its machine-protected key are not a portable pair. Do not copy only the live database file to another computer and expect it to open.

### Encrypted backups

Settings can create a `.pobak` backup protected by a passphrase of at least 12 characters. The file contains a database copy and its business records, drafts, templates, template mappings, settings, and numbering data. It does not contain external PDF files or the machine-protected live database key. The app authenticates and validates a selected backup before replacing local data and uses a rollback copy during restore. Restoring replaces the current workspace; keep a separate backup of current data before restoring if it may still be needed.

### Clear workspace data

The reset action clears invoices, line items, templates and template versions, numbering sequences, business settings, and document defaults. It keeps the SQLite database and schema, appearance preferences, and device sign-in settings. It can optionally delete PDF files that the database tracks inside the app’s invoice-export folders. Untracked PDFs, PDFs outside those folders, and backup files are kept.

## 8. Technology and operating requirements

- **Desktop:** Electron 45, built with `electron-vite`.
- **UI:** React 19, TypeScript 5.9, and Vite 7.
- **Storage:** SQLite through `better-sqlite3-multiple-ciphers`, configured for SQLCipher 4-compatible encryption.
- **Template analysis:** `@techstark/opencv-js` for geometry detection; Windows PowerShell and macOS Swift scripts provide native OCR. OCR and automatic layout suggestions can be incomplete; users can configure mappings manually.
- **Optional local AI:** Layout assistance can connect to Ollama at `http://127.0.0.1:11434` (default model `llama3.2:1b`). It is optional; manual mapping remains available.
- **PDF:** Chromium print-to-PDF through Electron.
- **Development runtime:** Node.js 22.12 or newer and npm.

Windows and macOS include native template OCR paths. Linux support is partial: database encryption requires supported secure credential storage, and native OCR is not implemented for Linux.

## 9. Current limitations

The following are not implemented:

- NRS e-invoicing or automatic jurisdiction-specific tax compliance.
- Discounts at line or invoice level.
- Shipping/handling fees included in the invoice total.
- Recording deposits or payments, calculating outstanding balances, credit notes, or correction workflows.
- A dedicated customer-ID field or per-line unit-of-measure field in Standard mode.
- Multi-user accounts, cloud sync, and shared numbering across computers.
- Installer and release packaging. `npm run build` creates app bundles; it does not create a Windows installer.

Standard addresses are free-text fields. Users must provide accurate addresses, tax details, tax wording, and tax classifications appropriate to their business and jurisdiction.

## 10. Development and verification

Install dependencies and start the development app:

```powershell
npm install
npm run dev
```

Build the main, preload, and renderer assets:

```powershell
npm run build
```

The build output is under `out/`. The project currently has no configured automated test script; a successful build verifies compilation, not every interactive UI, OCR, database restore, or printed-PDF scenario. Native SQLite modules may need rebuilding for the target Electron runtime using:

```powershell
npm run rebuild:native
```

