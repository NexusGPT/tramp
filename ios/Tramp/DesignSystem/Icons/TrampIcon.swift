import SwiftUI

/// The lucide icons tramp draws (lucide-static 0.460.0, ISC licence: Resources/Icons/lucide-LICENSE.txt),
/// vendored as SVG files and stroked at 1.8 like the approved screens. No SF Symbol replaces one of them.
enum TrampIconName: String, CaseIterable {
    case camera, fileText = "file-text", receipt, copy, link, user, bell
    case messageSquareText = "message-square-text"
    case chevronDown = "chevron-down", chevronLeft = "chevron-left", chevronRight = "chevron-right"
    case plus, scanLine = "scan-line", arrowRight = "arrow-right", arrowUp = "arrow-up"
    case arrowUpRight = "arrow-up-right", arrowDownLeft = "arrow-down-left", layoutGrid = "layout-grid"
    case listChecks = "list-checks", search, calendar, arrowLeftRight = "arrow-left-right", sparkles
    case ellipsis, eye, eyeOff = "eye-off", house, chartColumn = "chart-column", check, x, image, upload
    case mail, send, landmark, users, plug, refresh = "refresh-cw", download
    case triangleAlert = "triangle-alert", arrowLeft = "arrow-left", pen, scale, clock, banknote
    case circleCheck = "circle-check", circleAlert = "circle-alert", clipboardCopy = "clipboard-copy"
    case shieldCheck = "shield-check", building = "building-2", folderOpen = "folder-open"
    case sliders = "sliders-horizontal", minus, userPlus = "user-plus", inbox, fileQuestion = "file-question"

    var fileName: String { "lucide-" + rawValue }
}

/// A vendored SVG drawn as a SwiftUI shape, scaled from its view box into the frame.
struct SVGShape: Shape {
    let document: SVGDocument

    func path(in rect: CGRect) -> Path {
        let box = document.viewBox
        let scale = min(rect.width / box.width, rect.height / box.height)
        var t = CGAffineTransform(translationX: rect.midX - box.width * scale / 2,
                                  y: rect.midY - box.height * scale / 2)
        t = t.scaledBy(x: scale, y: scale).translatedBy(x: -box.minX, y: -box.minY)
        return Path(document.path.copy(using: &t) ?? document.path)
    }

    /// Points per view-box unit at this size: the stroke scales with the icon, as it does in the SVG.
    func scale(for size: CGFloat) -> CGFloat { size / max(document.viewBox.width, document.viewBox.height) }
}

/// A lucide icon in the current foreground colour. Decorative by default: the control carries the name.
struct TrampIcon: View {
    let name: TrampIconName
    var size: CGFloat = TrampMetrics.Size.icon

    var body: some View {
        if let doc = SVGDocument.named(name.fileName) {
            let shape = SVGShape(document: doc)
            shape
                .stroke(style: StrokeStyle(lineWidth: TrampMetrics.Size.iconStroke * shape.scale(for: size),
                                           lineCap: .round, lineJoin: .round))
                .frame(width: size, height: size)
                .accessibilityHidden(true)
        } else {
            Color.clear.frame(width: size, height: size)
        }
    }
}

/// The tramp wave mark (docs/design/tramp-logo.svg), filled in the current foreground colour.
struct TrampMark: View {
    var width: CGFloat = 26

    var body: some View {
        if let doc = SVGDocument.named("tramp-mark") {
            SVGShape(document: doc)
                .fill()
                .frame(width: width, height: width * doc.viewBox.height / doc.viewBox.width)
                .accessibilityHidden(true)
        }
    }
}
