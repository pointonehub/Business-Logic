import logoUrl from '../assets/point-one-logo.png'
import type {
  DocumentKind,
  DocumentStatus,
  DocumentTemplate,
  DocumentTemplateContent,
  InvoiceDetails,
  LineItem,
} from '../../../shared/invoice'
import { roundMoney } from '../utils'

type Totals = { subtotal: number; tax: number; total: number }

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
            templateContent.mimeType === 'application/pdf' ? (
              <iframe
                src={templateContent.dataUrl}
                title={templateContent.name}
                className="template-pdf-frame"
              />
            ) : (
              <img
                src={templateContent.dataUrl}
                alt={templateContent.name}
                className="template-img-view"
              />
            )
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
