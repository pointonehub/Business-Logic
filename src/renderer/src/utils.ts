import type { BusinessSettings, DocumentDefaults, DocumentKind, DocumentStatus, InvoiceDetails, LineItem, OsLockCredentialAssertion } from '../../shared/invoice'

export type DocumentTypeEntry = {
  kind: DocumentKind
  label: string
  tag: string
  description: string
}

export const documentTypes: DocumentTypeEntry[] = [
  {
    kind: 'proforma',
    label: 'Proforma invoice',
    tag: 'BEFORE PAYMENT',
    description: 'Send a preliminary invoice with the expected items, costs, and payment terms.',
  },
  {
    kind: 'commercial',
    label: 'Invoice',
    tag: 'REQUEST PAYMENT',
    description: 'Issue a final invoice for goods or services supplied to your customer.',
  },
  {
    kind: 'other',
    label: 'Letterhead',
    tag: 'CORRESPONDENCE',
    description: 'Create official documents, proposals, and correspondence on your branded stationery.',
  },
]

export function localDate(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatStatusLabel(status: DocumentStatus): string {
  if (status === 'draft') return 'Draft'
  if (status === 'void') return 'Void'
  return 'Issued'
}

/** Date plus the local time the document record was created, e.g. "6/11/2026, 10:32 AM". */
export function formatDocumentDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const datePart = date.toLocaleDateString()
  const timePart = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return `${datePart}, ${timePart}`
}

export function formatStatusWithMode(status: DocumentStatus, templated: boolean): string {
  return `${formatStatusLabel(status)} - ${templated ? 'Templated' : 'Standard'}`
}

export const createLineItem = (): LineItem => ({
  id: `${Date.now()}-${Math.random()}`,
  description: '',
  quantity: '1',
  unit: '',
  unitPrice: '',
  customColumns: {},
})

export const roundMoney = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100

export function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: (currency || 'USD').toUpperCase().trim(),
    }).format(amount)
  } catch {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'USD',
    }).format(amount)
  }
}

export function makeInitialDetails(
  settings: BusinessSettings,
  defaults: DocumentDefaults,
  kind: DocumentKind,
): InvoiceDetails {
  const today = new Date()
  const due = new Date(today)
  due.setDate(due.getDate() + defaults.dueDays)
  const validUntil = new Date(today)
  validUntil.setDate(validUntil.getDate() + defaults.validUntilDays)
  return {
    companyName: settings.companyName,
    companyEmail: settings.companyEmail,
    companyPhone: settings.companyPhone,
    companyAddress: settings.companyAddress,
    companyTaxId: settings.companyTaxId,
    companyRegistrationNumber: settings.companyRegistrationNumber,
    companyLogo: settings.companyLogo || '',
    companyLogoScale: settings.companyLogoScale ?? 100,
    customerName: '',
    customerEmail: '',
    customerPhone: '',
    customerAddress: '',
    customerTaxId: '',
    customerId: '',
    shippingAddress: '',
    purchaseOrderNumber: '',
    invoiceNumber: '',
    issueDate: localDate(today),
    supplyDate: localDate(today),
    dueDate: kind === 'commercial' && defaults.useDueDate ? localDate(due) : '',
    validUntilDate: kind === 'proforma' && defaults.useValidUntil ? localDate(validUntil) : '',
    paymentTerms: '',
    paymentInstructions: '',
    deliveryTerms: '',
    paymentMethod: kind === 'other' ? '' : 'Bank Transfer',
    currency: settings.currency,
    taxRate: kind === 'other' ? '0' : defaults.applyDefaultTax ? settings.taxRate : '0',
    taxLabel: settings.taxLabel || 'VAT',
    showUnitColumn: false,
    showTaxColumn: true,
    notes: kind === 'other' ? '' : defaults.defaultNotes,
    showCurrencySymbol: true,
    customFields: {},
  }
}

export function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export function encodeBase64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function serializeAssertion(credential: PublicKeyCredential): OsLockCredentialAssertion {
  const response = credential.response as AuthenticatorAssertionResponse
  return {
    id: credential.id,
    rawId: encodeBase64Url(credential.rawId),
    response: {
      clientDataJSON: encodeBase64Url(response.clientDataJSON),
      authenticatorData: encodeBase64Url(response.authenticatorData),
      signature: encodeBase64Url(response.signature),
    },
  }
}
