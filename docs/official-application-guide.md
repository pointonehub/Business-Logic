# Point One Business Logic — Official Application Guide

**Status:** Authoritative product, workflow, architecture, and operating guide  
**Last reviewed:** 9 November 2026

This guide describes the application as implemented in this repository. It is the source of truth for supported workflows, document behavior, data handling, security boundaries, and known limitations. The repository README is a short entry point and development quick reference. When the README summary differs from this guide, follow this guide and update the summary.

## 1. Product overview

Point One Business Logic is a local desktop application for preparing, issuing, previewing, and exporting business documents. It works entirely on one computer and does not require an account, a server, or an internet connection.

The application supports three document kinds:

| Document kind | UI label | Purpose |
| --- | --- | --- |
| `commercial` | **Invoice** | A final request for payment for goods or services supplied. |
| `proforma` | **Proforma invoice** | A preliminary quotation showing expected items, costs, and terms before payment. |
| `other` | **Letterhead** | Official correspondence, proposals, and letters on business stationery. It is not a financial document. |

Each document is created in one of two entry modes:

- **Standard** uses the application’s fixed A4 form and layout. Invoice and proforma documents get the standard line-item table, totals, optional discount/shipping/payment fields, and tax controls. Letterhead documents get a formatted letter layout.
- **Templated** maps fields and, for financial documents, line-item columns onto an uploaded PDF, PNG, or JPEG stationery file. The user controls where app-filled, calculated, and manually entered values are printed.

Standard and Templated are separate entry modes. A document records its mode when it is first saved. After that, the mode and document kind are locked; start a new document to use a different mode or kind. Both modes use the same encrypted local database and the same draft, issue, void, history, search, numbering, and PDF-export lifecycle.

The application is a single-user local workspace. It does not provide user accounts, cloud synchronization, shared numbering across computers, or a multi-user database service.

## 2. First run and workspace navigation

### First run

- The application opens its encrypted local database using a random key protected by Electron `safeStorage` and the operating system’s credential store. If secure credential storage is unavailable, or the protected key cannot be decrypted, the application refuses to open the database rather than silently creating a replacement key.
- If no business name has been saved yet, the application opens **Business setup** on launch. Enter at least the business name and review the document defaults before creating documents.
- The top bar shows a **Local workspace** badge. All records and settings stay on this computer.

### Navigation

The main workspace has these pages:

| Sidebar item | Purpose |
| --- | --- |
| **Invoices** | Start invoice or proforma documents and view recent invoice/proforma records. |
| **Letterhead** | Start letterhead documents and view recent correspondence. |
| **Templates** | Upload and configure invoice, proforma, and letterhead stationery. |
| **Search** | Search all saved documents by keyword and filter by type, status, and order. |
| **History** | Browse drafts, issued invoices, issued proforma invoices, and issued letterheads. |
| **Business setup** | Edit organization details, invoice/default settings, numbering, and license information. |
| **Settings** | Edit appearance, device sign-in, backup/restore, and data-clearing options. |

The document editor shows its mode toggle, **Standard** and **Templated**, with the document form. The mode toggle is available only before the document is first saved. While an editor has unsaved changes, leaving the editor prompts for confirmation. Unsaved changes to Business setup or Settings are also guarded when navigating away.

Press `Ctrl+F` (`Cmd+F` on macOS) outside an editor to open **Search**.

## 3. Creating documents

### 3.1 Choosing a document type and mode

1. Open **Invoices** and choose **Invoice** or **Proforma invoice**, or open **Letterhead** and choose **New Letterhead Document**.
2. If an active template exists for that document kind, the document opens in **Templated** mode using the first matching active template in the Templates list (most recently updated first). Otherwise it opens in **Standard** mode.
3. Before the first save, use the **Standard** / **Templated** toggle to choose the other mode. Once the document has been saved, the mode cannot be changed.

A Templated document uses the matching template’s saved layout and records the template version at save/issue time. Later template edits do not silently remap an existing document; history preview uses the document’s saved version and layout snapshot.

### 3.2 Standard invoice or proforma

The Standard financial form has four sections:

1. **Your business** — business name, email, phone, address, tax ID, and business registration number.
2. **Customer** — customer or company name, email, phone, address, optional customer tax ID, optional **Customer ID / Account #**, and an optional separate ship-to address.
3. **Items and pricing** — line items, tax treatment, currency, tax rate/name, display options, and optional document-level adjustments.
4. **Dates and notes** — document number (assigned when issued), issue date, supply date, purchase order/reference, due date or valid-until date, payment terms, payment method, delivery/fulfillment terms, payment instructions, and additional notes.

Key fields and controls:

- **Description**, **Qty**, **Unit price**, and a calculated **Amount** are the core line columns. **Show Unit (UOM)** and **Show Line Discounts** add the **Unit** and **Disc %** columns to the form and preview; values entered in those columns are saved with the document and applied to saved and issued totals. **Show Tax Column**, on by default, controls the **Tax** column.
- **Tax treatment** is set per line: **Use invoice rate (X%)**, **Custom rate** with its own **Rate (%)**, **Zero-rated (0%)**, or **Exempt**.
- **Currency** can be any currency offered by the application. **Tax rate (%)** accepts values from 0 to 100, and **Tax name** is free text such as `VAT`, `GST`, or `Sales tax`.
- **Show currency symbol** controls whether amounts include the currency code/symbol in the document preview. Turning it off leaves clean numeric amounts for stationery that already prints a currency heading.
- **Discounts, Shipping & Payments (Optional)** provides **Discount** (fixed amount or percent), **Shipping / Handling**, and, for invoices only, **Amount Paid / Deposit**. A live summary shows subtotal, discount, shipping, tax, total, amount paid, and balance due.
- The **Document number** field is read-only and shows `Assigned when issued` until the document is issued.
- A commercial invoice can include a **Due date**; a proforma can include a **Valid until** date. Both are controlled by a per-document checkbox and default from **Business setup**.

