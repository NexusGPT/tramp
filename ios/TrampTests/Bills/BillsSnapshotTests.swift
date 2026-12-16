import SwiftUI
import XCTest
@testable import Tramp

/// BILLS-020…BILLS-039: the screen at 390x844 in light and dark against the contract examples, in each
/// of its states. Captures go to DS_CAPTURE_DIR (the lane copies them to _captures/ios-bills/).
@MainActor
final class BillsSnapshotTests: XCTestCase {
    override func setUp() async throws { try BillsStubService.reset() }

    private func screen(_ model: BillsModel, typeSize: DynamicTypeSize = .large) -> some View {
        // The drawing's 54-point status bar as a top inset, and the shell's pill at the bottom (the
        // shell draws it over every signed-in screen), so the capture lines up with the drawn phone.
        BillsView(model: model)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .safeAreaInset(edge: .bottom, spacing: 0) { Color.clear.frame(height: 80) }
            .overlay(alignment: .bottom) { pill.padding(.bottom, 26) }
            .frame(width: 390, height: 844)
    }

    private var pill: some View {
        PillNav(items: [.init(id: "nav.todo", title: "To do", icon: .listChecks),
                        .init(id: "nav.bills", title: "Bills", icon: .receipt),
                        .init(id: "nav.matched", title: "Matched", icon: .link),
                        .init(id: "nav.more", title: "More", icon: .user)],
                selection: .constant("nav.bills"))
    }

    private func model(load: Bool = true) async -> BillsModel {
        let model = BillsModel(entityId: nil, month: nil, client: BillsStubService.client())
        if load { await model.load() }
        return model
    }

    @discardableResult
    private func shoot(_ model: BillsModel, _ name: String, typeSize: DynamicTypeSize = .large) throws -> [Bool: UIImage] {
        var images: [Bool: UIImage] = [:]
        for dark in [false, true] {
            images[dark] = try DSRenderer.snapshot(screen(model, typeSize: typeSize),
                                                   name: "bills-\(name)-390-\(dark ? "dark" : "light")",
                                                   width: 390, dark: dark, typeSize: typeSize)
        }
        return images
    }

    func test_BILLS020_readyMatchesTheDrawingInBothThemes() async throws {
        let ready = await model()
        let images = try shoot(ready, "ready")
        let light = try XCTUnwrap(images[false]), dark = try XCTUnwrap(images[true])
        XCTAssertEqual(light.size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the screen")
        assertPixel(light, x: 2, fromBottom: 4, [0xEE, 0xF0, 0xF3])
        assertPixel(dark, x: 2, fromBottom: 4, [0x07, 0x08, 0x0B])
    }

    func test_BILLS021_loadingFailedEmpty() async throws {
        try shoot(await model(load: false), "loading")

        BillsStubService.answers["GET /v1/bills"] = .init(status: 501, body: BillsStubService.errorBody("not_built"))
        try shoot(await model(), "failed")

        var empty = try BillsStubService.list()
        empty.items = []
        empty.dueThisMonth = .init(count: 0, total: Money(cents: 0))
        empty.byStage = .init(to_check: Money(cents: 0), to_approve: Money(cents: 0), to_pay: Money(cents: 0),
                              paid: Money(cents: 0))
        empty.needsYouCount = 0
        try BillsStubService.serve(empty)
        try shoot(await model(), "empty")
    }

    /// The rule: rows must hold a 40-character company name.
    func test_BILLS022_longSupplierNames() async throws {
        var list = try BillsStubService.list()
        list.items[0].supplier.name = "Établissements Vandersteen-Moulinsart SPRL"
        list.items[1].supplier.name = "Compagnie Intercommunale Bruxelloise des Eaux"
        XCTAssertGreaterThanOrEqual(list.items[0].supplier.name.count, 40)
        try BillsStubService.serve(list)
        try shoot(await model(), "long-names")
    }

    func test_BILLS023_searchFilterAndAdding() async throws {
        let none = await model()
        none.query = "zzz"
        try shoot(none, "no-match")

        let filtered = await model()
        await filtered.setStage(.toPay)
        try shoot(filtered, "filter-to-pay")

        let refused = await model()
        BillsStubService.answers["POST /v1/bills"] = .init(status: 400, body: BillsStubService.errorBody("invalid"))
        _ = await refused.add(.init(fileName: "x.png", contentType: .imagePng, data: Data([1]), source: .photo),
                              to: "ent_aurore01")
        try shoot(refused, "add-refused")
    }

    func test_BILLS024_largestTextSize() async throws {
        try shoot(await model(), "ax3", typeSize: .accessibility3)
    }

    private func assertPixel(_ image: UIImage, x: Int, fromBottom: Int, _ rgb: [UInt8],
                             file: StaticString = #filePath, line: UInt = #line) {
        guard let cg = image.cgImage, let data = cg.dataProvider?.data, let bytes = CFDataGetBytePtr(data) else {
            return XCTFail("no pixels", file: file, line: line)
        }
        let y = cg.height - fromBottom
        let offset = y * cg.bytesPerRow + x * (cg.bitsPerPixel / 8)
        let order = cg.bitmapInfo.contains(.byteOrder32Little) ? [2, 1, 0] : [0, 1, 2]
        for i in 0..<3 {
            XCTAssertEqual(Int(bytes[offset + order[i]]), Int(rgb[i]), accuracy: 3, "channel \(i)", file: file, line: line)
        }
    }
}
