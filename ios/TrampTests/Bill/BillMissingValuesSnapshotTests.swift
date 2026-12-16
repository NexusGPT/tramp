import SwiftUI
import XCTest
@testable import Tramp

/// NULL-020…NULL-029: the Bills, Bill and Pay screens with a draft bill and a foreign bill (with and without
/// an ECB rate), at 390 wide in light and dark, for review. Captures go to DS_CAPTURE_DIR.
@MainActor
final class BillMissingValuesSnapshotTests: XCTestCase {
    override func setUp() async throws {
        try BillsStubService.reset()
        try PayStubService.reset()
    }

    private func shoot<V: View>(_ view: V, _ name: String) throws {
        for dark in [false, true] {
            let image = try DSRenderer.snapshot(view, name: "null-\(name)-390-\(dark ? "dark" : "light")",
                                                width: 390, dark: dark)
            XCTAssertEqual(image.size.width, 390)
        }
    }

    private func usd(_ cents: Int, rated: Bool) -> BillDetailOriginal {
        BillDetailOriginal(amount: BillDetailOriginalAmount(cents: cents, currency: "USD"), rateDate: rated ? "2026-11-14" : nil)
    }

    func test_NULL020_billsListWithADraftAndForeignBills() async throws {
        var list = try BillsStubService.list()
        list.items[0].stage = .toCheck
        list.items[0].amount = nil; list.items[0].dueOn = nil; list.items[0].step = nil; list.items[0].stepsTotal = nil
        list.items[0].warnings = []
        list.items[1].original = BillRowOriginal(amount: BillRowOriginalAmount(cents: 118_000, currency: "USD"), rateDate: nil)
        list.items[1].amount = nil
        list.items[2].original = BillRowOriginal(amount: BillRowOriginalAmount(cents: 269_300, currency: "USD"),
                                                 rateDate: "2026-12-01")
        try BillsStubService.serve(list)
        let model = BillsModel(entityId: nil, month: nil, client: BillsStubService.client())
        await model.load()
        try shoot(BillsView(model: model)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .frame(width: 390, height: 844), "bills")
    }

    func test_NULL021_billScreenStates() throws {
        var draft = try BillStubService.bill("getBill.delvaux-camille-step1")
        draft.stage = .toCheck
        draft.number = nil; draft.amount = nil; draft.dueOn = nil; draft.iban = nil; draft.approval = nil
        var noRate = try PayStubService.bill()
        noRate.original = usd(118_000, rated: false); noRate.amount = nil
        var rated = try PayStubService.bill()
        rated.original = usd(118_000, rated: true)
        for (bill, name) in [(draft, "bill-draft"), (noRate, "bill-foreign-no-rate"), (rated, "bill-foreign-rated")] {
            let model = BillModel(bill: bill, client: BillStubService.client())
            try shoot(BillView(model: model, actions: BillActions())
                .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
                .frame(width: 390, height: 1_010), name)
        }
        try shoot(BillCorrectSheet(bill: noRate, isWorking: false, error: nil, onSave: { _ in }, onCancel: {})
            .frame(width: 390, height: 844), "correct-foreign")
        try shoot(BillCorrectSheet(bill: draft, isWorking: false, error: nil, onSave: { _ in }, onCancel: {})
            .frame(width: 390, height: 844), "correct-draft")
    }

    func test_NULL022_payScreenStates() async throws {
        var noAmount = try PayStubService.bill()
        noAmount.amount = nil
        var noRate = try PayStubService.bill()
        noRate.original = usd(118_000, rated: false); noRate.amount = nil
        var rated = try PayStubService.bill()
        rated.original = usd(118_000, rated: true)
        for (bill, name) in [(noAmount, "pay-no-amount"), (noRate, "pay-foreign-no-rate"), (rated, "pay-foreign-rated")] {
            try PayStubService.setBill(bill)
            let model = PayModel(billId: bill.billId, client: PayStubService.client())
            await model.load()
            try shoot(PayView(model: model)
                .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
                .frame(width: 390, height: 844), name)
        }
    }
}
