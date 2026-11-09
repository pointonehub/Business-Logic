import { useState } from 'react'
import logoUrl from '../assets/point-one-logo.png'
import type { LicenseStatus } from '../../../shared/license'

type Props = {
  status: LicenseStatus | null
  loadError: string
  onActivated: (status: LicenseStatus) => void
}

export default function ActivationScreen({ status, loadError, onActivated }: Props) {
  const [tab, setTab] = useState<'key' | 'offline'>('key')
  const [key, setKey] = useState('')
  const [offlineText, setOfflineText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!status) {
    return (
      <main className="os-lock-screen">
        <section>
          <div className="brand-mark">
            <img src={logoUrl} alt="Point One" />
          </div>
          <h1>Activating Point One</h1>
          <p>{loadError || 'Checking this installation’s license…'}</p>
        </section>
      </main>
    )
  }

  const isStore = status.channel === 'store'

  const activateKey = async () => {
    setBusy(true)
    setError('')
    try {
      const next = await window.pointOne.activateLicense(key)
      onActivated(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This license key could not be activated.')
    } finally {
      setBusy(false)
    }
  }

  const importOffline = async () => {
    setBusy(true)
    setError('')
    try {
      const next = await window.pointOne.importOfflineLicense(offlineText)
      onActivated(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This license could not be imported.')
    } finally {
      setBusy(false)
    }
  }

  const checkAgain = async () => {
    setBusy(true)
    setError('')
    try {
      const next = await window.pointOne.refreshLicense()
      onActivated(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The license could not be checked.')
    } finally {
      setBusy(false)
    }
  }

  if (isStore) {
    return (
      <main className="os-lock-screen">
        <section>
          <div className="brand-mark">
            <img src={logoUrl} alt="Point One" />
          </div>
          <p className="eyebrow">POINT ONE BUSINESS LOGIC</p>
          <h1>Acquire Business Logic</h1>
          <p>This application is distributed through the Microsoft Store. Install and purchase it from the Store to continue.</p>
          {error && <p className="storage-error" role="alert">{error}</p>}
          <button className="issue-button" onClick={checkAgain} disabled={busy}>
            {busy ? 'Checking…' : 'Check again'}
          </button>
        </section>
      </main>
    )
  }

  return (
    <main className="os-lock-screen">
      <section className="activation-screen">
        <div className="brand-mark">
          <img src={logoUrl} alt="Point One" />
        </div>
        <p className="eyebrow">POINT ONE BUSINESS LOGIC</p>
        <h1>Activate your license</h1>
        <p>Enter your license key or import an offline license file to open your workspace.</p>

        <div className="activation-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'key'}
            className={`activation-tab ${tab === 'key' ? 'active' : ''}`}
            onClick={() => setTab('key')}
          >
            License key
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'offline'}
            className={`activation-tab ${tab === 'offline' ? 'active' : ''}`}
            onClick={() => setTab('offline')}
          >
            Offline license
          </button>
        </div>

        {tab === 'key' ? (
          <div className="activation-panel">
            <label className="field">
              Lemon Squeezy license key
              <input
                type="text"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="Paste the key from your purchase receipt"
                autoFocus
              />
            </label>
            {error && <p className="storage-error" role="alert">{error}</p>}
            <button className="issue-button" onClick={activateKey} disabled={busy || !key.trim()}>
              {busy ? 'Activating…' : 'Activate'}
            </button>
          </div>
        ) : (
          <div className="activation-panel">
            <label className="field">
              Offline license
              <textarea
                value={offlineText}
                onChange={(event) => setOfflineText(event.target.value)}
                placeholder="Paste the license code or file content here"
                rows={5}
              />
            </label>
            <p className="activation-note">
              Machine ID: <code>{status.fingerprint}</code>
              <br />
              For a machine-bound license, send this ID to your license provider.
            </p>
            {error && <p className="storage-error" role="alert">{error}</p>}
            <button className="issue-button" onClick={importOffline} disabled={busy || !offlineText.trim()}>
              {busy ? 'Importing…' : 'Import license'}
            </button>
          </div>
        )}
      </section>
    </main>
  )
}
