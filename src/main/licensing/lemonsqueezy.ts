import type { LemonsqueezyActivation } from '../../shared/license'

const LS_API_BASE = 'https://api.lemonsqueezy.com/v1'

function apiBase(): string {
  return process.env.POINT_ONE_LEMON_SQUEEZY_BASE || LS_API_BASE
}

type LsLicenseObject = {
  id?: number | string
  status?: string
  key?: string
  activation_limit?: number
  activation_usage?: number
  expires_at?: string | null
  customer_name?: string
  customer_email?: string
}

type LsActivateResponse = {
  activated?: boolean
  error?: string | null
  license_key?: LsLicenseObject
  instance?: { id?: string; name?: string }
}

function parseActivationResponse(json: unknown): LemonsqueezyActivation | null {
  if (!json || typeof json !== 'object') return null
  const body = json as LsActivateResponse
  const license = body.license_key
  if (body.activated !== true || !license || typeof license.key !== 'string') {
    return null
  }
  return {
    activated: true,
    error: null,
    licenseId: String(license.id ?? ''),
    status: typeof license.status === 'string' ? license.status : 'active',
    activationLimit: typeof license.activation_limit === 'number' ? license.activation_limit : 0,
    activationUsage: typeof license.activation_usage === 'number' ? license.activation_usage : 0,
    expiresAt: typeof license.expires_at === 'string' ? license.expires_at : null,
    customerName: typeof license.customer_name === 'string' ? license.customer_name : '',
    customerEmail: typeof license.customer_email === 'string' ? license.customer_email : '',
    instanceId: typeof body.instance?.id === 'string' ? body.instance.id : '',
    instanceName: typeof body.instance?.name === 'string' ? body.instance.name : '',
  }
}

async function post(path: string, body: Record<string, string>): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach the license server. Check your internet connection and try again.')
  }
  let json: unknown = null
  try {
    json = await response.json()
  } catch {
    json = null
  }
  if (!response.ok) {
    const message = json && typeof json === 'object' ? (json as { error?: string }).error : undefined
    throw new Error(message || `The license server returned an error (${response.status}).`)
  }
  return json
}

export async function activateLemonsqueezyKey(licenseKey: string, instanceName: string): Promise<LemonsqueezyActivation> {
  const json = await post('/licenses/activate', { license_key: licenseKey, instance_name: instanceName })
  const activation = parseActivationResponse(json)
  if (!activation) {
    const message = json && typeof json === 'object' ? (json as { error?: string }).error : undefined
    throw new Error(message || 'This license key could not be activated.')
  }
  return activation
}

export async function validateLemonsqueezyInstance(licenseKey: string, instanceId: string): Promise<{ valid: boolean; status: string; expiresAt: string | null }> {
  const json = await post('/licenses/validate', { license_key: licenseKey, instance_id: instanceId })
  const body = (json && typeof json === 'object' ? json : {}) as { valid?: boolean; error?: string; license_key?: LsLicenseObject }
  if (body.valid !== true) {
    throw new Error(body.error || 'This license is no longer valid.')
  }
  return {
    valid: true,
    status: typeof body.license_key?.status === 'string' ? body.license_key.status : 'active',
    expiresAt: typeof body.license_key?.expires_at === 'string' ? body.license_key.expires_at : null,
  }
}

export async function deactivateLemonsqueezyInstance(licenseKey: string, instanceId: string): Promise<void> {
  try {
    await post('/licenses/deactivate', { license_key: licenseKey, instance_id: instanceId })
  } catch {
    // Best effort: deactivation should not block the user from clearing their license.
  }
}
