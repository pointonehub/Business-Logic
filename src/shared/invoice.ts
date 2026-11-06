import { POPULAR_CURRENCIES, WORLD_CURRENCIES } from './currencies'

export type DocumentKind = 'proforma' | 'commercial' | 'other'
export type DocumentStatus = 'draft' | 'issued' | 'void'
export type TemplateKind = DocumentKind

export type OcrBoundingBox = {
  x: number // percentage 0 - 100 relative to page width
  y: number // percentage 0 - 100 relative to page height
  width: number // percentage 0 - 100
  height: number // percentage 0 - 100
  isTable?: boolean
}

export type OcrDetectedBlock = {
  id: string
  text: string
  confidence: number
  box: OcrBoundingBox
}

export type TemplateOcrResult = {
  templateId: string
  imageWidth: number
  imageHeight: number
  blocks: OcrDetectedBlock[]
  openCvBoxes?: OcrBoundingBox[]
  tableBoundary?: OcrBoundingBox
  scannedAt: string
  previewDataUrl?: string
}

export type SemanticSlotRole =
  | 'invoice_number'
  | 'issue_date'
  | 'due_date'
  | 'customer_name'
  | 'customer_address'
  | 'customer_email'
  | 'customer_phone'
  | 'customer_tax_id'
  | 'customer_id'
  | 'po_number'
  | 'company_name'
  | 'company_address'
  | 'company_email'
  | 'company_phone'
  | 'company_tax_id'
  | 'company_registration_number'
  | 'shipping_address'
  | 'shipping_name'
  | 'shipping_phone'
  | 'shipping_email'
  | 'supply_date'
  | 'currency'
  | 'valid_until_date'
  | 'payment_terms'
  | 'payment_instructions'
  | 'delivery_terms'
  | 'subtotal'
  | 'discount'
  | 'shipping'
  | 'tax'
  | 'tax_rate'
  | 'total'
  | 'amount_in_words'
  | 'amount_paid'
  | 'balance_due'
  | 'notes'
  | 'payment_method'
  | 'checkbox'
  | 'custom'
  | 'manual_value'
  | (string & {})

export type TemplateTextAlign = 'left' | 'center' | 'right'
export type TemplateFontWeight = 400 | 500 | 600 | 700

export type TemplateTypography = {
  /** Font size in document pixels. */
  fontSize?: number
  /** Font weight used for the rendered value. */
  fontWeight?: TemplateFontWeight
  /** Horizontal alignment inside the mapped box or table column. */
  align?: TemplateTextAlign
}

export type ResolvedTemplateTypography = {
  fontSize: number
  fontWeight: TemplateFontWeight
  align: TemplateTextAlign
}

export type TemplateSlotMapping = {
  id: string
  role: SemanticSlotRole
  label: string
  targetBox: OcrBoundingBox
  anchorBox?: OcrBoundingBox
  placement?: 'below' | 'right' | 'left_checkbox' | 'table_column'
  group?: string
  /** Optional per-field typography overrides. */
  typography?: TemplateTypography
}

export type TableColumnRole =
  | 'description'
  | 'quantity'
  | 'unit'
  | 'unit_price'
  | 'discount'
  | 'total'
  | 'tax_rate'
  | 'tax_amount'
  | 'item_no'
  | 'custom'

export type TableColumnMapping = {
  id: string
  key: 'item_no' | 'description' | 'quantity' | 'unit_price' | 'total' | string
  label: string
  xPercent: number
  widthPercent: number
  role?: TableColumnRole
  /** Optional per-column typography overrides. */
  typography?: TemplateTypography
}

