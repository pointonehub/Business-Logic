import { app, BrowserWindow, dialog, ipcMain, nativeImage, type IpcMainInvokeEvent, type NativeImage, powerMonitor, safeStorage, shell } from 'electron'
import { createServer, type Server } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, rmdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, extname, join, parse, relative, resolve, sep } from 'node:path'
import { createDocumentStore } from './document-store'
import { loadOrCreateDatabaseKey } from './database-key'
import { decryptBackupFile, encryptBackupFile, validateBackupPassphrase } from './backup-crypto'
import { verifyOsCredentialAssertion, verifyOsEnrollment, type OsCredentialAssertion, type OsEnrollmentData } from './os-auth'
import { runOcrOnTemplate } from './ocr-engine'
import { checkOllamaStatus, runLlamaLayoutAnalysis } from './local-ai-brain'
import { detectDocumentGeometry, filterEmptyBoxesWithoutOcrText, identifyTableGrid } from './opencv-detector'
import type { TemplateKind } from '../shared/invoice'

const documents = createDocumentStore(() => app.getPath('userData'))
let mainWindow: BrowserWindow | undefined
let rendererServer: Server | undefined
let trustedRendererOrigin: string | null = null
let osLockEnabled = false
let osLockUnlocked = true
let pendingOsChallenge: { value: string; origin: string; expiresAt: number } | null = null
let pendingEnrollment: { credentialId: string; publicKey: string; algorithm: number; challenge: string; origin: string; expiresAt: number } | null = null

function requireUnlocked(): void {
  if (osLockEnabled && !osLockUnlocked) throw new Error('Unlock Point One with your device sign-in before continuing.')
}

function isTrustedRendererUrl(url: string): boolean {
  if (!trustedRendererOrigin) return false
  try {
    return new URL(url).origin === trustedRendererOrigin
  } catch {
    return false
  }
}

function assertTrustedIpcSender(event: IpcMainInvokeEvent): void {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== event.sender.mainFrame ||
    !isTrustedRendererUrl(event.senderFrame.url)
  ) {
    throw new Error('This request did not come from the Point One application window.')
  }
}

function handleIpc(channel: string, handler: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIpcSender(event)
    return handler(event, ...args)
  })
}

function handleProtected(channel: string, handler: (...args: any[]) => unknown): void {
  handleIpc(channel, (event, ...args) => {
    requireUnlocked()
    return handler(event, ...args)
  })
}

function currentRendererOrigin(): string {
  if (!mainWindow) throw new Error('The application window is unavailable.')
  return new URL(mainWindow.webContents.getURL()).origin
}

function makeOsChallenge(): { challenge: string; origin: string; expiresAt: number } {
  const challenge = randomBytes(32).toString('base64url')
  const origin = currentRendererOrigin()
  const expiresAt = Date.now() + 60_000
  pendingOsChallenge = { value: challenge, origin, expiresAt }
  return { challenge, origin, expiresAt }
}

function removeEmptyDirectories(directory: string): void {
  if (!existsSync(directory)) return
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirectories(join(directory, entry.name))
  }
  if (readdirSync(directory).length === 0) rmdirSync(directory)
}

