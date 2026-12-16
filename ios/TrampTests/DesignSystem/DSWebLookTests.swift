import SwiftUI
import XCTest
@testable import Tramp

/// DS-080…DS-099: the parts wear the web look (docs/DESIGN.md "The phone in the web look"): one grey for
/// initials, red only for late, a menu whose geometry never moves, text links with a 44 x 44 area.
@MainActor
final class DSWebLookTests: XCTestCase {
    private func size<V: View>(_ view: V, typeSize: DynamicTypeSize = .large) -> CGSize {
        let host = UIHostingController(rootView: view.environment(\.dynamicTypeSize, typeSize))
        return host.sizeThatFits(in: CGSize(width: 390, height: 2_000))
    }

    /// I50fefc, I8591e9: the menu is 4 x 78 + 3 x 2 + 2 x 6 = 330 wide and 64 high whichever page is open.
    func test_DS080_menuGeometryIsFixed() {
        let items = PillNav.Item.drawn
        for item in items {
            let s = size(PillNav(items: items, selection: .constant(item.id)).fixedSize())
            XCTAssertEqual(s.width, 330, accuracy: 0.5, "menu width with \(item.title) open")
            XCTAssertEqual(s.height, TrampMetrics.Size.navHeight, accuracy: 0.5, "menu height with \(item.title) open")
        }
        let large = size(PillNav(items: items, selection: .constant(items[0].id)).fixedSize(), typeSize: .accessibility5)
        XCTAssertEqual(large.width, 330, accuracy: 0.5, "the menu grows at the largest text size")
    }

    /// I8781a4: the drawn More slot carries the grid glyph and its word, like every other slot.
    func test_DS081_moreSlotIsTheGrid() {
        XCTAssertEqual(PillNav.Item.drawn.map(\.title), ["To do", "Bills", "Matched", "More"])
        XCTAssertEqual(PillNav.Item.drawn.last?.icon, .layoutGrid)
    }

    /// If13d16, If58c50: a text link is at least 44 x 44, even a three-letter one.
    func test_DS082_textLinkTapArea() {
        for title in ["Add", "See all", "3 more", "Invite"] {
            let s = size(SectionLink(title: title) {}.fixedSize())
            XCTAssertGreaterThanOrEqual(s.width, 44, "\(title) is \(s.width) wide")
            XCTAssertGreaterThanOrEqual(s.height, 44, "\(title) is \(s.height) high")
        }
        let compact = size(TrampButton(title: "Invite", size: .compact) {}.fixedSize())
        XCTAssertGreaterThanOrEqual(compact.height, 44, "the compact button's tap area is \(compact.height) high")
    }

    /// Red is for late only: no tag kind other than late takes the late ink or ground.
    func test_DS083_redOnlyForLate() {
        let kinds: [StateTag.Kind] = [.neutral, .waiting, .ok, .cyan]
        for kind in kinds {
            XCTAssertNotEqual(kind.tokens.ink, "late", "\(kind) is drawn in red")
            XCTAssertNotEqual(kind.tokens.ground, "latebg", "\(kind) sits on the red ground")
        }
        XCTAssertEqual(StateTag.Kind.late.tokens.ink, "late")
        XCTAssertEqual(ItemRow.Status.waiting.label, .waiting)
        XCTAssertEqual(ItemRow.Status.late.label, .late)
    }

    /// The initials circle is one grey whatever its tone (no coloured initials in the web look).
    func test_DS084_initialsInOneGrey() throws {
        let pixels = try Orb.Tone.allCases.map { tone -> [Int] in
            let image = try DSRenderer.snapshot(Orb(initials: "GN", tone: tone).padding(4),
                                                name: "orb-tone-\(tone)", width: 60, dark: false)
            return DSPixel.read(image, x: 10, y: 26)
        }
        for p in pixels { XCTAssertEqual(p, pixels[0], "a tone changes the initials circle: \(pixels)") }
        let chip = DSPixel.bytes(try XCTUnwrap(TrampTokens.pair("chip")?.light))
        XCTAssertEqual(pixels[0].count, 3)
        for (got, want) in zip(pixels[0], chip) {
            XCTAssertEqual(got, want, accuracy: 2, "the circle \(pixels[0]) is not the chip grey \(chip)")
        }
    }

    /// The button pair takes any view, so a screen keeps its journey identifiers on both buttons.
    func test_DS085_pairTakesIdentifiedButtons() {
        let pair = TrampButtonPair(
            primary: TrampButton(title: "Approve") {}.accessibilityIdentifier("bill.approve"),
            secondary: TrampButton(title: "Reject", kind: .secondary) {}.accessibilityIdentifier("bill.reject"))
        XCTAssertEqual(size(pair).height, TrampMetrics.Size.button, accuracy: 0.5)
    }
}

/// One pixel of a capture as 8-bit sRGB, and a token's bytes.
enum DSPixel {
    static func read(_ image: UIImage, x: Int, y: Int) -> [Int] {
        guard let cg = image.cgImage,
              let crop = cg.cropping(to: CGRect(x: x * Int(image.scale), y: y * Int(image.scale), width: 1, height: 1)),
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return [] }
        var p = [UInt8](repeating: 0, count: 4)
        let ok = p.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(data: buf.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            return true
        }
        return ok ? [Int(p[0]), Int(p[1]), Int(p[2])] : []
    }

    static func bytes(_ c: HSL) -> [Int] {
        let v = c.rgb
        return [v.r, v.g, v.b].map { Int(($0 * 255).rounded()) }
    }
}
