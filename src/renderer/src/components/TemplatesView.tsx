import { useEffect, useState, type DragEvent } from 'react'
import type {
  DocumentTemplate,
  DocumentTemplateContent,
  SemanticSlotRole,
  TemplateKind,
  TemplateLayoutPlan,
  TemplateOcrResult,
  TemplateSlotMapping,
} from '../../../shared/invoice'
import { generateAdaptiveLayoutPlan } from '../../../shared/spatial-mapper'

type Props = {
  templates: DocumentTemplate[]
  isLoading: boolean
  error: string
  onUploadTemplate: (template: {
    kind: TemplateKind
    name: string
    fileName: string
    mimeType: string
    dataUrl: string
  }) => Promise<DocumentTemplate>
  onDeleteTemplate: (id: string, name: string) => Promise<void>
  onSelectFile: () => Promise<{ fileName: string; mimeType: string; dataUrl: string; sizeBytes: number } | null>
  onGetTemplateContent: (id: string) => Promise<DocumentTemplateContent | null>
  onRunOcr: (id: string) => Promise<TemplateOcrResult>
  onSaveLayout?: (id: string, layout: TemplateLayoutPlan) => Promise<void>
}

const ROLE_OPTIONS: Array<{ role: SemanticSlotRole; label: string }> = [
  { role: 'invoice_number', label: 'Invoice # / Number' },
  { role: 'issue_date', label: 'Issue Date' },
  { role: 'due_date', label: 'Due Date' },
  { role: 'customer_name', label: 'Customer Name / Bill To' },
  { role: 'customer_address', label: 'Customer Address' },
  { role: 'customer_email', label: 'Customer Email' },
  { role: 'customer_phone', label: 'Customer Phone' },
  { role: 'company_name', label: 'Company Name' },
  { role: 'company_address', label: 'Company Address' },
  { role: 'subtotal', label: 'Subtotal' },
  { role: 'tax', label: 'Tax / VAT' },
  { role: 'total', label: 'Grand Total' },
  { role: 'notes', label: 'Payment Terms / Notes' },
  { role: 'custom', label: 'Custom Field' },
]

