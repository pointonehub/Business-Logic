import type { ChangeEvent } from 'react'
import type {
  DocumentDefaults,
  DocumentKind,
  DocumentStatus,
  DocumentTemplate,
  DocumentTemplateContent,
  InvoiceDetails,
  LineItem,
  SavedInvoice,
  TableColumnMapping,
  TemplateSlotMapping,
} from '../../../shared/invoice'
import type { DocumentTypeEntry } from '../utils'
import { localDate } from '../utils'
import { POPULAR_CURRENCIES, WORLD_CURRENCIES } from '../../../shared/currencies'
import Sidebar, { type ActiveView } from './Sidebar'
import InvoicePreview from './InvoicePreview'
import VoidDialog from './VoidDialog'

type Totals = { subtotal: number; tax: number; total: number }

type Props = {
  // Document state
  documentKind: DocumentKind
  details: InvoiceDetails
  items: LineItem[]
  currentId: string | null
  documentStatus: DocumentStatus
  voidReason: string | null
  isDirty: boolean
  isSaving: boolean
  isIssuing: boolean
  isExportingPdf: boolean
  pdfExportSuccessId: string | null
  saveMessage: string
  storageError: string
  canExport: boolean
  canSave: boolean
  isLocked: boolean
  isPreviewExpanded: boolean
  isVoidDialogOpen: boolean
  voidReasonInput: string
  // Derived
  selectedType: DocumentTypeEntry
  totals: Totals
  currencyFormat: Intl.NumberFormat
  savedDocuments: SavedInvoice[]
  documentDefaults: DocumentDefaults
  // Navigation
  activeView: ActiveView
  // Template Preview Support
  templates: DocumentTemplate[]
  matchingTemplate: DocumentTemplate | null
  templateContent: DocumentTemplateContent | null
  templateLoading: boolean
  previewMode: 'generated' | 'template'
  onChangePreviewMode: (mode: 'generated' | 'template') => void
  onNavigateTemplates: () => void
  companyLogo?: string
  companyLogoScale?: number
  // Handlers
  updateDetails: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void
  updateItem: (id: string, field: keyof Omit<LineItem, 'id'>, value: string) => void
  setItems: React.Dispatch<React.SetStateAction<LineItem[]>>
  setIsDirty: (v: boolean) => void
  setIsPreviewExpanded: (v: boolean) => void
  setIsVoidDialogOpen: (v: boolean) => void
  setVoidReasonInput: (v: string) => void
  setDetails: React.Dispatch<React.SetStateAction<InvoiceDetails | null>>
  onSaveDraft: () => void
  onIssueInvoice: () => void
  onDeleteDraft: (doc: SavedInvoice) => void
  onVoidIssuedInvoice: () => void
  onExportPdf: (doc: SavedInvoice) => void
  onReturnToWorkspace: () => void
  onOpenSettings: () => void
  onOpenAppearance: () => void
}

