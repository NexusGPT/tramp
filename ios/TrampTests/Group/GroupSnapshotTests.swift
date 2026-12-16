import SwiftUI
import XCTest
@testable import Tramp

/// GROUP-040…059: every state of Group at 390x844, light and dark, on the contract example, written to
/// DS_CAPTURE_DIR for the eye check against mockups/tramp-12-screens.html#zs11.
@MainActor
final class GroupSnapshotTests: XCTestCase {
    private func model(_ data: GetGroupResponse?, load: GroupModel.Load = .idle,
                       export: GroupModel.Export = .idle) -> GroupModel {
        let m = GroupModel(api: GroupStub.client(), month: "2026-11", data: data)
        m.load = load
        m.export = export
        return m
    }

    /// A phone: 54 points of status bar, then the screen.
    private func phone(_ m: GroupModel, height: CGFloat) -> some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 54)
            GroupContent(model: m, me: GroupFixtures.me)
        }
        .frame(width: 390, height: height)
        .background(TrampScreenBackground())
    }

    private func shoot(_ name: String, _ m: @autoclosure () -> GroupModel, height: CGFloat = 844,
                       typeSize: DynamicTypeSize = .large) throws {
        var pair: [UIImage] = []
        for dark in [false, true] {
            let file = "group-\(name)-390x\(Int(height))-\(dark ? "dark" : "light")"
            let image = try DSRenderer.snapshot(phone(m(), height: height), name: file, width: 390, dark: dark,
                                                typeSize: typeSize)
            XCTAssertEqual(image.size.height, height, accuracy: 1, file)
            pair.append(image)
        }
        XCTAssertNotEqual(pair[0].pngData(), pair[1].pngData(), "\(name): dark mode changed nothing")
    }

    func test_GROUP040_asDrawn() throws { try shoot("1-drawn", model(GroupFixtures.marc)) }
    func test_GROUP041_firstLoad() throws { try shoot("2-loading", model(nil, load: .loading)) }
    func test_GROUP042_firstLoadFailed() throws {
        try shoot("3-failed", model(nil, load: .failed(ErrorWording.text(for: "not_built"))))
    }
    func test_GROUP043_reloadKeepsTheGroup() throws {
        try shoot("4-refreshing", model(GroupFixtures.marc, load: .loading))
    }
    func test_GROUP044_reloadFailedKeepsTheGroup() throws {
        try shoot("5-refresh-failed", model(GroupFixtures.marc, load: .failed(APIFailure.offlineWording)))
    }
    func test_GROUP045_oneEntity() throws { try shoot("6-one-company", model(GroupFixtures.alone)) }
    func test_GROUP046_nothingWaiting() throws { try shoot("7-nothing-waiting", model(GroupFixtures.nothingWaiting)) }
    func test_GROUP047_longNamesFiveCentres() throws {
        try shoot("8-long-names", model(GroupFixtures.long), height: 1100)
    }
    func test_GROUP048_largestText() throws {
        try shoot("9-xxxl-text", model(GroupFixtures.marc), height: 1500, typeSize: .accessibility3)
    }
    func test_GROUP049_zipReady() throws {
        let url = URL(string: "https://files.example.invalid/exports/ent_aurore01-2026-11.zip")!
        try shoot("10-zip-ready", model(GroupFixtures.marc,
                                        export: .ready(entity: "Centre Aurore", url: url, documents: 60, rows: 64)))
    }
    func test_GROUP050_zipFailed() throws {
        try shoot("11-zip-failed", model(GroupFixtures.marc,
                                         export: .failed(entity: "Centre Lumen", text: ErrorWording.text(for: "not_built"))))
    }
}