The Standard form keeps track of the live A4 table area. When rows or long descriptions exceed that area, the form shows a warning that the printed table may be clipped. The **Add line item** button is disabled when the measured remaining table height is less than 37 px or while the measurement has not finished. This Standard-form measurement is an advisory guard: it does not prevent issuing or exporting a document that is already over the measured area.

### 3.3 Standard letterhead

A Standard letterhead is correspondence, not an invoice. It has no line-item table, tax, discount, shipping, payment, or totals fields. Its sections are:

1. **Your business & stationery header** — business/organization name, email, phone, address, and an optional **Show registration number on letterhead** checkbox.
2. **Recipient & document details** — recipient name, address, phone, email, and the letter date.
3. **Letter content & sign-off** — subject, letter body, and sign-off/signatory block.

Issuing a letterhead assigns an internal reference from the letterhead numbering series. That reference is used for records, History, and Search but is never printed on the letterhead. A letterhead can be exported to PDF like an issued invoice, but it cannot be voided from the application.

### 3.4 Templated documents

#### Uploading stationery

1. Open **Templates**. The page is titled **Templates & Documents** and offers tabs for **All documents**, **Invoice**, **Proforma**, and **Letterhead**.
2. Choose **＋ Upload template**. In **Add document template**, choose or drop a **PDF**, **PNG**, or **JPEG** file up to 25 MB, enter a **Template name**, and choose the **Document type** (`Invoice`, `Proforma invoice`, or `Letterhead`).
3. Choose **Save template**. Uploading runs OCR and OpenCV geometry detection automatically. A PDF is converted from its first page to a JPEG before it is stored and scanned.
4. Wait for detection to finish. The progress panel reports that the app is converting/uploading and scanning the template, and that detection can take a few seconds. If automatic OCR fails, the upload still succeeds; use **Re-scan** later.

For edge-to-edge output, upload A4-proportioned artwork. A non-A4 template is fitted to the A4 page and can receive side margins or top/bottom margins.

Automatic detection is a starting point, not a guarantee. Review every suggested field, checkbox, table boundary, and column role. Use **↻ Re-scan** / **🔍 Scan template** to run OCR and OpenCV again for the active template.

#### Builder tools

Below the template list, **BUILDER TOOLS** provides four drawing tools:

- **Text Input Field** — for invoice numbers, dates, bill-to details, totals, and other text values.
- **Checkbox Option (✓)** — for payment modes, options, and terms.
- **Line Items Table** — an expandable table with custom columns. Selecting the tool when a table already exists opens **Configure Line Items Table**.
- **Notes / Terms Block** — a multiline block for instructions, bank information, or correspondence body text.

Drag a tool onto the document, or click a tool and then draw on the document. Drawing works with **Snap: ON** (magnetic snapping to detected contours) or **Snap: OFF** (freeform). Use **Enlarge** for detailed review. Use **Save Preset** to persist the template and its layout to the database. Use **Clear all fields (n)** to remove all mapped fields from the current layout after confirmation.

#### Mapping fields

Select a drawn text field to open its popover. Each field has:

- A **label** that is printed or used as the field name.
- A special-function role grouped as **App-filled values**, **Calculated values** (financial documents only), or **Manual entry**.
- Typography controls for size, weight, and horizontal alignment.

App-filled roles include document numbers and dates, business and customer details, customer ID, purchase-order/reference, shipping details, payment terms/instructions/method, delivery terms, currency, and notes. Calculated roles include **Subtotal**, **Discount**, **Shipping / Handling**, **Tax amount**, **Tax rate**, **Total**, **Amount in words (total)**, **Amount paid / Deposit**, and **Balance due**. **Manual value** creates an ordinary freeform field that the user fills in per document.

Letterhead templates have a restricted role set. They can use dates, business/recipient details, subject/reference, sign-off, and letter body. Calculated financial roles and line-item content are not printed on letterheads. Reference-number and financial slots on a letterhead template are hidden in the letterhead editor.

#### Configuring the line-item table

Open **Configure Line Items Table** from the **Line Items Table** tool. The dialog provides:

- **Table Columns (n)** — each row has a drag handle, up/down buttons, an editable **Column Name**, a role selector, an **Aa** typography button, and a remove button.
- Column roles: **Description**, **Quantity (Qty)**, **Unit of Measure (UOM)**, **Unit Price / Rate**, **Line Discount (Disc %)**, **Line Total (Net Value)**, **Line Tax Rate / Treatment**, **Line Tax Amount**, **Item # / S/N**, and **Custom Text Column**.
- **＋ Add Column**, **🔍 Re-detect from Document**, and **🗑 Delete Table Grid**.
- **Column Typography** with size, weight, and alignment, plus **Apply size & weight to all columns**.

