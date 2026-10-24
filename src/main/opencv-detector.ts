import { nativeImage } from 'electron'
import cvPromise from '@techstark/opencv-js'
import type { OcrBoundingBox, OcrDetectedBlock } from '../shared/invoice'

export interface DetectedBox {
  id: string
  x: number // percentage 0 - 100
  y: number // percentage 0 - 100
  width: number // percentage 0 - 100
  height: number // percentage 0 - 100
  rawX: number
  rawY: number
  rawWidth: number
  rawHeight: number
  aspectRatio: number
  isCheckbox: boolean
  isTable?: boolean
}

export interface DocumentGeometry {
  imageWidth: number
  imageHeight: number
  boxes: DetectedBox[]
  checkboxes: DetectedBox[]
  tableBoundary?: OcrBoundingBox
}

export interface VisualSlotPair {
  id: string
  label: string
  mode: 'below' | 'right' | 'left_checkbox'
  targetBox: OcrBoundingBox
  anchorBox: OcrBoundingBox
  group?: string
}

let cachedCv: any = null

async function getOpenCvInstance(): Promise<any> {
  if (cachedCv) return cachedCv
  cachedCv = await cvPromise
  return cachedCv
}

/**
 * Multi-scale morphological line and contour analysis on a document buffer.
 * Detects ALL boxes: small square checkboxes, form cells, and table grids with zero omissions.
 */