export default function TemplatesView({
  templates,
  isLoading,
  error,
  onUploadTemplate,
  onDeleteTemplate,
  onSelectFile,
  onGetTemplateContent,
  onRunOcr,
  onSaveLayout,
}: Props) {
  const [filterKind, setFilterKind] = useState<TemplateKind | 'all'>('all')
  const [isUploadOpen, setIsUploadOpen] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateKind, setTemplateKind] = useState<TemplateKind>('commercial')
  const [selectedFile, setSelectedFile] = useState<{
    fileName: string
    mimeType: string
    dataUrl: string
    sizeBytes: number
  } | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [isDragging, setIsDragging] = useState(false)

  // Split-view selection and live OCR state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const [selectedContent, setSelectedContent] = useState<DocumentTemplateContent | null>(null)
  const [contentLoading, setContentLoading] = useState(false)
  const [ocrScanning, setOcrScanning] = useState(false)

  // Visual Layer Toggles
  const [showOcrBoxes, setShowOcrBoxes] = useState(true)
  const [showTargetSlots, setShowTargetSlots] = useState(true)
  const [showTableGrid, setShowTableGrid] = useState(true)

  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null)
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null)
  const [editingSlot, setEditingSlot] = useState<TemplateSlotMapping | null>(null)
  const [saveSuccessMessage, setSaveSuccessMessage] = useState('')
  const [ocrError, setOcrError] = useState('')
  const [isEnlarged, setIsEnlarged] = useState(false)
  const [localAiStatus, setLocalAiStatus] = useState<{ available: boolean; models: string[] }>({ available: false, models: [] })
  const [isAiMapping, setIsAiMapping] = useState(false)

  // Poll local AI status
  useEffect(() => {
    let active = true
    const checkStatus = async () => {
      try {
        const status = await window.pointOne.checkLocalAiStatus()
        if (active) setLocalAiStatus(status)
      } catch {
        if (active) setLocalAiStatus({ available: false, models: [] })
      }
    }
    void checkStatus()
    const interval = setInterval(checkStatus, 5000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [])

  // Close enlarge modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsEnlarged(false)
        setEditingSlot(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const filteredTemplates = templates.filter((t) => filterKind === 'all' || t.kind === filterKind)

  // Ensure an active template is selected if available
  useEffect(() => {
    if (!selectedTemplateId && templates.length > 0) {
      setSelectedTemplateId(templates[0].id)
    } else if (selectedTemplateId && !templates.some((t) => t.id === selectedTemplateId)) {
      setSelectedTemplateId(templates[0]?.id || null)
    }
  }, [templates, selectedTemplateId])

  const activeTemplate = templates.find((t) => t.id === selectedTemplateId) || null

  // Load content & trigger OCR when active template changes
  useEffect(() => {
    let active = true
    if (!activeTemplate) {
      setSelectedContent(null)
      return
    }

    const loadContentAndOcr = async () => {
      setContentLoading(true)
      setOcrError('')
      setEditingSlot(null)
      try {
        const content = await onGetTemplateContent(activeTemplate.id)
        if (!active) return
        setSelectedContent(content)

        // If template doesn't have OCR mapped yet, trigger local scan
        if (!activeTemplate.ocrData && !content?.ocrData) {
          setOcrScanning(true)
          try {
            await onRunOcr(activeTemplate.id)
          } catch (err) {
            if (active) {
              setOcrError(err instanceof Error ? err.message : 'Could not scan template text.')
            }
          } finally {
            if (active) setOcrScanning(false)
          }
        }
      } catch (err) {
        if (active) {
          setOcrError(err instanceof Error ? err.message : 'Could not load template file.')
        }
      } finally {
        if (active) setContentLoading(false)
      }
    }

    void loadContentAndOcr()
    return () => {
      active = false
    }
  }, [activeTemplate?.id])

  // Get active OCR data & Layout Plan
  const activeOcrData = selectedContent?.ocrData || activeTemplate?.ocrData || null

  // Derive or load active layout plan
  const activeLayoutPlan: TemplateLayoutPlan | null = (() => {
    if (selectedContent?.layoutPlan) return selectedContent.layoutPlan
    if (activeTemplate?.layoutPlan) return activeTemplate.layoutPlan
    if (activeOcrData && activeOcrData.blocks && activeOcrData.blocks.length > 0) {
      return generateAdaptiveLayoutPlan(activeOcrData)
    }
    return null
  })()

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const handleChooseFile = async () => {
    setUploadError('')
    try {
      const file = await onSelectFile()
      if (file) {
        setSelectedFile(file)
        if (!templateName.trim()) {
          const defaultName = file.fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')
          setTemplateName(defaultName)
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not select file.')
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    setUploadError('')
    const file = event.dataTransfer.files?.[0]
    if (!file) return

    const validTypes = ['application/pdf', 'image/png', 'image/jpeg']
    if (!validTypes.includes(file.type)) {
      setUploadError('Only PDF, PNG, and JPEG files are supported.')
      return
    }
    if (file.size > 26214400) {
      setUploadError('File must be 25 MB or less.')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      setSelectedFile({
        fileName: file.name,
        mimeType: file.type,
        dataUrl,
        sizeBytes: file.size,
      })
      if (!templateName.trim()) {
        const defaultName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')
        setTemplateName(defaultName)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSubmit = async () => {
    if (!selectedFile) return
    setIsSubmitting(true)
    setUploadError('')
    try {
      const newTemplate = await onUploadTemplate({
        kind: templateKind,
        name: templateName.trim() || selectedFile.fileName,
        fileName: selectedFile.fileName,
        mimeType: selectedFile.mimeType,
        dataUrl: selectedFile.dataUrl,
      })
      setIsUploadOpen(false)
      setSelectedFile(null)
      setTemplateName('')
      if (newTemplate?.id) {
        setSelectedTemplateId(newTemplate.id)
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not upload template.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleManualRescan = async () => {
    if (!activeTemplate || ocrScanning) return
    setOcrScanning(true)
    setOcrError('')
    try {
      const ocrResult = await onRunOcr(activeTemplate.id)
      const freshContent = await onGetTemplateContent(activeTemplate.id)
      setSelectedContent(freshContent)
      if (freshContent) {
        freshContent.ocrData = ocrResult
      }
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Manual OCR scan failed.')
    } finally {
      setOcrScanning(false)
    }
  }

  const handleRunAiMapping = async () => {
    if (!activeTemplate || isAiMapping) return
    setIsAiMapping(true)
    setOcrError('')
    try {
      const aiPlan = await window.pointOne.runLocalAiMapping(activeTemplate.id)
      if (selectedContent) {
        selectedContent.layoutPlan = aiPlan
      }
      if (onSaveLayout) {
        await onSaveLayout(activeTemplate.id, aiPlan)
      }
      setSaveSuccessMessage('Mapped with Local AI (Llama 3.2)!')
      setTimeout(() => setSaveSuccessMessage(''), 4000)
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Local AI mapping failed. Check if Ollama is running.')
    } finally {
      setIsAiMapping(false)
    }
  }

  const handleSaveLayoutConfirmation = async () => {
    if (!activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    try {
      const updatedPlan: TemplateLayoutPlan = {
        ...activeLayoutPlan,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }
      await onSaveLayout(activeTemplate.id, updatedPlan)
      setSaveSuccessMessage('Layout template configuration saved locally!')
      setTimeout(() => setSaveSuccessMessage(''), 3000)
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Could not save layout plan.')
    }
  }

  const handleUpdateSlotRole = async (newRole: SemanticSlotRole) => {
    if (!editingSlot || !activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    const option = ROLE_OPTIONS.find((o) => o.role === newRole)
    const updatedSlots = activeLayoutPlan.slots.map((s) =>
      s.id === editingSlot.id ? { ...s, role: newRole, label: option?.label || s.label } : s,
    )
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      slots: updatedSlots,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    setEditingSlot(null)
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) {
      selectedContent.layoutPlan = updatedPlan
    }
  }

  const handleNudgeSlot = async (dx: number, dy: number, dw: number, dh: number) => {
    if (!editingSlot || !activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    const updatedBox = {
      x: Number(Math.max(0, Math.min(95, editingSlot.targetBox.x + dx)).toFixed(2)),
      y: Number(Math.max(0, Math.min(95, editingSlot.targetBox.y + dy)).toFixed(2)),
      width: Number(Math.max(4, Math.min(95, editingSlot.targetBox.width + dw)).toFixed(2)),
      height: Number(Math.max(1.5, Math.min(50, editingSlot.targetBox.height + dh)).toFixed(2)),
    }
    const updatedSlot = { ...editingSlot, targetBox: updatedBox }
    setEditingSlot(updatedSlot)
    const updatedSlots = activeLayoutPlan.slots.map((s) => (s.id === editingSlot.id ? updatedSlot : s))
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      slots: updatedSlots,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) {
      selectedContent.layoutPlan = updatedPlan
    }
  }

  const renderCanvasContent = (isModal: boolean) => {
    if (!selectedContent) return null
    if (!activeOcrData?.previewDataUrl && selectedContent.mimeType === 'application/pdf') {
      return (
        <div className="ocr-canvas-container">
          <iframe
            src={selectedContent.dataUrl}
            title={selectedContent.name}
            className="ocr-pdf-frame"
          />
        </div>
      )
    }

    return (
      <div className="ocr-canvas-container" style={{ position: 'relative' }}>
        <img
          src={activeOcrData?.previewDataUrl || selectedContent.dataUrl}
          alt={selectedContent.name}
          className="ocr-template-image"
          onClick={() => {
            if (!editingSlot && !isModal) {
              setIsEnlarged(true)
            } else {
              setEditingSlot(null)
            }
          }}
          style={{ cursor: !isModal ? 'zoom-in' : 'default' }}
        />

        {/* Floating Hint Pill when in normal split view */}
        {!isModal && (
          <button
            type="button"
            className="ocr-click-to-enlarge-hint"
            onClick={(e) => {
              e.stopPropagation()
              setIsEnlarged(true)
            }}
            title="Click to enlarge for detailed review"
          >
            ⛶ Click to Enlarge
          </button>
        )}

        {/* Layer 1: Green OCR Recognized Labels */}
        {showOcrBoxes && activeOcrData && (
          <div className="ocr-boxes-overlay">
            {activeOcrData.blocks.map((block) => (
              <div
                key={block.id}
                className={`ocr-box-item${hoveredBlockId === block.id ? ' is-hovered' : ''}`}
                style={{
                  left: `${block.box.x}%`,
                  top: `${block.box.y}%`,
                  width: `${block.box.width}%`,
                  height: `${block.box.height}%`,
                }}
                onMouseEnter={() => setHoveredBlockId(block.id)}
                onMouseLeave={() => setHoveredBlockId(null)}
              >
                <span className="ocr-tooltip-text">{block.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Layer 2: Purple Dynamic Table Grid */}
        {showTableGrid && activeLayoutPlan?.tableLayout && (
          <div className="ocr-table-grid-overlay">
            {/* Header Band */}
            <div
              className="ocr-table-header-band"
              style={{
                left: `${activeLayoutPlan.tableLayout.columns[0]?.xPercent || 5}%`,
                top: `${activeLayoutPlan.tableLayout.headerY}%`,
                width: `${
                  (activeLayoutPlan.tableLayout.columns[
                    activeLayoutPlan.tableLayout.columns.length - 1
                  ]?.xPercent || 90) +
                  (activeLayoutPlan.tableLayout.columns[
                    activeLayoutPlan.tableLayout.columns.length - 1
                  ]?.widthPercent || 10) -
                  (activeLayoutPlan.tableLayout.columns[0]?.xPercent || 5)
                }%`,
                height: `${activeLayoutPlan.tableLayout.headerHeight}%`,
              }}
            >
              <span className="ocr-table-badge-tag">
                Line Items Table ({activeLayoutPlan.tableLayout.columns.length} cols)
              </span>
            </div>

            {/* Table Body Container & Vertical Columns */}
            <div
              className="ocr-table-body-zone"
              style={{
                left: `${activeLayoutPlan.tableLayout.columns[0]?.xPercent || 5}%`,
                top: `${activeLayoutPlan.tableLayout.startY}%`,
                width: `${
                  (activeLayoutPlan.tableLayout.columns[
                    activeLayoutPlan.tableLayout.columns.length - 1
                  ]?.xPercent || 90) +
                  (activeLayoutPlan.tableLayout.columns[
                    activeLayoutPlan.tableLayout.columns.length - 1
                  ]?.widthPercent || 10) -
                  (activeLayoutPlan.tableLayout.columns[0]?.xPercent || 5)
                }%`,
                height: `${
                  activeLayoutPlan.tableLayout.endY -
                  activeLayoutPlan.tableLayout.startY
                }%`,
              }}
            >
              {/* Dotted Row Guides */}
              {[0, 1, 2, 3, 4, 5, 6, 7].map((rowIndex) => {
                const rowTop = rowIndex * (activeLayoutPlan.tableLayout?.rowHeight || 3.5)
                if (rowTop > (activeLayoutPlan.tableLayout?.endY || 80) - (activeLayoutPlan.tableLayout?.startY || 40)) return null
                return (
                  <div
                    key={`row-guide-${rowIndex}`}
                    className="ocr-table-row-guide"
                    style={{ top: `${rowTop}%`, height: '1px' }}
                  />
                )
              })}
            </div>

            {/* Individual Column Guidelines */}
            {activeLayoutPlan.tableLayout.columns.map((col) => (
              <div
                key={col.id}
                className="ocr-table-col-divider"
                style={{
                  left: `${col.xPercent}%`,
                  width: `${col.widthPercent}%`,
                  top: `${activeLayoutPlan.tableLayout?.headerY}%`,
                  height: `${
                    (activeLayoutPlan.tableLayout?.endY || 80) -
                    (activeLayoutPlan.tableLayout?.headerY || 40)
                  }%`,
                }}
              >
                <span className="ocr-col-header-pill">{col.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Layer 3: Cyan Value Target Slots */}
        {showTargetSlots && activeLayoutPlan && (
          <div className="ocr-target-slots-overlay">
            {activeLayoutPlan.slots.map((slot) => {
              const isHovered = hoveredSlotId === slot.id
              return (
                <div
                  key={slot.id}
                  className={`ocr-target-slot-item${isHovered ? ' is-hovered' : ''}`}
                  style={{
                    left: `${slot.targetBox.x}%`,
                    top: `${slot.targetBox.y}%`,
                    width: `${slot.targetBox.width}%`,
                    height: `${slot.targetBox.height}%`,
                  }}
                  onMouseEnter={() => setHoveredSlotId(slot.id)}
                  onMouseLeave={() => setHoveredSlotId(null)}
                  onClick={(e) => {
                    e.stopPropagation()
                    setEditingSlot(slot)
                  }}
                  title={`Click to configure: ${slot.label}`}
                >
                  <span className="ocr-target-badge">{slot.label}</span>
                </div>
              )
            })}
          </div>
        )}

        {/* Role Edit Popover */}
        {editingSlot && (
          <div
            className="ocr-slot-popover"
            style={{
              left: `${Math.min(75, editingSlot.targetBox.x)}%`,
              top: `${editingSlot.targetBox.y + editingSlot.targetBox.height + 1}%`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ocr-slot-popover-title">Configure Value Slot</div>
            <select
              className="ocr-slot-select"
              value={editingSlot.role}
              onChange={(e) => handleUpdateSlotRole(e.target.value as SemanticSlotRole)}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.role} value={opt.role}>
                  {opt.label}
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: '3px', alignItems: 'center', justifyContent: 'center', margin: '4px 0' }}>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(-1, 0, 0, 0)} title="Nudge Left">◀</button>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(0, -0.6, 0, 0)} title="Nudge Up">▲</button>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(0, 0.6, 0, 0)} title="Nudge Down">▼</button>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(1, 0, 0, 0)} title="Nudge Right">▶</button>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(0, 0, 2, 0)} title="Widen">W+</button>
              <button type="button" className="secondary-button" style={{ padding: '2px 6px', fontSize: '10px' }} onClick={() => handleNudgeSlot(0, 0, -2, 0)} title="Narrow">W-</button>
            </div>
            <div className="ocr-slot-actions">
              <button
                className="secondary-button"
                type="button"
                style={{ padding: '2px 8px', fontSize: '11px' }}
                onClick={() => setEditingSlot(null)}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  const commercialCount = templates.filter((t) => t.kind === 'commercial').length
  const proformaCount = templates.filter((t) => t.kind === 'proforma').length
  const otherCount = templates.filter((t) => t.kind === 'other').length

  return (
    <>
      <div className="section-header">
        <div>
          <h2>Templates &amp; Layout Mapping</h2>
          <p>
            Your stationery is scanned entirely on this device. The local engine automatically maps
            where invoice numbers, contact info, and line item tables align.
          </p>
        </div>
        <button
          className="issue-button"
          type="button"
          onClick={() => {
            setSelectedFile(null)
            setTemplateName('')
            setTemplateKind('commercial')
            setUploadError('')
            setIsUploadOpen(true)
          }}
        >
          ＋ Upload template
        </button>
      </div>

      {error && (
        <p className="storage-error" role="alert">
          {error}
        </p>
      )}

      {/* Upload Dialog Modal */}
      {isUploadOpen && (
        <div className="modal-backdrop" onClick={() => !isSubmitting && setIsUploadOpen(false)}>
          <section
            className="modal-card template-upload-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="modal-header">
              <div>
                <span className="badge">NEW STATIONERY</span>
                <h3>Upload Document Template</h3>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setIsUploadOpen(false)}
                disabled={isSubmitting}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <p className="modal-lead">
              Upload your branded PDF, PNG, or JPG document. Point One keeps all files local and
              automatically detects printable text areas.
            </p>

            <div
              className={`dropzone${isDragging ? ' dragover' : ''}${selectedFile ? ' has-file' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={handleChooseFile}
              role="button"
              tabIndex={0}
            >
              {selectedFile ? (
                <div className="dropzone-file-info">
                  <div className="file-icon">
                    {selectedFile.mimeType === 'application/pdf' ? '📄' : '🖼'}
                  </div>
                  <div>
                    <strong>{selectedFile.fileName}</strong>
                    <span>{formatSize(selectedFile.sizeBytes)}</span>
                  </div>
                  <button
                    className="text-button"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedFile(null)
                    }}
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="dropzone-prompt">
                  <strong>Click to browse or drop file here</strong>
                  <span>Supports PDF, PNG, JPG (up to 25 MB)</span>
                </div>
              )}
            </div>

            <div className="template-form-grid">
              <label className="field">
                Template name
                <input
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="e.g. Invoice Standard Layout"
                />
              </label>

              <label className="field">
                Document type
                <select
                  value={templateKind}
                  onChange={(e) => setTemplateKind(e.target.value as TemplateKind)}
                >
                  <option value="commercial">Invoice</option>
                  <option value="proforma">Proforma invoice</option>
                  <option value="other">Letterhead</option>
                </select>
              </label>
            </div>

            {uploadError && (
              <p className="storage-error" role="alert">
                {uploadError}
              </p>
            )}

            <div className="void-dialog-actions">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setIsUploadOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                className="issue-button"
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !selectedFile}
              >
                {isSubmitting ? 'Uploading & Scanning…' : 'Save template'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="template-filter-bar">
        <button
          className={`template-tab${filterKind === 'all' ? ' active' : ''}`}
          onClick={() => setFilterKind('all')}
        >
          All documents <span>{templates.length}</span>
        </button>
        <button
          className={`template-tab${filterKind === 'commercial' ? ' active' : ''}`}
          onClick={() => setFilterKind('commercial')}
        >
          Invoice <span>{commercialCount}</span>
        </button>
        <button
          className={`template-tab${filterKind === 'proforma' ? ' active' : ''}`}
          onClick={() => setFilterKind('proforma')}
        >
          Proforma <span>{proformaCount}</span>
        </button>
        <button
          className={`template-tab${filterKind === 'other' ? ' active' : ''}`}
          onClick={() => setFilterKind('other')}
        >
          Letterhead <span>{otherCount}</span>
        </button>
      </div>

      {/* 2-Column Split Workspace */}
      <div className="templates-split-workspace">
        {/* Left Column: List of Template Cards */}
        <div className="templates-sidebar-column">
          {isLoading ? (
            <div className="history-empty">Loading your templates…</div>
          ) : filteredTemplates.length === 0 ? (
            <div className="template-empty-card">
              <div className="empty-icon">▧</div>
              <h3>No templates found</h3>
              <p>
                {filterKind === 'all'
                  ? 'Upload your invoice, proforma, or letterhead templates. You can then preview documents directly against your real brand designs.'
                  : `No ${filterKind === 'commercial' ? 'invoice' : filterKind === 'proforma' ? 'proforma' : 'letterhead'} templates uploaded yet.`}
              </p>
              <button
                className="issue-button"
                type="button"
                onClick={() => {
                  setIsUploadOpen(true)
                  if (filterKind !== 'all') setTemplateKind(filterKind)
                }}
              >
                ＋ Upload a template
              </button>
            </div>
          ) : (
            <div className="templates-stacked-list">
              {filteredTemplates.map((template) => {
                const isSelected = template.id === selectedTemplateId
                const blockCount = template.ocrData?.blocks?.length ?? 0
                const slotCount = template.layoutPlan?.slots?.length ?? 0
                return (
                  <div
                    key={template.id}
                    className={`template-compact-card${isSelected ? ' is-active' : ''}`}
                    onClick={() => setSelectedTemplateId(template.id)}
                  >
                    <div className="compact-card-header">
                      <span className="compact-card-badge">
                        {template.kind === 'commercial'
                          ? 'INVOICE'
                          : template.kind === 'proforma'
                            ? 'PROFORMA'
                            : 'LETTERHEAD'}
                      </span>
                      <span className="compact-card-format">
                        {template.mimeType === 'application/pdf' ? 'PDF' : 'IMAGE'}
                      </span>
                    </div>

                    <h4 className="compact-card-title">{template.name}</h4>
                    <p className="compact-card-file">
                      <span>{template.fileName}</span> · <span>{formatSize(template.sizeBytes)}</span>
                    </p>

                    <div className="compact-card-footer">
                      <span className="ocr-pill-status">
                        {blockCount > 0 ? (
                          <>
                            <i className="status-dot dot-active" />
                            {slotCount > 0 ? `${slotCount} slots mapped` : `${blockCount} areas read`}
                          </>
                        ) : (
                          <>
                            <i className="status-dot" />
                            Ready to scan
                          </>
                        )}
                      </span>
                      <button
                        className="text-button danger-text"
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void onDeleteTemplate(template.id, template.name)
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Column: Interactive Layout Mapped Preview */}
        <div className="templates-preview-column">
          {activeTemplate && selectedContent ? (
            <div className="ocr-preview-panel">
              <header className="ocr-panel-toolbar">
                <div className="ocr-panel-title-area">
                  <div className="ocr-panel-headings">
                    <h3>{activeTemplate.name}</h3>
                    <span>
                      {activeTemplate.fileName} ({formatSize(activeTemplate.sizeBytes)})
                    </span>
                  </div>
                  {activeLayoutPlan && (
                    <span className="ocr-detected-pill">
                      <span className="pulse-green-dot" />
                      {activeLayoutPlan.slots.length} Value Slots
                      {activeLayoutPlan.tableLayout
                        ? ` · Table (${activeLayoutPlan.tableLayout.columns.length} cols)`
                        : ''}
                    </span>
                  )}
                </div>

                {/* Layer Toggles & Actions */}
                <div className="ocr-panel-controls">
                  <div className="ocr-mode-toggles">
                    <label className="ocr-toggle-pill pill-green">
                      <input
                        type="checkbox"
                        checked={showOcrBoxes}
                        onChange={(e) => setShowOcrBoxes(e.target.checked)}
                      />
                      <span>OCR Labels</span>
                    </label>

                    <label className="ocr-toggle-pill">
                      <input
                        type="checkbox"
                        checked={showTargetSlots}
                        onChange={(e) => setShowTargetSlots(e.target.checked)}
                      />
                      <span>Value Targets</span>
                    </label>

                    <label className="ocr-toggle-pill pill-purple">
                      <input
                        type="checkbox"
                        checked={showTableGrid}
                        onChange={(e) => setShowTableGrid(e.target.checked)}
                      />
                      <span>Table Grid</span>
                    </label>
                  </div>

                  <button
                    className="issue-button"
                    type="button"
                    style={{
                      padding: '6px 12px',
                      fontSize: '11px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: localAiStatus.available ? 'linear-gradient(135deg, #4f46e5, #7c3aed)' : '#4b5563',
                    }}
                    onClick={handleRunAiMapping}
                    disabled={isAiMapping || !activeTemplate || !activeOcrData}
                    title={
                      localAiStatus.available
                        ? `Local AI Ready (${localAiStatus.models.join(', ') || 'Llama 3.2'})`
                        : 'Local AI service is setting up or offline'
                    }
                  >
                    {isAiMapping ? '✦ AI Thinking…' : '✦ Map with Local AI'}
                  </button>

                  {onSaveLayout && activeLayoutPlan && (
                    <button
                      className="issue-button"
                      type="button"
                      style={{ padding: '6px 12px', fontSize: '11px' }}
                      onClick={handleSaveLayoutConfirmation}
                      title="Save this template mapping layout permanently"
                    >
                      ✓ Save Layout
                    </button>
                  )}

                  <button
                    className="secondary-button"
                    type="button"
                    style={{ padding: '6px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px' }}
                    onClick={() => setIsEnlarged(true)}
                    title="Enlarge preview for detailed review"
                  >
                    ⛶ Enlarge
                  </button>

                  <button
                    className="secondary-button ocr-rescan-btn"
                    type="button"
                    onClick={handleManualRescan}
                    disabled={ocrScanning}
                    title="Run native Windows/macOS OCR scan again"
                  >
                    {ocrScanning ? 'Scanning…' : '⟳ Re-scan'}
                  </button>
                </div>
              </header>

              {saveSuccessMessage && (
                <p className="notice" style={{ margin: '8px 16px 0', borderRadius: '4px' }}>
                  {saveSuccessMessage}
                </p>
              )}

              {ocrError && (
                <p className="storage-error ocr-feedback-banner" role="alert">
                  {ocrError}
                </p>
              )}

              <div className="ocr-paper-stage">
                <div className="ocr-paper-viewport">
                  {contentLoading ? (
                    <div className="history-empty">Loading template file…</div>
                  ) : (
                    renderCanvasContent(false)
                  )}

                  {/* Scanning Laser Beam Animation */}
                  {ocrScanning && (
                    <div className="ocr-laser-curtain">
                      <div className="ocr-laser-beam" />
                      <div className="ocr-scanning-pill">
                        <span className="pulse-green-dot" />
                        Scanning template with local AI eyes…
                      </div>
                    </div>
                  )}

                  {/* Local LLM Thinking Curtain */}
                  {isAiMapping && (
                    <div className="ocr-laser-curtain">
                      <div className="ocr-laser-beam" style={{ background: 'linear-gradient(90deg, transparent, #6366f1, #a855f7, #6366f1, transparent)' }} />
                      <div className="ocr-scanning-pill" style={{ background: '#1e1b4b', border: '1px solid #6366f1' }}>
                        <span className="pulse-green-dot" style={{ background: '#818cf8' }} />
                        Llama 3.2 is analyzing layout &amp; custom labels…
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="ocr-empty-placeholder">
              <div className="empty-icon">⌑</div>
              <h3>Template OCR Preview</h3>
              <p>
                Select a template from the list on the left or upload a new stationery file to view
                the automatically mapped text areas and value insertion slots.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Enlarged Inspection Modal */}
      {isEnlarged && activeTemplate && selectedContent && (
        <div className="ocr-enlarge-modal-backdrop" onClick={() => setIsEnlarged(false)}>
          <header className="ocr-enlarge-header" onClick={(e) => e.stopPropagation()}>
            <div className="ocr-enlarge-title">
              <h3>{activeTemplate.name}</h3>
              <span>{activeTemplate.fileName} ({formatSize(activeTemplate.sizeBytes)})</span>
            </div>

            <div className="ocr-mode-toggles">
              <label className="ocr-toggle-pill pill-green">
                <input
                  type="checkbox"
                  checked={showOcrBoxes}
                  onChange={(e) => setShowOcrBoxes(e.target.checked)}
                />
                <span>OCR Labels</span>
              </label>

              <label className="ocr-toggle-pill">
                <input
                  type="checkbox"
                  checked={showTargetSlots}
                  onChange={(e) => setShowTargetSlots(e.target.checked)}
                />
                <span>Value Targets</span>
              </label>

              <label className="ocr-toggle-pill pill-purple">
                <input
                  type="checkbox"
                  checked={showTableGrid}
                  onChange={(e) => setShowTableGrid(e.target.checked)}
                />
                <span>Table Grid</span>
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onSaveLayout && activeLayoutPlan && (
                <button
                  className="issue-button"
                  type="button"
                  style={{ padding: '6px 14px', fontSize: '11px' }}
                  onClick={handleSaveLayoutConfirmation}
                >
                  ✓ Save Layout
                </button>
              )}
              <button
                className="secondary-button"
                type="button"
                style={{ padding: '6px 14px', fontSize: '11px' }}
                onClick={() => setIsEnlarged(false)}
              >
                ✕ Close (Esc)
              </button>
            </div>
          </header>

          <div className="ocr-enlarge-body" onClick={(e) => e.stopPropagation()}>
            <div className="ocr-enlarge-viewport">
              {renderCanvasContent(true)}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
