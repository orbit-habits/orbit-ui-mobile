import AppKit
import Foundation
import SwiftUI
@testable import OrbitWidgetExtension

// Renders OrbitWidgetView of the extension for one state and size, and reports the drawn pixels of the side insets.
@main
struct WidgetRenderDriver {
  @MainActor static func main() throws {
    let args = CommandLine.arguments
    let width = Double(args[1]) ?? 148
    let height = Double(args[2]) ?? 148
    let scheme: ColorScheme = args[3] == "dark" ? .dark : .light
    let entry = OrbitEntry(date: Date(), payload: nil, signedOut: false, colors: [:], language: "pt-BR")
    let view = OrbitWidgetView(entry: entry)
      .environment(\.colorScheme, scheme)
      .frame(width: width, height: height)
    let renderer = ImageRenderer(content: view)
    renderer.scale = 1
    guard let image = renderer.cgImage else { throw NSError(domain: "render", code: 1) }
    let w = image.width, h = image.height
    var data = [UInt8](repeating: 0, count: w * h * 4)
    let context = CGContext(data: &data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    context?.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    // The skeleton rows start at the top, as the card has no header. Count visible pixels (antialiasing bleed stays under 16 of 255) in the 12 point insets of the skeleton rows.
    var drawn = 0
    for y in 0..<min(h, 48) {
      for x in Array(0..<12) + Array((w - 12)..<w) where data[(y * w + x) * 4 + 3] > 16 { drawn += 1 }
    }
    var skeletonRows: [[String: Any]] = []
    if w == 336 && h == 300 {
      for row in 0..<5 {
        let rowTop = row * 50, cy = rowTop + 25, mark = (cy * w + 22) * 4
        var barEnd = 41, barHeight = 0, trailing = 0
        // The renderer antialiases the end of a bar over one pixel: a pixel with a quarter of coverage is part of the bar.
        for x in 42..<w where data[(cy * w + x) * 4 + 3] > 64 { barEnd = x }
        let barWidth = max(0, barEnd - 42 + 1)
        for y in rowTop..<(rowTop + 50) where data[(y * w + 60) * 4 + 3] > 128 { barHeight += 1 }
        for y in (rowTop + 1)..<(rowTop + 50) {
          for x in min(w, 42 + barWidth + 2)..<w where data[(y * w + x) * 4 + 3] > 16 { trailing += 1 }
        }
        skeletonRows.append(["markHex": String(format: "#%02X%02X%02X", data[mark], data[mark + 1], data[mark + 2]),
          "gapAlpha": Int(data[(cy * w + 37) * 4 + 3]), "barWidth": barWidth, "barHeight": barHeight, "trailingPixels": trailing])
      }
    }
    let fit3 = widgetRowFit(height: 200, rowCount: 3), fit5 = widgetRowFit(height: 200, rowCount: 5)
    let result: [String: Any] = ["width": w, "height": h, "insetPixels": drawn, "skeletonRows": skeletonRows,
      "fitExact": [fit3.visible, fit3.hidden], "fitOverflow": [fit5.visible, fit5.hidden]]
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
  }
}
