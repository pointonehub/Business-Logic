/* global window, document */
const invoke = (cmd, args = {}) => window.__TAURI__.core.invoke(cmd, args)

const $ = (id) => document.getElementById(id)

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function show(id) { $(id).classList.remove('hidden') }
function hide(id) { $(id).classList.add('hidden') }

function setError(text) {
  const el = $('issue-error')
  el.textContent = text
  el.classList.toggle('hidden', !text)
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Fallback for older webviews.
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy'); return true } catch { return false } finally { ta.remove() }
  }
}

let lastResult = null

async function refreshStatus() {
  const s = await invoke('get_status')
  const badge = $('key-badge')
  badge.classList.remove('muted', 'ok', 'warn')
  if (s.has_key) {
    badge.textContent = 'Key configured'
    badge.classList.add('ok')
    $('key-status').textContent = 'A signing key is stored in the OS keychain.'
    show('public-key-block')
    $('public-key-b64').textContent = s.public_key_b64 || ''
  } else {
    badge.textContent = 'No key'
    badge.classList.add('warn')
    $('key-status').textContent = 'No signing key yet. Generate one or import your existing private key.'
    hide('public-key-block')
  }
  $('ledger-count').textContent = `${s.ledger_count} issued`
  await refreshLedger()
}

async function refreshLedger() {
  const entries = await invoke('list_ledger')
  const body = $('ledger-body')
  body.innerHTML = ''
  for (const e of entries.slice().reverse()) {
    const tr = document.createElement('tr')
    tr.innerHTML =
      `<td>${esc(e.customerName)}</td>` +
      `<td>${esc(e.customerEmail)}</td>` +
      `<td>${esc((e.issuedAt || '').slice(0, 10))}</td>` +
      `<td>${e.expiresAt ? esc(e.expiresAt.slice(0, 10)) : 'Perpetual'}</td>` +
      `<td>${e.bound ? 'Yes' : 'No'}</td>` +
      `<td class="mono">${esc(e.licenseId)}</td>`
    body.appendChild(tr)
  }
}

function bindToggle() {
  const bound = $('f-bound').checked
  $('machine-field').classList.toggle('hidden', !bound)
}

async function handleIssue() {
  setError('')
  const input = {
    customerName: $('f-name').value.trim(),
    customerEmail: $('f-email').value.trim(),
    licenseId: $('f-license-id').value.trim() || null,
    expires: $('f-expires').value || null,
    machineId: $('f-machine').value.trim() || null,
    bound: $('f-bound').checked,
    features: ($('f-features').value || '').split(',').map((s) => s.trim()).filter(Boolean),
  }
  try {
    const result = await invoke('issue_license', { input })
    lastResult = result
    $('result-code').textContent = result.code
    $('result-summary').innerHTML =
      `<div class="item"><strong>Licensed to</strong><br>${esc(result.customerName)} &lt;${esc(result.customerEmail)}&gt;</div>` +
      `<div class="item"><strong>License ID</strong><br><span class="mono">${esc(result.licenseId)}</span></div>` +
      `<div class="item"><strong>Expires</strong><br>${result.expiresAt ? esc(result.expiresAt.slice(0, 10)) : 'Perpetual'}</div>` +
      `<div class="item"><strong>Binding</strong><br>${result.bound ? 'Machine-bound' : 'Unbound'}</div>`
    show('result-card')
    await refreshStatus()
  } catch (e) {
    setError(e && typeof e === 'string' ? e : 'Could not issue the license.')
  }
}

async function handleVerify() {
  const out = $('verify-result')
  const value = $('verify-input').value.trim()
  out.classList.remove('ok', 'bad')
  if (!value) { out.textContent = 'Paste a code or license first.'; out.classList.add('bad'); return }
  const r = await invoke('verify_license', { input: value })
  out.textContent = r.valid
    ? `Valid — ${r.customerName || ''} (${r.licenseId || ''})`
    : `Invalid: ${r.reason}`
  out.classList.add(r.valid ? 'ok' : 'bad')
}

async function withPassphrase(fn) {
  const pass = window.prompt('Backup passphrase (at least 8 characters):')
  if (pass === null) return
  if (pass.length < 8) { window.alert('Passphrase must be at least 8 characters.'); return }
  await fn(pass)
}

window.addEventListener('DOMContentLoaded', () => {
  $('btn-generate').addEventListener('click', async () => {
    if (!window.confirm('Generate a new signing keypair? If a key already exists, it will be replaced (export a backup first if needed).')) return
    await invoke('generate_keypair')
    await refreshStatus()
    window.alert('Keypair generated and stored in the OS keychain. Copy the public key and publish it in the Business Logic app.')
  })

  $('btn-import').addEventListener('click', async () => {
    try { await invoke('import_private_key'); await refreshStatus() } catch (e) { window.alert(e) }
  })

  $('btn-save-public').addEventListener('click', async () => {
    try { await invoke('save_public_key') } catch (e) { window.alert(e) }
  })

  $('btn-export-backup').addEventListener('click', async () => {
    await withPassphrase(async (pass) => {
      try { await invoke('export_backup', { passphrase: pass }) } catch (e) { window.alert(e) }
    })
  })

  $('btn-import-backup').addEventListener('click', async () => {
    await withPassphrase(async (pass) => {
      try { await invoke('import_backup', { passphrase: pass }); await refreshStatus() } catch (e) { window.alert(e) }
    })
  })

  $('btn-copy-public').addEventListener('click', async () => {
    await copyText($('public-key-b64').textContent)
  })

  $('f-bound').addEventListener('change', bindToggle)
  $('btn-issue').addEventListener('click', handleIssue)

  $('btn-copy-code').addEventListener('click', async () => { if (lastResult) await copyText(lastResult.code) })
  $('btn-copy-json').addEventListener('click', async () => { if (lastResult) await copyText(lastResult.json) })
  $('btn-save-pol').addEventListener('click', async () => {
    if (!lastResult) return
    await invoke('save_license_file', { json: lastResult.json, fileName: `${lastResult.customerName.replace(/[^\w\- ]+/g, '').trim() || 'license'}.pol` })
  })

  $('btn-verify').addEventListener('click', handleVerify)

  bindToggle()
  refreshStatus().catch((e) => {
    $('key-status').textContent = 'Could not load status: ' + e
  })
})
