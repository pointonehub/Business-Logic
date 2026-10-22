import type { SavedInvoice } from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'

type Props = {
  savedDocuments: SavedInvoice[]
  documentTypes: DocumentTypeEntry[]
  storageError: string
  onOpenDocument: (kind: 'proforma' | 'commercial') => void
  onOpenSavedDocument: (doc: SavedInvoice) => void
  onDeleteDraft: (doc: SavedInvoice) => void
  onNavigateHistory: () => void
  onNavigateDrafts: () => void
  onNavigateTemplates: () => void
}

export default function InvoicesView({
  savedDocuments,
  documentTypes,
  storageError,
  onOpenDocument,
  onOpenSavedDocument,
  onDeleteDraft,
  onNavigateHistory,
  onNavigateDrafts,
  onNavigateTemplates,
}: Props) {
  return (
    <>
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DOCUMENT WORKSPACE</p>
          <h1>Invoices</h1>
          <p className="intro">
            Create a polished invoice from your template and a simple description.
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
        {documentTypes.map((doc, index) => (
          <button
            className="document-card"
            key={doc.label}
            onClick={() => onOpenDocument(doc.kind)}
          >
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
            <div className="card-copy">
              <div className="card-meta">
                <span className="card-tag">{doc.tag}</span>
                <span className="card-arrow">↗</span>
              </div>
              <h3>{doc.label}</h3>
              <p>{doc.description}</p>
            </div>
          </button>
        ))}
      </div>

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

      <div className="lower-grid">
        <section className="recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent documents</h2>
              <p>Your saved drafts and issued documents.</p>
            </div>
            <span className="history-count">{savedDocuments.length} DOCUMENTS</span>
            <button className="text-button" onClick={onNavigateHistory}>
              View all <span>→</span>
            </button>
          </div>

          {storageError && (
            <p className="storage-error" role="alert">
              {storageError}
            </p>
          )}

          {savedDocuments.length ? (
            <div className="recent-list">
              {savedDocuments.slice(0, 5).map((document) => (
                <div className="recent-document-row" key={document.id}>
                  <button
                    className="recent-document"
                    onClick={() => onOpenSavedDocument(document)}
                  >
                    <span className="recent-document-type">
                      {document.kind === 'proforma' ? 'PROFORMA' : 'INVOICE'} ·{' '}
                      {document.status.toUpperCase()}
                    </span>
                    <strong>{document.details.customerName}</strong>
                    <span>
                      {document.details.invoiceNumber || 'No number yet'} ·{' '}
                      {new Date(document.updatedAt).toLocaleDateString()}
                    </span>
                    <b>
                      {new Intl.NumberFormat(undefined, {
                        style: 'currency',
                        currency: document.details.currency,
                        maximumFractionDigits: 2,
                      }).format(document.total)}
                    </b>
                  </button>
                  {document.status === 'draft' && (
                    <button
                      className="recent-delete-button"
                      onClick={() => onDeleteDraft(document)}
                    >
                      Delete draft
                    </button>
                  )}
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
          <div className="privacy-icon">⌑</div>
          <div>
            <h3>Your documents stay on this device.</h3>
            <p>
              Drafts and invoice numbering are saved in a local database under your Windows user
              account.
            </p>
            <span className="privacy-link">
              LOCAL-FIRST BY DESIGN <b>↗</b>
            </span>
          </div>
        </section>
      </div>

      <footer>
        POINT ONE - BUSINESS LOGIC <span></span>{' '}
        <span className="build-label">FOUNDATION BUILD</span>
      </footer>
    </>
  )
}
