type Props = {
  isOpen: boolean
  invoiceNumber: string
  voidReasonInput: string
  isIssuing: boolean
  storageError: string
  onClose: () => void
  onChangeReason: (value: string) => void
  onConfirm: () => void
}

export default function VoidDialog({
  isOpen,
  invoiceNumber,
  voidReasonInput,
  isIssuing,
  storageError,
  onClose,
  onChangeReason,
  onConfirm,
}: Props) {
  if (!isOpen) return null

  return (
    <div
      className="void-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isIssuing) onClose()
      }}
    >
      <section
        className="void-dialog"
        role="dialog"
        aria-modal={true}
        aria-labelledby="void-dialog-title"
      >
        <span className="void-dialog-eyebrow">DOCUMENT CONTROL</span>
        <h2 id="void-dialog-title">Void {invoiceNumber}?</h2>
        <p>This action is permanent. The document number will remain in your records.</p>
        <label htmlFor="void-reason">Reason for voiding</label>
        <textarea
          id="void-reason"
          autoFocus
          maxLength={500}
          value={voidReasonInput}
          onChange={(event) => onChangeReason(event.target.value)}
          placeholder="Enter the reason for voiding this document"
          rows={3}
        />
        {storageError && (
          <p className="void-dialog-error" role="alert">
            {storageError}
          </p>
        )}
        <div className="void-dialog-actions">
          <button className="save-button" disabled={isIssuing} onClick={onClose}>
            Cancel
          </button>
          <button
            className="danger-button"
            disabled={!voidReasonInput.trim() || isIssuing}
            onClick={onConfirm}
          >
            {isIssuing ? 'Voiding…' : 'Confirm void'}
          </button>
        </div>
      </section>
    </div>
  )
}