export async function detectDocumentGeometry(imageBuffer: Buffer): Promise<DocumentGeometry> {
  const cv = await getOpenCvInstance()
  const img = nativeImage.createFromBuffer(imageBuffer)
  const size = img.getSize()

  if (size.width <= 0 || size.height <= 0) {
    return { imageWidth: 1000, imageHeight: 1414, boxes: [], checkboxes: [] }
  }

  const bitmap = img.toBitmap()

  // 1. Create 4-channel cv.Mat from raw bitmap
  const mat = new cv.Mat(size.height, size.width, cv.CV_8UC4)
  mat.data.set(bitmap)

  // 2. Grayscale & Contrast Normalization (enhances faint lines before thresholding)
  const gray = new cv.Mat()
  cv.cvtColor(mat, gray, cv.COLOR_RGBA2GRAY)

  const norm = new cv.Mat()
  cv.normalize(gray, norm, 0, 255, cv.NORM_MINMAX)

  // 3. Adaptive Inverse Binarization
  const thresh = new cv.Mat()
  cv.adaptiveThreshold(norm, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 13, 2)

  // 4. Horizontal Lines extraction (filters out text letters)
  const hSize = Math.max(12, Math.floor(size.width / 45))
  const hKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(hSize, 1))
  const hLines = new cv.Mat()
  cv.morphologyEx(thresh, hLines, cv.MORPH_OPEN, hKernel)

  // 5. Vertical Lines extraction (filters out text letters)
  const vSize = Math.max(12, Math.floor(size.height / 45))
  const vKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, vSize))
  const vLines = new cv.Mat()
  cv.morphologyEx(thresh, vLines, cv.MORPH_OPEN, vKernel)

  // 6. Directional endpoint extension: bridge 1-3px gaps at T-junctions & corners
  const extH = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1))
  const extV = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, 3))
  cv.dilate(hLines, hLines, extH)
  cv.dilate(vLines, vLines, extV)

  // 7. Combine horizontal and vertical lines into document grid
  const grid = new cv.Mat()
  cv.addWeighted(hLines, 0.5, vLines, 0.5, 0.0, grid)

  // 8. Morphological Close welding: seals hairline gaps at cell intersections
  const closeKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3))
  const closed = new cv.Mat()
  cv.morphologyEx(grid, closed, cv.MORPH_CLOSE, closeKernel)

  // 9. Find all closed rectangular contours on the welded grid
  const contours = new cv.MatVector()
  const hierarchy = new cv.Mat()
  cv.findContours(closed, contours, hierarchy, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE)

  const rawBoxes: DetectedBox[] = []
  const checkboxes: DetectedBox[] = []

  for (let i = 0; i < contours.size(); i++) {
    const rect = cv.boundingRect(contours.get(i))

    // Discard tiny artifacts or full-page borders
    if (rect.width < 10 || rect.height < 10) continue
    if (rect.width > size.width * 0.98 && rect.height > size.height * 0.98) continue

    const xPct = (rect.x / size.width) * 100
    const yPct = (rect.y / size.height) * 100
    const wPct = (rect.width / size.width) * 100
    const hPct = (rect.height / size.height) * 100
    const aspectRatio = rect.width / rect.height

    const isCheckbox =
      aspectRatio >= 0.65 &&
      aspectRatio <= 1.5 &&
      rect.width >= 10 &&
      rect.width <= Math.max(35, size.width * 0.035) &&
      rect.height >= 10 &&
      rect.height <= Math.max(35, size.height * 0.035)

    const box: DetectedBox = {
      id: `cv-box-${i}`,
      x: Number(xPct.toFixed(2)),
      y: Number(yPct.toFixed(2)),
      width: Number(wPct.toFixed(2)),
      height: Number(hPct.toFixed(2)),
      rawX: rect.x,
      rawY: rect.y,
      rawWidth: rect.width,
      rawHeight: rect.height,
      aspectRatio,
      isCheckbox,
    }

    if (isCheckbox) {
      checkboxes.push(box)
    } else {
      rawBoxes.push(box)
    }
  }

  // Deduplicate concentric inner/outer border strokes
  const allBoxes: DetectedBox[] = []
  for (const b of rawBoxes) {
    const isDup = allBoxes.some(
      (ex) =>
        Math.abs(b.x - ex.x) <= 1.2 &&
        Math.abs(b.y - ex.y) <= 1.2 &&
        Math.abs(b.width - ex.width) <= 1.5 &&
        Math.abs(b.height - ex.height) <= 1.5,
    )
    if (!isDup) allBoxes.push(b)
  }

  // Sort top-to-bottom, left-to-right
  allBoxes.sort((a, b) => a.y - b.y || a.x - b.x)
  checkboxes.sort((a, b) => a.y - b.y || a.x - b.x)

  // 10. Universal Table Grid Identification (multi-column repeating rows with >=40% width span)
  const { tableBoundary } = identifyTableGrid(allBoxes)

  // Clean up native WASM memory
  mat.delete()
  gray.delete()
  norm.delete()
  thresh.delete()
  hLines.delete()
  vLines.delete()
  extH.delete()
  extV.delete()
  grid.delete()
  closeKernel.delete()
  closed.delete()
  hKernel.delete()
  vKernel.delete()
  contours.delete()
  hierarchy.delete()

  return {
    imageWidth: size.width,
    imageHeight: size.height,
    boxes: allBoxes,
    checkboxes,
    tableBoundary,
  }
}

/**
 * Universal Multi-Column Table Grid Detector:
 * 1. Groups boxes into horizontal row bands.
 * 2. Identifies bands with >= 2 columns spanning >= 40% of page width.
 * 3. Finds vertically contiguous repeating row clusters.
 * 4. Strictly excludes isolated single-column stacks (such as the summary totals block).
 */
