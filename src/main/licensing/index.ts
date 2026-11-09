import type { SafeStorage } from 'electron'
import type { LicenseStatus, OfflineLicenseFile } from '../../shared/license'
import { detectChannel } from './channel'
import { machineFingerprint } from './fingerprint'
import { getLicensePublicKey } from './public-key'
import { canonicalizeLicensePayload, verifyOfflineLicense } from './offline-crypto'
import {
  clearStoredLicense,
  loadStoredLicense,
  saveStoredLicense,
  type StoredLicense,
  type StoredLemonsqueezyLicense,
  type StoredOfflineLicense,
} from './license-store'
import {
  activateLemonsqueezyKey,
  deactivateLemonsqueezyInstance,
  validateLemonsqueezyInstance,
} from './lemonsqueezy'
import { resolveStoreLicense } from './store-provider'

export type LicenseManager = {
  getChannel(): 'direct' | 'store'
  getFingerprint(): string
  getStatus(): LicenseStatus
  activateLemonsqueezy(key: string): Promise<LicenseStatus>
  importOfflineLicense(input: unknown): Promise<LicenseStatus>
  refresh(): Promise<LicenseStatus>
  deactivate(): Promise<void>
}

function lemonsqueezyIsActive(record: StoredLemonsqueezyLicense, now: number): boolean {
  if (record.status !== 'active') return false
  if (record.expiresAt) {
    const expires = Date.parse(record.expiresAt)
    if (!Number.isFinite(expires) || expires <= now) return false
  }
  return true
}

function decodeActivationCode(code: string): unknown {
  const trimmed = code.trim()
  // A raw JSON license file pasted verbatim.
  if (trimmed.startsWith('{')) return JSON.parse(trimmed)
  // A compact base64/base64url activation code.
  try {
    return JSON.parse(Buffer.from(trimmed, 'base64').toString('utf8'))
  } catch {
    try {
      return JSON.parse(Buffer.from(trimmed, 'base64url').toString('utf8'))
    } catch {
      throw new Error('This license code is not in a recognized format.')
    }
  }
}

