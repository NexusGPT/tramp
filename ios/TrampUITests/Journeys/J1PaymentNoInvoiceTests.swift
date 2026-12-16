import XCTest

/// Journey 1 of docs/JOURNEYS.md: a payment with no invoice.
/// Camille photographs the missing Garage Nordique invoice and closes the payment.
/// The rows of the "Data written" column are checked by journeys/cases/J1.post.sql after this test.
final class J1PaymentNoInvoiceTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testPaymentWithNoInvoice() {
        // Step 1 · To do · opens the app
        let app = Journey.launch(as: .camille)
        Journey.expectSeededToDo(app)
        Journey.shot(app, "J1.1 To do", in: self)

        // Step 2 · Payment, camera · taps the item
        Journey.openGarageNordiquePayment(app)
        Journey.shot(app, "J1.2 Payment camera", in: self)

        // Step 3 · Check the document · shutter
        Journey.tap(Journey.el(app, "payment.shutter"), "Payment: shutter")
        Journey.wait(Journey.el(app, "check.screen"), "Check the document screen")
        Journey.expectContains(Journey.el(app, "check.summary"), "4 of 4 details match", "Check: summary")
        Journey.expectText(Journey.el(app, "check.detail.supplier"), "Garage Nordique", "Check: supplier read")
        Journey.expectText(Journey.el(app, "check.detail.total"), "€1,731.40", "Check: total read")
        Journey.expectContains(Journey.el(app, "check.detail.date"), "15 Oct", "Check: date read")
        Journey.expectText(Journey.el(app, "check.detail.reference"), "GN-0937", "Check: reference read")
        Journey.shot(app, "J1.3 Check the document", in: self)
        Journey.tap(Journey.el(app, "check.matchAndClose"), "Check: Match and close")

        // Visible result: back on To do, one item fewer, the amount down by €1,731.40.
        Journey.tap(Journey.el(app, "nav.todo"), "Navigation: To do")
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen after Match and close")
        Journey.expectContains(Journey.el(app, "todo.waitingCount"), "5 items", "To do after match: items waiting")
        Journey.expectText(Journey.el(app, "todo.waitingTotal"), "€5,974.73", "To do after match: amount waiting")
        Journey.expectGone(Journey.garageNordiqueRow(app),
                           control: Journey.row(app, "todo.row", containing: "Cabinet Alpha"),
                           "To do after match: Garage Nordique row is gone")
        Journey.shot(app, "J1 result To do", in: self)
    }
}
