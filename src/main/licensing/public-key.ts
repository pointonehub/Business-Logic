import { createPublicKey, type KeyObject } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/**
 * Development-only public key. Real licenses issued by the operator are
 * verified against the key configured via environment or the bundled
 * resource; see `getLicensePublicKey`. This fallback only exists so the
 * direct build has a deterministic key when none is configured (e.g. during
 * development). Replace it before shipping by running the license generator's
 * `generate-keypair` command.
 */
const DEV_PUBLIC_KEY_B64 = 'MCowBQYDK2VwAyEAp584x+S6thvjk/7DMEhVdpojKziK7ir86UN7q1yJ+wI='

let cached: KeyObject | null = null

function resourceKeyPaths(): string[] {
  const candidates: string[] = []
  try {
    candidates.push(join(process.resourcesPath, 'license-public-key.pem'))
    candidates.push(join(app.getAppPath(), 'resources', 'license-public-key.pem'))
  } catch {
    // Ignore: app/resource paths may be unavailable early.
  }
  return candidates
}

export function getLicensePublicKey(): KeyObject {
  if (cached) return cached

  const envKey = process.env.POINT_ONE_LICENSE_PUBLIC_KEY
  if (envKey && envKey.trim()) {
    cached = createPublicKey({ key: Buffer.from(envKey.trim(), 'base64'), format: 'der', type: 'spki' })
    return cached
  }

  for (const path of resourceKeyPaths()) {
    if (existsSync(path)) {
      try {
        cached = createPublicKey(readFileSync(path))
        return cached
      } catch {
        // Fall through to the development key.
      }
    }
  }

  cached = createPublicKey({ key: Buffer.from(DEV_PUBLIC_KEY_B64, 'base64'), format: 'der', type: 'spki' })
  return cached
}
