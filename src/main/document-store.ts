import Database from 'better-sqlite3-multiple-ciphers'
import { randomUUID } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { appearanceThemes, type AppearanceSettings, type BusinessSettings, type DocumentDefaults, type DocumentKind, type DocumentStatus, type DocumentTemplate, type DocumentTemplateContent, type InvoiceDetails, type InvoiceDraftInput, type LineItem, type SavedInvoice, type TemplateKind, type TemplateLayoutPlan, type TemplateOcrResult } from '../shared/invoice'
import { generateAdaptiveLayoutPlan } from '../shared/spatial-mapper'
import { isValidCurrency } from '../shared/currencies'

const schemaVersion = 11
const pointOneApplicationId = 0x50314c47

type InvoiceRow = {
  id: string
  kind: DocumentKind
  status: DocumentStatus
  company_name: string
  company_email: string
  company_address: string
  customer_name: string
  customer_email: string
  customer_address: string
  invoice_number: string | null
  issue_date: string
  due_date: string
  valid_until_date: string
  currency: string
  tax_rate: number
  notes: string
  issued_at: string | null
  voided_at: string | null
  void_reason: string | null
  pdf_path: string | null
  created_at: string
  updated_at: string
  custom_fields?: string | null
  template_id?: string | null
}

type ItemRow = { id: string; description: string; quantity: number; unit_price: number; custom_columns?: string | null }

