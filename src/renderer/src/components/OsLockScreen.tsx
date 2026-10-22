import logoUrl from '../assets/point-one-logo.png'
import type { SecuritySettings } from '../../../shared/invoice'

type Props = {
  osLockState: (SecuritySettings & { unlocked: boolean }) | null
  osLockBusy: boolean
  osLockError: string
  onUnlock: () => void
}

export default function OsLockScreen({ osLockState, osLockBusy, osLockError, onUnlock }: Props) {
  if (!osLockState) {
    return (
      <main className="os-lock-screen">
        <section>
          <div className="brand-mark">
            <img src={logoUrl} alt="Point One" />
          </div>
          <h1>Opening your workspace</h1>
          <p>{osLockError || "Checking this device's security settings…"}</p>
        </section>
      </main>
    )
  }

  return (
    <main className="os-lock-screen">
      <section>
        <div className="brand-mark">
          <img src={logoUrl} alt="Point One" />
        </div>
        <p className="eyebrow">POINT ONE BUSINESS LOGIC</p>
        <h1>Workspace locked</h1>
        <p>Confirm it's you using this device's sign-in method to open your business documents.</p>
        {osLockError && <p className="storage-error" role="alert">{osLockError}</p>}
        <button className="issue-button" onClick={onUnlock} disabled={osLockBusy}>
          {osLockBusy ? 'Checking…' : 'Unlock with device sign-in'}
        </button>
      </section>
    </main>
  )
}
