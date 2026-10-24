import { useState, useEffect } from 'react'
import type { DocumentTemplate, SavedInvoice } from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'
import { formatCurrency } from '../utils'

type Props = {
  templates?: DocumentTemplate[]
  savedDocuments: SavedInvoice[]
  documentTypes: DocumentTypeEntry[]
  storageError: string
  onOpenDocument: (kind: 'proforma' | 'commercial', preferredMode?: 'template' | 'generated', templateId?: string) => void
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
  const [creationModalKind, setCreationModalKind] = useState<'proforma' | 'commercial' | null>(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)

  const hasTemplates = templates && templates.length > 0
  const matchingTemplates = creationModalKind
    ? templates.filter((t) => t.kind === creationModalKind)
    : []
  const hasMatchingTemplate = matchingTemplates.length > 0

  useEffect(() => {
    if (creationModalKind) {
      const matching = templates.filter((t) => t.kind === creationModalKind)
      setSelectedTemplateId(matching.length > 0 ? matching[0].id : null)
    }
  }, [creationModalKind, templates])

  useEffect(() => {
    if (!creationModalKind) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreationModalKind(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [creationModalKind])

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
        {documentTypes.map((doc, index) => {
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
              onClick={() => setCreationModalKind(doc.kind)}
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

      {/* Creation Method Selection Modal: Generate vs Template */}
      {creationModalKind && (
        <div className="creation-method-backdrop" onClick={() => setCreationModalKind(null)}>
          <div
            className="creation-method-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <button
              className="creation-method-close"
              onClick={() => setCreationModalKind(null)}
              title="Close"
              type="button"
            >
              ×
            </button>

            <div className="creation-method-header">
              <p className="eyebrow">
                NEW {creationModalKind === 'proforma' ? 'PROFORMA INVOICE' : 'INVOICE'}
              </p>
              <h2>Choose how to create your document</h2>
              <p>
                Select whether to generate a standard document or use your custom business template.
              </p>
            </div>

            <div className="creation-method-grid">
              {/* Option 1: Generate */}
              <div
                className="creation-method-card is-generated"
                onClick={() => {
                  onOpenDocument(creationModalKind, 'generated')
                  setCreationModalKind(null)
                }}
              >
                <div>
                  <span
                    className="creation-method-badge"
                    style={{ background: '#ffedd5', color: '#c2410c' }}
                  >
                    BUILT-IN STANDARD
                  </span>
                  <div className="creation-method-art">
                    <div className="paper">
                      <div className="paper-top">
                        <b>P1</b>
                        <i />
                      </div>
                      <div className="paper-title" />
                      <div className="paper-lines">
                        <i />
                        <i />
                      </div>
                    </div>
                  </div>
                  <h3>Generate</h3>
                  <div className="sub-title">Standard Point One Layout</div>
                  <p>
                    Create an invoice using the built-in clean layout. Perfect for quick billing without
                    custom stationery.
                  </p>
                </div>
                <button
                  type="button"
                  className="issue-button creation-method-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenDocument(creationModalKind, 'generated')
                    setCreationModalKind(null)
                  }}
                >
                  Generate {creationModalKind === 'proforma' ? 'Proforma' : 'Invoice'} <span>→</span>
                </button>
              </div>

              {/* Option 2: Template */}
              <div
                className={`creation-method-card is-templated ${!hasMatchingTemplate ? 'is-empty' : ''}`}
                onClick={() => {
                  if (hasMatchingTemplate) {
                    onOpenDocument(creationModalKind, 'template', selectedTemplateId || matchingTemplates[0]?.id)
                    setCreationModalKind(null)
                  } else {
                    onNavigateTemplates()
                    setCreationModalKind(null)
                  }
                }}
              >
                <div>
                  <span
                    className="creation-method-badge"
                    style={{ background: '#ede9fe', color: '#6d28d9' }}
                  >
                    BUSINESS TEMPLATE
                  </span>
                  <div className="creation-method-art">
                    <div className="paper" style={{ border: '1.5px solid #8b5cf6' }}>
                      <div className="paper-top">
                        <b style={{ color: '#7c3aed' }}>▧</b>
                        <i />
                      </div>
                      <div className="paper-title" style={{ background: '#c4b5fd' }} />
                      <div className="paper-lines">
                        <i />
                        <i />
                      </div>
                    </div>
                  </div>
                  <h3>Template</h3>
                  <div className="sub-title">
                    {hasMatchingTemplate
                      ? `Using "${matchingTemplates[0].name}"`
                      : 'Custom Business Stationery'}
                  </div>
                  <p>
                    {hasMatchingTemplate
                      ? `Create directly on your official template with your mapped fields and table layout.`
                      : `No custom template configured for ${
                          creationModalKind === 'proforma' ? 'proforma' : 'commercial'
                        } invoices yet. Upload your business stationery in the Templates tab.`}
                  </p>

                  {matchingTemplates.length > 1 && (
                    <div
                      style={{ marginBottom: '14px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: '#6d28d9',
                          display: 'block',
                          marginBottom: '4px',
                        }}
                      >
                        SELECT TEMPLATE:
                      </label>
                      <select
                        value={selectedTemplateId || matchingTemplates[0].id}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '6px 8px',
                          borderRadius: '6px',
                          border: '1px solid #c4b5fd',
                          background: '#fff',
                          fontSize: '12px',
                        }}
                      >
                        {matchingTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className={
                    hasMatchingTemplate
                      ? 'secondary-button creation-method-btn'
                      : 'text-button creation-method-btn'
                  }
                  style={
                    hasMatchingTemplate
                      ? {
                          borderColor: '#8b5cf6',
                          color: '#6d28d9',
                          background: '#f5f3ff',
                        }
                      : { color: '#6d28d9', fontWeight: 700 }
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    if (hasMatchingTemplate) {
                      onOpenDocument(creationModalKind, 'template', selectedTemplateId || matchingTemplates[0]?.id)
                      setCreationModalKind(null)
                    } else {
                      onNavigateTemplates()
                      setCreationModalKind(null)
                    }
                  }}
                >
                  {hasMatchingTemplate ? (
                    <>
                      Use Template <span>→</span>
                    </>
                  ) : (
                    <>
                      Upload Template in Templates <span>↗</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
                      {formatCurrency(document.total, document.details.currency)}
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
