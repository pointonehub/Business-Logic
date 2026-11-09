import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type StoreLicenseInfo = { valid: boolean; isTrial?: boolean; reason?: string }

/**
 * Resolves the Microsoft Store entitlement for the running package.
 *
 * A fully packaged Store build is paired with a small native helper
 * (`store-license-helper.exe`) that reads the Windows Store license through
 * WinRT and prints a single line of JSON: `{"isActive":true,"isTrial":false}`.
 *
 * The helper is built separately (see `tools/store-license-helper`). Until it
 * is present, the provider falls back to Electron's `process.windowsStore`
 * flag: a signed MSIX that was installed through the Store implies a valid
 * paid entitlement for a paid listing.
 */
export function resolveStoreLicense(): StoreLicenseInfo {
  const windowsStore = (process as unknown as { windowsStore?: boolean }).windowsStore
  if (windowsStore !== true) {
    return { valid: false, reason: 'This copy was not installed through the Microsoft Store.' }
  }

  const helperCandidates = typeof process.resourcesPath === 'string'
    ? [
        join(process.resourcesPath, 'store-license-helper.exe'),
        join(process.resourcesPath, 'resources', 'store-license-helper.exe'),
      ]
    : []
  for (const helper of helperCandidates) {
    if (!existsSync(helper)) continue
    try {
      const output = execFileSync(helper, { encoding: 'utf8', timeout: 5000 }).trim()
      const parsed = JSON.parse(output) as { isActive?: boolean; isTrial?: boolean; error?: string }
      if (typeof parsed.error === 'string' && parsed.error) return { valid: false, reason: parsed.error }
      if (parsed.isActive !== true) return { valid: false, reason: 'This app is not licensed through the Microsoft Store.' }
      return { valid: true, isTrial: parsed.isTrial === true }
    } catch {
      // Fall through to the windowsStore fallback below.
    }
  }

  return { valid: true, isTrial: false }
}
