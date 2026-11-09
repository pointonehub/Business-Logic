import { useEffect, useMemo, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import { appearanceThemes, DEFAULT_NUMBERING_SETTINGS, isMeaningfulPartyName, resolveTemplateIssueIdentity, templateHasDescriptionColumn } from '../../shared/invoice'
import { calculateInvoiceTotals, getAmountValidationError } from '../../shared/money'
import type {
  AppearanceSettings,
  BusinessSettings,
  DocumentDefaults,
  DocumentKind,
  DocumentStatus,
  DocumentTemplate,
  DocumentTemplateContent,
  InvoiceDetails,
  InvoiceDraftInput,
  LineItem,
  OsLockCredentialAssertion,
  SavedInvoice,
  SecuritySettings,
  TemplateLayoutPlan,
  TemplateKind,
  TemplateOcrResult,
} from '../../shared/invoice'
import type { LicenseStatus } from '../../shared/license'
import {
  createLineItem,
  decodeBase64Url,
  documentTypes,
  encodeBase64Url,
  localDate,
  makeInitialDetails,
  serializeAssertion,
} from './utils'
import OsLockScreen from './components/OsLockScreen'
import ActivationScreen from './components/ActivationScreen'
import Sidebar, { type ActiveView } from './components/Sidebar'
import InvoiceEditor from './components/InvoiceEditor'
import HistoryView from './components/HistoryView'
import HistoryPreviewDialog from './components/HistoryPreviewDialog'
import SearchView from './components/SearchView'
import SettingsView from './components/SettingsView'
import AppearanceView from './components/AppearanceView'
import InvoicesView from './components/InvoicesView'
import LetterheadView from './components/LetterheadView'
import TemplatesView from './components/TemplatesView'
import BackupDialog from './components/BackupDialog'

const defaultAppearanceSettings: AppearanceSettings = {
  themeId: 'point-one-classic',
  fontFamily: 'Segoe UI',
  fontSize: 17,
}
const initialDocumentDefaults: DocumentDefaults = {
  useDueDate: true,
  dueDays: 30,
  useValidUntil: true,
  validUntilDays: 30,
  defaultNotes: '',
  applyDefaultTax: true,
}
const emptyBusinessSettings: BusinessSettings = {
  companyName: '',
  companyEmail: '',
  companyPhone: '',
  companyAddress: '',
  companyTaxId: '',
  companyRegistrationNumber: '',
  currency: 'NGN',
  taxRate: '0',
  taxLabel: 'VAT',
  companyLogo: '',
  companyLogoScale: 100,
  numbering: DEFAULT_NUMBERING_SETTINGS,
}

export default function App() {
  const [osLockState, setOsLockState] = useState<(SecuritySettings & { unlocked: boolean }) | null>(null)
  const [osLockBusy, setOsLockBusy] = useState(false)
  const [osLockError, setOsLockError] = useState('')
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null)
  const [licenseLoadError, setLicenseLoadError] = useState('')
  const [licenseActionBusy, setLicenseActionBusy] = useState(false)
  const [licenseActionError, setLicenseActionError] = useState('')
  const [activeView, setActiveView] = useState<ActiveView>('invoices')
  const [historyCategory, setHistoryCategory] = useState<'drafts' | 'invoices' | 'proforma' | 'letterhead' | null>(null)
  const [historyDraftKind, setHistoryDraftKind] = useState<'commercial' | 'proforma' | 'other' | null>(null)
  const [historyPreview, setHistoryPreview] = useState<SavedInvoice | null>(null)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [pdfExportSuccessId, setPdfExportSuccessId] = useState<string | null>(null)
  const [historyActionError, setHistoryActionError] = useState('')
  const [documentKind, setDocumentKind] = useState<DocumentKind | null>(null)
  const [standardDetails, setStandardDetails] = useState<InvoiceDetails | null>(null)
  const [templateDetails, setTemplateDetails] = useState<InvoiceDetails | null>(null)
  const [standardItems, setStandardItems] = useState<LineItem[]>([])
  const [templateItems, setTemplateItems] = useState<LineItem[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [templateLayoutPlanSnapshot, setTemplateLayoutPlanSnapshot] = useState<TemplateLayoutPlan | null | undefined>(undefined)
  const [documentStatus, setDocumentStatus] = useState<DocumentStatus>('draft')
  const [voidReason, setVoidReason] = useState<string | null>(null)
  const [savedDocuments, setSavedDocuments] = useState<SavedInvoice[]>([])
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings>(emptyBusinessSettings)
  const [settingsForm, setSettingsForm] = useState<BusinessSettings>(emptyBusinessSettings)
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [settingsSaveSuccess, setSettingsSaveSuccess] = useState(false)
  const [settingsMessage, setSettingsMessage] = useState('')
  const [settingsError, setSettingsError] = useState('')
  const [appearanceSettings, setAppearanceSettings] = useState<AppearanceSettings>(defaultAppearanceSettings)
  const [appearanceForm, setAppearanceForm] = useState<AppearanceSettings>(defaultAppearanceSettings)
  const [isSavingAppearance, setIsSavingAppearance] = useState(false)
  const [appearanceSaved, setAppearanceSaved] = useState(false)
  const [appearanceError, setAppearanceError] = useState('')
  const [documentDefaults, setDocumentDefaults] = useState<DocumentDefaults>(initialDocumentDefaults)
  const [documentDefaultsForm, setDocumentDefaultsForm] = useState<DocumentDefaults>(initialDocumentDefaults)
  const [dataMessage, setDataMessage] = useState('')
  const [dataError, setDataError] = useState('')
  const [dataBusy, setDataBusy] = useState(false)
  const [deletePdfsOnReset, setDeletePdfsOnReset] = useState(false)
  const [backupDialogMode, setBackupDialogMode] = useState<'create' | 'restore' | null>(null)
  const [backupPassphrase, setBackupPassphrase] = useState('')
  const [backupPassphraseConfirmation, setBackupPassphraseConfirmation] = useState('')
  const [selectedBackup, setSelectedBackup] = useState<{ path: string; fileName: string; encrypted: boolean } | null>(null)
  const [dataSuccess, setDataSuccess] = useState<'backup' | 'restore' | 'reset' | null>(null)
  const [isDirty, setIsDirty] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isIssuing, setIsIssuing] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [storageError, setStorageError] = useState('')
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false)
  const [isVoidDialogOpen, setIsVoidDialogOpen] = useState(false)
  const [voidReasonInput, setVoidReasonInput] = useState('')

  // Template State
  const [templates, setTemplates] = useState<DocumentTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [activeTemplateVersionId, setActiveTemplateVersionId] = useState<string | null>(null)
  const [isTemplatesLoading, setIsTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState('')
  const [previewMode, setPreviewMode] = useState<'generated' | 'template'>('generated')
  const details = previewMode === 'template' ? templateDetails : standardDetails
  const setDetails: Dispatch<SetStateAction<InvoiceDetails | null>> = (nextDetails) => {
    if (previewMode === 'template') setTemplateDetails(nextDetails)
    else setStandardDetails(nextDetails)
  }
  const items = previewMode === 'template' ? templateItems : standardItems
  const setItems: Dispatch<SetStateAction<LineItem[]>> = (nextItems) => {
    if (previewMode === 'template') setTemplateItems(nextItems)
    else setStandardItems(nextItems)
  }
  const [templateContents, setTemplateContents] = useState<Record<string, DocumentTemplateContent>>({})
  const [templateLoading, setTemplateLoading] = useState(false)
  const templateCacheKey = (id: string, versionId?: string | null) => versionId ? `version:${versionId}` : `template:${id}`

  useEffect(() => {
    let cancelled = false
    window.pointOne
      .getOsLockState()
      .then((state) => {
        if (!cancelled) setOsLockState(state)
      })
      .catch((error) => {
        if (!cancelled) setOsLockError(error instanceof Error ? error.message : 'Could not check app security.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    window.pointOne
      .getLicenseStatus()
      .then((status) => {
        if (!cancelled) setLicenseStatus(status)
      })
      .catch((error) => {
        if (!cancelled) setLicenseLoadError(error instanceof Error ? error.message : 'Could not check the license.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return window.pointOne.onSecurityLocked(() => {
      setHistoryPreview(null)
      setDocumentKind(null)
      setOsLockState((current) => (current ? { ...current, unlocked: false } : current))
    })
  }, [])

  useEffect(() => {
    if (!isPreviewExpanded) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsPreviewExpanded(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isPreviewExpanded])

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !documentKind) {
        e.preventDefault()
        void navigateWithSettingsGuard(() => setActiveView('search'))
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [documentKind])

  useEffect(() => {
    if (!historyPreview) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryPreview(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [historyPreview])

  useEffect(() => {
    if (!settingsSaveSuccess) return
    const timeout = window.setTimeout(() => setSettingsSaveSuccess(false), 2000)
    return () => window.clearTimeout(timeout)
  }, [settingsSaveSuccess])

  useEffect(() => {
    if (!appearanceSaved) return
    const timeout = window.setTimeout(() => setAppearanceSaved(false), 2000)
    return () => window.clearTimeout(timeout)
  }, [appearanceSaved])

  useEffect(() => {
    if (!dataMessage) return
    const timeout = window.setTimeout(() => setDataMessage(''), 5000)
    return () => window.clearTimeout(timeout)
  }, [dataMessage])

  useEffect(() => {
    const root = document.documentElement
    const theme = appearanceThemes.find((entry) => entry.id === appearanceForm.themeId) ?? appearanceThemes[0]
    root.style.setProperty('--brand-ink', theme.colors.brandInk)
    root.style.setProperty('--brand-text', theme.colors.brandText)
    root.style.setProperty('--brand-surface', theme.colors.brandSurface)
    root.style.setProperty('--brand-muted-surface', theme.colors.brandMutedSurface)
    root.style.setProperty('--brand-accent', theme.colors.brandAccent)
    root.style.setProperty('--brand-accent-foreground', theme.accentForeground)
    root.style.setProperty('--app-font-family', `"${appearanceForm.fontFamily}", sans-serif`)
    root.style.setProperty('--app-font-size', `${appearanceForm.fontSize}px`)
    root.style.setProperty('--app-font-scale', String(appearanceForm.fontSize / 17))
  }, [appearanceForm])

  useEffect(() => {
    if (!osLockState?.unlocked || !licenseStatus?.valid) return
    let cancelled = false
    window.pointOne
      .getAppearanceSettings()
      .then((settings) => {
        if (!cancelled) {
          setAppearanceSettings(settings)
          setAppearanceForm(settings)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setAppearanceError(error instanceof Error ? error.message : 'Could not load appearance settings.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [osLockState?.unlocked, licenseStatus?.valid])

  useEffect(() => {
    if (!osLockState?.unlocked || !licenseStatus?.valid) return
    let cancelled = false
    window.pointOne
      .getDocumentDefaults()
      .then((settings) => {
        if (!cancelled) {
          setDocumentDefaults(settings)
          setDocumentDefaultsForm(settings)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setAppearanceError(error instanceof Error ? error.message : 'Could not load document defaults.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [osLockState?.unlocked, licenseStatus?.valid])

  useEffect(() => {
    if (!pdfExportSuccessId) return
    const timeout = window.setTimeout(() => setPdfExportSuccessId(null), 2000)
    return () => window.clearTimeout(timeout)
  }, [pdfExportSuccessId])

  useEffect(() => {
    if (!osLockState?.unlocked || !licenseStatus?.valid) return
    let cancelled = false
    window.pointOne
      .listInvoices()
      .then((documents) => {
        if (!cancelled) setSavedDocuments(documents)
      })
      .catch(() => {
        if (!cancelled) setStorageError('Could not read the local invoice store.')
      })
    return () => {
      cancelled = true
    }
  }, [osLockState?.unlocked, licenseStatus?.valid])

  useEffect(() => {
    if (!osLockState?.unlocked || !licenseStatus?.valid) return
    let cancelled = false
    window.pointOne
      .getBusinessSettings()
      .then((settings) => {
        if (!cancelled) {
          setBusinessSettings(settings)
          setSettingsForm(settings)
          if (!settings.companyName.trim()) setActiveView('settings')
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setSettingsError(error instanceof Error ? error.message : 'Could not load business setup.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [osLockState?.unlocked, licenseStatus?.valid])

  // Load templates on unlocked
  useEffect(() => {
    if (!osLockState?.unlocked || !licenseStatus?.valid) return
    let cancelled = false
    setIsTemplatesLoading(true)
    setTemplatesError('')
    window.pointOne
      .listTemplates()
      .then((list) => {
        if (!cancelled) setTemplates(list)
      })
      .catch((err) => {
        if (!cancelled) setTemplatesError(err instanceof Error ? err.message : 'Could not load templates.')
      })
      .finally(() => {
        if (!cancelled) setIsTemplatesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [osLockState?.unlocked, licenseStatus?.valid])

  useEffect(() => {
    if (!dataSuccess) return
    const timeout = window.setTimeout(() => setDataSuccess(null), 2000)
    return () => window.clearTimeout(timeout)
  }, [dataSuccess])

  const totals = useMemo(() => {
    return calculateInvoiceTotals(items, details?.taxRate || '0', details?.currency || 'USD', details ?? undefined)
  }, [
    details?.currency,
    details?.taxRate,
    items,
    details?.discountType,
    details?.discountValue,
    details?.shippingAmount,
    details?.amountPaid,
  ])

  const amountValidationError = useMemo(() => {
    if (!details || !items.some((item) => item.unitPrice.trim() || item.quantity.trim() !== '1')) return null
    return getAmountValidationError(items, details.taxRate, details.currency, details)
  }, [details, items])

  const currencyFormat = useMemo(() => {
    const showSymbol = details?.showCurrencySymbol !== false
    const currency = (details?.currency || 'USD').toUpperCase().trim()
    try {
      if (!showSymbol) {
        return new Intl.NumberFormat(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      }
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
      })
    } catch {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD',
      })
    }
  }, [details?.currency, details?.showCurrencySymbol])

  const openDocument = (
    kind: DocumentKind,
    preferredMode?: 'template' | 'generated',
    templateId?: string,
  ) => {
    setActiveView(kind === 'other' ? 'letterhead' : 'invoices')
    setDocumentKind(kind)
    if (templateId) {
      setSelectedTemplateId(templateId)
    } else {
      setSelectedTemplateId(null)
    }
    const initial = makeInitialDetails(businessSettings, documentDefaults, kind)
    setStandardDetails({ ...initial })
    setTemplateDetails({ ...initial })
    setStandardItems(kind === 'other' ? [] : [createLineItem()])
    setTemplateItems(kind === 'other' ? [] : [createLineItem()])
    setCurrentId(null)
    setActiveTemplateVersionId(null)
    setTemplateLayoutPlanSnapshot(undefined)
    setDocumentStatus('draft')
    setVoidReason(null)
    setIsDirty(true)
    setSaveMessage('')
    setStorageError('')
    if (preferredMode) {
      setPreviewMode(preferredMode)
    } else if (templates.some((t) => t.kind === kind)) {
      setPreviewMode('template')
    } else {
      setPreviewMode('generated')
    }
  }

  const updateDetails = (
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = event.target
    setDetails((current) => (current ? { ...current, [name]: value } : current))
    setIsDirty(true)
  }

  const updateItem = (id: string, field: keyof Omit<LineItem, 'id'>, value: string) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    )
    setIsDirty(true)
  }

  const selectedType = documentTypes.find((type) => type.kind === documentKind)

  // Matching template for the current documentKind
  const matchingTemplate = useMemo(() => {
    if (!documentKind || templates.length === 0) return null
    if (selectedTemplateId) {
      const found = templates.find((t) => t.id === selectedTemplateId)
      if (found) return found
    }
    return templates.find((t) => t.kind === documentKind) || null
  }, [documentKind, templates, selectedTemplateId])

  const documentMatchingTemplate = useMemo(() => {
    if (previewMode !== 'template') return matchingTemplate
    const versionContent = activeTemplateVersionId ? templateContents[templateCacheKey('', activeTemplateVersionId)] : null
    const sourceTemplate = versionContent || matchingTemplate
    if (!sourceTemplate || !currentId || templateLayoutPlanSnapshot === undefined) return sourceTemplate
    return { ...sourceTemplate, layoutPlan: templateLayoutPlanSnapshot }
  }, [activeTemplateVersionId, currentId, matchingTemplate, previewMode, templateContents, templateLayoutPlanSnapshot])

  const getTemplateContent = async (id: string, versionId?: string | null): Promise<DocumentTemplateContent | null> => {
    const cacheKey = templateCacheKey(id, versionId)
    if (templateContents[cacheKey]) return templateContents[cacheKey]
    setTemplateLoading(true)
    try {
      const content = versionId
        ? await window.pointOne.getTemplateVersionContent(versionId)
        : await window.pointOne.getTemplateContent(id)
      if (content) {
        setTemplateContents((prev) => ({ ...prev, [cacheKey]: content }))
      }
      return content
    } finally {
      setTemplateLoading(false)
    }
  }

  // Preload matching template content if user opens editor
  useEffect(() => {
    if (previewMode === 'template' && activeTemplateVersionId) {
      const key = templateCacheKey('', activeTemplateVersionId)
      if (!templateContents[key]) void getTemplateContent(selectedTemplateId || matchingTemplate?.id || '', activeTemplateVersionId)
    } else if (matchingTemplate && !templateContents[templateCacheKey(matchingTemplate.id)]) {
      void getTemplateContent(matchingTemplate.id)
    }
  }, [activeTemplateVersionId, matchingTemplate?.id, previewMode, selectedTemplateId])

  const historyTemplate = useMemo(() => {
    if (!historyPreview?.templateId) return null
    const versionContent = historyPreview.templateVersionId
      ? templateContents[templateCacheKey(historyPreview.templateId, historyPreview.templateVersionId)]
      : null
    const template = versionContent || templates.find((t) => t.id === historyPreview.templateId) || {
      id: historyPreview.templateId,
      kind: historyPreview.kind,
      name: 'Saved template',
      fileName: '',
      mimeType: 'image/png' as const,
      sizeBytes: 0,
      updatedAt: historyPreview.updatedAt,
      isPreset: false,
      layoutPlan: null,
    }
    if (historyPreview.templateLayoutPlanSnapshot === undefined) return template
    return { ...template, layoutPlan: historyPreview.templateLayoutPlanSnapshot }
  }, [historyPreview, templateContents, templates])

  useEffect(() => {
    if (!historyPreview?.templateId) return
    const versionId = historyPreview.templateVersionId
    const key = templateCacheKey(historyPreview.templateId, versionId)
    if (!templateContents[key]) {
      void getTemplateContent(historyPreview.templateId, versionId)
    }
  }, [historyPreview?.templateId, historyPreview?.templateVersionId])

  const handleUploadTemplate = async (input: {
    kind: TemplateKind
    name: string
    fileName: string
    mimeType: string
    dataUrl: string
  }): Promise<DocumentTemplate> => {
    const saved = await window.pointOne.saveTemplate(input)
    setTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)])
    setTemplateContents((prev) => ({ ...prev, [templateCacheKey(saved.id)]: { ...saved, dataUrl: saved.dataUrl || input.dataUrl } }))
    return saved
  }

  const handleRunOcr = async (id: string): Promise<TemplateOcrResult> => {
    const ocrResult = await window.pointOne.runTemplateOcr(id)
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ocrData: ocrResult } : t)),
    )
    setTemplateContents((prev) =>
      prev[templateCacheKey(id)] ? { ...prev, [templateCacheKey(id)]: { ...prev[templateCacheKey(id)], ocrData: ocrResult } } : prev,
    )
    return ocrResult
  }

  const handleSaveLayout = async (id: string, layoutPlan: any) => {
    await window.pointOne.saveTemplateLayout(id, layoutPlan)
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, layoutPlan } : t)),
    )
    setTemplateContents((prev) =>
      prev[templateCacheKey(id)] ? { ...prev, [templateCacheKey(id)]: { ...prev[templateCacheKey(id)], layoutPlan } } : prev,
    )
  }

  const handleDeleteTemplate = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to delete the template "${name}"?`)) return
    await window.pointOne.deleteTemplate(id)
    setTemplates((prev) => prev.filter((t) => t.id !== id))
    setTemplateContents((prev) => {
      const next = { ...prev }
      delete next[templateCacheKey(id)]
      return next
    })
  }

  const historyGroups = [
    {
      key: 'drafts' as const,
      title: 'Drafts',
      description: 'Unissued documents. Continue editing or remove a draft.',
      documents: savedDocuments.filter((document) => document.status === 'draft'),
    },
    {
      key: 'invoices' as const,
      title: 'Invoices',
      description: 'Invoices that have been issued or voided.',
      documents: savedDocuments.filter(
        (document) => document.kind === 'commercial' && document.status !== 'draft',
      ),
    },
    {
      key: 'proforma' as const,
      title: 'Proforma invoices',
      description: 'Proforma invoices that have been issued or voided.',
      documents: savedDocuments.filter(
        (document) => document.kind === 'proforma' && document.status !== 'draft',
      ),
    },
    {
      key: 'letterhead' as const,
      title: 'Letterheads',
      description: 'Letterhead documents that have been issued or voided.',
      documents: savedDocuments.filter(
        (document) => document.kind === 'other' && document.status !== 'draft',
      ),
    },
  ]

  const selectedHistoryGroup = historyGroups.find((group) => group.key === historyCategory)

  const draftHistoryGroups =
    selectedHistoryGroup?.key === 'drafts'
      ? [
          {
            key: 'commercial' as const,
            title: 'Invoice drafts',
            description: 'Saved invoice drafts that have not been issued.',
            documents: selectedHistoryGroup.documents.filter(
              (document) => document.kind === 'commercial',
            ),
          },
          {
            key: 'proforma' as const,
            title: 'Proforma invoice drafts',
            description: 'Saved proforma drafts that have not been issued.',
            documents: selectedHistoryGroup.documents.filter(
              (document) => document.kind === 'proforma',
            ),
          },
          {
            key: 'other' as const,
            title: 'Letterhead drafts',
            description: 'Saved letterhead drafts that have not been issued.',
            documents: selectedHistoryGroup.documents.filter(
              (document) => document.kind === 'other',
            ),
          },
        ]
      : []

  const selectedDraftHistoryGroup = draftHistoryGroups.find(
    (group) => group.key === historyDraftKind,
  )

  const historyDocuments =
    selectedHistoryGroup?.key === 'drafts' && selectedDraftHistoryGroup
      ? selectedDraftHistoryGroup.documents
      : (selectedHistoryGroup?.documents ?? [])

  const openSavedDocument = (document: SavedInvoice) => {
    setActiveView(document.kind === 'other' ? 'letterhead' : 'invoices')
    setHistoryPreview(null)
    setDocumentKind(document.kind)
    const freshOtherModeDetails = makeInitialDetails(businessSettings, documentDefaults, document.kind)
    const savedModeDetails = { ...document.details, customFields: document.details.customFields ? { ...document.details.customFields } : undefined }
    setStandardDetails(document.templateId ? freshOtherModeDetails : savedModeDetails)
    setTemplateDetails(document.templateId ? savedModeDetails : freshOtherModeDetails)
    setStandardItems(document.kind === 'other' ? [] : document.templateId ? [createLineItem()] : document.items)
    setTemplateItems(document.kind === 'other' ? [] : document.templateId ? document.items : [createLineItem()])
    setCurrentId(document.id)
    setActiveTemplateVersionId(document.templateVersionId || null)
    setTemplateLayoutPlanSnapshot(document.templateLayoutPlanSnapshot)
    setDocumentStatus(document.status)
    setVoidReason(document.voidReason)
    setIsDirty(false)
    setSaveMessage(
      document.status === 'draft'
        ? 'Draft saved locally · no invoice number assigned'
        : `${document.status === 'void' ? 'Voided' : 'Issued'} as ${document.details.invoiceNumber}`,
    )
    setStorageError('')
    if (document.templateId) {
      setSelectedTemplateId(document.templateId)
      setPreviewMode('template')
    } else {
      setSelectedTemplateId(null)
      setPreviewMode('generated')
    }
  }

  const exportPdf = async (document: SavedInvoice, refreshHistoryPreview = false) => {
    if (document.status === 'draft' || isExportingPdf) return
    if (typeof window.pointOne?.exportPdf !== 'function') {
      const message =
        'This app window is still using the previous preload. Close and reopen Point One Business Logic, then try exporting again.'
      setHistoryActionError(message)
      setStorageError(message)
      return
    }
    setIsExportingPdf(true)
    setHistoryActionError('')
    try {
      const exported = await window.pointOne.exportPdf(document.id)
      if (!exported) return
      setPdfExportSuccessId(exported.id)
      setSavedDocuments((current) =>
        [exported, ...current.filter((entry) => entry.id !== exported.id)].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        ),
      )
      if (refreshHistoryPreview) setHistoryPreview(exported)
      if (currentId === exported.id) {
        setSaveMessage(`PDF exported successfully · saved to ${exported.pdfPath}`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not export this PDF.'
      setHistoryActionError(message)
      setStorageError(message)
    } finally {
      setIsExportingPdf(false)
    }
  }

  const revealPdf = async (document: SavedInvoice) => {
    if (typeof window.pointOne?.revealPdf !== 'function') {
      setHistoryActionError(
        'This app window is still using the previous preload. Close and reopen Point One Business Logic, then try again.',
      )
      return
    }
    try {
      setHistoryActionError('')
      await window.pointOne.revealPdf(document.id)
    } catch (error) {
      setHistoryActionError(
        error instanceof Error ? error.message : 'Could not open the PDF location.',
      )
    }
  }

  const returnToWorkspace = () => {
    if (isDirty && !window.confirm('You have unsaved changes. Leave without saving?')) return
    setDocumentKind(null)
  }

  const navigateFromEditor = (view: ActiveView) => {
    if (isDirty && !window.confirm('You have unsaved changes. Leave without saving?')) return
    setDocumentKind(null)
    setHistoryPreview(null)
    setActiveView(view)
  }

  const appearanceHasUnsavedChanges =
    appearanceForm.themeId !== appearanceSettings.themeId ||
    appearanceForm.fontFamily !== appearanceSettings.fontFamily ||
    appearanceForm.fontSize !== appearanceSettings.fontSize

  const businessSetupHasUnsavedChanges =
    settingsForm.companyName !== businessSettings.companyName ||
    settingsForm.companyEmail !== businessSettings.companyEmail ||
    settingsForm.companyPhone !== businessSettings.companyPhone ||
    settingsForm.companyAddress !== businessSettings.companyAddress ||
    settingsForm.companyTaxId !== businessSettings.companyTaxId ||
    settingsForm.companyRegistrationNumber !== businessSettings.companyRegistrationNumber ||
    settingsForm.currency !== businessSettings.currency ||
    settingsForm.taxRate !== businessSettings.taxRate ||
    settingsForm.taxLabel !== businessSettings.taxLabel ||
    (settingsForm.companyLogo || '') !== (businessSettings.companyLogo || '') ||
    (settingsForm.companyLogoScale ?? 100) !== (businessSettings.companyLogoScale ?? 100) ||
    JSON.stringify(settingsForm.numbering) !== JSON.stringify(businessSettings.numbering) ||
    documentDefaultsForm.dueDays !== documentDefaults.dueDays ||
    documentDefaultsForm.useDueDate !== documentDefaults.useDueDate ||
    documentDefaultsForm.useValidUntil !== documentDefaults.useValidUntil ||
    documentDefaultsForm.validUntilDays !== documentDefaults.validUntilDays ||
    documentDefaultsForm.defaultNotes !== documentDefaults.defaultNotes ||
    documentDefaultsForm.applyDefaultTax !== documentDefaults.applyDefaultTax

  const saveAppearanceSettings = async (): Promise<boolean> => {
    if (isSavingAppearance) return false
    setIsSavingAppearance(true)
    setAppearanceError('')
    setAppearanceSaved(false)
    try {
      const saved = await window.pointOne.saveAppearanceSettings(appearanceForm)
      setAppearanceSettings(saved)
      setAppearanceForm(saved)
      setAppearanceSaved(true)
      return true
    } catch (error) {
      setAppearanceError(
        error instanceof Error ? error.message : 'Could not save appearance settings.',
      )
      return false
    } finally {
      setIsSavingAppearance(false)
    }
  }

  const saveBusinessSettings = async () => {
    if (isSavingSettings) return false
    setIsSavingSettings(true)
    setSettingsError('')
    setSettingsMessage('')
    setSettingsSaveSuccess(false)
    try {
      const [saved, savedDefaults] = await Promise.all([
        window.pointOne.saveBusinessSettings(settingsForm),
        window.pointOne.saveDocumentDefaults(documentDefaultsForm),
      ])
      setBusinessSettings(saved)
      setSettingsForm(saved)
      setDocumentDefaults(savedDefaults)
      setDocumentDefaultsForm(savedDefaults)
      setSettingsMessage('Business setup saved. New documents will use these defaults.')
      setSettingsSaveSuccess(true)
      return true
    } catch (error) {
      setSettingsError(
        error instanceof Error ? error.message : 'Could not save business setup.',
      )
      return false
    } finally {
      setIsSavingSettings(false)
    }
  }

  const navigateWithSettingsGuard = async (navigate: () => void) => {
    if (activeView === 'settings' && businessSetupHasUnsavedChanges) {
      if (
        !window.confirm(
          'Your business setup has unsaved changes. Save them before leaving this page? Choose OK to save and continue, or Cancel to stay here.',
        )
      )
        return
      if (await saveBusinessSettings()) navigate()
      return
    }
    if (activeView === 'appearance' && appearanceHasUnsavedChanges) {
      if (
        !window.confirm(
          'Your software settings has unsaved changes. Save them before leaving this page? Choose OK to save and continue, or Cancel to stay here.',
        )
      )
        return
      if (await saveAppearanceSettings()) navigate()
      return
    }
    navigate()
  }

  const openSettingsView = () => {
    if (activeView === 'settings') return
    const navigate = async () => {
      if (documentKind && isDirty && !window.confirm('You have unsaved changes. Leave without saving?'))
        return
      setDocumentKind(null)
      setHistoryPreview(null)
      setSettingsMessage('')
      setSettingsError('')
      // Re-fetch fresh settings so the numbering counter and lock state are live.
      try {
        const fresh = await window.pointOne.getBusinessSettings()
        setBusinessSettings(fresh)
        setSettingsForm(fresh)
      } catch {
        setSettingsForm(businessSettings)
      }
      // Refresh the document list so numbering-change warnings reflect issued docs.
      try {
        const docs = await window.pointOne.listInvoices()
        setSavedDocuments(docs)
      } catch {
        // Keep the in-memory list if the refresh fails.
      }
      setActiveView('settings')
    }
    if (activeView === 'appearance') void navigateWithSettingsGuard(navigate)
    else void navigate()
  }

  const openAppearanceView = () => {
    if (activeView === 'appearance') return
    const navigate = () => {
      if (documentKind && isDirty && !window.confirm('You have unsaved changes. Leave without saving?'))
        return
      setDocumentKind(null)
      setHistoryPreview(null)
      setAppearanceForm(appearanceSettings)
      setAppearanceError('')
      setDataMessage('')
      setDataError('')
      setAppearanceSaved(false)
      setActiveView('appearance')
    }
    if (activeView === 'settings') void navigateWithSettingsGuard(navigate)
    else navigate()
  }

  const closeBackupDialog = () => {
    setBackupDialogMode(null)
    setBackupPassphrase('')
    setBackupPassphraseConfirmation('')
    setSelectedBackup(null)
    setDataError('')
  }

  const openCreateBackupDialog = () => {
    setDataError('')
    setDataMessage('')
    setDataSuccess(null)
    setBackupPassphrase('')
    setBackupPassphraseConfirmation('')
    setSelectedBackup(null)
    setBackupDialogMode('create')
  }

  const createDatabaseBackup = async () => {
    if (backupPassphrase.length < 12) {
      setDataError('Use a backup passphrase with at least 12 characters.')
      return
    }
    if (backupPassphrase !== backupPassphraseConfirmation) {
      setDataError('The passphrases do not match.')
      return
    }
    setDataBusy(true)
    setDataError('')
    setDataMessage('')
    setDataSuccess(null)
    try {
      const path = await window.pointOne.createDatabaseBackup(backupPassphrase)
      if (path) {
        setDataMessage(`Encrypted backup saved to ${path}`)
        setDataSuccess('backup')
      }
      closeBackupDialog()
    } catch (error) {
      setDataError(
        error instanceof Error ? error.message : 'Could not create an encrypted backup.',
      )
    } finally {
      setDataBusy(false)
    }
  }

  const restoreDatabaseBackup = async (path: string, passphrase: string) => {
    if (
      !window.confirm(
        'Restoring this backup replaces all invoices and settings currently stored on this device. Continue?',
      )
    )
      return false
    setDataBusy(true)
    setDataError('')
    setDataMessage('')
    setDataSuccess(null)
    try {
      const restored = await window.pointOne.restoreDatabaseBackup(path, passphrase)
      if (restored) {
        closeBackupDialog()
        setDataMessage(
          'Backup restored. Device sign-in lock was turned off; you can set it up again in Settings.',
        )
        setDataSuccess('restore')
        window.setTimeout(() => window.location.reload(), 1800)
      }
      return restored
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not restore this backup.')
      return false
    } finally {
      setDataBusy(false)
    }
  }

  const chooseDatabaseBackup = async () => {
    setDataBusy(true)
    setDataError('')
    setDataMessage('')
    setDataSuccess(null)
    try {
      const backup = await window.pointOne.selectDatabaseBackup()
      if (!backup) return
      if (!backup.encrypted) {
        const accepted = window.confirm(
          `This older backup (${backup.fileName}) is not encrypted. Its contents can be read with a database viewer. Restoring it will replace your current invoices and settings. Continue?`,
        )
        if (accepted) await restoreDatabaseBackup(backup.path, '')
        return
      }
      setSelectedBackup(backup)
      setBackupPassphrase('')
      setBackupPassphraseConfirmation('')
      setDataError('')
      setBackupDialogMode('restore')
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not select a backup file.')
    } finally {
      setDataBusy(false)
    }
  }

  const submitBackupDialog = () => {
    if (backupDialogMode === 'create') {
      void createDatabaseBackup()
      return
    }
    if (backupDialogMode === 'restore' && selectedBackup) {
      if (backupPassphrase.length < 12) {
        setDataError('Enter the passphrase used when this backup was created.')
        return
      }
      void restoreDatabaseBackup(selectedBackup.path, backupPassphrase)
    }
  }

  const resetApplication = async () => {
    const pdfChoice = deletePdfsOnReset
      ? 'Exported PDF files recorded by the app will also be deleted.'
      : 'Exported PDF files will be kept.'

    // Prompt 1: Clean, paragraph-separated confirmation
    const firstConfirmed = window.confirm(
      [
        'Clear business workspace?',
        '',
        'This clears saved invoices and proformas, drafts, numbering history, templates, business details, and document defaults from this computer. The database file, appearance preferences, and device sign-in settings will be kept.',
        '',
        pdfChoice,
        '',
        'This cannot be undone. Create a backup first if you may need any of this information.',
        '',
        'Continue?',
      ].join('\n'),
    )
    if (!firstConfirmed) {
      setDataError('')
      setDataMessage('Clear cancelled. Your business data and settings were kept unchanged.')
      return
    }

    // Prompt 2: Extra warning only if "Also delete exported PDF files" is checked
    if (deletePdfsOnReset) {
      const secondConfirmed = window.confirm(
        [
          'Warning: Delete Exported PDF Files',
          '',
          'You have selected the option to delete exported PDF files recorded by Point One.',
          '',
          'The app will permanently delete the recorded PDF files from its Invoice and Proforma Invoice export folders. Other PDFs and backup files will be kept.',
          '',
          'This action is not reversible. Are you sure you want to proceed?',
        ].join('\n'),
      )
      if (!secondConfirmed) {
        setDataError('')
        setDataMessage('Clear cancelled. Your business data and settings were kept unchanged.')
        return
      }
    }

    // Step 3: If device lock is set up and active, require credentials as final stage
    if (osLockState?.osLockEnabled) {
      setDataBusy(true)
      setDataError('')
      try {
        await authenticateWithOs()
      } catch (authError) {
        const isCancelled =
          authError instanceof Error &&
          (authError.name === 'NotAllowedError' ||
            authError.name === 'AbortError' ||
            authError.message.toLowerCase().includes('cancel') ||
            authError.message.toLowerCase().includes('not allowed') ||
            authError.message.toLowerCase().includes('timed out') ||
            authError.message.toLowerCase().includes('webauthn'))

        if (isCancelled) {
          setDataError('')
          setDataMessage('Clear cancelled. Your business data and settings were kept unchanged.')
        } else {
          setDataError(
            authError instanceof Error
              ? authError.message
              : 'Device sign-in verification failed. Clear cancelled.',
          )
        }
        setDataBusy(false)
        return
      }
    }

    setDataBusy(true)
    setDataError('')
    setDataMessage('')
    setDataSuccess(null)
    try {
      const result = await window.pointOne.resetApplication(deletePdfsOnReset)
      setDataMessage(
        deletePdfsOnReset
          ? result.failedPdfCount
            ? `Business data cleared. ${result.deletedPdfCount} exported PDF file(s) deleted; ${result.failedPdfCount} could not be deleted and remain in the export folders.`
            : `Business data cleared. ${result.deletedPdfCount} exported PDF file(s) deleted.`
          : 'Business data cleared. Exported PDFs were kept.',
      )
      setDataSuccess('reset')
      window.setTimeout(() => window.location.reload(), 900)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not clear business data.')
    } finally {
      setDataBusy(false)
    }
  }

  const requestOsAssertion = async (
    challenge: string,
    credentialId?: string,
  ): Promise<OsLockCredentialAssertion> => {
    let credential: Credential | null
    try {
      credential = await navigator.credentials.get({
        publicKey: {
          challenge: decodeBase64Url(challenge),
          rpId: 'localhost',
          userVerification: 'required',
          timeout: 60_000,
          ...(credentialId
            ? {
                allowCredentials: [
                  {
                    type: 'public-key' as const,
                    id: decodeBase64Url(credentialId),
                    transports: ['internal' as AuthenticatorTransport],
                  },
                ],
              }
            : {}),
        },
      })
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'NotAllowedError' ||
          error.name === 'AbortError' ||
          error.message.toLowerCase().includes('not allowed') ||
          error.message.toLowerCase().includes('timed out') ||
          error.message.toLowerCase().includes('webauthn'))
      ) {
        throw new Error('Device sign-in was cancelled.')
      }
      throw error
    }
    if (!credential || !(credential instanceof PublicKeyCredential)) {
      throw new Error('Device sign-in was cancelled or is unavailable.')
    }
    return serializeAssertion(credential)
  }

  const authenticateWithOs = async (): Promise<boolean> => {
    const request = await window.pointOne.beginOsLockUnlock()
    if (!request) return true
    const assertion = await requestOsAssertion(request.challenge, request.credentialId)
    await window.pointOne.completeOsLockUnlock(assertion)
    const state = await window.pointOne.getOsLockState()
    setOsLockState(state)
    return true
  }

  const unlockWorkspace = async () => {
    if (osLockBusy) return
    setOsLockBusy(true)
    setOsLockError('')
    try {
      await authenticateWithOs()
    } catch (error) {
      setOsLockError(
        error instanceof Error ? error.message : 'Could not verify your device sign-in.',
      )
    } finally {
      setOsLockBusy(false)
    }
  }

  const enableOsLock = async () => {
    if (osLockBusy) return
    setOsLockBusy(true)
    setOsLockError('')
    try {
      if (!window.isSecureContext || !navigator.credentials || typeof PublicKeyCredential === 'undefined') {
        throw new Error('This device cannot securely show its sign-in prompt. Restart the app and try again.')
      }
      const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
      if (!available) {
        throw new Error('Set up Windows Hello, Touch ID, or another device sign-in method first, then try again.')
      }
      const { challenge } = await window.pointOne.beginOsLockEnrollment()
      const userId = crypto.getRandomValues(new Uint8Array(16))
      let created: Credential | null
      try {
        created = await navigator.credentials.create({
          publicKey: {
            challenge: decodeBase64Url(challenge),
            rp: { name: 'Point One Business Logic', id: 'localhost' },
            user: { id: userId, name: 'Point One user', displayName: 'Point One user' },
            pubKeyCredParams: [
              { type: 'public-key', alg: -7 },
              { type: 'public-key', alg: -257 },
            ],
            authenticatorSelection: {
              authenticatorAttachment: 'platform',
              userVerification: 'required',
              residentKey: 'discouraged',
            },
            attestation: 'none',
            timeout: 60_000,
          },
        })
      } catch (createError) {
        if (
          createError instanceof Error &&
          (createError.name === 'NotAllowedError' ||
            createError.name === 'AbortError' ||
            createError.message.toLowerCase().includes('not allowed') ||
            createError.message.toLowerCase().includes('timed out') ||
            createError.message.toLowerCase().includes('webauthn'))
        ) {
          throw new Error('Device sign-in setup was cancelled.')
        }
        throw createError
      }
      if (!created || !(created instanceof PublicKeyCredential)) {
        throw new Error('Device sign-in setup was cancelled.')
      }
      const registration = created.response as AuthenticatorAttestationResponse
      const derPublicKey = registration.getPublicKey()
      if (!derPublicKey) {
        throw new Error('This device sign-in method did not provide a supported security key.')
      }
      const authenticatorData =
        'getAuthenticatorData' in registration
          ? (registration as any).getAuthenticatorData()
          : (registration as any).authenticatorData || null

      const settings = await window.pointOne.completeOsLockEnrollment({
        credentialId: encodeBase64Url(created.rawId),
        publicKey: encodeBase64Url(derPublicKey),
        algorithm: registration.getPublicKeyAlgorithm(),
        clientDataJSON: encodeBase64Url(registration.clientDataJSON),
        authenticatorData: authenticatorData ? encodeBase64Url(authenticatorData) : undefined,
      })
      setOsLockState({ ...settings, unlocked: true })
    } catch (error) {
      setOsLockError(
        error instanceof Error ? error.message : 'Could not set up device sign-in.',
      )
    } finally {
      setOsLockBusy(false)
    }
  }

  const disableOsLock = async () => {
    if (osLockBusy) return
    setOsLockBusy(true)
    setOsLockError('')
    try {
      await authenticateWithOs()
      const settings = await window.pointOne.disableOsLock()
      setOsLockState({ ...settings, unlocked: true })
    } catch (error) {
      setOsLockError(
        error instanceof Error ? error.message : 'Could not turn off device sign-in.',
      )
    } finally {
      setOsLockBusy(false)
    }
  }

  const lockWorkspace = async () => {
    await window.pointOne.lockApp()
    setHistoryPreview(null)
    setDocumentKind(null)
    setOsLockState((current) => (current ? { ...current, unlocked: false } : current))
  }

  const removeLicense = async () => {
    setLicenseActionBusy(true)
    setLicenseActionError('')
    try {
      await window.pointOne.deactivateLicense()
      setLicenseStatus({
        source: 'none',
        valid: false,
        channel: licenseStatus?.channel ?? 'direct',
        fingerprint: licenseStatus?.fingerprint ?? '',
        message: 'License removed.',
      })
    } catch (error) {
      setLicenseActionError(error instanceof Error ? error.message : 'Could not remove the license.')
    } finally {
      setLicenseActionBusy(false)
    }
  }

  const persistedTemplateId = previewMode === 'template'
    ? currentId
      ? selectedTemplateId || savedDocuments.find((document) => document.id === currentId)?.templateId || matchingTemplate?.id || null
      : matchingTemplate?.id || null
    : null
  const persistedTemplateLayoutPlan = documentMatchingTemplate?.layoutPlan || matchingTemplate?.layoutPlan || null
  const templateIssueIdentity = details
    ? resolveTemplateIssueIdentity(details, persistedTemplateLayoutPlan, businessSettings.companyName)
    : null
  const requiresLineItemDescription =
    previewMode !== 'template' || templateHasDescriptionColumn(persistedTemplateLayoutPlan)

  const saveDraft = async () => {
    if (!details || !documentKind || !canSaveDraftContent || isSaving || isIssuing || documentStatus !== 'draft')
      return
    setIsSaving(true)
    setStorageError('')
    try {
      const isTemplateMode = previewMode === 'template'
      const resolvedCompanyName = isTemplateMode
        ? (templateIssueIdentity?.companyName ||
          details.companyName.trim() ||
          businessSettings.companyName.trim() ||
          'Business')
        : details.companyName.trim() || businessSettings.companyName.trim() || 'Business'
      const resolvedCustomerName = isTemplateMode
        ? (templateIssueIdentity?.customerName ||
          (documentKind === 'other' ? '' : 'Customer'))
        : documentKind === 'other'
          ? details.customerName.trim()
          : details.customerName.trim() ||
            details.customFields?.customer_name?.trim() ||
            details.customFields?.client_name?.trim() ||
            'Customer'
      const ensuredDetails: InvoiceDetails = {
        ...details,
        companyName: resolvedCompanyName,
        customerName: resolvedCustomerName,
      }
      const input: InvoiceDraftInput = {
        ...(currentId ? { id: currentId } : {}),
        kind: documentKind,
        templateId: persistedTemplateId,
        templateLayoutPlanSnapshot:
          previewMode === 'template'
            ? currentId && templateLayoutPlanSnapshot !== undefined
              ? templateLayoutPlanSnapshot
              : persistedTemplateLayoutPlan
            : null,
        details: ensuredDetails,
        items,
      }
      const saved = await window.pointOne.saveInvoice(input)
      setCurrentId(saved.id)
      setActiveTemplateVersionId(saved.templateVersionId || null)
      setTemplateLayoutPlanSnapshot(saved.templateLayoutPlanSnapshot)
      setDocumentStatus(saved.status)
      setDetails(saved.details)
      if (previewMode === 'template') setTemplateItems(saved.items)
      else setStandardItems(saved.items)
      setSavedDocuments((current) =>
        [saved, ...current.filter((document) => document.id !== saved.id)].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        ),
      )
      setIsDirty(false)
      setSaveMessage('Draft saved locally · no invoice number assigned')
    } catch (error) {
      setStorageError(
        error instanceof Error ? error.message : 'Could not save this invoice draft.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const issueInvoice = async () => {
    if (!details || !documentKind || !canExport || isSaving || isIssuing || documentStatus !== 'draft')
      return
    const templateIdentityBlocked =
      previewMode === 'template' &&
      (!templateIssueIdentity ||
        templateIssueIdentity.missingCompanyName ||
        (documentKind !== 'other' && templateIssueIdentity.missingCustomerName))
    if (templateIdentityBlocked) {
      if (templateIssueIdentity?.requiresBusinessSettingsSetup) {
        setStorageError('Set your business name in Settings before issuing this document.')
      } else if (documentKind !== 'other' && templateIssueIdentity?.missingCustomerName) {
        setStorageError(
          templateIssueIdentity.customerNameRecordOnly
            ? 'Enter the customer name for records before issuing this document.'
            : 'Enter a bill-to customer name before issuing this document.',
        )
      } else {
        setStorageError('Enter a valid business name before issuing this document.')
      }
      return
    }
    const issuePrompt = documentKind === 'other'
      ? 'Issue this letterhead? This assigns its internal reference and locks the document.'
      : documentKind === 'proforma'
        ? 'Issue this proforma invoice? This permanently assigns its sequential number and locks the document.'
        : 'Issue this invoice? This permanently assigns its sequential number and locks the document.'
    if (!window.confirm(issuePrompt)) return
    setIsIssuing(true)
    setStorageError('')
    try {
      const ensuredDetails: InvoiceDetails = {
        ...details,
        companyName: previewMode === 'template'
          ? (templateIssueIdentity!.companyName || details.companyName.trim() || businessSettings.companyName.trim() || 'Business')
          : details.companyName.trim() || businessSettings.companyName.trim() || 'Business',
        customerName: previewMode === 'template'
          ? templateIssueIdentity!.customerName
          : documentKind === 'other'
            ? details.customerName.trim()
            : details.customerName.trim() || details.customFields?.customer_name?.trim() || details.customFields?.client_name?.trim() || 'Customer',
      }
      const issued = await window.pointOne.issueInvoice({
        ...(currentId ? { id: currentId } : {}),
        kind: documentKind,
        templateId: persistedTemplateId,
        templateLayoutPlanSnapshot:
          previewMode === 'template'
            ? currentId && templateLayoutPlanSnapshot !== undefined
              ? templateLayoutPlanSnapshot
              : persistedTemplateLayoutPlan
            : null,
        details: ensuredDetails,
        items,
      })
      setCurrentId(issued.id)
      setActiveTemplateVersionId(issued.templateVersionId || null)
      setTemplateLayoutPlanSnapshot(issued.templateLayoutPlanSnapshot)
      setDocumentStatus(issued.status)
      setDetails(issued.details)
      if (previewMode === 'template') setTemplateItems(issued.items)
      else setStandardItems(issued.items)
      setSavedDocuments((current) =>
        [issued, ...current.filter((document) => document.id !== issued.id)].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        ),
      )
      setIsDirty(false)
      setSaveMessage(`Issued as ${issued.details.invoiceNumber}`)
    } catch (error) {
      setStorageError(
        error instanceof Error ? error.message : 'Could not issue this document.',
      )
    } finally {
      setIsIssuing(false)
    }
  }

  const deleteDraft = async (document: SavedInvoice) => {
    if (document.status !== 'draft') return
    if (
      !window.confirm(
        `Permanently delete the unissued draft for ${document.details.customerName}?`,
      )
    )
      return
    try {
      await window.pointOne.deleteDraft(document.id)
      setSavedDocuments((current) => current.filter((entry) => entry.id !== document.id))
      if (currentId === document.id) setDocumentKind(null)
      setSaveMessage('')
      setStorageError('')
    } catch (error) {
      setStorageError(
        error instanceof Error ? error.message : 'Could not delete this draft.',
      )
    }
  }

  const voidIssuedInvoice = async () => {
    if (!currentId || documentStatus !== 'issued' || isIssuing || isSaving) return
    const reason = voidReasonInput.trim()
    if (!reason) return
    setIsIssuing(true)
    setStorageError('')
    try {
      const voided = await window.pointOne.voidInvoice(currentId, reason)
      setDocumentStatus(voided.status)
      setVoidReason(voided.voidReason)
      setIsVoidDialogOpen(false)
      setVoidReasonInput('')
      setSavedDocuments((current) =>
        [voided, ...current.filter((document) => document.id !== voided.id)].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        ),
      )
      setSaveMessage(`Voided ${voided.details.invoiceNumber}`)
    } catch (error) {
      setStorageError(
        error instanceof Error ? error.message : 'Could not void this document.',
      )
    } finally {
      setIsIssuing(false)
    }
  }

  const hasDraftContent = Boolean(
    details && (
      Object.values(details.customFields || {}).some((value) => value.trim()) ||
      [
        details.customerName,
        details.customerId || '',
        details.customerEmail,
        details.customerPhone,
        details.customerAddress,
        details.customerTaxId,
        details.shippingAddress,
        details.purchaseOrderNumber,
        details.paymentTerms,
        details.paymentInstructions,
        details.deliveryTerms,
        details.notes,
      ].some((value) => value.trim()) ||
      items.some((item) =>
        item.description.trim() ||
        item.unitPrice.trim() ||
        Number(item.quantity) !== 1 ||
        Boolean(item.customColumns && Object.values(item.customColumns).some((value) => value.trim())),
      )
    ),
  )

  // Letterhead is correspondence, not a financial document. It needs a business
  // identity, an issue date, and some actual content - but never a customer.
  const hasLetterheadContent = Boolean(
    details && (
      Object.values(details.customFields || {}).some((value) => value.trim()) ||
      details.notes?.trim() ||
      details.purchaseOrderNumber?.trim() ||
      details.customerName?.trim()
    ),
  )

  const canExport = documentKind === 'other'
    ? Boolean(
        (previewMode === 'template'
          ? templateIssueIdentity && !templateIssueIdentity.missingCompanyName
          : isMeaningfulPartyName(details?.companyName) || isMeaningfulPartyName(businessSettings.companyName)) &&
        Boolean(details?.issueDate?.trim()) &&
        hasLetterheadContent
      )
    : Boolean(
        (previewMode === 'template'
          ? templateIssueIdentity && !templateIssueIdentity.missingCompanyName
          : isMeaningfulPartyName(details?.companyName) || isMeaningfulPartyName(businessSettings.companyName)) &&
        (previewMode === 'template'
          ? templateIssueIdentity && !templateIssueIdentity.missingCustomerName
          : isMeaningfulPartyName(details?.customerName) ||
            isMeaningfulPartyName(details?.customFields?.customer_name) ||
            isMeaningfulPartyName(details?.customFields?.client_name)) &&
        items.length &&
        items.some(
          (item) =>
            item.description.trim() ||
            Boolean(item.customColumns && Object.values(item.customColumns).some((value) => value.trim())),
        ) &&
        items.every(
          (item) =>
            (!requiresLineItemDescription || item.description.trim()) &&
            Number(item.quantity) > 0 &&
            item.unitPrice.trim() !== '' &&
            Number(item.unitPrice) >= 0,
        ) &&
        Boolean(details?.issueDate?.trim()) &&
        (documentKind === 'proforma' || Boolean(details?.supplyDate?.trim())) &&
        !amountValidationError &&
        Number(details?.taxRate) >= 0 &&
        Number(details?.taxRate) <= 100,
      )



  const canSaveDraftContent = documentKind === 'other' ? hasLetterheadContent : hasDraftContent

  const canSave = Boolean(
    canSaveDraftContent && isDirty && !isSaving && !isIssuing && documentStatus === 'draft',
  )
  const isLocked = documentStatus !== 'draft'

  if (!licenseStatus || !licenseStatus.valid) {
    return (
      <ActivationScreen
        status={licenseStatus}
        loadError={licenseLoadError}
        onActivated={setLicenseStatus}
      />
    )
  }

  if (!osLockState || (osLockState.osLockEnabled && !osLockState.unlocked)) {
    return (
      <OsLockScreen
        osLockState={osLockState}
        osLockBusy={osLockBusy}
        osLockError={osLockError}
        onUnlock={() => void unlockWorkspace()}
      />
    )
  }

  if (documentKind && details && selectedType) {
    return (
      <InvoiceEditor
        documentKind={documentKind}
        details={details}
        items={items}
        currentId={currentId}
        documentStatus={documentStatus}
        voidReason={voidReason}
        isDirty={isDirty}
        isSaving={isSaving}
        isIssuing={isIssuing}
        isExportingPdf={isExportingPdf}
        pdfExportSuccessId={pdfExportSuccessId}
        saveMessage={saveMessage}
        storageError={storageError}
        canExport={canExport}
        amountValidationError={amountValidationError}
        canSave={canSave}
        isLocked={isLocked}
        isPreviewExpanded={isPreviewExpanded}
        isVoidDialogOpen={isVoidDialogOpen}
        voidReasonInput={voidReasonInput}
        selectedType={selectedType}
        totals={totals}
        currencyFormat={currencyFormat}
        savedDocuments={savedDocuments}
        documentDefaults={documentDefaults}
        activeView={activeView}
        templates={templates}
        matchingTemplate={documentMatchingTemplate}
        templateContent={documentMatchingTemplate ? templateContents[templateCacheKey(documentMatchingTemplate.id, activeTemplateVersionId)] || null : null}
        templateLoading={templateLoading}
        previewMode={previewMode}
        onChangePreviewMode={(mode) => {
          if (!currentId && mode !== previewMode) {
            setPreviewMode(mode)
            setIsDirty(true)
            setSaveMessage('')
          }
        }}
        companyLogo={businessSettings.companyLogo}
        companyLogoScale={businessSettings.companyLogoScale}
        businessCompanyName={businessSettings.companyName}
        onNavigateTemplates={() =>
          void navigateWithSettingsGuard(() => {
            setDocumentKind(null)
            setActiveView('templates')
          })
        }
        updateDetails={updateDetails}
        updateItem={updateItem}
        setItems={setItems}
        setIsDirty={setIsDirty}
        setIsPreviewExpanded={setIsPreviewExpanded}
        setIsVoidDialogOpen={setIsVoidDialogOpen}
        setVoidReasonInput={setVoidReasonInput}
        setDetails={setDetails}
        onSaveDraft={() => void saveDraft()}
        onIssueInvoice={() => void issueInvoice()}
        onDeleteDraft={(draft) => void deleteDraft(draft)}
        onVoidIssuedInvoice={() => void voidIssuedInvoice()}
        onExportPdf={(doc) => void exportPdf(doc)}
        onRevealPdf={(doc) => void revealPdf(doc)}
        onReturnToWorkspace={returnToWorkspace}
        onNavigateView={navigateFromEditor}
        onOpenSettings={openSettingsView}
        onOpenAppearance={openAppearanceView}
      />
    )
  }

  return (
    <div className="app-shell">
      <Sidebar
        isEditorMode={false}
        activeView={activeView}
        onNavigateInvoices={() => void navigateWithSettingsGuard(() => setActiveView('invoices'))}
        onNavigateLetterhead={() => void navigateWithSettingsGuard(() => setActiveView('letterhead'))}
        onNavigateTemplates={() => void navigateWithSettingsGuard(() => setActiveView('templates'))}
        onNavigateSearch={() => void navigateWithSettingsGuard(() => setActiveView('search'))}
        onNavigateHistory={() =>
          void navigateWithSettingsGuard(() => {
            setHistoryDraftKind(null)
            setHistoryCategory(null)
            setActiveView('history')
          })
        }
        onOpenSettings={openSettingsView}
        onOpenAppearance={openAppearanceView}
      />

      <main className="main-content">
        <BackupDialog
          mode={backupDialogMode}
          backupPassphrase={backupPassphrase}
          backupPassphraseConfirmation={backupPassphraseConfirmation}
          selectedBackup={selectedBackup}
          dataError={dataError}
          dataBusy={dataBusy}
          onClose={closeBackupDialog}
          onChangePassphrase={setBackupPassphrase}
          onChangePassphraseConfirmation={setBackupPassphraseConfirmation}
          onSubmit={submitBackupDialog}
        />

        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <span>/</span>{' '}
            {activeView === 'history'
              ? 'History'
              : activeView === 'search'
                ? 'Search'
              : activeView === 'letterhead'
                ? 'Letterhead'
              : activeView === 'templates'
                ? 'Templates'
                : activeView === 'settings'
                  ? 'Business setup'
                  : activeView === 'appearance'
                    ? 'Settings'
                    : 'Invoices'}
          </div>
          <div className="topbar-right">
            <span className="local-badge">
              <i /> Local workspace
            </span>
            <div className="help-mark">?</div>
          </div>
        </header>

        <section className="page-content">
          {activeView === 'letterhead' ? (
            <LetterheadView
              templates={templates}
              savedDocuments={savedDocuments}
              storageError={storageError}
              onOpenDocument={openDocument}
              onOpenSavedDocument={openSavedDocument}
              onNavigateHistory={() => {
                setHistoryCategory('letterhead')
                setActiveView('history')
              }}
              onNavigateDrafts={() => {
                setHistoryCategory('drafts')
                setHistoryDraftKind('other')
                setActiveView('history')
              }}
              onNavigateTemplates={() => void navigateWithSettingsGuard(() => setActiveView('templates'))}
            />
          ) : activeView === 'search' ? (
            <SearchView
              savedDocuments={savedDocuments}
              onSetPreview={(doc) => {
                setHistoryActionError('')
                setHistoryPreview(doc)
              }}
              onOpenSavedDocument={openSavedDocument}
              onDeleteDraft={(doc) => void deleteDraft(doc)}
            />
          ) : activeView === 'templates' ? (
            <TemplatesView
              templates={templates}
              isLoading={isTemplatesLoading}
              error={templatesError}
              onUploadTemplate={handleUploadTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              onSelectFile={() => window.pointOne.selectTemplateFile()}
              onGetTemplateContent={getTemplateContent}
              onRunOcr={handleRunOcr}
              onSaveLayout={handleSaveLayout}
            />
          ) : activeView === 'history' ? (
            <HistoryView
              historyGroups={historyGroups}
              draftHistoryGroups={draftHistoryGroups}
              historyCategory={historyCategory}
              historyDraftKind={historyDraftKind}
              selectedHistoryGroup={selectedHistoryGroup}
              selectedDraftHistoryGroup={selectedDraftHistoryGroup}
              historyDocuments={historyDocuments}
              savedDocuments={savedDocuments}
              storageError={storageError}
              onSetCategory={(category) => setHistoryCategory(category)}
              onSetDraftKind={(kind) => setHistoryDraftKind(kind)}
              onSetPreview={(doc) => {
                setHistoryActionError('')
                setHistoryPreview(doc)
              }}
              onOpenSavedDocument={openSavedDocument}
              onDeleteDraft={(doc) => void deleteDraft(doc)}
            />
          ) : activeView === 'settings' ? (
            <SettingsView
              settingsForm={settingsForm}
              savedNumbering={businessSettings.numbering ?? DEFAULT_NUMBERING_SETTINGS}
              hasIssuedDocuments={savedDocuments.some((d) => d.status === 'issued' || d.status === 'void')}
              settingsError={settingsError}
              settingsMessage={settingsMessage}
              isSavingSettings={isSavingSettings}
              settingsSaveSuccess={settingsSaveSuccess}
              documentDefaultsForm={documentDefaultsForm}
              licenseStatus={licenseStatus}
              licenseActionBusy={licenseActionBusy}
              licenseActionError={licenseActionError}
              onChangeSettingsForm={setSettingsForm}
              onChangeDocumentDefaultsForm={setDocumentDefaultsForm}
              onSave={() => void saveBusinessSettings()}
              onRemoveLicense={() => void removeLicense()}
            />
          ) : activeView === 'appearance' ? (
            <AppearanceView
              appearanceForm={appearanceForm}
              appearanceError={appearanceError}
              appearanceSaved={appearanceSaved}
              isSavingAppearance={isSavingAppearance}
              dataError={dataError}
              dataMessage={dataMessage}
              dataBusy={dataBusy}
              dataSuccess={dataSuccess}
              deletePdfsOnReset={deletePdfsOnReset}
              osLockState={osLockState}
              osLockBusy={osLockBusy}
              osLockError={osLockError}
              onChangeAppearanceForm={setAppearanceForm}
              onSaveAppearance={() => void saveAppearanceSettings()}
              onEnableOsLock={() => void enableOsLock()}
              onDisableOsLock={() => void disableOsLock()}
              onLockWorkspace={() => void lockWorkspace()}
              onOpenCreateBackup={openCreateBackupDialog}
              onChooseBackup={() => void chooseDatabaseBackup()}
              onResetApplication={() => void resetApplication()}
              onSetDeletePdfsOnReset={setDeletePdfsOnReset}
            />
          ) : (
            <InvoicesView
              templates={templates}
              savedDocuments={savedDocuments}
              documentTypes={documentTypes}
              storageError={storageError}
              onOpenDocument={openDocument}
              onOpenSavedDocument={openSavedDocument}
              onNavigateHistory={() => setActiveView('history')}
              onNavigateDrafts={() => {
                setHistoryCategory('drafts')
                setHistoryDraftKind('commercial')
                setActiveView('history')
              }}
              onNavigateTemplates={() => void navigateWithSettingsGuard(() => setActiveView('templates'))}
            />
          )}

          <HistoryPreviewDialog
            historyPreview={historyPreview}
            pdfExportSuccessId={pdfExportSuccessId}
            isExportingPdf={isExportingPdf}
            historyActionError={historyActionError}
            companyLogo={businessSettings.companyLogo}
            companyLogoScale={businessSettings.companyLogoScale}
            matchingTemplate={historyTemplate}
            templateContent={historyTemplate ? templateContents[templateCacheKey(historyTemplate.id, historyPreview?.templateVersionId)] || null : null}
            templateLoading={templateLoading}
            onClose={() => setHistoryPreview(null)}
            onExportPdf={exportPdf}
            onRevealPdf={revealPdf}
            onOpenSavedDocument={openSavedDocument}
          />
        </section>
      </main>
    </div>
  )
}
