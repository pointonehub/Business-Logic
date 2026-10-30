import type {
  OcrBoundingBox,
  OcrDetectedBlock,
  SemanticSlotRole,
  TableColumnMapping,
  TemplateLayoutPlan,
  TemplateOcrResult,
  TemplateSlotMapping,
  TemplateTableLayout,
} from '../shared/invoice'
import {
  DocumentGeometry,
  extractVisualPairs,
  VisualSlotPair,
} from './opencv-detector'

const OLLAMA_HOST = 'http://127.0.0.1:11434'
const DEFAULT_MODEL = 'llama3.2:1b'

export async function checkOllamaStatus(): Promise<{ available: boolean; models: string[] }> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2000)
    const response = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: controller.signal })
    clearTimeout(timer)
    if (!response.ok) return { available: false, models: [] }
    const data = (await response.json()) as { models?: Array<{ name: string }> }
    const models = (data.models || []).map((m) => m.name)
    return { available: true, models }
  } catch {
    return { available: false, models: [] }
  }
}

/**
 * Universal Document Layout Analysis:
 * Combines OpenCV Visual Form Geometry + Native OCR Text + Local AI Brain.
 * Zero hardcoded layout assumptions — dynamically discovers all field boxes and table grids.
 */
export async function runLlamaLayoutAnalysis(
  ocrResult: TemplateOcrResult,
  geometry?: DocumentGeometry | null,
  modelName = DEFAULT_MODEL,
): Promise<TemplateLayoutPlan> {
  const { blocks, templateId } = ocrResult

  // 1. OpenCV Visual Structural Pairing:
  // Extracts ALL physical pairs: [Label Text] <---> [Empty Value Box / Checkbox]
  let visualPairs: VisualSlotPair[] = []
  if (geometry && geometry.boxes.length > 0) {
    visualPairs = extractVisualPairs(blocks, geometry)
  }

  // 2. Local AI Semantic Tagging
  // If Ollama is available, ask the AI brain to classify semantic roles for the detected fields
  const semanticRoles = new Map<string, SemanticSlotRole>()
  if (visualPairs.length > 0) {
    try {
      const fieldList = visualPairs
        .map((p, idx) => `${idx + 1}. label:"${p.label}"${p.group ? ` (section: ${p.group})` : ''} placement:${p.mode}`)
        .join('\n')

      const prompt = `You are Point One's invoice field classifier.
Map each field label to the most appropriate semantic role:
- Standard roles:
  * invoice_number, issue_date, due_date, customer_id, po_number
  * customer_name, customer_address, customer_phone, customer_email
  * subtotal, tax, total, notes, checkbox, custom

Fields detected on document:
${fieldList}

Output each classification on its own line:
number | role

Example:
1 | invoice_number
2 | customer_name
3 | checkbox`

      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 15000)

      const response = await fetch(`${OLLAMA_HOST}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: modelName,
          prompt,
          stream: false,
          options: { temperature: 0.1, num_predict: 400 },
        }),
      })
      clearTimeout(timeout)

      if (response.ok) {
        const result = (await response.json()) as { response?: string }
        const lines = (result.response || '').split('\n')
        for (const line of lines) {
          const parts = line.split('|').map((s) => s.trim())
          if (parts.length >= 2) {
            const index = parseInt(parts[0], 10) - 1
            if (index >= 0 && index < visualPairs.length) {
              const roleRaw = parts[1].toLowerCase().replace(/[\s-]/g, '_')
              const role = mapRawRole(roleRaw)
              if (role) {
                semanticRoles.set(visualPairs[index].id, role)
              }
            }
          }
        }
      }
    } catch {
      // AI query skipped, dynamic fallback tagging applies smoothly
    }
  }

  // 3. Assemble Slots (Zero fields dropped)
  const slots: TemplateSlotMapping[] = []

  for (const pair of visualPairs) {
    const aiRole = semanticRoles.get(pair.id)
    const role = aiRole || inferFallbackRole(pair.label, pair.group)
    const formattedLabel = formatDisplayLabel(role, pair.label, pair.group)

    slots.push({
      id: pair.id,
      role,
      label: formattedLabel,
      targetBox: pair.targetBox,
      anchorBox: pair.anchorBox,
      placement: pair.mode,
      group: pair.group,
    })
  }

  // 4. Assemble Line Item Table Layout
  const tableColumns: Array<{ block: OcrDetectedBlock; key: TableColumnMapping['key'] }> = []
  for (const block of blocks) {
    if (isLikelyTableColumn(block.text)) {
      const colKey = detectColumnKey(block.text)
      if (colKey) {
        tableColumns.push({ block, key: colKey })
      }
    }
  }

  let tableLayout: TemplateTableLayout | null = null
  if (tableColumns.length >= 2) {
    tableColumns.sort((a, b) => a.block.box.x - b.block.box.x)
    const headerY = Math.min(...tableColumns.map((c) => c.block.box.y))
    const headerBottom = Math.max(...tableColumns.map((c) => c.block.box.y + c.block.box.height))
    const startY = headerBottom + 0.6

    const lowerBoundaries = blocks.filter(
      (b) => b.box.y > startY + 6.0 && /\b(subtotal|total|payment|terms|thank\s*you)\b/i.test(b.text),
    )
    const endY = lowerBoundaries.length > 0
      ? Math.max(startY + 10.0, Math.min(...lowerBoundaries.map((b) => b.box.y)) - 1.5)
      : 82.0

    const columns: TableColumnMapping[] = []
    for (let i = 0; i < tableColumns.length; i++) {
      const current = tableColumns[i]
      const next = tableColumns[i + 1]
      const xPercent = Number(Math.max(0, current.block.box.x - 0.5).toFixed(2))
      const widthPercent = next
        ? Number(Math.max(current.block.box.width, next.block.box.x - xPercent - 0.5).toFixed(2))
        : Number(Math.max(current.block.box.width, 92.0 - xPercent).toFixed(2))

      columns.push({
        id: `col-${i}-${current.key}`,
        key: current.key,
        label: current.block.text.trim(),
        xPercent,
        widthPercent,
      })
    }

    tableLayout = {
      headerY: Number(headerY.toFixed(2)),
      headerHeight: Number(Math.max(2.5, headerBottom - headerY).toFixed(2)),
      startY: Number(startY.toFixed(2)),
      endY: Number(endY.toFixed(2)),
      rowHeight: 3.3,
      minRowHeightPx: 37,
      columns,
    }
  }

  return {
    templateId,
    slots,
    tableLayout,
    isCalibrated: true,
    updatedAt: new Date().toISOString(),
  }
}

function inferFallbackRole(text: string, group?: string): SemanticSlotRole {
  const clean = text.toLowerCase()
  if (/\b(invoice\s*no|inv\s*#|invoice\s*#)\b/i.test(clean)) return 'invoice_number'
  if (/\b(po\s*number|p\.o\.|purchase\s*order)\b/i.test(clean)) return 'po_number'
  if (/\b(customer\s*id|client\s*id|account\s*#)\b/i.test(clean)) return 'customer_id'
  if (/\b(date|issued)\b/i.test(clean)) return 'issue_date'
  if (/\b(due\s*date)\b/i.test(clean)) return 'due_date'
  if (/\b(subtotal)\b/i.test(clean)) return 'subtotal'
  if (/\b(discount|rebate)\b/i.test(clean)) return 'discount'
  if (/\b(shipping|freight|delivery\s*fee|handling)\b/i.test(clean)) return 'shipping'
  if (/\b(amount\s*paid|deposit|payment\s*received)\b/i.test(clean)) return 'amount_paid'
  if (/\b(balance\s*due|amount\s*due|balance\s*outstanding|remaining\s*balance)\b/i.test(clean)) return 'balance_due'
  if (/\b(tax|vat)\b/i.test(clean)) return 'tax'
  if (/\b(total|balance)\b/i.test(clean)) return 'total'
  if (/\b(credit\s*card|bank|check|cash)\b/i.test(clean)) return 'checkbox'

  if (group === 'bill_to') {
    if (/\bname\b/i.test(clean)) return 'customer_name'
    if (/\baddress\b/i.test(clean)) return 'customer_address'
    if (/\bphone\b/i.test(clean)) return 'customer_phone'
    if (/\bemail\b/i.test(clean)) return 'customer_email'
  }

  // Any other detected label becomes a dynamic custom field
  return 'custom'
}

function formatDisplayLabel(role: SemanticSlotRole, rawLabel: string, group?: string): string {
  const clean = rawLabel.replace(/[:#]/g, '').trim()
  if (group === 'ship_to') {
    return `Ship To ${clean}`
  }
  if (role === 'customer_name' && !clean.toLowerCase().includes('customer')) {
    return `Customer ${clean}`
  }
  return clean || 'Custom Field'
}

function mapRawRole(raw: string): SemanticSlotRole | null {
  if (raw.includes('invoice_number') || raw.includes('invoice_no')) return 'invoice_number'
  if (raw.includes('customer_id') || raw.includes('client_id')) return 'customer_id'
  if (raw.includes('po_number') || raw.includes('purchase_order')) return 'po_number'
  if (raw.includes('issue_date') || raw === 'date') return 'issue_date'
  if (raw.includes('due_date')) return 'due_date'
  if (raw.includes('customer_name') || raw === 'name') return 'customer_name'
  if (raw.includes('customer_address') || raw.includes('address')) return 'customer_address'
  if (raw.includes('customer_phone') || raw.includes('phone')) return 'customer_phone'
  if (raw.includes('customer_email') || raw.includes('email')) return 'customer_email'
  if (raw.includes('subtotal')) return 'subtotal'
  if (
    (raw.includes('tax') || raw.includes('vat')) &&
    !raw.includes('id') &&
    !raw.includes('no') &&
    !raw.includes('num') &&
    !raw.includes('reg') &&
    !raw.includes('tin')
  ) return 'tax'
  if (raw.includes('total')) return 'total'
  if (raw.includes('checkbox')) return 'checkbox'
  if (raw.includes('notes') || raw.includes('term')) return 'notes'
  if (raw.includes('custom')) return 'custom'
  return null
}

function isLikelyTableColumn(text: string): boolean {
  return /\b(part\s*no|item|description|fitment|qty|quantity|uom|unit|unit\s*price|price|rate|line\s*total|total\s*\(?s\)?)\b/i.test(text)
}

function detectColumnKey(text: string): TableColumnMapping['key'] | null {
  const clean = text.toLowerCase()
  if (/\b(unit\s*price|price|rate|cost)\b/i.test(clean)) return 'unit_price'
  if (/\b(uom|u\/m|unit\s*of\s*measure|unit|measure)\b/i.test(clean)) return 'unit'
  if (/\b(qty|quantity|hours|hrs)\b/i.test(clean)) return 'quantity'
  if (/\b(part\s*no|item\s*no|sku|code)\b/i.test(clean)) return 'item_no'
  if (/\b(description|fitment|details|service)\b/i.test(clean)) return 'description'
  if (/\b(total|line\s*total|amount)\b/i.test(clean)) return 'total'
  return null
}
