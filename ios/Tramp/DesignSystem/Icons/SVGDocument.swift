import CoreGraphics
import Foundation

/// One vendored SVG file read into a single path plus its view box. Cached per file name.
/// Written only while parsing, read-only afterwards, so it may be shared across threads.
final class SVGDocument: NSObject, XMLParserDelegate, @unchecked Sendable {
    let path = CGMutablePath()
    private(set) var viewBox = CGRect(x: 0, y: 0, width: 24, height: 24)

    private static var cache: [String: SVGDocument] = [:]
    private static let lock = NSLock()

    /// `name` is the file name in Resources/Icons without ".svg"; nil when the file is not bundled.
    static func named(_ name: String) -> SVGDocument? {
        lock.lock(); defer { lock.unlock() }
        if let hit = cache[name] { return hit }
        guard let url = Bundle.main.url(forResource: name, withExtension: "svg"),
              let data = try? Data(contentsOf: url) else { return nil }
        let doc = SVGDocument()
        let parser = XMLParser(data: data)
        parser.delegate = doc
        guard parser.parse() else { return nil }
        cache[name] = doc
        return doc
    }

    private func num(_ attrs: [String: String], _ key: String) -> CGFloat {
        CGFloat(Double(attrs[key] ?? "") ?? 0)
    }

    private func points(_ text: String?) -> [CGPoint] {
        let n = SVGPathParser.tokenize(text ?? "").compactMap { Double($0) }.map { CGFloat($0) }
        return stride(from: 0, to: n.count - 1, by: 2).map { CGPoint(x: n[$0], y: n[$0 + 1]) }
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?,
                qualifiedName: String?, attributes a: [String: String] = [:]) {
        switch name {
        case "svg":
            let v = SVGPathParser.tokenize(a["viewBox"] ?? "").compactMap { Double($0) }
            if v.count == 4 { viewBox = CGRect(x: v[0], y: v[1], width: v[2], height: v[3]) }
        case "path":
            path.addPath(SVGPathParser.path(from: a["d"] ?? ""))
        case "circle":
            let r = num(a, "r")
            path.addEllipse(in: CGRect(x: num(a, "cx") - r, y: num(a, "cy") - r, width: 2 * r, height: 2 * r))
        case "ellipse":
            let rx = num(a, "rx"), ry = num(a, "ry")
            path.addEllipse(in: CGRect(x: num(a, "cx") - rx, y: num(a, "cy") - ry, width: 2 * rx, height: 2 * ry))
        case "rect":
            let rect = CGRect(x: num(a, "x"), y: num(a, "y"), width: num(a, "width"), height: num(a, "height"))
            let rx = a["rx"] != nil ? num(a, "rx") : num(a, "ry")
            let ry = a["ry"] != nil ? num(a, "ry") : rx
            let cw = min(rx, rect.width / 2), ch = min(ry, rect.height / 2)
            path.addRoundedRect(in: rect, cornerWidth: cw, cornerHeight: ch)
        case "line":
            path.move(to: CGPoint(x: num(a, "x1"), y: num(a, "y1")))
            path.addLine(to: CGPoint(x: num(a, "x2"), y: num(a, "y2")))
        case "polyline", "polygon":
            let pts = points(a["points"])
            guard let first = pts.first else { return }
            path.move(to: first)
            pts.dropFirst().forEach { path.addLine(to: $0) }
            if name == "polygon" { path.closeSubpath() }
        default:
            break
        }
    }
}