function text(value: unknown, field: string, maxLength: number, required = false): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}.`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new Error(`${field} is required.`)
  if (trimmed.length > maxLength) throw new Error(`${field} is too long.`)
  return trimmed
}

function normalizeInput(raw: unknown): InvoiceDraftInput {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid invoice draft.')
  const input = raw as Partial<InvoiceDraftInput>
  if (input.kind !== 'proforma' && input.kind !== 'commercial') throw new Error('Invalid invoice type.')
  const details = input.details as Partial<InvoiceDetails> | undefined
  if (!details || typeof details !== 'object') throw new Error('Invoice details are missing.')
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) throw new Error('Add between 1 and 100 line items.')

  const currency = text(details.currency, 'currency', 5, true).toUpperCase()
  if (!isValidCurrency(currency)) throw new Error(`Unsupported currency '${currency}'.`)
  const taxRate = Number(details.taxRate)
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error('Tax rate must be between 0 and 100%.')
  const items: LineItem[] = input.items.map((rawItem, index) => {
    if (!rawItem || typeof rawItem !== 'object') throw new Error(`Invalid line item ${index + 1}.`)
    const item = rawItem as Partial<LineItem>
    const description = text(item.description, `Line item ${index + 1} description`, 200, true)
    const quantity = Number(item.quantity)
    const unitPrice = Number(item.unitPrice)
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error(`Line item ${index + 1} needs a quantity greater than zero.`)
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error(`Line item ${index + 1} needs a valid unit price.`)
    const customColumns: Record<string, string> = {}
    if (item.customColumns && typeof item.customColumns === 'object') {
      for (const [k, v] of Object.entries(item.customColumns)) {
        if (typeof v === 'string') customColumns[k] = v
      }
    }
    return {
      id: text(item.id, 'line item id', 100, true),
      description,
      quantity: String(quantity),
      unitPrice: String(unitPrice),
      customColumns,
    }
  })

  const customFields: Record<string, string> = {}
  if (details.customFields && typeof details.customFields === 'object') {
    for (const [k, v] of Object.entries(details.customFields)) {
      if (typeof v === 'string') customFields[k] = v
    }
  }

  const normalizedDetails: InvoiceDetails = {
    companyName: text(details.companyName, 'Business name', 200, true),
    companyEmail: text(details.companyEmail, 'Business email', 254),
    companyAddress: text(details.companyAddress, 'Business address', 500),
    customerName: text(details.customerName, 'Customer name', 200, true),
    customerEmail: text(details.customerEmail, 'Customer email', 254),
    customerAddress: text(details.customerAddress, 'Customer address', 500),
    invoiceNumber: text(details.invoiceNumber, 'Document number', 80),
    issueDate: text(details.issueDate, 'Issue date', 20),
    dueDate: text(details.dueDate, 'Due date', 20),
    validUntilDate: text(details.validUntilDate, 'Valid until date', 20),
    currency,
    taxRate: String(taxRate),
    notes: text(details.notes, 'Notes', 2000),
    customFields,
  }
  return {
    id: typeof input.id === 'string' ? input.id : undefined,
    kind: input.kind,
    templateId: typeof input.templateId === 'string' ? input.templateId : null,
    details: normalizedDetails,
    items,
  }
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

function toSavedInvoice(row: InvoiceRow, itemRows: ItemRow[]): SavedInvoice {
  let customFields: Record<string, string> | undefined
  if (row.custom_fields) {
    try {
      customFields = JSON.parse(row.custom_fields)
    } catch {
      customFields = undefined
    }
  }

  const details: InvoiceDetails = {
    companyName: row.company_name,
    companyEmail: row.company_email,
    companyAddress: row.company_address,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerAddress: row.customer_address,
    invoiceNumber: row.invoice_number || '',
    issueDate: row.issue_date,
    dueDate: row.due_date,
    validUntilDate: row.valid_until_date,
    currency: row.currency,
    taxRate: String(row.tax_rate),
    notes: row.notes,
    ...(customFields ? { customFields } : {}),
  }
  const items = itemRows.map((item): LineItem => {
    let customColumns: Record<string, string> | undefined
    if (item.custom_columns) {
      try {
        customColumns = JSON.parse(item.custom_columns)
      } catch {
        customColumns = undefined
      }
    }
    return {
      id: item.id,
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: String(item.unit_price),
      ...(customColumns ? { customColumns } : {}),
    }
  })
  const subtotal = roundMoney(items.reduce((sum, item) => sum + roundMoney(Number(item.quantity) * Number(item.unitPrice)), 0))
  const tax = roundMoney(subtotal * (row.tax_rate / 100))
  return {
    id: row.id,
    kind: row.kind,
    templateId: row.template_id || null,
    status: row.status,
    issuedAt: row.issued_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    pdfPath: row.pdf_path,
    details,
    items,
    subtotal,
    tax,
    total: roundMoney(subtotal + tax),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function createCurrentTables(database: Database.Database): void {
  database.exec(`
    PRAGMA application_id = ${pointOneApplicationId};
    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial')),
      status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'void')),
      company_name TEXT NOT NULL,
      company_email TEXT NOT NULL DEFAULT '',
      company_address TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL DEFAULT '',
      customer_address TEXT NOT NULL DEFAULT '',
      invoice_number TEXT UNIQUE,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      valid_until_date TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL CHECK (length(currency) >= 2 AND length(currency) <= 5),
      tax_rate REAL NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
      notes TEXT NOT NULL DEFAULT '',
      issued_at TEXT,
      voided_at TEXT,
      void_reason TEXT,
      pdf_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      custom_fields TEXT,
      template_id TEXT,
      CHECK (
        (status = 'draft' AND invoice_number IS NULL AND issued_at IS NULL AND voided_at IS NULL)
        OR (status = 'issued' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NULL)
        OR (status = 'void' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NOT NULL AND length(trim(void_reason)) > 0)
      )
    );
    CREATE INDEX IF NOT EXISTS invoices_updated_at_idx ON invoices(updated_at DESC);
    CREATE INDEX IF NOT EXISTS invoices_customer_name_idx ON invoices(customer_name COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS invoice_items (
      id TEXT NOT NULL,
      invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK (position >= 0),
      description TEXT NOT NULL,
      quantity REAL NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL CHECK (unit_price >= 0),
      custom_columns TEXT,
      PRIMARY KEY (invoice_id, id),
      UNIQUE(invoice_id, position)
    );
    CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON invoice_items(invoice_id, position);
    CREATE TABLE IF NOT EXISTS sequences (
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial')),
      year INTEGER NOT NULL,
      current_value INTEGER NOT NULL CHECK (current_value >= 0),
      PRIMARY KEY (kind, year)
    );
    CREATE TABLE IF NOT EXISTS business_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      company_name TEXT NOT NULL DEFAULT '',
      company_email TEXT NOT NULL DEFAULT '',
      company_address TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'NGN' CHECK (length(currency) >= 2 AND length(currency) <= 5),
      tax_rate REAL NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
      company_logo TEXT NOT NULL DEFAULT '',
      company_logo_scale INTEGER NOT NULL DEFAULT 100 CHECK (company_logo_scale BETWEEN 30 AND 300)
    );
    INSERT OR IGNORE INTO business_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS document_defaults (id INTEGER PRIMARY KEY CHECK (id = 1), use_due_date INTEGER NOT NULL DEFAULT 0 CHECK (use_due_date IN (0, 1)), due_days INTEGER NOT NULL DEFAULT 30 CHECK (due_days BETWEEN 0 AND 365), use_valid_until INTEGER NOT NULL DEFAULT 0 CHECK (use_valid_until IN (0, 1)), valid_until_days INTEGER NOT NULL DEFAULT 30 CHECK (valid_until_days BETWEEN 0 AND 365), default_notes TEXT NOT NULL DEFAULT '', apply_default_tax INTEGER NOT NULL DEFAULT 1 CHECK (apply_default_tax IN (0, 1)));
    INSERT OR IGNORE INTO document_defaults (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS security_settings (id INTEGER PRIMARY KEY CHECK (id = 1), os_lock_enabled INTEGER NOT NULL DEFAULT 0 CHECK (os_lock_enabled IN (0, 1)), credential_id TEXT, public_key TEXT, algorithm INTEGER, signature_count INTEGER NOT NULL DEFAULT 0 CHECK (signature_count >= 0), CHECK ((os_lock_enabled = 0) OR (credential_id IS NOT NULL AND public_key IS NOT NULL AND algorithm IS NOT NULL)));
    INSERT OR IGNORE INTO security_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS appearance_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      theme_id TEXT NOT NULL DEFAULT 'point-one-classic',
      brand_ink TEXT NOT NULL DEFAULT '#0D1017',
      brand_text TEXT NOT NULL DEFAULT '#E0DFE4',
      brand_surface TEXT NOT NULL DEFAULT '#EEEFEF',
      brand_muted_surface TEXT NOT NULL DEFAULT '#E9ECEF',
      brand_accent TEXT NOT NULL DEFAULT '#9DB6D4',
      font_family TEXT NOT NULL DEFAULT 'Segoe UI',
      font_size INTEGER NOT NULL DEFAULT 17 CHECK (font_size BETWEEN 12 AND 24)
    );
    INSERT OR IGNORE INTO appearance_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS document_templates (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('commercial', 'proforma', 'other')),
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
      content BLOB NOT NULL CHECK (length(content) BETWEEN 1 AND 26214400),
      updated_at TEXT NOT NULL,
      ocr_data TEXT,
      layout_plan TEXT,
      is_preset INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS document_templates_kind_name_idx ON document_templates(kind, name COLLATE NOCASE);
  `)
}

function migrateV1ToV2(database: Database.Database): void {
  // Existing locally saved documents were drafts; the earlier app assigned a number too early.
  // Rebuild the parent/child tables so drafts can have a NULL official number, preserving their content.
  database.pragma('foreign_keys = OFF')
  try {
    database.exec('BEGIN IMMEDIATE')
    database.exec(`
      ALTER TABLE invoice_items RENAME TO invoice_items_v1;
      ALTER TABLE invoices RENAME TO invoices_v1;
      DROP INDEX IF EXISTS invoices_updated_at_idx;
      DROP INDEX IF EXISTS invoices_customer_name_idx;
      DROP INDEX IF EXISTS invoice_items_invoice_idx;
    `)
    createCurrentTables(database)
    database.exec(`
      INSERT INTO invoices (
        id, kind, status, company_name, company_email, company_address, customer_name, customer_email,
        customer_address, invoice_number, issue_date, due_date, currency, tax_rate, notes,
        issued_at, voided_at, void_reason, created_at, updated_at
      ) SELECT id, kind, 'draft', company_name, company_email, company_address, customer_name, customer_email,
        customer_address, NULL, issue_date, due_date, currency, tax_rate, notes,
        NULL, NULL, NULL, created_at, updated_at FROM invoices_v1;
      INSERT INTO invoice_items (id, invoice_id, position, description, quantity, unit_price)
        SELECT id, invoice_id, position, description, quantity, unit_price FROM invoice_items_v1;
      DROP TABLE invoice_items_v1;
      DROP TABLE invoices_v1;
      UPDATE sequences SET current_value = 0;
      PRAGMA user_version = ${schemaVersion};
    `)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  } finally {
    database.pragma('foreign_keys = ON')
  }
}

function initialize(database: Database.Database): void {
  database.pragma('journal_mode = WAL')
  database.pragma('foreign_keys = ON')
  database.pragma('busy_timeout = 5000')
  const currentVersion = database.pragma('user_version', { simple: true }) as number
  const hasInvoices = Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invoices'").get())
  if (currentVersion > schemaVersion) throw new Error('The invoice database was created by a newer version of Point One.')
  if (hasInvoices && currentVersion < 2) migrateV1ToV2(database)
  else {
    createCurrentTables(database)
    const appearanceColumns = database.pragma('table_info(appearance_settings)') as { name: string }[]
    if (!appearanceColumns.some((column) => column.name === 'theme_id')) database.exec("ALTER TABLE appearance_settings ADD COLUMN theme_id TEXT NOT NULL DEFAULT 'point-one-classic'")
    const businessColumns = database.pragma('table_info(business_settings)') as { name: string }[]
    if (!businessColumns.some((column) => column.name === 'company_logo')) database.exec("ALTER TABLE business_settings ADD COLUMN company_logo TEXT NOT NULL DEFAULT ''")
    if (!businessColumns.some((column) => column.name === 'company_logo_scale')) database.exec("ALTER TABLE business_settings ADD COLUMN company_logo_scale INTEGER NOT NULL DEFAULT 100")
    const templateColumns = database.pragma('table_info(document_templates)') as { name: string }[]
    if (!templateColumns.some((column) => column.name === 'ocr_data')) database.exec("ALTER TABLE document_templates ADD COLUMN ocr_data TEXT")
    if (!templateColumns.some((column) => column.name === 'layout_plan')) database.exec("ALTER TABLE document_templates ADD COLUMN layout_plan TEXT")
    if (!templateColumns.some((column) => column.name === 'is_preset')) database.exec("ALTER TABLE document_templates ADD COLUMN is_preset INTEGER NOT NULL DEFAULT 1")
    const invoiceColumns = database.pragma('table_info(invoices)') as { name: string }[]
    if (!invoiceColumns.some((column) => column.name === 'custom_fields')) database.exec("ALTER TABLE invoices ADD COLUMN custom_fields TEXT")
    if (!invoiceColumns.some((column) => column.name === 'template_id')) database.exec("ALTER TABLE invoices ADD COLUMN template_id TEXT")
    const itemColumns = database.pragma('table_info(invoice_items)') as { name: string }[]
    if (!itemColumns.some((column) => column.name === 'custom_columns')) database.exec("ALTER TABLE invoice_items ADD COLUMN custom_columns TEXT")
    if (hasInvoices && currentVersion < 3) database.exec('ALTER TABLE invoices ADD COLUMN pdf_path TEXT')
    if (hasInvoices && currentVersion < 8) {
      if (!invoiceColumns.some((column) => column.name === 'valid_until_date')) database.exec("ALTER TABLE invoices ADD COLUMN valid_until_date TEXT NOT NULL DEFAULT ''")
      const defaultsColumns = database.pragma('table_info(document_defaults)') as { name: string }[]
      if (!defaultsColumns.some((column) => column.name === 'use_due_date')) database.exec('ALTER TABLE document_defaults ADD COLUMN use_due_date INTEGER NOT NULL DEFAULT 0 CHECK (use_due_date IN (0, 1))')
      if (!defaultsColumns.some((column) => column.name === 'use_valid_until')) database.exec('ALTER TABLE document_defaults ADD COLUMN use_valid_until INTEGER NOT NULL DEFAULT 0 CHECK (use_valid_until IN (0, 1))')
      if (!defaultsColumns.some((column) => column.name === 'valid_until_days')) database.exec('ALTER TABLE document_defaults ADD COLUMN valid_until_days INTEGER NOT NULL DEFAULT 30 CHECK (valid_until_days BETWEEN 0 AND 365)')
    }

    // Migration to version 11: relax currency CHECK constraints to allow all global ISO currencies
    const bSettingsSql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='business_settings'").get() as { sql: string } | undefined)?.sql || ''
    if (bSettingsSql.includes("CHECK (currency IN ('NGN', 'USD', 'GBP', 'EUR'))")) {
      database.exec(`
        CREATE TABLE business_settings_new (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          company_name TEXT NOT NULL DEFAULT '',
          company_email TEXT NOT NULL DEFAULT '',
          company_address TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'NGN' CHECK (length(currency) >= 2 AND length(currency) <= 5),
          tax_rate REAL NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
          company_logo TEXT NOT NULL DEFAULT '',
          company_logo_scale INTEGER NOT NULL DEFAULT 100 CHECK (company_logo_scale BETWEEN 30 AND 300)
        );
        INSERT INTO business_settings_new (id, company_name, company_email, company_address, currency, tax_rate, company_logo, company_logo_scale)
          SELECT id, company_name, company_email, company_address, currency, tax_rate, company_logo, company_logo_scale FROM business_settings;
        DROP TABLE business_settings;
        ALTER TABLE business_settings_new RENAME TO business_settings;
      `)
    }

    const invSql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='invoices'").get() as { sql: string } | undefined)?.sql || ''
    if (invSql.includes("CHECK (currency IN ('NGN', 'USD', 'GBP', 'EUR'))")) {
      database.pragma('foreign_keys = OFF')
      database.exec(`
        CREATE TABLE invoices_new (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL DEFAULT 'commercial' CHECK (kind IN ('commercial', 'proforma')),
          status TEXT NOT NULL CHECK (status IN ('draft', 'issued', 'void')),
          company_name TEXT NOT NULL,
          company_email TEXT NOT NULL DEFAULT '',
          company_address TEXT NOT NULL DEFAULT '',
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL DEFAULT '',
          customer_address TEXT NOT NULL DEFAULT '',
          invoice_number TEXT UNIQUE,
          issue_date TEXT NOT NULL,
          due_date TEXT NOT NULL,
          valid_until_date TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL CHECK (length(currency) >= 2 AND length(currency) <= 5),
          tax_rate REAL NOT NULL CHECK (tax_rate >= 0 AND tax_rate <= 100),
          notes TEXT NOT NULL DEFAULT '',
          issued_at TEXT,
          voided_at TEXT,
          void_reason TEXT,
          pdf_path TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          custom_fields TEXT,
          template_id TEXT,
          CHECK (
            (status = 'draft' AND invoice_number IS NULL AND issued_at IS NULL AND voided_at IS NULL)
            OR (status = 'issued' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NULL)
            OR (status = 'void' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NOT NULL AND void_reason IS NOT NULL)
          )
        );
        INSERT INTO invoices_new (id, kind, status, company_name, company_email, company_address, customer_name, customer_email, customer_address, invoice_number, issue_date, due_date, valid_until_date, currency, tax_rate, notes, issued_at, voided_at, void_reason, pdf_path, created_at, updated_at, custom_fields, template_id)
          SELECT id, kind, status, company_name, company_email, company_address, customer_name, customer_email, customer_address, invoice_number, issue_date, due_date, COALESCE(valid_until_date, ''), currency, tax_rate, notes, issued_at, voided_at, void_reason, pdf_path, created_at, updated_at, custom_fields, template_id FROM invoices;
        DROP TABLE invoices;
        ALTER TABLE invoices_new RENAME TO invoices;
      `)
      database.pragma('foreign_keys = ON')
    }

    database.pragma(`user_version = ${schemaVersion}`)
  }
  const violations = database.pragma('foreign_key_check') as unknown[]
  if (violations.length) throw new Error('The local invoice database contains invalid linked records.')
}

function exportPlaintextDatabase(source: Database.Database, destination: string): void {
  const quoteIdentifier = (value: string): string => `"${value.replace(/"/g, '""')}"`
  const schema = source.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'trigger' THEN 2 ELSE 3 END, name").all() as { type: string; name: string; sql: string }[]
  const tables = schema.filter((entry) => entry.type === 'table')
  const output = new Database(destination)
  try {
    output.pragma('foreign_keys = OFF')
    output.exec('BEGIN IMMEDIATE')
    try {
      for (const table of tables) output.exec(table.sql)
      for (const table of tables) {
        const columns = (source.pragma(`table_info(${quoteIdentifier(table.name)})`) as { name: string }[]).map((column) => column.name)
        if (!columns.length) continue
        const columnSql = columns.map(quoteIdentifier).join(', ')
        const placeholders = columns.map(() => '?').join(', ')
        const insert = output.prepare(`INSERT INTO ${quoteIdentifier(table.name)} (${columnSql}) VALUES (${placeholders})`)
        for (const row of source.prepare(`SELECT ${columnSql} FROM ${quoteIdentifier(table.name)}`).iterate() as Iterable<Record<string, unknown>>) {
          insert.run(...columns.map((column) => row[column]))
        }
      }
      for (const entry of schema.filter((item) => item.type !== 'table')) output.exec(entry.sql)
      output.exec('COMMIT')
    } catch (error) {
      output.exec('ROLLBACK')
      throw error
    }
    output.pragma(`application_id = ${pointOneApplicationId}`)
    output.pragma(`user_version = ${source.pragma('user_version', { simple: true }) as number}`)
    if (output.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Could not create a valid database backup.')
  } catch (error) {
    try { output.close() } catch { /* already closed */ }
    rmSync(destination, { force: true })
    throw error
  }
  output.close()
}

