import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { createReadStream, createWriteStream, closeSync, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import { appendFile, writeFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

const magic = Buffer.from('P1BKUP01', 'ascii')
const saltLength = 16
const ivLength = 12
const tagLength = 16
const headerLength = magic.length + saltLength + ivLength
const minimumCiphertextLength = 100
const scryptOptions = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export function validateBackupPassphrase(passphrase: unknown): asserts passphrase is string {
  if (typeof passphrase !== 'string' || Array.from(passphrase).length < 12 || Array.from(passphrase).length > 1024 || Buffer.byteLength(passphrase, 'utf8') > 4096) {
    throw new Error('Use a backup passphrase with at least 12 characters.')
  }
}

function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(passphrase, salt, 32, scryptOptions, (error, key) => error ? reject(error) : resolve(key as Buffer))
  })
}

export async function encryptBackupFile(sourcePath: string, destinationPath: string, passphrase: unknown): Promise<void> {
  validateBackupPassphrase(passphrase)
  const salt = randomBytes(saltLength)
  const iv = randomBytes(ivLength)
  const key = await deriveKey(passphrase, salt)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: tagLength })
  const authenticatedHeader = Buffer.concat([magic, salt, iv])
  cipher.setAAD(authenticatedHeader)
  const temporaryPath = `${destinationPath}.${randomBytes(8).toString('hex')}.tmp`
  try {
    await writeFile(temporaryPath, authenticatedHeader, { flag: 'wx' })
    await pipeline(createReadStream(sourcePath), cipher, createWriteStream(temporaryPath, { flags: 'a' }))
    await appendFile(temporaryPath, cipher.getAuthTag())
    renameSync(temporaryPath, destinationPath)
  } catch (error) {
    rmSync(temporaryPath, { force: true })
    throw error
  } finally {
    key.fill(0)
  }
}

export async function decryptBackupFile(sourcePath: string, destinationPath: string, passphrase: unknown): Promise<void> {
  validateBackupPassphrase(passphrase)
  const fileSize = statSync(sourcePath).size
  if (fileSize < headerLength + tagLength + minimumCiphertextLength) throw new Error('This encrypted backup file is incomplete or invalid.')

  const fd = openSync(sourcePath, 'r')
  const header = Buffer.alloc(headerLength)
  const tag = Buffer.alloc(tagLength)
  try {
    if (readSync(fd, header, 0, headerLength, 0) !== headerLength || !header.subarray(0, magic.length).equals(magic)) {
      throw new Error('This is not a supported Point One encrypted backup.')
    }
    if (readSync(fd, tag, 0, tagLength, fileSize - tagLength) !== tagLength) throw new Error('This encrypted backup file is incomplete or invalid.')
  } finally {
    closeSync(fd)
  }

  const salt = header.subarray(magic.length, magic.length + saltLength)
  const iv = header.subarray(magic.length + saltLength, headerLength)
  const key = await deriveKey(passphrase, salt)
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: tagLength })
  decipher.setAAD(header)
  decipher.setAuthTag(tag)
  try {
    await pipeline(createReadStream(sourcePath, { start: headerLength, end: fileSize - tagLength - 1 }), decipher, createWriteStream(destinationPath, { flags: 'wx' }))
  } catch {
    rmSync(destinationPath, { force: true })
    throw new Error('Could not decrypt this backup. Check the passphrase and make sure the file is complete and unchanged.')
  } finally {
    key.fill(0)
  }
}
