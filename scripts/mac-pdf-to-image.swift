import Foundation
import AppKit
import PDFKit

guard CommandLine.arguments.count > 2 else {
    fputs("Usage: mac-pdf-to-image <input_pdf_path> <output_jpg_path>\n", stderr)
    exit(1)
}

let inputPath = CommandLine.arguments[1]
let outputPath = CommandLine.arguments[2]
let fileURL = URL(fileURLWithPath: inputPath)

guard let pdfDoc = PDFDocument(url: fileURL), let page = pdfDoc.page(at: 0) else {
    fputs("Could not load PDF document or page 0\n", stderr)
    exit(1)
}

let pageRect = page.bounds(for: .mediaBox)
// Render at ~200 DPI rather than the default 72 DPI so template text stays
// sharp in print while keeping a sensible upper size limit.
let renderScale = 200.0 / 72.0
let desiredWidth = max(1.0, pageRect.width * renderScale)
let desiredHeight = max(1.0, pageRect.height * renderScale)
let limitScale = min(1.0, min(2400.0 / desiredWidth, 3400.0 / desiredHeight))
let targetSize = NSSize(
    width: max(1.0, (desiredWidth * limitScale).rounded()),
    height: max(1.0, (desiredHeight * limitScale).rounded())
)
let renderer = NSImage(size: targetSize, flipped: false) { _ in
    guard let context = NSGraphicsContext.current?.cgContext else { return false }
    context.scaleBy(x: targetSize.width / pageRect.width, y: targetSize.height / pageRect.height)
    context.setFillColor(NSColor.white.cgColor)
    context.fill(NSRect(x: 0, y: 0, width: pageRect.width, height: pageRect.height))
    page.draw(with: .mediaBox, to: context)
    return true
}

guard let tiff = renderer.tiffRepresentation,
      let rep = NSBitmapImageRep(data: tiff),
      let jpegData = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.95]) else {
    fputs("Failed to convert rendered page to JPEG\n", stderr)
    exit(1)
}

do {
    try jpegData.write(to: URL(fileURLWithPath: outputPath))
    let outputJson = """
    {"success":true,"width":\(Int(targetSize.width)),"height":\(Int(targetSize.height)),"sizeBytes":\(jpegData.count)}
    """
    print(outputJson)
    exit(0)
} catch {
    fputs("Failed to write JPEG file: \(error.localizedDescription)\n", stderr)
    exit(1)
}
