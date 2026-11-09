export type LicenseSource = 'offline' | 'lemonsqueezy' | 'store' | 'none'
export type LicenseChannel = 'direct' | 'store'

/** The resolved license state surfaced to the renderer. */
export type LicenseStatus = {
  source: LicenseSource
  valid: boolean
  channel: LicenseChannel
  fingerprint: string
  licenseId?: string
  customerName?: string
  customerEmail?: string
  licensedAt?: string
  expiresAt?: string | null
  /** Human-readable reason when invalid or needing attention. */
  message?: string
}

export type OfflineLicensePayload = {
  product: string
  licenseId: string
  customerName: string
  customerEmail: string
  issuedAt: string
  /** ISO date or null for a perpetual license. */
  expiresAt: string | null
  /** Optional machine binding. Empty/null means the license is not machine-bound. */
  machineFingerprint: string | null
  features: string[]
}

export type OfflineLicenseFile = {
  schema: 'point-one-license'
  version: 1
  payload: OfflineLicensePayload
  /** base64 Ed25519 signature over the canonical payload. */
  signature: string
}

export const LICENSE_PRODUCT = 'point-one-business-logic'
export const LICENSE_SCHEMA = 'point-one-license'
export const LICENSE_FILE_EXTENSION = 'pol'

/** Lemon Squeezy license result mapped to a common shape. */
export type LemonsqueezyActivation = {
  activated: boolean
  error: string | null
  licenseId: string
  status: string
  activationLimit: number
  activationUsage: number
  expiresAt: string | null
  customerName: string
  customerEmail: string
  instanceId: string
  instanceName: string
}
