import CoreGraphics

/// Reads the `d` attribute of an SVG path (M L H V C S Q T A Z, absolute and relative) into a CGPath.
/// Enough for the vendored lucide icons and the tramp logo; nothing else is drawn from SVG.
struct SVGPathParser {
    private var tokens: [String] = []
    private var index = 0

    static func path(from d: String) -> CGPath {
        var parser = SVGPathParser()
        parser.tokens = tokenize(d)
        let path = CGMutablePath()
        parser.build(into: path)
        return path
    }

    static func tokenize(_ d: String) -> [String] {
        var out: [String] = []
        var current = ""
        func flush() { if !current.isEmpty { out.append(current); current = "" } }
        for ch in d {
            if ch.isLetter && ch != "e" && ch != "E" {
                flush(); out.append(String(ch))
            } else if ch == "," || ch == " " || ch == "\n" || ch == "\t" {
                flush()
            } else if ch == "-" && !current.isEmpty && current.last != "e" && current.last != "E" {
                flush(); current = "-"
            } else if ch == "." && current.contains(".") && !current.contains("e") {
                flush(); current = "."
            } else {
                current.append(ch)
            }
        }
        flush()
        return out
    }

    private var hasNumber: Bool { index < tokens.count && Double(tokens[index]) != nil }

    private mutating func number() -> CGFloat {
        defer { index += 1 }
        return CGFloat(Double(tokens[index]) ?? 0)
    }

    /// An arc flag may be written glued to the next number ("a2 2 0 011 1"); lucide never does that.
    private mutating func flag() -> Bool { number() != 0 }

    private mutating func build(into path: CGMutablePath) {
        var command: Character = "M"
        var point = CGPoint.zero, start = CGPoint.zero, lastControl: CGPoint?
        while index < tokens.count {
            if let c = tokens[index].first, c.isLetter { command = c; index += 1 }
            let rel = command.isLowercase
            let base = rel ? point : .zero
            switch command.uppercased().first ?? "M" {
            case "M":
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.move(to: point); start = point; lastControl = nil
                command = rel ? "l" : "L"
            case "L":
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.addLine(to: point); lastControl = nil
            case "H":
                point.x = (rel ? point.x : 0) + number(); path.addLine(to: point); lastControl = nil
            case "V":
                point.y = (rel ? point.y : 0) + number(); path.addLine(to: point); lastControl = nil
            case "C":
                let c1 = CGPoint(x: base.x + number(), y: base.y + number())
                let c2 = CGPoint(x: base.x + number(), y: base.y + number())
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.addCurve(to: point, control1: c1, control2: c2); lastControl = c2
            case "S":
                let c1 = lastControl.map { CGPoint(x: 2 * point.x - $0.x, y: 2 * point.y - $0.y) } ?? point
                let c2 = CGPoint(x: base.x + number(), y: base.y + number())
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.addCurve(to: point, control1: c1, control2: c2); lastControl = c2
            case "Q":
                let c = CGPoint(x: base.x + number(), y: base.y + number())
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.addQuadCurve(to: point, control: c); lastControl = c
            case "T":
                let c = lastControl.map { CGPoint(x: 2 * point.x - $0.x, y: 2 * point.y - $0.y) } ?? point
                point = CGPoint(x: base.x + number(), y: base.y + number())
                path.addQuadCurve(to: point, control: c); lastControl = c
            case "A":
                let rx = number(), ry = number(), rotation = number()
                let large = flag(), sweep = flag()
                let end = CGPoint(x: base.x + number(), y: base.y + number())
                SVGArc.add(to: path, from: point, to: end, rx: rx, ry: ry,
                           rotationDegrees: rotation, largeArc: large, sweep: sweep)
                point = end; lastControl = nil
            case "Z":
                path.closeSubpath(); point = start; lastControl = nil
                if hasNumber { index += 1 } // a stray number after Z is skipped, never looped on
            default:
                index += 1
            }
            if !hasNumber, index < tokens.count, tokens[index].first?.isLetter == false { index += 1 }
        }
    }
}