function migrateLegacyPdfFolders(): void {
  const root = join(app.getPath('documents'), 'Business Logic')
  mkdirSync(join(root, 'Invoice', 'Standard'), { recursive: true })
  mkdirSync(join(root, 'Invoice', 'Templated'), { recursive: true })
  mkdirSync(join(root, 'Proforma Invoice', 'Standard'), { recursive: true })
  mkdirSync(join(root, 'Proforma Invoice', 'Templated'), { recursive: true })
  const savedDocuments = documents.list()
  const documentIdsByOldPath = new Map(
    savedDocuments.filter((document) => document.pdfPath).map((document) => [resolve(document.pdfPath!).toLowerCase(), document.id]),
  )
  const documentsByNumber = new Map(
    savedDocuments.map((doc) => [`${doc.kind}:${(doc.details.invoiceNumber || '').toLowerCase()}`, doc])
  )
  const migrations = [
    { kind: 'commercial', source: join(root, 'Invoice', 'Invoice'), destination: join(root, 'Invoice', 'Standard') },
    { kind: 'proforma', source: join(root, 'Invoice', 'Proforma Invoice'), destination: join(root, 'Proforma Invoice', 'Standard') },
  ]

  for (const migration of migrations) {
    if (!existsSync(migration.source)) continue
    mkdirSync(migration.destination, { recursive: true })
    const pdfFiles: string[] = []
    const collectPdfs = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name)
        if (entry.isDirectory()) collectPdfs(path)
        else if (entry.isFile() && extname(entry.name).toLowerCase() === '.pdf') pdfFiles.push(path)
      }
    }
    collectPdfs(migration.source)

    for (const oldPath of pdfFiles) {
      const name = parse(oldPath).name
      let newPath = join(migration.destination, `${name}.pdf`)
      let copyIndex = 2
      while (existsSync(newPath)) {
        newPath = join(migration.destination, `${name} (${copyIndex++}).pdf`)
      }
      renameSync(oldPath, newPath)
      const doc = documentsByNumber.get(`${migration.kind}:${name.toLowerCase()}`)
      const documentId = documentIdsByOldPath.get(resolve(oldPath).toLowerCase()) || doc?.id
      if (documentId) documents.setPdfPath(documentId, newPath)
    }

    removeEmptyDirectories(migration.source)
  }

  // Migrate any PDFs directly in root/Invoice or root/Proforma Invoice to Standard or Templated
  for (const kind of ['commercial', 'proforma'] as const) {
    const parentFolder = join(root, kind === 'proforma' ? 'Proforma Invoice' : 'Invoice')
    if (!existsSync(parentFolder)) continue
    for (const entry of readdirSync(parentFolder, { withFileTypes: true })) {
      if (entry.isFile() && extname(entry.name).toLowerCase() === '.pdf') {
        const oldPath = join(parentFolder, entry.name)
        const name = parse(entry.name).name
        const doc = documentsByNumber.get(`${kind}:${name.toLowerCase()}`)
        const subfolder = doc?.templateId ? 'Templated' : 'Standard'
        const targetDir = join(parentFolder, subfolder)
        mkdirSync(targetDir, { recursive: true })
        let newPath = join(targetDir, entry.name)
        let copyIndex = 2
        while (existsSync(newPath) && resolve(newPath).toLowerCase() !== resolve(oldPath).toLowerCase()) {
          newPath = join(targetDir, `${name} (${copyIndex++}).pdf`)
        }
        if (resolve(newPath).toLowerCase() !== resolve(oldPath).toLowerCase()) {
          renameSync(oldPath, newPath)
        }
        if (doc) {
          documents.setPdfPath(doc.id, newPath)
        }
      }
    }
  }
}

function getAppIcon(): NativeImage {
  const possiblePaths = [
    join(__dirname, '../../resources/icon.ico'),
    join(__dirname, '../../resources/icon.png'),
    join(app.getAppPath(), 'resources/icon.ico'),
    join(app.getAppPath(), 'resources/icon.png'),
    join(process.resourcesPath, 'icon.ico'),
    join(process.resourcesPath, 'icon.png'),
  ]
  for (const p of possiblePaths) {
    if (existsSync(p)) {
      const img = nativeImage.createFromPath(p)
      if (!img.isEmpty()) return img
    }
  }
  return nativeImage.createEmpty()
}

function createWindow(url: string): void {
  trustedRendererOrigin = new URL(url).origin
  const icon = getAppIcon()
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 720,
    title: 'Point One Business Logic',
    backgroundColor: '#EEEFEF',
    icon: icon.isEmpty() ? undefined : icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  if (!icon.isEmpty()) {
    window.setIcon(icon)
  }
  mainWindow = window
  window.maximize()
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isTrustedRendererUrl(targetUrl)) event.preventDefault()
  })
  window.webContents.on('will-redirect', (event, targetUrl) => {
    if (!isTrustedRendererUrl(targetUrl)) event.preventDefault()
  })

  // Keep PDF export behind the document lifecycle controls in the app UI.
  // This prevents Ctrl/Cmd+P from bypassing the issue-before-export rule.
  window.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && input.key.toLowerCase() === 'p') {
      event.preventDefault()
    }
  })

  void window.loadURL(url)
}

