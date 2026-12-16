import SwiftUI
import XCTest
@testable import Tramp

/// DS-060…DS-079: 44-point tap targets, and amounts that stay whole at the largest text size.
@MainActor
final class DSAccessTests: XCTestCase {
    private func size<V: View>(_ view: V, typeSize: DynamicTypeSize = .large) -> CGSize {
        let host = UIHostingController(rootView: view.environment(\.dynamicTypeSize, typeSize))
        return host.sizeThatFits(in: CGSize(width: 390, height: 2_000))
    }

    func test_DS060_tapTargetsAtLeast44() {
        let controls: [(String, CGSize)] = [
            ("chip", size(Chip(title: "All").fixedSize())),
            ("chip selected", size(Chip(title: "Late", selected: true).fixedSize())),
            ("entity chip", size(Chip(title: "Aurore", style: .entity).fixedSize())),
            ("round button 40", size(RoundIconButton(icon: .search, label: "Search", diameter: 40).fixedSize())),
            ("round button 44", size(RoundIconButton(icon: .bell, label: "Notifications").fixedSize())),
            ("primary button", size(TrampButton(title: "Approve") {})),
            ("ghost button", size(TrampButton(title: "Cancel", kind: .ghost) {})),
            ("section link", size(SectionHeader(title: "Needs you", linkTitle: "See all"))),
            ("pill nav", size(PillNav(items: PillNav.Item.drawn, selection: .constant("gallery.nav.todo")).fixedSize())),
            ("item row", size(ItemRow(title: "Prolinea", cents: 9_640))),
        ]
        for (name, s) in controls {
            XCTAssertGreaterThanOrEqual(s.height, 44, "\(name) is \(s.height) high")
        }
        // Each icon-only tab of the pill navigation is 52 x 52.
        XCTAssertEqual(TrampMetrics.Size.navItem, 52)
    }

    /// The biggest drawn amount and a seven-figure one fit the 375 screen at the largest text size,
    /// after the allowed shrink, so they are never cut to "…".
    func test_DS061_heroAmountFitsAtLargestTextSize() throws {
        let traits = UITraitCollection(preferredContentSizeCategory: .accessibilityExtraExtraExtraLarge)
        let available: CGFloat = 375 - 2 * TrampMetrics.screenMargin - 40 - 18 // eye button + spacing
        for cents in [770_613, 123_456_789] {
            let parts = EuroParts(cents: cents)
            let whole = try width(parts.whole, size: 33, style: .largeTitle, traits: traits)
            let tail = try width(parts.cents, size: 33 * 0.6, style: .largeTitle, traits: traits)
            XCTAssertLessThanOrEqual((whole + tail) * 0.4, available, "\(parts.full) would be cut")
        }
    }

    /// In a row at the largest size the amount sits under the title, so it has the row width minus the circle.
    func test_DS062_rowAmountFitsAtLargestTextSize() throws {
        let traits = UITraitCollection(preferredContentSizeCategory: .accessibilityExtraExtraExtraLarge)
        let available: CGFloat = 375 - 2 * TrampMetrics.screenMargin - 2 * 16 - 44 - 16
        let parts = EuroParts(cents: 123_456_789)
        let w = try width(parts.whole, size: 14, style: .body, traits: traits)
            + width(parts.cents, size: 9.8, style: .body, traits: traits)
        XCTAssertLessThanOrEqual(w * 0.5, available, "\(parts.full) would be cut in a row")
    }

    private func width(_ text: String, size: CGFloat, style: UIFont.TextStyle, traits: UITraitCollection) throws -> CGFloat {
        let base = try XCTUnwrap(TrampFont.uiFont(size, .semibold))
        let scaled = UIFontMetrics(forTextStyle: style).scaledFont(for: base, compatibleWith: traits)
        return (text as NSString).size(withAttributes: [.font: scaled]).width
    }
}
