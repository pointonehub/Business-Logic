import { useEffect, useState, useRef, type DragEvent } from 'react'
import {
  type DocumentTemplate,
  type DocumentTemplateContent,
  type OcrBoundingBox,
  type OcrDetectedBlock,
  type SemanticSlotRole,
  type TableColumnMapping,
  type TableColumnRole,
  type TemplateKind,
  type TemplateLayoutPlan,
  type TemplateOcrResult,
  type TemplateSlotMapping,
  type TemplateTableLayout,
  inferTableColumnRole,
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

/**
 * Normalizes any human-readable label into a clean variable key.
 * Common invoice terms map to standard keys (e.g. "Invoice #" -> "invoice_number", "Due Date" -> "due_date")
 * Any custom label is slugified into snake_case (e.g. "Vehicle VIN" -> "vehicle_vin").
 */
function slugifyVariableKey(label: string, isCheckbox = false): string {
  if (isCheckbox) return 'checkbox'
  const clean = label.trim().toLowerCase()
  if (clean.includes('inv') && (clean.includes('no') || clean.includes('num') || clean.includes('#'))) {
    return 'invoice_number'
  }
  if (clean.includes('due') && clean.includes('date')) {
    return 'due_date'
  }
  if (clean.includes('date')) {
    return 'issue_date'
  }
  if (clean.includes('bill to') || clean.includes('customer name') || clean.includes('client name')) {
    return 'customer_name'
  }
  if (clean.includes('ship to') && clean.includes('name')) {
    return 'ship_to_name'
  }
  if (clean.includes('ship to') || clean.includes('shipping address')) {
    return 'customer_address'
  }
  if (clean.includes('address')) {
    return 'customer_address'
  }
  if (clean.includes('email')) {
    return 'customer_email'
  }
  if (clean.includes('phone') || clean.includes('tel') || clean.includes('mobile')) {
    return 'customer_phone'
  }
  if (clean.includes('po') && (clean.includes('no') || clean.includes('#') || clean.includes('num') || clean.includes('order'))) {
    return 'po_number'
  }
  if (clean.includes('customer id') || clean.includes('client id') || clean.includes('account #') || clean.includes('account no')) {
    return 'customer_id'
  }
  if (
    clean === 'subtotal' ||
    clean.includes('sub total') ||
    clean.includes('sub-total') ||
    clean.includes('excluding vat') ||
    clean.includes('net total')
  ) {
    return 'subtotal'
  }
  if (
    clean === 'tax' ||
    clean.includes('vat') ||
    clean.includes('sales tax') ||
    clean.includes('tax (%)') ||
    clean.includes('vat (%)')
  ) {
    return 'tax'
  }
  if (
    clean === 'total' ||
    clean.includes('grand total') ||
    clean.includes('balance due') ||
    clean.includes('gross total') ||
    clean.includes('amount payable') ||
    clean.includes('amount due') ||
    clean.includes('total due') ||
    clean.includes('total amount') ||
    clean.includes('invoice total') ||
    (clean.includes('total') && !clean.includes('sub') && !clean.includes('item') && !clean.includes('qty'))
  ) {
    return 'total'
  }
  if (clean.includes('note') || clean.includes('term') || clean.includes('instruction')) {
    return 'notes'
  }
  // Universal fallback slug: converts "Vehicle VIN #" -> "vehicle_vin"
  const slug = clean
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return slug || 'custom_field'
}

/**
 * Automatically inspects the table header strip on the invoice document,
 * finds all OCR detected words, clusters multi-word titles, sorts left-to-right,
 * and generates matching columns with proportional width percentages.
 */
function detectHeaderHeight(
  tableBox: { x: number; y: number; width: number; height: number },
  blocks: OcrDetectedBlock[] | undefined
): number {
  if (!blocks || blocks.length === 0) return 2.3

  const headerTop = tableBox.y - 1.0
  const headerSearchBottom = tableBox.y + Math.min(6.0, Math.max(3.0, tableBox.height * 0.22))
  const tableLeft = tableBox.x - 1.5
  const tableRight = tableBox.x + tableBox.width + 1.5

  const headerBlocks = blocks.filter((b) => {
    const text = (b.text || '').trim()
    if (!text || text.length === 0 || /^[|\-=_~.]+$/.test(text)) return false
    const cy = b.box.y + b.box.height / 2
    const cx = b.box.x + b.box.width / 2
    return cy >= headerTop && cy <= headerSearchBottom && cx >= tableLeft && cx <= tableRight
  })

  if (headerBlocks.length > 0) {
    const maxBottom = Math.max(...headerBlocks.map((b) => b.box.y + b.box.height))
    // Add small clearance padding (0.3% - 0.4%) below header text
    const measuredHeight = maxBottom - tableBox.y + 0.35
    return Number(Math.max(1.8, Math.min(3.2, measuredHeight)).toFixed(2))
  }

  return 2.3
}

function detectColumnsFromHeaderStrip(
  tableBox: { x: number; y: number; width: number; height: number },
  blocks: OcrDetectedBlock[] | undefined,
  headerHeightPercent?: number
): TableColumnMapping[] {
  if (!blocks || blocks.length === 0) {
    return [
      { id: `col-${Date.now()}-1`, key: 'column_1', label: 'Column 1', xPercent: 0, widthPercent: 100 },
    ]
  }

  const headerY = tableBox.y
  const actualHeaderH = headerHeightPercent || detectHeaderHeight(tableBox, blocks)
  const headerTop = headerY - 1.2
  const headerBottom = headerY + actualHeaderH + 1.4
  const tableLeft = tableBox.x - 1.5
  const tableRight = tableBox.x + tableBox.width + 1.5

  // 1. Gather all OCR words situated within the header strip
  let candidateBlocks = blocks.filter((b) => {
    const text = (b.text || '').trim()
    if (!text || text.length === 0) return false
    if (/^[|\-=_~.]+$/.test(text)) return false

    const cy = b.box.y + b.box.height / 2
    const cx = b.box.x + b.box.width / 2

    return cy >= headerTop && cy <= headerBottom && cx >= tableLeft && cx <= tableRight
  })

  // Fallback: If header drawn slightly offset, search top 28% of table
  if (candidateBlocks.length === 0) {
    const deeperBottom = headerY + Math.max(4.0, tableBox.height * 0.28)
    candidateBlocks = blocks.filter((b) => {
      const text = (b.text || '').trim()
      if (!text || /^[|\-=_~.]+$/.test(text)) return false
      const cy = b.box.y + b.box.height / 2
      const cx = b.box.x + b.box.width / 2
      return cy >= headerTop && cy <= deeperBottom && cx >= tableLeft && cx <= tableRight
    })
  }

  if (candidateBlocks.length === 0) {
    return [
      { id: `col-${Date.now()}-1`, key: 'column_1', label: 'Column 1', xPercent: 0, widthPercent: 100 },
    ]
  }

  // 2. Sort candidate blocks from left to right by horizontal position
  const sortedBlocks = [...candidateBlocks].sort((a, b) => a.box.x - b.box.x)

  // 3. Cluster adjacent or stacked words into columns (e.g. "Unit" + "Price", "Item" + "#")
  type ColumnCluster = {
    words: string[]
    left: number
    right: number
    cx: number
  }

  const clusters: ColumnCluster[] = []
  for (const block of sortedBlocks) {
    const bLeft = block.box.x
    const bRight = block.box.x + block.box.width
    const bCx = (bLeft + bRight) / 2

    const last = clusters[clusters.length - 1]
    const gap = last ? bLeft - last.right : 999
    const centerDist = last ? Math.abs(bCx - last.cx) : 999

    // Group if horizontally adjacent with small gap (<= 2.8% canvas width)
    // or if vertically stacked on two lines (centerDist <= 3.2% canvas width)
    if (last && (gap <= 2.8 || centerDist <= 3.2)) {
      last.words.push(block.text.trim())
      last.left = Math.min(last.left, bLeft)
      last.right = Math.max(last.right, bRight)
      last.cx = (last.left + last.right) / 2
    } else {
      clusters.push({
        words: [block.text.trim()],
        left: bLeft,
        right: bRight,
        cx: bCx,
      })
    }
  }

  if (clusters.length === 0) {
    return [
      { id: `col-${Date.now()}-1`, key: 'column_1', label: 'Column 1', xPercent: 0, widthPercent: 100 },
    ]
  }

  // 4. Calculate relative widths and horizontal boundaries across 100% of the table
  const tblX = tableBox.x
  const tblW = Math.max(5, tableBox.width)

  const splitPoints: number[] = [0]
  for (let i = 0; i < clusters.length - 1; i++) {
    const midpoint = (clusters[i].right + clusters[i + 1].left) / 2
    const relPercent = Math.max(splitPoints[i] + 4, Math.min(96, ((midpoint - tblX) / tblW) * 100))
    splitPoints.push(Number(relPercent.toFixed(1)))
  }
  splitPoints.push(100)

  const columns: TableColumnMapping[] = clusters.map((cluster, idx) => {
    const rawLabel = cluster.words.join(' ').trim()
    const cleanLabel = rawLabel.replace(/\s+/g, ' ') || `Column ${idx + 1}`
    const xPercent = splitPoints[idx]
    const widthPercent = Number(Math.max(4, splitPoints[idx + 1] - splitPoints[idx]).toFixed(1))
    const key = slugifyVariableKey(cleanLabel)
    const role = inferTableColumnRole(cleanLabel, key)

    return {
      id: `col-${Date.now()}-${idx + 1}`,
      key,
      label: cleanLabel,
      xPercent,
      widthPercent,
      role,
    }
  })

  // Normalize widths so the sum equals exactly 100%
  const total = columns.reduce((acc, c) => acc + c.widthPercent, 0)
  if (Math.abs(total - 100) > 0.1 && columns.length > 0) {
    const diff = 100 - total
    columns[columns.length - 1].widthPercent = Number(
      (columns[columns.length - 1].widthPercent + diff).toFixed(1)
    )
  }

  return columns
}

/**
 * Magnetic snap helper:
 * Finds the nearest OpenCV box to the drawn rectangle if IoU is high or centroid is within snap distance.
 */
function findSnapBox(drawn: OcrBoundingBox, openCvBoxes?: OcrBoundingBox[]): OcrBoundingBox | null {
  if (!openCvBoxes || openCvBoxes.length === 0) return null
  if (drawn.width < 0.4 && drawn.height < 0.4) return null

  const drawnCx = drawn.x + drawn.width / 2
  const drawnCy = drawn.y + drawn.height / 2

  let bestMatch: { box: OcrBoundingBox; score: number } | null = null

  for (const box of openCvBoxes) {
    const interLeft = Math.max(drawn.x, box.x)
    const interTop = Math.max(drawn.y, box.y)
    const interRight = Math.min(drawn.x + drawn.width, box.x + box.width)
    const interBottom = Math.min(drawn.y + drawn.height, box.y + box.height)
    const interArea = Math.max(0, interRight - interLeft) * Math.max(0, interBottom - interTop)
    const drawnArea = drawn.width * drawn.height
    const boxArea = box.width * box.height
    const unionArea = drawnArea + boxArea - interArea
    const iou = unionArea > 0 ? interArea / unionArea : 0

    const boxCx = box.x + box.width / 2
    const boxCy = box.y + box.height / 2
    const dist = Math.hypot(drawnCx - boxCx, drawnCy - boxCy)

    const isClose = iou >= 0.35 || (dist <= 4.0 && Math.abs(drawn.width - box.width) <= 8 && Math.abs(drawn.height - box.height) <= 6)

    if (isClose) {
      const score = iou * 2.5 - dist * 0.1
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { box, score }
      }
    }
  }

  return bestMatch ? bestMatch.box : null
}

/**
 * OCR Suggestive Label & Role Inference:
 * Looks for OCR text labels immediately to the left or above the target box,
 * and sets the Field Label directly from OCR text, auto-generating the background role key.
 */
