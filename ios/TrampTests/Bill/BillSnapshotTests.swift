import SwiftUI
import XCTest
@testable import Tramp

/// BILL-140…BILL-159: the Bill screen rendered at 390 wide in light and dark against the contract
/// examples, in each state it can reach. Captures go to DS_CAPTURE_DIR (copied to _captures/ios-bill/).
@MainActor
final class BillSnapshotTests: XCTestCase {
    override func setUp() async throws { try BillStubService.reset() }

    private func screen(_ model: BillModel, height: CGFloat) -> some View {
        // The 54-point status bar of the drawing (mockup `.status`) as a top inset.
        BillView(model: model, actions: BillActions())
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .frame(width: 390, height: height)
    }

    private func model(_ example: String? = nil, bill: BillDetail? = nil) throws -> BillModel {
        let value = try bill ?? BillStubService.bill(example ?? "getBill.delvaux-camille-step1")
        return BillModel(bill: value, client: BillStubService.client())
    }

    @discardableResult
    private func shoot<V: View>(_ view: V, _ name: String, typeSize: DynamicTypeSize = .large) throws -> [Bool: UIImage] {
        var images: [Bool: UIImage] = [:]
        for dark in [false, true] {
            images[dark] = try DSRenderer.snapshot(view, name: "bill-\(name)-390-\(dark ? "dark" : "light")",
                                                   width: 390, dark: dark, typeSize: typeSize)
        }
        return images
    }

    private func shootScreen(_ model: BillModel, _ name: String) throws {
        let images = try shoot(screen(model, height: 844), name)
        XCTAssertEqual(images[false]?.size, CGSize(width: 390, height: 844))
        try shoot(screen(model, height: 1_010), name + "-full")
    }

    /// Mockup #zs9: Camille's step 1 with the New bank account stamp.
    func test_BILL140_step1MatchesTheDrawingInBothThemes() throws {
        let images = try shoot(screen(try model(), height: 844), "step1")
        let light = try XCTUnwrap(images[false]), dark = try XCTUnwrap(images[true])
        XCTAssertEqual(light.size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the screen")
        try shoot(screen(try model(), height: 1_010), "step1-full")
    }

    func test_BILL141_approvalStates() throws {
        try shootScreen(try model("getBill.delvaux-marc-step2"), "step2-marc")
        try shootScreen(try model(bill: BillStubService.afterCamille()), "step2-camille")
        try shootScreen(try model("getBill.alone"), "alone")
        try shootScreen(try model("getBill.blocked-needs-second-finance-lead"), "blocked")
        try shootScreen(try model("getBill.elec-benelux-to-pay"), "to-pay")
        try shootScreen(try model(bill: BillStubService.rejected()), "rejected")
    }

    func test_BILL142_loadingAndFailed() async throws {
        let loading = BillModel(billId: BillStubService.delvaux, client: BillStubService.client())
        try shoot(screen(loading, height: 844), "loading")
        BillStubService.answers[BillStubService.getPath] = nil
        let failed = BillModel(billId: BillStubService.delvaux, client: BillStubService.client())
        await failed.load()
        try shoot(screen(failed, height: 844), "failed")
        BillStubService.answers[BillStubService.getPath] = .init(status: 200, body: try BillStubService.example("getBill.delvaux-camille-step1"))
        BillStubService.answers[BillStubService.approvePath] = .init(status: 409, body: BillStubService.errorBody("conflict"))
        let refused = BillModel(billId: BillStubService.delvaux, client: BillStubService.client())
        await refused.load()
        await refused.approve()
        try shoot(screen(refused, height: 1_010), "approve-refused-full")
    }

    /// The rule: rows must hold a 40-character company name.
    func test_BILL143_longSupplierName() throws {
        var bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        bill.supplier.name = "Établissements Vandersteen-Moulinsart SPRL"
        XCTAssertGreaterThanOrEqual(bill.supplier.name.count, 40)
        try shootScreen(try model(bill: bill), "long-name")
    }

    func test_BILL144_largestTextSize() throws {
        try shoot(screen(try model(), height: 1_800), "step1-accessibility-xxxl", typeSize: .accessibility3)
    }

    func test_BILL145_sheets() throws {
        let bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        try shoot(BillRejectSheet(bill: bill, isWorking: false, onReject: { _ in }, onCancel: {})
            .frame(width: 390, height: 844), "reject-sheet")
        try shoot(BillCorrectSheet(bill: bill, isWorking: false, error: nil, onSave: { _ in }, onCancel: {})
            .frame(width: 390, height: 844), "correct-sheet")
    }
}
