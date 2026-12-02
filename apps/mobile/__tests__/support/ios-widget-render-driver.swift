import AppKit
import Foundation
import SwiftUI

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
    // The rows start below the 48 point header. Count visible pixels (antialiasing bleed stays under 16 of 255) in the 12 point insets of the skeleton rows.
    var drawn = 0
    for y in 49..<min(h, 49 + 48) {
      for x in Array(0..<12) + Array((w - 12)..<w) where data[(y * w + x) * 4 + 3] > 16 { drawn += 1 }
    }
    let result: [String: Any] = ["width": w, "height": h, "insetPixels": drawn]
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: result))
  }
}