export function createLicenseManager(userDataPath: string, safeStorage: SafeStorage): LicenseManager {
  let stored: StoredLicense | null = loadStoredLicense(userDataPath, safeStorage)

  const persist = (record: StoredLicense): void => {
    stored = record
    saveStoredLicense(userDataPath, safeStorage, record)
  }

  const clear = (): void => {
    stored = null
    clearStoredLicense(userDataPath)
  }

  const offlineStatus = (): LicenseStatus => {
    const fingerprint = machineFingerprint()
    const channel = detectChannel()
    const record = stored && stored.source === 'offline' ? stored : null
    if (!record) {
      return { source: 'none', valid: false, channel, fingerprint, message: 'This application is not activated.' }
    }
    const file: OfflineLicenseFile = { schema: 'point-one-license', version: 1, payload: record.payload, signature: record.signature }
    const result = verifyOfflineLicense(file, getLicensePublicKey(), fingerprint)
    if (!result.valid) {
      return { source: 'offline', valid: false, channel, fingerprint, message: result.reason }
    }
    return {
      source: 'offline',
      valid: true,
      channel,
      fingerprint,
      licenseId: result.payload.licenseId,
      customerName: result.payload.customerName,
      customerEmail: result.payload.customerEmail,
      licensedAt: result.payload.issuedAt,
      expiresAt: result.payload.expiresAt,
    }
  }

  const lemonsqueezyStatus = (networkMessage?: string): LicenseStatus => {
    const fingerprint = machineFingerprint()
    const channel = detectChannel()
    const record = stored && stored.source === 'lemonsqueezy' ? stored : null
    if (!record) {
      return { source: 'none', valid: false, channel, fingerprint, message: 'This application is not activated.' }
    }
    const valid = lemonsqueezyIsActive(record, Date.now())
    return {
      source: 'lemonsqueezy',
      valid,
      channel,
      fingerprint,
      licenseId: record.licenseId || undefined,
      customerName: record.customerName || undefined,
      customerEmail: record.customerEmail || undefined,
      licensedAt: record.activatedAt,
      expiresAt: record.expiresAt,
      message: valid ? networkMessage : 'This license is no longer valid.',
    }
  }

  const storeStatus = (): LicenseStatus => {
    const fingerprint = machineFingerprint()
    const channel = detectChannel()
    const info = resolveStoreLicense()
    const record = stored && stored.source === 'store' ? stored : null
    if (!info.valid) {
      return { source: 'store', valid: false, channel, fingerprint, message: info.reason }
    }
    return {
      source: 'store',
      valid: true,
      channel,
      fingerprint,
      licensedAt: record?.activatedAt,
      expiresAt: null,
    }
  }

  const getStatus = (): LicenseStatus => {
    if (detectChannel() === 'store') return storeStatus()
    if (stored?.source === 'offline') return offlineStatus()
    if (stored?.source === 'lemonsqueezy') return lemonsqueezyStatus()
    return { source: 'none', valid: false, channel: detectChannel(), fingerprint: machineFingerprint(), message: 'This application is not activated.' }
  }

  return {
    getChannel: () => detectChannel(),
    getFingerprint: () => machineFingerprint(),

    getStatus,

    async activateLemonsqueezy(key: string): Promise<LicenseStatus> {
      const normalized = typeof key === 'string' ? key.trim() : ''
      if (!normalized) throw new Error('Enter your license key.')
      const instanceName = machineFingerprint()
      const activation = await activateLemonsqueezyKey(normalized, instanceName)
      const record: StoredLemonsqueezyLicense = {
        source: 'lemonsqueezy',
        licenseKey: normalized,
        instanceId: activation.instanceId,
        instanceName,
        licenseId: activation.licenseId,
        status: activation.status,
        customerName: activation.customerName,
        customerEmail: activation.customerEmail,
        expiresAt: activation.expiresAt,
        activatedAt: new Date().toISOString(),
        lastValidatedAt: new Date().toISOString(),
      }
      persist(record)
      return lemonsqueezyStatus()
    },

    async importOfflineLicense(input: unknown): Promise<LicenseStatus> {
      let file: unknown = input
      if (typeof input === 'string') {
        file = decodeActivationCode(input)
      }
      if (file && typeof file === 'object') {
        // Accept a pasted file that wraps the license under a `license` key.
        const wrapped = file as { license?: unknown }
        if (wrapped.license) file = wrapped.license
      }
      const result = verifyOfflineLicense(file, getLicensePublicKey(), machineFingerprint())
      if (!result.valid) throw new Error(result.reason)
      const fileShape = file as OfflineLicenseFile
      const record: StoredOfflineLicense = {
        source: 'offline',
        payload: result.payload,
        signature: fileShape.signature,
        importedAt: new Date().toISOString(),
      }
      persist(record)
      return offlineStatus()
    },

    async refresh(): Promise<LicenseStatus> {
      if (detectChannel() === 'store') {
        const info = resolveStoreLicense()
        if (info.valid && stored?.source === 'store') {
          persist({ ...stored, lastValidatedAt: new Date().toISOString() })
        }
        return storeStatus()
      }
      if (stored?.source === 'offline') return offlineStatus()
      if (stored?.source === 'lemonsqueezy') {
        try {
          const validation = await validateLemonsqueezyInstance(stored.licenseKey, stored.instanceId)
          persist({
            ...stored,
            status: validation.status,
            expiresAt: validation.expiresAt,
            lastValidatedAt: new Date().toISOString(),
          })
          return lemonsqueezyStatus()
        } catch (error) {
          const message = error instanceof Error ? error.message : ''
          if (/no longer valid|invalid/i.test(message)) {
            persist({ ...stored, status: 'invalid' })
            return lemonsqueezyStatus()
          }
          return lemonsqueezyStatus('Could not reach the license server. Continuing offline.')
        }
      }
      return getStatus()
    },

    async deactivate(): Promise<void> {
      if (detectChannel() === 'store') {
        throw new Error('This license is managed by the Microsoft Store and cannot be deactivated here.')
      }
      if (stored?.source === 'lemonsqueezy') {
        await deactivateLemonsqueezyInstance(stored.licenseKey, stored.instanceId)
        clear()
        return
      }
      if (stored?.source === 'offline') {
        clear()
        return
      }
    },
  }
}

export { canonicalizeLicensePayload }