export function inferTableColumnRole(label: string, key?: string): TableColumnRole {
  const l = (label || '').toLowerCase().trim()
  const k = (key || '').toLowerCase().trim()
  const text = `${l} ${k}`

  if (/\b(discount|disc|rebate)\b/.test(text)) return 'discount'

  if (/\b(vat|tax)\b/.test(text)) {
    if (/\b(rate|percent|percentage)\b|%/.test(text)) return 'tax_rate'
    return 'tax_amount'
  }

  // Line total / amount / net value / extended / charges
  if (
    text.includes('net value') ||
    text.includes('line total') ||
    text.includes('ext price') ||
    text.includes('ext.') ||
    text.includes('extended') ||
    text.includes('charges') ||
    text.includes('total') ||
    text.includes('amount') ||
    text.includes('value')
  ) {
    if ((text.includes('unit') || text.includes('rate')) && !text.includes('total') && !text.includes('net value')) {
      return 'unit_price'
    }
    return 'total'
  }

  // Unit price / Rate / Net Price / Tariff / Cost
  if (
    text.includes('unit price') ||
    text.includes('net price') ||
    text.includes('price') ||
    text.includes('rate') ||
    text.includes('cost') ||
    text.includes('tariff')
  ) {
    return 'unit_price'
  }

  // Unit of Measure (UOM)
  if (
    /\b(uom|u\/m|unit of measure|measure)\b/i.test(text) ||
    (/\bunit\b/i.test(text) && !text.includes('price') && !text.includes('rate') && !text.includes('cost'))
  ) {
    return 'unit'
  }

  // Quantity / Hours / Units / Count
  if (
    text.includes('qty') ||
    text.includes('quantity') ||
    text.includes('hours') ||
    text.includes('hrs') ||
    text.includes('units') ||
    text.includes('count')
  ) {
    return 'quantity'
  }

  // Description / Details / Particulars
  if (
    text.includes('description') ||
    text.includes('particular') ||
    text.includes('item') ||
    text.includes('detail') ||
    text.includes('service') ||
    text.includes('product') ||
    text.includes('fitment')
  ) {
    return 'description'
  }

  // Item number / Serial number / Row index
  if (
    !text.includes('part') &&
    !text.includes('p.o') &&
    !text.includes('po ') &&
    (text.includes('item_no') ||
      text.includes('s/n') ||
      text.includes('serial') ||
      text.includes('item #') ||
      text === '#' ||
      text === 'no.' ||
      text === 'no' ||
      text === 's/no')
  ) {
    return 'item_no'
  }

  return 'custom'
}

/** Money columns whose header should carry the document currency. */
export function isMoneyTableColumn(role: string): boolean {
  return role === 'unit_price' || role === 'total' || role === 'tax_amount'
}

const CURRENCY_HEADER_TOKENS = new Set(
  [...POPULAR_CURRENCIES, ...WORLD_CURRENCIES]
    .flatMap((currency) => [currency.code.toUpperCase(), currency.symbol.toUpperCase()])
    .filter(Boolean),
)

function stripTrailingCurrencyLabel(label: string): string {
  const match = /\s*\(([^)]*)\)\s*$/.exec(label)
  if (!match) return label.trim()
  const token = match[1].trim().toUpperCase()
  const isCurrencyToken = CURRENCY_HEADER_TOKENS.has(token) || /^[A-Z]{1,2}\$$/.test(token)
  return isCurrencyToken ? label.slice(0, match.index).trim() : label.trim()
}

/**
 * Add the document currency to money-column headers, or remove it when the
 * "Show currency symbol" toggle is off. Existing currency placeholders such as
 * "(₦)" or "(NGN)" are replaced rather than duplicated.
 */
export function formatTableColumnHeader(
  label: string,
  role: string,
  currency: string,
  showCurrency: boolean,
): string {
  if (!isMoneyTableColumn(role)) return label
  const base = stripTrailingCurrencyLabel(label)
  if (!showCurrency) return base
  const code = (currency || '').toUpperCase().trim()
  if (!code) return base
  return `${base} (${code})`
}

export const TEMPLATE_FONT_SIZE_MIN = 8
export const TEMPLATE_FONT_SIZE_MAX = 18

const TEMPLATE_FONT_WEIGHTS: readonly TemplateFontWeight[] = [400, 500, 600, 700]
const TEMPLATE_TEXT_ALIGNS: readonly TemplateTextAlign[] = ['left', 'center', 'right']

