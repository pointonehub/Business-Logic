import type { SavedInvoice } from '../../../shared/invoice'

type HistoryGroup = {
  key: 'drafts' | 'invoices' | 'proforma'
  title: string
  description: string
  documents: SavedInvoice[]
}

type DraftHistoryGroup = {
  key: 'commercial' | 'proforma'
  title: string
  description: string
  documents: SavedInvoice[]
}

type Props = {
  historyGroups: HistoryGroup[]
  draftHistoryGroups: DraftHistoryGroup[]
  historyCategory: 'drafts' | 'invoices' | 'proforma' | null
  historyDraftKind: 'commercial' | 'proforma' | null
  selectedHistoryGroup: HistoryGroup | undefined
  selectedDraftHistoryGroup: DraftHistoryGroup | undefined
  historyDocuments: SavedInvoice[]
  savedDocuments: SavedInvoice[]
  storageError: string
  onSetCategory: (key: 'drafts' | 'invoices' | 'proforma') => void
  onSetDraftKind: (key: 'commercial' | 'proforma' | null) => void
  onSetPreview: (doc: SavedInvoice) => void
  onDeleteDraft: (doc: SavedInvoice) => void
}

export default function HistoryView({
  historyGroups,
  draftHistoryGroups,
  historyCategory,
  historyDraftKind,
  selectedHistoryGroup,
  selectedDraftHistoryGroup,
  historyDocuments,
  savedDocuments,
  storageError,
  onSetCategory,
  onSetDraftKind,
  onSetPreview,
  onDeleteDraft,
}: Props) {
  return (
    <>
      <div className="welcome-row history-welcome">
        <div>
          <p className="eyebrow">DOCUMENT ARCHIVE</p>
          <h1>
            {selectedDraftHistoryGroup?.title ?? selectedHistoryGroup?.title ?? 'Document history'}
          </h1>
          <p className="intro">
            {selectedDraftHistoryGroup?.description ??
              selectedHistoryGroup?.description ??
              'Choose a document type to browse. Select a document to preview it.'}
          </p>
        </div>
        {selectedHistoryGroup ? (
          <button
            className="secondary-button history-back-button"
            onClick={() => {
              if (historyCategory === 'drafts' && historyDraftKind) {
                onSetDraftKind(null)
              } else {
                onSetDraftKind(null)
                onSetCategory(null as unknown as 'drafts' | 'invoices' | 'proforma')
              }
            }}
          >
            {historyCategory === 'drafts' && historyDraftKind
              ? '← Back to Drafts'
              : '← Back to history'}
          </button>
        ) : (
          <span className="date-chip">
            <span className="calendar-icon">◷</span> {savedDocuments.length} documents
          </span>
        )}
      </div>

      {storageError && (
        <p className="storage-error" role="alert">
          {storageError}
        </p>
      )}

      {selectedHistoryGroup?.key === 'drafts' && !selectedDraftHistoryGroup ? (
        <div className="history-category-grid history-draft-category-grid">
          {draftHistoryGroups.map((group) => (
            <button
              className="history-category-card"
              key={group.key}
              onClick={() => onSetDraftKind(group.key)}
            >
              <span className="history-category-icon">
                {group.key === 'commercial' ? 'INV' : 'PF'}
              </span>
              <span className="history-category-copy">
                <strong>{group.title}</strong>
                <small>{group.description}</small>
              </span>
              <span className="history-category-count">{group.documents.length}</span>
              <span className="history-open-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      ) : selectedHistoryGroup ? (
        <section className="history-group">
          <div className="history-group-heading">
            <div>
              <h2>{selectedDraftHistoryGroup?.title ?? selectedHistoryGroup.title}</h2>
              <p>{selectedDraftHistoryGroup?.description ?? selectedHistoryGroup.description}</p>
            </div>
            <span className="history-count">
              {historyDocuments.length}{' '}
              {historyDocuments.length === 1 ? 'DOCUMENT' : 'DOCUMENTS'}
            </span>
          </div>
          {historyDocuments.length ? (
            <div className="history-document-list">
              {historyDocuments.map((document) => (
                <div className="history-document-row" key={document.id}>
                  <button
                    className="history-document"
                    onClick={() => {
                      onSetPreview(document)
                    }}
                  >
                    <span className={`history-document-icon history-icon-${document.kind}`}>
                      {document.kind === 'proforma' ? 'PF' : 'INV'}
                    </span>
                    <span className="history-document-main">
                      <strong>{document.details.customerName || 'Unnamed customer'}</strong>
                      <small>
                        {document.details.invoiceNumber || 'No number assigned'} · Updated{' '}
                        {new Date(document.updatedAt).toLocaleDateString()}
                      </small>
                    </span>
                    <span className={`history-status history-status-${document.status}`}>
                      {document.status}
                    </span>
                    <b>
                      {new Intl.NumberFormat(undefined, {
                        style: 'currency',
                        currency: document.details.currency,
                        maximumFractionDigits: 2,
                      }).format(document.total)}
                    </b>
                    <span className="history-open-chevron" aria-hidden="true">›</span>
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
            <div className="history-empty">
              No{' '}
              {(selectedDraftHistoryGroup?.title ?? selectedHistoryGroup.title).toLowerCase()} yet.
            </div>
          )}
        </section>
      ) : (
        <div className="history-category-grid">
          {historyGroups.map((group) => (
            <button
              className="history-category-card"
              key={group.key}
              onClick={() => onSetCategory(group.key)}
            >
              <span className="history-category-icon">
                {group.key === 'drafts' ? 'D' : group.key === 'invoices' ? 'INV' : 'PF'}
              </span>
              <span className="history-category-copy">
                <strong>{group.title}</strong>
                <small>{group.description}</small>
              </span>
              <span className="history-category-count">{group.documents.length}</span>
              <span className="history-open-chevron" aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
