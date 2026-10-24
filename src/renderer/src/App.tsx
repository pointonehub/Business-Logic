import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { appearanceThemes } from '../../shared/invoice'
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
  TemplateKind,
  TemplateOcrResult,
} from '../../shared/invoice'
import {
  createLineItem,
  decodeBase64Url,
  documentTypes,
  encodeBase64Url,
  localDate,
  makeInitialDetails,
  roundMoney,
  serializeAssertion,
} from './utils'
import OsLockScreen from './components/OsLockScreen'
import Sidebar, { type ActiveView } from './components/Sidebar'
import InvoiceEditor from './components/InvoiceEditor'
import HistoryView from './components/HistoryView'
import HistoryPreviewDialog from './components/HistoryPreviewDialog'
import SettingsView from './components/SettingsView'
import AppearanceView from './components/AppearanceView'
import InvoicesView from './components/InvoicesView'
import TemplatesView from './components/TemplatesView'
import BackupDialog from './components/BackupDialog'

const defaultAppearanceSettings: AppearanceSettings = {
  themeId: 'point-one-classic',
  fontFamily: 'Segoe UI',
  fontSize: 17,
}
const initialDocumentDefaults: DocumentDefaults = {
  useDueDate: false,
  dueDays: 30,
  useValidUntil: false,
  validUntilDays: 30,
  defaultNotes: '',
  applyDefaultTax: true,
}
const emptyBusinessSettings: BusinessSettings = {
  companyName: '',
  companyEmail: '',
  companyAddress: '',
  currency: 'NGN',
  taxRate: '0',
  companyLogo: '',
  companyLogoScale: 100,
}

