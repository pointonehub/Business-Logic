# Point One Business Logic

> **Official application documentation:** [Official Application Guide](docs/official-application-guide.md). That guide is the authoritative reference for supported behavior, workflows, architecture, data handling, security, and limitations. This README is the repository landing page and development quick reference.

Point One Business Logic is a Windows-first desktop app for preparing, issuing, previewing, and exporting invoices and pro forma invoices. It supports two intentionally separate ways to create a document: a quick standard layout and a user-configured stationery template.

## What the application can do

### Standard documents

- Create a commercial invoice or pro forma invoice using the app's fixed, straightforward form and A4 document layout.
- Enter business and customer details, optional contact and address information, invoice references and dates, notes, payment terms, and delivery terms.
- Add line items with a description, quantity, unit price, and calculated amount. The standard form keeps its fields simple rather than offering template-level field and column configuration.
- Select a currency from the supported currency list and use a default tax rate for new documents.
- Assign tax treatment per line: use the invoice rate, use a different rate, mark the line zero-rated, or mark it exempt. The app calculates line tax, subtotal, tax breakdown, and total.
- Preview the document, save a draft, issue it with a sequential number, and export an issued or voided document to PDF.

### Templated documents

- Upload PDF, JPEG, or PNG invoice or pro forma stationery. The template file, its layout, and its versions are stored in the local database.
- Scan supported documents for text and form geometry. OCR runs through the platform's native tools on Windows or macOS; OpenCV-based detection helps identify fields, checkboxes, and table grids.
- Use the detected layout as a starting point, then draw, move, resize, configure, or remove field mappings and table grids manually.
- Map text fields to manual entry, app-filled values, or calculations. App-filled roles include business and customer details, invoice number, dates, purchase order reference, payment and delivery details, and notes. Calculation roles include subtotal, tax amount, tax rate, and total due.
- Configure table columns and their roles, labels, and widths. Add columns where needed, re-detect column boundaries, and drag column dividers and the table boundary to adjust the layout.
- Choose one of three **Text color** presets (Ink, Black, or Slate) in **Builder Tools**. The selected color is shared by mapped field text, table cell text, and optional printed table lines.
- Adjust **size, weight, and horizontal alignment** separately for each mapped field and each table column. Field controls live in the field popover; column controls live behind the **Aa** button in the Line Items Table editor. Defaults match the standard document appearance.
- Optionally print a table grid on templates whose stationery has no pre-printed grid. The **Printed Table Grid** panel controls the line width, optional column labels, column dividers, row separators, and header separator; the setting is off by default, the header separator also defaults off for stationery that already prints one, and the grid inherits the template **Text color**.
- Preview the stationery with mapped values and line items overlaid. The app checks table fit against the saved table area when issuing; an overflowing templated draft can still be saved for later editing.
- Save a valid partial templated draft and restore it later. Before issuing, mapped business-name and bill-to customer-name roles must exist and contain usable values. If the template has a description column, line descriptions are required; a template without that column can issue without descriptions.

### Mode and document lifecycle

- Standard and templated documents have separate entry behavior. A saved draft is locked to its creation mode; switching modes cannot convert or overwrite it. Start a separate document to use the other mode.
- Drafts do not consume official invoice numbers. Issuing assigns a sequential number by document type and year; re-opening or exporting does not assign another number.
- Drafts can be continued or deleted. Issued documents are locked against editing and deletion. An issued document can be voided with a required reason and timestamp.
- History groups drafts, invoices, and pro forma invoices. Each record is marked Standard or Templated; selecting a record opens its preview. Issued and voided documents can be exported to PDF and their saved PDF location can be opened.
- Editor and history previews use the same mode-specific renderer so the standard layout and the saved template layout are represented consistently.

### Business setup and data tools

- Save business name, contact information, free-text address, tax ID, registration number, and logo for new documents.
- Set the default currency, tax name and rate, due-date and pro forma validity defaults, and default notes.
- Choose an application color theme, font, and interface text size.
- Create a passphrase-encrypted `.pobak` backup containing the database, invoices, business preferences, templates, mappings, and table layouts. Restore a backup after confirming that it replaces the current local workspace.
- Clear business workspace data from Settings. Reset clears saved documents, templates, numbering sequences, business details, and document defaults while keeping the database file and schema, appearance preferences, and device sign-in settings. The user can optionally delete PDFs recorded in the app's invoice export folders. Other PDFs and backups are kept.
- Optionally enable a device sign-in lock using the operating system's supported authenticator or credential flow.

## Typical user workflows

### Create a standard invoice or pro forma

1. Open **Invoices** and choose Invoice or Pro forma.
2. Select **Standard** mode for the app's quick, fixed document layout.
3. Enter the business and customer names, relevant dates and references, and line items. Classify each line's tax treatment when it differs from the invoice rate.
4. Review the live A4 preview and the calculated totals.
5. Save a draft to continue later, or issue the document to assign its official number.
6. Export the issued or voided document as a PDF from the editor or History.

