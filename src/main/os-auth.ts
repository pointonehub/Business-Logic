import { createHash, createPublicKey, timingSafeEqual, verify as verifySignature } from 'node:crypto'

export type OsCredentialAssertion = {
  id: string
  rawId: string
  response: { clientDataJSON: string; authenticatorData: string; signature: string }
}

export type OsEnrollmentData = {
  credentialId: string
  publicKey: string
  algorithm: number
  clientDataJSON: string
  authenticatorData?: string
}

export function verifyOsEnrollment(
  enrollment: OsEnrollmentData,
  expectedChallenge: string,
  expectedOrigin: string,
): { signatureCount: number } {
  const decode = (value: string): Buffer => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
      throw new Error('The operating system returned invalid sign-in data.')
    }
    return Buffer.from(value, 'base64url')
  }
  const same = (left: Buffer, right: Buffer) => left.length === right.length && timingSafeEqual(left, right)

  if (enrollment.algorithm !== -7 && enrollment.algorithm !== -257) {
    throw new Error('This device sign-in method is not supported.')
  }

  const clientDataBytes = decode(enrollment.clientDataJSON)
  const clientData = JSON.parse(clientDataBytes.toString('utf8')) as {
    type?: string
    challenge?: string
    origin?: string
  }
  if (
    clientData.type !== 'webauthn.create' ||
    clientData.challenge !== expectedChallenge ||
    clientData.origin !== expectedOrigin
  ) {
    throw new Error('The operating system setup could not be verified. Try again.')
  }

  try {
    createPublicKey({ key: decode(enrollment.publicKey), format: 'der', type: 'spki' })
  } catch {
    throw new Error('The device sign-in key could not be read. Please set it up again.')
  }

  let signatureCount = 0
  if (enrollment.authenticatorData) {
    const authData = decode(enrollment.authenticatorData)
    if (authData.length >= 37) {
      const rpIdHash = createHash('sha256').update('localhost').digest()
      if (!same(authData.subarray(0, 32), rpIdHash)) {
        throw new Error('The setup was issued for a different application.')
      }
      const flags = authData[32]
      if ((flags & 0x01) === 0 || (flags & 0x04) === 0) {
        throw new Error('Confirm your identity using your device sign-in method.')
      }
      signatureCount = authData.readUInt32BE(33)
    }
  }

  return { signatureCount }
}

export function verifyOsCredentialAssertion(
  assertion: OsCredentialAssertion,
  credentialId: string,
  publicKey: string,
  algorithm: number,
  expectedChallenge: string,
  expectedOrigin: string,
): { signatureCount: number } {
  const decode = (value: string): Buffer => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('The operating system returned invalid sign-in data.')
    return Buffer.from(value, 'base64url')
  }
  const same = (left: Buffer, right: Buffer) => left.length === right.length && timingSafeEqual(left, right)
  const storedId = decode(credentialId)
  if (!same(decode(assertion.rawId), storedId) || assertion.id !== credentialId) throw new Error('This device sign-in does not match the registered account.')

  const clientDataBytes = decode(assertion.response.clientDataJSON)
  const clientData = JSON.parse(clientDataBytes.toString('utf8')) as { type?: string; challenge?: string; origin?: string }
  if (clientData.type !== 'webauthn.get' || clientData.challenge !== expectedChallenge || clientData.origin !== expectedOrigin) throw new Error('The operating system sign-in could not be verified. Try again.')

  const authenticatorData = decode(assertion.response.authenticatorData)
  if (authenticatorData.length < 37) throw new Error('The operating system returned incomplete sign-in data.')
  const rpIdHash = createHash('sha256').update('localhost').digest()
  if (!same(authenticatorData.subarray(0, 32), rpIdHash)) throw new Error('The sign-in was issued for a different application.')
  const flags = authenticatorData[32]
  if ((flags & 0x01) === 0 || (flags & 0x04) === 0) throw new Error('Confirm your identity using your device sign-in method.')

  const signedData = Buffer.concat([authenticatorData, createHash('sha256').update(clientDataBytes).digest()])
  if (algorithm !== -7 && algorithm !== -257) throw new Error('This device sign-in method is not supported.')
  // WebAuthn's getPublicKey() returns DER-encoded SubjectPublicKeyInfo. Passing
  // the raw Buffer to crypto.verify() makes Node interpret it as PEM, causing
  // OpenSSL's no-start-line error during enrollment proof verification.
  let key
  try {
    key = createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' })
  } catch {
    throw new Error('The device sign-in key could not be read. Please set it up again.')
  }
  if (!verifySignature('sha256', signedData, key, decode(assertion.response.signature))) throw new Error('The operating system sign-in could not be verified. Try again.')
  return { signatureCount: authenticatorData.readUInt32BE(33) }
}
