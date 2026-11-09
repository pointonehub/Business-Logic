# Point One License Generator (GUI)

A small desktop app for issuing **offline licenses** for Business Logic. It signs
licenses with an Ed25519 private key and is completely separate from the main
application — it must never be shipped to customers.

## Features

- **Signing key in the OS keychain** — the private key is stored in Windows
  Credential Manager, not as a plain file.
- **Generate or import** a keypair, and copy/export the public key.
- **Issue licenses** — customer name/email, optional license ID and expiry,
  features, and an optional **bind-to-machine** toggle (on by default).
- **Activation code + `.pol` file** output.
- **Passphrase-encrypted backup** of the private key (AES-256-GCM + PBKDF2).
- **Local ledger** of issued licenses (stored as `ledger.json` in the app data
  directory).
- **Verify** a license code or file.

## Prerequisites (one-time)

- **Rust** via `rustup` (see `setup.ps1`).
- **MSVC C++ Build Tools** ("Desktop development with C++" workload). Required
  to link a Windows binary.
- **WebView2 runtime** (already present on Windows 10/11).

## Build

From this folder:

```powershell
# Install Rust and check prerequisites
powershell -ExecutionPolicy Bypass -File .\setup.ps1

# Build the release binary
cd src-tauri
cargo build --release
```

The executable is written to `src-tauri\target\release\point-one-license-generator.exe`.

To produce an NSIS installer instead:

```powershell
cargo install tauri-cli --locked
cargo tauri build
```

## Publishing the public key

After generating a keypair, the app shows the public key as an SPKI base64
string. Publish it to the Business Logic application using one of:

1. Click **Save public key** and place the resulting `license-public-key.pem` in
   the main app's `resources/` folder, or
2. Set the main app's build/runtime env `POINT_ONE_LICENSE_PUBLIC_KEY` to the
   base64 value shown.

## Issuing a machine-bound license

1. The customer installs Business Logic and reads their **Machine ID** from
   **Settings → License** (or the activation screen's offline tab).
2. The customer sends you that ID.
3. In this generator, leave **Bind to machine** ticked and paste the ID.
4. Issue and send them the activation code.

Untick **Bind to machine** for unbound (portable) licenses — note these can be
copied to other computers.