export const DEFAULT_TEMPLATE_FIELD_TYPOGRAPHY: ResolvedTemplateTypography = {
  fontSize: 11,
  fontWeight: 400,
  align: 'left',
}

export const DEFAULT_TEMPLATE_COLUMN_TYPOGRAPHY: ResolvedTemplateTypography = {
  fontSize: 10.5,
  fontWeight: 500,
  align: 'left',
}

function resolveTemplateTypography(
  typography: Partial<TemplateTypography> | null | undefined,
  fallback: ResolvedTemplateTypography,
): ResolvedTemplateTypography {
  const rawSize = Number(typography?.fontSize)
  const rawWeight = Number(typography?.fontWeight)
  const fontWeight = TEMPLATE_FONT_WEIGHTS.includes(rawWeight as TemplateFontWeight)
    ? (rawWeight as TemplateFontWeight)
    : fallback.fontWeight
  const align =
    typeof typography?.align === 'string' &&
    TEMPLATE_TEXT_ALIGNS.includes(typography.align as TemplateTextAlign)
      ? (typography.align as TemplateTextAlign)
      : fallback.align
  return {
    fontSize: Number.isFinite(rawSize)
      ? Math.min(
          TEMPLATE_FONT_SIZE_MAX,
          Math.max(TEMPLATE_FONT_SIZE_MIN, Math.round(rawSize * 2) / 2),
        )
      : fallback.fontSize,
    fontWeight,
    align,
  }
}

/** Numeric and monetary mapped fields default to right alignment (industry standard). */
export function isNumericTemplateField(
  slot: Pick<TemplateSlotMapping, 'role' | 'label'>,
): boolean {
  const role = slot.role?.toLowerCase() || ''
  const label = slot.label?.toLowerCase() || ''
  if (['total', 'subtotal', 'tax', 'tax_rate', 'discount', 'shipping', 'amount_paid', 'balance_due'].includes(role)) return true
  const isTaxId = /id|no|num|reg|tin/.test(`${role} ${label}`)
  if (
    !isTaxId &&
    (label.includes('total') ||
      label.includes('subtotal') ||
      label.includes('sub total') ||
      label.includes('tax') ||
      label.includes('vat') ||
      label.includes('balance') ||
      label.includes('amount') ||
      label.includes('due') ||
      label.includes('shipping'))
  ) {
    return true
  }
  return false
}

/** Resolve a mapped field's typography, defaulting numeric/monetary fields to right alignment. */
export function resolveTemplateFieldTypography(
  typography?: Partial<TemplateTypography> | null,
  isNumeric = false,
): ResolvedTemplateTypography {
  return resolveTemplateTypography(typography, {
    ...DEFAULT_TEMPLATE_FIELD_TYPOGRAPHY,
    align: isNumeric ? 'right' : 'left',
  })
}

/** Numeric-looking columns default to right alignment; everything else defaults left. */
export function isNumericTemplateColumn(
  column: Pick<TableColumnMapping, 'role' | 'label' | 'key'>,
): boolean {
  const role = column.role || inferTableColumnRole(column.label, column.key)
  return (
    role === 'quantity' ||
    role === 'unit_price' ||
    role === 'discount' ||
    role === 'total' ||
    role === 'tax_amount' ||
    role === 'item_no'
  )
}

/** Resolve a table column's typography, using its role for the default alignment. */
export function resolveTemplateColumnTypography(
  column: TableColumnMapping,
): ResolvedTemplateTypography {
  const role = column.role || inferTableColumnRole(column.label, column.key)
  const defaultAlign = role === 'unit' ? 'center' : (isNumericTemplateColumn(column) ? 'right' : 'left')
  return resolveTemplateTypography(column.typography, {
    ...DEFAULT_TEMPLATE_COLUMN_TYPOGRAPHY,
    align: defaultAlign,
  })
}

/** Preset colors shared by mapped text, table text, and printed table lines. */
export const templateTextColorOptions = [
  { id: 'ink', name: 'Ink', value: '#0f172a' },
  { id: 'black', name: 'Black', value: '#000000' },
  { id: 'slate', name: 'Slate', value: '#475569' },
] as const