export default function InvoiceEditor({
  documentKind,
  details,
  items,
  currentId,
  documentStatus,
  voidReason,
  isDirty,
  isSaving,
  isIssuing,
  isExportingPdf,
  pdfExportSuccessId,
  saveMessage,
  storageError,
  canExport,
  canSave,
  isLocked,
  isPreviewExpanded,
  isVoidDialogOpen,
  voidReasonInput,
  selectedType,
  totals,
  currencyFormat,
  savedDocuments,
  documentDefaults,
  activeView,
  templates: _templates,
  matchingTemplate,
  templateContent,
  templateLoading,
  previewMode,
  onChangePreviewMode,
  onNavigateTemplates,
  companyLogo,
  companyLogoScale,
  updateDetails,
  updateItem,
  setItems,
  setIsDirty,
  setIsPreviewExpanded,
  setIsVoidDialogOpen,
  setVoidReasonInput,
  setDetails,
  onSaveDraft,
  onIssueInvoice,
  onDeleteDraft,
  onVoidIssuedInvoice,
  onExportPdf,
  onReturnToWorkspace,
  onOpenSettings,
  onOpenAppearance,
}: Props) {
  const isTemplatedMode =
    previewMode === 'template' &&
    Boolean(matchingTemplate?.layoutPlan?.slots && matchingTemplate.layoutPlan.slots.length > 0)

  const templateColumns = matchingTemplate?.layoutPlan?.tableLayout?.columns || []

  const getColsGridTemplate = (cols: TableColumnMapping[]) => {
    return cols.map((c) => `${Math.max(1, Math.round(c.widthPercent))}fr`).join(' ') + ' 32px'
  }

  const getSlotValue = (slot: TemplateSlotMapping): string => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''

    if (
      role === 'customer_name' ||
      label.includes('customer name') ||
      label.includes('client name') ||
      label.includes('bill to')
    ) {
      return (
        details.customerName ||
        details.customFields?.customer_name ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'customer_email' || label.includes('customer email') || label.includes('client email')) {
      return (
        details.customerEmail ||
        details.customFields?.customer_email ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (
      role === 'customer_address' ||
      label.includes('customer address') ||
      label.includes('client address') ||
      label.includes('address')
    ) {
      return (
        details.customerAddress ||
        details.customFields?.customer_address ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (
      role === 'company_name' ||
      label.includes('company name') ||
      label.includes('business name')
    ) {
      return (
        details.companyName ||
        details.customFields?.company_name ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'company_email' || label.includes('company email')) {
      return (
        details.companyEmail ||
        details.customFields?.company_email ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'company_address' || label.includes('company address')) {
      return (
        details.companyAddress ||
        details.customFields?.company_address ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'invoice_number' || label.includes('invoice #') || label.includes('invoice no')) {
      return details.invoiceNumber || ''
    }
    if (role === 'issue_date' || label.includes('issue date') || label.includes('date')) {
      return (
        details.issueDate ||
        details.customFields?.issue_date ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'due_date' || label.includes('due date')) {
      return (
        details.dueDate ||
        details.customFields?.due_date ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'valid_until_date' || label.includes('valid until')) {
      return (
        details.validUntilDate ||
        details.customFields?.valid_until_date ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    if (role === 'notes' || label.includes('notes') || label.includes('terms')) {
      return (
        details.notes ||
        details.customFields?.notes ||
        details.customFields?.[slot.id] ||
        ''
      )
    }
    return (
      details.customFields?.[slot.role] ??
      details.customFields?.[slot.id] ??
      details.customFields?.[slot.label] ??
      ''
    )
  }

  const updateSlotValue = (slot: TemplateSlotMapping, value: string) => {
    const role = slot.role?.toLowerCase() || ''
    const label = slot.label?.toLowerCase() || ''

    setDetails((curr) => {
      if (!curr) return curr
      const next = { ...curr }
      next.customFields = {
        ...(curr.customFields || {}),
        [slot.id]: value,
        [slot.role]: value,
      }

      if (
        role === 'customer_name' ||
        label.includes('customer name') ||
        label.includes('client name') ||
        label.includes('bill to')
      ) {
        next.customerName = value
      } else if (
        role === 'customer_email' ||
        label.includes('customer email') ||
        label.includes('client email')
      ) {
        next.customerEmail = value
      } else if (
        role === 'customer_address' ||
        label.includes('customer address') ||
        label.includes('client address') ||
        label.includes('address')
      ) {
        next.customerAddress = value
      } else if (
        role === 'company_name' ||
        label.includes('company name') ||
        label.includes('business name')
      ) {
        next.companyName = value
      } else if (role === 'company_email' || label.includes('company email')) {
        next.companyEmail = value
      } else if (role === 'company_address' || label.includes('company address')) {
        next.companyAddress = value
      } else if (role === 'issue_date' || label.includes('issue date') || label.includes('date')) {
        next.issueDate = value
      } else if (role === 'due_date' || label.includes('due date')) {
        next.dueDate = value
      } else if (role === 'valid_until_date' || label.includes('valid until')) {
        next.validUntilDate = value
      } else if (role === 'notes' || label.includes('notes') || label.includes('terms')) {
        next.notes = value
      }
      return next
    })
    setIsDirty(true)
  }

  return (
    <div className="app-shell">
      <Sidebar
        isEditorMode={true}
        activeView={activeView}
        onNavigateInvoices={onReturnToWorkspace}
        onNavigateTemplates={onNavigateTemplates}
        onNavigateHistory={() => {}}
        onOpenSettings={onOpenSettings}
        onOpenAppearance={onOpenAppearance}
      />

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs">
            <button className="back-link" onClick={onReturnToWorkspace}>
              Workspace
            </button>
            <span>/</span> New {selectedType.label}
          </div>
          <div className="topbar-right">
            <span className="local-badge">
              <i />
              {documentStatus === 'draft'
                ? currentId
                  ? 'Draft · saved locally'
                  : 'Draft · not saved'
                : `${documentStatus} · ${details.invoiceNumber}`}
            </span>
          </div>
        </header>

        <section className="editor-page">
          <div className="editor-heading">
            <div>
              <p className="eyebrow">
                {documentStatus === 'draft'
                  ? currentId
                    ? 'SAVED DRAFT'
                    : 'NEW DOCUMENT'
                  : documentStatus.toUpperCase()}{' '}
                · {selectedType.tag}
              </p>
              <h1>
                {documentStatus === 'draft'
                  ? `${currentId ? 'Edit' : 'Create'} ${selectedType.label.toLowerCase()}`
                  : `${documentStatus === 'void' ? 'Voided' : 'Issued'} ${selectedType.label.toLowerCase()}`}
              </h1>
              <p className="intro">Add the details below. Totals update automatically as you edit.</p>
            </div>
            <button className="secondary-button" onClick={onReturnToWorkspace}>
              ← Back to workspace
            </button>
          </div>

          <div className="editor-grid">
            <fieldset className="invoice-form" disabled={isLocked}>
              {/* Creation Mode Switcher */}
              {matchingTemplate && (
                <div
                  className="creation-mode-banner"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    background: previewMode === 'template' ? '#eef2ff' : '#f8fafc',
                    borderRadius: '8px',
                    border: `1.5px solid ${previewMode === 'template' ? '#818cf8' : '#e2e8f0'}`,
                    marginBottom: '16px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '15px' }}>{previewMode === 'template' ? '▧' : '▦'}</span>
                    <div>
                      <strong style={{ fontSize: '12.5px', color: '#1e293b', display: 'block' }}>
                        {previewMode === 'template'
                          ? `Templated Mode · ${matchingTemplate.name}`
                          : 'Standard Generated Mode'}
                      </strong>
                      <small style={{ fontSize: '11px', color: '#64748b' }}>
                        {previewMode === 'template'
                          ? 'Inputs adapt to your mapped template text boxes & table.'
                          : 'Using standard built-in layout.'}
                      </small>
                    </div>
                  </div>
                  <div className="preview-mode-toggle">
                    <button
                      type="button"
                      className={previewMode === 'template' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('template')}
                      title="Switch to custom business template mode"
                    >
                      ▧ Templated
                    </button>
                    <button
                      type="button"
                      className={previewMode === 'generated' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('generated')}
                      title="Switch to standard generated mode"
                    >
                      ▦ Standard
                    </button>
                  </div>
                </div>
              )}

              {isTemplatedMode ? (
                <>
                  {/* Templated Document Form: Inputs matching user's mapped slots */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">01</span>
                      <div>
                        <h2>{matchingTemplate!.name} Fields</h2>
                        <p>Fill in the values mapped to your document stationery.</p>
                      </div>
                    </div>

                    <div
                      className="templated-slots-grid"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: '12px',
                      }}
                    >
                      {matchingTemplate!.layoutPlan!.slots.map((slot) => {
                        const role = slot.role?.toLowerCase() || ''
                        const label = slot.label?.toLowerCase() || ''

                        if (role === 'checkbox') {
                          return (
                            <label
                              className="settings-checkbox full-field"
                              key={slot.id}
                              style={{ gridColumn: '1 / -1' }}
                            >
                              <input
                                type="checkbox"
                                checked={
                                  details.customFields?.[slot.id] === 'true' ||
                                  details.customFields?.[slot.role] === 'true'
                                }
                                onChange={(e) => {
                                  const checked = e.target.checked
                                  setDetails((curr) =>
                                    curr
                                      ? {
                                          ...curr,
                                          customFields: {
                                            ...(curr.customFields || {}),
                                            [slot.id]: checked ? 'true' : 'false',
                                            [slot.role]: checked ? 'true' : 'false',
                                          },
                                        }
                                      : curr,
                                  )
                                  setIsDirty(true)
                                }}
                              />
                              <span>
                                <strong>{slot.label}</strong>
                              </span>
                            </label>
                          )
                        }

                        if (role === 'total' || role === 'subtotal' || role === 'tax') {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label} (Auto-calculated)
                              <input
                                readOnly
                                value={
                                  role === 'subtotal'
                                    ? currencyFormat.format(totals.subtotal)
                                    : role === 'tax'
                                      ? currencyFormat.format(totals.tax)
                                      : currencyFormat.format(totals.total)
                                }
                                style={{ background: '#f8fafc', color: '#334155', fontWeight: 700 }}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'invoice_number' ||
                          label.includes('invoice #') ||
                          label.includes('invoice no')
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label}
                              <input
                                readOnly
                                value={details.invoiceNumber || 'Assigned when issued'}
                                placeholder="Assigned when issued"
                                style={{ background: '#f8fafc', color: '#475569' }}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'issue_date' ||
                          role === 'due_date' ||
                          role === 'valid_until_date' ||
                          label.includes('date')
                        ) {
                          return (
                            <label className="field" key={slot.id}>
                              {slot.label}
                              <input
                                type="date"
                                value={getSlotValue(slot)}
                                onChange={(e) => updateSlotValue(slot, e.target.value)}
                              />
                            </label>
                          )
                        }

                        if (
                          role === 'notes' ||
                          label.includes('notes') ||
                          label.includes('terms') ||
                          label.includes('instructions')
                        ) {
                          return (
                            <label
                              className="field full-field"
                              key={slot.id}
                              style={{ gridColumn: '1 / -1' }}
                            >
                              {slot.label}
                              <textarea
                                rows={3}
                                value={getSlotValue(slot)}
                                onChange={(e) => updateSlotValue(slot, e.target.value)}
                                placeholder={`Enter ${slot.label}`}
                              />
                            </label>
                          )
                        }

                        return (
                          <label className="field" key={slot.id}>
                            {slot.label}
                            <input
                              type="text"
                              value={getSlotValue(slot)}
                              onChange={(e) => updateSlotValue(slot, e.target.value)}
                              placeholder={`Enter ${slot.label}`}
                            />
                          </label>
                        )
                      })}
                    </div>
                  </section>

                  {/* Templated Line Items Table */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">02</span>
                      <div>
                        <h2>Line Items Table</h2>
                        <p>Amounts update your totals and live document layout automatically.</p>
                      </div>
                    </div>

                    {templateColumns.length > 0 ? (
                      <>
                        <div
                          className="templated-items-header"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: getColsGridTemplate(templateColumns),
                            gap: '8px',
                            padding: '6px 0',
                            borderBottom: '1.5px solid #e2e8f0',
                            fontWeight: 700,
                            fontSize: '11px',
                            color: '#475569',
                            textTransform: 'uppercase',
                          }}
                        >
                          {templateColumns.map((col) => (
                            <span key={col.id}>{col.label}</span>
                          ))}
                          <span style={{ width: '28px' }} />
                        </div>

                        <div className="line-item-list" style={{ marginTop: '8px' }}>
                          {items.map((item) => (
                            <div
                              className="templated-item-row"
                              key={item.id}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: getColsGridTemplate(templateColumns),
                                gap: '8px',
                                padding: '4px 0',
                                alignItems: 'center',
                              }}
                            >
                              {templateColumns.map((col) => {
                                const k = col.key.toLowerCase()
                                const l = col.label.toLowerCase()

                                if (k.includes('total') || l.includes('total') || l.includes('amount')) {
                                  const lineTotal = (
                                    (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)
                                  ).toFixed(2)
                                  return (
                                    <input
                                      key={col.id}
                                      readOnly
                                      value={lineTotal}
                                      style={{
                                        background: '#f8fafc',
                                        fontWeight: 600,
                                        textAlign: 'right',
                                        color: '#1e293b',
                                      }}
                                    />
                                  )
                                }
                                if (
                                  k.includes('qty') ||
                                  k.includes('quantity') ||
                                  l.includes('qty') ||
                                  l.includes('quantity')
                                ) {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={item.quantity}
                                      onChange={(e) => updateItem(item.id, 'quantity', e.target.value)}
                                    />
                                  )
                                }
                                if (
                                  k.includes('unit_price') ||
                                  k.includes('price') ||
                                  l.includes('price') ||
                                  l.includes('rate') ||
                                  l.includes('cost')
                                ) {
                                  return (
                                    <input
                                      key={col.id}
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={item.unitPrice}
                                      onChange={(e) => updateItem(item.id, 'unitPrice', e.target.value)}
                                      placeholder="0.00"
                                    />
                                  )
                                }
                                if (
                                  k.includes('description') ||
                                  l.includes('description') ||
                                  l.includes('fitment') ||
                                  l.includes('item')
                                ) {
                                  return (
                                    <input
                                      key={col.id}
                                      type="text"
                                      value={item.description}
                                      onChange={(e) => updateItem(item.id, 'description', e.target.value)}
                                      placeholder={col.label}
                                    />
                                  )
                                }
                                return (
                                  <input
                                    key={col.id}
                                    type="text"
                                    value={
                                      item.customColumns?.[col.key] ||
                                      item.customColumns?.[col.id] ||
                                      ''
                                    }
                                    onChange={(e) => {
                                      const val = e.target.value
                                      setItems((curr) =>
                                        curr.map((it) =>
                                          it.id === item.id
                                            ? {
                                                ...it,
                                                customColumns: {
                                                  ...(it.customColumns || {}),
                                                  [col.key]: val,
                                                  [col.id]: val,
                                                },
                                              }
                                            : it,
                                        ),
                                      )
                                      setIsDirty(true)
                                    }}
                                    placeholder={col.label}
                                  />
                                )
                              })}
                              <button
                                className="remove-item"
                                type="button"
                                disabled={items.length === 1}
                                onClick={() => {
                                  setItems((curr) => curr.filter((it) => it.id !== item.id))
                                  setIsDirty(true)
                                }}
                                style={{ width: '28px', height: '28px' }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="items-label-row">
                          <span>Description</span>
                          <span>Qty</span>
                          <span>Unit price</span>
                          <span />
                        </div>
                        <div className="line-item-list">
                          {items.map((item) => (
                            <div className="line-item-input" key={item.id}>
                              <input
                                aria-label="Item description"
                                value={item.description}
                                onChange={(event) => updateItem(item.id, 'description', event.target.value)}
                                placeholder="Product or service"
                              />
                              <input
                                aria-label="Quantity"
                                type="number"
                                min="0"
                                step="1"
                                value={item.quantity}
                                onChange={(event) => updateItem(item.id, 'quantity', event.target.value)}
                              />
                              <input
                                aria-label="Unit price"
                                type="number"
                                min="0"
                                step="0.01"
                                value={item.unitPrice}
                                onChange={(event) => updateItem(item.id, 'unitPrice', event.target.value)}
                                placeholder="0.00"
                              />
                              <button
                                className="remove-item"
                                type="button"
                                aria-label="Remove item"
                                disabled={items.length === 1}
                                onClick={() => {
                                  setItems((current) => current.filter((entry) => entry.id !== item.id))
                                  setIsDirty(true)
                                }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    <button
                      className="add-item-button"
                      type="button"
                      onClick={() => {
                        setItems((current) => [
                          ...current,
                          {
                            id: `${Date.now()}-${Math.random()}`,
                            description: '',
                            quantity: '1',
                            unitPrice: '',
                            customColumns: {},
                          },
                        ])
                        setIsDirty(true)
                      }}
                    >
                      ＋ Add line item
                    </button>

                    <div className="pricing-options">
                      <label className="field">
                        Currency
                        <select name="currency" value={details.currency} onChange={updateDetails}>
                          <optgroup label="Popular Currencies">
                            {POPULAR_CURRENCIES.map((c) => (
                              <option key={`pop-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="All World Currencies (A–Z)">
                            {WORLD_CURRENCIES.map((c) => (
                              <option key={`w-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      <label className="field">
                        Tax rate (%)
                        <input
                          name="taxRate"
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={details.taxRate}
                          onChange={updateDetails}
                        />
                      </label>
                    </div>
                  </section>

                  {/* Collapsible Additional Settings */}
                  <details
                    className="form-card"
                    style={{ cursor: 'pointer', padding: '14px 18px', background: '#fafafa' }}
                  >
                    <summary style={{ fontWeight: 700, color: '#475569', fontSize: '12px' }}>
                      ⚙️ Additional Issuer &amp; Base Details
                    </summary>
                    <div
                      style={{
                        marginTop: '14px',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                        gap: '10px',
                      }}
                    >
                      <label className="field full-field">
                        Issuer Business Name
                        <input
                          name="companyName"
                          value={details.companyName}
                          onChange={updateDetails}
                          placeholder="Issuer business name"
                        />
                      </label>
                      <label className="field">
                        Business Email
                        <input
                          name="companyEmail"
                          type="email"
                          value={details.companyEmail}
                          onChange={updateDetails}
                          placeholder="accounts@company.com"
                        />
                      </label>
                      <label className="field">
                        Business Address
                        <input
                          name="companyAddress"
                          value={details.companyAddress}
                          onChange={updateDetails}
                          placeholder="Business address"
                        />
                      </label>
                    </div>
                  </details>
                </>
              ) : (
                <>
                  {/* Standard Generated Form Sections */}
                  {/* Section 01 — Your business */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">01</span>
                      <div>
                        <h2>Your business</h2>
                        <p>Details shown as the issuer.</p>
                      </div>
                    </div>
                    <label className="field full-field">
                      Business name
                      <input
                        name="companyName"
                        value={details.companyName}
                        onChange={updateDetails}
                        placeholder="e.g. Point One Ltd."
                        autoComplete="organization"
                      />
                    </label>
                    <label className="field">
                      Business email
                      <input
                        name="companyEmail"
                        type="email"
                        value={details.companyEmail}
                        onChange={updateDetails}
                        placeholder="accounts@company.com"
                        autoComplete="email"
                      />
                    </label>
                    <label className="field">
                      Business address
                      <input
                        name="companyAddress"
                        value={details.companyAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                        autoComplete="street-address"
                      />
                    </label>
                  </section>

                  {/* Section 02 — Customer */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">02</span>
                      <div>
                        <h2>Customer</h2>
                        <p>Who is this document for?</p>
                      </div>
                    </div>
                    <label className="field full-field">
                      Customer or company name
                      <input
                        name="customerName"
                        value={details.customerName}
                        onChange={updateDetails}
                        placeholder="Customer name"
                      />
                    </label>
                    <label className="field">
                      Customer email
                      <input
                        name="customerEmail"
                        type="email"
                        value={details.customerEmail}
                        onChange={updateDetails}
                        placeholder="billing@customer.com"
                      />
                    </label>
                    <label className="field">
                      Customer address
                      <input
                        name="customerAddress"
                        value={details.customerAddress}
                        onChange={updateDetails}
                        placeholder="Street, city, country"
                      />
                    </label>
                  </section>

                  {/* Section 03 — Items and pricing */}
                  <section className="form-card">
                    <div className="form-section-heading">
                      <span className="step-number">03</span>
                      <div>
                        <h2>Items and pricing</h2>
                        <p>Amounts are calculated by the app.</p>
                      </div>
                    </div>
                    <div className="items-label-row">
                      <span>Description</span>
                      <span>Qty</span>
                      <span>Unit price</span>
                      <span />
                    </div>
                    <div className="line-item-list">
                      {items.map((item) => (
                        <div className="line-item-input" key={item.id}>
                          <input
                            aria-label="Item description"
                            value={item.description}
                            onChange={(event) => updateItem(item.id, 'description', event.target.value)}
                            placeholder="Product or service"
                          />
                          <input
                            aria-label="Quantity"
                            type="number"
                            min="0"
                            step="1"
                            value={item.quantity}
                            onChange={(event) => updateItem(item.id, 'quantity', event.target.value)}
                          />
                          <input
                            aria-label="Unit price"
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(event) => updateItem(item.id, 'unitPrice', event.target.value)}
                            placeholder="0.00"
                          />
                          <button
                            className="remove-item"
                            type="button"
                            aria-label="Remove item"
                            disabled={items.length === 1}
                            onClick={() => {
                              setItems((current) => current.filter((entry) => entry.id !== item.id))
                              setIsDirty(true)
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      className="add-item-button"
                      type="button"
                      onClick={() => {
                        setItems((current) => [
                          ...current,
                          {
                            id: `${Date.now()}-${Math.random()}`,
                            description: '',
                            quantity: '1',
                            unitPrice: '',
                          },
                        ])
                        setIsDirty(true)
                      }}
                    >
                      ＋ Add line item
                    </button>
                    <div className="pricing-options">
                      <label className="field">
                        Currency
                        <select name="currency" value={details.currency} onChange={updateDetails}>
                          <optgroup label="Popular Currencies">
                            {POPULAR_CURRENCIES.map((c) => (
                              <option key={`pop-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="All World Currencies (A–Z)">
                            {WORLD_CURRENCIES.map((c) => (
                              <option key={`w-t-${c.code}`} value={c.code}>
                                {c.code} — {c.name} ({c.symbol})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                      <label className="field">
                        Tax rate (%)
                        <input
                          name="taxRate"
                          type="number"
                          min="0"
                          max="100"
                          step="0.01"
                          value={details.taxRate}
                          onChange={updateDetails}
                        />
                      </label>
                    </div>
                  </section>

                  {/* Section 04 — Dates and notes */}
                  <section className="form-card compact-card">
                    <div className="form-section-heading">
                      <span className="step-number">04</span>
                      <div>
                        <h2>Dates and notes</h2>
                        <p>Set the payment timeline and any extra terms.</p>
                      </div>
                    </div>
                    <label className="field">
                      Document number
                      <input value={details.invoiceNumber || 'Assigned when issued'} readOnly />
                    </label>
                    <label className="field">
                      Issue date
                      <input
                        name="issueDate"
                        type="date"
                        value={details.issueDate}
                        onChange={updateDetails}
                      />
                    </label>
                    {documentKind === 'commercial' && (
                      <>
                        <label className="settings-checkbox full-field">
                          <input
                            type="checkbox"
                            checked={Boolean(details.dueDate)}
                            onChange={(event) => {
                              const date = new Date(`${details.issueDate || localDate()}T00:00:00`)
                              date.setDate(date.getDate() + documentDefaults.dueDays)
                              setDetails((current) =>
                                current
                                  ? {
                                      ...current,
                                      dueDate: event.target.checked ? localDate(date) : '',
                                    }
                                  : current,
                              )
                              setIsDirty(true)
                            }}
                          />
                          <span>
                            <strong>Include a due date on this invoice</strong>
                            <small>
                              Turn this on for this document, even if due dates are off by default.
                            </small>
                          </span>
                        </label>
                        {details.dueDate && (
                          <label className="field">
                            Due date
                            <input
                              name="dueDate"
                              type="date"
                              value={details.dueDate}
                              onChange={updateDetails}
                            />
                          </label>
                        )}
                      </>
                    )}
                    {documentKind === 'proforma' && (
                      <>
                        <label className="settings-checkbox full-field">
                          <input
                            type="checkbox"
                            checked={Boolean(details.validUntilDate)}
                            onChange={(event) => {
                              const date = new Date(`${details.issueDate || localDate()}T00:00:00`)
                              date.setDate(date.getDate() + documentDefaults.validUntilDays)
                              setDetails((current) =>
                                current
                                  ? {
                                      ...current,
                                      validUntilDate: event.target.checked ? localDate(date) : '',
                                    }
                                  : current,
                              )
                              setIsDirty(true)
                            }}
                          />
                          <span>
                            <strong>Include a valid-until date on this proforma</strong>
                            <small>
                              Turn this on for this document, even if validity dates are off by default.
                            </small>
                          </span>
                        </label>
                        {details.validUntilDate && (
                          <label className="field">
                            Valid until
                            <input
                              name="validUntilDate"
                              type="date"
                              value={details.validUntilDate}
                              onChange={updateDetails}
                            />
                          </label>
                        )}
                      </>
                    )}
                    <label className="field full-field">
                      Notes or payment terms
                      <textarea
                        name="notes"
                        value={details.notes}
                        onChange={updateDetails}
                        placeholder="Add payment instructions or terms"
                        rows={3}
                      />
                    </label>
                  </section>
                </>
              )}
            </fieldset>

            {/* Preview column */}
            <aside className="preview-column">
              <div className="preview-toolbar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div className="preview-mode-toggle">
                    <button
                      type="button"
                      className={previewMode === 'generated' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('generated')}
                      title="View standard generated layout"
                    >
                      <span>▦</span> Generated
                    </button>
                    <button
                      type="button"
                      className={previewMode === 'template' ? 'active' : ''}
                      onClick={() => onChangePreviewMode('template')}
                      title="View uploaded document template"
                    >
                      <span>▧</span> Template
                    </button>
                  </div>
                  <span className={`draft-badge status-${documentStatus}`}>
                    {documentStatus.toUpperCase()}
                  </span>
                </div>
                <div className="preview-actions">
                  {documentStatus === 'draft' && (
                    <>
                      <button className="save-button" disabled={!canSave} onClick={onSaveDraft}>
                        {isSaving
                          ? 'Saving…'
                          : currentId && !isDirty
                            ? 'Draft saved'
                            : 'Save draft'}
                      </button>
                      {currentId && (
                        <button
                          className="danger-button"
                          disabled={isSaving || isIssuing}
                          onClick={() => {
                            const draft = savedDocuments.find((entry) => entry.id === currentId)
                            if (draft) onDeleteDraft(draft)
                          }}
                        >
                          Delete draft
                        </button>
                      )}
                      <button
                        className="issue-button"
                        disabled={!canExport || isSaving || isIssuing}
                        onClick={onIssueInvoice}
                      >
                        {isIssuing
                          ? 'Issuing…'
                          : documentKind === 'proforma'
                            ? 'Issue proforma'
                            : 'Issue invoice'}
                      </button>
                    </>
                  )}
                  {documentStatus === 'issued' && (
                    <button
                      className="danger-button"
                      disabled={isIssuing}
                      onClick={() => {
                        setVoidReasonInput('')
                        setIsVoidDialogOpen(true)
                      }}
                    >
                      Void document
                    </button>
                  )}
                  {documentStatus !== 'draft' && (
                    <button
                      className={`export-button${pdfExportSuccessId === currentId ? ' export-button-success' : ''}`}
                      disabled={!currentId || isExportingPdf || isSaving || isIssuing}
                      onClick={() => {
                        const document = savedDocuments.find((entry) => entry.id === currentId)
                        if (document) onExportPdf(document)
                      }}
                    >
                      {isExportingPdf
                        ? 'Preparing PDF…'
                        : pdfExportSuccessId === currentId
                          ? 'PDF exported'
                          : documentStatus === 'void'
                            ? 'Export void copy'
                            : 'Export issued PDF'}{' '}
                      <span>↗</span>
                    </button>
                  )}
                </div>
              </div>

              <VoidDialog
                isOpen={isVoidDialogOpen}
                invoiceNumber={details.invoiceNumber}
                voidReasonInput={voidReasonInput}
                isIssuing={isIssuing}
                storageError={storageError}
                onClose={() => setIsVoidDialogOpen(false)}
                onChangeReason={setVoidReasonInput}
                onConfirm={onVoidIssuedInvoice}
              />

              {!canExport && (
                <p className="export-hint">
                  Enter your business name, customer name, and at least one complete item to save.
                </p>
              )}
              {documentStatus === 'draft' && (
                <p className="export-hint">
                  Review this draft in the live preview. Issue it to unlock PDF export.
                </p>
              )}
              {saveMessage && !isDirty && <p className="save-feedback">{saveMessage}</p>}
              {storageError && (
                <p className="storage-error" role="alert">
                  {storageError}
                </p>
              )}

              <InvoicePreview
                details={details}
                items={items}
                documentKind={documentKind}
                documentStatus={documentStatus}
                voidReason={voidReason}
                totals={totals}
                currencyFormat={currencyFormat}
                isPreviewExpanded={isPreviewExpanded}
                onSetExpanded={setIsPreviewExpanded}
                previewMode={previewMode}
                matchingTemplate={matchingTemplate}
                templateContent={templateContent}
                templateLoading={templateLoading}
                onNavigateTemplates={onNavigateTemplates}
                companyLogo={companyLogo}
                companyLogoScale={companyLogoScale}
              />

              <p className="preview-disclaimer">
                {previewMode === 'template'
                  ? 'Template preview mode. Next AI feature will map text directly into this document.'
                  : 'Draft preview. Confirm details and numbering before issuing. Totals are calculated locally.'}
              </p>
            </aside>
          </div>
        </section>
      </main>
    </div>
  )
}