function inferSlotRoleAndLabel(
  targetBox: OcrBoundingBox,
  blocks?: OcrDetectedBlock[],
  forceCheckbox?: boolean,
): { role: SemanticSlotRole; label: string; isCheckbox: boolean } {
  const isCheckboxSized = forceCheckbox || (targetBox.width <= 5 && targetBox.height <= 5)

  if (!blocks || blocks.length === 0) {
    if (isCheckboxSized) {
      return { role: 'checkbox', label: 'Checkbox Option (✓)', isCheckbox: true }
    }
    return { role: 'custom_field', label: 'Custom Field', isCheckbox: false }
  }

  let bestCandidate: { block: OcrDetectedBlock; score: number } | null = null

  for (const b of blocks) {
    const bRight = b.box.x + b.box.width
    const bBottom = b.box.y + b.box.height
    const bCx = b.box.x + b.box.width / 2
    const bCy = b.box.y + b.box.height / 2

    // Check if block is immediately to the LEFT (within 28% of page width, overlapping in Y)
    const isToLeft = bRight <= targetBox.x + 2.5 && b.box.x >= targetBox.x - 30
    const yOverlap = Math.max(0, Math.min(bBottom, targetBox.y + targetBox.height) - Math.max(b.box.y, targetBox.y))
    const hasYOverlap = yOverlap > 0 || Math.abs(bCy - (targetBox.y + targetBox.height / 2)) < 3.5

    // Check if block is immediately ABOVE (within 10% of page height, overlapping in X)
    const isAbove = bBottom <= targetBox.y + 2 && b.box.y >= targetBox.y - 12
    const xOverlap = Math.max(0, Math.min(bRight, targetBox.x + targetBox.width) - Math.max(b.box.x, targetBox.x))
    const hasXOverlap = xOverlap > 0 || Math.abs(bCx - (targetBox.x + targetBox.width / 2)) < 5

    // Check if block is INSIDE
    const isInside =
      b.box.x >= targetBox.x - 1 &&
      bRight <= targetBox.x + targetBox.width + 1 &&
      b.box.y >= targetBox.y - 1 &&
      bBottom <= targetBox.y + targetBox.height + 1

    let score = Infinity
    if (isToLeft && hasYOverlap) {
      score = targetBox.x - bRight
    } else if (isAbove && hasXOverlap) {
      score = (targetBox.y - bBottom) * 2
    } else if (isInside) {
      score = 0.5
    }

    if (score < 30) {
      if (!bestCandidate || score < bestCandidate.score) {
        bestCandidate = { block: b, score }
      }
    }
  }

  const rawText = bestCandidate ? bestCandidate.block.text.replace(/[:\-–—]+$/, '').trim() : ''
  const lower = rawText.toLowerCase()

  // Checkbox detection
  const isCheckbox =
    isCheckboxSized ||
    lower.includes('card') ||
    lower.includes('transfer') ||
    lower.includes('cash') ||
    lower.includes('paypal') ||
    lower.includes('check')

  if (isCheckbox) {
    const label = rawText ? `✓ ${rawText}` : 'Checkbox Option (✓)'
    return { role: 'checkbox', label, isCheckbox: true }
  }

  const label = rawText || 'Custom Field'
  const role = slugifyVariableKey(label)
  return { role, label, isCheckbox: false }
}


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

  // Interactive Click & Drag Drawing State
  const [isDrawing, setIsDrawing] = useState(false)
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null)
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null)
  const [snappedBox, setSnappedBox] = useState<OcrBoundingBox | null>(null)
  const [enableSnapping, setEnableSnapping] = useState(true)
  const activeContainerRef = useRef<HTMLDivElement | null>(null)

  // Active Drawing Tool / Mode: 'auto' | 'text' | 'checkbox' | 'table' | 'notes'
  const [activeDrawingTool, setActiveDrawingTool] = useState<'auto' | 'text' | 'checkbox' | 'table' | 'notes'>('auto')
  const [draggedToolType, setDraggedToolType] = useState<'text' | 'checkbox' | 'table' | 'notes' | null>(null)
  const [dropGhost, setDropGhost] = useState<{
    x: number
    y: number
    width: number
    height: number
    isSnapped: boolean
    label: string
  } | null>(null)

  // Table Configuration & Direct Canvas Resize State
  const [isTableModalOpen, setIsTableModalOpen] = useState(false)
  const [tableResizeMode, setTableResizeMode] = useState<'height' | 'width' | null>(null)
  const [tableResizeStart, setTableResizeStart] = useState<{
    y: number
    x: number
    initialEndY: number
    initialWidth: number
  } | null>(null)

  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null)
  const [editingSlot, setEditingSlot] = useState<TemplateSlotMapping | null>(null)
  const [popoverPos, setPopoverPos] = useState<{ x: number; y: number } | null>(null)
  const isDraggingPopoverRef = useRef(false)
  const popoverDragStartRef = useRef<{ mouseX: number; mouseY: number; startX: number; startY: number } | null>(null)
  const [colDividerDragIndex, setColDividerDragIndex] = useState<number | null>(null)
  const [inlineEditingColId, setInlineEditingColId] = useState<string | null>(null)
  const [inlineEditingColTitle, setInlineEditingColTitle] = useState('')
  const [ocrError, setOcrError] = useState('')
  const [isEnlarged, setIsEnlarged] = useState(false)
  const [isSavingTemplate, setIsSavingTemplate] = useState(false)
  const [saveTemplateSuccess, setSaveTemplateSuccess] = useState(false)

  const handleSaveTemplateToDb = async () => {
    if (!activeTemplate || !onSaveLayout) return
    setIsSavingTemplate(true)
    try {
      const planToSave: TemplateLayoutPlan = {
        templateId: activeTemplate.id,
        slots: activeLayoutPlan?.slots || [],
        tableLayout: activeLayoutPlan?.tableLayout || null,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }
      await onSaveLayout(activeTemplate.id, planToSave)
      if (selectedContent) selectedContent.layoutPlan = planToSave
      setSaveTemplateSuccess(true)
      setTimeout(() => setSaveTemplateSuccess(false), 3000)
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Could not save template mappings to DB.')
    } finally {
      setIsSavingTemplate(false)
    }
  }

  // Reset custom popover position when switching or closing slots
  useEffect(() => {
    setPopoverPos(null)
  }, [editingSlot?.id])
  // Local AI Brain polling paused per user instruction
  // const [localAiStatus, setLocalAiStatus] = useState<{ available: boolean; models: string[] }>({ available: false, models: [] })
  const [isAiMapping, setIsAiMapping] = useState(false)
  const [localAiPlan, setLocalAiPlan] = useState<TemplateLayoutPlan | null>(null)

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsEnlarged(false)
        setEditingSlot(null)
        setIsTableModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const filteredTemplates = templates.filter((t) => filterKind === 'all' || t.kind === filterKind)

  // Ensure active template is strictly chosen from the current filtered list
  const activeTemplate =
    filteredTemplates.find((t) => t.id === selectedTemplateId) ||
    filteredTemplates[0] ||
    null

  // Keep selectedTemplateId in sync with the active filtered list
  useEffect(() => {
    if (activeTemplate) {
      if (selectedTemplateId !== activeTemplate.id) {
        setSelectedTemplateId(activeTemplate.id)
      }
    } else {
      setSelectedTemplateId(null)
      setSelectedContent(null)
    }
  }, [filterKind, activeTemplate?.id])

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

        // If template has not been scanned with OpenCV yet, automatically scan it
        if (!content?.ocrData || !content.ocrData.openCvBoxes) {
          setOcrScanning(true)
          void onRunOcr(activeTemplate.id)
            .then(async (freshOcr) => {
              if (active) {
                const fresh = await onGetTemplateContent(activeTemplate.id)
                if (active && fresh) {
                  fresh.ocrData = freshOcr
                  setSelectedContent(fresh)
                }
              }
            })
            .catch((e) => {
              console.warn('OCR + OpenCV scan error:', e)
            })
            .finally(() => {
              if (active) setOcrScanning(false)
            })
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

  // Active layout plan from Local AI brain or stored calibration
  const activeLayoutPlan: TemplateLayoutPlan | null =
    localAiPlan || selectedContent?.layoutPlan || activeTemplate?.layoutPlan || null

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
    if (!selectedFile) {
      setUploadError('Please choose or drop a template file first.')
      return
    }
    if (!templateName.trim()) {
      setUploadError('Please provide a name for this template.')
      return
    }
    setIsSubmitting(true)
    setUploadError('')
    try {
      const newTemplate = await onUploadTemplate({
        kind: templateKind,
        name: templateName.trim(),
        fileName: selectedFile.fileName,
        mimeType: selectedFile.mimeType,
        dataUrl: selectedFile.dataUrl,
      })
      setIsUploadOpen(false)
      setSelectedFile(null)
      setTemplateName('')
      if (newTemplate?.id) {
        setSelectedTemplateId(newTemplate.id)
        if (filterKind !== 'all' && filterKind !== newTemplate.kind) {
          setFilterKind(newTemplate.kind)
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not upload template.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRunAiMapping = async () => {
    if (!activeTemplate || isAiMapping) return
    setIsAiMapping(true)
    setOcrError('')
    try {
      const aiPlan = await window.pointOne.runLocalAiMapping(activeTemplate.id)
      setLocalAiPlan(aiPlan)
      const freshContent = await onGetTemplateContent(activeTemplate.id)
      if (freshContent) {
        setSelectedContent(freshContent)
      }
      if (onSaveLayout) {
        await onSaveLayout(activeTemplate.id, aiPlan)
      }
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Layout mapping failed.')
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
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Could not save layout plan.')
    }
  }

  const handleUpdateSlotLabel = async (newLabel: string) => {
    if (!editingSlot || !activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    const isCheckbox = editingSlot.role === 'checkbox'
    const newRole = isCheckbox ? 'checkbox' : slugifyVariableKey(newLabel)
    const updatedSlot = { ...editingSlot, label: newLabel, role: newRole }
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

  const handleToggleSlotType = async (type: 'text' | 'checkbox') => {
    if (!editingSlot || !activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    const isNowCheckbox = type === 'checkbox'
    const newRole = isNowCheckbox ? 'checkbox' : slugifyVariableKey(editingSlot.label)
    let newLabel = editingSlot.label
    if (isNowCheckbox && !newLabel.startsWith('✓')) {
      newLabel = `✓ ${newLabel}`
    } else if (!isNowCheckbox && newLabel.startsWith('✓ ')) {
      newLabel = newLabel.replace(/^✓\s*/, '')
    }
    const updatedSlot = { ...editingSlot, role: newRole, label: newLabel }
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

  const handleConvertSlotToTable = async () => {
    if (!editingSlot || !activeTemplate || !onSaveLayout) return
    const box = editingSlot.targetBox
    let tblX = box.x
    let tblW = box.width
    let tblHeaderY = box.y
    let tblH = box.height >= 12 ? box.height : Math.max(22, Math.min(55, 92 - box.y))

    // If user drew over a single header column or compact slot (box.width < 45),
    // expand it horizontally across the document's detected table area
    if (box.width < 45) {
      if (activeOcrData?.tableBoundary && activeOcrData.tableBoundary.width >= 40) {
        tblX = activeOcrData.tableBoundary.x
        tblW = activeOcrData.tableBoundary.width
        tblH = Math.max(tblH, activeOcrData.tableBoundary.height || 26)
      } else {
        const rowBlocks = (activeOcrData?.blocks || []).filter(
          (b) => Math.abs(b.box.y - box.y) < 3.5 && (b.text || '').trim().length > 0,
        )
        if (rowBlocks.length >= 2) {
          const minX = Math.min(...rowBlocks.map((b) => b.box.x))
          const maxX = Math.max(...rowBlocks.map((b) => b.box.x + b.box.width))
          tblX = Math.max(4, minX - 1)
          tblW = Math.min(94 - tblX, Math.max(50, maxX - minX + 2))
        } else {
          tblX = Math.max(4, Math.min(10, box.x))
          tblW = 84
        }
      }
    }

    const tableBox = { x: tblX, y: tblHeaderY, width: tblW, height: tblH }
    const tblHeaderHeight = 3.3 // Fixed 37px header height
    const tblStartY = tblHeaderY + tblHeaderHeight
    const tblEndY = tblHeaderY + tblH
    const detectedColumns = detectColumnsFromHeaderStrip(tableBox, activeOcrData?.blocks, tblHeaderHeight)

    const availableH = tblH - tblHeaderHeight
    const defaultRows = Math.max(4, Math.min(12, Math.round(availableH / 4.8) || 7))
    const rowHeight = Number((availableH / defaultRows).toFixed(2))
    const minRowHeightPx = Math.max(37, Math.round((rowHeight / 100) * 1120))

    const newTableLayout: TemplateTableLayout = {
      x: Number(tblX.toFixed(2)),
      y: Number(tblHeaderY.toFixed(2)),
      width: Number(tblW.toFixed(2)),
      height: Number(tblH.toFixed(2)),
      headerY: Number(tblHeaderY.toFixed(2)),
      headerHeight: 3.3,
      startY: Number(tblStartY.toFixed(2)),
      endY: Number(tblEndY.toFixed(2)),
      rowHeight,
      minRowHeightPx,
      maxRows: defaultRows,
      columns: detectedColumns,
    }

    // Remove current slot so it does not remain under the table
    const updatedSlots = (activeLayoutPlan?.slots || []).filter((s) => s.id !== editingSlot.id)
    const updatedPlan: TemplateLayoutPlan = {
      templateId: activeTemplate.id,
      slots: updatedSlots,
      tableLayout: newTableLayout,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }

    setEditingSlot(null)
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) {
      selectedContent.layoutPlan = updatedPlan
    }
  }

  const handleDeleteSlot = async (slotId: string) => {
    if (!activeTemplate || !activeLayoutPlan || !onSaveLayout) return
    const updatedSlots = activeLayoutPlan.slots.filter((s) => s.id !== slotId)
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

  const handleClearAllSlots = async () => {
    if (!activeTemplate || !onSaveLayout) return
    if (!window.confirm('Clear all mapped fields on this template?')) return
    const updatedPlan: TemplateLayoutPlan = {
      templateId: activeTemplate.id,
      slots: [],
      tableLayout: null,
      isCalibrated: false,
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
      width: Number(Math.max(2, Math.min(95, editingSlot.targetBox.width + dw)).toFixed(2)),
      height: Number(Math.max(1, Math.min(50, editingSlot.targetBox.height + dh)).toFixed(2)),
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

  // Active Click & Drag Drawing mouse listener on window with Edge Auto-Scroll
  useEffect(() => {
    if (!isDrawing || !drawStart) return

    const mousePosRef = { clientX: 0, clientY: 0, hasPos: false }
    const latestSnapRef = { current: snappedBox }
    let animFrameId: number | null = null

    const getScrollEl = (container: HTMLElement | null): HTMLElement | null => {
      if (!container) return null
      return (
        (container.closest('.ocr-enlarge-body') as HTMLElement | null) ||
        (container.closest('.ocr-paper-stage') as HTMLElement | null) ||
        container.parentElement
      )
    }

    const updateCoordinates = (clientX: number, clientY: number) => {
      const container = activeContainerRef.current
      if (!container || !drawStart) return
      const rect = container.getBoundingClientRect()
      const rawX = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))
      const rawY = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100))
      setDrawCurrent({ x: rawX, y: rawY })

      const currentBox: OcrBoundingBox = {
        x: Math.min(drawStart.x, rawX),
        y: Math.min(drawStart.y, rawY),
        width: Math.abs(rawX - drawStart.x),
        height: Math.abs(rawY - drawStart.y),
      }

      if (enableSnapping && activeOcrData?.openCvBoxes && activeOcrData.openCvBoxes.length > 0) {
        const snap = findSnapBox(currentBox, activeOcrData.openCvBoxes)
        latestSnapRef.current = snap
        setSnappedBox(snap)
      } else {
        latestSnapRef.current = null
        setSnappedBox(null)
      }
    }

    const autoScrollLoop = () => {
      if (mousePosRef.hasPos) {
        const container = activeContainerRef.current
        const scrollEl = getScrollEl(container)
        if (scrollEl) {
          const sRect = scrollEl.getBoundingClientRect()
          const { clientY, clientX } = mousePosRef
          const EDGE_THRESHOLD = 75
          let didScroll = false

          if (clientY > sRect.bottom - EDGE_THRESHOLD) {
            const dist = clientY - (sRect.bottom - EDGE_THRESHOLD)
            const speed = Math.min(28, Math.max(3, dist * 0.35))
            const prev = scrollEl.scrollTop
            scrollEl.scrollTop += speed
            if (scrollEl.scrollTop !== prev) {
              didScroll = true
            }
          } else if (clientY < sRect.top + EDGE_THRESHOLD) {
            const dist = sRect.top + EDGE_THRESHOLD - clientY
            const speed = Math.min(28, Math.max(3, dist * 0.35))
            const prev = scrollEl.scrollTop
            scrollEl.scrollTop -= speed
            if (scrollEl.scrollTop !== prev) {
              didScroll = true
            }
          }

          if (didScroll) {
            updateCoordinates(clientX, clientY)
          }
        }
      }
      animFrameId = requestAnimationFrame(autoScrollLoop)
    }

    animFrameId = requestAnimationFrame(autoScrollLoop)

    const handleWindowMouseMove = (e: MouseEvent) => {
      mousePosRef.clientX = e.clientX
      mousePosRef.clientY = e.clientY
      mousePosRef.hasPos = true
      updateCoordinates(e.clientX, e.clientY)
    }

    const handleWindowMouseUp = (e: MouseEvent) => {
      if (animFrameId) cancelAnimationFrame(animFrameId)
      mousePosRef.hasPos = false

      const container = activeContainerRef.current
      if (!container || !drawStart) {
        setIsDrawing(false)
        return
      }
      const rect = container.getBoundingClientRect()
      const rawX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
      const rawY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))

      const drawnBox: OcrBoundingBox = {
        x: Math.min(drawStart.x, rawX),
        y: Math.min(drawStart.y, rawY),
        width: Math.abs(rawX - drawStart.x),
        height: Math.abs(rawY - drawStart.y),
      }

      setIsDrawing(false)

      const finalBox = latestSnapRef.current || drawnBox
      setSnappedBox(null)
      setDrawStart(null)
      setDrawCurrent(null)

      // Ignore micro clicks (< 0.8% width and < 0.5% height)
      if (finalBox.width < 0.8 && finalBox.height < 0.5) {
        return
      }

      // If active drawing tool is Table, create/position the table layout
      if (activeDrawingTool === 'table') {
        const headerHeight = 3.3 // Fixed 37px header height
        const detectedColumns = detectColumnsFromHeaderStrip(finalBox, activeOcrData?.blocks, headerHeight)
        const availableH = finalBox.height - headerHeight
        const defaultRows = Math.max(4, Math.min(12, Math.round(availableH / 4.8) || 7))
        const rowHeight = Number((availableH / defaultRows).toFixed(2))
        const minRowHeightPx = Math.max(37, Math.round((rowHeight / 100) * 1120))
        const newTableLayout: TemplateTableLayout = {
          x: Number(finalBox.x.toFixed(2)),
          y: Number(finalBox.y.toFixed(2)),
          width: Number(finalBox.width.toFixed(2)),
          height: Number(finalBox.height.toFixed(2)),
          headerY: Number(finalBox.y.toFixed(2)),
          headerHeight: 3.3,
          startY: Number((finalBox.y + headerHeight).toFixed(2)),
          endY: Number((finalBox.y + finalBox.height).toFixed(2)),
          rowHeight,
          minRowHeightPx,
          maxRows: defaultRows,
          columns: detectedColumns,
        }
        const updatedPlan: TemplateLayoutPlan = {
          templateId: activeTemplate?.id || '',
          slots: activeLayoutPlan?.slots || [],
          tableLayout: newTableLayout,
          isCalibrated: true,
          updatedAt: new Date().toISOString(),
        }
        if (activeTemplate && onSaveLayout) void onSaveLayout(activeTemplate.id, updatedPlan)
        if (selectedContent) selectedContent.layoutPlan = updatedPlan
        setIsTableModalOpen(true)
        setActiveDrawingTool('auto')
        return
      }

      let inferredRole: SemanticSlotRole = 'custom'
      let inferredLabel = 'Custom Field'

      if (activeDrawingTool === 'checkbox') {
        inferredRole = 'checkbox'
        inferredLabel = 'Checkbox Option (✓)'
      } else if (activeDrawingTool === 'notes') {
        inferredRole = 'notes'
        inferredLabel = 'Payment Terms & Notes'
      } else {
        const inference = inferSlotRoleAndLabel(finalBox, activeOcrData?.blocks)
        inferredRole = inference.role
        inferredLabel = inference.label
      }

      const newSlot: TemplateSlotMapping = {
        id: `slot-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        role: inferredRole,
        label: inferredLabel,
        targetBox: {
          x: Number(finalBox.x.toFixed(2)),
          y: Number(finalBox.y.toFixed(2)),
          width: Number(Math.max(1.5, finalBox.width).toFixed(2)),
          height: Number(Math.max(1, finalBox.height).toFixed(2)),
        },
        placement: 'right',
      }

      const currentSlots = activeLayoutPlan?.slots || []
      const updatedPlan: TemplateLayoutPlan = {
        templateId: activeTemplate?.id || '',
        slots: [...currentSlots, newSlot],
        tableLayout: activeLayoutPlan?.tableLayout || null,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }

      if (activeTemplate && onSaveLayout) {
        void onSaveLayout(activeTemplate.id, updatedPlan)
      }
      if (selectedContent) {
        selectedContent.layoutPlan = updatedPlan
      }

      // Auto-open popover for the newly created slot
      setEditingSlot(newSlot)
    }

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    return () => {
      if (animFrameId) cancelAnimationFrame(animFrameId)
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
    }
  }, [isDrawing, drawStart, activeOcrData, activeLayoutPlan, activeTemplate, onSaveLayout, selectedContent, activeDrawingTool])

  // Direct interactive table resizing (height/width handles on canvas) with Edge Auto-Scroll
  useEffect(() => {
    if (!tableResizeMode || !tableResizeStart || !activeLayoutPlan?.tableLayout || !activeTemplate || !onSaveLayout) return

    const mousePosRef = { clientX: 0, clientY: 0, hasPos: false }
    let animFrameId: number | null = null

    const updateTableResize = (clientX: number, clientY: number) => {
      const container = activeContainerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const currentY = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100))
      const currentX = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))

      const currentTable = activeLayoutPlan.tableLayout!
      if (tableResizeMode === 'height') {
        const deltaY = currentY - tableResizeStart.y
        const newEndY = Math.max(currentTable.startY + 5, Math.min(96, Number((tableResizeStart.initialEndY + deltaY).toFixed(2))))
        const updatedTable: TemplateTableLayout = {
          ...currentTable,
          endY: newEndY,
          height: Number((newEndY - currentTable.headerY).toFixed(2)),
        }
        const updatedPlan: TemplateLayoutPlan = {
          ...activeLayoutPlan,
          tableLayout: updatedTable,
          isCalibrated: true,
          updatedAt: new Date().toISOString(),
        }
        if (selectedContent) selectedContent.layoutPlan = updatedPlan
      } else if (tableResizeMode === 'width') {
        const deltaX = currentX - tableResizeStart.x
        const newWidth = Math.max(20, Math.min(100 - (currentTable.x || 0), Number((tableResizeStart.initialWidth + deltaX).toFixed(2))))
        const updatedTable: TemplateTableLayout = {
          ...currentTable,
          width: newWidth,
        }
        const updatedPlan: TemplateLayoutPlan = {
          ...activeLayoutPlan,
          tableLayout: updatedTable,
          isCalibrated: true,
          updatedAt: new Date().toISOString(),
        }
        if (selectedContent) selectedContent.layoutPlan = updatedPlan
      }
    }

    const autoScrollLoop = () => {
      if (mousePosRef.hasPos) {
        const container = activeContainerRef.current
        const scrollEl =
          (container?.closest('.ocr-enlarge-body') as HTMLElement | null) ||
          (container?.closest('.ocr-paper-stage') as HTMLElement | null) ||
          container?.parentElement

        if (scrollEl) {
          const sRect = scrollEl.getBoundingClientRect()
          const { clientY, clientX } = mousePosRef
          const EDGE_THRESHOLD = 75
          let didScroll = false

          if (clientY > sRect.bottom - EDGE_THRESHOLD) {
            const dist = clientY - (sRect.bottom - EDGE_THRESHOLD)
            const speed = Math.min(28, Math.max(3, dist * 0.35))
            const prev = scrollEl.scrollTop
            scrollEl.scrollTop += speed
            if (scrollEl.scrollTop !== prev) didScroll = true
          } else if (clientY < sRect.top + EDGE_THRESHOLD) {
            const dist = sRect.top + EDGE_THRESHOLD - clientY
            const speed = Math.min(28, Math.max(3, dist * 0.35))
            const prev = scrollEl.scrollTop
            scrollEl.scrollTop -= speed
            if (scrollEl.scrollTop !== prev) didScroll = true
          }

          if (didScroll) {
            updateTableResize(clientX, clientY)
          }
        }
      }
      animFrameId = requestAnimationFrame(autoScrollLoop)
    }

    animFrameId = requestAnimationFrame(autoScrollLoop)

    const handleWindowMouseMove = (e: MouseEvent) => {
      mousePosRef.clientX = e.clientX
      mousePosRef.clientY = e.clientY
      mousePosRef.hasPos = true
      updateTableResize(e.clientX, e.clientY)
    }

    const handleWindowMouseUp = async () => {
      if (animFrameId) cancelAnimationFrame(animFrameId)
      mousePosRef.hasPos = false
      setTableResizeMode(null)
      setTableResizeStart(null)
      if (activeLayoutPlan?.tableLayout) {
        await onSaveLayout(activeTemplate.id, activeLayoutPlan)
      }
    }

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
    return () => {
      if (animFrameId) cancelAnimationFrame(animFrameId)
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
    }
  }, [tableResizeMode, tableResizeStart, activeLayoutPlan, activeTemplate, onSaveLayout, selectedContent])

  // Drag & Drop from Sidebar Toolbox to Canvas Handlers
  const handleToolDragStart = (e: React.DragEvent<HTMLDivElement>, toolType: 'text' | 'checkbox' | 'table' | 'notes') => {
    e.dataTransfer.setData('application/json', JSON.stringify({ toolType }))
    e.dataTransfer.effectAllowed = 'copy'
    setDraggedToolType(toolType)
  }

  const handleCanvasDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    const container = activeContainerRef.current || e.currentTarget

    const scrollEl =
      (container.closest('.ocr-enlarge-body') as HTMLElement | null) ||
      (container.closest('.ocr-paper-stage') as HTMLElement | null) ||
      container.parentElement

    if (scrollEl) {
      const sRect = scrollEl.getBoundingClientRect()
      if (e.clientY > sRect.bottom - 60) {
        scrollEl.scrollTop += 14
      } else if (e.clientY < sRect.top + 60) {
        scrollEl.scrollTop -= 14
      }
    }

    const rect = container.getBoundingClientRect()
    const rawX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
    const rawY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))

    let width = 18
    let height = 3.5
    let label = 'Text Input'

    if (draggedToolType === 'checkbox') {
      width = 3.0
      height = 3.0
      label = 'Checkbox'
    } else if (draggedToolType === 'table') {
      width = activeOcrData?.tableBoundary?.width || 84
      height = activeOcrData?.tableBoundary?.height || 26
      label = 'Line Items Table'
    } else if (draggedToolType === 'notes') {
      width = 46
      height = 9.5
      label = 'Notes Block'
    }

    const ghostBox: OcrBoundingBox = {
      x: Math.max(0, rawX - width / 2),
      y: Math.max(0, rawY - height / 2),
      width,
      height,
    }

    const snapped = enableSnapping && activeOcrData?.openCvBoxes ? findSnapBox(ghostBox, activeOcrData.openCvBoxes) : null
    const finalBox = snapped || ghostBox

    setDropGhost({
      x: finalBox.x,
      y: finalBox.y,
      width: finalBox.width,
      height: finalBox.height,
      isSnapped: !!snapped,
      label: snapped ? `🧲 Snapped ${label}` : label,
    })
  }

  const handleCanvasDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setDropGhost(null)
  }

  const handleCanvasDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDropGhost(null)

    let toolType = draggedToolType
    try {
      const rawData = e.dataTransfer.getData('application/json')
      if (rawData) {
        const parsed = JSON.parse(rawData)
        if (parsed.toolType) toolType = parsed.toolType
      }
    } catch {
      // fallback
    }
    setDraggedToolType(null)

    if (!toolType || !activeTemplate || !onSaveLayout) return

    const container = activeContainerRef.current || e.currentTarget
    const rect = container.getBoundingClientRect()
    const rawX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
    const rawY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))

    if (toolType === 'table') {
      const boundary = activeOcrData?.tableBoundary
      const tblX = boundary ? boundary.x : Math.max(4, Math.min(16, rawX - 42))
      const tblW = boundary ? boundary.width : 84
      const tblHeaderY = boundary ? boundary.y : Math.max(10, Math.min(65, rawY - 5))
      const tblH = boundary ? boundary.height : 26
      const tblEndY = tblHeaderY + tblH
      const tableBox = { x: tblX, y: tblHeaderY, width: tblW, height: tblH }
      const tblHeaderHeight = 3.3 // Fixed 37px header height
      const tblStartY = tblHeaderY + tblHeaderHeight
      const detectedColumns = detectColumnsFromHeaderStrip(tableBox, activeOcrData?.blocks, tblHeaderHeight)

      const availableH = tblH - tblHeaderHeight
      const defaultRows = Math.max(4, Math.min(12, Math.round(availableH / 4.8) || 7))
      const rowHeight = Number((availableH / defaultRows).toFixed(2))
      const minRowHeightPx = Math.max(37, Math.round((rowHeight / 100) * 1120))

      const newTableLayout: TemplateTableLayout = {
        x: Number(tblX.toFixed(2)),
        y: Number(tblHeaderY.toFixed(2)),
        width: Number(tblW.toFixed(2)),
        height: Number(tblH.toFixed(2)),
        headerY: Number(tblHeaderY.toFixed(2)),
        headerHeight: 3.3,
        startY: Number(tblStartY.toFixed(2)),
        endY: Number(tblEndY.toFixed(2)),
        rowHeight,
        minRowHeightPx,
        maxRows: defaultRows,
        columns: detectedColumns,
      }

      const updatedPlan: TemplateLayoutPlan = {
        templateId: activeTemplate.id,
        slots: activeLayoutPlan?.slots || [],
        tableLayout: newTableLayout,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }

      await onSaveLayout(activeTemplate.id, updatedPlan)
      if (selectedContent) selectedContent.layoutPlan = updatedPlan
      setIsTableModalOpen(true)
      return
    }

    let width = toolType === 'checkbox' ? 3.0 : toolType === 'notes' ? 46 : 18
    let height = toolType === 'checkbox' ? 3.0 : toolType === 'notes' ? 9.5 : 3.5

    const rawBox: OcrBoundingBox = {
      x: Math.max(0, Math.min(96, rawX - width / 2)),
      y: Math.max(0, Math.min(96, rawY - height / 2)),
      width,
      height,
    }

    const snapped = enableSnapping && activeOcrData?.openCvBoxes ? findSnapBox(rawBox, activeOcrData.openCvBoxes) : null
    const targetBox = snapped || rawBox

    let inferredRole: SemanticSlotRole = 'custom'
    let inferredLabel = 'Custom Field'

    if (toolType === 'checkbox') {
      inferredRole = 'checkbox'
      inferredLabel = 'Checkbox Option (✓)'
    } else if (toolType === 'notes') {
      inferredRole = 'notes'
      inferredLabel = 'Payment Terms & Notes'
    } else {
      const inf = inferSlotRoleAndLabel(targetBox, activeOcrData?.blocks)
      inferredRole = inf.role
      inferredLabel = inf.label
    }

    const newSlot: TemplateSlotMapping = {
      id: `slot-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      role: inferredRole,
      label: inferredLabel,
      targetBox: {
        x: Number(targetBox.x.toFixed(2)),
        y: Number(targetBox.y.toFixed(2)),
        width: Number(targetBox.width.toFixed(2)),
        height: Number(targetBox.height.toFixed(2)),
      },
      placement: 'right',
    }

    const currentSlots = activeLayoutPlan?.slots || []
    const updatedPlan: TemplateLayoutPlan = {
      templateId: activeTemplate.id,
      slots: [...currentSlots, newSlot],
      tableLayout: activeLayoutPlan?.tableLayout || null,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }

    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
    setEditingSlot(newSlot)
  }

  // Table Configuration Operations
  const handleAddTableColumn = async () => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const colNum = currentTable.columns.length + 1
    const label = `Column ${colNum}`
    const newCol: TableColumnMapping = {
      id: `col-${Date.now()}`,
      key: slugifyVariableKey(label),
      label,
      xPercent: 0,
      widthPercent: 15,
      role: 'custom',
    }

    const totalOld = currentTable.columns.reduce((sum, c) => sum + c.widthPercent, 0)
    const scale = 85 / (totalOld || 100)
    const adjustedCols = currentTable.columns.map((c) => ({
      ...c,
      widthPercent: Math.max(5, Math.round(c.widthPercent * scale)),
    }))

    const updatedCols = [...adjustedCols, newCol]
    let runningX = 0
    for (const c of updatedCols) {
      c.xPercent = runningX
      runningX += c.widthPercent
    }

    const updatedTable: TemplateTableLayout = { ...currentTable, columns: updatedCols }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleRemoveTableColumn = async (colId: string) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    if (currentTable.columns.length <= 1) return
    const remaining = currentTable.columns.filter((c) => c.id !== colId)

    const total = remaining.reduce((sum, c) => sum + c.widthPercent, 0)
    const scale = 100 / (total || 100)
    let runningX = 0
    const normalized = remaining.map((c) => {
      const w = Math.max(5, Math.round(c.widthPercent * scale))
      const res = { ...c, widthPercent: w, xPercent: runningX }
      runningX += w
      return res
    })

    const updatedTable: TemplateTableLayout = { ...currentTable, columns: normalized }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleUpdateTableColumn = async (colId: string, updates: Partial<TableColumnMapping>) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const updatedCols = currentTable.columns.map((c) => {
      if (c.id !== colId) return c
      const nextLabel = updates.label !== undefined ? updates.label : c.label
      const nextKey = updates.label !== undefined ? slugifyVariableKey(nextLabel) : (updates.key || c.key)
      const nextRole = updates.role !== undefined ? updates.role : (c.role || inferTableColumnRole(nextLabel, nextKey))
      return {
        ...c,
        ...updates,
        label: nextLabel,
        key: nextKey,
        role: nextRole,
      }
    })
    const updatedTable: TemplateTableLayout = { ...currentTable, columns: updatedCols }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleRedetectColumnsFromDocument = async () => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const tableBox = {
      x: currentTable.x ?? 8,
      y: currentTable.headerY,
      width: currentTable.width ?? 84,
      height: currentTable.endY - currentTable.headerY,
    }
    const detectedCols = detectColumnsFromHeaderStrip(tableBox, activeOcrData?.blocks, currentTable.headerHeight)
    const updatedTable: TemplateTableLayout = { ...currentTable, columns: detectedCols }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleAdjustTableDimension = async (dHeight: number, dWidth: number, dY: number, dX: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const newHeaderY = Math.max(5, Math.min(90, currentTable.headerY + dY))
    const newEndY = Math.max(newHeaderY + 8, Math.min(96, currentTable.endY + dHeight + dY))
    const newHeight = Number((newEndY - newHeaderY).toFixed(2))
    const newX = Math.max(0, Math.min(80, (currentTable.x || 8) + dX))
    const newWidth = Math.max(20, Math.min(100 - newX, (currentTable.width || 84) + dWidth))

    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      x: Number(newX.toFixed(2)),
      y: Number(newHeaderY.toFixed(2)),
      headerY: Number(newHeaderY.toFixed(2)),
      startY: Number((newHeaderY + currentTable.headerHeight).toFixed(2)),
      endY: Number(newEndY.toFixed(2)),
      width: Number(newWidth.toFixed(2)),
      height: newHeight,
    }

    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleSetRowHeight = async (newHeight: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const safeHeight = Number(Math.max(1.0, Math.min(15.0, newHeight)).toFixed(2))
    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      rowHeight: safeHeight,
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleAdjustRowHeight = async (delta: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const newRowHeight = Number(Math.max(1.0, Math.min(15.0, currentTable.rowHeight + delta)).toFixed(2))
    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      rowHeight: newRowHeight,
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleSetMaxRows = async (count: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const safeCount = Math.max(1, Math.min(30, Math.round(count)))
    const availableHeight = Math.max(5, currentTable.endY - currentTable.startY)
    const newRowHeight = Number((availableHeight / safeCount).toFixed(2))
    const minRowHeightPx = Math.max(37, Math.round((newRowHeight / 100) * 1120))
    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      maxRows: safeCount,
      rowHeight: newRowHeight,
      minRowHeightPx,
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleSetStartY = async (newStartY: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const headerTop = currentTable.headerY ?? currentTable.y ?? 0
    const safeStartY = Number(Math.max(headerTop + 0.5, Math.min(currentTable.endY - 2, newStartY)).toFixed(2))
    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      startY: safeStartY,
      headerHeight: Number(Math.max(1.0, safeStartY - headerTop).toFixed(2)),
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleAdjustStartY = async (delta: number) => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const newStartY = Number((currentTable.startY + delta).toFixed(2))
    await handleSetStartY(newStartY)
  }

  const handleSnapToFirstRow = async () => {
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const headerTop = currentTable.headerY ?? currentTable.y ?? 0
    const calibratedH = detectHeaderHeight(
      {
        x: currentTable.x || 8,
        y: headerTop,
        width: currentTable.width || 84,
        height: (currentTable.endY || 70) - headerTop,
      },
      activeOcrData?.blocks
    )
    const newStartY = Number((headerTop + calibratedH).toFixed(2))
    const updatedTable: TemplateTableLayout = {
      ...currentTable,
      startY: newStartY,
      headerHeight: calibratedH,
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handleDeleteTable = async () => {
    if (!activeTemplate || !onSaveLayout) return
    if (!window.confirm('Remove line items table grid?')) return
    const updatedPlan: TemplateLayoutPlan = {
      templateId: activeTemplate.id,
      slots: activeLayoutPlan?.slots || [],
      tableLayout: null,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }
    setIsTableModalOpen(false)
    await onSaveLayout(activeTemplate.id, updatedPlan)
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
  }

  const handlePopoverHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('input')) return
    e.stopPropagation()
    e.preventDefault()

    const container =
      (e.currentTarget.closest('.ocr-canvas-container') as HTMLDivElement | null) ||
      activeContainerRef.current

    if (!container || !editingSlot) return

    const currentLeftPercent =
      popoverPos !== null
        ? popoverPos.x
        : Math.max(2, Math.min(58, editingSlot.targetBox.x))

    const currentTopPercent =
      popoverPos !== null
        ? popoverPos.y
        : editingSlot.targetBox.y + editingSlot.targetBox.height > 68
        ? Math.max(2, editingSlot.targetBox.y - 28)
        : editingSlot.targetBox.y + editingSlot.targetBox.height + 1

    isDraggingPopoverRef.current = true
    popoverDragStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      startX: currentLeftPercent,
      startY: currentTopPercent,
    }

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingPopoverRef.current || !popoverDragStartRef.current) return
      const containerRect = container.getBoundingClientRect()
      const dxPercent = ((moveEvent.clientX - popoverDragStartRef.current.mouseX) / containerRect.width) * 100
      const dyPercent = ((moveEvent.clientY - popoverDragStartRef.current.mouseY) / containerRect.height) * 100

      const nextX = Math.max(0.5, Math.min(78, popoverDragStartRef.current.startX + dxPercent))
      const nextY = Math.max(0.5, Math.min(88, popoverDragStartRef.current.startY + dyPercent))
      setPopoverPos({ x: Number(nextX.toFixed(2)), y: Number(nextY.toFixed(2)) })
    }

    const handleWindowMouseUp = () => {
      isDraggingPopoverRef.current = false
      popoverDragStartRef.current = null
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)
    }

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
  }

  const handleQuickAddRow = async (e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const currentRows = currentTable.maxRows || Math.max(1, Math.round((currentTable.endY - currentTable.startY) / currentTable.rowHeight))
    await handleSetMaxRows(currentRows + 1)
  }

  const handleQuickRemoveRow = async (e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) return
    const currentTable = activeLayoutPlan.tableLayout
    const currentRows = currentTable.maxRows || Math.max(1, Math.round((currentTable.endY - currentTable.startY) / currentTable.rowHeight))
    if (currentRows <= 1) return
    await handleSetMaxRows(currentRows - 1)
  }

  const handleStartColumnDividerDrag = (colIndex: number, e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (!activeLayoutPlan?.tableLayout || !activeTemplate || !onSaveLayout) return

    const table = activeLayoutPlan.tableLayout
    if (colIndex < 0 || colIndex >= table.columns.length - 1) return

    setColDividerDragIndex(colIndex)

    const container =
      (e.currentTarget.closest('.ocr-canvas-container') as HTMLDivElement | null) ||
      activeContainerRef.current
    if (!container) return

    const containerRect = container.getBoundingClientRect()
    const tablePixelWidth = containerRect.width * ((table.width ?? 84) / 100)
    const startMouseX = e.clientX

    const initialColumns = table.columns.map((col) => ({ ...col }))
    const colA = initialColumns[colIndex]
    const colB = initialColumns[colIndex + 1]
    const combinedWidth = colA.widthPercent + colB.widthPercent
    const initialWidthA = colA.widthPercent

    let latestUpdatedCols = initialColumns

    const handleWindowMouseMove = (moveEvent: MouseEvent) => {
      const dxPixels = moveEvent.clientX - startMouseX
      const dxPercent = (dxPixels / tablePixelWidth) * 100

      const minColPercent = 3
      const newWidthA = Math.max(
        minColPercent,
        Math.min(combinedWidth - minColPercent, Number((initialWidthA + dxPercent).toFixed(2))),
      )
      const newWidthB = Number((combinedWidth - newWidthA).toFixed(2))

      const updatedCols = latestUpdatedCols.map((c, i) => {
        if (i === colIndex) return { ...c, widthPercent: newWidthA }
        if (i === colIndex + 1) return { ...c, widthPercent: newWidthB }
        return c
      })

      let runningX = 0
      for (const c of updatedCols) {
        c.xPercent = Number(runningX.toFixed(2))
        runningX += c.widthPercent
      }

      latestUpdatedCols = updatedCols

      const updatedTable: TemplateTableLayout = {
        ...table,
        columns: updatedCols,
      }
      const updatedPlan: TemplateLayoutPlan = {
        ...activeLayoutPlan,
        tableLayout: updatedTable,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }
      if (selectedContent) selectedContent.layoutPlan = updatedPlan
    }

    const handleWindowMouseUp = async () => {
      setColDividerDragIndex(null)
      window.removeEventListener('mousemove', handleWindowMouseMove)
      window.removeEventListener('mouseup', handleWindowMouseUp)

      const updatedTable: TemplateTableLayout = {
        ...table,
        columns: latestUpdatedCols,
      }
      const updatedPlan: TemplateLayoutPlan = {
        ...activeLayoutPlan,
        tableLayout: updatedTable,
        isCalibrated: true,
        updatedAt: new Date().toISOString(),
      }
      await onSaveLayout(activeTemplate.id, updatedPlan)
      if (selectedContent) selectedContent.layoutPlan = updatedPlan
    }

    window.addEventListener('mousemove', handleWindowMouseMove)
    window.addEventListener('mouseup', handleWindowMouseUp)
  }

  const handleStartInlineEditCol = (colId: string, currentLabel: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setInlineEditingColId(colId)
    setInlineEditingColTitle(currentLabel)
  }

  const handleFinishInlineEditCol = async () => {
    if (!inlineEditingColId || !activeTemplate || !activeLayoutPlan?.tableLayout || !onSaveLayout) {
      setInlineEditingColId(null)
      return
    }

    const trimmed = inlineEditingColTitle.trim() || 'Column'
    const newKey = slugifyVariableKey(trimmed)
    const updatedCols = activeLayoutPlan.tableLayout.columns.map((c) =>
      c.id === inlineEditingColId ? { ...c, label: trimmed, key: newKey } : c,
    )

    const updatedTable: TemplateTableLayout = {
      ...activeLayoutPlan.tableLayout,
      columns: updatedCols,
    }
    const updatedPlan: TemplateLayoutPlan = {
      ...activeLayoutPlan,
      tableLayout: updatedTable,
      isCalibrated: true,
      updatedAt: new Date().toISOString(),
    }

    setInlineEditingColId(null)
    setInlineEditingColTitle('')
    if (selectedContent) selectedContent.layoutPlan = updatedPlan
    await onSaveLayout(activeTemplate.id, updatedPlan)
  }

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    // Ignore clicks inside popovers, slot badges, table controls, dividers, inputs, or buttons
    if (
      (e.target as HTMLElement).closest('.ocr-slot-popover') ||
      (e.target as HTMLElement).closest('.configured-user-slot') ||
      (e.target as HTMLElement).closest('.table-top-toolbar') ||
      (e.target as HTMLElement).closest('.table-header-band') ||
      (e.target as HTMLElement).closest('.table-resize-handle-bottom') ||
      (e.target as HTMLElement).closest('.table-resize-handle-right') ||
      (e.target as HTMLElement).closest('.table-col-divider-handle') ||
      (e.target as HTMLElement).closest('button') ||
      (e.target as HTMLElement).closest('input')
    ) {
      return
    }

    if (editingSlot) {
      setEditingSlot(null)
    }

    activeContainerRef.current = e.currentTarget
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100))
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100))

    setDrawStart({ x, y })
    setDrawCurrent({ x, y })
    setIsDrawing(true)
    setSnappedBox(null)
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
      <div
        className="ocr-canvas-container is-drawable"
        style={{ position: 'relative' }}
        onMouseDown={handleCanvasMouseDown}
        onDragOver={handleCanvasDragOver}
        onDragLeave={handleCanvasDragLeave}
        onDrop={handleCanvasDrop}
      >
        <img
          src={activeOcrData?.previewDataUrl || selectedContent.dataUrl}
          alt={selectedContent.name}
          className="ocr-template-image"
          draggable={false}
          style={{ cursor: 'crosshair', userSelect: 'none' }}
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
            <span>⛶</span>
            <span>Click to Enlarge</span>
          </button>
        )}

        {/* User Interactive Expandable Line Items Table */}
        {activeLayoutPlan?.tableLayout && (
          <div
            className="interactive-template-table"
            style={{
              left: `${activeLayoutPlan.tableLayout.x ?? 8}%`,
              top: `${activeLayoutPlan.tableLayout.headerY}%`,
              width: `${activeLayoutPlan.tableLayout.width ?? 84}%`,
              height: `${activeLayoutPlan.tableLayout.endY - activeLayoutPlan.tableLayout.headerY}%`,
            }}
          >
            <div className="table-top-toolbar" onClick={(e) => e.stopPropagation()}>
              <span className="table-title-badge">
                📊 Line Items Table ({activeLayoutPlan.tableLayout.columns.length} Cols ·{' '}
                {Math.max(
                  1,
                  Math.floor(
                    (activeLayoutPlan.tableLayout.endY - activeLayoutPlan.tableLayout.startY) /
                      activeLayoutPlan.tableLayout.rowHeight,
                  ),
                )}{' '}
                Rows)
              </span>
              <button
                type="button"
                className="table-tool-btn"
                onClick={() => handleAddTableColumn()}
                title="Add a new column"
              >
                ＋ Col
              </button>
              <button
                type="button"
                className="table-tool-btn"
                onClick={handleQuickAddRow}
                title="Add 1 row"
              >
                ＋ Row
              </button>
              <button
                type="button"
                className="table-tool-btn"
                onClick={handleQuickRemoveRow}
                title="Remove 1 row"
              >
                − Row
              </button>
              <button
                type="button"
                className="table-tool-btn"
                onClick={() => setIsTableModalOpen(true)}
                title="Configure Columns, Rows & Sizing"
              >
                ⚙️ Config
              </button>
              <button
                type="button"
                className="table-tool-btn danger"
                onClick={handleDeleteTable}
                title="Remove Table Grid"
              >
                🗑 Remove
              </button>
            </div>

            <div
              className="table-header-band"
              style={{
                height: `${Math.min(
                  30,
                  (activeLayoutPlan.tableLayout.headerHeight /
                    (activeLayoutPlan.tableLayout.endY - activeLayoutPlan.tableLayout.headerY)) *
                    100,
                )}%`,
              }}
            >
              {activeLayoutPlan.tableLayout.columns.map((col, idx) => (
                <div
                  key={col.id || `col-${idx}`}
                  className="table-header-col-cell"
                  style={{ width: `${col.widthPercent}%` }}
                >
                  {inlineEditingColId === col.id ? (
                    <input
                      type="text"
                      className="inline-col-name-input"
                      value={inlineEditingColTitle}
                      autoFocus
                      onChange={(e) => setInlineEditingColTitle(e.target.value)}
                      onBlur={handleFinishInlineEditCol}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleFinishInlineEditCol()
                        if (e.key === 'Escape') setInlineEditingColId(null)
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <div
                      className="col-header-label-wrap"
                      onClick={(e) => handleStartInlineEditCol(col.id, col.label, e)}
                      title={`Click to rename column "${col.label}"`}
                    >
                      <span className="col-header-label-text">{col.label}</span>
                      <span className="col-header-edit-icon">✎</span>
                    </div>
                  )}

                  {activeLayoutPlan.tableLayout!.columns.length > 1 && (
                    <button
                      type="button"
                      className="col-header-del-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleRemoveTableColumn(col.id)
                      }}
                      title={`Remove column "${col.label}"`}
                    >
                      ×
                    </button>
                  )}

                  {/* Resizable Divider between column idx and idx+1 */}
                  {idx < activeLayoutPlan.tableLayout!.columns.length - 1 && (
                    <div
                      className={`table-col-divider-handle ${colDividerDragIndex === idx ? 'is-dragging' : ''}`}
                      onMouseDown={(e) => handleStartColumnDividerDrag(idx, e)}
                      title="Drag to resize column width"
                    >
                      <div className="table-col-divider-line" />
                    </div>
                  )}
                </div>
              ))}

              {/* Add Column quick button right at header strip end */}
              <button
                type="button"
                className="table-header-add-col-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  handleAddTableColumn()
                }}
                title="Add new column to the table"
              >
                ＋
              </button>
            </div>

            <div className="table-rows-body-zone">
              {Array.from({
                length: Math.min(
                  15,
                  Math.max(
                    1,
                    Math.floor(
                      (activeLayoutPlan.tableLayout.endY - activeLayoutPlan.tableLayout.startY) /
                        activeLayoutPlan.tableLayout.rowHeight,
                    ),
                  ),
                ),
              }).map((_, rIdx) => (
                <div
                  key={`row-guide-${rIdx}`}
                  className="table-sample-row-line"
                  style={{
                    top: `${
                      ((rIdx * activeLayoutPlan.tableLayout!.rowHeight) /
                        (activeLayoutPlan.tableLayout!.endY - activeLayoutPlan.tableLayout!.startY)) *
                      100
                    }%`,
                  }}
                />
              ))}

              <div className="table-col-dividers-overlay">
                {activeLayoutPlan.tableLayout.columns.map((col, idx) => (
                  <div
                    key={`col-body-${col.id || idx}`}
                    className="table-body-col-cell"
                    style={{ width: `${col.widthPercent}%` }}
                  >
                    {idx < activeLayoutPlan.tableLayout!.columns.length - 1 && (
                      <div
                        className={`table-col-divider-handle is-body-divider ${colDividerDragIndex === idx ? 'is-dragging' : ''}`}
                        onMouseDown={(e) => handleStartColumnDividerDrag(idx, e)}
                        title="Drag to resize column width"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Handle: Quick +/- buttons & Click & Drag to expand/shrink height */}
            <div
              className="table-resize-handle-bottom"
              onMouseDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return
                e.stopPropagation()
                setTableResizeMode('height')
                const container = activeContainerRef.current
                if (!container) return
                const rect = container.getBoundingClientRect()
                const yPct = ((e.clientY - rect.top) / rect.height) * 100
                setTableResizeStart({
                  y: yPct,
                  x: 0,
                  initialEndY: activeLayoutPlan.tableLayout!.endY,
                  initialWidth: activeLayoutPlan.tableLayout!.width || 84,
                })
              }}
              title="Click & Drag down to expand table rows, or use +/- buttons"
            >
              <button
                type="button"
                className="table-quick-row-btn"
                onClick={handleQuickRemoveRow}
                title="Remove 1 row"
              >
                − Row
              </button>
              <div className="resize-handle-pill">⬍ Drag to Expand / Shrink</div>
              <button
                type="button"
                className="table-quick-row-btn"
                onClick={handleQuickAddRow}
                title="Add 1 row"
              >
                ＋ Row
              </button>
            </div>

            {/* Right Handle: Click & Drag to widen/narrow table */}
            <div
              className="table-resize-handle-right"
              onMouseDown={(e) => {
                e.stopPropagation()
                setTableResizeMode('width')
                const container = activeContainerRef.current
                if (!container) return
                const rect = container.getBoundingClientRect()
                const xPct = ((e.clientX - rect.left) / rect.width) * 100
                setTableResizeStart({
                  x: xPct,
                  y: 0,
                  initialEndY: activeLayoutPlan.tableLayout!.endY,
                  initialWidth: activeLayoutPlan.tableLayout!.width || 84,
                })
              }}
              title="Click & Drag to adjust table width"
            />
          </div>
        )}

        {/* Drop Ghost Preview while dragging tools from toolbox */}
        {dropGhost && (
          <div
            className={`drop-ghost-preview${dropGhost.isSnapped ? ' is-snapped' : ''}`}
            style={{
              left: `${dropGhost.x}%`,
              top: `${dropGhost.y}%`,
              width: `${dropGhost.width}%`,
              height: `${dropGhost.height}%`,
            }}
          >
            <span className="drawing-selection-badge">{dropGhost.label}</span>
          </div>
        )}

        {/* Layer 4: Configured User-Drawn Value Slots */}
        {activeLayoutPlan?.slots && activeLayoutPlan.slots.length > 0 && (
          <div className="configured-slots-overlay">
            {activeLayoutPlan.slots.map((slot) => {
              const isSelected = editingSlot?.id === slot.id
              const isCheckbox = slot.role === 'checkbox'
              return (
                <div
                  key={slot.id}
                  className={`configured-user-slot${isCheckbox ? ' is-checkbox' : ''}${isSelected ? ' is-selected' : ''}`}
                  style={{
                    left: `${slot.targetBox.x}%`,
                    top: `${slot.targetBox.y}%`,
                    width: `${slot.targetBox.width}%`,
                    height: `${slot.targetBox.height}%`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    setEditingSlot(slot)
                  }}
                  title={`Click to configure: ${slot.label} (${slot.role})`}
                >
                  <span className={`configured-slot-badge${isCheckbox ? ' badge-purple' : ''}`}>
                    {slot.label || slot.role}
                  </span>
                  <button
                    type="button"
                    className="configured-slot-quick-del"
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleDeleteSlot(slot.id)
                    }}
                    title="Delete this field"
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {/* Layer 5: Active Drag Selection Box + Magnetic Snap */}
        {isDrawing && drawStart && drawCurrent && (
          <div
            className={`drawing-selection-box${snappedBox ? ' is-snapped' : ''}`}
            style={{
              left: `${(snappedBox || { x: Math.min(drawStart.x, drawCurrent.x) }).x}%`,
              top: `${(snappedBox || { y: Math.min(drawStart.y, drawCurrent.y) }).y}%`,
              width: `${(snappedBox || { width: Math.abs(drawCurrent.x - drawStart.x) }).width}%`,
              height: `${(snappedBox || { height: Math.abs(drawCurrent.y - drawStart.y) }).height}%`,
            }}
          >
            <span className="drawing-selection-badge">
              {snappedBox ? '🧲 Snapped to Box' : '✏️ Draw Field'}
            </span>
          </div>
        )}

        {/* Role & Label Edit Popover */}
        {editingSlot && (
          <div
            className="ocr-slot-popover"
            style={{
              left:
                popoverPos !== null
                  ? `${popoverPos.x}%`
                  : `${Math.max(2, Math.min(58, editingSlot.targetBox.x))}%`,
              top:
                popoverPos !== null
                  ? `${popoverPos.y}%`
                  : `${
                      editingSlot.targetBox.y + editingSlot.targetBox.height > 68
                        ? Math.max(2, editingSlot.targetBox.y - 28)
                        : editingSlot.targetBox.y + editingSlot.targetBox.height + 1
                    }%`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="ocr-slot-popover-header"
              onMouseDown={handlePopoverHeaderMouseDown}
              title="Click & drag to move out of the way"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="popover-drag-icon">⠿</span>
                <span className="ocr-slot-popover-title">Configure Field</span>
              </div>
              <button
                type="button"
                className="ocr-slot-close-btn"
                onClick={() => setEditingSlot(null)}
                title="Close"
              >
                ×
              </button>
            </div>

            <div className="field-edit-label-group">
              <span className="field-input-title">Field Label / Name</span>
              <input
                type="text"
                className="field-edit-input"
                value={editingSlot.label}
                onChange={(e) => handleUpdateSlotLabel(e.target.value)}
                placeholder="e.g. Customer Name, Invoice #, Vehicle VIN"
                autoFocus
              />
            </div>

            <div className="field-type-segment-group">
              <button
                type="button"
                className={`field-type-pill${editingSlot.role !== 'checkbox' ? ' active' : ''}`}
                onClick={() => handleToggleSlotType('text')}
              >
                <span>📝</span>
                <span>Text Value</span>
              </button>
              <button
                type="button"
                className={`field-type-pill${editingSlot.role === 'checkbox' ? ' active' : ''}`}
                onClick={() => handleToggleSlotType('checkbox')}
              >
                <span>☑️</span>
                <span>Checkbox</span>
              </button>
              <button
                type="button"
                className="field-type-pill field-type-pill-table"
                onClick={handleConvertSlotToTable}
                title="Convert this box into the Line Items Table and auto-detect columns from the header"
              >
                <span>📊</span>
                <span>Table</span>
              </button>
            </div>

            <div className="field-nudge-panel">
              <div className="field-nudge-subgroup">
                <span className="field-nudge-label">Pos:</span>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(-1, 0, 0, 0)} title="Nudge Left">◀</button>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(0, -0.6, 0, 0)} title="Nudge Up">▲</button>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(0, 0.6, 0, 0)} title="Nudge Down">▼</button>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(1, 0, 0, 0)} title="Nudge Right">▶</button>
              </div>

              <div className="field-nudge-subgroup">
                <span className="field-nudge-label">Width:</span>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(0, 0, -2, 0)} title="Narrow (W-)">W-</button>
                <button type="button" className="field-nudge-btn" onClick={() => handleNudgeSlot(0, 0, 2, 0)} title="Widen (W+)">W+</button>
              </div>
            </div>

            <div className="ocr-slot-actions">
              <button
                type="button"
                className="slot-del-btn"
                onClick={() => handleDeleteSlot(editingSlot.id)}
                title="Delete this field"
              >
                <span>🗑</span>
                <span>Remove</span>
              </button>
              <button
                type="button"
                className="slot-done-btn"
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
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DOCUMENT TEMPLATES</p>
          <h1>Templates & Documents</h1>
          <p className="intro">
            Upload your company stationery (PDF, PNG, JPEG). You can toggle between this template and
            your generated preview
          </p>
        </div>
        <button
          className="issue-button"
          type="button"
          onClick={() => {
            setSelectedFile(null)
            setTemplateName('')
            setTemplateKind(filterKind === 'all' ? 'commercial' : filterKind)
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

      {/* Upload Modal / Form */}
      {isUploadOpen && (
        <div
          className="void-dialog-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setIsUploadOpen(false)
          }}
        >
          <section className="template-upload-dialog" role="dialog" aria-modal="true">
            <div className="template-dialog-header">
              <div>
                <span className="void-dialog-eyebrow">UPLOAD DOCUMENT</span>
                <h2>Add document template</h2>
              </div>
              <button
                className="history-preview-close"
                type="button"
                onClick={() => !isSubmitting && setIsUploadOpen(false)}
              >
                ×
              </button>
            </div>

            <div
              className={`template-dropzone${isDragging ? ' drag-active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={handleChooseFile}
            >
              <div className="dropzone-icon">⌑</div>
              {selectedFile ? (
                <div className="dropzone-file-selected">
                  <strong>{selectedFile.fileName}</strong>
                  <span>
                    {formatSize(selectedFile.sizeBytes)} · {selectedFile.mimeType}
                  </span>
                  <small>Click or drop another file to replace</small>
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
                {isSubmitting ? 'Uploading…' : 'Save template'}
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

      {/* If "All documents" tab is selected, show the overview gallery of uploaded documents */}
      {filterKind === 'all' ? (
        <div className="all-documents-overview">
          {isLoading ? (
            <div className="history-empty">Loading your templates…</div>
          ) : templates.length === 0 ? (
            <div className="template-empty-card" style={{ maxWidth: '480px', margin: '40px auto' }}>
              <div className="empty-icon">▧</div>
              <h3>No documents uploaded yet</h3>
              <p>
                Upload your invoice, proforma, or letterhead templates. Once uploaded, you can map fields and line item tables in their respective tabs.
              </p>
              <button
                className="issue-button"
                type="button"
                onClick={() => {
                  setIsUploadOpen(true)
                  setTemplateKind('commercial')
                }}
              >
                ＋ Upload a template
              </button>
            </div>
          ) : (
            <div className="all-documents-grid">
              {templates.map((template) => {
                const blockCount = template.ocrData?.blocks?.length ?? 0
                const slotCount = template.layoutPlan?.slots?.length ?? 0
                const hasTable = Boolean(template.layoutPlan?.tableLayout)
                const targetTab =
                  template.kind === 'proforma'
                    ? 'proforma'
                    : template.kind === 'other'
                      ? 'other'
                      : 'commercial'
                const tabLabel =
                  template.kind === 'commercial'
                    ? 'Invoice'
                    : template.kind === 'proforma'
                      ? 'Proforma'
                      : 'Letterhead'

                return (
                  <div
                    key={template.id}
                    className="all-doc-card"
                    onClick={() => {
                      setFilterKind(targetTab)
                      setSelectedTemplateId(template.id)
                    }}
                  >
                    <div className="all-doc-card-header">
                      <span
                        className="compact-card-badge"
                        style={
                          template.kind === 'proforma'
                            ? { background: '#ede9fe', color: '#6d28d9' }
                            : template.kind === 'commercial'
                              ? { background: '#ffedd5', color: '#c2410c' }
                              : { background: '#e0f2fe', color: '#0369a1' }
                        }
                      >
                        {tabLabel.toUpperCase()}
                      </span>
                      <span className="compact-card-format">
                        {template.mimeType === 'application/pdf' ? 'PDF' : 'IMAGE'}
                      </span>
                    </div>

                    <div className="all-doc-card-body">
                      <h4 className="all-doc-card-title">{template.name}</h4>
                      <p className="compact-card-file">
                        <span>{template.fileName}</span> · <span>{formatSize(template.sizeBytes)}</span>
                      </p>

                      <div className="all-doc-meta-tags">
                        <span className="ocr-pill-status">
                          {blockCount > 0 ? (
                            <>
                              <i className="status-dot dot-active" />
                              {slotCount > 0 ? `${slotCount} fields mapped` : `${blockCount} areas read`}
                            </>
                          ) : (
                            <>
                              <i className="status-dot" />
                              Ready to scan
                            </>
                          )}
                        </span>
                        {hasTable && (
                          <span
                            className="ocr-pill-status"
                            style={{ background: '#f0fdf4', color: '#166534', borderColor: '#bbf7d0' }}
                          >
                            📊 Table configured
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="compact-card-footer">
                      <span style={{ fontSize: '11px', color: '#64748b' }}>
                        Mapped in <strong>{tabLabel}</strong> tab
                      </span>
                      <div className="compact-card-actions">
                        <button
                          className="text-button edit-btn"
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setFilterKind(targetTab)
                            setSelectedTemplateId(template.id)
                          }}
                        >
                          Edit
                        </button>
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
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        /* 2-Column Split Workspace for Invoice, Proforma, and Letterhead tabs */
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
                {`No ${filterKind === 'commercial' ? 'invoice' : filterKind === 'proforma' ? 'proforma' : 'letterhead'} templates uploaded yet.`}
              </p>
              <button
                className="issue-button"
                type="button"
                onClick={() => {
                  setIsUploadOpen(true)
                  setTemplateKind(filterKind)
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
                      <div className="compact-card-actions">
                        <button
                          className="text-button edit-btn"
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            const targetTab =
                              template.kind === 'proforma'
                                ? 'proforma'
                                : template.kind === 'other'
                                  ? 'other'
                                  : 'commercial'
                            setFilterKind(targetTab)
                            setSelectedTemplateId(template.id)
                          }}
                        >
                          Edit
                        </button>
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
                  </div>
                )
              })}
            </div>
          )}

          {/* Left-Sidebar Document Builder Toolbox */}
          {activeTemplate && (
            <div className="builder-toolbox-card">
              <div className="builder-toolbox-header">
                <span className="builder-toolbox-title">BUILDER TOOLS</span>
                <span className="builder-toolbox-hint">Drag onto document or click tool to draw</span>
              </div>

              <div className="builder-tools-list">
                {/* 1. Text Input Field */}
                <div
                  className={`builder-tool-item tool-text${activeDrawingTool === 'text' ? ' is-active-tool' : ''}`}
                  draggable
                  onDragStart={(e) => handleToolDragStart(e, 'text')}
                  onClick={() => setActiveDrawingTool(activeDrawingTool === 'text' ? 'auto' : 'text')}
                  title="Drag onto canvas or click to enter Draw Text mode"
                >
                  <div className="tool-item-icon">📝</div>
                  <div className="tool-item-info">
                    <strong>Text Input Field</strong>
                    <span>Invoice #, Dates, Bill To, Totals</span>
                  </div>
                  <span className="tool-drag-handle">⋮⋮</span>
                </div>

                {/* 2. Checkbox Option */}
                <div
                  className={`builder-tool-item tool-checkbox${activeDrawingTool === 'checkbox' ? ' is-active-tool' : ''}`}
                  draggable
                  onDragStart={(e) => handleToolDragStart(e, 'checkbox')}
                  onClick={() => setActiveDrawingTool(activeDrawingTool === 'checkbox' ? 'auto' : 'checkbox')}
                  title="Drag onto canvas or click to enter Draw Checkbox mode"
                >
                  <div className="tool-item-icon">☑️</div>
                  <div className="tool-item-info">
                    <strong>Checkbox Option (✓)</strong>
                    <span>Payment modes, options, terms</span>
                  </div>
                  <span className="tool-drag-handle">⋮⋮</span>
                </div>

                {/* 3. Line Items Table Grid */}
                <div
                  className={`builder-tool-item tool-table${activeDrawingTool === 'table' ? ' is-active-tool' : ''}`}
                  draggable
                  onDragStart={(e) => handleToolDragStart(e, 'table')}
                  onClick={() => {
                    if (activeLayoutPlan?.tableLayout) {
                      setIsTableModalOpen(true)
                    } else {
                      setActiveDrawingTool(activeDrawingTool === 'table' ? 'auto' : 'table')
                    }
                  }}
                  title={
                    activeLayoutPlan?.tableLayout
                      ? 'Click to configure existing table or drag a new one'
                      : 'Drag onto canvas to place an expandable line items table'
                  }
                >
                  <div className="tool-item-icon">📊</div>
                  <div className="tool-item-info">
                    <strong>Line Items Table</strong>
                    <span>
                      {activeLayoutPlan?.tableLayout
                        ? `${activeLayoutPlan.tableLayout.columns.length} columns (Click to edit)`
                        : 'Expandable rows & custom columns'}
                    </span>
                  </div>
                  <span className="tool-drag-handle">⋮⋮</span>
                </div>

                {/* 4. Notes / Multiline Block */}
                <div
                  className={`builder-tool-item tool-notes${activeDrawingTool === 'notes' ? ' is-active-tool' : ''}`}
                  draggable
                  onDragStart={(e) => handleToolDragStart(e, 'notes')}
                  onClick={() => setActiveDrawingTool(activeDrawingTool === 'notes' ? 'auto' : 'notes')}
                  title="Drag onto canvas for multiline payment notes"
                >
                  <div className="tool-item-icon">📄</div>
                  <div className="tool-item-info">
                    <strong>Notes / Terms Block</strong>
                    <span>Multiline instructions & bank info</span>
                  </div>
                  <span className="tool-drag-handle">⋮⋮</span>
                </div>
              </div>

              {activeDrawingTool !== 'auto' && (
                <div className="builder-active-tool-banner">
                  <span>
                    Tool: <strong>{activeDrawingTool.toUpperCase()}</strong>
                  </span>
                  <button type="button" onClick={() => setActiveDrawingTool('auto')}>
                    Reset to Auto
                  </button>
                </div>
              )}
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
                  {ocrScanning ? (
                    <span className="ocr-detected-pill" style={{ background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe' }}>
                      <span className="pulse-green-dot" style={{ background: '#2563eb' }} />
                      Scanning document…
                    </span>
                  ) : activeOcrData ? (
                    <button
                      type="button"
                      className="ocr-detected-pill"
                      onClick={() => setEnableSnapping((v) => !v)}
                      title="Click to toggle auto-snapping on or off"
                      style={{
                        cursor: 'pointer',
                        background: enableSnapping ? '#eaf6ee' : '#f8fafc',
                        color: enableSnapping ? '#1e7e34' : '#64748b',
                        borderColor: enableSnapping ? '#b7dfc3' : '#cbd5e1',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span
                        className="pulse-green-dot"
                        style={{
                          background: enableSnapping ? '#2f7d4a' : '#94a3b8',
                          animation: enableSnapping ? 'pulseDot 1.8s infinite' : 'none',
                        }}
                      />
                      {enableSnapping ? 'Ready · Auto-snap active' : 'Ready · Freeform (Snap off)'}
                    </button>
                  ) : null}
                </div>

                {/* Toolbar Controls: Mapped Count & Enlarge */}
                <div className="ocr-panel-controls">
                  <span className="ocr-toggle-pill" style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#1d4ed8', fontWeight: 700 }}>
                    Mapped: {activeLayoutPlan?.slots?.length || 0} fields
                  </span>

                  <button
                    className="ocr-toolbar-btn btn-secondary"
                    type="button"
                    onClick={() => setEnableSnapping((v) => !v)}
                    title={
                      enableSnapping
                        ? 'Auto-snap is ON: Cursor snaps magnetically to detected boxes. Click to turn off for freeform drawing.'
                        : 'Auto-snap is OFF (Freeform): Boxes draw exactly at your cursor. Click to enable magnetic auto-snap.'
                    }
                    style={{
                      background: enableSnapping ? '#ecfdf5' : '#ffffff',
                      color: enableSnapping ? '#047857' : '#64748b',
                      borderColor: enableSnapping ? '#a7f3d0' : '#d1d5db',
                      fontWeight: 650,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    {enableSnapping ? '🧲 Snap: ON' : '⊘ Snap: OFF'}
                  </button>

                  <button
                    className="ocr-toolbar-btn btn-secondary"
                    type="button"
                    onClick={() => setIsEnlarged(true)}
                    title="Enlarge preview for detailed review"
                  >
                    ⛶ Enlarge
                  </button>

                  <button
                    className={`ocr-toolbar-btn ${saveTemplateSuccess ? 'btn-save-success' : 'btn-primary'}`}
                    type="button"
                    onClick={handleSaveTemplateToDb}
                    disabled={isSavingTemplate}
                    title="Save this template layout into the database as a preset (safely included in backups)"
                    style={{
                      background: saveTemplateSuccess ? '#10b981' : '#4f46e5',
                      color: '#ffffff',
                      border: 'none',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: saveTemplateSuccess ? '0 0 10px rgba(16, 185, 129, 0.4)' : undefined,
                      transition: 'all 0.2s ease',
                    }}
                  >
                    {isSavingTemplate ? (
                      <>💾 Saving Preset…</>
                    ) : saveTemplateSuccess ? (
                      <>✓ Preset Saved</>
                    ) : (
                      <>💾 Save Preset</>
                    )}
                  </button>
                </div>
              </header>

              {ocrError && (
                <p className="storage-error ocr-feedback-banner" role="alert">
                  {ocrError}
                </p>
              )}

              <div className="ocr-drawing-instruction-bar">
                <span>
                  {enableSnapping ? (
                    <>✏️ <strong>Click &amp; Drag</strong> to draw an input box or checkbox. Detected contours snap automatically 🧲.</>
                  ) : (
                    <>✏️ <strong>Freeform Mode (Snap OFF):</strong> Click &amp; Drag to draw boxes freely with exact dimensions.</>
                  )}
                </span>
                {activeLayoutPlan?.slots && activeLayoutPlan.slots.length > 0 && (
                  <button
                    type="button"
                    className="clear-all-link"
                    onClick={handleClearAllSlots}
                  >
                    Clear all fields ({activeLayoutPlan.slots.length})
                  </button>
                )}
              </div>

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
              <div className="empty-icon">📄</div>
              <h3>
                {filterKind === 'proforma'
                  ? 'No Proforma Template Selected'
                  : filterKind === 'other'
                    ? 'No Letterhead Template Selected'
                    : filterKind === 'commercial'
                      ? 'No Invoice Template Selected'
                      : 'No Template Selected'}
              </h3>
              <p>
                {filterKind === 'proforma'
                  ? 'Upload your business proforma stationery (PDF, PNG, or JPEG) to start visually mapping input fields and line item tables.'
                  : filterKind === 'other'
                    ? 'Upload your company letterhead (PDF, PNG, or JPEG) to configure field slots and layout mappings.'
                    : filterKind === 'commercial'
                      ? 'Upload your business invoice stationery to start visually mapping input fields and line item tables.'
                      : 'Select a template from the list on the left or upload a new stationery file to begin mapping.'}
              </p>
              <button
                type="button"
                className="issue-button"
                style={{ marginTop: '14px', alignSelf: 'center' }}
                onClick={() => {
                  setSelectedFile(null)
                  setTemplateName('')
                  setTemplateKind(filterKind)
                  setUploadError('')
                  setIsUploadOpen(true)
                }}
              >
                ＋ Upload {filterKind === 'proforma' ? 'Proforma' : filterKind === 'other' ? 'Letterhead' : 'Invoice'} Template
              </button>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Enlarged Inspection Modal */}
      {isEnlarged && activeTemplate && selectedContent && (
        <div className="ocr-enlarge-modal-backdrop" onClick={() => setIsEnlarged(false)}>
          <header className="ocr-enlarge-header" onClick={(e) => e.stopPropagation()}>
            <div className="ocr-enlarge-title">
              <h3>{activeTemplate.name}</h3>
              <span>{activeTemplate.fileName} ({formatSize(activeTemplate.sizeBytes)})</span>
            </div>

            <div className="ocr-mode-toggles">
              <span className="ocr-toggle-pill" style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#1d4ed8', fontWeight: 700 }}>
                Mapped: {activeLayoutPlan?.slots?.length || 0} fields
              </span>

              <button
                className="ocr-toolbar-btn btn-secondary"
                type="button"
                onClick={() => setEnableSnapping((v) => !v)}
                title={
                  enableSnapping
                    ? 'Auto-snap is ON: Cursor snaps magnetically to detected boxes. Click to turn off.'
                    : 'Auto-snap is OFF (Freeform): Boxes draw exactly at your cursor. Click to enable auto-snap.'
                }
                style={{
                  background: enableSnapping ? '#ecfdf5' : '#ffffff',
                  color: enableSnapping ? '#047857' : '#64748b',
                  borderColor: enableSnapping ? '#a7f3d0' : '#d1d5db',
                  fontWeight: 650,
                  height: '32px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                {enableSnapping ? '🧲 Snap: ON' : '⊘ Snap: OFF'}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                className={`ocr-toolbar-btn ${saveTemplateSuccess ? 'btn-save-success' : 'btn-primary'}`}
                type="button"
                onClick={handleSaveTemplateToDb}
                disabled={isSavingTemplate}
                title="Save this template layout into the database as a preset (safely included in backups)"
                style={{
                  background: saveTemplateSuccess ? '#10b981' : '#4f46e5',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {isSavingTemplate ? 'Saving Preset…' : saveTemplateSuccess ? '✓ Preset Saved' : '💾 Save Preset'}
              </button>

              <button
                className="ocr-toolbar-btn btn-secondary"
                type="button"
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

      {/* Table Configuration Modal */}
      {isTableModalOpen && activeLayoutPlan?.tableLayout && (
        <div className="table-config-modal-backdrop" onClick={() => setIsTableModalOpen(false)}>
          <div className="table-config-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header className="table-config-header">
              <div>
                <h3>Configure Line Items Table</h3>
                <p>Customize column names, widths, row heights, and table boundaries</p>
              </div>
              <button
                type="button"
                className="table-config-close-btn"
                onClick={() => setIsTableModalOpen(false)}
                title="Close"
              >
                ×
              </button>
            </header>

            <div className="table-config-body">
              {/* Section 1: Columns */}
              <div className="table-config-section">
                <span className="table-config-section-title">
                  Table Columns ({activeLayoutPlan.tableLayout.columns.length})
                </span>
                <div className="table-cols-list">
                  {activeLayoutPlan.tableLayout.columns.map((col, idx) => (
                    <div key={col.id || `col-edit-${idx}`} className="table-col-row">
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', minWidth: '18px' }}>
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        className="col-label-input"
                        value={col.label}
                        onChange={(e) => handleUpdateTableColumn(col.id, { label: e.target.value })}
                        placeholder="Column Name"
                      />
                      <select
                        className="table-col-role-select"
                        value={col.role || inferTableColumnRole(col.label, col.key)}
                        onChange={(e) =>
                          handleUpdateTableColumn(col.id, { role: e.target.value as TableColumnRole })
                        }
                        title="Column role and calculation behavior"
                      >
                        <option value="description">Description</option>
                        <option value="quantity">Quantity (Qty)</option>
                        <option value="unit_price">Unit Price / Rate</option>
                        <option value="total">Line Total (Net Value)</option>
                        <option value="item_no">Item # / S/N</option>
                        <option value="custom">Custom Text Column</option>
                      </select>
                      <div className="col-width-box">
                        <input
                          type="number"
                          min="3"
                          max="85"
                          value={Math.round(col.widthPercent)}
                          onChange={(e) =>
                            handleUpdateTableColumn(col.id, { widthPercent: Number(e.target.value) })
                          }
                        />
                        <span>%</span>
                      </div>
                      <button
                        type="button"
                        className="table-col-del-btn"
                        onClick={() => handleRemoveTableColumn(col.id)}
                        disabled={activeLayoutPlan.tableLayout!.columns.length <= 1}
                        title="Remove column"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>

                <div className="table-col-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ fontSize: '11px', padding: '4px 10px' }}
                    onClick={handleAddTableColumn}
                  >
                    ＋ Add Column
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    style={{ fontSize: '11px' }}
                    onClick={handleRedetectColumnsFromDocument}
                    title="Re-scan document header strip to auto-detect columns"
                  >
                    🔍 Re-detect from Document
                  </button>
                </div>
              </div>

              {/* Section 2: Rows & Expansion */}
              <div className="table-config-section">
                <span className="table-config-section-title">Row Height &amp; Table Expansion</span>
                <div className="table-expand-controls">
                  <div className="table-control-btn-group">
                    <span>First Row Start (Y):</span>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustStartY(-0.2)}
                      title="Nudge first row higher (-0.2%) to fill first line"
                    >
                      ▲ Up
                    </button>
                    <input
                      type="number"
                      step="0.1"
                      value={Number(activeLayoutPlan.tableLayout.startY.toFixed(1))}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value)
                        if (!isNaN(val)) handleSetStartY(val)
                      }}
                      style={{
                        width: '56px',
                        padding: '3px 4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        textAlign: 'center',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustStartY(0.2)}
                      title="Nudge first row lower (+0.2%)"
                    >
                      ▼ Down
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      style={{ fontSize: '11px', color: '#2563eb', fontWeight: 600, marginLeft: '6px' }}
                      onClick={handleSnapToFirstRow}
                      title="Auto-calibrate start position directly below header bar"
                    >
                      ⟲ Auto-Snap to Row 1
                    </button>
                  </div>

                  <div className="table-control-btn-group">
                    <span>Row Height:</span>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustRowHeight(-0.1)}
                      title="Smaller rows (-0.1%)"
                    >
                      －
                    </button>
                    <input
                      type="number"
                      step="0.1"
                      min="1.0"
                      max="15.0"
                      value={Number(activeLayoutPlan.tableLayout.rowHeight.toFixed(1))}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value)
                        if (!isNaN(val) && val >= 1.0 && val <= 15.0) {
                          handleSetRowHeight(val)
                        }
                      }}
                      style={{
                        width: '52px',
                        padding: '3px 4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        textAlign: 'center',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustRowHeight(0.1)}
                      title="Taller rows (+0.1%)"
                    >
                      ＋
                    </button>
                  </div>

                  <div className="table-control-btn-group">
                    <span>Target Rows:</span>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => {
                        const current = activeLayoutPlan.tableLayout!.maxRows || Math.max(1, Math.round((activeLayoutPlan.tableLayout!.endY - activeLayoutPlan.tableLayout!.startY) / activeLayoutPlan.tableLayout!.rowHeight))
                        handleSetMaxRows(Math.max(1, current - 1))
                      }}
                      title="Fewer rows (makes each row taller)"
                    >
                      －
                    </button>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={
                        activeLayoutPlan.tableLayout.maxRows ||
                        Math.max(
                          1,
                          Math.round(
                            (activeLayoutPlan.tableLayout.endY - activeLayoutPlan.tableLayout.startY) /
                              activeLayoutPlan.tableLayout.rowHeight,
                          ),
                        )
                      }
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10)
                        if (!isNaN(val) && val >= 1 && val <= 30) {
                          handleSetMaxRows(val)
                        }
                      }}
                      style={{
                        width: '46px',
                        padding: '3px 4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        textAlign: 'center',
                        borderRadius: '4px',
                        border: '1px solid #cbd5e1',
                      }}
                    />
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => {
                        const current = activeLayoutPlan.tableLayout!.maxRows || Math.max(1, Math.round((activeLayoutPlan.tableLayout!.endY - activeLayoutPlan.tableLayout!.startY) / activeLayoutPlan.tableLayout!.rowHeight))
                        handleSetMaxRows(Math.min(30, current + 1))
                      }}
                      title="More rows (makes each row shorter)"
                    >
                      ＋
                    </button>
                    <strong style={{ fontSize: '11px', color: '#4f46e5', marginLeft: '6px' }}>
                      rows fit boundary
                    </strong>
                    <span
                      style={{
                        fontSize: '10px',
                        color: '#166534',
                        background: '#dcfce7',
                        padding: '2px 7px',
                        borderRadius: '4px',
                        fontWeight: 600,
                        marginLeft: '6px',
                      }}
                      title="Rows fit drawn table boundary and auto-expand for multi-line descriptions"
                    >
                      Auto-expands
                    </span>
                  </div>

                  <div className="table-control-btn-group">
                    <span>Height:</span>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '3px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustTableDimension(5, 0, 0, 0)}
                      title="Expand downward"
                    >
                      ⬍ Expand (+5%)
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '3px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustTableDimension(-5, 0, 0, 0)}
                      title="Shrink upward"
                    >
                      Shrink (-5%)
                    </button>
                  </div>

                  <div className="table-control-btn-group">
                    <span>Width:</span>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '3px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustTableDimension(0, 5, 0, 0)}
                      title="Widen table"
                    >
                      ⬌ Widen (+5%)
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      style={{ padding: '3px 8px', fontSize: '11px' }}
                      onClick={() => handleAdjustTableDimension(0, -5, 0, 0)}
                      title="Narrow table"
                    >
                      Narrow (-5%)
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#334155' }}>Nudge Position:</span>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAdjustTableDimension(0, 0, 0, -1)}
                    title="Nudge Left"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAdjustTableDimension(0, 0, -1, 0)}
                    title="Nudge Up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAdjustTableDimension(0, 0, 1, 0)}
                    title="Nudge Down"
                  >
                    ▼
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAdjustTableDimension(0, 0, 0, 1)}
                    title="Nudge Right"
                  >
                    ▶
                  </button>
                </div>
              </div>
            </div>

            <footer className="table-config-footer">
              <button
                type="button"
                className="secondary-button"
                style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                onClick={handleDeleteTable}
              >
                🗑 Delete Table Grid
              </button>
              <button
                type="button"
                className="issue-button"
                onClick={() => setIsTableModalOpen(false)}
              >
                Done
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  )
}
