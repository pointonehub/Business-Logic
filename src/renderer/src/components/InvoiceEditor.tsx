import { useState, useEffect, useLayoutEffect, useRef, useCallback, type ChangeEvent } from 'react'
import {
  type DocumentDefaults,
  type DocumentKind,
  type DocumentStatus,
  type DocumentTemplate,
  type DocumentTemplateContent,
  type InvoiceDetails,
  type LineItem,
  type TaxBreakdownEntry,
  type SavedInvoice,
  type TableColumnMapping,
  type TemplateSlotMapping,
  inferTableColumnRole,
  formatTableColumnHeader,
  resolveTemplateIssueIdentity,
  templateHasDescriptionColumn,
} from '../../../shared/invoice'
import { amountInWords, calculateLineAmount, calculateLineTaxAmount, formatMoneyPlain, getLineTaxRateLabel, getCurrencyFractionDigits, MAX_AMOUNT, MAX_QUANTITY_MICROS } from '../../../shared/money'
import type { DocumentTypeEntry } from '../utils'
import { localDate } from '../utils'
import { POPULAR_CURRENCIES, WORLD_CURRENCIES } from '../../../shared/currencies'
import Sidebar, { type ActiveView } from './Sidebar'
import InvoicePreview, { getTableItemsSignature, type TableHeightMeasurement } from './InvoicePreview'
import VoidDialog from './VoidDialog'

type Totals = {
  subtotal: number
  discountAmount?: number
  discountedSubtotal?: number
  shippingAmount?: number
  tax: number
  total: number
  amountPaid?: number
  balanceDue?: number
  taxBreakdown?: TaxBreakdownEntry[]
}

const APP_FILLED_SLOT_ROLES = new Set([
  'invoice_number', 'issue_date', 'due_date', 'supply_date', 'valid_until_date',
  'company_name', 'company_address', 'company_email', 'company_phone', 'company_tax_id',
  'company_registration_number', 'customer_name', 'customer_address', 'customer_email',
  'customer_phone', 'customer_tax_id', 'customer_id', 'po_number', 'shipping_name',
  'shipping_address', 'shipping_phone', 'shipping_email', 'payment_terms',
  'payment_instructions', 'delivery_terms', 'payment_method', 'currency', 'notes',
  'amount_in_words',
])

// These roles always read live document state. A stale value left in
// customFields from an earlier mapping must never override them.
const AUTO_MANAGED_SLOT_ROLES = new Set([
  ...APP_FILLED_SLOT_ROLES,
  'subtotal', 'discount', 'shipping', 'tax', 'tax_rate', 'total',
  'amount_paid', 'balance_due',
])

function isAmountInWordsSlot(role: string, label: string): boolean {
  return role === 'amount_in_words' ||
    label.includes('amount in words') ||
    label.includes('in words') ||
    /^sum of\b/.test(label)
}

function isCurrencySlot(role: string, label: string): boolean {
  return role === 'currency' ||
    label === 'currency' ||
    label === 'curr' ||
    label.includes('currency code') ||
    label.includes('currency symbol')
}

function isPaymentMethodSlot(role: string, label: string): boolean {
  return role === 'payment_method' ||
    label.includes('payment method') ||
    label.includes('mode of payment') ||
    label.includes('payment mode')
}

const FINANCIAL_SLOT_ROLES = new Set([
  'subtotal', 'discount', 'shipping', 'tax', 'tax_rate', 'total',
  'amount_in_words', 'amount_paid', 'balance_due',
])

function isFinancialSlot(role: string, label: string): boolean {
  if (FINANCIAL_SLOT_ROLES.has(role) || isAmountInWordsSlot(role, label)) return true
  return (
    label.includes('subtotal') ||
    label.includes('sub total') ||
    label.includes('grand total') ||
    label.includes('gross total') ||
    label.includes('amount due') ||
    label.includes('amount payable') ||
    label.includes('balance due') ||
    label.includes('discount') ||
    label.includes('rebate') ||
    // Match amount-like shipping/freight labels only. A plain "Shipping
    // Address" is correspondence content, not a price, and must stay visible.
    label.includes('shipping amount') ||
    label.includes('shipping cost') ||
    label.includes('shipping fee') ||
    label.includes('shipping charge') ||
    label.includes('shipping total') ||
    label.includes('freight amount') ||
    label.includes('freight cost') ||
    label.includes('freight charge') ||
    label.includes('freight total') ||
    label.includes('sales tax') ||
    label.includes('tax amount') ||
    label.includes('vat amount')
  )
}

/**
 * Friendly labels for the document field form. Template slot labels are kept
 * untouched so the stationery mapping still matches the uploaded artwork.
 */
function getSlotDisplayLabel(slot: TemplateSlotMapping): string {
  const role = slot.role?.toLowerCase() || ''
  const label = slot.label?.trim() || ''
  const labelLower = label.toLowerCase()

  if (role === 'customer_address') return 'Customer address'
  if (role === 'shipping_phone') return 'Ship to phone'
  if (role === 'shipping_address') return 'Shipping address'
  if (role === 'shipping_name') return 'Ship to name'
  if (role === 'shipping_email') return 'Ship to email'

  const isShipTo = labelLower.includes('ship') || role.includes('ship')
  if (isShipTo) {
    if (labelLower === 'phone') return 'Ship to phone'
    if (labelLower === 'email' || labelLower === 'ship to email') return 'Ship to email'
    if (labelLower === 'address' || labelLower === 'shipping address') return 'Shipping address'
    if (labelLower === 'name' || labelLower === 'ship to name') return 'Ship to name'
  }

  // Older/custom mappings can have a generic "Address" label without a role.
  if (
    (role === '' || role === 'custom' || role === 'manual_value') &&
    /^(customer\s+|billing\s+|bill\s*to\s+)?address$/i.test(label)
  ) {
    return 'Customer address'
  }

  return slot.label
}

type Props = {
  // Document state
  documentKind: DocumentKind
  details: InvoiceDetails
  items: LineItem[]
  currentId: string | null
  documentStatus: DocumentStatus
  voidReason: string | null
  isDirty: boolean
  isSaving: boolean
  isIssuing: boolean
  isExportingPdf: boolean
  pdfExportSuccessId: string | null
  saveMessage: string
  storageError: string
  canExport: boolean
  amountValidationError: string | null
  canSave: boolean
  isLocked: boolean
  isPreviewExpanded: boolean
  isVoidDialogOpen: boolean
  voidReasonInput: string
  // Derived
  selectedType: DocumentTypeEntry
  totals: Totals
  currencyFormat: Intl.NumberFormat
  savedDocuments: SavedInvoice[]
  documentDefaults: DocumentDefaults
  // Navigation
  activeView: ActiveView
  // Template Preview Support
  templates: DocumentTemplate[]
  matchingTemplate: DocumentTemplate | null
  templateContent: DocumentTemplateContent | null
  templateLoading: boolean
  previewMode: 'generated' | 'template'
  onChangePreviewMode: (mode: 'generated' | 'template') => void
  onNavigateTemplates: () => void
  companyLogo?: string
  companyLogoScale?: number
  businessCompanyName?: string
  // Handlers
  updateDetails: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void
  updateItem: (id: string, field: keyof Omit<LineItem, 'id'>, value: string) => void
  setItems: React.Dispatch<React.SetStateAction<LineItem[]>>
  setIsDirty: (v: boolean) => void
  setIsPreviewExpanded: (v: boolean) => void
  setIsVoidDialogOpen: (v: boolean) => void
  setVoidReasonInput: (v: string) => void
  setDetails: React.Dispatch<React.SetStateAction<InvoiceDetails | null>>
  onSaveDraft: () => void
  onIssueInvoice: () => void
  onDeleteDraft: (doc: SavedInvoice) => void
  onVoidIssuedInvoice: () => void
  onExportPdf: (doc: SavedInvoice) => void
  onRevealPdf: (doc: SavedInvoice) => void
  onReturnToWorkspace: () => void
  onNavigateView: (view: ActiveView) => void
  onOpenSettings: () => void
  onOpenAppearance: () => void
}

