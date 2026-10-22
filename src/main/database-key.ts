import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SafeStorage } from 'electron'

const keyFileName = 'database-key.bin'

export function loadOrCreateDatabaseKey(safeStorage: SafeStorage, userDataPath: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('This computer’s secure credential storage is unavailable, so Point One cannot safely open its database.')
  }
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw new Error('Secure credential storage is not available in this Linux session. Sign in to a supported desktop key store and reopen Point One.')
  }

  mkdirSync(userDataPath, { recursive: true })
  const keyPath = join(userDataPath, keyFileName)
  if (existsSync(keyPath)) {
    try {
      const key = safeStorage.decryptString(readFileSync(keyPath))
      if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('The stored key has an invalid format.')
      return key.toLowerCase()
    } catch {
      throw new Error('Point One could not unlock its protected database key. The key file may be damaged or belongs to another computer account. Restore a recent encrypted backup if needed.')
    }
  }

  const databasePath = join(userDataPath, 'point-one-invoices.sqlite3')
  if (existsSync(databasePath) && statSync(databasePath).size >= 16) {
    const fd = openSync(databasePath, 'r')
    const header = Buffer.alloc(16)
    let isPlaintext = false
    try { isPlaintext = readSync(fd, header, 0, 16, 0) === 16 && header.toString('ascii') === 'SQLite format 3\u0000' }
    finally { closeSync(fd) }
    if (!isPlaintext) throw new Error('The protected database key is missing. Point One will not replace it automatically because that would lock you out of existing data. Restore a recent encrypted backup or recover the original key file.')
  }

  const key = randomBytes(32).toString('hex')
  const protectedKey = safeStorage.encryptString(key)
  try {
    writeFileSync(keyPath, protectedKey, { flag: 'wx' })
    return key
  } catch (error) {
    if (existsSync(keyPath)) {
      try {
        const existingKey = safeStorage.decryptString(readFileSync(keyPath))
        if (/^[a-f0-9]{64}$/i.test(existingKey)) return existingKey.toLowerCase()
      } catch { /* report the original storage failure below */ }
    }
    throw new Error(`Point One could not save its protected database key. Check that this computer has free disk space and try again. ${error instanceof Error ? error.message : ''}`)
  }
}
