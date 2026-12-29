// Draws the app's icon: swift icon.swift <folder.iconset>. Two pins that meet, yours and your agent's.
import AppKit
let to = URL(fileURLWithPath: CommandLine.arguments[1]); try FileManager.default.createDirectory(at: to, withIntermediateDirectories: true)
func color(_ r: Double, _ g: Double, _ b: Double) -> CGColor { CGColor(srgbRed: r / 255, green: g / 255, blue: b / 255, alpha: 1) }
/// A circle with one square corner. `up`: that corner is at the upper right instead of the lower left.
func pin(_ c: CGContext, _ x: Double, _ y: Double, _ r: Double, _ f: CGColor, up: Bool) {
  c.saveGState(); c.translateBy(x: x, y: y); if up { c.rotate(by: .pi) }
  let q = r * 0.235, p = CGMutablePath(); p.move(to: CGPoint(x: 0, y: r)); p.addArc(center: .zero, radius: r, startAngle: .pi / 2, endAngle: -.pi / 2, clockwise: true)
  p.addLine(to: CGPoint(x: -r + q, y: -r)); p.addArc(tangent1End: CGPoint(x: -r, y: -r), tangent2End: CGPoint(x: -r, y: -r + q), radius: q); p.addLine(to: CGPoint(x: -r, y: 0)); p.addArc(center: .zero, radius: r, startAngle: .pi, endAngle: .pi / 2, clockwise: true)
  p.closeSubpath(); c.addPath(p); c.setFillColor(f); c.fillPath(); c.restoreGState()
}
for (points, scale) in [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2), (256, 1), (256, 2), (512, 1), (512, 2)] {
  let px = points * scale, c = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  // Apple's grid: 824 of 1024, and all of what follows is measured on a tile of 32.
  let k = Double(px) / 1024; c.scaleBy(x: k, y: k); c.translateBy(x: 100, y: 100); c.scaleBy(x: 824 / 32, y: 824 / 32)
  c.addPath(CGPath(roundedRect: CGRect(x: 0, y: 0, width: 32, height: 32), cornerWidth: 7.2, cornerHeight: 7.2, transform: nil)); c.setFillColor(color(19, 21, 20)); c.fillPath()
  // A hairline, so the tile still has an edge on a dark Dock.
  if px >= 128 { c.addPath(CGPath(roundedRect: CGRect(x: 0.09, y: 0.09, width: 31.82, height: 31.82), cornerWidth: 7.1, cornerHeight: 7.1, transform: nil)); c.setStrokeColor(CGColor(gray: 1, alpha: 0.14)); c.setLineWidth(0.18); c.strokePath() }
  // Small, the pins are larger, so they are still two. Large, they sit a little to the lower left: the number on the icon covers the other corner.
  let small = px <= 64, r = small ? 6.0 : 5.3, d = small ? r + 0.3 : r + 0.35, x = small ? 16.0 : 15.4, y = small ? 16.0 : 15.4
  pin(c, x + d, y + d, r, color(255, 98, 53), up: false); pin(c, x - d, y - d, r, color(241, 244, 242), up: true)
  try NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: to.appending(path: "icon_\(points)x\(points)\(scale == 2 ? "@2x" : "").png"))
}
