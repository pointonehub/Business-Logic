import logoUrl from '../assets/point-one-logo.png'
import type {
  DocumentKind,
  DocumentStatus,
  DocumentTemplate,
  DocumentTemplateContent,
  InvoiceDetails,
  LineItem,
  TableColumnMapping,
  TemplateSlotMapping,
} from '../../../shared/invoice'
import { roundMoney } from '../utils'

type Totals = { subtotal: number; tax: number; total: number }

function getSlotPreviewValue(
  slot: TemplateSlotMapping,
  details: InvoiceDetails,
  totals: Totals,
  currencyFormat: Intl.NumberFormat,
): string {
  const role = slot.role?.toLowerCase() || ''
  const label = slot.label?.toLowerCase() || ''

  if (role === 'invoice_number' || label.includes('invoice #') || label.includes('invoice no') || label.includes('doc #')) {
    return details.invoiceNumber || 'INV-DRAFT'
  }
  if (role === 'customer_name' || label.includes('customer name') || label.includes('client name') || label.includes('bill to')) {
    return details.customerName || details.customFields?.customer_name || details.customFields?.[slot.id] || ''
  }
  if (role === 'customer_email' || label.includes('customer email') || label.includes('client email')) {
    return details.customerEmail || details.customFields?.customer_email || details.customFields?.[slot.id] || ''
  }
  if (role === 'customer_address' || label.includes('customer address') || label.includes('client address') || label.includes('address')) {
    return details.customerAddress || details.customFields?.customer_address || details.customFields?.[slot.id] || ''
  }
  if (role === 'company_name' || label.includes('company name') || label.includes('business name')) {
    return details.companyName || details.customFields?.company_name || details.customFields?.[slot.id] || ''
  }
  if (role === 'company_email' || label.includes('company email')) {
    return details.companyEmail || details.customFields?.company_email || details.customFields?.[slot.id] || ''
  }
  if (role === 'company_address' || label.includes('company address')) {
    return details.companyAddress || details.customFields?.company_address || details.customFields?.[slot.id] || ''
  }
  if (role === 'issue_date' || label.includes('issue date') || label.includes('date')) {
    return details.issueDate || details.customFields?.issue_date || details.customFields?.[slot.id] || ''
  }
  if (role === 'due_date' || label.includes('due date')) {
    return details.dueDate || details.customFields?.due_date || details.customFields?.[slot.id] || ''
  }
  if (role === 'valid_until_date' || label.includes('valid until')) {
    return details.validUntilDate || details.customFields?.valid_until_date || details.customFields?.[slot.id] || ''
  }
  if (role === 'subtotal' || label.includes('subtotal') || label.includes('sub total')) {
    return currencyFormat.format(totals.subtotal)
  }
  if (role === 'tax' || label.includes('tax') || label.includes('vat')) {
    return currencyFormat.format(totals.tax)
  }
  if (role === 'total' || label.includes('total') || label.includes('amount due') || label.includes('grand total')) {
    return currencyFormat.format(totals.total)
  }
  if (role === 'notes' || label.includes('notes') || label.includes('terms') || label.includes('payment instructions')) {
    return details.notes || details.customFields?.notes || details.customFields?.[slot.id] || ''
  }
  if (role === 'checkbox') {
    return details.customFields?.[slot.id] === 'true' || details.customFields?.[slot.role] === 'true' ? '✓' : ''
  }

  return (
    details.customFields?.[slot.role] ??
    details.customFields?.[slot.id] ??
    details.customFields?.[slot.label] ??
    ''
  )
}

function getColumnPreviewValue(
  col: TableColumnMapping,
  item: LineItem,
  rIdx: number,
  _currency: string,
): string {
  const k = col.key.toLowerCase()
  const l = col.label.toLowerCase()

  if (k.includes('item_no') || k.includes('part_no') || l.includes('part') || l.includes('item no') || l.includes('s/n') || l.includes('#')) {
    return item.customColumns?.[col.key] || item.customColumns?.[col.id] || String(rIdx + 1)
  }
  if (k.includes('description') || l.includes('description') || l.includes('item') || l.includes('fitment')) {
    return item.description
  }
  if (k.includes('quantity') || k.includes('qty') || l.includes('qty') || l.includes('quantity')) {
    return item.quantity
  }
  if (k.includes('unit_price') || k.includes('price') || l.includes('price') || l.includes('rate') || l.includes('cost')) {
    const p = Number(item.unitPrice)
    return Number.isFinite(p) ? p.toFixed(2) : item.unitPrice
  }
  if (k.includes('total') || k.includes('amount') || l.includes('total') || l.includes('amount')) {
    const q = Number(item.quantity) || 0
    const p = Number(item.unitPrice) || 0
    return (q * p).toFixed(2)
  }
  return item.customColumns?.[col.key] || item.customColumns?.[col.id] || ''
}

function isNumericCol(col: TableColumnMapping): boolean {
  const k = col.key.toLowerCase()
  const l = col.label.toLowerCase()
  return ['qty', 'quantity', 'price', 'unit_price', 'total', 'amount', 'rate'].some(
    (term) => k.includes(term) || l.includes(term),
  )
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
                  {matchingTemplate?.layoutPlan?.tableLayout && (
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
                      {items.map((item, rIdx) => {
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
                              const val = getColumnPreviewValue(col, item, rIdx, details.currency)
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
          ) : (
            <div
              className="preview-brand-mark"
              style={{
                width: `${Math.round(28 * (activeScale / 100))}px`,
                height: `${Math.round(28 * (activeScale / 100))}px`,
                marginBottom: '9px',
              }}
            >
              <img src={logoUrl} alt="Point One" />
            </div>
          )}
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