### Create and use a stationery template

1. Open **Templates**, choose Invoice or Pro forma, and upload the stationery file.
2. Allow the background scan to detect text and geometry. Use the detected layout as a starting point; check and correct every mapping because automatic detection can be incomplete.
3. Configure the table grid and its columns. Drag the column boundaries and table edges to match the printed stationery.
4. Map the required business and bill-to customer name fields. Assign special functions to fields that should be app-filled or calculated; leave ordinary fields as manual values.
5. Save the template layout. Return to **Invoices**, select the matching document type, and choose **Templated** mode.
6. Fill the mapped fields and table rows, review the stationery preview, and save a draft or issue the document.

### Back up or restore the workspace

1. Open **Settings** and choose the backup action.
2. To create a backup, enter and confirm a passphrase of at least 12 characters and choose where to save the `.pobak` file.
3. To restore, select an encrypted backup and enter its passphrase. Restore replaces the current workspace data on this computer.

## Validation and calculations

- Invoice and pro forma amounts are calculated in shared application logic and checked again in the main process before database writes and issue operations.
- Quantity, unit price, tax rate, and calculated amounts have explicit supported ranges and currency-specific decimal precision. Unsupported currencies and malformed numeric values are rejected.
- Standard documents require the core business and customer information and valid line-item data before issue. Templated issue validation follows the saved template's mapped roles, including its optional description column.
- A single invoice-wide rate is not assumed for every line: line-level custom rates, zero-rated lines, and exempt lines are reflected in tax calculations and breakdowns.
- This is an invoicing and document-generation tool, not a tax-compliance service. Users remain responsible for choosing the correct tax treatment, rates, tax wording, and required information for their jurisdiction.

## Technology stack

- **Desktop shell:** Electron 45, with `electron-vite` for development and production builds.
- **UI:** React 19, TypeScript 5.9, and Vite 7.
- **Main-process storage:** SQLite using `better-sqlite3-multiple-ciphers` in SQLCipher 4-compatible mode. Structured documents, line items, templates, template versions, settings, and numbering sequences are persisted locally.
- **Encryption:** A random database key is protected through Electron `safeStorage` and the operating system's credential storage. The app refuses to open the protected database if it cannot safely access the key.
- **Template analysis:** Native OCR scripts (`scripts/win-ocr.ps1` and `scripts/mac-ocr.swift`), OpenCV.js geometry detection, and local layout-analysis code. Semantic role assistance can connect to Ollama at `http://127.0.0.1:11434` (default model `llama3.2:1b`); manual template configuration is also available.
- **Security boundary:** Renderer context isolation and sandboxing are enabled. The renderer accesses database and operating-system operations through a restricted preload API and main-process IPC handlers.
- **PDF output:** Electron's Chromium print-to-PDF pipeline, using the active document preview and print styles.

The encrypted database and protected key are kept in Electron's per-user application data directory. PDF exports are written to `Documents/Business Logic/Invoice` or `Documents/Business Logic/Proforma Invoice`. Encrypted backups are portable between computers when the backup passphrase is available; the live database and machine-protected key are not a portable backup pair. The app currently provides a local workspace for one user on one computer; shared accounts and synchronized multi-computer numbering are not implemented.

## Current limitations

- There is no NRS e-invoicing connection or automatic jurisdiction-specific tax-compliance checking.
- Discounts, shipping or handling charges included in the total, recording deposits/payments and outstanding balances, credit-note workflows, and per-item units of measure in Standard mode are not implemented.
- Standard addresses are free text. Standard mode does not provide a dedicated customer-ID field; a suitable field can be mapped in a custom template.
- OCR is implemented for Windows and macOS. Linux database protection requires supported secure credential storage; native OCR is not implemented for Linux.
- A development build is not a Windows installer. Installer and release packaging still need to be configured.

## Development

### Requirements

- Node.js 22.12 or newer
- npm
- Windows or macOS for native template OCR
- Optional: Ollama running locally for local-model-assisted layout analysis

### Install and run

```powershell
npm install
npm run dev
```

Electron downloads its runtime during dependency installation; an internet connection may be needed on the first setup.

### Build

```powershell
npm run build
```

The build writes compiled main, preload, and renderer assets under `out/`. It does not package an installer.

### Main source areas

- `src/main/` — Electron main process, database and migrations, encrypted backups, security, OCR, geometry detection, and local layout analysis.
- `src/preload/` — restricted renderer API exposed through context isolation.
- `src/renderer/src/` — React screens, invoice editor, template editor, previews, history, settings, and styles.
- `src/shared/` — invoice and template types, currency handling, tax and money calculations, validation, and layout helpers.
- `scripts/` — native OCR scripts used by template scanning.