export default function InvoiceEditor({
  documentKind,
  details,
  items,
  currentId,
  documentStatus,
  voidReason,
  isDirty,
  isSaving,
  isIssuing,
  isExportingPdf,
  pdfExportSuccessId,
  saveMessage,
  storageError,
  canExport,
  amountValidationError,
  canSave,
  isLocked,
  isPreviewExpanded,
  isVoidDialogOpen,
  voidReasonInput,
  selectedType,
  totals,
  currencyFormat,
  savedDocuments,
  documentDefaults,
  activeView,
  templates: _templates,
  matchingTemplate,
  templateContent,
  templateLoading,
  previewMode,
  onChangePreviewMode,
  onNavigateTemplates,
  companyLogo,
  companyLogoScale,
  businessCompanyName,
  updateDetails,
  updateItem,
  setItems,
  setIsDirty,
  setIsPreviewExpanded,
  setIsVoidDialogOpen,
  setVoidReasonInput,
  setDetails,
  onSaveDraft,
  onIssueInvoice,
  onDeleteDraft,
  onVoidIssuedInvoice,
  onExportPdf,
  onRevealPdf,
  onReturnToWorkspace,
  onNavigateView,
  onOpenSettings,
  onOpenAppearance,
}: Props) {
  const [isTableEnlarged, setIsTableEnlarged] = useState(false)
  const [screenTableMeasurement, setScreenTableMeasurement] = useState<TableHeightMeasurement | null>(null)
  const [printTableMeasurement, setPrintTableMeasurement] = useState<TableHeightMeasurement | null>(null)
  const tableMeasurement = previewMode === 'template' ? screenTableMeasurement : printTableMeasurement
  const [tableCapacityMessage, setTableCapacityMessage] = useState('')
  const [showAlignmentGuides, setShowAlignmentGuides] = useState(false)

  useEffect(() => {
    if (!isTableEnlarged) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsTableEnlarged(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isTableEnlarged])

  const isTemplatedMode =
    previewMode === 'template' &&
    Boolean(
      matchingTemplate?.layoutPlan &&
        (documentKind === 'other'
          ? (matchingTemplate.layoutPlan.slots?.length ?? 0) > 0
          : ((matchingTemplate.layoutPlan.slots?.length ?? 0) > 0 ||
            matchingTemplate.layoutPlan.tableLayout)),
    )

  const templateIssueIdentity = resolveTemplateIssueIdentity(
    details,
    matchingTemplate?.layoutPlan,
    businessCompanyName,
  )
  const requiresLineItemDescription =
    previewMode !== 'template' || templateHasDescriptionColumn(matchingTemplate?.layoutPlan)
  const templateColumns = matchingTemplate?.layoutPlan?.tableLayout?.columns || []

  const letterheadSlots = documentKind === 'other' ? matchingTemplate?.layoutPlan?.slots || [] : []
  const hasLetterheadIssueDateSlot = letterheadSlots.some((slot) => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''
    return role === 'issue_date' || /\bdate\b/.test(label)
  })
  const hasLetterheadSubjectSlot = letterheadSlots.some((slot) => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''
    return role === 'po_number' || /\b(subject|reference|ref)\b/.test(label)
  })
  const hasLetterheadBodySlot = letterheadSlots.some((slot) => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''
    return (
      ['notes', 'body', 'message', 'letter', 'content'].includes(role) ||
      /\b(body|message|letter|content|paragraph|notes)\b/.test(label)
    )
  })

  const renderLetterheadRecordFields = () => {
    if (documentKind !== 'other') return null
    const fields = []
    if (!templateIssueIdentity.hasCustomerNameSlot) {
      fields.push(
        <label className="field" key="letterhead-record-customer">
          Recipient / Addressee name (for records)
          <input
            name="customerName"
            value={details.customerName}
            onChange={updateDetails}
            placeholder="Enter recipient name"
          />
        </label>,
      )
    }
    if (!hasLetterheadIssueDateSlot) {
      fields.push(
        <label className="field" key="letterhead-record-date">
          Letter date (for records)
          <input
            name="issueDate"
            type="date"
            value={details.issueDate}
            onChange={updateDetails}
          />
        </label>,
      )
    }
    if (!hasLetterheadSubjectSlot) {
      fields.push(
        <label className="field" key="letterhead-record-subject">
          Subject / reference (for records)
          <input
            name="purchaseOrderNumber"
            value={details.purchaseOrderNumber}
            onChange={updateDetails}
            placeholder="e.g. Official Proposal"
          />
        </label>,
      )
    }
    if (!hasLetterheadBodySlot) {
      fields.push(
        <label className="field full-field" key="letterhead-record-body">
          Letter body (for records)
          <textarea
            name="notes"
            rows={6}
            value={details.notes}
            onChange={updateDetails}
            placeholder="Saved for search. Map a body field in Templates to print it."
            style={{ minHeight: '140px', resize: 'vertical' }}
          />
        </label>,
      )
    }
    if (!fields.length) return null
    return (
      <section className="form-card">
        <div className="form-section-heading">
          <span className="step-number">02</span>
          <div>
            <h2>Record details</h2>
            <p>Saved for search and history. These fields print only where the template has a mapped field.</p>
          </div>
        </div>
        <div className="templated-slots-grid">{fields}</div>
      </section>
    )
  }

  const renderLetterheadMappingEmptyState = () => (
    <section className="form-card">
      <div className="form-section-heading">
        <span className="step-number">01</span>
        <div>
          <h2>No fields mapped yet</h2>
          <p>Map text fields in Templates so they appear here and print on your letterhead.</p>
        </div>
      </div>
      <button type="button" className="secondary-button" onClick={onNavigateTemplates}>
        Go to Templates
      </button>
    </section>
  )
  const currencyDigits = (() => {
    try { return getCurrencyFractionDigits(details.currency) } catch { return 2 }
  })()
  const priceStep = 10 ** -currencyDigits
  const quantityMax = Number(MAX_QUANTITY_MICROS) / 1_000_000

  const getColsGridTemplate = (cols: TableColumnMapping[]) => {
    return (
      cols
        .map((c) => {
          const role = c.role || inferTableColumnRole(c.label, c.key)
          const minW = role === 'quantity' ? '46px' : role === 'description' ? '120px' : '65px'
          return `minmax(${minW}, ${Math.max(1, Math.round(c.widthPercent))}fr)`
        })
        .join(' ') + ' 28px'
    )
  }

  const getEnlargedColsGridTemplate = (cols: TableColumnMapping[]) => {
    return (
      cols
        .map((c) => {
          const role = c.role || inferTableColumnRole(c.label, c.key)
          const minW = role === 'quantity' ? '75px' : role === 'description' ? '240px' : '100px'
          return `minmax(${minW}, ${Math.max(1, Math.round(c.widthPercent))}fr)`
        })
        .join(' ') + ' 44px'
    )
  }

  const getEnlargedStandardGridTemplate = (showUnit: boolean, showDiscount: boolean): string => {
    if (showUnit && showDiscount) {
      return 'minmax(220px, 3fr) minmax(70px, 1fr) minmax(70px, 1fr) minmax(100px, 1.2fr) minmax(80px, 0.8fr) minmax(100px, 1.2fr) 44px'
    }
    if (showUnit) {
      return 'minmax(240px, 3fr) minmax(80px, 1fr) minmax(80px, 1fr) minmax(110px, 1.2fr) minmax(110px, 1.2fr) 44px'
    }
    if (showDiscount) {
      return 'minmax(260px, 3fr) minmax(90px, 1fr) minmax(130px, 1.2fr) minmax(80px, 0.8fr) minmax(130px, 1.2fr) 44px'
    }
    return 'minmax(280px, 3fr) minmax(90px, 1fr) minmax(130px, 1.2fr) minmax(130px, 1.2fr) 44px'
  }

  // Use the rendered geometry shown in the template preview as the capacity source.
  const activeTableMode: TableHeightMeasurement['mode'] | null =
    previewMode === 'template' && matchingTemplate?.layoutPlan?.tableLayout
      ? 'template'
      : previewMode === 'generated'
        ? 'standard'
        : null
  const hasActiveBoundedTable = documentKind !== 'other' && activeTableMode !== null
  const hasTableEntryContent = items.some(
    (item) =>
      item.description.trim() ||
      item.unitPrice.trim() ||
      Number(item.quantity) !== 1 ||
      Boolean(item.customColumns && Object.values(item.customColumns).some((value) => value.trim())),
  )

  const currentDocument = savedDocuments.find((entry) => entry.id === currentId)
  const hasCurrentPdf =
    Boolean(currentDocument?.pdfPath) &&
    (currentDocument?.status !== 'void' ||
      (currentDocument?.voidedAt ?? '') < (currentDocument?.updatedAt ?? ''))

  const commitTableItems = (nextItems: LineItem[]) => {
    setTableCapacityMessage('')
    setItems(nextItems)
    setIsDirty(true)
  }

  const updateTemplateItem = (
    id: string,
    field: keyof Omit<LineItem, 'id'>,
    value: string,
  ) => {
    if (!hasActiveBoundedTable) {
      updateItem(id, field, value)
      return
    }
    commitTableItems(items.map((item) => (item.id === id ? { ...item, [field]: value } : item)))
  }

  const updateTemplateCustomColumn = (id: string, key: string, columnId: string, value: string) => {
    commitTableItems(
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              customColumns: {
                ...(item.customColumns || {}),
                [key]: value,
                [columnId]: value,
              },
            }
          : item,
      ),
    )
  }

  // Unit and discount are stored as real line fields and mirrored into the
  // template's custom columns. Update both in one state change so the second
  // write cannot discard the first.
  const updateTemplateUnitOrDiscount = (
    id: string,
    field: 'unit' | 'discount',
    key: string,
    columnId: string,
    value: string,
  ) => {
    if (!hasActiveBoundedTable) {
      updateItem(id, field, value)
      return
    }
    commitTableItems(
      items.map((item) =>
        item.id === id
          ? {
              ...item,
              [field]: value,
              customColumns: {
                ...(item.customColumns || {}),
                [key]: value,
                [columnId]: value,
              },
            }
          : item,
      ),
    )
  }

  const updateLineTax = (id: string, patch: Pick<LineItem, 'taxTreatment' | 'taxRate'>) => {
    commitTableItems(items.map((item) => item.id === id ? { ...item, ...patch } : item))
  }

  const renderLineTaxControls = (item: LineItem) => (
    <div className="line-tax-controls" style={{ gridColumn: '1 / -1' }}>
      <label>
        Tax treatment
        <select
          aria-label={`Tax treatment for ${item.description || 'line item'}`}
          value={item.taxTreatment || 'invoice_rate'}
          onChange={(event) => {
            const taxTreatment = event.target.value as NonNullable<LineItem['taxTreatment']>
            updateLineTax(item.id, {
              taxTreatment,
              ...(taxTreatment === 'custom_rate' ? { taxRate: item.taxRate ?? details.taxRate ?? '0' } : {}),
            })
          }}
        >
          <option value="invoice_rate">Use invoice rate ({details.taxRate || '0'}%)</option>
          <option value="custom_rate">Custom rate</option>
          <option value="zero_rated">Zero-rated (0%)</option>
          <option value="exempt">Exempt</option>
        </select>
      </label>
      {item.taxTreatment === 'custom_rate' && (
        <label>
          Rate (%)
          <input
            aria-label={`Custom tax rate for ${item.description || 'line item'}`}
            type="number"
            min="0"
            max="100"
            step="0.0001"
            value={item.taxRate ?? ''}
            onChange={(event) => updateLineTax(item.id, { taxTreatment: 'custom_rate', taxRate: event.target.value })}
          />
        </label>
      )}
    </div>
  )

  const handleScreenTableMeasurement = useCallback(
    (measurement: TableHeightMeasurement | null) => {
      if (previewMode === 'template') setScreenTableMeasurement(measurement)
    },
    [previewMode],
  )

  const tableCapacityInfo = (() => {
    if (!hasActiveBoundedTable) {
      return { isAtCapacity: false, isMeasurementReady: true, currentRows: items.length, remainder: Infinity }
    }
    if (
      !tableMeasurement ||
      tableMeasurement.mode !== activeTableMode ||
      tableMeasurement.itemsSignature !== getTableItemsSignature(items) ||
      tableMeasurement.rowHeights.length !== items.length
    ) {
      return { isAtCapacity: true, isMeasurementReady: false, currentRows: items.length, remainder: 0 }
    }

    const totalRowsHeight = tableMeasurement.rowHeights.reduce((sum, height) => sum + height, 0)
    const remainder = tableMeasurement.tableBodyHeight - totalRowsHeight

    return {
      isAtCapacity: remainder < 37,
      isMeasurementReady: true,
      currentRows: items.length,
      remainder,
    }
  })()

  useLayoutEffect(() => {
    if (!hasActiveBoundedTable || !hasTableEntryContent) {
      setTableCapacityMessage('')
      return
    }
    if (
      !tableMeasurement ||
      tableMeasurement.mode !== activeTableMode ||
      tableMeasurement.itemsSignature !== getTableItemsSignature(items) ||
      tableMeasurement.rowHeights.length !== items.length
    ) {
      return
    }

    const totalRowsHeight = tableMeasurement.rowHeights.reduce((sum, height) => sum + height, 0)
    const fits = totalRowsHeight <= tableMeasurement.tableBodyHeight + 0.25
    setTableCapacityMessage(
      fits
        ? ''
        : 'These entries exceed the A4 table area. The printed table may be clipped — shorten an entry or remove a row if needed.',
    )
  }, [activeTableMode, hasActiveBoundedTable, hasTableEntryContent, items, tableMeasurement])

  const getSlotValue = (slot: TemplateSlotMapping): string => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''
    const isShipTo = label.includes('ship') || role.includes('ship')
    const isAutoManaged =
      AUTO_MANAGED_SLOT_ROLES.has(role) ||
      isAmountInWordsSlot(role, label) ||
      isCurrencySlot(role, label) ||
      isPaymentMethodSlot(role, label)

    // 1. Direct 1:1 individual slot value stored strictly by unique slot.id.
    // App-managed roles are excluded so their values always stay current.
    if (details.customFields?.[slot.id] !== undefined && !isAutoManaged) {
      return details.customFields[slot.id]
    }

    if (role === 'manual_value') {
      return details.customFields?.[slot.label] ?? ''
    }

    const canInferFromLabel =
      !APP_FILLED_SLOT_ROLES.has(role) &&
      !['manual_value', 'subtotal', 'tax', 'tax_rate', 'total'].includes(role)

    if (role === 'subtotal') return currencyFormat.format(totals.subtotal)
    if (role === 'discount') return totals.discountAmount ? `-${currencyFormat.format(totals.discountAmount ?? 0)}` : ''
    if (role === 'shipping') return totals.shippingAmount ? currencyFormat.format(totals.shippingAmount ?? 0) : ''
    if (role === 'tax') return currencyFormat.format(totals.tax)
    if (role === 'tax_rate') return `${details.taxRate || '0'}%`
    if (role === 'total') return currencyFormat.format(totals.total)
    if (role === 'amount_paid' || role === 'deposit') return totals.amountPaid ? currencyFormat.format(totals.amountPaid ?? 0) : ''
    if (role === 'balance_due' || role === 'balance') return totals.balanceDue !== undefined ? currencyFormat.format(totals.balanceDue) : currencyFormat.format(totals.total)
    if (
      canInferFromLabel &&
      (
        label.includes('tax rate') ||
        label.includes('vat rate') ||
        label.includes('tax (%)') ||
        label.includes('vat (%)')
      )
    ) {
      return `${details.taxRate || '0'}%`
    }

    // Ship-to fields fallback to shipping details, preventing bleed from customer fields
    if (isShipTo) {
      if (role === 'shipping_name' || role === 'customer_name' || label.includes('name')) {
        return details.shippingName || ''
      }
      if (role === 'shipping_address' || role === 'customer_address' || label.includes('address')) {
        return details.shippingAddress || ''
      }
      if (role === 'shipping_phone' || role === 'customer_phone' || label.includes('phone')) {
        return details.shippingPhone || ''
      }
      if (role === 'shipping_email' || role === 'customer_email' || label.includes('email')) {
        return details.shippingEmail || ''
      }
    }

    if (isCurrencySlot(role, label)) {
      return details.currency || ''
    }
    if (isAmountInWordsSlot(role, label)) {
      return amountInWords(totals.total, details.currency)
    }
    if (isPaymentMethodSlot(role, label)) {
      return details.paymentMethod || ''
    }

    const appFilledValues: Record<string, string> = {
      invoice_number: details.invoiceNumber || 'Assigned when issued',
      issue_date: details.issueDate,
      due_date: details.dueDate,
      supply_date: details.supplyDate,
      valid_until_date: details.validUntilDate,
      company_name: details.companyName,
      company_address: details.companyAddress,
      company_email: details.companyEmail,
      company_phone: details.companyPhone,
      company_tax_id: details.companyTaxId,
      company_registration_number: details.companyRegistrationNumber,
      customer_name: details.customerName,
      customer_id: details.customerId || '',
      customer_address: details.customerAddress,
      customer_email: details.customerEmail,
      customer_phone: details.customerPhone,
      customer_tax_id: details.customerTaxId,
      po_number: details.purchaseOrderNumber,
      shipping_name: details.shippingName || '',
      shipping_address: details.shippingAddress,
      shipping_phone: details.shippingPhone || '',
      shipping_email: details.shippingEmail || '',
      payment_terms: details.paymentTerms,
      payment_instructions: details.paymentInstructions,
      delivery_terms: details.deliveryTerms,
      payment_method: details.paymentMethod || '',
      currency: details.currency,
      amount_in_words: amountInWords(totals.total, details.currency),
      notes: details.notes,
    }
    if (appFilledValues[role] !== undefined) {
      return appFilledValues[role]
    }

    // 2. System auto-calculated fields
    if (role === 'invoice_number' || label.includes('invoice #') || label.includes('invoice no')) {
      return details.invoiceNumber || 'Assigned when issued'
    }
    if (
      role === 'subtotal' ||
      label.includes('subtotal') ||
      label.includes('sub total') ||
      label.includes('excluding vat') ||
      label.includes('net total')
    ) {
      return currencyFormat.format(totals.subtotal)
    }
    if (role === 'discount' || label.includes('discount') || label.includes('rebate')) {
      return totals.discountAmount ? `-${currencyFormat.format(totals.discountAmount ?? 0)}` : ''
    }
    if (role === 'shipping' || label.includes('shipping') || label.includes('freight') || label.includes('delivery fee')) {
      return totals.shippingAmount ? currencyFormat.format(totals.shippingAmount ?? 0) : ''
    }
    if (role === 'amount_paid' || role === 'deposit' || label.includes('amount paid') || label.includes('deposit paid') || label.includes('payment received')) {
      return totals.amountPaid ? currencyFormat.format(totals.amountPaid ?? 0) : ''
    }
    if (role === 'balance_due' || label.includes('balance due') || label.includes('remaining balance')) {
      return totals.balanceDue !== undefined ? currencyFormat.format(totals.balanceDue) : currencyFormat.format(totals.total)
    }
    const isTaxIdentifier =
      label.includes('id') ||
      label.includes('no') ||
      label.includes('num') ||
      label.includes('reg') ||
      label.includes('tin') ||
      role.includes('id') ||
      role.includes('num') ||
      role.includes('tin')

    if (
      !isTaxIdentifier &&
      (role === 'tax' ||
        label.includes('sales tax') ||
        label.includes('total vat') ||
        label.includes('tax amount') ||
        label.includes('vat amount') ||
        label.includes('total tax') ||
        label === 'tax' ||
        label === 'vat')
    ) {
      return currencyFormat.format(totals.tax)
    }
    if (
      role === 'total' ||
      label.includes('total due') ||
      label.includes('grand total') ||
      label.includes('gross total') ||
      label.includes('balance due') ||
      label.includes('amount payable') ||
      label.includes('amount due') ||
      (label.includes('total') && !label.includes('sub') && !label.includes('item'))
    ) {
      return currencyFormat.format(totals.total)
    }

    // 3. Sensible defaults on first open if not explicitly modified
    if (
      !isShipTo &&
      (role === 'issue_date' || (label.includes('date') && !label.includes('due') && !label.includes('valid')))
    ) {
      return details.issueDate || ''
    }
    if (!isShipTo && (role === 'due_date' || label.includes('due date'))) {
      return details.dueDate || ''
    }

    // 4. Fallback for legacy documents
    return details.customFields?.[slot.label] ?? ''
  }

  const updateSlotValue = (slot: TemplateSlotMapping, value: string) => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''
    const isShipTo = label.includes('ship') || role.includes('ship')
    const isAutoManaged =
      AUTO_MANAGED_SLOT_ROLES.has(role) ||
      isAmountInWordsSlot(role, label) ||
      isCurrencySlot(role, label) ||
      isPaymentMethodSlot(role, label)

    setDetails((curr) => {
      if (!curr) return curr
      const next = { ...curr }

      // Manual/custom slots store their value against this slot's unique ID.
      // App-managed slots read from primary document state instead.
      if (!isAutoManaged) {
        next.customFields = {
          ...(curr.customFields || {}),
          [slot.id]: value,
        }
      }

      // Sync primary customer / bill-to name to details.customerName for DB listing / history
      if (isShipTo) {
        if (role === 'shipping_name' || role === 'customer_name' || label.includes('name')) {
          next.shippingName = value
        } else if (role === 'shipping_address' || role === 'customer_address' || label.includes('address')) {
          next.shippingAddress = value
        } else if (role === 'shipping_phone' || role === 'customer_phone' || label.includes('phone')) {
          next.shippingPhone = value
        } else if (role === 'shipping_email' || role === 'customer_email' || label.includes('email')) {
          next.shippingEmail = value
        }
      } else {
        if (
          role === 'customer_name' ||
          label.includes('customer name') ||
          label.includes('client name') ||
          label.includes('bill to')
        ) {
          next.customerName = value
        } else if (role === 'customer_email' || label.includes('customer email')) {
          next.customerEmail = value
        } else if (
          role === 'customer_address' ||
          label.includes('customer address') ||
          label === 'address'
        ) {
          next.customerAddress = value
        } else if (role === 'customer_phone' || label.includes('customer phone')) {
          next.customerPhone = value
        } else if (role === 'customer_tax_id') {
          next.customerTaxId = value
        } else if (role === 'customer_id' || label.includes('customer id') || label.includes('client id')) {
          next.customerId = value
        } else if (role === 'company_name' || label.includes('company name')) {
          next.companyName = value
        } else if (role === 'company_email') {
          next.companyEmail = value
        } else if (role === 'company_phone') {
          next.companyPhone = value
        } else if (role === 'company_address') {
          next.companyAddress = value
        } else if (role === 'company_tax_id') {
          next.companyTaxId = value
        } else if (role === 'company_registration_number') {
          next.companyRegistrationNumber = value
        } else if (role === 'po_number') {
          next.purchaseOrderNumber = value
        } else if (role === 'issue_date' || (label.includes('date') && !label.includes('due') && !label.includes('valid'))) {
          next.issueDate = value
        } else if (role === 'due_date' || label.includes('due date')) {
          next.dueDate = value
        } else if (role === 'supply_date') {
          next.supplyDate = value
        } else if (role === 'valid_until_date') {
          next.validUntilDate = value
        } else if (role === 'payment_terms') {
          next.paymentTerms = value
        } else if (role === 'payment_instructions') {
          next.paymentInstructions = value
        } else if (role === 'delivery_terms') {
          next.deliveryTerms = value
        } else if (isPaymentMethodSlot(role, label)) {
          next.paymentMethod = value
        } else if (isCurrencySlot(role, label)) {
          next.currency = value.trim().toUpperCase()
        } else if (role === 'notes' || label.includes('notes') || label.includes('terms')) {
          next.notes = value
        }
      }

      return next
    })
    setIsDirty(true)
  }

  return (
    <div className="app-shell">
      <Sidebar
        isEditorMode={false}
        activeView={activeView}
        onNavigateInvoices={() => onNavigateView('invoices')}
        onNavigateLetterhead={() => onNavigateView('letterhead')}
        onNavigateTemplates={() => onNavigateView('templates')}
        onNavigateSearch={() => onNavigateView('search')}
        onNavigateHistory={() => onNavigateView('history')}
        onOpenSettings={onOpenSettings}
        onOpenAppearance={onOpenAppearance}
      />

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs">
            <button className="back-link" onClick={onReturnToWorkspace}>
              Workspace
            </button>
            <span>/</span> New {selectedType.label}
          </div>
          <div className="topbar-right">
            <span className="local-badge">
              <i />
              {documentStatus === 'draft'
                ? currentId
                  ? 'Draft · saved locally'
                  : 'Draft · not saved'
                : `${documentStatus} · ${details.invoiceNumber}`}
            </span>
          </div>
        </header>

        <section className="editor-page">
          <div className="editor-heading">
            <div>
              <p className="eyebrow">
                {documentStatus === 'draft'
                  ? currentId
                    ? 'SAVED DRAFT'
                    : 'NEW DOCUMENT'
                  : documentStatus.toUpperCase()}{' '}
                · {selectedType.tag}
              </p>
              <h1>
                {documentStatus === 'draft'
                  ? `${currentId ? 'Edit' : 'Create'} ${selectedType.label.toLowerCase()}`
                  : `${documentStatus === 'void' ? 'Voided' : 'Issued'} ${selectedType.label.toLowerCase()}`}
              </h1>
              <p className="intro">{documentKind === 'other' ? 'Add your document details below. Review the live letterhead preview on the right.' : 'Add the details below. Totals update automatically as you edit.'}</p>
            </div>
            <button className="secondary-button" onClick={onReturnToWorkspace}>
              ← Back to workspace
            </button>
          </div>

          <div className="editor-grid">
            <fieldset className="invoice-form" disabled={isLocked}>
              {/* Creation Mode Switcher */}
              {matchingTemplate && (
                <div
                  className="creation-mode-banner"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    background: previewMode === 'template' ? '#eef2ff' : '#f8fafc',
                    borderRadius: '8px',
                    border: `1.5px solid ${previewMode === 'template' ? '#818cf8' : '#e2e8f0'}`,
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '15px' }}>{previewMode === 'template' ? '▧' : '▦'}</span>
                    <div>
                      <strong style={{ fontSize: '12.5px', color: '#1e293b', display: 'block' }}>
                        {previewMode === 'template'
                          ? `Templated Mode · ${matchingTemplate.name}`
                          : 'Standard Mode'}
                      </strong>
                      <small style={{ fontSize: '11px', color: '#64748b' }}>
                        {currentId
                          ? documentStatus === 'draft'
                            ? 'This saved draft is locked to this mode. Delete it to start in the other mode.'
                            : 'This issued document is locked to this mode.'
                          : previewMode === 'template'
                            ? (documentKind === 'other' ? 'Stationery fields and inputs are mapped directly to your layout.' : 'Templated fields and items are independent. Only this mode is saved or issued.')
                            : (documentKind === 'other' ? 'Standard formatted letterhead correspondence mode.' : 'Standard fields and items are independent. Only this mode is saved or issued.')}
                      </small>
                    </div>
                  </div>
                  <div className="preview-mode-toggle">
                    <button
                      type="button"
                      className={previewMode === 'generated' ? 'active' : ''}
                      disabled={Boolean(currentId)}
                      onClick={() => onChangePreviewMode('generated')}
                      title={currentId ? 'Mode is locked after saving this draft' : 'Switch to standard generated mode'}
                    >
                      ▦ Standard
                    </button>
                    <button
                      type="button"
                      className={previewMode === 'template' ? 'active' : ''}
                      disabled={Boolean(currentId)}
                      onClick={() => onChangePreviewMode('template')}
                      title={currentId ? 'Mode is locked after saving this draft' : 'Switch to custom business template mode'}
                    >
                      ▧ Templated
                    </button>
                  </div>
                </div>
              )}

              {previewMode === 'template' && (
                <>
                  {!templateIssueIdentity.hasCompanyNameSlot && (
                    <div className="template-mapping-note">
                      {templateIssueIdentity.missingCompanyName
                        ? 'No business name slot is mapped. Set your business name in Settings before issuing.'
                        : 'No business name slot is mapped. The business name from Settings will be used.'}
                    </div>
                  )}
                  {documentKind !== 'other' && templateIssueIdentity.customerNameRecordOnly && (
                    <div className="template-mapping-note">
                      Customer name is not printed on this template. Enter it below for records; it is
                      still required before issuing.
                    </div>
                  )}
                </>
              )}

              {isTemplatedMode ? (
                <>
                  {/* Templated Document Form: Inputs matching user's mapped slots */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">01</span>
                      <div>
                        <h2>{matchingTemplate!.name} Fields</h2>
                        <p>Fill in the values mapped to your document stationery.</p>
                      </div>
                    </div>

                    <div className="templated-slots-grid">
                      {documentKind !== 'other' && templateIssueIdentity.customerNameRecordOnly && (
                        <label className="field" key="__record-customer-name">
                          Customer name (for records)
                          <input
                            name="customerName"
                            value={details.customerName}
                            onChange={updateDetails}
                            placeholder="Enter customer name"
                          />
                        </label>
                      )}
                      {matchingTemplate!.layoutPlan!.slots.map((slot) => {
                        const role = slot.role?.toLowerCase() || ''
                        const label = slot.label?.toLowerCase() || ''
                        const displayLabel = getSlotDisplayLabel(slot)
                        const isReferenceSlot =
                          role === 'invoice_number' ||
                          label.includes('invoice #') ||
                          label.includes('invoice no') ||
                          label.includes('doc #')

                        // Letterhead slots containing an internal reference or
                        // financial figure are never printed, so hide them here.
                        if (
                          documentKind === 'other' &&
                          (isReferenceSlot || isFinancialSlot(role, label))
                        ) {
                          return null
                        }

                        if (role === 'checkbox') {
                          return (
                            <label
                              className="settings-checkbox full-field"
                              key={slot.id}
                              style={{ gridColumn: '1 / -1' }}
                            >
                              <input
                                type="checkbox"
                                checked={details.customFields?.[slot.id] === 'true'}
                                onChange={(e) => {
                                  const checked = e.target.checked
                                  setDetails((curr) =>
                                    curr
                                      ? {
                                          ...curr,
                                          customFields: {
                                            ...(curr.customFields || {}),
                                            [slot.id]: checked ? 'true' : 'false',
                                          },
                                        }
                                      : curr,
                                  )
                                  setIsDirty(true)
                                }}
                              />
                              <span>
                                <strong>{displayLabel}</strong>
                              </span>
                            </label>
                          )
                        }

                        const canInferFromLabel =
                          !APP_FILLED_SLOT_ROLES.has(role) &&
                          !['manual_value', 'subtotal', 'tax', 'tax_rate', 'total', 'discount', 'shipping', 'amount_paid', 'balance_due'].includes(role)
                        const isTaxRateRole =
                          role === 'tax_rate' ||
                          (canInferFromLabel &&
                            (label.includes('tax rate') ||
                              label.includes('vat rate') ||
                              label.includes('tax (%)') ||
                              label.includes('vat (%)')))

                        const isDiscountRole =
                          role === 'discount' ||
                          (canInferFromLabel && (label.includes('discount') || label.includes('rebate')))

                        const isShippingRole =
                          role === 'shipping' ||
                          (canInferFromLabel && (label.includes('shipping') || label.includes('freight') || label.includes('delivery fee')))

                        const isPaidRole =
                          role === 'amount_paid' ||
                          (canInferFromLabel && (label.includes('amount paid') || label.includes('deposit paid') || label.includes('payment received')))

                        const isBalanceRole =
                          role === 'balance_due' ||
                          (canInferFromLabel && (label.includes('balance due') || label.includes('remaining balance')))

                        const isTotalRole =
                          role === 'total' ||
                          (canInferFromLabel &&
                            !isBalanceRole &&
                            (label.includes('total due') ||
                              label.includes('grand total') ||
                              label.includes('gross total') ||
                              label.includes('amount payable') ||
                              label.includes('amount due') ||
                              (label.includes('total') && !label.includes('sub') && !label.includes('item'))))

                        const isSubtotalRole =
                          role === 'subtotal' ||
                          (canInferFromLabel &&
                            (label.includes('subtotal') ||
                              label.includes('sub total') ||
                              label.includes('excluding vat') ||
                              label.includes('net total')))

                        const isTaxIdentifier =
                          label.includes('id') ||
                          label.includes('no') ||
                          label.includes('num') ||
                          label.includes('reg') ||
                          label.includes('tin') ||
                          role.includes('id') ||
                          role.includes('num') ||
                          role.includes('tin')

                        const isTaxRole =
                          !isTaxIdentifier &&
                          !isTaxRateRole &&
                          (role === 'tax' ||
                            (canInferFromLabel &&
                              (label.includes('sales tax') ||
                                label.includes('total vat') ||
                                label.includes('tax amount') ||
                                label.includes('vat amount') ||
                                label.includes('total tax') ||
                                label === 'tax' ||
                                label === 'vat')))

                        const isAmountInWordsRole = isAmountInWordsSlot(role, label)
                        const isCurrencyRole = isCurrencySlot(role, label)

                        if (isAmountInWordsRole || isCurrencyRole) {
                          return (
                            <label className="field" key={slot.id}>
                              {displayLabel} (Auto-filled)
                              <input
                                readOnly
                                value={getSlotValue(slot)}
                                style={{ background: '#f8fafc', color: '#334155', fontWeight: 600 }}
                              />
                            </label>
                          )
                        }

                        if (isTotalRole || isSubtotalRole || isTaxRole || isTaxRateRole || isDiscountRole || isShippingRole || isPaidRole || isBalanceRole) {
                          return (
                            <label className="field" key={slot.id}>
                              {displayLabel} (Auto-calculated)
                              <input
                                readOnly
                                value={
                                  isSubtotalRole
                                    ? currencyFormat.format(totals.subtotal)
                                    : isDiscountRole
                                      ? (totals.discountAmount ? `-${currencyFormat.format(totals.discountAmount ?? 0)}` : '')
                                    : isShippingRole
                                      ? (totals.shippingAmount ? currencyFormat.format(totals.shippingAmount ?? 0) : '')
                                    : isPaidRole
                                      ? (totals.amountPaid ? currencyFormat.format(totals.amountPaid ?? 0) : '')
                                    : isBalanceRole
                                      ? currencyFormat.format(totals.balanceDue ?? totals.total)
                                    : isTaxRateRole
                                      ? `${details.taxRate || '0'}%`
                                    : isTaxRole
                                      ? currencyFormat.format(totals.tax)
                                      : currencyFormat.format(totals.total)
                                }
                                style={{ background: '#f8fafc', color: '#334155', fontWeight: 700 }}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'invoice_number' ||
                          (canInferFromLabel &&
                            (label.includes('invoice #') || label.includes('invoice no')))
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {displayLabel}
                              <input
                                readOnly
                                value={details.invoiceNumber || 'Assigned when issued'}
                                placeholder="Assigned when issued"
                                style={{ background: '#f8fafc', color: '#475569' }}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'issue_date' ||
                          role === 'due_date' ||
                          role === 'supply_date' ||
                          role === 'valid_until_date' ||
                          (canInferFromLabel && label.includes('date'))
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {displayLabel}
                              <input
                                type="date"
                                value={getSlotValue(slot)}
                                onChange={(e) => updateSlotValue(slot, e.target.value)}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'notes' ||
                          role === 'body' ||
                          role === 'message' ||
                          role === 'letter' ||
                          role === 'content' ||
                          role === 'payment_terms' ||
                          role === 'payment_instructions' ||
                          role === 'delivery_terms' ||
                          label.includes('notes') ||
                          label.includes('body') ||
                          label.includes('message') ||
                          label.includes('letter') ||
                          label.includes('content') ||
                          label.includes('paragraph') ||
                          label.includes('terms') ||
                          label.includes('instructions')
                        ) {
                          const isLargeBody = label.includes('body') || label.includes('message') || label.includes('letter') || label.includes('content') || role === 'body'
                          return (
                            <label
                              className="field full-field"
                              key={slot.id}
                              style={{ gridColumn: '1 / -1' }}
                            >
                              <span>{displayLabel}</span>
                              <textarea
                                rows={isLargeBody ? 7 : 3}
                                value={getSlotValue(slot)}
                                onChange={(e) => updateSlotValue(slot, e.target.value)}
                                placeholder={`Enter ${displayLabel}`}
                                style={{
                                  minHeight: isLargeBody ? '140px' : '75px',
                                  resize: 'vertical',
                                  lineHeight: 1.5,
                                  padding: '8px 10px',
                                  boxSizing: 'border-box'
                                }}
                              />
                            </label>
                          )
                        }

                        return (
                          <label className="field" key={slot.id}>
                            {displayLabel}
                            <input
                              type="text"
                              value={getSlotValue(slot)}
                              onChange={(e) => updateSlotValue(slot, e.target.value)}
                              placeholder={`Enter ${displayLabel}`}
                            />
                          </label>
                        )
                      })}
                    </div>
                  </section>

                  {documentKind === 'other' && renderLetterheadRecordFields()}

{documentKind !== 'other' ? (
                  <section className="form-card">
                    <div className="form-section-heading" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className="step-number">02</span>
                        <div>
                          <h2>Line Items Table</h2>
                          <p>Amounts update your totals and live document layout automatically.</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="enlarge-table-trigger-btn"
                        onClick={() => setIsTableEnlarged(true)}
                        title="Enlarge table to view and input all fields with ease"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="15 3 21 3 21 9" />
                          <polyline points="9 21 3 21 3 15" />
                          <line x1="21" y1="3" x2="14" y2="10" />
                          <line x1="3" y1="21" x2="10" y2="14" />
                        </svg>
                        <span>Enlarge Table</span>
                      </button>
                    </div>

                    <div
                      className="table-enlarge-hint"
                      onClick={() => setIsTableEnlarged(true)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setIsTableEnlarged(true)
                        }
                      }}
                      title="Click to enlarge table for easy input"
                    >
                      <span><span className="hint-icon">⛶</span> Click table or here to enlarge for easy full-width input</span>
                      <span className="hint-arrow">↗ Full View</span>
                    </div>

                    {templateColumns.length > 0 ? (
                      <div
                        className="templated-table-scroll-container"
                        style={{
                          gridColumn: '1 / -1',
                          width: '100%',
                          overflowX: 'auto',
                          paddingBottom: '8px',
                        }}
                      >
                        <div
                          className="templated-table-inner"
                          style={{
                            width: '100%',
                            minWidth: '100%',
                          }}
                        >
                          <div
                            className="templated-items-header"
                            onClick={() => setIsTableEnlarged(true)}
                            title="Click header to enlarge table view"
                            style={{
                              display: 'grid',
                              gridTemplateColumns: getColsGridTemplate(templateColumns),
                              gap: '8px',
                              padding: '6px 4px',
                              borderBottom: '1.5px solid #e2e8f0',
                              fontWeight: 700,
                              fontSize: '11px',
                              color: '#475569',
                              textTransform: 'uppercase',
                              cursor: 'pointer',
                            }}
                          >
                            {templateColumns.map((col) => {
                              const role = col.role || inferTableColumnRole(col.label, col.key)
                              const headerLabel = formatTableColumnHeader(
                                col.label,
                                role,
                                details.currency,
                                details.showCurrencySymbol !== false,
                              )
                              return (
                                <span
                                  key={col.id}
                                  style={{
                                    textAlign: 'center',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={headerLabel}
                                >
                                  {headerLabel}
                                </span>
                              )
                            })}
                            <span style={{ width: '28px' }} />
                          </div>

                        <div className="line-item-list" style={{ marginTop: '8px' }}>
                          {items.map((item) => (
                            <div
                              className="templated-item-row"
                              key={item.id}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: getColsGridTemplate(templateColumns),
                                gap: '8px',
                                padding: '4px 0',
                                alignItems: 'center',
                              }}
                            >
                              {templateColumns.map((col) => {
                                const role = col.role || inferTableColumnRole(col.label, col.key)

                                if (role === 'total') {
                                  const lineTotal = formatMoneyPlain(calculateLineAmount(item, details.currency), details.currency)
                                  return (
                                    <input
                                      key={col.id}
                                      readOnly
                                      value={lineTotal}
                                      style={{
                                        background: '#f8fafc',
                                        fontWeight: 600,
                                        textAlign: 'right',
                                        color: '#1e293b',
                                      }}
                                    />
                                  )
                                }
                                if (role === 'tax_amount' || role === 'tax_rate') {
                                  const value = role === 'tax_amount'
                                    ? formatMoneyPlain(calculateLineTaxAmount(item, details.taxRate, details.currency), details.currency)
                                    : getLineTaxRateLabel(item, details.taxRate)
                                  return <input key={col.id} readOnly value={value} title="Calculated from this line's tax treatment" />
                                }
                                if (role === 'quantity') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0.000001"
                                      max={quantityMax}
                                      step="0.000001"
                                      value={item.quantity}
                                      onChange={(e) => updateTemplateItem(item.id, 'quantity', e.target.value)}
                                    />
                                  )
                                }
                                if (role === 'unit') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="text"
                                      value={item.unit ?? item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''}
                                      onChange={(e) =>
                                        updateTemplateUnitOrDiscount(item.id, 'unit', col.key, col.id, e.target.value)
                                      }
                                      placeholder={col.label || 'pcs, kg...'}
                                      maxLength={40}
                                      style={{ textAlign: 'center' }}
                                    />
                                  )
                                }
                                if (role === 'discount') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="text"
                                      value={item.discount ?? item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''}
                                      onChange={(e) =>
                                        updateTemplateUnitOrDiscount(item.id, 'discount', col.key, col.id, e.target.value)
                                      }
                                      placeholder={col.label || '%'}
                                      maxLength={20}
                                      style={{ textAlign: 'center' }}
                                    />
                                  )
                                }
                                if (role === 'unit_price') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0"
                                      max={MAX_AMOUNT}
                                      step={priceStep}
                                      value={item.unitPrice}
                                      onChange={(e) => updateTemplateItem(item.id, 'unitPrice', e.target.value)}
                                      placeholder="0.00"
                                    />
                                  )
                                }
                                if (role === 'description') {
                                  return (
                                    <textarea
                                      key={col.id}
                                      rows={1}
                                      value={item.description}
                                      onChange={(e) => updateTemplateItem(item.id, 'description', e.target.value)}
                                      placeholder={col.label}
                                      style={{
                                        minHeight: '37px',
                                        resize: 'vertical',
                                        lineHeight: 1.35,
                                        padding: '7px 8px',
                                        boxSizing: 'border-box',
                                      }}
                                    />
                                  )
                                }
                                return (
                                  <input
                                    key={col.id}
                                    type="text"
                                    value={
                                      item.customColumns?.[col.key] ||
                                      item.customColumns?.[col.id] ||
                                      ''
                                    }
                                    onChange={(e) =>
                                      updateTemplateCustomColumn(item.id, col.key, col.id, e.target.value)
                                    }
                                    placeholder={col.label}
                                  />
                                )
                              })}
                              <button
                                className="remove-item"
                                type="button"
                                disabled={items.length === 1}
                                onClick={() => {
                                  commitTableItems(items.filter((it) => it.id !== item.id))
                                  setIsDirty(true)
                                }}
                                style={{ width: '28px', height: '28px', justifySelf: 'center' }}
                                title="Remove row"
                              >
                                ×
                              </button>
                              {renderLineTaxControls(item)}
                            </div>
                          ))}
                        </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          className={`items-label-row ${details.showUnitColumn ? 'has-unit-col' : ''}`}
                          onClick={() => setIsTableEnlarged(true)}
                          style={{
                            cursor: 'pointer',
                            gridTemplateColumns: details.showUnitColumn
                              ? 'minmax(120px, 1fr) 54px 54px 88px 24px'
                              : 'minmax(120px, 1fr) 54px 88px 24px',
                          }}
                          title="Click header to enlarge table view"
                        >
                          <span style={{ textAlign: 'center' }}>Description</span>
                          <span style={{ textAlign: 'center' }}>Qty</span>
                          {details.showUnitColumn && <span style={{ textAlign: 'center' }}>Unit</span>}
                          <span style={{ textAlign: 'center' }}>Unit price</span>
                          <span />
                        </div>
                        <div className="line-item-list">
                          {items.map((item) => (
                            <div
                              className={`line-item-input ${details.showUnitColumn ? 'has-unit-col' : ''}`}
                              key={item.id}
                              style={{
                                gridTemplateColumns: details.showUnitColumn
                                  ? 'minmax(120px, 1fr) 54px 54px 88px 24px'
                                  : 'minmax(120px, 1fr) 54px 88px 24px',
                              }}
                            >
                              <textarea
                                aria-label="Item description"
                                rows={1}
                                value={item.description}
                                onChange={(event) => updateTemplateItem(item.id, 'description', event.target.value)}
                                placeholder="Product or service"
                                style={{
                                  minHeight: '37px',
                                  resize: 'vertical',
                                  lineHeight: 1.35,
                                  padding: '7px 8px',
                                  boxSizing: 'border-box',
                                }}
                              />
                              <input
                                aria-label="Quantity"
                                type="number"
                                min="0.000001"
                                max={quantityMax}
                                step="0.000001"
                                value={item.quantity}
                                onChange={(event) => updateTemplateItem(item.id, 'quantity', event.target.value)}
                              />
                              {details.showUnitColumn && (
                                <input
                                  aria-label="Unit of measure"
                                  type="text"
                                  value={item.unit || ''}
                                  onChange={(event) => updateTemplateItem(item.id, 'unit', event.target.value)}
                                  placeholder="pcs, kg"
                                  maxLength={40}
                                  style={{ textAlign: 'center' }}
                                />
                              )}
                              <input
                                aria-label="Unit price"
                                type="number"
                                min="0"
                                max={MAX_AMOUNT}
                                step={priceStep}
                                value={item.unitPrice}
                                onChange={(event) => updateTemplateItem(item.id, 'unitPrice', event.target.value)}
                                placeholder="0.00"
                              />
                              <button
                                className="remove-item"
                                type="button"
                                aria-label="Remove item"
                                disabled={items.length === 1}
                                onClick={() => {
                                  commitTableItems(items.filter((entry) => entry.id !== item.id))
                                  setIsDirty(true)
                                }}
                              >
                                ×
                              </button>
                              {renderLineTaxControls(item)}
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <button
                        className="add-item-button"
                        type="button"
                        disabled={tableCapacityInfo.isAtCapacity}
                        title={
                          !tableCapacityInfo.isMeasurementReady
                            ? 'Measuring the A4 table space'
                            : tableCapacityInfo.isAtCapacity
                              ? 'The A4 table area is full. Remove a row or shorten an entry to add more.'
                              : 'Add another row'
                        }
                        onClick={() => {
                          if (!tableCapacityInfo.isMeasurementReady || tableCapacityInfo.isAtCapacity) return
                          commitTableItems([
                            ...items,
                            {
                              id: `${Date.now()}-${Math.random()}`,
                              description: '',
                              quantity: '1',
                              unitPrice: '',
                              customColumns: {},
                            },
                          ])
                        }}
                      >
                        ＋ Add line item
                      </button>
                      {tableCapacityMessage && (
                        <span className="table-capacity-warning" role="alert">{tableCapacityMessage}</span>
                      )}
                      {tableCapacityInfo.isMeasurementReady && tableCapacityInfo.isAtCapacity && (
                        <span className="table-capacity-warning">
                          ⚠️ A4 table area full ({tableCapacityInfo.currentRows} items). Remove a row or shorten an entry to add more.
                        </span>
                      )}
                    </div>

                    <div className="pricing-options">
                      <label className="field">
                        Currency
                        <select name="currency" value={details.currency} onChange={updateDetails}>
                          <optgroup label="Popular Currencies">
                            {POPULAR_CURRENCIES.map((c) => (
                              <option key={`pop-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="All World Currencies (A–Z)">
                            {WORLD_CURRENCIES.map((c) => (
                              <option key={`w-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      <label className="field">
                        Tax rate (%)
                        <input
                          name="taxRate"
                          type="number"
                          min="0"
                          max="100"
                          step="0.0001"
                          value={details.taxRate}
                          onChange={updateDetails}
                        />
                      </label>
                      <label className="field">
                        Tax name
                        <input
                          name="taxLabel"
                          value={details.taxLabel}
                          onChange={updateDetails}
                          placeholder="VAT, GST, sales tax"
                        />
                      </label>
                      <label
                        className="field-checkbox"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          cursor: 'pointer',
                          alignSelf: 'center',
                          marginTop: '16px',
                          fontSize: '13px',
                          color: 'var(--brand-ink)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={details.showCurrencySymbol !== false}
                          style={{
                            accentColor: 'var(--brand-accent)',
                            width: '16px',
                            height: '16px',
                            cursor: 'pointer',
                            margin: 0,
                          }}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setDetails((curr) => (curr ? { ...curr, showCurrencySymbol: checked } : curr))
                            setIsDirty(true)
                          }}
                        />
                        <span style={{ fontWeight: 600 }}>Show currency symbol</span>
                      </label>
                    </div>
                    <div style={{ marginTop: '16px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                      <div style={{ marginBottom: '10px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--brand-ink)' }}>
                          Discounts, Shipping & Payments (Optional)
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
                        <label className="field">
                          Discount
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <input
                              name="discountValue"
                              type="number"
                              min="0"
                              step="any"
                              value={details.discountValue || ''}
                              onChange={updateDetails}
                              placeholder={details.discountType === 'percent' ? 'e.g. 10' : '0.00'}
                              style={{ flex: 1 }}
                            />
                            <select
                              name="discountType"
                              value={details.discountType || 'fixed'}
                              onChange={updateDetails}
                              style={{ width: '80px' }}
                            >
                              <option value="fixed">{details.currency || 'Fixed'}</option>
                              <option value="percent">%</option>
                            </select>
                          </div>
                        </label>
                        <label className="field">
                          Shipping / Handling
                          <input
                            name="shippingAmount"
                            type="number"
                            min="0"
                            step="any"
                            value={details.shippingAmount || ''}
                            onChange={updateDetails}
                            placeholder="0.00"
                          />
                        </label>
                        {documentKind !== 'proforma' && (
                          <label className="field">
                            Amount Paid / Deposit
                            <input
                              name="amountPaid"
                              type="number"
                              min="0"
                              step="any"
                              value={details.amountPaid || ''}
                              onChange={updateDetails}
                              placeholder="0.00"
                            />
                          </label>
                        )}
                      </div>

                      {/* Live Calculation Summary */}
                      <div style={{
                        marginTop: '12px',
                        padding: '12px 14px',
                        background: '#f8fafc',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#64748b' }}>Subtotal:</span>
                          <span style={{ fontWeight: 600 }}>{currencyFormat.format(totals.subtotal)}</span>
                        </div>
                        {Boolean(totals.discountAmount && totals.discountAmount > 0) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                            <span>Discount {details.discountType === 'percent' && details.discountValue ? `(${details.discountValue}%)` : ''}:</span>
                            <span style={{ fontWeight: 600 }}>−{currencyFormat.format(totals.discountAmount ?? 0)}</span>
                          </div>
                        )}
                        {Boolean(totals.shippingAmount && totals.shippingAmount > 0) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#64748b' }}>Shipping / Handling:</span>
                            <span style={{ fontWeight: 600 }}>+{currencyFormat.format(totals.shippingAmount ?? 0)}</span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#64748b' }}>{details.taxLabel || 'Tax'} ({details.taxRate || '0'}%):</span>
                          <span style={{ fontWeight: 600 }}>+{currencyFormat.format(totals.tax)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #cbd5e1', paddingTop: '6px', fontSize: '13px' }}>
                          <span style={{ fontWeight: 700 }}>Total:</span>
                          <span style={{ fontWeight: 700 }}>{currencyFormat.format(totals.total)}</span>
                        </div>
                        {documentKind !== 'proforma' && Boolean(totals.amountPaid && totals.amountPaid > 0) && (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2563eb' }}>
                              <span>Amount Paid / Deposit:</span>
                              <span style={{ fontWeight: 600 }}>−{currencyFormat.format(totals.amountPaid ?? 0)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #cbd5e1', paddingTop: '6px', fontSize: '13px', color: '#dc2626' }}>
                              <span style={{ fontWeight: 800 }}>Balance Due:</span>
                              <span style={{ fontWeight: 800 }}>{currencyFormat.format(totals.balanceDue ?? (totals.total - (totals.amountPaid ?? 0)))}</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </section>
                  ) : null}
                </>
              ) : previewMode === 'template' && documentKind === 'other' ? (
                <>
                  {renderLetterheadMappingEmptyState()}
                  {renderLetterheadRecordFields()}
                </>
              ) : (
                <>
{documentKind === 'other' ? (
                    <>
                      <section className="form-card">
                        <div className="form-section-heading">
                          <span className="step-number">01</span>
                          <div>
                            <h2>Your business & stationery header</h2>
                            <p>Information shown at the top of your letterhead.</p>
                          </div>
                        </div>
                        <label className="field full-field">
                          Business / Organization name
                          <input
                            name="companyName"
                            value={details.companyName}
                            onChange={updateDetails}
                            placeholder="e.g. Point One Ltd."
                            autoComplete="organization"
                          />
                        </label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                          <label className="field">
                            Business email
                            <input
                              name="companyEmail"
                              type="email"
                              value={details.companyEmail}
                              onChange={updateDetails}
                              placeholder="contact@company.com"
                            />
                          </label>
                          <label className="field">
                            Business phone
                            <input
                              name="companyPhone"
                              type="tel"
                              value={details.companyPhone}
                              onChange={updateDetails}
                              placeholder="+234 800 000 0000"
                            />
                          </label>
                        </div>
                        <label className="field full-field">
                          Business address
                          <input
                            name="companyAddress"
                            value={details.companyAddress}
                            onChange={updateDetails}
                            placeholder="Street, City, State, Country"
                          />
                        </label>
                        <label
                          className="full-field"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '12.5px',
                            color: 'var(--brand-ink)',
                            userSelect: 'none',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={details.showRegistrationNumber === true}
                            style={{
                              accentColor: 'var(--brand-accent)',
                              width: '16px',
                              height: '16px',
                              cursor: 'pointer',
                              margin: 0,
                            }}
                            onChange={(e) => {
                              const checked = e.target.checked
                              setDetails((curr) => (curr ? { ...curr, showRegistrationNumber: checked } : curr))
                              setIsDirty(true)
                            }}
                          />
                          <span style={{ fontWeight: 600 }}>Show registration number on letterhead</span>
                        </label>
                      </section>

                      <section className="form-card">
                        <div className="form-section-heading">
                          <span className="step-number">02</span>
                          <div>
                            <h2>Recipient & document details</h2>
                            <p>Who is this official letter addressed to?</p>
                          </div>
                        </div>
                        <div className="letterhead-inline-fields">
                          <label className="letterhead-inline-field">
                            <span>Recipient name</span>
                            <input
                              name="customerName"
                              value={details.customerName}
                              onChange={updateDetails}
                              placeholder="e.g. The Managing Director, John Doe"
                            />
                          </label>
                          <label className="letterhead-inline-field">
                            <span>Recipient Address</span>
                            <input
                              name="customerAddress"
                              value={details.customerAddress}
                              onChange={updateDetails}
                              placeholder="Organization name, street address, city"
                            />
                          </label>
                          <label className="letterhead-inline-field">
                            <span>Recipient phone</span>
                            <input
                              name="customerPhone"
                              value={details.customerPhone}
                              onChange={updateDetails}
                              placeholder="e.g. +234 801 234 5678"
                            />
                          </label>
                          <label className="letterhead-inline-field">
                            <span>Recipient email</span>
                            <input
                              name="customerEmail"
                              value={details.customerEmail}
                              onChange={updateDetails}
                              placeholder="recipient@company.com"
                            />
                          </label>
                          <label className="letterhead-inline-field">
                            <span>Date</span>
                            <input
                              name="issueDate"
                              type="date"
                              value={details.issueDate}
                              onChange={updateDetails}
                            />
                          </label>
                        </div>
                      </section>

                      <section className="form-card">
                        <div className="form-section-heading">
                          <span className="step-number">03</span>
                          <div>
                            <h2>Letter content & sign-off</h2>
                            <p>Type the body of your letter and signatory information.</p>
                          </div>
                        </div>
                        <label className="field full-field">
                          Subject
                          <input
                            name="purchaseOrderNumber"
                            value={details.purchaseOrderNumber}
                            onChange={updateDetails}
                            placeholder="e.g. Official Proposal / Recommendation Letter"
                            style={{ textAlign: 'center' }}
                          />
                        </label>
                        <label className="field full-field">
                          <span>Letter body</span>
                          <textarea
                            name="notes"
                            rows={10}
                            value={details.notes}
                            onChange={updateDetails}
                            placeholder="Write the content of your letter or official correspondence here..."
                            style={{
                              minHeight: '220px',
                              lineHeight: 1.6,
                              padding: '10px 12px',
                              fontSize: '14px',
                              resize: 'vertical'
                            }}
                          />
                        </label>
                        <label className="field full-field" style={{ marginTop: '12px' }}>
                          <span>Sign-off & signatory</span>
                          <textarea
                            name="deliveryTerms"
                            rows={4}
                            value={details.deliveryTerms}
                            onChange={updateDetails}
                            placeholder={'e.g. Sincerely,\n\nJade Mfon\nDirector'}
                            style={{ minHeight: '110px', resize: 'vertical', lineHeight: 1.5 }}
                          />
                        </label>
                      </section>
                    </>
                  ) : (
                    <>
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">01</span>
                      <div>
                        <h2>Your business</h2>
                        <p>Details shown as the issuer.</p>
                      </div>
                    </div>
                    <label className="field full-field">
                      Business name
                      <input
                        name="companyName"
                        value={details.companyName}
                        onChange={updateDetails}
                        placeholder="e.g. Point One Ltd."
                        autoComplete="organization"
                      />
                    </label>
                    <label className="field">
                      Business email
                      <input
                        name="companyEmail"
                        type="email"
                        value={details.companyEmail}
                        onChange={updateDetails}
                        placeholder="accounts@company.com"
                        autoComplete="email"
                      />
                    </label>
                    <label className="field">
                      Business phone
                      <input
                        name="companyPhone"
                        type="tel"
                        value={details.companyPhone}
                        onChange={updateDetails}
                        placeholder="+234 800 000 0000"
                        autoComplete="tel"
                      />
                    </label>
                    <label className="field">
                      Business address
                      <input
                        name="companyAddress"
                        value={details.companyAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                        autoComplete="street-address"
                      />
                    </label>
                    <label className="field">
                      Tax ID
                      <input
                        name="companyTaxId"
                        value={details.companyTaxId}
                        onChange={updateDetails}
                        placeholder="Business tax identification number"
                      />
                    </label>
                    <label className="field">
                      Business registration number
                      <input
                        name="companyRegistrationNumber"
                        value={details.companyRegistrationNumber}
                        onChange={updateDetails}
                        placeholder="CAC or local registration number"
                      />
                    </label>
                  </section>

                  {/* Section 02 — Customer */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">02</span>
                      <div>
                        <h2>Customer</h2>
                        <p>Who is this document for?</p>
                      </div>
                    </div>
                    <label className="field full-field">
                      Customer or company name
                      <input
                        name="customerName"
                        value={details.customerName}
                        onChange={updateDetails}
                        placeholder="Customer name"
                      />
                    </label>
                    <label className="field">
                      Customer email
                      <input
                        name="customerEmail"
                        type="email"
                        value={details.customerEmail}
                        onChange={updateDetails}
                        placeholder="billing@customer.com"
                      />
                    </label>
                    <label className="field">
                      Customer phone
                      <input
                        name="customerPhone"
                        type="tel"
                        value={details.customerPhone}
                        onChange={updateDetails}
                        placeholder="Customer contact number"
                      />
                    </label>
                    <label className="field">
                      Customer address
                      <input
                        name="customerAddress"
                        value={details.customerAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                      />
                    </label>
                    <label className="field">
                      Customer Tax ID (optional)
                      <input
                        name="customerTaxId"
                        value={details.customerTaxId}
                        onChange={updateDetails}
                        placeholder="Customer tax identification number"
                      />
                    </label>
                    <label className="field">
                      Customer ID / Account # (optional)
                      <input
                        name="customerId"
                        value={details.customerId || ''}
                        onChange={updateDetails}
                        placeholder="e.g. CUST-104 or leave blank"
                      />
                    </label>
                    <label className="field full-field">
                      Ship to address (if different)
                      <textarea
                        name="shippingAddress"
                        value={details.shippingAddress}
                        onChange={updateDetails}
                        placeholder="Delivery address"
                        rows={2}
                      />
                    </label>
                  </section>

                  {/* Section 03 — Items and pricing */}
                  <section className="form-card">
                    <div className="form-section-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <span className="step-number">03</span>
                        <div>
                          <h2>Items and pricing</h2>
                          <p>Amounts are calculated by the app.</p>
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '16px', flexWrap: 'wrap' }}>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '12.5px',
                            color: 'var(--brand-ink)',
                            userSelect: 'none',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={details.showUnitColumn === true}
                            style={{
                              accentColor: 'var(--brand-accent)',
                              width: '16px',
                              height: '16px',
                              cursor: 'pointer',
                              margin: 0,
                            }}
                            onChange={(e) => {
                              const checked = e.target.checked
                              setDetails((curr) => (curr ? { ...curr, showUnitColumn: checked } : curr))
                              setIsDirty(true)
                            }}
                          />
                          <span style={{ fontWeight: 600 }}>Show Unit (UOM)</span>
                        </label>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '12.5px',
                            color: 'var(--brand-ink)',
                            userSelect: 'none',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={details.showDiscountColumn === true}
                            style={{
                              accentColor: 'var(--brand-accent)',
                              width: '16px',
                              height: '16px',
                              cursor: 'pointer',
                              margin: 0,
                            }}
                            onChange={(e) => {
                              const checked = e.target.checked
                              setDetails((curr) => (curr ? { ...curr, showDiscountColumn: checked } : curr))
                              setIsDirty(true)
                            }}
                          />
                          <span style={{ fontWeight: 600 }}>Show Line Discounts</span>
                        </label>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '12.5px',
                            color: 'var(--brand-ink)',
                            userSelect: 'none',
                          }}
                          title="Show or hide the TAX column in the standard document layout"
                        >
                          <input
                            type="checkbox"
                            checked={details.showTaxColumn !== false}
                            style={{
                              accentColor: 'var(--brand-accent)',
                              width: '16px',
                              height: '16px',
                              cursor: 'pointer',
                              margin: 0,
                            }}
                            onChange={(e) => {
                              const checked = e.target.checked
                              setDetails((curr) => (curr ? { ...curr, showTaxColumn: checked } : curr))
                              setIsDirty(true)
                            }}
                          />
                          <span style={{ fontWeight: 600 }}>Show Tax Column</span>
                        </label>
                      </div>
                    </div>
                    <div
                      className={`items-label-row ${details.showUnitColumn ? 'has-unit-col' : ''} ${details.showDiscountColumn ? 'has-disc-col' : ''}`}
                      style={{
                        gridTemplateColumns:
                          details.showUnitColumn && details.showDiscountColumn
                            ? 'minmax(120px, 1fr) 54px 54px 88px 54px 24px'
                            : details.showUnitColumn
                              ? 'minmax(120px, 1fr) 54px 54px 88px 24px'
                              : details.showDiscountColumn
                                ? 'minmax(120px, 1fr) 54px 88px 54px 24px'
                                : 'minmax(120px, 1fr) 54px 88px 24px',
                      }}
                    >
                      <span style={{ textAlign: 'center' }}>Description</span>
                      <span style={{ textAlign: 'center' }}>Qty</span>
                      {details.showUnitColumn && <span style={{ textAlign: 'center' }}>Unit</span>}
                      <span style={{ textAlign: 'center' }}>Unit price</span>
                      {details.showDiscountColumn && <span style={{ textAlign: 'center' }}>Disc %</span>}
                      <span />
                    </div>
                    <div className="line-item-list">
                      {items.map((item) => (
                        <div
                          className={`line-item-input ${details.showUnitColumn ? 'has-unit-col' : ''} ${details.showDiscountColumn ? 'has-disc-col' : ''}`}
                          key={item.id}
                          style={{
                            gridTemplateColumns:
                              details.showUnitColumn && details.showDiscountColumn
                                ? 'minmax(120px, 1fr) 54px 54px 88px 54px 24px'
                                : details.showUnitColumn
                                  ? 'minmax(120px, 1fr) 54px 54px 88px 24px'
                                  : details.showDiscountColumn
                                    ? 'minmax(120px, 1fr) 54px 88px 54px 24px'
                                    : 'minmax(120px, 1fr) 54px 88px 24px',
                          }}
                        >
                          <textarea
                            className="line-item-description"
                            aria-label="Item description"
                            rows={2}
                            value={item.description}
                            onChange={(event) => updateTemplateItem(item.id, 'description', event.target.value)}
                            placeholder="Product or service"
                          />
                          <input
                            aria-label="Quantity"
                            type="number"
                            min="0.000001"
                            max={quantityMax}
                            step="0.000001"
                            value={item.quantity}
                            onChange={(event) => updateTemplateItem(item.id, 'quantity', event.target.value)}
                          />
                          {details.showUnitColumn && (
                            <input
                              aria-label="Unit of measure"
                              type="text"
                              value={item.unit || ''}
                              onChange={(event) => updateTemplateItem(item.id, 'unit', event.target.value)}
                              placeholder="kg, hrs..."
                              maxLength={40}
                              style={{ textAlign: 'center' }}
                            />
                          )}
                          <input
                            aria-label="Unit price"
                            type="number"
                            min="0"
                            max={MAX_AMOUNT}
                            step={priceStep}
                            value={item.unitPrice}
                            onChange={(event) => updateTemplateItem(item.id, 'unitPrice', event.target.value)}
                            placeholder="0.00"
                          />
                          {details.showDiscountColumn && (
                            <input
                              aria-label="Line item discount percentage"
                              type="text"
                              value={item.discount || ''}
                              onChange={(event) => updateTemplateItem(item.id, 'discount', event.target.value)}
                              placeholder="%"
                              maxLength={20}
                              style={{ textAlign: 'center' }}
                            />
                          )}
                          <button
                            className="remove-item"
                            type="button"
                            aria-label="Remove item"
                            disabled={items.length === 1}
                            onClick={() => {
                              commitTableItems(items.filter((entry) => entry.id !== item.id))
                              setIsDirty(true)
                            }}
                          >
                            ×
                          </button>
                          {renderLineTaxControls(item)}
                        </div>
                      ))}
                    </div>
                    <button
                      className="add-item-button"
                      type="button"
                      disabled={tableCapacityInfo.isAtCapacity}
                      title={
                        !tableCapacityInfo.isMeasurementReady
                          ? 'Measuring the A4 table space'
                          : tableCapacityInfo.isAtCapacity
                            ? 'The A4 table area is full. Remove a row or shorten an entry to add more.'
                            : 'Add another row'
                      }
                      onClick={() => {
                        if (!tableCapacityInfo.isMeasurementReady || tableCapacityInfo.isAtCapacity) return
                        commitTableItems([
                          ...items,
                          {
                            id: `${Date.now()}-${Math.random()}`,
                            description: '',
                            quantity: '1',
                            unitPrice: '',
                          },
                        ])

                      }}
                    >
                      ＋ Add line item
                    </button>
                    {tableCapacityMessage && (
                      <span className="table-capacity-warning" role="alert">{tableCapacityMessage}</span>
                    )}
                    {tableCapacityInfo.isMeasurementReady && tableCapacityInfo.isAtCapacity && (
                      <span className="table-capacity-warning">
                        A4 table area full ({tableCapacityInfo.currentRows} items). Remove a row or shorten an entry to add more.
                      </span>
                    )}
                    <div className="pricing-options">
                      <label className="field">
                        Currency
                        <select name="currency" value={details.currency} onChange={updateDetails}>
                          <optgroup label="Popular Currencies">
                            {POPULAR_CURRENCIES.map((c) => (
                              <option key={`pop-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="All World Currencies (A–Z)">
                            {WORLD_CURRENCIES.map((c) => (
                              <option key={`w-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      <label className="field">
                        Tax rate (%)
                        <input
                          name="taxRate"
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={details.taxRate}
                          onChange={updateDetails}
                        />
                      </label>
                      <label className="field">
                        Tax name
                        <input
                          name="taxLabel"
                          value={details.taxLabel}
                          onChange={updateDetails}
                          placeholder="VAT, GST, sales tax"
                        />
                      </label>
                      <label
                        className="field-checkbox"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          cursor: 'pointer',
                          alignSelf: 'center',
                          marginTop: '16px',
                          fontSize: '13px',
                          color: 'var(--brand-ink)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={details.showCurrencySymbol !== false}
                          style={{
                            accentColor: 'var(--brand-accent)',
                            width: '16px',
                            height: '16px',
                            cursor: 'pointer',
                            margin: 0,
                          }}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setDetails((curr) => (curr ? { ...curr, showCurrencySymbol: checked } : curr))
                            setIsDirty(true)
                          }}
                        />
                        <span style={{ fontWeight: 600 }}>Show currency symbol</span>
                      </label>
                    </div>

                    <div style={{ marginTop: '16px', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                      <div style={{ marginBottom: '10px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--brand-ink)' }}>
                          Discounts, Shipping & Payments (Optional)
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
                        <label className="field">
                          Discount
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <input
                              name="discountValue"
                              type="number"
                              min="0"
                              step="any"
                              value={details.discountValue || ''}
                              onChange={updateDetails}
                              placeholder={details.discountType === 'percent' ? 'e.g. 10' : '0.00'}
                              style={{ flex: 1 }}
                            />
                            <select
                              name="discountType"
                              value={details.discountType || 'fixed'}
                              onChange={updateDetails}
                              style={{ width: '80px' }}
                            >
                              <option value="fixed">{details.currency || 'Fixed'}</option>
                              <option value="percent">%</option>
                            </select>
                          </div>
                        </label>
                        <label className="field">
                          Shipping / Handling
                          <input
                            name="shippingAmount"
                            type="number"
                            min="0"
                            step="any"
                            value={details.shippingAmount || ''}
                            onChange={updateDetails}
                            placeholder="0.00"
                          />
                        </label>
                        {documentKind !== 'proforma' && (
                          <label className="field">
                            Amount Paid / Deposit
                            <input
                              name="amountPaid"
                              type="number"
                              min="0"
                              step="any"
                              value={details.amountPaid || ''}
                              onChange={updateDetails}
                              placeholder="0.00"
                            />
                          </label>
                        )}
                      </div>

                      {/* Live Calculation Summary */}
                      <div style={{
                        marginTop: '12px',
                        padding: '12px 14px',
                        background: '#f8fafc',
                        borderRadius: '6px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#64748b' }}>Subtotal:</span>
                          <span style={{ fontWeight: 600 }}>{currencyFormat.format(totals.subtotal)}</span>
                        </div>
                        {Boolean(totals.discountAmount && totals.discountAmount > 0) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
                            <span>Discount {details.discountType === 'percent' && details.discountValue ? `(${details.discountValue}%)` : ''}:</span>
                            <span style={{ fontWeight: 600 }}>−{currencyFormat.format(totals.discountAmount ?? 0)}</span>
                          </div>
                        )}
                        {Boolean(totals.shippingAmount && totals.shippingAmount > 0) && (
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#64748b' }}>Shipping / Handling:</span>
                            <span style={{ fontWeight: 600 }}>+{currencyFormat.format(totals.shippingAmount ?? 0)}</span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ color: '#64748b' }}>{details.taxLabel || 'Tax'} ({details.taxRate || '0'}%):</span>
                          <span style={{ fontWeight: 600 }}>+{currencyFormat.format(totals.tax)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #cbd5e1', paddingTop: '6px', fontSize: '13px' }}>
                          <span style={{ fontWeight: 700 }}>Total:</span>
                          <span style={{ fontWeight: 700 }}>{currencyFormat.format(totals.total)}</span>
                        </div>
                        {documentKind !== 'proforma' && Boolean(totals.amountPaid && totals.amountPaid > 0) && (
                          <>
                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#2563eb' }}>
                              <span>Amount Paid / Deposit:</span>
                              <span style={{ fontWeight: 600 }}>−{currencyFormat.format(totals.amountPaid ?? 0)}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #cbd5e1', paddingTop: '6px', fontSize: '13px', color: '#dc2626' }}>
                              <span style={{ fontWeight: 800 }}>Balance Due:</span>
                              <span style={{ fontWeight: 800 }}>{currencyFormat.format(totals.balanceDue ?? (totals.total - (totals.amountPaid ?? 0)))}</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Section 04 — Dates and notes */}
                  <section className="form-card compact-card">
                    <div className="form-section-heading">
                      <span className="step-number">04</span>
                      <div>
                        <h2>Dates and notes</h2>
                        <p>Set the payment timeline and any extra terms.</p>
                      </div>
                    </div>
                    <label className="field">
                      Document number
                      <input value={details.invoiceNumber || 'Assigned when issued'} readOnly />
                    </label>
                    <label className="field">
                      Issue date
                      <input
                        name="issueDate"
                        type="date"
                        value={details.issueDate}
                        onChange={updateDetails}
                      />
                    </label>
                    <label className="field">
                      {documentKind === 'proforma' ? 'Expected supply date' : 'Date of supply'}
                      <input
                        name="supplyDate"
                        type="date"
                        value={details.supplyDate}
                        onChange={updateDetails}
                      />
                    </label>
                    <label className="field">
                      Purchase order / reference
                      <input
                        name="purchaseOrderNumber"
                        value={details.purchaseOrderNumber}
                        onChange={updateDetails}
                        placeholder="Optional buyer reference"
                      />
                    </label>
                    {documentKind === 'commercial' && (
                      <>
                        <label className="settings-checkbox full-field">
                          <input
                            type="checkbox"
                            checked={Boolean(details.dueDate)}
                            onChange={(event) => {
                              const date = new Date(`${details.issueDate || localDate()}T00:00:00`)
                              date.setDate(date.getDate() + documentDefaults.dueDays)
                              setDetails((current) =>
                                current
                                  ? {
                                      ...current,
                                      dueDate: event.target.checked ? localDate(date) : '',
                                    }
                                  : current,
                              )
                              setIsDirty(true)
                            }}
                          />
                          <span>
                            <strong>Include a due date on this invoice</strong>
                            <small>
                              Turn this on for this document, even if due dates are off by default.
                            </small>
                          </span>
                        </label>
                        {details.dueDate && (
                          <label className="field">
                            Due date
                            <input
                              name="dueDate"
                              type="date"
                              value={details.dueDate}
                              onChange={updateDetails}
                            />
                          </label>
                        )}
                      </>
                    )}
                    {documentKind === 'proforma' && (
                      <>
                        <label className="settings-checkbox full-field">
                          <input
                            type="checkbox"
                            checked={Boolean(details.validUntilDate)}
                            onChange={(event) => {
                              const date = new Date(`${details.issueDate || localDate()}T00:00:00`)
                              date.setDate(date.getDate() + documentDefaults.validUntilDays)
                              setDetails((current) =>
                                current
                                  ? {
                                      ...current,
                                      validUntilDate: event.target.checked ? localDate(date) : '',
                                    }
                                  : current,
                              )
                              setIsDirty(true)
                            }}
                          />
                          <span>
                            <strong>Include a valid-until date on this proforma</strong>
                            <small>
                              Turn this on for this document, even if validity dates are off by default.
                            </small>
                          </span>
                        </label>
                        {details.validUntilDate && (
                          <label className="field">
                            Valid until
                            <input
                              name="validUntilDate"
                              type="date"
                              value={details.validUntilDate}
                              onChange={updateDetails}
                            />
                          </label>
                        )}
                      </>
                    )}
                    <label className="field">
                      Payment terms
                      <input
                        name="paymentTerms"
                        value={details.paymentTerms}
                        onChange={updateDetails}
                        placeholder="e.g. Due within 30 days"
                      />
                    </label>
                    <label className="field">
                      Payment method
                      <input
                        name="paymentMethod"
                        value={details.paymentMethod || ''}
                        onChange={updateDetails}
                        placeholder="e.g. Bank transfer, Cheque, Card"
                      />
                    </label>
                    <label className="field">
                      Delivery / fulfillment terms
                      <input
                        name="deliveryTerms"
                        value={details.deliveryTerms}
                        onChange={updateDetails}
                        placeholder="e.g. Delivery within 5 business days"
                      />
                    </label>
                    <label className="field full-field">
                      Payment instructions
                      <textarea
                        name="paymentInstructions"
                        value={details.paymentInstructions}
                        onChange={updateDetails}
                        placeholder="Bank transfer details or accepted payment methods"
                        rows={2}
                      />
                    </label>
                    <label className="field full-field">
                      Additional notes
                      <textarea
                        name="notes"
                        value={details.notes}
                        onChange={updateDetails}
                        placeholder="Add payment instructions or terms"
                        rows={3}
                      />
                    </label>
                  </section>
                    </>
                  )}
                </>
              )}
            </fieldset>

            {/* Preview column */}
            <aside className="preview-column">
              <div className="preview-toolbar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span className={`draft-badge status-${documentStatus}`}>
                    {documentStatus.toUpperCase()}
                  </span>
                  {previewMode === 'template' && matchingTemplate?.layoutPlan?.tableLayout && (
                    <label
                      className="alignment-guide-toggle"
                      title={showAlignmentGuides ? 'Hide the table boundary and column alignment guides' : 'Show the table boundary and column alignment guides'}
                    >
                      <input
                        type="checkbox"
                        checked={showAlignmentGuides}
                        onChange={(event) => setShowAlignmentGuides(event.target.checked)}
                      />
                      <span>Alignment guides</span>
                    </label>
                  )}
                </div>
                <div className="preview-actions">
                  {documentStatus === 'draft' && (
                    <>
                      <button
                        className="save-button"
                        disabled={!canSave}
                        onClick={onSaveDraft}
                      >
                        {isSaving
                          ? 'Saving…'
                          : currentId && !isDirty
                            ? 'Draft saved'
                            : 'Save draft'}
                      </button>
                      {currentId && (
                        <button
                          className="danger-button"
                          disabled={isSaving || isIssuing}
                          onClick={() => {
                            const draft = savedDocuments.find((entry) => entry.id === currentId)
                            if (draft) onDeleteDraft(draft)
                          }}
                        >
                          Delete draft
                        </button>
                      )}
                      <button
                        className="issue-button"
                        disabled={!canExport || isSaving || isIssuing}
                        onClick={onIssueInvoice}
                      >
                        {isIssuing
                          ? 'Issuing…'
                          : documentKind === 'proforma'
                            ? 'Issue proforma'
                            : documentKind === 'other' ? 'Issue letterhead' : 'Issue invoice'}
                      </button>
                    </>
                  )}
                  {documentStatus === 'issued' && documentKind !== 'other' && (
                    <button
                      className="danger-button"
                      disabled={isIssuing}
                      onClick={() => {
                        setVoidReasonInput('')
                        setIsVoidDialogOpen(true)
                      }}
                    >
                      Void document
                    </button>
                  )}
                  {documentStatus !== 'draft' && (
                    <button
                      className={`export-button${pdfExportSuccessId === currentId ? ' export-button-success' : ''}`}
                      disabled={!currentId || isExportingPdf || isSaving || isIssuing}
                      onClick={() => {
                        if (!currentDocument) return
                        if (hasCurrentPdf) {
                          onRevealPdf(currentDocument)
                        } else {
                          onExportPdf(currentDocument)
                        }
                      }}
                    >
                      {isExportingPdf
                        ? 'Preparing PDF…'
                        : hasCurrentPdf
                          ? 'View in Explorer'
                          : documentStatus === 'void'
                            ? 'Export void copy'
                            : 'Export issued PDF'}{' '}
                      <span>↗</span>
                    </button>
                  )}
                </div>
              </div>

              <VoidDialog
                isOpen={isVoidDialogOpen}
                invoiceNumber={details.invoiceNumber}
                voidReasonInput={voidReasonInput}
                isIssuing={isIssuing}
                storageError={storageError}
                onClose={() => setIsVoidDialogOpen(false)}
                onChangeReason={setVoidReasonInput}
                onConfirm={onVoidIssuedInvoice}
              />

              {/* Enlarged Table Full-Screen Modal */}
              {isTableEnlarged && (
                <div
                  className="enlarged-table-backdrop"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setIsTableEnlarged(false)
                  }}
                >
                  <div
                    className="enlarged-table-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="enlarged-table-title"
                  >
                    <div className="enlarged-table-header">
                      <div>
                        <span className="enlarged-table-eyebrow">TABLE EDITOR • FULL VIEW</span>
                        <h2 id="enlarged-table-title">Line Items Table</h2>
                        <p>Spacious editor with full visibility over all columns, quantities, and totals.</p>
                      </div>
                    </div>

                    <div className="enlarged-table-body">
                      {templateColumns.length > 0 ? (
                        <div className="enlarged-table-scroll-area">
                          <div style={{ minWidth: `${Math.max(650, templateColumns.length * 130)}px` }}>
                            <div
                              className="enlarged-grid-header"
                              style={{
                                gridTemplateColumns: getEnlargedColsGridTemplate(templateColumns),
                              }}
                            >
                              {templateColumns.map((col) => {
                                const role = col.role || inferTableColumnRole(col.label, col.key)
                                const isNumeric = role === 'quantity' || role === 'unit_price' || role === 'total' || role === 'tax_amount' || role === 'tax_rate'
                                const headerLabel = formatTableColumnHeader(
                                  col.label,
                                  role,
                                  details.currency,
                                  details.showCurrencySymbol !== false,
                                )
                                return (
                                  <div
                                    key={`enlarged-hdr-${col.id}`}
                                    style={{
                                      textAlign: 'center',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px',
                                      alignItems: isNumeric ? 'flex-end' : 'flex-start',
                                    }}
                                  >
                                    <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b' }}>
                                      {headerLabel}
                                    </span>
                                    <span
                                      style={{
                                        fontSize: '9px',
                                        fontWeight: 600,
                                        color: '#64748b',
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.4px',
                                      }}
                                    >
                                      {role.replace('_', ' ')}
                                    </span>
                                  </div>
                                )
                              })}
                              <span style={{ width: '36px' }} />
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {items.map((item) => (
                                <div
                                  className="enlarged-grid-row"
                                  key={`enlarged-row-${item.id}`}
                                  style={{
                                    gridTemplateColumns: getEnlargedColsGridTemplate(templateColumns),
                                  }}
                                >
                                  {templateColumns.map((col) => {
                                    const role = col.role || inferTableColumnRole(col.label, col.key)

                                    if (role === 'total') {
                                      const lineTotal = formatMoneyPlain(calculateLineAmount(item, details.currency), details.currency)
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          readOnly
                                          value={lineTotal}
                                          style={{
                                            background: '#f8fafc',
                                            fontWeight: 600,
                                            textAlign: 'right',
                                            color: '#1e293b',
                                          }}
                                          placeholder="0.00"
                                          tabIndex={-1}
                                          title="Auto-calculated (Qty × Unit Price)"
                                        />
                                      )
                                    }
                                    if (role === 'tax_amount' || role === 'tax_rate') {
                                      const value = role === 'tax_amount'
                                        ? formatMoneyPlain(calculateLineTaxAmount(item, details.taxRate, details.currency), details.currency)
                                        : getLineTaxRateLabel(item, details.taxRate)
                                      return <input key={`enlarged-${col.id}`} readOnly value={value} title="Calculated from this line's tax treatment" />
                                    }
                                    if (role === 'quantity') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="number"
                                          min="0.000001"
                                          max={quantityMax}
                                          step="0.000001"
                                          value={item.quantity}
                                          onChange={(e) => updateTemplateItem(item.id, 'quantity', e.target.value)}
                                          placeholder={col.label}
                                          style={{ textAlign: 'right' }}
                                        />
                                      )
                                    }
                                    if (role === 'unit') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="text"
                                          value={item.unit ?? item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''}
                                          onChange={(e) =>
                                            updateTemplateUnitOrDiscount(item.id, 'unit', col.key, col.id, e.target.value)
                                          }
                                          placeholder={col.label || 'pcs, kg...'}
                                          maxLength={40}
                                          style={{ textAlign: 'center' }}
                                        />
                                      )
                                    }
                                    if (role === 'discount') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="text"
                                          value={item.discount ?? item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''}
                                          onChange={(e) =>
                                            updateTemplateUnitOrDiscount(item.id, 'discount', col.key, col.id, e.target.value)
                                          }
                                          placeholder={col.label || '%'}
                                          maxLength={20}
                                          style={{ textAlign: 'center' }}
                                        />
                                      )
                                    }
                                    if (role === 'unit_price') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="number"
                                          min="0"
                                          max={MAX_AMOUNT}
                                          step={priceStep}
                                          value={item.unitPrice}
                                          onChange={(e) => updateTemplateItem(item.id, 'unitPrice', e.target.value)}
                                          placeholder="0.00"
                                          style={{ textAlign: 'right' }}
                                        />
                                      )
                                    }
                                    if (role === 'description') {
                                      return (
                                        <textarea
                                          key={`enlarged-${col.id}`}
                                          rows={1}
                                          value={item.description}
                                          onChange={(e) => updateTemplateItem(item.id, 'description', e.target.value)}
                                          placeholder={col.label}
                                          style={{
                                            minHeight: '40px',
                                            resize: 'vertical',
                                            lineHeight: 1.35,
                                            padding: '8px 10px',
                                            boxSizing: 'border-box',
                                          }}
                                        />
                                      )
                                    }
                                    return (
                                      <input
                                        key={`enlarged-${col.id}`}
                                        type="text"
                                        value={
                                          item.customColumns?.[col.key] ||
                                          item.customColumns?.[col.id] ||
                                          ''
                                        }
                                        onChange={(e) =>
                                          updateTemplateCustomColumn(item.id, col.key, col.id, e.target.value)
                                        }
                                        placeholder={col.label}
                                      />
                                    )
                                  })}
                                  <button
                                    className="enlarged-row-remove-btn"
                                    type="button"
                                    disabled={items.length === 1}
                                    onClick={() => {
                                      commitTableItems(items.filter((it) => it.id !== item.id))
                                      setIsDirty(true)
                                    }}
                                    title="Remove row"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="enlarged-table-scroll-area">
                          <div style={{ minWidth: '600px' }}>
                            <div
                              className="enlarged-grid-header"
                              style={{
                                gridTemplateColumns: getEnlargedStandardGridTemplate(
                                  details.showUnitColumn === true,
                                  details.showDiscountColumn === true,
                                ),
                              }}
                            >
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>DESCRIPTION</span>
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>QTY</span>
                              {details.showUnitColumn && (
                                <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>UNIT</span>
                              )}
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>
                                {formatTableColumnHeader('UNIT PRICE', 'unit_price', details.currency, details.showCurrencySymbol !== false)}
                              </span>
                              {details.showDiscountColumn && (
                                <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>DISC %</span>
                              )}
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'center' }}>
                                {formatTableColumnHeader('TOTAL', 'total', details.currency, details.showCurrencySymbol !== false)}
                              </span>
                              <span style={{ width: '36px' }} />
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {items.map((item) => {
                                const lineTotal = formatMoneyPlain(calculateLineAmount(item, details.currency), details.currency)
                                return (
                                  <div
                                    className="enlarged-grid-row"
                                    key={`enlarged-std-${item.id}`}
                                    style={{
                                      gridTemplateColumns: getEnlargedStandardGridTemplate(
                                        details.showUnitColumn === true,
                                        details.showDiscountColumn === true,
                                      ),
                                    }}
                                  >
                                    <textarea
                                      rows={1}
                                      value={item.description}
                                      onChange={(e) => updateTemplateItem(item.id, 'description', e.target.value)}
                                      placeholder="Product or service description"
                                      style={{
                                        minHeight: '40px',
                                        resize: 'vertical',
                                        lineHeight: 1.35,
                                        padding: '8px 10px',
                                        boxSizing: 'border-box',
                                      }}
                                    />
                                    <input
                                      type="number"
                                      min="0.000001"
                                      max={quantityMax}
                                      step="0.000001"
                                      value={item.quantity}
                                      onChange={(e) => updateTemplateItem(item.id, 'quantity', e.target.value)}
                                      style={{ textAlign: 'right' }}
                                    />
                                    {details.showUnitColumn && (
                                      <input
                                        type="text"
                                        value={item.unit || ''}
                                        onChange={(e) => updateTemplateItem(item.id, 'unit', e.target.value)}
                                        placeholder="pcs, kg..."
                                        maxLength={40}
                                        style={{ textAlign: 'center' }}
                                      />
                                    )}
                                    <input
                                      type="number"
                                      min="0"
                                      max={MAX_AMOUNT}
                                      step={priceStep}
                                      value={item.unitPrice}
                                      onChange={(e) => updateTemplateItem(item.id, 'unitPrice', e.target.value)}
                                      placeholder="0.00"
                                      style={{ textAlign: 'right' }}
                                    />
                                    {details.showDiscountColumn && (
                                      <input
                                        type="text"
                                        value={item.discount || ''}
                                        onChange={(e) => updateTemplateItem(item.id, 'discount', e.target.value)}
                                        placeholder="%"
                                        maxLength={20}
                                        style={{ textAlign: 'center' }}
                                      />
                                    )}
                                    <input
                                      readOnly
                                      value={lineTotal}
                                      style={{
                                        background: '#f8fafc',
                                        fontWeight: 600,
                                        textAlign: 'right',
                                        color: '#1e293b',
                                      }}
                                      tabIndex={-1}
                                    />
                                    <button
                                      className="enlarged-row-remove-btn"
                                      type="button"
                                      disabled={items.length === 1}
                                      onClick={() => {
                                        commitTableItems(items.filter((it) => it.id !== item.id))
                                        setIsDirty(true)
                                      }}
                                      title="Remove row"
                                    >
                                      ×
                                    </button>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="enlarged-table-actions">
                        <button
                          type="button"
                          className="enlarged-add-btn"
                          disabled={tableCapacityInfo.isAtCapacity}
                          title={
                            !tableCapacityInfo.isMeasurementReady
                              ? 'Measuring the A4 table space'
                              : tableCapacityInfo.isAtCapacity
                                ? 'The A4 table area is full. Remove a row or shorten an entry to add more.'
                                : 'Add another row'
                          }
                          onClick={() => {
                            if (!tableCapacityInfo.isMeasurementReady || tableCapacityInfo.isAtCapacity) return
                            commitTableItems([
                              ...items,
                              {
                                id: `${Date.now()}-${Math.random()}`,
                                description: '',
                                quantity: '1',
                                unitPrice: '',
                                customColumns: {},
                              },
                            ])
                          }}
                        >
                          ＋ Add Line Item
                        </button>
                        {tableCapacityMessage && (
                          <span className="table-capacity-warning" role="alert">{tableCapacityMessage}</span>
                        )}
                        {tableCapacityInfo.isMeasurementReady && tableCapacityInfo.isAtCapacity && (
                          <span className="table-capacity-warning">
                            ⚠️ A4 table area full ({tableCapacityInfo.currentRows} items). Remove a row or shorten an entry to add more.
                          </span>
                        )}
                      </div>

                      <div className="enlarged-table-summary">
                        <div className="enlarged-pricing-settings">
                          <label className="field">
                            <span>Currency</span>
                            <select name="currency" value={details.currency} onChange={updateDetails}>
                              <optgroup label="Popular Currencies">
                                {POPULAR_CURRENCIES.map((c) => (
                                  <option key={`pop-enlarged-${c.code}`} value={c.code}>
                                    {c.code} — {c.name} ({c.symbol})
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="All World Currencies (A–Z)">
                                {WORLD_CURRENCIES.map((c) => (
                                  <option key={`w-enlarged-${c.code}`} value={c.code}>
                                    {c.code} — {c.name} ({c.symbol})
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          </label>
                          <label className="field">
                            <span>Tax rate (%)</span>
                            <input
                              name="taxRate"
                              type="number"
                              min="0"
                              max="100"
                              step="0.0001"
                              value={details.taxRate}
                              onChange={updateDetails}
                            />
                          </label>
                        </div>

                        <div className="enlarged-totals-card">
                          <div className="totals-row">
                            <span>Subtotal</span>
                            <strong>{currencyFormat.format(totals.subtotal)}</strong>
                          </div>
                          <div className="totals-row">
                            <span>Tax ({details.taxRate}%)</span>
                            <strong>{currencyFormat.format(totals.tax)}</strong>
                          </div>
                          <div className="totals-row grand-total">
                            <span>Total Due</span>
                            <strong>{currencyFormat.format(totals.total)}</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="enlarged-table-footer">
                      <span className="enlarged-footer-hint">
                        Tip: Press <kbd>ESC</kbd> or click <strong>Done Editing</strong> to return to document editor
                      </span>
                      <button
                        type="button"
                        className="enlarged-table-close-btn"
                        onClick={() => setIsTableEnlarged(false)}
                      >
                        Done Editing ✕
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!canExport && (
                <p className="export-hint">
                  {documentKind === 'other'
                    ? previewMode === 'template'
                      ? 'Fill in the mapped stationery fields above before issuing.'
                      : 'Enter recipient name and letter date before issuing.'
                    : amountValidationError
                      ? 'Fix the amount error shown below before issuing.'
                      : (() => {
                          if (!details.companyName?.trim()) return 'Enter a business name before issuing.'
                          if (!details.customerName?.trim()) return 'Enter a customer name before issuing.'
                          if (items.some((item) => !item.description.trim()))
                            return 'Enter a description in every line-item row before issuing.'
                          if (items.some((item) => !item.unitPrice.trim()))
                            return 'Enter a unit price in every line-item row before issuing.'
                          if (items.some((item) => !(Number(item.quantity) > 0)))
                            return 'Enter a quantity greater than zero in every line-item row before issuing.'
                          if (!details.issueDate?.trim()) return 'Enter an issue date before issuing.'
                          if (documentKind === 'commercial' && !details.supplyDate?.trim())
                            return 'Enter a supply date before issuing.'
                          return 'Complete the required fields to issue.'
                        })()}
                </p>
              )}
              {amountValidationError && (
                <p className="money-validation-error" role="alert">{amountValidationError}</p>
              )}
              {documentStatus === 'draft' && (
                <p className="export-hint">
                  Review this draft in the live preview. Issue it to unlock PDF export.
                </p>
              )}
              {saveMessage && !isDirty && <p className="save-feedback">{saveMessage}</p>}
              {storageError && (
                <p className="storage-error" role="alert">
                  {storageError}
                </p>
              )}

              <InvoicePreview
                details={details}
                items={items}
                documentKind={documentKind}
                documentStatus={documentStatus}
                voidReason={voidReason}
                totals={totals}
                currencyFormat={currencyFormat}
                isPreviewExpanded={isPreviewExpanded}
                onSetExpanded={setIsPreviewExpanded}
                previewMode={previewMode}
                matchingTemplate={matchingTemplate}
                templateContent={templateContent}
                templateLoading={templateLoading}
                onNavigateTemplates={onNavigateTemplates}
                companyLogo={companyLogo}
                companyLogoScale={companyLogoScale}
                showAlignmentGuides={showAlignmentGuides}
                onTableMeasurementsChange={handleScreenTableMeasurement}
              />

              {documentKind !== 'other' && previewMode === 'generated' && (
                <div className="print-measure-host" aria-hidden="true">
                  <InvoicePreview
                    details={details}
                    items={items}
                    documentKind={documentKind}
                    documentStatus={documentStatus}
                    voidReason={voidReason}
                    totals={totals}
                    currencyFormat={currencyFormat}
                    isPreviewExpanded={false}
                    onSetExpanded={() => {}}
                    previewMode="generated"
                    matchingTemplate={matchingTemplate}
                    templateContent={templateContent}
                    templateLoading={templateLoading}
                    onNavigateTemplates={onNavigateTemplates}
                    companyLogo={companyLogo}
                    companyLogoScale={companyLogoScale}
                    onTableMeasurementsChange={setPrintTableMeasurement}
                    printMeasure
                    interactive={false}
                  />
                </div>
              )}

              <p className="preview-disclaimer">
                {documentStatus === 'void'
                  ? `Voided preview.${voidReason ? ` Reason: ${voidReason}.` : ''} This document is locked and cannot be changed.`
                  : documentStatus === 'issued'
                    ? documentKind === 'other'
                      ? 'Issued preview. This letterhead is locked. Its internal reference is never printed on the document.'
                      : `Issued preview. ${details.invoiceNumber} is locked and cannot be changed.`
                    : previewMode === 'template'
                      ? 'Inputs are mapped directly into this document template.'
                      : documentKind === 'other'
                        ? 'Draft preview. Confirm details and content before issuing.'
                        : 'Draft preview. Confirm details and numbering before issuing. Totals are calculated locally.'}
              </p>
            </aside>
          </div>
        </section>
      </main>
    </div>
  )
}
