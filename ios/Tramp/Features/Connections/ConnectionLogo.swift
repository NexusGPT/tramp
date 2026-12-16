import SwiftUI
import UIKit

/// The real logo of a bank or mailbox in the drawn 44-point tile (drawing `.src .lg`:
/// the real logos of the banks and mailboxes). The bank and
/// Outlook marks are the drawing's own files (mockups/logos, copied to Logos/); Gmail is the drawing's
/// vector mark. Never letters. Built here because the design system has no logo part yet: proposed
/// to the lead for promotion to the design system.
struct ConnectionLogo: View {
    let provider: ConnectionViewProvider
    var size: CGFloat = 44

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: size * 14 / 44, style: .continuous)
        mark
            .frame(width: size, height: size)
            .background(shape.fill(tileColor))
            .clipShape(shape)
            .overlay(shape.strokeBorder(Color(trampHex: "10182814"), lineWidth: 1))
            .accessibilityHidden(true)
    }

    @ViewBuilder
    private var mark: some View {
        if provider == .gmail {
            GmailMark().fill(Color(trampHex: "EA4335")).frame(width: size * 26 / 44, height: size * 26 / 44)
        } else if let image = UIImage(named: Self.file(provider)) {
            Image(uiImage: image).resizable().interpolation(.high).scaledToFill()
        }
    }

    /// The drawn tile: white behind every mark, BNP Paribas Fortis green behind its own (drawing #s13).
    private var tileColor: Color {
        provider == .bnpParibasFortis ? Color(trampHex: "00915A") : .white
    }

    static func file(_ p: ConnectionViewProvider) -> String {
        switch p {
        case .belfius: return "logo-belfius"
        case .bnpParibasFortis: return "logo-bnp-paribas-fortis"
        case .kbc: return "logo-kbc"
        case .ing: return "logo-ing"
        case .outlook: return "logo-outlook"
        case .gmail: return "logo-gmail"
        }
    }

    /// The Gmail "M" of the drawing (Simple Icons, CC0), view box 24 x 24.
    private struct GmailMark: Shape {
        static let d = "M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z"
        static let cg = SVGPathParser.path(from: d)

        func path(in rect: CGRect) -> Path {
            let scale = min(rect.width, rect.height) / 24
            var t = CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: scale, y: scale)
            return Path(Self.cg.copy(using: &t) ?? Self.cg)
        }
    }
}
