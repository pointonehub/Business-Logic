#!/usr/bin/env node
// Point One offline license generator (internal tool).
//
// This tool signs perpetual (or expiring) offline licenses for manual sales.
// The private key must never be shipped with the application. Keep the
// keyring directory out of source control and off the customer machine.
//
// Usage:
//   node license-generator.mjs generate-keypair [--keyring DIR]
//   node license-generator.mjs issue --customer-name "Acme Ltd" --customer-email "a@b.co" [options]
//   node license-generator.mjs verify <fileOrCode> [--keyring DIR]
//
// Options for `issue`:
//   --customer-name   (required)
//   --customer-email  (required)
//   --license-id      (optional; default: generated UUID)
//   --expires         (optional; ISO date YYYY-MM-DD; default: perpetual)
//   --machine         (optional; machine fingerprint to bind the license)
//   --features        (optional; comma-separated)
//   --out             (optional; path to write the .pol file; default prints code only)
//   --keyring         (optional; directory containing private.pem / public.pem)

import { generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const defaultKeyring = process.env.POINT_ONE_KEYRING || join(here, 'keys')

const LICENSE_SCHEMA = 'point-one-license'
const LICENSE_PRODUCT = 'point-one-business-logic'
const LICENSE_VERSION = 1

function canonicalize(payload) {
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

function argValue(args, name) {
  const index = args.indexOf(name)
  if (index === -1 || index + 1 >= args.length) return undefined
  return args[index + 1]
}

function writeKeyring(dir, publicPem, privatePem) {
  mkdirSync(dir, { recursive: true })
  const publicPath = join(dir, 'public.pem')
  const privatePath = join(dir, 'private.pem')
  writeFileSync(publicPath, publicPem)
  writeFileSync(privatePath, privatePem)
  return { publicPath, privatePath }
}

function generateKeypair(args) {
  const keyring = argValue(args, '--keyring') || defaultKeyring
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const publicPem = publicKey.export({ format: 'pem', type: 'spki' }).toString()
  const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  const { publicPath, privatePath } = writeKeyring(keyring, publicPem, privatePem)
  const spkiB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

  console.log('Keypair generated.')
  console.log(`Public key:  ${publicPath}`)
  console.log(`Private key: ${privatePath}`)
  console.log('')
  console.log('Publish the public key so the application can verify licenses:')
  console.log('  1. Copy public.pem to resources/license-public-key.pem (bundled at build time), OR')
  console.log('  2. Set the build/runtime env POINT_ONE_LICENSE_PUBLIC_KEY to the value below.')
  console.log('')
  console.log(`POINT_ONE_LICENSE_PUBLIC_KEY=${spkiB64}`)
  console.log('')
  console.log('KEEP THE PRIVATE KEY OFFLINE AND OUT OF SOURCE CONTROL.')
}

function issue(args) {
  const keyring = argValue(args, '--keyring') || defaultKeyring
  const privatePath = join(keyring, 'private.pem')
  if (!existsSync(privatePath)) {
    console.error('No private key found. Run `generate-keypair` first.')
    process.exit(1)
  }
  const customerName = argValue(args, '--customer-name') || ''
  const customerEmail = argValue(args, '--customer-email') || ''
  if (!customerName || !customerEmail) {
    console.error('--customer-name and --customer-email are required.')
    process.exit(1)
  }
  const licenseId = argValue(args, '--license-id') || randomUUID()
  const expiresInput = argValue(args, '--expires')
  const machine = argValue(args, '--machine') || null
  const features = (argValue(args, '--features') || '')
    .split(',').map((f) => f.trim()).filter(Boolean)
  const out = argValue(args, '--out')

  const payload = {
    product: LICENSE_PRODUCT,
    licenseId,
    customerName,
    customerEmail,
    issuedAt: new Date().toISOString(),
    expiresAt: expiresInput ? new Date(`${expiresInput}T00:00:00Z`).toISOString() : null,
    machineFingerprint: machine,
    features,
  }

  const privateKey = createPrivateKey(readFileSync(privatePath))
  const signature = sign(null, Buffer.from(canonicalize(payload), 'utf8'), privateKey).toString('base64')
  const file = { schema: LICENSE_SCHEMA, version: LICENSE_VERSION, payload, signature }
  const json = JSON.stringify(file, null, 2)
  const code = Buffer.from(json, 'utf8').toString('base64url')

  if (out) {
    const outPath = resolve(out)
    writeFileSync(outPath, json)
    console.log(`License written to ${outPath}`)
  }
  console.log('License code (paste into the app):')
  console.log(code)
  console.log('')
  console.log(JSON.stringify(payload, null, 2))
}

function verifyLicense(args) {
  const keyring = argValue(args, '--keyring') || defaultKeyring
  const publicPath = join(keyring, 'public.pem')
  if (!existsSync(publicPath)) {
    console.error('No public key found. Run `generate-keypair` first.')
    process.exit(1)
  }
  const input = args[0]
  if (!input) {
    console.error('Provide a .pol file path or a license code.')
    process.exit(1)
  }

  let file
  if (existsSync(input)) {
    file = JSON.parse(readFileSync(input, 'utf8'))
  } else {
    try {
      file = JSON.parse(input)
    } catch {
      file = JSON.parse(Buffer.from(input, 'base64url').toString('utf8'))
    }
  }

  const publicKey = createPublicKey(readFileSync(publicPath))
  if (file.schema !== LICENSE_SCHEMA || file.version !== LICENSE_VERSION) {
    console.error('Not a Point One license.')
    process.exit(1)
  }
  const ok = verify(null, Buffer.from(canonicalize(file.payload), 'utf8'), publicKey, Buffer.from(file.signature, 'base64'))
  if (!ok) {
    console.error('Signature INVALID.')
    process.exit(1)
  }
  console.log('Signature VALID.')
  console.log(JSON.stringify(file.payload, null, 2))
}

const [command, ...rest] = process.argv.slice(2)
switch (command) {
  case 'generate-keypair':
    generateKeypair(rest)
    break
  case 'issue':
    issue(rest)
    break
  case 'verify':
    verifyLicense(rest)
    break
  default:
    console.error('Usage: node license-generator.mjs <generate-keypair|issue|verify> [options]')
    process.exit(1)
}
