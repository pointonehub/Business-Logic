#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;

use aes_gcm::aead::{Aead, KeyInit, Nonce};
use aes_gcm::Aes256Gcm;
use base64::{engine::general_purpose, Engine as _};
use chrono::{NaiveDate, SecondsFormat, Utc};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier};
use keyring::Entry;
use pbkdf2::pbkdf2_hmac;
use pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey, LineEnding};
use rand::rngs::OsRng;
use rand::RngCore;
use rfd::FileDialog;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::Sha256;
use tauri::Manager;

const KEYRING_SERVICE: &str = "com.pointone.license-generator";
const KEYRING_USER: &str = "ed25519-signing-key";
const LICENSE_PRODUCT: &str = "point-one-business-logic";
const LICENSE_SCHEMA: &str = "point-one-license";
const LICENSE_VERSION: i32 = 1;
const PBKDF2_ITERATIONS: u32 = 600_000;

const STANDARD: general_purpose::GeneralPurpose = general_purpose::STANDARD;
const URL_SAFE_NO_PAD: general_purpose::GeneralPurpose = general_purpose::URL_SAFE_NO_PAD;

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
struct OfflinePayload {
    product: String,
    #[serde(rename = "licenseId")]
    license_id: String,
    #[serde(rename = "customerName")]
    customer_name: String,
    #[serde(rename = "customerEmail")]
    customer_email: String,
    #[serde(rename = "issuedAt")]
    issued_at: String,
    #[serde(rename = "expiresAt")]
    expires_at: Option<String>,
    #[serde(rename = "machineFingerprint")]
    machine_fingerprint: Option<String>,
    features: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct LicenseFile {
    schema: String,
    version: i32,
    payload: OfflinePayload,
    signature: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct LedgerEntry {
    #[serde(rename = "licenseId")]
    license_id: String,
    #[serde(rename = "customerName")]
    customer_name: String,
    #[serde(rename = "customerEmail")]
    customer_email: String,
    #[serde(rename = "issuedAt")]
    issued_at: String,
    #[serde(rename = "expiresAt")]
    expires_at: Option<String>,
    #[serde(rename = "machineFingerprint")]
    machine_fingerprint: Option<String>,
    bound: bool,
}

#[derive(Serialize, Deserialize)]
struct BackupFile {
    version: i32,
    kdf: String,
    iterations: u32,
    salt: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Serialize)]
struct Status {
    has_key: bool,
    public_key_b64: Option<String>,
    public_key_pem: Option<String>,
    ledger_count: usize,
    data_dir: String,
}

#[derive(Serialize)]
struct KeypairInfo {
    public_key_b64: String,
    public_key_pem: String,
}

#[derive(Deserialize)]
struct IssueInput {
    #[serde(rename = "customerName")]
    customer_name: String,
    #[serde(rename = "customerEmail")]
    customer_email: String,
    #[serde(rename = "licenseId")]
    license_id: Option<String>,
    expires: Option<String>,
    #[serde(rename = "machineId")]
    machine_id: Option<String>,
    bound: bool,
    features: Vec<String>,
}

#[derive(Serialize)]
struct IssueResult {
    license_id: String,
    customer_name: String,
    customer_email: String,
    issued_at: String,
    expires_at: Option<String>,
    machine_fingerprint: Option<String>,
    bound: bool,
    code: String,
    json: String,
}

#[derive(Serialize)]
struct VerifyResult {
    valid: bool,
    reason: String,
    customer_name: Option<String>,
    license_id: Option<String>,
}

// ---------------------------------------------------------------------------
// Canonical payload (must match the Electron verifier byte-for-byte)
// ---------------------------------------------------------------------------

fn canonicalize(p: &OfflinePayload) -> String {
    let mut features = p.features.clone();
    features.sort();
    let arr = vec![
        Value::String(p.product.clone()),
        Value::String(p.license_id.clone()),
        Value::String(p.customer_name.clone()),
        Value::String(p.customer_email.clone()),
        Value::String(p.issued_at.clone()),
        match &p.expires_at {
            Some(s) => Value::String(s.clone()),
            None => Value::Null,
        },
        match &p.machine_fingerprint {
            Some(s) => Value::String(s.clone()),
            None => Value::Null,
        },
        Value::Array(features.into_iter().map(Value::String).collect()),
    ];
    serde_json::to_string(&arr).expect("canonical payload serialization")
}

// ---------------------------------------------------------------------------
// Keychain helpers
// ---------------------------------------------------------------------------

fn keychain_entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| format!("Keychain unavailable: {e}"))
}