Table columns can also be reordered by dragging. Drag the saved column dividers and table boundary in the preview to match the stationery’s printed grid.

#### Typography and color

- The template-level **TEXT COLOR** preset applies to mapped field text, table cell text, and optional printed table lines. The presets are **Ink** (`#0f172a`), **Black** (`#000000`), and **Slate** (`#475569`).
- Mapped fields default to 11 px, Regular weight, left-aligned; numeric and monetary fields default to right alignment. Table columns default to 10.5 px, Medium weight, left-aligned; numeric columns default to right alignment, and the UOM column defaults to center.
- Font size ranges from 8 to 18 px in half-step increments. Weights are **Regular**, **Medium**, **Semibold**, and **Bold**. Alignment is **Left**, **Center**, or **Right**. Each field or column can be reset to its defaults.
- Long values in mapped fields do not shrink to fit. The field keeps its configured size and weight and expands rightward into the open document margin, avoiding leftward overlap with pre-printed labels or artwork.

#### Printed Table Grid

Stationery without a printed table can use the optional **PRINTED TABLE GRID** panel. It is off by default and draws only inside the saved table boundary. Controls are:

- **Print table grid**.
- **Line width**: Hairline 0.5 px, Fine 0.75 px, Standard 1 px, Medium 1.5 px, or Bold 2 px.
- **Column dividers**, **Row separators**, and **Header separator**. The header separator defaults off because stationery often already prints a rule below its headings.
- **Column labels**, which print each column’s saved name in the header strip using its configured typography.
- **Column label color**, which offers the three text colors plus **White** and **Light** for dark header bands.

Grid lines use the template **Text color**. Leave the grid off when the uploaded stationery already prints its own grid, so the application does not draw a second one.

#### Filling a Templated document

1. Open **Invoices** or **Letterhead**, choose the matching document type, and select **Templated** if the document did not open in that mode automatically.
2. Fill the fields shown under **{Template name} Fields**. The editor generates date inputs, checkboxes, large body text areas, and ordinary text inputs based on each mapped role and label.
3. For a financial template, fill the **Line Items Table**. Column inputs follow the template’s saved roles; calculated columns are read-only. Use **Enlarge Table** for a full-width editing view.
4. Review currency, tax rate/name, display options, and optional discount, shipping, and payment fields. The live preview updates the mapped totals.
5. Save a draft or issue the document.

If a financial template does not print a bill-to customer name, the editor asks for a **Customer name (for records)** so the document can still be recorded and searched. A letterhead asks for **Recipient / Addressee name (for records)**, **Letter date (for records)**, **Subject / reference (for records)**, and **Letter body (for records)** only when those fields are not mapped to printable slots.

Templated drafts can contain partial details once the user has entered content. When the template defines a saved line-item table, the main process checks that the rows fit before issue. A financial template whose rows exceed the saved table boundary is rejected with: `The line items exceed this template’s table boundary. Shorten an entry or remove a row before issuing.`

### 3.5 Templated letterhead

A Templated letterhead maps text fields onto uploaded letterhead stationery. It has no line-item table in the letterhead editor, no totals, and no tax or payment values. Use letterhead-appropriate fields such as recipient name/address, date, subject/reference, letter body, and sign-off. The internal letterhead reference is never printed.

## 4. Drafts, issuing, voiding, history, and search

### Drafts

- Saving a draft does not assign an official document number.
- A draft is locked to its document kind and entry mode.
- The **Save draft** button is enabled when the document has user-entered content and unsaved changes. Drafts may contain partial business/customer details and incomplete line items; the application stores placeholder names such as `Business` and `Customer` internally when necessary.
- Drafts can be continued or deleted. Deleting a draft requires confirmation. Issued and voided documents cannot be edited or deleted.
- A draft cannot be exported to PDF. Export attempts are rejected with `Issue the document before exporting a PDF.`

### Issuing

Issuing performs a final validation in the main process and writes the numbered document transactionally. The issued document is locked against editing.

Standard financial documents require:

- A valid business name, either from the form or from **Business setup**.
- A valid customer name.
- At least one line item with a description, a quantity greater than zero, and a unit price greater than or equal to zero.
- An issue date and, for a commercial invoice, a supply date.
- A tax rate from 0 to 100 and amounts within the supported limits.

Templated financial documents additionally require:

- A valid business identity, either from a mapped business-name field or from **Business setup**.
- A mapped bill-to customer name, or the record-only customer-name field when the template does not print one.
- Descriptions only when the saved table has a semantic **Description** column.
- When the template defines a line-item table, line items that fit its saved boundary.

Letterheads require a valid business name, an issue date, and some content: a recipient name, subject, letter body, or custom field. A letterhead does not require a customer.

Placeholder names are rejected for issued documents. The database contains triggers that reject `''`, `Business`, `Customer`, and `Assigned when issued` as issued business or customer names. The UI also checks the same conditions before enabling **Issue**.

Issue behavior:

- The official number is assigned only at issue, using the numbering series for the document’s mode, kind, and year.
- The document’s **Issue date** is set to the current local date. If the draft had an issue date, the **Due date** and **Valid until** date are shifted by the same number of days from the draft issue date. The **Supply date** is not shifted.
- Repeating an issue request for an already-issued document returns the existing issued record without assigning another number.
- A voided document cannot be re-issued. Start a replacement draft instead.
- Issuing does not create a PDF automatically. Export is a separate action.

### Voiding

