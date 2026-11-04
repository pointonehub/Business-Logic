import React, { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { TableColumnRole } from '../../../shared/invoice'

export interface TableColumnRoleMeta {
  role: TableColumnRole
  label: string
  category: 'core' | 'quantity_pricing' | 'calculation' | 'tax'
  categoryLabel: string
  description: string
  behavior: string
}

export const TABLE_COLUMN_ROLE_DEFINITIONS: Record<TableColumnRole, TableColumnRoleMeta> = {
  description: {
    role: 'description',
    label: 'Description',
    category: 'core',
    categoryLabel: 'Core',
    description: 'Main product name, service title, or line item narrative description.',
    behavior: 'Multiline text wrapping across available table row width.',
  },
  quantity: {
    role: 'quantity',
    label: 'Quantity (Qty)',
    category: 'quantity_pricing',
    categoryLabel: 'Quantity',
    description: 'Number of units, hours, or items delivered for this line.',
    behavior: 'Numeric factor; multiplied by Unit Price to compute line total.',
  },
  unit: {
    role: 'unit',
    label: 'Unit of Measure (UOM)',
    category: 'quantity_pricing',
    categoryLabel: 'Measure',
    description: 'Physical or service measurement unit (e.g. pcs, hrs, kg, sets, m).',
    behavior: 'Informational label displayed alongside or after quantity.',
  },
  unit_price: {
    role: 'unit_price',
    label: 'Unit Price / Rate',
    category: 'quantity_pricing',
    categoryLabel: 'Rate',
    description: 'Base cost or rate charged per single unit before tax or discount.',
    behavior: 'Monetary rate; multiplied by Quantity to compute gross amount.',
  },
  discount: {
    role: 'discount',
    label: 'Line Discount (Disc %)',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Percentage or fixed price reduction granted specifically on this line.',
    behavior: 'Subtracted from (Qty × Unit Price) to reduce net line total.',
  },
  total: {
    role: 'total',
    label: 'Line Total (Net Value)',
    category: 'calculation',
    categoryLabel: 'Calculation',
    description: 'Final net payable amount for this item before document-level totals.',
    behavior: 'Auto-calculated: (Qty × Unit Price) minus line discount.',
  },
  tax_rate: {
    role: 'tax_rate',
    label: 'Line Tax Rate / Treatment',
    category: 'tax',
    categoryLabel: 'Tax',
    description: 'Applicable VAT, GST, or sales tax rate percentage for this specific item (e.g. 7.5%, 20%, 0%).',
    behavior: 'Applies line-specific tax rate in tax breakdown computations.',
  },
  tax_amount: {
    role: 'tax_amount',
    label: 'Line Tax Amount',
    category: 'tax',
    categoryLabel: 'Tax',
    description: 'The exact currency amount of tax charged directly on this line item.',
    behavior: 'Computed from Line Total × Line Tax Rate.',
  },
  item_no: {
    role: 'item_no',
    label: 'Item # / S/N',
    category: 'core',
    categoryLabel: 'Identity',
    description: 'Sequential row number or serial index (1, 2, 3...) for item ordering.',
    behavior: 'Auto-numbered sequentially in printed document grid.',
  },
  custom: {
    role: 'custom',
    label: 'Custom Text Column',
    category: 'core',
    categoryLabel: 'Custom',
    description: 'Freeform text column (e.g. Part #, SKU, HSN/SAC Code, Batch #, Color).',
    behavior: 'Manual text entry per line item without calculation side-effects.',
  },
}

interface TableColumnRoleSelectProps {
  value: TableColumnRole
  onChange: (role: TableColumnRole) => void
  disabled?: boolean
}

export const TableColumnRoleSelect: React.FC<TableColumnRoleSelectProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [hoveredRole, setHoveredRole] = useState<TableColumnRole | null>(null)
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
    maxHeight: 320,
    direction: 'down',
  })

  const containerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const activeMeta = TABLE_COLUMN_ROLE_DEFINITIONS[value] || TABLE_COLUMN_ROLE_DEFINITIONS.custom
  const hoveredMeta = hoveredRole ? TABLE_COLUMN_ROLE_DEFINITIONS[hoveredRole] : null

  // Calculate fixed screen position for dropdown menu without clipping
  useEffect(() => {
    if (!isOpen || !containerRef.current) return

    const updateMenuPosition = () => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      const desiredMenuHeight = 320

      if (spaceBelow < desiredMenuHeight && spaceAbove > spaceBelow) {
        // Open upwards: Pin bottom 4px ABOVE container's top edge
        const bottom = window.innerHeight - rect.top + 4
        const maxHeight = Math.max(160, Math.min(desiredMenuHeight, spaceAbove - 20))
        setMenuPos({
          bottom,
          top: undefined,
          left: rect.left,
          width: Math.max(210, rect.width),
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
          width: Math.max(210, rect.width),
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

  const handleSelectRole = (role: TableColumnRole) => {
    onChange(role)
    setIsOpen(false)
    setHoveredRole(null)
  }

  const handleItemHover = (role: TableColumnRole, e: React.MouseEvent<HTMLButtonElement>) => {
    setHoveredRole(role)
    const itemRect = e.currentTarget.getBoundingClientRect()
    const flyoutWidth = 275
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

  const roleList: TableColumnRole[] = [
    'description',
    'quantity',
    'unit',
    'unit_price',
    'discount',
    'total',
    'tax_rate',
    'tax_amount',
    'item_no',
    'custom',
  ]

  return (
    <div className="table-col-role-select-container" ref={containerRef}>
      {/* Trigger Button: matches .table-col-role-select size and appearance */}
      <button
        type="button"
        className={`table-col-role-trigger${isOpen ? ' active' : ''}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="table-col-role-label">{activeMeta.label}</span>
        <svg
          className="table-col-role-chevron"
          width="13"
          height="13"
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

      {/* Dropdown Menu via Portal */}
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            className={`special-function-dropdown-menu-portal table-col-role-dropdown-menu direction-${menuPos.direction}`}
            style={{
              position: 'fixed',
              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
              zIndex: 99990,
            }}
            role="listbox"
            onMouseLeave={() => setHoveredRole(null)}
          >
            <div className="dropdown-options-scroll" style={{ maxHeight: menuPos.maxHeight }}>
              {roleList.map((role) => {
                const item = TABLE_COLUMN_ROLE_DEFINITIONS[role]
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
              <span className="helper-flyout-title">{hoveredMeta.label}</span>
              <span className={`helper-flyout-badge ${hoveredMeta.category}`}>
                {hoveredMeta.categoryLabel}
              </span>
            </div>
            <p className="helper-flyout-desc">{hoveredMeta.description}</p>
            <div className="helper-flyout-source">
              <span className="source-label">Behavior:</span>
              <span className="source-value">{hoveredMeta.behavior}</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
