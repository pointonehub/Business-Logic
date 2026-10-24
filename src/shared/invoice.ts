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
  | 'customer_id'
  | 'po_number'
  | 'company_name'
  | 'company_address'
  | 'subtotal'
  | 'tax'
  | 'total'
  | 'notes'
  | 'payment_method'
  | 'checkbox'
  | 'custom'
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
  maxRows?: number
  columns: TableColumnMapping[]
}

export type TemplateLayoutPlan = {
  templateId: string
  slots: TemplateSlotMapping[]
  tableLayout?: TemplateTableLayout | null
  isCalibrated: boolean
  updatedAt: string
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
  companyAddress: string
  currency: string
  taxRate: string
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
  customColumns?: Record<string, string>
}

export type InvoiceDetails = {
  companyName: string
  companyEmail: string
  companyAddress: string
  companyLogo?: string
  companyLogoScale?: number
  customerName: string
  customerEmail: string
  customerAddress: string
  invoiceNumber: string
  issueDate: string
  dueDate: string
  validUntilDate: string
  currency: string
  taxRate: string
  notes: string
  customFields?: Record<string, string>
}

export type InvoiceDraftInput = {
  id?: string
  kind: DocumentKind
  templateId?: string | null
  details: InvoiceDetails
  items: LineItem[]
}

export type SavedInvoice = InvoiceDraftInput & {
  id: string
  status: DocumentStatus
  issuedAt: string | null
  voidedAt: string | null
  voidReason: string | null
  pdfPath: string | null
  subtotal: number
  tax: number
  total: number
  createdAt: string
  updatedAt: string
}
