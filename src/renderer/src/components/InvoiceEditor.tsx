import { useState, useEffect, type ChangeEvent } from 'react'
import {
  type DocumentDefaults,
  type DocumentKind,
  type DocumentStatus,
  type DocumentTemplate,
  type DocumentTemplateContent,
  type InvoiceDetails,
  type LineItem,
  type SavedInvoice,
  type TableColumnMapping,
  type TemplateSlotMapping,
  inferTableColumnRole,
} from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'
import { localDate } from '../utils'
import { POPULAR_CURRENCIES, WORLD_CURRENCIES } from '../../../shared/currencies'
import Sidebar, { type ActiveView } from './Sidebar'
import InvoicePreview from './InvoicePreview'
import VoidDialog from './VoidDialog'

type Totals = { subtotal: number; tax: number; total: number }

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
  onReturnToWorkspace: () => void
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
  onReturnToWorkspace,
  onOpenSettings,
  onOpenAppearance,
}: Props) {
  const [isTableEnlarged, setIsTableEnlarged] = useState(false)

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
        ((matchingTemplate.layoutPlan.slots && matchingTemplate.layoutPlan.slots.length > 0) ||
          matchingTemplate.layoutPlan.tableLayout),
    )

  const templateColumns = matchingTemplate?.layoutPlan?.tableLayout?.columns || []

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

  // Dynamic table capacity guard based on drawn boundary & 37px row units
  const tableCapacityInfo = (() => {
    if (!matchingTemplate?.layoutPlan?.tableLayout) {
      return { isAtCapacity: false, maxRowsEstimate: 99, currentRows: items.length, remainingSpacePct: 100 }
    }
    const table = matchingTemplate.layoutPlan.tableLayout
    const headerTop = table.headerY ?? table.y ?? 0
    const startY =
      table.startY && table.startY - headerTop <= 3.4
        ? table.startY
        : Number((headerTop + 3.3).toFixed(2))
    const endY =
      table.endY ??
      (table.y !== undefined && table.height !== undefined ? table.y + table.height : 70)
    const totalTableHeightPct = Math.max(10, endY - startY)
    const availHeightPx = (totalTableHeightPct / 100) * 1120

    // Total available row units of 37px that can fit into the table's vertical height
    const maxTableCapacityUnits = Math.max(1, Math.floor(availHeightPx / 37))

    // Estimate description column width to accurately model text wraps
    const descCol = table.columns?.find(
      (c) => (c.role || inferTableColumnRole(c.label, c.key)) === 'description',
    )
    const descColWidthPct = descCol?.widthPercent || 35
    const tableWidthPx = 794 * ((table.width ?? 84) / 100)
    const colWidthPx = tableWidthPx * (descColWidthPct / 100)
    // Strict text wrap model matching preview column (max ~28 characters per line)
    const charsPerLine = Math.min(28, Math.max(15, Math.floor((colWidthPx - 16) / 8.5)))

    // Function to calculate exact line units used by a string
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

    // Row length in pixels: base 37px (fits 1-2 lines), expanding naturally with extra lines (~15px per line)
    const getRowLengthPx = (item: LineItem): number => {
      let linesInRow = getLineUnits(item.description || '')
      if (item.customColumns) {
        for (const val of Object.values(item.customColumns)) {
          if (typeof val === 'string' && val.length > 0) {
            linesInRow = Math.max(linesInRow, getLineUnits(val))
          }
        }
      }
      return linesInRow <= 2 ? 37 : 37 + (linesInRow - 2) * 15
    }

    // 1. Total table height (in px) of the drawn table boundary
    const totalTableHeight = table.maxRows
      ? Math.min(availHeightPx, table.maxRows * 37)
      : availHeightPx

    // 2. Currently existing summation of row lengths
    const sumExistingRowLengths = items.reduce((sum, item) => sum + getRowLengthPx(item), 0)

    // 3. Remaining table height = total table height - existing summation of row lengths
    const remainingTableHeight = totalTableHeight - sumExistingRowLengths

    // 4. Number of rows allowed to be inputted (each requiring minimum 37px)
    const allowedAdditionalRows = Math.max(0, Math.floor(remainingTableHeight / 37))

    // 5. Strictly limited: if remaining space < 37px (0 allowed additional rows), reject adding another row
    const isAtCapacity = allowedAdditionalRows === 0

    return {
      isAtCapacity,
      maxRowsEstimate: Math.max(1, Math.floor(totalTableHeight / 37)),
      currentRows: items.length,
      usedPx: Math.round(sumExistingRowLengths),
      availPx: Math.round(totalTableHeight),
      allowedAdditionalRows,
      remainingUnits: allowedAdditionalRows,
      remainingSpacePct: Number(((Math.max(0, remainingTableHeight) / 1120) * 100).toFixed(1)),
      totalTableHeightPct: Number(totalTableHeightPct.toFixed(1)),
    }
  })()

  const getSlotValue = (slot: TemplateSlotMapping): string => {
    // 1. Direct 1:1 individual slot value stored strictly by unique slot.id
    if (details.customFields?.[slot.id] !== undefined) {
      return details.customFields[slot.id]
    }

    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''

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
    const isShipTo = label.includes('ship') || role.includes('ship')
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

    setDetails((curr) => {
      if (!curr) return curr
      const next = { ...curr }

      // Store exclusively under this slot's unique ID
      next.customFields = {
        ...(curr.customFields || {}),
        [slot.id]: value,
      }

      // Sync primary customer / bill-to name to details.customerName for DB listing / history
      const isShipTo = label.includes('ship') || role.includes('ship')
      if (
        !isShipTo &&
        (role === 'customer_name' ||
          label.includes('customer name') ||
          label.includes('client name') ||
          label.includes('bill to'))
      ) {
        next.customerName = value
      } else if (!isShipTo && (role === 'customer_email' || label.includes('customer email'))) {
        next.customerEmail = value
      } else if (!isShipTo && (role === 'customer_address' || label.includes('customer address'))) {
        next.customerAddress = value
      } else if (role === 'company_name' || label.includes('company name')) {
        next.companyName = value
      } else if (role === 'issue_date' || (label.includes('date') && !label.includes('due'))) {
        next.issueDate = value
      } else if (role === 'due_date' || label.includes('due date')) {
        next.dueDate = value
      } else if (role === 'notes' || label.includes('notes') || label.includes('terms')) {
        next.notes = value
      }

      return next
    })
    setIsDirty(true)
  }

  return (
    <div className="app-shell">
      <Sidebar
        isEditorMode={true}
        activeView={activeView}
        onNavigateInvoices={onReturnToWorkspace}
        onNavigateTemplates={onNavigateTemplates}
        onNavigateHistory={() => {}}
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
              <p className="intro">Add the details below. Totals update automatically as you edit.</p>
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
                        {previewMode === 'template'
                          ? 'Inputs adapt to your mapped template text boxes & table.'
                          : 'Using standard built-in layout.'}
                      </small>
                    </div>
                  </div>
                  <div className="preview-mode-toggle">
                    <button
                      type="button"
                      className={previewMode === 'generated' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('generated')}
                      title="Switch to standard generated mode"
                    >
                      ▦ Standard
                    </button>
                    <button
                      type="button"
                      className={previewMode === 'template' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('template')}
                      title="Switch to custom business template mode"
                    >
                      ▧ Templated
                    </button>
                  </div>
                </div>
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
                      {matchingTemplate!.layoutPlan!.slots.map((slot) => {
                        const role = slot.role?.toLowerCase() || ''
                        const label = slot.label?.toLowerCase() || ''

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
                                <strong>{slot.label}</strong>
                              </span>
                            </label>
                          )
                        }

                        const isTotalRole =
                          role === 'total' ||
                          label.includes('total due') ||
                          label.includes('grand total') ||
                          label.includes('gross total') ||
                          label.includes('balance due') ||
                          label.includes('amount payable') ||
                          label.includes('amount due') ||
                          (label.includes('total') && !label.includes('sub') && !label.includes('item'))

                        const isSubtotalRole =
                          role === 'subtotal' ||
                          label.includes('subtotal') ||
                          label.includes('sub total') ||
                          label.includes('excluding vat') ||
                          label.includes('net total')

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
                          (role === 'tax' ||
                            label.includes('sales tax') ||
                            label.includes('total vat') ||
                            label.includes('tax amount') ||
                            label.includes('vat amount') ||
                            label.includes('total tax') ||
                            label === 'tax' ||
                            label === 'vat')

                        if (isTotalRole || isSubtotalRole || isTaxRole) {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label} (Auto-calculated)
                              <input
                                readOnly
                                value={
                                  isSubtotalRole
                                    ? currencyFormat.format(totals.subtotal)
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
                          label.includes('invoice #') ||
                          label.includes('invoice no')
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label}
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
                          role === 'valid_until_date' ||
                          label.includes('date')
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label}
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
                          label.includes('notes') ||
                          label.includes('terms') ||
                          label.includes('instructions')
                        ) {
                          return (
                            <label
                              className="field full-field"
                              key={slot.id}
                              style={{ gridColumn: '1 / -1' }}
                            >
                              {slot.label}
                              <textarea
                                rows={3}
                                value={getSlotValue(slot)}
                                onChange={(e) => updateSlotValue(slot, e.target.value)}
                                placeholder={`Enter ${slot.label}`}
                              />
                            </label>
                          )
                        }

                        return (
                          <label className="field" key={slot.id}>
                            {slot.label}
                            <input
                              type="text"
                              value={getSlotValue(slot)}
                              onChange={(e) => updateSlotValue(slot, e.target.value)}
                              placeholder={`Enter ${slot.label}`}
                            />
                          </label>
                        )
                      })}
                    </div>
                  </section>

                  {/* Templated Line Items Table */}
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
                              const isNumeric = role === 'quantity' || role === 'unit_price' || role === 'total'
                              return (
                                <span
                                  key={col.id}
                                  style={{
                                    textAlign: isNumeric ? 'right' : 'left',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={col.label}
                                >
                                  {col.label}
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
                                  const lineTotal = (
                                    (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                                  ).toFixed(2)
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
                                if (role === 'quantity') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={item.quantity}
                                      onChange={(e) => updateItem(item.id, 'quantity', e.target.value)}
                                    />
                                  )
                                }
                                if (role === 'unit_price') {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={item.unitPrice}
                                      onChange={(e) => updateItem(item.id, 'unitPrice', e.target.value)}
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
                                      onChange={(e) => updateItem(item.id, 'description', e.target.value)}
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
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setItems((curr) =>
                                        curr.map((it) =>
                                          it.id === item.id
                                            ? {
                                                ...it,
                                                customColumns: {
                                                  ...(it.customColumns || {}),
                                                  [col.key]: val,
                                                  [col.id]: val,
                                                },
                                              }
                                            : it,
                                        ),
                                      )
                                      setIsDirty(true)
                                    }}
                                    placeholder={col.label}
                                  />
                                )
                              })}
                              <button
                                className="remove-item"
                                type="button"
                                disabled={items.length === 1}
                                onClick={() => {
                                  setItems((curr) => curr.filter((it) => it.id !== item.id))
                                  setIsDirty(true)
                                }}
                                style={{ width: '28px', height: '28px', justifySelf: 'center' }}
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
                      <>
                        <div
                          className="items-label-row"
                          onClick={() => setIsTableEnlarged(true)}
                          style={{ cursor: 'pointer' }}
                          title="Click header to enlarge table view"
                        >
                          <span>Description</span>
                          <span>Qty</span>
                          <span>Unit price</span>
                          <span />
                        </div>
                        <div className="line-item-list">
                          {items.map((item) => (
                            <div className="line-item-input" key={item.id}>
                              <textarea
                                aria-label="Item description"
                                rows={1}
                                value={item.description}
                                onChange={(event) => updateItem(item.id, 'description', event.target.value)}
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
                                min="0"
                                step="1"
                                value={item.quantity}
                                onChange={(event) => updateItem(item.id, 'quantity', event.target.value)}
                              />
                              <input
                                aria-label="Unit price"
                                type="number"
                                min="0"
                                step="0.01"
                                value={item.unitPrice}
                                onChange={(event) => updateItem(item.id, 'unitPrice', event.target.value)}
                                placeholder="0.00"
                              />
                              <button
                                className="remove-item"
                                type="button"
                                aria-label="Remove item"
                                disabled={items.length === 1}
                                onClick={() => {
                                  setItems((current) => current.filter((entry) => entry.id !== item.id))
                                  setIsDirty(true)
                                }}
                              >
                                ×
                              </button>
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
                          tableCapacityInfo.isAtCapacity
                            ? `Table height limit reached for this template (approx. ${tableCapacityInfo.maxRowsEstimate} rows max)`
                            : 'Add another row'
                        }
                        onClick={() => {
                          if (tableCapacityInfo.isAtCapacity) return
                          setItems((current) => [
                            ...current,
                            {
                              id: `${Date.now()}-${Math.random()}`,
                              description: '',
                              quantity: '1',
                              unitPrice: '',
                              customColumns: {},
                            },
                          ])
                          setIsDirty(true)
                        }}
                      >
                        ＋ Add line item
                      </button>
                      {tableCapacityInfo.isAtCapacity && (
                        <span className="table-capacity-warning">
                          ⚠️ Table boundary full ({tableCapacityInfo.currentRows} items fill the drawn table area)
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
                          step="0.01"
                          value={details.taxRate}
                          onChange={updateDetails}
                        />
                      </label>
                    </div>
                  </section>
                </>
              ) : (
                <>
                  {/* Standard Generated Form Sections */}
                  {/* Section 01 — Your business */}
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
                      Business address
                      <input
                        name="companyAddress"
                        value={details.companyAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                        autoComplete="street-address"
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
                      Customer address
                      <input
                        name="customerAddress"
                        value={details.customerAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                      />
                    </label>
                  </section>

                  {/* Section 03 — Items and pricing */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">03</span>
                      <div>
                        <h2>Items and pricing</h2>
                        <p>Amounts are calculated by the app.</p>
                      </div>
                    </div>
                    <div className="items-label-row">
                      <span>Description</span>
                      <span>Qty</span>
                      <span>Unit price</span>
                      <span />
                    </div>
                    <div className="line-item-list">
                      {items.map((item) => (
                        <div className="line-item-input" key={item.id}>
                          <input
                            aria-label="Item description"
                            value={item.description}
                            onChange={(event) => updateItem(item.id, 'description', event.target.value)}
                            placeholder="Product or service"
                          />
                          <input
                            aria-label="Quantity"
                            type="number"
                            min="0"
                            step="1"
                            value={item.quantity}
                            onChange={(event) => updateItem(item.id, 'quantity', event.target.value)}
                          />
                          <input
                            aria-label="Unit price"
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(event) => updateItem(item.id, 'unitPrice', event.target.value)}
                            placeholder="0.00"
                          />
                          <button
                            className="remove-item"
                            type="button"
                            aria-label="Remove item"
                            disabled={items.length === 1}
                            onClick={() => {
                              setItems((current) => current.filter((entry) => entry.id !== item.id))
                              setIsDirty(true)
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      className="add-item-button"
                      type="button"
                      onClick={() => {
                        setItems((current) => [
                          ...current,
                          {
                            id: `${Date.now()}-${Math.random()}`,
                            description: '',
                            quantity: '1',
                            unitPrice: '',
                          },
                        ])
                        setIsDirty(true)
                      }}
                    >
                      ＋ Add line item
                    </button>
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
                    <label className="field full-field">
                      Notes or payment terms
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
            </fieldset>

            {/* Preview column */}
            <aside className="preview-column">
              <div className="preview-toolbar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className={`draft-badge status-${documentStatus}`}>
                    {documentStatus.toUpperCase()}
                  </span>
                </div>
                <div className="preview-actions">
                  {documentStatus === 'draft' && (
                    <>
                      <button className="save-button" disabled={!canSave} onClick={onSaveDraft}>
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
                            : 'Issue invoice'}
                      </button>
                    </>
                  )}
                  {documentStatus === 'issued' && (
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
                        const document = savedDocuments.find((entry) => entry.id === currentId)
                        if (document) onExportPdf(document)
                      }}
                    >
                      {isExportingPdf
                        ? 'Preparing PDF…'
                        : pdfExportSuccessId === currentId
                          ? 'PDF exported'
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
                                const isNumeric = role === 'quantity' || role === 'unit_price' || role === 'total'
                                return (
                                  <div
                                    key={`enlarged-hdr-${col.id}`}
                                    style={{
                                      textAlign: isNumeric ? 'right' : 'left',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px',
                                      alignItems: isNumeric ? 'flex-end' : 'flex-start',
                                    }}
                                  >
                                    <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b' }}>
                                      {col.label}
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
                                      const lineTotal = (
                                        (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                                      ).toFixed(2)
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
                                    if (role === 'quantity') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="number"
                                          min="0"
                                          step="1"
                                          value={item.quantity}
                                          onChange={(e) => updateItem(item.id, 'quantity', e.target.value)}
                                          placeholder={col.label}
                                          style={{ textAlign: 'right' }}
                                        />
                                      )
                                    }
                                    if (role === 'unit_price') {
                                      return (
                                        <input
                                          key={`enlarged-${col.id}`}
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={item.unitPrice}
                                          onChange={(e) => updateItem(item.id, 'unitPrice', e.target.value)}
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
                                          onChange={(e) => updateItem(item.id, 'description', e.target.value)}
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
                                        onChange={(e) => {
                                          const val = e.target.value
                                          setItems((curr) =>
                                            curr.map((it) =>
                                              it.id === item.id
                                                ? {
                                                    ...it,
                                                    customColumns: {
                                                      ...(it.customColumns || {}),
                                                      [col.key]: val,
                                                      [col.id]: val,
                                                    },
                                                  }
                                                : it,
                                            ),
                                          )
                                          setIsDirty(true)
                                        }}
                                        placeholder={col.label}
                                      />
                                    )
                                  })}
                                  <button
                                    className="enlarged-row-remove-btn"
                                    type="button"
                                    disabled={items.length === 1}
                                    onClick={() => {
                                      setItems((curr) => curr.filter((it) => it.id !== item.id))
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
                                gridTemplateColumns: 'minmax(280px, 3fr) minmax(90px, 1fr) minmax(130px, 1.2fr) minmax(130px, 1.2fr) 44px',
                              }}
                            >
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b' }}>DESCRIPTION</span>
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'right' }}>QTY</span>
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'right' }}>UNIT PRICE</span>
                              <span style={{ fontWeight: 700, fontSize: '12px', color: '#1e293b', textAlign: 'right' }}>TOTAL</span>
                              <span style={{ width: '36px' }} />
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {items.map((item) => {
                                const lineTotal = (
                                  (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                                ).toFixed(2)
                                return (
                                  <div
                                    className="enlarged-grid-row"
                                    key={`enlarged-std-${item.id}`}
                                    style={{
                                      gridTemplateColumns: 'minmax(280px, 3fr) minmax(90px, 1fr) minmax(130px, 1.2fr) minmax(130px, 1.2fr) 44px',
                                    }}
                                  >
                                    <textarea
                                      rows={1}
                                      value={item.description}
                                      onChange={(e) => updateItem(item.id, 'description', e.target.value)}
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
                                      min="0"
                                      step="1"
                                      value={item.quantity}
                                      onChange={(e) => updateItem(item.id, 'quantity', e.target.value)}
                                      style={{ textAlign: 'right' }}
                                    />
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={item.unitPrice}
                                      onChange={(e) => updateItem(item.id, 'unitPrice', e.target.value)}
                                      placeholder="0.00"
                                      style={{ textAlign: 'right' }}
                                    />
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
                                        setItems((curr) => curr.filter((it) => it.id !== item.id))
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
                            tableCapacityInfo.isAtCapacity
                              ? `Table height limit reached for this template (approx. ${tableCapacityInfo.maxRowsEstimate} rows max)`
                              : 'Add another row'
                          }
                          onClick={() => {
                            if (tableCapacityInfo.isAtCapacity) return
                            setItems((current) => [
                              ...current,
                              {
                                id: `${Date.now()}-${Math.random()}`,
                                description: '',
                                quantity: '1',
                                unitPrice: '',
                                customColumns: {},
                              },
                            ])
                            setIsDirty(true)
                          }}
                        >
                          ＋ Add Line Item
                        </button>
                        {tableCapacityInfo.isAtCapacity && (
                          <span className="table-capacity-warning">
                            ⚠️ Table boundary full ({tableCapacityInfo.currentRows} items fill the drawn table area)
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
                              step="0.1"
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
                  Enter your business name, customer name, and at least one complete item to save.
                </p>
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
              />

              <p className="preview-disclaimer">
                {previewMode === 'template'
                  ? 'Inputs are mapped directly into this document template.'
                  : 'Draft preview. Confirm details and numbering before issuing. Totals are calculated locally.'}
              </p>
            </aside>
          </div>
        </section>
      </main>
    </div>
  )
}
