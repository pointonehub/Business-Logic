import type {
  OcrBoundingBox,
  OcrDetectedBlock,
  SemanticSlotRole,
  TableColumnMapping,
  TemplateLayoutPlan,
  TemplateOcrResult,
  TemplateSlotMapping,
  TemplateTableLayout,
} from './invoice'

interface RolePattern {
  role: SemanticSlotRole
  label: string
  regex: RegExp
  priority: number
}

// Ordered strictly: specific fields first, general section headers second
const ROLE_PATTERNS: RolePattern[] = [
  {
    role: 'invoice_number',
    label: 'Invoice #',
    regex: /\b(invoice\s*(#|no|number|num)|inv\s*(#|no)|bill\s*(#|no)|receipt\s*(#|no)|invoice\s*id)\b/i,
    priority: 10,
  },
  {
    role: 'issue_date',
    label: 'Issue Date',
    regex: /\b(invoice\s*date|issue\s*date|^date\b|dated)\b/i,
    priority: 9,
  },
  {
    role: 'due_date',
    label: 'Due Date',
    regex: /\b(due\s*date|payment\s*date|valid\s*(until|thru)|expiry\s*date|pay\s*by)\b/i,
    priority: 9,
  },
  {
    role: 'customer_name',
    label: 'Customer Name',
    // Specifically target customer name before generic "bill to"
    regex: /\b(customer\s*name|client\s*name)\b/i,
    priority: 8,
  },
  {
    role: 'customer_address',
    label: 'Customer Address',
    regex: /\b(^address\b|street|client\s*address)\b/i,
    priority: 7,
  },
  {
    role: 'customer_email',
    label: 'Customer Email',
    regex: /\b(e-?mail|email\s*address)\b/i,
    priority: 7,
  },
  {
    role: 'customer_phone',
    label: 'Customer Phone',
    regex: /\b(phone|tel|telephone|mobile)\b/i,
    priority: 7,
  },
  {
    role: 'customer_name',
    label: 'Bill To',
    // Fallback if no specific "customer name" field exists
    regex: /\b(bill\s*to|billed\s*to|invoice\s*to|sold\s*to)\b/i,
    priority: 6,
  },
  {
    role: 'subtotal',
    label: 'Subtotal',
    regex: /\b(sub-?total|total\s*(excl|excluding)|net\s*total)\b/i,
    priority: 8,
  },
  {
    role: 'tax',
    label: 'Tax / VAT',
    regex: /\b(tax\s*\(?%?\)?|vat\s*\(?%?\)?|gst|sales\s*tax)\b/i,
    priority: 8,
  },
  {
    role: 'total',
    label: 'Grand Total',
    regex: /\b(grand\s*total|gross\s*total|amount\s*due|balance\s*due|^total\s*(\$|\(usd\)|charge)?$)\b/i,
    priority: 10,
  },
  {
    role: 'payment_method',
    label: 'Payment Method',
    regex: /\b(payment\s*(method|mode|type)|mode\s*of\s*payment|pay\s*(method|mode))\b/i,
    priority: 6,
  },
  {
    role: 'notes',
    label: 'Payment / Notes',
    regex: /\b(payment\s*instruction|bank\s*name|terms|conditions|wire\s*transfer|account\s*no)\b/i,
    priority: 5,
  },
]

interface ColumnHeaderDef {
  key: TableColumnMapping['key']
  label: string
  regex: RegExp
}

// Ordered strictly: Unit Price BEFORE Qty so "UNIT" in "UNIT PRICE" does not match Qty!
const COLUMN_DEFS: ColumnHeaderDef[] = [
  {
    key: 'item_no',
    label: 'Part / Item #',
    regex: /\b(part\s*no|item\s*no|item|no\.|s\/n|sku|code|line)\b/i,
  },
  {
    key: 'description',
    label: 'Description',
    regex: /\b(description|vehicle\s*fitment|details|service|particulars)\b/i,
  },
  {
    key: 'unit_price',
    label: 'Unit Price',
    regex: /\b(unit\s*price|price|rate|cost|fee)\b/i,
  },
  {
    key: 'quantity',
    label: 'Qty',
    regex: /\b(qty|quantity|hours?|hrs)\b/i,
  },
  {
    key: 'unit',
    label: 'Unit',
    regex: /\b(uom|u\/m|unit\s*of\s*measure|unit|measure)\b/i,
  },
  {
    key: 'total',
    label: 'Line Total',
    regex: /\b(total|amount|line\s*total|ext\s*price)\b/i,
  },
]

function cleanText(text: string): string {
  return text.replace(/[^\w\s#$/%-]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Detects whether a set of blocks forms a horizontal Table Header row.
 */
function detectTableLayout(blocks: OcrDetectedBlock[]): {
  table: TemplateTableLayout | null
  consumedBlockIds: Set<string>
} {
  const consumed = new Set<string>()

  // 1. Identify all candidate column header blocks
  const candidates: Array<{ block: OcrDetectedBlock; colDef: ColumnHeaderDef }> = []
  for (const block of blocks) {
    const text = cleanText(block.text)
    for (const def of COLUMN_DEFS) {
      if (def.regex.test(text)) {
        candidates.push({ block, colDef: def })
        break
      }
    }
  }

  if (candidates.length < 2) {
    return { table: null, consumedBlockIds: consumed }
  }

  // 2. Cluster candidates by Y coordinate (within 2.2% Y tolerance)
  const clusters: Array<typeof candidates> = []
  for (const cand of candidates) {
    let placed = false
    for (const cluster of clusters) {
      const avgY = cluster.reduce((sum, c) => sum + c.block.box.y, 0) / cluster.length
      if (Math.abs(cand.block.box.y - avgY) <= 2.2) {
        cluster.push(cand)
        placed = true
        break
      }
    }
    if (!placed) {
      clusters.push([cand])
    }
  }

  // Find the cluster with the highest number of distinct column keys
  let bestCluster: typeof candidates | null = null
  let maxDistinctKeys = 0

  for (const cluster of clusters) {
    const uniqueKeys = new Set(cluster.map((c) => c.colDef.key))
    if (uniqueKeys.size > maxDistinctKeys && uniqueKeys.size >= 2) {
      maxDistinctKeys = uniqueKeys.size
      bestCluster = cluster
    }
  }

  if (!bestCluster || bestCluster.length < 2) {
    return { table: null, consumedBlockIds: consumed }
  }

  // Sort best cluster columns from left to right (X ascending)
  bestCluster.sort((a, b) => a.block.box.x - b.block.box.x)

  for (const item of bestCluster) {
    consumed.add(item.block.id)
  }

  const headerY = Math.min(...bestCluster.map((c) => c.block.box.y))
  const headerBottom = Math.max(...bestCluster.map((c) => c.block.box.y + c.block.box.height))
  const headerHeight = Math.max(2.5, headerBottom - headerY)
  const startY = headerBottom + 0.5

  // 3. Find end boundary of table (where Subtotal / Notes / Footer begins)
  let endY = 82.0
  const summaryRegex = /\b(sub-?total|grand\s*total|gross\s*total|amount\s*due|thank\s*you|notes|payment)\b/i
  const lowerBlocks = blocks.filter((b) => b.box.y > startY + 5.0 && summaryRegex.test(cleanText(b.text)))
  if (lowerBlocks.length > 0) {
    const minY = Math.min(...lowerBlocks.map((b) => b.box.y))
    endY = Math.max(startY + 10.0, minY - 1.5)
  }

  // 4. Calculate column widths
  const columns: TableColumnMapping[] = []
  for (let i = 0; i < bestCluster.length; i++) {
    const current = bestCluster[i]
    const next = bestCluster[i + 1]

    const xPercent = Math.max(0, current.block.box.x - 0.5)
    let widthPercent: number

    if (next) {
      widthPercent = Math.max(current.block.box.width, next.block.box.x - xPercent - 0.5)
    } else {
      // Last column: extend to document margin (~92% or until page edge)
      const rightEdge = Math.min(95.0, Math.max(current.block.box.x + current.block.box.width + 10.0, 92.0))
      widthPercent = Math.max(current.block.box.width, rightEdge - xPercent)
    }

    columns.push({
      id: `col-${i}-${current.colDef.key}`,
      key: current.colDef.key,
      label: current.colDef.label,
      xPercent: Number(xPercent.toFixed(2)),
      widthPercent: Number(widthPercent.toFixed(2)),
    })
  }

  return {
    table: {
      headerY: Number(headerY.toFixed(2)),
      headerHeight: Number(headerHeight.toFixed(2)),
      startY: Number(startY.toFixed(2)),
      endY: Number(endY.toFixed(2)),
      rowHeight: 3.3,
      minRowHeightPx: 37,
      columns,
    },
    consumedBlockIds: consumed,
  }
}

/**
 * Automatically maps OCR blocks into semantic document slots.
 */
export function generateAdaptiveLayoutPlan(ocrResult: TemplateOcrResult): TemplateLayoutPlan {
  const { blocks, templateId } = ocrResult

  // 1. Detect dynamic table layout first
  const { table, consumedBlockIds } = detectTableLayout(blocks)

  // 2. Identify semantic fields among remaining blocks
  const slots: TemplateSlotMapping[] = []
  const assignedRoles = new Set<SemanticSlotRole>()

  // Check if specific customer contact rows exist (Customer Name, Address, etc.)
  const hasSpecificCustomerFields = blocks.some((b) =>
    /\b(customer\s*name|client\s*name)\b/i.test(cleanText(b.text)),
  )

  // Sort blocks top-to-bottom, left-to-right
  const remaining = blocks
    .filter((b) => !consumedBlockIds.has(b.id))
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)

  for (const block of remaining) {
    const text = cleanText(block.text)

    // If specific "Customer Name" row exists, don't let generic "BILL TO" hijack customer_name
    if (hasSpecificCustomerFields && /\b(bill\s*to|billed\s*to|invoice\s*to|sold\s*to)\b/i.test(text)) {
      continue
    }

    for (const pattern of ROLE_PATTERNS) {
      if (assignedRoles.has(pattern.role)) continue

      if (pattern.regex.test(text)) {
        const targetBox = calculateTargetBox(block, remaining, pattern.role)

        slots.push({
          id: `slot-${pattern.role}`,
          role: pattern.role,
          label: pattern.label,
          targetBox,
          anchorBox: block.box,
        })

        assignedRoles.add(pattern.role)
        break
      }
    }
  }

  return {
    templateId,
    slots,
    tableLayout: table,
    isCalibrated: false,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Calculates where data values should be placed relative to an anchor label.
 * Detects:
 * - 2-Column Contact Cards (Customer Name, Address, Phone, Email in Bill To card)
 * - Boxed Header Cells (Invoice No, Date) with full cell width
 * - Inline Key-Value pairs
 */
function calculateTargetBox(
  anchor: OcrDetectedBlock,
  allBlocks: OcrDetectedBlock[],
  role: SemanticSlotRole,
): OcrBoundingBox {
  const { x, y, width, height } = anchor.box

  // 1. Contact Sub-Fields in 2-Column Cards (Customer Name, Address, Phone, Email)
  // E.g. in Bill To: Label is on the left (~5% to 20%), empty input cell is on the right (~21% to 48%)
  if (['customer_name', 'customer_address', 'customer_email', 'customer_phone'].includes(role)) {
    const cardRightBoundary = x < 50 ? 48.5 : 94.0
    const targetX = Math.max(x + width + 1.2, 21.0)
    const targetW = Math.max(16.0, cardRightBoundary - targetX)
    return {
      x: Number(targetX.toFixed(2)),
      y: Number((y - 0.2).toFixed(2)),
      width: Number(targetW.toFixed(2)),
      height: Number(Math.max(height * 1.35, 2.8).toFixed(2)),
    }
  }

  // 2. Boxed Header Cells (INVOICE NO, DATE, CUSTOMER ID, PO NUMBER)
  // These sit in a 4-column bar with empty cells directly beneath them
  const rightNeighbor = allBlocks.find(
    (b) =>
      b.id !== anchor.id &&
      Math.abs(b.box.y - y) <= 1.5 &&
      b.box.x > x &&
      b.box.x < x + 35.0,
  )

  if (['invoice_number', 'issue_date', 'due_date'].includes(role)) {
    // If there is a right neighbor in the same header bar (like DATE to right of INVOICE NO)
    const colWidth = rightNeighbor
      ? Math.max(width, rightNeighbor.box.x - x - 1.0)
      : Math.max(width * 1.4, 22.0)

    return {
      x: Number((x - 0.5).toFixed(2)),
      y: Number((y + height + 0.8).toFixed(2)),
      width: Number(colWidth.toFixed(2)),
      height: Number(Math.max(height * 1.8, 3.6).toFixed(2)),
    }
  }

  // 3. Inline Key-Value pair (e.g. Subtotal: $100, Total: $100)
  if (rightNeighbor && rightNeighbor.box.x - (x + width) >= 6.0) {
    return {
      x: Number((x + width + 1.0).toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number((rightNeighbor.box.x - (x + width) - 1.5).toFixed(2)),
      height: Number(Math.max(height, 2.8).toFixed(2)),
    }
  }

  // 4. Default Stacked Flow (value below)
  const defaultWidth = rightNeighbor
    ? Math.max(width, rightNeighbor.box.x - x - 1.0)
    : Math.max(width * 1.5, 22.0)

  return {
    x: Number(x.toFixed(2)),
    y: Number((y + height + 0.8).toFixed(2)),
    width: Number(Math.min(defaultWidth, 38.0).toFixed(2)),
    height: Number(Math.max(height * 1.5, 3.2).toFixed(2)),
  }
}
