import { verify as verifySignature, type KeyObject } from 'node:crypto'
import { LICENSE_PRODUCT, LICENSE_SCHEMA, type OfflineLicenseFile, type OfflineLicensePayload } from '../../shared/license'

/**
 * Canonical serialization signed by the license generator. The field order is
 * fixed so both the generator and the verifier produce identical bytes.
 */
export function canonicalizeLicensePayload(payload: OfflineLicensePayload): string {
  return JSON.stringify([
    payload.product,
    payload.licenseId,
    payload.customerName,
    payload.customerEmail,
    payload.issuedAt,
    payload.expiresAt,
    payload.machineFingerprint,
    [...payload.features].sort(),
  ])
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export type OfflineVerificationResult =
  | { valid: true; payload: OfflineLicensePayload }
  | { valid: false; reason: string }

export function verifyOfflineLicense(
  input: unknown,
  publicKey: KeyObject,
  fingerprint: string,
  now: number = Date.now(),
): OfflineVerificationResult {
  if (!isRecord(input)) return { valid: false, reason: 'This license file is not readable.' }
  if (input.schema !== LICENSE_SCHEMA) return { valid: false, reason: 'This file is not a Point One license.' }
  if (input.version !== 1) return { valid: false, reason: 'This license was created by an unsupported version.' }

  const payload = input.payload
  const signature = input.signature
  if (!isRecord(payload)) return { valid: false, reason: 'This license is missing its license data.' }
  if (typeof signature !== 'string' || !signature) return { valid: false, reason: 'This license is missing its signature.' }

  const normalized: OfflineLicensePayload = {
    product: typeof payload.product === 'string' ? payload.product : '',
    licenseId: typeof payload.licenseId === 'string' ? payload.licenseId : '',
    customerName: typeof payload.customerName === 'string' ? payload.customerName : '',
    customerEmail: typeof payload.customerEmail === 'string' ? payload.customerEmail : '',
    issuedAt: typeof payload.issuedAt === 'string' ? payload.issuedAt : '',
    expiresAt: typeof payload.expiresAt === 'string' ? payload.expiresAt : null,
    machineFingerprint: typeof payload.machineFingerprint === 'string' ? payload.machineFingerprint : null,
    features: Array.isArray(payload.features) ? payload.features.filter((f): f is string => typeof f === 'string') : [],
  }

  if (normalized.product !== LICENSE_PRODUCT) {
    return { valid: false, reason: 'This license belongs to a different application.' }
  }
  if (!normalized.licenseId || !normalized.customerName) {
    return { valid: false, reason: 'This license is incomplete.' }
  }

  let signatureOk = false
  try {
    signatureOk = verifySignature(
      null,
      Buffer.from(canonicalizeLicensePayload(normalized), 'utf8'),
      publicKey,
      Buffer.from(signature, 'base64'),
    )
  } catch {
    signatureOk = false
  }
  if (!signatureOk) return { valid: false, reason: 'This license signature is invalid. The file may be damaged or altered.' }

  if (normalized.expiresAt) {
    const expires = Date.parse(normalized.expiresAt)
    if (!Number.isFinite(expires)) return { valid: false, reason: 'This license has an invalid expiry date.' }
    if (expires <= now) return { valid: false, reason: 'This license has expired.' }
  }

  if (normalized.machineFingerprint && normalized.machineFingerprint !== fingerprint) {
    return { valid: false, reason: 'This license is bound to a different computer.' }
  }

  return { valid: true, payload: normalized }
}
