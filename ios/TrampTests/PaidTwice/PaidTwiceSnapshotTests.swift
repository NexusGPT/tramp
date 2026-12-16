import SwiftUI
import XCTest
@testable import Tramp

/// PAIDTWICE-040…059: every state at 390x844 (the drawn one at 375 too), light and dark, written to
/// DS_CAPTURE_DIR for the eye check against mockups/tramp-12-screens.html#zs6.
@MainActor
final class PaidTwiceSnapshotTests: XCTestCase {
    private static let api = TrampClient(baseURL: URL(string: "http://stub.invalid")!, token: { nil }, signedOut: {})

    private func model(_ status: PaidTwiceModel.Status = .ready, items: [DuplicateView] = PaidTwiceStub.aurore,
                       edit: (PaidTwiceModel) -> Void = { _ in }) -> PaidTwiceModel {
        let m = PaidTwiceModel(api: Self.api, status: status, items: items)
        edit(m)
        return m
    }

    /// A phone: 54 points of status bar, then the screen, 844 high in all.
    private func phone(_ m: PaidTwiceModel, width: CGFloat) -> some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 54)
            PaidTwiceContent(model: m)
        }
        .frame(width: width, height: 844)
        .background(TrampScreenBackground())
    }

    private func shoot(_ name: String, _ m: @autoclosure () -> PaidTwiceModel, widths: [CGFloat] = [390],
                       typeSize: DynamicTypeSize = .large) throws {
        for width in widths {
            var pair: [UIImage] = []
            for dark in [false, true] {
                let file = "paidtwice-\(name)-\(Int(width))-\(dark ? "dark" : "light")"
                let image = try DSRenderer.snapshot(phone(m(), width: width), name: file, width: width, dark: dark,
                                                    typeSize: typeSize)
                XCTAssertEqual(image.size.height, 844, accuracy: 1, file)
                pair.append(image)
            }
            XCTAssertNotEqual(pair[0].pngData(), pair[1].pngData(), "\(name): dark mode changed nothing")
        }
    }

    private static var longName: [DuplicateView] {
        var d = PaidTwiceStub.aurore[0]
        d.supplier.name = "Studio Quartz Architecture & Intérieur SA" // 41 characters
        return [d]
    }

    /// The approved drawing, #zs6, at both widths.
    func test_PAIDTWICE040_pairAsDrawn() throws { try shoot("1-pair", model(), widths: [390, 375]) }
    func test_PAIDTWICE041_longSupplierName() throws { try shoot("2-long-name", model(items: Self.longName)) }
    func test_PAIDTWICE042_loading() throws { try shoot("3-loading", model(.loading, items: [])) }
    func test_PAIDTWICE043_nothingPaidTwice() throws { try shoot("4-empty", model(items: [])) }
    func test_PAIDTWICE044_afterDoublePayment() throws {
        try shoot("5-done-double", model(items: []) {
            $0.outcome = .init(verdict: .doublePayment, supplier: "Lumiere Print BV", refundCents: 188_101)
        })
    }
    func test_PAIDTWICE045_afterTwoPurchases() throws {
        try shoot("6-done-two", model(items: []) {
            $0.outcome = .init(verdict: .twoPurchases, supplier: "Lumiere Print BV", refundCents: 0)
        })
    }
    func test_PAIDTWICE046_notBuilt() throws {
        try shoot("7-not-built", model(.failed(ErrorWording.text(for: "not_built")), items: []))
    }
    func test_PAIDTWICE047_decisionRefused() throws {
        try shoot("8-refused", model { $0.decisionError = ErrorWording.text(for: "not_allowed") })
    }
    func test_PAIDTWICE048_deciding() throws { try shoot("9-deciding", model { $0.deciding = .doublePayment }) }
    func test_PAIDTWICE049_largestAccessibilityText() throws {
        try shoot("10-ax3", model(), typeSize: .accessibility3)
    }
}
