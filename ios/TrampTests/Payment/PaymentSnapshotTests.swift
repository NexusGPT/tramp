import SwiftUI
import XCTest
@testable import Tramp

/// PAYMENT-020…039: the Payment, camera screen drawn from the contract example at 390x844, light and
/// dark, with the photo fixture in the viewfinder; plus its other states. Captures go to DS_CAPTURE_DIR.
@MainActor
final class PaymentSnapshotTests: XCTestCase {
    static let today = "2026-11-17"

    /// One phone screen: the 54-point status bar of the drawing, then the content, over the ground.
    private func phone<V: View>(_ v: V) -> some View {
        v.padding(.top, 54)
            .frame(width: 390, height: 844, alignment: .top)
            .background(TrampScreenBackground())
            .clipped()
    }

    private func fixture() throws -> CameraFeed { try XCTUnwrap(PaymentFixture.garageNordique()) }

    func test_PAYMENT020_cameraScreenLightAndDark() throws {
        let m = try PaymentExamples.movement()
        var shots: [Bool: UIImage] = [:]
        for dark in [false, true] {
            let view = phone(PaymentContent(movement: m, feed: try fixture(), today: Self.today))
            let image = try DSRenderer.snapshot(view, name: "payment-camera-390x844-\(dark ? "dark" : "light")",
                                                width: 390, dark: dark)
            XCTAssertEqual(image.size.width, 390, accuracy: 0.5)
            XCTAssertEqual(image.size.height, 844, accuracy: 0.5)
            shots[dark] = image
        }
        XCTAssertNotEqual(shots[false]?.pngData(), shots[true]?.pngData(), "dark mode did not change the screen")
    }

    /// The rule: test each row with a 40-character company name.
    func test_PAYMENT021_fortyCharacterSupplier() throws {
        var m = try PaymentExamples.movement()
        m.counterparty = "Studio Quartz Architecture & Intérieur SA"
        XCTAssertEqual(m.counterparty.count, 41)
        for dark in [false, true] {
            try DSRenderer.snapshot(phone(PaymentContent(movement: m, feed: try fixture(), today: Self.today)),
                                    name: "payment-long-name-\(dark ? "dark" : "light")", width: 390, dark: dark)
        }
    }

    func test_PAYMENT022_cameraRefusedShowsTheFilePick() throws {
        let m = try PaymentExamples.movement()
        for dark in [false, true] {
            try DSRenderer.snapshot(phone(PaymentContent(movement: m, feed: .refused, today: Self.today)),
                                    name: "payment-camera-refused-\(dark ? "dark" : "light")", width: 390, dark: dark)
        }
    }

    func test_PAYMENT023_uploadingAndNotice() throws {
        let m = try PaymentExamples.movement()
        try DSRenderer.snapshot(phone(PaymentContent(movement: m, feed: try fixture(), work: .uploading, today: Self.today)),
                                name: "payment-uploading-light", width: 390, dark: false)
        try DSRenderer.snapshot(phone(PaymentContent(movement: m, feed: try fixture(),
                                                     notice: "This part of tramp is not built yet.", today: Self.today)),
                                name: "payment-notice-dark", width: 390, dark: true)
    }

    func test_PAYMENT024_loadingAndFailed() throws {
        for dark in [false, true] {
            let tag = dark ? "dark" : "light"
            try DSRenderer.snapshot(phone(PaymentLoading()), name: "payment-loading-\(tag)", width: 390, dark: dark)
            try DSRenderer.snapshot(phone(PaymentFailed(wording: "This part of tramp is not built yet.",
                                                        onBack: {}, onRetry: {})),
                                    name: "payment-failed-\(tag)", width: 390, dark: dark)
        }
    }

    func test_PAYMENT025_candidatePair() throws {
        var m = try PaymentExamples.movement()
        let added = try JSONDecoder().decode(AddDocumentResponse.self,
                                             from: PaymentExamples.data("addDocument.garage-nordique-match"))
        m.state = .uncertain
        m.candidates = [GetMovementResponseCandidatesItem(pairIds: ["pair_gn000001"],
                                                          rule: "Same amount and supplier, 2 days apart",
                                                          documents: [added.document])]
        let view = ScrollView { PaymentContent(movement: m, feed: .unavailable, today: Self.today).padding(.top, 54) }
            .frame(width: 390, height: 1100).background(TrampScreenBackground())
        try DSRenderer.snapshot(view, name: "payment-candidate-light", width: 390, dark: false)
        XCTAssertEqual(PaymentCandidateCard.line(added.document), "Garage Nordique · €1,731.40 · 15 Oct · GN-0937")
    }

    func test_PAYMENT026_largestTextSize() throws {
        let m = try PaymentExamples.movement()
        let view = PaymentContent(movement: m, feed: try fixture(), today: Self.today).padding(.top, 54)
            .background(TrampScreenBackground())
        try DSRenderer.snapshot(view, name: "payment-ax5-light", width: 390, dark: false, typeSize: .accessibility5)
    }

    func test_PAYMENT027_reasonSheet() throws {
        for dark in [false, true] {
            let sheet = PaymentReasonSheet(financeLead: "Marc", busy: false, onSend: { _, _ in }, onCancel: {})
                .background(TrampColor.card)
            try DSRenderer.snapshot(sheet, name: "payment-reason-\(dark ? "dark" : "light")", width: 390, dark: dark)
        }
    }
}