An issued invoice or proforma can be voided from the editor. The **Void** action asks for a required **Reason for voiding**, then records the void status, timestamp, and reason. The official number remains assigned and visible in History.

Voiding is not offered for letterheads. Only issued invoices and proforma invoices display the Void action. A voided financial document can still be previewed and exported after voiding. The Standard generated layout marks the page **VOID** and prints the void reason; a Templated layout does not add a separate void overlay.

### History

**History** is organized into:

- **Drafts**, with sub-groups **Invoice drafts**, **Proforma invoice drafts**, and **Letterhead drafts**.
- **Invoices** — issued or voided invoices.
- **Proforma invoices** — issued or voided proforma invoices.
- **Letterheads** — issued letterheads.

Each row shows the customer/recipient, official number or `No number assigned`, creation time, status, entry mode (`Standard` or `Templated`), and total (letterheads show status instead of a total). Selecting a row opens a read-only saved preview.

History preview actions:

- Drafts: **Continue editing draft**.
- Issued/voided documents with a current saved PDF: **Export again** and **View in Explorer**.
- Issued/voided documents without a current PDF: **Export PDF**.

### Search

**Search** performs instant keyword matching across document numbers, customer details, line items, notes, references, and amounts. Filters are:

- **Type**: **All Types**, **Invoices**, **Proforma**, **Letterhead**.
- **Status**: **All**, **Issued**, **Drafts**, **Voided**.
- **Sort**: **Most Recent**, **Highest Total**, **Lowest Total**, **Customer Name (A-Z)**.

Letterhead results show their status instead of a financial total. Search results open the same saved preview as History. `Ctrl+F` (`Cmd+F`) opens Search from the workspace.

## 5. Calculations and validation

### Precision and limits

Shared calculation code is used by the live preview and by the main process. Amounts use fixed-precision integer arithmetic with `BigInt`; quantities use six decimal places; tax rates use four decimal places.

| Limit | Value |
| --- | --- |
| Maximum line or document amount | `999,999,999,999.9999` in the internal 4-decimal storage scale; `999,999,999,999.99` for a 2-decimal currency |
| Maximum quantity | `999,999,999.999999` |
| Maximum line items per document | 100 |
| Tax rate | 0–100% |
| Line discount | 0–100% |
| Document discount | Fixed amount up to the subtotal, or 0–100% |
| Amount paid | Cannot exceed the document total |

Malformed values and unsupported currencies are rejected. Currency fraction digits are resolved from the currency; currencies with unsupported precision are rejected.

### Calculation order

1. Sum line amounts (quantity × unit price, with any per-line discount applied).
2. Subtract the document-level discount (fixed or percent) from the subtotal.
3. Calculate tax per line using each line’s tax treatment, then scale the tax proportionally when a document discount is present.
4. Add shipping/handling.
5. Add tax to the discounted subtotal and shipping to produce the total.
6. Subtract **Amount Paid / Deposit** from the total to produce **Balance Due** (commercial invoices only).

Shipping is added after tax and is not taxed. Tax is rounded per line in the currency’s minor units. The tax breakdown presents taxable, zero-rated, and exempt bases. The application does not decide which tax treatment is legally correct for a transaction.

### Tax treatments

| Treatment | Behavior |
| --- | --- |
| **Use invoice rate** | Uses the document’s tax rate. |
| **Custom rate** | Uses the line’s own rate. |
| **Zero-rated** | Applies 0% and identifies the line as zero-rated. |
| **Exempt** | Applies no tax and identifies the line as exempt. |

### Per-line unit and discount persistence

The Standard form and Templated tables can display **Unit (UOM)** and **Disc %** columns. Both are optional. When shown, the values are saved with the document, restored when it is reopened, and included in saved and issued totals.

- **Unit** is free text up to 40 characters, such as `pcs`, `kg`, or `hrs`. It is descriptive and does not affect calculations.
- **Line discount** is a percentage from 0 to 100. It reduces the line amount before tax: `(quantity × unit price) × (1 − discount ÷ 100)`. It is not a fixed-amount discount; use the document-level **Discount** field for fixed amounts.
- Drafts keep incomplete or invalid line-discount text so work is not lost. Issuing validates it and rejects non-numeric values or values outside 0–100%.
- Clearing a unit or line-discount value removes it from the saved document; an earlier value does not reappear after saving.

Document-level discount, shipping/handling, and amount paid are also durable and included in saved/issued totals.

### Template fit and text overflow

- Standard documents use a live A4 measurement warning and an add-row guard. The warning is advisory; issuing is not blocked by the measurement.
- Templated financial documents with a saved line-item table use a deterministic server-side fit estimate when issuing. If the content exceeds the saved table boundary, issue is blocked.
- Mapped text fields keep their configured typography and overflow rightward rather than shrinking to fit.

## 6. Document numbering

### Series and defaults

The application keeps six independent numbering series:

| Series | Default prefix | UI card |
| --- | --- | --- |
| Standard invoices | `INV` | **Standard Invoices** |
| Templated invoices | `T-INV` | **Templated Invoices** |
| Standard proforma invoices | `PF` | **Standard Proforma** |
| Templated proforma invoices | `T-PF` | **Templated Proforma** |
| Standard letterheads | `LTR` | **Standard Letterhead** |
| Templated letterheads | `T-LTR` | **Templated Letterhead** |

