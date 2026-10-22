import type {
  SemanticSlotRole,
  TableColumnMapping,
  TemplateLayoutPlan,
  TemplateOcrResult,
  TemplateSlotMapping,
  TemplateTableLayout,
} from '../shared/invoice'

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

export async function runLlamaLayoutAnalysis(
  ocrResult: TemplateOcrResult,
  modelName = DEFAULT_MODEL,
): Promise<TemplateLayoutPlan> {
  const { blocks, templateId } = ocrResult

  // Format OCR blocks into a compact representation for the LLM
  const simplifiedBlocks = blocks.map((b) => ({
    id: b.id,
    text: b.text,
    box: {
      x: Number(b.box.x.toFixed(1)),
      y: Number(b.box.y.toFixed(1)),
      w: Number(b.box.width.toFixed(1)),
      h: Number(b.box.height.toFixed(1)),
    },
  }))

  const systemPrompt = `You are a document understanding AI. You analyze invoice and stationery templates.
Your job is to identify all document fields and table columns from detected OCR text boxes.

Expected field roles include:
- invoice_number (e.g. Invoice No, Inv #)
- issue_date (e.g. Date, Invoice Date)
- due_date (e.g. Due Date, Pay by)
- customer_name (e.g. Bill To, Customer Name)
- customer_address (e.g. Address, Street)
- customer_email (e.g. Email)
- customer_phone (e.g. Phone, Tel)
- customer_id (e.g. Customer ID, Client ID, Account #)
- po_number (e.g. PO Number, Purchase Order #)
- subtotal (e.g. Subtotal)
- tax (e.g. Tax, VAT)
- total (e.g. Grand Total, Amount Due, Total)
- notes (e.g. Payment terms, Bank info)
- custom (any other distinct labeled field)

Return ONLY a valid JSON object matching this schema:
{
  "slots": [
    {
      "role": "invoice_number | issue_date | customer_id | po_number | ...",
      "label": "Human readable label",
      "targetBox": { "x": number, "y": number, "width": number, "height": number }
    }
  ],
  "tableLayout": {
    "headerY": number,
    "headerHeight": number,
    "startY": number,
    "endY": number,
    "columns": [
      {
        "key": "item_no | description | quantity | unit_price | total",
        "label": "string",
        "xPercent": number,
        "widthPercent": number
      }
    ]
  }
}
Note: All coordinates (x, y, width, height, xPercent, widthPercent) are percentages (0 to 100). For each label, targetBox is where the corresponding data value should be printed (e.g. in the empty cell below or to the right of the label). Do NOT wrap in markdown backticks.`

  const userPrompt = `Template OCR blocks:
${JSON.stringify(simplifiedBlocks, null, 2)}

Analyze all labels (including Customer ID, PO Number, Bill To, Ship To, and the line items table) and return the structured JSON layout plan.`

  const response = await fetch(`${OLLAMA_HOST}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelName,
      prompt: userPrompt,
      system: systemPrompt,
      stream: false,
      format: 'json',
      options: {
        temperature: 0.1,
        num_predict: 2048,
      },
    }),
  })

  if (!response.ok) {
    throw new Error(`Ollama error: HTTP ${response.status} ${response.statusText}`)
  }

  const result = (await response.json()) as { response?: string }
  const rawText = (result.response || '').trim()

  const cleaned = rawText.replace(/^```json\s*/, '').replace(/```\s*$/, '').trim()
  const parsed = JSON.parse(cleaned) as {
    slots?: Array<{
      role: SemanticSlotRole
      label: string
      targetBox: { x: number; y: number; width: number; height: number }
    }>
    tableLayout?: {
      headerY: number
      headerHeight: number
      startY: number
      endY: number
      columns: Array<{
        key: 'item_no' | 'description' | 'quantity' | 'unit_price' | 'total'
        label: string
        xPercent: number
        widthPercent: number
      }>
    }
  }

  const slots: TemplateSlotMapping[] = (parsed.slots || []).map((s, idx) => ({
    id: `slot-llm-${idx}-${s.role}`,
    role: s.role,
    label: s.label,
    targetBox: {
      x: Number(s.targetBox.x),
      y: Number(s.targetBox.y),
      width: Number(s.targetBox.width),
      height: Number(s.targetBox.height),
    },
  }))

  let tableLayout: TemplateTableLayout | null = null
  if (parsed.tableLayout && Array.isArray(parsed.tableLayout.columns) && parsed.tableLayout.columns.length > 0) {
    tableLayout = {
      headerY: Number(parsed.tableLayout.headerY),
      headerHeight: Number(parsed.tableLayout.headerHeight || 3.0),
      startY: Number(parsed.tableLayout.startY),
      endY: Number(parsed.tableLayout.endY || 80.0),
      rowHeight: 3.5,
      columns: parsed.tableLayout.columns.map((c, idx) => ({
        id: `col-llm-${idx}-${c.key}`,
        key: c.key,
        label: c.label,
        xPercent: Number(c.xPercent),
        widthPercent: Number(c.widthPercent),
      })),
    }
  }

  return {
    templateId,
    slots,
    tableLayout,
    isCalibrated: false,
    updatedAt: new Date().toISOString(),
  }
}
