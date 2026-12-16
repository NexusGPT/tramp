import XCTest

/// Journey 2 of docs/JOURNEYS.md: the same payment, ask the supplier.
/// The email goes to tramp's test inbox (mail sink), never out.
/// The rows of the "Data written" column are checked by journeys/cases/J2.post.sql after this test.
final class J2AskSupplierTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testAskTheSupplier() {
        // Step 1 · To do · opens the app
        let app = Journey.launch(as: .camille)
        Journey.expectSeededToDo(app)
        Journey.shot(app, "J2.1 To do", in: self)

        // Step 2 · Payment, camera · taps the item; no paper invoice
        Journey.openGarageNordiquePayment(app)
        Journey.shot(app, "J2.2 Payment camera", in: self)
        Journey.tap(Journey.el(app, "payment.askSupplier"), "Payment: Ask the supplier")

        // Step 3 · Ask for the invoice (email) · review, then send
        Journey.wait(Journey.el(app, "ask.screen"), "Ask for the invoice screen")
        Journey.expectText(Journey.el(app, "ask.to"), "invoices@garagenordique.test", "Ask: To")
        Journey.expectText(Journey.el(app, "ask.from"), "aurore@centres-example.test", "Ask: From")
        Journey.expectText(Journey.el(app, "ask.subject"), "Invoice for our payment of €1,731.40", "Ask: Subject")
        Journey.expectContains(Journey.el(app, "ask.body"), "€1,731.40", "Ask: body names the amount")
        Journey.expectContains(Journey.el(app, "ask.attachment"), "expected-document.pdf", "Ask: expected-document PDF")
        Journey.shot(app, "J2.3 Ask for the invoice", in: self)
        Journey.tap(Journey.el(app, "ask.send"), "Ask: Send")

        // Visible result: the Payment card now shows the chase state "Asked today".
        Journey.wait(Journey.el(app, "payment.screen"), "Payment screen after send")
        Journey.expectContains(Journey.el(app, "payment.chase"), "Asked today", "Payment after send: chase state")

        // The payment is still open: To do still lists Garage Nordique (no match was written).
        Journey.tap(Journey.el(app, "nav.todo"), "Navigation: To do")
        Journey.wait(Journey.garageNordiqueRow(app), "To do after send: Garage Nordique still open")
        Journey.shot(app, "J2 result", in: self)
    }
}