Each series has a **Prefix (optional)** field and a **Next sequence number** field, plus a preview: **Next issued preview** for invoices/proformas and **Next internal reference** for letterheads. Letterhead previews include the note `Internal only — never printed on the letterhead.`

Global numbering settings are:

- **Separator**: `-`, `/`, `.`, `_`, or none.
- **Include Year** checkbox. When enabled, the four-digit year is inserted; when disabled, numbering is continuous without a year segment.
- **Number padding**: 4 digits, 3 digits, 5 digits, or no padding.

The printed number is built as:

```text
prefix + separator + year + separator + zero-padded sequence
```

A blank prefix omits the prefix segment. The sequence counter is keyed by entry mode, document kind, and year. With year display off, the year key is `0`, producing a continuous counter.

### Assignment and locks

- Drafts never consume a number. The number is assigned only when the document is issued.
- The numbering mode is fixed by the saved document: Standard documents use the Standard series; Templated documents use the Templated series.
- Letterhead numbers are internal references. They are not printed.
- Each of the six series has a lock badge, and a seventh lock covers the global separator/year/padding format. Badges show **Locked** or **Not set yet**.
- Saving a changed series prefix automatically locks that series. Saving a changed separator, year setting, or padding automatically locks the global format.
- Locks are confirmation guards, not immutable enforcement. Saving a change to a locked series opens **NUMBERING LOCK** with the message **Change locked numbering?** and a warning that existing documents may no longer line up with the new format. Confirming the change applies it.
- Entering a **Next sequence number** below the saved next number displays: `Below your already-issued numbers - this would create a duplicate.` This is a warning, not a hard block.
- Changing numbering later does not renumber existing documents. Voided documents keep their assigned number.

## 7. Preview and PDF export

### Preview

- The editor shows a live preview of the current document. Standard uses the application’s fixed A4 layout; Templated shows the uploaded stationery with mapped values and table rows positioned over it; Letterhead uses the standard or mapped letter layout.
- **Alignment guides** in the document editor’s preview toolbar show the saved table boundary and column dividers. The toggle is off by default. Guides are editing aids only and are not printed or exported.
- The template editor preview can be enlarged for detailed inspection. The line-item table can also be enlarged in the document editor.
- History preview renders the saved document against its saved template version and layout snapshot.

### PDF export rules

- Only issued and voided documents can be exported. Draft export is rejected.
- PDF generation is explicit. Issuing a document does not generate a PDF.
- PDFs are produced through Electron’s Chromium `printToPDF` pipeline with A4 page size, CSS page size preferred, print backgrounds enabled, and zero page margins.
- PDFs are written directly into the document export folders; there is no per-export save dialog.
- In the editor, the export control reads **Export issued PDF**, **Export void copy**, or **View in Explorer** depending on the document status and whether a current PDF already exists.

Export folders under `Documents\Business Logic` on Windows are:

| Entry mode | Document kind | Folder |
| --- | --- | --- |
| Standard | Invoice | `Standard Documents\Invoice` |
| Standard | Proforma invoice | `Standard Documents\Proforma Invoice` |
| Standard | Letterhead | `Standard Documents\Letterhead` |
| Templated | Invoice | `Templated Documents\Invoice` |
| Templated | Proforma invoice | `Templated Documents\Proforma Invoice` |
| Templated | Letterhead | `Templated Documents\Letterhead` |

On other platforms, the same folders are created under the operating system’s Documents directory.

PDF filenames are based on the official document number (or the internal ID if no number is available). The name replaces `[<>:"/\\|?*\x00-\x1F]` with `-` and trims trailing dots or spaces. Re-exporting the same document overwrites the same PDF path. The saved path is recorded in the database so History can reveal it in the file manager.

When a document is voided after a PDF was exported, the old PDF is no longer treated as the current copy. Exporting again produces the current post-void PDF; History then offers **Export again** and **View in Explorer**.

### PDF storage and backups

PDF files are stored outside the database and are **not included** in `.pobak` backups. A restored backup can contain a PDF path that does not exist on the restored computer; the application clears missing PDF paths at startup. Copy exported PDFs separately if they need to move with the database. On startup, the application also migrates recognized PDFs from older flat export folders into the current folder structure.

## 8. Business setup, settings, and appearance

### Business setup

**Business setup** contains five sections:

1. **Organization details** — business name, email, phone, address, tax ID, business registration number, and company logo. Logos can be PNG, JPG, WebP, or SVG up to 5 MB and can be scaled from 40% to 200%.
2. **Invoice defaults** — default currency for new documents.
3. **Document defaults** — whether new invoices include a due date and the default due days (0–365); whether new proformas include a valid-until date and the default validity days (0–365); whether to apply the business default tax rate; the default tax rate; the tax name; and default notes or payment terms.
4. **Document numbering & sequence** — the six series, global separator/year/padding, previews, and lock state described in section 6.
5. **Software license & ownership** — publisher information, website, support email, and the End User License Agreement.

The page’s **Save** button persists organization details, invoice/document defaults, and numbering. Unsaved changes are guarded when leaving the page.

### Settings

**Settings** contains:

