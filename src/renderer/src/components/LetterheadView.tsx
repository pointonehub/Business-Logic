import type { DocumentTemplate, SavedInvoice, DocumentKind } from '../../../shared/invoice'
import { formatStatusLabel } from '../utils'
import { isMeaningfulPartyName } from '../../../shared/invoice'

type Props = {
  templates?: DocumentTemplate[]
  savedDocuments: SavedInvoice[]
  storageError: string
  onOpenDocument: (kind: DocumentKind, preferredMode?: 'template' | 'generated', templateId?: string) => void
  onOpenSavedDocument: (doc: SavedInvoice) => void
  onNavigateHistory: () => void
  onNavigateDrafts: () => void
  onNavigateTemplates: () => void
}

export default function LetterheadView({
  templates = [],
  savedDocuments,
  storageError,
  onOpenDocument,
  onOpenSavedDocument,
  onNavigateHistory,
  onNavigateDrafts,
  onNavigateTemplates,
}: Props) {
  const letterheadTemplates = templates.filter((t) => t.kind === 'other')
  const hasLetterheadTemplate = letterheadTemplates.some(
    (t) =>
      t.isPreset ||
      (t.layoutPlan?.slots && t.layoutPlan.slots.length > 0) ||
      Boolean(t.layoutPlan?.tableLayout) ||
      Boolean(t.layoutPlan?.isCalibrated) ||
      Boolean(t.ocrData?.blocks && t.ocrData.blocks.length > 0),
  )

  const letterheadDocuments = savedDocuments.filter((d) => d.kind === 'other')

  return (
    <>
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DOCUMENT WORKSPACE</p>
          <h1>Letterhead</h1>
          <p className="intro">
            Create and issue official documents, proposals, and correspondence on your branded stationery.
          </p>
        </div>
        <div className="date-chip">
          <span className="calendar-icon">
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
          </span>{' '}
          Official stationery workspace
        </div>
      </div>

      <div className="section-heading">
        <div>
          <h2>What would you like to create?</h2>
          <p>Choose a document format to get started.</p>
        </div>
        <button className="text-button" onClick={onNavigateDrafts}>
          Letterhead drafts <span>↗</span>
        </button>
      </div>

      <div className="document-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 340px))' }}>
        <button
          className={`document-card${hasLetterheadTemplate ? ' has-template' : ''}`}
          onClick={() => onOpenDocument('other', hasLetterheadTemplate ? 'template' : 'generated')}
        >
          {hasLetterheadTemplate ? (
            <div
              className="card-art art-1"
              style={{
                background: 'linear-gradient(180deg, #eef2ff 0%, #e0e7ff 100%)',
              }}
            >
              <div
                className="paper"
                style={{
                  border: '1.5px solid #4f46e5',
                  boxShadow: '0 4px 14px rgba(79, 70, 229, 0.15)',
                }}
              >
                <div className="paper-top">
                  <b style={{ color: '#ffffff', background: '#4f46e5' }}>LTR</b>
                  <i />
                </div>
                <div className="paper-title" style={{ background: '#6366f1' }} />
                <div className="paper-lines">
                  <i />
                  <i />
                  <i />
                </div>
                <div className="paper-total">
                  <i />
                  <b style={{ background: '#4f46e5' }} />
                </div>
              </div>
              <span
                className="art-plus"
                style={{
                  color: '#4f46e5',
                  boxShadow: '0 2px 8px rgba(79, 70, 229, 0.25)',
                }}
              >
                +
              </span>
            </div>
          ) : (
            <div className="card-art art-1">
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
              <span className="card-tag">OFFICIAL CORRESPONDENCE</span>
              <span className="card-arrow">↗</span>
            </div>
            <h3>New Letterhead Document</h3>
            <p>
              {hasLetterheadTemplate
                ? 'Create a document directly on your uploaded branded letterhead template.'
                : 'Write a business letter, notice, or document with your company profile header.'}
            </p>
          </div>
        </button>
      </div>

      {!hasLetterheadTemplate && (
        <section className="setup-banner">
          <div className="setup-icon">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
              <line x1="10" y1="9" x2="8" y2="9" />
            </svg>
          </div>
          <div className="setup-copy">
            <h3>Start with your branded letterhead</h3>
            <p>
              Upload your PDF or image stationery in Templates. Once uploaded, your letters and notices will print directly onto your company letterhead.
            </p>
          </div>
          <button className="setup-button" type="button" onClick={onNavigateTemplates}>
            Set up Letterhead template <span>↗</span>
          </button>
        </section>
      )}

      <div className="lower-grid">
        <section className="recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent letterhead documents</h2>
              <p>Your saved drafts and issued letters.</p>
            </div>
            <span className="history-count">{letterheadDocuments.length} DOCUMENTS</span>
            <button className="text-button" onClick={onNavigateHistory}>
              View all <span>↗</span>
            </button>
          </div>

          {storageError && (
            <p className="storage-error" role="alert">
              {storageError}
            </p>
          )}

          {letterheadDocuments.length ? (
            <div className="recent-list">
              {letterheadDocuments.slice(0, 5).map((document) => {
                const templateName = document.templateId
                  ? templates.find((template) => template.id === document.templateId)?.name
                  : ''
                const letterheadTitle =
                  document.details.purchaseOrderNumber?.trim() || templateName || 'Letterhead'
                return (
                  <div className="recent-document-row" key={document.id}>
                    <button
                      className="recent-document is-letterhead"
                      onClick={() => onOpenSavedDocument(document)}
                    >
                      <span className="recent-document-primary">
                        <strong>
                          {isMeaningfulPartyName(document.details.customerName)
                            ? document.details.customerName
                            : 'Unnamed recipient'}
                        </strong>
                        <span className="recent-document-subtitle">{letterheadTitle}</span>
                      </span>
                      <span className="recent-document-meta">
                        {document.details.invoiceNumber || 'No reference number'} ·{' '}
                        {new Date(document.updatedAt).toLocaleDateString()}
                      </span>
                      <b>{formatStatusLabel(document.status)}</b>
                    </button>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ opacity: 0.6 }}
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              </div>
              <strong>No letterhead documents yet</strong>
              <span>Click New Letterhead Document above to create your first one.</span>
            </div>
          )}
        </section>

        <section className="privacy-panel">
          <div className="privacy-icon">🔒</div>
          <div>
            <h3>Your documents stay on this device.</h3>
            <p>
              Letters, notices, and references are saved in a local encrypted database under your user account.
            </p>
          </div>
        </section>
      </div>

      <footer>
        POINT ONE · BUSINESS LOGIC
      </footer>
    </>
  )
}
