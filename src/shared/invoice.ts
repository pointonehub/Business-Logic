export type DocumentKind = 'proforma' | 'commercial'
export type DocumentStatus = 'draft' | 'issued' | 'void'
export type TemplateKind = DocumentKind | 'other'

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
  | 'valid_until_date'
  | 'payment_terms'
  | 'payment_instructions'
  | 'delivery_terms'
  | 'subtotal'
  | 'tax'
  | 'tax_rate'
  | 'total'
  | 'notes'
  | 'payment_method'
  | 'checkbox'
  | 'custom'
  | 'manual_value'
  | (string & {})

export type TemplateSlotMapping = {
  id: string
  role: SemanticSlotRole
  label: string
  targetBox: OcrBoundingBox
  anchorBox?: OcrBoundingBox
  placement?: 'below' | 'right' | 'left_checkbox' | 'table_column'
  group?: string
}

export type TableColumnRole =
  | 'description'
  | 'quantity'
  | 'unit_price'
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
}

export function inferTableColumnRole(label: string, key?: string): TableColumnRole {
  const l = (label || '').toLowerCase().trim()
  const k = (key || '').toLowerCase().trim()
  const text = `${l} ${k}`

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
}

export type TemplateLayoutPlan = {
  templateId: string
  slots: TemplateSlotMapping[]
  tableLayout?: TemplateTableLayout | null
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
  unitPrice: string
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
  currency: string
  taxRate: string
  taxLabel: string
  notes: string
  customFields?: Record<string, string>
}

export type TemplateIssueIdentity = {
  companyName: string
  customerName: string
  hasCompanyNameSlot: boolean
  hasCustomerNameSlot: boolean
  missingCompanyName: boolean
  missingCustomerName: boolean
}

/** Resolve the two names required to issue a templated document from its mapped fields. */
export function resolveTemplateIssueIdentity(
  details: Pick<InvoiceDetails, 'companyName' | 'customerName' | 'customFields'>,
  layoutPlan?: TemplateLayoutPlan | null,
): TemplateIssueIdentity {
  const slots = layoutPlan?.slots || []
  const isShipTo = (slot: TemplateSlotMapping) =>
    `${slot.group || ''} ${slot.label || ''} ${slot.role || ''}`.toLowerCase().includes('ship')
  const isCompanyName = (slot: TemplateSlotMapping) => {
    const label = slot.label.toLowerCase()
    return slot.role.toLowerCase() === 'company_name' ||
      ['company name', 'business name', 'supplier name', 'seller name', 'vendor name'].some((term) => label.includes(term))
  }
  const isCustomerName = (slot: TemplateSlotMapping) => {
    const label = slot.label.toLowerCase()
    return !isShipTo(slot) && (
      slot.role.toLowerCase() === 'customer_name' ||
      ['customer name', 'client name', 'buyer name', 'bill to'].some((term) => label.includes(term))
    )
  }
  const companySlots = slots.filter(isCompanyName)
  const customerSlots = slots.filter(isCustomerName)
  const meaningful = (value: string | undefined) => {
    const trimmed = value?.trim() || ''
    return trimmed && !['business', 'customer', 'assigned when issued'].includes(trimmed.toLowerCase())
      ? trimmed
      : ''
  }
  const mappedValue = (mappedSlots: TemplateSlotMapping[], fallback: string) => {
    if (!mappedSlots.length) return meaningful(fallback)
    for (const slot of mappedSlots) {
      const value = meaningful(details.customFields?.[slot.id] ?? fallback)
      if (value) return value
    }
    return ''
  }
  const companyName = mappedValue(companySlots, details.companyName)
  const customerName = mappedValue(customerSlots, details.customerName)
  return {
    companyName,
    customerName,
    hasCompanyNameSlot: companySlots.length > 0,
    hasCustomerNameSlot: customerSlots.length > 0,
    missingCompanyName: !companyName,
    missingCustomerName: !customerName,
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
  tax: number
  total: number
  taxBreakdown: TaxBreakdownEntry[]
  createdAt: string
  updatedAt: string
}
