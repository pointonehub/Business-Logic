import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  type DocumentKind,
  type DocumentStatus,
  type DocumentTemplate,
  type DocumentTemplateContent,
  type InvoiceDetails,
  type LineItem,
  type TaxBreakdownEntry,
  type TableColumnMapping,
  type TemplateSlotMapping,
  inferTableColumnRole,
  isNumericTemplateField,
  formatTableColumnHeader,
  resolveTemplateColumnTypography,
  resolveTemplateFieldTypography,
  resolveTemplateTableGrid,
  resolveTemplateTextColor,
  resolveTemplateColumnLabelColor,
} from '../../../shared/invoice'
import { amountInWords, calculateLineAmount, calculateLineTaxAmount, formatMoneyPlain, getLineTaxRateLabel } from '../../../shared/money'

export type Totals = {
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

function taxRateSummary(totals: Totals, invoiceRate: string): string {
  const entries = totals.taxBreakdown || []
  const distinct = new Set(entries.map((entry) => `${entry.category}:${entry.rate}`))
  if (distinct.size > 1) return 'Mixed'
  return entries[0] ? `${entries[0].rate}%` : `${invoiceRate || '0'}%`
}

const PREVIEW_MANAGED_SLOT_ROLES = new Set([
  'invoice_number', 'issue_date', 'due_date', 'supply_date', 'valid_until_date',
  'currency', 'company_name', 'company_address', 'company_email', 'company_phone',
  'company_tax_id', 'company_registration_number', 'customer_name', 'customer_id',
  'customer_address', 'customer_email', 'customer_phone', 'customer_tax_id', 'po_number',
  'shipping_name', 'shipping_address', 'shipping_phone', 'shipping_email', 'payment_terms',
  'payment_instructions', 'delivery_terms', 'payment_method', 'notes', 'amount_in_words',
  'subtotal', 'discount', 'shipping', 'tax', 'tax_rate', 'total', 'amount_paid', 'balance_due',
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

/** True for any slot that would print a price, total, or tax figure. */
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

/** Present ISO document dates the same way the standard preview does. */
function formatTemplateDate(value: string): string {
  if (!value) return ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

export type TableHeightMeasurement = {
  mode: 'template' | 'standard'
  tableBodyHeight: number
  rowHeights: number[]
  itemsSignature: string
}

export function getTableItemsSignature(items: LineItem[]): string {
  return JSON.stringify(items)
}

export function getSlotPreviewValue(
  slot: TemplateSlotMapping,
  details: InvoiceDetails,
  totals: Totals,
  currencyFormat: Intl.NumberFormat,
  documentKind?: DocumentKind,
): string {
  const role = slot.role?.toLowerCase() || ''
  const label = slot.label?.toLowerCase() || ''
  const isShipTo = label.includes('ship') || role.includes('ship')
  const isAutoManaged =
    PREVIEW_MANAGED_SLOT_ROLES.has(role) ||
    isAmountInWordsSlot(role, label) ||
    isCurrencySlot(role, label) ||
    isPaymentMethodSlot(role, label)
  const isReferenceSlot =
    role === 'invoice_number' ||
    label.includes('invoice #') ||
    label.includes('invoice no') ||
    label.includes('doc #')

  // Letterhead references are internal only and must never reach the page.
  if (documentKind === 'other' && isReferenceSlot) return ''
  // Letterhead is correspondence, not a financial document.
  if (documentKind === 'other' && isFinancialSlot(role, label)) return ''

  // 1. Direct 1:1 individual slot value stored strictly by unique slot.id.
  // App-managed roles are excluded so their values always stay current.
  if (details.customFields?.[slot.id] !== undefined && !isAutoManaged) {
    const val = details.customFields[slot.id]
    if (slot.role === 'checkbox') {
      return val === 'true' ? '✓' : ''
    }
    return val
  }

  if (role === 'checkbox') {
    return details.customFields?.[slot.id] === 'true' ? '✓' : ''
  }

  if (role === 'manual_value') {
    return details.customFields?.[slot.label] ?? ''
  }
  if (role === 'subtotal') return currencyFormat.format(totals.subtotal)
  if (role === 'discount') return totals.discountAmount ? `-${currencyFormat.format(totals.discountAmount ?? 0)}` : ''
  if (role === 'shipping') return totals.shippingAmount ? currencyFormat.format(totals.shippingAmount ?? 0) : ''
  if (role === 'tax') return currencyFormat.format(totals.tax)
  if (role === 'tax_rate') return taxRateSummary(totals, details.taxRate)
  if (role === 'total') return currencyFormat.format(totals.total)
  if (role === 'amount_paid' || role === 'deposit') return totals.amountPaid ? currencyFormat.format(totals.amountPaid ?? 0) : ''
  if (role === 'balance_due' || role === 'balance') return totals.balanceDue !== undefined ? currencyFormat.format(totals.balanceDue) : currencyFormat.format(totals.total)

  if (
    label.includes('tax rate') ||
    label.includes('vat rate') ||
    label.includes('tax (%)') ||
    label.includes('vat (%)')
  ) {
    return taxRateSummary(totals, details.taxRate)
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

  const appFilledValues: Record<string, string> = {
    invoice_number: details.invoiceNumber || 'INV-DRAFT',
    issue_date: formatTemplateDate(details.issueDate),
    due_date: formatTemplateDate(details.dueDate),
    supply_date: formatTemplateDate(details.supplyDate),
    valid_until_date: formatTemplateDate(details.validUntilDate),
    currency: details.currency,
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
    amount_in_words: amountInWords(totals.total, details.currency),
    notes: details.notes,
  }
  if (appFilledValues[role] !== undefined) return appFilledValues[role]

  if (isCurrencySlot(role, label)) return details.currency || ''
  if (isAmountInWordsSlot(role, label)) return amountInWords(totals.total, details.currency)
  if (isPaymentMethodSlot(role, label)) return details.paymentMethod || ''

  // 2. System auto-calculated slots
  if (
    role === 'invoice_number' ||
    label.includes('invoice #') ||
    label.includes('invoice no') ||
    label.includes('doc #')
  ) {
    return details.invoiceNumber || 'INV-DRAFT'
  }
  const isBuyerField = /customer|buyer|client|recipient/.test(`${role} ${label}`)
  const isSellerField = /supplier|seller|business|company|issuer/.test(`${role} ${label}`)
  if (label.includes('tax id') || label.includes('tin') || role.includes('tax_id')) {
    return isBuyerField && !isSellerField
      ? details.customerTaxId
      : details.companyTaxId || details.customerTaxId
  }
  if (label.includes('registration') || role.includes('registration')) {
    return details.companyRegistrationNumber || ''
  }
  if (label.includes('phone') || role.includes('phone')) {
    return isBuyerField && !isSellerField
      ? details.customerPhone
      : details.companyPhone || details.customerPhone
  }
  if (label.includes('customer name') || label.includes('buyer name') || role === 'customer_name') {
    return details.customerName || ''
  }
  if (label.includes('supplier name') || label.includes('business name') || role === 'supplier_name') {
    return details.companyName || ''
  }
  if (label.includes('customer email') || label.includes('buyer email')) {
    return details.customerEmail || ''
  }
  if (label.includes('business email') || label.includes('supplier email')) {
    return details.companyEmail || ''
  }
  if ((label.includes('address') || role.includes('address')) && /ship|delivery/.test(`${role} ${label}`)) {
    return details.shippingAddress || ''
  }
  if ((label.includes('address') || role.includes('address')) && isBuyerField) {
    return details.customerAddress || ''
  }
  if ((label.includes('address') || role.includes('address')) && isSellerField) {
    return details.companyAddress || ''
  }
  if (label.includes('purchase order') || label.includes('buyer reference') || role.includes('buyer_reference')) {
    return details.purchaseOrderNumber || ''
  }
  if (label.includes('payment term') || role.includes('payment_term')) {
    return details.paymentTerms || ''
  }
  if (label.includes('delivery term') || role.includes('delivery_term')) {
    return details.deliveryTerms || ''
  }
  if (label.includes('payment instruction') || role.includes('payment_instruction')) {
    return details.paymentInstructions || ''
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
  if (role === 'checkbox') {
    return details.customFields?.[slot.id] === 'true' ? '✓' : ''
  }

  // 3. Fallbacks for default values on first open
  if (
    !isShipTo &&
    (role === 'issue_date' || (label.includes('date') && !label.includes('due') && !label.includes('valid')))
  ) {
    return formatTemplateDate(details.issueDate) || ''
  }
  if (!isShipTo && (role === 'due_date' || label.includes('due date'))) {
    return formatTemplateDate(details.dueDate) || ''
  }
  if (!isShipTo && (role === 'supply_date' || label.includes('supply date') || label.includes('delivery date'))) {
    return formatTemplateDate(details.supplyDate) || ''
  }

  // 4. Fallback for legacy documents
  return details.customFields?.[slot.label] ?? ''
}

export function getColumnPreviewValue(
  col: TableColumnMapping,
  item: LineItem,
  rIdx: number,
  _currency: string,
  invoiceRate = '0',
): string {
  const role = col.role || inferTableColumnRole(col.label, col.key)

  if (role === 'item_no') {
    const customVal = item.customColumns?.[col.key] || item.customColumns?.[col.id]
    if (customVal) return customVal
    const k = (col.key || '').toLowerCase()
    const l = (col.label || '').toLowerCase()
    if (!k.includes('part') && !l.includes('part') && !k.includes('po') && !l.includes('po')) {
      return String(rIdx + 1)
    }
    return ''
  }
  if (role === 'description') {
    return item.description
  }
  if (role === 'quantity') {
    return item.quantity
  }
  if (role === 'unit') {
    return item.unit ?? item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''
  }
  if (role === 'unit_price') {
    const p = Number(item.unitPrice)
    return Number.isFinite(p) ? formatMoneyPlain(p, _currency) : item.unitPrice
  }
  if (role === 'discount') {
    if (item.discount !== undefined && item.discount !== null) {
      return item.discount ? (item.discount.endsWith('%') ? item.discount : `${item.discount}%`) : ''
    }
    return item.customColumns?.[col.key] ?? item.customColumns?.[col.id] ?? ''
  }
  if (role === 'total') {
    try { return formatMoneyPlain(calculateLineAmount(item, _currency), _currency) }
    catch { return '0' }
  }
  if (role === 'tax_rate') return getLineTaxRateLabel(item, invoiceRate)
  if (role === 'tax_amount') {
    try { return formatMoneyPlain(calculateLineTaxAmount(item, invoiceRate, _currency), _currency) }
    catch { return '0' }
  }
  return item.customColumns?.[col.key] || item.customColumns?.[col.id] || ''
}

function AutoFitTemplateField({
  slot,
  val,
  templatePreviewScale,
  templateTextColor,
}: {
  slot: TemplateSlotMapping
  val: string
  templatePreviewScale: number
  templateTextColor: string
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const textRef = useRef<HTMLSpanElement | null>(null)
  const [isOverflowing, setIsOverflowing] = useState(false)

  const isNumeric = isNumericTemplateField(slot)
  const typography = resolveTemplateFieldTypography(slot.typography, isNumeric)
  const slotRole = slot.role?.toLowerCase() || ''
  const slotLabel = slot.label?.toLowerCase() || ''
  const isMultiline =
    val.includes('\n') ||
    ['notes', 'body', 'message', 'letter', 'content'].includes(slotRole) ||
    ['body', 'message', 'letter', 'content', 'paragraph', 'notes', 'sign', 'signatory', 'valediction', 'regards'].some((term) =>
      slotLabel.includes(term),
    )

  useLayoutEffect(() => {
    const container = containerRef.current
    const textEl = textRef.current
    if (!container || !textEl) return

    if (isMultiline) {
      setIsOverflowing(false)
      return
    }

    const availableWidth = container.clientWidth
    const contentWidth = textEl.scrollWidth

    if (availableWidth > 0 && contentWidth > availableWidth) {
      // Content exceeds box: expand strictly rightward at full font size without scaling
      setIsOverflowing(true)
    } else {
      setIsOverflowing(false)
    }
  }, [
    val,
    typography.fontSize,
    typography.fontWeight,
    typography.align,
    templatePreviewScale,
    slot.targetBox.width,
    isMultiline,
  ])

  // When overflowing, anchor to left so excess text extends rightward into margins without scaling down
  const justifyContent = isMultiline
    ? 'flex-start'
    : isOverflowing
      ? 'flex-start'
      : typography.align === 'center'
        ? 'center'
        : typography.align === 'right'
          ? 'flex-end'
          : 'flex-start'

  return (
    <div
      ref={containerRef}
      key={slot.id}
      className="template-live-field-overlay"
      style={{
        position: 'absolute',
        left: `${slot.targetBox.x}%`,
        top: `${slot.targetBox.y}%`,
        width: `${slot.targetBox.width}%`,
        height: `${slot.targetBox.height}%`,
        display: 'flex',
        alignItems: isMultiline ? 'flex-start' : 'center',
        justifyContent,
        overflow: isMultiline ? 'hidden' : isOverflowing ? 'visible' : 'hidden',
        whiteSpace: isMultiline ? 'pre-wrap' : 'nowrap',
        wordBreak: isMultiline ? 'break-word' : undefined,
        textAlign: isMultiline ? typography.align : undefined,
        lineHeight: isMultiline ? 1.35 : undefined,
        fontFamily: 'var(--app-font-family, sans-serif)',
        fontSize: `${typography.fontSize * templatePreviewScale}px`,
        fontWeight: typography.fontWeight,
        '--template-field-font-size': `${typography.fontSize}px`,
        color: templateTextColor,
        pointerEvents: 'none',
        zIndex: 15,
      } as CSSProperties}
    >
      <span
        ref={textRef}
        style={{
          display: isMultiline ? 'block' : 'inline-block',
          width: isMultiline ? '100%' : undefined,
          whiteSpace: isMultiline ? 'pre-wrap' : 'nowrap',
          wordBreak: isMultiline ? 'break-word' : undefined,
        }}
      >
        {val}
      </span>
    </div>
  )
}

type Props = {
  details: InvoiceDetails
  items: LineItem[]
  documentKind: DocumentKind
  documentStatus: DocumentStatus
  voidReason: string | null
  totals: Totals
  currencyFormat: Intl.NumberFormat
  isPreviewExpanded: boolean
  onSetExpanded: (v: boolean) => void
  // Template view support
  previewMode: 'generated' | 'template'
  matchingTemplate: DocumentTemplate | null
  templateContent: DocumentTemplateContent | null
  templateLoading: boolean
  onNavigateTemplates: () => void
  companyLogo?: string
  companyLogoScale?: number
  onTableMeasurementsChange?: (measurement: TableHeightMeasurement | null) => void
  showAlignmentGuides?: boolean
  interactive?: boolean
  /** Render an off-screen A4 surface using print typography for capacity measurement. */
  printMeasure?: boolean
}

const A4_BASE_WIDTH_PX = 794

export default function InvoicePreview({
  details,
  items,
  documentKind,
  documentStatus,
  voidReason,
  totals,
  currencyFormat,
  isPreviewExpanded,
  onSetExpanded,
  previewMode,
  matchingTemplate,
  templateContent,
  templateLoading,
  onNavigateTemplates,
  companyLogo,
  companyLogoScale,
  onTableMeasurementsChange,
  showAlignmentGuides = false,
  interactive = true,
  printMeasure = false,
}: Props) {
  const activeLogo = details.companyLogo || companyLogo
  const activeScale = details.companyLogoScale ?? companyLogoScale ?? 100
  // One template-level color drives mapped field text, table text, and printed grid lines.
  const templateTextColor = resolveTemplateTextColor(matchingTemplate?.layoutPlan?.textColor)
  const templateColumnLabelColor = resolveTemplateColumnLabelColor(
    matchingTemplate?.layoutPlan?.columnLabelColor,
    matchingTemplate?.layoutPlan?.textColor,
  )
  // Alignment guides are an explicit, default-off editing aid. Read-only previews,
  // print, and PDF exports always render the clean document.
  const showTableGuides = showAlignmentGuides
  const tableOverlayRef = useRef<HTMLDivElement | null>(null)
  const standardPaperRef = useRef<HTMLElement | null>(null)
  const standardTopRef = useRef<HTMLDivElement | null>(null)
  const standardTableAreaRef = useRef<HTMLDivElement | null>(null)
  const standardTableRef = useRef<HTMLTableElement | null>(null)
  const standardBottomRef = useRef<HTMLDivElement | null>(null)
  const templateImageRef = useRef<HTMLImageElement | null>(null)
  const standardPreviewBaseWidthRef = useRef(0)
  const [expandedTemplateSize, setExpandedTemplateSize] = useState<{ width: number; height: number } | null>(null)
  const [templateCanvasWidth, setTemplateCanvasWidth] = useState<number>(0)
  const [standardPaperWidth, setStandardPaperWidth] = useState<number>(0)
  const standardA4Height = standardPaperWidth > 0 ? standardPaperWidth * (297 / 210) : 0
  const templatePreviewScale =
    templateCanvasWidth > 0 ? templateCanvasWidth / A4_BASE_WIDTH_PX : 1

  const measureExpandedTemplate = (image: HTMLImageElement) => {
    if (!image.naturalWidth || !image.naturalHeight) return
    const content = image.parentElement?.parentElement
    const maxWidth = Math.max(0, content?.clientWidth || window.innerWidth * 0.96)
    const scale = maxWidth / image.naturalWidth
    if (!Number.isFinite(scale) || scale <= 0) return
    const width = Math.round(image.naturalWidth * scale)
    const height = Math.round(image.naturalHeight * scale)
    setExpandedTemplateSize((previous) =>
      previous?.width === width && previous.height === height ? previous : { width, height },
    )
  }

  useLayoutEffect(() => {
    const paper = standardPaperRef.current
    if (!paper || previewMode !== 'generated') {
      paper?.style.removeProperty('--app-font-scale')
      return
    }
    const measure = () => {
      const width = paper.getBoundingClientRect().width
      if (width <= 0) return
      standardPreviewBaseWidthRef.current = width
      setStandardPaperWidth((previous) => (Math.abs(previous - width) > 1 ? width : previous))
      paper.style.removeProperty('--app-font-scale')
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(paper)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      paper.style.removeProperty('--app-font-scale')
    }
  }, [previewMode])

  useLayoutEffect(() => {
    if (previewMode !== 'template') return
    const image = templateImageRef.current
    const canvas = image?.parentElement
    if (!image || !canvas) return
    const measure = () => {
      const width = image.getBoundingClientRect().width || canvas.getBoundingClientRect().width
      if (width > 0) setTemplateCanvasWidth((previous) => (Math.abs(previous - width) > 1 ? width : previous))
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(image)
    observer?.observe(canvas)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [expandedTemplateSize, isPreviewExpanded, matchingTemplate?.id, previewMode, templateContent?.id])

  useLayoutEffect(() => {
    if (previewMode !== 'template' || !isPreviewExpanded) {
      setExpandedTemplateSize(null)
      return
    }
    const image = templateImageRef.current
    const content = image?.parentElement?.parentElement
    if (!image || !content) return
    const resize = () => measureExpandedTemplate(image)
    resize()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(content)
    window.addEventListener('resize', resize)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [isPreviewExpanded, matchingTemplate?.id, previewMode, templateContent?.id])

  useLayoutEffect(() => {
    const publish = (
      mode: TableHeightMeasurement['mode'],
      tableBodyHeight: number,
      rowElements: HTMLElement[],
    ) => {
      const scale = mode === 'template' && templatePreviewScale > 0 ? templatePreviewScale : 1
      onTableMeasurementsChange?.({
        mode,
        tableBodyHeight: tableBodyHeight / scale,
        rowHeights: rowElements.map((row) => row.getBoundingClientRect().height / scale),
        itemsSignature: getTableItemsSignature(items),
      })
    }

    const observedElements: Element[] = []
    let measure: (() => void) | null = null

    if (previewMode === 'template' && matchingTemplate?.layoutPlan?.tableLayout) {
      const overlay = tableOverlayRef.current
      const img = templateImageRef.current
      if (img) observedElements.push(img)
      if (overlay) {
        const rows = Array.from(
          overlay.querySelectorAll<HTMLElement>('.template-live-table-row'),
        )
        measure = () => publish('template', overlay.clientHeight, rows)
        observedElements.push(overlay, ...rows)
      }
    } else if (previewMode === 'generated') {
      const paper = standardPaperRef.current
      const top = standardTopRef.current
      const area = standardTableAreaRef.current
      const table = standardTableRef.current
      const bottom = standardBottomRef.current
      if (paper && top && area && table && bottom) {
        const rows = Array.from(table.querySelectorAll<HTMLElement>('tbody tr'))
        const head = table.tHead
        const marginTop = Number.parseFloat(window.getComputedStyle(table).marginTop) || 0
        measure = () => {
          const paperWidth = paper.getBoundingClientRect().width
          const a4HeightDisplay = paperWidth * (297 / 210)
          // Match the print layout's 12mm page padding so the capacity check
          // reflects the real A4 table area, not the smaller screen padding.
          const printPaddingDisplay = paperWidth * (12 / 210)
          const topHeight = top.getBoundingClientRect().height
          const bottomHeight = bottom.getBoundingClientRect().height
          const headHeight = head?.getBoundingClientRect().height || 0
          const availableDisplay = Math.max(
            0,
            a4HeightDisplay -
              printPaddingDisplay * 2 -
              topHeight -
              bottomHeight -
              headHeight -
              marginTop,
          )
          // Standard preview rows are real CSS pixels, not scaled with the
          // paper width, so do not apply the template preview scale here.
          publish('standard', availableDisplay, rows)
        }
        observedElements.push(paper, top, area, table, bottom, ...rows)
      }
    }

    if (!measure) {
      onTableMeasurementsChange?.(null)
      return
    }

    measure()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure?.())
    observedElements.forEach((element) => observer?.observe(element))
    window.addEventListener('resize', measure)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure!)
    }
  }, [
    details,
    documentKind,
    documentStatus,
    isPreviewExpanded,
    items,
    matchingTemplate?.id,
    matchingTemplate?.layoutPlan,
    onTableMeasurementsChange,
    previewMode,
    templateContent,
    templateLoading,
    templatePreviewScale,
    totals,
    voidReason,
  ])
  // If user selected "template" mode, render the uploaded document preview
  if (previewMode === 'template') {
    const templateView = (
      <div className={`template-view-paper${isPreviewExpanded ? ' template-preview-expanded' : ''}`}>
        <div className="template-view-header">
          <div>
            <strong>
              {matchingTemplate ? matchingTemplate.name : 'Uploaded Document'}
            </strong>{' '}
            {matchingTemplate && <span>· {matchingTemplate.fileName}</span>}
          </div>
        </div>

        <div className="template-view-content">
          {templateLoading ? (
            <div className="history-empty">Loading template document…</div>
          ) : templateContent ? (
            (() => {
              const previewImgSrc =
                matchingTemplate?.ocrData?.previewDataUrl ||
                (templateContent.mimeType !== 'application/pdf' ? templateContent.dataUrl : '')

              if (!previewImgSrc && templateContent.mimeType === 'application/pdf') {
                return (
                  <div
                    className={`template-pdf-preview-canvas${isPreviewExpanded ? ' is-expanded' : ''}`}
                    onClick={() => {
                      if (interactive && !isPreviewExpanded) onSetExpanded(true)
                    }}
                    style={{ cursor: interactive && !isPreviewExpanded ? 'zoom-in' : 'default' }}
                  >
                    <iframe
                      src={templateContent.dataUrl}
                      title={templateContent.name}
                      className="template-pdf-frame"
                    />
                    {interactive && !isPreviewExpanded && (
                      <button
                        type="button"
                        className="ocr-click-to-enlarge-hint"
                        onClick={() => onSetExpanded(true)}
                        title="Click to enlarge for detailed review"
                      >
                        <span>⛶</span>
                        <span>Click to Enlarge</span>
                      </button>
                    )}
                  </div>
                )
              }

              return (
                <div
                  className="template-printable-canvas"
                  style={{
                    position: 'relative',
                    width: isPreviewExpanded && expandedTemplateSize
                      ? `${expandedTemplateSize.width}px`
                      : '100%',
                    height: isPreviewExpanded && expandedTemplateSize
                      ? `${expandedTemplateSize.height}px`
                      : 'auto',
                    maxWidth: '100%',
                    background: '#ffffff',
                    boxShadow: '0 4px 18px rgba(0, 0, 0, 0.1)',
                    cursor: isPreviewExpanded ? 'default' : 'zoom-in',
                  }}
                  onClick={() => {
                    if (interactive && !isPreviewExpanded) onSetExpanded(true)
                  }}
                  onKeyDown={(event) => {
                    if (interactive && !isPreviewExpanded && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault()
                      onSetExpanded(true)
                    }
                  }}
                  role={interactive && !isPreviewExpanded ? 'button' : undefined}
                  tabIndex={interactive && !isPreviewExpanded ? 0 : undefined}
                  aria-label={interactive && !isPreviewExpanded ? 'Click to enlarge template preview' : undefined}
                >
                  <img
                    ref={templateImageRef}
                    src={previewImgSrc || templateContent.dataUrl}
                    alt={templateContent.name}
                    className="template-img-view"
                    onLoad={(event) => {
                      if (isPreviewExpanded) measureExpandedTemplate(event.currentTarget)
                      const imgWidth = event.currentTarget.getBoundingClientRect().width
                      if (imgWidth > 0) {
                        setTemplateCanvasWidth(imgWidth)
                      }
                      const overlay = tableOverlayRef.current
                      if (overlay && previewMode === 'template') {
                        const rows = Array.from(
                          overlay.querySelectorAll<HTMLElement>('.template-live-table-row'),
                        )
                        const scale = imgWidth > 0 ? imgWidth / A4_BASE_WIDTH_PX : 1
                        onTableMeasurementsChange?.({
                          mode: 'template',
                          tableBodyHeight: overlay.clientHeight / scale,
                          rowHeights: rows.map((r) => r.getBoundingClientRect().height / scale),
                          itemsSignature: getTableItemsSignature(items),
                        })
                      }
                    }}
                    style={{
                      width: '100%',
                      height: isPreviewExpanded && expandedTemplateSize ? '100%' : 'auto',
                      display: 'block',
                      userSelect: 'none',
                    }}
                  />

                  {/* Live Overlaid Mapped Fields */}
                  {matchingTemplate?.layoutPlan?.slots?.map((slot) => {
                    const val = getSlotPreviewValue(slot, details, totals, currencyFormat, documentKind)
                    if (!val) return null
                    return (
                      <AutoFitTemplateField
                        key={slot.id}
                        slot={slot}
                        val={val}
                        templatePreviewScale={templatePreviewScale}
                        templateTextColor={templateTextColor}
                      />
                    )
                  })}

                  {/* Live Overlaid Line Items Table — never rendered on letterhead */}
                  {documentKind !== 'other' && matchingTemplate?.layoutPlan?.tableLayout && (() => {
                    const table = matchingTemplate.layoutPlan!.tableLayout!
                    const headerTop = table.headerY ?? table.y ?? 0
                    const fixedHeaderPct = 3.3
                    let effectiveStartY = table.startY

                    // Dynamic Model: Fixed 37px (3.3%) Header & Row 1 flush anchor
                    // If legacy template had oversized header or startY > 3.4%, snap directly to headerTop + 3.3%
                    if (!effectiveStartY || table.headerHeight > 3.0 || (table.startY - headerTop > 3.4)) {
                      effectiveStartY = Number((headerTop + fixedHeaderPct).toFixed(2))
                    }

                    const maxAvailableHeightPct = Math.max(10, (table.endY ?? 70) - effectiveStartY)
                    const availHeightPx = (maxAvailableHeightPct / 100) * 1120

                    // Dynamic Auto-Fit: Calculate row units (each line = 37px unit)
                    const descCol = table.columns?.find(
                      (c) => (c.role || inferTableColumnRole(c.label, c.key)) === 'description',
                    )
                    const descColWidthPct = descCol?.widthPercent || 35
                    const tableWidthPx = 794 * ((table.width ?? 84) / 100)
                    const colWidthPx = tableWidthPx * (descColWidthPct / 100)
                    // Strict text wrap model matching preview column (max ~28 characters per line)
                    const charsPerLine = Math.min(28, Math.max(15, Math.floor((colWidthPx - 16) / 8.5)))

                    const getLineUnits = (text: string): number => {
                      if (!text || text.trim().length === 0) return 1
                      const paragraphs = text.split(/\r?\n/)
                      let totalLines = 0
                      for (const para of paragraphs) {
                        if (para.length === 0) {
                          totalLines += 1
                        } else {
                          const words = para.split(/\s+/)
                          let currentLineLen = 0
                          let paraLines = 1
                          for (const word of words) {
                            if (currentLineLen === 0) {
                              currentLineLen = word.length
                            } else if (currentLineLen + 1 + word.length <= charsPerLine) {
                              currentLineLen += 1 + word.length
                            } else {
                              paraLines += 1
                              currentLineLen = word.length
                            }
                          }
                          totalLines += paraLines
                        }
                      }
                      return Math.max(1, totalLines)
                    }

                    // No auto-shrinking to accommodate overflow: rows maintain true physical size
                    const scaleFactor = 1.0
                    const totalTableHeight = availHeightPx
                    const effectiveTableHeightPct = maxAvailableHeightPct

                    const fullTableEndY =
                      table.endY ??
                      (table.y !== undefined && table.height !== undefined ? table.y + table.height : 70)
                    const fullTableHeightPct = Math.max(10, fullTableEndY - headerTop)

                    // Printed grid is a document feature, independent of the blue editing
                    // guides. It follows the saved column positions and actual row heights.
                    const printedGrid = resolveTemplateTableGrid(table.grid)
                    const printedColumnBoundaries: number[] = []
                    let printedColumnCursor = 0
                    table.columns.slice(0, -1).forEach((column) => {
                      printedColumnCursor += column.widthPercent
                      printedColumnBoundaries.push(printedColumnCursor)
                    })
                    const printedHeaderHeightPct = Math.max(0, effectiveStartY - headerTop)

                    return (
                      <>
                        {/* Overall Drawn Table Boundary Outline (editor guide) */}
                        <div
                          className="template-drawn-table-outline"
                          style={{
                            display: showTableGuides ? 'block' : 'none',
                            position: 'absolute',
                            left: `${table.x ?? 8}%`,
                            top: `${headerTop}%`,
                            width: `${table.width ?? 84}%`,
                            height: `${fullTableHeightPct}%`,
                            border: '2px solid #2563eb',
                            boxSizing: 'border-box',
                            pointerEvents: 'none',
                            zIndex: 14,
                          }}
                        >
                          {/* Header region outline (top 37px / 3.3%) */}
                          <div
                            style={{
                              position: 'absolute',
                              left: 0,
                              top: 0,
                              width: '100%',
                              height: `${Math.min(100, (fixedHeaderPct / fullTableHeightPct) * 100)}%`,
                              borderBottom: '2px dashed #2563eb',
                              backgroundColor: 'rgba(37, 99, 235, 0.08)',
                              boxSizing: 'border-box',
                            }}
                          >
                            <span
                              style={{
                                position: 'absolute',
                                top: '2px',
                                right: '4px',
                                fontSize: '9px',
                                fontWeight: 700,
                                color: '#2563eb',
                                textTransform: 'uppercase',
                                letterSpacing: '0.5px',
                              }}
                            >
                              Header (37px)
                            </span>
                          </div>
                          <span
                            style={{
                              position: 'absolute',
                              bottom: '2px',
                              right: '4px',
                              fontSize: '9px',
                              fontWeight: 700,
                              color: '#2563eb',
                              textTransform: 'uppercase',
                              letterSpacing: '0.5px',
                            }}
                          >
                            Table Boundary Limit
                          </span>
                        </div>

                        {/* Optional printed column labels for blank stationery */}
                        {printedGrid.enabled &&
                          printedGrid.columnLabels &&
                          printedHeaderHeightPct > 0 && (
                            <div
                              className="template-print-column-labels"
                              style={{
                                position: 'absolute',
                                left: `${table.x ?? 8}%`,
                                top: `${headerTop}%`,
                                width: `${table.width ?? 84}%`,
                                height: `${printedHeaderHeightPct}%`,
                                display: 'flex',
                                alignItems: 'center',
                                overflow: 'hidden',
                                pointerEvents: 'none',
                                zIndex: 15,
                                color: templateTextColor,
                              }}
                            >
                              {table.columns.map((col) => {
                                const typography = resolveTemplateColumnTypography(col)
                                const role = col.role || inferTableColumnRole(col.label, col.key)
                                const headerLabel = formatTableColumnHeader(
                                  col.label,
                                  role,
                                  details.currency,
                                  details.showCurrencySymbol !== false,
                                )
                                return (
                                  <div
                                    key={`printed-column-label-${col.id}`}
                                    className="template-print-column-label"
                                    style={{
                                      width: `${col.widthPercent}%`,
                                      padding: `0 ${4 * templatePreviewScale}px`,
                                      boxSizing: 'border-box',
                                      overflow: 'hidden',
                                      whiteSpace: 'nowrap',
                                      textOverflow: 'ellipsis',
                                      textAlign: 'center',
                                      color: templateColumnLabelColor,
                                      fontSize: `${typography.fontSize * templatePreviewScale}px`,
                                      fontWeight: typography.fontWeight,
                                      lineHeight: 1.1,
                                      '--template-cell-font-size': `${typography.fontSize}px`,
                                    } as CSSProperties}
                                  >
                                    {headerLabel}
                                  </div>
                                )
                              })}
                            </div>
                          )}

                        {/* Live Overlaid Line Items Table */}
                        <div
                          ref={tableOverlayRef}
                          className="template-live-table-overlay"
                          style={{
                            position: 'absolute',
                            left: `${table.x ?? 8}%`,
                            top: `${effectiveStartY}%`,
                            width: `${table.width ?? 84}%`,
                            height: `${maxAvailableHeightPct}%`,
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'visible',
                            pointerEvents: 'none',
                            zIndex: 15,
                            border: showTableGuides ? '2px solid #2563eb' : '2px solid transparent',
                            boxSizing: 'border-box',
                          }}
                        >
                          {items.map((item, rIdx) => {
                            return (
                              <div
                                key={item.id || rIdx}
                                className="template-live-table-row"
                                style={{
                                  width: '100%',
                                  minHeight: `${37 * templatePreviewScale}px`,
                                  flex: '0 0 auto',
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  position: 'relative',
                                  boxSizing: 'border-box',
                                  padding: '0',
                                  margin: '0',
                                  borderBottom: showTableGuides ? '1.5px solid #2563eb' : '1.5px solid transparent',
                                  backgroundColor: showTableGuides
                                    ? rIdx % 2 === 0
                                      ? 'rgba(37, 99, 235, 0.04)'
                                      : 'rgba(37, 99, 235, 0.09)'
                                    : 'transparent',
                                }}
                              >
                                {printedGrid.enabled &&
                                  (printedGrid.columnLines ||
                                    printedGrid.rowLines ||
                                    (printedGrid.headerLine && rIdx === 0)) && (
                                    /* SVG strokes preserve hairline widths in PDF; CSS borders/backgrounds snap to 1 px. */
                                    <svg
                                      className="template-print-grid"
                                      aria-hidden="true"
                                      style={{
                                        position: 'absolute',
                                        top: 0,
                                        left: 0,
                                        width: '100%',
                                        height: '100%',
                                        overflow: 'visible',
                                        pointerEvents: 'none',
                                      }}
                                    >
                                      {printedGrid.columnLines && (
                                        <>
                                          <line
                                            x1={0}
                                            y1={0}
                                            x2={0}
                                            y2="100%"
                                            stroke={templateTextColor}
                                            strokeWidth={printedGrid.width}
                                          />
                                          {printedColumnBoundaries.map((boundary, boundaryIndex) => (
                                            <line
                                              key={`printed-grid-column-${boundaryIndex}`}
                                              x1={`${boundary}%`}
                                              y1={0}
                                              x2={`${boundary}%`}
                                              y2="100%"
                                              stroke={templateTextColor}
                                              strokeWidth={printedGrid.width}
                                            />
                                          ))}
                                          <line
                                            x1="100%"
                                            y1={0}
                                            x2="100%"
                                            y2="100%"
                                            stroke={templateTextColor}
                                            strokeWidth={printedGrid.width}
                                          />
                                        </>
                                      )}
                                      {printedGrid.rowLines && (
                                        <line
                                          x1={0}
                                          y1="100%"
                                          x2="100%"
                                          y2="100%"
                                          stroke={templateTextColor}
                                          strokeWidth={printedGrid.width}
                                        />
                                      )}
                                      {printedGrid.headerLine && rIdx === 0 && (
                                        <line
                                          x1={0}
                                          y1={0}
                                          x2="100%"
                                          y2={0}
                                          stroke={templateTextColor}
                                          strokeWidth={printedGrid.width}
                                        />
                                      )}
                                    </svg>
                                  )}
                                {table.columns.map((col, cIdx) => {
                                  const val = getColumnPreviewValue(col, item, rIdx, details.currency, details.taxRate)
                                  const typography = resolveTemplateColumnTypography(col)
                                  return (
                                    <div
                                      key={col.id}
                                      className="template-live-table-cell"
                                      style={{
                                        width: `${col.widthPercent}%`,
                                        wordBreak: 'break-word',
                                        whiteSpace: 'pre-wrap',
                                        lineHeight: 1.3,
                                        fontSize: `${typography.fontSize * templatePreviewScale}px`,
                                        fontWeight: typography.fontWeight,
                                        '--template-cell-font-size': `${typography.fontSize}px`,
                                        color: templateTextColor,
                                        padding: `${6 * templatePreviewScale}px ${4 * templatePreviewScale}px`,
                                        textAlign: typography.align,
                                        boxSizing: 'border-box',
                                        borderRight:
                                          cIdx < table.columns.length - 1
                                            ? `1px ${showTableGuides ? 'dashed #3b82f6' : 'solid transparent'}`
                                            : 'none',
                                      } as CSSProperties}
                                    >
                                      {val}
                                    </div>
                                  )
                                })}
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )
                  })()}
                  {interactive && !isPreviewExpanded && (
                    <button
                      type="button"
                      className="ocr-click-to-enlarge-hint"
                      onClick={(event) => {
                        event.stopPropagation()
                        onSetExpanded(true)
                      }}
                      title="Click to enlarge for detailed review"
                    >
                      <span>⛶</span>
                      <span>Click to Enlarge</span>
                    </button>
                  )}
                </div>
              )
            })()
          ) : (
            <div className="template-view-empty">
              <div className="empty-icon">▧</div>
              <strong>
                No {documentKind === 'commercial' ? 'invoice' : documentKind === 'proforma' ? 'proforma' : 'letterhead'} template uploaded yet
              </strong>
              <p>
                Upload your official company document or existing layout in Templates. You'll be
                able to preview it here, and our next AI step will automatically map your fields onto
                it.
              </p>
              <button
                className="secondary-button"
                type="button"
                onClick={onNavigateTemplates}
              >
                Go to Templates ↗
              </button>
            </div>
          )}
        </div>
      </div>
    )

    if (isPreviewExpanded) {
      return (
        <div
          className="invoice-preview-backdrop"
          role="dialog"
          aria-modal={true}
          aria-label="Enlarged template preview"
          onClick={(event) => {
            if (event.target === event.currentTarget) onSetExpanded(false)
          }}
        >
          <button className="preview-close-button" onClick={() => onSetExpanded(false)}>
            Close preview <span aria-hidden="true">×</span>
          </button>
          {templateView}
        </div>
      )
    }

    return <div className="invoice-preview-container">{templateView}</div>
  }

  // Default: generated paper layout
  const paperContent = (
    <article
      ref={standardPaperRef}
      className={`invoice-paper${printMeasure ? ' print-measure' : isPreviewExpanded ? ' print-measure invoice-paper-enlarged' : interactive ? ' invoice-paper-interactive invoice-paper-grow' : ''}`}
      style={
        !isPreviewExpanded && interactive && standardA4Height > 0
          ? ({
              minHeight: `${standardA4Height}px`,
              '--invoice-paper-padding': `${standardPaperWidth * (12 / 210)}px`,
            } as CSSProperties)
          : undefined
      }
      aria-label={documentKind === 'proforma' ? 'Pro forma invoice preview' : 'Invoice preview'}
      role={interactive && !isPreviewExpanded ? 'button' : undefined}
      tabIndex={interactive && !isPreviewExpanded ? 0 : undefined}
      onClick={() => {
        if (interactive && !isPreviewExpanded) onSetExpanded(true)
      }}
      onKeyDown={(event) => {
        if (interactive && !isPreviewExpanded && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onSetExpanded(true)
        }
      }}
    >
      <div className="invoice-paper-fixed-top" ref={standardTopRef}>
      <div className="invoice-paper-header">
        <div>
          {activeLogo ? (
            <div
              className="preview-brand-mark custom-logo"
              style={{
                '--print-logo-height': `${Math.round(38 * (activeScale / 100))}px`,
                '--print-logo-max-width': `${Math.round(200 * (activeScale / 100))}px`,
                width: 'auto',
                height: `${Math.round(38 * (activeScale / 100))}px`,
                maxWidth: `${Math.round(200 * (activeScale / 100))}px`,
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                marginBottom: '10px',
              } as CSSProperties}
            >
              <img
                src={activeLogo}
                alt={details.companyName || 'Company logo'}
                style={{
                  height: '100%',
                  width: 'auto',
                  maxWidth: '100%',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </div>
          ) : null}
          <h2>{details.companyName || 'Your business'}</h2>
          {details.companyAddress && <p>{details.companyAddress}</p>}
          {(details.companyEmail || details.companyPhone) && (
            <p>{[details.companyEmail, details.companyPhone].filter(Boolean).join(' · ')}</p>
          )}
          {documentKind !== 'other' && (details.companyTaxId || details.companyRegistrationNumber) && (
            <p>
              {[
                details.companyTaxId ? `${details.taxLabel || 'Tax'} ID: ${details.companyTaxId}` : '',
                details.companyRegistrationNumber ? `Reg. no.: ${details.companyRegistrationNumber}` : '',
              ].filter(Boolean).join(' · ')}
            </p>
          )}
          {documentKind === 'other' && details.showRegistrationNumber === true && details.companyRegistrationNumber && (
            <p>Reg. no.: {details.companyRegistrationNumber}</p>
          )}
        </div>
        <div className="invoice-heading">
          {documentKind !== 'other' && (
            <span>{documentKind === 'proforma' ? 'PRO FORMA INVOICE' : 'INVOICE'}</span>
          )}
          {documentStatus === 'draft' && (
            <em className="printed-draft">
              {documentKind === 'other'
                ? 'DRAFT · NOT ISSUED'
                : 'DRAFT · NOT ISSUED · NO OFFICIAL NUMBER'}
            </em>
          )}
          {documentStatus === 'void' && (
            <em className="printed-void">
              VOID{documentKind === 'other' ? '' : ` · ${details.invoiceNumber}`}
            </em>
          )}
        </div>
      </div>
      {documentKind !== 'other' && (
        <div className="invoice-bill-row">
          <div className="bill-to">
            <span>BILL TO</span>
            <strong>{details.customerName || 'Customer name'}</strong>
            {details.customerId && <p>Customer ID: {details.customerId}</p>}
            {details.customerAddress && <p>{details.customerAddress}</p>}
            {details.customerEmail && <p>{details.customerEmail}</p>}
            {details.customerPhone && <p>{details.customerPhone}</p>}
            {details.customerTaxId && <p>Tax ID: {details.customerTaxId}</p>}
            {details.shippingAddress && (
              <div className="invoice-ship-to">
                <span>SHIP TO</span>
                <p>{details.shippingAddress}</p>
              </div>
            )}
          </div>
          <div className="invoice-reference">
            <div>
              <span>{documentKind === 'proforma' ? 'PRO FORMA INVOICE NUMBER' : 'INVOICE NUMBER'}</span>
              <strong>{details.invoiceNumber || 'Assigned when issued'}</strong>
            </div>
            <div>
              <span>ISSUE DATE</span>
              <strong>
                {details.issueDate
                  ? new Date(`${details.issueDate}T00:00:00`).toLocaleDateString()
                  : '—'}
              </strong>
            </div>
            {details.supplyDate && (
              <div>
                <span>{documentKind === 'proforma' ? 'EXPECTED SUPPLY' : 'DATE OF SUPPLY'}</span>
                <strong>{new Date(`${details.supplyDate}T00:00:00`).toLocaleDateString()}</strong>
              </div>
            )}
            {details.dueDate && (
              <div>
                <span>DUE DATE</span>
                <strong>
                  {new Date(`${details.dueDate}T00:00:00`).toLocaleDateString()}
                </strong>
              </div>
            )}
            {details.validUntilDate && (
              <div>
                <span>VALID UNTIL</span>
                <strong>
                  {new Date(`${details.validUntilDate}T00:00:00`).toLocaleDateString()}
                </strong>
              </div>
            )}
            {details.purchaseOrderNumber && (
              <div>
                <span>PO / REFERENCE</span>
                <strong>{details.purchaseOrderNumber}</strong>
              </div>
            )}
          </div>
        </div>
      )}
      {documentKind === 'other' && (
        <div className="letterhead-recipient-details">
          <div className="letterhead-recipient-block">
            <span className="letterhead-recipient-label">TO:</span>
            {details.customerName && (
              <strong className="letterhead-recipient-name">{details.customerName}</strong>
            )}
            {details.customerAddress && (
              <div className="letterhead-recipient-address">{details.customerAddress}</div>
            )}
            {details.customerPhone && <div>{details.customerPhone}</div>}
            {details.customerEmail && <div>{details.customerEmail}</div>}
          </div>
          {details.issueDate && (
            <div className="letterhead-recipient-date">
              Date:{' '}
              {new Date(`${details.issueDate}T00:00:00`).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          )}
        </div>
      )}
      </div>
{documentKind === 'other' ? (
        <div
          className="letterhead-standard-content"
          style={{
            padding: '24px 0',
            minHeight: '380px',
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {details.purchaseOrderNumber && (
            <div
              style={{
                marginBottom: '22px',
                fontWeight: 700,
                fontSize: '15px',
                color: '#0f172a',
                textAlign: 'center',
              }}
            >
              {details.purchaseOrderNumber}
            </div>
          )}
          <div
            style={{
              fontSize: '14px',
              lineHeight: 1.75,
              color: '#1e293b',
              whiteSpace: 'pre-wrap',
              minHeight: '240px',
              flex: 1,
              overflow: 'hidden',
            }}
          >
            {details.notes || (documentStatus === 'draft' ? 'Your letter content will appear here.' : '')}
          </div>
          <div style={{ marginTop: 'auto', paddingTop: '16px' }}>
            <div
              style={{
                whiteSpace: 'pre-wrap',
                color: '#334155',
                fontSize: '14px',
                lineHeight: 1.6,
              }}
            >
              {details.deliveryTerms || (documentStatus === 'draft' ? 'Sincerely,' : '')}
            </div>
          </div>
        </div>
      ) : (
        <>
      <div className="invoice-paper-table-area" ref={standardTableAreaRef}>
      <table className={`preview-items ${details.showUnitColumn ? 'has-unit-col' : ''} ${details.showDiscountColumn ? 'has-disc-col' : ''} ${details.showTaxColumn === false ? 'no-tax-col' : ''}`} ref={standardTableRef}>
        <thead>
          <tr>
            <th style={{ textAlign: 'center' }}>DESCRIPTION</th>
            <th style={{ textAlign: 'center' }}>QTY</th>
            {details.showUnitColumn && <th style={{ textAlign: 'center' }}>UNIT</th>}
            <th style={{ textAlign: 'center' }}>
              {formatTableColumnHeader('UNIT PRICE', 'unit_price', details.currency, details.showCurrencySymbol !== false)}
            </th>
            {details.showDiscountColumn && <th style={{ textAlign: 'center' }}>DISC %</th>}
            {details.showTaxColumn !== false && <th style={{ textAlign: 'center' }}>TAX</th>}
            <th style={{ textAlign: 'center' }}>
              {formatTableColumnHeader('AMOUNT', 'total', details.currency, details.showCurrencySymbol !== false)}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>{item.description || 'Item description'}</td>
              <td>{item.quantity || '0'}</td>
              {details.showUnitColumn && <td style={{ textAlign: 'center' }}>{item.unit || '—'}</td>}
              <td>{formatMoneyPlain(Number(item.unitPrice) || 0, details.currency)}</td>
              {details.showDiscountColumn && (
                <td className={item.discount ? 'amount-discount' : undefined} style={{ textAlign: 'center' }}>
                  {item.discount ? (item.discount.endsWith('%') ? item.discount : `${item.discount}%`) : '—'}
                </td>
              )}
              {details.showTaxColumn !== false && <td>{getLineTaxRateLabel(item, details.taxRate)}</td>}
              <td>
                {formatMoneyPlain(calculateLineAmount(item, details.currency), details.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div className="invoice-paper-fixed-bottom" ref={standardBottomRef}>
      <div className="preview-totals">
        <div>
          <span>Subtotal</span>
          <strong>{currencyFormat.format(totals.subtotal)}</strong>
        </div>
        {Boolean(totals.discountAmount && totals.discountAmount > 0) && (
          <div>
            <span>Discount {details.discountType === 'percent' && details.discountValue ? `(${details.discountValue}%)` : ''}</span>
            <strong className="amount-discount">−{currencyFormat.format(totals.discountAmount ?? 0)}</strong>
          </div>
        )}
        {Boolean(totals.shippingAmount && totals.shippingAmount > 0) && (
          <div>
            <span>Shipping / Handling</span>
            <strong>+{currencyFormat.format(totals.shippingAmount ?? 0)}</strong>
          </div>
        )}
        {(totals.taxBreakdown?.length ? totals.taxBreakdown : [{ category: 'taxable' as const, rate: details.taxRate || '0', base: totals.subtotal, tax: totals.tax }]).map((entry, index) => {
          const label = entry.category === 'exempt'
            ? `Exempt supplies · ${currencyFormat.format(entry.base)}`
            : entry.category === 'zero_rated'
              ? `Zero-rated supplies · ${currencyFormat.format(entry.base)}`
              : `${details.taxLabel || 'Tax'} (${entry.rate}%) · base ${currencyFormat.format(entry.base)}`
          return (
            <div key={`${entry.category}-${entry.rate}-${index}`}>
              <span>{documentKind === 'proforma' ? 'Estimated ' : ''}{label}</span>
              <strong>{currencyFormat.format(entry.tax)}</strong>
            </div>
          )
        })}
        <div className="grand-total">
          <span>{documentKind === 'proforma' ? 'Estimated total' : 'Total'}</span>
          <strong>{currencyFormat.format(totals.total)}</strong>
        </div>
        {documentKind !== 'proforma' && Boolean(totals.amountPaid && totals.amountPaid > 0) && (
          <>
            <div>
              <span>Amount paid / Deposit</span>
              <strong className="amount-paid">−{currencyFormat.format(totals.amountPaid ?? 0)}</strong>
            </div>
            <div className="grand-total balance-due-row" style={{ marginTop: '6px', paddingTop: '6px' }}>
              <span className="balance-due-label">Balance due</span>
              <strong className="balance-due-amount">{currencyFormat.format(totals.balanceDue ?? (totals.total - (totals.amountPaid ?? 0)))}</strong>
            </div>
          </>
        )}
      </div>
      {(details.paymentTerms || details.paymentMethod || details.paymentInstructions || details.deliveryTerms) && (
        <div className="invoice-payment-details">
          {details.paymentTerms && <p><strong>Payment terms:</strong> {details.paymentTerms}</p>}
          {details.paymentMethod && <p><strong>Payment method:</strong> {details.paymentMethod}</p>}
          {details.paymentInstructions && <p><strong>Payment instructions:</strong> {details.paymentInstructions}</p>}
          {details.deliveryTerms && <p><strong>Delivery / fulfillment:</strong> {details.deliveryTerms}</p>}
        </div>
      )}
      {details.notes && (
        <div className="preview-notes">
          <span>NOTES</span>
          <p>{details.notes}</p>
        </div>
      )}
      {documentStatus === 'void' && voidReason && (
        <div className="preview-notes">
          <span>VOID REASON</span>
          <p>{voidReason}</p>
        </div>
      )}
      </div>
        </>
      )}
      {interactive && !isPreviewExpanded && (
        <button
          type="button"
          className="ocr-click-to-enlarge-hint"
          onClick={(event) => {
            event.stopPropagation()
            onSetExpanded(true)
          }}
          title="Click to enlarge for detailed review"
        >
          <span>⛶</span>
          <span>Click to Enlarge</span>
        </button>
      )}
    </article>
  )

  if (isPreviewExpanded) {
    return (
      <div
        className="invoice-preview-backdrop"
        role="dialog"
        aria-modal={true}
        aria-label="Enlarged invoice preview"
        onClick={(event) => {
          if (event.target === event.currentTarget) onSetExpanded(false)
        }}
      >
        <button className="preview-close-button" onClick={() => onSetExpanded(false)}>
          Close preview <span aria-hidden="true">×</span>
        </button>
        {paperContent}
      </div>
    )
  }

  return <div className="invoice-preview-container">{paperContent}</div>
}