export default function App() {
  const [osLockState, setOsLockState] = useState<(SecuritySettings & { unlocked: boolean }) | null>(null)
  const [osLockBusy, setOsLockBusy] = useState(false)
  const [osLockError, setOsLockError] = useState('')
  const [activeView, setActiveView] = useState<ActiveView>('invoices')
  const [historyCategory, setHistoryCategory] = useState<'drafts' | 'invoices' | 'proforma' | null>(null)
  const [historyDraftKind, setHistoryDraftKind] = useState<'commercial' | 'proforma' | null>(null)
  const [historyPreview, setHistoryPreview] = useState<SavedInvoice | null>(null)
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [pdfExportSuccessId, setPdfExportSuccessId] = useState<string | null>(null)
  const [historyActionError, setHistoryActionError] = useState('')
  const [documentKind, setDocumentKind] = useState<DocumentKind | null>(null)
  const [details, setDetails] = useState<InvoiceDetails | null>(null)
  const [items, setItems] = useState<LineItem[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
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
  const [isTemplatesLoading, setIsTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState('')
  const [previewMode, setPreviewMode] = useState<'generated' | 'template'>('generated')
  const [templateContents, setTemplateContents] = useState<Record<string, DocumentTemplateContent>>({})
  const [templateLoading, setTemplateLoading] = useState(false)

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
    if (!osLockState?.unlocked) return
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
  }, [osLockState?.unlocked])

  useEffect(() => {
    if (!osLockState?.unlocked) return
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
  }, [osLockState?.unlocked])

  useEffect(() => {
    if (!pdfExportSuccessId) return
    const timeout = window.setTimeout(() => setPdfExportSuccessId(null), 2000)
    return () => window.clearTimeout(timeout)
  }, [pdfExportSuccessId])

  useEffect(() => {
    if (!osLockState?.unlocked) return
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
  }, [osLockState?.unlocked])

  useEffect(() => {
    if (!osLockState?.unlocked) return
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
  }, [osLockState?.unlocked])

  // Load templates on unlocked
  useEffect(() => {
    if (!osLockState?.unlocked) return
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
  }, [osLockState?.unlocked])

  useEffect(() => {
    if (!dataSuccess) return
    const timeout = window.setTimeout(() => setDataSuccess(null), 2000)
    return () => window.clearTimeout(timeout)
  }, [dataSuccess])

  const totals = useMemo(() => {
    const subtotal = roundMoney(
      items.reduce(
        (sum, item) => sum + roundMoney((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)),
        0,
      ),
    )
    const tax = roundMoney(subtotal * (Math.max(0, Number(details?.taxRate) || 0) / 100))
    return { subtotal, tax, total: roundMoney(subtotal + tax) }
  }, [details?.taxRate, items])

  const currencyFormat = useMemo(() => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: (details?.currency || 'USD').toUpperCase().trim(),
        maximumFractionDigits: 2,
      })
    } catch {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 2,
      })
    }
  }, [details?.currency])

  const openDocument = (
    kind: DocumentKind,
    preferredMode?: 'template' | 'generated',
    templateId?: string,
  ) => {
    setDocumentKind(kind)
    if (templateId) {
      setSelectedTemplateId(templateId)
    } else {
      setSelectedTemplateId(null)
    }
    const initial = makeInitialDetails(businessSettings, documentDefaults, kind)
    setDetails(initial)
    setItems([createLineItem()])
    setCurrentId(null)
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

  const getTemplateContent = async (id: string): Promise<DocumentTemplateContent | null> => {
    if (templateContents[id]) return templateContents[id]
    setTemplateLoading(true)
    try {
      const content = await window.pointOne.getTemplateContent(id)
      if (content) {
        setTemplateContents((prev) => ({ ...prev, [id]: content }))
      }
      return content
    } finally {
      setTemplateLoading(false)
    }
  }

  // Preload matching template content if user opens editor
  useEffect(() => {
    if (matchingTemplate && !templateContents[matchingTemplate.id]) {
      void getTemplateContent(matchingTemplate.id)
    }
  }, [matchingTemplate?.id])

  const historyTemplate = useMemo(() => {
    if (!historyPreview) return null
    if (historyPreview.templateId) {
      return templates.find((t) => t.id === historyPreview.templateId) || null
    }
    return templates.find((t) => t.kind === historyPreview.kind) || null
  }, [historyPreview, templates])

  useEffect(() => {
    if (historyTemplate && !templateContents[historyTemplate.id]) {
      void getTemplateContent(historyTemplate.id)
    }
  }, [historyTemplate?.id])

  const handleUploadTemplate = async (input: {
    kind: TemplateKind
    name: string
    fileName: string
    mimeType: string
    dataUrl: string
  }): Promise<DocumentTemplate> => {
    const saved = await window.pointOne.saveTemplate(input)
    setTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)])
    setTemplateContents((prev) => ({ ...prev, [saved.id]: { ...saved, dataUrl: input.dataUrl } }))
    return saved
  }

  const handleRunOcr = async (id: string): Promise<TemplateOcrResult> => {
    const ocrResult = await window.pointOne.runTemplateOcr(id)
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ocrData: ocrResult } : t)),
    )
    setTemplateContents((prev) =>
      prev[id] ? { ...prev, [id]: { ...prev[id], ocrData: ocrResult } } : prev,
    )
    return ocrResult
  }

  const handleSaveLayout = async (id: string, layoutPlan: any) => {
    await window.pointOne.saveTemplateLayout(id, layoutPlan)
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, layoutPlan } : t)),
    )
    setTemplateContents((prev) =>
      prev[id] ? { ...prev, [id]: { ...prev[id], layoutPlan } } : prev,
    )
  }

  const handleDeleteTemplate = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to delete the template "${name}"?`)) return
    await window.pointOne.deleteTemplate(id)
    setTemplates((prev) => prev.filter((t) => t.id !== id))
    setTemplateContents((prev) => {
      const next = { ...prev }
      delete next[id]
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
    setActiveView('invoices')
    setHistoryPreview(null)
    setDocumentKind(document.kind)
    setDetails(document.details)
    setItems(document.items)
    setCurrentId(document.id)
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
    } else if (templates.some((t) => t.kind === document.kind)) {
      setSelectedTemplateId(null)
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

  const appearanceHasUnsavedChanges =
    appearanceForm.themeId !== appearanceSettings.themeId ||
    appearanceForm.fontFamily !== appearanceSettings.fontFamily ||
    appearanceForm.fontSize !== appearanceSettings.fontSize

  const businessSetupHasUnsavedChanges =
    settingsForm.companyName !== businessSettings.companyName ||
    settingsForm.companyEmail !== businessSettings.companyEmail ||
    settingsForm.companyAddress !== businessSettings.companyAddress ||
    settingsForm.currency !== businessSettings.currency ||
    settingsForm.taxRate !== businessSettings.taxRate ||
    (settingsForm.companyLogo || '') !== (businessSettings.companyLogo || '') ||
    (settingsForm.companyLogoScale ?? 100) !== (businessSettings.companyLogoScale ?? 100) ||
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
    const navigate = () => {
      if (documentKind && isDirty && !window.confirm('You have unsaved changes. Leave without saving?'))
        return
      setDocumentKind(null)
      setHistoryPreview(null)
      setSettingsForm(businessSettings)
      setSettingsMessage('')
      setSettingsError('')
      setActiveView('settings')
    }
    if (activeView === 'appearance') void navigateWithSettingsGuard(navigate)
    else navigate()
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
        'Reset Point One Business Logic?',
        '',
        'This permanently deletes all saved invoices and proformas, drafts, numbering history, business details, document defaults, appearance choices, and device sign-in settings on this computer.',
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
      setDataMessage('Reset cancelled. Your data, documents, and settings were kept unchanged.')
      return
    }

    // Prompt 2: Extra warning only if "Also delete exported PDF files" is checked
    if (deletePdfsOnReset) {
      const secondConfirmed = window.confirm(
        [
          'Warning: Delete Exported PDF Files',
          '',
          'You have selected the option to delete all exported PDF files.',
          '',
          'This will permanently delete all existing PDF business documents from your Documents folder.',
          '',
          'This action is not reversible. Are you sure you want to proceed?',
        ].join('\n'),
      )
      if (!secondConfirmed) {
        setDataError('')
        setDataMessage('Reset cancelled. Your data, documents, and settings were kept unchanged.')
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
          setDataMessage('Reset cancelled. Your data, documents, and settings were kept unchanged.')
        } else {
          setDataError(
            authError instanceof Error
              ? authError.message
              : 'Device sign-in verification failed. Reset cancelled.',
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
            ? `Application reset. ${result.deletedPdfCount} exported PDF file(s) deleted; ${result.failedPdfCount} could not be deleted and remain in the export folders.`
            : `Application reset. ${result.deletedPdfCount} exported PDF file(s) deleted.`
          : 'Application reset. Exported PDFs were kept.',
      )
      setDataSuccess('reset')
      window.setTimeout(() => window.location.reload(), 900)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Could not reset the application.')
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

  const saveDraft = async () => {
    if (!details || !documentKind || !canExport || isSaving || isIssuing || documentStatus !== 'draft')
      return
    setIsSaving(true)
    setStorageError('')
    try {
      const ensuredDetails: InvoiceDetails = {
        ...details,
        companyName: details.companyName.trim() || businessSettings.companyName.trim() || 'Business',
        customerName:
          details.customerName.trim() ||
          details.customFields?.customer_name?.trim() ||
          details.customFields?.client_name?.trim() ||
          'Customer',
      }
      const input: InvoiceDraftInput = {
        ...(currentId ? { id: currentId } : {}),
        kind: documentKind,
        templateId: previewMode === 'template' && matchingTemplate ? matchingTemplate.id : null,
        details: ensuredDetails,
        items,
      }
      const saved = await window.pointOne.saveInvoice(input)
      setCurrentId(saved.id)
      setDocumentStatus(saved.status)
      setDetails(saved.details)
      setItems(saved.items)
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
    if (
      !window.confirm(
        `Issue this ${documentKind === 'proforma' ? 'proforma' : 'invoice'}? This permanently assigns its sequential number and locks the document.`,
      )
    )
      return
    setIsIssuing(true)
    setStorageError('')
    try {
      const ensuredDetails: InvoiceDetails = {
        ...details,
        companyName: details.companyName.trim() || businessSettings.companyName.trim() || 'Business',
        customerName:
          details.customerName.trim() ||
          details.customFields?.customer_name?.trim() ||
          details.customFields?.client_name?.trim() ||
          'Customer',
      }
      const issued = await window.pointOne.issueInvoice({
        ...(currentId ? { id: currentId } : {}),
        kind: documentKind,
        templateId: previewMode === 'template' && matchingTemplate ? matchingTemplate.id : null,
        details: ensuredDetails,
        items,
      })
      setCurrentId(issued.id)
      setDocumentStatus(issued.status)
      setDetails(issued.details)
      setItems(issued.items)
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

  const canExport = Boolean(
    (details?.companyName?.trim() || businessSettings.companyName.trim() || previewMode === 'template') &&
      (details?.customerName?.trim() ||
        (details?.customFields &&
          (details.customFields.customer_name?.trim() ||
            details.customFields.client_name?.trim() ||
            Object.values(details.customFields).some((v) => v.trim()))) ||
        previewMode === 'template') &&
      items.length &&
      items.every(
        (item) =>
          (item.description.trim() ||
            (item.customColumns && Object.values(item.customColumns).some((v) => v.trim())) ||
            previewMode === 'template') &&
          Number(item.quantity) > 0 &&
          item.unitPrice.trim() !== '' &&
          Number(item.unitPrice) >= 0,
      ) &&
      Number(details?.taxRate) >= 0 &&
      Number(details?.taxRate) <= 100,
  )

  const canSave = Boolean(
    canExport && isDirty && !isSaving && !isIssuing && documentStatus === 'draft',
  )
  const isLocked = documentStatus !== 'draft'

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
        matchingTemplate={matchingTemplate}
        templateContent={matchingTemplate ? templateContents[matchingTemplate.id] || null : null}
        templateLoading={templateLoading}
        previewMode={previewMode}
        onChangePreviewMode={setPreviewMode}
        companyLogo={businessSettings.companyLogo}
        companyLogoScale={businessSettings.companyLogoScale}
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
        onReturnToWorkspace={returnToWorkspace}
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
        onNavigateTemplates={() => void navigateWithSettingsGuard(() => setActiveView('templates'))}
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
          {activeView === 'templates' ? (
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
              onDeleteDraft={(doc) => void deleteDraft(doc)}
            />
          ) : activeView === 'settings' ? (
            <SettingsView
              settingsForm={settingsForm}
              settingsError={settingsError}
              settingsMessage={settingsMessage}
              isSavingSettings={isSavingSettings}
              settingsSaveSuccess={settingsSaveSuccess}
              documentDefaultsForm={documentDefaultsForm}
              onChangeSettingsForm={setSettingsForm}
              onChangeDocumentDefaultsForm={setDocumentDefaultsForm}
              onSave={() => void saveBusinessSettings()}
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
              onDeleteDraft={(doc) => void deleteDraft(doc)}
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
            templateContent={historyTemplate ? templateContents[historyTemplate.id] || null : null}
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
