import { app } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { TemplateOcrResult } from '../shared/invoice'

const execFileAsync = promisify(execFile)

function getScriptsPath(): string {
  const devPath = join(app.getAppPath(), 'scripts')
  if (existsSync(devPath)) return devPath
  const resPath = join(process.resourcesPath, 'scripts')
  if (existsSync(resPath)) return resPath
  return devPath
}

export async function runOcrOnTemplate(
  templateId: string,
  mimeType: string,
  buffer: Buffer,
): Promise<TemplateOcrResult> {
  const tempDir = join(app.getPath('temp'), 'point-one-ocr')
  mkdirSync(tempDir, { recursive: true })

  const ext = mimeType === 'application/pdf' ? '.pdf' : mimeType === 'image/jpeg' ? '.jpg' : '.png'
  const tempFile = join(tempDir, `ocr-${randomUUID()}${ext}`)
  writeFileSync(tempFile, buffer)

  try {
    const scriptsDir = getScriptsPath()
    let stdout = ''

    if (process.platform === 'win32') {
      const psScript = join(scriptsDir, 'win-ocr.ps1')
      const result = await execFileAsync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-ImagePath', tempFile],
        { maxBuffer: 10 * 1024 * 1024, timeout: 35000 },
      )
      stdout = result.stdout
    } else if (process.platform === 'darwin') {
      const swiftScript = join(scriptsDir, 'mac-ocr.swift')
      const result = await execFileAsync(
        '/usr/bin/swift',
        [swiftScript, tempFile],
        { maxBuffer: 10 * 1024 * 1024, timeout: 35000 },
      )
      stdout = result.stdout
    } else {
      throw new Error(`Unsupported platform for native OCR: ${process.platform}`)
    }

    const trimmed = stdout.trim()
    if (!trimmed) {
      return {
        templateId,
        imageWidth: 1000,
        imageHeight: 1414,
        blocks: [],
        scannedAt: new Date().toISOString(),
      }
    }

    const parsed = JSON.parse(trimmed) as {
      imageWidth: number
      imageHeight: number
      previewDataUrl?: string
      blocks: Array<{
        id: string
        text: string
        confidence: number
        box: { x: number; y: number; width: number; height: number }
      }>
    }

    return {
      templateId,
      imageWidth: parsed.imageWidth || 1000,
      imageHeight: parsed.imageHeight || 1414,
      previewDataUrl: parsed.previewDataUrl,
      blocks: parsed.blocks || [],
      scannedAt: new Date().toISOString(),
    }
  } finally {
    try {
      if (existsSync(tempFile)) unlinkSync(tempFile)
    } catch {
      // Ignore temp file cleanup error
    }
  }
}