- **Color theme** — **Point One Classic**, **Night City**, **Amethyst Dusk**, or **Blazing Flame**.
- **Typography** — font family (**Segoe UI**, **Arial**, **Verdana**, **Tahoma**, **Georgia**, **Trebuchet MS**, **Outfit**, or **Plus Jakarta Sans**) and interface font size from 12 to 24 px.
- **Device sign-in lock** — optional operating-system device authentication. It uses the platform authenticator (for example Windows Hello or Touch ID) through WebAuthn. No separate application password is created or stored.
- **Backup and restore** — encrypted backup creation and restore, described in section 9.
- **Clear business data** — workspace reset, described in section 9.

When device sign-in is enabled, the workspace is locked at application start, can be locked manually, and is also locked when the operating system screen locks or the computer suspends. Protected operations require the device sign-in to be unlocked first. Restoring a backup turns device sign-in off; the user can set it up again in Settings.

## 9. Backups, restore, and reset

### Encrypted backups

- **Create backup** opens **Create encrypted backup**. Enter and confirm a passphrase of 12–1024 characters (and no more than 4096 UTF-8 bytes).
- The default destination is `Documents\Business Logic\Backups`, with a filename such as `Point-One-Backup-2026-11-09T12-34-56-789Z.pobak`. The save dialog lets the user choose another folder or filename. The extension must be `.pobak`, and an existing destination is rejected with: `The backup destination already exists. Choose a new file name.`
- The `.pobak` container uses an authenticated header (`P1BKUP01`), a scrypt-derived AES-256 key (`N = 2^15`, `r = 8`, `p = 1`), and AES-256-GCM encryption. The passphrase cannot be recovered. Because the backup is passphrase-encrypted, it can be moved to another computer running a compatible application version.
- The backup contains the database contents: documents, drafts, line items, templates and template versions, layouts, numbering, business settings, document defaults, and appearance settings. It does not contain external PDF files or the machine-protected live database key.

### Restore

- **Restore backup** accepts `.pobak` encrypted backups and legacy `.db` / `.sqlite3` database backups. Legacy unencrypted backups trigger a warning because their contents can be read with a database viewer.
- Restoring replaces all invoices, templates, numbering records, and settings currently stored on the device. The user must confirm this replacement.
- Before replacing the live database, the application validates the backup’s SQLite integrity, schema version, application ID, required tables/columns, and foreign keys. For backups at the current schema version, it also validates document statuses/numbers, line-item values, tax treatments, template references, and numbering records. A staged copy is prepared and validated. During replacement, the current database is kept as a rollback copy until the restored database opens successfully.
- Restore turns off the device sign-in lock and reloads the application after about 1.8 seconds.
- Restoring does not restore exported PDF files. Keep separate copies of PDFs that must move with the workspace.

### Reset

**Clear business data** starts a fresh workspace while keeping the database schema and local preferences. The reset:

- Deletes saved documents, drafts, line items, templates, template versions, and numbering sequences; clears business details; and resets document defaults and numbering configuration to their built-in defaults.
- Keeps the encrypted SQLite database file, its schema, appearance preferences (theme, font, font size), and device sign-in settings.
- Can optionally delete PDF files that the database tracks inside the application’s recognized export folders. Other PDFs, PDFs outside those folders, and backup files are kept.
- Requires confirmation. If **Also delete exported PDF files** is selected, a second warning must also be confirmed. If device sign-in is enabled, the device authentication step is required as well.
- Reloads the application after about 0.9 seconds.

PDF deletion is limited to files whose recorded directory is one of the current or recognized legacy export folders and whose extension is `.pdf`. If a tracked path is outside those folders, the reset is rejected rather than deleting an arbitrary file.

## 10. Data storage and security architecture

### Local database and key

- The encrypted SQLite database is stored in Electron’s per-user application-data directory as `point-one-invoices.sqlite3`.
- A random 32-byte database key is stored separately as `database-key.bin`, protected with Electron `safeStorage` and the operating system’s credential store.
- The database uses `better-sqlite3-multiple-ciphers` with `cipher='sqlcipher'` and `legacy=4` (SQLCipher 4-compatible).
- If secure credential storage is unavailable, if the Linux session is using a basic-text key store, or if the key cannot be decrypted, the application refuses to open or replace the database. It does not silently generate a new key over existing encrypted data.
- The live database and its machine-protected key are not a portable pair. Do not copy only the live database file to another computer and expect it to open. Use an encrypted `.pobak` backup to move the workspace.

### Process boundary

The application separates the React UI from filesystem, database, and operating-system security operations:

```mermaid
flowchart LR
  UI[React renderer<br/>forms, previews, history] -->|restricted methods| P[Preload bridge<br/>context isolated]
  P -->|validated IPC requests| M[Electron main process<br/>validation, lifecycle, export]
  M --> DB[(Encrypted SQLite<br/>SQLCipher-compatible)]
  M --> OS[Electron safeStorage<br/>OS credential store]
  M --> FS[Local files<br/>templates, backups, PDFs]
  M --> OCR[Native OCR and OpenCV<br/>geometry detection]
```

- The renderer runs with context isolation enabled, Node integration disabled, and sandboxing enabled. It calls only the API exposed by the preload script.
- IPC handlers verify that the request comes from the application’s main frame and trusted origin. The window denies popups and blocks navigation to untrusted origins. A Content Security Policy restricts script, style, image, font, and connection sources.
- Protected IPC handlers also enforce the active license and the optional device-lock state. The main process revalidates document data, numbering, template fit, and lifecycle rules rather than trusting disabled buttons in the renderer.
- The active license record is stored as `license.json` and encrypted with `safeStorage`, so it is bound to the operating-system account that activated it. Offline licenses are Ed25519-signed and verified against an embedded public key.

