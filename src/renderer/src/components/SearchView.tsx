import { useState, useMemo, useRef, useEffect } from 'react'
import { type SavedInvoice, isMeaningfulPartyName } from '../../../shared/invoice'
import { formatCurrency, formatStatusLabel } from '../utils'

type Props = {
  savedDocuments: SavedInvoice[]
  onSetPreview: (doc: SavedInvoice) => void
  onOpenSavedDocument: (doc: SavedInvoice) => void
  onDeleteDraft: (doc: SavedInvoice) => void
}

type TypeFilter = 'all' | 'commercial' | 'proforma' | 'other'
type StatusFilter = 'all' | 'issued' | 'draft' | 'void'
type SortOption = 'recent' | 'amount_desc' | 'amount_asc' | 'customer'

interface MatchSnippet {
  label: string
  text: string
}

export default function SearchView({
  savedDocuments,
  onSetPreview,
  onOpenSavedDocument,
  onDeleteDraft,
}: Props) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortBy, setSortBy] = useState<SortOption>('recent')
  const inputRef = useRef<HTMLInputElement | null>(null)

  // Focus input automatically on mount
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Smart search matching algorithm
  const searchResults = useMemo(() => {
    const rawTerms = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((term) => term.length > 0)

    let results = savedDocuments.map((doc) => {
      // Collect all searchable text fields
      const d = doc.details || {}
      const customerName = String(d.customerName || '')
      const customerEmail = String(d.customerEmail || '')
      const customerPhone = String(d.customerPhone || '')
      const customerAddress = String(d.customerAddress || '')
      const customerId = String(d.customerId || '')
      const customerTaxId = String(d.customerTaxId || '')
      const invoiceNumber = String(d.invoiceNumber || '')
      const poNumber = String(d.purchaseOrderNumber || '')
      const notes = String(d.notes || '')
      const paymentInstructions = String(d.paymentInstructions || '')
      const paymentMethod = String(d.paymentMethod || '')
      const paymentTerms = String(d.paymentTerms || '')
      const currency = String(d.currency || '')
      const issueDate = String(d.issueDate || '')
      const dueDate = String(d.dueDate || '')

      const companyName = String(d.companyName || '')
      const companyEmail = String(d.companyEmail || '')

      // Collect custom fields if present
      const customFieldValues = d.customFields ? Object.values(d.customFields).join(' ') : ''

      // Collect line items
      const lineItemTexts = (doc.items || []).map((it) => {
        const customColVals = it.customColumns ? Object.values(it.customColumns).join(' ') : ''
        return [
          it.description,
          it.quantity,
          it.unit,
          it.unitPrice,
          it.discount,
          customColVals,
        ]
          .filter(Boolean)
          .join(' ')
      })
      const fullLineItemsText = lineItemTexts.join(' ')

      // Letterheads carry no financial values, so never expose a total for them.
      const totalStr = doc.kind === 'other' ? '' : String(doc.total || '')
      const formattedTotal =
        doc.kind === 'other' ? formatStatusLabel(doc.status) : formatCurrency(doc.total, d.currency)

      const kindAliases =
        doc.kind === 'commercial'
          ? 'commercial invoice inv'
          : doc.kind === 'proforma'
            ? 'proforma invoice pf'
            : 'letterhead letter correspondence ltr other'

      // Comprehensive search blob
      const fullSearchBlob = [
        invoiceNumber,
        customerName,
        customerEmail,
        customerPhone,
        customerAddress,
        customerId,
        customerTaxId,
        poNumber,
        notes,
        paymentInstructions,
        paymentMethod,
        paymentTerms,
        currency,
        issueDate,
        dueDate,
        companyName,
        companyEmail,
        customFieldValues,
        fullLineItemsText,
        totalStr,
        formattedTotal,
        kindAliases,
        doc.kind,
        doc.status,
      ]
        .join(' ')
        .toLowerCase()

      // Calculate matches
      let matchesQuery = true
      if (rawTerms.length > 0) {
        matchesQuery = rawTerms.every((term) => fullSearchBlob.includes(term))
      }

      // Find best match snippet to explain why this document matched
      let snippet: MatchSnippet | null = null
      if (rawTerms.length > 0 && matchesQuery) {
        const primaryTerm = rawTerms[0]

        // Check line items first
        const matchedItem = (doc.items || []).find((it) => {
          if (it.description?.toLowerCase().includes(primaryTerm)) return true
          if (it.customColumns && Object.values(it.customColumns).some((val) => val.toLowerCase().includes(primaryTerm))) {
            return true
          }
          return false
        })

        if (matchedItem) {
          snippet = {
            label: 'Line Item',
            text: `${matchedItem.description || 'Item'} (Qty: ${matchedItem.quantity || '1'})`,
          }
        } else if (kindAliases.includes(primaryTerm)) {
          snippet = {
            label: 'Document Type',
            text: doc.kind === 'commercial' ? 'Invoice' : doc.kind === 'proforma' ? 'Proforma' : 'Letterhead',
          }
        } else if (poNumber && poNumber.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'PO #', text: poNumber }
        } else if (customerId && customerId.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'Customer ID', text: customerId }
        } else if (customerEmail && customerEmail.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'Email', text: customerEmail }
        } else if (customerPhone && customerPhone.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'Phone', text: customerPhone }
        } else if (notes && notes.toLowerCase().includes(primaryTerm)) {
          const idx = notes.toLowerCase().indexOf(primaryTerm)
          const start = Math.max(0, idx - 20)
          const end = Math.min(notes.length, idx + primaryTerm.length + 30)
          snippet = {
            label: 'Note',
            text: (start > 0 ? '...' : '') + notes.slice(start, end).trim() + (end < notes.length ? '...' : ''),
          }
        } else if (paymentInstructions && paymentInstructions.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'Payment Info', text: paymentInstructions.slice(0, 50).trim() }
        } else if (paymentMethod && paymentMethod.toLowerCase().includes(primaryTerm)) {
          snippet = { label: 'Payment Method', text: paymentMethod }
        }
      }

      return {
        doc,
        matchesQuery,
        snippet,
      }
    })

    // Filter by query
    results = results.filter((item) => item.matchesQuery)

    // Filter by document type
    if (typeFilter !== 'all') {
      results = results.filter((item) => item.doc.kind === typeFilter)
    }

    // Filter by status
    if (statusFilter !== 'all') {
      results = results.filter((item) => item.doc.status === statusFilter)
    }

    // Sort results
    results.sort((a, b) => {
      if (sortBy === 'amount_desc') {
        return (b.doc.total || 0) - (a.doc.total || 0)
      }
      if (sortBy === 'amount_asc') {
        return (a.doc.total || 0) - (b.doc.total || 0)
      }
      if (sortBy === 'customer') {
        const nameA = a.doc.details.customerName || ''
        const nameB = b.doc.details.customerName || ''
        return nameA.localeCompare(nameB)
      }
      // 'recent' by default
      const dateA = a.doc.updatedAt || a.doc.createdAt || ''
      const dateB = b.doc.updatedAt || b.doc.createdAt || ''
      return dateB.localeCompare(dateA)
    })

    return results
  }, [savedDocuments, query, typeFilter, statusFilter, sortBy])

  const hasActiveFilters = typeFilter !== 'all' || statusFilter !== 'all' || query.trim().length > 0

  const handleClearFilters = () => {
    setQuery('')
    setTypeFilter('all')
    setStatusFilter('all')
    inputRef.current?.focus()
  }

  return (
    <div className="search-view-container">
      {/* Welcome Header */}
      <div className="welcome-row search-welcome">
        <div>
          <p className="eyebrow">DOCUMENT SEARCH</p>
          <h1>Search documents</h1>
          <p className="intro">
            Instant keyword lookup across all invoices, proformas, line items, customers, and notes.
          </p>
        </div>
        <span className="date-chip">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ marginRight: 6 }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          {savedDocuments.length} total documents
        </span>
      </div>

      {/* Prominent Search Bar */}
      <div className="search-bar-card">
        <div className="search-input-wrapper">
          <svg
            className="search-input-icon"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="search-main-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by invoice #, customer name, line item, amount, PO #, notes..."
          />
          {query.length > 0 && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              title="Clear search text"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        {/* Filter Toolbar */}
        <div className="search-filter-toolbar">
          {/* Document Type Pills */}
          <div className="search-pill-group">
            <span className="search-filter-label">Type:</span>
            <button
              type="button"
              className={`search-filter-pill${typeFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('all')}
            >
              All Types
            </button>
            <button
              type="button"
              className={`search-filter-pill${typeFilter === 'commercial' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('commercial')}
            >
              Invoices
            </button>
            <button
              type="button"
              className={`search-filter-pill${typeFilter === 'proforma' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('proforma')}
            >
              Proforma
            </button>
            <button
              type="button"
              className={`search-filter-pill${typeFilter === 'other' ? ' is-active' : ''}`}
              onClick={() => setTypeFilter('other')}
            >
              Letterhead
            </button>
          </div>

          {/* Status Pills */}
          <div className="search-pill-group">
            <span className="search-filter-label">Status:</span>
            <button
              type="button"
              className={`search-filter-pill${statusFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`search-filter-pill${statusFilter === 'issued' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('issued')}
            >
              Issued
            </button>
            <button
              type="button"
              className={`search-filter-pill${statusFilter === 'draft' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('draft')}
            >
              Drafts
            </button>
            <button
              type="button"
              className={`search-filter-pill${statusFilter === 'void' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('void')}
            >
              Voided
            </button>
          </div>

          {/* Sort By Dropdown */}
          <div className="search-sort-group">
            <span className="search-filter-label">Sort:</span>
            <select
              className="search-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
            >
              <option value="recent">Most Recent</option>
              <option value="amount_desc">Highest Total</option>
              <option value="amount_asc">Lowest Total</option>
              <option value="customer">Customer Name (A-Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Header Summary */}
      <div className="search-results-summary">
        <div>
          <strong>
            {searchResults.length} {searchResults.length === 1 ? 'document found' : 'documents found'}
          </strong>
          {query.trim().length > 0 && (
            <span>
              {' '}
              matching &ldquo;<span className="search-query-tag">{query.trim()}</span>&rdquo;
            </span>
          )}
        </div>
        {hasActiveFilters && (
          <button type="button" className="search-reset-link" onClick={handleClearFilters}>
            Reset filters
          </button>
        )}
      </div>

      {/* Search Results List */}
      {searchResults.length > 0 ? (
        <div className="search-document-list">
          {searchResults.map(({ doc, snippet }) => {
            const customerDisplay = isMeaningfulPartyName(doc.details.customerName)
              ? doc.details.customerName
              : 'Unnamed customer'
            const invoiceNum = doc.details.invoiceNumber || 'No number'
            const formattedTotal =
              doc.kind === 'other' ? formatStatusLabel(doc.status) : formatCurrency(doc.total, doc.details.currency)
            const dateStr = new Date(doc.updatedAt || doc.createdAt).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })

            return (
              <div className="search-result-card" key={doc.id}>
                <div
                  className="search-result-clickable"
                  onClick={() => onSetPreview(doc)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSetPreview(doc)
                    }
                  }}
                >
                  <span className={`history-document-icon history-icon-${doc.kind}`}>
                    {doc.kind === 'proforma' ? 'PF' : doc.kind === 'other' ? 'LTR' : 'INV'}
                  </span>

                  <div className="search-result-details">
                    <div className="search-result-top-line">
                      <strong className="search-customer-name">{customerDisplay}</strong>
                      <span className="search-invoice-number">{invoiceNum}</span>
                    </div>

                    <div className="search-result-sub-line">
                      <span>Updated {dateStr}</span>
                      {doc.details.issueDate && (
                        <span> · Issued {doc.details.issueDate}</span>
                      )}
                      {doc.details.dueDate && (
                        <span> · Due {doc.details.dueDate}</span>
                      )}
                    </div>

                    {/* Matched Snippet Highlight */}
                    {snippet && (
                      <div className="search-matched-snippet">
                        <span className="snippet-badge">{snippet.label}</span>
                        <span className="snippet-text">{snippet.text}</span>
                      </div>
                    )}
                  </div>

                  <div className="search-result-meta">
                    <div className="search-badges-row">
                      <span className={`history-status history-status-${doc.status}`}>
                        {doc.status}
                      </span>
                      <span
                        className={`history-entry-mode ${
                          doc.templateId ? 'history-entry-mode-templated' : 'history-entry-mode-standard'
                        }`}
                      >
                        {doc.templateId ? 'Templated' : 'Standard'}
                      </span>
                    </div>

                    <div className="search-amount-display">{formattedTotal}</div>
                  </div>

                  <span className="history-open-chevron" aria-hidden="true">
                    ›
                  </span>
                </div>

                {/* Quick Action Footer */}
                <div className="search-actions-bar">
                  <button
                    type="button"
                    className="secondary-button search-action-btn"
                    onClick={() => onSetPreview(doc)}
                  >
                    Quick Preview
                  </button>
                  <button
                    type="button"
                    className="secondary-button search-action-btn primary-action"
                    onClick={() => onOpenSavedDocument(doc)}
                  >
                    {doc.status === 'draft' ? 'Continue Editing Draft' : 'Open in Editor'}
                  </button>
                  {doc.status === 'draft' && (
                    <button
                      type="button"
                      className="recent-delete-button search-action-btn delete-action"
                      onClick={() => onDeleteDraft(doc)}
                      title="Delete draft document"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="search-empty-state">
          <div className="search-empty-icon">🔍</div>
          <h3>No documents found</h3>
          <p>
            {query.trim().length > 0
              ? `We couldn't find any documents matching "${query.trim()}". Try searching with a different term, customer name, or resetting filters.`
              : 'No documents match the current filters.'}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="secondary-button search-empty-reset"
              onClick={handleClearFilters}
            >
              Clear All Filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
