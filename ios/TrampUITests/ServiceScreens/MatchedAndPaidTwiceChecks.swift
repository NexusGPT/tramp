import XCTest

/// Matched: tapping a payment opens it (ios-matched).
final class MatchedOpensPaymentCheck: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testTappingAPaymentOpensIt() {
        let app = Journey.launch(as: .camille)
        Journey.expectSeededToDo(app)
        ScreenCheck.open(app, "nav.matched")
        Journey.wait(Journey.el(app, "matched.screen"), "Matched screen")
        // Day counts follow the service's day (17 Nov): Lumiere Print paid twice on 12 Nov, 5 days ago.
        Journey.tap(Journey.el(app, "matched.chip.2026-11-12"), "Matched: the 12 Nov day chip")
        let lumiere = Journey.row(app, "matched.row", containing: "Lumiere Print")
        Journey.expectContains(lumiere, "after 5 days", "Matched: Lumiere Print counts days from 17 Nov")
        Journey.tap(Journey.el(app, "matched.chip.all"), "Matched: All")
        let row = Journey.el(app, "matched.row")
        Journey.wait(row, "Matched: a payment row")
        let label = Journey.text(row)
        Journey.shot(app, "MA.1 Matched", in: self)
        Journey.tap(row, "Matched: first payment row")
        Journey.wait(Journey.el(app, "payment.screen"), "Payment screen from Matched")
        let supplier = Journey.text(Journey.wait(Journey.el(app, "payment.card.supplier"), "Payment: supplier"))
        XCTAssertFalse(supplier.isEmpty, "Payment from Matched: a supplier is shown")
        XCTAssertTrue(label.contains(supplier), "Payment from Matched: the tapped row (\"\(label)\") names \"\(supplier)\"")
        Journey.shot(app, "MA result Payment", in: self)
    }
}

/// Paid twice: a decision leaves To do (ios-paid-twice; CC17). "Double payment" on the Lumiere Print pair
/// takes To do from 6 items, €7,706.13, to 5 items, €5,825.12 (€1,881.01 fewer).
final class PaidTwiceDecisionCheck: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testDoublePaymentLeavesToDo() {
        let app = Journey.launch(as: .camille)
        Journey.expectSeededToDo(app)
        ScreenCheck.open(app, "nav.paidtwice")
        Journey.wait(Journey.el(app, "paidtwice.screen"), "Paid twice screen")
        Journey.expectContains(Journey.el(app, "paidtwice.summary"), "Lumiere Print", "Paid twice: the pair")
        Journey.shot(app, "PT.1 Paid twice", in: self)
        Journey.tap(Journey.el(app, "paidtwice.doublePayment"), "Paid twice: Double payment")
        Journey.wait(Journey.el(app, "paidtwice.result"), "Paid twice: result line")
        Journey.shot(app, "PT.2 Decided", in: self)

        Journey.tap(Journey.el(app, "nav.todo"), "Navigation: To do")
        Journey.expectContains(Journey.el(app, "todo.waitingCount"), "5 items", "To do after the decision: items")
        Journey.expectText(Journey.el(app, "todo.waitingTotal"), "€5,825.12", "To do after the decision: amount")
        Journey.expectGone(Journey.row(app, "todo.row", containing: "Lumiere"),
                           control: Journey.garageNordiqueRow(app), "To do after the decision: Lumiere Print row gone")
        Journey.shot(app, "PT result To do", in: self)
    }
}
