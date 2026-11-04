import { app } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function getScriptsPath(): string {
  const devPath = join(app.getAppPath(), 'scripts')
  if (existsSync(devPath)) return devPath
  const resPath = join(process.resourcesPath, 'scripts')
  if (existsSync(resPath)) return resPath
  return devPath
}

export interface ConvertedPdfResult {
  jpegBuffer: Buffer
  width: number
  height: number
  dataUrl: string
}

/**
 * Automatically converts the first page of a PDF document into a high-quality JPEG image.
 * This ensures the template is fully rasterized for interactive builder drawing tools,
 * OpenCV contour box detection, and crystal-clear document printing.
 */
export async function convertPdfToJpeg(pdfBuffer: Buffer): Promise<ConvertedPdfResult> {
  const tempDir = join(app.getPath('temp'), 'point-one-pdf-convert')
  mkdirSync(tempDir, { recursive: true })

  const id = randomUUID()
  const tempPdfPath = join(tempDir, `input-${id}.pdf`)
  const tempJpgPath = join(tempDir, `output-${id}.jpg`)

  writeFileSync(tempPdfPath, pdfBuffer)

  try {
    const scriptsDir = getScriptsPath()
    let stdout = ''

    if (process.platform === 'win32') {
      const psScript = join(scriptsDir, 'win-pdf-to-image.ps1')
      const result = await execFileAsync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-PdfPath', tempPdfPath, '-OutputPath', tempJpgPath, '-Quality', '95'],
        { maxBuffer: 10 * 1024 * 1024, timeout: 35000 },
      )
      stdout = result.stdout
    } else if (process.platform === 'darwin') {
      const swiftScript = join(scriptsDir, 'mac-pdf-to-image.swift')
      const result = await execFileAsync(
        '/usr/bin/swift',
        [swiftScript, tempPdfPath, tempJpgPath],
        { maxBuffer: 10 * 1024 * 1024, timeout: 35000 },
      )
      stdout = result.stdout
    } else {
      throw new Error(`Unsupported platform for PDF conversion: ${process.platform}`)
    }

    if (!existsSync(tempJpgPath)) {
      throw new Error(`PDF conversion did not generate expected image file. Output: ${stdout}`)
    }

    const jpegBuffer = await readFile(tempJpgPath)
    let width = 1000
    let height = 1414

    try {
      const parsed = JSON.parse(stdout.trim()) as { width?: number; height?: number }
      if (parsed.width) width = parsed.width
      if (parsed.height) height = parsed.height
    } catch {
      // Use defaults if stdout parsing fails
    }

    const dataUrl = `data:image/jpeg;base64,${jpegBuffer.toString('base64')}`

    return {
      jpegBuffer,
      width,
      height,
      dataUrl,
    }
  } finally {
    try {
      if (existsSync(tempPdfPath)) unlinkSync(tempPdfPath)
    } catch {
      // Ignore cleanup error
    }
    try {
      if (existsSync(tempJpgPath)) unlinkSync(tempJpgPath)
    } catch {
      // Ignore cleanup error
    }
  }
}
