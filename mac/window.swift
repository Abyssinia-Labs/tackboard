// Draws what is behind the icons in the window of Tackboard.dmg: swift window.swift <window.tiff>. Finder puts the icons and their names on it, where window.py says. Behind a picture it writes the names in black, in Dark Mode too, so this stays light.
import AppKit
let width = 720, height = 440, left = CGPoint(x: 207, y: 156), right = CGPoint(x: 513, y: 156)
func color(_ r: Double, _ g: Double, _ b: Double) -> CGColor { CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: 1) }
/// Tackboard's own font, at the weight its pages have.
let font: CTFont = {
  let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appending(path: "../node_modules/@fontsource-variable/host-grotesk/files/host-grotesk-latin-wght-normal.woff2").standardizedFileURL
  guard let found = (CTFontManagerCreateFontDescriptorsFromURL(file as CFURL) as? [CTFontDescriptor])?.first else { fatalError("There is no font at \(file.path). Run bun install first.") }
  let weight = 0x77676874 // "wght"
  return CTFontCreateWithFontDescriptor(CTFontDescriptorCreateCopyWithVariation(found, weight as CFNumber, 500), 15, nil)
}()
func draw(_ scale: Int) -> NSBitmapImageRep {
  let c = CGContext(data: nil, width: width * scale, height: height * scale, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
  // Finder measures from the top, this from the bottom.
  c.scaleBy(x: Double(scale), y: Double(scale)); c.translateBy(x: 0, y: Double(height)); c.scaleBy(x: 1, y: -1)
  c.setFillColor(color(233, 236, 234)); c.fill(CGRect(x: 0, y: 0, width: width, height: height))
  c.setStrokeColor(color(85, 92, 88)); c.setLineWidth(3); c.setLineCap(.round); c.setLineJoin(.round)
  let x = (left.x + right.x) / 2, y = left.y
  c.move(to: CGPoint(x: x - 14, y: y)); c.addLine(to: CGPoint(x: x + 14, y: y)); c.move(to: CGPoint(x: x + 2, y: y - 12)); c.addLine(to: CGPoint(x: x + 14, y: y)); c.addLine(to: CGPoint(x: x + 2, y: y + 12)); c.strokePath()
  let words = CTLineCreateWithAttributedString(NSAttributedString(string: "Drag Tackboard into Applications, then open it.", attributes: [.init(kCTFontAttributeName as String): font, .init(kCTForegroundColorAttributeName as String): color(61, 67, 64)]))
  c.textMatrix = CGAffineTransform(scaleX: 1, y: -1); c.textPosition = CGPoint(x: (Double(width) - CTLineGetTypographicBounds(words, nil, nil, nil)) / 2, y: 354); CTLineDraw(words, c)
  let rep = NSBitmapImageRep(cgImage: c.makeImage()!); rep.size = NSSize(width: width, height: height); return rep
}
// One file with both, so it is sharp on every screen.
try NSBitmapImageRep.representationOfImageReps(in: [draw(1), draw(2)], using: .tiff, properties: [.compressionMethod: NSBitmapImageRep.TIFFCompression.lzw.rawValue])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
