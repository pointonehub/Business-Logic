import { useState, useEffect } from 'react'
import type {
  SavedInvoice,
  DocumentTemplate,
  DocumentTemplateContent,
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

  const [displayMode, setDisplayMode] = useState<'standard' | 'template'>('template')

  useEffect(() => {
    if (!historyPreview) return
    if (historyPreview.templateId || matchingTemplate) {
      setDisplayMode('template')
    } else {
      setDisplayMode('standard')
    }
  }, [historyPreview?.id, historyPreview?.templateId, matchingTemplate?.id])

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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span className="preview-label">DOCUMENT PREVIEW</span>
            <span className={`history-status history-status-${historyPreview.status}`}>
              {historyPreview.status}
            </span>
            {matchingTemplate && (
              <div
                className="preview-mode-toggle history-mode-toggle"
                role="group"
                aria-label="Preview format"
                style={{ margin: 0 }}
              >
                <button
                  type="button"
                  className={`mode-toggle-btn ${displayMode === 'standard' ? 'active' : ''}`}
                  onClick={() => setDisplayMode('standard')}
                >
                  ▦ Standard
                </button>
                <button
                  type="button"
                  className={`mode-toggle-btn ${displayMode === 'template' ? 'active' : ''}`}
                  onClick={() => setDisplayMode('template')}
                >
                  ▧ Templated
                </button>
              </div>
            )}
          </div>
          <button
            className="history-preview-close"
            aria-label="Close document preview"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {displayMode === 'template' && matchingTemplate ? (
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
                {matchingTemplate.layoutPlan?.tableLayout && (
                  <div
                    className="template-live-table-overlay"
                    style={{
                      position: 'absolute',
                      left: `${matchingTemplate.layoutPlan.tableLayout.x ?? 8}%`,
                      top: `${matchingTemplate.layoutPlan.tableLayout.startY}%`,
                      width: `${matchingTemplate.layoutPlan.tableLayout.width ?? 84}%`,
                      height: `${matchingTemplate.layoutPlan.tableLayout.endY - matchingTemplate.layoutPlan.tableLayout.startY}%`,
                      pointerEvents: 'none',
                      zIndex: 15,
                    }}
                  >
                    {historyPreview.items.map((item, rIdx) => {
                      const table = matchingTemplate.layoutPlan!.tableLayout!
                      const rowTopPercent = rIdx * table.rowHeight
                      if (table.startY + rowTopPercent + table.rowHeight > table.endY + 2) return null
                      return (
                        <div
                          key={item.id || rIdx}
                          className="template-live-table-row"
                          style={{
                            position: 'absolute',
                            top: `${rowTopPercent}%`,
                            left: 0,
                            right: 0,
                            height: `${table.rowHeight}%`,
                            display: 'flex',
                            alignItems: 'center',
                          }}
                        >
                          {table.columns.map((col) => {
                            const val = getColumnPreviewValue(col, item, rIdx, historyPreview.details.currency)
                            return (
                              <div
                                key={col.id}
                                className="template-live-table-cell"
                                style={{
                                  width: `${col.widthPercent}%`,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  fontSize: 'calc(10.5px * var(--app-font-scale, 1))',
                                  fontWeight: 500,
                                  color: '#0f172a',
                                  padding: '0 4px',
                                  textAlign: isNumericCol(col) ? 'right' : 'left',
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
                )}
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
