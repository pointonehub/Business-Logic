import type { SavedInvoice, DocumentTemplate, DocumentTemplateContent } from '../../../shared/invoice'
import InvoicePreview, { type Totals } from './InvoicePreview'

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

  const hasCurrentPdf =
    Boolean(historyPreview.pdfPath) &&
    (historyPreview.status !== 'void' ||
      (historyPreview.voidedAt ?? '') < (historyPreview.updatedAt ?? ''))

  const isTemplateEntry = Boolean(historyPreview.templateId)
  const currency = historyPreview.details.currency || 'USD'
  const showSymbol = historyPreview.details.showCurrencySymbol !== false
  let currencyFormat: Intl.NumberFormat
  try {
    if (!showSymbol) {
      currencyFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    } else {
      currencyFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase().trim() })
    }
  } catch {
    currencyFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
  }
  const totals: Totals = {
    subtotal: historyPreview.subtotal,
    discountAmount: historyPreview.discountAmount ?? 0,
    discountedSubtotal: historyPreview.discountedSubtotal ?? historyPreview.subtotal,
    shippingAmount: historyPreview.shippingAmount ?? 0,
    tax: historyPreview.tax,
    total: historyPreview.total,
    amountPaid: historyPreview.amountPaid ?? 0,
    balanceDue: historyPreview.balanceDue ?? historyPreview.total,
    taxBreakdown: historyPreview.taxBreakdown,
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
        aria-label="Document preview"
      >
        <header className="history-preview-toolbar">
          <div>
            <span className="preview-label">DOCUMENT PREVIEW</span>
            <span className={`history-status history-status-${historyPreview.status}`}>
              {historyPreview.status}
            </span>
            <span className={`history-entry-mode ${isTemplateEntry ? 'history-entry-mode-templated' : 'history-entry-mode-standard'}`}>
              {isTemplateEntry ? 'Templated entry' : 'Standard entry'}
            </span>
          </div>
          <button className="history-preview-close" aria-label="Close document preview" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="history-preview-document">
          <InvoicePreview
            details={historyPreview.details}
            items={historyPreview.items}
            documentKind={historyPreview.kind}
            documentStatus={historyPreview.status}
            voidReason={historyPreview.voidReason}
            totals={totals}
            currencyFormat={currencyFormat}
            isPreviewExpanded={false}
            onSetExpanded={() => undefined}
            interactive={false}
            previewMode={isTemplateEntry ? 'template' : 'generated'}
            matchingTemplate={matchingTemplate || null}
            templateContent={templateContent || null}
            templateLoading={Boolean(templateLoading)}
            onNavigateTemplates={() => undefined}
            companyLogo={companyLogo}
            companyLogoScale={companyLogoScale}
          />
        </div>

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
              {hasCurrentPdf ? (
                <>
                  <button
                    className="secondary-button"
                    disabled={isExportingPdf}
                    onClick={() => void onExportPdf(historyPreview, true)}
                  >
                    {isExportingPdf ? 'Preparing PDF…' : 'Export again'}
                  </button>
                  <button
                    className={`export-button${pdfExportSuccessId === historyPreview.id ? ' export-button-success' : ''}`}
                    onClick={() => void onRevealPdf(historyPreview)}
                  >
                    View in Explorer
                  </button>
                </>
              ) : (
                <button
                  className="export-button"
                  disabled={isExportingPdf}
                  onClick={() => void onExportPdf(historyPreview, true)}
                >
                  {isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}
                </button>
              )}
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
        {historyActionError && <p className="history-action-error" role="alert">{historyActionError}</p>}
      </section>
    </div>
  )
}
