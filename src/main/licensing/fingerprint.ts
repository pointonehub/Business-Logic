import { createHash } from 'node:crypto'
import { arch, cpus, hostname, platform, totalmem, userInfo } from 'node:os'

/**
 * A stable, best-effort machine fingerprint for license binding.
 *
 * It is intentionally not a hardware secret: it combines stable machine and
 * account attributes so that a license imported on a different machine or by a
 * different user will not match. The encrypted license record is additionally
 * protected by the operating system's secure storage, which already ties the
 * stored activation to this machine account.
 */
export function machineFingerprint(): string {
  let username = ''
  try {
    username = userInfo().username
  } catch {
    username = ''
  }
  let cpuModel = ''
  try {
    cpuModel = cpus()[0]?.model ?? ''
  } catch {
    cpuModel = ''
  }
  const raw = [
    platform(),
    arch(),
    hostname(),
    String(totalmem()),
    cpuModel,
    username,
  ].join('|')
  return createHash('sha256').update(raw).digest('hex').slice(0, 32)
}