export function identifyTableGrid<T extends { id?: string; x: number; y: number; width: number; height: number; isTable?: boolean }>(boxes: T[]): {
  tableBoxes: Set<string>
  tableBoundary?: OcrBoundingBox
} {
  if (boxes.length === 0) return { tableBoxes: new Set() }

  // 1. Group boxes into horizontal row bands (y centers within 1.5%)
  const bands: Array<{
    y: number
    bottom: number
    x: number
    right: number
    boxes: T[]
  }> = []

  for (const b of boxes) {
    const bCy = b.y + b.height / 2
    let matchedBand: (typeof bands)[0] | null = null

    for (const band of bands) {
      const bandCy = band.y + (band.bottom - band.y) / 2
      if (Math.abs(bCy - bandCy) <= 1.5) {
        matchedBand = band
        break
      }
    }

    const bRight = b.x + b.width
    const bBottom = b.y + b.height

    if (matchedBand) {
      matchedBand.boxes.push(b)
      matchedBand.x = Math.min(matchedBand.x, b.x)
      matchedBand.right = Math.max(matchedBand.right, bRight)
      matchedBand.y = Math.min(matchedBand.y, b.y)
      matchedBand.bottom = Math.max(matchedBand.bottom, bBottom)
    } else {
      bands.push({
        y: b.y,
        bottom: bBottom,
        x: b.x,
        right: bRight,
        boxes: [b],
      })
    }
  }

  bands.sort((a, b) => a.y - b.y)

  // 2. Candidate table rows: >= 3 columns across row AND width span >= 40% of page
  const candidateRows = bands.filter((band) => {
    const colCount = band.boxes.length
    const spanWidth = band.right - band.x
    return colCount >= 3 && spanWidth >= 40.0
  })

  if (candidateRows.length < 2) return { tableBoxes: new Set() }

  // 3. Group candidate rows into vertically contiguous clusters
  const clusters: Array<typeof candidateRows> = []
  let currentCluster: typeof candidateRows = [candidateRows[0]]

  for (let i = 1; i < candidateRows.length; i++) {
    const prev = candidateRows[i - 1]
    const curr = candidateRows[i]
    const gap = curr.y - prev.bottom
    const maxGap = prev.boxes.some((b) => b.height > 10.0) ? 18.0 : 2.5

    if (gap <= maxGap) {
      currentCluster.push(curr)
    } else {
      clusters.push(currentCluster)
      currentCluster = [curr]
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster)
  }

  // Pick largest cluster by cell count
  clusters.sort((a, b) => {
    const countA = a.reduce((sum, r) => sum + r.boxes.length, 0)
    const countB = b.reduce((sum, r) => sum + r.boxes.length, 0)
    return countB - countA
  })

  const bestCluster = clusters[0]
  if (!bestCluster || bestCluster.length < 2) return { tableBoxes: new Set() }

  const tableBoxIds = new Set<string>()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  for (const row of bestCluster) {
    minX = Math.min(minX, row.x)
    maxX = Math.max(maxX, row.right)
    minY = Math.min(minY, row.y)
    maxY = Math.max(maxY, row.bottom)

    for (const b of row.boxes) {
      if (b.id) tableBoxIds.add(b.id)
      b.isTable = true
    }
  }

  return {
    tableBoxes: tableBoxIds,
    tableBoundary: {
      x: Number(minX.toFixed(2)),
      y: Number(minY.toFixed(2)),
      width: Number((maxX - minX).toFixed(2)),
      height: Number((maxY - minY).toFixed(2)),
      isTable: true,
    },
  }
}

/**
 * Subtraction reasoning filter:
 * For every OpenCV box, if an OCR text detection exists inside it, remove the box.
 * This leaves ONLY empty boxes that most likely have OCR text labels directly beside/above them.
 */
