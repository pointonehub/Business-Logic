import { appearanceThemes } from '../../../shared/invoice'
import type { AppearanceSettings, SecuritySettings } from '../../../shared/invoice'

type Props = {
  appearanceForm: AppearanceSettings
  appearanceError: string
  appearanceSaved: boolean
  isSavingAppearance: boolean
  dataError: string
  dataMessage: string
  dataBusy: boolean
  dataSuccess: 'backup' | 'restore' | 'reset' | null
  deletePdfsOnReset: boolean
  osLockState: (SecuritySettings & { unlocked: boolean }) | null
  osLockBusy: boolean
  osLockError: string
  onChangeAppearanceForm: (updated: AppearanceSettings) => void
  onSaveAppearance: () => void
  onEnableOsLock: () => void
  onDisableOsLock: () => void
  onLockWorkspace: () => void
  onOpenCreateBackup: () => void
  onChooseBackup: () => void
  onResetApplication: () => void
  onSetDeletePdfsOnReset: (v: boolean) => void
}

export default function AppearanceView({
  appearanceForm,
  appearanceError,
  appearanceSaved,
  isSavingAppearance,
  dataError,
  dataMessage,
  dataBusy,
  dataSuccess,
  deletePdfsOnReset,
  osLockState,
  osLockBusy,
  osLockError,
  onChangeAppearanceForm,
  onSaveAppearance,
  onEnableOsLock,
  onDisableOsLock,
  onLockWorkspace,
  onOpenCreateBackup,
  onChooseBackup,
  onResetApplication,
  onSetDeletePdfsOnReset,
}: Props) {
  return (
    <section className="settings-page appearance-page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">WORKSPACE PREFERENCES</p>
          <h1>Settings</h1>
          <p className="intro">Personalize the workspace and protect your local records.</p>
        </div>
      </div>

      {appearanceError && (
        <p className="storage-error settings-feedback" role="alert">
          {appearanceError}
        </p>
      )}
      {dataError && (
        <p className="storage-error settings-feedback" role="alert">
          {dataError}
        </p>
      )}
      {dataMessage && (
        <p className="save-feedback settings-feedback" role="status">
          {dataMessage}
        </p>
      )}

      {/* Section 01 — Color theme */}
      <section className="settings-card appearance-colors-card">
        <div className="form-section-heading">
          <span className="step-number">01</span>
          <div>
            <h2>Color theme</h2>
            <p>Choose a color palette.</p>
          </div>
        </div>
        <div className="theme-selector" role="radiogroup" aria-label="Color themes">
          {appearanceThemes.map((theme) => (
            <button
              type="button"
              role="radio"
              aria-checked={appearanceForm.themeId === theme.id}
              className={`theme-option${appearanceForm.themeId === theme.id ? ' selected' : ''}`}
              key={theme.id}
              onClick={() => onChangeAppearanceForm({ ...appearanceForm, themeId: theme.id })}
            >
              <span className="theme-option-radio" aria-hidden="true">
                {appearanceForm.themeId === theme.id ? '●' : '○'}
              </span>
              <span className="theme-option-content">
                <strong>{theme.name}</strong>
                <small>{theme.description}</small>
                <span className="theme-swatches">
                  {Object.values(theme.colors).map((color) => (
                    <i key={color} style={{ backgroundColor: color }} />
                  ))}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Section 02 — Typography */}
      <section className="settings-card appearance-type-card">
        <div className="form-section-heading">
          <span className="step-number">02</span>
          <div>
            <h2>Typography</h2>
            <p>Pick a font and adjust the interface text size.</p>
          </div>
        </div>
        <label className="field">
          Font family
          <select
            value={appearanceForm.fontFamily}
            onChange={(event) =>
              onChangeAppearanceForm({ ...appearanceForm, fontFamily: event.target.value })
            }
          >
            <option>Segoe UI</option>
            <option>Arial</option>
            <option>Verdana</option>
            <option>Tahoma</option>
            <option>Georgia</option>
            <option>Trebuchet MS</option>
            <option>Outfit</option>
            <option>Plus Jakarta Sans</option>
          </select>
        </label>
        <label className="field font-size-field">
          Font size <strong>{appearanceForm.fontSize}px</strong>
          <input
            type="range"
            min="12"
            max="24"
            step="1"
            value={appearanceForm.fontSize}
            onChange={(event) =>
              onChangeAppearanceForm({ ...appearanceForm, fontSize: Number(event.target.value) })
            }
          />
        </label>
        <div
          className="appearance-preview"
          style={{
            fontFamily: `"${appearanceForm.fontFamily}", sans-serif`,
            fontSize: `${appearanceForm.fontSize}px`,
          }}
        >
          <strong>Preview</strong>
          <span>Point One Business Logic</span>
          <small>Invoices, proforma invoices, and settings.</small>
        </div>
      </section>

      {/* Section 03 — Device sign-in lock */}
      <section className="settings-card os-lock-card">
        <div className="form-section-heading">
          <span className="step-number">03</span>
          <div>
            <h2>Device sign-in lock</h2>
            <p>Optionally require this computer's secure sign-in when opening the app.</p>
          </div>
        </div>
        <div className="os-lock-copy">
          <strong>
            {osLockState?.osLockEnabled ? 'Device sign-in is on' : 'Device sign-in is off'}
          </strong>
          <span>
            {osLockState?.osLockEnabled
              ? 'Point One will ask you to confirm your identity when the app starts.'
              : "Use Windows Hello, Touch ID, or another supported device sign-in. No separate app password is created or stored."}
          </span>
        </div>
        {osLockError && (
          <p className="storage-error settings-feedback" role="alert">
            {osLockError}
          </p>
        )}
        <div className="backup-actions">
          {osLockState?.osLockEnabled ? (
            <>
              <button
                className="secondary-button"
                onClick={onLockWorkspace}
                disabled={osLockBusy}
              >
                Lock app now
              </button>
              <button
                className="danger-button"
                onClick={onDisableOsLock}
                disabled={osLockBusy}
              >
                {osLockBusy ? 'Checking…' : 'Turn off device sign-in'}
              </button>
            </>
          ) : (
            <button
              className="issue-button"
              onClick={onEnableOsLock}
              disabled={osLockBusy}
            >
              {osLockBusy ? 'Setting up…' : 'Set up device sign-in'}
            </button>
          )}
        </div>
      </section>

      {/* Section 04 — Backup and restore */}
      <section className="settings-card backup-card">
        <div className="form-section-heading">
          <span className="step-number">04</span>
          <div>
            <h2>Backup and restore</h2>
            <p>
              Create a portable copy of this device's invoices, numbering records, and settings, or
              restore them from a previous backup.
            </p>
          </div>
        </div>
        <div className="backup-actions">
          <button
            className={`issue-button${dataSuccess === 'backup' ? ' export-button-success' : ''}`}
            onClick={onOpenCreateBackup}
            disabled={dataBusy}
          >
            {dataBusy ? 'Working…' : dataSuccess === 'backup' ? 'Saved' : 'Create backup'}
          </button>
          <button
            className={`secondary-button${dataSuccess === 'restore' ? ' export-button-success' : ''}`}
            onClick={() => void onChooseBackup()}
            disabled={dataBusy}
          >
            {dataBusy ? 'Working…' : dataSuccess === 'restore' ? 'Restored' : 'Restore backup'}
          </button>
        </div>
        <small className="backup-note">
          Encrypted backups use a passphrase and cannot be opened in a database viewer. Keep the
          passphrase safe; it cannot be recovered. Exported PDFs are stored separately in Documents
          / Business Logic, so copy that folder separately if you need the PDF files too.
        </small>
      </section>

      {/* Section 05 — Clear business data */}
      <section className="settings-card reset-card">
        <div className="form-section-heading">
          <span className="step-number">05</span>
          <div>
            <h2>Clear business data</h2>
            <p>
              Start again with an empty business workspace. This clears saved documents, templates,
              numbering, business details, and document defaults. Your database file, appearance
              preferences, and device sign-in settings stay in place.
            </p>
          </div>
        </div>
        <label className="settings-checkbox full-field">
          <input
            type="checkbox"
            checked={deletePdfsOnReset}
            onChange={(event) => onSetDeletePdfsOnReset(event.target.checked)}
          />
          <span>
            <strong>Also delete exported PDF files</strong>
            <small>
              Deletes PDFs recorded by Point One from the Standard Documents and Templated Documents
              folders in Documents / Business Logic. Leave this off to keep those files.
            </small>
          </span>
        </label>
        <small className="backup-note reset-warning">
          Create a backup before resetting if you may need your records later. Reset cannot be
          undone.
        </small>
        <div className="backup-actions">
          <button
            className="danger-button reset-button"
            onClick={onResetApplication}
            disabled={dataBusy}
          >
            {dataBusy ? 'Clearing…' : 'Clear business data'}
          </button>
        </div>
        {dataError && (
          <p className="storage-error settings-feedback" style={{ marginTop: '12px' }} role="alert">
            {dataError}
          </p>
        )}
        {dataMessage && (
          <p className="save-feedback settings-feedback" style={{ marginTop: '12px' }} role="status">
            {dataMessage}
          </p>
        )}
      </section>

      <div className="settings-actions">
        <span>Appearance changes preview immediately. Save settings to keep them after restarting.</span>
        <button
          className={`issue-button${appearanceSaved ? ' export-button-success' : ''}`}
          onClick={onSaveAppearance}
          disabled={isSavingAppearance}
        >
          {isSavingAppearance ? 'Saving…' : appearanceSaved ? 'Saved' : 'Save settings'}
        </button>
      </div>
    </section>
  )
}
