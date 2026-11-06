import React, { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'

export type CalculationSlotRole =
  | 'subtotal'
  | 'discount'
  | 'shipping'
  | 'tax'
  | 'tax_rate'
  | 'total'
  | 'amount_in_words'
  | 'amount_paid'
  | 'balance_due'

export type AppFilledSlotRole =
  | 'invoice_number'
  | 'issue_date'
  | 'due_date'
  | 'supply_date'
  | 'currency'
  | 'valid_until_date'
  | 'company_name'
  | 'company_address'
  | 'company_email'
  | 'company_phone'
  | 'company_tax_id'
  | 'company_registration_number'
  | 'customer_name'
  | 'customer_address'
  | 'customer_email'
  | 'customer_phone'
  | 'customer_tax_id'
  | 'customer_id'
  | 'po_number'
  | 'shipping_name'
  | 'shipping_address'
  | 'shipping_phone'
  | 'shipping_email'
  | 'payment_terms'
  | 'payment_instructions'
  | 'delivery_terms'
  | 'payment_method'
  | 'notes'

export type SpecialFunctionRole = CalculationSlotRole | AppFilledSlotRole | 'manual_value'

export interface SpecialFunctionMeta {
  role: SpecialFunctionRole
  label: string
  category: 'manual' | 'app_filled' | 'calculation'
  categoryLabel: string
  description: string
  source: string
}

export const SPECIAL_FUNCTION_DEFINITIONS: Record<SpecialFunctionRole, SpecialFunctionMeta> = {
  manual_value: {
    role: 'manual_value',
    label: 'Manual value',
    category: 'manual',
    categoryLabel: 'Manual',
    description: 'A freeform text field filled in manually for each document draft.',
    source: 'Document entry form',
  },
  // App-filled values
  invoice_number: {
    role: 'invoice_number',
    label: 'Invoice number',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Official sequential document number automatically assigned when issued.',
    source: 'Auto-assigned on issue',
  },
  issue_date: {
    role: 'issue_date',
    label: 'Issue date',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'The official publication or creation date of the invoice.',
    source: 'Document issue date',
  },
  due_date: {
    role: 'due_date',
    label: 'Due date',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Payment settlement deadline calculated from payment terms.',
    source: 'Payment terms / due date',
  },
  supply_date: {
    role: 'supply_date',
    label: 'Supply date',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Date goods or services were delivered. Required for commercial tax invoices.',
    source: 'Delivery / supply date',
  },
  currency: {
    role: 'currency',
    label: 'Currency code (e.g. NGN)',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Document 3-letter currency code (e.g. NGN, USD, EUR) or active currency.',
    source: 'Business Setup or Draft Currency',
  },
  valid_until_date: {
    role: 'valid_until_date',
    label: 'Valid until date',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Quote or price estimate expiration date for proforma documents.',
    source: 'Quote validity period',
  },
  company_name: {
    role: 'company_name',
    label: 'Business name',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: "Your organization's registered trade name.",
    source: 'Business Setup (Settings)',
  },
  company_address: {
    role: 'company_address',
    label: 'Business address',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Official physical business address, city, and postal code.',
    source: 'Business Setup (Settings)',
  },
  company_phone: {
    role: 'company_phone',
    label: 'Business phone',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Primary customer support or office telephone contact.',
    source: 'Business Setup (Settings)',
  },
  company_email: {
    role: 'company_email',
    label: 'Business email',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Official business correspondence and billing email address.',
    source: 'Business Setup (Settings)',
  },
  company_tax_id: {
    role: 'company_tax_id',
    label: 'Business tax ID',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Official VAT identification, TIN, or sales tax number.',
    source: 'Business Setup (Settings)',
  },
  company_registration_number: {
    role: 'company_registration_number',
    label: 'Business registration number',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Corporate registration or company incorporation number (RC / LLC).',
    source: 'Business Setup (Settings)',
  },
  customer_name: {
    role: 'customer_name',
    label: 'Customer name',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'The bill-to customer or organization. Indexed for database search.',
    source: 'Client / customer profile',
  },
  customer_address: {
    role: 'customer_address',
    label: 'Customer address',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Billing or correspondence address of the client.',
    source: 'Client / customer profile',
  },
  customer_phone: {
    role: 'customer_phone',
    label: 'Customer phone',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Telephone number of the client or recipient account.',
    source: 'Client / customer profile',
  },
  customer_email: {
    role: 'customer_email',
    label: 'Customer email',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Billing contact email address where invoices are delivered.',
    source: 'Client / customer profile',
  },
  customer_tax_id: {
    role: 'customer_tax_id',
    label: 'Customer tax ID',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: "Client's VAT identification or tax registration code.",
    source: 'Client / customer profile',
  },
  customer_id: {
    role: 'customer_id',
    label: 'Customer ID',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Account code or client reference identification number.',
    source: 'Client account record',
  },
  po_number: {
    role: 'po_number',
    label: 'PO / reference',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: "Customer's official purchase order or external reference code.",
    source: 'Document entry form',
  },
  shipping_name: {
    role: 'shipping_name',
    label: 'Ship-to name',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Name of the recipient or receiving warehouse / department.',
    source: 'Shipping destination',
  },
  shipping_address: {
    role: 'shipping_address',
    label: 'Shipping address',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Physical delivery location if different from billing address.',
    source: 'Shipping destination',
  },
  shipping_phone: {
    role: 'shipping_phone',
    label: 'Ship-to phone',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Contact phone number for courier or delivery receipt.',
    source: 'Shipping destination',
  },
  shipping_email: {
    role: 'shipping_email',
    label: 'Ship-to email',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Notification email for tracking updates and dispatch alerts.',
    source: 'Shipping destination',
  },
  payment_terms: {
    role: 'payment_terms',
    label: 'Payment terms',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Commercial payment conditions (e.g. Net 30, Due on Receipt, 50% upfront).',
    source: 'Document terms or Business Setup',
  },
  payment_instructions: {
    role: 'payment_instructions',
    label: 'Payment instructions',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Bank account number, wire instructions, or accepted payment methods.',
    source: 'Business Setup (Settings)',
  },
  delivery_terms: {
    role: 'delivery_terms',
    label: 'Delivery terms',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Incoterms or delivery timeline rules (e.g. FOB Destination, 3-5 days).',
    source: 'Document delivery terms',
  },
  payment_method: {
    role: 'payment_method',
    label: 'Payment method / mode',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Payment settlement channel (e.g. Bank Transfer, Cheque, Card, Cash).',
    source: 'Document entry form',
  },
  notes: {
    role: 'notes',
    label: 'Notes',
    category: 'app_filled',
    categoryLabel: 'App-filled',
    description: 'Custom notes, terms, or footer remarks directed to the client.',
    source: 'Document footer notes',
  },
  // Calculations
  subtotal: {
    role: 'subtotal',
    label: 'Subtotal',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Sum of all line-item amounts before taxes, discounts, or shipping.',
    source: 'Auto-calculated from line items',
  },
  discount: {
    role: 'discount',
    label: 'Discount',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Overall price reduction or promotional rebate deducted from subtotal.',
    source: 'Auto-calculated discount',
  },
  shipping: {
    role: 'shipping',
    label: 'Shipping / Handling',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Freight, courier, or packaging charges added to the bill.',
    source: 'Shipping fee',
  },
  tax: {
    role: 'tax',
    label: 'Tax amount',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Total VAT or sales tax calculated across all taxable items.',
    source: 'Auto-calculated tax amount',
  },
  tax_rate: {
    role: 'tax_rate',
    label: 'Tax rate',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Effective tax percentage applied across this invoice (e.g. 7.5%).',
    source: 'Invoice tax rate (%)',
  },
  total: {
    role: 'total',
    label: 'Total',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Final gross invoice total (Subtotal - Discount + Shipping + Tax).',
    source: 'Auto-calculated final total',
  },
  amount_in_words: {
    role: 'amount_in_words',
    label: 'Amount in words (total)',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Total payable converted into official written English currency words.',
    source: 'Total amount & document currency',
  },
  amount_paid: {
    role: 'amount_paid',
    label: 'Amount paid / Deposit',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Advance deposit or upfront payments already received from customer.',
    source: 'Advance payment entry',
  },
  balance_due: {
    role: 'balance_due',
    label: 'Balance due',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Remaining outstanding balance to be settled (Total minus Amount paid).',
    source: 'Total - Amount Paid',
  },
}

const APP_FILLED_ROLES: SpecialFunctionRole[] = [
  'invoice_number',
  'issue_date',
  'due_date',
  'supply_date',
  'currency',
  'valid_until_date',
  'company_name',
  'company_address',
  'company_phone',
  'company_email',
  'company_tax_id',
  'company_registration_number',
  'customer_name',
  'customer_address',
  'customer_phone',
  'customer_email',
  'customer_tax_id',
  'customer_id',
  'po_number',
  'shipping_name',
  'shipping_address',
  'shipping_phone',
  'shipping_email',
  'payment_terms',
  'payment_instructions',
  'delivery_terms',
  'payment_method',
  'notes',
]

const CALCULATION_ROLES: SpecialFunctionRole[] = [
  'subtotal',
  'discount',
  'shipping',
  'tax',
  'tax_rate',
  'total',
  'amount_in_words',
  'amount_paid',
  'balance_due',
]

const LETTERHEAD_APP_FILLED_ROLES: SpecialFunctionRole[] = [
  'issue_date',
  'company_name',
  'company_address',
  'company_phone',
  'company_email',
  'company_tax_id',
  'company_registration_number',
  'customer_name',
  'customer_address',
  'customer_phone',
  'customer_email',
  'po_number',
  'delivery_terms',
  'notes',
]

const PROFORMA_META: Partial<
  Record<SpecialFunctionRole, { label: string; description: string; source: string }>
> = {
  invoice_number: {
    label: 'Pro forma invoice number',
    description: 'Official sequential pro forma invoice number automatically assigned when issued.',
    source: 'Auto-assigned on issue',
  },
}

const LETTERHEAD_META: Partial<
  Record<SpecialFunctionRole, { label: string; description: string; source: string }>
> = {
  issue_date: {
    label: 'Letter date',
    description: 'The date printed on the letter.',
    source: 'Recipient & document details',
  },
  customer_name: {
    label: 'Recipient name',
    description: 'Name of the person or organization receiving the letter.',
    source: 'Recipient details',
  },
  customer_address: {
    label: 'Recipient address',
    description: 'Postal address of the letter recipient.',
    source: 'Recipient details',
  },
  customer_phone: {
    label: 'Recipient phone',
    description: 'Phone number of the letter recipient.',
    source: 'Recipient details',
  },
  customer_email: {
    label: 'Recipient email',
    description: 'Email address of the letter recipient.',
    source: 'Recipient details',
  },
  po_number: {
    label: 'Subject / reference',
    description: 'Subject or reference line printed above the letter body.',
    source: 'Letter content',
  },
  delivery_terms: {
    label: 'Sign-off & signatory',
    description: 'Valediction and signatory block printed near the bottom of the letter.',
    source: 'Letter content',
  },
  notes: {
    label: 'Letter body',
    description: 'Main body text of the letter.',
    source: 'Letter content',
  },
  company_tax_id: {
    label: 'VAT / Tax ID',
    description: "Your organization's VAT or tax identification number.",
    source: 'Business Setup (Settings)',
  },
  company_registration_number: {
    label: 'Registration number',
    description: 'Corporate registration or company incorporation number.',
    source: 'Business Setup (Settings)',
  },
}

interface SpecialFunctionSelectProps {
  value: SpecialFunctionRole
  onChange: (role: SpecialFunctionRole) => void
  disabled?: boolean
  documentKind?: 'commercial' | 'proforma' | 'other'
}

export const SpecialFunctionSelect: React.FC<SpecialFunctionSelectProps> = ({
  value,
  onChange,
  disabled = false,
  documentKind,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [hoveredRole, setHoveredRole] = useState<SpecialFunctionRole | null>(null)
  const [flyoutPos, setFlyoutPos] = useState<{ top: number; left: number; side: 'left' | 'right' } | null>(null)
  const [menuPos, setMenuPos] = useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
    direction: 'up' | 'down'
  }>({
    left: 0,
    width: 0,
    maxHeight: 310,
    direction: 'down',
  })

  const containerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const hoveredMeta = hoveredRole ? SPECIAL_FUNCTION_DEFINITIONS[hoveredRole] : null
  const isLetterhead = documentKind === 'other'
  const isProforma = documentKind === 'proforma'
  const appFilledRoles = isLetterhead ? LETTERHEAD_APP_FILLED_ROLES : APP_FILLED_ROLES
  const kindMetaFor = (role: SpecialFunctionRole) =>
    isLetterhead ? LETTERHEAD_META[role] : isProforma ? PROFORMA_META[role] : undefined
  const labelForRole = (role: SpecialFunctionRole) =>
    kindMetaFor(role)?.label || SPECIAL_FUNCTION_DEFINITIONS[role].label
  const activeLabel = labelForRole(value)
  const hoveredKindMeta = hoveredRole ? kindMetaFor(hoveredRole) : undefined

  // Calculate fixed screen position for the portal dropdown menu: NEVER overlaps the trigger button
  useEffect(() => {
    if (!isOpen || !containerRef.current) return

    const updateMenuPosition = () => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      const desiredMenuHeight = 310

      if (spaceBelow < desiredMenuHeight && spaceAbove > spaceBelow) {
        // Open upwards: Pin bottom 4px ABOVE container's top edge
        // This ensures the trigger button and its text are NEVER covered or overlapped!
        const bottom = window.innerHeight - rect.top + 4
        const maxHeight = Math.max(160, Math.min(desiredMenuHeight, spaceAbove - 20))
        setMenuPos({
          bottom,
          top: undefined,
          left: rect.left,
          width: rect.width,
          maxHeight,
          direction: 'up',
        })
      } else {
        // Open downwards: Pin top 4px BELOW container's bottom edge
        const top = rect.bottom + 4
        const maxHeight = Math.max(160, Math.min(desiredMenuHeight, spaceBelow - 20))
        setMenuPos({
          top,
          bottom: undefined,
          left: rect.left,
          width: rect.width,
          maxHeight,
          direction: 'down',
        })
      }
    }

    updateMenuPosition()
    window.addEventListener('resize', updateMenuPosition)
    window.addEventListener('scroll', updateMenuPosition, true)
    return () => {
      window.removeEventListener('resize', updateMenuPosition)
      window.removeEventListener('scroll', updateMenuPosition, true)
    }
  }, [isOpen])

  // Click outside and Escape handler
  useEffect(() => {
    if (!isOpen) return

    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setIsOpen(false)
        setHoveredRole(null)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
        setHoveredRole(null)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  const handleSelectRole = (role: SpecialFunctionRole) => {
    onChange(role)
    setIsOpen(false)
    setHoveredRole(null)
  }

  const handleItemHover = (role: SpecialFunctionRole, e: React.MouseEvent<HTMLButtonElement>) => {
    setHoveredRole(role)
    const itemRect = e.currentTarget.getBoundingClientRect()
    const flyoutWidth = 270
    const spaceToLeft = itemRect.left

    let left = 0
    let isLeft = true
    if (spaceToLeft >= flyoutWidth + 16) {
      left = itemRect.left - flyoutWidth - 10
      isLeft = true
    } else {
      left = itemRect.right + 10
      isLeft = false
    }

    const top = Math.max(16, Math.min(window.innerHeight - 175, itemRect.top - 6))
    setFlyoutPos({ top, left, side: isLeft ? 'left' : 'right' })
  }

  return (
    <div className="special-function-select-container" ref={containerRef}>
      {/* Trigger Button: Clean, elegant, showing the exact selected item name */}
      <button
        type="button"
        className={`field-special-function-trigger${isOpen ? ' active' : ''}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="trigger-label">{activeLabel}</span>
        <svg
          className="trigger-chevron"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
        >
          <path
            d="M3 5.25L7 9.25L11 5.25"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Dropdown Menu rendered via Portal to prevent any parent clipping */}
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            className={`special-function-dropdown-menu-portal direction-${menuPos.direction}`}
            style={{
              position: 'fixed',
              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
              left: menuPos.left,
              width: Math.max(260, menuPos.width),
              maxHeight: menuPos.maxHeight,
              zIndex: 99990,
            }}
            role="listbox"
            onMouseLeave={() => setHoveredRole(null)}
          >
            <div className="dropdown-options-scroll" style={{ maxHeight: menuPos.maxHeight }}>
              {/* App-filled values */}
              <div className="dropdown-group">
                <div className="dropdown-group-header">App-filled values</div>
                {appFilledRoles.map((role) => {
                  const item = SPECIAL_FUNCTION_DEFINITIONS[role]
                  const isSelected = value === role
                  return (
                    <button
                      key={role}
                      type="button"
                      className={`dropdown-option-item${isSelected ? ' selected' : ''}`}
                      onClick={() => handleSelectRole(role)}
                      onMouseEnter={(e) => handleItemHover(role, e)}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <span className="option-label">{labelForRole(role)}</span>
                      {isSelected && <span className="option-check">✓</span>}
                    </button>
                  )
                })}
              </div>

              {/* Calculations are only relevant to financial documents. */}
              {!isLetterhead && (
                <div className="dropdown-group">
                  <div className="dropdown-group-header">Calculated values</div>
                  {CALCULATION_ROLES.map((role) => {
                    const item = SPECIAL_FUNCTION_DEFINITIONS[role]
                    const isSelected = value === role
                    return (
                      <button
                        key={role}
                        type="button"
                        className={`dropdown-option-item${isSelected ? ' selected' : ''}`}
                        onClick={() => handleSelectRole(role)}
                        onMouseEnter={(e) => handleItemHover(role, e)}
                        role="option"
                        aria-selected={isSelected}
                      >
                        <span className="option-label">{item.label}</span>
                        {isSelected && <span className="option-check">✓</span>}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Manual entry */}
              <div className="dropdown-group">
                <div className="dropdown-group-header">Manual entry</div>
                <button
                  type="button"
                  className={`dropdown-option-item${value === 'manual_value' ? ' selected' : ''}`}
                  onClick={() => handleSelectRole('manual_value')}
                  onMouseEnter={(e) => handleItemHover('manual_value', e)}
                  role="option"
                  aria-selected={value === 'manual_value'}
                >
                  <span className="option-label">Manual value</span>
                  {value === 'manual_value' && <span className="option-check">✓</span>}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Floating Side Helper Popup via Portal: ALWAYS in front, NEVER clipped */}
      {isOpen &&
        hoveredMeta &&
        flyoutPos &&
        createPortal(
          <div
            className={`special-function-helper-flyout-portal side-${flyoutPos.side}`}
            style={{
              position: 'fixed',
              top: flyoutPos.top,
              left: flyoutPos.left,
              zIndex: 99999,
              pointerEvents: 'none',
            }}
            role="tooltip"
          >
            <div className="helper-flyout-header">
              <span className="helper-flyout-title">
                {hoveredKindMeta?.label || hoveredMeta.label}
              </span>
              <span className={`helper-flyout-badge ${hoveredMeta.category}`}>
                {hoveredMeta.categoryLabel}
              </span>
            </div>
            <p className="helper-flyout-desc">
              {hoveredKindMeta?.description || hoveredMeta.description}
            </p>
            <div className="helper-flyout-source">
              <span className="source-label">Source:</span>
              <span className="source-value">
                {hoveredKindMeta?.source || hoveredMeta.source}
              </span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