export type TemplateTextColor = (typeof templateTextColorOptions)[number]['value']

export const DEFAULT_TEMPLATE_TEXT_COLOR: TemplateTextColor = templateTextColorOptions[0].value

/** Resolve a persisted color, falling back to Ink for unknown or legacy values. */
export function resolveTemplateTextColor(color?: string | null): TemplateTextColor {
  const normalized = typeof color === 'string' ? color.trim().toLowerCase() : ''
  return (
    templateTextColorOptions.find((option) => option.value === normalized)?.value ??
    DEFAULT_TEMPLATE_TEXT_COLOR
  )
}

/** Extra light colors used for app-rendered column labels on dark header bands. */
export const templateColumnLabelColorOptions = [
  ...templateTextColorOptions,
  { id: 'white', name: 'White', value: '#ffffff' },
  { id: 'light', name: 'Light', value: '#e2e8f0' },
] as const

export type TemplateColumnLabelColor = (typeof templateColumnLabelColorOptions)[number]['value']

export function resolveTemplateColumnLabelColor(
  color?: string | null,
  fallback?: string | null,
): TemplateColumnLabelColor {
  const normalized = typeof color === 'string' ? color.trim().toLowerCase() : ''
  return (
    templateColumnLabelColorOptions.find((option) => option.value === normalized)?.value ??
    resolveTemplateTextColor(fallback)
  )
}

export type TemplateTableGrid = {
  /** Whether the application draws printed row/column lines on the document. */
  enabled: boolean
  /** Line width in CSS pixels. */
  width: number
  /** Draw vertical dividers at the saved column boundaries. */
  columnLines: boolean
  /** Draw horizontal separators at the bottom of each rendered row. */
  rowLines: boolean
  /**
   * Draw a separator between the template header and the first item row.
   * Off by default because stationery often already prints a header rule.
   */
  headerLine: boolean
  /**
   * Print the saved column labels in the header strip. Intended for blank
   * stationery without pre-printed column headings.
   */
  columnLabels: boolean
}

export const DEFAULT_TEMPLATE_TABLE_GRID: TemplateTableGrid = {
  enabled: false,
  width: 1,
  columnLines: true,
  rowLines: true,
  headerLine: false,
  columnLabels: false,
}

/** Resolve persisted grid settings and fill defaults for older layouts. */
export function resolveTemplateTableGrid(
  grid?: Partial<TemplateTableGrid> | null,
): TemplateTableGrid {
  const width = Number(grid?.width)
  return {
    enabled: grid?.enabled === true,
    width: Number.isFinite(width)
      ? Math.min(4, Math.max(0.5, width))
      : DEFAULT_TEMPLATE_TABLE_GRID.width,
    columnLines: grid?.columnLines !== false,
    rowLines: grid?.rowLines !== false,
    headerLine: grid?.headerLine === true,
    columnLabels: grid?.columnLabels === true,
  }
}

export type TemplateTableLayout = {
  x?: number
  y?: number
  width?: number
  height?: number
  headerY: number
  headerHeight: number
  startY: number
  endY: number
  rowHeight: number
  minRowHeightPx?: number
  columns: TableColumnMapping[]
  /** Optional printed grid drawn by the app. Lines use the plan's text color. Omitted or disabled by default. */
  grid?: TemplateTableGrid | null
}

export type TemplateLayoutPlan = {
  templateId: string
  slots: TemplateSlotMapping[]
  tableLayout?: TemplateTableLayout | null
  /** Color used for mapped field text, table cell text, and printed table lines. */
  textColor?: TemplateTextColor
  /** Optional separate color for app-rendered column labels. */
  columnLabelColor?: TemplateColumnLabelColor
  isCalibrated: boolean
  updatedAt: string
}

/** Whether the template's line-item grid has a semantic description column. */
export function templateHasDescriptionColumn(layoutPlan?: TemplateLayoutPlan | null): boolean {
  return Boolean(
    layoutPlan?.tableLayout?.columns.some(
      (column) => (column.role || inferTableColumnRole(column.label, column.key)) === 'description',
    ),
  )
}

