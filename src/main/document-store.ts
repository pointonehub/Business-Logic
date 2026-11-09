import Database from 'better-sqlite3-multiple-ciphers'
import { randomUUID } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { appearanceThemes, DEFAULT_NUMBERING_LOCKS, DEFAULT_NUMBERING_SETTINGS, formatDocumentNumber, inferTableColumnRole, resolveTemplateIssueIdentity, templateHasDescriptionColumn, type AppearanceSettings, type BusinessSettings, type DocumentDefaults, type DocumentKind, type DocumentNumberingSettings, type DocumentStatus, type DocumentTemplate, type DocumentTemplateContent, type InvoiceDetails, type InvoiceDraftInput, type LineItem, type NumberingLockState, type SavedInvoice, type TemplateKind, type TemplateLayoutPlan, type TemplateOcrResult } from '../shared/invoice'
import { generateAdaptiveLayoutPlan } from '../shared/spatial-mapper'
import { isValidCurrency } from '../shared/currencies'
import {
  calculateLineAmount,
  calculateInvoiceTotals,
  getAmountValidationError,
  legacyAmountToUnits,
  legacyQuantityToMicros,
  MAX_AMOUNT_UNITS,
  MAX_QUANTITY_MICROS,
  moneyUnitsToString,
  parseMoneyUnits,
  parseQuantityMicros,
  parseTaxRateUnits,
  quantityMicrosToString,
} from '../shared/money'

const schemaVersion = 17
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
  template_version_id?: string | null
  template_layout_plan?: string | null
  invoice_metadata?: string | null
}

type ItemRow = { id: string; description: string; quantity_micros: number | bigint; unit_price_units: number | bigint; custom_columns?: string | null; tax_treatment?: string | null; tax_rate?: string | null }

