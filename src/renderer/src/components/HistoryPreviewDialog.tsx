import logoUrl from '../assets/point-one-logo.png'
import type { SavedInvoice } from '../../../shared/invoice'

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
}: Props) {
  if (!historyPreview) return null

  const activeLogo = historyPreview.details.companyLogo || companyLogo
  const activeScale = historyPreview.details.companyLogoScale ?? companyLogoScale ?? 100

  const fmt = (currency: string) =>
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    })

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
              ) : (
                <span
                  className="preview-brand-mark"
                  style={{
                    width: `${Math.round(28 * (activeScale / 100))}px`,
                    height: `${Math.round(28 * (activeScale / 100))}px`,
                    marginBottom: '9px',
                  }}
                >
                  <img src={logoUrl} alt="Point One" />
                </span>
              )}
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

        <div className="history-preview-actions">
          {historyPreview.status === 'draft' ? (
            <button
              className="secondary-button"
              onClick={() => onOpenSavedDocument(historyPreview)}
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
