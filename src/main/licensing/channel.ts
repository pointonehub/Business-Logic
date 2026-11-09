import type { LicenseChannel } from '../../shared/license'

/**
 * Determines the active distribution channel at runtime.
 *
 * - A Microsoft Store build runs as a signed MSIX package. Electron sets
 *   `process.windowsStore` to true in that context.
 * - A direct build is everything else (NSIS, portable, or development).
 *
 * The environment override exists so CI and tests can force a channel without
 * requiring a signed MSIX package.
 */
export function detectChannel(): LicenseChannel {
  if (process.env.POINT_ONE_CHANNEL === 'store') return 'store'
  const windowsStore = (process as unknown as { windowsStore?: boolean }).windowsStore
  if (windowsStore === true) return 'store'
  return 'direct'
}