async function startLocalRendererServer(): Promise<string> {
  const root = resolve(join(__dirname, '../renderer'))
  const contentTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }
  rendererServer = createServer(async (request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return }
      const path = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
      const relativePath = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
      const filePath = resolve(root, relativePath)
      const childPath = relative(root, filePath)
      if (!childPath || childPath.startsWith(`..${sep}`) || childPath === '..' || childPath.includes(`..${sep}`)) { response.writeHead(404).end(); return }
      const body = await readFile(filePath)
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': body.length,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'",
        'Cache-Control': filePath.endsWith('.html') ? 'no-store' : 'public, max-age=31536000, immutable',
      })
      response.end(request.method === 'HEAD' ? undefined : body)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>((resolveListen, reject) => {
    rendererServer!.once('error', reject)
    rendererServer!.listen(0, 'localhost', resolveListen)
  })
  const address = rendererServer.address()
  if (!address || typeof address === 'string') throw new Error('Could not start the local application server.')
  return `http://localhost:${address.port}/`
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.pointone.businesslogic')
    }
    try {
      const databaseKey = loadOrCreateDatabaseKey(safeStorage, app.getPath('userData'))
      documents.configureEncryptionKey(databaseKey)
      documents.initialize()
    } catch (error) {
      dialog.showErrorBox('Business Logic could not protect its database', error instanceof Error ? error.message : 'Secure database initialization failed.')
      app.quit()
      return
    }
  try {
    migrateLegacyPdfFolders()
  } catch (error) {
    console.error('Could not flatten legacy Business Logic PDF folders:', error)
  }
  handleProtected('settings:get-appearance', () => documents.getAppearanceSettings())
  handleProtected('settings:save-appearance', (_event, settings: unknown) => documents.saveAppearanceSettings(settings))
  handleProtected('settings:get-business', () => documents.getBusinessSettings())
  handleProtected('settings:save-business', (_event, settings: unknown) => documents.saveBusinessSettings(settings))
  handleProtected('settings:get-document-defaults', () => documents.getDocumentDefaults())
  handleProtected('settings:save-document-defaults', (_event, settings: unknown) => documents.saveDocumentDefaults(settings))
  handleIpc('security:get-state', () => ({ osLockEnabled, unlocked: !osLockEnabled || osLockUnlocked }))
  handleIpc('security:begin-enrollment', () => {
    requireUnlocked()
    const challenge = makeOsChallenge()
    pendingEnrollment = { credentialId: '', publicKey: '', algorithm: 0, challenge: challenge.challenge, origin: challenge.origin, expiresAt: challenge.expiresAt }
    return { challenge: challenge.challenge }
  })
  handleIpc('security:begin-enrollment-proof', (_event, candidate: { credentialId: string; publicKey: string; algorithm: number }) => {
    requireUnlocked()
    if (!candidate || typeof candidate.credentialId !== 'string' || typeof candidate.publicKey !== 'string' || ![-7, -257].includes(candidate.algorithm)) throw new Error('Could not prepare the device sign-in.')
    const challenge = makeOsChallenge()
    pendingEnrollment = { ...candidate, challenge: challenge.challenge, origin: challenge.origin, expiresAt: challenge.expiresAt }
    return { challenge: challenge.challenge }
  })
  handleIpc('security:complete-enrollment', (_event, input: OsEnrollmentData | OsCredentialAssertion) => {
    requireUnlocked()
    const pending = pendingEnrollment
    pendingEnrollment = null
    if (!pending || pending.expiresAt < Date.now()) throw new Error('Device sign-in setup expired. Please start again.')
    if ('clientDataJSON' in input && typeof (input as OsEnrollmentData).publicKey === 'string') {
      const enrollment = input as OsEnrollmentData
      const result = verifyOsEnrollment(enrollment, pending.challenge, pending.origin)
      documents.saveOsLockCredential({
        credentialId: enrollment.credentialId,
        publicKey: enrollment.publicKey,
        algorithm: enrollment.algorithm,
        signatureCount: result.signatureCount,
      })
    } else {
      const assertion = input as OsCredentialAssertion
      const result = verifyOsCredentialAssertion(assertion, pending.credentialId, pending.publicKey, pending.algorithm, pending.challenge, pending.origin)
      documents.saveOsLockCredential({ ...pending, signatureCount: result.signatureCount })
    }
    osLockEnabled = true
    osLockUnlocked = true
    return { osLockEnabled }
  })
  handleIpc('security:begin-unlock', () => {
    if (!osLockEnabled) return null
    const credential = documents.getOsLockCredential()
    if (!credential) throw new Error('Device sign-in is not configured. Contact the person who set up this app.')
    const challenge = makeOsChallenge()
    return { challenge: challenge.challenge, credentialId: credential.credentialId }
  })
  handleIpc('security:complete-unlock', (_event, assertion: OsCredentialAssertion) => {
    if (!osLockEnabled) { osLockUnlocked = true; return true }
    const pending = pendingOsChallenge
    pendingOsChallenge = null
    if (!pending || pending.expiresAt < Date.now()) throw new Error('Sign-in expired. Please try again.')
    const credential = documents.getOsLockCredential()
    if (!credential) throw new Error('Device sign-in is not configured. Contact the person who set up this app.')
    const result = verifyOsCredentialAssertion(assertion, credential.credentialId, credential.publicKey, credential.algorithm, pending.value, pending.origin)
    documents.updateOsLockSignatureCount(result.signatureCount)
    osLockUnlocked = true
    return true
  })
  handleIpc('security:lock', () => { requireUnlocked(); if (osLockEnabled) osLockUnlocked = false; return true })
  handleIpc('security:disable', () => { requireUnlocked(); documents.disableOsLock(); osLockEnabled = false; osLockUnlocked = true; pendingOsChallenge = null; pendingEnrollment = null; return { osLockEnabled } })
  handleProtected('data:create-backup', async (event, passphrase: unknown) => {
    validateBackupPassphrase(passphrase)
    const folder = join(app.getPath('documents'), 'Business Logic', 'Backups')
    mkdirSync(folder, { recursive: true })
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error('The application window is unavailable.')
    const result = await dialog.showSaveDialog(win, {
      title: 'Save encrypted database backup',
      defaultPath: join(folder, `Point-One-Backup-${new Date().toISOString().replace(/[:.]/g, '-')}.pobak`),
      filters: [{ name: 'Encrypted Point One backups', extensions: ['pobak'] }],
    })
    if (result.canceled || !result.filePath) return null
    if (extname(result.filePath).toLowerCase() !== '.pobak') throw new Error('Encrypted backups must use the .pobak file extension.')
    const temporaryDatabase = join(app.getPath('temp'), `point-one-backup-${randomUUID()}.sqlite3`)
    try {
      await documents.backupTo(temporaryDatabase)
      await encryptBackupFile(temporaryDatabase, result.filePath, passphrase)
      return result.filePath
    } finally {
      rmSync(temporaryDatabase, { force: true })
      rmSync(`${temporaryDatabase}-wal`, { force: true })
      rmSync(`${temporaryDatabase}-shm`, { force: true })
    }
  })
  handleProtected('data:select-backup', async event => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error('The application window is unavailable.')
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a Point One backup',
      properties: ['openFile'],
      filters: [{ name: 'Point One backups', extensions: ['pobak', 'db', 'sqlite3'] }],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const path = result.filePaths[0]
    const extension = extname(path).toLowerCase()
    if (extension !== '.pobak' && extension !== '.db' && extension !== '.sqlite3') throw new Error('Choose a .pobak encrypted backup or a previous .db backup.')
    return { path, fileName: parse(path).base, encrypted: extension === '.pobak' }
  })
  handleProtected('data:restore-backup', async (_event, source: unknown, passphrase: unknown) => {
    if (typeof source !== 'string' || !source.trim()) throw new Error('Choose a backup file.')
    const extension = extname(source).toLowerCase()
    if (extension !== '.pobak' && extension !== '.db' && extension !== '.sqlite3') throw new Error('Choose a supported backup file.')
    if (!existsSync(source)) throw new Error('The selected backup file could not be found.')
    let restorePath = source
    let temporaryDatabase: string | null = null
    try {
      if (extension === '.pobak') {
        validateBackupPassphrase(passphrase)
        temporaryDatabase = join(app.getPath('temp'), `point-one-restore-${randomUUID()}.sqlite3`)
        await decryptBackupFile(source, temporaryDatabase, passphrase)
        restorePath = temporaryDatabase
      }
      documents.restoreFrom(restorePath)
      documents.disableOsLock()
      osLockEnabled = false
      osLockUnlocked = true
      return true
    } finally {
      if (temporaryDatabase) {
        rmSync(temporaryDatabase, { force: true })
        rmSync(`${temporaryDatabase}-wal`, { force: true })
        rmSync(`${temporaryDatabase}-shm`, { force: true })
      }
    }
  })
  handleProtected('data:reset', (_event, deleteExportedPdfs: unknown) => {
    if (typeof deleteExportedPdfs !== 'boolean') throw new Error('Choose whether to delete exported PDF files.')
    const pdfPaths = deleteExportedPdfs
      ? documents.list().map(document => document.pdfPath).filter((path): path is string => Boolean(path))
      : []
    const businessFolder = resolve(app.getPath('documents'), 'Business Logic')
    const allowedFolders = new Set([
      resolve(businessFolder, 'Invoice').toLowerCase(),
      resolve(businessFolder, 'Proforma Invoice').toLowerCase(),
      resolve(businessFolder, 'Invoice', 'Standard').toLowerCase(),
      resolve(businessFolder, 'Invoice', 'Templated').toLowerCase(),
      resolve(businessFolder, 'Proforma Invoice', 'Standard').toLowerCase(),
      resolve(businessFolder, 'Proforma Invoice', 'Templated').toLowerCase(),
    ])
    for (const path of pdfPaths) {
      const absolutePath = resolve(path)
      if (!allowedFolders.has(dirname(absolutePath).toLowerCase()) || extname(absolutePath).toLowerCase() !== '.pdf') {
        throw new Error('A saved PDF is outside the application export folders. No reset was performed.')
      }
    }
    documents.reset()
    pendingOsChallenge = null
    pendingEnrollment = null
    let failedPdfCount = 0
    if (deleteExportedPdfs) {
      for (const path of pdfPaths) {
        try { rmSync(path, { force: true }) } catch { failedPdfCount += 1 }
      }
    }
    return { deletedPdfCount: pdfPaths.length - failedPdfCount, failedPdfCount }
  })
  handleProtected('invoice:list', () => documents.list())
  handleProtected('invoice:save', (_event, input: unknown) => documents.save(input))
  handleProtected('invoice:issue', (_event, input: unknown) => documents.issue(input))
  handleProtected('invoice:delete-draft', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid draft id.')
    return documents.deleteDraft(id)
  })
  handleProtected('invoice:void', (_event, id: unknown, reason: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid invoice id.')
    return documents.voidInvoice(id, reason)
  })
  handleProtected('invoice:export-pdf', async (event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid document id.')
    const document = documents.get(id)
    if (document.status === 'draft') throw new Error('Issue the document before exporting a PDF.')
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) throw new Error('The application window is unavailable.')
    const typeFolder = document.kind === 'proforma' ? 'Proforma Invoice' : 'Invoice'
    const modeFolder = document.templateId ? 'Templated' : 'Standard'
    const documentFolder = join(app.getPath('documents'), 'Business Logic', typeFolder, modeFolder)
    const safeName = (document.details.invoiceNumber || document.id).replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/[. ]+$/g, '')
    mkdirSync(documentFolder, { recursive: true })
    const filePath = join(documentFolder, `${safeName}.pdf`)
    const pdf = await window.webContents.printToPDF({
      pageSize: 'A4',
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    })
    await writeFile(filePath, pdf)
    return documents.setPdfPath(id, filePath)
  })
  handleProtected('invoice:reveal-pdf', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid document id.')
    const document = documents.get(id)
    if (!document.pdfPath || !existsSync(document.pdfPath)) {
      throw new Error('This document has no exported PDF at the saved location.')
    }
    shell.showItemInFolder(document.pdfPath)
    return true
  })
  handleProtected('template:list', () => documents.listTemplates())
  handleProtected('template:get-content', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid template id.')
    return documents.getTemplateContent(id)
  })
  handleProtected('template:get-version-content', (_event, versionId: unknown) => {
    if (typeof versionId !== 'string') throw new Error('Invalid template version id.')
    return documents.getTemplateVersionContent(versionId)
  })
  handleProtected('template:save', async (_event, input: unknown) => {
    if (!input || typeof input !== 'object') throw new Error('Invalid template input.')
    const raw = input as { id?: string; kind: TemplateKind; name: string; fileName: string; mimeType: string; dataUrl: string }
    const match = raw.dataUrl?.match(/^data:([^;]+);base64,(.+)$/)
    if (!match) throw new Error('Invalid template content.')
    const mimeType = match[1]
    const buffer = Buffer.from(match[2], 'base64')
    const saved = documents.saveTemplate({
      id: raw.id,
      kind: raw.kind,
      name: raw.name,
      fileName: raw.fileName,
      mimeType,
      buffer,
    })

    // Run ONLY OCR and OpenCV (all other tools suspended per user instruction)
    setTimeout(async () => {
      try {
        const ocrResult = await runOcrOnTemplate(saved.id, mimeType, buffer)
        try {
          const geometry = await detectDocumentGeometry(buffer)
          const allBoxes = [
            ...geometry.boxes.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
            ...geometry.checkboxes.map((cb) => ({ x: cb.x, y: cb.y, width: cb.width, height: cb.height })),
          ]
          // 1. Subtraction reasoning: remove OpenCV boxes that contain OCR text detect, leaving only empty input slots
          const emptyBoxes = filterEmptyBoxesWithoutOcrText(allBoxes, ocrResult.blocks)

          // 2. Identify Table Grid strictly on the surviving empty boxes requiring >= 3 contiguous columns
          const { tableBoundary } = identifyTableGrid(emptyBoxes)

          ocrResult.openCvBoxes = emptyBoxes
          ocrResult.tableBoundary = tableBoundary
        } catch (e) {
          console.warn('OpenCV box detection on upload failed:', e)
        }
        documents.saveTemplateOcr(saved.id, ocrResult)
      } catch (err) {
        console.warn('Background scan error:', err)
      }
    }, 20)

    return saved
  })
  handleProtected('template:run-ocr', async (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid template id.')
    const raw = documents.getTemplateRaw(id)
    if (!raw) throw new Error('Template not found.')

    // 1. Run Windows Native OCR
    const result = await runOcrOnTemplate(id, raw.mimeType, raw.buffer)

    // 2. Run OpenCV Box Detection
    try {
      const geometry = await detectDocumentGeometry(raw.buffer)
      const allBoxes = [
        ...geometry.boxes.map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
        ...geometry.checkboxes.map((cb) => ({ x: cb.x, y: cb.y, width: cb.width, height: cb.height })),
      ]
      // 1. Subtraction reasoning: remove OpenCV boxes that contain OCR text detect, leaving only empty input slots
      const emptyBoxes = filterEmptyBoxesWithoutOcrText(allBoxes, result.blocks)

      // 2. Identify Table Grid strictly on the surviving empty boxes requiring >= 3 contiguous columns
      const { tableBoundary } = identifyTableGrid(emptyBoxes)

      result.openCvBoxes = emptyBoxes
      result.tableBoundary = tableBoundary
    } catch (e) {
      console.warn('OpenCV box detection on re-scan failed:', e)
    }

    // Save and return OCR + OpenCV result (other tools suspended)
    documents.saveTemplateOcr(id, result)
    return result
  })
  handleProtected('template:save-layout', (_event, id: unknown, layoutPlan: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid template id.')
    if (!layoutPlan || typeof layoutPlan !== 'object') throw new Error('Invalid layout plan.')
    documents.saveTemplateLayout(id, layoutPlan as any)
    return true
  })
  handleProtected('template:export-detection-image', async (_event, defaultName: unknown, dataUrl: unknown) => {
    if (typeof dataUrl !== 'string') throw new Error('Invalid image data.')
    const baseName = typeof defaultName === 'string' && defaultName ? defaultName : 'template-detection.png'

    const win = BrowserWindow.getFocusedWindow() || mainWindow
    const { canceled, filePath } = await dialog.showSaveDialog(win!, {
      title: 'Export Template with Detection Boxes',
      defaultPath: join(app.getPath('downloads'), baseName),
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    })

    if (canceled || !filePath) return null

    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
    const buffer = Buffer.from(match ? match[2] : dataUrl, 'base64')
    await writeFile(filePath, buffer)

    try {
      shell.showItemInFolder(filePath)
    } catch {
      // Ignore shell reveal error
    }
    return filePath
  })
  handleProtected('ai:check-status', async () => {
    return checkOllamaStatus()
  })
  handleProtected('ai:run-mapping', async (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid template id.')
    const content = documents.getTemplateContent(id)
    if (!content) throw new Error('Template not found.')
    const raw = documents.getTemplateRaw(id)
    if (!raw) throw new Error('Template data not found.')

    // 1. Run OCR if not yet scanned
    let ocrData = content.ocrData
    if (!ocrData || !ocrData.blocks || ocrData.blocks.length === 0) {
      ocrData = await runOcrOnTemplate(id, raw.mimeType, raw.buffer)
      documents.saveTemplateOcr(id, ocrData)
    }

    // 2. Run OpenCV box and contour detection
    let geometry = null
    try {
      geometry = await detectDocumentGeometry(raw.buffer)
    } catch (err) {
      console.warn('OpenCV box detection skipped/failed:', err)
    }

    // 3. Fuse OCR text + OpenCV box geometry with AI Brain
    const plan = await runLlamaLayoutAnalysis(ocrData, geometry)
    documents.saveTemplateLayout(id, plan)
    return plan
  })
  handleProtected('template:delete', (_event, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Invalid template id.')
    documents.deleteTemplate(id)
    return true
  })
  handleProtected('template:select-file', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error('The application window is unavailable.')
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a template file (PDF or Image)',
      properties: ['openFile'],
      filters: [
        { name: 'Supported Templates (*.pdf, *.png, *.jpg, *.jpeg)', extensions: ['pdf', 'png', 'jpg', 'jpeg'] },
        { name: 'PDF Documents (*.pdf)', extensions: ['pdf'] },
        { name: 'Images (*.png, *.jpg, *.jpeg)', extensions: ['png', 'jpg', 'jpeg'] },
      ],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = result.filePaths[0]
    const fileName = parse(filePath).base
    const ext = extname(filePath).toLowerCase()
    const mimeType = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg'
    const buffer = await readFile(filePath)
    if (buffer.length > 26214400) throw new Error('Template file must be 25 MB or less.')
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`
    return { fileName, mimeType, dataUrl, sizeBytes: buffer.length }
  })
  osLockEnabled = documents.getOsLockSettings().osLockEnabled
  osLockUnlocked = !osLockEnabled
  const lockForDeviceSession = () => {
    if (!osLockEnabled) return
    osLockUnlocked = false
    mainWindow?.webContents.send('security:locked')
  }
  powerMonitor.on('lock-screen', lockForDeviceSession)
  powerMonitor.on('suspend', lockForDeviceSession)
  const rendererUrl = process.env.ELECTRON_RENDERER_URL || await startLocalRendererServer()
  createWindow(rendererUrl)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(rendererUrl)
  })
})
}

app.on('before-quit', () => { rendererServer?.close(); documents.close() })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
