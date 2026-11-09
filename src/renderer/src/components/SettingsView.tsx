import { useState, useRef, type ChangeEvent, type DragEvent } from 'react'
import { DEFAULT_NUMBERING_LOCKS, DEFAULT_NUMBERING_SETTINGS, formatDocumentNumber, type BusinessSettings, type DocumentDefaults, type DocumentNumberingSettings, type NumberingLockState } from '../../../shared/invoice'
import { POPULAR_CURRENCIES, WORLD_CURRENCIES } from '../../../shared/currencies'
import type { LicenseStatus } from '../../../shared/license'

type Props = {
  settingsForm: BusinessSettings
  savedNumbering: DocumentNumberingSettings
  hasIssuedDocuments: boolean
  settingsError: string
  settingsMessage: string
  isSavingSettings: boolean
  settingsSaveSuccess: boolean
  documentDefaultsForm: DocumentDefaults
  licenseStatus: LicenseStatus | null
  licenseActionBusy: boolean
  licenseActionError: string
  onChangeSettingsForm: (updated: BusinessSettings) => void
  onChangeDocumentDefaultsForm: (updated: DocumentDefaults) => void
  onSave: () => void
  onRemoveLicense: () => void
}

export default function SettingsView({
  settingsForm,
  savedNumbering,
  hasIssuedDocuments,
  settingsError,
  settingsMessage,
  isSavingSettings,
  settingsSaveSuccess,
  documentDefaultsForm,
  licenseStatus,
  licenseActionBusy,
  licenseActionError,
  onChangeSettingsForm,
  onChangeDocumentDefaultsForm,
  onSave,
  onRemoveLicense,
}: Props) {
  const [logoError, setLogoError] = useState('')
  const [isDraggingLogo, setIsDraggingLogo] = useState(false)
  const [showFullLicense, setShowFullLicense] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const currentYear = new Date().getFullYear()
  const numbering: DocumentNumberingSettings = {
    ...DEFAULT_NUMBERING_SETTINGS,
    ...(settingsForm.numbering || {}),
  }
  const updateNumbering = (patch: Partial<DocumentNumberingSettings>) => {
    onChangeSettingsForm({
      ...settingsForm,
      numbering: {
        ...numbering,
        ...patch,
      },
    })
  }

  const locks: NumberingLockState = numbering.locks ?? DEFAULT_NUMBERING_LOCKS
  const [confirmNumberingChange, setConfirmNumberingChange] = useState<string | null>(null)

  const detectLockedFormatChanges = (): string[] => {
    const changed: string[] = []
    const warnIfChanged = (guard: boolean, isChanged: boolean, label: string) => {
      if (guard && isChanged) changed.push(label)
    }
    warnIfChanged(locks.standardInvoice || hasIssuedDocuments, numbering.standardInvoicePrefix !== savedNumbering.standardInvoicePrefix, 'Standard Invoice')
    warnIfChanged(locks.templatedInvoice || hasIssuedDocuments, numbering.templatedInvoicePrefix !== savedNumbering.templatedInvoicePrefix, 'Templated Invoice')
    warnIfChanged(locks.standardProforma || hasIssuedDocuments, numbering.standardProformaPrefix !== savedNumbering.standardProformaPrefix, 'Standard Proforma')
    warnIfChanged(locks.templatedProforma || hasIssuedDocuments, numbering.templatedProformaPrefix !== savedNumbering.templatedProformaPrefix, 'Templated Proforma')
    warnIfChanged(locks.standardLetterhead || hasIssuedDocuments, (numbering.standardLetterheadPrefix ?? 'LTR') !== (savedNumbering.standardLetterheadPrefix ?? 'LTR'), 'Standard Letterhead')
    warnIfChanged(locks.templatedLetterhead || hasIssuedDocuments, (numbering.templatedLetterheadPrefix ?? 'T-LTR') !== (savedNumbering.templatedLetterheadPrefix ?? 'T-LTR'), 'Templated Letterhead')
    warnIfChanged(
      locks.global || hasIssuedDocuments,
      numbering.separator !== savedNumbering.separator ||
        numbering.includeYear !== savedNumbering.includeYear ||
        numbering.paddingDigits !== savedNumbering.paddingDigits,
      'numbering format (separator, year, padding)',
    )
    return changed
  }

  const handleSave = () => {
    const changed = detectLockedFormatChanges()
    if (changed.length) {
      setConfirmNumberingChange(
        `You're about to change the numbering format for ${changed.join(', ')}. Documents you've already issued may no longer line up with the new format. Change anyway?`,
      )
    } else {
      onSave()
    }
  }

  const renderLockBadge = (locked: boolean) =>
    locked ? (
      <span style={{ marginLeft: 'auto', fontSize: '11px', fontWeight: 700, color: '#0f766e', whiteSpace: 'nowrap' }}>🔒 Locked</span>
    ) : (
      <span style={{ marginLeft: 'auto', fontSize: '11px', fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap' }}>Not set yet</span>
    )

  const nextNumberWarning = (next: number | undefined, saved: number | undefined) => {
    if (next != null && saved != null && next < saved) {
      return (
        <small style={{ display: 'block', marginTop: '4px', color: '#dc2626', fontWeight: 600 }}>
          Below your already-issued numbers — this would create a duplicate.
        </small>
      )
    }
    return null
  }

  const handleLogoFile = (file: File) => {
    setLogoError('')
    const valid = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
    if (!valid.includes(file.type)) {
      setLogoError('Supported formats: PNG, JPG, WebP, and SVG.')
      return
    }
    if (file.size > 5242880) {
      setLogoError('Logo image must be 5 MB or less.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      onChangeSettingsForm({
        ...settingsForm,
        companyLogo: dataUrl,
      })
    }
    reader.onerror = () => {
      setLogoError('Could not read the selected image.')
    }
    reader.readAsDataURL(file)
  }

  const handleLogoFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) handleLogoFile(file)
    event.target.value = ''
  }

  const handleLogoDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDraggingLogo(false)
    const file = event.dataTransfer.files?.[0]
    if (file) handleLogoFile(file)
  }

  const handleRemoveLogo = () => {
    setLogoError('')
    onChangeSettingsForm({
      ...settingsForm,
      companyLogo: '',
    })
  }
  return (
    <section className="page-content settings-page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">ORGANIZATION DEFAULTS</p>
          <h1>Business setup</h1>
          <p className="intro">
            Set your organization details once. New invoices and proforma invoices will start with
            these values.
          </p>
        </div>
      </div>

      {settingsError && (
        <p className="storage-error settings-feedback" role="alert">
          {settingsError}
        </p>
      )}
      {settingsMessage && (
        <p className="save-feedback settings-feedback" role="status">
          {settingsMessage}
        </p>
      )}

      {/* Section 01 — Organization details */}
      <section className="settings-card">
        <div className="form-section-heading">
          <span className="step-number">01</span>
          <div>
            <h2>Organization details</h2>
            <p>These appear as the issuer on newly created documents.</p>
          </div>
        </div>
        <label className="field full-field">
          Business name
          <input
            value={settingsForm.companyName}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyName: event.target.value })
            }
            placeholder="e.g. Point One Ltd."
            autoComplete="organization"
          />
        </label>
        <label className="field">
          Business email
          <input
            type="email"
            value={settingsForm.companyEmail}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyEmail: event.target.value })
            }
            placeholder="accounts@company.com"
            autoComplete="email"
          />
        </label>
        <label className="field">
          Business phone
          <input
            type="tel"
            value={settingsForm.companyPhone}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyPhone: event.target.value })
            }
            placeholder="+234 800 000 0000"
            autoComplete="tel"
          />
        </label>
        <label className="field full-field">
          Business address
          <input
            value={settingsForm.companyAddress}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyAddress: event.target.value })
            }
            placeholder="Street, city, country"
            autoComplete="street-address"
          />
        </label>
        <label className="field">
          Tax ID
          <input
            value={settingsForm.companyTaxId}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyTaxId: event.target.value })
            }
            placeholder="Business tax identification number"
          />
        </label>
        <label className="field">
          Business registration number
          <input
            value={settingsForm.companyRegistrationNumber}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, companyRegistrationNumber: event.target.value })
            }
            placeholder="CAC or local registration number"
          />
        </label>

        {/* Company Logo Upload & Scale */}
        <div className="company-logo-section full-field">
          <label className="field-label">Company logo</label>
          <div className="company-logo-card">
            <div
              className={`company-logo-preview-box${isDraggingLogo ? ' drag-active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingLogo(true)
              }}
              onDragLeave={() => setIsDraggingLogo(false)}
              onDrop={handleLogoDrop}
              onClick={() => fileInputRef.current?.click()}
              title="Click or drop an image to upload your logo"
            >
              {settingsForm.companyLogo ? (
                <div className="logo-preview-stage">
                  <img
                    src={settingsForm.companyLogo}
                    alt="Company logo preview"
                    style={{
                      maxHeight: `${Math.round(48 * ((settingsForm.companyLogoScale ?? 100) / 100))}px`,
                      maxWidth: '100%',
                      objectFit: 'contain',
                    }}
                  />
                </div>
              ) : (
                <div className="logo-placeholder-stage">
                  <div className="logo-placeholder-icon-wrap">
                    <svg
                      className="logo-placeholder-svg"
                      width="38"
                      height="38"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="2" y="3" width="20" height="15" rx="3" ry="3" strokeDasharray="3 2" />
                      <circle cx="7.5" cy="8" r="1.5" />
                      <path d="m21 14-5.2-4.2a1 1 0 0 0-1.3.1L5 18" />
                      <circle cx="17.5" cy="17.5" r="4.5" fill="#3b82f6" stroke="#ffffff" strokeWidth="1.5" />
                      <line x1="17.5" y1="15.5" x2="17.5" y2="19.5" stroke="#ffffff" strokeWidth="1.5" />
                      <line x1="15.5" y1="17.5" x2="19.5" y2="17.5" stroke="#ffffff" strokeWidth="1.5" />
                    </svg>
                  </div>
                  <span className="logo-placeholder-title">Add company logo</span>
                </div>
              )}
              <span className="logo-box-hover-hint">Click or drop image</span>
            </div>

            <div className="company-logo-details">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                style={{ display: 'none' }}
                onChange={handleLogoFileInput}
              />
              <div className="company-logo-btn-row">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {settingsForm.companyLogo ? 'Change logo' : 'Upload company logo'}
                </button>
                {settingsForm.companyLogo && (
                  <button
                    type="button"
                    className="text-button danger-text"
                    onClick={handleRemoveLogo}
                  >
                    Remove logo
                  </button>
                )}
              </div>
              <p className="company-logo-note">
                Upload PNG, JPG, WebP, or SVG (up to 5 MB). PNG with a transparent background works best.
              </p>

              {logoError && <p className="storage-error" role="alert">{logoError}</p>}

              {settingsForm.companyLogo && (
                <div className="logo-scale-row">
                  <label className="field font-size-field full-field">
                    Logo scale <strong>{settingsForm.companyLogoScale ?? 100}%</strong>
                    <input
                      type="range"
                      min="40"
                      max="200"
                      step="5"
                      value={settingsForm.companyLogoScale ?? 100}
                      onChange={(event) =>
                        onChangeSettingsForm({
                          ...settingsForm,
                          companyLogoScale: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 02 — Invoice defaults */}
      <section className="settings-card settings-pricing-card">
        <div className="form-section-heading">
          <span className="step-number">02</span>
          <div>
            <h2>Invoice defaults</h2>
            <p>Choose the starting currency and tax rate for new documents.</p>
          </div>
        </div>
        <label className="field">
          Default currency
          <select
            value={settingsForm.currency}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, currency: event.target.value })
            }
          >
            <optgroup label="Popular Currencies">
              {POPULAR_CURRENCIES.map((c) => (
                <option key={`pop-${c.code}`} value={c.code}>
                  {c.code} — {c.name} ({c.symbol})
                </option>
              ))}
            </optgroup>
            <optgroup label="All World Currencies (A–Z)">
              {WORLD_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name} ({c.symbol})
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      </section>

      {/* Section 03 — Document defaults */}
      <section className="settings-card document-defaults-card">
        <div className="form-section-heading">
          <span className="step-number">03</span>
          <div>
            <h2>Document defaults</h2>
            <p>Starting values for each new invoice or proforma. You can edit them before saving a document.</p>
          </div>
        </div>
        <label className="settings-checkbox full-field">
          <input
            type="checkbox"
            checked={documentDefaultsForm.useDueDate}
            onChange={(event) =>
              onChangeDocumentDefaultsForm({ ...documentDefaultsForm, useDueDate: event.target.checked })
            }
          />
          <span>
            <strong>Use a due date by default on new invoices</strong>
            <small>You can turn the due date on or off and change it for each invoice.</small>
          </span>
        </label>
        {documentDefaultsForm.useDueDate && (
          <label className="field">
            Default due date (days after issue date)
            <input
              type="number"
              min="0"
              max="365"
              step="1"
              value={documentDefaultsForm.dueDays}
              onChange={(event) =>
                onChangeDocumentDefaultsForm({ ...documentDefaultsForm, dueDays: Number(event.target.value) })
              }
            />
          </label>
        )}
        <label className="settings-checkbox full-field">
          <input
            type="checkbox"
            checked={documentDefaultsForm.useValidUntil}
            onChange={(event) =>
              onChangeDocumentDefaultsForm({ ...documentDefaultsForm, useValidUntil: event.target.checked })
            }
          />
          <span>
            <strong>Use a valid-until date by default on new proformas</strong>
            <small>You can turn the date on or off and change it for each proforma.</small>
          </span>
        </label>
        {documentDefaultsForm.useValidUntil && (
          <label className="field">
            Default validity (days after issue date)
            <input
              type="number"
              min="0"
              max="365"
              step="1"
              value={documentDefaultsForm.validUntilDays}
              onChange={(event) =>
                onChangeDocumentDefaultsForm({ ...documentDefaultsForm, validUntilDays: Number(event.target.value) })
              }
            />
          </label>
        )}
        <label className="settings-checkbox full-field">
          <input
            type="checkbox"
            checked={documentDefaultsForm.applyDefaultTax}
            onChange={(event) =>
              onChangeDocumentDefaultsForm({ ...documentDefaultsForm, applyDefaultTax: event.target.checked })
            }
          />
          <span>
            <strong>Apply the business default tax rate to new documents</strong>
            <small>Uses the rate configured in Business setup. Turn this off to start new documents at 0% tax.</small>
          </span>
        </label>
        {documentDefaultsForm.applyDefaultTax && (
          <>
          <label className="field">
            Default tax rate (%)
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={settingsForm.taxRate}
              onChange={(event) =>
                onChangeSettingsForm({ ...settingsForm, taxRate: event.target.value })
              }
            />
          </label>
          </>
        )}
        <label className="field">
          Tax name
          <input
            value={settingsForm.taxLabel}
            onChange={(event) =>
              onChangeSettingsForm({ ...settingsForm, taxLabel: event.target.value })
            }
            placeholder="VAT, GST, sales tax"
          />
        </label>
        <label className="field full-field">
          Default notes or payment terms
          <textarea
            maxLength={2000}
            value={documentDefaultsForm.defaultNotes}
            onChange={(event) =>
              onChangeDocumentDefaultsForm({ ...documentDefaultsForm, defaultNotes: event.target.value })
            }
            placeholder="e.g. Payment is due within 30 days."
          />
        </label>
      </section>

      {/* Section 04 — Document numbering & sequences */}
      <section className="settings-card">
        <div className="form-section-heading">
          <span className="step-number">04</span>
          <div>
            <h2>Document numbering & sequence</h2>
            <p>
              Match your existing invoice numbering. Customize prefixes, separators, year display, and starting sequence counters.
            </p>
          </div>
          {renderLockBadge(locks.global)}
        </div>

        {/* Global Formatting Rules */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', gridColumn: '1 / -1' }}>
          <label className="field">
            Separator
            <select
              value={numbering.separator}
              onChange={(e) => updateNumbering({ separator: e.target.value })}
            >
              <option value="-">- (Hyphen, e.g. INV-2026-0001)</option>
              <option value="/">/ (Slash, e.g. INV/2026/0001)</option>
              <option value=".">. (Dot, e.g. INV.2026.0001)</option>
              <option value="_">_ (Underscore, e.g. INV_2026_0001)</option>
              <option value="">None (e.g. INV20260001)</option>
            </select>
          </label>

          <label className="field">
            Number padding (digits)
            <select
              value={numbering.paddingDigits}
              onChange={(e) => updateNumbering({ paddingDigits: Number(e.target.value) })}
            >
              <option value={4}>4 digits (e.g. 0001)</option>
              <option value={3}>3 digits (e.g. 001)</option>
              <option value={5}>5 digits (e.g. 00001)</option>
              <option value={0}>No padding (e.g. 1, 42, 843)</option>
            </select>
          </label>
        </div>

        <label className="settings-checkbox full-field" style={{ marginTop: '8px' }}>
          <input
            type="checkbox"
            checked={numbering.includeYear}
            onChange={(e) => updateNumbering({ includeYear: e.target.checked })}
          />
          <span>
            <strong>Include Year ({currentYear}) in document numbers</strong>
            <small>When enabled, includes the 4-digit year. Turn off if your business uses continuous numbers without years.</small>
          </span>
        </label>

        {/* 4 Cards for Sequences */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px', gridColumn: '1 / -1', marginTop: '12px' }}>
          {/* Standard Invoices */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Standard Invoices</span>
              {renderLockBadge(locks.standardInvoice)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.standardInvoicePrefix}
                onChange={(e) => updateNumbering({ standardInvoicePrefix: e.target.value })}
                placeholder="e.g. INV or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.standardInvoiceNext ?? 1}
                onChange={(e) => updateNumbering({ standardInvoiceNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.standardInvoiceNext, savedNumbering.standardInvoiceNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next issued preview: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.standardInvoicePrefix, currentYear, numbering.standardInvoiceNext ?? 1, numbering)}</strong>
            </div>
          </div>

          {/* Templated Invoices */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Templated Invoices</span>
              {renderLockBadge(locks.templatedInvoice)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.templatedInvoicePrefix}
                onChange={(e) => updateNumbering({ templatedInvoicePrefix: e.target.value })}
                placeholder="e.g. T-INV or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.templatedInvoiceNext ?? 1}
                onChange={(e) => updateNumbering({ templatedInvoiceNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.templatedInvoiceNext, savedNumbering.templatedInvoiceNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next issued preview: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.templatedInvoicePrefix, currentYear, numbering.templatedInvoiceNext ?? 1, numbering)}</strong>
            </div>
          </div>

          {/* Standard Proforma */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Standard Proforma</span>
              {renderLockBadge(locks.standardProforma)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.standardProformaPrefix}
                onChange={(e) => updateNumbering({ standardProformaPrefix: e.target.value })}
                placeholder="e.g. PF or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.standardProformaNext ?? 1}
                onChange={(e) => updateNumbering({ standardProformaNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.standardProformaNext, savedNumbering.standardProformaNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next issued preview: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.standardProformaPrefix, currentYear, numbering.standardProformaNext ?? 1, numbering)}</strong>
            </div>
          </div>

          {/* Templated Proforma */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Templated Proforma</span>
              {renderLockBadge(locks.templatedProforma)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.templatedProformaPrefix}
                onChange={(e) => updateNumbering({ templatedProformaPrefix: e.target.value })}
                placeholder="e.g. T-PF or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.templatedProformaNext ?? 1}
                onChange={(e) => updateNumbering({ templatedProformaNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.templatedProformaNext, savedNumbering.templatedProformaNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next issued preview: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.templatedProformaPrefix, currentYear, numbering.templatedProformaNext ?? 1, numbering)}</strong>
            </div>
          </div>

          {/* Standard Letterhead */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Standard Letterhead</span>
              {renderLockBadge(locks.standardLetterhead)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.standardLetterheadPrefix ?? 'LTR'}
                onChange={(e) => updateNumbering({ standardLetterheadPrefix: e.target.value })}
                placeholder="e.g. LTR or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.standardLetterheadNext ?? 1}
                onChange={(e) => updateNumbering({ standardLetterheadNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.standardLetterheadNext, savedNumbering.standardLetterheadNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next internal reference: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.standardLetterheadPrefix ?? 'LTR', currentYear, numbering.standardLetterheadNext ?? 1, numbering)}</strong>
              <div style={{ marginTop: '4px' }}>Internal only — never printed on the letterhead.</div>
            </div>
          </div>

          {/* Templated Letterhead */}
          <div style={{ border: '1px solid var(--brand-text, #cbd5e1)', borderRadius: '6px', padding: '14px', background: '#fff' }}>
            <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--brand-ink)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Templated Letterhead</span>
              {renderLockBadge(locks.templatedLetterhead)}
            </div>
            <label className="field" style={{ marginBottom: '8px' }}>
              Prefix (optional)
              <input
                value={numbering.templatedLetterheadPrefix ?? 'T-LTR'}
                onChange={(e) => updateNumbering({ templatedLetterheadPrefix: e.target.value })}
                placeholder="e.g. T-LTR or blank"
              />
            </label>
            <label className="field" style={{ marginBottom: '8px' }}>
              Next sequence number
              <input
                type="number"
                min="1"
                value={numbering.templatedLetterheadNext ?? 1}
                onChange={(e) => updateNumbering({ templatedLetterheadNext: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              />
              {nextNumberWarning(numbering.templatedLetterheadNext, savedNumbering.templatedLetterheadNext)}
            </label>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              Next internal reference: <strong style={{ color: 'var(--brand-ink)' }}>{formatDocumentNumber(numbering.templatedLetterheadPrefix ?? 'T-LTR', currentYear, numbering.templatedLetterheadNext ?? 1, numbering)}</strong>
              <div style={{ marginTop: '4px' }}>Internal only — never printed on the letterhead.</div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 05 — License */}
      <section className="settings-card">
        <div className="form-section-heading">
          <span className="step-number">05</span>
          <div>
            <h2>License</h2>
            <p>Activation status for this installation.</p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', gridColumn: '1 / -1' }}>
          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Status</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: licenseStatus?.valid ? '#0f766e' : '#b91c1c', marginTop: '2px' }}>
              {licenseStatus?.valid ? 'Active' : 'Not activated'}
            </div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Source</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-ink)', marginTop: '2px' }}>
              {licenseStatus ? { offline: 'Offline license', lemonsqueezy: 'Lemon Squeezy key', store: 'Microsoft Store', none: 'None' }[licenseStatus.source] : '—'}
            </div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Licensed to</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-ink)', marginTop: '2px' }}>{licenseStatus?.customerName || '—'}</div>
            {licenseStatus?.customerEmail && <div style={{ fontSize: '12px', color: '#64748b' }}>{licenseStatus.customerEmail}</div>}
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>License ID</div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--brand-ink)', marginTop: '2px', wordBreak: 'break-all', fontFamily: 'monospace' }}>
              {licenseStatus?.licenseId || '—'}
            </div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Expires</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-ink)', marginTop: '2px' }}>
              {licenseStatus?.expiresAt ? new Date(licenseStatus.expiresAt).toLocaleDateString() : 'Perpetual'}
            </div>
          </div>
        </div>

        <div style={{ gridColumn: '1 / -1', fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
          Machine ID: <code style={{ wordBreak: 'break-all' }}>{licenseStatus?.fingerprint || '—'}</code>
        </div>

        {licenseStatus?.channel !== 'store' && (
          <div style={{ gridColumn: '1 / -1', marginTop: '8px' }}>
            {licenseActionError && <p className="storage-error" role="alert">{licenseActionError}</p>}
            <button
              type="button"
              className="text-button danger-text"
              onClick={onRemoveLicense}
              disabled={licenseActionBusy}
            >
              {licenseActionBusy ? 'Removing…' : 'Remove license'}
            </button>
          </div>
        )}
        {licenseStatus?.channel === 'store' && (
          <div style={{ gridColumn: '1 / -1', fontSize: '12px', color: '#64748b' }}>
            This license is managed by the Microsoft Store.
          </div>
        )}
      </section>

      {/* Section 06 — Software license & legal notices */}
      <section className="settings-card">
        <div className="form-section-heading">
          <span className="step-number">06</span>
          <div>
            <h2>Software license & ownership</h2>
            <p>Proprietary software license agreement and publisher information.</p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', gridColumn: '1 / -1' }}>
          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Application</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-ink)', marginTop: '2px' }}>Business Logic <span style={{ fontSize: '12px', fontWeight: 400, color: '#64748b' }}>(v0.1.0)</span></div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Publisher & Owner</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-ink)', marginTop: '2px' }}>Point One</div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Official Website</div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand-ink)', marginTop: '2px' }}>www.pointonehub.com</div>
          </div>

          <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700, letterSpacing: '0.05em' }}>Inquiries & Support</div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand-ink)', marginTop: '2px' }}>inquiries@pointonehub.com</div>
          </div>
        </div>

        <div style={{ gridColumn: '1 / -1', marginTop: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand-ink)' }}>End User License Agreement (EULA)</span>
            <button
              type="button"
              className="ghost-button"
              style={{ fontSize: '12px', padding: '4px 8px' }}
              onClick={() => setShowFullLicense(!showFullLicense)}
            >
              {showFullLicense ? 'Hide agreement terms ▲' : 'View full agreement terms ▼'}
            </button>
          </div>

          {showFullLicense && (
            <div style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              padding: '14px',
              maxHeight: '260px',
              overflowY: 'auto',
              fontSize: '11px',
              lineHeight: '1.6',
              fontFamily: 'monospace',
              color: '#334155',
              whiteSpace: 'pre-wrap',
            }}>
              {`BUSINESS LOGIC — END USER LICENSE AGREEMENT (EULA)
Copyright © 2026 Point One. All rights reserved.

IMPORTANT: PLEASE READ THIS PROPRIETARY SOFTWARE LICENSE AGREEMENT CAREFULLY BEFORE INSTALLING OR USING "BUSINESS LOGIC" ("THE SOFTWARE").

BY INSTALLING, COPYING, OR USING THE SOFTWARE, YOU AGREE TO BE BOUND BY THE TERMS OF THIS AGREEMENT.

1. PROPRIETARY RIGHTS & OWNERSHIP
Business Logic is proprietary software developed and owned exclusively by Point One. All copyright, trade secrets, intellectual property, source code, visual designs, and detection algorithms are and remain the exclusive property of Point One. This software is licensed, not sold.

2. GRANT OF LICENSE
Subject to the terms of this Agreement, Point One grants you a non-exclusive, non-transferable, revocable license to install and use the Software solely for your internal business billing, invoicing, and record-keeping operations.

3. RESTRICTIONS
You may not:
a. Copy, distribute, rent, lease, sub-license, loan, or resell the Software to any third party.
b. Reverse engineer, decompile, disassemble, or attempt to extract the source code or algorithms of the Software.
c. Remove, alter, or obscure any proprietary notices, labels, or trademarks of Point One.
d. Use the Software to build a competing invoice or template parsing application.

4. CUSTOMER DATA PRIVACY & OWNERSHIP
Point One respects your privacy. All invoices, customer records, pricing, and databases created with the Software are stored 100% locally on your computer and belong entirely to you. Point One does not access, transmit, or monetize your customer data.

5. DISCLAIMER OF WARRANTIES
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NONINFRINGEMENT.

6. LIMITATION OF LIABILITY
TO THE MAXIMUM EXTENT PERMITTED BY LAW, IN NO EVENT SHALL POINT ONE BE LIABLE FOR ANY SPECIAL, INCIDENTAL, INDIRECT, OR CONSEQUENTIAL DAMAGES WHATSOEVER (INCLUDING DAMAGES FOR LOSS OF BUSINESS PROFITS, BUSINESS INTERRUPTION, OR LOSS OF BUSINESS INFORMATION) ARISING OUT OF THE USE OF OR INABILITY TO USE THE SOFTWARE.

7. GOVERNING LAW & INQUIRIES
This Agreement is governed by the laws of your business jurisdiction.

Point One — Proprietary & Confidential
Website: www.pointonehub.com
Inquiries & Support: inquiries@pointonehub.com`}
            </div>
          )}
        </div>
      </section>

      <div className="settings-actions">
        <span>Organization and document defaults are saved locally on this device.</span>
        <button
          className={`issue-button${settingsSaveSuccess ? ' export-button-success' : ''}`}
          onClick={handleSave}
          disabled={isSavingSettings}
        >
          {isSavingSettings ? 'Saving…' : settingsSaveSuccess ? 'Saved' : 'Save'}
        </button>
      </div>

      {confirmNumberingChange && (
        <div
          className="void-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setConfirmNumberingChange(null)
          }}
        >
          <section className="void-dialog" role="dialog" aria-modal={true} aria-labelledby="numbering-change-title">
            <span className="void-dialog-eyebrow">NUMBERING LOCK</span>
            <h2 id="numbering-change-title">Change locked numbering?</h2>
            <p>{confirmNumberingChange}</p>
            <div className="void-dialog-actions">
              <button type="button" className="save-button" onClick={() => setConfirmNumberingChange(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => {
                  setConfirmNumberingChange(null)
                  onSave()
                }}
              >
                Change anyway
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
