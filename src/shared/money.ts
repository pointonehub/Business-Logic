import type { LineItem, TaxBreakdownEntry } from './invoice'

export const MONEY_STORAGE_SCALE = 10_000
export const MONEY_STORAGE_SCALE_BIGINT = 10_000n
export const MAX_AMOUNT_WHOLE = 999_999_999_999n // 999 Billion
export const MAX_AMOUNT_UNITS = MAX_AMOUNT_WHOLE * MONEY_STORAGE_SCALE_BIGINT + 9_999n
export const MAX_AMOUNT = Number(MAX_AMOUNT_UNITS) / MONEY_STORAGE_SCALE
export const QUANTITY_SCALE = 1_000_000n
export const MAX_QUANTITY_MICROS = 999_999_999_999_999n
export const TAX_RATE_SCALE = 10_000n

const powerOfTen = (digits: number): bigint => 10n ** BigInt(digits)

export function getCurrencyFractionDigits(currency: string): number {
  const code = currency.toUpperCase().trim()
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2
    if (digits < 0 || digits > 4) throw new Error()
    return digits
  } catch {
    throw new Error(`Currency ${code || '(empty)'} has unsupported precision.`)
  }
}

function parseUnsignedDecimal(value: string, digits: number, field: string): bigint {
  const input = value.trim()
  const match = /^(\d+)(?:\.(\d*))?$/.exec(input)
  if (!match) throw new Error(`${field} must be a non-negative decimal number.`)
  const fraction = match[2] || ''
  if (fraction.length > digits) {
    throw new Error(`${field} supports at most ${digits} decimal place${digits === 1 ? '' : 's'} for this value.`)
  }
  return BigInt(match[1]) * powerOfTen(digits) + BigInt((fraction + '0'.repeat(digits)).slice(0, digits) || '0')
}

export function parseMoneyMinor(value: string, currency: string): bigint {
  const digits = getCurrencyFractionDigits(currency)
  const scale = powerOfTen(digits)
  const maximum = MAX_AMOUNT_WHOLE * scale + (scale - 1n)
  const minor = parseUnsignedDecimal(value, digits, 'Unit price')
  if (minor > maximum) throw new Error(`Unit price cannot exceed ${formatScaled(MAX_AMOUNT_WHOLE * scale + scale - 1n, digits)} ${currency.toUpperCase()}.`)
  return minor
}

export function parseMoneyUnits(value: string, currency: string): bigint {
  const digits = getCurrencyFractionDigits(currency)
  return parseMoneyMinor(value, currency) * powerOfTen(4 - digits)
}

export function moneyUnitsToString(units: number | bigint, currency: string): string {
  const digits = getCurrencyFractionDigits(currency)
  const stored = typeof units === 'bigint' ? units : BigInt(units)
  const minor = stored / powerOfTen(4 - digits)
  return formatScaled(minor, digits)
}

export function parseQuantityMicros(value: string): bigint {
  const micros = parseUnsignedDecimal(value, 6, 'Quantity')
  if (micros <= 0n) throw new Error('Quantity must be greater than zero.')
  if (micros > MAX_QUANTITY_MICROS) throw new Error('Quantity exceeds the maximum supported value of 999,999,999.999999.')
  return micros
}

export function quantityMicrosToString(micros: number | bigint): string {
  return formatScaled(typeof micros === 'bigint' ? micros : BigInt(micros), 6)
}

export function parseTaxRateUnits(value: string): bigint {
  const units = parseUnsignedDecimal(value, 4, 'Tax rate')
  if (units > 100n * TAX_RATE_SCALE) throw new Error('Tax rate must be between 0 and 100%.')
  return units
}