### Data model

```mermaid
erDiagram
  INVOICES ||--o{ INVOICE_ITEMS : contains
  DOCUMENT_TEMPLATES ||--o{ DOCUMENT_TEMPLATE_VERSIONS : versions
  INVOICES }o..|| DOCUMENT_TEMPLATES : "optional template association"
  INVOICES }o..|| DOCUMENT_TEMPLATE_VERSIONS : "saved version snapshot"
  MODE_SEQUENCES {
    string mode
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

`INVOICES` stores document kind, status, business and customer details, dates, currency, tax defaults, entry mode/template references, lifecycle timestamps, and metadata for fields not represented as dedicated columns. `INVOICE_ITEMS` stores ordered descriptions, scaled quantity and price values, custom columns, and line tax treatment. `DOCUMENT_TEMPLATE_VERSIONS` stores the file content, OCR data, layout plan, and typography/grid settings used for saved-document snapshots. Template deletion is a soft delete, so existing documents can retain their saved version.

Business settings, document defaults, appearance settings, security settings, and numbering counters are stored separately. Foreign-key constraints tie line items to their invoice and template versions to their template. Numbering is stored per entry mode, document kind, and year, with a legacy sequence table kept in sync for backup validation.

## 11. Technology and development

### Technology stack

| Layer | Implementation |
| --- | --- |
| Desktop shell | Electron ^45.0.0 |
| Build tooling | `electron-vite` ^4.0.0, Vite ^7.1.5 |
| UI | React ^19.1.1, TypeScript ~5.9.2 |
| Storage | `better-sqlite3-multiple-ciphers` ^13.0.3 (SQLCipher-compatible) |
| Template analysis | `@techstark/opencv-js` 5.0.0-release.1; native OCR scripts for Windows and macOS |
| PDF output | Electron Chromium `printToPDF` |
| Development runtime | Node.js 22.12 or newer and npm |

### Source layout

| Location | Responsibility |
| --- | --- |
| `src/main/` | Electron window and IPC handlers, SQLite store and migrations, encryption, backup/restore, PDF export, OCR, security, and geometry detection. |
| `src/preload/` | Restricted methods exposed through Electron context isolation. |
| `src/renderer/src/` | React screens, invoice editor, template builder, previews, history, search, settings, and styles. |
| `src/shared/` | Shared document types, currency data, validation, money/tax calculations, and template-layout helpers. |
| `scripts/` | Native OCR and PDF-rasterization scripts used by template analysis. |

### Install, develop, and build

```powershell
npm install
npm run dev
```

Build the main, preload, and renderer assets:

```powershell
npm run build
```

The build output is under `out/`. There is no configured automated test script. A successful build verifies compilation, not every interactive UI, OCR, database restore, or printed-PDF scenario.

Rebuild the native SQLite module for the target Electron runtime when needed:

```powershell
npm run rebuild:native
```

### Packaging

Windows x64 packaging is configured with `electron-builder`:

```powershell
npm run package:dir
npm run package:installer
npm run package:portable
npm run package:all
```

- `package:dir` creates an unpacked application directory.
- `package:installer` creates an NSIS installer.
- `package:portable` creates a portable executable.
- `package:all` builds the configured Windows targets.

Output is written to `dist/`. The NSIS installer allows the installation directory to be changed and creates desktop and Start Menu shortcuts. The portable artifact is named `Business Logic Portable <version>.exe`. Packaging is configured but has not been verified as a signed, release-ready installer in this repository.

### Platform support for template analysis

- **Windows:** native OCR and PDF-to-image conversion are implemented through PowerShell scripts.
- **macOS:** native OCR and PDF-to-image conversion are implemented through Swift scripts.
- **Linux:** native OCR is not implemented, and PDF template rasterization is not supported by the current scripts. Database protection also requires a supported secure credential store; the Linux `basic_text` backend is rejected.

### Optional local AI code

The main process contains local Ollama integration code (`ai:check-status` and `ai:run-mapping`, default endpoint `http://127.0.0.1:11434`, default model `llama3.2:1b`). The current renderer does not expose a control that invokes the mapping action; treat local-model-assisted mapping as dormant and use manual mapping, OCR, and OpenCV detection.

## 12. Current limitations and operational notes

The following are not implemented or are intentionally limited:

- No NRS e-invoicing, UBL/XML e-invoice export, or automatic jurisdiction-specific tax compliance.
- No multi-user accounts, cloud sync, shared numbering, or simultaneous multi-computer editing.
- No credit-note or correction-document workflow. Void an issued financial document and create a replacement draft.
- No automatic payment ledger, reconciliation, or accounts-receivable tracking. **Amount Paid / Deposit** is a document field only.
- Standard-form A4 table overflow is a warning, not an issue-time block. Templated financial documents with a saved line-item table enforce that table boundary at issue.
- Letterheads cannot be voided in the application and do not use financial totals, tax, discounts, shipping, payments, or line items.
- The Standard generated layout marks a voided page **VOID** and prints the void reason. Templated PDF exports do not add a separate void watermark.
- Automatic OCR, contour detection, and column detection can be incomplete or inaccurate. Manual review and mapping are required.
- When multiple active templates exist for one document kind, new documents use the first matching template in the Templates list; the document editor does not provide a template picker. Keep one active template per kind when the choice matters.
- Linux does not have native template OCR or PDF template rasterization. Its database protection requires supported secure credential storage.
- PDF files are not part of `.pobak` backups, and the live database plus machine-protected key are not a portable pair.
- Installer and portable packaging are configured for Windows x64 but are not verified release artifacts in this repository.
- The Microsoft Store (MSIX) packaging is a scaffold: it still requires a Partner Center identity, a signing certificate, the Windows SDK, and Store certification.
- There is no automated test suite.
- The Ollama-assisted mapping code path is not exposed in the current UI.

