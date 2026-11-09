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

export function parseMoneyMinor(value: string, currency: string, field = 'Unit price'): bigint {
  const digits = getCurrencyFractionDigits(currency)
  const scale = powerOfTen(digits)
  const maximum = MAX_AMOUNT_WHOLE * scale + (scale - 1n)
  const minor = parseUnsignedDecimal(value, digits, field)
  if (minor > maximum) throw new Error(`${field} cannot exceed ${formatScaled(MAX_AMOUNT_WHOLE * scale + scale - 1n, digits)} ${currency.toUpperCase()}.`)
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

/** Format a monetary value without a currency symbol or code. */
export function formatMoneyPlain(amount: number, currency: string): string {
  let digits = 2
  try {
    digits = getCurrencyFractionDigits(currency)
  } catch {
    // Keep the two-decimal fallback for an unknown currency.
  }
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount)
  } catch {
    return amount.toFixed(digits)
  }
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

export function parseTaxRateUnits(value: string, field = 'Tax rate'): bigint {
  const units = parseUnsignedDecimal(value, 4, field)
  if (units > 100n * TAX_RATE_SCALE) throw new Error(`${field} must be between 0 and 100%.`)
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

export type InvoiceTotalsModifiers = {
  discountType?: 'percent' | 'fixed'
  discountValue?: string
  shippingAmount?: string
  amountPaid?: string
}

export function getAmountValidationError(
  items: LineItem[],
  taxRate: string,
  currency: string,
  modifiers?: InvoiceTotalsModifiers,
): string | null {
  try {
    const digits = getCurrencyFractionDigits(currency)
    const maximum = MAX_AMOUNT_WHOLE * powerOfTen(digits) + (powerOfTen(digits) - 1n)
    let subtotal = 0n
    for (let index = 0; index < items.length; index += 1) {
      const rawLineDiscount = (items[index].discount || '').trim()
      if (rawLineDiscount) {
        try {
          parseTaxRateUnits(rawLineDiscount.replace(/%/g, '').trim(), `Line item ${index + 1} discount`)
        } catch (error) {
          return error instanceof Error ? error.message : 'Enter a valid line discount.'
        }
      }
      const amount = lineAmountMinor(items[index], currency)
      subtotal += amount
      if (amount > maximum || subtotal > maximum) {
        return 'The line or invoice total exceeds the maximum supported amount.'
      }
    }

    const rawDiscount = (modifiers?.discountValue || '').trim()
    let discount = 0n
    if (rawDiscount) {
      if (modifiers?.discountType === 'percent') {
        const percentUnits = parseTaxRateUnits(rawDiscount, 'Discount percentage')
        discount = roundDivide(subtotal * percentUnits, 100n * TAX_RATE_SCALE)
      } else {
        discount = parseMoneyMinor(rawDiscount, currency, 'Discount')
        if (discount > subtotal) return 'Discount cannot exceed the invoice subtotal.'
      }
    }
    const discountedSubtotal = subtotal - discount

    let rawTax = 0n
    for (const item of items) {
      const amount = lineAmountMinor(item, currency)
      const { rateUnits } = lineTaxConfig(item, taxRate)
      rawTax += roundDivide(amount * rateUnits, 100n * TAX_RATE_SCALE)
    }
    const tax = discount > 0n && subtotal > 0n
      ? roundDivide(rawTax * discountedSubtotal, subtotal)
      : rawTax

    const rawShipping = (modifiers?.shippingAmount || '').trim()
    const shipping = rawShipping ? parseMoneyMinor(rawShipping, currency, 'Shipping amount') : 0n

    const total = discountedSubtotal + tax + shipping
    if (total > maximum) {
      return 'The invoice total, including tax, shipping, and discounts, exceeds the maximum supported amount.'
    }

    const rawPaid = (modifiers?.amountPaid || '').trim()
    const amountPaid = rawPaid ? parseMoneyMinor(rawPaid, currency, 'Amount paid') : 0n
    if (amountPaid > total) return 'Amount paid cannot exceed the invoice total.'
    return null
  } catch (error) {
    return error instanceof Error ? error.message : 'Enter valid amounts and quantities.'
  }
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
export function numberToEnglishWords(num: number): string {
  if (num === 0) return 'Zero'
  if (num < 0) return `Negative ${numberToEnglishWords(Math.abs(num))}`

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ]
  const tens = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ]

  function convertGroup(n: number): string {
    let s = ''
    if (n >= 100) {
      s += `${ones[Math.floor(n / 100)]} Hundred`
      n %= 100
      if (n > 0) s += ' and '
    }
    if (n >= 20) {
      s += tens[Math.floor(n / 10)]
      n %= 10
      if (n > 0) s += `-${ones[n]}`
    } else if (n > 0) {
      s += ones[n]
    }
    return s
  }

  const scales = [
    { value: 1_000_000_000_000, name: 'Trillion' },
    { value: 1_000_000_000, name: 'Billion' },
    { value: 1_000_000, name: 'Million' },
    { value: 1_000, name: 'Thousand' },
    { value: 1, name: '' },
  ]

  const parts: string[] = []
  let rem = Math.floor(num)

  for (const scale of scales) {
    if (rem >= scale.value) {
      const count = Math.floor(rem / scale.value)
      rem %= scale.value
      const groupStr = convertGroup(count)
      if (scale.name) {
        parts.push(`${groupStr} ${scale.name}`)
      } else if (groupStr) {
        if (parts.length > 0 && count < 100) {
          parts.push(`and ${groupStr}`)
        } else {
          parts.push(groupStr)
        }
      }
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * Converts a numeric monetary amount into official written words in English,
 * formatted in standard Title Case and ending with "Only".
 * (e.g. 1,250,000.50 NGN -> "One Million Two Hundred and Fifty Thousand Naira and Fifty Kobo Only")
 */
export function amountInWords(amount: number, currency = 'NGN'): string {
  if (!Number.isFinite(amount) || isNaN(amount)) return 'Zero Only'

  const code = (currency || 'NGN').toUpperCase().trim()

  const currencyNames: Record<
    string,
    { majorSingular: string; majorPlural: string; minorSingular: string; minorPlural: string; noMinor?: boolean }
  > = {
    NGN: { majorSingular: 'Naira', majorPlural: 'Naira', minorSingular: 'Kobo', minorPlural: 'Kobo' },
    USD: { majorSingular: 'US Dollar', majorPlural: 'US Dollars', minorSingular: 'Cent', minorPlural: 'Cents' },
    GBP: { majorSingular: 'Pound Sterling', majorPlural: 'Pounds', minorSingular: 'Penny', minorPlural: 'Pence' },
    EUR: { majorSingular: 'Euro', majorPlural: 'Euros', minorSingular: 'Cent', minorPlural: 'Cents' },
    CAD: { majorSingular: 'Canadian Dollar', majorPlural: 'Canadian Dollars', minorSingular: 'Cent', minorPlural: 'Cents' },
    AUD: { majorSingular: 'Australian Dollar', majorPlural: 'Australian Dollars', minorSingular: 'Cent', minorPlural: 'Cents' },
    ZAR: { majorSingular: 'Rand', majorPlural: 'Rand', minorSingular: 'Cent', minorPlural: 'Cents' },
    GHS: { majorSingular: 'Ghana Cedi', majorPlural: 'Ghana Cedis', minorSingular: 'Pesewa', minorPlural: 'Pesewas' },
    KES: { majorSingular: 'Kenyan Shilling', majorPlural: 'Kenyan Shillings', minorSingular: 'Cent', minorPlural: 'Cents' },
    INR: { majorSingular: 'Rupee', majorPlural: 'Rupees', minorSingular: 'Paisa', minorPlural: 'Paise' },
    JPY: { majorSingular: 'Yen', majorPlural: 'Yen', minorSingular: '', minorPlural: '', noMinor: true },
    CNY: { majorSingular: 'Yuan', majorPlural: 'Yuan', minorSingular: 'Fen', minorPlural: 'Fen' },
    AED: { majorSingular: 'UAE Dirham', majorPlural: 'UAE Dirhams', minorSingular: 'Fils', minorPlural: 'Fils' },
    SAR: { majorSingular: 'Saudi Riyal', majorPlural: 'Saudi Riyals', minorSingular: 'Halala', minorPlural: 'Halalas' },
    KWD: { majorSingular: 'Kuwaiti Dinar', majorPlural: 'Kuwaiti Dinars', minorSingular: 'Fils', minorPlural: 'Fils' },
    BHD: { majorSingular: 'Bahraini Dinar', majorPlural: 'Bahraini Dinars', minorSingular: 'Fils', minorPlural: 'Fils' },
    OMR: { majorSingular: 'Omani Rial', majorPlural: 'Omani Rials', minorSingular: 'Baisa', minorPlural: 'Baisa' },
    JOD: { majorSingular: 'Jordanian Dinar', majorPlural: 'Jordanian Dinars', minorSingular: 'Fils', minorPlural: 'Fils' },
    TND: { majorSingular: 'Tunisian Dinar', majorPlural: 'Tunisian Dinars', minorSingular: 'Millime', minorPlural: 'Millimes' },
    IQD: { majorSingular: 'Iraqi Dinar', majorPlural: 'Iraqi Dinars', minorSingular: 'Fils', minorPlural: 'Fils' },
    LYD: { majorSingular: 'Libyan Dinar', majorPlural: 'Libyan Dinars', minorSingular: 'Dirham', minorPlural: 'Dirhams' },
  }

  const currInfo = currencyNames[code] || {
    majorSingular: code,
    majorPlural: code,
    minorSingular: 'Cent',
    minorPlural: 'Cents',
  }

  // Work in the currency's real minor units so 3-decimal currencies (KWD,
  // BHD, OMR) and 0-decimal currencies (JPY) are both rendered correctly.
  let fractionDigits = currInfo.noMinor ? 0 : 2
  try {
    fractionDigits = currInfo.noMinor ? 0 : getCurrencyFractionDigits(code)
  } catch {
    // Unknown/invalid currency keeps the two-decimal fallback.
  }
  const factor = 10 ** fractionDigits
  const totalMinor = Math.round(Math.abs(amount) * factor)
  const wholeUnits = Math.floor(totalMinor / factor)
  const minorUnits = totalMinor - wholeUnits * factor

  const wholeWords = numberToEnglishWords(wholeUnits)
  const majorName = wholeUnits === 1 ? currInfo.majorSingular : currInfo.majorPlural

  if (totalMinor === 0) {
    return `Zero ${majorName} Only`
  }

  let result = wholeUnits > 0 || minorUnits === 0 ? `${wholeWords} ${majorName}` : ''

  if (!currInfo.noMinor && fractionDigits > 0 && minorUnits > 0) {
    const minorWords = numberToEnglishWords(minorUnits)
    const minorName = minorUnits === 1
      ? (currInfo.minorSingular || 'Cent')
      : (currInfo.minorPlural || 'Cents')
    result = wholeUnits > 0
      ? `${result} and ${minorWords} ${minorName}`
      : `${minorWords} ${minorName}`
  }

  return `${result.trim()} Only`
}
