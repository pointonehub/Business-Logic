import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SafeStorage } from 'electron'
import type { OfflineLicensePayload } from '../../shared/license'

const licenseFileName = 'license.json'

export type StoredOfflineLicense = {
  source: 'offline'
  payload: OfflineLicensePayload
  signature: string
  importedAt: string
}

export type StoredLemonsqueezyLicense = {
  source: 'lemonsqueezy'
  licenseKey: string
  instanceId: string
  instanceName: string
  licenseId: string
  status: string
  customerName: string
  customerEmail: string
  expiresAt: string | null
  activatedAt: string
  lastValidatedAt: string
}

export type StoredStoreLicense = {
  source: 'store'
  activatedAt: string
  lastValidatedAt: string
}

export type StoredLicense = StoredOfflineLicense | StoredLemonsqueezyLicense | StoredStoreLicense

export function loadStoredLicense(userDataPath: string, safeStorage: SafeStorage): StoredLicense | null {
  const path = join(userDataPath, licenseFileName)
  if (!existsSync(path)) return null
  if (!safeStorage.isEncryptionAvailable()) return null
  try {
    const json = safeStorage.decryptString(readFileSync(path))
    const parsed = JSON.parse(json) as StoredLicense
    if (!parsed || typeof parsed !== 'object' || typeof parsed.source !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

export function saveStoredLicense(userDataPath: string, safeStorage: SafeStorage, license: StoredLicense): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure credential storage is unavailable, so the license could not be saved.')
  }
  mkdirSync(userDataPath, { recursive: true })
  const path = join(userDataPath, licenseFileName)
  writeFileSync(path, safeStorage.encryptString(JSON.stringify(license)))
}

export function clearStoredLicense(userDataPath: string): void {
  const path = join(userDataPath, licenseFileName)
  rmSync(path, { force: true })
}
