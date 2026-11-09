# Offline license generator

Internal tool that signs offline licenses for manual/flashdrive sales. It is
not bundled with the customer application and must not be shared with customers.

## Setup

Generate a keypair once:

```bash
npm run license:keypair
# or: node tools/license-generator/license-generator.mjs generate-keypair
```

This writes `tools/license-generator/keys/public.pem` and `private.pem`.

Publish the public key so the application can verify licenses (choose one):

1. Copy `keys/public.pem` to `resources/license-public-key.pem`, or
2. Set the environment variable `POINT_ONE_LICENSE_PUBLIC_KEY` to the printed
   base64 value at build/runtime.

The private key stays offline and is already git-ignored.

## Issue a perpetual license

```bash
node tools/license-generator/license-generator.mjs issue \
  --customer-name "Acme Ltd" \
  --customer-email "accounts@acme.example" \
  --out "Acme-Ltd.pol"
```

Optional flags:

- `--expires 2027-01-01` for an expiring license (default: perpetual).
- `--machine <fingerprint>` to bind the license to one machine. The customer
  sees their machine ID in the app's activation screen (offline tab).
- `--features a,b` to record feature flags.
- `--license-id <uuid>` for a specific identifier (default: generated).

The command prints an activation code and writes a `.pol` file. Send either to
the customer; they paste it into the app's activation screen.

## Verify before sending

```bash
node tools/license-generator/license-generator.mjs verify "Acme-Ltd.pol"
# or paste the activation code in place of the file path
```

## Security

- Never commit `keys/`.
- Never ship `private.pem` or this tool with the application.
- Regenerate and republish the public key if the private key is ever exposed.