export type DocumentTemplate = {
  id: string
  kind: TemplateKind
  name: string
  fileName: string
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png'
  sizeBytes: number
  updatedAt: string
  isPreset?: boolean
  ocrData?: TemplateOcrResult | null
  layoutPlan?: TemplateLayoutPlan | null
}
export type DocumentTemplateContent = DocumentTemplate & { dataUrl: string }

export const appearanceThemes = [
  { id: 'point-one-classic', name: 'Point One Classic', description: 'The original Point One business palette.', accentForeground: '#0D1017', colors: { brandInk: '#0D1017', brandText: '#E0DFE4', brandSurface: '#EEEFEF', brandMutedSurface: '#E9ECEF', brandAccent: '#9DB6D4' } },
  { id: 'night-city', name: 'Night City', description: 'Deep charcoal with cyan and chartreuse neon accents.', accentForeground: '#111311', colors: { brandInk: '#111311', brandText: '#00D2D3', brandSurface: '#E2ECEF', brandMutedSurface: '#7E827B', brandAccent: '#C4E83A' } },
  { id: 'amethyst-dusk', name: 'Amethyst Dusk', description: 'Slate, violet, and lavender tones sampled from your image.', accentForeground: '#C4BBF0', colors: { brandInk: '#363B4E', brandText: '#C4BBF0', brandSurface: '#F0EEFB', brandMutedSurface: '#927FBF', brandAccent: '#4F3B78' } },
  { id: 'blazing-flame', name: 'Blazing Flame', description: 'Vivid orange with clean whites, soft grays, and charcoal.', accentForeground: '#FFFFFF', colors: { brandInk: '#191919', brandText: '#CED0CE', brandSurface: '#FFFFFF', brandMutedSurface: '#E6E8E6', brandAccent: '#F15025' } },
] as const

export type AppearanceThemeId = (typeof appearanceThemes)[number]['id']
export type AppearanceSettings = {
  themeId: AppearanceThemeId
  fontFamily: string
  fontSize: number
}

export type NumberingLockState = {
  standardInvoice: boolean
  templatedInvoice: boolean
  standardProforma: boolean
  templatedProforma: boolean
  standardLetterhead: boolean
  templatedLetterhead: boolean
  global: boolean
}

export const DEFAULT_NUMBERING_LOCKS: NumberingLockState = {
  standardInvoice: false,
  templatedInvoice: false,
  standardProforma: false,
  templatedProforma: false,
  standardLetterhead: false,
  templatedLetterhead: false,
  global: false,
}

export type DocumentNumberingSettings = {
  standardInvoicePrefix: string
  templatedInvoicePrefix: string
  standardProformaPrefix: string
  templatedProformaPrefix: string
  standardLetterheadPrefix?: string
  templatedLetterheadPrefix?: string
  separator: string
  includeYear: boolean
  paddingDigits: number
  standardInvoiceNext?: number
  templatedInvoiceNext?: number
  standardProformaNext?: number
  templatedProformaNext?: number
  standardLetterheadNext?: number
  templatedLetterheadNext?: number
  locks?: NumberingLockState
}

export const DEFAULT_NUMBERING_SETTINGS: DocumentNumberingSettings = {
  standardInvoicePrefix: 'INV',
  templatedInvoicePrefix: 'T-INV',
  standardProformaPrefix: 'PF',
  templatedProformaPrefix: 'T-PF',
  standardLetterheadPrefix: 'LTR',
  templatedLetterheadPrefix: 'T-LTR',
  separator: '-',
  includeYear: true,
  paddingDigits: 4,
}

export function formatDocumentNumber(
  prefix: string,
  year: number,
  sequenceNumber: number,
  config: Partial<DocumentNumberingSettings> = {},
): string {
  const separator = config.separator !== undefined ? config.separator : '-'
  const includeYear = config.includeYear !== false
  const padding = config.paddingDigits ?? 4
  const numStr = padding > 0 ? String(sequenceNumber).padStart(padding, '0') : String(sequenceNumber)

  const parts: string[] = []
  const cleanPrefix = (prefix || '').trim()
  if (cleanPrefix) parts.push(cleanPrefix)
  if (includeYear) parts.push(String(year))
  parts.push(numStr)

  return parts.join(separator)
}

