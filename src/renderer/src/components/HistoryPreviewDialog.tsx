import {
  inferTableColumnRole,
  type SavedInvoice,
  type DocumentTemplate,
  type DocumentTemplateContent,
} from '../../../shared/invoice'
import {
  getSlotPreviewValue,
  getColumnPreviewValue,
  isNumericCol,
  type Totals,
} from './InvoicePreview'

type Props = {
  historyPreview: SavedInvoice | null
  pdfExportSuccessId: string | null
  isExportingPdf: boolean
  historyActionError: string
  onClose: () => void
  onExportPdf: (doc: SavedInvoice, refreshPreview: boolean) => Promise<void>
  onRevealPdf: (doc: SavedInvoice) => Promise<void>
  onOpenSavedDocument: (doc: SavedInvoice) => void
  companyLogo?: string
  companyLogoScale?: number
  matchingTemplate?: DocumentTemplate | null
  templateContent?: DocumentTemplateContent | null
  templateLoading?: boolean
}

export default function HistoryPreviewDialog({
  historyPreview,
  pdfExportSuccessId,
  isExportingPdf,
  historyActionError,
  onClose,
  onExportPdf,
  onRevealPdf,
  onOpenSavedDocument,
  companyLogo,
  companyLogoScale,
  matchingTemplate,
  templateContent,
  templateLoading,
}: Props) {
  if (!historyPreview) return null

  const isTemplateDoc = Boolean(historyPreview.templateId && matchingTemplate)
  const activeLogo = historyPreview.details.companyLogo || companyLogo
  const activeScale = historyPreview.details.companyLogoScale ?? companyLogoScale ?? 100

  const fmt = (currency: string) => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: (currency || 'USD').toUpperCase().trim(),
        maximumFractionDigits: 2,
      })
    } catch {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 2,
      })
    }
  }

  const currencyFormat = fmt(historyPreview.details.currency)
  const totals: Totals = {
    subtotal: historyPreview.subtotal,
    tax: historyPreview.tax,
    total: historyPreview.total,
  }

  return (
    <div
      className="history-preview-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="history-preview-dialog"
        role="dialog"
        aria-modal={true}
        aria-labelledby="history-preview-title"
      >
        <header className="history-preview-toolbar">
          <div>
            <span className="preview-label">DOCUMENT PREVIEW</span>
            <span className={`history-status history-status-${historyPreview.status}`}>
              {historyPreview.status}
            </span>
          </div>
          <button
            className="history-preview-close"
            aria-label="Close document preview"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {isTemplateDoc && matchingTemplate ? (
          templateLoading || !templateContent?.dataUrl ? (
            <article
              className="history-preview-paper"
              style={{
                display: 'grid',
                placeItems: 'center',
                minHeight: '440px',
                color: '#647080',
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <p style={{ margin: 0, fontWeight: 500 }}>Loading document stationery…</p>
              </div>
            </article>
          ) : (
            <article
              className="history-preview-paper history-template-paper"
              style={{
                padding: 0,
                background: 'transparent',
                border: 0,
                boxShadow: 'none',
                minHeight: 'auto',
              }}
            >
              <div
                className="ocr-paper-viewport template-live-viewport"
                style={{
                  position: 'relative',
                  width: '100%',
                  maxWidth: '820px',
                  margin: '0 auto',
                  boxShadow: '0 4px 18px rgba(15, 23, 42, 0.12)',
                  background: '#fff',
                  borderRadius: '4px',
                  overflow: 'hidden',
                }}
              >
                {/* Background Document Stationery */}
                <img
                  src={templateContent.dataUrl}
                  alt={matchingTemplate.name}
                  className="template-img-view"
                  style={{ width: '100%', height: 'auto', display: 'block', userSelect: 'none' }}
                />

                {/* Status Stamps if void or draft */}
                {historyPreview.status === 'void' && (
                  <div
                    className="history-void-stamp"
                    style={{
                      position: 'absolute',
                      top: '20px',
                      right: '24px',
                      zIndex: 25,
                      background: 'rgba(239, 68, 68, 0.15)',
                      color: '#b91c1c',
                      border: '2px solid #b91c1c',
                      padding: '4px 14px',
                      borderRadius: '4px',
                      fontSize: '13px',
                      fontWeight: 800,
                      letterSpacing: '2px',
                    }}
                  >
                    VOID
                  </div>
                )}
                {historyPreview.status === 'draft' && (
                  <div
                    className="history-draft-stamp"
                    style={{
                      position: 'absolute',
                      top: '20px',
                      right: '24px',
                      zIndex: 25,
                      background: 'rgba(241, 245, 249, 0.92)',
                      color: '#475569',
                      border: '1.5px dashed #64748b',
                      padding: '3px 12px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      letterSpacing: '1px',
                    }}
                  >
                    DRAFT · NOT ISSUED
                  </div>
                )}

                {/* Live Overlaid Mapped Fields */}
                {matchingTemplate.layoutPlan?.slots?.map((slot) => {
                  const val = getSlotPreviewValue(slot, historyPreview.details, totals, currencyFormat)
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
                {matchingTemplate.layoutPlan?.tableLayout && (() => {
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
                  const getRowHeightPx = (item: any): number => {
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
                        {historyPreview.items.map((item, rIdx) => {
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
                                const val = getColumnPreviewValue(col, item, rIdx, historyPreview.details.currency)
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
            </article>
          )
        ) : (
          <article className="history-preview-paper">
            <div className="history-paper-head">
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
                      alt={historyPreview.details.companyName || 'Company logo'}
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
                <h2>{historyPreview.details.companyName}</h2>
                {historyPreview.details.companyAddress && (
                  <p>{historyPreview.details.companyAddress}</p>
                )}
                {historyPreview.details.companyEmail && (
                  <p>{historyPreview.details.companyEmail}</p>
                )}
              </div>
              <div className="history-paper-title">
                <span>
                  {historyPreview.kind === 'proforma' ? 'PROFORMA INVOICE' : 'INVOICE'}
                </span>
                <h1 id="history-preview-title">
                  {historyPreview.details.invoiceNumber || 'Draft preview'}
                </h1>
                {historyPreview.status === 'void' && (
                  <b className="history-void-stamp">VOID</b>
                )}
                {historyPreview.status === 'draft' && (
                  <b className="history-draft-stamp">DRAFT · NOT ISSUED</b>
                )}
              </div>
            </div>

            <div className="history-paper-meta">
              <div>
                <small>ISSUE DATE</small>
                <strong>{historyPreview.details.issueDate || '—'}</strong>
              </div>
              {historyPreview.details.dueDate && (
                <div>
                  <small>DUE DATE</small>
                  <strong>{historyPreview.details.dueDate}</strong>
                </div>
              )}
              {historyPreview.details.validUntilDate && (
                <div>
                  <small>VALID UNTIL</small>
                  <strong>{historyPreview.details.validUntilDate}</strong>
                </div>
              )}
              <div>
                <small>STATUS</small>
                <strong>{historyPreview.status.toUpperCase()}</strong>
              </div>
            </div>

            <div className="history-paper-bill">
              <small>BILL TO</small>
              <strong>{historyPreview.details.customerName}</strong>
              {historyPreview.details.customerAddress && (
                <span>{historyPreview.details.customerAddress}</span>
              )}
              {historyPreview.details.customerEmail && (
                <span>{historyPreview.details.customerEmail}</span>
              )}
            </div>

            <table className="history-paper-items">
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Qty</th>
                  <th>Unit price</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {historyPreview.items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.description}</td>
                    <td>{item.quantity}</td>
                    <td>
                      {fmt(historyPreview.details.currency).format(Number(item.unitPrice))}
                    </td>
                    <td>
                      {fmt(historyPreview.details.currency).format(
                        Number(item.quantity) * Number(item.unitPrice),
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="history-paper-totals">
              <div>
                <span>Subtotal</span>
                <b>{fmt(historyPreview.details.currency).format(historyPreview.subtotal)}</b>
              </div>
              <div>
                <span>Tax ({historyPreview.details.taxRate}%)</span>
                <b>{fmt(historyPreview.details.currency).format(historyPreview.tax)}</b>
              </div>
              <div className="history-paper-total">
                <span>Total due</span>
                <b>{fmt(historyPreview.details.currency).format(historyPreview.total)}</b>
              </div>
            </div>

            {historyPreview.details.notes && (
              <div className="history-paper-notes">
                <small>NOTES</small>
                <p>{historyPreview.details.notes}</p>
              </div>
            )}
            {historyPreview.status === 'void' && historyPreview.voidReason && (
              <div className="history-paper-notes">
                <small>VOID REASON</small>
                <p>{historyPreview.voidReason}</p>
              </div>
            )}
            <footer className="history-paper-footer">Thank you for your business.</footer>
          </article>
        )}

        <div className="history-preview-actions">
          {historyPreview.status === 'draft' ? (
            <button
              className="secondary-button"
              onClick={() => {
                onOpenSavedDocument(historyPreview)
                onClose()
              }}
            >
              Continue editing draft
            </button>
          ) : (
            <>
              <button
                className="secondary-button"
                disabled={!historyPreview.pdfPath}
                title={historyPreview.pdfPath || 'Export the PDF first to save a file location.'}
                onClick={() => void onRevealPdf(historyPreview)}
              >
                Open PDF location
              </button>
              <button
                className={`export-button${pdfExportSuccessId === historyPreview.id ? ' export-button-success' : ''}`}
                disabled={isExportingPdf}
                onClick={() => void onExportPdf(historyPreview, true)}
              >
                {isExportingPdf
                  ? 'Preparing PDF…'
                  : pdfExportSuccessId === historyPreview.id
                    ? 'PDF exported'
                    : historyPreview.pdfPath
                      ? 'Export PDF again'
                      : 'Export PDF'}
              </button>
            </>
          )}
        </div>

        {historyPreview.status !== 'draft' && (
          <p className="history-file-location">
            {historyPreview.pdfPath
              ? `PDF saved at: ${historyPreview.pdfPath}`
              : 'Export this document to PDF to create a file location you can open here.'}
          </p>
        )}
        {historyActionError && (
          <p className="history-action-error" role="alert">
            {historyActionError}
          </p>
        )}
      </section>
    </div>
  )
}