function hasPlainSqliteHeader(path: string): boolean {
  if (!existsSync(path) || statSync(path).size < 16) return false
  const fd = openSync(path, 'r')
  const header = Buffer.alloc(16)
  try { return readSync(fd, header, 0, 16, 0) === 16 && header.toString('ascii') === 'SQLite format 3\u0000' }
  finally { closeSync(fd) }
}

function configureSqlCipher(database: Database.Database, key: string, applyKey: boolean): void {
  database.pragma("cipher='sqlcipher'")
  database.pragma('legacy=4')
  if (applyKey) database.pragma(`key=\"x'${key}'\"`)
}

function openEncryptedDatabase(path: string, key: string): Database.Database {
  const isExistingPlaintext = hasPlainSqliteHeader(path)
  let db = new Database(path)
  try {
    configureSqlCipher(db, key, !isExistingPlaintext)
    if (isExistingPlaintext) {
      const backup = `${path}.plaintext-${randomUUID()}.tmp`
      let backupReady = false
      try {
        db.pragma('wal_checkpoint(TRUNCATE)')
        db.pragma('journal_mode = DELETE')
        db.close()
        copyFileSync(path, backup)
        if (statSync(backup).size !== statSync(path).size) throw new Error('Could not create a safe rollback copy before encrypting the database.')
        backupReady = true
        db = new Database(path)
        configureSqlCipher(db, key, false)
        db.pragma(`rekey=\"x'${key}'\"`)
        db.prepare('SELECT count(*) FROM sqlite_master').get()
        db.close()
        db = new Database(path)
        configureSqlCipher(db, key, true)
        db.prepare('SELECT count(*) FROM sqlite_master').get()
        backupReady = false
        try { rmSync(backup, { force: true }) } catch { /* encrypted database remains usable */ }
      } catch (error) {
        try { db.close() } catch { /* already closed */ }
        if (backupReady) {
          rmSync(path, { force: true })
          rmSync(`${path}-wal`, { force: true })
          rmSync(`${path}-shm`, { force: true })
          if (existsSync(backup)) renameSync(backup, path)
        } else {
          rmSync(backup, { force: true })
        }
        throw error
      }
    } else {
      db.prepare('SELECT count(*) FROM sqlite_master').get()
    }
    return db
  } catch (error) {
    try { db.close() } catch { /* already closed */ }
    throw error
  }
}

