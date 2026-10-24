type Props = {
  mode: 'create' | 'restore' | null
  backupPassphrase: string
  backupPassphraseConfirmation: string
  selectedBackup: { path: string; fileName: string; encrypted: boolean } | null
  dataError: string
  dataBusy: boolean
  onClose: () => void
  onChangePassphrase: (v: string) => void
  onChangePassphraseConfirmation: (v: string) => void
  onSubmit: () => void
}

export default function BackupDialog({
  mode,
  backupPassphrase,
  backupPassphraseConfirmation,
  selectedBackup,
  dataError,
  dataBusy,
  onClose,
  onChangePassphrase,
  onChangePassphraseConfirmation,
  onSubmit,
}: Props) {
  if (!mode) return null

  return (
    <div
      className="backup-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !dataBusy) onClose()
      }}
    >
      <section
        className="backup-dialog"
        role="dialog"
        aria-modal={true}
        aria-labelledby="backup-dialog-title"
      >
        <button
          className="backup-dialog-close"
          type="button"
          aria-label="Close"
          onClick={onClose}
          disabled={dataBusy}
        >
          ×
        </button>
        <p className="eyebrow">
          {mode === 'create' ? 'PROTECT YOUR BACKUP' : 'RESTORE BACKUP'}
        </p>
        <h2 id="backup-dialog-title">
          {mode === 'create' ? 'Create encrypted backup' : 'Unlock encrypted backup'}
        </h2>
        {mode === 'create' ? (
          <>
            <p>
              Choose a passphrase with at least 12 characters. All invoices, business preferences, and document template presets (including custom field mappings and table grids) are securely encrypted into your backup file.
            </p>
            <label className="field">
              Backup passphrase
              <input
                type="password"
                autoComplete="new-password"
                autoFocus
                value={backupPassphrase}
                onChange={(event) => onChangePassphrase(event.target.value)}
              />
            </label>
            <label className="field">
              Confirm passphrase
              <input
                type="password"
                autoComplete="new-password"
                value={backupPassphraseConfirmation}
                onChange={(event) => onChangePassphraseConfirmation(event.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <p>
              Enter the passphrase used to protect{' '}
              <strong>{selectedBackup?.fileName}</strong>. It is used only to unlock this backup
              and is not saved.
            </p>
            <label className="field">
              Backup passphrase
              <input
                type="password"
                autoComplete="current-password"
                autoFocus
                value={backupPassphrase}
                onChange={(event) => onChangePassphrase(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onSubmit()
                }}
              />
            </label>
          </>
        )}
        {dataError && (
          <p className="storage-error" role="alert">
            {dataError}
          </p>
        )}
        <div className="backup-dialog-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={onClose}
            disabled={dataBusy}
          >
            Cancel
          </button>
          <button
            className="issue-button"
            type="button"
            onClick={onSubmit}
            disabled={dataBusy}
          >
            {dataBusy
              ? mode === 'create'
                ? 'Encrypting…'
                : 'Restoring…'
              : mode === 'create'
                ? 'Create backup'
                : 'Restore backup'}
          </button>
        </div>
      </section>
    </div>
  )
}