fn save_signing_key_pem(pem: &str) -> Result<(), String> {
    let entry = keychain_entry()?;
    entry
        .set_password(pem)
        .map_err(|e| format!("Could not save the signing key: {e}"))
}

fn load_signing_key() -> Result<SigningKey, String> {
    let entry = keychain_entry()?;
    let pem = entry
        .get_password()
        .map_err(|e| format!("No signing key found in the keychain: {e}"))?;
    SigningKey::from_pkcs8_pem(&pem).map_err(|e| format!("The stored signing key is invalid: {e}"))
}

// ---------------------------------------------------------------------------
// Ledger helpers
// ---------------------------------------------------------------------------

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve the data directory: {e}"))
}

fn read_ledger(app: &tauri::AppHandle) -> Vec<LedgerEntry> {
    let Ok(dir) = data_dir(app) else { return vec![] };
    let path = dir.join("ledger.json");
    let Ok(text) = fs::read_to_string(path) else { return vec![] };
    serde_json::from_str(&text).unwrap_or_default()
}

fn write_ledger(app: &tauri::AppHandle, entries: &[LedgerEntry]) -> Result<(), String> {
    let dir = data_dir(app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create the data directory: {e}"))?;
    let path = dir.join("ledger.json");
    let text = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| format!("Could not save the ledger: {e}"))
}