export type BusinessSettings = {
  companyName: string
  companyEmail: string
  companyPhone: string
  companyAddress: string
  companyTaxId: string
  companyRegistrationNumber: string
  currency: string
  taxRate: string
  taxLabel: string
  companyLogo?: string
  companyLogoScale?: number
  numbering?: DocumentNumberingSettings
}

export type DocumentDefaults = {
  useDueDate: boolean
  dueDays: number
  useValidUntil: boolean
  validUntilDays: number
  defaultNotes: string
  applyDefaultTax: boolean
}
export type SecuritySettings = { osLockEnabled: boolean }
export type OsLockCredentialAssertion = {
  id: string
  rawId: string
  response: { clientDataJSON: string; authenticatorData: string; signature: string }
}

export type LineItem = {
  id: string
  description: string
  quantity: string
  unit?: string
  unitPrice: string
  discount?: string
  taxTreatment?: 'invoice_rate' | 'custom_rate' | 'zero_rated' | 'exempt'
  taxRate?: string
  customColumns?: Record<string, string>
}

export type TaxBreakdownEntry = {
  category: 'taxable' | 'zero_rated' | 'exempt'
  rate: string
  base: number
  tax: number
}

export type InvoiceDetails = {
  companyName: string
  companyEmail: string
  companyPhone: string
  companyAddress: string
  companyTaxId: string
  companyRegistrationNumber: string
  companyLogo?: string
  companyLogoScale?: number
  customerName: string
  customerEmail: string
  customerPhone: string
  customerAddress: string
  customerTaxId: string
  customerId?: string
  shippingName?: string
  shippingPhone?: string
  shippingEmail?: string
  shippingAddress: string
  purchaseOrderNumber: string
  invoiceNumber: string
  issueDate: string
  supplyDate: string
  dueDate: string
  validUntilDate: string
  paymentTerms: string
  paymentInstructions: string
  deliveryTerms: string
  paymentMethod?: string
  currency: string
  taxRate: string
  taxLabel: string
  notes: string
  showCurrencySymbol?: boolean
  showUnitColumn?: boolean
  showDiscountColumn?: boolean
  showTaxColumn?: boolean
  showRegistrationNumber?: boolean
  discountType?: 'percent' | 'fixed'
  discountValue?: string
  shippingAmount?: string
  amountPaid?: string
  customFields?: Record<string, string>
}

export type TemplateIssueIdentity = {
  companyName: string
  customerName: string
  hasCompanyNameSlot: boolean
  hasCustomerNameSlot: boolean
  missingCompanyName: boolean
  missingCustomerName: boolean
  requiresBusinessSettingsSetup: boolean
  /** True when no business-name slot is mapped and the Settings name is used. */
  businessNameFallbackUsed: boolean
  /** True when no customer-name slot is mapped, so the entered name is for records only. */
  customerNameRecordOnly: boolean
}

/**
 * Labels that identify the customer's actual name. Exact matches only, so
 * fields such as "Customer email", "Customer ID", and "Customer address" are
 * never mistaken for the name field.
 */
const CUSTOMER_NAME_LABELS = new Set([
  'addressee',
  'bill to',
  'billed to',
  'buyer',
  'buyer name',
  'client',
  'client name',
  'customer',
  'customer name',
  'cx',
  'invoice to',
  'name of client',
  'name of customer',
  'recipient',
  'recipient name',
  'sold to',
])