Business addresses are free-text fields. Users are responsible for supplying accurate names, addresses, tax identifiers, tax wording, rates, treatments, and other information required by their jurisdiction. This application is a document-generation tool, not a tax or legal compliance service.

## 13. Troubleshooting

| Symptom or message | Likely cause and action |
| --- | --- |
| `This computer’s secure credential storage is unavailable, so Point One cannot safely open its database.` | The OS key store is unavailable. Sign in to a supported desktop session or repair the system credential store, then reopen the app. |
| `Point One could not unlock its protected database key...` | `database-key.bin` is damaged or belongs to another computer account. Restore a recent encrypted backup or recover the original key file. Do not delete the database. |
| `The protected database key is missing...` | The app will not replace a missing key over existing encrypted data. Restore a backup or recover the original key file. |
| `Set your business name in Settings before issuing this document.` | A templated layout has no mapped business-name field and Business setup is empty. Set the business name. |
| `Enter the customer name for records before issuing this document.` | The template does not print a bill-to name. Fill the record-only customer-name field. |
| `The line items exceed this template’s table boundary...` | Shorten descriptions, reduce row count, or increase the saved table area before issuing. |
| `These entries exceed the A4 table area...` | The Standard preview may clip the table. Shorten an entry or remove a row. |
| `Issue the document before exporting a PDF.` | Drafts cannot be exported. Issue the document first. |
| `This document has no exported PDF at the saved location.` | Export the document again, or the saved file was moved or deleted. |
| `The backup destination already exists. Choose a new file name.` | The save dialog chose an existing file. Choose a new `.pobak` filename. |
| `Could not decrypt this backup...` | Wrong passphrase or a damaged/altered backup. Use the original passphrase and an intact copy. |
| `This backup was created by an unsupported version of Point One.` | The backup schema is newer or older than this app supports. Use a compatible app version. |
| Device sign-in setup or unlock fails | The platform authenticator is unavailable or the prompt was cancelled. Retry, or disable device sign-in from an authenticated session. Restoring a backup clears the lock. |

## 14. Licensing and activation

The application requires activation before it opens the workspace. An unlicensed installation shows only the activation screen: it cannot create, save, issue, export, or view documents, settings, or templates.

### License sources

One application, two distributables, three license sources:

| Distributable | License sources | How the app verifies |
| --- | --- | --- |
| Direct (NSIS/portable) | Offline license, Lemon Squeezy key | Local signature check, or Lemon Squeezy License API |
| Store (MSIX) | Microsoft Store entitlement | Store license check through a bundled native helper |

- **Offline license** — a signed `.pol` file or activation code issued by the internal generator for manual/flashdrive sales. It is perpetual by default, verifies locally without internet, and can be machine-bound. Clearing a license does not resurrect an older one.
- **Lemon Squeezy** — the customer buys through your checkout link, receives a license key, and enters it on the activation screen. The app activates the key against Lemon Squeezy, binds it to the machine, and revalidates periodically with an offline grace period.
- **Microsoft Store** — the Store build is acquired through the Store. Its entitlement is read from the packaged MSIX; no license key is entered.

### Activation screen

The direct build offers two paths: **License key** (Lemon Squeezy) and **Offline license** (paste a `.pol` file or activation code). The offline path shows the installation's **machine ID**, which the license provider uses to issue a machine-bound license.

The Store build shows a "acquire through the Microsoft Store" message when it is not entitled.

### License generator (internal, offline only)

A separate Node CLI under `tools/license-generator/` signs offline licenses:

```powershell
npm run license:keypair   # generate the signing keypair
npm run license:issue -- --customer-name "Acme Ltd" --customer-email "a@b.co" --out "Acme-Ltd.pol"
npm run license:verify -- "Acme-Ltd.pol"
```

The private key is never shipped with the application. Publish the public key by copying `tools/license-generator/keys/public.pem` to `resources/license-public-key.pem` or setting `POINT_ONE_LICENSE_PUBLIC_KEY` at build time.

### Security boundaries

- The active license record is stored as `license.json` and encrypted with the operating system's secure storage, so it cannot be copied to another machine account.
- Offline licenses are signed with Ed25519; the application embeds only the public key.
- Lemon Squeezy activation binds to a machine identifier and the service's activation limit.
- The Store entitlement is the strongest anti-copying option because it is tied to the buyer's Microsoft account, not a local file.
- No license mechanism is uncrackable. These layers stop casual copying and resale, not determined piracy.

### Channel notes

- Upload only the **Direct** installer to Lemon Squeezy or to manual customers. The **Store** MSIX expects a Store entitlement and will not activate through Lemon Squeezy.
- The Store channel cannot self-update or link to external checkout; the Store handles purchase, updates, and refunds.
- Offline licenses cannot be remotely revoked once issued. Use machine binding or an expiry date when revocation matters.