function text(value: unknown, field: string, maxLength: number, required = false): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}.`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new Error(`${field} is required.`)
  if (trimmed.length > maxLength) throw new Error(`${field} is too long.`)
  return trimmed
}

function normalizeInput(
  raw: unknown,
  allowPartialTemplateDraft = false,
  requireLineItemDescription = true,
): InvoiceDraftInput {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid invoice draft.')
  const input = raw as Partial<InvoiceDraftInput>
  if (input.kind !== 'proforma' && input.kind !== 'commercial' && input.kind !== 'other') throw new Error('Invalid invoice type.')
  const details = input.details as Partial<InvoiceDetails> | undefined
  if (!details || typeof details !== 'object') throw new Error('Invoice details are missing.')
  if (
    !allowPartialTemplateDraft &&
    input.kind === 'commercial' &&
    (typeof details.supplyDate !== 'string' || !details.supplyDate.trim())
  ) {
    throw new Error('Supply date is required for a commercial invoice.')
  }
  const isLetterhead = input.kind === 'other'
  if (input.items !== undefined && !Array.isArray(input.items)) throw new Error('Invalid line items.')
  if (!isLetterhead && (!Array.isArray(input.items) || input.items.length < 1)) {
    throw new Error('Add at least 1 line item.')
  }
  if (Array.isArray(input.items) && input.items.length > 100) throw new Error('Add up to 100 line items.')
  const isPartialDraft = allowPartialTemplateDraft

  const currency = text(details.currency, 'currency', 5, true).toUpperCase()
  if (!isValidCurrency(currency)) throw new Error(`Unsupported currency '${currency}'.`)
  const taxRate = Number(details.taxRate)
  if (!isPartialDraft && (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100)) throw new Error('Tax rate must be between 0 and 100%.')
  const storedTaxRate = Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100 ? taxRate : 0
  // A letterhead is correspondence, not a financial document. Any line items a
  // stale renderer or forged IPC call sends are deliberately discarded.
  const rawItems = Array.isArray(input.items) ? input.items : []
  const items: LineItem[] = isLetterhead ? [] : rawItems.map((rawItem, index) => {
    if (!rawItem || typeof rawItem !== 'object') throw new Error(`Invalid line item ${index + 1}.`)
    const item = rawItem as Partial<LineItem>
    let description: string
    if (isPartialDraft) {
      if (typeof item.description !== 'string' || item.description.length > 5000) {
        throw new Error(`Line item ${index + 1} description is too long.`)
      }
      description = item.description
    } else if (!requireLineItemDescription) {
      description = text(item.description ?? '', `Line item ${index + 1} description`, 5000)
    } else {
      description = text(item.description, `Line item ${index + 1} description`, 5000, true)
    }
    const quantityInput = typeof item.quantity === 'string' ? item.quantity.trim() : ''
    const unitPriceInput = typeof item.unitPrice === 'string' ? item.unitPrice.trim() : ''
    if (!isPartialDraft) {
      try { parseQuantityMicros(quantityInput) }
      catch (error) { throw new Error(`Line item ${index + 1}: ${error instanceof Error ? error.message : 'Invalid quantity.'}`) }
      try { parseMoneyUnits(unitPriceInput, currency) }
      catch (error) { throw new Error(`Line item ${index + 1}: ${error instanceof Error ? error.message : 'Invalid unit price.'}`) }
    }
    const unitInput = typeof item.unit === 'string' ? item.unit.trim() : ''
    if (unitInput.length > 40) throw new Error(`Line item ${index + 1} unit is too long.`)
    const rawDiscountInput = typeof item.discount === 'string' ? item.discount.trim() : ''
    const discountInput = rawDiscountInput.replace(/%/g, '').trim()
    if (discountInput.length > 20) throw new Error(`Line item ${index + 1} discount is too long.`)
    if (!isPartialDraft && discountInput) {
      try { parseTaxRateUnits(discountInput, `Line item ${index + 1} discount`) }
      catch (error) { throw new Error(error instanceof Error ? error.message : `Line item ${index + 1} has an invalid discount.`) }
    }
    const customColumns: Record<string, string> = {}
    if (item.customColumns && typeof item.customColumns === 'object') {
      for (const [k, v] of Object.entries(item.customColumns)) {
        // Reserved persistence keys are rebuilt from the explicit line fields
        // below so clearing a unit or discount cannot resurrect an older value.
        if (k === '__unit' || k === '__discount') continue
        if (typeof v === 'string') customColumns[k] = v
      }
    }
    const taxTreatment = item.taxTreatment ?? 'invoice_rate'
    if (!['invoice_rate', 'custom_rate', 'zero_rated', 'exempt'].includes(taxTreatment)) throw new Error(`Line item ${index + 1} has an invalid tax treatment.`)
    let itemTaxRate: string | undefined
    if (taxTreatment === 'custom_rate') {
      if (!isPartialDraft) {
        if (typeof item.taxRate !== 'string') throw new Error(`Line item ${index + 1} needs a custom tax rate.`)
        try { parseTaxRateUnits(item.taxRate) }
        catch (error) { throw new Error(`Line item ${index + 1}: ${error instanceof Error ? error.message : 'Invalid tax rate.'}`) }
      }
      itemTaxRate = typeof item.taxRate === 'string' ? item.taxRate.trim() : ''
    }
    return {
      id: text(item.id, 'line item id', 100, true),
      description,
      quantity: quantityInput,
      unit: unitInput,
      unitPrice: unitPriceInput,
      discount: discountInput,
      taxTreatment,
      ...(itemTaxRate !== undefined ? { taxRate: itemTaxRate } : {}),
      customColumns,
    }
  })

  const customFields: Record<string, string> = {}
  if (details.customFields && typeof details.customFields === 'object') {
    for (const [k, v] of Object.entries(details.customFields)) {
      if (typeof v === 'string') customFields[k] = v
    }
  }

  let templateLayoutPlanSnapshot: TemplateLayoutPlan | null | undefined
  if (Object.prototype.hasOwnProperty.call(input, 'templateLayoutPlanSnapshot')) {
    const rawSnapshot = input.templateLayoutPlanSnapshot
    if (rawSnapshot !== null && (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot))) {
      throw new Error('The saved template layout is invalid.')
    }
    const snapshotJson = JSON.stringify(rawSnapshot)
    if (snapshotJson.length > 1_000_000) throw new Error('The saved template layout is too large.')
    templateLayoutPlanSnapshot = rawSnapshot as TemplateLayoutPlan | null
  }

  const normalizedDetails: InvoiceDetails = {
    companyName: text(details.companyName, 'Business name', 200, true),
    companyEmail: text(details.companyEmail, 'Business email', 254),
    companyPhone: text(details.companyPhone ?? '', 'Business phone', 40),
    companyAddress: text(details.companyAddress, 'Business address', 500),
    companyTaxId: text(details.companyTaxId ?? '', 'Business tax ID', 80),
    companyRegistrationNumber: text(details.companyRegistrationNumber ?? '', 'Business registration number', 100),
    customerName: isLetterhead
      ? text(details.customerName ?? '', 'Customer name', 200)
      : text(details.customerName, 'Customer name', 200, true),
    customerEmail: text(details.customerEmail, 'Customer email', 254),
    customerPhone: text(details.customerPhone ?? '', 'Customer phone', 40),
    customerAddress: text(details.customerAddress, 'Customer address', 500),
    customerTaxId: text(details.customerTaxId ?? '', 'Customer tax ID', 80),
    customerId: text(details.customerId ?? '', 'Customer ID', 80),
    shippingName: text(details.shippingName ?? '', 'Shipping name', 200),
    shippingPhone: text(details.shippingPhone ?? '', 'Shipping phone', 40),
    shippingEmail: text(details.shippingEmail ?? '', 'Shipping email', 254),
    shippingAddress: text(details.shippingAddress ?? '', 'Shipping address', 500),
    purchaseOrderNumber: text(details.purchaseOrderNumber ?? '', 'Purchase order number', 100),
    invoiceNumber: text(details.invoiceNumber, 'Document number', 80),
    issueDate: text(details.issueDate, 'Issue date', 20),
    supplyDate: text(details.supplyDate ?? details.issueDate, 'Supply date', 20),
    dueDate: text(details.dueDate, 'Due date', 20),
    validUntilDate: text(details.validUntilDate, 'Valid until date', 20),
    paymentTerms: text(details.paymentTerms ?? '', 'Payment terms', 500),
    paymentInstructions: text(details.paymentInstructions ?? '', 'Payment instructions', 1000),
    deliveryTerms: text(details.deliveryTerms ?? '', 'Delivery terms', 500),
    paymentMethod: text(details.paymentMethod ?? '', 'Payment method', 100),
    currency,
    taxRate: isLetterhead ? '0' : isPartialDraft ? String(details.taxRate ?? '') : String(storedTaxRate),
    taxLabel: text(details.taxLabel ?? 'VAT', 'Tax label', 40),
    notes: text(details.notes, 'Notes', 2000),
    showCurrencySymbol: details.showCurrencySymbol !== false,
    showUnitColumn: details.showUnitColumn === true,
    showDiscountColumn: details.showDiscountColumn === true,
    showTaxColumn: details.showTaxColumn !== false,
    showRegistrationNumber: details.showRegistrationNumber === true,
    discountType: details.discountType === 'percent' ? 'percent' : 'fixed',
    // Letterheads are not financial documents, so never retain modifiers that
    // could produce a total if a stale renderer or forged IPC call sends them.
    discountValue: isLetterhead ? '' : text(details.discountValue ?? '', 'Discount value', 40),
    shippingAmount: isLetterhead ? '' : text(details.shippingAmount ?? '', 'Shipping amount', 40),
    amountPaid: isLetterhead ? '' : text(details.amountPaid ?? '', 'Amount paid', 40),
    customFields,
  }
  if (!isPartialDraft && !isLetterhead) {
    const amountError = getAmountValidationError(items, normalizedDetails.taxRate, currency, normalizedDetails)
    if (amountError) throw new Error(amountError)
  }
  return {
    id: typeof input.id === 'string' ? input.id : undefined,
    kind: input.kind,
    templateId: typeof input.templateId === 'string' ? input.templateId : null,
    ...(templateLayoutPlanSnapshot !== undefined ? { templateLayoutPlanSnapshot } : {}),
    details: normalizedDetails,
    items,
  }
}

/** Main-process safety check for fixed template table boundaries. The renderer also
 * measures actual DOM row heights; this deterministic estimate protects IPC callers
 * and stale/forged renderer measurements from issuing content beyond the saved grid. */
function assertTemplateTableFits(items: LineItem[], layout: TemplateLayoutPlan | null): void {
  const table = layout?.tableLayout
  if (!table?.columns?.length || !Number.isFinite(table.endY) || !Number.isFinite(table.startY)) return

  const headerTop = table.headerY ?? table.y ?? 0
  const startY = !table.startY || table.headerHeight > 3 || table.startY - headerTop > 3.4
    ? headerTop + 3.3
    : table.startY
  const availablePx = Math.max(0, (table.endY - startY) / 100 * 1120)
  const tableWidthPx = 794 * ((table.width ?? 84) / 100)
  const columnWidths = table.columns.map((column) => Math.max(1, tableWidthPx * (column.widthPercent / 100)))
  const itemsWithColumns = items as (LineItem & { customColumns?: Record<string, string> })[]

  const lineCount = (value: string, width: number): number => {
    const charsPerLine = Math.max(1, Math.floor((width - 8) / 5.7))
    return value.split(/\r?\n/).reduce((sum, paragraph) => {
      if (!paragraph) return sum + 1
      const words = paragraph.split(/\s+/)
      let lines = 1
      let used = 0
      for (const word of words) {
        const wordLines = Math.max(1, Math.ceil(word.length / charsPerLine))
        if (wordLines > 1) {
          if (used > 0) lines += 1
          lines += wordLines - 1
          used = word.length % charsPerLine
        } else if (!used) {
          used = word.length
        } else if (used + 1 + word.length <= charsPerLine) {
          used += 1 + word.length
        } else {
          lines += 1
          used = word.length
        }
      }
      return sum + lines
    }, 0)
  }

  let usedPx = 0
  for (const [rowIndex, item] of itemsWithColumns.entries()) {
    let rowLines = 1
    table.columns.forEach((column, columnIndex) => {
      const role = column.role || inferTableColumnRole(column.label, column.key)
      let value = ''
      if (role === 'description') value = item.description || ''
      else if (role === 'quantity') value = String(item.quantity ?? '')
      else if (role === 'unit') value = item.unit || item.customColumns?.[column.key] || item.customColumns?.[column.id] || ''
      else if (role === 'unit_price') value = String(item.unitPrice ?? '')
      else if (role === 'discount') value = item.discount || item.customColumns?.[column.key] || item.customColumns?.[column.id] || ''
      else if (role === 'total') value = calculateLineAmount(item, 'USD').toFixed(2)
      else if (role === 'item_no') value = String(rowIndex + 1)
      else value = item.customColumns?.[column.key] ?? item.customColumns?.[column.id] ?? ''
      rowLines = Math.max(rowLines, lineCount(value, columnWidths[columnIndex]))
    })
    usedPx += Math.max(37, 12 + rowLines * 13.65)
  }

  if (usedPx > availablePx + 0.25) {
    throw new Error('The line items exceed this template’s table boundary. Shorten an entry or remove a row before issuing.')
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

  let templateLayoutPlanSnapshot: TemplateLayoutPlan | null | undefined
  if (row.template_layout_plan != null) {
    try {
      templateLayoutPlanSnapshot = JSON.parse(row.template_layout_plan) as TemplateLayoutPlan | null
    } catch {
      templateLayoutPlanSnapshot = undefined
    }
  }

  let invoiceMetadata: Partial<InvoiceDetails> & { draftItems?: unknown; draftTaxRate?: unknown } = {}
  if (row.invoice_metadata) {
    try {
      const parsed = JSON.parse(row.invoice_metadata)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) invoiceMetadata = parsed
    } catch {
      invoiceMetadata = {}
    }
  }

  const details: InvoiceDetails = {
    companyName: row.company_name,
    companyEmail: row.company_email,
    companyPhone: invoiceMetadata.companyPhone || '',
    companyAddress: row.company_address,
    companyTaxId: invoiceMetadata.companyTaxId || '',
    companyRegistrationNumber: invoiceMetadata.companyRegistrationNumber || '',
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: invoiceMetadata.customerPhone || '',
    customerAddress: row.customer_address,
    customerTaxId: invoiceMetadata.customerTaxId || '',
    customerId: invoiceMetadata.customerId || '',
    shippingName: invoiceMetadata.shippingName || '',
    shippingPhone: invoiceMetadata.shippingPhone || '',
    shippingEmail: invoiceMetadata.shippingEmail || '',
    shippingAddress: invoiceMetadata.shippingAddress || '',
    purchaseOrderNumber: invoiceMetadata.purchaseOrderNumber || '',
    invoiceNumber: row.invoice_number || '',
    issueDate: row.issue_date,
    supplyDate: invoiceMetadata.supplyDate || row.issue_date,
    dueDate: row.due_date,
    validUntilDate: row.valid_until_date,
    paymentTerms: invoiceMetadata.paymentTerms || '',
    paymentInstructions: invoiceMetadata.paymentInstructions || '',
    deliveryTerms: invoiceMetadata.deliveryTerms || '',
    paymentMethod: invoiceMetadata.paymentMethod || '',
    currency: row.currency,
    taxRate: row.status === 'draft' && row.template_id && typeof invoiceMetadata.draftTaxRate === 'string'
      ? invoiceMetadata.draftTaxRate
      : String(row.tax_rate),
    taxLabel: invoiceMetadata.taxLabel || 'VAT',
    notes: row.notes,
    showCurrencySymbol: invoiceMetadata.showCurrencySymbol !== false,
    showUnitColumn: invoiceMetadata.showUnitColumn === true,
    showDiscountColumn: invoiceMetadata.showDiscountColumn === true,
    showTaxColumn: invoiceMetadata.showTaxColumn !== false,
    showRegistrationNumber: invoiceMetadata.showRegistrationNumber === true,
    discountType: invoiceMetadata.discountType === 'percent' ? 'percent' : 'fixed',
    discountValue: typeof invoiceMetadata.discountValue === 'string' ? invoiceMetadata.discountValue : '',
    shippingAmount: typeof invoiceMetadata.shippingAmount === 'string' ? invoiceMetadata.shippingAmount : '',
    amountPaid: typeof invoiceMetadata.amountPaid === 'string' ? invoiceMetadata.amountPaid : '',
    ...(customFields ? { customFields } : {}),
  }
  const storedItems = itemRows.map((item): LineItem => {
    let customColumns: Record<string, string> | undefined
    if (item.custom_columns) {
      try {
        customColumns = JSON.parse(item.custom_columns)
      } catch {
        customColumns = undefined
      }
    }
    const storedCustomColumns = customColumns ? { ...customColumns } : undefined
    const unit = storedCustomColumns && Object.prototype.hasOwnProperty.call(storedCustomColumns, '__unit')
      ? storedCustomColumns.__unit
      : storedCustomColumns?.unit ?? storedCustomColumns?.uom
    const discount = storedCustomColumns && Object.prototype.hasOwnProperty.call(storedCustomColumns, '__discount')
      ? storedCustomColumns.__discount
      : storedCustomColumns?.discount
    if (storedCustomColumns) {
      delete storedCustomColumns.__unit
      delete storedCustomColumns.__discount
    }
    return {
      id: item.id,
      description: item.description,
      quantity: quantityMicrosToString(item.quantity_micros),
      ...(unit !== undefined ? { unit } : {}),
      ...(discount !== undefined ? { discount } : {}),
      unitPrice: moneyUnitsToString(item.unit_price_units, row.currency),
      taxTreatment: (item.tax_treatment || 'invoice_rate') as LineItem['taxTreatment'],
      ...(item.tax_rate !== null && item.tax_rate !== undefined ? { taxRate: item.tax_rate } : {}),
      ...(storedCustomColumns && Object.keys(storedCustomColumns).length ? { customColumns: storedCustomColumns } : {}),
    }
  })
  const items = row.kind === 'other'
    ? []
    : row.status === 'draft' && row.template_id && Array.isArray(invoiceMetadata.draftItems)
      ? invoiceMetadata.draftItems as LineItem[]
      : storedItems
  const totals = calculateInvoiceTotals(
    row.kind === 'other' ? [] : items,
    row.kind === 'other' ? '0' : String(row.tax_rate),
    row.currency,
    row.kind === 'other'
      ? { ...details, discountValue: '', shippingAmount: '', amountPaid: '' }
      : details,
  )
  return {
    id: row.id,
    kind: row.kind,
    templateId: row.template_id || null,
    templateVersionId: row.template_version_id || null,
    ...(row.template_layout_plan != null && templateLayoutPlanSnapshot !== undefined
      ? { templateLayoutPlanSnapshot }
      : {}),
    status: row.status,
    issuedAt: row.issued_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    pdfPath: row.pdf_path,
    details,
    items,
    ...totals,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function createIssueNameTriggers(database: Database.Database): void {
  // Drop first: legacy databases already contain older versions of these
  // triggers that still require a customer name for letterheads. IF NOT EXISTS
  // alone would leave those stale definitions in place.
  database.exec(`
    DROP TRIGGER IF EXISTS invoices_require_real_issue_names_insert;
    DROP TRIGGER IF EXISTS invoices_require_real_issue_names_update;

    CREATE TRIGGER invoices_require_real_issue_names_insert
    BEFORE INSERT ON invoices
    WHEN NEW.status = 'issued' AND (
      lower(trim(NEW.company_name)) IN ('', 'business', 'customer', 'assigned when issued') OR
      (NEW.kind <> 'other' AND lower(trim(NEW.customer_name)) IN ('', 'business', 'customer', 'assigned when issued'))
    )
    BEGIN
      SELECT RAISE(ABORT, 'Issued documents need valid business and customer names.');
    END;

    CREATE TRIGGER invoices_require_real_issue_names_update
    BEFORE UPDATE OF status, company_name, customer_name ON invoices
    WHEN NEW.status = 'issued' AND (
      lower(trim(NEW.company_name)) IN ('', 'business', 'customer', 'assigned when issued') OR
      (NEW.kind <> 'other' AND lower(trim(NEW.customer_name)) IN ('', 'business', 'customer', 'assigned when issued'))
    )
    BEGIN
      SELECT RAISE(ABORT, 'Issued documents need valid business and customer names.');
    END;
  `)
}

function createCurrentTables(database: Database.Database): void {
  database.exec(`
    PRAGMA application_id = ${pointOneApplicationId};
    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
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
      template_version_id TEXT,
      template_layout_plan TEXT,
      invoice_metadata TEXT,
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
      quantity_micros INTEGER NOT NULL CHECK (typeof(quantity_micros) = 'integer' AND quantity_micros > 0 AND quantity_micros <= ${MAX_QUANTITY_MICROS}),
      unit_price_units INTEGER NOT NULL CHECK (typeof(unit_price_units) = 'integer' AND unit_price_units >= 0 AND unit_price_units <= ${MAX_AMOUNT_UNITS}),
      custom_columns TEXT,
      tax_treatment TEXT NOT NULL DEFAULT 'invoice_rate' CHECK (tax_treatment IN ('invoice_rate', 'custom_rate', 'zero_rated', 'exempt')),
      tax_rate TEXT,
      PRIMARY KEY (invoice_id, id),
      UNIQUE(invoice_id, position)
    );
    CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON invoice_items(invoice_id, position);
    CREATE TABLE IF NOT EXISTS sequences (
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
      year INTEGER NOT NULL,
      current_value INTEGER NOT NULL CHECK (current_value >= 0),
      PRIMARY KEY (kind, year)
    );
    CREATE TABLE IF NOT EXISTS mode_sequences (
      mode TEXT NOT NULL CHECK (mode IN ('standard', 'templated')),
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
      year INTEGER NOT NULL,
      current_value INTEGER NOT NULL CHECK (current_value >= 0),
      PRIMARY KEY (mode, kind, year)
    );
    CREATE TABLE IF NOT EXISTS business_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      company_name TEXT NOT NULL DEFAULT '',
      company_email TEXT NOT NULL DEFAULT '',
      company_phone TEXT NOT NULL DEFAULT '',
      company_address TEXT NOT NULL DEFAULT '',
      company_tax_id TEXT NOT NULL DEFAULT '',
      company_registration_number TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'NGN' CHECK (length(currency) >= 2 AND length(currency) <= 5),
      tax_rate REAL NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
      tax_label TEXT NOT NULL DEFAULT 'VAT',
      company_logo TEXT NOT NULL DEFAULT '',
      company_logo_scale INTEGER NOT NULL DEFAULT 100 CHECK (company_logo_scale BETWEEN 30 AND 300),
      numbering_settings TEXT
    );
    INSERT OR IGNORE INTO business_settings (id) VALUES (1);
    CREATE TABLE IF NOT EXISTS document_defaults (id INTEGER PRIMARY KEY CHECK (id = 1), use_due_date INTEGER NOT NULL DEFAULT 1 CHECK (use_due_date IN (0, 1)), due_days INTEGER NOT NULL DEFAULT 30 CHECK (due_days BETWEEN 0 AND 365), use_valid_until INTEGER NOT NULL DEFAULT 1 CHECK (use_valid_until IN (0, 1)), valid_until_days INTEGER NOT NULL DEFAULT 30 CHECK (valid_until_days BETWEEN 0 AND 365), default_notes TEXT NOT NULL DEFAULT '', apply_default_tax INTEGER NOT NULL DEFAULT 1 CHECK (apply_default_tax IN (0, 1)));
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
      is_preset INTEGER NOT NULL DEFAULT 1,
      current_version_id TEXT,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS document_templates_kind_name_idx ON document_templates(kind, name COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS document_template_versions (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      version_number INTEGER NOT NULL CHECK (version_number > 0),
      kind TEXT NOT NULL CHECK (kind IN ('commercial', 'proforma', 'other')),
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
      content BLOB NOT NULL CHECK (length(content) BETWEEN 1 AND 26214400),
      updated_at TEXT NOT NULL,
      ocr_data TEXT,
      layout_plan TEXT,
      is_preset INTEGER NOT NULL DEFAULT 1 CHECK (is_preset IN (0, 1)),
      UNIQUE(template_id, version_number)
    );
    CREATE INDEX IF NOT EXISTS document_template_versions_template_idx ON document_template_versions(template_id, version_number DESC);
  `)
  createIssueNameTriggers(database)
}

function migrateInvoiceItemMoneyV15(database: Database.Database): void {
  const columns = new Set((database.pragma('table_info(invoice_items)') as { name: string }[]).map((column) => column.name))
  if (columns.has('quantity_micros') && columns.has('unit_price_units')) return

  database.exec('BEGIN IMMEDIATE')
  try {
    database.exec(`
      DROP INDEX IF EXISTS invoice_items_invoice_idx;
      ALTER TABLE invoice_items RENAME TO invoice_items_legacy_money;
      CREATE TABLE invoice_items (
        id TEXT NOT NULL,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK (position >= 0),
        description TEXT NOT NULL,
        quantity_micros INTEGER NOT NULL CHECK (typeof(quantity_micros) = 'integer' AND quantity_micros > 0 AND quantity_micros <= ${MAX_QUANTITY_MICROS}),
        unit_price_units INTEGER NOT NULL CHECK (typeof(unit_price_units) = 'integer' AND unit_price_units >= 0 AND unit_price_units <= ${MAX_AMOUNT_UNITS}),
        custom_columns TEXT,
        tax_treatment TEXT NOT NULL DEFAULT 'invoice_rate' CHECK (tax_treatment IN ('invoice_rate', 'custom_rate', 'zero_rated', 'exempt')),
        tax_rate TEXT,
        PRIMARY KEY (invoice_id, id),
        UNIQUE(invoice_id, position)
      );
    `)
    const oldRows = database.prepare(`
      SELECT item.id, item.invoice_id, item.position, item.description, item.quantity, item.unit_price, item.custom_columns, invoice.currency
      FROM invoice_items_legacy_money AS item
      JOIN invoices AS invoice ON invoice.id = item.invoice_id
      ORDER BY item.invoice_id, item.position
    `).all() as { id: string; invoice_id: string; position: number; description: string; quantity: number; unit_price: number; custom_columns: string | null; currency: string }[]
    const insert = database.prepare(`
      INSERT INTO invoice_items (id, invoice_id, position, description, quantity_micros, unit_price_units, custom_columns)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    for (const row of oldRows) {
      insert.run(
        row.id,
        row.invoice_id,
        row.position,
        row.description,
        legacyQuantityToMicros(row.quantity),
        legacyAmountToUnits(row.unit_price, row.currency),
        row.custom_columns,
      )
    }
    database.exec(`
      DROP TABLE invoice_items_legacy_money;
      CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON invoice_items(invoice_id, position);
    `)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

function migrateInvoiceItemMaxAmount(database: Database.Database): void {
  const row = database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='invoice_items'").get() as { sql: string } | undefined
  if (!row?.sql || row.sql.includes(`${MAX_AMOUNT_UNITS}`)) return

  database.exec('BEGIN IMMEDIATE')
  try {
    database.exec(`
      DROP INDEX IF EXISTS invoice_items_invoice_idx;
      ALTER TABLE invoice_items RENAME TO invoice_items_prev_limit;
      CREATE TABLE invoice_items (
        id TEXT NOT NULL,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK (position >= 0),
        description TEXT NOT NULL,
        quantity_micros INTEGER NOT NULL CHECK (typeof(quantity_micros) = 'integer' AND quantity_micros > 0 AND quantity_micros <= ${MAX_QUANTITY_MICROS}),
        unit_price_units INTEGER NOT NULL CHECK (typeof(unit_price_units) = 'integer' AND unit_price_units >= 0 AND unit_price_units <= ${MAX_AMOUNT_UNITS}),
        custom_columns TEXT,
        tax_treatment TEXT NOT NULL DEFAULT 'invoice_rate' CHECK (tax_treatment IN ('invoice_rate', 'custom_rate', 'zero_rated', 'exempt')),
        tax_rate TEXT,
        PRIMARY KEY (invoice_id, id),
        UNIQUE(invoice_id, position)
      );
      CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON invoice_items(invoice_id, position);
      INSERT INTO invoice_items SELECT * FROM invoice_items_prev_limit;
      DROP TABLE invoice_items_prev_limit;
    `)
    database.exec('COMMIT')
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

function createTemplateVersionSnapshot(database: Database.Database, templateId: string, now: string): string {
  const template = database.prepare(`
    SELECT kind, name, file_name, mime_type, content, ocr_data, layout_plan, is_preset
    FROM document_templates WHERE id = ? AND deleted_at IS NULL
  `).get(templateId) as {
    kind: TemplateKind; name: string; file_name: string; mime_type: string; content: Buffer
    ocr_data: string | null; layout_plan: string | null; is_preset: number
  } | undefined
  if (!template) throw new Error('This template is no longer available.')
  const versionNumber = (database.prepare('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM document_template_versions WHERE template_id = ?').get(templateId) as { next: number }).next
  const versionId = randomUUID()
  database.prepare(`
    INSERT INTO document_template_versions
      (id, template_id, version_number, kind, name, file_name, mime_type, content, updated_at, ocr_data, layout_plan, is_preset)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(versionId, templateId, versionNumber, template.kind, template.name, template.file_name, template.mime_type, template.content, now, template.ocr_data, template.layout_plan, template.is_preset)
  database.prepare('UPDATE document_templates SET current_version_id = ? WHERE id = ?').run(versionId, templateId)
  return versionId
}

function migrateTemplateVersions(database: Database.Database): void {
  const invoiceColumns = database.pragma('table_info(invoices)') as { name: string }[]
  if (!invoiceColumns.some((column) => column.name === 'template_version_id')) database.exec('ALTER TABLE invoices ADD COLUMN template_version_id TEXT')
  const templateColumns = database.pragma('table_info(document_templates)') as { name: string }[]
  if (!templateColumns.some((column) => column.name === 'current_version_id')) database.exec('ALTER TABLE document_templates ADD COLUMN current_version_id TEXT')
  if (!templateColumns.some((column) => column.name === 'deleted_at')) database.exec('ALTER TABLE document_templates ADD COLUMN deleted_at TEXT')
  database.exec(`
    CREATE TABLE IF NOT EXISTS document_template_versions (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      version_number INTEGER NOT NULL CHECK (version_number > 0),
      kind TEXT NOT NULL CHECK (kind IN ('commercial', 'proforma', 'other')),
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
      content BLOB NOT NULL CHECK (length(content) BETWEEN 1 AND 26214400),
      updated_at TEXT NOT NULL,
      ocr_data TEXT,
      layout_plan TEXT,
      is_preset INTEGER NOT NULL DEFAULT 1 CHECK (is_preset IN (0, 1)),
      UNIQUE(template_id, version_number)
    );
    CREATE INDEX IF NOT EXISTS document_template_versions_template_idx ON document_template_versions(template_id, version_number DESC);
  `)
  database.transaction(() => {
    const unversionedTemplates = database.prepare('SELECT id FROM document_templates WHERE current_version_id IS NULL AND deleted_at IS NULL').all() as { id: string }[]
    for (const template of unversionedTemplates) createTemplateVersionSnapshot(database, template.id, new Date().toISOString())
    database.prepare(`
      UPDATE invoices
      SET template_version_id = (
        SELECT current_version_id FROM document_templates WHERE document_templates.id = invoices.template_id
      )
      WHERE template_id IS NOT NULL AND template_version_id IS NULL
    `).run()
    database.pragma(`user_version = ${schemaVersion}`)
  })()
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
      INSERT INTO invoice_items (id, invoice_id, position, description, quantity_micros, unit_price_units)
        SELECT id, invoice_id, position, description, round(quantity * 1000000), round(unit_price * 1000) FROM invoice_items_v1;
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

function readStoredNumbering(database: Database.Database): DocumentNumberingSettings {
  let numbering: DocumentNumberingSettings = { ...DEFAULT_NUMBERING_SETTINGS }
  try {
    const row = database.prepare('SELECT numbering_settings FROM business_settings WHERE id = 1').get() as { numbering_settings?: string | null } | undefined
    if (row?.numbering_settings) {
      const parsed = JSON.parse(row.numbering_settings)
      if (parsed && typeof parsed === 'object') numbering = { ...numbering, ...parsed }
    }
  } catch {
    // Keep the defaults when stored numbering is unreadable.
  }
  return numbering
}

function numberingPrefixFor(
  numbering: DocumentNumberingSettings,
  mode: 'standard' | 'templated',
  kind: DocumentKind,
): string {
  if (kind === 'other') {
    return mode === 'templated'
      ? (numbering.templatedLetterheadPrefix ?? 'T-LTR')
      : (numbering.standardLetterheadPrefix ?? 'LTR')
  }
  if (kind === 'proforma') {
    return mode === 'templated'
      ? (numbering.templatedProformaPrefix ?? 'T-PF')
      : (numbering.standardProformaPrefix ?? 'PF')
  }
  return mode === 'templated'
    ? (numbering.templatedInvoicePrefix ?? 'T-INV')
    : (numbering.standardInvoicePrefix ?? 'INV')
}

function trailingSequence(
  number: string | null | undefined,
  prefix: string,
  includeYear: boolean,
  year: number,
): number | null {
  let source = (number || '').trim()
  // Strip the series prefix when present so its letters/digits can't be
  // mistaken for part of the sequence.
  if (prefix && source.toLowerCase().startsWith(prefix.toLowerCase())) {
    source = source.slice(prefix.length)
  }
  // Drop any leading separators between the prefix and the number body.
  source = source.replace(/^\D+/, '')
  // When the year is part of the number, remove it before reading the
  // sequence. This is essential for separator-less numbers such as
  // "T-INV20260001", where the year and sequence run together.
  if (includeYear) {
    const yearPrefix = String(year)
    if (source.startsWith(yearPrefix)) {
      source = source.slice(yearPrefix.length)
    } else {
      // Defensive fallback for a changed prefix/format: strip 4 leading digits.
      source = source.replace(/^\d{4}/, '')
    }
  }
  // Drop any remaining separators and read the trailing digits as the sequence.
  source = source.replace(/^\D+/, '')
  const match = /^(\d+)\s*$/.exec(source)
  if (!match) return null
  const value = Number(match[1])
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function documentYear(issuedAt: string | null | undefined, createdAt: string | null | undefined, fallback: number): number {
  const source = issuedAt || createdAt || ''
  const match = /^(\d{4})/.exec(source)
  const year = match ? Number(match[1]) : fallback
  return Number.isInteger(year) && year > 1900 && year < 3000 ? year : fallback
}

/** Rebuild the mode_sequences table when it predates letterhead support. */
function ensureModeSequenceTable(database: Database.Database): void {
  const sql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='mode_sequences'").get() as { sql: string } | undefined)?.sql || ''
  if (sql && sql.includes("'other'")) return

  if (!sql) {
    database.exec(`
      CREATE TABLE mode_sequences (
        mode TEXT NOT NULL CHECK (mode IN ('standard', 'templated')),
        kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
        year INTEGER NOT NULL,
        current_value INTEGER NOT NULL CHECK (current_value >= 0),
        PRIMARY KEY (mode, kind, year)
      );
    `)
    return
  }

  database.exec(`
    CREATE TABLE mode_sequences_new (
      mode TEXT NOT NULL CHECK (mode IN ('standard', 'templated')),
      kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
      year INTEGER NOT NULL,
      current_value INTEGER NOT NULL CHECK (current_value >= 0),
      PRIMARY KEY (mode, kind, year)
    );
    INSERT OR IGNORE INTO mode_sequences_new (mode, kind, year, current_value)
      SELECT mode, kind, year, current_value FROM mode_sequences
      WHERE kind IN ('commercial', 'proforma');
    DROP TABLE mode_sequences;
    ALTER TABLE mode_sequences_new RENAME TO mode_sequences;
  `)
}

/**
 * Keep every numbering series independent and collision-free.
 *
 * Older builds assigned letterhead documents the invoice/proforma prefix. Since
 * invoice_number is globally unique, that could block the next real invoice
 * from being issued. Letterhead references are internal-only (never printed),
 * so mismatched references are safely moved onto their own series.
 */
function repairDocumentNumbering(database: Database.Database): void {
  const numbering = readStoredNumbering(database)
  const currentYear = new Date().getFullYear()
  const rows = database.prepare(`
    SELECT id, kind, invoice_number, template_id, issued_at, created_at
    FROM invoices WHERE invoice_number IS NOT NULL
  `).all() as {
    id: string
    kind: DocumentKind
    invoice_number: string
    template_id: string | null
    issued_at: string | null
    created_at: string | null
  }[]

  const maxima = new Map<string, number>()
  const maxFor = (mode: string, kind: string, year: number, sequence: number) => {
    const key = `${mode}:${kind}:${year}`
    maxima.set(key, Math.max(maxima.get(key) ?? 0, sequence))
  }

  const records = rows.map((row) => {
    const mode: 'standard' | 'templated' = row.template_id ? 'templated' : 'standard'
    const prefix = numberingPrefixFor(numbering, mode, row.kind)
    const number = row.invoice_number || ''
    const usesSeries = !prefix || number.toLowerCase().startsWith(prefix.toLowerCase())
    const year = documentYear(row.issued_at, row.created_at, currentYear)
    // mode_sequences is keyed by 0 when the year is not part of the number.
    const sequenceYear = numbering.includeYear ? year : 0
    const sequence = trailingSequence(number, prefix, numbering.includeYear, year)
    // Letterhead rows that still carry an invoice/proforma reference must not
    // seed the letterhead series; all other rows count even if the user has
    // since changed the prefix.
    if (sequence !== null && (row.kind !== 'other' || usesSeries)) {
      maxFor(mode, row.kind, sequenceYear, sequence)
    }
    return { ...row, mode, prefix, usesSeries, year, sequenceYear }
  })

  const usedNumbers = new Set(rows.map((row) => row.invoice_number.toLowerCase()))
  const now = new Date().toISOString()
  for (const record of records) {
    if (record.kind !== 'other' || record.usesSeries) continue
    let sequence = maxima.get(`${record.mode}:other:${record.sequenceYear}`) ?? 0
    let candidate = ''
    do {
      sequence += 1
      candidate = formatDocumentNumber(record.prefix, record.year, sequence, numbering)
    } while (usedNumbers.has(candidate.toLowerCase()))
    database.prepare('UPDATE invoices SET invoice_number = ?, updated_at = ? WHERE id = ?').run(candidate, now, record.id)
    usedNumbers.delete(record.invoice_number.toLowerCase())
    usedNumbers.add(candidate.toLowerCase())
    maxFor(record.mode, 'other', record.sequenceYear, sequence)
  }

  for (const [key, sequence] of maxima) {
    const [mode, kind, yearText] = key.split(':')
    const year = Number(yearText)
    database.prepare(`
      INSERT INTO mode_sequences (mode, kind, year, current_value) VALUES (?, ?, ?, ?)
      ON CONFLICT(mode, kind, year) DO UPDATE SET current_value = MAX(current_value, excluded.current_value)
    `).run(mode, kind, year, sequence)
  }

  // The legacy sequences table is retained for backup validation. Keep it at
  // least as high as every mode so a restored backup can never reuse a number.
  const legacyMaxima = new Map<string, { kind: string; year: number; value: number }>()
  for (const [key, sequence] of maxima) {
    const [, kind, yearText] = key.split(':')
    const year = Number(yearText) || currentYear
    const legacyKey = `${kind}:${year}`
    const existing = legacyMaxima.get(legacyKey)
    if (!existing || sequence > existing.value) legacyMaxima.set(legacyKey, { kind, year, value: sequence })
  }
  for (const entry of legacyMaxima.values()) {
    database.prepare(`
      INSERT INTO sequences (kind, year, current_value) VALUES (?, ?, ?)
      ON CONFLICT(kind, year) DO UPDATE SET current_value = MAX(current_value, excluded.current_value)
    `).run(entry.kind, entry.year, entry.value)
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
    if (!businessColumns.some((column) => column.name === 'numbering_settings')) database.exec("ALTER TABLE business_settings ADD COLUMN numbering_settings TEXT")
    if (!businessColumns.some((column) => column.name === 'company_phone')) database.exec("ALTER TABLE business_settings ADD COLUMN company_phone TEXT NOT NULL DEFAULT ''")
    if (!businessColumns.some((column) => column.name === 'company_tax_id')) database.exec("ALTER TABLE business_settings ADD COLUMN company_tax_id TEXT NOT NULL DEFAULT ''")
    if (!businessColumns.some((column) => column.name === 'company_registration_number')) database.exec("ALTER TABLE business_settings ADD COLUMN company_registration_number TEXT NOT NULL DEFAULT ''")
    if (!businessColumns.some((column) => column.name === 'tax_label')) database.exec("ALTER TABLE business_settings ADD COLUMN tax_label TEXT NOT NULL DEFAULT 'VAT'")
    const templateColumns = database.pragma('table_info(document_templates)') as { name: string }[]
    if (!templateColumns.some((column) => column.name === 'ocr_data')) database.exec("ALTER TABLE document_templates ADD COLUMN ocr_data TEXT")
    if (!templateColumns.some((column) => column.name === 'layout_plan')) database.exec("ALTER TABLE document_templates ADD COLUMN layout_plan TEXT")
    if (!templateColumns.some((column) => column.name === 'is_preset')) database.exec("ALTER TABLE document_templates ADD COLUMN is_preset INTEGER NOT NULL DEFAULT 1")
    const invoiceColumns = database.pragma('table_info(invoices)') as { name: string }[]
    if (!invoiceColumns.some((column) => column.name === 'custom_fields')) database.exec("ALTER TABLE invoices ADD COLUMN custom_fields TEXT")
    if (!invoiceColumns.some((column) => column.name === 'template_id')) database.exec("ALTER TABLE invoices ADD COLUMN template_id TEXT")
    if (!invoiceColumns.some((column) => column.name === 'template_layout_plan')) database.exec("ALTER TABLE invoices ADD COLUMN template_layout_plan TEXT")
    if (!invoiceColumns.some((column) => column.name === 'invoice_metadata')) database.exec("ALTER TABLE invoices ADD COLUMN invoice_metadata TEXT")
    database.exec(`
      UPDATE invoices
      SET template_layout_plan = COALESCE(
        (SELECT layout_plan FROM document_templates WHERE document_templates.id = invoices.template_id),
        'null'
      )
      WHERE template_id IS NOT NULL AND template_layout_plan IS NULL
    `)
    const itemColumns = database.pragma('table_info(invoice_items)') as { name: string }[]
    if (!itemColumns.some((column) => column.name === 'custom_columns')) database.exec("ALTER TABLE invoice_items ADD COLUMN custom_columns TEXT")
    if (!itemColumns.some((column) => column.name === 'tax_treatment')) database.exec("ALTER TABLE invoice_items ADD COLUMN tax_treatment TEXT NOT NULL DEFAULT 'invoice_rate'")
    if (!itemColumns.some((column) => column.name === 'tax_rate')) database.exec('ALTER TABLE invoice_items ADD COLUMN tax_rate TEXT')
    if (hasInvoices && currentVersion < 3) database.exec('ALTER TABLE invoices ADD COLUMN pdf_path TEXT')
    if (hasInvoices && currentVersion < 8) {
      if (!invoiceColumns.some((column) => column.name === 'valid_until_date')) database.exec("ALTER TABLE invoices ADD COLUMN valid_until_date TEXT NOT NULL DEFAULT ''")
      const defaultsColumns = database.pragma('table_info(document_defaults)') as { name: string }[]
      if (!defaultsColumns.some((column) => column.name === 'use_due_date')) database.exec('ALTER TABLE document_defaults ADD COLUMN use_due_date INTEGER NOT NULL DEFAULT 1 CHECK (use_due_date IN (0, 1))')
      if (!defaultsColumns.some((column) => column.name === 'use_valid_until')) database.exec('ALTER TABLE document_defaults ADD COLUMN use_valid_until INTEGER NOT NULL DEFAULT 1 CHECK (use_valid_until IN (0, 1))')
      if (!defaultsColumns.some((column) => column.name === 'valid_until_days')) database.exec('ALTER TABLE document_defaults ADD COLUMN valid_until_days INTEGER NOT NULL DEFAULT 30 CHECK (valid_until_days BETWEEN 0 AND 365)')
    }

    if (!invoiceColumns.some((column) => column.name === 'template_version_id')) database.exec('ALTER TABLE invoices ADD COLUMN template_version_id TEXT')
    if (!templateColumns.some((column) => column.name === 'current_version_id')) database.exec('ALTER TABLE document_templates ADD COLUMN current_version_id TEXT')
    if (!templateColumns.some((column) => column.name === 'deleted_at')) database.exec('ALTER TABLE document_templates ADD COLUMN deleted_at TEXT')

    // Migration to version 11: relax currency CHECK constraints to allow all global ISO currencies
    const bSettingsSql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='business_settings'").get() as { sql: string } | undefined)?.sql || ''
    if (bSettingsSql.includes("CHECK (currency IN ('NGN', 'USD', 'GBP', 'EUR'))")) {
      database.exec(`
        CREATE TABLE business_settings_new (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          company_name TEXT NOT NULL DEFAULT '',
          company_email TEXT NOT NULL DEFAULT '',
          company_phone TEXT NOT NULL DEFAULT '',
          company_address TEXT NOT NULL DEFAULT '',
          company_tax_id TEXT NOT NULL DEFAULT '',
          company_registration_number TEXT NOT NULL DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'NGN' CHECK (length(currency) >= 2 AND length(currency) <= 5),
          tax_rate REAL NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
          tax_label TEXT NOT NULL DEFAULT 'VAT',
          company_logo TEXT NOT NULL DEFAULT '',
          company_logo_scale INTEGER NOT NULL DEFAULT 100 CHECK (company_logo_scale BETWEEN 30 AND 300)
        );
        INSERT INTO business_settings_new (id, company_name, company_email, company_phone, company_address, company_tax_id, company_registration_number, currency, tax_rate, tax_label, company_logo, company_logo_scale)
          SELECT id, company_name, company_email, company_phone, company_address, company_tax_id, company_registration_number, currency, tax_rate, tax_label, company_logo, company_logo_scale FROM business_settings;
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
          template_layout_plan TEXT,
          invoice_metadata TEXT,
          CHECK (
            (status = 'draft' AND invoice_number IS NULL AND issued_at IS NULL AND voided_at IS NULL)
            OR (status = 'issued' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NULL)
            OR (status = 'void' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NOT NULL AND void_reason IS NOT NULL)
          )
        );
        INSERT INTO invoices_new (id, kind, status, company_name, company_email, company_address, customer_name, customer_email, customer_address, invoice_number, issue_date, due_date, valid_until_date, currency, tax_rate, notes, issued_at, voided_at, void_reason, pdf_path, created_at, updated_at, custom_fields, template_id, template_layout_plan, invoice_metadata)
          SELECT id, kind, status, company_name, company_email, company_address, customer_name, customer_email, customer_address, invoice_number, issue_date, due_date, COALESCE(valid_until_date, ''), currency, tax_rate, notes, issued_at, voided_at, void_reason, pdf_path, created_at, updated_at, custom_fields, template_id, template_layout_plan, invoice_metadata FROM invoices;
        DROP TABLE invoices;
        ALTER TABLE invoices_new RENAME TO invoices;
      `)
      database.pragma('foreign_keys = ON')
    }

    database.pragma(`user_version = ${schemaVersion}`)
  }
  const invCheckSql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='invoices'").get() as { sql: string } | undefined)?.sql || ''
  if (invCheckSql && !invCheckSql.includes("'other'")) {
    database.pragma('foreign_keys = OFF')
    database.exec(`
      CREATE TABLE invoices_v16 (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'commercial' CHECK (kind IN ('commercial', 'proforma', 'other')),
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
        template_version_id TEXT,
        template_layout_plan TEXT,
        invoice_metadata TEXT,
        CHECK (
          (status = 'draft' AND invoice_number IS NULL AND issued_at IS NULL AND voided_at IS NULL)
          OR (status = 'issued' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NULL)
          OR (status = 'void' AND invoice_number IS NOT NULL AND issued_at IS NOT NULL AND voided_at IS NOT NULL AND length(trim(void_reason)) > 0)
        )
      );
      INSERT INTO invoices_v16 SELECT id, kind, status, company_name, company_email, company_address, customer_name, customer_email, customer_address, invoice_number, issue_date, due_date, valid_until_date, currency, tax_rate, notes, issued_at, voided_at, void_reason, pdf_path, created_at, updated_at, custom_fields, template_id, template_version_id, template_layout_plan, invoice_metadata FROM invoices;
      DROP TABLE invoices;
      ALTER TABLE invoices_v16 RENAME TO invoices;
      CREATE INDEX IF NOT EXISTS invoices_updated_at_idx ON invoices(updated_at DESC);
      CREATE INDEX IF NOT EXISTS invoices_customer_name_idx ON invoices(customer_name COLLATE NOCASE);
    `)
    database.pragma('foreign_keys = ON')
  }

  const seqCheckSql = (database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sequences'").get() as { sql: string } | undefined)?.sql || ''
  if (seqCheckSql && !seqCheckSql.includes("'other'")) {
    database.exec(`
      CREATE TABLE sequences_new (
        kind TEXT NOT NULL CHECK (kind IN ('proforma', 'commercial', 'other')),
        year INTEGER NOT NULL,
        current_value INTEGER NOT NULL CHECK (current_value >= 0),
        PRIMARY KEY (kind, year)
      );
      INSERT INTO sequences_new SELECT kind, year, current_value FROM sequences;
      DROP TABLE sequences;
      ALTER TABLE sequences_new RENAME TO sequences;
    `)
  }

  ensureModeSequenceTable(database)
  migrateTemplateVersions(database)
  migrateInvoiceItemMoneyV15(database)
  migrateInvoiceItemMaxAmount(database)
  // The invoices table rebuild temporarily drops triggers; recreate them even
  // when the rebuild happened during this startup.
  createIssueNameTriggers(database)
  repairDocumentNumbering(database)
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
  database.pragma('busy_timeout = 5000')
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
    'SELECT item.id, item.description, item.quantity_micros, item.unit_price_units, item.custom_columns, item.tax_treatment, item.tax_rate FROM invoice_items AS item WHERE item.invoice_id = ? ORDER BY item.position',
  ).all(invoiceId) as ItemRow[]

  const readInvoice = (db: Database.Database, id: string): SavedInvoice => {
    const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as InvoiceRow | undefined
    if (!row) throw new Error('This invoice could not be found.')
    return toSavedInvoice(row, getItems(db, id))
  }

  const replaceItems = (db: Database.Database, invoiceId: string, items: LineItem[], currency: string): void => {
    db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(invoiceId)
    const insertItem = db.prepare('INSERT INTO invoice_items (id, invoice_id, position, description, quantity_micros, unit_price_units, custom_columns, tax_treatment, tax_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    items.forEach((item, position) => {
      let quantityMicros = 1_000_000n
      let unitPriceUnits = 0n
      try { quantityMicros = parseQuantityMicros(item.quantity) } catch { /* preserve partial draft in metadata */ }
      try { unitPriceUnits = parseMoneyUnits(item.unitPrice, currency) } catch { /* preserve partial draft in metadata */ }
      const customColumns = { ...(item.customColumns || {}) }
      delete customColumns.__unit
      delete customColumns.__discount
      if (Object.prototype.hasOwnProperty.call(item, 'unit')) customColumns.__unit = item.unit ?? ''
      if (Object.prototype.hasOwnProperty.call(item, 'discount')) customColumns.__discount = item.discount ?? ''
      insertItem.run(
        item.id,
        invoiceId,
        position,
        item.description,
        BigInt(quantityMicros),
        BigInt(unitPriceUnits),
        Object.keys(customColumns).length ? JSON.stringify(customColumns) : null,
        item.taxTreatment || 'invoice_rate',
        item.taxTreatment === 'custom_rate' ? item.taxRate || '0' : null,
      )
    })
  }

  const persistInvoice = (db: Database.Database, input: InvoiceDraftInput, status: 'draft' | 'issued', now: Date, invoiceNumber: string | null, issuedAt: string | null): SavedInvoice => {
    const existing = input.id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.id) as InvoiceRow | undefined : undefined
    if (existing && existing.kind !== input.kind) throw new Error('An invoice type cannot be changed after saving.')
    if (existing && existing.status !== 'draft') throw new Error('Issued documents cannot be edited.')
    if (existing && (existing.template_id || null) !== (input.templateId || null)) {
      throw new Error('A saved document must keep its original entry mode. Delete the draft and start a new document to use another mode.')
    }
    let templateVersionId = existing?.template_version_id || null
    if (input.templateId && !templateVersionId) {
      const template = db.prepare('SELECT current_version_id, deleted_at FROM document_templates WHERE id = ?').get(input.templateId) as { current_version_id: string | null; deleted_at: string | null } | undefined
      if (!template || (!existing && template.deleted_at)) throw new Error('This template is no longer available. Choose an active template and start a new document.')
      templateVersionId = template.current_version_id
      if (!templateVersionId) templateVersionId = createTemplateVersionSnapshot(db, input.templateId, now.toISOString())
    }
    const id = existing?.id || randomUUID()
    const createdAt = existing?.created_at || now.toISOString()
    const details = input.details
    db.prepare(`INSERT INTO invoices (
      id, kind, status, company_name, company_email, company_address, customer_name, customer_email,
      customer_address, invoice_number, issue_date, due_date, valid_until_date, currency, tax_rate, notes, issued_at,
      voided_at, void_reason, created_at, updated_at, custom_fields, template_id, template_version_id, template_layout_plan, invoice_metadata
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status=excluded.status, company_name=excluded.company_name,
      company_email=excluded.company_email, company_address=excluded.company_address,
      customer_name=excluded.customer_name, customer_email=excluded.customer_email,
      customer_address=excluded.customer_address, invoice_number=excluded.invoice_number,
      issue_date=excluded.issue_date, due_date=excluded.due_date, valid_until_date=excluded.valid_until_date, currency=excluded.currency,
      tax_rate=excluded.tax_rate, notes=excluded.notes, issued_at=excluded.issued_at,
      updated_at=excluded.updated_at, custom_fields=excluded.custom_fields, template_id=excluded.template_id, template_version_id=excluded.template_version_id,
      template_layout_plan=excluded.template_layout_plan, invoice_metadata=excluded.invoice_metadata`).run(
      id, input.kind, status, details.companyName, details.companyEmail, details.companyAddress,
      details.customerName, details.customerEmail, details.customerAddress, invoiceNumber,
      details.issueDate, details.dueDate, details.validUntilDate, details.currency,
      Number.isFinite(Number(details.taxRate)) && Number(details.taxRate) >= 0 && Number(details.taxRate) <= 100
        ? Number(details.taxRate)
        : 0,
      details.notes,
      issuedAt, createdAt, now.toISOString(),
      details.customFields ? JSON.stringify(details.customFields) : null,
      input.templateId || null,
      templateVersionId,
      input.templateLayoutPlanSnapshot !== undefined
        ? JSON.stringify(input.templateLayoutPlanSnapshot)
        : existing?.template_layout_plan || null,
      JSON.stringify({
        companyPhone: details.companyPhone,
        companyTaxId: details.companyTaxId,
        companyRegistrationNumber: details.companyRegistrationNumber,
        customerPhone: details.customerPhone,
        customerTaxId: details.customerTaxId,
        customerId: details.customerId || '',
        shippingName: details.shippingName,
        shippingPhone: details.shippingPhone,
        shippingEmail: details.shippingEmail,
        shippingAddress: details.shippingAddress,
        purchaseOrderNumber: details.purchaseOrderNumber,
        supplyDate: details.supplyDate,
        paymentTerms: details.paymentTerms,
        paymentInstructions: details.paymentInstructions,
        deliveryTerms: details.deliveryTerms,
        paymentMethod: details.paymentMethod || '',
        taxLabel: details.taxLabel,
        showCurrencySymbol: details.showCurrencySymbol !== false,
        showUnitColumn: details.showUnitColumn === true,
        showDiscountColumn: details.showDiscountColumn === true,
        showTaxColumn: details.showTaxColumn !== false,
        showRegistrationNumber: details.showRegistrationNumber === true,
        discountType: details.discountType === 'percent' ? 'percent' : 'fixed',
        discountValue: details.discountValue || '',
        shippingAmount: details.shippingAmount || '',
        amountPaid: details.amountPaid || '',
        ...(status === 'draft' && input.templateId
          ? { draftItems: input.items, draftTaxRate: details.taxRate }
          : {}),
      }),
    )
    replaceItems(db, id, input.items, details.currency)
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
      const db = getDatabase()
      db.pragma('secure_delete = ON')
      db.transaction(() => {
        db.prepare('DELETE FROM invoice_items').run()
        db.prepare('DELETE FROM invoices').run()
        db.prepare('DELETE FROM sequences').run()
        db.prepare('DELETE FROM mode_sequences').run()
        db.prepare('DELETE FROM document_template_versions').run()
        db.prepare('DELETE FROM document_templates').run()
        db.prepare(`UPDATE business_settings SET
          company_name = '', company_email = '', company_phone = '', company_address = '',
          company_tax_id = '', company_registration_number = '', currency = 'NGN',
          tax_rate = 0, tax_label = 'VAT', company_logo = '', company_logo_scale = 100,
          numbering_settings = NULL
          WHERE id = 1`).run()
        db.prepare(`UPDATE document_defaults SET
          use_due_date = 1, due_days = 30, use_valid_until = 1, valid_until_days = 30,
          default_notes = '', apply_default_tax = 1 WHERE id = 1`).run()
      })()
      db.pragma('wal_checkpoint(TRUNCATE)')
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
      const db = getDatabase()
      const row = db.prepare('SELECT company_name, company_email, company_phone, company_address, company_tax_id, company_registration_number, currency, tax_rate, tax_label, company_logo, company_logo_scale, numbering_settings FROM business_settings WHERE id = 1').get() as {
        company_name: string; company_email: string; company_phone: string; company_address: string; company_tax_id: string; company_registration_number: string; currency: string; tax_rate: number; tax_label: string; company_logo?: string; company_logo_scale?: number; numbering_settings?: string | null
      }
      let numbering: DocumentNumberingSettings = { ...DEFAULT_NUMBERING_SETTINGS }
      if (row.numbering_settings) {
        try {
          const parsed = JSON.parse(row.numbering_settings)
          if (parsed && typeof parsed === 'object') numbering = { ...numbering, ...parsed }
        } catch {}
      }
      numbering.locks = { ...DEFAULT_NUMBERING_LOCKS, ...(numbering.locks || {}) }

      const currentYear = new Date().getFullYear()
      const yearKey = numbering.includeYear ? currentYear : 0
      const getSeq = (mode: string, kind: string): number => {
        const seqRow = db.prepare('SELECT current_value FROM mode_sequences WHERE mode = ? AND kind = ? AND year = ?').get(mode, kind, yearKey) as { current_value: number } | undefined
        return (seqRow?.current_value ?? 0) + 1
      }
      numbering.standardInvoiceNext = getSeq('standard', 'commercial')
      numbering.templatedInvoiceNext = getSeq('templated', 'commercial')
      numbering.standardProformaNext = getSeq('standard', 'proforma')
      numbering.templatedProformaNext = getSeq('templated', 'proforma')
      numbering.standardLetterheadNext = getSeq('standard', 'other')
      numbering.templatedLetterheadNext = getSeq('templated', 'other')

      return {
        companyName: row.company_name,
        companyEmail: row.company_email,
        companyPhone: row.company_phone,
        companyAddress: row.company_address,
        companyTaxId: row.company_tax_id,
        companyRegistrationNumber: row.company_registration_number,
        currency: row.currency,
        taxRate: String(row.tax_rate),
        taxLabel: row.tax_label || 'VAT',
        companyLogo: row.company_logo || '',
        companyLogoScale: row.company_logo_scale ?? 100,
        numbering,
      }
    },

    saveBusinessSettings(raw: unknown): BusinessSettings {
      if (!raw || typeof raw !== 'object') throw new Error('Invalid business settings.')
      const input = raw as Partial<BusinessSettings>
      const companyName = text(input.companyName, 'Business name', 200)
      const companyEmail = text(input.companyEmail, 'Business email', 254)
      const companyPhone = text(input.companyPhone ?? '', 'Business phone', 40)
      const companyAddress = text(input.companyAddress, 'Business address', 500)
      const companyTaxId = text(input.companyTaxId ?? '', 'Business tax ID', 80)
      const companyRegistrationNumber = text(input.companyRegistrationNumber ?? '', 'Business registration number', 100)
      const currency = text(input.currency, 'Currency', 5, true).toUpperCase()
      if (!isValidCurrency(currency)) throw new Error(`Unsupported currency '${currency}'.`)
      const taxRate = Number(input.taxRate)
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error('Tax rate must be between 0 and 100%.')
      const taxLabel = text(input.taxLabel ?? 'VAT', 'Tax label', 40)
      let companyLogo = ''
      if (typeof input.companyLogo === 'string') {
        if (input.companyLogo.length > 7000000) throw new Error('Company logo file is too large (max 5 MB).')
        companyLogo = input.companyLogo
      }
      let companyLogoScale = 100
      if (typeof input.companyLogoScale === 'number' && Number.isFinite(input.companyLogoScale)) {
        companyLogoScale = Math.max(30, Math.min(300, Math.round(input.companyLogoScale)))
      }

      const db = getDatabase()
      let numbering: DocumentNumberingSettings = { ...DEFAULT_NUMBERING_SETTINGS }
      if (input.numbering && typeof input.numbering === 'object') {
        numbering = {
          standardInvoicePrefix: text(input.numbering.standardInvoicePrefix ?? 'INV', 'Standard invoice prefix', 30),
          templatedInvoicePrefix: text(input.numbering.templatedInvoicePrefix ?? 'T-INV', 'Templated invoice prefix', 30),
          standardProformaPrefix: text(input.numbering.standardProformaPrefix ?? 'PF', 'Standard proforma prefix', 30),
          templatedProformaPrefix: text(input.numbering.templatedProformaPrefix ?? 'T-PF', 'Templated proforma prefix', 30),
          standardLetterheadPrefix: text(input.numbering.standardLetterheadPrefix ?? 'LTR', 'Standard letterhead prefix', 30),
          templatedLetterheadPrefix: text(input.numbering.templatedLetterheadPrefix ?? 'T-LTR', 'Templated letterhead prefix', 30),
          separator: typeof input.numbering.separator === 'string' ? input.numbering.separator : '-',
          includeYear: input.numbering.includeYear !== false,
          paddingDigits: typeof input.numbering.paddingDigits === 'number' ? Math.max(0, Math.min(8, input.numbering.paddingDigits)) : 4,
        }
        const currentYear = new Date().getFullYear()
        const yearKey = numbering.includeYear ? currentYear : 0

        const setNext = (mode: 'standard' | 'templated', kind: 'commercial' | 'proforma' | 'other', nextVal?: number) => {
          if (typeof nextVal === 'number' && Number.isInteger(nextVal) && nextVal >= 1) {
            const targetVal = nextVal - 1
            db.prepare('INSERT INTO mode_sequences (mode, kind, year, current_value) VALUES (?, ?, ?, ?) ON CONFLICT(mode, kind, year) DO UPDATE SET current_value = ?').run(mode, kind, yearKey, targetVal, targetVal)
          }
        }
        setNext('standard', 'commercial', input.numbering.standardInvoiceNext)
        setNext('templated', 'commercial', input.numbering.templatedInvoiceNext)
        setNext('standard', 'proforma', input.numbering.standardProformaNext)
        setNext('templated', 'proforma', input.numbering.templatedProformaNext)
        setNext('standard', 'other', input.numbering.standardLetterheadNext)
        setNext('templated', 'other', input.numbering.templatedLetterheadNext)

        // Lock a numbering system once its format is actually changed and saved.
        // The shared separator / include-year / padding form a single global lock.
        const previous = readStoredNumbering(db)
        const locks: NumberingLockState = { ...(previous.locks ?? DEFAULT_NUMBERING_LOCKS) }
        if (numbering.standardInvoicePrefix !== previous.standardInvoicePrefix) locks.standardInvoice = true
        if (numbering.templatedInvoicePrefix !== previous.templatedInvoicePrefix) locks.templatedInvoice = true
        if (numbering.standardProformaPrefix !== previous.standardProformaPrefix) locks.standardProforma = true
        if (numbering.templatedProformaPrefix !== previous.templatedProformaPrefix) locks.templatedProforma = true
        if ((numbering.standardLetterheadPrefix ?? 'LTR') !== (previous.standardLetterheadPrefix ?? 'LTR')) locks.standardLetterhead = true
        if ((numbering.templatedLetterheadPrefix ?? 'T-LTR') !== (previous.templatedLetterheadPrefix ?? 'T-LTR')) locks.templatedLetterhead = true
        if (
          numbering.separator !== previous.separator ||
          numbering.includeYear !== previous.includeYear ||
          numbering.paddingDigits !== previous.paddingDigits
        ) locks.global = true
        numbering.locks = locks
      }

      db.prepare('UPDATE business_settings SET company_name = ?, company_email = ?, company_phone = ?, company_address = ?, company_tax_id = ?, company_registration_number = ?, currency = ?, tax_rate = ?, tax_label = ?, company_logo = ?, company_logo_scale = ?, numbering_settings = ? WHERE id = 1').run(companyName, companyEmail, companyPhone, companyAddress, companyTaxId, companyRegistrationNumber, currency, taxRate, taxLabel, companyLogo, companyLogoScale, JSON.stringify(numbering))
      return { companyName, companyEmail, companyPhone, companyAddress, companyTaxId, companyRegistrationNumber, currency, taxRate: String(taxRate), taxLabel, companyLogo, companyLogoScale, numbering }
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
            invoices: ['id', 'kind', 'status', 'company_name', 'customer_name', 'invoice_number', 'issue_date', 'due_date', 'currency', 'tax_rate', 'notes', 'created_at', 'updated_at', 'issued_at', 'voided_at', 'void_reason', 'template_id', 'template_version_id'],
            invoice_items: ['id', 'invoice_id', 'position', 'description', 'quantity_micros', 'unit_price_units', 'tax_treatment', 'tax_rate'],
            sequences: ['kind', 'year', 'current_value'],
            document_template_versions: ['id', 'template_id', 'version_number', 'kind', 'name', 'file_name', 'mime_type', 'content', 'updated_at'],
            document_templates: ['id', 'current_version_id', 'deleted_at'],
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
            (SELECT COUNT(*) FROM invoices WHERE kind NOT IN ('proforma','commercial','other') OR status NOT IN ('draft','issued','void') OR (status='draft' AND (invoice_number IS NOT NULL OR issued_at IS NOT NULL OR voided_at IS NOT NULL)) OR (status='issued' AND (invoice_number IS NULL OR issued_at IS NULL OR voided_at IS NOT NULL)) OR (status='void' AND (invoice_number IS NULL OR issued_at IS NULL OR voided_at IS NULL OR length(trim(void_reason))=0))) +
            (SELECT COUNT(*) FROM invoice_items AS item
              JOIN invoices AS document ON document.id = item.invoice_id
              WHERE item.quantity_micros<=0 OR item.quantity_micros>${MAX_QUANTITY_MICROS} OR item.unit_price_units<0 OR item.unit_price_units>${MAX_AMOUNT_UNITS} OR
                item.tax_treatment NOT IN ('invoice_rate','custom_rate','zero_rated','exempt') OR
                (item.tax_treatment='custom_rate' AND (item.tax_rate IS NULL OR trim(item.tax_rate)='' OR CAST(item.tax_rate AS REAL)<0 OR CAST(item.tax_rate AS REAL)>100)) OR
                (length(trim(item.description))=0 AND document.kind <> 'other' AND NOT (document.status='draft' AND document.template_id IS NOT NULL))) +
            (SELECT COUNT(*) FROM invoices AS document WHERE
              (document.template_id IS NULL AND document.template_version_id IS NOT NULL) OR
              (document.template_version_id IS NOT NULL AND NOT EXISTS
                (SELECT 1 FROM document_template_versions AS version WHERE version.id = document.template_version_id AND version.template_id = document.template_id))) +
            (SELECT COUNT(*) FROM document_templates AS template WHERE template.deleted_at IS NULL AND
              (template.current_version_id IS NULL OR NOT EXISTS
                (SELECT 1 FROM document_template_versions AS version WHERE version.id = template.current_version_id AND version.template_id = template.id))) +
            (SELECT COUNT(*) FROM sequences WHERE kind NOT IN ('proforma','commercial','other') OR current_value<0) AS total`).get() as { total: number }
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
      const input = normalizeInput(raw, true)
      const db = getDatabase()
      return db.transaction(() => {
        const existing = input.id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(input.id) as InvoiceRow | undefined : undefined
        if (existing?.status !== undefined && existing.status !== 'draft') throw new Error('Issued documents cannot be edited as drafts.')
        return persistInvoice(db, input, 'draft', new Date(), null, null)
      })()
    },

    issue(raw: unknown): SavedInvoice {
      const db = getDatabase()
      const now = new Date()
      return db.transaction(() => {
        if (!raw || typeof raw !== 'object') throw new Error('Invalid invoice draft.')
        const rawInput = raw as Partial<InvoiceDraftInput>
        const rawId = typeof rawInput.id === 'string' ? rawInput.id : undefined
        const existing = rawId ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(rawId) as InvoiceRow | undefined : undefined
        if (existing?.status === 'issued') return readInvoice(db, existing.id)
        if (existing?.status === 'void') throw new Error('A voided document cannot be issued again. Create a replacement draft.')

        let templateLayoutPlan: TemplateLayoutPlan | null = null
        const parseLayoutPlan = (json: string | null | undefined): TemplateLayoutPlan | null => {
          if (!json) return null
          try {
            const parsed: unknown = JSON.parse(json)
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
              ? parsed as TemplateLayoutPlan
              : null
          } catch {
            return null
          }
        }
        if (typeof rawInput.templateId === 'string') {
          if (existing?.template_layout_plan != null) {
            templateLayoutPlan = parseLayoutPlan(existing.template_layout_plan)
          } else if (Object.prototype.hasOwnProperty.call(rawInput, 'templateLayoutPlanSnapshot')) {
            templateLayoutPlan = rawInput.templateLayoutPlanSnapshot || null
          } else if (existing?.template_version_id) {
            const version = db.prepare('SELECT layout_plan FROM document_template_versions WHERE id = ? AND template_id = ?')
              .get(existing.template_version_id, existing.template_id) as { layout_plan: string | null } | undefined
            templateLayoutPlan = parseLayoutPlan(version?.layout_plan)
          } else {
            const template = db.prepare(`
              SELECT version.layout_plan
              FROM document_templates AS template
              LEFT JOIN document_template_versions AS version ON version.id = template.current_version_id
              WHERE template.id = ?
            `).get(rawInput.templateId) as { layout_plan: string | null } | undefined
            templateLayoutPlan = parseLayoutPlan(template?.layout_plan)
          }

          const rawDetails = rawInput.details as Partial<InvoiceDetails> | undefined
          const rawCustomFields = rawDetails?.customFields && typeof rawDetails.customFields === 'object'
            ? Object.fromEntries(Object.entries(rawDetails.customFields).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
            : undefined

          let fallbackCompanyName = typeof rawDetails?.companyName === 'string' ? rawDetails.companyName : ''
          if (!fallbackCompanyName.trim()) {
            const settings = getDatabase().prepare('SELECT company_name FROM business_settings WHERE id = 1').get() as { company_name?: string } | undefined
            fallbackCompanyName = settings?.company_name || ''
          }

          const identity = resolveTemplateIssueIdentity({
            companyName: fallbackCompanyName,
            customerName: typeof rawDetails?.customerName === 'string' ? rawDetails.customerName : '',
            customFields: rawCustomFields,
          }, templateLayoutPlan)

          const isLetterhead = rawInput.kind === 'other'
          if (identity.missingCompanyName) {
            if (identity.requiresBusinessSettingsSetup) {
              throw new Error('Set your business name in Settings before issuing this document.')
            }
            throw new Error('Enter a valid business name before issuing this document.')
          }
          if (!isLetterhead && identity.missingCustomerName) {
            throw new Error(
              identity.customerNameRecordOnly
                ? 'Enter the customer name for records before issuing this document.'
                : 'Enter a valid customer name in the templated document before issuing.',
            )
          }
          raw = {
            ...rawInput,
            details: {
              ...rawDetails,
              companyName: identity.companyName,
              customerName: identity.customerName,
            },
          }
        }

        const input = normalizeInput(
          raw,
          false,
          typeof rawInput.templateId !== 'string' || templateHasDescriptionColumn(templateLayoutPlan),
        )
        if (input.templateId && input.kind !== 'other' && input.items.length > 0) {
          assertTemplateTableFits(input.items, templateLayoutPlan)
        }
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

        const year = now.getFullYear()
        const mode = input.templateId ? 'templated' : 'standard'
        const bsRow = db.prepare('SELECT numbering_settings FROM business_settings WHERE id = 1').get() as { numbering_settings?: string | null } | undefined
        let numbering: DocumentNumberingSettings = { ...DEFAULT_NUMBERING_SETTINGS }
        if (bsRow?.numbering_settings) {
          try {
            const parsed = JSON.parse(bsRow.numbering_settings)
            if (parsed && typeof parsed === 'object') numbering = { ...numbering, ...parsed }
          } catch {}
        }
        const yearKey = numbering.includeYear ? year : 0

        db.prepare('INSERT INTO mode_sequences (mode, kind, year, current_value) VALUES (?, ?, ?, 0) ON CONFLICT(mode, kind, year) DO NOTHING').run(mode, input.kind, yearKey)
        const sequence = db.prepare('SELECT current_value FROM mode_sequences WHERE mode = ? AND kind = ? AND year = ?').get(mode, input.kind, yearKey) as { current_value: number }
        const next = sequence.current_value + 1
        db.prepare('UPDATE mode_sequences SET current_value = ? WHERE mode = ? AND kind = ? AND year = ?').run(next, mode, input.kind, yearKey)

        // Keep legacy sequences table updated for backup integrity checks
        db.prepare('INSERT INTO sequences (kind, year, current_value) VALUES (?, ?, 0) ON CONFLICT(kind, year) DO NOTHING').run(input.kind, year)
        db.prepare('UPDATE sequences SET current_value = ? WHERE kind = ? AND year = ?').run(next, input.kind, year)

        let prefix = ''
        if (input.kind === 'other') {
          prefix = mode === 'templated'
            ? (numbering.templatedLetterheadPrefix ?? 'T-LTR')
            : (numbering.standardLetterheadPrefix ?? 'LTR')
        } else if (input.kind === 'proforma') {
          prefix = mode === 'templated'
            ? (numbering.templatedProformaPrefix ?? 'T-PF')
            : (numbering.standardProformaPrefix ?? 'PF')
        } else {
          prefix = mode === 'templated'
            ? (numbering.templatedInvoicePrefix ?? 'T-INV')
            : (numbering.standardInvoicePrefix ?? 'INV')
        }

        const invoiceNumber = formatDocumentNumber(prefix, year, next, numbering)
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
      const rows = db.prepare('SELECT id, kind, name, file_name, mime_type, length(content) as size_bytes, updated_at, ocr_data, layout_plan, is_preset FROM document_templates WHERE deleted_at IS NULL ORDER BY updated_at DESC').all() as { id: string; kind: TemplateKind; name: string; file_name: string; mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'; size_bytes: number; updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset?: number }[]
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
      const row = db.prepare('SELECT id, kind, name, file_name, mime_type, content, length(content) as size_bytes, updated_at, ocr_data, layout_plan, is_preset FROM document_templates WHERE id = ? AND deleted_at IS NULL').get(id) as { id: string; kind: TemplateKind; name: string; file_name: string; mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'; content: Buffer; size_bytes: number; updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset?: number } | undefined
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

    getTemplateVersionContent(versionId: string): DocumentTemplateContent | null {
      const db = getDatabase()
      const row = db.prepare(`
        SELECT id, template_id, kind, name, file_name, mime_type, content, length(content) AS size_bytes,
          updated_at, ocr_data, layout_plan, is_preset
        FROM document_template_versions WHERE id = ?
      `).get(versionId) as {
        id: string; template_id: string; kind: TemplateKind; name: string; file_name: string
        mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'; content: Buffer; size_bytes: number
        updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset: number
      } | undefined
      if (!row) return null
      return {
        id: row.template_id,
        kind: row.kind,
        name: row.name,
        fileName: row.file_name,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        updatedAt: row.updated_at,
        isPreset: Boolean(row.is_preset),
        ocrData: row.ocr_data ? JSON.parse(row.ocr_data) as TemplateOcrResult : null,
        layoutPlan: row.layout_plan ? JSON.parse(row.layout_plan) as TemplateLayoutPlan : null,
        dataUrl: `data:${row.mime_type};base64,${row.content.toString('base64')}`,
      }
    },

    saveTemplateOcr(id: string, ocrData: TemplateOcrResult): void {
      const db = getDatabase()
      db.transaction(() => {
        const now = new Date().toISOString()
        const result = db.prepare('UPDATE document_templates SET ocr_data = ?, is_preset = 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(JSON.stringify(ocrData), now, id)
        if (!result.changes) throw new Error('This template is no longer available.')
        createTemplateVersionSnapshot(db, id, now)
      })()
    },

    saveTemplateLayout(id: string, layoutPlan: TemplateLayoutPlan): void {
      const db = getDatabase()
      db.transaction(() => {
        const now = new Date().toISOString()
        const result = db.prepare('UPDATE document_templates SET layout_plan = ?, is_preset = 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(JSON.stringify(layoutPlan), now, id)
        if (!result.changes) throw new Error('This template is no longer available.')
        createTemplateVersionSnapshot(db, id, now)
      })()
    },

    updateTemplateContent(id: string, mimeType: string, buffer: Buffer, fileName?: string): void {
      const db = getDatabase()
      const now = new Date().toISOString()
      db.transaction(() => {
        if (fileName) {
          db.prepare('UPDATE document_templates SET mime_type = ?, content = ?, file_name = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(mimeType, buffer, fileName, now, id)
        } else {
          db.prepare('UPDATE document_templates SET mime_type = ?, content = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(mimeType, buffer, now, id)
        }
        createTemplateVersionSnapshot(db, id, now)
      })()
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

      db.transaction(() => {
        db.prepare(`
          INSERT INTO document_templates (id, kind, name, file_name, mime_type, content, updated_at, ocr_data, layout_plan, is_preset, deleted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
          ON CONFLICT(id) DO UPDATE SET
            kind = excluded.kind,
            name = excluded.name,
            file_name = excluded.file_name,
            mime_type = excluded.mime_type,
            content = excluded.content,
            updated_at = excluded.updated_at,
            ocr_data = COALESCE(excluded.ocr_data, document_templates.ocr_data),
            layout_plan = COALESCE(excluded.layout_plan, document_templates.layout_plan),
            is_preset = excluded.is_preset,
            deleted_at = NULL
        `).run(id, input.kind, name, fileName, input.mimeType, input.buffer, now, ocrJson, layoutJson, isPreset)
        createTemplateVersionSnapshot(db, id, now)
      })()

      const persisted = db.prepare('SELECT kind, name, file_name, mime_type, length(content) AS size_bytes, updated_at, ocr_data, layout_plan, is_preset FROM document_templates WHERE id = ?').get(id) as {
        kind: TemplateKind; name: string; file_name: string; mime_type: 'application/pdf' | 'image/jpeg' | 'image/png'
        size_bytes: number; updated_at: string; ocr_data: string | null; layout_plan: string | null; is_preset: number
      }

      return {
        id,
        kind: persisted.kind,
        name: persisted.name,
        fileName: persisted.file_name,
        mimeType: persisted.mime_type,
        sizeBytes: persisted.size_bytes,
        updatedAt: persisted.updated_at,
        isPreset: Boolean(persisted.is_preset),
        ocrData: persisted.ocr_data ? JSON.parse(persisted.ocr_data) as TemplateOcrResult : null,
        layoutPlan: persisted.layout_plan ? JSON.parse(persisted.layout_plan) as TemplateLayoutPlan : null,
      }
    },

    deleteTemplate(id: string): void {
      const db = getDatabase()
      db.prepare('UPDATE document_templates SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(new Date().toISOString(), new Date().toISOString(), id)
    },

    close(): void {
      database?.close()
      database = undefined
    },
  }
}
