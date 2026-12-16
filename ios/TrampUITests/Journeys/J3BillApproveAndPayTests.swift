import XCTest

/// Journey 3 of docs/JOURNEYS.md: a supplier bill to approve and pay.
/// Camille approves the Delvaux bill (€1,633.46, new bank account), Marc gives the second approval,
/// then Camille confirms the payment and hands it to her bank app.
/// The rows of the "Data written" column are checked by journeys/cases/J3.post.sql after this test.
final class J3BillApproveAndPayTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testApproveAndPayABill() {
        // Step 1 · To do · opens the app (as Camille)
        var app = Journey.launch(as: .camille)
        Journey.expectSeededToDo(app)
        Journey.shot(app, "J3.1 To do", in: self)

        // Step 2 · Bills · Pay a bill; Step 3 · Approve a bill · taps the bill
        Journey.openDelvauxBill(app)
        Journey.expectContains(Journey.el(app, "bill.stage"), "Step 1 of 2", "Bill: stage before approval")
        Journey.wait(Journey.el(app, "bill.warning.newBankAccount"), "Bill: New bank account warning (Camille's approval)")
        Journey.expectContains(Journey.el(app, "bill.step.1"), "Camille", "Bill: approval step 1 is Camille")
        Journey.expectContains(Journey.el(app, "bill.step.2"), "Marc", "Bill: approval step 2 is Marc")
        Journey.shot(app, "J3.3 Approve a bill (Camille)", in: self)
        Journey.tap(Journey.el(app, "bill.approve"), "Bill: Approve (Camille)")

        // Visible result: the bill goes to Marc; no payment can start yet.
        Journey.expectContains(Journey.el(app, "bill.stage"), "Step 2 of 2", "Bill after Camille: stage")
        Journey.expectGone(Journey.el(app, "bill.pay"),
                           control: Journey.el(app, "bill.step.2"),
                           "Bill after Camille: no Pay before Marc approves")
        app.terminate()

        // Second approval · Marc opens the same bill and approves it
        app = Journey.launch(as: .marc)
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen (Marc)")
        Journey.openDelvauxBill(app)
        Journey.expectContains(Journey.el(app, "bill.stage"), "Step 2 of 2", "Bill (Marc): stage")
        Journey.wait(Journey.el(app, "bill.warning.newBankAccount"), "Bill: New bank account warning (Marc's approval)")
        Journey.shot(app, "J3.3 Approve a bill (Marc)", in: self)
        Journey.tap(Journey.el(app, "bill.approve"), "Bill: Approve (Marc)")
        Journey.expectContains(Journey.el(app, "bill.stage"), "Approved", "Bill after Marc: stage")
        app.terminate()

        // Step 4 · Confirm payment · after both approvals (Camille)
        app = Journey.launch(as: .camille)
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen (Camille, after approvals)")
        Journey.openDelvauxBill(app)
        Journey.tap(Journey.el(app, "bill.pay"), "Bill: Pay")
        Journey.wait(Journey.el(app, "pay.screen"), "Confirm payment screen")
        Journey.expectText(Journey.el(app, "pay.amount"), "€1,633.46", "Pay: amount")
        Journey.expectContains(Journey.el(app, "pay.from"), "2204", "Pay: from Centre Aurore's BNP account")
        Journey.expectContains(Journey.el(app, "pay.to"), "Delvaux", "Pay: to Delvaux")
        Journey.expectContains(Journey.el(app, "pay.to"), "BE34 0019 9471 8821", "Pay: to the bill's bank account")
        Journey.wait(Journey.el(app, "pay.reference"), "Pay: reference")
        Journey.expectContains(Journey.el(app, "pay.balanceAfter"), "€", "Pay: balance after")
        Journey.shot(app, "J3.4 Confirm payment", in: self)
        Journey.tap(Journey.el(app, "pay.payWithBank"), "Pay: Pay with your bank")

        // The bank's approval link may leave the app; come back and read the handed-over state.
        app.activate()
        Journey.expectContains(Journey.el(app, "pay.state"), "bank", "Pay after tap: handed to the bank app")
        let payButton = Journey.el(app, "pay.payWithBank")
        XCTAssertFalse(payButton.exists && payButton.isEnabled, "Pay after tap: a second payment cannot start")
        Journey.shot(app, "J3 result", in: self)
    }
}
