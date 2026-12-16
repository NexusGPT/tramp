import SwiftUI
import XCTest
@testable import Tramp

/// ASK-020…ASK-039: the screen rendered at 390 wide in light and dark against the contract examples,
/// in each of its states. Captures go to DS_CAPTURE_DIR (the lane copies them to _captures/ios-ask-supplier/).
@MainActor
final class AskSupplierSnapshotTests: XCTestCase {
    override func setUp() async throws { try AskStubService.reset() }

    private func screen(_ model: AskSupplierModel) -> some View {
        // The 54-point status bar of the drawing (mockup `.status`) as a top inset, so the capture
        // lines up with the drawn phone; the background still runs under it.
        AskSupplierView(model: model, onCancel: {}, onSend: {}, onRetry: {})
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .frame(width: 390, height: 844)
    }

    private func model(load: Bool = true) async -> AskSupplierModel {
        let model = AskSupplierModel(movementId: "mv_gn20261017", client: AskStubService.client())
        if load { await model.load() }
        return model
    }

    private func shoot(_ model: AskSupplierModel, _ name: String) throws -> [Bool: UIImage] {
        var images: [Bool: UIImage] = [:]
        for dark in [false, true] {
            images[dark] = try DSRenderer.snapshot(screen(model), name: "ask-\(name)-390-\(dark ? "dark" : "light")",
                                                   width: 390, dark: dark)
        }
        return images
    }

    func test_ASK020_readyMatchesTheDrawingInBothThemes() async throws {
        let ready = await model()
        let images = try shoot(ready, "ready")
        let light = try XCTUnwrap(images[false]), dark = try XCTUnwrap(images[true])
        XCTAssertEqual(light.size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the screen")
        // The ground at the bottom-left corner: #EEF0F3 light, #07080B dark (mockup --bg).
        assertGround(light, [0xEE, 0xF0, 0xF3]); assertGround(dark, [0x07, 0x08, 0x0B])
    }

    func test_ASK021_otherStates() async throws {
        let loading = await model(load: false)
        _ = try shoot(loading, "loading")

        AskStubService.answers["POST /v1/requests/drafts"] = .init(status: 501, body: AskStubService.errorBody("not_built"))
        let failed = await model()
        _ = try shoot(failed, "failed")

        try AskStubService.reset()
        let sent = await model()
        await sent.send()
        XCTAssertEqual(sent.phase, .sent(askedLine: "Asked today"))
        _ = try shoot(sent, "sent")

        let invalid = await model()
        invalid.to = "invoices@garagenordique"
        XCTAssertFalse(invalid.canSend)
        _ = try shoot(invalid, "invalid-to")

        AskStubService.answers["POST /v1/requests"] = .init(status: 503, body: AskStubService.errorBody("upstream_down"))
        let refused = await model()
        await refused.send()
        _ = try shoot(refused, "send-failed")
    }

    /// The rule: rows must hold a 40-character company name (and its long address).
    func test_ASK022_longSupplierName() async throws {
        var movement = try JSONDecoder().decode(GetMovementResponse.self, from: AskStubService.example("getMovement.garage-nordique"))
        movement.supplier?.name = "Établissements Vandersteen-Moulinsart SPRL"
        var draft = try JSONDecoder().decode(DraftRequestResponse.self, from: AskStubService.example("draftRequest.garage-nordique"))
        draft.to = "comptabilite.fournisseurs@longsupplier-name.example"
        AskStubService.answers["GET /v1/movements/mv_gn20261017"] = .init(status: 200, body: try JSONEncoder().encode(movement))
        AskStubService.answers["POST /v1/requests/drafts"] = .init(status: 200, body: try JSONEncoder().encode(draft))
        let long = await model()
        XCTAssertEqual(long.context?.supplierName.count, 42)
        XCTAssertTrue(long.canSend)
        _ = try shoot(long, "long-name")
    }

    private func assertGround(_ image: UIImage, _ rgb: [UInt8], file: StaticString = #filePath, line: UInt = #line) {
        guard let cg = image.cgImage, let data = cg.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else {
            return XCTFail("no pixels", file: file, line: line)
        }
        let x = 2, y = cg.height - 4
        let offset = y * cg.bytesPerRow + x * (cg.bitsPerPixel / 8)
        // A little-endian 32-bit bitmap stores blue first (BGRA).
        let order = cg.bitmapInfo.contains(.byteOrder32Little) ? [2, 1, 0] : [0, 1, 2]
        for i in 0..<3 {
            XCTAssertEqual(Int(bytes[offset + order[i]]), Int(rgb[i]), accuracy: 3, "channel \(i)", file: file, line: line)
        }
    }
}
