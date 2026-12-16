import XCTest

/// SUP-1 of docs/JOURNEYS.md: the Delvaux bill of €1,633.46 asks to be paid to BE34 0019 9471 8821,
/// an account tramp never paid. iPhone steps SUP-1.1, 1.2 and 1.3; SUP-1.5 (Supplier page) is web.
final class P2J_SUP1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The new-account warning on the bill, as both approvers see it.
    private func expectNewAccountWarning(_ app: XCUIApplication, _ who: String) {
        V2.expectContains(V2.el(app, "bill.warning.newBankAccount"), "New bank account", "Bill (\(who)): warning")
        V2.expectContainsAll(V2.el(app, "bill.warning.neverPaid"),
                             ["BE34 0019 9471 8821", "was never paid", "Last paid", "BE62 5100 0754 7061"],
                             "Bill (\(who)): the never-paid band, in the drawing's words")
        V2.expectContains(V2.el(app, "bill.iban"), "BE34 0019 9471 8821", "Bill (\(who)): the new account")
    }

    /// P2J-021 · SUP-1.1 · W9 Supplier change on version 1's Bill · To do › the Delvaux bill.
    func test_P2J_021_SUP_1_1() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Delvaux", "€1,633.46"], "the Delvaux bill")
        V2.screen(app, "bill.screen", "Bill screen")
        // Sees: "New bank account" and the band (the drawing's words) "BE34 0019 9471 8821 was never paid. Last paid: …"
        expectNewAccountWarning(app, "Camille")
        V2.shot(app, "SUP-1.1 bill", in: self)
        // Does: calls Delvaux (outside tramp); taps Approve · Visible result: step 1 done
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Camille)")
        V2.expectValue(V2.el(app, "bill.step.1"), "done", "Bill: step 1")
        V2.expectGone(V2.el(app, "bill.pay"), control: V2.el(app, "bill.step.2"), "Bill: no Pay before step 2")
        V2.shot(app, "SUP-1.1 result", in: self)
    }

    /// P2J-022 · SUP-1.2 · W9 Supplier change · notice › Marc's push after SUP-1.1.
    func test_P2J_022_SUP_1_2() {
        let app = V2.launch(.marc, arrival: .newestNotice)
        V2.screen(app, "bill.screen", "Bill screen (from the notice)")
        // Sees: the same warning and the change
        expectNewAccountWarning(app, "Marc")
        V2.wait(V2.el(app, "bill.supplierChange"), "Bill: the supplier change to decide")
        V2.shot(app, "SUP-1.2 bill", in: self)
        // Does: taps Approve · Visible result: the bill can be paid
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Marc)")
        V2.expectValue(V2.el(app, "bill.stage"), "to_pay", "Bill: stage after both approvals")
        V2.wait(V2.el(app, "bill.pay"), "Bill: Pay offered")
        V2.shot(app, "SUP-1.2 result", in: self)
    }

    /// P2J-023 · SUP-1.3 · Pay (version 1) · the bill after both approvals › Pay.
    func test_P2J_023_SUP_1_3() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Delvaux", "€1,633.46"], "the Delvaux bill")
        V2.screen(app, "bill.screen", "Bill screen")
        V2.tap(V2.el(app, "bill.pay"), "Bill: Pay")
        V2.screen(app, "pay.screen", "Confirm payment screen")
        // Sees: €1,633.46 to BE34 0019 9471 8821
        V2.expectText(V2.el(app, "pay.amount"), "€1,633.46", "Pay: amount")
        V2.expectContains(V2.el(app, "pay.to"), "BE34 0019 9471 8821", "Pay: to the new account")
        V2.shot(app, "SUP-1.3 pay", in: self)
        // Does: taps Pay with your bank · Visible result: handed to the bank app
        V2.tap(V2.el(app, "pay.payWithBank"), "Pay: Pay with your bank")
        app.activate()
        V2.expectContains(V2.el(app, "pay.state"), "bank", "Pay: handed to the bank app")
        V2.shot(app, "SUP-1.3 result", in: self)
    }
}
