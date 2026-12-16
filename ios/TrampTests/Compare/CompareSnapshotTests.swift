import SwiftUI
import XCTest
@testable import Tramp

/// COMPARE-020…COMPARE-039: the screen at 390x844 in light and dark, each state, for the eye check
/// against mockups/tramp-12-screens.html#zs4. Captures go to DS_CAPTURE_DIR (_captures/ios-compare/).
@MainActor
final class CompareSnapshotTests: XCTestCase {
    private func sheet(_ added: AddDocumentResponse, supplier: String = "Cabinet Alpha") throws -> CompareSheet {
        CompareSheet(movement: try CompareFixtures.movement(supplier: supplier), added: added)
    }

    /// Renders one state in both themes; asserts it fits one 844-point screen and the themes differ.
    private func shoot(_ phase: CompareModel.Phase, _ name: String, failure: String? = nil,
                       typeSize: DynamicTypeSize = .large, mustFit: Bool = true) throws {
        var pngs: [Data] = []
        for dark in [false, true] {
            // The natural height of the page, top bar to buttons. On an iPhone 17 Pro, 844 points minus the
            // status bar (59) and the shell's pill inset (80) remain: 705.
            let natural = DSRenderer.host(CompareContent(phase: phase, matchFailure: failure, scrolls: false),
                                          width: 390, dark: dark, typeSize: typeSize).view.bounds.height
            if mustFit { XCTAssertLessThanOrEqual(natural, 705, "\(name) needs \(natural) points at 390x844") }
            let view = CompareContent(phase: phase, matchFailure: failure).frame(width: 390, height: 844)
            let image = try DSRenderer.snapshot(view, name: "compare-\(name)-390-\(dark ? "dark" : "light")",
                                                width: 390, dark: dark, typeSize: typeSize)
            XCTAssertEqual(image.size.height, 844, accuracy: 0.5)
            pngs.append(try XCTUnwrap(image.pngData()))
        }
        XCTAssertNotEqual(pngs[0], pngs[1], "\(name): dark mode changed nothing")
    }

    func test_COMPARE020_drawnState() throws {
        try shoot(.ready(try sheet(try CompareFixtures.addedAsDrawn())), "drawn")
    }

    func test_COMPARE021_contractExample() throws {
        try shoot(.ready(try sheet(try CompareFixtures.added())), "contract-example")
    }

    /// The rule: a 40-character company name must not break the card.
    func test_COMPARE022_longCompanyName() throws {
        XCTAssertEqual(CompareFixtures.longSupplier.count, 40)
        var added = try CompareFixtures.addedAsDrawn()
        added.check.details.supplier.onDocument = CompareFixtures.longSupplier
        added.check.details.supplier.onPayment = CompareFixtures.longSupplier
        try shoot(.ready(try sheet(added, supplier: CompareFixtures.longSupplier)), "long-name")
    }

    func test_COMPARE023_statesAndFailure() throws {
        try shoot(.loading, "loading")
        try shoot(.failed("This part of tramp is not built yet."), "error")
        try shoot(.failed("We could not find this."), "not-found")
        try shoot(.ready(try sheet(try CompareFixtures.addedAsDrawn())), "match-refused",
                  failure: "This part of tramp is not built yet.")
    }

    /// The largest text size: nothing is cut; the screen may scroll there.
    func test_COMPARE024_largestText() throws {
        let drawn = try sheet(try CompareFixtures.addedAsDrawn())
        try shoot(.ready(drawn), "ax5", typeSize: .accessibility5, mustFit: false)
        // The difference list alone (it sits below the 844-point fold at AX5): no value may be cut.
        for dark in [false, true] {
            let list = CompareDiffList(sheet: drawn).padding(TrampMetrics.screenMargin).background(TrampScreenBackground())
            try DSRenderer.snapshot(list, name: "compare-ax5-differences-390-\(dark ? "dark" : "light")",
                                    width: 390, dark: dark, typeSize: .accessibility5)
        }
    }
}
