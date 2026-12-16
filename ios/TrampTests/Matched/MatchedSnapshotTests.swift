import SwiftUI
import XCTest
@testable import Tramp

/// MATCHED-040…059: every state of Matched at 390x844 (and the whole list at 390x1240), light and dark,
/// on the contract example, written to DS_CAPTURE_DIR for the eye check against
/// mockups/tramp-12-screens.html#zs7.
@MainActor
final class MatchedSnapshotTests: XCTestCase {
    private func model(_ data: ListMovementsResponse?, load: MatchedModel.Load = .idle,
                       day: String? = nil, query: String? = nil) -> MatchedModel {
        let m = MatchedModel(api: MatchedStub.client(), entityId: nil, month: "2026-11",
                             today: MatchedFixtures.today, data: data)
        m.load = load
        m.day = day
        if let query { m.searching = true; m.query = query }
        return m
    }

    /// A phone: 54 points of status bar, then the screen.
    private func phone(_ m: MatchedModel, height: CGFloat) -> some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 54)
            MatchedContent(model: m)
        }
        .frame(width: 390, height: height)
        .background(TrampScreenBackground())
    }

    private func shoot(_ name: String, _ m: @autoclosure () -> MatchedModel, height: CGFloat = 844,
                       typeSize: DynamicTypeSize = .large) throws {
        var pair: [UIImage] = []
        for dark in [false, true] {
            let file = "matched-\(name)-390x\(Int(height))-\(dark ? "dark" : "light")"
            let image = try DSRenderer.snapshot(phone(m(), height: height), name: file, width: 390, dark: dark,
                                                typeSize: typeSize)
            XCTAssertEqual(image.size.height, height, accuracy: 1, file)
            pair.append(image)
        }
        XCTAssertNotEqual(pair[0].pngData(), pair[1].pngData(), "\(name): dark mode changed nothing")
    }

    /// The approved drawing, on the contract example: first screen, then the whole list.
    func test_MATCHED040_asDrawn() throws { try shoot("1-drawn", model(MatchedFixtures.november)) }
    func test_MATCHED041_asDrawnWholeList() throws {
        try shoot("2-drawn-full", model(MatchedFixtures.november), height: 1240)
    }
    func test_MATCHED042_dayChipChosen() throws {
        try shoot("3-chip-10nov", model(MatchedFixtures.november, day: "2026-11-10"))
    }
    func test_MATCHED043_searching() throws { try shoot("4-search", model(MatchedFixtures.november, query: "lumière")) }
    func test_MATCHED044_searchNothingFound() throws {
        try shoot("5-search-none", model(MatchedFixtures.november, query: "Verdalia"))
    }
    func test_MATCHED045_firstLoad() throws { try shoot("6-loading", model(nil, load: .loading)) }
    func test_MATCHED046_firstLoadFailed() throws {
        try shoot("7-failed", model(nil, load: .failed(ErrorWording.text(for: "not_built"))))
    }
    func test_MATCHED047_newMonthLoadingKeepsTheList() throws {
        try shoot("8-refreshing", model(MatchedFixtures.november, load: .loading))
    }
    func test_MATCHED048_newMonthFailedKeepsTheList() throws {
        try shoot("9-refresh-failed", model(MatchedFixtures.november, load: .failed(APIFailure.offlineWording)))
    }
    func test_MATCHED049_emptyMonth() throws { try shoot("10-empty-month", model(MatchedFixtures.emptyMonth)) }
    func test_MATCHED050_longNames() throws {
        try shoot("11-long-names", model(MatchedFixtures.longNames), height: 1240)
    }
    func test_MATCHED051_largestText() throws {
        try shoot("12-xxxl-text", model(MatchedFixtures.november), height: 1240, typeSize: .accessibility3)
    }
}