fn public_key_of(key: &SigningKey) -> Result<(String, String), String> {
    let vk = key.verifying_key();
    let der = vk.to_public_key_der().map_err(|e| e.to_string())?;
    let b64 = STANDARD.encode(der.as_bytes());
    let pem = vk.to_public_key_pem(LineEnding::LF).map_err(|e| e.to_string())?.as_str().to_string();
    Ok((b64, pem))
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_status(app: tauri::AppHandle) -> Status {
    let mut public_key_b64 = None;
    let mut public_key_pem = None;
    let has_key = match load_signing_key() {
        Ok(key) => {
            if let Ok((b64, pem)) = public_key_of(&key) {
                public_key_b64 = Some(b64);
                public_key_pem = Some(pem);
            }
            true
        }
        Err(_) => false,
    };
    Status {
        has_key,
        public_key_b64,
        public_key_pem,
        ledger_count: read_ledger(&app).len(),
        data_dir: data_dir(&app)
            .map(|p| p.display().to_string())
            .unwrap_or_default(),
    }
}

#[tauri::command]
fn generate_keypair() -> Result<KeypairInfo, String> {
    let signing_key = SigningKey::generate(&mut OsRng);
    let pem = signing_key
        .to_pkcs8_pem(LineEnding::LF)
        .map_err(|e| e.to_string())?
        .as_str()
        .to_string();
    save_signing_key_pem(&pem)?;
    let (public_key_b64, public_key_pem) = public_key_of(&signing_key)?;
    Ok(KeypairInfo { public_key_b64, public_key_pem })
}

#[tauri::command]
fn import_private_key() -> Result<String, String> {
    let path = FileDialog::new()
        .set_title("Select the private key (.pem)")
        .add_filter("PEM / key files", &["pem", "key", "txt"])
        .pick_file()
        .ok_or_else(|| "No file selected.".to_string())?;
    let text = fs::read_to_string(&path).map_err(|e| format!("Could not read the file: {e}"))?;
    let signing_key = SigningKey::from_pkcs8_pem(&text)
        .map_err(|e| format!("This is not a valid Ed25519 private key: {e}"))?;
    let pem = signing_key
        .to_pkcs8_pem(LineEnding::LF)
        .map_err(|e| e.to_string())?
        .as_str()
        .to_string();
    save_signing_key_pem(&pem)?;
    let (b64, _) = public_key_of(&signing_key)?;
    Ok(b64)
}

#[tauri::command]
fn save_public_key() -> Result<Option<String>, String> {
    let signing_key = load_signing_key()?;
    let (_, pem) = public_key_of(&signing_key)?;
    let path = FileDialog::new()
        .set_file_name("license-public-key.pem")
        .add_filter("PEM files", &["pem"])
        .save_file();
    match path {
        Some(p) => {
            fs::write(&p, pem).map_err(|e| format!("Could not save the public key: {e}"))?;
            Ok(Some(p.display().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn export_backup(passphrase: String) -> Result<Option<String>, String> {
    if passphrase.chars().count() < 8 {
        return Err("Backup passphrase must be at least 8 characters.".to_string());
    }
    let signing_key = load_signing_key()?;
    let pem = signing_key
        .to_pkcs8_pem(LineEnding::LF)
        .map_err(|e| e.to_string())?
        .as_str()
        .to_string();

    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), &salt, PBKDF2_ITERATIONS, &mut key);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::<Aes256Gcm>::from_slice(&nonce), pem.as_bytes())
        .map_err(|e| format!("Encryption failed: {e}"))?;

    let backup = BackupFile {
        version: 1,
        kdf: "pbkdf2-sha256".to_string(),
        iterations: PBKDF2_ITERATIONS,
        salt: STANDARD.encode(salt),
        nonce: STANDARD.encode(nonce),
        ciphertext: STANDARD.encode(ciphertext),
    };
    let json = serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())?;

    let path = FileDialog::new()
        .set_file_name("license-signing-key.backup.json")
        .add_filter("Point One key backup", &["json"])
        .save_file();
    match path {
        Some(p) => {
            fs::write(&p, json).map_err(|e| format!("Could not save the backup: {e}"))?;
            Ok(Some(p.display().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn import_backup(passphrase: String) -> Result<String, String> {
    if passphrase.chars().count() < 8 {
        return Err("Backup passphrase must be at least 8 characters.".to_string());
    }
    let path = FileDialog::new()
        .set_title("Select the key backup")
        .add_filter("Point One key backup", &["json"])
        .pick_file()
        .ok_or_else(|| "No file selected.".to_string())?;
    let text = fs::read_to_string(&path).map_err(|e| format!("Could not read the file: {e}"))?;
    let backup: BackupFile =
        serde_json::from_str(&text).map_err(|_| "This is not a valid backup file.".to_string())?;

    let salt = STANDARD.decode(&backup.salt).map_err(|_| "Backup salt is invalid.".to_string())?;
    let nonce = STANDARD.decode(&backup.nonce).map_err(|_| "Backup nonce is invalid.".to_string())?;
    let ciphertext = STANDARD.decode(&backup.ciphertext).map_err(|_| "Backup data is invalid.".to_string())?;

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), &salt, backup.iterations, &mut key);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::<Aes256Gcm>::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|_| "Wrong passphrase or corrupted backup.".to_string())?;
    let pem = String::from_utf8(plaintext).map_err(|_| "The backup did not contain a valid key.".to_string())?;

    let signing_key =
        SigningKey::from_pkcs8_pem(&pem).map_err(|e| format!("The backup key is invalid: {e}"))?;
    save_signing_key_pem(&pem)?;
    let (b64, _) = public_key_of(&signing_key)?;
    Ok(b64)
}

#[tauri::command]
fn issue_license(app: tauri::AppHandle, input: IssueInput) -> Result<IssueResult, String> {
    let name = input.customer_name.trim().to_string();
    let email = input.customer_email.trim().to_string();
    if name.is_empty() {
        return Err("Customer name is required.".to_string());
    }
    if email.is_empty() {
        return Err("Customer email is required.".to_string());
    }
    if input.bound
        && input
            .machine_id
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
    {
        return Err(
            "Machine ID is required for a bound license. Untick \"Bind to machine\" for an unbound license."
                .to_string(),
        );
    }

    let license_id = input
        .license_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let issued_at = Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true);

    let expires_at = match input.expires.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(d) => {
            NaiveDate::parse_from_str(d, "%Y-%m-%d")
                .map_err(|_| "Expiry must be a valid YYYY-MM-DD date.".to_string())?;
            Some(format!("{d}T00:00:00Z"))
        }
        None => None,
    };

    let machine_fingerprint = if input.bound {
        input.machine_id.map(|s| s.trim().to_string())
    } else {
        None
    };

    let mut features: Vec<String> = input
        .features
        .iter()
        .map(|f| f.trim().to_string())
        .filter(|f| !f.is_empty())
        .collect();
    features.sort();
    features.dedup();

    let payload = OfflinePayload {
        product: LICENSE_PRODUCT.to_string(),
        license_id,
        customer_name: name.clone(),
        customer_email: email.clone(),
        issued_at: issued_at.clone(),
        expires_at: expires_at.clone(),
        machine_fingerprint: machine_fingerprint.clone(),
        features,
    };

    let signing_key = load_signing_key()?;
    let canonical = canonicalize(&payload);
    let signature = signing_key.sign(canonical.as_bytes()).to_bytes();

    let file = LicenseFile {
        schema: LICENSE_SCHEMA.to_string(),
        version: LICENSE_VERSION,
        payload: payload.clone(),
        signature: STANDARD.encode(signature),
    };
    let json = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    let code = STANDARD.encode(json.as_bytes());

    let mut ledger = read_ledger(&app);
    ledger.push(LedgerEntry {
        license_id: payload.license_id.clone(),
        customer_name: name,
        customer_email: email,
        issued_at,
        expires_at,
        machine_fingerprint,
        bound: input.bound,
    });
    write_ledger(&app, &ledger)?;

    Ok(IssueResult {
        license_id: payload.license_id,
        customer_name: payload.customer_name,
        customer_email: payload.customer_email,
        issued_at: payload.issued_at,
        expires_at: payload.expires_at,
        machine_fingerprint: payload.machine_fingerprint,
        bound: input.bound,
        code,
        json,
    })
}

#[tauri::command]
fn save_license_file(json: String, file_name: String) -> Result<Option<String>, String> {
    let path = FileDialog::new()
        .set_file_name(&file_name)
        .add_filter("Point One license", &["pol"])
        .save_file();
    match path {
        Some(p) => {
            fs::write(&p, json).map_err(|e| format!("Could not save the license: {e}"))?;
            Ok(Some(p.display().to_string()))
        }
        None => Ok(None),
    }
}

#[tauri::command]
fn list_ledger(app: tauri::AppHandle) -> Vec<LedgerEntry> {
    read_ledger(&app)
}

fn parse_license_input(input: &str) -> Option<LicenseFile> {
    let trimmed = input.trim();
    if trimmed.starts_with('{') {
        return serde_json::from_str(trimmed).ok();
    }
    if let Ok(bytes) = STANDARD.decode(trimmed) {
        if let Ok(f) = serde_json::from_slice(&bytes) {
            return Some(f);
        }
    }
    if let Ok(bytes) = URL_SAFE_NO_PAD.decode(trimmed) {
        if let Ok(f) = serde_json::from_slice(&bytes) {
            return Some(f);
        }
    }
    None
}

#[tauri::command]
fn verify_license(input: String) -> VerifyResult {
    let invalid = |reason: String| VerifyResult {
        valid: false,
        reason,
        customer_name: None,
        license_id: None,
    };

    let Some(file) = parse_license_input(&input) else {
        return invalid("This is not a recognizable Point One license.".to_string());
    };
    if file.schema != LICENSE_SCHEMA || file.version != LICENSE_VERSION {
        return invalid("This license was created by an unsupported version.".to_string());
    }
    if file.payload.product != LICENSE_PRODUCT {
        return invalid("This license belongs to a different application.".to_string());
    }

    let Ok(signing_key) = load_signing_key() else {
        return invalid("No signing key is configured, so verification is unavailable.".to_string());
    };
    let vk = signing_key.verifying_key();

    let Ok(sig_bytes) = STANDARD.decode(&file.signature) else {
        return invalid("This license has an invalid signature.".to_string());
    };
    let arr: [u8; 64] = match sig_bytes.as_slice().try_into() {
        Ok(a) => a,
        Err(_) => return invalid("This license has an invalid signature.".to_string()),
    };
    let Ok(signature) = Signature::from_bytes(&arr) else {
        return invalid("This license has an invalid signature.".to_string());
    };

    let canonical = canonicalize(&file.payload);
    match vk.verify(canonical.as_bytes(), &signature) {
        Ok(_) => VerifyResult {
            valid: true,
            reason: "Signature valid.".to_string(),
            customer_name: Some(file.payload.customer_name),
            license_id: Some(file.payload.license_id),
        },
        Err(_) => invalid("Signature invalid — the license may be damaged or altered.".to_string()),
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_status,
            generate_keypair,
            import_private_key,
            save_public_key,
            export_backup,
            import_backup,
            issue_license,
            save_license_file,
            list_ledger,
            verify_license
        ])
        .run(tauri::generate_context!())
        .expect("error while running the license generator");
}
