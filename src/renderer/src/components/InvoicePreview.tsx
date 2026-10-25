import {
  type DocumentKind,
  type DocumentStatus,
  type DocumentTemplate,
  type DocumentTemplateContent,
  type InvoiceDetails,
  type LineItem,
  type TableColumnMapping,
  type TemplateSlotMapping,
  inferTableColumnRole,
} from '../../../shared/invoice'
import { roundMoney } from '../utils'

export type Totals = { subtotal: number; tax: number; total: number }

export function getSlotPreviewValue(
  slot: TemplateSlotMapping,
  details: InvoiceDetails,
  totals: Totals,
  currencyFormat: Intl.NumberFormat,
): string {
  // 1. Direct 1:1 individual slot value stored strictly by unique slot.id
  if (details.customFields?.[slot.id] !== undefined) {
    const val = details.customFields[slot.id]
    if (slot.role === 'checkbox') {
      return val === 'true' ? '✓' : ''
    }
    return val
  }

  const role = slot.role?.toLowerCase() || ''
  const label = slot.label?.toLowerCase() || ''

  // 2. System auto-calculated slots
  if (
    role === 'invoice_number' ||
    label.includes('invoice #') ||
    label.includes('invoice no') ||
    label.includes('doc #')
  ) {
    return details.invoiceNumber || 'INV-DRAFT'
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
  if (role === 'checkbox') {
    return details.customFields?.[slot.id] === 'true' ? '✓' : ''
  }

  // 3. Fallbacks for default values on first open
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

export function getColumnPreviewValue(
  col: TableColumnMapping,
  item: LineItem,
  rIdx: number,
  _currency: string,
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
  if (role === 'unit_price') {
    const p = Number(item.unitPrice)
    return Number.isFinite(p) ? p.toFixed(2) : item.unitPrice
  }
  if (role === 'total') {
    const q = Number(item.quantity) || 0
    const p = Number(item.unitPrice) || 0
    return (q * p).toFixed(2)
  }
  return item.customColumns?.[col.key] || item.customColumns?.[col.id] || ''
}

export function isNumericCol(col: TableColumnMapping): boolean {
  const role = col.role || inferTableColumnRole(col.label, col.key)
  return role === 'quantity' || role === 'unit_price' || role === 'total' || role === 'item_no'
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
}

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
}: Props) {
  const activeLogo = details.companyLogo || companyLogo
  const activeScale = details.companyLogoScale ?? companyLogoScale ?? 100
  // If user selected "template" mode, render the uploaded document preview
  if (previewMode === 'template') {
    const templateView = (
      <div className={`template-view-paper${isPreviewExpanded ? ' invoice-paper-expanded' : ''}`}>
        <div className="template-view-header">
          <div>
            <strong>
              {matchingTemplate ? matchingTemplate.name : 'Uploaded Document'}
            </strong>{' '}
            {matchingTemplate && <span>· {matchingTemplate.fileName}</span>}
          </div>
          <span className="card-tag">AI MAPPING PREVIEW</span>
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
                  <iframe
                    src={templateContent.dataUrl}
                    title={templateContent.name}
                    className="template-pdf-frame"
                  />
                )
              }

              return (
                <div
                  className="template-printable-canvas"
                  style={{
                    position: 'relative',
                    width: '100%',
                    background: '#ffffff',
                    boxShadow: '0 4px 18px rgba(0, 0, 0, 0.1)',
                  }}
                >
                  <img
                    src={previewImgSrc || templateContent.dataUrl}
                    alt={templateContent.name}
                    className="template-img-view"
                    style={{ width: '100%', height: 'auto', display: 'block', userSelect: 'none' }}
                  />

                  {/* Live Overlaid Mapped Fields */}
                  {matchingTemplate?.layoutPlan?.slots?.map((slot) => {
                    const val = getSlotPreviewValue(slot, details, totals, currencyFormat)
                    if (!val) return null
                    return (
                      <div
                        key={slot.id}
                        className="template-live-field-overlay"
                        style={{
                          position: 'absolute',
                          left: `${slot.targetBox.x}%`,
                          top: `${slot.targetBox.y}%`,
                          width: `${slot.targetBox.width}%`,
                          height: `${slot.targetBox.height}%`,
                          display: 'flex',
                          alignItems: 'center',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontFamily: 'var(--app-font-family, sans-serif)',
                          fontSize: 'calc(11px * var(--app-font-scale, 1))',
                          fontWeight: 600,
                          color: '#0f172a',
                          pointerEvents: 'none',
                          zIndex: 15,
                        }}
                      >
                        {val}
                      </div>
                    )
                  })}

                  {/* Live Overlaid Line Items Table */}
                  {matchingTemplate?.layoutPlan?.tableLayout && (() => {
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

                    // Natural content height: minimum 37px per row (1-2 lines), expanding with 18px line height
                    const getRowHeightPx = (item: LineItem): number => {
                      let linesInRow = getLineUnits(item.description || '')
                      if (item.customColumns) {
                        for (const val of Object.values(item.customColumns)) {
                          if (typeof val === 'string' && val.length > 0) {
                            linesInRow = Math.max(linesInRow, getLineUnits(val))
                          }
                        }
                      }
                      return Math.max(37, 12 + linesInRow * 18)
                    }

                    // No auto-shrinking to accommodate overflow: rows maintain true physical size
                    const scaleFactor = 1.0
                    const dynamicFontScale = 1.0
                    const dynamicPaddingY = 6

                    const totalTableHeight = table.maxRows
                      ? Math.min(availHeightPx, table.maxRows * 37)
                      : availHeightPx
                    const effectiveTableHeightPct = Number(((totalTableHeight / 1120) * 100).toFixed(2))

                    const fullTableEndY =
                      table.endY ??
                      (table.y !== undefined && table.height !== undefined ? table.y + table.height : 70)
                    const fullTableHeightPct = Math.max(10, fullTableEndY - headerTop)

                    return (
                      <>
                        {/* Overall Drawn Table Boundary Outline (Blue) */}
                        <div
                          className="template-drawn-table-outline"
                          style={{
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

                        {/* Live Overlaid Line Items Table with Blue Outlines */}
                        <div
                          className="template-live-table-overlay"
                          style={{
                            position: 'absolute',
                            left: `${table.x ?? 8}%`,
                            top: `${effectiveStartY}%`,
                            width: `${table.width ?? 84}%`,
                            maxHeight: `${effectiveTableHeightPct}%`,
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'hidden',
                            pointerEvents: 'none',
                            zIndex: 15,
                            border: '2px solid #2563eb',
                            boxSizing: 'border-box',
                          }}
                        >
                          {items.map((item, rIdx) => {
                            const naturalHeight = getRowHeightPx(item)
                            const rowHeightPx = Math.max(20, Math.round(naturalHeight * scaleFactor))
                            return (
                              <div
                                key={item.id || rIdx}
                                className="template-live-table-row"
                                style={{
                                  width: '100%',
                                  minHeight: `${rowHeightPx}px`,
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  boxSizing: 'border-box',
                                  padding: '0',
                                  margin: '0',
                                  borderBottom: '1.5px solid #2563eb',
                                  backgroundColor:
                                    rIdx % 2 === 0
                                      ? 'rgba(37, 99, 235, 0.04)'
                                      : 'rgba(37, 99, 235, 0.09)',
                                }}
                              >
                                {table.columns.map((col, cIdx) => {
                                  const val = getColumnPreviewValue(col, item, rIdx, details.currency)
                                  return (
                                    <div
                                      key={col.id}
                                      className="template-live-table-cell"
                                      style={{
                                        width: `${col.widthPercent}%`,
                                        wordBreak: 'break-word',
                                        whiteSpace: 'pre-wrap',
                                        lineHeight: 1.3,
                                        fontSize: `calc(10.5px * ${dynamicFontScale} * var(--app-font-scale, 1))`,
                                        fontWeight: 500,
                                        color: '#0f172a',
                                        padding: `${dynamicPaddingY}px 4px`,
                                        textAlign: isNumericCol(col) ? 'right' : 'left',
                                        boxSizing: 'border-box',
                                        borderRight:
                                          cIdx < table.columns.length - 1
                                            ? '1px dashed #3b82f6'
                                            : 'none',
                                      }}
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
                </div>
              )
            })()
          ) : (
            <div className="template-view-empty">
              <div className="empty-icon">▧</div>
              <strong>
                No {documentKind === 'commercial' ? 'invoice' : 'proforma'} template uploaded yet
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
      className={`invoice-paper${isPreviewExpanded ? ' invoice-paper-expanded' : ' invoice-paper-interactive'}`}
      aria-label="Invoice preview"
      role={isPreviewExpanded ? undefined : 'button'}
      tabIndex={isPreviewExpanded ? undefined : 0}
      onClick={() => {
        if (!isPreviewExpanded) onSetExpanded(true)
      }}
      onKeyDown={(event) => {
        if (!isPreviewExpanded && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onSetExpanded(true)
        }
      }}
    >
      <div className="invoice-paper-header">
        <div>
          {activeLogo ? (
            <div
              className="preview-brand-mark custom-logo"
              style={{
                width: 'auto',
                height: `${Math.round(38 * (activeScale / 100))}px`,
                maxWidth: `${Math.round(200 * (activeScale / 100))}px`,
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                marginBottom: '10px',
              }}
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
          {details.companyEmail && <p>{details.companyEmail}</p>}
        </div>
        <div className="invoice-heading">
          <span>{documentKind === 'proforma' ? 'PROFORMA' : 'INVOICE'}</span>
          <strong>{documentKind === 'proforma' ? 'Proforma invoice' : 'Invoice'}</strong>
          {documentStatus === 'draft' && (
            <em className="printed-draft">DRAFT · NOT ISSUED · NO OFFICIAL NUMBER</em>
          )}
          {documentStatus === 'void' && (
            <em className="printed-void">VOID · {details.invoiceNumber}</em>
          )}
        </div>
      </div>
      <div className="invoice-reference">
        <div>
          <span>{documentStatus === 'draft' ? 'OFFICIAL NUMBER' : 'DOCUMENT NUMBER'}</span>
          <strong>{details.invoiceNumber || 'Assigned when issued'}</strong>
        </div>
        <div>
          <span>{documentStatus === 'draft' ? 'ISSUE DATE' : 'ISSUED'}</span>
          <strong>
            {details.issueDate
              ? new Date(`${details.issueDate}T00:00:00`).toLocaleDateString()
              : '—'}
          </strong>
        </div>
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
      </div>
      <div className="bill-to">
        <span>BILL TO</span>
        <strong>{details.customerName || 'Customer name'}</strong>
        {details.customerAddress && <p>{details.customerAddress}</p>}
        {details.customerEmail && <p>{details.customerEmail}</p>}
      </div>
      <table className="preview-items">
        <thead>
          <tr>
            <th>DESCRIPTION</th>
            <th>QTY</th>
            <th>UNIT PRICE</th>
            <th>AMOUNT</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>{item.description || 'Item description'}</td>
              <td>{item.quantity || '0'}</td>
              <td>{currencyFormat.format(Number(item.unitPrice) || 0)}</td>
              <td>
                {currencyFormat.format(
                  roundMoney((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)),
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="preview-totals">
        <div>
          <span>Subtotal</span>
          <strong>{currencyFormat.format(totals.subtotal)}</strong>
        </div>
        <div>
          <span>Tax ({Number(details.taxRate) || 0}%)</span>
          <strong>{currencyFormat.format(totals.tax)}</strong>
        </div>
        <div className="grand-total">
          <span>Total due</span>
          <strong>{currencyFormat.format(totals.total)}</strong>
        </div>
      </div>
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
      <div className="invoice-paper-footer">Thank you for your business.</div>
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
