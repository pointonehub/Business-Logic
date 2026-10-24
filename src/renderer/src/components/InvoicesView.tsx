import type { DocumentTemplate, SavedInvoice } from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'

type Props = {
  templates?: DocumentTemplate[]
  savedDocuments: SavedInvoice[]
  documentTypes: DocumentTypeEntry[]
  storageError: string
  onOpenDocument: (kind: 'proforma' | 'commercial', preferredMode?: 'template' | 'generated') => void
  onOpenSavedDocument: (doc: SavedInvoice) => void
  onDeleteDraft: (doc: SavedInvoice) => void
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
  onDeleteDraft,
  onNavigateHistory,
  onNavigateDrafts,
  onNavigateTemplates,
}: Props) {
  const hasTemplates = templates && templates.length > 0
  const activeTemplate = hasTemplates ? templates[0] : null

  return (
    <>
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DOCUMENT WORKSPACE</p>
          <h1>Invoices</h1>
          <p className="intro">
            Create an invoice using your custom business template or our standard generated layout.
          </p>
        </div>
        <div className="date-chip">
          <span className="calendar-icon">▦</span> Your local workspace
        </div>
      </div>

      {hasTemplates && activeTemplate && (
        <>
          <div className="section-heading">
            <div>
              <h2>Templated Invoices (Using Business Template)</h2>
              <p>
                Create directly on your official template ({activeTemplate.name}) with your mapped fields and table layout.
              </p>
            </div>
            <button className="text-button" onClick={onNavigateTemplates}>
              Manage templates <span>↗</span>
            </button>
          </div>

          <div className="document-grid" style={{ marginBottom: '32px' }}>
            {documentTypes.map((doc, index) => (
              <button
                className="document-card is-templated-card"
                key={`templated-${doc.label}`}
                onClick={() => onOpenDocument(doc.kind, 'template')}
                style={{ borderColor: 'rgba(79, 70, 229, 0.4)', background: 'linear-gradient(180deg, #f5f3ff 0%, #ffffff 100%)' }}
              >
                <div className={`card-art art-${index + 1}`}>
                  <div className="paper" style={{ border: '1.5px solid #6366f1' }}>
                    <div className="paper-top">
                      <b style={{ color: '#4f46e5' }}>▧</b>
                      <i />
                    </div>
                    <div className="paper-title" style={{ background: '#818cf8' }} />
                    <div className="paper-lines">
                      <i />
                      <i />
                    </div>
                    <div className="paper-total">
                      <i />
                      <b />
                    </div>
                  </div>
                  <span className="art-plus" style={{ color: '#4f46e5' }}>▧</span>
                </div>
                <div className="card-copy">
                  <div className="card-meta">
                    <span className="card-tag" style={{ background: '#e0e7ff', color: '#3730a3', fontWeight: 700 }}>
                      TEMPLATED · {activeTemplate.name}
                    </span>
                    <span className="card-arrow">↗</span>
                  </div>
                  <h3>{doc.label} (Templated)</h3>
                  <p>Uses your official document template and mapped fields.</p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="section-heading">
        <div>
          <h2>{hasTemplates ? 'Standard Invoices (Generated Layout)' : 'What would you like to create?'}</h2>
          <p>{hasTemplates ? 'Built-in Point One standard invoice without custom stationery.' : 'Choose a document type to get started.'}</p>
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
            onClick={() => onOpenDocument(doc.kind, 'generated')}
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
              <h3>{doc.label} {hasTemplates ? '(Standard)' : ''}</h3>
              <p>{doc.description}</p>
            </div>
          </button>
        ))}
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
