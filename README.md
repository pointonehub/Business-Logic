# Point One Business Logic — Desktop foundation

A Windows-first Electron desktop application for creating invoices and proforma invoices. Product name is a working title until brand clearance is complete.

## Stack

- Electron 45 + electron-vite
- React + TypeScript
- Local-first desktop shell with context isolation and renderer sandboxing enabled
- SQLCipher-compatible encrypted SQLite database in Electron's per-user application data directory
- `better-sqlite3-multiple-ciphers` configured for SQLCipher 4-compatible encryption
- SQLCipher driver ships with a Node-API prebuild; its Electron 45 runtime compatibility was checked on Windows x64

## Requirements

- Node.js 22.12+
- npm

## Run locally

```powershell
npm install
npm exec -- install-electron --no
npm run dev
```

Electron downloads its runtime binary on first use. Run the `install-electron` command while online to prepare the local development environment before working offline. `npm run build` compiles the application but does not create a Windows installer; installer packaging still needs to be configured.

## Current workflow

- Choose between an invoice and a proforma invoice.
- Enter issuer and customer details, line items, currency, tax, dates, and payment notes.
- Save drafts locally without consuming an official document number.
- Issue a proforma or invoice explicitly. Issuance assigns a sequential number from its own document-type sequence and locks the record; repeat exports retain that number.
- Delete unissued drafts. Issued documents cannot be edited or deleted; they can be voided with a recorded reason and timestamp.
- Reopen saved documents from Recent Documents.
- Preview the document live. Subtotals, tax, and totals are recalculated and validated in the main process when saved or issued.
- Review drafts in the live app preview. Only issued or voided documents can be exported to PDF.
- Exported PDFs are stored directly in `Documents/Business Logic/Invoice` or `Documents/Business Logic/Proforma Invoice`, named with their document number; History can reveal that file in the system file manager.

Invoices, line items, lifecycle status, issuance/void timestamps, void reasons, and per-type/year number sequences are stored in relational tables in `point-one-invoices.sqlite3` in Electron's per-user application data directory. Invoice details and line items are not stored as JSON blobs. The database uses the SQLCipher 4-compatible cipher mode, with a random 256-bit key generated automatically on first launch. The key is wrapped by Electron's OS credential storage (Windows DPAPI, macOS Keychain, or a supported Linux secret store); Linux sessions without secure credential storage are rejected. Existing plaintext databases are encrypted automatically during startup.

The database key stays with the local OS account. A fresh installation on another computer automatically creates its own encrypted database and key. To move existing records, use the app's passphrase-encrypted `.pobak` backup and restore flow; do not copy the live database and key files to another computer. Backups remain portable and require their backup passphrase. Enable BitLocker/device encryption as an additional layer, and do not enter card numbers, banking credentials, or other secrets in invoice notes. The application currently supports one local user and machine; shared numbering and multi-computer access are not implemented. Template ingestion and AI drafting are not yet implemented.