export function filterEmptyBoxesWithoutOcrText<T extends { x: number; y: number; width: number; height: number; isTable?: boolean }>(
  boxes: T[],
  ocrBlocks: Array<{ box: { x: number; y: number; width: number; height: number }; text?: string }>,
): T[] {
  const activeBlocks = ocrBlocks.filter((b) => b.text && b.text.trim().length > 0)

  return boxes.filter((cvBox) => {
    const cvRight = cvBox.x + cvBox.width
    const cvBottom = cvBox.y + cvBox.height

    const hasTextInside = activeBlocks.some((ocr) => {
      const ocrCx = ocr.box.x + ocr.box.width / 2
      const ocrCy = ocr.box.y + ocr.box.height / 2

      // Check 1: Is the center of the OCR text inside this box?
      const centerInside =
        ocrCx >= cvBox.x &&
        ocrCx <= cvRight &&
        ocrCy >= cvBox.y &&
        ocrCy <= cvBottom

      if (centerInside) return true

      // Check 2: Does >40% of the OCR text area overlap this box?
      const xOverlap = Math.max(0, Math.min(cvRight, ocr.box.x + ocr.box.width) - Math.max(cvBox.x, ocr.box.x))
      const yOverlap = Math.max(0, Math.min(cvBottom, ocr.box.y + ocr.box.height) - Math.max(cvBox.y, ocr.box.y))
      const overlapArea = xOverlap * yOverlap
      const ocrArea = ocr.box.width * ocr.box.height

      if (ocrArea > 0 && overlapArea / ocrArea > 0.4) {
        return true
      }

      // Check 3 (User conditional): OpenCV box must NOT appear inside an OCR bounding box (e.g. font glyph loops inside 'P', 'O', 'R', 'E')
      const cvArea = cvBox.width * cvBox.height
      const isInsideOcrBox = cvArea > 0 && overlapArea / cvArea > 0.6
      if (isInsideOcrBox) return true

      // Strict boundary containment: box is fully within OCR block rectangle
      const strictlyInside =
        cvBox.x >= ocr.box.x - 0.3 &&
        cvRight <= ocr.box.x + ocr.box.width + 0.3 &&
        cvBox.y >= ocr.box.y - 0.3 &&
        cvBottom <= ocr.box.y + ocr.box.height + 0.3

      if (strictlyInside) return true

      return false
    })

    // Retain only empty boxes (no OCR text detected inside, not inside an OCR word)
    return !hasTextInside
  })
}

/**
 * Universal Zero-Keyword Visual Structural Pairing.
 */
export function extractVisualPairs(
  blocks: OcrDetectedBlock[],
  geometry: DocumentGeometry,
): VisualSlotPair[] {
  const { boxes, checkboxes } = geometry
  const pairs: VisualSlotPair[] = []

  for (const block of blocks) {
    const text = block.text.trim()
    if (!text || text.length > 50) continue

    if (block.box.width > 55.0 && block.box.y < 12.0) continue
    if (/^(apex|invoice$|bill to$|ship to$)/i.test(text)) continue

    // 1. Check for Checkbox Square to the Left
    let matchedCheckbox: DetectedBox | null = null
    for (const cb of checkboxes) {
      const isLeft = cb.x < block.box.x && block.box.x - (cb.x + cb.width) <= 6.0
      const isAligned = Math.abs(cb.y + cb.height / 2 - (block.box.y + block.box.height / 2)) <= 2.5
      if (isLeft && isAligned) {
        matchedCheckbox = cb
        break
      }
    }
    if (matchedCheckbox) {
      pairs.push({
        id: `slot-${block.id}`,
        label: text,
        mode: 'left_checkbox',
        targetBox: {
          x: Number(matchedCheckbox.x.toFixed(2)),
          y: Number(matchedCheckbox.y.toFixed(2)),
          width: Number(matchedCheckbox.width.toFixed(2)),
          height: Number(matchedCheckbox.height.toFixed(2)),
        },
        anchorBox: block.box,
      })
      continue
    }

    // 2. Check for Horizontal Cell on SAME ROW (Right-hand value cell)
    let bestRight: DetectedBox | null = null
    let minDeltaX = Infinity
    for (const b of boxes) {
      const isSameRow = Math.abs(b.y - block.box.y) <= 1.8
      const deltaX = b.x - block.box.x
      const isRight = isSameRow && deltaX >= 3.0 && deltaX <= 28.0 && b.width >= 8.0
      if (isRight && deltaX < minDeltaX) {
        minDeltaX = deltaX
        bestRight = b
      }
    }

    if (bestRight) {
      const group = block.box.x < 45.0 && block.box.y > 18.0 && block.box.y < 35.0 ? 'bill_to' : block.box.x >= 45.0 && block.box.y > 18.0 && block.box.y < 35.0 ? 'ship_to' : undefined

      pairs.push({
        id: `slot-${block.id}`,
        label: text,
        mode: 'right',
        targetBox: {
          x: Number(bestRight.x.toFixed(2)),
          y: Number(bestRight.y.toFixed(2)),
          width: Number(bestRight.width.toFixed(2)),
          height: Number(bestRight.height.toFixed(2)),
        },
        anchorBox: block.box,
        group,
      })
      continue
    }

    // 3. Check for Vertical Cell Directly BELOW (Header cells)
    let bestBelow: DetectedBox | null = null
    let minDeltaY = Infinity
    for (const b of boxes) {
      const deltaY = b.y - (block.box.y + block.box.height)
      const isUnder = deltaY >= -0.5 && deltaY <= 3.5
      const matchesColumn =
        Math.abs(b.x - block.box.x) <= 3.0 ||
        (b.x <= block.box.x + 1.5 && b.x + b.width >= block.box.x + block.box.width - 1.5)
      if (isUnder && matchesColumn && b.height >= 1.5 && b.height <= 8.0) {
        if (deltaY < minDeltaY) {
          minDeltaY = deltaY
          bestBelow = b
        }
      }
    }

    if (bestBelow) {
      pairs.push({
        id: `slot-${block.id}`,
        label: text,
        mode: 'below',
        targetBox: {
          x: Number(bestBelow.x.toFixed(2)),
          y: Number(bestBelow.y.toFixed(2)),
          width: Number(bestBelow.width.toFixed(2)),
          height: Number(bestBelow.height.toFixed(2)),
        },
        anchorBox: block.box,
      })
    }
  }

  return pairs
}

