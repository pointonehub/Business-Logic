import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppearanceSettings,
  BusinessSettings,
  DocumentDefaults,
  DocumentTemplate,
  DocumentTemplateContent,
  InvoiceDraftInput,
  OsLockCredentialAssertion,
  SavedInvoice,
  SecuritySettings,
  TemplateKind,
  TemplateOcrResult,
} from '../shared/invoice'

contextBridge.exposeInMainWorld('pointOne', {
  getAppearanceSettings: (): Promise<AppearanceSettings> => ipcRenderer.invoke('settings:get-appearance'),
  saveAppearanceSettings: (settings: AppearanceSettings): Promise<AppearanceSettings> => ipcRenderer.invoke('settings:save-appearance', settings),
  getBusinessSettings: (): Promise<BusinessSettings> => ipcRenderer.invoke('settings:get-business'),
  saveBusinessSettings: (settings: BusinessSettings): Promise<BusinessSettings> => ipcRenderer.invoke('settings:save-business', settings),
  getDocumentDefaults: (): Promise<DocumentDefaults> => ipcRenderer.invoke('settings:get-document-defaults'),
  saveDocumentDefaults: (settings: DocumentDefaults): Promise<DocumentDefaults> => ipcRenderer.invoke('settings:save-document-defaults', settings),
  createDatabaseBackup: (passphrase: string): Promise<string | null> => ipcRenderer.invoke('data:create-backup', passphrase),
  selectDatabaseBackup: (): Promise<{ path: string; fileName: string; encrypted: boolean } | null> => ipcRenderer.invoke('data:select-backup'),
  restoreDatabaseBackup: (path: string, passphrase: string): Promise<boolean> => ipcRenderer.invoke('data:restore-backup', path, passphrase),
  resetApplication: (deleteExportedPdfs: boolean): Promise<{ deletedPdfCount: number; failedPdfCount: number }> => ipcRenderer.invoke('data:reset', deleteExportedPdfs),
  getOsLockState: (): Promise<SecuritySettings & { unlocked: boolean }> => ipcRenderer.invoke('security:get-state'),
  beginOsLockEnrollment: (): Promise<{ challenge: string }> => ipcRenderer.invoke('security:begin-enrollment'),
  beginOsLockEnrollmentProof: (credential: { credentialId: string; publicKey: string; algorithm: number }): Promise<{ challenge: string }> => ipcRenderer.invoke('security:begin-enrollment-proof', credential),
  completeOsLockEnrollment: (data: any): Promise<SecuritySettings> => ipcRenderer.invoke('security:complete-enrollment', data),
  beginOsLockUnlock: (): Promise<{ challenge: string; credentialId: string } | null> => ipcRenderer.invoke('security:begin-unlock'),
  completeOsLockUnlock: (assertion: OsLockCredentialAssertion): Promise<boolean> => ipcRenderer.invoke('security:complete-unlock', assertion),
  lockApp: (): Promise<boolean> => ipcRenderer.invoke('security:lock'),
  disableOsLock: (): Promise<SecuritySettings> => ipcRenderer.invoke('security:disable'),
  onSecurityLocked: (callback: () => void): (() => void) => {
    const listener = () => callback()
    ipcRenderer.on('security:locked', listener)
    return () => ipcRenderer.removeListener('security:locked', listener)
  },
  listInvoices: (): Promise<SavedInvoice[]> => ipcRenderer.invoke('invoice:list'),
  saveInvoice: (input: InvoiceDraftInput): Promise<SavedInvoice> => ipcRenderer.invoke('invoice:save', input),
  issueInvoice: (input: InvoiceDraftInput): Promise<SavedInvoice> => ipcRenderer.invoke('invoice:issue', input),
  deleteDraft: (id: string): Promise<void> => ipcRenderer.invoke('invoice:delete-draft', id),
  voidInvoice: (id: string, reason: string): Promise<SavedInvoice> => ipcRenderer.invoke('invoice:void', id, reason),
  exportPdf: (id: string): Promise<SavedInvoice | null> => ipcRenderer.invoke('invoice:export-pdf', id),
  revealPdf: (id: string): Promise<void> => ipcRenderer.invoke('invoice:reveal-pdf', id),
  listTemplates: (): Promise<DocumentTemplate[]> => ipcRenderer.invoke('template:list'),
  getTemplateContent: (id: string): Promise<DocumentTemplateContent | null> => ipcRenderer.invoke('template:get-content', id),
  getTemplateVersionContent: (versionId: string): Promise<DocumentTemplateContent | null> => ipcRenderer.invoke('template:get-version-content', versionId),
  saveTemplate: (input: { id?: string; kind: TemplateKind; name: string; fileName: string; mimeType: string; dataUrl: string }): Promise<DocumentTemplate> => ipcRenderer.invoke('template:save', input),
  deleteTemplate: (id: string): Promise<boolean> => ipcRenderer.invoke('template:delete', id),
  selectTemplateFile: (): Promise<{ fileName: string; mimeType: string; dataUrl: string; sizeBytes: number } | null> => ipcRenderer.invoke('template:select-file'),
  runTemplateOcr: (id: string): Promise<TemplateOcrResult> => ipcRenderer.invoke('template:run-ocr', id),
  saveTemplateLayout: (id: string, layoutPlan: any): Promise<boolean> => ipcRenderer.invoke('template:save-layout', id, layoutPlan),
  checkLocalAiStatus: (): Promise<{ available: boolean; models: string[] }> => ipcRenderer.invoke('ai:check-status'),
  runLocalAiMapping: (id: string): Promise<any> => ipcRenderer.invoke('ai:run-mapping', id),
  exportDetectionImage: (fileName: string, dataUrl: string): Promise<string | null> =>
    ipcRenderer.invoke('template:export-detection-image', fileName, dataUrl),
})
