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
} from '../../shared/invoice'
import type { LicenseStatus } from '../../shared/license'

declare global {
  interface Window {
    pointOne: {
      getAppearanceSettings(): Promise<AppearanceSettings>
      saveAppearanceSettings(settings: AppearanceSettings): Promise<AppearanceSettings>
      getBusinessSettings(): Promise<BusinessSettings>
      saveBusinessSettings(settings: BusinessSettings): Promise<BusinessSettings>
      getDocumentDefaults(): Promise<DocumentDefaults>
      saveDocumentDefaults(settings: DocumentDefaults): Promise<DocumentDefaults>
      createDatabaseBackup(passphrase: string): Promise<string | null>
      selectDatabaseBackup(): Promise<{ path: string; fileName: string; encrypted: boolean } | null>
      restoreDatabaseBackup(path: string, passphrase: string): Promise<boolean>
      resetApplication(deleteExportedPdfs: boolean): Promise<{ deletedPdfCount: number; failedPdfCount: number }>
      getOsLockState(): Promise<SecuritySettings & { unlocked: boolean }>
      beginOsLockEnrollment(): Promise<{ challenge: string }>
      beginOsLockEnrollmentProof(credential: { credentialId: string; publicKey: string; algorithm: number }): Promise<{ challenge: string }>
      completeOsLockEnrollment(data: any): Promise<SecuritySettings>
      beginOsLockUnlock(): Promise<{ challenge: string; credentialId: string } | null>
      completeOsLockUnlock(assertion: OsLockCredentialAssertion): Promise<boolean>
      lockApp(): Promise<boolean>
      disableOsLock(): Promise<SecuritySettings>
      onSecurityLocked(callback: () => void): () => void
      getLicenseStatus(): Promise<LicenseStatus>
      getMachineFingerprint(): Promise<string>
      activateLicense(key: string): Promise<LicenseStatus>
      importOfflineLicense(input: unknown): Promise<LicenseStatus>
      refreshLicense(): Promise<LicenseStatus>
      deactivateLicense(): Promise<void>
      listInvoices(): Promise<SavedInvoice[]>
      saveInvoice(input: InvoiceDraftInput): Promise<SavedInvoice>
      issueInvoice(input: InvoiceDraftInput): Promise<SavedInvoice>
      deleteDraft(id: string): Promise<void>
      voidInvoice(id: string, reason: string): Promise<SavedInvoice>
      exportPdf(id: string): Promise<SavedInvoice | null>
      revealPdf(id: string): Promise<void>
      listTemplates(): Promise<DocumentTemplate[]>
      getTemplateContent(id: string): Promise<DocumentTemplateContent | null>
      getTemplateVersionContent(versionId: string): Promise<DocumentTemplateContent | null>
      saveTemplate(input: { id?: string; kind: TemplateKind; name: string; fileName: string; mimeType: string; dataUrl: string }): Promise<DocumentTemplate & { dataUrl?: string }>
      deleteTemplate(id: string): Promise<boolean>
      selectTemplateFile(): Promise<{ fileName: string; mimeType: string; dataUrl: string; sizeBytes: number } | null>
      runTemplateOcr(id: string): Promise<TemplateOcrResult>
      saveTemplateLayout(id: string, layoutPlan: any): Promise<boolean>
      checkLocalAiStatus(): Promise<{ available: boolean; models: string[] }>
      runLocalAiMapping(id: string): Promise<any>
      exportDetectionImage(fileName: string, dataUrl: string): Promise<string | null>
    }
  }
}

export {}
