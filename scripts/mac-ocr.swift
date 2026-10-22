import Foundation
import Vision
import AppKit
import PDFKit

guard CommandLine.arguments.count > 1 else {
    fputs("Usage: mac-ocr <image_or_pdf_path>\n", stderr)
    exit(1)
}

let filePath = CommandLine.arguments[1]
let fileURL = URL(fileURLWithPath: filePath)
let ext = fileURL.pathExtension.lowercased()

var cgImage: CGImage? = nil
var previewDataUrl: String? = nil

if ext == "pdf" {
    if let pdfDoc = PDFDocument(url: fileURL), let page = pdfDoc.page(at: 0) {
        let pageRect = page.bounds(for: .mediaBox)
        let renderer = NSImage(size: pageRect.size, flipped: false) { rect in
            guard let context = NSGraphicsContext.current?.cgContext else { return false }
            context.setFillColor(NSColor.white.cgColor)
            context.fill(rect)
            page.draw(with: .mediaBox, to: context)
            return true
        }
        cgImage = renderer.cgImage(forProposedRect: nil, context: nil, hints: nil)
        if let tiff = renderer.tiffRepresentation,
           let rep = NSBitmapImageRep(data: tiff),
           let pngData = rep.representation(using: .png, properties: [:]) {
            previewDataUrl = "data:image/png;base64," + pngData.base64EncodedString()
        }
    }
} else if let image = NSImage(contentsOf: fileURL) {
    cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
}

guard let targetCGImage = cgImage else {
    fputs("Could not load image or PDF at path: \(filePath)\n", stderr)
    exit(1)
}

let imgW = Double(targetCGImage.width)
let imgH = Double(targetCGImage.height)

let request = VNRecognizeTextRequest { (request, error) in
    if let error = error {
        fputs("Vision OCR error: \(error.localizedDescription)\n", stderr)
        exit(1)
    }

    guard let observations = request.results as? [VNRecognizedTextObservation] else {
        var emptyOutput: [String: Any] = ["imageWidth": imgW, "imageHeight": imgH, "blocks": []]
        if let p = previewDataUrl { emptyOutput["previewDataUrl"] = p }
        if let d = try? JSONSerialization.data(withJSONObject: emptyOutput), let s = String(data: d, encoding: .utf8) {
            print(s)
        }
        exit(0)
    }

    var blocks: [[String: Any]] = []
    var idx = 0

    for observation in observations {
        guard let candidate = observation.topCandidates(1).first else { continue }
        let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { continue }

        // Apple Vision coordinates: Origin (0,0) is bottom-left, normalized 0.0 - 1.0
        // Convert to Top-Left origin in percentages (0.0 to 100.0)
        let box = observation.boundingBox
        let pctX = Double(round((box.origin.x * 100.0) * 1000) / 1000)
        let pctY = Double(round(((1.0 - box.origin.y - box.size.height) * 100.0) * 1000) / 1000)
        let pctW = Double(round((box.size.width * 100.0) * 1000) / 1000)
        let pctH = Double(round((box.size.height * 100.0) * 1000) / 1000)

        let block: [String: Any] = [
            "id": "block-\(idx)",
            "text": text,
            "confidence": Double(round(candidate.confidence * 100) / 100),
            "box": [
                "x": pctX,
                "y": pctY,
                "width": pctW,
                "height": pctH
            ]
        ]
        blocks.append(block)
        idx += 1
    }

    var output: [String: Any] = [
        "imageWidth": imgW,
        "imageHeight": imgH,
        "blocks": blocks
    ]
    if let p = previewDataUrl {
        output["previewDataUrl"] = p
    }

    if let jsonData = try? JSONSerialization.data(withJSONObject: output, options: []),
       let jsonString = String(data: jsonData, encoding: .utf8) {
        print(jsonString)
    }
    exit(0)
}

request.recognitionLevel = .accurate
request.usesLanguageCorrection = true

let handler = VNImageRequestHandler(cgImage: targetCGImage, options: [:])
do {
    try handler.perform([request])
} catch {
    fputs("Failed to perform OCR request: \(error.localizedDescription)\n", stderr)
    exit(1)
}
