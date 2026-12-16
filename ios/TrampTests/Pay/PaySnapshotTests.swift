import SwiftUI
import XCTest
@testable import Tramp

/// PAY-120…PAY-139: the screen rendered at 390 x 844 in light and dark against the contract examples,
/// in each of its states. Captures go to DS_CAPTURE_DIR (the lane copies them to _captures/ios-pay/).
@MainActor
final class PaySnapshotTests: XCTestCase {
    override func setUp() async throws { try PayStubService.reset() }

    private func screen(_ model: PayModel, copied: Bool) -> some View {
        // The 54-point status bar of the drawing (mockup `.status`) as a top inset.
        PayView(model: model, copied: copied)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .frame(width: 390, height: 844)
    }

    private func model(_ billId: String = PayStubService.billId, load: Bool = true) async -> PayModel {
        let model = PayModel(billId: billId, client: PayStubService.client())
        if load { await model.load() }
        return model
    }

    @discardableResult
    private func shoot(_ model: PayModel, _ name: String, copied: Bool = false,
                       typeSize: DynamicTypeSize = .large) throws -> [Bool: UIImage] {
        var images: [Bool: UIImage] = [:]
        for dark in [false, true] {
            images[dark] = try DSRenderer.snapshot(screen(model, copied: copied), name: "pay-\(name)-390-\(dark ? "dark" : "light")",
                                                   width: 390, dark: dark, typeSize: typeSize)
        }
        return images
    }

    func test_PAY120_readyMatchesTheDrawingInBothThemes() async throws {
        let ready = await model()
        let images = try shoot(ready, "ready")
        let light = try XCTUnwrap(images[false]), dark = try XCTUnwrap(images[true])
        XCTAssertEqual(light.size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the screen")
        assertGround(light, [0xEE, 0xF0, 0xF3]); assertGround(dark, [0x07, 0x08, 0x0B])
        try shoot(ready, "copied", copied: true)
    }

    func test_PAY121_otherStates() async throws {
        try shoot(await model(load: false), "loading")

        PayStubService.answers["GET \(PayStubService.billPath)"] = .init(status: 501, body: PayStubService.errorBody("not_built"))
        try shoot(await model(), "failed")

        let step1 = try PayStubService.bill("getBill.delvaux-camille-step1")
        try PayStubService.setBill(step1)
        try shoot(await model(step1.billId), "step1-of-2")

        try PayStubService.reset()
        let paying = await model()
        PayStubService.delay = 3
        let inFlight = Task { await paying.pay() }
        await Task.yield()
        XCTAssertEqual(paying.handOff, .paying)
        try shoot(paying, "paying")
        _ = await inFlight.value
        XCTAssertEqual(PayStubService.orders.count, 1)
        try shoot(paying, "with-bank")

        try PayStubService.reset()
        PayStubService.answers["POST \(PayStubService.orderPath)"] = .init(status: 201, body: try PayStubService.refusedAnswer())
        let refused = await model()
        await refused.pay()
        try shoot(refused, "refused")

        try PayStubService.reset()
        PayStubService.answers["POST \(PayStubService.orderPath)"] = .init(status: 503, body: PayStubService.errorBody("upstream_down"))
        let failed = await model()
        await failed.pay()
        try shoot(failed, "pay-failed")

        var paid = try PayStubService.bill()
        paid.stage = .paid
        paid.paymentOrder = BillDetailPaymentOrder(state: .seenOnBank, createdAt: "2026-11-17T10:05:00+01:00")
        try PayStubService.setBill(paid)
        try shoot(await model(), "paid")
    }

    /// The rule: rows must hold a 40-character company name; and the largest text sizes.
    func test_PAY122_longNamesAndLargeText() async throws {
        var bill = try PayStubService.bill()
        bill.payment?.to.supplierName = "Établissements Vandersteen-Moulinsart SPRL"
        bill.payment?.from.entityName = "Centre médical Aurore-Saint-Gilles-Forest"
        try PayStubService.setBill(bill)
        let long = await model()
        XCTAssertEqual(long.bill?.payment?.to.supplierName.count, 42)
        try shoot(long, "long-name")
        try PayStubService.reset()
        try shoot(await model(), "text-xxxl", typeSize: .accessibility3)
    }

    private func assertGround(_ image: UIImage, _ rgb: [UInt8], file: StaticString = #filePath, line: UInt = #line) {
        guard let cg = image.cgImage, let data = cg.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else {
            return XCTFail("no pixels", file: file, line: line)
        }
        let x = 2, y = cg.height - 4
        let offset = y * cg.bytesPerRow + x * (cg.bitsPerPixel / 8)
        let order = cg.bitmapInfo.contains(.byteOrder32Little) ? [2, 1, 0] : [0, 1, 2]
        for i in 0..<3 {
            XCTAssertEqual(Int(bytes[offset + order[i]]), Int(rgb[i]), accuracy: 3, "channel \(i)", file: file, line: line)
        }
    }
}