function formatScaled(units: bigint, digits: number): string {
  if (!digits) return units.toString()
  const scale = powerOfTen(digits)
  const whole = units / scale
  const fraction = (units % scale).toString().padStart(digits, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

function roundDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator
}

function lineAmountMinor(item: LineItem, currency: string): bigint {
  const priceMinor = parseMoneyMinor(item.unitPrice, currency)
  const quantityMicros = parseQuantityMicros(item.quantity)
  const baseAmountMinor = roundDivide(priceMinor * quantityMicros, QUANTITY_SCALE)
  let discountMinor = 0n
  const rawDiscount = (item.discount || '').trim()
  if (rawDiscount) {
    try {
      const cleanRate = rawDiscount.replace(/%/g, '').trim()
      const rateUnits = parseTaxRateUnits(cleanRate)
      discountMinor = roundDivide(baseAmountMinor * rateUnits, 100n * TAX_RATE_SCALE)
    } catch {
      // In progress typing
    }
  }
  if (discountMinor < 0n) discountMinor = 0n
  if (discountMinor > baseAmountMinor) discountMinor = baseAmountMinor
  const amountMinor = baseAmountMinor - discountMinor

  const digits = getCurrencyFractionDigits(currency)
  const maximum = MAX_AMOUNT_WHOLE * powerOfTen(digits) + (powerOfTen(digits) - 1n)
  if (amountMinor > maximum) throw new Error('A line amount exceeds the maximum supported value.')
  return amountMinor
}

function lineTaxConfig(item: LineItem, invoiceRate: string): { category: TaxBreakdownEntry['category']; rateUnits: bigint; rate: string } {
  const treatment = item.taxTreatment || 'invoice_rate'
  if (treatment === 'exempt') return { category: 'exempt', rateUnits: 0n, rate: '0' }
  if (treatment === 'zero_rated') return { category: 'zero_rated', rateUnits: 0n, rate: '0' }
  const rate = treatment === 'custom_rate' ? (item.taxRate ?? '') : invoiceRate
  const rateUnits = parseTaxRateUnits(rate)
  return { category: 'taxable', rateUnits, rate: formatScaled(rateUnits, 4) }
}

export function getAmountValidationError(
  items: LineItem[],
  taxRate: string,
  currency: string,
): string | null {
  try {
    const digits = getCurrencyFractionDigits(currency)
    const maximum = MAX_AMOUNT_WHOLE * powerOfTen(digits) + (powerOfTen(digits) - 1n)
    let subtotal = 0n
    for (let index = 0; index < items.length; index += 1) {
      const amount = lineAmountMinor(items[index], currency)
      subtotal += amount
      if (amount > maximum || subtotal > maximum) {
        return 'The line or invoice total exceeds the maximum supported amount.'
      }
    }
    let tax = 0n
    for (const item of items) {
      const amount = lineAmountMinor(item, currency)
      const { rateUnits } = lineTaxConfig(item, taxRate)
      tax += roundDivide(amount * rateUnits, 100n * TAX_RATE_SCALE)
    }
    if (subtotal + tax > maximum) return 'The invoice total, including tax, exceeds the maximum supported amount.'
    return null
  } catch (error) {
    return error instanceof Error ? error.message : 'Enter valid amounts and quantities.'
  }
}

export type InvoiceTotalsModifiers = {
  discountType?: 'percent' | 'fixed'
  discountValue?: string
  shippingAmount?: string
  amountPaid?: string
}

export function calculateInvoiceTotals(
  items: LineItem[],
  taxRate: string,
  currency: string,
  modifiers?: InvoiceTotalsModifiers,
): {
  subtotal: number
  discountAmount: number
  discountedSubtotal: number
  shippingAmount: number
  tax: number
  total: number
  amountPaid: number
  balanceDue: number
  taxBreakdown: TaxBreakdownEntry[]
} {
  const digits = getCurrencyFractionDigits(currency)
  const scale = powerOfTen(digits)
  let subtotal = 0n
  for (const item of items) {
    try {
      subtotal += lineAmountMinor(item, currency)
    } catch {
      // Incomplete/invalid draft input stays visible and is reported separately by validation.
    }
  }

  // 1. Calculate discount
  let discountMinor = 0n
  const rawDiscount = (modifiers?.discountValue || '').trim()
  if (rawDiscount) {
    try {
      if (modifiers?.discountType === 'percent') {
        const percentUnits = parseTaxRateUnits(rawDiscount)
        discountMinor = roundDivide(subtotal * percentUnits, 100n * TAX_RATE_SCALE)
      } else {
        discountMinor = parseMoneyMinor(rawDiscount, currency)
      }
    } catch {
      // Incomplete/invalid draft input
    }
  }
  if (discountMinor < 0n) discountMinor = 0n
  if (discountMinor > subtotal) discountMinor = subtotal
  const discountedSubtotal = subtotal - discountMinor

  // 2. Calculate tax across items
  let rawTax = 0n
  const breakdown = new Map<string, { category: TaxBreakdownEntry['category']; rate: string; base: bigint; tax: bigint }>()
  for (const item of items) {
    try {
      const amount = lineAmountMinor(item, currency)
      const config = lineTaxConfig(item, taxRate)
      const itemTax = roundDivide(amount * config.rateUnits, 100n * TAX_RATE_SCALE)
      const key = `${config.category}:${config.rate}`
      const current = breakdown.get(key) || { category: config.category, rate: config.rate, base: 0n, tax: 0n }
      current.base += amount
      current.tax += itemTax
      breakdown.set(key, current)
      rawTax += itemTax
    } catch {
      // Incomplete/invalid draft input stays visible and is reported separately by validation.
    }
  }

  // If there's a document-level discount, scale tax proportionally
  let effectiveTax = rawTax
  if (discountMinor > 0n && subtotal > 0n) {
    effectiveTax = roundDivide(rawTax * discountedSubtotal, subtotal)
  }

  // 3. Shipping / Handling
  let shippingMinor = 0n
  const rawShipping = (modifiers?.shippingAmount || '').trim()
  if (rawShipping) {
    try {
      shippingMinor = parseMoneyMinor(rawShipping, currency)
    } catch {}
  }
  if (shippingMinor < 0n) shippingMinor = 0n

  // 4. Total
  const totalMinor = discountedSubtotal + effectiveTax + shippingMinor

  // 5. Amount Paid / Deposit & Balance Due
  let amountPaidMinor = 0n
  const rawPaid = (modifiers?.amountPaid || '').trim()
  if (rawPaid) {
    try {
      amountPaidMinor = parseMoneyMinor(rawPaid, currency)
    } catch {}
  }
  if (amountPaidMinor < 0n) amountPaidMinor = 0n
  const balanceDueMinor = totalMinor > amountPaidMinor ? totalMinor - amountPaidMinor : 0n

  const scaleNumber = Number(scale)
  return {
    subtotal: Number(subtotal) / scaleNumber,
    discountAmount: Number(discountMinor) / scaleNumber,
    discountedSubtotal: Number(discountedSubtotal) / scaleNumber,
    shippingAmount: Number(shippingMinor) / scaleNumber,
    tax: Number(effectiveTax) / scaleNumber,
    total: Number(totalMinor) / scaleNumber,
    amountPaid: Number(amountPaidMinor) / scaleNumber,
    balanceDue: Number(balanceDueMinor) / scaleNumber,
    taxBreakdown: [...breakdown.values()].map((entry) => {
      const scaledBase = discountMinor > 0n && subtotal > 0n ? roundDivide(entry.base * discountedSubtotal, subtotal) : entry.base
      const scaledTax = discountMinor > 0n && subtotal > 0n ? roundDivide(entry.tax * discountedSubtotal, subtotal) : entry.tax
      return {
        category: entry.category,
        rate: entry.rate,
        base: Number(scaledBase) / scaleNumber,
        tax: Number(scaledTax) / scaleNumber,
      }
    }),
  }
}

export function calculateLineAmount(item: LineItem, currency: string): number {
  try {
    return Number(lineAmountMinor(item, currency)) / Number(powerOfTen(getCurrencyFractionDigits(currency)))
  } catch {
    return 0
  }
}

export function calculateLineTaxAmount(item: LineItem, invoiceRate: string, currency: string): number {
  try {
    const amount = lineAmountMinor(item, currency)
    const { rateUnits } = lineTaxConfig(item, invoiceRate)
    return Number(roundDivide(amount * rateUnits, 100n * TAX_RATE_SCALE)) / Number(powerOfTen(getCurrencyFractionDigits(currency)))
  } catch {
    return 0
  }
}

export function getLineTaxRateLabel(item: LineItem, invoiceRate: string): string {
  try {
    const config = lineTaxConfig(item, invoiceRate)
    if (config.category === 'exempt') return 'Exempt'
    if (config.category === 'zero_rated') return 'Zero-rated (0%)'
    return `${config.rate}%`
  } catch {
    return '—'
  }
}

export function legacyAmountToUnits(amount: number, currency: string): number {
  if (!Number.isFinite(amount) || amount < 0 || amount > Number(MAX_AMOUNT_WHOLE) + 1) {
    throw new Error('The existing database contains an amount outside the supported range. The original database was left unchanged.')
  }
  const digits = getCurrencyFractionDigits(currency)
  const factor = 10 ** digits
  const scaledMinor = amount * factor
  const minor = Math.round(scaledMinor)
  if (Math.abs(scaledMinor - minor) > 1e-7) {
    throw new Error('The existing database contains an amount with more decimal places than its currency supports. The original database was left unchanged.')
  }
  const units = minor * (10 ** (4 - digits))
  if (!Number.isSafeInteger(units) || BigInt(units) > MAX_AMOUNT_UNITS) {
    throw new Error('The existing database contains an amount outside the supported range. The original database was left unchanged.')
  }
  return units
}

export function legacyQuantityToMicros(quantity: number): number {
  const scaledMicros = quantity * Number(QUANTITY_SCALE)
  const micros = Math.round(scaledMicros)
  if (Math.abs(scaledMicros - micros) > 1e-7) {
    throw new Error('The existing database contains a quantity with more than six decimal places. The original database was left unchanged.')
  }
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isSafeInteger(micros) || BigInt(micros) > MAX_QUANTITY_MICROS) {
    throw new Error('The existing database contains a quantity outside the supported range. The original database was left unchanged.')
  }
  return micros
}