function normalizeSlotLabel(label: string | undefined): string {
  return (label || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/['’]s\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** True when a label names the customer itself rather than another customer field. */
export function isCustomerNameLabel(label: string | undefined): boolean {
  return CUSTOMER_NAME_LABELS.has(normalizeSlotLabel(label))
}

/** True for ship-to slots, which use the separate shipping fields. */
export function isShippingSlot(
  slot: Pick<TemplateSlotMapping, 'role' | 'label' | 'group'>,
): boolean {
  return `${slot.group || ''} ${slot.role || ''} ${slot.label || ''}`.toLowerCase().includes('ship')
}

/** True only for slots that represent the customer's name, not other customer fields. */
export function isCustomerNameSlot(
  slot: Pick<TemplateSlotMapping, 'role' | 'label' | 'group'>,
): boolean {
  if (isShippingSlot(slot)) return false
  const role = (slot.role || '').trim().toLowerCase()
  return role === 'customer_name' || isCustomerNameLabel(slot.label)
}

/** Reject draft placeholders so they are never treated as real party names. */
export function isMeaningfulPartyName(value: string | undefined): boolean {
  const trimmed = value?.trim() || ''
  return Boolean(trimmed) && !['business', 'customer', 'assigned when issued'].includes(trimmed.toLowerCase())
}

/** Resolve the two names required to issue a templated document from its mapped fields. */
export function resolveTemplateIssueIdentity(
  details: Pick<InvoiceDetails, 'companyName' | 'customerName' | 'customFields'>,
  layoutPlan?: TemplateLayoutPlan | null,
  businessCompanyNameFallback?: string,
): TemplateIssueIdentity {
  const slots = layoutPlan?.slots || []
  const isCompanyName = (slot: TemplateSlotMapping) => {
    if (isShippingSlot(slot)) return false
    const label = slot.label.toLowerCase()
    return slot.role.toLowerCase() === 'company_name' ||
      ['company name', 'business name', 'supplier name', 'seller name', 'vendor name'].some((term) => label.includes(term))
  }
  const companySlots = slots.filter(isCompanyName)
  const customerSlots = slots.filter(isCustomerNameSlot)
  const meaningful = (value: string | undefined) => (isMeaningfulPartyName(value) ? value!.trim() : '')
  const mappedValue = (mappedSlots: TemplateSlotMapping[], fallback: string) => {
    if (!mappedSlots.length) return meaningful(fallback)
    for (const slot of mappedSlots) {
      const value = meaningful(details.customFields?.[slot.id] ?? fallback)
      if (value) return value
    }
    return ''
  }
  const resolvedFallbackCompanyName = meaningful(details.companyName) || meaningful(businessCompanyNameFallback)
  const companyName = mappedValue(companySlots, resolvedFallbackCompanyName)
  const customerName = mappedValue(customerSlots, details.customerName)
  const hasCompanyNameSlot = companySlots.length > 0
  const hasCustomerNameSlot = customerSlots.length > 0
  const missingCompanyName = !companyName
  const missingCustomerName = !customerName
  const requiresBusinessSettingsSetup = !hasCompanyNameSlot && missingCompanyName
  const businessNameFallbackUsed = !hasCompanyNameSlot && Boolean(companyName)
  const customerNameRecordOnly = !hasCustomerNameSlot

  return {
    companyName,
    customerName,
    hasCompanyNameSlot,
    hasCustomerNameSlot,
    missingCompanyName,
    missingCustomerName,
    requiresBusinessSettingsSetup,
    businessNameFallbackUsed,
    customerNameRecordOnly,
  }
}

export type InvoiceDraftInput = {
  id?: string
  kind: DocumentKind
  templateId?: string | null
  templateLayoutPlanSnapshot?: TemplateLayoutPlan | null
  details: InvoiceDetails
  items: LineItem[]
}

export type SavedInvoice = InvoiceDraftInput & {
  id: string
  templateVersionId: string | null
  status: DocumentStatus
  issuedAt: string | null
  voidedAt: string | null
  voidReason: string | null
  pdfPath: string | null
  subtotal: number
  discountAmount?: number
  discountedSubtotal?: number
  shippingAmount?: number
  tax: number
  total: number
  amountPaid?: number
  balanceDue?: number
  taxBreakdown: TaxBreakdownEntry[]
  createdAt: string
  updatedAt: string
}