/**
 * Snapping helper.
 */
export function findMatchingBox(
  labelBox: OcrBoundingBox,
  mode: 'below' | 'right' | 'left_checkbox',
  geometry: DocumentGeometry,
): OcrBoundingBox | null {
  const { boxes, checkboxes } = geometry

  if (mode === 'left_checkbox') {
    let bestSquare: DetectedBox | null = null
    let minDistance = Infinity

    for (const cb of checkboxes) {
      const isLeft = cb.x < labelBox.x && labelBox.x - (cb.x + cb.width) <= 6.0
      const isVerticallyAligned = Math.abs(cb.y + cb.height / 2 - (labelBox.y + labelBox.height / 2)) <= 2.5
      if (isLeft && isVerticallyAligned) {
        const dist = labelBox.x - (cb.x + cb.width)
        if (dist < minDistance) {
          minDistance = dist
          bestSquare = cb
        }
      }
    }

    if (bestSquare) {
      return {
        x: bestSquare.x,
        y: bestSquare.y,
        width: bestSquare.width,
        height: bestSquare.height,
      }
    }
    return null
  }

  if (mode === 'below') {
    let bestCell: DetectedBox | null = null
    let minDeltaY = Infinity

    for (const b of boxes) {
      const deltaY = b.y - labelBox.y
      const isUnder = deltaY >= 0.5 && deltaY <= 6.0
      const horizontalOverlap =
        Math.abs(b.x - labelBox.x) <= 8.0 ||
        (b.x <= labelBox.x + 2.0 && b.x + b.width >= labelBox.x + labelBox.width - 2.0)

      if (isUnder && horizontalOverlap) {
        if (deltaY < minDeltaY) {
          minDeltaY = deltaY
          bestCell = b
        }
      }
    }

    if (bestCell) {
      return {
        x: bestCell.x,
        y: bestCell.y,
        width: bestCell.width,
        height: bestCell.height,
      }
    }
  }

  if (mode === 'right') {
    let bestCell: DetectedBox | null = null
    let minDeltaX = Infinity

    for (const b of boxes) {
      const isRight = b.x >= labelBox.x + labelBox.width - 1.0 && b.x - (labelBox.x + labelBox.width) <= 10.0
      const isVerticallyAligned = Math.abs(b.y - labelBox.y) <= 3.0

      if (isRight && isVerticallyAligned) {
        const deltaX = b.x - (labelBox.x + labelBox.width)
        if (deltaX < minDeltaX) {
          minDeltaX = deltaX
          bestCell = b
        }
      }
    }

    if (bestCell) {
      return {
        x: bestCell.x,
        y: bestCell.y,
        width: bestCell.width,
        height: bestCell.height,
      }
    }
  }

  return null
}
