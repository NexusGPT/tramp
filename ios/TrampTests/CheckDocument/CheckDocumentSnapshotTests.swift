import SwiftUI
import UIKit
import XCTest
@testable import Tramp

/// CHECK-020…CHECK-039: the whole screen at 390x844, light and dark, against the contract examples,
/// through the real generated client (stubbed transport). Pictures go to `DS_CAPTURE_DIR`.
@MainActor
final class CheckDocumentSnapshotTests: XCTestCase {
    private typealias F = CheckDocumentFixtures

    /// The approved drawing `#zs3`, both themes; the two themes really differ.
    func test_CHECK020_matchesTheDrawingBothThemes() throws {
        var shots: [Bool: UIImage] = [:]
        for dark in [false, true] {
            CheckDocumentStub.reset(try F.journeyAnswers())
            let image = try render("check-390x844-\(dark ? "dark" : "light")", dark: dark)
            XCTAssertEqual(image.size, CGSize(width: 390, height: 844))
            let reads = Set(CheckDocumentStub.requests.map { "\($0.method) \($0.path)" })
            XCTAssertEqual(reads, ["GET /v1/movements/\(F.movementId)/documents/\(F.documentId)",
                                   "GET /v1/movements/\(F.movementId)", "GET /v1/todo", "GET /files/\(F.documentId)"])
            shots[dark] = image
        }
        XCTAssertNotEqual(shots[false]?.pngData(), shots[true]?.pngData(), "dark mode did not change the screen")
    }

    /// A 40-character supplier name.
    func test_CHECK021_longSupplierName() throws {
        let long = "Garage Nordique Carrosserie et Fils SPRL"
        XCTAssertEqual(long.count, 40)
        var answers = try F.journeyAnswers()
        let movement = String(decoding: try F.example("getMovement.garage-nordique"), as: UTF8.self)
            .replacingOccurrences(of: "Garage Nordique", with: long)
        answers["GET /v1/movements/\(F.movementId)"] = .init(status: 200, body: Data(movement.utf8))
        let check = String(decoding: try F.example("getDocumentCheck.garage-nordique-match"), as: UTF8.self)
            .replacingOccurrences(of: "Garage Nordique", with: long)
        answers["GET /v1/movements/\(F.movementId)/documents/\(F.documentId)"] = .init(status: 200, body: Data(check.utf8))
        for dark in [false, true] {
            CheckDocumentStub.reset(answers)
            try render("check-long-name-\(dark ? "dark" : "light")", dark: dark)
        }
    }

    /// Inside the app the pill floats over the screen (80 points): the photo card gives up the room.
    func test_CHECK022_withThePillInset() throws {
        CheckDocumentStub.reset(try F.journeyAnswers())
        try render("check-pill-inset-light", dark: false, bottomInset: 80)
    }

    /// The largest text size: nothing cut, the screen scrolls.
    func test_CHECK023_largestTextSize() throws {
        for dark in [false, true] {
            CheckDocumentStub.reset(try F.journeyAnswers())
            try render("check-ax5-\(dark ? "dark" : "light")", dark: dark, typeSize: .accessibility5)
        }
    }

    /// Wave 2: the check route answers 501 not_built, both themes; then the loading state.
    func test_CHECK024_failureAndLoadingStates() throws {
        for dark in [false, true] {
            CheckDocumentStub.reset([:])
            try render("check-failed-\(dark ? "dark" : "light")", dark: dark, waitFor: 3)
        }
        var slow = try F.journeyAnswers()
        let key = "GET /v1/movements/\(F.movementId)/documents/\(F.documentId)"
        slow[key] = .init(status: 200, body: try F.example("getDocumentCheck.garage-nordique-match"), delay: 6)
        for dark in [false, true] {
            CheckDocumentStub.reset(slow)
            try render("check-loading-\(dark ? "dark" : "light")", dark: dark, waitFor: 0)
        }
    }

    /// The photo is not on the phone yet and the file has no answer: the card keeps its shape.
    func test_CHECK025_noPhoto() throws {
        CheckDocumentStub.reset(try F.journeyAnswers(photo: false))
        try render("check-no-photo-dark", dark: true)
    }

    @discardableResult
    private func render(_ name: String, dark: Bool, typeSize: DynamicTypeSize = .large,
                        bottomInset: CGFloat = 0, waitFor: Int = 4) throws -> UIImage {
        let statusBar: CGFloat = 54
        let screen = VStack(spacing: 0) {
            Color.clear.frame(height: statusBar)
            CheckDocumentScreen(movementId: F.movementId, documentId: F.documentId)
                .frame(height: 844 - statusBar - bottomInset)
            Color.clear.frame(height: bottomInset)
        }
        .frame(width: 390, height: 844)
        .background(TrampScreenBackground())
        .environment(\.api, CheckDocumentStub.client())
        .environment(\.checkDocumentFiles, CheckDocumentStub.session())
        .environment(Router())
        let host = DSRenderer.host(screen, width: 390, dark: dark, typeSize: typeSize)
        let deadline = Date().addingTimeInterval(5)
        while CheckDocumentStub.requests.count < waitFor && Date() < deadline {
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        RunLoop.main.run(until: Date().addingTimeInterval(0.8))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.preferredRange = .standard
        let image = UIGraphicsImageRenderer(bounds: host.view.bounds, format: format).image { _ in
            host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
        }
        try XCTUnwrap(image.pngData()).write(to: DSRenderer.outputDir.appendingPathComponent(name + ".png"))
        return image
    }
}