export function createDocumentStore(getUserDataPath: () => string) {
  let database: Database.Database | undefined
  let encryptionKey: string | undefined
  const getDatabasePath = () => join(getUserDataPath(), 'point-one-invoices.sqlite3')
  const getDatabase = (): Database.Database => {
    if (database && database.open) return database
    const userDataPath = getUserDataPath()
    mkdirSync(userDataPath, { recursive: true })
    if (!encryptionKey) throw new Error('Database protection is not ready. Restart Point One and try again.')
    database = openEncryptedDatabase(getDatabasePath(), encryptionKey)
    initialize(database)
    return database
  }

  const getItems = (db: Database.Database, invoiceId: string): ItemRow[] => db.prepare(
    'SELECT id, description, quantity, unit_price, custom_columns FROM invoice_items WHERE invoice_id = ? ORDER BY position',
  ).all(invoiceId) as ItemRow[]

  const readInvoice = (db: Database.Database, id: string): SavedInvoice => {
    const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as InvoiceRow | undefined
    if (!row) throw new Error('This invoice could not be found.')
    return toSavedInvoice(row, getItems(db, id))
  }

  const replaceItems = (db: Database.Database, invoiceId: string, items: LineItem[]): void => {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(invoiceId)
    const insertItem = db.prepare('INSERT INTO invoice_items (id, invoice_id, position, description, quantity, unit_price, custom_columns) VALUES (?, ?, ?, ?, ?, ?, ?)')
    items.forEach((item, position) => insertItem.run(
      item.id,
      invoiceId,
      position,
      item.description,
      Number(item.quantity),
      Number(item.unitPrice),
      item.customColumns ? JSON.stringify(item.customColumns) : null,
    ))
  }

  const persistInvoice = (db: Database.Database, input: InvoiceDraftInput, status: 'draft' | 'issued', now: Date, invoiceNumber: string | null, issuedAt: string | null): SavedInvoice => {
    const existing = input.id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.id) as InvoiceRow | undefined : undefined
    if (existing && existing.kind !== input.kind) throw new Error('An invoice type cannot be changed after saving.')
    if (existing && existing.status !== 'draft') throw new Error('Issued documents cannot be edited.')
    const id = existing?.id || randomUUID()
    const createdAt = existing?.created_at || now.toISOString()
    const details = input.details
    db.prepare(`INSERT INTO invoices (
      id, kind, status, company_name, company_email, company_address, customer_name, customer_email,
      customer_address, invoice_number, issue_date, due_date, valid_until_date, currency, tax_rate, notes, issued_at,
      voided_at, void_reason, created_at, updated_at, custom_fields, template_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status=excluded.status, company_name=excluded.company_name,
      company_email=excluded.company_email, company_address=excluded.company_address,
      customer_name=excluded.customer_name, customer_email=excluded.customer_email,
      customer_address=excluded.customer_address, invoice_number=excluded.invoice_number,
      issue_date=excluded.issue_date, due_date=excluded.due_date, valid_until_date=excluded.valid_until_date, currency=excluded.currency,
      tax_rate=excluded.tax_rate, notes=excluded.notes, issued_at=excluded.issued_at,
      updated_at=excluded.updated_at, custom_fields=excluded.custom_fields, template_id=excluded.template_id`).run(
      id, input.kind, status, details.companyName, details.companyEmail, details.companyAddress,
      details.customerName, details.customerEmail, details.customerAddress, invoiceNumber,
      details.issueDate, details.dueDate, details.validUntilDate, details.currency, Number(details.taxRate), details.notes,
      issuedAt, createdAt, now.toISOString(),
      details.customFields ? JSON.stringify(details.customFields) : null,
      input.templateId || null,
    )
    replaceItems(db, id, input.items)
    return readInvoice(db, id)
  }

  return {
    configureEncryptionKey(key: string): void {
      if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('The protected database key is invalid.')
      if (database) throw new Error('Database protection must be configured before the database is opened.')
      encryptionKey = key.toLowerCase()
    },
    initialize(): void { getDatabase() },

    reset(): void {
      const path = getDatabasePath()
      if (database?.open) {
        try { database.pragma('wal_checkpoint(TRUNCATE)') } catch {}
        try { database.close() } catch {}
      }
      database = undefined
      rmSync(`${path}-wal`, { force: true })
      rmSync(`${path}-shm`, { force: true })
      rmSync(path, { force: true })
      getDatabase()
    },

    getAppearanceSettings(): AppearanceSettings {
      const row = getDatabase().prepare('SELECT theme_id, font_family, font_size FROM appearance_settings WHERE id = 1').get() as { theme_id: string; font_family: string; font_size: number }
      const theme = appearanceThemes.find((entry) => entry.id === row.theme_id) ?? appearanceThemes[0]
      return { themeId: theme.id, fontFamily: row.font_family, fontSize: row.font_size }
    },

    saveAppearanceSettings(raw: unknown): AppearanceSettings {
      if (!raw || typeof raw !== 'object') throw new Error('Invalid appearance settings.')
      const input = raw as Partial<AppearanceSettings>
      const theme = appearanceThemes.find((entry) => entry.id === input.themeId)
      if (!theme) throw new Error('Choose an available color theme.')
      const fontFamilies = ['Segoe UI', 'Arial', 'Verdana', 'Tahoma', 'Georgia', 'Trebuchet MS', 'Outfit', 'Plus Jakarta Sans']
      if (typeof input.fontFamily !== 'string' || !fontFamilies.includes(input.fontFamily)) throw new Error('Choose a supported font family.')
      const fontSize = Number(input.fontSize)
      if (!Number.isInteger(fontSize) || fontSize < 12 || fontSize > 24) throw new Error('Font size must be between 12 and 24 px.')
      const saved: AppearanceSettings = { themeId: theme.id, fontFamily: input.fontFamily, fontSize }
      getDatabase().prepare('UPDATE appearance_settings SET theme_id = ?, brand_ink = ?, brand_text = ?, brand_surface = ?, brand_muted_surface = ?, brand_accent = ?, font_family = ?, font_size = ? WHERE id = 1').run(theme.id, theme.colors.brandInk, theme.colors.brandText, theme.colors.brandSurface, theme.colors.brandMutedSurface, theme.colors.brandAccent, saved.fontFamily, saved.fontSize)
      return saved
    },

    getDocumentDefaults(): DocumentDefaults {
      const row = getDatabase().prepare('SELECT use_due_date, due_days, use_valid_until, valid_until_days, default_notes, apply_default_tax FROM document_defaults WHERE id = 1').get() as { use_due_date: number; due_days: number; use_valid_until: number; valid_until_days: number; default_notes: string; apply_default_tax: number }
      return { useDueDate: Boolean(row.use_due_date), dueDays: row.due_days, useValidUntil: Boolean(row.use_valid_until), validUntilDays: row.valid_until_days, defaultNotes: row.default_notes, applyDefaultTax: Boolean(row.apply_default_tax) }
    },
    getOsLockSettings(): { osLockEnabled: boolean } {
      const row = getDatabase().prepare('SELECT os_lock_enabled FROM security_settings WHERE id = 1').get() as { os_lock_enabled: number }
      return { osLockEnabled: Boolean(row.os_lock_enabled) }
    },
    getOsLockCredential(): { credentialId: string; publicKey: string; algorithm: number; signatureCount: number } | null {
      const row = getDatabase().prepare('SELECT credential_id, public_key, algorithm, signature_count FROM security_settings WHERE id = 1 AND os_lock_enabled = 1').get() as { credential_id: string; public_key: string; algorithm: number; signature_count: number } | undefined
      return row ? { credentialId: row.credential_id, publicKey: row.public_key, algorithm: row.algorithm, signatureCount: row.signature_count } : null
    },
    saveOsLockCredential(credential: { credentialId: string; publicKey: string; algorithm: number; signatureCount: number }): void {
      const credentialId = text(credential.credentialId, 'Device sign-in ID', 2048, true)
      const publicKey = text(credential.publicKey, 'Device sign-in key', 4096, true)
      if (![-7, -257].includes(credential.algorithm) || !Number.isInteger(credential.signatureCount) || credential.signatureCount < 0) throw new Error('The device sign-in information is invalid.')
      getDatabase().prepare('UPDATE security_settings SET os_lock_enabled=1, credential_id=?, public_key=?, algorithm=?, signature_count=? WHERE id=1').run(credentialId, publicKey, credential.algorithm, credential.signatureCount)
    },
    disableOsLock(): void {
      getDatabase().prepare('UPDATE security_settings SET os_lock_enabled=0, credential_id=NULL, public_key=NULL, algorithm=NULL, signature_count=0 WHERE id=1').run()
    },
    updateOsLockSignatureCount(signatureCount: number): void {
      getDatabase().prepare('UPDATE security_settings SET signature_count=CASE WHEN ? > signature_count THEN ? ELSE signature_count END WHERE id=1 AND os_lock_enabled=1').run(signatureCount, signatureCount)
    },
    saveDocumentDefaults(raw: unknown): DocumentDefaults {
      if (!raw || typeof raw !== 'object') throw new Error('Invalid document defaults.')
      const input = raw as Partial<DocumentDefaults>, dueDays = Number(input.dueDays), validUntilDays = Number(input.validUntilDays)
      if (typeof input.useDueDate !== 'boolean' || typeof input.useValidUntil !== 'boolean') throw new Error('Choose whether new documents should include due and validity dates.')
      if (!Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) throw new Error('Due date must be between 0 and 365 days after issue.')
      if (!Number.isInteger(validUntilDays) || validUntilDays < 0 || validUntilDays > 365) throw new Error('Validity must be between 0 and 365 days after the issue date.')
      const defaultNotes = text(input.defaultNotes, 'Default notes', 2000)
      if (typeof input.applyDefaultTax !== 'boolean') throw new Error('Choose whether to apply default tax.')
      getDatabase().prepare('UPDATE document_defaults SET use_due_date=?, due_days=?, use_valid_until=?, valid_until_days=?, default_notes=?, apply_default_tax=? WHERE id=1').run(input.useDueDate ? 1 : 0, dueDays, input.useValidUntil ? 1 : 0, validUntilDays, defaultNotes, input.applyDefaultTax ? 1 : 0)
      return { useDueDate: input.useDueDate, dueDays, useValidUntil: input.useValidUntil, validUntilDays, defaultNotes, applyDefaultTax: input.applyDefaultTax }
    },
    getBusinessSettings(): BusinessSettings {
      const row = getDatabase().prepare('SELECT company_name, company_email, company_address, currency, tax_rate, company_logo, company_logo_scale FROM business_settings WHERE id = 1').get() as {
        company_name: string; company_email: string; company_address: string; currency: string; tax_rate: number; company_logo?: string; company_logo_scale?: number
      }
      return {
        companyName: row.company_name,
        companyEmail: row.company_email,
        companyAddress: row.company_address,
        currency: row.currency,
        taxRate: String(row.tax_rate),
        companyLogo: row.company_logo || '',
        companyLogoScale: row.company_logo_scale ?? 100,
      }
    },

    saveBusinessSettings(raw: unknown): BusinessSettings {
      if (!raw || typeof raw !== 'object') throw new Error('Invalid business settings.')
      const input = raw as Partial<BusinessSettings>
      const companyName = text(input.companyName, 'Business name', 200)
      const companyEmail = text(input.companyEmail, 'Business email', 254)
      const companyAddress = text(input.companyAddress, 'Business address', 500)
      const currency = text(input.currency, 'Currency', 5, true).toUpperCase()
      if (!isValidCurrency(currency)) throw new Error(`Unsupported currency '${currency}'.`)
      const taxRate = Number(input.taxRate)
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error('Tax rate must be between 0 and 100%.')
      let companyLogo = ''
      if (typeof input.companyLogo === 'string') {
        if (input.companyLogo.length > 7000000) throw new Error('Company logo file is too large (max 5 MB).')
        companyLogo = input.companyLogo
      }
      let companyLogoScale = 100
      if (typeof input.companyLogoScale === 'number' && Number.isFinite(input.companyLogoScale)) {
        companyLogoScale = Math.max(30, Math.min(300, Math.round(input.companyLogoScale)))
      }
      getDatabase().prepare('UPDATE business_settings SET company_name = ?, company_email = ?, company_address = ?, currency = ?, tax_rate = ?, company_logo = ?, company_logo_scale = ? WHERE id = 1').run(companyName, companyEmail, companyAddress, currency, taxRate, companyLogo, companyLogoScale)
      return { companyName, companyEmail, companyAddress, currency, taxRate: String(taxRate), companyLogo, companyLogoScale }
    },

    async backupTo(destination: string): Promise<void> {
      if (!destination?.trim()) throw new Error('Choose a backup location.')
      const path = resolve(destination)
      mkdirSync(dirname(path), { recursive: true })
      if (existsSync(path)) throw new Error('The backup destination already exists. Choose a new file name.')
      exportPlaintextDatabase(getDatabase(), path)
    },
    restoreFrom(source: string): void {
      if (!source?.trim()) throw new Error('Choose a database backup file.')
      const src = resolve(source), target = getDatabasePath(), temp = `${target}.restore-tmp`, rollback = `${target}.restore-rollback`
      if (!existsSync(src) || !statSync(src).isFile()) throw new Error('Choose a database backup file.')
      try {
        if (realpathSync(src).toLowerCase() === realpathSync(target).toLowerCase()) throw new Error('Choose a backup file, not the database currently used by this app.')
        const sourceStat = statSync(src), targetStat = existsSync(target) ? statSync(target) : null
        if (targetStat && sourceStat.dev === targetStat.dev && sourceStat.ino === targetStat.ino) throw new Error('Choose a backup file, not the database currently used by this app.')
      } catch (error) {
        if (error instanceof Error && error.message.includes('Choose a backup file')) throw error
        if (error instanceof Error && error.message.includes('currently used')) throw error
      }

      const validate = (path: string): void => {
        const size = statSync(path).size
        if (size < 100) throw new Error('This file is too small to be a valid database backup.')
        const fd = openSync(path, 'r')
        const header = Buffer.alloc(16)
        try { if (readSync(fd, header, 0, 16, 0) !== 16 || header.toString('ascii') !== 'SQLite format 3\u0000') throw new Error('This file is not a valid database backup.') }
        finally { closeSync(fd) }
        const db = new Database(path, { readonly: true, fileMustExist: true })
        try {
          const integrity = db.pragma('integrity_check', { simple: true })
          const version = db.pragma('user_version', { simple: true }) as number
          const appId = db.pragma('application_id', { simple: true }) as number
          if (integrity !== 'ok') throw new Error('The selected backup has database errors and cannot be restored.')
          if (!Number.isInteger(version) || version < 1 || version > schemaVersion) throw new Error('This backup was created by an unsupported version of Point One.')
          if (appId !== 0 && appId !== pointOneApplicationId) throw new Error('This database backup belongs to another application.')
          const columns = (table: string) => new Set((db.pragma(`table_info(${table})`) as { name: string }[]).map(column => column.name))
          const requiredColumns: Record<string, string[]> = version === schemaVersion ? {
            invoices: ['id', 'kind', 'status', 'company_name', 'customer_name', 'invoice_number', 'issue_date', 'due_date', 'currency', 'tax_rate', 'notes', 'created_at', 'updated_at', 'issued_at', 'voided_at', 'void_reason'],
            invoice_items: ['id', 'invoice_id', 'position', 'description', 'quantity', 'unit_price'],
            sequences: ['kind', 'year', 'current_value'],
          } : {
            invoices: ['id', 'kind', 'status'],
            invoice_items: ['invoice_id'],
            sequences: ['kind'],
          }
          for (const [table, required] of Object.entries(requiredColumns)) {
            const actual = columns(table)
            if (required.some(column => !actual.has(column))) throw new Error('This file is missing required Point One data and cannot be restored.')
          }
          const foreignKeyErrors = db.pragma('foreign_key_check') as unknown[]
          if (foreignKeyErrors.length) throw new Error('This backup has broken document links and cannot be restored.')
          if (version !== schemaVersion) return
          const invalidRows = db.prepare(`SELECT
            (SELECT COUNT(*) FROM invoices WHERE kind NOT IN ('proforma','commercial') OR status NOT IN ('draft','issued','void') OR (status='draft' AND (invoice_number IS NOT NULL OR issued_at IS NOT NULL OR voided_at IS NOT NULL)) OR (status='issued' AND (invoice_number IS NULL OR issued_at IS NULL OR voided_at IS NOT NULL)) OR (status='void' AND (invoice_number IS NULL OR issued_at IS NULL OR voided_at IS NULL OR length(trim(void_reason))=0))) +
            (SELECT COUNT(*) FROM invoice_items WHERE quantity<=0 OR unit_price<0 OR length(trim(description))=0) +
            (SELECT COUNT(*) FROM sequences WHERE kind NOT IN ('proforma','commercial') OR current_value<0) AS total`).get() as { total: number }
          if (invalidRows.total !== 0) throw new Error('This backup contains invalid invoice or numbering records and cannot be restored.')
        } finally { db.close() }
      }

      rmSync(temp, { force: true }); rmSync(`${temp}-wal`, { force: true }); rmSync(`${temp}-shm`, { force: true })
      copyFileSync(src, temp)
      let staged: Database.Database | undefined
      try {
        validate(temp)
        if (!encryptionKey) throw new Error('Database protection is not ready. Restart Point One and try again.')
        staged = openEncryptedDatabase(temp, encryptionKey)
        initialize(staged)
        if (staged.pragma('integrity_check', { simple: true }) !== 'ok' || (staged.pragma('foreign_key_check') as unknown[]).length) throw new Error('The selected backup did not pass validation after its data was prepared.')
        staged.pragma('wal_checkpoint(TRUNCATE)')
        staged.close(); staged = undefined
        rmSync(`${temp}-wal`, { force: true }); rmSync(`${temp}-shm`, { force: true })
      } catch (error) {
        staged?.close()
        rmSync(temp, { force: true }); rmSync(`${temp}-wal`, { force: true }); rmSync(`${temp}-shm`, { force: true })
        throw error
      }

      try {
        if (database?.open) {
          try {
            database.pragma('wal_checkpoint(TRUNCATE)')
          } catch (checkpointError) {
            console.warn('Live database checkpoint before restore failed; proceeding with close', checkpointError)
          }
          try {
            database.close()
          } catch (closeError) {
            console.warn('Live database close warning before restore', closeError)
          }
        }
        database = undefined
        rmSync(`${target}-wal`, { force: true }); rmSync(`${target}-shm`, { force: true }); rmSync(rollback, { force: true })
        if (existsSync(target)) renameSync(target, rollback)
        renameSync(temp, target)
        if (!encryptionKey) throw new Error('Database protection is not ready. Restart Point One and try again.')
        database = openEncryptedDatabase(target, encryptionKey)
        initialize(database)
        rmSync(rollback, { force: true })
      } catch (error) {
        if (database?.open) {
          try { database.close() } catch {}
        }
        database = undefined
        rmSync(target, { force: true }); rmSync(`${target}-wal`, { force: true }); rmSync(`${target}-shm`, { force: true })
        if (existsSync(rollback)) {
          try {
            renameSync(rollback, target)
          } catch (rollbackRenameError) {
            console.error('Failed to restore database from rollback backup', rollbackRenameError)
          }
        }
        if (encryptionKey && existsSync(target)) {
          try {
            database = openEncryptedDatabase(target, encryptionKey)
            initialize(database)
          } catch (reopenError) {
            console.error('Failed to reopen database after restore error', reopenError)
          }
        }
        throw error
      } finally {
        rmSync(temp, { force: true }); rmSync(`${temp}-wal`, { force: true }); rmSync(`${temp}-shm`, { force: true })
        rmSync(rollback, { force: true })
      }
    },
    list(): SavedInvoice[] {
      const db = getDatabase()
      const rows = db.prepare('SELECT * FROM invoices ORDER BY updated_at DESC').all() as InvoiceRow[]
      return rows.map((row) => toSavedInvoice(row, getItems(db, row.id)))
    },

    get(id: string): SavedInvoice {
      const db = getDatabase()
      return readInvoice(db, id)
    },

    setPdfPath(id: string, filePath: string): SavedInvoice {
      const db = getDatabase()
      return db.transaction(() => {
        const row = db.prepare('SELECT status FROM invoices WHERE id = ?').get(id) as { status: DocumentStatus } | undefined
        if (!row) throw new Error('This document could not be found.')
        if (row.status === 'draft') throw new Error('Issue the document before exporting a PDF.')
        db.prepare('UPDATE invoices SET pdf_path = ?, updated_at = ? WHERE id = ?').run(filePath, new Date().toISOString(), id)
        return readInvoice(db, id)
      })()
    },

    save(raw: unknown): SavedInvoice {
      const input = normalizeInput(raw)
      const db = getDatabase()
      return db.transaction(() => {
        const existing = input.id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.id) as InvoiceRow | undefined : undefined
        if (existing?.status !== undefined && existing.status !== 'draft') throw new Error('Issued documents cannot be edited as drafts.')
        return persistInvoice(db, input, 'draft', new Date(), null, null)
      })()
    },

    issue(raw: unknown): SavedInvoice {
      const input = normalizeInput(raw)
      const db = getDatabase()
      const now = new Date()
      const issueDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const previousIssueDate = input.details.issueDate
      const shiftFromDraftIssueDate = (date: string): string => {
        if (!date || !previousIssueDate) return date
        const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${previousIssueDate}T00:00:00Z`)) / 86400000)
        if (!Number.isFinite(days)) return date
        const shifted = new Date(Date.parse(`${issueDate}T00:00:00Z`) + days * 86400000)
        return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
      }
      input.details.dueDate = shiftFromDraftIssueDate(input.details.dueDate)
      input.details.validUntilDate = shiftFromDraftIssueDate(input.details.validUntilDate)
      input.details.issueDate = issueDate
      return db.transaction(() => {
        const existing = input.id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.id) as InvoiceRow | undefined : undefined
        if (existing?.status === 'issued') return readInvoice(db, existing.id)
        if (existing?.status === 'void') throw new Error('A voided document cannot be issued again. Create a replacement draft.')

        const year = now.getFullYear()
        db.prepare('INSERT INTO sequences (kind, year, current_value) VALUES (?, ?, 0) ON CONFLICT(kind, year) DO NOTHING').run(input.kind, year)
        const sequence = db.prepare('SELECT current_value FROM sequences WHERE kind = ? AND year = ?').get(input.kind, year) as { current_value: number }
        const next = sequence.current_value + 1
        db.prepare('UPDATE sequences SET current_value = ? WHERE kind = ? AND year = ?').run(next, input.kind, year)
        const prefix = input.kind === 'proforma' ? 'PF' : 'INV'
        const invoiceNumber = `${prefix}-${year}-${String(next).padStart(4, '0')}`
        return persistInvoice(db, input, 'issued', now, invoiceNumber, now.toISOString())
      })()
    },

    deleteDraft(id: string): void {
      const db = getDatabase()
      db.transaction(() => {
        const row = db.prepare('SELECT status FROM invoices WHERE id = ?').get(id) as { status: DocumentStatus } | undefined
        if (!row) throw new Error('This draft could not be found.')
        if (row.status !== 'draft') throw new Error('Only unissued drafts can be deleted.')
        db.prepare('DELETE FROM invoices WHERE id = ?').run(id)
      })()
    },

    voidInvoice(id: string, rawReason: unknown): SavedInvoice {
      const reason = text(rawReason, 'Void reason', 500, true)
      const db = getDatabase()
      return db.transaction(() => {
        const row = db.prepare('SELECT status FROM invoices WHERE id = ?').get(id) as { status: DocumentStatus } | undefined
        if (!row) throw new Error('This invoice could not be found.')
        if (row.status !== 'issued') throw new Error('Only issued documents can be voided.')
        const now = new Date().toISOString()
        db.prepare("UPDATE invoices SET status='void', voided_at=?, void_reason=?, updated_at=? WHERE id=?").run(now, reason, now, id)
        return readInvoice(db, id)
      })()
    },

    listTemplates(): DocumentTemplate[] {
      const db = getDatabase()
      const rows = db.prepare('SELECT id, kind, name, file_name, mime_type, length(content) as size_bytes, updated_at, ocr_data, layout_plan, is_preset FROM document_templates ORDER BY updated_at DESC').all() as { id: string; kind: TemplateKind; name: string; file_name: string; mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'; size_bytes: number; updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset?: number }[]
      return rows.map((r) => {
        const ocrData = r.ocr_data ? (JSON.parse(r.ocr_data) as TemplateOcrResult) : null
        const layoutPlan = r.layout_plan ? (JSON.parse(r.layout_plan) as TemplateLayoutPlan) : null
        return {
          id: r.id,
          kind: r.kind,
          name: r.name,
          fileName: r.file_name,
          mimeType: r.mime_type,
          sizeBytes: r.size_bytes,
          updatedAt: r.updated_at,
          isPreset: Boolean(r.is_preset ?? 1),
          ocrData,
          layoutPlan,
        }
      })
    },

    getTemplateContent(id: string): DocumentTemplateContent | null {
      const db = getDatabase()
      const row = db.prepare('SELECT id, kind, name, file_name, mime_type, content, length(content) as size_bytes, updated_at, ocr_data, layout_plan, is_preset FROM document_templates WHERE id = ?').get(id) as { id: string; kind: TemplateKind; name: string; file_name: string; mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'; content: Buffer; size_bytes: number; updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset?: number } | undefined
      if (!row) return null
      const base64 = row.content.toString('base64')
      const dataUrl = `data:${row.mime_type};base64,${base64}`
      const ocrData = row.ocr_data ? (JSON.parse(row.ocr_data) as TemplateOcrResult) : null
      const layoutPlan = row.layout_plan ? (JSON.parse(row.layout_plan) as TemplateLayoutPlan) : null
      return {
        id: row.id,
        kind: row.kind,
        name: row.name,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        updatedAt: row.updated_at,
        isPreset: Boolean(row.is_preset ?? 1),
        ocrData,
        layoutPlan,
        dataUrl,
      }
    },

    saveTemplateOcr(id: string, ocrData: TemplateOcrResult): void {
      const db = getDatabase()
      // Spatial mapper distance calculation and layout generation paused per user instruction
      db.prepare('UPDATE document_templates SET ocr_data = ?, is_preset = 1, updated_at = ? WHERE id = ?').run(
        JSON.stringify(ocrData),
        new Date().toISOString(),
        id,
      )
    },

    saveTemplateLayout(id: string, layoutPlan: TemplateLayoutPlan): void {
      const db = getDatabase()
      db.prepare('UPDATE document_templates SET layout_plan = ?, is_preset = 1, updated_at = ? WHERE id = ?').run(
        JSON.stringify(layoutPlan),
        new Date().toISOString(),
        id,
      )
    },

    getTemplateRaw(id: string): { id: string; mimeType: string; buffer: Buffer } | null {
      const db = getDatabase()
      const row = db.prepare('SELECT id, mime_type, content FROM document_templates WHERE id = ?').get(id) as { id: string; mime_type: string; content: Buffer } | undefined
      if (!row) return null
      return { id: row.id, mimeType: row.mime_type, buffer: row.content }
    },

    saveTemplate(input: {
      id?: string
      kind: TemplateKind
      name: string
      fileName: string
      mimeType: string
      buffer: Buffer
      ocrData?: TemplateOcrResult | null
      layoutPlan?: TemplateLayoutPlan | null
      isPreset?: boolean
    }): DocumentTemplate {
      const db = getDatabase()
      const id = input.id || randomUUID()
      const now = new Date().toISOString()
      if (!['commercial', 'proforma', 'other'].includes(input.kind)) throw new Error('Invalid template kind.')
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(input.mimeType)) throw new Error('Unsupported template format. Upload PDF, PNG, or JPEG.')
      if (input.buffer.length < 1 || input.buffer.length > 26214400) throw new Error('File size must be between 1 byte and 25 MB.')
      const name = text(input.name, 'Template name', 100, true)
      const fileName = text(input.fileName, 'File name', 255, true)
      const ocrJson = input.ocrData ? JSON.stringify(input.ocrData) : null
      const layoutJson = input.layoutPlan ? JSON.stringify(input.layoutPlan) : null
      const isPreset = input.isPreset === false ? 0 : 1

      db.prepare(`
        INSERT INTO document_templates (id, kind, name, file_name, mime_type, content, updated_at, ocr_data, layout_plan, is_preset)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          kind = excluded.kind,
          name = excluded.name,
          file_name = excluded.file_name,
          mime_type = excluded.mime_type,
          content = excluded.content,
          updated_at = excluded.updated_at,
          ocr_data = COALESCE(excluded.ocr_data, document_templates.ocr_data),
          layout_plan = COALESCE(excluded.layout_plan, document_templates.layout_plan),
          is_preset = excluded.is_preset
      `).run(id, input.kind, name, fileName, input.mimeType, input.buffer, now, ocrJson, layoutJson, isPreset)

      return {
        id,
        kind: input.kind,
        name,
        fileName,
        mimeType: input.mimeType as 'application/pdf' | 'image/jpeg' | 'image/png',
        sizeBytes: input.buffer.length,
        updatedAt: now,
        isPreset: Boolean(isPreset),
        ocrData: input.ocrData || null,
        layoutPlan: input.layoutPlan || null,
      }
    },

    deleteTemplate(id: string): void {
      const db = getDatabase()
      db.prepare('DELETE FROM document_templates WHERE id = ?').run(id)
    },

    close(): void {
      database?.close()
      database = undefined
    },
  }
}
