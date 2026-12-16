import SwiftUI

/// The full tramp logo, wave over the word (mockup `#logo`, Sign-in's #n1), filled in the text colour.
/// Built here on the lead's ask, 15 Dec 2026, to be promoted to the design system after the merge.
/// It fits the drawn paths, not the SVG's 512x512 view box, so it fills its frame as drawn (132 wide).
struct TrampLogo: View {
    var width: CGFloat = 132

    var body: some View {
        if let doc = SVGDocument.named("tramp-logo") {
            let box = doc.path.boundingBox
            LogoShape(path: doc.path, box: box)
                .fill(TrampColor.text)
                .frame(width: width, height: width * box.height / max(box.width, 1))
                .accessibilityLabel("tramp")
        }
    }

    private struct LogoShape: Shape {
        let path: CGPath
        let box: CGRect
        func path(in rect: CGRect) -> Path {
            let scale = min(rect.width / box.width, rect.height / box.height)
            var t = CGAffineTransform(translationX: rect.minX, y: rect.minY)
                .scaledBy(x: scale, y: scale).translatedBy(x: -box.minX, y: -box.minY)
            return Path(path.copy(using: &t) ?? path)
        }
    }
}
