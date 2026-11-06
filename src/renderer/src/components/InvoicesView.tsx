import type { DocumentTemplate, SavedInvoice, DocumentKind } from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'
import { formatCurrency, formatDocumentDateTime, formatStatusLabel } from '../utils'
import { isMeaningfulPartyName } from '../../../shared/invoice'

type Props = {
  templates?: DocumentTemplate[]
  savedDocuments: SavedInvoice[]
  documentTypes: DocumentTypeEntry[]
  storageError: string
  onOpenDocument: (kind: DocumentKind, preferredMode?: 'template' | 'generated', templateId?: string) => void
  onOpenSavedDocument: (doc: SavedInvoice) => void
  onNavigateHistory: () => void
  onNavigateDrafts: () => void
  onNavigateTemplates: () => void
}

export default function InvoicesView({
  templates = [],
  savedDocuments,
  documentTypes,
  storageError,
  onOpenDocument,
  onOpenSavedDocument,
  onNavigateHistory,
  onNavigateDrafts,
  onNavigateTemplates,
}: Props) {
  const invoiceDocumentTypes = documentTypes.filter((doc) => doc.kind !== 'other')
  const invoiceDocuments = savedDocuments.filter((d) => d.kind !== 'other')
  const hasTemplates = templates && templates.some((t) => t.kind !== 'other')

  return (
    <>
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DOCUMENT WORKSPACE</p>
          <h1>Invoices</h1>
          <p className="intro">
            Create and issue locally stored commercial documents with sequential numbering.
          </p>
        </div>
        <div className="date-chip">
          <span className="calendar-icon">▦</span> Your local workspace
        </div>
      </div>

      <div className="section-heading">
        <div>
          <h2>What would you like to create?</h2>
          <p>Choose a document type to get started.</p>
        </div>
        <button className="text-button" onClick={onNavigateDrafts}>
          Invoice drafts <span>↗</span>
        </button>
      </div>

      <div className="document-grid">
        {invoiceDocumentTypes.map((doc, index) => {
          const hasActiveTemplate = templates.some(
            (t) =>
              t.kind === doc.kind &&
              (t.isPreset ||
                (t.layoutPlan?.slots && t.layoutPlan.slots.length > 0) ||
                Boolean(t.layoutPlan?.tableLayout) ||
                Boolean(t.layoutPlan?.isCalibrated) ||
                Boolean(t.ocrData?.blocks && t.ocrData.blocks.length > 0)),
          )

          return (
            <button
              className={`document-card${hasActiveTemplate ? ' has-template' : ''}`}
              key={doc.label}
              onClick={() => onOpenDocument(doc.kind, hasActiveTemplate ? 'template' : 'generated')}
            >
              {hasActiveTemplate ? (
                <div
                  className={`card-art art-${index + 1}`}
                  style={{
                    background: 'linear-gradient(180deg, #f5f3ff 0%, #eef2ff 100%)',
                  }}
                >
                  <div
                    className="paper"
                    style={{
                      border: '1.5px solid #6366f1',
                      boxShadow: '0 4px 14px rgba(99, 102, 241, 0.15)',
                    }}
                  >
                    <div className="paper-top">
                      <b style={{ color: '#ffffff', background: '#4f46e5' }}>▧</b>
                      <i />
                    </div>
                    <div className="paper-title" style={{ background: '#818cf8' }} />
                    <div className="paper-lines">
                      <i />
                      <i />
                    </div>
                    <div className="paper-total">
                      <i />
                      <b style={{ background: '#6366f1' }} />
                    </div>
                  </div>
                  <span
                    className="art-plus"
                    style={{
                      color: '#4f46e5',
                      boxShadow: '0 2px 8px rgba(79, 70, 229, 0.25)',
                    }}
                  >
                    ▧
                  </span>
                </div>
              ) : (
                <div className={`card-art art-${index + 1}`}>
                  <div className="paper">
                    <div className="paper-top">
                      <b>P1</b>
                      <i />
                    </div>
                    <div className="paper-title" />
                    <div className="paper-lines">
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="paper-total">
                      <i />
                      <b />
                    </div>
                  </div>
                  <span className="art-plus">+</span>
                </div>
              )}
              <div className="card-copy">
                <div className="card-meta">
                  <span className="card-tag">{doc.tag}</span>
                  <span className="card-arrow">↗</span>
                </div>
                <h3>{doc.label}</h3>
                <p>{doc.description}</p>
              </div>
            </button>
          )
        })}
      </div>

      {!hasTemplates && (
        <section className="setup-banner">
          <div className="setup-icon">⌑</div>
          <div className="setup-copy">
            <h3>Start with your invoice template</h3>
            <p>
              Bring your existing PDF or image. We'll help map the fields so every document stays on
              brand.
            </p>
          </div>
          <button className="setup-button" type="button" onClick={onNavigateTemplates}>
            Set up a template <span>→</span>
          </button>
        </section>
      )}

      <div className="lower-grid">
        <section className="recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent documents</h2>
              <p>Your saved drafts and issued documents.</p>
            </div>
            <span className="history-count">{invoiceDocuments.length} DOCUMENTS</span>
            <button className="text-button" onClick={onNavigateHistory}>
              View all <span>→</span>
            </button>
          </div>

          {storageError && (
            <p className="storage-error" role="alert">
              {storageError}
            </p>
          )}

          {invoiceDocuments.length ? (
            <div className="recent-list">
              {invoiceDocuments.slice(0, 5).map((document) => (
                <div className="recent-document-row" key={document.id}>
                  <button
                    className="recent-document"
                    onClick={() => onOpenSavedDocument(document)}
                  >
                    <span className="recent-document-type">
                      {document.kind === 'proforma' ? 'PROFORMA' : document.kind === 'other' ? 'LETTERHEAD' : 'INVOICE'} ·{' '}
                      {document.status.toUpperCase()}
                    </span>
                    <strong>
                      {isMeaningfulPartyName(document.details.customerName)
                        ? document.details.customerName
                        : 'Unnamed customer'}
                    </strong>
                    <span>
                      {document.details.invoiceNumber || 'No number yet'} ·{' '}
                      {formatDocumentDateTime(document.createdAt)}
                    </span>
                    <b>
                      {document.kind === 'other'
                        ? formatStatusLabel(document.status)
                        : formatCurrency(document.total, document.details.currency)}
                    </b>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">▤</div>
              <strong>Your workspace is ready</strong>
              <span>Save a draft and it will appear here.</span>
            </div>
          )}
        </section>

        <section className="privacy-panel">
          <div className="privacy-icon">🔒</div>
          <div>
            <h3>Your documents stay on this device.</h3>
            <p>
              Drafts and invoice numbering are saved in a local database under your Windows user
              account.
            </p>
          </div>
        </section>
      </div>

      <footer>
        POINT ONE - BUSINESS LOGIC
      </footer>
    </>
  )
}
